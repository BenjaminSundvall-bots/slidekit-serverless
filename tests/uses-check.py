#!/usr/bin/env python3
"""Try "Used in N" (Better than PowerPoint idea 1, editor/uses.js, app/backend/uses.py): the model lists
every place that shows a slide (number, section, hidden) and its likely copies; in the editor a
click on the bar's count opens the panel, ↑ ↓ move, Esc closes and gives the focus back; a place
in another presentation opens that editor at that very place (a slide shown twice there: the
second place); "Show this slide there instead" makes the presentation showing a copy show the
slide itself, as one commit. On a throw-away copy of the library.

usage: uses-check.py [--shots DIR]
"""
import json
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
import uses  # noqa: E402

from fixture import expect  # noqa: E402  (one copy for every check)


HERE = "() => [...document.querySelectorAll('.reveal .slides > section[data-file]')].indexOf(document.querySelector('.reveal .slides > section.present'))"


def setup(work):
    global plain, quote, old, text
    plain, quote = deck.key_of("examples/plain"), deck.key_of("examples/quote")
    # A copy of the quote with one word changed, shown by a third presentation: the stale copy.
    with open(deck.slide_path(quote), encoding="utf-8") as f:
        text = f.read()
    old, _ = deck.copy_slide(quote, "examples")  # (in the folder of its own id, saying data-copy-of: uses.copies)
    with open(deck.slide_path(old), encoding="utf-8") as f:
        copied = f.read()
    with open(deck.slide_path(old), "w", encoding="utf-8") as f:
        f.write(copied.replace("</blockquote>", " Old.</blockquote>", 1) if "</blockquote>" in copied else copied)
    deck.save("second", {"title": "Second talk", "outline": [{"slide": "examples/plain"}, {"section": "Again", "items": [{"slide": "examples/quote"}, {"slide": "examples/plain", "hidden": True}]}]})
    deck.save("third", {"title": "Third talk", "outline": [{"slide": "examples/title"}, {"slide": old}]})


