// A chart drawn from its data (format/SPEC.md, Charts), 2026-12-06. In the file it is
//   <figure class="chart" data-chart="bar" data-x="Year" data-y="Students">
//     <figcaption>Students per year</figcaption>
//     <table> the first row the series' names (its first cell empty), each row below a category: its name, then a number per series </table>
//   </figure>
// data-chart: bar (side by side), stacked (one on another), line, pie (the first series, a slice per category).
// Drawn here as an SVG in the theme's colours (--chart-1 … --chart-6, deck.css) with its axes, their labels and a
// legend; the table stays in the page for those who read it rather than see it. No library. Loaded only for a talk
// that has a chart, and by the editor (theme/deck.js); an exported file holds it when a slide has one.
window.SlideCharts = (() => {
  const KINDS = ["bar", "stacked", "line", "pie"];
  const SVG = "http://www.w3.org/2000/svg";
  const FLOW = [800, 480]; // (a chart that the layout places: drawn at this size, then scaled to its room)
  const TICK = 18, LABEL = 20;

  // "1 234", "1,234.5", "-3", "2e3" → a number; anything else (an empty cell) null.
  function number(text) {
    const t = String(text == null ? "" : text).trim().replace(/[\s ]/g, "").replace(/,(?=\d{3}(\D|$))/g, "");
    return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t) ? parseFloat(t) : null;
  }

  // The chart's data: { kind, title, x, y, categories: [name], series: [{ name, values: [number | null] }] }.
  function read(figure) {
    const table = figure.querySelector("table");
    const rows = table ? [...table.rows].map((tr) => [...tr.cells].map((c) => c.textContent.trim())) : [];
    const head = rows[0] || [];
    const body = rows.slice(1);
    const caption = figure.querySelector("figcaption");
    return {
      kind: KINDS.includes(figure.getAttribute("data-chart")) ? figure.getAttribute("data-chart") : "bar",
      title: caption ? caption.textContent.trim() : "",
      x: figure.getAttribute("data-x") || "", y: figure.getAttribute("data-y") || "",
      categories: body.map((r) => r[0] || ""),
      series: head.slice(1).map((name, k) => ({ name, values: body.map((r) => number(r[k + 1])) })),
    };
  }

  // The figure's HTML for the data (the editor writes it): plain, readable, one cell a line.
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function html(data, style = "") {
    const attrs = [`class="chart"`, `data-chart="${KINDS.includes(data.kind) ? data.kind : "bar"}"`, data.x ? `data-x="${esc(data.x)}"` : "", data.y ? `data-y="${esc(data.y)}"` : "", style ? `style="${esc(style)}"` : ""].filter(Boolean);
    const cell = (tag, v) => `<${tag}>${esc(v == null ? "" : v)}</${tag}>`;
    const head = "      <tr>" + cell("th", "") + data.series.map((s) => cell("th", s.name)).join("") + "</tr>";
    const rows = data.categories.map((c, i) => "      <tr>" + cell("th", c) + data.series.map((s) => cell("td", s.values[i] == null ? "" : s.values[i])).join("") + "</tr>");
    return [`<figure ${attrs.join(" ")}>`, ...(data.title ? [`  <figcaption>${esc(data.title)}</figcaption>`] : []), "  <table>", "    <thead>", head, "    </thead>", "    <tbody>", ...rows, "    </tbody>", "  </table>", "</figure>"].join("\n");
  }

  // A round step for an axis: 1, 2, 2.5 or 5 times a power of ten, about `count` steps over the range.
  function step(range, count) {
    const raw = range / Math.max(1, count), power = Math.pow(10, Math.floor(Math.log10(raw || 1)));
    return power * ([1, 2, 2.5, 5, 10].find((m) => m * power >= raw) || 10);
  }
  const shown = (v) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(v);
  const colour = (k) => `var(--chart-${(k % 6) + 1})`;

  function el(tag, attrs, text) {
    const e = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
    if (text !== undefined) e.textContent = text;
    return e;
  }
  const words = (attrs, text) => el("text", { fill: "var(--text)", ...attrs }, text);

  // The size it is drawn at, in slide px: a figure placed by hand its own box less its caption; one the layout places FLOW.
  // The box is its wrapper's, <div class="el el-chart" style="…"> (format 2.0).
  function sizeOf(figure, captioned) {
    const holder = figure.parentElement && figure.parentElement.classList.contains("el-chart") ? figure.parentElement : null;
    const style = (holder && holder.getAttribute("style")) || "";
    const px = (name) => { const m = style.match(new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([\\d.]+)px`)); return m ? parseFloat(m[1]) : null; };
    const w = px("width"), h = px("height");
    if (!w || !h) return { w: FLOW[0], h: FLOW[1], flow: true };
    return { w, h: Math.max(80, h - (captioned ? 52 : 0)), flow: false };
  }

  function draw(figure) {
    for (const old of figure.querySelectorAll(":scope > svg.chart-drawn")) old.remove();
    const data = read(figure);
    const { w, h, flow } = sizeOf(figure, !!data.title);
    const svg = el("svg", { class: "chart-drawn", viewBox: `0 0 ${w} ${h}`, role: "img", "aria-label": data.title || "A chart", preserveAspectRatio: "xMidYMid meet" });
    figure.classList.toggle("chart-flow", flow);
    if (data.kind === "pie") pie(svg, data, w, h); else axes(svg, data, w, h);
    const caption = figure.querySelector(":scope > figcaption");
    figure.insertBefore(svg, caption ? caption.nextSibling : figure.firstChild);
    return svg;
  }

  // The legend: a swatch and a name each, in a row from the left (bars and lines) or a column (a pie's, at its right).
  function legend(svg, names, x, y, column) {
    let at = x;
    names.forEach((name, k) => {
      const top = column ? y + k * (LABEL + 12) : y;
      svg.append(el("rect", { x: column ? x : at, y: top - 14, width: 16, height: 16, rx: 3, style: `fill: ${colour(k)}` }));
      svg.append(words({ x: (column ? x : at) + 24, y: top, "font-size": LABEL }, name));
      at += 24 + 12 + Math.max(2, name.length) * LABEL * 0.55 + 20;
    });
  }

  function axes(svg, data, w, h) {
    const n = data.categories.length, many = data.series.length;
    const stacked = data.kind === "stacked";
    const values = data.series.flatMap((s) => s.values).filter((v) => v !== null);
    let top = Math.max(0, ...values), bottom = Math.min(0, ...values);
    if (stacked) {
      const sums = data.categories.map((_, i) => data.series.reduce((t, s) => t + Math.max(0, s.values[i] || 0), 0));
      const lows = data.categories.map((_, i) => data.series.reduce((t, s) => t + Math.min(0, s.values[i] || 0), 0));
      top = Math.max(0, ...sums); bottom = Math.min(0, ...lows);
    }
    if (top === bottom) top = bottom + 1;
    const by = step(top - bottom, 5);
    top = Math.ceil(top / by) * by; bottom = Math.floor(bottom / by) * by;
    const ticks = [];
    for (let v = bottom; v <= top + by / 2; v += by) ticks.push(Math.round(v / by) * by);
    const tickWide = Math.max(...ticks.map((t) => shown(t).length)) * TICK * 0.58;
    const left = 12 + (data.y ? LABEL + 14 : 0) + tickWide + 10, right = 16;
    const head = many > 1 ? LABEL + 22 : 10, foot = TICK + 18 + (data.x ? LABEL + 14 : 0);
    const plotW = Math.max(40, w - left - right), plotH = Math.max(40, h - head - foot);
    const Y = (v) => head + plotH - ((v - bottom) / (top - bottom)) * plotH;
    // The lines across at each step, and their numbers.
    for (const t of ticks) {
      svg.append(el("line", { x1: left, x2: left + plotW, y1: Y(t), y2: Y(t), style: `stroke: var(--muted); stroke-opacity: ${t === 0 ? 0.9 : 0.3}`, "stroke-width": t === 0 ? 2 : 1 }));
      svg.append(words({ x: left - 10, y: Y(t) + TICK * 0.35, "font-size": TICK, "text-anchor": "end", style: "fill: var(--muted)" }, shown(t)));
    }
    const band = plotW / Math.max(1, n);
    data.categories.forEach((c, i) => svg.append(words({ x: left + band * (i + 0.5), y: head + plotH + TICK + 8, "font-size": TICK, "text-anchor": "middle" }, c)));
    if (data.kind === "line") {
      data.series.forEach((s, k) => {
        const points = s.values.map((v, i) => (v === null ? null : [left + band * (i + 0.5), Y(v)]));
        let run = [];
        const flush = () => { if (run.length > 1) svg.append(el("polyline", { points: run.map((p) => p.join(",")).join(" "), fill: "none", "stroke-width": 4, "stroke-linejoin": "round", style: `stroke: ${colour(k)}` })); run = []; };
        for (const p of points) { if (p) run.push(p); else flush(); }
        flush();
        for (const p of points.filter(Boolean)) svg.append(el("circle", { cx: p[0], cy: p[1], r: 5, style: `fill: ${colour(k)}` }));
      });
    } else {
      const group = band * 0.72, one = stacked ? group : group / Math.max(1, many);
      data.categories.forEach((_, i) => {
        let up = 0, down = 0;
        data.series.forEach((s, k) => {
          const v = s.values[i];
          if (v === null) return;
          let from = 0, to = v;
          if (stacked) { if (v >= 0) { from = up; up += v; to = up; } else { from = down; down += v; to = down; } }
          const x = left + band * i + (band - group) / 2 + (stacked ? 0 : k * one);
          const y1 = Y(Math.max(from, to)), y2 = Y(Math.min(from, to));
          svg.append(el("rect", { x, y: y1, width: Math.max(1, one - (stacked ? 0 : 2)), height: Math.max(0, y2 - y1), style: `fill: ${colour(k)}` }));
        });
      });
    }
    if (data.y) svg.append(words({ x: 0, y: 0, "font-size": LABEL, "text-anchor": "middle", transform: `translate(${12 + LABEL * 0.8} ${head + plotH / 2}) rotate(-90)` }, data.y));
    if (data.x) svg.append(words({ x: left + plotW / 2, y: h - 8, "font-size": LABEL, "text-anchor": "middle" }, data.x));
    if (many > 1) legend(svg, data.series.map((s) => s.name), left, LABEL, false);
  }

  function pie(svg, data, w, h) {
    const s = data.series[0] || { values: [] };
    const parts = data.categories.map((c, i) => [c, Math.max(0, s.values[i] || 0), i]).filter((p) => p[1] > 0);
    const total = parts.reduce((t, p) => t + p[1], 0) || 1;
    const names = data.categories;
    const side = Math.max(...names.map((c) => c.length), 4) * LABEL * 0.55 + 60;
    const r = Math.max(20, Math.min((w - side - 30) / 2, h / 2 - 12)), cx = 12 + r, cy = h / 2;
    let angle = -Math.PI / 2;
    for (const [, v, i] of parts) {
      const a = (v / total) * Math.PI * 2, end = angle + a;
      const p = (t, rr = r) => [cx + rr * Math.cos(t), cy + rr * Math.sin(t)];
      const [x1, y1] = p(angle), [x2, y2] = p(end);
      const d = parts.length === 1 ? `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0` : `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${a > Math.PI ? 1 : 0} 1 ${x2} ${y2} Z`;
      svg.append(el("path", { d, style: `fill: ${colour(i)}; stroke: var(--background); stroke-width: 2` }));
      if (v / total >= 0.06) {
        const [lx, ly] = p(angle + a / 2, r * 0.62);
        svg.append(words({ x: lx, y: ly + TICK * 0.35, "font-size": TICK, "text-anchor": "middle", style: "fill: var(--background); font-weight: bold" }, Math.round((v / total) * 100) + " %"));
      }
      angle = end;
    }
    legend(svg, names, cx + r + 30, cy - ((names.length - 1) * (LABEL + 12)) / 2 + 6, true);
  }

  const drawAll = (root) => { for (const figure of (root || document).querySelectorAll("figure.chart")) draw(figure); };
  return { KINDS, read, html, draw, drawAll, number };
})();
