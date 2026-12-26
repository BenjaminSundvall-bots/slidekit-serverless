#!/usr/bin/env python3
"""Align text vertically (Top, Middle, Bottom, PowerPoint's Align Text) and the font box beside it.
A paragraph placed by hand is put in a text box that carries data-valign; a shape's words move with its
data-valign; a table's cells take vertical-align; each one Ctrl+Z, the setting now lit, greyed for a heading;
Format → Align text vertically. The font box in the row says the text's font and nothing about fonts is
stamped SOON any more (0.4; the font list itself is toolbar-check's fontpick part). On a throw-away copy of the library.

usage: valign-check.py [--shots DIR]
"""
import os
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


SLIDE = """<section id="{id}">
  <div class="el el-text"><h2>Where text sits</h2></div>
  <div class="el el-text" data-fit="fixed" style="position:absolute; left:80px; top:200px; width:400px; height:300px"><p>Lone words</p></div>
  <div class="el el-shape" style="position:absolute; left:620px; top:180px; width:300px; height:320px"><svg class="shape" data-shape="rect" data-text="Shape words"></svg></div>
  <div class="el el-table" style="position:absolute; left:80px; top:540px; width:600px">
    <table class="deck-table">
      <thead><tr><th>Name</th><th>Note</th></tr></thead>
      <tbody><tr><td>one</td><td>two<br>lines<br>here</td></tr></tbody>
    </table>
  </div>
</section>
"""

# Benjamin's slide (2026-12-04): a filled text box in a hex colour over a shape lost its fill after a move.
FILLED = """<section id="{id}">
  <div class="el el-shape" style="position:absolute; left:55px; top:51px; width:1170px; height:618px">
    <svg class="shape" data-shape="rect" data-fill="#f8edcb" aria-hidden="true" viewBox="0 0 1170 618" preserveAspectRatio="none" data-stroke="none">
      <rect class="geom" x="0" y="0" width="1170" height="618" style="fill:#f8edcb; stroke:none; stroke-width:3"></rect>
    </svg>
  </div>
  <div class="el el-text" data-fill="#26a269" style="position:absolute; left:89px; top:83px; width:200px; color:#ffffff" data-pad="s">
    <p>Question #1</p>
  </div>
</section>
"""

# Where an element's text sits in its box: (text top - box top) / (box height - text height), 0 top, 0.5 middle, 1 bottom.
WHERE = """([box, text]) => { const b = document.querySelector(box).getBoundingClientRect(), t = document.querySelector(text).getBoundingClientRect();
  return Math.round((t.top - b.top) / Math.max(1, b.height - t.height) * 100) / 100; }"""


def filled(s, kind):
    """A text box filled with a colour of one's own over a shape keeps its fill when selected, nudged and dragged."""
    page = s.new_page(viewport=(1500, 900), timeout=8000, kind=kind)
    name = kind
    s.goto("/editor/?slide=examples/filled/slide.html", "html.deck-ready.editing", 500, page=page)
    paint = lambda: page.evaluate("getComputedStyle(document.querySelector('body > .reveal .present .el-text[data-fill]')).backgroundColor")  # noqa: E731
    green = "rgb(38, 162, 105)"
    expect(paint() == green, f"{name}: the filled box over a shape is not drawn green: {paint()}")
    box = page.locator("body > .reveal .present .el-text[data-fill]").bounding_box()
    page.mouse.click(box["x"] + 12, box["y"] + 12)
    page.wait_for_timeout(250)
    expect(paint() == green, f"{name}: the filled box lost its fill when selected: {paint()}")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(500)
    expect(paint() == green, f"{name}: the filled box lost its fill after a nudge: {paint()}")
    page.mouse.move(box["x"] + 12, box["y"] + 12)
    page.mouse.down()
    page.mouse.move(box["x"] + 60, box["y"] + 40, steps=6)
    page.mouse.up()
    page.wait_for_timeout(500)
    expect(paint() == green, f"{name}: the filled box lost its fill after a drag: {paint()}")
    page.keyboard.press("Escape")
    page.wait_for_timeout(1500)
    expect(paint() == green, f"{name}: the filled box lost its fill when let go: {paint()}")
    fixture.shot(page, f"filled-{name}")
    page.evaluate("SlideEditor.internal.saveNow && SlideEditor.internal.saveNow()")
    page.wait_for_timeout(800)
    with open(os.path.join(s.work, "slides", "examples", "filled", "slide.html"), encoding="utf-8") as f:
        written = f.read()
    expect("--box-fill" not in written and 'data-fill="#26a269"' in written, f"{name}: the file after the moves: {written[:400]!r}")
    page.close()


