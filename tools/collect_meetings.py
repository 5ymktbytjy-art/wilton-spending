#!/usr/bin/env python3
"""Collect links to the Town of Wilton, NH's posted meeting agendas and minutes.

What it does
  Reads the town's board folders listed in data/meeting-folders.csv, lists the
  documents in each folder, and writes one row per document to data/meetings.csv.
  It records links only. It never downloads, copies or rehosts the town's files:
  every row on the Meetings page links straight to the original on wiltonnh.gov.

Why it is switched off by default
  The town's website (CivicLive) lists documents through a service under
  /portal/svc/, and https://www.wiltonnh.gov/robots.txt asks automated tools not
  to use that path. This script follows robots.txt. It only uses that service
  if tools/meetings-config.json records that the town gave permission
  ("permission": {"granted": true, ...}). Without that it stops and changes nothing.

Politeness
  - One request at a time, at least `delay_seconds` apart (default 3 seconds).
  - A plain user agent that names this website, so the town can see who is asking.
  - Normal runs only re-list the current and previous year's folders; --full
    re-lists everything (use rarely).
  - Stops at the first sign of blocking (HTTP 403/429/503 or a bot check); it
    never tries to get around one.

Usage
  python3 tools/collect_meetings.py           # update recent years
  python3 tools/collect_meetings.py --full    # re-list every year
  python3 tools/collect_meetings.py --check   # only report whether it may run

Standard library only; no installs needed.
"""
import argparse
import csv
import datetime as dt
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
import urllib.robotparser

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONFIG = os.path.join(ROOT, "tools", "meetings-config.json")
FOLDERS = os.path.join(ROOT, "data", "meeting-folders.csv")
OUT = os.path.join(ROOT, "data", "meetings.csv")
FIELDS = ["board", "kind", "meeting_date", "title", "url", "posted", "folder_url", "doc_id"]

BASE = "https://www.wiltonnh.gov"
LIST_SERVICE = BASE + "/portal/svc/ContentItemSvc.asmx/GetItemList"
# The town's document widget sends its display settings with every listing request;
# the service answers HTTP 500 without them. These are the values its own page uses.
WIDGET_PARAMS = json.dumps({
    "ContextId": 13881920, "OneLink": "/cms/One.aspx",
    "RawUrl": "/cms/One.aspx?pageId=13746911&portalId=13599924&objectId.273373=13905237&contextId.273373=13881920&parentId.273373=13881926",
    "Extension": "273373", "ClientId": "ctl00_ContentPlaceHolder1_ctl12", "Place": "cms",
    "ThisRequest": "https://www.wiltonnh.gov:443/cms/One.aspx?pageId=13746911&portalId=13599924&objectId.273373=13905237&contextId.273373=13881920&parentId.273373=13881926",
    "Link": "/cms/One.aspx?portalId=13599924&pageId=13746911&objectId.273373=13905237&contextId.273373=13881920",
    "PortalId": "13599924", "PageId": "13746911", "HideDescription": True,
    "ShowDispSettings": False, "ShowSecurity": False, "ShowActivity": False, "ShowSubscription": True, "id": 5,
    "csFolder.html": "/Common/controls/ContentItemModern/Controls/csFolder.html",
    "csFile.html": "/Common/controls/ContentItemModern/Controls/csFile.html",
    "csLink.html": "/Common/controls/ContentItemModern/Controls/csLink.html",
    "csMove.html": "/Common/controls/ContentItemModern/Controls/csMove.html",
    "csDisplaySettings.html": "/Common/controls/ContentItemModern/Controls/csDisplaySettings.html",
    "csFileProps.html": "/Common/controls/ContentItemModern/Controls/csFileProps.html",
    "csContentActivity.html": "/Common/controls/ContentItemModern/Controls/csContentActivity.html",
    "csContentAlert.html": "/Common/controls/ContentItemModern/Controls/csContentAlert.html",
    "searchVal": "", "Segment": "https://www.wiltonnh.gov/cms/One.aspx", "InstanceId": "273373",
}, separators=(",", ":"))
FOLDER_LINK = (BASE + "/cms/One.aspx?pageId=13746911&portalId=13599924"
               "&objectId.273373={id}&contextId.273373=13881920&parentId.273373={parent}")

MONTHS = {m: i for i, m in enumerate(
    ["january", "february", "march", "april", "may", "june", "july",
     "august", "september", "october", "november", "december"], 1)}
MONTHS.update({k[:3]: v for k, v in list(MONTHS.items())})
MONTHS["sept"] = 9


