#!/usr/bin/env python3
"""Charts drawn from their data (format SPEC, Charts: <figure class="chart" data-chart>), on a throw-away copy of the library.

The viewer draws a figure's table as an SVG in the theme's colours: bars side by side (a bar per value), bars stacked,
lines with their dots, a pie (a slice per category) with a legend, each with its title and the axes' labels; the table
stays in the page, out of sight. chart.js loads only for a talk that has a chart; an exported file holds it. In the
editor, Insert → Chart… asks for the data in a small grid and places the chart by hand, one Ctrl+Z taking it back; a
second click on a chart opens the same grid on its data (Chart data…), the file keeping the table and never the
drawing. The converters carry the data: deck_in → the model → pptx_out (a chart part with its values and a workbook,
which LibreOffice opens) → pptx_in → deck_out, the same numbers back; beamer_out writes a chart as its table. The
validator refuses a kind the format lacks.

usage: chart-check.py [--shots DIR]
"""
import argparse
import os
import re
import shutil
import subprocess
import sys
import zipfile

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)

sys.path.insert(0, deck.APP)
from convert import beamer_out, deck_in, deck_out, pptx_in, pptx_out  # noqa: E402


def figure(kind, title, rows, x="", y="", style=""):
    """A chart's HTML as the format has it: rows[0] the series' names, then [category, value, …]; in its wrapper, which has its place."""
    head = "<tr><th></th>" + "".join(f"<th>{n}</th>" for n in rows[0]) + "</tr>"
    body = "".join("<tr><th>" + r[0] + "</th>" + "".join(f"<td>{v}</td>" for v in r[1:]) + "</tr>" for r in rows[1:])
    attrs = f' data-x="{x}"' * bool(x) + f' data-y="{y}"' * bool(y)
    return (f'  <div class="el el-chart"' + f' style="{style}"' * bool(style) + f'>\n    <figure class="chart" data-chart="{kind}"{attrs}>\n      <figcaption>{title}</figcaption>\n'
            f'      <table><thead>{head}</thead><tbody>{body}</tbody></table>\n    </figure>\n  </div>\n')


HAND = "position:absolute; left:140px; top:140px; width:1000px; height:520px"
YEARS = [["North", "South"], ["2024", 12, 7], ["2025", 15, 9.5], ["2026", 21, 11]]
SLIDES = {
    "charts/bars": '<section id="{id}">\n  <div class="el el-text"><h2>Bars</h2></div>\n' + figure("bar", "Students per year", YEARS, "Year", "Students", HAND) + "</section>\n",
    "charts/stacked": '<section id="{id}">\n  <div class="el el-text"><h2>Stacked</h2></div>\n' + figure("stacked", "All students", YEARS, "Year", "Students") + "</section>\n",
    "charts/line": '<section id="{id}">\n  <div class="el el-text"><h2>Line</h2></div>\n' + figure("line", "Over the years", YEARS, "Year", "Students", HAND) + "</section>\n",
    "charts/pie": '<section id="{id}">\n  <div class="el el-text"><h2>Pie</h2></div>\n' + figure("pie", "Where they live", [["People"], ["Town", 50], ["Country", 30], ["Abroad", 20]], style=HAND) + "</section>\n",
    "charts/none": '<section id="{id}">\n  <div class="el el-text"><h2>No chart</h2></div>\n  <div class="el el-text"><p>Words only.</p></div>\n</section>\n',
}


def setup(work):
    deck.save("charts", {"title": "Charts", "meta": {"date": "auto"}, "outline": [{"slide": f"charts/{k}"} for k in ("bars", "stacked", "line", "pie")]})
    deck.save("plain", {"title": "Plain", "meta": {"date": "auto"}, "outline": [{"slide": "charts/none"}]})


DRAWN = """() => { const f = document.querySelector('.reveal .present figure.chart'); if (!f) return null; const svg = f.querySelector('svg.chart-drawn');
  const t = f.querySelector('table'), r = t.getBoundingClientRect(), b = svg ? svg.getBoundingClientRect() : {width: 0, height: 0};
  const fills = svg ? [...new Set([...svg.querySelectorAll('rect, path, circle')].map((e) => getComputedStyle(e).fill))] : [];
  return { svg: !!svg, rects: svg ? svg.querySelectorAll('rect').length : 0, lines: svg ? svg.querySelectorAll('polyline').length : 0,
    dots: svg ? svg.querySelectorAll('circle').length : 0, slices: svg ? svg.querySelectorAll('path').length : 0,
    words: svg ? [...svg.querySelectorAll('text')].map((e) => e.textContent) : [], caption: (f.querySelector('figcaption') || {}).textContent,
    hidden: getComputedStyle(t).position === 'absolute' && /^inset\\(50%/.test(getComputedStyle(t).clipPath) ? true : getComputedStyle(t).clipPath, wide: b.width, high: b.height, fills }; }"""


