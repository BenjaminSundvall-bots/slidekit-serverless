#!/usr/bin/env python3
"""Try the coach marks (core/coach.js) on every page: ? (F1 in the editor) dims the page, outlines
its areas a few at a time with a labelled arrow each, Next and Enter step through them, typing
searches the page's keys, Esc takes away one layer at a time; Help → Keyboard shortcuts opens the
keys alone; "Change keys in Preferences" opens Preferences → Keys; point() outlines one area alone
and a quiet one lets clicks through; ? in the editor types into a selected text box instead; the
Presenter view, Read and the library page have their own; the audience's window and the talk on
one screen never show it; an exported file has it inline. On a throw-away copy of the library.

usage: coach-check.py [--shots DIR]
"""
import os
import subprocess
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


STATE = "() => window.SlideCoach ? SlideCoach.state() : null"
# No two labels overlap, and no label covers another area's outline of the same step.
APART = """(() => {
  const labels = [...document.querySelectorAll('.coach-label')].map((l) => ({ r: l.getBoundingClientRect(), side: l.dataset.side }));
  const rings = [...document.querySelectorAll('.coach-ring')].map((r) => r.getBoundingClientRect());
  const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  const inView = labels.every(({ r }) => r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight);
  const pairs = labels.some((a, i) => labels.some((b, j) => j > i && hit(a.r, b.r)));
  const covers = labels.filter((l) => l.side !== 'inside').some((l) => rings.some((r) => hit(l.r, r)));
  return { inView, pairs, covers, n: labels.length };
})()"""


def export(work, scratch):
    out = os.path.join(scratch, "check.html")
    run = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", "check", "--no-posters", "--force", "--out", out],
                         capture_output=True, text=True, env={**os.environ, "SLIDE_DECK_HOME": work})
    if run.returncode != 0:
        sys.exit("export failed: " + run.stderr[-400:])
    return out


def tour(page, name, prefix):
    """Steps through a page's tour, checking each step's labels; returns the states seen."""
    seen = []
    first = page.evaluate(STATE)
    for k in range(first["steps"]):
        page.wait_for_timeout(80)
        state = page.evaluate(STATE)
        apart = page.evaluate(APART)
        seen.append(state)
        expect(state["view"] == "tour" and state["step"] == k and state["rings"] == len(state["labels"]) >= 1, f"{name}: step {k + 1} outlines its areas, one label each: {state}")
        expect(apart["inView"] and not apart["pairs"] and not apart["covers"], f"{name}: step {k + 1}'s labels are in the window, apart, off the other areas: {apart}")
        fixture.shot(page, f"{prefix}-{k + 1}")
        page.keyboard.press("Enter")
    expect(page.evaluate(STATE) is None and page.locator(".coach").count() == 0, f"{name}: Enter on the last step closes it")
    return seen