class Blocked(Exception):
    pass


def load_config():
    with open(CONFIG, encoding="utf-8") as f:
        return json.load(f)


def may_use_listing_service(cfg, user_agent):
    """True if robots.txt allows the listing service, or the town gave permission."""
    rp = urllib.robotparser.RobotFileParser(BASE + "/robots.txt")
    try:
        rp.read()
        robots_ok = rp.can_fetch(user_agent, LIST_SERVICE)
    except Exception as e:  # can't read robots.txt: be conservative
        print(f"Could not read robots.txt ({e}); treating the listing service as off limits.")
        robots_ok = False
    perm = cfg.get("permission", {})
    if robots_ok:
        return True, "robots.txt allows the listing service."
    if perm.get("granted"):
        return True, (f"robots.txt disallows the listing service, but the town gave permission"
                      f" ({perm.get('from', 'town')}, {perm.get('date', 'date not recorded')}).")
    return False, ("The town's listing service is off limits (robots.txt at wiltonnh.gov asks automated "
                   "tools not to use /portal/svc/, or robots.txt could not be read), and "
                   "tools/meetings-config.json does not record permission from the town. "
                   "Nothing was collected and data/meetings.csv was left unchanged.")


class Client:
    def __init__(self, user_agent, delay):
        self.ua, self.delay, self.last = user_agent, delay, 0.0
        self.requests = 0

    def list_folder(self, folder_id):
        wait = self.last + self.delay - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        body = json.dumps({"parentId": str(folder_id), "Params": WIDGET_PARAMS}).encode()
        req = urllib.request.Request(LIST_SERVICE, data=body, method="POST", headers={
            "User-Agent": self.ua,
            "Content-Type": "application/json; charset=utf-8",
            "Accept": "application/json",
            "requestFrom": "contentItem",
        })
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                text = r.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            if e.code in (403, 429, 503):
                raise Blocked(f"HTTP {e.code} from the town site")
            raise
        finally:
            self.last = time.monotonic()
            self.requests += 1
        if text.lstrip().startswith("<"):
            raise Blocked("got a web page instead of data (probably a bot check)")
        return json.loads(text)["d"]["DataObject"] or []


def ms_date(s):
    """'/Date(1767728317000)/' -> 'YYYY-MM-DD' (UTC)."""
    m = re.search(r"\((-?\d+)", s or "")
    if not m or int(m.group(1)) < 0:
        return ""
    return dt.datetime.fromtimestamp(int(m.group(1)) / 1000, dt.timezone.utc).date().isoformat()


def meeting_date(title, year_hint=None):
    """Pull the meeting date out of a document title. Returns 'YYYY-MM-DD' or ''."""
    t = title.lower().replace("_", " ")
    t = re.sub(r"\.pdf$", "", t)
    latest = dt.date.today().year + 1

    def ok(y, m, d):
        if y < 100:  # two-digit year: 95 -> 1995, 26 -> 2026
            y += 2000 if y <= latest % 100 else 1900
        if not 1950 <= y <= latest:
            return ""
        try:
            return dt.date(y, m, d).isoformat()
        except ValueError:
            return ""

    # 2026-11-17, 2026_11_17, 2026.11.17
    m = re.search(r"\b((?:19|20)\d\d)[.\- ](\d{1,2})[.\- ](\d{1,2})(?!\d)", t)
    if m and (r := ok(int(m.group(1)), int(m.group(2)), int(m.group(3)))):
        return r
    # 11.16.2026, 11-16-26, 04 02 2018, 1/5/2026, 12.27.95., 07.02. 2018, 11.09,2021
    m = re.search(r"\b(\d{1,2})[.\-/ ](\d{1,2})(?:[.\-/ ,]\s?)(\d{4}|\d{2})(?!\d)", t)
    if m and (r := ok(int(m.group(3)), int(m.group(1)), int(m.group(2)))):
        return r
    # 20141110 (YYYYMMDD) written without separators
    m = re.search(r"(?<!\d)((?:19|20)\d\d)(\d{2})(\d{2})(?!\d)", t)
    if m and (r := ok(int(m.group(1)), int(m.group(2)), int(m.group(3)))):
        return r
    # 111626 or 11162026 written without separators
    m = re.search(r"(?<!\d)(\d{2})(\d{2})(\d{4}|\d{2})(?!\d)", t)
    if m and (r := ok(int(m.group(3)), int(m.group(1)), int(m.group(2)))):
        return r
    # January 5, 2026 / Jan 5 2026 / Jan. 5th, 2026
    m = re.search(r"\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th|m)?,?\s+(\d{4})\b", t)
    if m and m.group(1) in MONTHS and (r := ok(int(m.group(3)), MONTHS[m.group(1)], int(m.group(2)))):
        return r
    # 5 January 2026
    m = re.search(r"\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?,?\s+(\d{4})\b", t)
    if m and m.group(2) in MONTHS and (r := ok(int(m.group(3)), MONTHS[m.group(2)], int(m.group(1)))):
        return r
    # 11.16 or January 5 with the year taken from the folder name
    if year_hint:
        m = re.search(r"\b(\d{1,2})[.\-/](\d{1,2})\b", t)
        if m and (r := ok(int(year_hint), int(m.group(1)), int(m.group(2)))):
            return r
        m = re.search(r"\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b", t)
        if m and m.group(1) in MONTHS and (r := ok(int(year_hint), MONTHS[m.group(1)], int(m.group(2)))):
            return r
    return ""


