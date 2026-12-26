#!/usr/bin/env python3
"""Try the editor's layout overlay (editor/overlay.js): Shift+F9 and its button turn it on and
off; on, it outlines the elements, the text's lines and the layout's places, says the layout,
margins and gap; it follows the slide shown; nothing of it goes into the slide's file; it is
remembered in the browser; Present never loads it. On a throw-away copy of the library.

usage: overlay-check.py [--shots DIR]
"""
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


STATE = """() => ({ on: SlideOverlay.on(), shown: !document.querySelector('.ov-layer').hidden,
  boxes: document.querySelectorAll('.ov-el').length, slots: [...document.querySelectorAll('.ov-slot span')].map((s) => s.textContent.split(' · ')[0]),
  lines: document.querySelectorAll('.ov-line').length, legend: (document.querySelector('.ov-legend') || {}).textContent || '',
  pressed: document.querySelector('.ov-button').getAttribute('aria-pressed'),
  inSlide: document.querySelector('.reveal .slides').querySelectorAll('.ov-box, .ov-layer').length })"""

# Boxes drawn over one of the editor's helpers (the frame, the marquee, guides, places, ghosts).
HELPERS_OUTLINED = """(() => {
  const near = (a, b) => Math.abs(a.left - b.left) < 1.5 && Math.abs(a.top - b.top) < 1.5 && Math.abs(a.width - b.width) < 1.5 && Math.abs(a.height - b.height) < 1.5;
  const helpers = [...document.querySelectorAll('.reveal .slides section.present :is(.edit-ports, .edit-guide, .edit-marquee, .edit-slot, .tb-ghost, .edit-box.also)')]
    .filter((h) => !h.hidden && h.getBoundingClientRect().width > 4).map((h) => h.getBoundingClientRect());
  const boxes = [...document.querySelectorAll('.ov-el')].map((b) => b.getBoundingClientRect());
  return boxes.filter((b) => helpers.some((h) => near(b, h))).length;
})()"""

LABELS_APART = """(() => {
  const r = [...document.querySelectorAll('.ov-box > span, .ov-legend')].map((s) => s.getBoundingClientRect());
  return !r.some((a, i) => r.some((b, j) => j > i && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5));
})()"""

FOLLOWS = """(() => {
  const h2 = document.querySelector('.reveal .slides section.present .slide-body > .el:has(> h2)').getBoundingClientRect();
  const boxes = [...document.querySelectorAll('.ov-el')].map((b) => b.getBoundingClientRect());
  return { dragging: document.documentElement.classList.contains('edit-dragging'), moved: Math.round(h2.top - window.__h2top),
    follows: boxes.some((b) => Math.abs(b.left - h2.left) < 1.5 && Math.abs(b.top - h2.top) < 1.5), helpers: HELPERS };
})()""".replace("HELPERS", HELPERS_OUTLINED)

MARQUEE = """(() => {
  const m = document.querySelector('.reveal .slides section.present .edit-marquee');
  const shown = m && !m.hidden && m.getBoundingClientRect().width > 10;
  const r = shown ? m.getBoundingClientRect() : null;
  const outlined = !!r && [...document.querySelectorAll('.ov-el')].some((b) => { const q = b.getBoundingClientRect(); return Math.abs(q.left - r.left) < 2 && Math.abs(q.top - r.top) < 2; });
  return { marquee: !!shown, outlined, helpers: HELPERS, labels: [...document.querySelectorAll('.ov-el > span')].map((s) => s.textContent) };
})()""".replace("HELPERS", HELPERS_OUTLINED)

MATHS = """(() => {
  const lines = [...document.querySelectorAll('.ov-line')].map((b) => b.getBoundingClientRect());
  const formulas = [...document.querySelectorAll('.reveal .slides section.present .slide-body > :not(aside) .katex')];
  const inside = (q, r) => q.left >= r.left - 1 && q.right <= r.right + 1 && q.top >= r.top - 1 && q.bottom <= r.bottom + 1;
  const counts = formulas.map((f) => { const r = f.getBoundingClientRect(); return lines.filter((q) => inside(q, r)).length; });
  const shown = formulas.map((f) => f.querySelector('.katex-html').getBoundingClientRect());
  // Nothing outlined beyond the formula's drawing (the hidden MathML, struts): each line box overlaps some text or formula.
  const d = document.querySelector('.reveal .slides section.present .katex-display .katex-html');
  let display = null;
  if (d) {
    const r = d.getBoundingClientRect();
    const line = lines.filter((q) => q.left < r.right && r.left < q.right && q.top < r.bottom && r.top < q.bottom).sort((a, b) => b.height - a.height)[0];
    display = { formula: Math.round(r.height), line: line ? Math.round(line.height) : null };
  }
  return { formulas: formulas.length, counts, most: Math.max(0, ...counts), display, mathml: shown.length };
})()"""