def main():
    s = fixture.session(setup=setup, viewport=(1400, 860), timeout=8000)
    work, base, page = s.work, s.base, s.page
    context = page.context

    # The model.
    found = {t["talk"]: t for t in uses.places(plain)}
    expect(sorted(found) == ["check", "second"], f"plain's presentations: {sorted(found)}")
    second = found.get("second", {"places": []})["places"]
    expect([(p["n"], p["section"], p["hidden"]) for p in second] == [(1, "", False), (3, "Again", True)], f"plain's places in second: {second}")
    expect(second[-1]["shown"] == 0 if second else False, "a hidden place has a shown number")
    copies = uses.copies(quote)
    expect([c["folder"] for c in copies] == [deck.folder_of(old)], f"quote's copies: {[c['folder'] for c in copies]}")
    # A copy edited further (words under 0.75 alike) is still one while it says so (data-copy-of); without it, it is not.
    import os  # noqa: PLC0415
    import shutil  # noqa: PLC0415
    edited = deck.copy_slide(quote, "examples")[0]
    words = deck.read_slide(edited)
    # (As many other characters as it had: its words 2/3 alike.)
    halved = words.replace("</blockquote>", " " + "q" * len(deck.plain(words)) + "</blockquote>", 1)
    with open(deck.slide_path(edited), "w", encoding="utf-8") as f:
        f.write(halved)
    deck._LIBRARY.update(stamp=None, at=0.0)
    expect(deck.folder_of(edited) in [c["folder"] for c in uses.copies(quote)], f"an edited copy that says so is not found: {[c['folder'] for c in uses.copies(quote)]}")
    with open(deck.slide_path(edited), "w", encoding="utf-8") as f:
        f.write(deck.COPY_OF.sub("", halved, 1))
    deck._LIBRARY.update(stamp=None, at=0.0)
    expect(deck.folder_of(edited) not in [c["folder"] for c in uses.copies(quote)], "a slide 0.4 alike that says nothing is called a copy")
    shutil.rmtree(os.path.dirname(deck.slide_path(edited)))
    deck._INDEX["at"] = 0.0
    deck._LIBRARY.update(stamp=None, at=0.0)
    expect(copies and copies[0]["uses"] and copies[0]["uses"][0]["talk"] == "third", f"the copy's uses: {copies}")
    expect(uses.copies(plain) == [], "plain has copies")
    expect(text, "the quote slide is empty")

    page.goto(f"{base}/editor/?talk=check&slide={plain}")
    page.wait_for_selector(".ws-slide-used")
    page.wait_for_timeout(600)
    button = page.locator(".ws-slide-used")
    expect("2" in button.inner_text(), f"the count says {button.inner_text()!r}")
    button.click()
    page.wait_for_selector(".us-pop")
    rows = page.locator(".us-pop .us-row")
    expect(rows.count() == 3, f"{rows.count()} places listed, not 3")
    labels = [rows.nth(i).inner_text() for i in range(rows.count())]
    expect(any("Again" in t and "hidden" in t for t in labels), f"the hidden place in a section is not said: {labels}")
    expect(page.evaluate("() => document.activeElement.classList.contains('here')"), "the focus is not on the place on screen")
    page.keyboard.press("ArrowDown")
    expect(page.evaluate("() => document.activeElement.classList.contains('us-row') && !document.activeElement.classList.contains('here')"), "↓ did not move to the next place")
    s.shot("uses-panel")
    page.keyboard.press("Escape")
    expect(page.locator(".us-pop").count() == 0, "Esc did not close the panel")
    expect(page.evaluate("() => document.activeElement.classList.contains('ws-slide-used')"), "the focus did not go back to the count")
    expect(page.evaluate("() => SlideEditor.state().on"), "Esc on the panel left the editor")
    # The menu bar's Slide → Where is this slide used… opens the same panel (it once named the slide wrongly).
    page.click('.mb-title[data-menu="Slide"]')
    page.click('.mb-item[data-label="Where is this slide used…"]')
    page.wait_for_selector(".us-pop .us-row")
    expect(page.locator(".us-pop .us-row").count() == 3 and page.locator(".toast.error").count() == 0, "Slide → Where is this slide used… did not list the slide's places")
    page.keyboard.press("Escape")

    # The second presentation's hidden place opens there, at place 3, not at place 1.
    button.click()
    page.wait_for_selector(".us-pop")
    with context.expect_page() as opened:
        page.locator(".us-pop .us-row", has_text="hidden").click()
    other = opened.value
    other.wait_for_selector("section[data-file]")
    other.wait_for_timeout(800)
    expect("talk=second" in other.url or "second" in other.evaluate("() => SlideDeck.deck.name"), f"opened {other.url}")
    expect(other.evaluate(HERE) == 2, f"the second presentation opened at place {other.evaluate(HERE) + 1}, not 3")
    other.close()
    page.keyboard.press("Escape")

    # The quote: its copy is listed, and "Show this slide there instead" fixes the third talk.
    page.goto(f"{base}/editor/?talk=check&slide={quote}")
    page.wait_for_selector(".ws-slide-used")
    page.wait_for_timeout(600)
    page.locator(".ws-slide-used").click()
    page.wait_for_selector(".us-pop .us-copy")
    expect(deck.slug_of(old) in page.locator(".us-pop .us-copy").inner_text(), "the copy is not named")
    s.shot("uses-copies")
    _, before = deck.git(work, "rev-list", "--count", "HEAD")
    page.locator(".us-instead").click()
    page.get_by_role("button", name="Show this slide there", exact=True).click()
    page.wait_for_selector(".us-pop")
    page.wait_for_timeout(600)
    third = json.load(open(deck.presentation_path("third"), encoding="utf-8"))
    names = [i.get("slide") for i in third["outline"]]
    expect(deck.id_of(quote) in names and deck.id_of(old) not in names, f"third names {names}")
    _, after = deck.git(work, "rev-list", "--count", "HEAD")
    expect(int(after) == int(before) + 1, f"commits {before.strip()} → {after.strip()}, not one more")
    _, status = deck.git(work, "status", "--porcelain", "presentations")
    expect(not status.strip(), f"left uncommitted: {status}")
    expect(page.locator(".us-pop .us-row").count() == 3, "the panel does not list the third talk after the change")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