def walk(client, board, kind, folder_id, parent_id, only_years, rows, year=None, depth=0):
    for it in client.list_folder(folder_id):
        name = (it.get("Title") or it.get("Name") or "").strip()
        if it.get("Type") == "content_folder":
            y = name if re.fullmatch(r"(19|20)\d\d", name) else year
            if depth == 0 and only_years and y and int(y) not in only_years:
                continue
            if it.get("ChildrenCount") == 0:
                continue
            if depth < 3:
                walk(client, board, kind, it["ObjectId"], folder_id, only_years, rows, y, depth + 1)
        elif it.get("Type") == "content_item":
            link = it.get("Link") or it.get("DownloadLink") or ""
            if not link.startswith(BASE):
                continue
            rows.append({
                "board": board,
                "kind": kind,
                "meeting_date": meeting_date(name, year),
                "title": name,
                "url": link,
                "posted": ms_date(it.get("CreationDate")),
                "folder_url": FOLDER_LINK.format(id=folder_id, parent=parent_id),
                "doc_id": str(it.get("ObjectId", "")),
            })


def read_csv(path):
    if not os.path.exists(path):
        return []
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--full", action="store_true", help="re-list every year, not just recent ones")
    ap.add_argument("--check", action="store_true", help="only report whether collection may run")
    args = ap.parse_args()

    cfg = load_config()
    ua = cfg["user_agent"]
    allowed, why = may_use_listing_service(cfg, ua)
    print(why)
    if args.check or not allowed:
        return 0

    this_year = dt.date.today().year
    only_years = None if args.full else {this_year, this_year - 1}
    client = Client(ua, float(cfg.get("delay_seconds", 3)))
    max_requests = int(cfg.get("max_requests_per_run", 400))

    folders = read_csv(FOLDERS)
    old = read_csv(OUT)
    new, done = [], set()
    try:
        for f in folders:
            if client.requests >= max_requests:
                print(f"Stopped at the limit of {max_requests} requests; the next run continues.")
                break
            parent = "13881933" if f["kind"] == "Agendas" else "13881926"
            got = []
            walk(client, f["board"], f["kind"], f["folder_id"], parent, only_years, got)
            new += got
            done.add((f["board"], f["kind"]))
            print(f"{f['board']} / {f['kind']}: {len(got)} documents")
    except Blocked as e:
        print(f"Stopping: {e}. Not retrying. Rows already collected are kept.")

    # Keep earlier rows for folders/years this run did not re-list.
    def relisted(r):
        if (r["board"], r["kind"]) not in done:
            return False
        if only_years is None:
            return True
        y = (r["meeting_date"] or r["posted"])[:4]
        return y.isdigit() and int(y) in only_years
    merged = {r["url"]: r for r in old if not relisted(r)}
    for r in new:
        merged[r["url"]] = r
    rows = sorted(merged.values(), key=lambda r: (r["meeting_date"] or r["posted"], r["board"], r["kind"], r["title"]), reverse=True)

    with open(OUT, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS, lineterminator="\n")
        w.writeheader()
        for r in rows:
            w.writerow({k: r.get(k, "") for k in FIELDS})
    site_path = os.path.join(ROOT, "data", "site.json")
    with open(site_path, encoding="utf-8") as f:
        site = json.load(f)
    today = dt.date.today()
    site["meetingsUpdated"] = f"{today:%B} {today.day}, {today.year}"
    with open(site_path, "w", encoding="utf-8") as f:
        json.dump(site, f, indent=2)
        f.write("\n")
    print(f"Wrote {len(rows)} rows to data/meetings.csv ({client.requests} requests to the town site).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
