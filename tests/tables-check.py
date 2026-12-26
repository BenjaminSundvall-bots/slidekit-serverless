#!/usr/bin/env python3
"""A table's cells as PowerPoint's (review item 9), on a throw-away copy of the library:
- with the table selected, a drag from one cell to another selects the cells between (lit), the table not moved;
- Merge cells (the row's Cells group and the right-click menu) makes one cell with colspan/rowspan, its words joined;
  one Ctrl+Z; Split cell puts the cells back;
- rows and columns inserted and deleted across a merged cell keep the grid whole (the merged cell grows or shrinks);
- the right-click menu has Rows ▸, Columns ▸, Merge cells, Split cell; Shift+click extends; Esc lets the cells go
  and the table stays selected; Delete empties the selected cells;
- Align text in the selected cells only;
- a column's edge dragged writes <colgroup><col style="width:…%">, one Ctrl+Z; the saved file valid in the format;
- a drag from a cell typed in into the next lights both at the first move into it;
- with the table chosen, Enter, F2 or a letter types in the cell last clicked (else the first), its words chosen, a
  letter replacing them, one Ctrl+Z; never in a chart's data table;
- typing in a cell, the arrows at its edges go to the next cell (Up and Down by line, staying at the table's top and
  bottom), Tab and Shift+Tab, Ctrl+A the cell's words and again every cell;
- a range of cells pasted while typing in a cell (a table, or tab-parted lines) fills the cells from there on, a
  column and a row added where it runs past the table; one Ctrl+Z; the cells filled lit;
- a cell of <p>s is as tall as one of <br>s, a cell with a list keeps its paragraphs' spacing;
- list marks drawn one way, --mark (the accent without it; LiU's the item's colour), inherited by an item inside one,
  in a cell the item's colour unless it says its own.

usage: tables-check.py [--shots DIR]
"""
import os
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
import validate  # noqa: E402  (format/validate.py, on the path fixture puts it)
from fixture import expect  # noqa: E402  (one copy for every check)

PACE = 0.5  # the share of each fixed wait that is waited (set in main; 0.4 passed too, half leaves room on a busy machine)

TABLE = """<section id="{id}">
  <div class="el el-text"><h2>Cells</h2></div>
  <div class="el el-table">
    <table class="deck-table">
      <thead>
        <tr><th>H1</th><th>H2</th><th>H3</th></tr>
      </thead>
      <tbody>
        <tr><td>a1</td><td>b1</td><td>c1</td></tr>
        <tr><td>a2</td><td>b2</td><td>c2</td></tr>
        <tr><td>a3</td><td>b3</td><td>c3</td></tr>
      </tbody>
    </table>
  </div>
</section>
"""

# The source's table as a grid: each row's number of places (all equal when the grid is whole), the cells' words, spans.
SHAPE = """(() => { const t = new DOMParser().parseFromString(SlideEditor.internal.text(), 'text/html').querySelector('table');
  const { g, rows } = SlideTables.grid(t);
  return { widths: g.map((r) => r.filter(Boolean).length), rows: rows.length,
    cells: rows.map((tr) => [...tr.children].map((c) => c.textContent.trim() + (c.rowSpan > 1 ? '|r' + c.rowSpan : '') + (c.colSpan > 1 ? '|c' + c.colSpan : ''))) }; })()"""


SMALL = '<div class="el el-table"{}><table{}><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>{}</td></tr></table></div>'
# Plain, the theme's look, a width by hand, more words than fit a line.
BOXES = ('<section id="{id}">\n<div class="el el-text"><h2>Boxes</h2></div>\n' + "\n".join([
    SMALL.format("", "", 2), SMALL.format("", ' class="deck-table"', 2), SMALL.format(' style="width: 500px"', "", 2),
    SMALL.format("", "", "long words " * 30)]) + "\n</section>\n")


def boxes(session):
    """A table's thing is the table's own box, as wide as it needs, from where the text starts, or in the middle where the column centres its things."""
    for talk, centred in (("boxesliu", False), ("boxes", False), ("boxes", True)):
        session.goto(f"/presentations/{talk}/?single", "html.deck-ready", 400)
        if centred:
            session.page.evaluate("document.querySelector('section.present .slide-body').style.alignItems = 'center'")
        got = session.page.evaluate("""(() => { const r = (e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }, k = Reveal.getScale(), body = document.querySelector('section.present .slide-body'), own = getComputedStyle(body), b = r(body);
          return { from: b[0] + parseFloat(own.paddingLeft) * k, to: b[2] - parseFloat(own.paddingRight) * k, k, all: [...document.querySelectorAll('section.present .el-table')].map((e) => [r(e), r(e.querySelector('table'))]) }; })()""")
        room, wide = got["to"] - got["from"], [(b[2] - b[0]) / got["k"] for b, _ in got["all"]]
        same = all(abs(x - y) < 1.5 for box, table in got["all"] for x, y in zip(box, table))
        starts = all(abs((b[0] + b[2]) / 2 - (got["from"] + got["to"]) / 2) < 2 if centred else abs(b[0] - got["from"]) < 2 for b, _ in got["all"])
        full = room / got["k"]
        expect(same and starts and wide[0] < 200 and abs(wide[1] - full / 2) < 2 and abs(wide[2] - 500) < 2 and full * 0.6 < wide[3] <= full + 1,
               f"{talk}{', centred' if centred else ''}: a table's box is the table, where the column puts its things: widths {wide} of {full}, {got}")