def soffice():
    return shutil.which("soffice") or shutil.which("libreoffice")


def main():
    s = fixture.session(setup=setup, slides=SLIDES, viewport=(1500, 900), timeout=8000)
    page = s.page
    # ---- chart.js loads only for a talk with a chart
    s.goto("/presentations/plain/?single#/0", "html.deck-ready", 300)
    expect(not page.evaluate("!!window.SlideCharts"), "chart.js loads for a talk without a chart")
    # ---- the viewer draws each kind
    s.goto("/presentations/charts/?single#/0", "html.deck-ready", 400)
    bars = page.evaluate(DRAWN)
    expect(bars and bars["svg"] and bars["hidden"] is True and bars["caption"] == "Students per year", f"the bars are not drawn over a hidden table under their title: {bars}")
    expect(bars["rects"] == 6 + 2 and all(w in bars["words"] for w in ("2024", "2026", "Year", "Students", "North", "South")),
           f"the bars are not a bar a value, a swatch a series, the categories, the axes' labels and a legend: {bars}")
    expect(len([f for f in bars["fills"] if f not in ("none", "rgba(0, 0, 0, 0)")]) >= 2, f"the series are not in colours of their own: {bars['fills']}")
    expect(bars["wide"] > 600, f"the bars are not drawn across their box: {bars}")
    s.shot("bars")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(500)
    stacked = page.evaluate(DRAWN)
    expect(stacked and stacked["rects"] == 6 + 2 and stacked["wide"] > 300, f"the stacked bars (placed by the layout) are not drawn: {stacked}")
    tops = page.evaluate("""() => { const rs = [...document.querySelectorAll('.reveal .present svg.chart-drawn rect')].filter((r) => +r.getAttribute('width') > 20);
      return rs.map((r) => [Math.round(+r.getAttribute('x')), Math.round(+r.getAttribute('y')), Math.round(+r.getAttribute('height'))]); }""")
    xs = {}
    for x, y, h in tops:
        xs.setdefault(x, []).append((y, h))
    expect(len(xs) == 3 and all(len(v) == 2 and abs(min(v)[0] + min(v)[1] - max(v)[0]) <= 1 for v in xs.values()),
           f"the stacked bars are not one on another, three columns of two: {tops}")
    s.shot("stacked")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(500)
    line = page.evaluate(DRAWN)
    expect(line and line["lines"] == 2 and line["dots"] == 6, f"the lines are not two lines with a dot a value: {line}")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(500)
    pie = page.evaluate(DRAWN)
    expect(pie and pie["slices"] == 3 and all(w in pie["words"] for w in ("50 %", "30 %", "20 %", "Town", "Abroad")), f"the pie is not three slices, their shares and a legend: {pie}")
    s.shot("pie")
    # ---- the editor: Insert → Chart…, one Ctrl+Z; Chart data… on a chart
    s.goto("/editor/?talk=charts#/0", "html.deck-ready.editing", 600)
    expect(page.evaluate("!!window.SlideCharts"), "the editor does not load chart.js")
    expect("<svg" not in s.text(), "the editor's text of the slide holds the drawing")
    before = s.text()
    page.click('.mb-title[data-menu="Insert"]')
    page.click('.mb-item[data-label^="Chart"]')
    page.wait_for_selector("dialog.core-ask .tb-chart-grid")
    page.locator('dialog.core-ask input[name="chart-title"]').fill("Made here")
    page.locator('dialog.core-ask input[value="line"]').check()
    page.locator('dialog.core-ask button', has_text="Add a row").click()
    cells = page.locator("dialog.core-ask .tb-chart-grid tr").nth(4).locator("input")
    cells.nth(0).fill("Fourth")
    cells.nth(1).fill("8")
    cells.nth(2).fill("1,250")
    page.locator('dialog.core-ask button[type="submit"]').click()
    page.wait_for_timeout(500)
    text = s.text()
    # (Placed by hand: its place on its wrapper, <div class="el el-chart">, the figure inside.)
    made = re.search(r'<div class="el el-chart"[^>]*>\s*<figure class="chart" data-chart="line"[^>]*>.*?</figure>', text, re.S)
    expect(made and "Made here" in made[0] and "<th>Fourth</th>" in made[0] and "<td>1250</td>" in made[0] and "position:absolute" in made[0].split(">")[0] and "<svg" not in text,
           f"Insert → Chart… did not write the chart's data placed by hand (and not its drawing): {made[0] if made else text[-400:]!r}")
    drawn = page.evaluate("[...document.querySelectorAll('.reveal .present figure.chart svg.chart-drawn polyline')].length")
    expect(drawn == 2, f"the editor does not draw the new chart: {drawn} lines")
    s.shot("editor-insert")
    s.undo()
    expect(s.text() == before, "one Ctrl+Z did not take Insert → Chart… back")
    s.pick("figure.chart")
    s.pick("figure.chart", wait=400)
    expect(page.locator("dialog.core-ask .tb-chart-grid").count() == 1, "a second click on a chart does not open its data")
    first = page.locator("dialog.core-ask .tb-chart-grid tr").nth(1).locator("input")
    expect(first.nth(1).input_value() == "12", f"Chart data… does not show the chart's numbers: {first.nth(1).input_value()!r}")
    first.nth(1).fill("30")
    page.locator('dialog.core-ask input[value="stacked"]').check()
    page.locator('dialog.core-ask button[type="submit"]').click()
    page.wait_for_timeout(500)
    line_of = s.line('data-chart="stacked"')
    expect(line_of and "<td>30</td>" in s.text() and 'left:140px' in s.text(), f"Chart data… did not change the kind and the number, its place kept: {line_of!r}")
    s.undo()
    expect(s.text() == before, "one Ctrl+Z did not take Chart data… back")
    # ---- resizing (2026-12-22): a chart has a width and a height as a picture has: a corner changes both, Shift keeps the
    # proportions, and the top and bottom handles are there; it is drawn at the size it gets.
    page.keyboard.press("Escape")
    page.evaluate("SlideCore.prefs()['editor.snap'] = false")
    s.pick("figure.chart")
    k = page.evaluate("document.querySelector('body > .reveal .slides').getBoundingClientRect().width / 1280")
    size = lambda: tuple(int(float(v)) for v in re.search(r'el-chart" style="[^"]*width:([\d.]+)px; height:([\d.]+)px', s.text()).groups())  # noqa: E731
    seen = page.evaluate("[...document.querySelectorAll('.edit-box:not(.also) .edit-handle')].filter((d) => d.offsetParent).map((d) => d.dataset.h).sort().join(' ')")
    expect(seen == "e n ne nw s se sw w", f"a chosen chart does not show all eight handles: {seen}")

    def pull(handle, dx, dy, shift=False):
        x, y = fixture.centre(page.locator(f'.edit-box:not(.also) .edit-handle[data-h="{handle}"]'))
        page.mouse.move(x, y)
        if shift:
            page.keyboard.down("Shift")
        page.mouse.down()
        page.mouse.move(x + dx * k, y + dy * k, steps=6)
        page.mouse.up()
        if shift:
            page.keyboard.up("Shift")
        page.wait_for_timeout(400)
        return size()

    corner = pull("se", -400, -200)
    expect(abs(corner[0] - 600) <= 2 and abs(corner[1] - 320) <= 2, f"a chart's corner dragged in by 400 × 200 does not make it 600 × 320: {corner}")
    box = page.evaluate("document.querySelector('.reveal .present figure.chart svg.chart-drawn').getAttribute('viewBox')")
    expect(box == f"0 0 {corner[0]} {corner[1] - 52}", f"the chart is not drawn at its new size (less its title's room): {box}")
    s.shot("editor-resized")
    kept = pull("se", 300, 0, shift=True)
    expect(abs(kept[0] - 900) <= 2 and abs(kept[0] / kept[1] - 600 / 320) < 0.02, f"Shift on a chart's corner does not keep its proportions: {kept}")
    low = pull("s", 0, -100)
    expect(low[0] == kept[0] and abs(low[1] - (kept[1] - 100)) <= 2, f"a chart's bottom handle does not change its height alone: {kept} → {low}")
    for _ in range(3):
        s.undo()
    expect(s.text() == before, "three Ctrl+Z did not take the chart's three resizes back")
    # ---- the converters: the tool's file → PowerPoint → the tool's file, and Beamer
    p = deck_in.read("charts")
    charts = [b.chart for sl in p.slides for b in sl.boxes if b.kind == "chart" and b.chart]
    expect([c.kind for c in charts] == ["bar", "stacked", "line", "pie"] and charts[0].series == [("North", [12, 15, 21]), ("South", [7, 9.5, 11])]
           and charts[0].categories == ["2024", "2025", "2026"] and charts[0].x == "Year" and charts[0].title == "Students per year",
           f"deck_in does not read the charts' data: {charts[:1]}")
    out = os.path.join(s.scratch, "charts.pptx")
    pptx_out.write(p, out)
    with zipfile.ZipFile(out) as z:
        names = z.namelist()
        chart1 = z.read("ppt/charts/chart1.xml").decode() if "ppt/charts/chart1.xml" in names else ""
        books = [n for n in names if n.endswith(".xlsx")]
        book = z.read(books[0]) if books else b""
    expect(sum(n.startswith("ppt/charts/chart") for n in names) == 4 and "<c:barChart>" in chart1 and "<c:v>9.5</c:v>" in chart1 and "c:externalData" in chart1 and len(books) == 2,  # (one workbook for the three charts of the same numbers)
           f"pptx_out does not write a chart part with its values and its workbook: {[n for n in names if 'chart' in n or n.endswith('.xlsx')]}")
    back = pptx_in.read(out)
    again = [b.chart for sl in back.slides for b in sl.boxes if b.kind == "chart" and b.chart]
    expect([(c.kind, c.title, c.x, c.y, c.categories, c.series) for c in again] == [(c.kind, c.title, c.x, c.y, c.categories, c.series) for c in charts],
           f"pptx_in does not read the charts back as written: {[(c.kind, c.series) for c in again]}")
    name, _ = deck_out.write(back, "charts-back")
    folder = os.path.join(deck.HOME, "slides", name)
    written = "".join(open(os.path.join(folder, d, "slide.html"), encoding="utf-8").read() for d in sorted(os.listdir(folder)) if os.path.isfile(os.path.join(folder, d, "slide.html")))
    expect(all(f'data-chart="{k}"' in written for k in ("bar", "stacked", "line", "pie")) and "<td>9.5</td>" in written and "<figcaption>Where they live</figcaption>" in written,
           f"deck_out does not write the charts: {re.findall(r'data-chart=.[a-z]+', written)}")
    tex = os.path.join(s.scratch, "charts.tex")
    beamer_out.write(p, tex)
    with open(tex, encoding="utf-8") as f:
        body = f.read()
    report = " ".join(text for _, text in p.simplified)
    expect("\\begin{tabular}{lrr}" in body and "2025 & 15 & 9.5" in body and "a chart is its data as a table" in report,
           f"beamer_out does not write a chart as its table and say so: {report[:200]!r}")
    # ---- LibreOffice opens the workbook and draws the charts (when it is here)
    office = soffice()
    if office and book:
        xlsx = os.path.join(s.scratch, "book.xlsx")
        with open(xlsx, "wb") as f:
            f.write(book)
        env = dict(os.environ, HOME=s.scratch)
        subprocess.run([office, "--headless", "--convert-to", "csv", "--outdir", s.scratch, xlsx], env=env, capture_output=True, timeout=120)
        csv = os.path.join(s.scratch, "book.csv")
        rows = open(csv, encoding="utf-8").read().split() if os.path.exists(csv) else []
        expect(rows[:2] == [",North,South", "2024,12,7"], f"LibreOffice does not read the chart's workbook: {rows[:3]}")
        subprocess.run([office, "--headless", "--convert-to", "pdf", "--outdir", s.scratch, out], env=env, capture_output=True, timeout=180)
        expect(os.path.exists(os.path.join(s.scratch, "charts.pdf")), "LibreOffice does not open the .pptx with its charts")
    # ---- an exported file holds chart.js and draws the charts with no server; one without a chart does not hold it
    from convert import html_out  # noqa: E402  (only here: the file export)
    args = argparse.Namespace(with_notes=False, pdf=False, no_thumbs=True, start=None, only_with_text=False, no_video=False, no_posters=True, shrink=0, steps=False, slides_only=False)
    exported, _ = html_out.build("charts", args)
    plain, _ = html_out.build("plain", args)
    expect("window.SlideCharts = (() =>" in exported and "window.SlideCharts = (() =>" not in plain, "the exported file does not hold chart.js, or holds it without a chart")
    path = os.path.join(s.scratch, "charts.html")
    with open(path, "w", encoding="utf-8") as f:
        f.write(exported)
    s.goto("file://" + path + "#/0", "html.deck-ready", 500)
    expect(page.evaluate("document.querySelectorAll('figure.chart svg.chart-drawn').length") >= 1, "the exported file does not draw its charts")
    # ---- the validator refuses a kind the format lacks
    bad = os.path.join(s.scratch, "bad")
    shutil.copytree(s.work, bad, ignore=shutil.ignore_patterns(".git"))
    path = os.path.join(bad, "slides", "charts", "bars", "slide.html")
    with open(path, encoding="utf-8") as f:
        text = f.read()
    with open(path, "w", encoding="utf-8") as f:
        f.write(text.replace('data-chart="bar"', 'data-chart="radar"'))
    errors = [e["text"] for e in fixture._format.validate(bad).errors]
    expect(any("radar" in e for e in errors), f"the validator takes a chart kind the format lacks: {errors[:3]}")
    shutil.rmtree(bad)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
