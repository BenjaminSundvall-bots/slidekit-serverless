#!/usr/bin/env python3
"""The small TeX popups show the whole TeX (Benjamin, 2026-12-04: with the caret on x + \\frac{a+b}{c} y = \\sum_i^n k
the popup showed only "x + \\frac{a+b}{c}"), in Chromium and Firefox, with real keys and clicks:
- the caret's popup on an equation in text: all of its TeX seen (nothing scrolled away or cut off), as wide as the code
  up to about the slide's width, a long equation wrapped over lines instead; inside the window, clear of the floating
  toolbar; Tab's full editor shows it whole too;
- the popup of a selected line holding only an equation: the same.
On a throw-away copy of the library.

usage: maths-popup-check.py [--shots DIR]
"""
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


SHORT = r"x + \frac{a+b}{c} y = \sum_i^n k"
LONG = r"f(x) = \frac{a_0 + a_1 x + a_2 x^2 + a_3 x^3}{b_0 + b_1 x} + \sum_{i=1}^{n} \frac{c_i}{x - d_i} + \int_0^\infty e^{-t^2} \cos(\omega t)\, dt + \sqrt{\alpha^2 + \beta^2 + \gamma^2} - \lim_{h \to 0} \frac{g(x+h) - g(x)}{h}"
BODY = ('<section>\n  <h2>Popups</h2>\n'
        f'  <p id="short">Before \\({SHORT}\\) after</p>\n'
        f'  <p id="long">Before \\({LONG}\\) after</p>\n'
        f'  <p id="only">\\({LONG}\\)</p>\n</section>\n')

# How a popup stands: its box, the field's (or the code's) scroll and client sizes, the slide's width, the floating toolbar.
STANDS = """(sel) => { const box = document.querySelector(sel); if (!box) return null;
  const field = box.querySelector('.mf-tex, .mf-peek-tex'), b = box.getBoundingClientRect(), slide = document.querySelector('.reveal .slides').getBoundingClientRect();
  const float = document.querySelector('.edit-float:not([hidden])'), f = float && float.getBoundingClientRect();
  return { box: [b.left, b.top, b.width, b.height], text: field.value !== undefined ? field.value : field.textContent,
    sh: field.scrollHeight, ch: field.clientHeight, sw: field.scrollWidth, cw: field.clientWidth,
    lines: Math.round(field.clientHeight / (parseFloat(getComputedStyle(field).lineHeight) || 18)),
    slide: slide.width, win: [innerWidth, innerHeight], float: f && f.width ? [f.left, f.top, f.width, f.height] : null }; }"""


def overlaps(a, b):
    return b and not (a[0] + a[2] <= b[0] or b[0] + b[2] <= a[0] or a[1] + a[3] <= b[1] or b[1] + b[3] <= a[1])


def judge(kind, what, s, tex):
    expect(s is not None, f"{kind}: {what}: no popup")
    if not s:
        return
    expect(s["text"].replace("\n", " ").strip() == tex, f"{kind}: {what}: the popup holds the whole TeX: {s['text']!r}")
    expect(s["sh"] <= s["ch"] + 2 and s["sw"] <= s["cw"] + 2, f"{kind}: {what}: nothing of it is scrolled away or cut off: {s['sh']}/{s['ch']} high, {s['sw']}/{s['cw']} wide")
    x, y, w, h = s["box"]
    expect(x >= 7 and y >= 7 and x + w <= s["win"][0] - 7 and y + h <= s["win"][1] - 7, f"{kind}: {what}: inside the window: {s['box']} in {s['win']}")
    expect(w <= min(s["slide"], s["win"][0] - 16) + 2, f"{kind}: {what}: no wider than the slide: {w} (slide {s['slide']})")
    expect(not overlaps(s["box"], s["float"]), f"{kind}: {what}: clear of the floating toolbar: {s['box']} {s['float']}")


def run(session, kind):
    page = session.new_page(viewport=(1500, 900), timeout=10000, kind=kind)
    session.goto("/editor/?talk=check&slide=examples/plain/slide.html", "html.deck-ready.editing", 600, page=page)
    page.evaluate("(t) => SlideEditor.internal.setText(t, true)", BODY)
    page.wait_for_timeout(1200)

    def caret_on(id_):
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        b = page.locator(f".reveal .present #{id_}").bounding_box()
        page.mouse.click(b["x"] + 10, b["y"] + 12)
        page.wait_for_timeout(250)
        page.mouse.click(b["x"] + 10, b["y"] + 12)
        page.wait_for_timeout(250)
        page.keyboard.press("End")
        for _ in range(14):
            if page.locator(".maths-field.mf-compact").count():
                break
            page.keyboard.press("ArrowLeft")
            page.wait_for_timeout(80)
        page.wait_for_timeout(300)

    caret_on("short")
    s = page.evaluate(STANDS, ".maths-field.mf-compact")
    judge(kind, "the caret's popup, a short equation", s, SHORT)
    if s:
        expect(s["lines"] == 1 and s["box"][2] < s["slide"] * 0.7, f"{kind}: a short equation's popup is one line, as wide as its code: {s['box']}, {s['lines']} lines")
    fixture.shot(page, f"popup-{kind}-short")

    caret_on("long")
    s = page.evaluate(STANDS, ".maths-field.mf-compact")
    judge(kind, "the caret's popup, a long equation", s, LONG)
    if s:
        expect(s["lines"] >= 2, f"{kind}: a long equation wraps over lines: {s['lines']} lines, {s['box']}")
    fixture.shot(page, f"popup-{kind}-long")
    page.keyboard.press("Tab")
    page.wait_for_timeout(400)
    s = page.evaluate(STANDS, ".maths-field:not(.mf-compact)")
    if expect(s is not None, f"{kind}: Tab opens the full editor"):
        expect(s["text"].replace("\n", " ").strip() == LONG and s["sh"] <= s["ch"] + 2, f"{kind}: the full editor shows the long TeX whole: {s['sh']}/{s['ch']}")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)

    # A line holding only an equation, selected: its own popup.
    b = page.locator(".reveal .present #only").bounding_box()
    page.mouse.click(b["x"] + 30, b["y"] + b["height"] / 2)
    page.wait_for_timeout(500)
    s = page.evaluate(STANDS, ".mf-peek-slide")
    judge(kind, "a selected equation's popup", s, LONG)
    fixture.shot(page, f"popup-{kind}-selected")


def main():
    session = fixture.session(browser=False, commit=False, prefs={"editor.autosave": False})
    for kind in fixture.BOTH:
        run(session, kind)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