def main():
    session = fixture.session(slides={"cells/table": TABLE, "cells/marks": LISTS, "cells/boxes": BOXES},
                              talks={"cells": {"title": "Cells", "theme": {"name": "generic"}, "outline": [{"slide": "cells/table"}]},
                                     "boxes": {"title": "Boxes", "theme": {"name": "generic"}, "outline": [{"slide": "cells/boxes"}]},
                                     "boxesliu": {"title": "Boxes", "theme": {"name": "liu"}, "outline": [{"slide": "cells/boxes"}]},
                                     "marks": {"title": "Marks", "theme": {"name": "generic"}, "outline": [{"slide": "cells/marks"}]},
                                     "marksliu": {"title": "Marks", "theme": {"name": "liu"}, "outline": [{"slide": "cells/marks"}]}},
                              viewport=(1500, 900), timeout=8000, url="/editor/?talk=cells", ready=".reveal .present table", settle=600)
    page, text = session.page, session.text  # (s is the table's shape below)
    # Every fixed wait of this check (some 330, after a key, a click, a drag) is cut to PACE of what is written: the
    # editor acts at once, and the waits as written made the check 125 s, nearly all of it waiting.
    settle, pace = page.wait_for_timeout, [PACE]  # (pace[0] = 1 around a case that needs its waits whole)
    page.wait_for_timeout = lambda ms: settle(max(60, ms * pace[0]))
    present = ".reveal .slides section.present"
    shape = lambda: page.evaluate(SHAPE)  # noqa: E731
    lit = lambda: page.locator(f"{present} .edit-cell-on").count()  # noqa: E731
    kind = lambda: page.evaluate("SlideEditor.state().selected")  # (what the thing selected shows: a table in its wrapper is "table")  # noqa: E731
    cell = lambda words: page.locator(f"{present} td, {present} th").filter(has_text=words).first  # noqa: E731
    mid = lambda words: fixture.centre(cell(words))  # noqa: E731
    key = lambda name, wait=300: session.key(name, wait)  # noqa: E731

    def drag(a, b):
        (x0, y0), (x1, y1) = mid(a), mid(b)
        fixture.drag(page, (x0, y0), (x1, y1), steps=4, via=((x0 + x1) / 2, (y0 + y1) / 2), wait=300)

    def tool(name):
        page.click(f'[data-tool="{name}"]')
        page.wait_for_timeout(400)

    def select_table():
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        page.wait_for_timeout(150)
        cell("a1").click()
        page.wait_for_timeout(300)

    def into(words):  # (level 3: the cell selected by a click, then F2, the cursor after its words)
        page.mouse.click(*mid(words))
        page.wait_for_timeout(500)
        key("F2")

    original = text()
    select_table()
    expect(kind() == "table", f"a click on a cell selects the table: {kind()}")

    # A drag from a1 to b2 selects four cells, lit; the table does not move and the file is unchanged.
    box0 = page.locator(f"{present} table").bounding_box()
    drag("a1", "b2")
    box1 = page.locator(f"{present} table").bounding_box()
    expect(lit() == 4, f"a drag across 2 × 2 cells lights {lit()}")
    expect(abs(box0["x"] - box1["x"]) < 1 and abs(box0["y"] - box1["y"]) < 1 and text() == original, "the drag across cells moved the table or changed the file")
    expect(kind() == "table" and not page.evaluate("SlideEditor.state().typing"), "after the drag the table is selected and not typed in")
    session.shot("tables-range")
    # Drawn as a spreadsheet's range: one outline around the four (each cell draws only its outer sides), no outline per
    # cell, one tint for all but the cell the drag started from; the same tint on the header's row.
    drawn = lambda: page.evaluate("""[...document.querySelectorAll('section.present .edit-cell-on')].map((c) => { const s = getComputedStyle(c), v = (n) => s.getPropertyValue(n).trim();
      return [c.textContent.trim(), ['t', 'r', 'b', 'l'].filter((k) => v('--cell-' + k) === '2px').join(''), s.outlineStyle, v('--cell-tint') === 'transparent' ? 'plain' : v('--cell-tint'), c.classList.contains('edit-cell-from')]; })""")  # noqa: E731
    got = drawn()
    sides, tints = {c[0]: c[1] for c in got}, {c[3] for c in got if c[0] != "a1"}
    expect(sides == {"a1": "tl", "b1": "tr", "a2": "bl", "b2": "rb"} and all(c[2] == "none" for c in got), f"a range has one outline around it, none per cell: {got}")
    expect([c[0] for c in got if c[4]] == ["a1"] and [c[3] for c in got if c[0] == "a1"] == ["plain"] and len(tints) == 1 and "plain" not in tints,
           f"the cell the range started from has no tint, the others one and the same: {got}")
    drag("H2", "c1")
    got = drawn()
    expect({c[0]: c[1] for c in got} == {"H2": "tl", "H3": "tr", "b1": "bl", "c1": "rb"} and len({c[3] for c in got if c[0] != "H2"}) == 1 and [c[0] for c in got if c[4]] == ["H2"],
           f"a range over the header's row and a body row has the same tint in both: {got}")
    session.shot("tables-range-header")
    drag("a1", "b2")

    # Merge cells from the row: one cell, rowspan 2, colspan 2, the words joined; the grid whole; one Ctrl+Z.
    expect(page.locator('[data-tool="merge-cells"]').is_enabled(), "Merge cells is not enabled with four cells selected")
    tool("merge-cells")
    s = shape()
    expect("a1a2b1b2|r2|c2" in "".join(s["cells"][1]).replace(" ", "") or any(c.startswith("a1") and "|r2|c2" in c for c in s["cells"][1]),
           f"merged: the cells read {s['cells']}")
    expect(s["widths"] == [3, 3, 3, 3], f"after merging the grid is not whole: {s['widths']}")
    t = text()
    expect('rowspan="2"' in t and 'colspan="2"' in t, "the file holds no rowspan/colspan after merging")
    key("Control+z", 500)
    expect(text() == original, "one Ctrl+Z does not undo the merge")
    key("Control+y", 500)
    expect('rowspan="2"' in text(), "Ctrl+Y does not merge again")

    # Split cell (the merged one, last clicked): nine cells again, the words in the first.
    select_table()  # (the click selecting the table makes the merged cell the one last clicked)
    expect(page.locator('[data-tool="split-cell"]').is_enabled(), "Split cell is not enabled on a merged cell")
    tool("split-cell")
    s = shape()
    expect(s["widths"] == [3, 3, 3, 3] and all(len(r) == 3 for r in s["cells"]) and "rowspan" not in text(), f"split: the rows read {s['cells']}")
    key("Control+z", 500)

    # A merged cell down two rows (b1, b2); a row inserted between them makes it three rows tall.
    key("Control+z", 500)
    expect(text() == original, "two Ctrl+Z do not bring back the table as it was")
    select_table()
    drag("b1", "b2")
    tool("merge-cells")
    select_table()
    tool("row-below")
    s = shape()
    expect(s["widths"] == [3, 3, 3, 3, 3] and any("|r3" in c for c in s["cells"][1]), f"a row inside a merged cell: {s['cells']}, widths {s['widths']}")
    tool("row-delete")
    s = shape()
    expect(s["widths"] == [3, 3, 3, 3] and any("|r2" in c for c in s["cells"][1]), f"that row deleted: {s['cells']}")

    # The right-click menu: Rows ▸, Columns ▸, Merge cells, Split cell; Columns ▸ Insert column to the right.
    x, y = mid("c1")
    page.mouse.click(x, y, button="right")
    page.wait_for_timeout(300)
    items = page.evaluate("[...document.querySelectorAll('.mb-menu.mb-context .mb-item')].map((b) => b.dataset.label)")
    expect(all(k in items for k in ("Rows", "Columns", "Merge cells", "Split cell")), f"the right-click menu on a cell lists {items}")
    page.hover('.mb-menu.mb-context .mb-item[data-label="Columns"]')
    page.wait_for_timeout(250)
    page.click('.mb-menu[data-depth="1"] .mb-item[data-label="Insert column to the right"]')
    page.wait_for_timeout(400)
    s = shape()
    expect(s["widths"] == [4, 4, 4, 4], f"Columns ▸ Insert column to the right: widths {s['widths']}")
    key("Control+z", 500)

    # Shift+click extends from the cell last clicked; Esc lets the cells go, the table still selected.
    select_table()
    page.keyboard.down("Shift")
    page.mouse.click(*mid("c2"))
    page.keyboard.up("Shift")
    page.wait_for_timeout(300)
    expect(lit() >= 4, f"Shift+click from a1 to c2 lights {lit()} cells")
    key("Escape")
    expect(lit() == 0 and kind() == "table", f"Esc: {lit()} cells still lit, selected {kind()}")

    # Align text in the selected cells only.
    drag("c2", "c3")
    page.click('[data-tool="valign"]')
    page.wait_for_timeout(250)
    page.click('.tb-menu [data-item="valign-bottom"]')
    page.wait_for_timeout(400)
    expect(text().count("vertical-align: bottom") == 2 or text().count("vertical-align:bottom") == 2, f"Align text Bottom on two cells wrote it {text().count('vertical-align')} times")
    key("Control+z", 500)
    # The slide list's picture, drawn while cells are lit, shows the cells as they are, not lit as selected.
    drag("c2", "c3")
    page.evaluate("SlideOutline.draw()")
    page.wait_for_timeout(300)
    thumbs = page.evaluate("[document.querySelectorAll('.ws-thumb').length, document.querySelectorAll('.ws-thumb .edit-cell-on').length]")
    expect(lit() == 2 and thumbs[0] > 0 and thumbs[1] == 0, f"the slide list's picture with {lit()} cells lit: {thumbs[1]} lit cells in {thumbs[0]} pictures")
    key("Escape")

    # Delete empties the selected cells; the table stays.
    drag("c2", "c3")
    key("Delete", 400)
    s = shape()
    expect(kind() == "table" and "<table" in text() and "c2" not in text() and "c3" not in text() and "b3" in text(), f"Delete with cells selected: {s['cells']}")
    key("Control+z", 500)

    # Formatting a range keeps the range, so several things are applied in a row: from the row of tools, a key, a menu.
    before = text()
    drag("b2", "c3")
    where = lambda: page.evaluate("(() => { const a = SlideTables.range(); return a ? [a.r0, a.c0, a.r1, a.c1, a.fr, a.fc] : null; })()")  # noqa: E731
    first, n = where(), lit()
    kept = {}
    for name in ("bold", "italic", "align-center"):
        tool(name)
        kept[name] = (lit(), where())
    key("Control+b", 400)
    kept["Ctrl+B"] = (lit(), where())
    page.click('[data-tool="valign"]')
    page.wait_for_timeout(250)
    page.click('.tb-menu [data-item="valign-middle"]')
    page.wait_for_timeout(400)
    kept["valign"] = (lit(), where())
    expect(n >= 4 and all(v == (n, first) for v in kept.values()), f"formatting a range of cells keeps the same range selected: {n} cells at {first}, {kept}")
    page.click('[data-tool="cell-text"]')
    page.wait_for_timeout(300)
    page.locator(".cp-swatch:not(.cp-plus)").first.click()
    page.wait_for_timeout(400)
    kept["text colour"] = (lit(), where())
    slanted = len(__import__("re").findall(r"<t[dh][^>]*>\s*<(?:em|i)>", text()))
    styled = [len(__import__("re").findall(r"<t[dh][^>]*style=\"[^\"]*" + css, text())) for css in ("text-align", "vertical-align", r"(?<![-\w])color")]
    expect(all(v == (n, first) for v in kept.values()) and styled == [n, n, n], f"alignment, Align text and the text's colour are written in those {n} cells alone, the range kept: {styled}, {kept}")
    expect(slanted == n, f"italics are in those {n} cells alone: {slanted}")
    expect(kind() == "table" and not page.evaluate("SlideEditor.state().typing"), "after formatting the cells the table is selected and not typed in")
    key("Control+z", 500)
    back = (lit(), where())
    key("Control+y", 500)
    expect(back == (n, first) and (lit(), where()) == (n, first), f"undo and redo keep the range: {back}, {(lit(), where())}")
    for _ in range(8):
        if text() == before:
            break
        key("Control+z", 400)
    expect(text() == before, "the formatting is undone step by step")
    key("Escape")

    # A column's edge dragged: <colgroup> with a width per column, the first column wider; one Ctrl+Z.
    before = text()
    select_table()
    a = cell("a1").bounding_box()
    w0 = a["width"]
    x, y = a["x"] + a["width"], a["y"] + a["height"] / 2
    page.mouse.move(x - 10, y)
    page.mouse.move(x, y)
    page.wait_for_timeout(100)
    resize = page.evaluate("document.documentElement.classList.contains('edit-col-edge')")
    page.mouse.down()
    page.mouse.move(x + 60, y, steps=6)
    page.mouse.up()
    page.wait_for_timeout(500)
    t = text()
    expect(resize and "<colgroup>" in t and t.count("<col ") == 3, f"a column's edge dragged: resize cursor {resize}, colgroup {t.count('<col ')} cols")
    expect(cell("a1").bounding_box()["width"] > w0 + 30, f"the first column did not widen: {w0} → {cell('a1').bounding_box()['width']}")
    key("Control+z", 500)
    expect(text() == before, "one Ctrl+Z does not undo the column's width")
    key("Control+y", 500)

    # The table's look (2026-12-06): Banded rows off writes plain-rows and draws no bands; Table look plain takes
    # deck-table away (the header row unfilled) and greys Banded rows; one Ctrl+Z each.
    band = f"(() => getComputedStyle(document.querySelector('{present} tbody tr:nth-child(2) td')).backgroundColor)()"
    head = f"(() => getComputedStyle(document.querySelector('{present} th')).backgroundColor)()"
    clear = ("rgba(0, 0, 0, 0)", "transparent")
    select_table()
    banded, filled = page.evaluate(band), page.evaluate(head)
    tool("table-stripes")
    expect("deck-table plain-rows" in text() and page.evaluate(band) in clear and banded not in clear, f"Banded rows off: {banded} → {page.evaluate(band)}")
    tool("table-look")
    t = text()
    expect("deck-table" not in t and page.evaluate(head) in clear and filled not in clear and page.locator('[data-tool="table-stripes"]').is_disabled(),
           f"Table look plain: header {filled} → {page.evaluate(head)}, {t[t.find('<table'):t.find('<table') + 40]!r}")
    key("Control+z", 500)
    key("Control+z", 500)
    expect('<table class="deck-table">' in text(), "two Ctrl+Z do not give the table its look back")

    # With the table chosen, Enter, F2 or a letter types in the cell last clicked, all its words chosen, a letter replacing
    # them (as a text box chosen); with no cell of it clicked, the first cell.
    typing_in = lambda: page.evaluate("(() => { const e = SlideEditor.host.editing; return e ? [e.live.textContent, getSelection().toString()] : null; })()")  # noqa: E731
    session.set_text(original, wait=500)  # (the table as it began: no merged cells)
    # A drag from a cell being typed in into the next: typing ends and both cells are lit at the first move into it
    # (the slide is drawn anew as the typing ends: it lit nothing until the pointer moved again, nothing if it stopped there).
    pace[0] = 1  # (this case needs its waits whole: with shorter ones the press does not end the typing)
    select_table()
    page.wait_for_timeout(500)
    into("a1")
    (x0, y0), (x1, y1) = mid("a1"), mid("b1")
    page.mouse.move(x0, y0)
    page.mouse.down()
    page.mouse.move(x0 + 5, y0)
    page.mouse.move(x1, y1)
    page.wait_for_timeout(150)
    lit_at_once = lit()
    page.mouse.up()
    page.wait_for_timeout(300)
    expect(lit_at_once == 2 and lit() == 2 and not page.evaluate("SlideEditor.state().typing") and kind() == "table",
           f"a drag from a cell typed in into the next lit {lit_at_once} cells at the first move into it, {lit()} after (typing {page.evaluate('SlideEditor.state().typing')})")
    pace[0] = PACE
    key("Escape")
    for press, words in (("Enter", "b2"), ("F2", "c3")):
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        page.wait_for_timeout(150)
        cell(words).click()
        page.wait_for_timeout(300)
        key(press)
        expect(kind() == "table" and typing_in() == [words, words], f"{press} with the table chosen after a click on {words}: typing in {typing_in()}")
        key("Escape")
    before = text()
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    cell("a3").click()
    page.wait_for_timeout(300)
    page.keyboard.type("Qz")
    page.wait_for_timeout(200)
    key("Escape")
    expect("<td>Qz</td>" in text() and "a3" not in text() and kind() == "table", f"a letter typed with the table chosen did not replace the words of the cell last clicked: {shape()['cells']}")
    key("Control+z", 500)
    expect(text() == before, "one Ctrl+Z does not take back the words typed in the cell")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.evaluate("SlideEditor.host.select([...document.querySelectorAll('.reveal .present table')].map((t) => SlideEditor.host.sourceOf(t)).find(Boolean))")
    page.evaluate("SlideTables.setLast(document.querySelector('.reveal .present table'), 99, 0)")  # (a cell no longer there: the first)
    page.wait_for_timeout(200)
    key("Enter")
    expect(typing_in() == ["H1", "H1"], f"Enter with no cell clicked did not type in the first cell: {typing_in()}")
    key("Escape")
    # A chart's data table stays out of it (its data has a form of its own): Enter or a letter types in none of its cells.
    session.set_text(original.replace("</section>", '  <div class="el el-chart"><figure class="chart" data-chart="bar">\n    <table>\n      <thead><tr><th></th><th>n</th></tr></thead>\n'
                                      "      <tbody><tr><th>x</th><td>3</td></tr></tbody>\n    </table>\n  </figure></div>\n</section>"), wait=600)
    page.evaluate("""() => { const h = SlideEditor.host; for (const t of document.querySelectorAll('.reveal .present figure.chart table')) { const el = h.sourceOf(t); if (el) h.select(el); } }""")
    page.wait_for_timeout(200)
    chart_chosen = page.evaluate("!!(SlideEditor.host.selected && (SlideEditor.host.selected.closest('figure.chart') || SlideEditor.host.selected.querySelector(':scope > figure.chart')))")
    key("Enter")
    page.keyboard.type("k")
    page.wait_for_timeout(200)
    expect(chart_chosen and not page.evaluate("SlideEditor.state().typing") and "<td>3</td>" in text() and ">k<" not in text(),
           f"Enter or a letter with a chart's table chosen (chosen: {chart_chosen}) typed in it: typing {page.evaluate('SlideEditor.state().typing')}")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")

    # Keys while typing in a cell: Right at its end and Left at its start go to the cell after or before; Up on its first
    # line and Down on its last to the cell above or below (inside a cell of two paragraphs Up moves in it first); at the
    # table's top and bottom they stay; Tab the next cell, its words chosen, Shift+Tab in the first stays; Ctrl+A the
    # cell's words, again every cell (lit, typing ended).
    session.set_text(original.replace("<td>b2</td>", "<td><p>m1</p><p>m2</p></td>"), wait=500)
    here = lambda: page.evaluate("(() => { const e = SlideEditor.host.editing; return e ? e.live.textContent.trim().replace(/\\s+/g, '') : null; })()")  # noqa: E731
    walk = []
    select_table()
    page.wait_for_timeout(500)
    into("a2")
    for press in ("ArrowRight", "ArrowRight", "ArrowLeft", "ArrowLeft", "ArrowLeft", "ArrowLeft", "ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "End", "ArrowRight"):
        key(press, 120)
        walk.append(here())
    page.keyboard.type("!")
    page.wait_for_timeout(150)
    expect(set(walk) == {"a2"} and here() == "a2!", f"the arrows while typing in a cell left it, or the cursor was lost: {walk}, then {here()}")
    key("Escape")
    expect(page.evaluate("(() => { const a = SlideTables.range(); return a ? [a.r0, a.c0] : null; })()") == [2, 0] and not page.evaluate("SlideEditor.state().typing"), "Esc while typing in a2 did not leave that cell selected")
    key("Control+z", 400)
    select_table()
    page.mouse.click(*mid("H1"))
    page.wait_for_timeout(300)
    # Keys as a spreadsheet's. While typing: Shift+Tab and Tab end the typing and select the cell before or the next
    # (the first cell stays), Enter the cell below, Esc keeps the cell; Shift+Enter is a new line in the cell.
    at = lambda: page.evaluate("(() => { const a = SlideTables.range(), e = SlideEditor.host.editing; return [a ? [a.r0, a.c0, a.r1, a.c1] : null, !!e, SlideEditor.state().selected]; })()")  # noqa: E731
    one = lambda r, c: [[r, c, r, c], False, "table"]  # (that cell selected, not typed in, the table selected)  # noqa: E731
    key("Shift+Tab")
    stayed = at()
    key("Tab")
    expect(stayed == one(0, 0) and at() == one(0, 1) and lit() == 1, f"Shift+Tab while typing in the first cell: {stayed}; then Tab: {at()}")
    drawn_one = page.evaluate("(() => { const s = getComputedStyle(document.querySelector('section.present .edit-cell-on')), v = (n) => s.getPropertyValue(n).trim(); return [['t', 'r', 'b', 'l'].map((k) => v('--cell-' + k)).join(' '), v('--cell-tint')]; })()")
    expect(drawn_one == ["2px 2px 2px 2px", "transparent"], f"a single selected cell is one outline, no tint: {drawn_one}")
    session.shot("tables-one-cell")
    # A cell selected, not typing: arrows move, Shift+arrows grow the range from where it started, Tab wraps to the next
    # row, Enter goes down, at the edges they stay.
    walk = []
    for press in ("ArrowDown", "ArrowRight", "ArrowRight", "ArrowLeft", "ArrowUp", "ArrowUp", "Tab", "Tab", "Shift+Tab", "Enter", "Enter", "ArrowDown", "ArrowDown", "ArrowDown"):
        key(press, 150)
        walk.append(at()[0][:2] if at()[0] and not at()[1] else at())
    expect(walk == [[1, 1], [1, 2], [1, 2], [1, 1], [0, 1], [0, 1], [0, 2], [1, 0], [0, 2], [None, True, "table"], [1, 2], [2, 2], [3, 2], [3, 2]], f"arrows, Tab, Shift+Tab and Enter (into the cell, then to the one below) with a cell selected went {walk}")
    key("Shift+ArrowLeft", 150)
    key("Shift+ArrowUp", 150)
    grown = page.evaluate("(() => { const a = SlideTables.range(); return [a.r0, a.c0, a.r1, a.c1, a.fr, a.fc]; })()")
    key("Shift+ArrowRight", 150)
    shrunk = page.evaluate("(() => { const a = SlideTables.range(); return [a.r0, a.c0, a.r1, a.c1, a.fr, a.fc]; })()")
    expect(grown == [2, 1, 3, 2, 3, 2] and lit() == 2 and shrunk == [2, 2, 3, 2, 3, 2], f"Shift with an arrow grows and shrinks the range from the cell it started at: {grown}, then {shrunk}")
    key("ArrowLeft", 150)
    expect(at() == one(3, 1), f"an arrow alone goes from the cell the range started at, one cell selected: {at()}")
    # F2 types after the cell's words; Enter ends it and selects the cell below (the last row: that cell); Esc while
    # typing keeps the cell selected; a letter starts over the words; Shift+Enter is a new line in the cell.
    before = text()
    key("ArrowUp", 150)
    key("F2", 300)
    page.keyboard.type("X")
    page.wait_for_timeout(150)
    typed = typing_in()
    key("Enter", 400)
    expect(typed and typed[0].replace(" ", "") == "m1m2X" or typed and typed[0].strip().endswith("X"), f"F2 types after the cell's words: {typed}")
    expect(at() == one(3, 1), f"Enter while typing ends it and selects the cell below: {at()}")
    page.keyboard.type("Q")
    page.wait_for_timeout(200)
    over = typing_in()
    key("Shift+Enter", 200)
    page.keyboard.type("r")
    page.wait_for_timeout(200)
    key("Escape", 400)
    expect(over and over[0].strip() == "Q" and "Q<br>r" in text().replace("\n", "") and "b3" not in text(), f"a letter typed over a selected cell replaces its words, Shift+Enter is a new line in it: {over}, {shape()['cells']}")
    expect(at() == one(3, 1), f"Esc while typing ends it and keeps the cell selected: {at()}")
    key("Delete", 400)
    expect(at() == one(3, 1) and "Q<br>r" not in text().replace("\n", ""), f"Delete empties the selected cell and keeps it selected: {at()}")
    # Tab in the last cell adds a row and selects its first cell; with the table selected as a whole, Tab is the
    # editor's next thing on the slide.
    key("ArrowRight", 150)
    rows = shape()["rows"]
    key("Tab", 500)
    expect(shape()["rows"] == rows + 1 and at() == one(rows, 0), f"Tab in the last cell: {shape()['rows']} rows (were {rows}), at {at()}")
    key("Escape", 200)
    expect(at() == [None, False, "table"], f"Esc lets the cell go and leaves the table selected: {at()}")
    key("Tab", 300)
    expect(kind() != "table" and at()[0] is None, f"Tab with the table selected as a whole goes to the next thing on the slide: {kind()}")
    # Several ranges at once, as a spreadsheet's with Ctrl: Ctrl+click adds a cell, Ctrl+drag a range, Ctrl+click on a
    # selected cell takes it away; Shift+click and Shift+arrow extend the last range; each range has its own outline;
    # the tools act on every selected cell; a plain arrow starts over.
    session.set_text(original, wait=500)
    select_table()
    drag("a1", "b2")
    ranges = lambda: page.evaluate("SlideTables.ranges()")  # noqa: E731
    page.keyboard.down("Control")
    page.mouse.click(*mid("c3"))
    page.wait_for_timeout(200)
    added = (ranges(), lit(), at()[1:])
    (x0, y0), (x1, y1) = mid("H3"), mid("c1")
    page.mouse.move(x0, y0)
    page.mouse.down()
    page.mouse.move(x0, y0 + 4)
    page.mouse.move(x1, y1, steps=3)
    page.mouse.up()
    page.wait_for_timeout(300)
    page.keyboard.up("Control")
    expect(added == ([[1, 0, 2, 1], [3, 2, 3, 2]], 5, [False, "table"]), f"Ctrl+click adds a cell to the cells selected: {added}")
    expect(ranges() == [[1, 0, 2, 1], [3, 2, 3, 2], [0, 2, 1, 2]] and lit() == 7, f"Ctrl+drag adds a range: {ranges()}, {lit()} lit")
    got = {c[0]: (c[1], c[4]) for c in drawn()}
    expect(got["c3"] == ("trbl", False) and got["H3"] == ("trl", True) and got["c1"] == ("rbl", False) and got["a1"] == ("tl", False) and got["b2"] == ("rb", False),
           f"each range has its own outline, and the last one holds the cell it started at: {got}")
    session.shot("tables-ranges")
    before = text()
    tool("align-right")
    tool("italic")
    right = len(__import__("re").findall(r"<t[dh] style=\"text-align:\s*right", text()))
    slant = len(__import__("re").findall(r"<t[dh][^>]*>\s*<(?:em|i)>", text()))
    expect(right == 7 and slant == 7 and ranges() == [[1, 0, 2, 1], [3, 2, 3, 2], [0, 2, 1, 2]], f"alignment and italics reach all seven selected cells, the ranges kept: {right}, {slant}, {ranges()}")
    expect(not page.locator('[data-tool="merge-cells"]').is_disabled() and page.evaluate("SlideTables.canMerge()"), "Merge cells acts on the last range, which here has two cells")
    key("Shift+ArrowLeft", 200)
    expect(ranges() == [[1, 0, 2, 1], [3, 2, 3, 2], [0, 1, 1, 2]], f"Shift with an arrow extends the last range: {ranges()}")
    page.keyboard.down("Control")
    page.mouse.click(*mid("a2"))
    page.wait_for_timeout(200)
    page.keyboard.up("Control")
    expect(lit() == 7 and "a2" not in {c[0] for c in drawn()} and ranges() == [[1, 0, 1, 1], [2, 1, 2, 1], [3, 2, 3, 2], [0, 1, 1, 2]], f"Ctrl+click on a selected cell takes it away: {ranges()}, {lit()} lit")
    key("Delete", 400)
    gone = [w for w in ("a1", "b1", "b2", "c3", "H2", "H3", "c1") if f">{w}<" in text()]
    expect(not gone and ">a2<" in text() and lit() == 7, f"Delete empties every selected cell and no other: still there {gone}, {shape()['cells']}")
    key("ArrowDown", 200)
    expect(len(ranges()) == 1 and lit() == 1, f"a plain arrow starts over with one cell: {ranges()}")
    for _ in range(6):
        if text() == before:
            break
        key("Control+z", 400)
    expect(text() == before, "the changes to the several ranges are undone step by step")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")

    # Distribute columns and rows evenly, as PowerPoint's: the columns or rows the selected cells touch get the same
    # size and keep their total; with no cells selected, all of the table's; greyed with fewer than two.
    live = lambda: page.evaluate("""(() => { const t = document.querySelector('section.present table'), k = Reveal.getScale();
      return { cols: [...t.rows[1].cells].map((c) => Math.round(c.getBoundingClientRect().width / k)), rows: [...t.rows].map((r) => Math.round(r.getBoundingClientRect().height / k)),
        wide: Math.round(t.getBoundingClientRect().width / k), high: Math.round(t.getBoundingClientRect().height / k) }; })()""")  # noqa: E731
    cols = lambda: [float(v) for v in __import__("re").findall(r'<col style="width:\s*([\d.]+)%', text())]  # noqa: E731
    trs = lambda: __import__("re").findall(r"<tr(?: style=\"height:\s*([\d.]+(?:px|%))\")?>", text())  # noqa: E731
    can = lambda what: page.evaluate(f"[SlideTables.canEven('{what}'), SlideTools.get('{what}-even').state().enabled]")  # noqa: E731

    def even(what):
        button = page.locator(f'[data-tool="{what}-even"]')
        if button.count() and button.first.is_visible():
            button.first.click()
        else:  # (folded away for room: the tool itself)
            page.evaluate(f"SlideTools.get('{what}-even').run()")
        page.wait_for_timeout(400)

    uneven = original.replace('<table class="deck-table">', '<table class="deck-table"><colgroup><col style="width:20%"><col style="width:30%"><col style="width:50%"></colgroup>').replace("<tr><td>a2</td>", '<tr style="height:150px"><td>a2</td>')
    session.set_text(uneven, wait=500)
    select_table()
    was = live()
    drag("b1", "c2")
    expect(can("cols") == [True, True] and can("rows") == [True, True], f"with cells in two columns and two rows selected both Distribute tools are there: {can('cols')}, {can('rows')}")
    even("cols")
    now = live()
    expect(cols() == [20, 40, 40] and abs(now["cols"][1] - now["cols"][2]) <= 2 and abs(now["wide"] - was["wide"]) <= 1 and lit() == 4,
           f"Distribute columns evenly: the two columns of the selected cells share their width, the first and the table keep theirs: {cols()}, {was['cols']} → {now['cols']}")
    even("rows")
    now = live()
    expect(abs(now["rows"][1] - now["rows"][2]) <= 2 and abs(now["rows"][1] + now["rows"][2] - was["rows"][1] - was["rows"][2]) <= 3 and now["rows"][0] == was["rows"][0] and trs()[0] == "" and trs()[3] == "" and trs()[1] == trs()[2] != "",
           f"Distribute rows evenly: the two rows of the selected cells are as high as each other and together as before, the others untouched: {was['rows']} → {now['rows']}, {trs()}")
    key("Control+z", 400)
    key("Control+z", 400)
    expect(text() == uneven, "each Distribute is one step back")
    key("Escape", 200)
    key("Escape", 200)
    select_table()
    expect(page.evaluate("SlideTables.ranges().length") == 0 and can("cols") == [True, True], "with no cells selected Distribute takes the whole table")
    even("cols")
    even("rows")
    now = live()
    expect(cols() == [33.3, 33.3, 33.3] and max(now["cols"]) - min(now["cols"]) <= 2 and max(now["rows"]) - min(now["rows"]) <= 2 and abs(now["wide"] - was["wide"]) <= 1,
           f"with no cells selected every column and every row is evened out: {cols()}, {now}")
    drag("a1", "a2")
    expect(can("cols") == [False, False] and can("rows") == [True, True], f"cells in one column only: Distribute columns is greyed, rows is not: {can('cols')}, {can('rows')}")
    key("Escape", 200)

    # The edge between two rows, dragged: the row above it higher, the one below lower by as much (never lower than its
    # words need). A double click on a column's edge: that column as wide as its words need, the table by the difference.
    session.set_text(uneven, wait=500)
    select_table()
    was = live()
    box = cell("a1").bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"]
    page.mouse.move(x, y - 1)
    page.wait_for_timeout(150)
    cursor = page.evaluate("document.documentElement.classList.contains('edit-row-edge')")
    fixture.drag(page, (x, y - 1), (x, y + 29), steps=4, wait=400)
    now = live()
    k = page.evaluate("Reveal.getScale()")
    expect(cursor and abs(now["rows"][1] - was["rows"][1] - 30 / k) <= 3 and abs(now["rows"][2] - was["rows"][2] + 30 / k) <= 3 and now["high"] == was["high"] and trs()[1].endswith("px") and trs()[2].endswith("px") and trs()[0] == "",
           f"the edge between two rows dragged: those two rows change and the table stays as high: cursor {cursor}, {was['rows']} → {now['rows']}, {trs()}")
    key("Control+z", 400)
    expect(text() == uneven, "the rows' drag is one step back")
    long = uneven.replace("<td>a1</td>", "<td>a1 with more words than fit</td>")
    session.set_text(long, wait=500)
    select_table()
    was = live()
    box = cell("a1 with").bounding_box()
    x, y = box["x"] + box["width"], box["y"] + box["height"] / 2
    page.mouse.move(x - 1, y)
    page.mouse.click(x - 1, y)
    page.mouse.click(x - 1, y)
    page.wait_for_timeout(500)
    now = live()
    grown = now["cols"][0] - was["cols"][0]
    expect(was["rows"][1] > now["rows"][1] and grown > 40 and abs(now["wide"] - was["wide"] - grown) <= 3 and abs(now["cols"][1] - was["cols"][1]) <= 2 and abs(now["cols"][2] - was["cols"][2]) <= 2
           and page.evaluate("(() => { const c = [...document.querySelectorAll('section.present td')].find((d) => d.textContent.startsWith('a1 with')), r = document.createRange(); r.selectNodeContents(c); return r.getClientRects().length; })()") == 1 and now["wide"] < 1100,
           f"a double click on a column's edge fits the column to its words, the table wider by as much, the other columns as they were: {was} → {now}")
    key("Control+z", 400)
    expect(text() == long, "fitting a column is one step back")
    key("Escape", 200)
    key("Escape", 200)

    # Resizing the table resizes its cells: the table fills its box. A side handle: the columns share the change in
    # proportion; the bottom handle: the rows do (written as each row's share); a corner both, Shift keeping the
    # table's proportions; and the box is never lower than the rows' words need: let go lower, it grows back.
    def pull(h, dx, dy, shift=False):
        b = page.locator(f'.edit-handle[data-h="{h}"]').first.bounding_box()
        x, y = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
        page.mouse.move(x, y)
        page.mouse.down()
        if shift:
            page.keyboard.down("Shift")
        page.mouse.move(x + dx / 2, y + dy / 2, steps=3)
        page.mouse.move(x + dx, y + dy, steps=3)
        page.mouse.up()
        if shift:
            page.keyboard.up("Shift")
        page.wait_for_timeout(500)

    session.set_text(original, wait=500)
    select_table()
    was = live()
    k = page.evaluate("Reveal.getScale()")
    box_of = lambda: (__import__("re").search(r'<div class="el el-table"([^>]*)>', text()) or [None, ""])[1]  # noqa: E731
    near = lambda got, want, by=0.04: all(abs(g / w - 1) <= by for g, w in zip(got, want))  # noqa: E731
    pull("e", 120, 0)
    wide = live()
    f = wide["wide"] / was["wide"]
    expect(abs(wide["wide"] - was["wide"] - 120 / k) <= 3 and near(wide["cols"], [c * f for c in was["cols"]]) and wide["rows"] == was["rows"] and "width" in box_of() and "height" not in box_of(),
           f"a side handle: the table is wider and its columns share the change in proportion, the rows as they were: {was} → {wide}, {box_of()}")
    pull("s", 0, 90)
    tall = live()
    f = tall["high"] / wide["high"]
    expect(abs(tall["high"] - wide["high"] - 90 / k) <= 3 and near(tall["rows"], [r * f for r in wide["rows"]]) and tall["cols"] == wide["cols"] and "height" in box_of()
           and trs()[0].endswith("px") and all(v.endswith("%") for v in trs()[1:]),
           f"the bottom handle: the table is higher and its rows share the change in proportion, the header row too: {wide['rows']} → {tall['rows']}, {box_of()}, {trs()}")
    key("Control+z", 400)
    expect(live()["rows"] == wide["rows"] and trs() == ["", "", "", ""] and "height" not in box_of(), f"the height and the rows' shares are one step back: {trs()}, {box_of()}")
    key("Control+y", 400)
    pull("se", 60, 60)
    both = live()
    expect(abs(both["wide"] - tall["wide"] - 60 / k) <= 3 and abs(both["high"] - tall["high"] - 60 / k) <= 3 and near(both["rows"], [r * both["high"] / tall["high"] for r in tall["rows"]])
           and near(both["cols"], [c * both["wide"] / tall["wide"] for c in tall["cols"]]),
           f"a corner: wider and higher, the rows and columns sharing both changes: {tall} → {both}")
    session.shot("tables-resized")
    pull("se", 50, 10, shift=True)
    kept = live()
    expect(kept["wide"] > both["wide"] + 8 and abs(kept["wide"] / kept["high"] - both["wide"] / both["high"]) <= 0.05 and near(kept["rows"], [r * kept["high"] / both["high"] for r in both["rows"]]),
           f"a corner with Shift keeps the table's proportions, the rows with it: {both} → {kept}")
    pull("s", 0, -500)
    low = live()
    expect(abs(low["high"] - was["high"]) <= 4 and low["rows"][0] <= was["rows"][0] + 3 and page.evaluate("(() => { const t = document.querySelector('section.present table'); return Math.abs(t.getBoundingClientRect().height - t.parentElement.getBoundingClientRect().height) < 1.5; })()"),
           f"let go lower than the rows' words need, the box grows back to what they need: {low}, {box_of()}, {trs()}, was {was}, " + str(page.evaluate("(() => { const t = document.querySelector('section.present table'), b = t.parentElement, c = getComputedStyle(b); return ['table', t.getBoundingClientRect().height, 'box', b.getBoundingClientRect().height, c.minHeight, c.display, getComputedStyle(b.parentElement).display]; })()")))
    # (and the height written is the one it has, so Size's "Fixed, N px" says the truth: not the low one let go at)
    said_high = float((__import__("re").search(r"height:\s*([\d.]+)px", box_of()) or [0, "0"])[1])
    size_tip = page.evaluate("SlideTools.get('stack-size').state(SlideTools.ctx()).tip || ''")
    expect(abs(said_high - low["high"]) <= 2 and str(round(said_high)) in size_tip, f"the height written for a table let go too low is the one it has: {said_high} written, {low['high']} drawn, Size says {size_tip!r}")
    key("Escape", 200)
    key("Escape", 200)
    session.set_text(original.replace("<td>b2</td>", "<td><p>m1</p><p>m2</p></td>"), wait=500)
    select_table()
    page.wait_for_timeout(500)
    into("H2")
    key("Control+a")
    chose = typing_in()
    key("Control+a", 400)
    expect(chose == ["H2", "H2"] and lit() == 12 and not page.evaluate("SlideEditor.state().typing") and kind() == "table", f"Ctrl+A in a cell chose {chose}; again lit {lit()} cells")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")

    # A range of cells pasted while typing in a cell (a spreadsheet's table, or its plain copy in tabs) fills the cells
    # from there on, a column added where it runs past the table's edge, a row below; one Ctrl+Z; the cells filled lit.
    session.set_text(original, wait=500)
    paste = """([html, plain]) => { const d = new DataTransfer(); if (html) d.setData('text/html', html); d.setData('text/plain', plain);
      document.activeElement.dispatchEvent(SlideCore.pasteEvent(d)); }"""
    select_table()
    page.wait_for_timeout(500)
    into("b2")
    page.evaluate(paste, ["<table><tr><td>x</td><td><b>y</b></td><td>z</td></tr><tr><td>u</td><td>v</td><td>w</td></tr></table>", "x\ty\tz\nu\tv\tw"])
    page.wait_for_timeout(500)
    s = shape()
    expect(s["cells"][2:] == [["a2", "x", "y", "z"], ["a3", "u", "v", "w"]] and s["cells"][1] == ["a1", "b1", "c1", ""] and s["widths"] == [4, 4, 4, 4]
           and "<b>y</b>" in text() and lit() == 6 and kind() == "table", f"a table pasted in b2: {s['cells']}, {lit()} lit")
    key("Control+z", 500)
    expect(text() == original, "one Ctrl+Z does not take back the cells pasted")
    select_table()
    page.wait_for_timeout(500)
    into("c3")
    page.evaluate(paste, ["", "1\t2\n3\t4\n"])
    page.wait_for_timeout(500)
    s = shape()
    expect(s["cells"][3] == ["a3", "b3", "1", "2"] and s["cells"][4] == ["", "", "3", "4"] and s["widths"] == [4, 4, 4, 4, 4], f"tab-parted lines pasted in c3: {s['cells']}")
    key("Control+z", 500)
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")

    # Every text style in a cell (Benjamin, 2026-12-10): written as in a text thing, the cell's text only; the slide's
    # heading, the table's place and the other cells' words stay; one Ctrl+Z; typing goes on in the cell.
    session.set_text(original, wait=500)
    around = """() => { const s = document.querySelector('.reveal .slides section.present'), r = (el) => { const b = el.getBoundingClientRect(); return [b.x, b.y, b.width].map(Math.round).join(','); };
      return [s.className, s.getAttribute('data-background-color'), r(s.querySelector('.el-text')), r(s.querySelector('table')).split(',').slice(0, 2).join(',')].join(' | '); }"""
    select_table()
    page.wait_for_timeout(500)
    into("b2")
    before, styled, said = page.evaluate(around), {}, {}
    written = {"title": "<h1>b2</h1>", "subtitle": '<p class="subtitle">b2</p>', "heading": "<h2>b2</h2>", "subheading": "<h3>b2</h3>",
               "small-heading": "<h4>b2</h4>", "quote": "<blockquote>b2</blockquote>", "caption": '<p class="caption">b2</p>', "normal": "<td>b2</td>"}
    for style, want in written.items():
        page.locator('.tb-context [data-tool="text-style"]').click()
        page.locator(f'.tb-menu [data-item="style-{style}"]').click()
        page.wait_for_timeout(400)
        t = text()
        styled[style] = want in t and all(f"<td>{w}</td>" in t for w in ("a2", "c2", "b3")) and page.evaluate(around) == before and (typing_in() or [""])[0].strip() == "b2"
        if not styled[style]:
            said[style] = (want in t, page.evaluate(around) == before, typing_in(), t[t.find("<td>a2"):t.find("<td>a2") + 120])
        if style == "title":
            size = page.evaluate("parseFloat(getComputedStyle(document.querySelector('.reveal .present td h1')).fontSize) / parseFloat(getComputedStyle(document.querySelector('.reveal .present td')).fontSize)")
            styled["title is larger"] = size > 1.3
            session.shot("tables-cell-title")
            key("Control+z", 500)
            styled["one Ctrl+Z"] = "<td>b2</td>" in text()
    expect(all(styled.values()), f"every text style in a cell, the cell's text only, typing going on: {styled} {said}")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    session.set_text(original.replace("<td>b2</td>", "<td><h2>b2</h2></td>").replace("<td>c3</td>", '<td><p class="caption">c3</p></td>'), wait=500)
    page.keyboard.press("Control+s")
    page.wait_for_timeout(1200)
    found = validate.validate(session.work).errors
    expect("<h2>b2</h2>" in fixture.read(os.path.join(session.work, "slides", fixture.folder("cells/table"), "slide.html")) and not found,
           f"a heading and a caption in cells, saved, are valid in the format: {found[:3]}")

    # A cell of paragraphs draws as tall as one of lines (deck.css: nothing an import wrote in <br>s moves as it is
    # written in <p>s); a cell with a list beside its paragraphs keeps their spacing.
    forms = '<div class="el el-table"><table><tbody><tr><td id="by-br">one<br>two</td></tr></tbody></table></div>\n' \
        '<div class="el el-table"><table><tbody><tr><td id="by-p"><p>one</p><p>two</p></td></tr></tbody></table></div>\n' \
        '<div class="el el-table"><table><tbody><tr><td id="by-mix"><p>one</p><ul><li>two</li></ul></td></tr></tbody></table></div>\n</section>'
    session.set_text(original.replace("</section>", forms), wait=600)
    tall = page.evaluate("""() => ['by-br', 'by-p'].map((id) => document.querySelector('.reveal .present #' + id).getBoundingClientRect().height)""")
    mix = page.evaluate("getComputedStyle(document.querySelector('.reveal .present #by-mix > p')).marginTop")
    expect(abs(tall[0] - tall[1]) < 0.5 and mix != "0px", f"a cell of <p>s is {tall[1]:.1f} px tall, one of <br>s {tall[0]:.1f} px; a paragraph beside a list: margin {mix}")
    session.set_text(original, wait=400)

    select_table()
    # Three levels, the frame showing which (Benjamin, 2026-12-22). 1, a click: the table, a solid frame and filled
    # handles. 2, a click in a cell: that cell selected, not typed in, the frame thin and dashed, its handles small and
    # hollow. 3, a click in that cell again, however long after (or a double click from the start): the cursor in the cell, its words kept. Esc goes back out one level at a time. A click
    # on another cell while typing selects that cell. Delete at level 1 deletes the table.
    frame = lambda: page.evaluate("""() => { const b = document.querySelector('.edit-box:not(.also)'), s = getComputedStyle(b), d = b.querySelector('.edit-handle[data-h="se"]'), r = d.getBoundingClientRect(), c = getComputedStyle(d);
      return [s.outlineStyle, s.outlineColor === c.backgroundColor ? 'filled' : c.backgroundColor === 'rgb(255, 255, 255)' ? 'hollow' : c.backgroundColor, Math.round(r.width), document.elementFromPoint(r.x + r.width + 1.5, r.y + r.height / 2) === d]; }""")  # noqa: E731
    level = lambda: [page.evaluate("(() => { const a = SlideTables.range(); return a ? [a.r0, a.c0, a.r1, a.c1] : null; })()"), bool(page.evaluate("SlideEditor.state().typing")), kind()]  # noqa: E731
    page.wait_for_timeout(500)
    one_frame, at_one = frame(), level()
    page.mouse.click(*mid("b2"))
    page.wait_for_timeout(500)
    two_frame, at_two = frame(), level()
    session.shot("tables-level-2")
    expect(at_one == [None, False, "table"] and one_frame[:2] == ["solid", "filled"], f"level 1, the table: {at_one}, its frame {one_frame}")
    expect(at_two == [[2, 1, 2, 1], False, "table"] and two_frame[:2] == ["dashed", "hollow"] and two_frame[2] < one_frame[2] and two_frame[3],
           f"level 2, a click in b2 selects the cell and the frame is dashed, its handles small, hollow and pressed from just outside them: {at_two}, {two_frame} (was {one_frame})")
    page.mouse.click(*mid("b2"))  # (half a second after the last: a click of its own, not a double click's second)
    page.wait_for_timeout(500)
    three = page.evaluate("(() => { const e = SlideEditor.host.editing; return e ? e.live.textContent.trim() : null; })()")
    page.keyboard.type("x")
    page.wait_for_timeout(200)
    kept = page.evaluate("(() => { const e = SlideEditor.host.editing; return e ? e.live.textContent.trim() : null; })()")
    expect(three == "b2" and kept and len(kept) == 3 and "x" in kept and frame()[0] == "dashed", f"level 3, a click in the selected cell b2 types in it and keeps its words: {three}, after a letter {kept}, frame {frame()}")
    session.shot("tables-level-3")
    page.mouse.click(*mid("c3"))
    page.wait_for_timeout(500)
    expect(level() == [[3, 2, 3, 2], False, "table"], f"a click on another cell while typing selects that cell: {level()}")
    page.mouse.dblclick(*mid("c3"))
    page.wait_for_timeout(400)
    back = []
    for _ in range(3):
        key("Escape", 300)
        back.append(level())
    expect(back == [[[3, 2, 3, 2], False, "table"], [None, False, "table"], [None, False, None]] or back[:2] == [[[3, 2, 3, 2], False, "table"], [None, False, "table"]] and back[2][2] != "table",
           f"Esc goes text to cell, cell to table, table to nothing: {back}")
    select_table()
    page.wait_for_timeout(500)
    key("Delete", 500)
    expect("<table" not in text(), "Delete with the table selected as a whole did not delete it")
    key("Control+z", 500)
    session.set_text(original, wait=500)
    # The same frame on a text: solid when selected, dashed while it is typed in.
    page.locator(f"{present} .el-text").first.click()
    page.wait_for_timeout(500)
    text_one = frame()
    page.locator(f"{present} .el-text").first.click()
    page.wait_for_timeout(500)
    text_two, typing = frame(), page.evaluate("SlideEditor.state().typing")
    session.shot("frame-editing")
    key("Escape", 300)
    expect(text_one[:2] == ["solid", "filled"] and typing and text_two[:2] == ["dashed", "hollow"] and frame()[:2] == ["solid", "filled"],
           f"a text's frame: selected {text_one}, typed in {text_two} (typing {typing}), after Esc {frame()}")
    session.set_text(original, wait=400)

    # Cells selected, not typed in (Benjamin, 2026-12-22). Underline, Strikethrough, Highlight and Text style act on the
    # words of those cells and are not offered for the table chosen whole; one step each.
    same = lambda: __import__("re").sub(r">\s+<", "><", text()) == __import__("re").sub(r">\s+<", "><", original)  # (a first change writes the table a cell to a line)  # noqa: E731
    offered = lambda: page.evaluate("['underline', 'strike', 'text-highlight', 'text-style'].map((id) => !!SlideTools.get(id).state(SlideTools.ctx()))")  # noqa: E731
    select_table()
    page.wait_for_timeout(400)
    whole_table = offered()
    drag("a1", "b2")
    cells_on = offered()
    key("Control+u", 400)
    under = text().count("<u>")
    page.evaluate("SlideTools.get('strike').run()")
    page.wait_for_timeout(400)
    struck = text().count("<s>")
    expect(whole_table == [False] * 4 and cells_on == [True] * 4 and under == 4 and struck == 4 and lit() == 4 and "<u>" not in text().split("c1")[1].split("</tr>")[0],
           f"Underline and Strikethrough on four cells: offered for the table whole {whole_table}, for cells {cells_on}; {under} underlined, {struck} struck, {lit()} lit")
    page.evaluate("SlideTables.markCells('#fff176')")
    page.wait_for_timeout(400)
    marked = text().count("<mark ")
    page.evaluate("SlideTables.markCells(null)")
    page.wait_for_timeout(400)
    expect(marked == 4 and "<mark" not in text() and lit() == 4, f"a highlight on four cells, and none again: {marked} marked, {text().count('<mark')} left, {lit()} lit")
    key("Control+u", 400)
    page.evaluate("SlideTools.get('strike').run()")
    page.wait_for_timeout(400)
    expect(same(), f"Underline and Strikethrough again did not leave the cells as they were: {[pair for pair in zip(text().splitlines(), original.splitlines()) if pair[0] != pair[1]][:3]}")
    page.evaluate("SlideTools.get('text-style').options(SlideTools.ctx()).find((o) => o.id === 'style-subheading').run()")
    page.wait_for_timeout(400)
    headed, said = text().count("<h3>"), page.evaluate("SlideTools.get('text-style').state(SlideTools.ctx()).value")
    page.evaluate("SlideTools.get('text-style').options(SlideTools.ctx()).find((o) => o.id === 'style-normal').run()")
    page.wait_for_timeout(400)
    expect(headed == 4 and said == "Subheading" and same() and lit() == 4, f"a text style on four cells, and Normal text again: {headed} subheadings, the box said {said!r}, as it was {same()}")

    # Copy and cut take the range as a block (a table, and tab-parted lines); paste with a cell selected fills from it,
    # right and down, adding the rows and columns a block needs past the edge; one cell's worth fills every cell selected.
    clip = """(kind) => { const d = new DataTransfer(), e = new Event(kind, { bubbles: true, cancelable: true }); Object.defineProperty(e, 'clipboardData', { value: d });
      document.body.dispatchEvent(e); return [d.getData('text/plain'), d.getData('text/html'), e.defaultPrevented]; }"""
    put = """([html, plain]) => { const d = new DataTransfer(); if (html) d.setData('text/html', html); d.setData('text/plain', plain); document.body.dispatchEvent(SlideCore.pasteEvent(d)); }"""
    copied = page.evaluate(clip, "copy")
    expect(copied[0] == "a1\tb1\na2\tb2" and copied[1].count("<td>") == 4 and copied[1].startswith("<table>") and copied[2] and same(),
           f"four cells copied are a block: {copied}")
    page.mouse.click(*mid("b3"))
    page.wait_for_timeout(500)
    page.evaluate(put, [copied[1], copied[0]])
    page.wait_for_timeout(500)
    s = shape()
    expect(s["cells"][3] == ["a3", "a1", "b1"] and s["cells"][4] == ["", "a2", "b2"] and lit() == 4 and kind() == "table" and not page.evaluate("SlideEditor.state().typing"),
           f"the block pasted with b3 selected fills from it and adds the row it needs: {s['cells']}, {lit()} lit")
    key("Control+z", 500)
    expect(same(), "one Ctrl+Z does not take back the block pasted")
    select_table()
    page.wait_for_timeout(400)
    drag("b2", "c3")
    page.evaluate(put, ["", "one"])
    page.wait_for_timeout(500)
    s = shape()
    expect([row[1:] for row in s["cells"][2:4]] == [["one", "one"], ["one", "one"]] and s["cells"][1] == ["a1", "b1", "c1"], f"one cell's worth pasted on four selected cells fills each: {s['cells']}")
    key("Control+z", 500)
    select_table()
    page.wait_for_timeout(400)
    drag("a1", "b2")
    cut = page.evaluate(clip, "cut")
    page.wait_for_timeout(500)
    s = shape()
    expect(cut[0] == "a1\tb1\na2\tb2" and s["cells"][1] == ["", "", "c1"] and s["cells"][2] == ["", "", "c2"] and s["widths"] == [3, 3, 3, 3], f"four cells cut are copied and emptied, the rows and columns kept: {cut[0]!r}, {s['cells']}")
    key("Control+z", 500)
    expect(same(), "one Ctrl+Z does not bring back the cells cut")

    # Across a merged cell: a block copied holds the merged cell once and nothing for the places it covers; a block
    # pasted over it leaves it one cell and the grid whole; cut empties it and keeps its span; one Ctrl+Z each.
    select_table()
    page.wait_for_timeout(400)
    drag("a1", "b2")
    tool("merge-cells")
    with_merge = text()
    select_table()
    page.wait_for_timeout(400)
    drag("a1", "c2")
    across = page.evaluate(clip, "copy")
    lines = across[0].split("\n")
    expect(len(lines) == 2 and [len(line.split("\t")) for line in lines] == [3, 3] and lines[0].startswith("a1") and lines[0].endswith("\tc1") and lines[1] == "\t\tc2"
           and text() == with_merge, f"a range across a merged cell is copied with the cell once and its covered places empty: {across[0]!r}")
    page.evaluate(put, ["", "p\tq\tr\ns\tt\tu"])
    page.wait_for_timeout(500)
    s = shape()
    expect(s["widths"] == [3, 3, 3, 3] and any(c.startswith("p") and "|r2|c2" in c for c in s["cells"][1]) and s["cells"][1][-1] == "r" and s["cells"][2][-1] == "u"
           and text().count('rowspan="2"') == 1, f"a block pasted across a merged cell leaves it one cell and the grid whole: {s}")
    key("Control+z", 500)
    expect(text() == with_merge, "one Ctrl+Z does not take back the block pasted across a merged cell")
    select_table()
    page.wait_for_timeout(400)
    drag("a1", "c2")
    page.evaluate(clip, "cut")
    page.wait_for_timeout(500)
    s = shape()
    expect(s["widths"] == [3, 3, 3, 3] and text().count('rowspan="2"') == 1 and text().count('colspan="2"') == 1 and "a1" not in text() and "c2" not in text() and "c3" in text(),
           f"cut across a merged cell empties it and keeps its span: {s}")
    key("Control+z", 500)
    expect(text() == with_merge, "one Ctrl+Z does not bring back what was cut across a merged cell")
    session.set_text(original, wait=400)

    # A column's fit (a double click on its right edge) stops where the table has no more room: the area's width.
    long_words = original.replace("b2", "b2 " + "a very long line of words " * 8)
    session.set_text(long_words, wait=500)
    select_table()
    page.wait_for_timeout(400)
    room = page.evaluate("(() => { const b = document.querySelector('section.present table').parentElement, p = b.parentElement, c = getComputedStyle(p); return p.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight); })()")
    edge = page.evaluate("(() => { const t = document.querySelector('section.present table'), c = t.rows[1].cells[1].getBoundingClientRect(); return [c.right, c.top + c.height / 2]; })()")
    page.mouse.dblclick(edge[0], edge[1])
    page.wait_for_timeout(600)
    fitted = live()
    expect(text() != long_words and fitted["wide"] <= room + 1.5 and fitted["wide"] > room - 40, f"a column fitted to very long words stops at the area's width: the table {fitted['wide']} wide in {room}")
    session.set_text(original, wait=400)

    # Saved: valid in the format (the session validates the copy as it removes it, after this).
    page.keyboard.press("Control+s")
    page.wait_for_timeout(1200)

    # List marks, one way (deck.css: var(--mark, var(--accent))): the accent without --mark; an item's own; an item
    # inside it saying none has it too; in a cell the item's colour (an older import's, on the item) or its own
    # --mark; in a theme whose marks follow the words (LiU: --mark: currentColor) the item's colour.
    for talk, want in (("marks", "accent"), ("marksliu", "own")):
        session.goto(f"/presentations/{talk}/?single", "html.deck-ready", 400)
        got = page.evaluate(MARKS)
        accent = got.pop("accent")
        plain = accent if want == "accent" else got["words"]
        expect(got["plain"] == plain and got["own"] == "rgb(192, 0, 0)" and got["inner"] == "rgb(192, 0, 0)" and got["innerown"] == "rgb(0, 170, 0)"
               and got["cellold"] == "rgb(18, 52, 86)" and got["cellown"] == "rgb(192, 0, 0)" and got["cellplain"] == got["cellwords"],
               f"{talk}: list marks drawn {got} (the accent {accent})")
    boxes(session)
    return fixture.report()


# A slide of lists, outside a table and in its cells, for the marks' colours (the tables-check talks "marks" and
# "marksliu").
LISTS = """<section id="{id}">
  <div class="el el-text"><h2>Marks</h2></div>
  <div class="el el-text">
    <ul>
      <li id="m-plain">Plain</li>
      <li id="m-own" style="--mark:#c00000">Own<ul><li id="m-inner">Inside</li><li id="m-innerown" style="--mark:#00aa00">Inside, its own</li></ul></li>
    </ul>
  </div>
  <div class="el el-table">
    <table><tbody><tr>
      <td><ul><li id="m-cellold" style="color:#123456">Older import</li><li id="m-cellown" style="--mark:#c00000">Its own</li><li id="m-cellplain">Plain</li></ul></td>
    </tr></tbody></table>
  </div>
</section>
"""
MARKS = """() => { const at = (id) => document.querySelector('.reveal .present #m-' + id); const mark = (id) => getComputedStyle(at(id), '::marker').color;
  const probe = document.createElement('span'); probe.style.color = 'var(--accent)'; at('plain').append(probe); const accent = getComputedStyle(probe).color; probe.remove();
  return { accent, words: getComputedStyle(at('plain')).color, cellwords: getComputedStyle(at('cellplain')).color,
    ...Object.fromEntries(['plain', 'own', 'inner', 'innerown', 'cellold', 'cellown', 'cellplain'].map((id) => [id, mark(id)])) }; }"""


if __name__ == "__main__":
    sys.exit(main())
