# Publishing and updating the Wilton spending website

This site is a plain static website: HTML pages, one stylesheet, one script, and the data in CSV files. It is hosted free on **GitHub Pages**. Visitors never need a GitHub account; they just visit the web address.

## One-time setup (about 10 minutes, done once)

You only need to do steps 1 to 3. Claude does the rest.

1. **Create a GitHub account** at https://github.com/signup (free plan is fine).
2. **Create an empty public repository** for the site:
   - Go to https://github.com/new
   - Repository name: `wilton-spending`
   - Choose **Public** (GitHub Pages is free only for public repositories)
   - Tick **Add a README file** (this lets Claude push to it right away)
   - Click **Create repository**
3. **Give Claude access:**
   - Connect GitHub to Claude: https://claude.ai/connect-github
   - Install the Claude GitHub App on the `wilton-spending` repository: https://github.com/apps/claude/installations/select_target (choose "Only select repositories" and pick `wilton-spending`)
   - Then tell Claude in the project thread: "GitHub is connected."

Claude then uploads the site and turns on GitHub Pages. The site will live at **https://wiltonspending.org** once the Dynu steps below are done.

## Your domain: wiltonspending.org (registered at Dynu)

The site already includes a `CNAME` file naming `wiltonspending.org`, so GitHub will know to answer for it. You only need to point the domain at GitHub in Dynu. It's safe to do this now; the address just shows a GitHub error page until the site is uploaded.

**In Dynu (about 5 minutes):**

1. Sign in at https://www.dynu.com and open the **Control Panel**.
2. Click **DDNS Services**, then click **wiltonspending.org**.
3. In the **IPv4 Address** box, type `185.199.108.153`. Leave **IPv6 Address** empty. Click **Save**.
4. On the same page, find **DNS Records** and add three more records, one at a time:
   - **Node Name:** leave empty · **Type:** A · **IPv4 Address:** `185.199.109.153`
   - **Node Name:** leave empty · **Type:** A · **IPv4 Address:** `185.199.110.153`
   - **Node Name:** leave empty · **Type:** A · **IPv4 Address:** `185.199.111.153`
5. Add one more record so `www.wiltonspending.org` also works:
   - **Node Name:** `www` · **Type:** CNAME · **Host Name:** `5ymktbytjy-art.github.io`
6. If Dynu shows any other A or CNAME record for the bare domain or for `www` (for example a web redirect or parking page), delete it.

Do **not** install the Dynu IP update client for this domain; it would overwrite the GitHub address with your home IP.

DNS changes usually take effect within an hour, sometimes up to a day. After the site is uploaded, Claude turns on **Enforce HTTPS** so visitors get the padlock (GitHub issues the certificate automatically, which can take another hour).

**Optional extra protection (recommended by GitHub):** verify the domain so nobody else can ever claim it on GitHub. On github.com, click your profile picture → **Settings** → **Pages** → **Add a domain**, type `wiltonspending.org`, and GitHub shows a TXT record. In Dynu add it under DNS Records with **Type:** TXT, the **Node Name** GitHub gives (starting `_github-pages-challenge`), and the **Text** value GitHub gives. Then click **Verify** on GitHub.

## Updating the site each year

Ask Claude in the project, for example: *"The 2026 town report is out, it's in the Wilton EOY Reports folder. Update the website."*

What changes (Claude does this):

| File | What to add |
|---|---|
| `reports/wilton-annual-report-2026.pdf` | The new report, so page links work |
| `data/site.json` | New `latestYear`, `lastUpdated`, and the new report's file name |
| `data/categories.csv` | Six rows for the new year (budget, actual, source page) |
| `data/departments.csv` | One row per department for the new year |
| `data/capital.csv`, `data/trust.csv` | One row for the new year |
| `data/reserves.csv` | Refresh balances |
| `about.html` | Add a line to the correction log if something was corrected |

Every chart, total and headline sentence is calculated from those files, so no page needs rewriting for a new year. Changes appear on the live site about a minute after Claude pushes them.

If you ever want to make a small fix yourself: open the file on github.com, click the pencil icon, edit, and click **Commit changes**.

## Adding your contact details

The About page has a placeholder for how residents can reach you about corrections. Tell Claude what to put there (for example an email address made just for this site).

## Previewing on your own computer (optional)

Browsers block a page opened straight from your files from reading the data files, so double-clicking `index.html` shows a "data could not be loaded" message. That's expected. To preview, open a terminal in the site folder and run `python3 -m http.server`, then visit http://localhost:8000. Or simply look at the live site.

## Before you share it widely

- Review every page once; the site lists figures from the reports only, with no commentary.
- The site says clearly it is independent and not a town publication. Keep that banner.

## Meetings page (agendas and minutes)

`meetings.html` links to the agendas and minutes the town posts on wiltonnh.gov. It never copies the town's files; every link opens the original.

- `data/meeting-folders.csv`: each board's Agendas and Minutes folder on the town site. Always shown.
- `data/meetings.csv`: one row per document (board, type, meeting date, title, link, date posted). The document search and filters appear only when this file has rows.
- `tools/collect_meetings.py`: fills `data/meetings.csv`. Run it with `python3 tools/collect_meetings.py`.
- `.github/workflows/update-meetings.yml`: runs the collector every Monday morning. If it finds new documents it opens a **pull request**; nothing goes live until you click **Merge** on it.

**Why the collector is switched off.** The town's site lists documents through a service that its `robots.txt` asks automated tools not to use. The collector follows that rule. It only runs if `tools/meetings-config.json` records written permission from the town (`"granted": true`, plus who gave it and the date). Until then the weekly job checks the rule, does nothing and changes nothing.

**One-time GitHub setting for the weekly pull requests** (only needed once permission is granted): on github.com open the repository, then **Settings → Actions → General**. Under **Workflow permissions** choose **Read and write permissions** and tick **Allow GitHub Actions to create and approve pull requests**, then **Save**.
