#!/usr/bin/env python3
"""Shapes, lines, tables and the complete Insert menu (queue item 4, 2026-12-01), on a copy of the fixture:

- Insert lists every kind: text box, picture, video, table, equation, code, shape, line or arrow, quote, link;
- a shape is drawn by dragging on the slide, Shift keeps it square; its fill comes from the theme's
  palette (a CSS variable), its words are written into it, and resizing draws it anew, not stretched;
- a line with an arrowhead; the Draw tools in the context row;
- a table R×C with a header row; rows and columns inserted and deleted, the header row toggled, Tab between cells, Enter a new
  line in a cell with typing going on;
- saved, the slide file holds plain inline SVG and a plain <table>, one element per line.

usage: draw-check.py [--shots DIR]
"""
import os
import re
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect, problems  # noqa: E402  (one copy for every check)


def grid_size(page):
    """Insert a table's grid: square cells a step apart both ways, growing past its edge and small again, its words still; the keys; a drag."""
    look = lambda: page.evaluate("""(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), box = r('.ask-grid'), cells = r('.ask-grid-cells'), said = r('.ask-grid-said'),
      a = r('[data-rows="1"][data-cols="1"]'), b = r('[data-rows="1"][data-cols="2"]'), c = r('[data-rows="2"][data-cols="1"]'), shown = [...document.querySelectorAll('.ask-grid-cell')].filter((x) => x.offsetWidth);
      return { cell: [a.width, a.height], step: [b.left - a.left, c.top - a.top], side: box.width - cells.width, said: [said.left, said.top], size: document.querySelector('.ask-grid-said b').textContent,
        rows: Math.max(...shown.map((x) => +x.dataset.rows)), cols: Math.max(...shown.map((x) => +x.dataset.cols)), at: [cells.left, cells.top, cells.right, cells.bottom] }; })()""")  # noqa: E731
    first = look()
    if "--shots" in sys.argv:
        page.screenshot(path=os.path.join(sys.argv[sys.argv.index("--shots") + 1], "table-grid.png"))
    step = first["step"][0]
    expect(abs(first["cell"][0] - first["cell"][1]) < 0.1 and abs(step - first["step"][1]) < 0.1 and 2 < step - first["cell"][0] < 5 and first["side"] < 32 and (first["rows"], first["cols"]) == (8, 10),
           f"the table's grid is square cells with the same gap both ways, the popup no wider: {first}")
    grown = []
    for _ in range(3):  # (into the edge beside the last column, each time)
        now = look()
        page.mouse.move(now["at"][2] + 5, now["at"][1] + 10)
        grown.append(look()["cols"])
    wide = look()
    page.mouse.move(first["at"][0] + 5, first["at"][1] + 5)
    back = look()
    expect(grown == [11, 12, 13] and wide["said"] == first["said"] and (back["rows"], back["cols"], back["size"]) == (8, 10, "1 × 1") and back["said"] == first["said"],
           f"past its edge the grid grows a column at a time, its words in place, and is small again: {grown}, {back}")
    for _ in range(25):
        page.keyboard.press("ArrowDown")
    page.keyboard.press("ArrowRight")
    tall = look()
    expect(tall["size"] == f"{tall['rows']} × 2" and 8 <= tall["rows"] <= 20 and tall["at"][3] <= page.viewport_size["height"], f"the arrow keys grow it, to 20 or the window's edge: {tall}")
    page.keyboard.press("Escape")
    page.wait_for_selector(".ask-grid", state="detached")
    was = page.evaluate("SlideEditor.internal.text()")
    page.evaluate("window.asked = undefined; void SlideAsk.grid().then((v) => { window.asked = v; })")
    x, y = look()["at"][:2]
    page.mouse.move(x + 5, y + 5)
    page.mouse.down()
    page.mouse.move(x + 5 + 11 * step, y + 5 + 3 * step, steps=6)
    page.mouse.up()
    page.wait_for_function("window.asked !== undefined")
    expect(page.evaluate("window.asked") == {"rows": 4, "cols": 12} and page.evaluate("SlideEditor.internal.text()") == was, f"a drag past the edge picks 4 × 12: {page.evaluate('window.asked')}")
    (page.click('.edit-context [data-tool="insert"]') if page.locator('.edit-context [data-tool="insert"]').count() else page.keyboard.press("Alt+N"))
    page.click('.tb-menu [data-item="table"]')
    page.wait_for_selector(".ask-grid")


