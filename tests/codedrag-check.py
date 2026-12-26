#!/usr/bin/env python3
"""Try dragging in the Code view: a drag on the slide followed live in the code, and lines dragged by their handle.

A fixture library is made in a temporary git repository (fixture.py). Checked: while a picture is dragged on
the slide, its lines are lit (more strongly) and its left and top change in the code before the drop, and the
drop leaves the code as the file; a line's handle shows in the margin on the line where an element starts or
ends (a list's first and last line take the whole list, an <li> its line, the <section> none); an <li>
dragged within its list reorders it, the slide following before the drop, the drop one step (Ctrl+Z); an <li>
dragged out of its list becomes a <p>, a <p> dragged into a list an <li>; Esc puts the lines back with nothing
changed; the layers' rule (a hand-placed picture goes behind or in front of the layout's things, never
between them; a thing the layout places snaps to the nearest place inside the layout's block); a paragraph
moved from one layout area (<div data-area>) into another. Run by `./slide check --browser`.

usage: codedrag-check.py [--shots DIR]
"""
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


LIST = """<section id="two-col" class="two-col">
  <div class="el el-text"><h2>Two columns</h2></div>
  <div class="el el-text">
    <ul>
      <li>One</li>
      <li>Two</li>
      <li>Three</li>
    </ul>
    <p>A paragraph</p>
  </div>
  <div class="el el-picture"><img src="robot.svg" alt="A small robot"></div>
</section>
"""
LAYERS = """<section id="two-col" class="two-col">
  <div class="el el-text"><h2>Two columns</h2></div>
  <div class="el el-text"><p>Words</p></div>
  <div class="el el-picture" style="position:absolute; left:100px; top:100px; width:200px"><img src="robot.svg" alt="A small robot"></div>
</section>
"""
AREAS = """<section id="two-col" class="two-col">
  <div class="el el-text"><h2>Two columns</h2></div>
  <div data-area="2">
    <div class="el el-text"><p>Left one</p></div>
  </div>
  <div data-area="3">
    <div class="el el-text"><p>Right one</p></div>
  </div>
</section>
"""


