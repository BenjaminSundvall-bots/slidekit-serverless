#!/usr/bin/env python3
"""Find next and Replace one in the editor's Find and replace (review item 16): Enter goes to the next
match from the slide on show (Shift+Enter the one before), marks it on its slide or says it is in the
speaker notes, and wraps round; Replace changes only that match (one file, one Ctrl+Z) and goes on to
the next. On a throw-away copy of the library.

usage: find-check.py
"""
import os
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


SLIDES = {
    "one": '<section id="{id}">\n  <div class="el el-text"><h2>Fruit</h2></div>\n  <div class="el el-text"><p>An apple and another apple.</p></div>\n</section>\n',
    "two": '<section id="{id}">\n  <div class="el el-text"><h2>Pears</h2></div>\n  <div class="el el-text"><p>No fruit of that kind here.</p></div>\n'
           '  <aside class="notes">\n    <p>Say apple here.</p>\n  </aside>\n</section>\n',
    "three": '<section id="{id}">\n  <div class="el el-text"><h2>More</h2></div>\n  <div class="el el-text"><p>One apple at the end.</p></div>\n</section>\n',
}


def main():
    s = fixture.session(slides={"finds/" + name: text for name, text in SLIDES.items()},
                        talks={"finds": {"title": "Finds", "theme": {"name": "generic"}, "outline": [{"slide": "finds/" + n} for n in SLIDES]}},
                        viewport=(1400, 900), timeout=8000, url="/editor/?talk=finds", ready="html.deck-ready.editing", settle=600)
    read = lambda n: fixture.read(os.path.join(s.work, "slides", "finds", n, "slide.html"))  # noqa: E731
    page = s.page
    page.evaluate("SlideFind.open(true)")
    page.wait_for_selector(".ws-find")
    page.fill(".ws-find input[placeholder='Find']", "apple")
    page.wait_for_timeout(300)
    where = lambda: page.inner_text(".ws-find .ws-where")  # noqa: E731
    here = lambda: page.evaluate("SlideDeck.here()")  # noqa: E731
    marked = lambda: page.evaluate("(() => { const h = CSS.highlights.get('ws-find'); if (!h) return ''; const r = [...h][0]; return r ? r.toString() : ''; })()")  # noqa: E731
    expect("4 matches" in where(), f"the count before Find next: {where()!r}")
    page.focus(".ws-find input[placeholder='Find']")
    page.keyboard.press("Enter")
    page.wait_for_timeout(250)
    expect("Match 1 of 4" in where() and here() == 0 and marked().lower() == "apple", f"Enter: the first match, marked on slide 1: {where()!r}, slide {here()}, {marked()!r}")
    page.keyboard.press("Enter")
    page.keyboard.press("Enter")
    page.wait_for_timeout(250)
    expect("Match 3 of 4" in where() and "speaker notes" in where() and here() == 1 and marked() == "", f"the third: in slide 2's speaker notes, nothing marked: {where()!r}, slide {here()}, {marked()!r}")
    page.keyboard.press("Enter")
    page.keyboard.press("Enter")
    page.wait_for_timeout(250)
    expect("Match 1 of 4" in where() and here() == 0, f"Find next wraps round to the first: {where()!r}")
    page.keyboard.press("Shift+Enter")
    page.wait_for_timeout(250)
    expect("Match 4 of 4" in where() and here() == 2, f"Shift+Enter goes back to the last: {where()!r}, slide {here()}")
    # Back to the second match (slide 1's second apple) and Replace: only it changes, then the next match.
    page.keyboard.press("Enter")
    page.keyboard.press("Enter")
    page.wait_for_timeout(250)
    expect("Match 2 of 4" in where(), f"on the second match: {where()!r}")
    page.fill(".ws-find input[placeholder='Replace with']", "pear")
    before = [read(n) for n in SLIDES]
    page.click(".ws-find button.ws-replace-one")
    page.wait_for_timeout(2500)
    page.wait_for_timeout(300)
    after = [read(n) for n in SLIDES]
    expect("An apple and another pear." in after[0] and after[1:] == before[1:], f"Replace changed more or less than that one match: {after[0]!r}")
    expect("Match 2 of 3" in where() and "speaker notes" in where(), f"after Replace, the next match (the notes'): {where()!r}")
    # One Ctrl+Z takes that one replacement back.
    page.click(".ws-find .ws-find-close")
    page.evaluate("SlideWorkspace.undo ? SlideWorkspace.undo() : SlideOutline.undo()")
    page.wait_for_timeout(800)
    expect(read("one") == before[0], f"Ctrl+Z did not take the replacement back: {read('one')!r}")
    expect(page.evaluate("!CSS.highlights.get('ws-find')"), "the mark stayed after the dialog closed")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