def main():
    two_col = "examples/two-col/slide.html"
    maths = "examples/maths/slide.html"
    s = fixture.session(viewport=(1400, 860))
    before = deck.read_slide(two_col)
    s.goto(f"/editor/?talk=check&slide={two_col}", "html.deck-ready.editing")
    page = s.page
    state = page.evaluate(STATE)
    expect(not state["on"] and not state["shown"] and state["pressed"] in (None, "false"), f"the overlay is off at first: {state}")
    page.keyboard.press("Shift+F9")
    page.wait_for_function("document.querySelectorAll('.ov-slot').length > 0")
    state = page.evaluate(STATE)
    expect(state["on"] and state["shown"] and state["pressed"] == "true", f"Shift+F9 turns it on: {state}")
    expect(state["slots"] == ["1", "2", "3"] and state["boxes"] >= 2 and state["lines"] >= 2,
           f"it outlines the two-col layout's places, the elements and the text's lines: {state}")
    expect(state["legend"].startswith("two-col · margins 36 64 36 64") and "gap" in state["legend"], f"it says the layout, margins and gap: {state['legend']!r}")
    expect(state["inSlide"] == 0, "the overlay is drawn inside the slide")
    s.shot("overlay")
    expect(page.evaluate(LABELS_APART), "two of the overlay's labels overlap")
    # A drag (Benjamin, 2026-12-03): the outlines move with the heading on every frame.
    h2 = page.locator(".reveal .slides section.present .slide-body > .el:has(> h2)")
    box = h2.bounding_box()
    page.mouse.click(box["x"] + 20, box["y"] + box["height"] / 2)
    page.evaluate("window.__h2top = document.querySelector('.reveal .slides section.present .slide-body > .el:has(> h2)').getBoundingClientRect().top")
    page.keyboard.down("Alt")
    page.mouse.move(box["x"] + 20, box["y"] + box["height"] / 2)
    page.mouse.down()
    for step in range(1, 9):
        page.mouse.move(box["x"] + 20 + step * 15, box["y"] + box["height"] / 2 + step * 20)
    page.wait_for_timeout(120)
    mid = page.evaluate(FOLLOWS)
    expect(mid["dragging"] and mid["moved"] > 40 and mid["follows"], f"during a drag the heading's outline follows it: {mid}")
    expect(mid["helpers"] == 0, f"the editor's own frame and guides are outlined while dragging: {mid}")
    page.keyboard.up("Alt")
    page.keyboard.press("Escape")  # put back: the drag is in mid-air
    page.mouse.up()
    page.wait_for_timeout(1500)  # past the save's wait
    expect(deck.read_slide(two_col) == before, "the drag put back with Esc changed the file")
    # Drag-to-select's rectangle is not outlined as a "div", nor any other helper (a).
    s.goto(f"/editor/?talk=check&slide={maths}", "html.deck-ready.editing")
    page.wait_for_function("SlideOverlay.on() && document.querySelectorAll('.ov-line').length > 0 && document.querySelector('.reveal .slides section.present .katex')")
    page.wait_for_timeout(300)
    corner = page.evaluate("(() => { const r = document.querySelector('.reveal .slides section.present').getBoundingClientRect(); return [r.left, r.top, r.width / 1280]; })()")
    x0, y0, k = corner
    page.mouse.move(x0 + 1150 * k, y0 + 660 * k)
    page.mouse.down()
    page.mouse.move(x0 + 900 * k, y0 + 500 * k, steps=6)
    page.wait_for_timeout(120)
    marquee = page.evaluate(MARQUEE)
    expect(marquee["marquee"] and not marquee["outlined"] and marquee["helpers"] == 0, f"the marquee is outlined: {marquee}")
    page.keyboard.press("Escape")
    page.mouse.up()
    # Maths: an equation is one line box, its spans and hidden MathML are not outlined (c), and
    # the display equation's line box hugs the formula (d).
    maths_state = page.evaluate(MATHS)
    expect(maths_state["formulas"] == 2 and maths_state["most"] <= 1 and maths_state["counts"][-1] == 1, f"each equation is one line box, nothing inside it outlined: {maths_state}")
    expect(maths_state["display"] and abs(maths_state["display"]["line"] - maths_state["display"]["formula"]) <= 3,
           f"the display equation's line box is the formula's height: {maths_state}")
    expect(page.evaluate(LABELS_APART), "two of the overlay's labels overlap on the maths slide")
    s.shot("overlay-maths")
    s.goto(f"/editor/?talk=check&slide={two_col}", "html.deck-ready.editing")
    page.wait_for_function("SlideOverlay.on() && document.querySelectorAll('.ov-slot').length > 0")
    # Another slide: drawn again for it.
    page.keyboard.press("PageDown")
    page.wait_for_function("!document.querySelector('.ov-legend').textContent.startsWith('two-col')")
    expect(page.evaluate(STATE)["on"], "the overlay stays on from slide to slide")
    # Remembered in this browser, then the button turns it off.
    page.reload()
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_function("SlideOverlay.on() && document.querySelectorAll('.ov-el').length > 0")
    page.locator(".ov-button").click()
    state = page.evaluate(STATE)
    expect(not state["on"] and not state["shown"] and state["boxes"] == 0, f"the button turns it off: {state}")
    expect(deck.read_slide(two_col) == before, "the slide's file changed while the overlay was on")
    # Present and Read never load it, even when it is on in this browser.
    page.keyboard.press("Shift+F9")
    s.goto("/presentations/check/", "html.deck-ready")
    expect(page.evaluate("!window.SlideOverlay && !document.querySelector('.ov-layer')"), "the viewer loads the overlay")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
