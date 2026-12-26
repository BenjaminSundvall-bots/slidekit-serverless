// tools/chart.js: a chart's tools, Chart data… and Insert → Chart…. A chart (format: <figure class="chart">, its data a
// table; theme/chart.js draws it), 2026-12-06. Insert → Chart… and Chart data… (or a second click on a chart, editor.js)
// open one dialog: the kind, the title, the axes' labels and the data in a small grid, the first column the categories
// and the first row the series. New, it is placed as every new thing is (editor.js insert); changed, it keeps its place. One
// commit, one Ctrl+Z.
(() => {
  const host = window.SlideEditor.host;
  const { T, ok, onSlide } = window.SlideMenubar;
  const CHART_KINDS = [["bar", "Bars side by side"], ["stacked", "Bars stacked"], ["line", "Lines"], ["pie", "Pie (the first series)"]];
  const CHART_START = { kind: "bar", title: "Chart title", x: "", y: "", categories: ["First", "Second", "Third"],
    series: [{ name: "Series 1", values: [3, 5, 4] }, { name: "Series 2", values: [2, 4, 6] }] };
  // (`data`: as SlideCharts.read gives it. It says its size and no place: insert() puts it after what is on the slide and
  // places it by hand there or leaves it Auto, as Preferences → New things are says. The size leaves room for a title
  // and a line of text above it on a 720 px slide; a chart without one is drawn as wide as its room, off a full slide.)
  window.SlideTools.type("chart", { size: { w: 640, h: 384 }, make: (data) => {
    const { w, h } = window.SlideTools.type("chart").size;
    return host.parse(window.SlideCharts.html(data, `width:${w}px; height:${h}px`)).firstElementChild;
  } });
  window.SlideTools.type("chart", { open: (c) => { chartForm(c.el); } }); // (its data, as a picture's double click crops it)
  async function chartForm(el) {
    const charts = window.SlideCharts;
    if (!charts) { host.toast("Charts are not loaded yet: try again in a moment."); return; }
    host.endText();
    const data = el ? charts.read(el) : JSON.parse(JSON.stringify(CHART_START));
    const field = (label, value, name) => { const input = host.el("input", { type: "text", value, name }); input.setAttribute("aria-label", label); return host.el("label", { className: "tb-chart-field" }, host.el("span", {}, label), input); };
    const kinds = host.el("div", { className: "tb-chart-kinds", role: "radiogroup" }, ...CHART_KINDS.map(([k, label]) =>
      host.el("label", {}, host.el("input", { type: "radio", name: "chart-kind", value: k, checked: k === data.kind }), " " + label)));
    const grid = host.el("table", { className: "tb-chart-grid" });
    const cell = (value, label) => { const input = host.el("input", { type: "text", value: value == null ? "" : String(value) }); input.setAttribute("aria-label", label); return host.el("td", {}, input); };
    const rowOf = (name, values, i) => host.el("tr", {}, cell(name, `Category ${i + 1}`), ...values.map((v, k) => cell(v, `Category ${i + 1}, series ${k + 1}`)));
    const fill = (d) => {
      grid.replaceChildren(host.el("tr", {}, host.el("th", {}, "Categories ↓  Series →"), ...d.series.map((s, k) => cell(s.name, `Series ${k + 1}'s name`))),
        ...d.categories.map((c, i) => rowOf(c, d.series.map((s) => s.values[i]), i)));
    };
    const gridData = () => {
      const rows = [...grid.rows].map((tr) => [...tr.querySelectorAll("input")].map((input) => input.value.trim()));
      const head = rows[0] || [];
      return { categories: rows.slice(1).map((r) => r[0]), series: head.map((name, k) => ({ name, values: rows.slice(1).map((r) => charts.number(r[k + 1])) })) };
    };
    fill(data);
    const change = (rows, cols) => { const d = gridData(); const width = Math.max(1, d.series.length + cols), height = Math.max(1, d.categories.length + rows);
      fill({ categories: Array.from({ length: height }, (_, i) => d.categories[i] ?? `Category ${i + 1}`),
        series: Array.from({ length: width }, (_, k) => ({ name: d.series[k] ? d.series[k].name : `Series ${k + 1}`, values: Array.from({ length: height }, (_, i) => (d.series[k] ? d.series[k].values[i] : null)) })) }); };
    const button = (label, run) => { const b = host.el("button", { type: "button" }, label); b.addEventListener("click", (event) => { event.preventDefault(); run(); }); return b; };
    const more = host.el("div", { className: "tb-chart-more" }, button("Add a row", () => change(1, 0)), button("Add a series", () => change(0, 1)),
      button("Remove the last row", () => change(-1, 0)), button("Remove the last series", () => change(0, -1)));
    const title = field("Title", data.title, "chart-title"), across = field("Label under it (across)", data.x, "chart-x"), up = field("Label beside it (up)", data.y, "chart-y");
    const ok = await window.SlideCore.ask({ title: el ? "Chart data" : "Insert a chart", action: el ? "Use this data" : "Insert chart",
      text: ["The chart is drawn from this table, which is kept in the slide's file. Numbers with a point for decimals (12.5).", kinds, title, across, up, grid, more] });
    if (!ok) return;
    const made = { ...gridData(), kind: (kinds.querySelector("input:checked") || {}).value || "bar", title: title.querySelector("input").value.trim(),
      x: across.querySelector("input").value.trim(), y: up.querySelector("input").value.trim() };
    if (!el) { host.insert(window.SlideTools.type("chart").make(made)); return; }
    const fresh = host.parse(charts.html(made)).firstElementChild;
    for (const name of ["data-chart", "data-x", "data-y"]) { if (fresh.hasAttribute(name)) el.setAttribute(name, fresh.getAttribute(name)); else el.removeAttribute(name); }
    el.replaceChildren(...[...fresh.childNodes]);
    host.commitSelect(el);
  }
  window.SlideTools.register([
    { id: "chart-data", name: "Chart data…", tip: "Chart data…: its kind, title, labels and numbers, in a small table (or click the chart again)", icon: "chart", text: "Chart data…",
      ppt: "Edit Data", gs: "Edit chart", state: (c) => ({ enabled: !!c.el && c.el.matches("figure.chart") }), run: (c) => chartForm(c.el) },
    // A chart drawn from a small table kept in the slide's file (theme/chart.js): bars, stacked bars, lines or a pie.
    T("ins-chart", "Chart", { icon: "chart", ppt: "Chart", gs: "Chart", tip: "Chart…: bars, lines or a pie drawn from a small table of numbers kept in the slide",
      state: (c) => ok(onSlide(c) && window.SlideCharts), run: () => chartForm(null) }),
  ]);
})();
