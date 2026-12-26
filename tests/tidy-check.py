#!/usr/bin/env python3
"""Tidy up and dragging the gap (Figma's). Tidy up (Arrange, right-click → Arrange ▸, the row's Arrange
group) makes roughly placed things a neat row, column or grid with even gaps, which one read from where
they stand, the gap the average of theirs; one Ctrl+Z. Evenly spaced things selected together get a handle
in each gap: dragging it changes every gap at once (the first thing stays, never below 0, the size said),
one Ctrl+Z, Esc in mid-drag puts them back; uneven ones get none. With real clicks, in Chromium and
Firefox, on a throw-away copy of the library.

usage: tidy-check.py [--shots DIR]
"""
import os
import re
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def box(word, x, y, w, h):
    return f'  <div class="el el-text" style="position:absolute; left:{x}px; top:{y}px; width:{w}px; height:{h}px" data-fit="fixed"><p>{word}</p></div>\n'


SLIDES = {
    # Roughly a row: gaps 40, 30 and 80 (average 50), tops 200, 215, 190, 205.
    "tidy-row": box("Alpha", 100, 200, 150, 80) + box("Bravo", 290, 215, 150, 80) + box("Charlie", 470, 190, 150, 100) + box("Delta", 700, 205, 150, 80),
    # Roughly a column: gaps 40 and 70 (average 55), lefts 100, 110, 95.
    "tidy-column": box("Alpha", 100, 100, 200, 60) + box("Bravo", 110, 200, 200, 60) + box("Charlie", 95, 330, 200, 60),
    # Roughly two by two: gaps across 30 and 15 (23), down 40.
    "tidy-grid": box("Alpha", 100, 100, 200, 100) + box("Bravo", 330, 110, 200, 100) + box("Charlie", 105, 260, 200, 100) + box("Delta", 320, 250, 200, 100),
}


def places(page):
    """Where each box is in the slide's text as the editor holds it (what it saves)."""
    text = page.evaluate("SlideEditor.internal.text()")
    return {m.group(3): (int(m.group(1)), int(m.group(2))) for m in re.finditer(r'left:\s*(-?\d+)px; top:\s*(-?\d+)px;[^>]*><p>(\w+)</p>', text)}