def main():
    s = fixture.session(viewport=(1400, 860))
    exported = export(s.work, s.scratch)
    base, page = s.base, s.page

    # --- the editor
    page.goto(f"{base}/editor/?talk=check")
    page.wait_for_selector("html.deck-ready.editing")
    expect(page.evaluate("!window.SlideCoach && !document.querySelector('link[href=\"/core/coach.css\"]')"), "the editor loads the coach before it is asked for")
    page.keyboard.press("F1")
    page.wait_for_selector(".coach-card")
    state = page.evaluate(STATE)
    expect(state["steps"] == 4 and state["pages"][0] == "Editing a slide" and "slide" in " ".join(state["labels"]).lower(), f"F1 opens the editor's first page, Editing a slide: {state}")
    expect(page.locator(".coach-card .coach-count").inner_text() == "1 of 4" and page.locator(".coach-card .coach-dot").count() == 4
           and page.locator(".coach-card .coach-b", has_text="Back").is_disabled(), "the card says 1 of 4 with a dot per page, Back greyed on the first")
    seen = tour(page, "editor", "coach-editor")
    expect(any("slide" in " ".join(s["labels"]).lower() for s in seen), "the editor's tour names the slide")
    # ? with nothing selected opens it too; Next and Back by the card's buttons.
    page.keyboard.press("?")
    page.wait_for_selector(".coach-card")
    page.locator(".coach-card .coach-b.primary").click()
    expect(page.evaluate(STATE)["step"] == 1, "Next goes to the second step")
    page.locator(".coach-card .coach-b", has_text="Back").click()
    expect(page.evaluate(STATE)["step"] == 0, "Back goes to the first step")
    page.mouse.click(5, 300)  # a click on the dim: the next areas
    expect(page.evaluate(STATE)["step"] == 1, "a click on the dimmed page goes on")
    # Typing searches the keys; Esc: the search's text, then the list, then the coach marks.
    page.keyboard.type("bold")
    state = page.evaluate(STATE)
    rows = page.locator(".coach-row").all_inner_texts()
    expect(state["view"] == "keys" and state["query"] == "bold" and any("Bold" in r and "Ctrl+B" in r for r in rows), f"typing searches the keys: {state} {rows[:3]}")
    page.keyboard.press("Escape")
    state = page.evaluate(STATE)
    expect(state["view"] == "keys" and state["query"] == "" and state["rows"] > 30, f"Esc first empties the search, every key listed: {state}")
    page.keyboard.press("Escape")
    expect(page.evaluate(STATE)["view"] == "tour", "the next Esc goes back to the areas")
    page.keyboard.press("Escape")
    expect(page.evaluate(STATE) is None, "the next Esc closes it")
    expect(page.evaluate("SlideEditor.host.selected === null"), "Esc on the coach marks did not reach the slide")
    # Help → Keyboard shortcuts: the keys alone; one Esc closes.
    page.locator(".mb-title", has_text="Help").click()
    page.locator(".mb-item", has_text="Keyboard shortcuts").click()
    state = page.evaluate(STATE)
    expect(state and state["view"] == "keys" and state["rows"] > 30, f"Help → Keyboard shortcuts lists the keys: {state}")
    listed = page.evaluate("[...document.querySelectorAll('dialog[open], [role=dialog], .coach')].map((e) => e.innerText).join(' ')")
    expect(all(word in listed for word in ("In a table", "The next cell, row after row", "F2", "In the slide list")), f"Keyboard shortcuts has the table's keys beside the slide list's: {listed[-600:]!r}")
    s.shot("coach-editor-keys")
    page.keyboard.press("Escape")
    expect(page.evaluate(STATE) is None, "one Esc closes the keys opened from the Help menu")
    items = page.evaluate("SlideMenubar.items().find((m) => m.name === 'Help').items")
    expect(any(i["label"] == "What is where" and not i["soon"] and i["keys"].startswith("F1") for i in items), f"Help → What is where is real, with its keys: {items}")
    # Change keys in Preferences: Preferences opens on Keys.
    page.keyboard.press("F1")
    page.locator(".coach-card .coach-b", has_text="All keys").click()
    page.locator(".coach-link").click()
    page.wait_for_selector(".prefs-pop .prefs-tabs [data-tab='keys'].on")
    expect(page.evaluate(STATE) is None, "Preferences → Keys opens, the coach marks closed")
    page.keyboard.press("Escape")
    # ? with a text box selected types in it (a letter types in the selected box), never the help.
    page.locator(".reveal .slides section.present h1").click()
    page.keyboard.press("?")
    page.wait_for_timeout(150)
    expect(page.evaluate(STATE) is None and page.evaluate("!!SlideEditor.host.editing"), "? with a text box selected types in it")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+z")
    page.keyboard.press("Escape")
    # point(): one area alone; a quiet one lets the page be clicked.
    page.evaluate("SlideCore.coach.point('.mb-bar', 'The menus are here.')")
    page.wait_for_selector(".coach-card")
    state = page.evaluate(STATE)
    expect(state["rings"] == 1 and state["labels"] == ["The menus are here."], f"point() outlines one area with its line: {state}")
    page.locator(".coach-card .coach-b", has_text="Got it").click()
    expect(page.evaluate(STATE) is None, "Got it closes it")
    page.evaluate("SlideCore.coach.point('.mb-bar', 'Quietly.', { dim: false })")
    page.wait_for_selector(".coach-card")
    expect(page.evaluate("document.elementFromPoint(700, 400).closest('.coach') === null"), "a quiet hint lets the page under it be clicked")
    page.keyboard.press("Escape")
    expect(page.evaluate(STATE) is None, "Esc closes a quiet hint")

    # --- the Presenter view
    page.goto(f"{base}/presentations/check/?present")
    page.wait_for_selector(".pv-stage")
    page.wait_for_timeout(600)
    if page.locator(".pv-say button", has_text="without").count():
        page.locator(".pv-say button", has_text="without").click()
    page.locator(".present-view").focus()
    page.keyboard.press("?")
    page.wait_for_selector(".coach-card")
    state = page.evaluate(STATE)
    expect(state["steps"] == 3 and "audience" in " ".join(state["labels"]).lower(), f"? opens the Presenter view's areas: {state}")
    tour(page, "Presenter view", "coach-present")
    page.locator(".pv-tool[title^='What is where']").click()
    page.keyboard.type("black")
    rows = page.locator(".coach-row").all_inner_texts()
    expect(any("Black screen" in r for r in rows), f"the Presenter view's keys are searched: {rows}")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    expect(page.evaluate(STATE) is None, "Esc, Esc, Esc closes it in the Presenter view")

    # --- the audience's window and the talk on one screen: never
    for mode in ("audience", "single"):
        page.goto(f"{base}/presentations/check/?{mode}#/0")
        page.wait_for_selector("html.deck-ready")
        page.keyboard.press("?")
        page.keyboard.press("F1")
        page.wait_for_timeout(300)
        expect(page.locator(".coach").count() == 0 and page.evaluate("!window.SlideCoach"), f"?{mode} shows no coach marks")

    # --- Read
    page.goto(f"{base}/presentations/check/?read")
    page.wait_for_selector(".st-search")
    page.wait_for_timeout(400)
    page.keyboard.press("?")
    page.wait_for_selector(".coach-card")
    state = page.evaluate(STATE)
    expect(state["steps"] == 3 and "contents" in " ".join(state["labels"]).lower(), f"? opens Read's areas: {state}")
    tour(page, "Read", "coach-read")

    # --- the library page
    page.goto(f"{base}/")
    page.wait_for_selector("#talks .talk-card, #talks table")  # Grid by default, List remembered
    page.keyboard.press("?")
    page.wait_for_selector(".coach-card")
    state = page.evaluate(STATE)
    expect(state["steps"] == 3, f"? opens the library page's areas: {state}")
    tour(page, "library", "coach-library")
    page.locator("#search").focus()
    page.keyboard.type("?")
    expect(page.evaluate(STATE) is None and page.input_value("#search") == "?", "? typed in the library's search is typed")
    page.locator("#search").fill("")
    page.click("header .ui-help")
    page.wait_for_selector(".coach-card")
    expect((page.evaluate(STATE) or {}).get("steps") == 3, "the ? button in the library page's bar opens the same help (review question 30)")
    page.keyboard.press("Escape")

    # --- a phone: the labels stay in the window
    phone = s.new_page(viewport=(390, 844), has_touch=True)
    phone.goto(f"{base}/presentations/check/?read")
    phone.wait_for_selector(".st-search", state="attached")
    phone.wait_for_timeout(400)
    phone.evaluate("SlideCore.coach.open('read')")
    phone.wait_for_selector(".coach-card")
    apart = phone.evaluate(APART)
    expect(apart["inView"] and not apart["pairs"], f"on a phone the labels are in the window and apart: {apart}")
    fixture.shot(phone, "coach-read-phone")
    phone.close()

    # --- an exported file, from disk
    page.goto("file://" + exported + "#/1")
    page.wait_for_selector("html.deck-ready .st-search")
    page.wait_for_timeout(300)
    page.keyboard.press("?")
    page.wait_for_selector(".coach-card")
    state = page.evaluate(STATE)
    expect(state and state["steps"] >= 2 and page.locator(".coach-link").count() == 0,
           f"the exported file has the coach marks inline, without Preferences: {state}")
    expect(page.evaluate("getComputedStyle(document.querySelector('.coach-card')).position") == "absolute", "the exported file has the coach's styles")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
