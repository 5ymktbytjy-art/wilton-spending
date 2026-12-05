/* Wilton spending site: shared layout, data loading, charts and page renderers.
   All numbers come from the CSV files in /data. To update the site for a new
   year, edit those files (see PUBLISHING-GUIDE.md); this script does not need to change. */
(function () {
  "use strict";

  const NAV = [
    ["index.html", "Overview"],
    ["spending.html", "Spending"],
    ["savings.html", "Savings & projects"],
    ["sources.html", "Sources & method"],
    ["about.html", "About"],
  ];
  const CATS = ["General government", "Public safety", "Highways & streets", "Sanitation & water", "Culture & recreation", "Welfare, donations & debt"];
  const SVGNS = "http://www.w3.org/2000/svg";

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
    return { site, categories, departments, capital, reserves, trust };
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
    footer.innerHTML = `<div class="wrap"><p>Data last updated: ${esc(site.lastUpdated)}. Covers the town's annual reports for 2018 to ${site.latestYear}.</p><p>Not affiliated with the Town of Wilton. Found a mistake? See <a href="about.html#corrections">corrections</a>. Data files: <a href="sources.html#data">download</a>.</p></div>`;
    document.body.append(footer);
  }

  // ---------- chart helpers ----------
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

  // Horizontal bars: spent vs approved for one year
  function bvaChart(el, rows) {
    const W = 760, rowH = 46, m = { l: 180, r: 120, t: 6, b: 6 }, H = m.t + m.b + rows.length * rowH;
    const max = niceMax(Math.max(...rows.flatMap((r) => [r.b, r.a])));
    const { s, tip } = svg(el, W, H);
    s.setAttribute("aria-label", "Approved budget and actual spending by category");
    const x = (v) => m.l + (v / max) * (W - m.l - m.r);
    rows.forEach((r, i) => {
      const y0 = m.t + i * rowH + 10, bh = 20;
      n(s, "text", { x: m.l - 10, y: y0 + 14, "text-anchor": "end", class: "label-strong" }, r.c);
      n(s, "rect", { x: m.l, y: y0, width: W - m.l - m.r, height: bh, fill: "var(--grid)", opacity: 0.35, rx: 4 });
      n(s, "rect", { x: m.l, y: y0, width: Math.max(1, x(r.a) - m.l), height: bh, fill: "var(--s1)", rx: 4 });
      n(s, "line", { x1: x(r.b), x2: x(r.b), y1: y0 - 5, y2: y0 + bh + 5, stroke: "var(--ink)", "stroke-width": 2.5 });
      const diff = r.b - r.a;
      n(s, "text", { x: W - m.r + 10, y: y0 + 14 }, diff >= 0 ? `${short(diff)} unspent` : `${short(-diff)} over`);
      const hit = n(s, "rect", { class: "hit", x: 0, y: y0 - 8, width: W, height: rowH });
      hit.addEventListener("pointermove", (ev) => showTip(el, tip, ev, r.c, [["Approved", usd(r.b)], ["Spent", usd(r.a)], [diff >= 0 ? "Unspent" : "Over budget", usd(Math.abs(diff))], ["Source", r.src]]));
      hit.addEventListener("pointerleave", hideTip(tip));
    });
  }

  // Line chart with crosshair tooltip. series: [{name, color, dashed, pts:[{x,y,src}]}]
  function lineChart(el, series, label) {
    const W = 760, H = 280, m = { l: 60, r: 16, t: 14, b: 28 };
    const xs = [...new Set(series.flatMap((s) => s.pts.map((p) => p.x)))].sort();
    const max = niceMax(Math.max(...series.flatMap((s) => s.pts.map((p) => p.y))));
    const { s, tip } = svg(el, W, H);
    s.setAttribute("aria-label", label);
    const x = (v) => m.l + (xs.length === 1 ? 0 : ((v - xs[0]) / (xs[xs.length - 1] - xs[0])) * (W - m.l - m.r - 20)) + 10;
    const y = (v) => H - m.b - (v / max) * (H - m.t - m.b);
    yGrid(s, max, m.l, W - m.r, y);
    xs.forEach((v) => n(s, "text", { x: x(v), y: H - m.b + 18, "text-anchor": "middle" }, v));
    const cross = n(s, "line", { y1: m.t, y2: H - m.b, stroke: "var(--axis)", "stroke-width": 1, visibility: "hidden" });
    series.forEach((sr) => {
      n(s, "path", { d: sr.pts.map((p, i) => (i ? "L" : "M") + x(p.x) + "," + y(p.y)).join(""), fill: "none", stroke: sr.color, "stroke-width": 2, "stroke-dasharray": sr.dashed ? "5 4" : "", "stroke-linejoin": "round" });
      if (!sr.dashed) sr.pts.forEach((p) => n(s, "circle", { cx: x(p.x), cy: y(p.y), r: 4, fill: sr.color, stroke: "var(--surface)", "stroke-width": 2 }));
    });
    const last = series[0].pts[series[0].pts.length - 1];
    n(s, "text", { x: x(last.x), y: y(last.y) - 10, "text-anchor": "end", class: "label-strong" }, short(last.y));
    const hit = n(s, "rect", { class: "hit", x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b });
    hit.addEventListener("pointermove", (ev) => {
      const pt = s.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
      const lx = pt.matrixTransform(s.getScreenCTM().inverse()).x;
      const xv = xs.reduce((a, b) => (Math.abs(x(b) - lx) < Math.abs(x(a) - lx) ? b : a));
      cross.setAttribute("x1", x(xv)); cross.setAttribute("x2", x(xv)); cross.setAttribute("visibility", "visible");
      const rows = series.map((sr) => { const p = sr.pts.find((q) => q.x === xv); return [sr.name, p ? usd(p.y) : "n/a"]; });
      const src = series[0].pts.find((q) => q.x === xv);
      if (src && src.src) rows.push(["Source", src.src]);
      showTip(el, tip, ev, String(xv), rows);
    });
    hit.addEventListener("pointerleave", () => { cross.setAttribute("visibility", "hidden"); tip.style.display = "none"; });
  }

  // Paired columns: approved vs spent per year
  function pairedChart(el, rows) {
    const W = 760, H = 280, m = { l: 60, r: 10, t: 10, b: 28 };
    const max = niceMax(Math.max(...rows.flatMap((r) => [r.b, r.a])));
    const { s, tip } = svg(el, W, H);
    s.setAttribute("aria-label", "Capital spending approved versus spent by year");
    const y = (v) => H - m.b - (v / max) * (H - m.t - m.b);
    yGrid(s, max, m.l, W - m.r, y);
    const band = (W - m.l - m.r) / rows.length, bw = Math.min(26, band * 0.3);
    rows.forEach((r, i) => {
      const cx = m.l + band * i + band / 2;
      n(s, "path", { d: barPath(cx - bw - 1, y(r.b), bw, y(0) - y(r.b)), fill: "var(--muted)" });
      n(s, "path", { d: barPath(cx + 1, y(r.a), bw, y(0) - y(r.a)), fill: "var(--s1)" });
      n(s, "text", { x: cx, y: H - m.b + 18, "text-anchor": "middle" }, r.y);
      const hit = n(s, "rect", { class: "hit", x: cx - band / 2, y: m.t, width: band, height: H - m.t - m.b });
      hit.addEventListener("pointermove", (ev) => showTip(el, tip, ev, String(r.y), [["Approved", usd(r.b)], ["Spent", usd(r.a)], ["Not spent", usd(r.b - r.a)], ["Source", r.src]]));
      hit.addEventListener("pointerleave", hideTip(tip));
    });
  }

  // ---------- derived numbers ----------
  function yearTotals(categories) {
    const t = {};
    categories.forEach((r) => { const y = +r.year; t[y] = t[y] || { budget: 0, actual: 0 }; t[y].budget += +r.budget; t[y].actual += +r.actual; });
    return t;
  }
  const fill = (id, html) => { const e = document.getElementById(id); if (e) e.innerHTML = html; };

  // ---------- pages ----------
  const pages = {
    overview(d) {
      const { site } = d, L = site.latestYear, C = site.compareYear;
      const t = yearTotals(d.categories);
      const trust = Object.fromEntries(d.trust.map((r) => [+r.year_end, +r.balance]));
      const tYears = Object.keys(trust).map(Number).sort();
      const t0 = tYears[0], t1 = tYears[tYears.length - 1];
      const unspent = t[L].budget - t[L].actual;
      fill("lede", `In ${L} the town spent <b>${short(t[L].actual)}</b> on day-to-day operations, <b>${pct(t[L].actual / t[C].actual - 1)}</b> more than in ${C}, and left <b>${short(unspent)}</b> of its operating budget unspent. Money held in trust and capital reserve funds reached <b>${short(trust[t1])}</b> at the end of ${t1}, about <b>${(trust[t1] / trust[t0]).toFixed(1)} times</b> what it was at the end of ${t0}.`);
      const tsrc = (y) => cite((d.trust.find((r) => +r.year_end === y) || {}).source || "", site);
      fill("lede-src", `Sources: ${L} spending and budget: ${catSrc(d, L)}. ${C} spending: ${catSrc(d, C)}. Trust funds: end of ${t1}: ${tsrc(t1)}; end of ${t0}: ${tsrc(t0)}.`);
      fill("t-spent", short(t[L].actual)); fill("t-spent-n", `vs ${short(t[C].actual)} in ${C}` + srcLine(`${catSrc(d, L)}; ${catSrc(d, C)}`));
      fill("t-unspent", short(unspent)); fill("t-unspent-n", `of a ${short(t[L].budget)} operating budget (${pct(unspent / t[L].budget)})` + srcLine(catSrc(d, L)));
      fill("t-trust", short(trust[t1])); fill("t-trust-n", `up from ${short(trust[t0])} at end of ${t0}` + srcLine(`${tsrc(t1)}; ${tsrc(t0)}`));
      const cap = d.capital.find((r) => +r.year === L);
      if (cap) { fill("t-cap", short(+cap.actual)); fill("t-cap-n", `of ${short(+cap.budget)} approved for ${L}` + srcLine(cite(cap.source, site))); }
      stackedChart(document.getElementById("chart-stack"), d.categories, site);
      const ys = Object.keys(t).sort();
      fill("stack-src", "Sources, each year's budget summary: " + ys.map((y) => `<span class="nw">${y}: ${catSrc(d, y).replace(/^\d{4} Town Report, /, "").replace(/; \d{4} Town Report, /g, ", ")}</span>`).join(" · "));
      fill("stack-table", tableHTML(["Year", ...CATS, "Total", "Source"], ys.map((y) => [y, ...CATS.map((c) => { const r = d.categories.find((q) => q.year === y && q.category === c); return r ? usd(+r.actual) : ""; }), usd(t[y].actual), `<span class="src">${catSrc(d, y)}</span>`]), [false, ...CATS.map(() => true), true, false], true));
    },

    spending(d) {
      const { site } = d;
      const years = [...new Set(d.categories.map((r) => r.year))].sort().reverse();
      const sel = document.getElementById("year");
      sel.innerHTML = years.map((y) => `<option>${y}</option>`).join("");
      const drawYear = () => {
        const y = sel.value;
        const rows = CATS.map((c) => d.categories.find((r) => r.year === y && r.category === c)).filter(Boolean).map((r) => ({ c: r.category, b: +r.budget, a: +r.actual, src: r.source }));
        bvaChart(document.getElementById("chart-bva"), rows);
        const src = [...new Set(rows.map((r) => r.src))].join("; ");
        fill("bva-src", "Source: " + cite(src, site));
        fill("bva-2018", y === "2018" ? '<p class="note">The 2018 report is laid out differently from later years (ambulance and recycling were shown at full cost), so 2018 is not directly comparable.</p>' : "");
      };
      sel.addEventListener("change", drawYear); drawYear();

      const depts = [...new Set(d.departments.map((r) => r.department))];
      const ds = document.getElementById("dept");
      ds.innerHTML = depts.map((x) => `<option>${esc(x)}</option>`).join("");
      const drawDept = () => {
        const rows = d.departments.filter((r) => r.department === ds.value).sort((a, b) => a.year - b.year);
        lineChart(document.getElementById("chart-dept"), [
          { name: "Spent", color: "var(--s1)", pts: rows.map((r) => ({ x: +r.year, y: +r.actual, src: r.source })) },
          { name: "Approved", color: "var(--ink-2)", dashed: true, pts: rows.map((r) => ({ x: +r.year, y: +r.budget })) },
        ], `Approved budget and actual spending for ${ds.value}`);
        const notes = rows.filter((r) => r.note).map((r) => `<li><b>${r.year}:</b> ${esc(r.note)}</li>`).join("");
        fill("dept-note", (notes ? `<ul>${notes}</ul>` : "") + `<p class="src">Sources: ${rows.map((r) => cite(r.source, site)).join("; ")}</p>`);
      };
      ds.addEventListener("change", drawDept); drawDept();

      const tot = depts.map((x) => {
        const rs = d.departments.filter((r) => r.department === x);
        const b = rs.reduce((s, r) => s + +r.budget, 0), a = rs.reduce((s, r) => s + +r.actual, 0);
        return { x, b, a, u: b - a };
      }).sort((p, q) => q.u - p.u);
      fill("dept-table-src", "Sources, each year's budget summary: " + [...new Set(d.departments.map((r) => r.year))].sort().map((y) => `<span class="nw">${y}: ${cite((d.departments.find((r) => r.year === y) || {}).source || "", site)}</span>`).join(" · "));
      fill("dept-table", tableHTML(["Department", "Approved", "Spent", "Unspent", "Share unspent"], tot.map((r) => [r.x, usd(r.b), usd(r.a), usd(r.u), pct(r.u / r.b)]), [false, true, true, true, true]));
    },

    savings(d) {
      const { site } = d;
      lineChart(document.getElementById("chart-trust"), [{ name: "Balance", color: "var(--s1)", pts: d.trust.map((r) => ({ x: +r.year_end, y: +r.balance, src: r.source })) }], "Trust and capital reserve fund balances at year end");
      fill("trust-src", "Sources: " + d.trust.map((r) => `${r.year_end}: ${cite(r.source, site)}`).join("; "));
      fill("reserve-table", tableHTML(["Fund", "Balance, end of " + site.latestYear, "Source"],
        d.reserves.map((r) => [esc(r.fund), usd(+r.balance_2025), `<span class="src">${cite(r.source, site)}</span>`]), [false, true, false], true));
      const cap = d.capital.map((r) => ({ y: +r.year, b: +r.budget, a: +r.actual, src: r.source }));
      pairedChart(document.getElementById("chart-cap"), cap);
      fill("cap-src", "Sources: " + cap.map((r) => `<span class="nw">${r.y}: ${cite(r.src, site).replace(/^\d{4} Town Report, /, "")}</span>`).join(" · "));
      fill("cap-table", tableHTML(["Year", "Approved", "Spent", "Not spent", "Source"], cap.map((r) => [r.y, usd(r.b), usd(r.a), usd(r.b - r.a), `<span class="src">${cite(r.src, site)}</span>`]), [false, true, true, true, false], true));
    },

    sources(d) {
      const ys = Object.keys(d.site.reports).sort().reverse();
      fill("report-list", tableHTML(["Fiscal year", "Report", "Budget summary pages"],
        ys.map((y) => {
          const r = d.categories.filter((q) => q.year === y).map((q) => q.source);
          return [y, `<a href="${d.site.reports[y]}" target="_blank" rel="noopener">Annual Report of the Town Officers, ${y} (PDF)</a>`, `<span class="src">${cite([...new Set(r)].join("; "), d.site)}</span>`];
        }), [false, false, false], true));
    },
    about() {},
  };

  function tableHTML(head, rows, numCols, raw) {
    const cell = (v) => (raw ? v : esc(v));
    return `<div class="tw"><table><thead><tr>${head.map((h, i) => `<th${numCols[i] ? ' class="num"' : ""}>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v, i) => `<td${numCols[i] ? ' class="num"' : ""}>${cell(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  }

  // ---------- boot ----------
  load().then((d) => {
    layout(d.site);
    const page = document.body.dataset.page;
    (pages[page] || (() => {}))(d);
  }).catch((err) => {
    console.error(err);
    const m = document.querySelector("main .wrap") || document.body;
    const box = document.createElement("p");
    box.className = "load-error";
    box.innerHTML = "The data files could not be loaded. If you opened this file directly from your computer, browsers block that; view the published website instead, or see PUBLISHING-GUIDE.md for how to preview locally.";
    m.prepend(box);
  });
})();
