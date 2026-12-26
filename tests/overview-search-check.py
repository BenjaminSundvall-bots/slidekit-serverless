#!/usr/bin/env python3
"""Try searching the speaker view's overview by typing (theme/deck.js, core/fuzzy.js).

A fixture library is made in a temporary git repository (fixture.py). The speaker view and the
audience's window are opened side by side. Checked: digits keep their meaning in the overview
until a letter is typed; a letter starts the search, shown at the top; the matching slides stay
lit with their title and the matched letters marked, the others dim, and no slide moves; letters
in order find a title; a word only in the notes finds its slide, and says so; the arrows go from
match to match; Esc clears the search first and closes the overview second; Enter goes to the
marked slide and closes; the audience's window stays where it was until Enter; outside the
overview the keys are the presenting keys; a talk without chapters gets the same overview, as
one grid. Run by `./slide check --browser`.

usage: overview-search-check.py [--shots DIR]
"""
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def main():
    s = fixture.session(talks={"flat": {"title": "Flat", "outline": [{"slide": f"examples/{n}"} for n in ("title", "plain", "code", "closing")]}},
                        viewport=(1440, 900), url="/presenter/?talk=check#/1")
    base, page, context = s.base, s.page, s.page.context
    page.wait_for_function("document.querySelector('.pv-count') && document.querySelector('.pv-count').textContent.startsWith('2 /')")
    audience = context.new_page()
    audience.goto(f"{base}/presentations/check/?audience#/1")
    audience.wait_for_function("window.Reveal && Reveal.isReady && Reveal.isReady()")
    page.bring_to_front()
    lead = lambda: next(f for f in page.frames if "relay" in f.url)  # noqa: E731  the preview the speaker steers
    on_air = lambda: audience.evaluate("Reveal.getIndices().h")  # noqa: E731
    js = lambda code: lead().evaluate(code)  # noqa: E731
    marked = lambda: js("(document.querySelector('.overview-cell.marked') || {dataset: {}}).dataset.place")  # noqa: E731
    hits = lambda: js("[...document.querySelectorAll('.overview-cell.hit')].map((c) => Number(c.dataset.place))")  # noqa: E731
    # Where each slide is laid out (not where its row happens to be scrolled to).
    boxes = lambda: js("[...document.querySelectorAll('.overview-cell')].map((c) => [c.offsetLeft, c.offsetTop, c.offsetWidth])")  # noqa: E731
    query = lambda: js("document.querySelector('.overview-search .overview-query').textContent")  # noqa: E731

    def typed(text):
        """Types into the speaker view and waits until the preview's search says it."""
        page.keyboard.type(text)
        lead().wait_for_function(f"document.querySelector('.overview-search .overview-query').textContent === {text!r}")

    def pressed(key, wanted):
        page.keyboard.press(key)
        lead().wait_for_function(f"document.querySelector('.overview-search .overview-query').textContent === {wanted!r}")
    page.locator(".present-view").focus() if page.locator(".present-view").count() else None

    page.keyboard.press("o")
    lead().wait_for_function("SlideDeck.overview.isOpen()")
    page.wait_for_selector('[data-tool="overview"].on')  # the speaker view knows it is open
    where = boxes()
    # Digits keep their meaning (go to slide n) until a letter is typed.
    page.keyboard.press("3")
    expect("Go to slide 3" in page.locator(".pv-jump").inner_text() and not js("SlideDeck.overview.searching()"), "a digit in the overview is still the slide's number")
    page.keyboard.press("Escape")
    expect(page.locator(".pv-jump").is_hidden() and js("SlideDeck.overview.isOpen()"), "Esc takes the typed number back and leaves the overview open")

    # A letter starts the search; the matches stay lit with their title, the rest dim; nothing moves.
    typed("heading")
    expect(query() == "heading" and js("!!document.querySelector('.deck-overview.searching') && !document.querySelector('.overview-search.empty')"),
           "the search shows at the top of the overview as one types")
    expect(hits() == [2, 3] and marked() == "2" and js("document.querySelectorAll('.overview-cell.dim').length") == 14,
           f"'heading' lights the slide with it in its title (marked, ranked first) and the one with it in its words, and dims the rest: {hits()}, {marked()}")
    expect(js("document.querySelector('.overview-cell[data-place=\"2\"] .overview-caption mark').textContent") == "heading"
           and "in its words" in js("document.querySelector('.overview-cell[data-place=\"3\"] .overview-caption').textContent"),
           "the caption marks the matched letters in the title, or says the match is in the slide's words")
    moved = [(i, a, b) for i, (a, b) in enumerate(zip(where, boxes())) if a != b]
    expect(not moved, f"the grid moved while searching: {moved[:4]}")
    expect(on_air() == 1, f"the audience's window moved while searching: {on_air()}")
    for k in range(len("heading") - 1, -1, -1):
        pressed("Backspace", "heading"[:k])
    expect(not js("SlideDeck.overview.searching()") and js("document.querySelectorAll('.overview-cell.dim').length") == 0, "Backspace takes the search back to nothing")
    typed("hdng blts")
    expect(hits() == [2] and marked() == "2", f"letters in order find a title: {hits()}")
    pressed("Escape", "")
    expect(js("SlideDeck.overview.isOpen() && !SlideDeck.overview.searching()"), "Esc clears the search first, leaving the overview open")
    page.keyboard.press("Escape")
    lead().wait_for_function("!SlideDeck.overview.isOpen()")
    expect(on_air() == 1, "Esc closed the overview and the audience did not move")

    # O with nothing typed starts a search, as any letter does (2026-12-01); Esc clears it, then closes.
    page.keyboard.press("o")
    lead().wait_for_function("SlideDeck.overview.isOpen()")
    page.wait_for_selector('[data-tool="overview"].on')
    pressed("o", "o")
    expect(js("SlideDeck.overview.isOpen() && SlideDeck.overview.searching()"), "O in the open overview did not start a search, or closed it")
    pressed("Escape", "")
    expect(js("SlideDeck.overview.isOpen()"), "Esc after a search of O closed the overview instead of clearing")
    page.keyboard.press("Escape")
    lead().wait_for_function("!SlideDeck.overview.isOpen()")

    # The arrows go from match to match in the grid's order.
    page.keyboard.press("o")
    lead().wait_for_function("SlideDeck.overview.isOpen()")
    page.wait_for_selector('[data-tool="overview"].on')
    typed("picture")
    found = hits()
    first = marked()
    page.keyboard.press("ArrowRight")
    lead().wait_for_function(f"document.querySelector('.overview-cell.marked').dataset.place !== {first!r}")
    second = marked()
    page.keyboard.press("ArrowLeft")
    lead().wait_for_function(f"document.querySelector('.overview-cell.marked').dataset.place === {first!r}")
    expect(len(found) >= 3 and int(second) in found and second != first and marked() == first,
           f"→ and ← go from match to match: {found}, {first} → {second} → {marked()}")
    s.shot("overview-search")
    expect(on_air() == 1, "the audience did not move while the arrows moved the mark")
    pressed("Escape", "")

    # A word only in the speaker notes finds its slide, and the caption says where; Enter goes there for everyone.
    typed("stay short")
    expect(hits() == [12] and "in its notes" in js("document.querySelector('.overview-cell.hit .overview-caption').textContent"),
           f"words in the notes find the slide, said in the caption: {hits()}")
    page.keyboard.press("Enter")
    audience.wait_for_function("Reveal.getIndices().h === 12")
    expect(not js("SlideDeck.overview.isOpen()") and page.locator(".pv-count").inner_text().startswith("13 /"), "Enter goes to the marked slide, for the audience too, and closes")

    # Outside the overview a letter is a presenting key, never a search.
    page.keyboard.press("l")
    page.wait_for_timeout(300)
    expect(not js("!!document.querySelector('.deck-overview')") and js("!!(window.SlideMarks && SlideMarks.active())"), "L outside the overview is still the laser")
    page.keyboard.press("Escape")

    # A talk without chapters: the same overview, as one grid, searched the same way.
    page.goto(f"{base}/presenter/?talk=flat#/0")
    page.wait_for_function("document.querySelector('.pv-count') && document.querySelector('.pv-count').textContent.startsWith('1 /')")
    page.keyboard.press("o")
    lead().wait_for_function("SlideDeck.overview.isOpen()")
    page.wait_for_selector('[data-tool="overview"].on')
    expect(js("!!document.querySelector('.deck-overview.flat') && !Reveal.isOverview()"), "a talk without chapters gets the searchable overview as one grid")
    typed("code")
    expect(hits() == [2], f"it is searched the same way: {hits()}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
