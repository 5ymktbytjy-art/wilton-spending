/* Wilton spending site: shared layout, data loading, charts and page renderers.
   All numbers come from the CSV files in /data. To update the site for a new
   year, edit those files (see PUBLISHING-GUIDE.md); this script does not need to change. */
(function () {
  "use strict";

  const NAV = [
    ["index.html", "Overview"],
    ["spending.html", "Spending"],
    ["savings.html", "Savings & projects"],
    ["meetings.html", "Meetings"],
    ["census.html", "Census data"],
    ["sources.html", "Sources & method"],
    ["about.html", "About"],
  ];
  const CATS = ["General government", "Public safety", "Highways & streets", "Sanitation & water", "Culture & recreation", "Welfare, donations & debt"];

  // ---------- formatting ----------
  const usd = (v) => (v < 0 ? "-$" : "$") + Math.round(Math.abs(v)).toLocaleString("en-US");
  const short = (v) => {
    const a = Math.abs(v), s = v < 0 ? "-" : "";
    if (a >= 1e6) return s + "$" + (a / 1e6).toFixed(a >= 1e7 ? 1 : 2) + "M";
    if (a >= 1e3) return s + "$" + Math.round(a / 1e3) + "K";
    return s + "$" + Math.round(a);
  };
  const tick = (v) => (v >= 1e6 ? "$" + +(v / 1e6).toFixed(1) + "M" : v >= 1e3 ? "$" + Math.round(v / 1e3) + "K" : "$" + v);
  const pct = (v) => (v * 100).toFixed(0) + "%";
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // ---------- CSV ----------
  function parseCSV(text) {
    const rows = []; let row = [], cell = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') q = false;
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(cell); cell = "";
        if (row.some((x) => x !== "")) rows.push(row);
        row = [];
      } else cell += c;
    }
    row.push(cell); if (row.some((x) => x !== "")) rows.push(row);
    const head = rows.shift().map((h) => h.trim());
    return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || "").trim()])));
  }

  async function load() {
    const get = (f) => fetch("data/" + f, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(f); return r.text(); });
    const [site, ...csv] = await Promise.all([
      get("site.json").then(JSON.parse),
      ...["categories.csv", "departments.csv", "capital.csv", "reserves.csv", "trust.csv"].map((f) => get(f).then(parseCSV)),
    ]);
    const [categories, departments, capital, reserves, trust] = csv;
    // optional: short factual notes from board minutes (data/minutes-notes.csv)
    const minutes = await fetch("data/minutes-notes.csv", { cache: "no-cache" }).then((r) => (r.ok ? r.text() : "")).then((t) => (t.trim() ? parseCSV(t) : [])).catch(() => []);
    return { site, categories, departments, capital, reserves, trust, minutes };
  }

  // ---------- "From the minutes" notes ----------
  // minutes column: "Select Board 2025-10-06 https://...; Budget Committee 2025-12-16 https://..."
  const MONTHS = ["Jan.", "Feb.", "Mar.", "Apr.", "May", "June", "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."];
  function minutesLinks(text) {
    return (text || "").split(";").map((p) => p.trim().match(/^(.+?)\s+(\d{4})-(\d\d)-(\d\d)\s+(https:\/\/\S+)$/)).filter(Boolean)
      .map(([, board, y, m, dd, url]) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(board)} minutes, ${MONTHS[+m - 1]} ${+dd}, ${y} (PDF)</a>`).join("; ");
  }
  function minutesBox(d, where, year) {
    // only rows checked against the minutes PDF (status "verified") are shown
    const rows = d.minutes.filter((r) => r.status === "verified" && r.where === where && (year == null || r.year === String(year)));
    if (!rows.length) return "";
    return `<div class="minutes"><h3>From the meeting minutes</h3><ul>${rows.map((r) =>
      `<li><b>${esc(r.topic)}${year == null ? ` (${esc(r.year)})` : ""}:</b> ${esc(r.note)}` +
      `<span class="cite">Source: ${minutesLinks(r.minutes)}${r.report_source ? "; " + cite(r.report_source, d.site) : ""}</span></li>`).join("")}</ul></div>`;
  }

  // ---------- citations: turn "2025 report PDF p22-23; 2024 p44" into links ----------
  function cite(text, site) {
    if (!text) return "";
    let year = null, prev = null;
    const out = [];
    text.split(";").forEach((part) => {
      part = part.trim();
      const y = part.match(/\b(20\d\d)\b/); if (y) year = y[1];
      const file = year && site.reports[year];
      const html = esc(part.replace(/report PDF/, "Town Report,")).replace(/\bp(\d+)(?:-(\d+))?/g, (m, a, b) =>
        file ? `<a href="${file}#page=${a}" target="_blank" rel="noopener" title="Open the ${year} town report at page ${a}">p.${a}${b ? "–" + b : ""}</a>` : m);
      // same report as the previous citation: list just the extra pages
      if (year === prev && out.length) out[out.length - 1] += ", " + html.replace(/^\d{4} Town Report, /, "").replace(/^\d{4} /, "");
      else out.push(html);
      prev = year;
    });
    return out.join("; ");
  }

  // budget-summary source pages for one year, as citation links
  const catSrc = (d, y) => cite([...new Set(d.categories.filter((r) => +r.year === +y).map((r) => r.source))].join("; "), d.site);
  const srcLine = (html) => `<span class="cite">Source: ${html}</span>`;

  // ---------- layout ----------
  function layout(site) {
    const here = (location.pathname.split("/").pop() || "index.html");
    const banner = document.createElement("div");
    banner.className = "draft-banner";
    banner.innerHTML = `<div class="wrap"><b>Independent resident analysis, not an official Town of Wilton publication.</b> Figures are copied from the town's annual reports and link to the page they came from. <a href="about.html">Read more</a></div>`;
    const header = document.createElement("header");
    header.className = "site";
    header.innerHTML = `<div class="wrap"><a class="brand" href="index.html">${esc(site.siteTitle)}</a><nav class="main" aria-label="Main">${NAV.map(([h, t]) => `<a href="${h}"${h === here ? ' aria-current="page"' : ""}>${t}</a>`).join("")}</nav></div>`;
    document.body.prepend(banner, header);
    const footer = document.createElement("footer");
    footer.className = "site";
    footer.innerHTML = `<div class="wrap"><p>Data last updated: ${esc(site.lastUpdated)}. Covers the town's annual reports for 2018 to ${site.latestYear}.</p><p>Not affiliated with the Town of Wilton. Found a mistake? ${site.correctionsForm ? `<a href="${esc(site.correctionsForm)}" target="_blank" rel="noopener">Report a correction anonymously</a>` : `See <a href="about.html#corrections">corrections</a>`}. Data files: <a href="sources.html#data">download</a>.</p></div>`;
    document.body.append(footer);
    const cl = document.getElementById("contact-line");
    if (cl && site.correctionsForm) cl.innerHTML = `<a class="btn" href="${esc(site.correctionsForm)}" target="_blank" rel="noopener">Report a correction</a><br><span class="sub">The form is anonymous: it does not ask for your name or email, and it does not record who sends it. You can leave contact details if you'd like a reply.</span>`;
  }

  // ---------- SVG helpers (color chart on the home page) ----------
  const SVGNS = "http://www.w3.org/2000/svg";
  function svg(el, w, h) {
    el.innerHTML = "";
    const s = document.createElementNS(SVGNS, "svg");
    s.setAttribute("viewBox", `0 0 ${w} ${h}`);
    s.setAttribute("role", "img");
    el.append(s);
    const tip = document.createElement("div"); tip.className = "tip"; el.append(tip);
    return { s, tip };
  }
  function n(parent, tag, attrs, text) {
    const e = document.createElementNS(SVGNS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    parent.append(e); return e;
  }
  function showTip(el, tip, ev, title, rows) {
    tip.innerHTML = `<b>${esc(title)}</b>` + rows.map(([k, v]) => `<div class="row"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join("");
    tip.style.display = "block";
    const r = el.getBoundingClientRect();
    let x = ev.clientX - r.left + 14, y = ev.clientY - r.top + 14;
    if (x + tip.offsetWidth > r.width) x = ev.clientX - r.left - tip.offsetWidth - 14;
    tip.style.left = Math.max(0, x) + "px"; tip.style.top = y + "px";
  }
  const hideTip = (tip) => () => { tip.style.display = "none"; };
  const niceMax = (v) => { const p = Math.pow(10, Math.floor(Math.log10(v))); const m = v / p; return ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((c) => m <= c)) * p; };
  function yGrid(g, max, x0, x1, y) {
    const lead = max / Math.pow(10, Math.floor(Math.log10(max)));
    const steps = { 1.5: 3, 3: 3, 6: 3, 2.5: 5, 5: 5, 10: 5 }[lead] || 4;
    const gg = n(g, "g", { class: "grid" });
    for (let i = 0; i <= steps; i++) {
      const v = (max / steps) * i, yy = y(v);
      if (i > 0) n(gg, "line", { x1: x0, x2: x1, y1: yy, y2: yy });
      n(g, "text", { x: x0 - 8, y: yy + 4, "text-anchor": "end" }, tick(v));
    }
    n(g, "line", { class: "baseline", x1: x0, x2: x1, y1: y(0), y2: y(0) });
  }
  // rounded-top bar path anchored to the baseline
  function barPath(x, y, w, h, r = 4) {
    r = Math.min(r, w / 2, h);
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
  }

  // Stacked columns: spending by category per year
  function stackedChart(el, data, site) {
    const years = [...new Set(data.map((r) => +r.year))].sort();
    const W = 760, H = 340, m = { l: 56, r: 10, t: 10, b: 28 };
    const totals = years.map((y) => data.filter((r) => +r.year === y).reduce((s, r) => s + +r.actual, 0));
    const max = niceMax(Math.max(...totals));
    const { s, tip } = svg(el, W, H);
    s.setAttribute("aria-label", "Stacked columns of actual operating spending by category for each year");
    const y = (v) => H - m.b - (v / max) * (H - m.t - m.b);
    yGrid(s, max, m.l, W - m.r, y);
    const band = (W - m.l - m.r) / years.length, bw = Math.min(56, band * 0.6);
    years.forEach((yr, i) => {
      const x = m.l + band * i + (band - bw) / 2;
      let acc = 0;
      CATS.forEach((c, ci) => {
        const r = data.find((d) => +d.year === yr && d.category === c); if (!r) return;
        const v = +r.actual, y0 = y(acc), y1 = y(acc + v);
        const top = ci === CATS.length - 1;
        const hgt = Math.max(0, y0 - y1 - (ci > 0 ? 2 : 0));
        const p = top ? n(s, "path", { d: barPath(x, y1, bw, hgt), fill: `var(--s${ci + 1})` })
                      : n(s, "rect", { x, y: y1, width: bw, height: hgt, fill: `var(--s${ci + 1})` });
        p.addEventListener("pointermove", (ev) => showTip(el, tip, ev, `${c}, ${yr}`, [["Spent", usd(v)], ["Approved", usd(+r.budget)], ["Share of year", pct(v / totals[i])], ["Source", r.source]]));
        p.addEventListener("pointerleave", hideTip(tip));
        acc += v;
      });
      n(s, "text", { x: x + bw / 2, y: y(totals[i]) - 6, "text-anchor": "middle", class: i === years.length - 1 ? "label-strong" : "" }, short(totals[i]));
      n(s, "text", { x: x + bw / 2, y: H - m.b + 18, "text-anchor": "middle" }, yr);
    });
  }

  // ---------- simple HTML charts (values always printed, no hovering needed) ----------
  const fill = (id, html) => { const e = document.getElementById(id); if (e) e.innerHTML = html; };
  const W = (v, max) => Math.max(0.5, (v / max) * 100).toFixed(2) + "%";

  // Horizontal bars: rows [{label, value, note, cls}]
  function hbars(rows, opts = {}) {
    const max = opts.max || Math.max(...rows.map((r) => r.value));
    return `<div class="hbars">${rows.map((r) => `
      <div class="hb">
        <div class="hb-l">${esc(r.label)}</div>
        <div class="hb-t"><span class="hb-b ${r.cls || ""}" style="width:${W(r.value, max)}"></span></div>
        <div class="hb-v"><b>${opts.fmt ? opts.fmt(r.value) : short(r.value)}</b>${r.note ? `<span>${r.note}</span>` : ""}</div>
      </div>`).join("")}</div>`;
  }

  // Approved vs spent pairs: rows [{label, b, a}]
  function pairs(rows) {
    const max = Math.max(...rows.flatMap((r) => [r.b, r.a]));
    return `<div class="pairs">${rows.map((r) => {
      const diff = r.b - r.a;
      const verdict = diff >= 0
        ? `<span class="tag under">${short(diff)} left unspent</span>`
        : `<span class="tag over">${short(-diff)} more than approved</span>`;
      return `<div class="pr">
        <div class="pr-l">${esc(r.label)}</div>
        <div class="pr-bars">
          <div class="pr-row"><span class="pr-k">Approved</span><span class="pr-t"><span class="hb-b muted" style="width:${W(r.b, max)}"></span></span><span class="pr-v">${short(r.b)}</span></div>
          <div class="pr-row"><span class="pr-k">Spent</span><span class="pr-t"><span class="hb-b" style="width:${W(r.a, max)}"></span></span><span class="pr-v"><b>${short(r.a)}</b></span></div>
        </div>
        <div class="pr-x">${verdict}<span class="pr-pct">${pct(r.a / r.b)} of budget spent</span></div>
      </div>`;
    }).join("")}</div>`;
  }

  // Vertical columns with the value printed on top: cols [{label, value, dim}]
  function columns(cols) {
    const max = Math.max(...cols.map((c) => c.value));
    return `<div class="cols">${cols.map((c, i) => `
      <div class="col${c.dim ? " dim" : ""}${i === cols.length - 1 ? " last" : ""}">
        <div class="col-v">${short(c.value)}</div>
        <div class="col-t"><span style="height:${Math.max(2, Math.round((c.value / max) * 200))}px"></span></div>
        <div class="col-l">${esc(c.label)}</div>
      </div>`).join("")}</div>` +
      `<div class="cols-alt">${hbars(cols.map((c) => ({ label: c.label, value: c.value, cls: c.dim ? "muted" : "" })))}</div>`;
  }

  function tableHTML(head, rows, numCols, raw) {
    const cell = (v) => (raw ? v : esc(v));
    return `<div class="tw"><table><thead><tr>${head.map((h, i) => `<th${numCols[i] ? ' class="num"' : ""}>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v, i) => `<td${numCols[i] ? ' class="num"' : ""}>${cell(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  }

  function yearTotals(categories) {
    const t = {};
    categories.forEach((r) => { const y = +r.year; t[y] = t[y] || { budget: 0, actual: 0 }; t[y].budget += +r.budget; t[y].actual += +r.actual; });
    return t;
  }
  const centsOf = (part, whole) => Math.round((part / whole) * 100);
  const yearSelect = (id, years, onChange, start) => {
    const sel = document.getElementById(id);
    sel.innerHTML = years.map((y) => `<option${+y === +start ? " selected" : ""}>${y}</option>`).join("");
    sel.addEventListener("change", () => onChange(sel.value)); onChange(sel.value);
  };

  // ---------- pages ----------
  const pages = {
    overview(d) {
      const { site } = d, L = site.latestYear, C = site.compareYear;
      const t = yearTotals(d.categories);
      const trust = Object.fromEntries(d.trust.map((r) => [+r.year_end, +r.balance]));
      const tYears = Object.keys(trust).map(Number).sort();
      const t0 = tYears[0], t1 = tYears[tYears.length - 1];
      const unspent = t[L].budget - t[L].actual;
      const tsrc = (y) => cite((d.trust.find((r) => +r.year_end === y) || {}).source || "", site);
      fill("lede", `In ${L} the town spent <b>${short(t[L].actual)}</b> on day-to-day operations, <b>${pct(t[L].actual / t[C].actual - 1)}</b> more than in ${C}, and left <b>${short(unspent)}</b> of its operating budget unspent. Money held in trust and capital reserve funds reached <b>${short(trust[t1])}</b> at the end of ${t1}, about <b>${(trust[t1] / trust[t0]).toFixed(1)} times</b> what it was at the end of ${t0}.`);
      const ks = document.querySelectorAll(".tile .k");
      [`Operating spending, ${L}`, `Budget left unspent, ${L}`, `Trust & reserve funds, end of ${t1}`, `Capital spending, ${L}`].forEach((txt, i) => { if (ks[i]) ks[i].textContent = txt; });
      fill("t-spent", short(t[L].actual)); fill("t-spent-n", `vs ${short(t[C].actual)} in ${C}` + srcLine(`${catSrc(d, L)}; ${catSrc(d, C)}`));
      fill("t-unspent", short(unspent)); fill("t-unspent-n", `of a ${short(t[L].budget)} operating budget (${pct(unspent / t[L].budget)})` + srcLine(catSrc(d, L)));
      fill("t-trust", short(trust[t1])); fill("t-trust-n", `up from ${short(trust[t0])} at end of ${t0}` + srcLine(`${tsrc(t1)}; ${tsrc(t0)}`));
      const cap = d.capital.find((r) => +r.year === L);
      if (cap) { fill("t-cap", short(+cap.actual)); fill("t-cap-n", `of ${short(+cap.budget)} approved for ${L}` + srcLine(cite(cap.source, site))); }

      // color chart: operating spending by category, each year
      const ys = Object.keys(t).sort();
      const top = CATS.map((c) => ({ c, v: +(d.categories.find((r) => +r.year === L && r.category === c) || {}).actual || 0 })).sort((a, b) => b.v - a.v)[0];
      fill("stack-take", `Spending grew from <b>${short(t[C].actual)}</b> in ${C} to <b>${short(t[L].actual)}</b> in ${L}. The largest piece in ${L} was <b>${esc(top.c.toLowerCase())}</b>: ${short(top.v)}, about ${centsOf(top.v, t[L].actual)}¢ of every operating dollar.`);
      stackedChart(document.getElementById("chart-stack"), d.categories, site);
      fill("stack-src", "Sources, each year's budget summary: " + ys.map((y) => `<span class="nw">${catSrc(d, y)}</span>`).join(" · "));
      fill("stack-table", tableHTML(["Year", ...CATS, "Total"], ys.map((y) => [y, ...CATS.map((c) => { const r = d.categories.find((q) => q.year === y && q.category === c); return r ? usd(+r.actual) : ""; }), `<b>${usd(t[y].actual)}</b>`]), [false, ...CATS.map(() => true), true], true));
    },

    spending(d) {
      const { site } = d, L = site.latestYear;
      const t = yearTotals(d.categories);
      const years = Object.keys(t).sort().reverse();
      yearSelect("share-year", years, (y) => {
        const rows = CATS.map((c) => d.categories.find((r) => r.year === y && r.category === c)).filter(Boolean)
          .map((r) => ({ label: r.category, value: +r.actual })).sort((a, b) => b.value - a.value);
        const tot = t[y].actual, top = rows[0];
        fill("share-take", `In ${y}, <b>${esc(top.label.toLowerCase())}</b> was the largest cost: <b>${short(top.value)}</b>, or about <b>${centsOf(top.value, tot)}¢ of every operating dollar</b>.`);
        fill("share-bars", hbars(rows.map((r) => ({ ...r, note: `${centsOf(r.value, tot)}¢ of each $1` }))));
        fill("share-total", `Total: <b>${usd(tot)}</b>`);
        fill("share-src", srcLine(catSrc(d, y)));
      }, L);
      yearSelect("year", years, (y) => {
        const rows = CATS.map((c) => d.categories.find((r) => r.year === y && r.category === c)).filter(Boolean).map((r) => ({ label: r.category, b: +r.budget, a: +r.actual }));
        const over = rows.filter((r) => r.a > r.b).map((r) => r.label.toLowerCase());
        fill("cat-take", `In ${y} the town spent <b>${short(t[y].actual)}</b> of the <b>${short(t[y].budget)}</b> approved (${pct(t[y].actual / t[y].budget)}).` + (over.length ? ` ${over.length === 1 ? "One category" : over.length + " categories"} spent more than approved: ${esc(over.join(", "))}.` : " No category spent more than approved."));
        fill("cat-pairs", pairs(rows));
        fill("cat-note", y === "2018" ? '<p class="note">The 2018 report is laid out differently from later years (ambulance and recycling were shown at full cost), so 2018 is not directly comparable.</p>' : "");
        fill("cat-src", srcLine(catSrc(d, y)));
      }, L);

      const ys = Object.keys(t).sort(), C = site.compareYear;
      fill("trend-take", `Operating spending went from <b>${short(t[C].actual)}</b> in ${C} to <b>${short(t[L].actual)}</b> in ${L}, an increase of <b>${short(t[L].actual - t[C].actual)}</b> (${pct(t[L].actual / t[C].actual - 1)}).`);
      fill("trend-cols", columns(ys.map((y) => ({ label: y, value: t[y].actual, dim: y === "2018" }))));
      fill("trend-table", tableHTML(["Year", "Approved", "Spent", "Left unspent"], ys.map((y) => [y, usd(t[y].budget), usd(t[y].actual), usd(t[y].budget - t[y].actual)]), [false, true, true, true]));
      fill("trend-minutes", minutesBox(d, "trend"));
      fill("trend-src", "Sources, each year's budget summary: " + ys.map((y) => `<span class="nw">${catSrc(d, y)}</span>`).join(" · "));

      const dYears = [...new Set(d.departments.map((r) => r.year))].sort().reverse();
      yearSelect("dyear", dYears, (y) => {
        const rows = d.departments.filter((r) => r.year === y).map((r) => ({ label: r.department, b: +r.budget, a: +r.actual })).sort((p, q) => q.a - p.a);
        fill("dept-take", `The largest department in ${y} was <b>${esc(rows[0].label)}</b>, which spent <b>${short(rows[0].a)}</b>.`);
        fill("dept-pairs", pairs(rows));
        const notes = d.departments.filter((r) => r.year === y && r.note).map((r) => `<li><b>${esc(r.department)}:</b> ${esc(r.note)}</li>`).join("");
        fill("dept-note", (notes ? `<ul class="sub">${notes}</ul>` : "") + minutesBox(d, "departments", y));
        fill("dept-src", srcLine(cite((d.departments.find((r) => r.year === y) || {}).source || "", site)));
      }, L);

      const depts = [...new Set(d.departments.map((r) => r.department))];
      const ds = document.getElementById("dept");
      ds.innerHTML = depts.map((x) => `<option>${esc(x)}</option>`).join("");
      const drawDept = () => {
        const rows = d.departments.filter((r) => r.department === ds.value).sort((a, b) => a.year - b.year);
        const f = rows[0], l = rows[rows.length - 1];
        fill("hist-take", `${esc(ds.value)} spent <b>${short(+f.actual)}</b> in ${f.year} and <b>${short(+l.actual)}</b> in ${l.year} (${(+l.actual >= +f.actual ? "+" : "") + pct(+l.actual / +f.actual - 1)}).`);
        fill("hist-pairs", pairs(rows.map((r) => ({ label: r.year, b: +r.budget, a: +r.actual }))));
        fill("hist-src", srcLine(rows.map((r) => cite(r.source, site)).join("; ")));
      };
      ds.addEventListener("change", drawDept); drawDept();

      const tot = depts.map((x) => {
        const rs = d.departments.filter((r) => r.department === x);
        const b = rs.reduce((s, r) => s + +r.budget, 0), a = rs.reduce((s, r) => s + +r.actual, 0);
        return { x, b, a, u: b - a };
      }).sort((p, q) => q.u - p.u);
      const first = dYears[dYears.length - 1], last = dYears[0];
      fill("dept-table", tableHTML(["Department", "Approved", "Spent", "Left unspent", "Share unspent"], tot.map((r) => [esc(r.x), usd(r.b), usd(r.a), usd(r.u), pct(r.u / r.b)]), [false, true, true, true, true], true));
      fill("dept-all", tableHTML(["Year", "Department", "Approved", "Spent", "Difference", "Source"], [...d.departments].sort((a, b) => a.department.localeCompare(b.department) || a.year - b.year).map((r) => [r.year, esc(r.department), usd(+r.budget), usd(+r.actual), usd(+r.budget - +r.actual), `<span class="src">${cite(r.source, site)}</span>`]), [false, false, true, true, true, false], true));
      fill("dept-table-h", `Unspent budget by department, ${first}–${last} combined`);
      fill("dept-table-src", "Sources, each year's budget summary: " + [...dYears].reverse().map((y) => `<span class="nw">${cite((d.departments.find((r) => r.year === y) || {}).source || "", site)}</span>`).join(" · "));
    },

    savings(d) {
      const { site } = d;
      const tr = d.trust.map((r) => ({ y: +r.year_end, v: +r.balance, src: r.source }));
      const f = tr[0], l = tr[tr.length - 1];
      fill("trust-take", `Trust and capital reserve funds grew from <b>${short(f.v)}</b> at the end of ${f.y} to <b>${short(l.v)}</b> at the end of ${l.y}, an increase of <b>${short(l.v - f.v)}</b>.`);
      fill("trust-cols", columns(tr.map((r) => ({ label: String(r.y), value: r.v }))));
      fill("trust-table", tableHTML(["Year end", "Balance", "Change from prior year", "Source"], tr.map((r, i) => [r.y, usd(r.v), i ? usd(r.v - tr[i - 1].v) : "", `<span class="src">${cite(r.src, site)}</span>`]), [false, true, true, false], true));
      fill("trust-src", "Sources: " + tr.map((r) => `<span class="nw">end of ${r.y}: ${cite(r.src, site)}</span>`).join(" · "));

      const res = d.reserves.map((r) => ({ label: r.fund, value: +r.balance_2025, src: r.source }));
      const resTot = res.reduce((s, r) => s + r.value, 0);
      fill("res-take", `These ${res.length} funds held <b>${short(resTot)}</b> at the end of ${site.latestYear}, about ${pct(resTot / l.v)} of all trust and reserve money.`);
      fill("res-bars", hbars(res, { fmt: usd }));
      fill("res-minutes", minutesBox(d, "reserves"));
      fill("res-src", srcLine([...new Set(res.map((r) => r.src))].map((s) => cite(s, site)).join("; ")));

      const cap = d.capital.map((r) => ({ label: r.year, b: +r.budget, a: +r.actual, src: r.source }));
      const cb = cap.reduce((s, r) => s + r.b, 0), ca = cap.reduce((s, r) => s + r.a, 0);
      fill("cap-take", `From ${cap[0].label} to ${cap[cap.length - 1].label}, voters approved <b>${short(cb)}</b> for capital items and <b>${short(ca)}</b> was spent (${pct(ca / cb)}).`);
      fill("cap-pairs", pairs([...cap].reverse()));
      fill("cap-table", tableHTML(["Year", "Approved", "Spent", "Difference", "Source"], cap.map((r) => [r.label, usd(r.b), usd(r.a), usd(r.b - r.a), `<span class="src">${cite(r.src, site)}</span>`]), [false, true, true, true, false], true));
      fill("cap-minutes", minutesBox(d, "capital"));
      fill("cap-src", "Sources: " + cap.map((r) => `<span class="nw">${cite(r.src, site)}</span>`).join(" · "));
    },

    sources(d) {
      const ys = Object.keys(d.site.reports).sort().reverse();
      fill("report-list", tableHTML(["Fiscal year", "Report", "Pages used for spending figures"],
        ys.map((y) => [y, `<a href="${d.site.reports[y]}" target="_blank" rel="noopener">Annual Report of the Town Officers, ${y} (PDF)</a>`, `<span class="src">${catSrc(d, y)}</span>`]), [false, false, false], true));
    },
    // ---------- census page: data/census.csv (+ data/govfin.csv for the Census of Governments) ----------
    async census(d) {
      const { site } = d;
      const opt = (f) => fetch("data/" + f, { cache: "no-cache" }).then((r) => (r.ok ? r.text() : "")).then((t) => (t.trim() ? parseCSV(t) : [])).catch(() => []);
      const [rows, gov] = await Promise.all([opt("census.csv"), opt("govfin.csv")]);
      const num = (r) => {
        const v = +r.value, m = r.moe ? +r.moe : null;
        const f = r.unit === "dollars" ? usd : r.unit === "percent" ? (x) => x.toFixed(1) + "%" : r.unit === "years" || r.unit === "number" ? (x) => x.toFixed(1) : (x) => Math.round(x).toLocaleString("en-US");
        return { v: f(v), m: m == null ? "" : "±" + (r.unit === "dollars" ? usd(m) : r.unit === "percent" ? m.toFixed(1) + " pts" : r.unit === "count" ? Math.round(m).toLocaleString("en-US") : m.toFixed(1)) };
      };
      const srcOf = (r) => `<a href="${esc(r.source_url)}" target="_blank" rel="noopener">${esc(r.source_name)}</a>` +
        (r.official_url ? ` · <a href="${esc(r.official_url)}" target="_blank" rel="noopener">data.census.gov table ${esc(r.table)}</a>` : "");
      const drafts = rows.filter((r) => r.status !== "official").length + gov.filter((r) => r.status && r.status !== "official").length;
      if (drafts) fill("census-status", `<p class="note"><b>Draft:</b> ${drafts} figure${drafts === 1 ? " is" : "s are"} copied from sites that republish Census Bureau data and still need${drafts === 1 ? "s" : ""} checking against data.census.gov. They are marked "draft" below.</p>`);
      const tag = (r) => (r.status === "official" ? "" : ' <span class="tag">draft</span>');

      ["people", "income", "housing"].forEach((g) => {
        const rs = rows.filter((r) => r.group === g);
        fill(g + "-table", rs.length ? tableHTML(["Measure", "Figure", "Margin of error", "Period", "Source"],
          rs.map((r) => { const x = num(r); return [esc(r.label) + tag(r), `<b>${x.v}</b>`, x.m, esc(r.period), `<span class="src">${srcOf(r)}</span>`]; }),
          [false, true, true, false, false], true) : '<p class="sub">No figures added yet.</p>');
      });

      const pick = (label) => rows.find((r) => r.label === label);
      const tiles = [["Population", "Population, 2020 Census"], ["Median household income", "Median household income"], ["Median value of owner-occupied homes", "Median home value (owner-occupied)"], ["Median age", "Median age"]]
        .map(([l, k]) => { const r = pick(l); if (!r) return ""; const x = num(r);
          return `<div class="tile"><div class="k">${esc(k)}</div><div class="v">${x.v}</div><div class="n">${esc(r.period)}${x.m ? ", " + x.m : ""}${tag(r)}<span class="cite">Source: ${srcOf(r)}</span></div></div>`; }).join("");
      fill("census-tiles", tiles);

      const pop = pick("Population");
      const t = yearTotals(d.categories), ys = Object.keys(t).sort();
      if (pop && ys.length) {
        const P = +pop.value, L = ys[ys.length - 1], F = ys[0];
        const per = (y) => t[y].actual / P;
        fill("pr-take", `Operating spending in ${L} was <b>${usd(t[L].actual)}</b>. Divided by the 2020 Census population of <b>${P.toLocaleString("en-US")}</b>, that is <b>${usd(per(L))} per resident</b>${F !== L ? `, compared with ${usd(per(F))} in ${F}` : ""}.`);
        fill("pr-bars", hbars(ys.map((y) => ({ label: y, value: per(y), cls: y === "2018" ? "muted" : "" })), { fmt: usd }));
        fill("pr-table", tableHTML(["Year", "Operating spending", "2020 Census population", "Per resident", "Spending source"],
          ys.map((y) => [y, usd(t[y].actual), P.toLocaleString("en-US"), `<b>${usd(per(y))}</b>`, `<span class="src">${catSrc(d, y)}</span>`]), [false, true, true, true, false], true));
        fill("pr-note", `Every year is divided by the same 2020 Census count. Spending is not adjusted for inflation.${ys.includes("2018") ? " 2018 (gray) is not directly comparable; see the Spending page." : ""}`);
        fill("pr-src", srcLine(`spending: each year's budget summary (links in the table above); population: ${srcOf(pop)}`));
      }

      if (!gov.length) {
        fill("govfin-body", '<p class="note">Not yet added. The figures will come from the Census Bureau\'s <a href="https://www.census.gov/data/datasets/2022/econ/local/public-use-datasets.html" target="_blank" rel="noopener">2022 Individual Unit File</a> for local governments.</p>');
      } else {
        const sect = (c) => gov.filter((r) => r.category === c);
        const sum = (c) => sect(c).reduce((a, r) => a + +r.amount, 0);
        const imp = gov.filter((r) => r.census_flag === "imputed").length;
        const t22 = t["2022"];
        const intro = `<p class="take">The Census Bureau's file lists <b>${usd(sum("Revenue"))}</b> of general revenue and <b>${usd(sum("Spending"))}</b> of spending for the Town of Wilton in 2022.` +
          (t22 ? ` For comparison, the town's 2022 report shows <b>${usd(t22.actual)}</b> of operating spending (${catSrc(d, 2022)}).` : "") + `</p>` +
          (imp ? `<p class="note"><b>${imp === gov.length ? "All" : imp + " of the"} ${gov.length} figures for Wilton are marked "imputed"</b> in the Census Bureau's file. The file's technical documentation lists each figure's flag as Reported, Imputed, Analyst correction, Unknown or Not applicable; "imputed" figures were estimated by the Bureau rather than reported. The Bureau rounds every amount to the nearest $1,000.</p>` : "");
        fill("govfin-body", intro + ["Revenue", "Spending", "Debt"].filter((c) => sect(c).length).map((c) => {
          const rs = sect(c).map((r) => ({ label: r.item, value: +r.amount })).sort((a, b) => b.value - a.value);
          return `<h3>${c}${c === "Debt" ? "" : ": " + usd(sum(c))}</h3>` + hbars(rs, { fmt: usd }) +
            `<details><summary>See the ${c.toLowerCase()} figures with their Census item codes</summary>` +
            tableHTML(["Item", "Amount", "Census item code", "Census flag", "Per resident"], [...sect(c)].sort((a, b) => b.amount - a.amount).map((r) => [esc(r.item), usd(+r.amount), esc(r.item_code), esc(r.census_flag || ""), pop ? usd(+r.amount / +pop.value) : ""]), [false, true, false, false, true], true) + "</details>";
        }).join("") + `<p class="src">${srcLine([...new Set(gov.map((r) => `<a href="${esc(r.source_url)}" target="_blank" rel="noopener">${esc(r.source_name)}</a>`))].join("; ") +
          ` (<a href="https://www.census.gov/data/datasets/2022/econ/local/public-use-datasets.html" target="_blank" rel="noopener">dataset page</a>; <a href="https://github.com/5ymktbytjy-art/wilton-spending/tree/main/census-raw" target="_blank" rel="noopener">Wilton's rows and the technical documentation</a>). Per resident uses the 2020 Census population.`)}</p>`);
      }
    },
    about() {},
    meetings(d) { renderMeetings(d.site); },
  };

  // ---------- meetings page: short summaries of each board's latest minutes (data/minutes-summaries.json) ----------
  async function renderBriefs() {
    let d;
    try { d = await fetch("data/minutes-summaries.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)); } catch (e) { d = null; }
    if (!d || !d.summaries || !d.summaries.length) return;
    const fmt = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
    const list = (items) => `<ul>${items.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`;
    document.getElementById("brief-note").textContent = d.note || "";
    document.getElementById("briefs").innerHTML = d.summaries.map((s) => `<article class="brief">
      <h3>${esc(s.board)}</h3>
      <p class="brief-meta">Meeting of ${esc(fmt(s.date))}${s.status ? ` · <span class="tag">${esc(s.status)}</span>` : ""}</p>
      ${s.points && s.points.length ? list(s.points) : ""}
      ${s.votes && s.votes.length ? `<p class="brief-k">Votes</p>${list(s.votes)}` : `<p class="brief-k">No votes recorded.</p>`}
      ${s.next ? `<p class="brief-meta">Next meeting: ${esc(s.next)}</p>` : ""}
      <p class="src">Source: <a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)} (PDF, wiltonnh.gov)</a></p>
    </article>`).join("");
    document.getElementById("brief-card").hidden = false;
  }

  // ---------- meetings page: links to the town's posted agendas and minutes ----------
  // data/meeting-folders.csv: one row per board folder on wiltonnh.gov (always shown)
  // data/meetings.csv: one row per document, written by tools/collect_meetings.py (may be empty)
  async function renderMeetings(site) {
    const get = (f) => fetch("data/" + f, { cache: "no-cache" }).then((r) => (r.ok ? r.text() : "")).then((t) => (t.trim() ? parseCSV(t) : []));
    const [folders, docs] = await Promise.all([get("meeting-folders.csv"), get("meetings.csv")]);
    renderBriefs();
    const fmtDate = (iso) => (iso ? new Date(iso + "T12:00:00").toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }) : "");
    const ext = (u) => `<a href="${esc(u.url)}" target="_blank" rel="noopener">${esc(u.text)}</a>`;

    // folder directory
    const boards = [...new Set(folders.map((f) => f.board))].sort();
    const fl = (b, k) => { const f = folders.find((x) => x.board === b && x.kind === k); return f ? ext({ url: f.url, text: k }) : "<span class=\"sub\">no folder</span>"; };
    document.getElementById("folders-table").innerHTML = tableHTML(["Board or committee", "Agendas", "Minutes"], boards.map((b) => [esc(b), fl(b, "Agendas"), fl(b, "Minutes")]), [false, false, false], true);

    if (!docs.length) return;
    const card = document.getElementById("docs-card");
    card.hidden = false;
    const $ = (id) => document.getElementById(id);
    [...new Set(docs.map((r) => r.board))].sort().forEach((b) => $("f-board").insertAdjacentHTML("beforeend", `<option>${esc(b)}</option>`));
    const dateOf = (r) => r.meeting_date || r.posted;
    const LIMIT = 200;

    // filters live in the address (?board=...&kind=...) so a filtered view can be shared
    const qs = new URLSearchParams(location.search);
    const ids = { board: "f-board", kind: "f-kind", from: "f-from", to: "f-to", q: "f-q" };
    for (const k in ids) if (qs.get(k)) $(ids[k]).value = qs.get(k);

    function draw() {
      const v = Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, $(id).value.trim()]));
      const q = v.q.toLowerCase();
      const rows = docs.filter((r) => (!v.board || r.board === v.board) && (!v.kind || r.kind === v.kind) &&
        (!v.from || dateOf(r) >= v.from) && (!v.to || dateOf(r) <= v.to) && (!q || r.title.toLowerCase().includes(q)));
      const shown = rows.slice(0, LIMIT);
      $("docs-count").textContent = `Showing ${shown.length.toLocaleString("en-US")} of ${rows.length.toLocaleString("en-US")} matching documents (${docs.length.toLocaleString("en-US")} in all).`;
      $("docs-table").innerHTML = rows.length
        ? tableHTML(["Meeting date", "Board", "Type", "Document (opens on wiltonnh.gov)", "Posted"], shown.map((r) => [
            r.meeting_date ? fmtDate(r.meeting_date) : "<span class=\"sub\">not in title</span>",
            esc(r.board), esc(r.kind === "Agendas" ? "Agenda" : "Minutes"),
            ext({ url: r.url, text: r.title }) + (r.folder_url ? ` <a class="src" href="${esc(r.folder_url)}" target="_blank" rel="noopener">folder</a>` : ""),
            fmtDate(r.posted)]), [false, false, false, false, false], true)
        : "<p>No documents match these filters.</p>";
      $("docs-more").textContent = rows.length > LIMIT ? `Only the newest ${LIMIT} are listed. Narrow the board or dates to see older documents.` : "";
      const p = new URLSearchParams(); for (const k in v) if (v[k]) p.set(k, v[k]);
      try { history.replaceState(null, "", location.pathname + (p.toString() ? "?" + p : "")); } catch (e) { /* address bar not available */ }
    }
    Object.values(ids).forEach((id) => $(id).addEventListener("input", draw));
    $("f-reset").addEventListener("click", () => { Object.values(ids).forEach((id) => ($(id).value = "")); draw(); });
    draw();
    $("docs-src").innerHTML = `Source: document folders on the <a href="https://www.wiltonnh.gov/government/minutes_and_agendas" target="_blank" rel="noopener">Town of Wilton website</a>${site.meetingsUpdated ? `, list last checked ${esc(site.meetingsUpdated)}` : ""}. Meeting dates are read from each document's title; "Posted" is the date the town uploaded it. If a date looks wrong, the town's document is the authority.`;
  }

  // ---------- boot ----------
  // ---------- year range: "#from-2022-to-2025" in the address, shared across pages ----------
  // Default view: site.json "defaultFromYear" (2018) through the newest year, unless the address names a range.
  function readRange(all, site) {
    const lo = all[0], hi = all[all.length - 1];
    const df = all.includes(+site.defaultFromYear) ? +site.defaultFromYear : lo;
    const m = location.hash.match(/^#from-(\d{4})-to-(\d{4})$/);
    let f = m ? +m[1] : df, t = m ? +m[2] : hi;
    if (!all.includes(f) || !all.includes(t) || f >= t) { f = df; t = hi; }
    return { f, t, lo, hi, df, isDefault: f === df && t === hi };
  }
  function applyRange(d, r) {
    const inR = (y) => +y >= r.f && +y <= r.t;
    d.categories = d.categories.filter((x) => inR(x.year));
    d.departments = d.departments.filter((x) => inR(x.year));
    d.capital = d.capital.filter((x) => inR(x.year));
    d.trust = d.trust.filter((x) => +x.year_end >= r.f - 1 && +x.year_end <= r.t); // balance at the end of the year before the range starts
    d.site.latestYear = r.t;
    d.site.compareYear = r.f;
  }
  function rangeBar(all, r) {
    const bar = document.createElement("div");
    bar.className = "rangebar";
    const opts = (sel) => all.map((y) => `<option${y === sel ? " selected" : ""}>${y}</option>`).join("");
    bar.innerHTML = `<div class="wrap"><span class="rb-k">Showing years</span>
      <label class="vh" for="rb-from">From</label><select id="rb-from">${opts(r.f)}</select>
      <span>to</span>
      <label class="vh" for="rb-to">To</label><select id="rb-to">${opts(r.t)}</select>
      <span class="rb-presets">${[["Last year to this year", r.hi - 1, r.hi], ["Last 4 years", Math.max(r.lo, r.hi - 3), r.hi], ["All years", r.lo, r.hi]]
        .map(([t, f, to]) => `<button type="button" data-f="${f}" data-t="${to}"${f === r.f && to === r.t ? ' aria-pressed="true"' : ""}>${t}</button>`).join("")}</span></div>`;
    const go = (f, t, changed) => {
      f = +f; t = +t;
      if (f >= t) {
        if (changed === "to") { f = Math.max(r.lo, t - 1); t = f + 1; }
        else { t = Math.min(r.hi, f + 1); f = t - 1; }
      }
      const h = `from-${f}-to-${t}`;
      location.hash = h; location.reload();
    };
    bar.querySelector("#rb-from").addEventListener("change", (e) => go(e.target.value, bar.querySelector("#rb-to").value, "from"));
    bar.querySelector("#rb-to").addEventListener("change", (e) => go(bar.querySelector("#rb-from").value, e.target.value, "to"));
    bar.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => go(b.dataset.f, b.dataset.t)));
    document.querySelector("header.site").after(bar);
    // keep the chosen range when moving between pages
    if (!r.isDefault) document.querySelectorAll('nav.main a, .cards-links a, main a[href$=".html"]').forEach((a) => { a.href = a.getAttribute("href") + `#from-${r.f}-to-${r.t}`; });
  }

  load().then((d) => {
    layout(d.site);
    const page = document.body.dataset.page;
    if (["overview", "spending", "savings"].includes(page)) {
      const all = [...new Set(d.categories.map((x) => +x.year))].sort();
      const r = readRange(all, d.site);
      applyRange(d, r);
      rangeBar(all, r);
      document.querySelectorAll("[data-year]").forEach((e) => { const y = +e.dataset.year; if (y < r.f || y > r.t) e.hidden = true; });
      window.addEventListener("hashchange", () => { const n = readRange(all, d.site); if (n.f !== r.f || n.t !== r.t) location.reload(); });
    }
    (pages[page] || (() => {}))(d);
  }).catch((err) => {
    console.error(err);
    const m = document.querySelector("main .wrap") || document.body;
    const box = document.createElement("p");
    box.className = "load-error";
    box.textContent = "The data files could not be loaded. If you opened this file directly from your computer, browsers block that; view the published website instead, or see PUBLISHING-GUIDE.md for how to preview locally.";
    m.prepend(box);
  });
})();