def run(s, kind):
    page = s.new_page(viewport=(1600, 950), timeout=8000, kind=kind)
    name = kind

    def open_slide(slide):
        s.goto(f"/editor/?slide=examples/{slide}/slide.html", "html.deck-ready.editing", 400, page=page)
        frame = page.evaluate("(() => { const r = document.querySelector('body > .reveal .present').getBoundingClientRect(); return [r.left, r.top, r.width / 1280]; })()")
        return lambda x, y: (frame[0] + x * frame[2], frame[1] + y * frame[2])

    def select_all(at, first):
        page.mouse.click(*at(*first))
        page.wait_for_timeout(150)
        page.keyboard.press("Control+a")
        page.wait_for_timeout(250)

    def settle():
        page.wait_for_timeout(400)

    # A row, from Arrange → Tidy up.
    at = open_slide("tidy-row")
    before = places(page)
    select_all(at, (120, 220))
    page.click('.mb-title[data-menu="Arrange"]')
    page.click('.mb-item[data-label="Tidy up"]')
    settle()
    got = places(page)
    expect(got == {"Alpha": (100, 190), "Bravo": (300, 190), "Charlie": (500, 190), "Delta": (700, 190)}, f"{name}: Tidy up on a rough row: {got}")
    said = " ".join(page.locator(".edit-toast, [role=status]").all_inner_texts())
    expect("Tidied up as a row" in said, f"{name}: Tidy up does not say it made a row: {said!r}")
    # Now evenly spaced: a handle in each of the three gaps; dragging one by 30 px of slide widens every gap.
    page.wait_for_timeout(300)
    handles = page.locator(".ag-gaps:not([hidden]) .ag-gap-handle")
    expect(handles.count() == 3, f"{name}: handles in the gaps of the tidied row: {handles.count()}")
    fixture.shot(page, f"gap-handles-{name}")
    if handles.count():
        hb = handles.nth(1).bounding_box()
        k = at(1, 0)[0] - at(0, 0)[0]
        # (On whole page pixels: Firefox gives the pointer's place in whole pixels, so a start between two of them
        # could lose one of the 30 slide px at a slide scale of about 1.)
        x0, y0 = round(hb["x"] + hb["width"] / 2), round(hb["y"] + hb["height"] / 2)
        page.mouse.move(x0, y0)
        page.mouse.down()
        page.mouse.move(x0 + round(15 * k), y0 + 5, steps=4)
        page.mouse.move(x0 + round(30 * k), y0 + 5, steps=4)
        page.wait_for_timeout(150)
        said = page.evaluate("[...document.querySelectorAll('.ag-gaps .ag-dist > span')].map((s) => s.textContent)")
        expect(said == ["80", "80", "80"], f"{name}: the gaps said while dragging: {said}")
        fixture.shot(page, f"gap-drag-{name}")
        page.mouse.up()
        settle()
        got = places(page)
        expect(got == {"Alpha": (100, 190), "Bravo": (330, 190), "Charlie": (560, 190), "Delta": (790, 190)}, f"{name}: every gap 80 after the drag: {got}")
        page.keyboard.press("Control+z")
        settle()
        got = places(page)
        expect(got == {"Alpha": (100, 190), "Bravo": (300, 190), "Charlie": (500, 190), "Delta": (700, 190)}, f"{name}: one Ctrl+Z after dragging the gap: {got}")
        # Esc in mid-drag: nothing changes.
        page.wait_for_timeout(300)
        hb = page.locator(".ag-gaps:not([hidden]) .ag-gap-handle").nth(0).bounding_box()
        page.mouse.move(hb["x"] + hb["width"] / 2, hb["y"] + hb["height"] / 2)
        page.mouse.down()
        page.mouse.move(hb["x"] + 40 * k, hb["y"] + 5, steps=4)
        page.keyboard.press("Escape")
        page.mouse.up()
        settle()
        got = places(page)
        live = page.evaluate("[...document.querySelectorAll('body > .reveal .present p')].map((p) => p.parentElement.style.left)")
        expect(got["Bravo"] == (300, 190) and live[1] == "300px", f"{name}: Esc in mid-drag did not put them back: {got}, {live}")
        # Dragging a gap to below nothing stops at 0.
        hb = page.locator(".ag-gaps:not([hidden]) .ag-gap-handle").nth(0).bounding_box()
        page.mouse.move(hb["x"] + hb["width"] / 2, hb["y"] + hb["height"] / 2)
        page.mouse.down()
        page.mouse.move(hb["x"] - 200 * k, hb["y"] + 5, steps=4)
        page.mouse.up()
        settle()
        got = places(page)
        expect(got["Bravo"] == (250, 190) and got["Delta"] == (550, 190), f"{name}: a gap dragged below nothing stops at 0: {got}")
        page.keyboard.press("Control+z")
        settle()
    page.keyboard.press("Control+z")
    settle()
    expect(places(page) == before, f"{name}: Ctrl+Z after Tidy up: {places(page)}")
    page.wait_for_timeout(300)
    expect(page.locator(".ag-gaps:not([hidden]) .ag-gap-handle").count() == 0, f"{name}: handles on an uneven row")

    # A column, from the right-click menu's Arrange ▸.
    at = open_slide("tidy-column")
    select_all(at, (150, 120))
    page.mouse.click(*at(150, 120), button="right")
    page.wait_for_timeout(200)
    page.locator('.mb-menu.mb-context .mb-item[data-label="Arrange"]').hover()
    page.wait_for_timeout(200)
    page.locator('.mb-menu[data-depth="1"] .mb-item[data-label="Tidy up"]').click()
    settle()
    got = places(page)
    expect(got == {"Alpha": (95, 100), "Bravo": (95, 215), "Charlie": (95, 330)}, f"{name}: Tidy up on a rough column (right-click): {got}")
    page.wait_for_timeout(300)
    expect(page.locator(".ag-gaps:not([hidden]) .ag-gap-handle.v").count() == 2, f"{name}: handles in the column's gaps: {page.locator('.ag-gaps .ag-gap-handle').count()}")

    # A grid, from Arrange.
    at = open_slide("tidy-grid")
    select_all(at, (150, 150))
    page.click('.mb-title[data-menu="Arrange"]')
    page.click('.mb-item[data-label="Tidy up"]')
    settle()
    got = places(page)
    expect(got == {"Alpha": (100, 100), "Bravo": (323, 100), "Charlie": (100, 240), "Delta": (323, 240)}, f"{name}: Tidy up on a rough two by two: {got}")
    page.close()


def main():
    s = fixture.session(browser=False)
    for kind in fixture.BOTH:
        for slide, body in SLIDES.items():
            os.makedirs(os.path.join(s.work, "slides", "examples", slide), exist_ok=True)
            with open(os.path.join(s.work, "slides", "examples", slide, "slide.html"), "w", encoding="utf-8") as f:
                f.write(f'<section id="{slide}">\n{body}</section>\n')  # (a slide's folder is its id)
        deck._INDEX["at"] = 0.0
        run(s, kind)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
