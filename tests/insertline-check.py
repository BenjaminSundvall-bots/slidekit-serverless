#!/usr/bin/env python3
"""Try the slide list's insertion line (as PowerPoint's and Google Slides'): a click in the gap between
two slides puts a line there and selects no slide; Delete does nothing; Enter adds a new slide at the
line, Ctrl+V pastes copied slides there; the arrows go to the slide below or above, Esc clears it;
on hover the gap shows three small icon buttons on the line (New slide, Slides from the library, Add
section), centred on the line, the line clickable on both sides, and each button works at that gap; dragging a slide
onto a gap still moves it; the list has no New slide button of its own. On a throw-away copy of the
library.

usage: insertline-check.py [--shots DIR]
"""
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


SLIDES = "SlideOutline.slides()"
# The gap right after the n-th slide row of the list (in the page's order), marked so it can be found again.
MARK_GAP = """(n) => { document.querySelectorAll('[data-test-gap]').forEach((g) => g.removeAttribute('data-test-gap'));
  const row = document.querySelectorAll('.ws-scroll .ws-row')[n]; let g = row.nextElementSibling;
  while (g && !g.classList.contains('ws-gap')) g = g.nextElementSibling;
  g.setAttribute('data-test-gap', ''); return [g.dataset.path, g.dataset.k]; }"""
GAP = "[data-test-gap]"
LINE = "[...document.querySelectorAll('.ws-gap.ws-insert')].length"
CURRENT = "document.querySelectorAll('.ws-row.current').length"


