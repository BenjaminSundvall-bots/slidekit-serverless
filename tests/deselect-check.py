#!/usr/bin/env python3
"""A click outside what is selected lets it go (Benjamin via RELAY, 2026-12-04; editor.js pointerDown), with real
clicks, as in PowerPoint and Google Slides: on the slide's empty area, an empty layout area, the room around the
slide (below and beside it), with the layout overlay on, and while typing (typing ends, nothing stays selected,
with or without words typed). A click on another thing selects that one, also straight from typing. Kept: a drag
from empty slide or from the room selects what it touches, Shift+click adds, a click in a side panel or the
floating toolbar keeps the selection.

usage: deselect-check.py
"""
import os
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
import deck  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


BODY = """
  <div class="el el-text"><h2>Things</h2></div>
  <div class="el el-text" style="position:absolute; left:80px; top:180px; width:300px"><p>Some words here</p></div>
  <div class="el el-shape" id="sh" style="position:absolute; left:450px; top:180px; width:180px; height:120px"><svg class="shape" data-shape="rect" data-fill="panel" aria-hidden="true"></svg></div>
"""
TEXT = ".el-text:has(> p)"  # (the text box: the slide's other text is its title)
SEL = "() => { const h = window.SlideEditor.host; return { id: h.selected ? (h.selected.id || h.selected.localName) : null, also: h.also.length, editing: !!h.editing }; }"


def slides(work):
    """The things slide (a text box and a shape) and a slide whose areas are in its file, the right one empty."""
    key = deck.new_slide("examples/things", "Things", "plain")
    path = os.path.join(work, "slides", key)
    with open(path, encoding="utf-8") as f:
        text = f.read()
    head = text[: text.index(">", text.index("<section")) + 1]
    with open(path, "w", encoding="utf-8") as f:
        f.write(head + BODY + "</section>\n")
    # A slide whose areas are in its file, the right one empty.
    cols = deck.new_slide("examples/cols", "Cols", "two-col")
    cols_path = os.path.join(work, "slides", cols)
    with open(cols_path, encoding="utf-8") as f:
        sid = f.read().split('id="', 1)[1].split('"', 1)[0]
    with open(cols_path, "w", encoding="utf-8") as f:
        f.write(f'<section id="{sid}" class="two-col" data-layout="two-col c888">\n'
                f'  <div data-area="1">\n'
                f'    <div class="el el-text"><h2>Columns</h2></div>\n'
                f'  </div>\n'
                f'  <div data-area="2">\n'
                f'    <div class="el el-text" id="pl"><p>Left words</p></div>\n'
                f'  </div>\n'
                f'  <div data-area="3"></div>\n'
                f'</section>\n')
    return key, cols