def main():
    s = fixture.session(slides={"examples/valign": SLIDE, "examples/filled": FILLED},
                        talks={"valign": {"title": "Valign", "theme": {"name": "generic"}, "outline": [{"slide": "examples/valign"}]}},
                        viewport=(1700, 950), timeout=8000, url="/editor/?talk=valign", ready=".reveal .present h2", settle=600)
    page, text, pick, undo = s.page, s.text, s.pick, s.undo

    def pressed():
        """The setting ticked in the Align text button's menu (the menu opened and closed again)."""
        page.locator('.tb-context [data-tool="valign"]').click()
        page.wait_for_timeout(100)
        got = [v for v in ("top", "middle", "bottom") if page.locator(f'.tb-menu [data-item="valign-{v}"].on').count()]
        page.keyboard.press("Escape") if page.locator(".tb-menu").count() else None
        page.wait_for_timeout(100)
        return got
    original = text()

    def press(v):
        page.locator('.tb-context [data-tool="valign"]').click()
        page.locator(f'.tb-menu [data-item="valign-{v}"]').click()
        page.wait_for_timeout(250)

    # A paragraph placed by hand: Top lit; Middle puts it in a text box with data-valign, its place moved to the box.
    pick("p")
    expect(pressed() == ["top"] and "Top" in (page.locator('.tb-context [data-tool="valign"]').get_attribute("title") or ""), f"a paragraph: lit {pressed()}")
    press("middle")
    now = text()
    expect('<div class="el el-text" style="position:absolute; left:80px; top:200px; width:400px; height:300px" data-fit="fixed" data-valign="middle">' in now.replace("\n", "")
           or ('class="el el-text"' in now and 'data-valign="middle"' in now and "<p>Lone words</p>" in now and '<p style' not in now),
           f"Middle on a paragraph: {now[:400]!r}")
    where = page.evaluate(WHERE, [".reveal .present .el-text:has(> p)", ".reveal .present .el-text > p"])
    expect(0.4 <= where <= 0.6 and pressed() == ["middle"], f"the paragraph in the middle of its box: {where}, lit {pressed()}")
    s.shot("valign-middle")
    press("bottom")
    where = page.evaluate(WHERE, [".reveal .present .el-text:has(> p)", ".reveal .present .el-text > p"])
    expect(where >= 0.9 and pressed() == ["bottom"] and 'data-valign="bottom"' in text(), f"Bottom: {where}, lit {pressed()}")
    undo()
    expect('data-valign="middle"' in text(), "one Ctrl+Z after Bottom did not go back to Middle")
    undo()
    expect(text() == original, "one Ctrl+Z did not take the text box back")

    # A shape's words: Middle lit (its default); Top and Bottom move them, data-valign in the file.
    pick("svg.shape")
    expect(pressed() == ["middle"], f"a shape: lit {pressed()}")
    press("top")
    top = page.evaluate(WHERE, [".reveal .present svg.shape", ".reveal .present svg.shape text.label"])
    expect('data-valign="top"' in text() and top <= 0.15 and pressed() == ["top"], f"a shape's words at the top: {top}, lit {pressed()}")
    press("bottom")
    bottom = page.evaluate(WHERE, [".reveal .present svg.shape", ".reveal .present svg.shape text.label"])
    expect('data-valign="bottom"' in text() and bottom >= 0.85, f"a shape's words at the bottom: {bottom}")
    press("middle")
    expect('data-valign' not in text(), "Middle on a shape left data-valign in the file")
    undo()
    undo()
    undo()
    expect(text() == original, "three Ctrl+Z did not take the shape's three changes back")

    # A table: Top lit (the theme's baseline, which looks as top); Bottom puts every cell's text at the bottom of its row, one Ctrl+Z.
    pick("table td")
    if not page.locator('.tb-context [data-tool="valign"]').count():
        page.keyboard.press("Escape")
        page.wait_for_timeout(150)
    expect(pressed() == ["top"], f"a table: lit {pressed()}")
    # (The slide's shape has no drawn parts in the file, as the format allows: the first change draws them, and
    # the table stays selected all the same.)
    press("bottom")
    cells = page.evaluate("[...document.querySelectorAll('.reveal .present table td, .reveal .present table th')].map((c) => getComputedStyle(c).verticalAlign)")
    expect(cells and all(c == "bottom" for c in cells) and text().count("vertical-align:bottom") == 4 and pressed() == ["bottom"],
           f"Bottom on a table: {cells}, lit {pressed()}, in the file {text().count('vertical-align')}")
    s.shot("valign-table")
    undo()
    expect(text() == original, "one Ctrl+Z did not take the table's change back")

    # A heading: greyed. The menu: Format → Align text vertically → Bottom on the paragraph.
    pick("h2")
    expect(page.locator('.tb-context [data-tool="valign"]').is_disabled(), "Align text is not greyed for a heading")
    page.keyboard.press("Escape")
    pick("p")
    page.click('.mb-title[data-menu="Format"]')
    page.click('.mb-item[data-label="Align text vertically"]')
    page.wait_for_timeout(150)
    page.click('.mb-item[data-label="Bottom"]')
    page.wait_for_timeout(250)
    expect('data-valign="bottom"' in text(), "Format → Align text vertically → Bottom did nothing")
    undo()

    # Box fill and padding (TEXT-AND-LAYOUT step 4): a paragraph put in a text box when it gets one, drawn, one Ctrl+Z each.
    def box_menu(tool, item):
        page.locator(f'.tb-context [data-tool="{tool}"]').click()
        page.locator(f'.tb-menu [data-item="{item}"]').click()
        page.wait_for_timeout(250)
    look = lambda: page.evaluate("(() => { const b = document.querySelector('.reveal .present .el-text:has(> p)'); if (!b) return null; const s = getComputedStyle(b); return [s.backgroundColor, parseFloat(s.paddingTop)]; })()")  # noqa: E731
    pick("p")
    fill_tool = page.locator('.tb-context [data-tool="box-fill"]')
    expect(fill_tool.count() == 1 and not fill_tool.is_disabled() and "none" in (fill_tool.get_attribute("title") or ""), f"Box fill on a paragraph: {fill_tool.count()}, {fill_tool.get_attribute('title') if fill_tool.count() else None!r}")
    fill_tool.click()
    page.wait_for_timeout(300)
    page.locator(".cp-picker [aria-label=\"Panel (the theme's)\"]").click()
    page.wait_for_timeout(250)
    now, drawn = text(), look()
    expect('class="el el-text"' in now and 'data-fill="panel"' in now and "<p>Lone words</p>" in now and drawn and drawn[0] not in ("rgba(0, 0, 0, 0)", "transparent") and drawn[1] > 0,
           f"Box fill → Panel: {now[:300]!r}, drawn {drawn}")
    automatic = drawn[1] if drawn else 0
    box_menu("box-pad", "box-pad-none")
    expect('data-pad="none"' in text() and look() and look()[1] == 0, f"Padding → None: {look()}")
    box_menu("box-pad", "box-pad-l")
    expect('data-pad="l"' in text() and look() and look()[1] > automatic, f"Padding → Large is not more than Automatic (medium with a fill): {look()}, {automatic}")
    box_menu("box-pad", "box-pad-auto")
    expect("data-pad" not in text() and look() and look()[1] == automatic, f"Padding → Automatic: {look()}")
    s.shot("box-fill")
    for _ in range(4):
        undo()
    expect(text() == original, "four Ctrl+Z did not take the fill and the three paddings back")
    pick("h2")
    expect(not page.locator('.tb-context [data-tool="box-fill"]').is_disabled() and not page.locator('.tb-context [data-tool="box-pad"]').is_disabled() and page.locator('.tb-context [data-tool="valign"]').is_disabled(), "a heading takes Box fill and Padding (2026-12-04), Align text still greyed")
    page.keyboard.press("Escape")
    pick("p")
    page.click('.mb-title[data-menu="Format"]')
    page.click('.mb-item[data-label="Box fill…"]')
    page.wait_for_timeout(150)
    page.locator(".cp-picker [aria-label=\"Accent (the theme's)\"]").click()
    page.wait_for_timeout(250)
    expect('data-fill="accent"' in text(), "Format → Box fill → Accent did nothing")
    undo()
    expect(text() == original, "one Ctrl+Z after Format → Box fill")

    # The font box and Format's Font: no longer stamped SOON (the one font list since 0.4; what it does is toolbar-check's
    # fontpick part); the box says the font the text is drawn in.
    pick("p")
    box = page.locator('.tb-context [data-tool="font-family"]')
    expect(box.count() == 1 and "soon" not in (box.get_attribute("class") or "") and box.locator(".soon-tag").count() == 0 and box.inner_text().strip() not in ("", "Font"),
           f"the font box: {box.count()}, {box.get_attribute('class')!r}, {box.inner_text()!r}")
    page.click('.mb-title[data-menu="Format"]')
    stamped = page.locator('.mb-item.soon[data-label^="Font"]').count()
    page.keyboard.press("Escape")
    expect(stamped == 0 and text() == original, f"Format: {stamped} font items stamped SOON")
    page.close()
    for kind in fixture.BOTH:
        filled(s, kind)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