def main():
    s = fixture.session(prefs={"editor.autosave": False}, viewport=(1400, 900))
    slide_file = os.path.join(s.work, "slides", "examples", "section", "slide.html")
    page = s.page
    # A shape written by hand, with only its settings: drawn by every page (theme/deck.js), here the viewer.
    with open(slide_file, encoding="utf-8") as f:
        plain = f.read()
    at = plain.rstrip().rfind("</section>")
    # (format 2.0: its place and size on its wrapper)
    hand = ('<div class="el el-shape" style="position:absolute; left:900px; top:420px; width:200px; height:100px">'
            '<svg class="shape hand" data-shape="ellipse" data-fill="accent" data-text="By|hand"></svg></div>\n')
    with open(slide_file, "w", encoding="utf-8") as f:
        f.write(plain[:at] + hand + plain[at:] if at > 0 else plain + hand)
    s.goto("/presentations/check/", "html.deck-ready", state="attached")
    drawn = page.evaluate("(() => { const s = document.querySelector('svg.shape.hand'); return s ? [s.querySelectorAll('ellipse.geom').length, s.querySelectorAll('tspan').length, s.getAttribute('viewBox')] : null; })()")
    expect(drawn == [1, 2, "0 0 200 100"], f"a shape written by hand with only its settings is not drawn in the viewer: {drawn}")
    # The same in the editor: on the slide being edited, and in the slide list's picture of it.
    s.goto("/editor/?talk=check&slide=examples/section/slide.html", "html.deck-ready.editing", 500)
    here = page.evaluate("(() => { const s = document.querySelector('.reveal .slides section.present svg.shape.hand'); return s ? s.querySelectorAll('ellipse.geom').length : -1; })()")
    listed = page.evaluate("[...document.querySelectorAll('.ws-row[data-slide=\"examples/section/slide.html\"] svg.shape.hand')].map((s) => s.querySelectorAll('ellipse.geom').length)")
    expect(here == 1 and all(n == 1 for n in listed), f"a shape written by hand in the editor: on the slide {here}, in the list {listed}")
    with open(slide_file, "w", encoding="utf-8") as f:
        f.write(plain)
    s.goto("/editor/?talk=check&slide=examples/section/slide.html", "html.deck-ready.editing")
    text = s.text
    js = page.evaluate

    # The Insert menu: every kind.
    (page.click('.edit-context [data-tool="insert"]') if page.locator('.edit-context [data-tool="insert"]').count() else page.keyboard.press("Alt+N"))
    items = page.evaluate("[...document.querySelectorAll('.tb-menu button')].map((b) => b.dataset.item)")
    expect(all(k in items for k in ("text", "picture", "video", "table", "maths", "code", "shape", "line", "quote", "link")), f"Insert lists {items}")

    # A shape, drawn by dragging with Shift: an ellipse kept round.
    page.click('.tb-menu [data-item="shape"]')
    page.click('.tb-menu [data-item="shape-ellipse"]')
    page.wait_for_selector(".draw-veil")
    box = page.locator(".draw-veil").bounding_box()
    page.mouse.move(box["x"] + box["width"] * 0.3, box["y"] + box["height"] * 0.3)
    page.keyboard.down("Shift")
    page.mouse.down()
    page.mouse.move(box["x"] + box["width"] * 0.45, box["y"] + box["height"] * 0.42, steps=5)
    page.mouse.up()
    page.keyboard.up("Shift")
    page.wait_for_function("SlideEditor.internal.text().includes('data-shape=\"ellipse\"')")
    source = text()
    m = re.search(r'<ellipse class="geom" cx="([\d.]+)" cy="([\d.]+)" rx="([\d.]+)" ry="([\d.]+)"', source)
    expect(m and abs(float(m.group(3)) - float(m.group(4))) < 1 and float(m.group(3)) > 40, f"Shift did not keep the drawn ellipse round: {m and m.groups()}")
    tools = page.evaluate("SlideToolbar.tools()")
    expect(all(t in tools for t in ("shape-fill", "shape-stroke", "shape-width", "shape-dash", "shape-text", "forward", "backward", "delete")), f"the Draw tools: {tools}")

    # Fill: a colour of the theme's palette.
    page.click('[data-tool="shape-fill"]')
    page.click(".cp-picker [aria-label=\"Accent (the theme's)\"]")
    page.wait_for_function("SlideEditor.internal.text().includes('data-fill=\"accent\"')")
    filled = js("(() => { const g = document.querySelector('.reveal .present svg.shape .geom'); return [getComputedStyle(g).fill, getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()]; })()")
    expect("fill:var(--accent)" in text().replace(" ", "") and filled[0] != "none", f"the fill is not the theme's accent: {filled}")

    # Words in the shape: two lines.
    # (typed straight onto the shape, as in PowerPoint: the field over it, Enter a new line, Ctrl+Enter keeps)
    page.dblclick(".reveal .present svg.shape")
    page.wait_for_selector(".tb-shape-words")
    page.keyboard.press("Control+a")
    page.keyboard.type("Hello")
    page.keyboard.press("Enter")
    page.keyboard.type("World")
    page.keyboard.press("Control+Enter")
    page.wait_for_function("SlideEditor.internal.text().includes('data-text=\"Hello|World\"')")
    expect(text().count("<tspan") == 2 and js("document.querySelectorAll('.reveal .present svg.shape tspan').length") == 2, "the shape's words are not two lines")

    # Resized: drawn anew at its size, not stretched.
    js("(() => { const h = SlideEditor.host; h.setStyle(h.selected, { width: '420px', height: '160px' }); h.commit(true); })()")
    expect('viewBox="0 0 420 160"' in text() and 'rx="210" ry="80"' in text(), f"resizing did not draw the shape anew: {re.findall(r'viewBox=\"[^\"]+\"', text())}")

    # A line with an arrowhead.
    js("SlideDraw.place(SlideEditor.host, 'arrow-line', { x: 100, y: 560, w: 300, h: 0, dx: 300, dy: 0 })")
    page.wait_for_function("SlideEditor.internal.text().includes('data-shape=\"arrow-line\"')")
    expect('<polygon class="head"' in text() and "line" == js("SlideToolbar.kindOf()") and "line-ends" in js("SlideToolbar.tools()"), "the arrow has no head, or the line tools")

    # A table of 3 × 4 with a header row, its size chosen on a grid in the page (no prompt box), its cells empty.
    page.on("dialog", lambda d: problems.append(f"a browser prompt box was shown: {d.message!r}") or d.dismiss())
    (page.click('.edit-context [data-tool="insert"]') if page.locator('.edit-context [data-tool="insert"]').count() else page.keyboard.press("Alt+N"))
    page.click('.tb-menu [data-item="table"]')
    page.wait_for_selector(".ask-grid")
    page.hover('.ask-grid-cell[data-rows="3"][data-cols="4"]')
    expect(page.locator(".ask-grid-said b").inner_text() == "3 × 4" and page.locator(".ask-grid-cell.on").count() == 12, "the table grid does not light 3 × 4 under the pointer")
    grid_size(page)
    page.click('.ask-grid-cell[data-rows="3"][data-cols="4"]')
    page.wait_for_function("SlideEditor.internal.text().includes('<table class=\"deck-table\"')")
    t = text()
    expect(t.count("<th>") == 4 and t.count("<tr>") == 3 and "Heading" not in t and ">Text<" not in t and page.locator(".ask-grid").count() == 0,
           f"the table is not 3 × 4 with a header row and empty cells: {t.count('<th>')} th, {t.count('<tr>')} rows")
    tall = page.locator(".reveal .present table tbody td").first.bounding_box()["height"]
    expect(tall > 20, f"an empty cell is not a line tall: {tall}px")
    js("(() => { const h = SlideEditor.host, t = [...document.querySelectorAll('.reveal .present table')].map((x) => h.sourceOf(x)).find(Boolean); h.select(t); })()")
    page.click('[data-tool="row-below"]') if page.locator('[data-tool="row-below"]').count() else page.evaluate("SlideDraw.tableChange(SlideEditor.host, 'row-below')")
    page.wait_for_function("(SlideEditor.internal.text().match(/<tr>/g) || []).length === 4")
    page.click('[data-tool="col-right"]') if page.locator('[data-tool="col-right"]').count() else page.evaluate("SlideDraw.tableChange(SlideEditor.host, 'col-right')")
    page.wait_for_function("(SlideEditor.internal.text().match(/<th>/g) || []).length === 5")
    page.evaluate("SlideDraw.tableChange(SlideEditor.host, 'header')")
    expect("<thead>" not in text() and text().count("<th>") == 0, "the header row was not turned off")
    page.evaluate("SlideDraw.tableChange(SlideEditor.host, 'header')")
    expect("<thead>" in text() and text().count("<th>") == 5, "the header row was not turned on again")
    # Tab moves to the next cell while typing in the table.
    js("(() => { const h = SlideEditor.host; for (const s of document.querySelectorAll('.reveal .present svg.shape')) { const el = h.sourceOf(s); if (el) h.setStyle(el, { left: '1000px', top: '560px', width: '200px', height: '80px' }); } h.commit(true); h.select(null); })()")
    cell = page.locator(".reveal .present table tbody td").first.bounding_box()
    page.mouse.dblclick(cell["x"] + cell["width"] / 2, cell["y"] + cell["height"] / 2)
    page.wait_for_timeout(200)
    before = js("(() => { const c = getSelection().anchorNode; const td = (c.nodeType === 1 ? c : c.parentElement).closest('td,th'); return td ? td.cellIndex : -1; })()")
    page.keyboard.type("A")
    expect(page.locator(".reveal .present table tbody td").first.inner_text().strip() == "A", f"typing in an empty cell: {page.locator('.reveal .present table tbody td').first.inner_text()!r}")
    # Ctrl+K asks for the link in the page, and the words typed become the link.
    page.keyboard.press("Shift+Home")
    page.keyboard.press("Control+k")
    page.wait_for_selector(".ask-dialog input")
    page.keyboard.type("example.org")
    page.keyboard.press("Enter")
    page.wait_for_function("document.querySelector('.reveal .present table tbody td a')")
    expect(page.locator(".reveal .present table tbody td a").first.get_attribute("href") == "https://example.org" and js("SlideEditor.state().typing"),
           "Ctrl+K in the page did not make the selected words a link and keep typing")
    page.keyboard.press("End")
    page.keyboard.press("Tab")
    # The keys in a cell are a spreadsheet's (2026-12-22, editor/tables.js): Tab ends the typing and selects the next
    # cell, a letter types over it, no letter lost; Shift+Enter is a new line in the cell; Enter ends the typing and
    # selects the cell below.
    page.wait_for_timeout(200)
    where = lambda: js("(() => { const a = SlideTables.range(); return a ? [a.r0, a.c0] : null; })()")  # noqa: E731
    after = where()
    expect(before >= 0 and after and after[1] == before + 1 and not js("SlideEditor.state().typing"), f"Tab did not select the next cell: column {before} → {after}, typing {js('SlideEditor.state().typing')}")
    page.keyboard.type("one")
    page.keyboard.press("Shift+Enter")
    page.keyboard.type("two")
    page.wait_for_timeout(150)
    typing = js("SlideEditor.state().typing")
    page.keyboard.press("Enter")
    page.wait_for_timeout(300)
    below = where()
    expect(typing and not js("SlideEditor.state().typing") and below and after and below[1] == after[1] and below[0] in (after[0], after[0] + 1),
           f"a letter did not type in the selected cell, or Enter did not end it and select the cell below: typing {typing}, cell {after} → {below}")
    expect(re.search(r"<td>\s*one<br>two\s*</td>", text()), f"a letter over a selected cell and Shift+Enter did not write the words with a line break: {[x.strip() for x in text().splitlines() if 'one' in x or 'two' in x]}")
    page.keyboard.press("Escape")
    # Tab in the last cell adds a row, as in PowerPoint and Google Slides.
    rows_before = text().count("<tr>")
    last = page.locator(".reveal .present table tr:last-child td:last-child").bounding_box()
    page.mouse.dblclick(last["x"] + last["width"] / 2, last["y"] + last["height"] / 2)
    page.wait_for_timeout(200)
    page.keyboard.press("Tab")
    page.wait_for_timeout(300)
    expect(text().count("<tr>") == rows_before + 1, f"Tab in the last cell did not add a row: {rows_before} → {text().count('<tr>')}")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    s.shot("draw")

    # A large picture: never shrunk by itself; offered, and Shrink replaces its file by one that fits the slide.
    js("""(async () => { const c = document.createElement('canvas'); c.width = 3000; c.height = 2000; const g = c.getContext('2d');
        for (let i = 0; i < 400; i++) { g.fillStyle = `hsl(${i * 7} 70% 50%)`; g.fillRect((i * 97) % 3000, (i * 53) % 2000, 300, 200); }
        const blob = await new Promise((done) => c.toBlob(done, 'image/png'));
        await SlideEditor.host.addFile(new File([blob], 'photo.png', { type: 'image/png' })); })()""")
    page.wait_for_selector(".edit-large", timeout=10000)
    offer = page.locator(".edit-large").inner_text()
    photo = os.path.join(os.path.dirname(slide_file), "photo.png")
    size = lambda: __import__("struct").unpack(">II", open(photo, "rb").read()[16:24])  # noqa: E731 (a PNG's width and height)
    expect("Large picture (3000×2000" in offer and "Shrink to fit slide" in offer and "Keep original" in offer and size() == (3000, 2000),
           f"a large picture is offered a smaller copy, and kept as it is until asked: {offer!r} {size()}")
    page.click(".edit-large button:has-text('Shrink to fit slide')")
    page.wait_for_function("document.querySelector('.edit-toast') && document.querySelector('.edit-toast').textContent.startsWith('Shrunk to')", timeout=10000)
    expect(size() == (2160, 1440), f"Shrink replaced the file by one that fits the slide: {size()}")
    page.keyboard.press("Escape")
    # Saved: plain inline SVG and a plain table, one element per line.
    page.keyboard.press("Control+s")
    page.wait_for_function("!SlideEditor.state().dirty", timeout=15000)
    saved = open(slide_file, encoding="utf-8").read()
    lines = saved.splitlines()
    expect(any(line.strip().startswith('<svg class="shape" data-shape="ellipse"') for line in lines)
           and any(line.strip().startswith("<ellipse class=\"geom\"") for line in lines)
           and any(line.strip().startswith("<table class=\"deck-table\"") for line in lines) and any(line.strip() == "<thead>" for line in lines),
           "the saved file does not hold the shapes and the table one element per line")
    expect(deck.id_in(saved), "the slide lost its id")  # (script errors: the session's own check)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