def main():
    made = []
    s = fixture.session(setup=lambda work: made.extend(slides(work)), viewport=(1400, 900), timeout=8000)
    key, cols = made
    page, goto = s.page, s.goto  # (s is the slide's box further down)
    sel = ".reveal .slides section.present "
    state = lambda: page.evaluate(SEL)  # noqa: E731
    centre = lambda selector: fixture.centre(page.locator(selector))  # noqa: E731

    def box():
        return page.locator(sel).bounding_box()

    def click(x, y, wait=250):
        page.mouse.click(x, y)
        page.wait_for_timeout(wait)

    def empty():
        s = box()
        return s["x"] + s["width"] - 100, s["y"] + s["height"] / 2

    def below():
        s = box()
        return s["x"] + s["width"] / 2, s["y"] + s["height"] + 6

    def beside():
        s = box()
        return s["x"] - 6, s["y"] + s["height"] / 2

    def typing_in_box():
        page.wait_for_timeout(500)
        click(*centre(sel + TEXT), 600)
        click(*centre(sel + TEXT), 300)
        return state()["editing"]

    def open_slide(url):
        goto(url, "html.deck-ready.editing", 900)

    open_slide(f"/editor/?slide={key}")
    # The slide's empty area, the room below and beside it.
    for name, where in (("the slide's empty area", empty), ("the room below the slide", below), ("the room beside the slide", beside)):
        click(*centre(sel + "#sh"))
        expect(state()["id"] == "sh", f"a click selects the shape ({name}): {state()}")
        click(*where())
        expect(state()["id"] is None, f"a click on {name} lets the selection go: {state()}")
    # Another thing: that one instead.
    click(*centre(sel + "#sh"))
    click(*centre(sel + TEXT))
    expect(state()["id"] == "div" and not state()["editing"], f"a click on another thing selects it, without typing: {state()}")
    # While typing: empty slide, the room, a word typed first, another thing.
    for name, where in (("the slide's empty area", empty), ("the room below the slide", below)):
        expect(typing_in_box(), "two clicks type in the text box")
        click(*where())
        expect(state() == {"id": None, "also": 0, "editing": False}, f"while typing, a click on {name} ends typing and lets the selection go: {state()}")
    expect(typing_in_box(), "two clicks type in the text box again")
    page.keyboard.press("End")
    page.keyboard.type("!")
    click(*empty())
    expect(state()["id"] is None and "here!" in page.evaluate("window.SlideEditor.state().text"), f"words typed, then a click on empty slide: kept, nothing selected: {state()} {page.locator(sel + TEXT).inner_text()}")
    expect(typing_in_box(), "two clicks type in the text box once more")
    page.keyboard.press("End")
    page.keyboard.type("?")
    click(*centre(sel + "#sh"))
    expect(state()["id"] == "sh" and not state()["editing"], f"while typing, a click on another thing selects that one: {state()}")
    # Kept: Shift+click adds.
    page.keyboard.down("Shift")
    click(*centre(sel + TEXT))
    page.keyboard.up("Shift")
    expect(state()["also"] == 1, f"Shift+click adds a second thing: {state()}")
    click(*empty())
    expect(state()["id"] is None and state()["also"] == 0, f"a click on empty slide lets both go: {state()}")
    # Kept: a drag from empty slide, and from the room, selects what it touches.
    s, shp = box(), page.locator(sel + "#sh").bounding_box()
    for name, start in (("empty slide", (shp["x"] + shp["width"] + 30, shp["y"] - 30)), ("the room above the slide", (shp["x"] + shp["width"] + 30, s["y"] - 6))):
        click(*empty())
        page.mouse.move(*start)
        page.mouse.down()
        page.mouse.move(shp["x"] + shp["width"] / 2, shp["y"] + shp["height"] / 2, steps=8)
        page.mouse.up()
        page.wait_for_timeout(250)
        expect(state()["id"] == "sh", f"a drag from {name} across the shape selects it: {state()}")
    # Kept: a click in a side panel or on the floating toolbar keeps the selection.
    click(*empty())
    click(*centre(sel + "#sh"))
    page.locator('.sp-rail [data-panel="format"]').click()
    page.wait_for_timeout(400)
    click(*centre(".sp-panel"))
    expect(state()["id"] == "sh", f"a click in a side panel keeps the selection: {state()}")
    page.locator('.sp-rail [data-panel="format"]').click()
    page.wait_for_timeout(300)
    if page.locator(".edit-float").count() and page.locator(".edit-float").first.is_visible():
        fb = page.locator(".edit-float").first.bounding_box()
        click(fb["x"] + 3, fb["y"] + fb["height"] / 2)
        expect(state()["id"] == "sh", f"a click on the floating toolbar keeps the selection: {state()}")
    # The layout overlay on: empty slide still lets go.
    page.keyboard.press("Shift+F9")
    page.wait_for_timeout(300)
    click(*empty())
    expect(state()["id"] is None, f"with the layout overlay on, a click on empty slide lets the selection go: {state()}")
    page.keyboard.press("Shift+F9")

    # An empty layout area.
    open_slide(f"/editor/?slide={cols}")
    click(*centre(sel + "#pl"))
    expect(state()["id"] == "pl", f"a click selects the paragraph: {state()}")
    s = box()
    click(s["x"] + s["width"] * 0.75, s["y"] + s["height"] * 0.5)
    expect(state()["id"] is None, f"a click in an empty layout area lets the selection go: {state()}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
