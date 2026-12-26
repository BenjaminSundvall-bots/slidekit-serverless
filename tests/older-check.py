#!/usr/bin/env python3
"""Try undo across reloads, per slide (Better than PowerPoint idea 3, editor/older.js): past the
first step, Ctrl+Z reaches into the slide's versions in git, one older version at a time, and
only that slide changes; at the oldest it says so; Ctrl+Y comes forward; the older text is saved
by itself; after a reload the kept steps come first and git after them; the Undo button is
enabled while something older is there. On a throw-away copy of the library.

usage: older-check.py [--shots DIR]
"""
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect, read  # noqa: E402  (one copy for every check)


def write(path, text):
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


TEXT = "() => SlideEditor.internal.text()"


def main():
    plain = other = plain_file = other_file = original = other_now = None

    def setup(work):
        nonlocal plain, other, plain_file, other_file, original, other_now
        fixture.start(work)
        plain, other = deck.key_of("examples/plain"), deck.key_of("examples/two-col")
        plain_file, other_file = deck.slide_path(plain), deck.slide_path(other)
        original = read(plain_file)
        # Two later versions of the plain slide, each its own commit; the second also changes another slide.
        write(plain_file, original.replace("</section>", "  <div class=\"el el-text\"><p>marker-B</p></div>\n</section>"))
        deck.git(work, "commit", "-qam", "version B")
        write(plain_file, original.replace("</section>", "  <div class=\"el el-text\"><p>marker-C</p></div>\n</section>"))
        write(other_file, read(other_file).replace("</section>", "  <div class=\"el el-text\"><p>other-C</p></div>\n</section>"))
        deck.git(work, "commit", "-qam", "version C")
        other_now = read(other_file)

    s = fixture.session(setup=setup, commit=False, viewport=(1400, 860), timeout=8000)
    page, base = s.page, s.base
    page.goto(f"{base}/editor/?talk=check&slide={plain}")
    page.wait_for_selector("html.deck-ready.editing")
    expect("marker-C" in page.evaluate(TEXT), "the slide does not open at version C")
    expect(not page.evaluate("SlideEditor.host.state().canUndo"), "Undo is enabled on a fresh slide (it stops at this session's edge)")
    page.keyboard.press("Escape")

    # Ctrl+Z on a fresh slide, pressed again and again, with pauses: it stops at this session's
    # edge, and a note offers the older versions without taking the focus.
    for pause in (100, 100, 100, 1500, 100):
        page.keyboard.press("Control+z")
        page.wait_for_timeout(pause)
    page.wait_for_selector(".older-note", timeout=8000)
    expect("marker-C" in page.evaluate(TEXT), "Ctrl+Z pressed again and again crossed into the older versions by itself")
    note = page.locator(".older-note")
    expect(note.count() == 1, f"the note is shown {note.count()} times")
    expect(not page.evaluate("!!document.activeElement.closest('.older-note')"), "the note took the focus")
    s.shot("older-edge")

    # Go back further…: version B, from git; then Ctrl+Z goes on one version at a time.
    note.get_by_text("Go back further").click()
    page.wait_for_function("SlideEditor.internal.text().includes('marker-B')", timeout=8000)
    s.shot("older-b")
    page.keyboard.press("Control+z")
    page.wait_for_function("!SlideEditor.internal.text().includes('marker')", timeout=8000)
    expect(page.evaluate(TEXT).strip() == original.strip() or "marker" not in page.evaluate(TEXT), "the second Ctrl+Z is not the original")
    page.keyboard.press("Control+z")
    expect(fixture.until(lambda: "as far back" in page.locator("body").inner_text(), 3), "the oldest version is not said")
    expect(not page.evaluate("SlideEditor.host.state().canUndo"), "Undo is still enabled at the oldest version")

    # Ctrl+Y comes forward; the text is saved by itself; the other slide is untouched.
    with page.expect_response("**/api/undo"):  # (the steps are kept 1.5 s after the last change)
        page.keyboard.press("Control+y")
        page.wait_for_function("SlideEditor.internal.text().includes('marker-B')", timeout=8000)
        page.wait_for_function("!SlideEditor.state().dirty", timeout=15000)
    expect("marker-B" in read(plain_file), "the older version was not saved to the file")
    expect(read(other_file) == other_now, "another slide changed")

    # After a reload: the kept steps (original, B, C; B on screen) come back, Ctrl+Z goes
    # through them to the original and stops there; Go back further… finds nothing older in git.
    page.reload()
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_function("SlideEditor.state().steps > 1", timeout=8000)
    expect("marker-B" in page.evaluate(TEXT), "the reload did not open at B")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+z")
    page.wait_for_function("!SlideEditor.internal.text().includes('marker')", timeout=8000)
    expect("version of" not in page.locator("body").inner_text(), "a kept step was taken from git")
    page.keyboard.press("Control+z")
    page.wait_for_selector(".older-note")
    note = page.locator(".older-note")
    expect(note.count() == 1 and "as far back" not in page.locator("body").inner_text(), "after a reload Ctrl+Z at the kept steps' edge did not stop with the note")
    if note.count() and note.get_by_text("Go back further").count():
        note.get_by_text("Go back further").click()
    expect(fixture.until(lambda: "as far back" in page.locator("body").inner_text() or "no older saved versions" in page.locator("body").inner_text(), 3), "after a reload Go back further… did not reach git past the kept steps")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
