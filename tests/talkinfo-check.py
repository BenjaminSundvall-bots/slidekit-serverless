#!/usr/bin/env python3
"""Try renaming a presentation in the editor's bar, and the current slide's info beside it.

A fixture library is made in a temporary git repository (fixture.py). Checked: a click on the
name edits the title; Esc leaves it as it was; Enter and leaving the box save it as one commit,
and a second rename is a commit of its own; the folder keeps its name. "Rename the folder too…"
says what points at the file, then renames it through git (its history follows) and opens the
editor on the new name. The bar shows the slide on screen: its heading, its path, and how many
presentations use it, which follows the slide and lists them. Run by `./slide check --browser`.

usage: talkinfo-check.py [--shots DIR]
"""
import json
import os
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402

from fixture import expect  # noqa: E402  (one copy for every check)


def setup(work):
    deck.add_reference("fights", "examples/maths/slide.html")  # a slide two talks show
    with open(os.path.join(work, "README.md"), "w") as f:
        f.write("Open presentations/check/presentation.json to see one slide of each kind.\n")
    fixture.own_library(work)  # a library of its own: quick saves are merged there
    deck.media_sync()  # (as a library made by ./slide library init has it from the start)


def main():
    s = fixture.session(setup=setup, viewport=(1920, 900),  # (the bar is full: below about 1500 px the slide info has no room)
                        url="/editor/?talk=check&slide=examples/maths/slide.html", ready="html.deck-ready.editing")
    work, page = s.work, s.page
    git = lambda *a: fixture.git(work, *a)  # noqa: E731
    commits = lambda: int(git("rev-list", "--count", "HEAD"))  # noqa: E731
    title_in_file = lambda name: json.load(open(os.path.join(work, "presentations", name, "presentation.json"))).get("title")  # noqa: E731
    files = deck.slide_files("check")
    page.wait_for_selector(".ws-slide-info .ws-slide-used")

    # --- the slide on screen, in the bar
    info = lambda: (page.locator(".ws-slide-path").inner_text(), page.locator(".ws-slide-used").inner_text().strip(), page.locator(".ws-slide-used").get_attribute("title"))  # noqa: E731
    path, used, said = info()
    expect(path == "slides/examples/maths/slide.html" and used == "2" and said.startswith("Used in 2 presentations: this one,"),
           f"the bar shows the slide's path and, as a number, how many presentations use it, saying which on hover: {info()}")
    page.click(".ws-slide-used")
    # (The panel of editor/uses.js since 2026-12-02; uses-check owns the rest of it.)
    page.wait_for_selector(".us-pop .us-row")
    listed = page.eval_on_selector_all(".us-pop .us-row", "(all) => all.map((b) => b.textContent)")
    expect(len(listed) == 2 and "Bitforce" in page.locator(".us-pop").inner_text(), f"its use lists both presentations: {listed}")
    page.keyboard.press("Escape")
    page.evaluate(f"SlideDeck.go({files.index('examples/two-col/slide.html')})")
    page.wait_for_function("document.querySelector('.ws-slide-path').textContent === 'slides/examples/two-col/slide.html'")
    expect(info()[1] == "1" and info()[2].startswith("Used only in this presentation"), f"it follows the slide on screen: {info()}")
    fixture.shot(page, "slide-info", clip={"x": 0, "y": 0, "width": 1920, "height": 120})

    # --- rename in place: Esc cancels, Enter saves, a second rename is one more commit (history-check owns the commits' wording)
    before, ahead = title_in_file("check"), commits()
    page.click(".ws-talk")
    page.fill(".ws-talk-input", "Not this one")
    page.keyboard.press("Escape")
    expect(title_in_file("check") == before and commits() == ahead and page.locator(".ws-talk").inner_text() == (before or "check"), "Esc leaves the title as it was")
    page.click(".ws-talk")
    page.fill(".ws-talk-input", "One of each kind")
    page.keyboard.press("Enter")
    page.wait_for_function("(document.querySelector('.ws-talk') || {}).textContent === 'One of each kind'")
    page.wait_for_timeout(300)
    expect(title_in_file("check") == "One of each kind" and commits() == ahead + 1 and os.path.isfile(os.path.join(work, "presentations", "check", "presentation.json")),
           "Enter saves the title as one commit; the file keeps its name")
    page.click(".ws-talk")
    page.fill(".ws-talk-input", "One slide of each kind")
    page.evaluate("document.querySelector('.ws-talk-input').blur()")  # leaving the box saves too
    page.wait_for_function("(document.querySelector('.ws-talk') || {}).textContent === 'One slide of each kind'")
    page.wait_for_timeout(300)
    expect(title_in_file("check") == "One slide of each kind" and commits() == ahead + 2, f"leaving the box saves, as one more commit: {commits() - ahead} commits")

    # --- rename the file too: what points at it is said, then git renames it
    natives = []
    page.on("dialog", lambda d: natives.append(d.message) or d.dismiss())
    page.click(".ws-talk")
    page.click(".ws-rename-file")
    page.wait_for_selector("dialog.core-ask[open] input[name=to]")
    page.locator("dialog.core-ask input[name=to]").fill("each kind")
    page.keyboard.press("Enter")
    expect(page.locator("dialog.core-ask .core-ask-error").is_visible(), "a file name with a space was not refused in the page")
    page.locator("dialog.core-ask input[name=to]").fill("each-kind")
    page.keyboard.press("Enter")
    page.wait_for_selector(".edit-dialog")
    expect(not natives, f"renaming the file showed the browser's own boxes: {natives}")
    said = page.locator(".edit-dialog").inner_text()
    expect("README.md names it in its text" in said and "presentations/each-kind/" in said and "each-kind.json" not in said, f"the question says what points at the folder, and calls it no .json file: {said!r}")
    page.locator(".edit-dialog button", has_text="Rename the folder").click()
    page.wait_for_url("**/editor/?talk=each-kind*")
    page.wait_for_selector("html.deck-ready.editing")
    follows = git("log", "--follow", "--format=%s", "--", "presentations/each-kind/presentation.json").strip().splitlines()
    expect(os.path.isfile(os.path.join(work, "presentations", "each-kind", "presentation.json")) and not os.path.exists(os.path.join(work, "presentations", "check", "presentation.json"))
           and len(follows) >= 3 and follows[0] == f"auto pres/{deck.presentation_id('each-kind')}: rename" and "was check" in git("log", "-1", "--format=%B")
           and not git("status", "--porcelain", "--", "presentations").strip(),
           f"the file is renamed through git, its history follows: {follows[:3]}; left over: {git('status', '--porcelain')!r}")
    expect(page.locator(".ws-talk").inner_text() == "One slide of each kind", "the editor opens on the new name, with its title")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