def main():
    slide = "examples/two-col/slide.html"
    s = fixture.session(viewport=(1280, 800), url=f"/editor/?talk=check&slide={slide}", ready="html.deck-ready.editing")
    page, text = s.page, s.text
    area = lambda: page.evaluate("document.querySelector('.code-area').value")  # noqa: E731
    if not page.evaluate("SlideEditor.state().coding"):
        page.keyboard.press("Control+/")
    page.wait_for_selector(".edit-code .code-area")
    page.wait_for_function("document.querySelector('.code-area').value.length > 0")

    def put(t):
        page.evaluate("(t) => SlideEditor.internal.setText(t, true)", t)
        page.wait_for_function("(t) => document.querySelector('.code-area').value === t", arg=t)

    def line_y(n0):  # the middle of a line of the code (from 0), on the page
        return page.evaluate("(n) => { const a = document.querySelector('.code-area'), s = getComputedStyle(a), b = a.getBoundingClientRect();"
                             " return b.top + parseFloat(s.paddingTop) + (n + 0.5) * parseFloat(s.lineHeight) - a.scrollTop; }", n0)

    def grip_x():
        b = page.locator(".edit-code .code-box").bounding_box()
        return b["x"] + 9

    def start_lines(n0):  # hover the line, then press its handle
        text_box = page.locator(".code-area").bounding_box()
        page.mouse.move(text_box["x"] + 80, line_y(n0))
        page.wait_for_timeout(60)
        page.mouse.move(grip_x(), line_y(n0), steps=3)
        page.wait_for_timeout(60)
        shown = page.locator(".code-grip:not([hidden])").count() == 1
        page.mouse.down()
        return shown

    def drag_lines(n0, to0, finish=True):
        shown = start_lines(n0)
        page.mouse.move(grip_x(), line_y(to0), steps=6)
        page.wait_for_timeout(120)
        if finish:
            page.mouse.up()
            page.wait_for_timeout(150)
        return shown

    def undo():
        page.locator(".code-area").focus()
        page.keyboard.press("Control+z")
        page.wait_for_timeout(150)

    # --- an Auto picture dragged over the list: its lines go before the list's in the code before the drop
    r = page.locator("section.present .slide-body > .el-picture").bounding_box()
    page.locator("section.present .slide-body > .el-picture").click()
    page.mouse.move(r["x"] + r["width"] / 2, r["y"] + r["height"] / 2)
    page.mouse.down()
    u = page.locator("section.present .slide-body > .el-text:has(> ul)").bounding_box()
    page.mouse.move(u["x"] + 20, u["y"] + 5, steps=8)
    page.wait_for_timeout(150)
    order = area()
    expect("<img" in order and order.index("<img") < order.index("<ul") and "left:" not in order and text().index("<ul") < text().index("<img"),
           f"an Auto picture dragged over the list: its line did not go before the list's in the code before the drop:\n{order}")
    page.keyboard.press("Escape")
    page.mouse.up()
    page.wait_for_timeout(200)
    expect(area() == text(), "Esc during the drag did not put the code back")

    # --- a hand-placed picture dragged, followed in the code before the drop
    put(LAYERS)
    page.locator("section.present img").click()
    r = page.locator("section.present img").bounding_box()
    page.mouse.move(r["x"] + r["width"] / 2, r["y"] + r["height"] / 2)
    page.mouse.down()
    page.mouse.move(r["x"] + r["width"] / 2 - 60, r["y"] + r["height"] / 2 + 30, steps=6)
    page.wait_for_timeout(100)
    img_line = lambda: next((line for line in area().split("\n") if "<img" in line), "")  # noqa: E731
    first = img_line()
    lit = page.locator(".code-marks.dragging .code-mark:not(.hover)").count()  # (the <img> under the pointer is lit lightly too: its wrapper is what is dragged)
    s.shot("slide-drag")
    page.wait_for_timeout(1700)  # (held past the moment it saves by itself: the drag goes on)
    page.mouse.move(r["x"] + r["width"] / 2 - 100, r["y"] + r["height"] / 2 + 50, steps=4)
    page.wait_for_timeout(100)
    second = img_line()
    expect("left:" in first and "top:" in first and first != second, f"the picture's place does not change in the code while dragging: {first!r}, then {second!r}")
    expect(lit == 1, f"the dragged picture's line is not lit (strongly) in the code while dragging: {lit} marks")
    expect(page.evaluate("SlideEditor.internal.text()") != area(), "the file changed before the drop (the code shows a draft only)")
    page.mouse.up()
    page.wait_for_timeout(200)
    expect(area() == text() and page.locator(".code-marks.dragging").count() == 0, "after the drop the code is not the file, or still lit as dragging")

    # --- the handle: where it shows and what it takes
    put(LIST)
    handle = lambda n1: page.evaluate("(n) => SlideCode.handleAt(n)", n1)  # noqa: E731
    expect(handle(4) == [4, 8] and handle(8) == [4, 8], f"the list's first and last line do not take the whole list: {handle(4)}, {handle(8)}")
    expect(handle(6) == [6, 6] and handle(1) is None, f"an <li>'s line is not just its line, or the <section> has a handle: {handle(6)}, {handle(1)}")
    expect(handle(3) == [3, 10], f"the text's wrapper's first line does not take the whole text: {handle(3)}")

    # --- an <li> reordered in its list, the slide following before the drop, one Ctrl+Z
    shown = drag_lines(6, 4, finish=False)  # Three, before One
    expect(shown, "no handle shown in the margin by a hovered line")
    live_first = page.evaluate("document.querySelector('section.present ul li').textContent")
    s.shot("line-drag")
    expect(live_first == "Three" and text() == LIST, f"the slide did not follow while dragging lines, or the file changed before the drop: {live_first!r}")
    page.mouse.up()
    page.wait_for_timeout(150)
    expect("<li>Three</li>\n      <li>One</li>\n      <li>Two</li>" in text() and area() == text(), f"the <li> was not moved before One:\n{text()}")
    undo()
    expect(text() == LIST, f"one Ctrl+Z did not put the lines back:\n{text()}")

    # --- an <li> out of its list becomes a paragraph of the text; a paragraph into a list an <li>; a paragraph put among the
    # slide's things a text of its own, in its wrapper (format 2.0)
    drag_lines(5, 8)  # Two, after the paragraph
    expect("    <p>A paragraph</p>\n    <p>Two</p>\n  </div>" in text() and "<li>Two</li>" not in text(), f"the <li> taken out of its list is not a <p>:\n{text()}")
    undo()
    drag_lines(8, 7)  # the paragraph, after Three
    expect("<li>Three</li>\n      <li>A paragraph</li>\n    </ul>" in text() and "<p>A paragraph</p>" not in text(), f"the paragraph put into the list is not an <li>:\n{text()}")
    undo()
    drag_lines(8, 9)  # the paragraph, before the picture
    expect("    </ul>\n  </div>\n  <div class=\"el el-text\"><p>A paragraph</p></div>\n  <div class=\"el el-picture\">" in text(), f"the paragraph put among the slide's things is not a text in its wrapper:\n{text()}")
    undo()
    expect(text() == LIST, "Ctrl+Z after the moves")

    # --- Esc while dragging: back, nothing changed
    drag_lines(1, 7, finish=False)
    page.keyboard.press("Escape")
    page.mouse.up()
    page.wait_for_timeout(150)
    expect(text() == LIST and area() == LIST and not page.evaluate("SlideCode.lineDragging()"), "Esc while dragging lines did not put them back")

    # --- the layers: a hand-placed picture behind or in front, never between the layout's things
    put(LAYERS)
    drag_lines(3, 2)  # between the heading and the paragraph: not allowed, the nearest place it may go
    at = sorted(["<h2", "<p>", "<img"], key=lambda tag: text().index(tag))
    expect(at in (["<img", "<h2", "<p>"], ["<h2", "<p>", "<img"]), f"the hand-placed picture landed between the layout's things: {at}")
    put(LAYERS)
    drag_lines(3, 1)  # before the heading: behind the layout
    expect(text().index("<img") < text().index("<h2"), f"the hand-placed picture did not go behind the layout:\n{text()}")
    put(LAYERS)
    drag_lines(1, 3)  # the heading after the picture: it snaps into the layout's block
    expect(text().index("<p>") < text().index("<h2") < text().index("<img"), f"the heading went past the hand-placed picture:\n{text()}")

    # --- from one layout area into another
    put(AREAS)
    drag_lines(3, 6)
    expect('<div data-area="3">\n    <div class="el el-text"><p>Right one</p></div>\n    <div class="el el-text"><p>Left one</p></div>\n  </div>' in text(), f"the paragraph did not move into the other area:\n{text()}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
