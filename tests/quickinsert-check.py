#!/usr/bin/env python3
"""Try the editor's insert popup (editor/quickinsert.js) on a throw-away copy of the library.

"/" with the pointer over the slide opens a small list near it; typing searches it; Enter inserts
the chosen thing at that spot (a shape at its usual size there, a text box placed there and typed
in), one Ctrl+Z takes it back; Esc closes the popup and changes nothing; "/" while typing types a
slash, and Ctrl+Shift+Space opens the popup near the text cursor instead, Esc giving the text its
cursor back. Run by `./slide check --browser`.

usage: quickinsert-check.py [--shots DIR]
"""
import re
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def main():
    s = fixture.session(viewport=(1280, 800), url="/editor/?talk=check&slide=examples/plain/slide.html", ready="html.deck-ready.editing .tb-context")
    page, state = s.page, s.state
    before = state()["text"]
    slide = page.locator("body > .reveal").bounding_box()
    k = slide["width"] / 1280
    # The pointer at slide px (900, 500), then "/".
    spot = (slide["x"] + 900 * k, slide["y"] + 500 * k)
    page.mouse.move(*spot)
    page.keyboard.press("/")
    page.wait_for_selector(".qi-pop")
    pop = page.locator(".qi-pop").bounding_box()
    rows = page.locator(".qi-row").count()
    near = min(abs(pop["y"] - spot[1]), abs(pop["y"] + pop["height"] - spot[1])) < 20  # (under the pointer, or over it when there is no room under)
    expect(abs(pop["x"] - spot[0]) < 300 and near and rows >= 8 and page.evaluate("document.activeElement.classList.contains('qi-input')"),
           f"/ did not open the popup near the pointer with the search focused: {pop} at {spot}, {rows} rows")
    s.shot("quickinsert")
    page.keyboard.type("ellip")
    first = page.locator(".qi-row").first.get_attribute("data-item")
    expect(first == "Ellipse", f"typing 'ellip' did not put Ellipse first: {first}")
    page.keyboard.press("Enter")
    page.wait_for_timeout(200)
    # (A thing's place is on its wrapper, <div class="el el-…">, its content inside.)
    svg = next((line for line in state()["text"].splitlines() if "<svg" in line), "")
    place = re.search(r'<div class="el el-shape"[^>]*left:(-?\d+)px; top:(-?\d+)px[^>]*>\s*<svg class="shape" data-shape="ellipse"', state()["text"])
    left, top = (int(place.group(1)), int(place.group(2))) if place else (0, 0)
    expect('data-shape="ellipse"' in svg and abs(left - 780) <= 2 and abs(top - 430) <= 2 and page.locator(".qi-pop").count() == 0,
           f"Enter did not draw an ellipse centred at the spot (900, 500): {svg!r}")
    page.keyboard.press("Control+z")
    expect(state()["text"] == before, "one Ctrl+Z did not take the inserted ellipse back")
    # A text box: placed there, typed in at once.
    page.mouse.move(*spot)
    page.keyboard.press("/")
    page.wait_for_selector(".qi-pop")
    page.keyboard.type("text box")
    page.keyboard.press("Enter")
    page.wait_for_timeout(200)
    page.keyboard.type("Here")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    found = re.search(r'(<div class="el el-text"[^>]*>)\s*<p>Here</p>', state()["text"])
    line = found.group(1) if found else ""
    # (480 px wide from x 900 would leave the slide: it is kept on it, its right edge at the slide's.)
    box = re.search(r"left:(\d+)px; top:(\d+)px", line)
    expect(box and int(box.group(1)) == 800 and abs(int(box.group(2)) - 500) <= 2 and "position:absolute" in line, f"the text box was not placed at the spot and typed in: {state()['text']!r}")
    page.keyboard.press("Escape")
    # Esc closes the popup and changes nothing.
    now = state()["text"]
    page.mouse.move(*spot)
    page.keyboard.press("/")
    page.wait_for_selector(".qi-pop")
    page.keyboard.press("Escape")
    expect(page.locator(".qi-pop").count() == 0 and state()["text"] == now, "Esc did not close the popup, or changed the slide")
    # While typing: "/" types a slash; Ctrl+Shift+Space opens the popup near the cursor, Esc gives the text its cursor back.
    page.locator(".reveal .present .slide-body > .el > h2").first.dblclick()
    page.wait_for_function("SlideEditor.state().typing")
    page.keyboard.press("End")
    page.keyboard.press("/")
    expect(page.locator(".qi-pop").count() == 0, "/ while typing opened the popup instead of typing a slash")
    page.keyboard.press("Control+Shift+Space")
    page.wait_for_selector(".qi-pop")
    heading = page.locator(".reveal .present .slide-body > .el > h2").first.bounding_box()
    pop = page.locator(".qi-pop").bounding_box()
    expect(abs(pop["y"] - (heading["y"] + heading["height"])) < 80, f"Ctrl+Shift+Space did not open the popup near the text cursor: {pop}, heading {heading}")
    page.keyboard.type("equat")
    first = page.locator(".qi-row").first.get_attribute("data-item")
    words = page.evaluate("document.querySelector('.reveal .present .slide-body > .el > h2').textContent")
    expect(first == "Equation" and words.endswith("bullets/") and state()["typing"], f"typing in the popup while typing searched {first!r}, the heading reads {words!r}")
    page.keyboard.press("Escape")
    page.keyboard.type("x")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    heading = next((line for line in state()["text"].splitlines() if "<h2" in line), "")
    expect("/x</h2>" in heading, f"after Esc the text did not keep its cursor (a slash then x at the end of the heading): {heading!r}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