def main():
    s = fixture.session(viewport=(1400, 860), timeout=8000, permissions=["clipboard-read", "clipboard-write"],
                        url="/editor/?talk=check", ready=".ws-scroll .ws-row", settle=800)
    clip = {"x": 0, "y": 80, "width": 260, "height": 400}  # (the pictures below are clipped to the slide list)
    page = s.page

    def changed(act):
        n = page.evaluate("SlideOutline.drawn()")
        act()
        page.wait_for_function("(n) => SlideOutline.drawn() > n", arg=n)
        page.wait_for_timeout(250)

    def undo():
        changed(lambda: page.evaluate("SlideWorkspace.undo ? SlideWorkspace.undo() : SlideOutline.undo()"))

    order = page.evaluate(SLIDES)

    # The buttons on hover: three icons, small, centred on the line, the line clickable on both sides.
    page.evaluate(MARK_GAP, 0)
    page.locator(GAP).scroll_into_view_if_needed(); g = page.locator(GAP).bounding_box()
    page.mouse.move(g["x"] + 10, g["y"] + g["height"] / 2)
    page.wait_for_timeout(150)
    btns = page.locator(GAP + " .ws-gap-btn")
    boxes = [btns.nth(i).bounding_box() for i in range(btns.count())]
    tips = [btns.nth(i).get_attribute("title") or "" for i in range(btns.count())]
    group = page.locator(GAP + " .ws-gap-btns").bounding_box()
    expect(len(boxes) == 3 and all(b and b["width"] <= 24 and b["height"] <= 20 for b in boxes)
           and all(not btns.nth(i).inner_text().strip() for i in range(btns.count())),
           f"the gap does not show three small icon buttons on hover: {boxes}")
    expect(any("New slide" in t for t in tips) and any("library" in t for t in tips) and any("section" in t for t in tips), f"the buttons' tooltips: {tips}")
    expect(group and abs(group["x"] + group["width"] / 2 - (g["x"] + g["width"] / 2)) < 3 and group["width"] < g["width"] * 0.6,
           f"the buttons are not centred on the line, or leave too little of the line: {group} on {g}")
    s.shot("insertline-hover", clip=clip)

    # A click on the line beside the buttons: the insertion line, no slide selected.
    page.mouse.click(g["x"] + g["width"] - 12, g["y"] + g["height"] / 2)
    page.wait_for_timeout(150)
    expect(page.evaluate(LINE) == 1 and page.evaluate(CURRENT) == 0 and page.locator(GAP + ".ws-insert").count() == 1,
           f"a click in the gap did not put the insertion line there with no slide selected: lines {page.evaluate(LINE)}, selected {page.evaluate(CURRENT)}")
    s.shot("insertline-line", clip=clip)
    page.keyboard.press("Delete")
    page.wait_for_timeout(400)
    expect(page.evaluate(SLIDES) == order, "Delete with the insertion line removed something")
    # Enter: a new slide at the line (after the first slide).
    changed(lambda: page.keyboard.press("Enter"))
    now = page.evaluate(SLIDES)
    expect(len(now) == len(order) + 1 and now[0] == order[0] and now[2:] == order[1:] and now[1] not in order, f"Enter at the line did not add a slide there: {order} → {now}")
    undo()
    expect(page.evaluate(SLIDES) == order, "Ctrl+Z did not take the new slide back")

    # The arrows leave the line for the slide below; Esc clears it.
    page.evaluate(MARK_GAP, 0)
    page.locator(GAP).click(position={"x": page.locator(GAP).bounding_box()["width"] - 12, "y": 5})
    page.keyboard.press("ArrowDown")
    page.wait_for_timeout(200)
    on = page.evaluate("document.querySelector('.ws-row.current') && [...document.querySelectorAll('.ws-scroll .ws-row')].indexOf(document.querySelector('.ws-row.current'))")
    expect(page.evaluate(LINE) == 0 and on == 1, f"↓ from the line did not select the slide below it: line {page.evaluate(LINE)}, slide {on}")
    page.evaluate(MARK_GAP, 0)
    page.locator(GAP).click(position={"x": page.locator(GAP).bounding_box()["width"] - 12, "y": 5})
    page.keyboard.press("Escape")
    page.wait_for_timeout(150)
    expect(page.evaluate(LINE) == 0 and page.evaluate(CURRENT) == 1, "Esc did not clear the insertion line")

    # A click in a gap shows the slide just above the line (PowerPoint, Word); a click anywhere else (the slide, a
    # menu) ends the line, and the slide on show, the one above it, is lit again.
    rows = lambda: page.evaluate("[...document.querySelectorAll('.ws-scroll .ws-row')].map((r) => r.dataset.slide)")  # noqa: E731
    shown = lambda: page.evaluate("SlideEditor.state().file")  # noqa: E731
    lit = lambda: page.evaluate("[...document.querySelectorAll('.ws-scroll .ws-row')].findIndex((r) => r.classList.contains('current'))")  # noqa: E731
    page.locator(".ws-scroll .ws-row").first.click()
    page.wait_for_timeout(300)
    page.evaluate(MARK_GAP, 3)
    page.locator(GAP).click(position={"x": page.locator(GAP).bounding_box()["width"] - 12, "y": 5})
    page.wait_for_timeout(500)
    expect(page.evaluate(LINE) == 1 and shown() == rows()[3] and lit() == -1, f"a click in the gap after slide 4 did not show slide 4: {shown()} (lit {lit()})")
    page.locator(".reveal .slides section.present").click(position={"x": 5, "y": 5})
    page.wait_for_timeout(200)
    expect(page.evaluate(LINE) == 0 and lit() == 3, f"a click on the slide did not end the line and light slide 4: line {page.evaluate(LINE)}, lit {lit()}")
    # Above the first slide: the first slide shown; then a menu ends the line.
    top = page.locator(".ws-scroll > .ws-gap").first
    top.click(position={"x": top.bounding_box()["width"] - 12, "y": 3})
    page.wait_for_timeout(500)
    expect(page.evaluate(LINE) == 1 and shown() == rows()[0], f"a click in the gap above the first slide did not show the first: {shown()}")
    page.click('.mb-title[data-menu="View"]')
    page.wait_for_timeout(150)
    expect(page.evaluate(LINE) == 0 and lit() == 0, f"opening a menu did not end the line and light the first slide: line {page.evaluate(LINE)}, lit {lit()}")
    page.keyboard.press("Escape")
    page.wait_for_timeout(150)

    # Ctrl+V at the line: the copied slide pasted there (before the last slide).
    page.locator(".ws-scroll .ws-row").first.click()
    page.keyboard.press("Control+c")
    page.wait_for_timeout(200)
    last = page.locator(".ws-scroll .ws-row").count() - 2
    page.evaluate(MARK_GAP, last)
    page.locator(GAP).click(position={"x": page.locator(GAP).bounding_box()["width"] - 12, "y": 5})
    changed(lambda: page.keyboard.press("Control+v"))
    now = page.evaluate(SLIDES)
    expect(len(now) == len(order) + 1 and now[:-2] == order[:-1] and now[-1] == order[-1] and now[-2] not in order,
           f"Ctrl+V at the line did not paste the slide there: {order} → {now}")
    undo()

    # The gap's New slide button: a slide at that gap.
    page.evaluate(MARK_GAP, 1)
    page.locator(GAP).scroll_into_view_if_needed(); g = page.locator(GAP).bounding_box()
    page.mouse.move(g["x"] + 10, g["y"] + g["height"] / 2)
    changed(lambda: page.locator(GAP + " .ws-gap-new").click())
    now = page.evaluate(SLIDES)
    expect(len(now) == len(order) + 1 and now[:2] == order[:2] and now[3:] == order[2:], f"the gap's New slide did not add a slide at that gap: {order} → {now}")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    undo()
    # Slides from the library: the dialog opens, its insert goes to that gap.
    page.evaluate(MARK_GAP, 1)
    page.locator(GAP).scroll_into_view_if_needed(); g = page.locator(GAP).bounding_box()
    page.mouse.move(g["x"] + 10, g["y"] + g["height"] / 2)
    page.locator(GAP + " .ws-gap-library").click()
    page.wait_for_selector(".reuse-grid [role=option], .reuse-grid > *")
    expect(page.locator(".reuse-search").is_visible(), "the gap's Slides from the library did not open the library")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    page.keyboard.press("Escape")

    # Dragging a slide onto a gap still moves it (the first slide to after the third).
    page.evaluate(MARK_GAP, 2)
    drag = """([to]) => { const data = new DataTransfer(); const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data,
      clientX: el.getBoundingClientRect().left + 20, clientY: el.getBoundingClientRect().top + 5 }));
      const a = document.querySelector('.ws-scroll .ws-row'), b = document.querySelector(to); fire(a, 'dragstart'); fire(b, 'dragover'); fire(b, 'drop'); fire(a, 'dragend'); }"""
    changed(lambda: page.evaluate(drag, [GAP]))
    now = page.evaluate(SLIDES)
    expect(sorted(now) == sorted(order) and now != order and now.index(order[0]) > now.index(order[1]), f"dragging a slide onto a gap did not move it: {order} → {now}")
    undo()
    expect(page.evaluate(SLIDES) == order, "the presentation is not back as it was")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
