"""One-time fetch of U.S. Census Bureau figures for Wilton town, Hillsborough County, NH.
Writes raw responses to census-raw/ so every figure on the Census page can be checked.
Geography: state 33, county 011, county subdivision 85220 (GEOID 3301185220).
API tables need a free key in the repo secret CENSUS_API_KEY; the 2022 Census of
Governments file does not."""
import io, json, os, re, urllib.request, zipfile

OUT = "census-raw"
os.makedirs(OUT, exist_ok=True)
GEO = "for=county%20subdivision:85220&in=state:33%20county:011"
KEY = os.environ.get("CENSUS_API_KEY", "").strip()
log = [f"API key present: {bool(KEY)}"]

def get(url, binary=False):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (one-time data fetch)"})
    with urllib.request.urlopen(req, timeout=180) as r:
        b = r.read()
    return b if binary else b.decode("utf-8", "replace")

def save_json(name, url, shown):
    try:
        t = get(url); json.loads(t)
        open(f"{OUT}/{name}.json", "w").write(t)
        log.append(f"OK {name} {shown}"); return True
    except Exception as e:
        log.append(f"FAIL {name} {shown} {str(e)[:200]}"); return False

def api(name, base, get_expr):
    shown = f"{base}?get={get_expr}&{GEO}"
    return save_json(name, shown + (f"&key={KEY}" if KEY else ""), shown)

def labels(name, url):
    save_json(name + ".labels", url, url)

if KEY:
    api("dec2020_dp1", "https://api.census.gov/data/2020/dec/dp", "NAME,group(DP1)")
    labels("dec2020_dp1", "https://api.census.gov/data/2020/dec/dp/groups/DP1.json")
    api("dec2020_pl_basic", "https://api.census.gov/data/2020/dec/pl", "NAME,P1_001N,H1_001N,H1_002N,H1_003N")
    for yr in (2025, 2024):
        base = f"https://api.census.gov/data/{yr}/acs/acs5"
        if api(f"acs{yr}_dp03", base + "/profile", "NAME,group(DP03)"):
            for g in ("DP02", "DP04", "DP05"):
                api(f"acs{yr}_{g.lower()}", base + "/profile", f"NAME,group({g})")
            for g in ("DP02", "DP03", "DP04", "DP05"):
                labels(f"acs{yr}_{g.lower()}", f"{base}/profile/groups/{g}.json")
            api(f"acs{yr}_detail", base, "NAME,B01003_001E,B01003_001M,B01002_001E,B01002_001M,B19013_001E,B19013_001M,B19301_001E,B19301_001M,B25001_001E,B25001_001M,B11001_001E,B11001_001M,B25010_001E,B25010_001M,B25077_001E,B25077_001M,B17001_001E,B17001_001M,B17001_002E,B17001_002M")
            break
else:
    log.append("SKIP API tables: no CENSUS_API_KEY secret")

# 2022 Census of Governments: Individual Unit File (no key needed)
try:
    url = "https://www2.census.gov/programs-surveys/gov-finances/tables/2022/2022_Individual_Unit_File.zip"
    z = zipfile.ZipFile(io.BytesIO(get(url, True)))
    log.append(f"OK cog2022 zip {url}")
    open(f"{OUT}/cog2022_zip_contents.txt", "w").write("\n".join(f"{i.filename}\t{i.file_size}" for i in z.infolist()))
    texts, ids = {}, set()
    for n in z.namelist():
        data, base = z.read(n), os.path.basename(n)
        if not base: continue
        if n.lower().endswith((".pdf", ".xlsx", ".xls", ".doc", ".docx")):
            if len(data) < 5_000_000: open(f"{OUT}/cog2022_doc_{base}", "wb").write(data)
            continue
        t = data.decode("latin-1"); texts[n] = t.splitlines()
        open(f"{OUT}/cog2022_head_{base}.txt", "w").write("\n".join(texts[n][:25]))
        hits = [l for l in texts[n] if re.search(r"(?<![A-Z])WILTON(?![A-Z])", l, re.I)]
        if hits:
            open(f"{OUT}/cog2022_wilton_{base}.txt", "w").write("\n".join(hits))
            for l in hits:
                m = re.match(r"\s*\"?(\d{9,14})", l)
                if m and (m.group(1).startswith("33") or re.search(r"\bNH\b|NEW HAMPSHIRE", l, re.I)): ids.add(m.group(1))
    log.append(f"CoG Wilton NH ids: {sorted(ids)}")
    # every New Hampshire unit in the file (ID starts with FIPS 33), to show which towns are included
    for n, lines in texts.items():
        if os.path.basename(n).startswith("Fin_PID"):
            nh = [l for l in lines if l.startswith("33")]
            open(f"{OUT}/cog2022_nh_units.txt", "w").write("\n".join(nh))
            log.append(f"CoG NH units in file: {len(nh)} (townships: {sum(1 for l in nh if l[2] == '3')})")
    for n, lines in texts.items():
        rows = [l for l in lines if any(l.lstrip(' "').startswith(i) for i in ids)]
        if rows: open(f"{OUT}/cog2022_rows_{os.path.basename(n)}.txt", "w").write("\n".join(rows))
        # small lookup files (e.g. item code descriptions) are kept whole
        if len(lines) < 3000 and not rows: open(f"{OUT}/cog2022_file_{os.path.basename(n)}.txt", "w").write("\n".join(lines))
except Exception as e:
    log.append(f"FAIL cog2022 {str(e)[:300]}")

open(f"{OUT}/fetch-log.txt", "w").write("\n".join(log) + "\n")
print("\n".join(log))
