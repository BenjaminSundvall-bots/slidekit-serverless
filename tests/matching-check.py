#!/usr/bin/env python3
"""Select matching (right-click → Select matching ▸, Edit → Select matching): Same fill, Same outline, Same
text style and Same kind select every thing on the slide like the one selected, it staying the main one; a
setting the thing has not greyed; nothing matching said; the whole presentation stamped SOON; nothing
written. With real clicks, in Chromium and Firefox, on a throw-away copy of the library.

usage: matching-check.py [--shots DIR]
"""
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def shape(kind, x, y, fill, stroke, width=""):
    more = f' data-width="{width}"' if width else ""
    return (f'  <div class="el el-shape" style="position:absolute; left:{x}px; top:{y}px; width:160px; height:100px">'
            f'<svg class="shape" data-shape="{kind}" data-fill="{fill}" data-stroke="{stroke}"{more}></svg></div>\n')


def words(x, y, inner, more=""):
    return f'  <div class="el el-text"{more} style="position:absolute; left:{x}px; top:{y}px; width:{240 if more else 300}px"><p>{inner}</p></div>\n'


SLIDE = ('<section id="matching-things">\n  <div class="el el-text"><h2>Matching</h2></div>\n'
         + shape("rect", 80, 200, "#e11d48", "#111111", "3")      # red, dark outline
         + shape("ellipse", 300, 200, "#e11d48", "#111111", "3")  # red, the same outline
         + shape("rect", 520, 200, "#2563eb", "none")             # blue, no outline
         + shape("rect", 740, 200, "#2563eb", "#111111", "3")     # blue, the dark outline
         + words(80, 380, "Red box", ' data-fill="#e11d48"')      # a text with a box look (format 1's text box)
         + words(400, 380, "Plain words")
         + words(400, 460, "More plain words")
         + words(760, 460, "<b>Bold words</b>")
         + '</section>\n')


def run(s, kind):
    page = s.new_page(viewport=(1600, 950), timeout=8000, kind=kind)
    name = kind
    s.goto("/editor/?slide=examples/matching-things/slide.html", "html.deck-ready.editing", 400, page=page)
    frame = page.evaluate("(() => { const r = document.querySelector('body > .reveal .present').getBoundingClientRect(); return [r.left, r.top, r.width / 1280]; })()")
    at = lambda x, y: (frame[0] + x * frame[2], frame[1] + y * frame[2])  # noqa: E731
    text0 = page.evaluate("SlideEditor.internal.text()")
    # What is selected: each thing as a short name (its shape and fill, or its words).
    # (a shape's wrapper or the <svg> it holds: its kind and colours are on the <svg>)
    chosen = lambda: page.evaluate("""[SlideEditor.host.selected, ...SlideEditor.host.also].map((el) => { const svg = el.localName === 'svg' ? el : el.querySelector(':scope > svg.shape'); return svg ? svg.getAttribute('data-shape') + ':' + svg.getAttribute('data-fill') + ':' + svg.getAttribute('data-stroke') : el.textContent.trim(); })""")  # noqa: E731

    def pick(where, way, menu="right"):
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        page.mouse.click(*at(*where))
        page.wait_for_timeout(150)
        if menu == "right":
            page.mouse.click(*at(*where), button="right")
            page.wait_for_timeout(200)
            page.locator('.mb-menu.mb-context .mb-item[data-label="Select matching"]').hover()
        else:
            page.click('.mb-title[data-menu="Edit"]')
            page.locator('.mb-menu .mb-item[data-label="Select matching"]').hover()
        page.wait_for_timeout(200)
        item = page.locator(f'.mb-menu[data-depth="1"] .mb-item[data-label="{way}"]')
        if item.get_attribute("aria-disabled") == "true":
            page.keyboard.press("Escape")
            page.keyboard.press("Escape")
            return "greyed"
        item.click()
        page.wait_for_timeout(250)
        return chosen()

    got = pick((150, 250), "Same fill")
    expect(got == ["rect:#e11d48:#111111", "ellipse:#e11d48:#111111", "Red box"], f"{name}: Same fill from the red rectangle (right-click): {got}")
    toast = page.locator(".edit-toast, [role=status]").all_inner_texts()
    expect(any("Selected 3 things with the same fill" in t for t in toast), f"{name}: Same fill does not say what it selected: {toast}")
    fixture.shot(page, f"matching-{name}")
    got = pick((150, 250), "Same outline")
    expect(got == ["rect:#e11d48:#111111", "ellipse:#e11d48:#111111", "rect:#2563eb:#111111"], f"{name}: Same outline: {got}")
    got = pick((600, 250), "Same kind")
    expect(got == ["rect:#2563eb:none", "rect:#e11d48:#111111", "ellipse:#e11d48:#111111", "rect:#2563eb:#111111"], f"{name}: Same kind from a shape: {got}")
    # Same kind is the type, as the tools read it (tools.js, the one tools rule): a heading, a text box and a paragraph are text.
    got = pick((450, 395), "Same kind")
    expect(got[:1] == ["Plain words"] and sorted(got[1:]) == sorted(["Matching", "Red box", "More plain words", "Bold words"]), f"{name}: Same kind from plain words is every text: {got}")
    got = pick((450, 395), "Same text style", menu="edit")
    expect(got == ["Plain words", "Red box", "More plain words"], f"{name}: Same text style from plain words (Edit → Select matching; the red box's words are drawn alike): {got}")
    got = pick((450, 395), "Same fill")
    expect(got == "greyed", f"{name}: Same fill is not greyed for words without a fill: {got}")
    got = pick((820, 475), "Same text style")
    toast = page.locator(".edit-toast, [role=status]").all_inner_texts()
    expect(got == ["Bold words"] and any("No other thing" in t for t in toast), f"{name}: nothing else in bold: {got}, {toast}")
    # The whole presentation: stamped SOON.
    page.keyboard.press("Escape")
    page.mouse.click(*at(150, 250), button="right")
    page.wait_for_timeout(200)
    page.locator('.mb-menu.mb-context .mb-item[data-label="Select matching"]').hover()
    page.wait_for_timeout(200)
    expect(page.locator('.mb-menu[data-depth="1"] .mb-item.soon[data-label="In the whole presentation"]').count() == 1, f"{name}: the whole presentation is not stamped SOON")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    expect(page.evaluate("SlideEditor.internal.text()") == text0, f"{name}: Select matching changed the slide")
    page.close()


def main():
    s = fixture.session(browser=False, slides={"examples/matching-things": SLIDE})
    for kind in fixture.BOTH:
        run(s, kind)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
