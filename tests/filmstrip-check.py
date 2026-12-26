#!/usr/bin/env python3
"""Try the speaker view's filmstrip: slides before and after the one on show, by chapter.

A fixture library is made in a temporary git repository (fixture.py), with a talk of nested
chapters and a hidden slide. Checked: the strip is there instead of the "next slide" preview;
the slide on show is in its middle and lit, those before and after dimmed; a click goes to a
slide; each run of a chapter is a band of its own with the innermost title and the chapters
around it as a prefix, and the band on show is lit; the bar names the chapter and the place in
it, counting shown slides only; a hidden slide is in the strip, marked, and cannot be gone to.
Run by `./slide check --browser`.

usage: filmstrip-check.py [--shots DIR]
"""
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def main():
    e = lambda name, **more: {"slide": f"examples/{name}", **more}  # noqa: E731
    s = fixture.session(browser=False, talks={"nested": {"title": "Nested", "outline": [
        e("title"),
        {"chapter": "Results", "items": [e("plain"), {"chapter": "Detail", "items": [e("two-col"), e("quote", hidden=True)]}, e("image-left")]},
        e("closing")]}})
    for width, height in ((1366, 768), (1920, 1080)):
        page = s.goto("/presenter/?talk=nested#/2", page=s.new_page(viewport=(width, height)))
        page.wait_for_function("document.querySelector('.pv-count') && document.querySelector('.pv-count').textContent.startsWith('3 /')")
        page.wait_for_selector(".pv-film.current")
        page.wait_for_timeout(600)
        page.evaluate("document.querySelector('.pv-say') && (document.querySelector('.pv-say').hidden = true)")
        if width == 1366:
            expect(page.locator(".pv-next").is_hidden() and page.locator(".pv-strip").is_visible(), "the filmstrip is there instead of the next slide's preview")
            groups = page.eval_on_selector_all(".pv-chap", "(all) => all.map((g) => [g.dataset.chapter, g.querySelector('.pv-chap-name').textContent, g.querySelectorAll('.pv-film').length])")
            expect(groups == [["", " ", 1], ["Results", "Results", 1], ["Results › Detail", "Results › Detail", 2], ["Results", "Results", 1], ["", " ", 1]],
                   f"each run of a chapter is a band, the innermost title with the outer as a prefix: {groups}")
            expect(page.locator(".pv-chap.here").get_attribute("data-chapter") == "Results › Detail" and page.locator(".pv-chap-title small").first.text_content().strip() == "Results ›",
                   "the band on show is lit, and the outer chapter is a quiet prefix")
            expect(page.locator(".pv-chapter").inner_text() == "Detail · 1/1", f"the bar names the chapter and the place in it: {page.locator('.pv-chapter').inner_text()!r}")
            hidden = page.locator(".pv-film.hidden")
            expect(hidden.count() == 1 and hidden.locator(".pv-film-n").inner_text() == "hidden" and page.locator(".pv-count").inner_text().endswith("/ 5"),
                   "the hidden slide is in the strip, marked, and not counted (its eye shows it for a run: run-check)")
            classes = page.eval_on_selector_all(".pv-film", "(all) => all.map((f) => f.classList.contains('current') ? 'c' : f.classList.contains('past') ? 'p' : 'f')")
            expect(classes == ["p", "p", "c", "f", "f", "f"], f"those before are past, those after future: {classes}")
        strip = page.locator(".pv-strip").bounding_box()
        current = page.locator(".pv-film.current").bounding_box()
        expect(abs((current["x"] + current["width"] / 2) - (strip["x"] + strip["width"] / 2)) < 4 and current["width"] > page.locator(".pv-film.future").first.bounding_box()["width"],
               f"at {width} px the slide on show is in the middle of the strip, and larger")
        fixture.shot(page, f"speaker-filmstrip-{width}")
        if width == 1366:
            page.locator(".pv-film[data-n='4']").click()
            page.wait_for_function("document.querySelector('.pv-count').textContent.startsWith('4 /')", timeout=5000)
            page.wait_for_timeout(500)
            expect(page.locator(".pv-chapter").inner_text() == "Results · 2/2" and page.locator(".pv-film.current").get_attribute("data-n") == "4",
                   f"a click goes to that slide, and the strip and the bar follow: {page.locator('.pv-chapter').inner_text()!r}")
        page.close()
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
