#!/usr/bin/env python3
"""Try selecting on the library page as in a file manager (Benjamin, 2026-12-03): a click selects a
presentation's card or row or a slide's row, a second click or Enter opens it; Ctrl adds one, Shift a
range, Ctrl+A all, Esc none, the arrow keys move it; the bar at the bottom counts them and acts on
them all (Archive as one commit, Delete for slides). On a throw-away copy of the library.

usage: selection-check.py [--shots DIR]
"""
import os
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402

from fixture import expect  # noqa: E402  (one copy for every check)

PICKED ="() => [...document.querySelectorAll('.pickable.selected')].map((e) => e.dataset.key)"
BAR = "() => { const b = document.getElementById('picked'); return b && !b.hidden ? b.querySelector('.picked-count').textContent : ''; }"


def main():
    s = fixture.session(viewport=(1400, 900), timeout=8000, url="/", ready=".talk-grid .talk-card")
    work, base, page = s.work, s.base + "/", s.page
    post = lambda path, body: s.post(path, body, raw=True)  # noqa: E731  (an error status raises)

    def git(*arguments):
        return deck.git(work, *arguments)[1].strip()

    # What is left over in the working tree, but for the slides' own pictures: a real library ignores
    # them (deck.THUMBS_IGNORED); the fixture has no .gitignore, and the page may draw some meanwhile.
    def left_over():
        return git("status", "--porcelain", "--", ".", ":(exclude)" + deck.THUMBS_IGNORED)

    cards = page.evaluate("() => [...document.querySelectorAll('.talk-card')].map((c) => c.dataset.name)")
    first, second = cards[0], cards[1]
    card = lambda name: page.locator(f'.talk-card[data-name="{name}"]')  # noqa: E731

    # A click selects (the page stays), the bar counts it; Ctrl adds one, Esc clears.
    card(first).locator(".card-meta").click()
    expect(page.evaluate(PICKED) == [first] and "/editor/" not in page.url and page.evaluate(BAR) == "1 presentation selected",
           f"a click did not select alone: {page.evaluate(PICKED)}, bar {page.evaluate(BAR)!r}, {page.url}")
    card(second).locator(".card-title").click(modifiers=["Control"])
    expect(sorted(page.evaluate(PICKED)) == sorted([first, second]) and page.evaluate(BAR) == "2 presentations selected",
           f"Ctrl+click on the title did not add it: {page.evaluate(PICKED)}")
    bar = page.locator("#picked button").all_inner_texts()
    expect(bar == ["Archive", "Delete…", "✕"], f"the bar for two presentations: {bar}")
    s.shot("selected")
    page.keyboard.press("Escape")
    expect(page.evaluate(PICKED) == [] and page.evaluate(BAR) == "", "Esc did not clear the selection")
    # Shift selects a range; Ctrl+A all; a plain click on one of several selects that one alone.
    card(first).locator(".cover").click()
    card(second).locator(".cover").click(modifiers=["Shift"])
    expect(len(page.evaluate(PICKED)) == 2 and page.evaluate("() => getSelection().toString()") == "", f"Shift+click: {page.evaluate(PICKED)}")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+a")
    expect(sorted(page.evaluate(PICKED)) == sorted(cards), f"Ctrl+A selected {page.evaluate(PICKED)}")
    card(first).locator(".card-meta").click()
    expect(page.evaluate(PICKED) == [first], f"a click among several did not select it alone: {page.evaluate(PICKED)}")
    # The arrow keys move the selection; Shift+arrow extends it.
    page.keyboard.press("ArrowRight")
    expect(page.evaluate(PICKED) == [second], f"→ selected {page.evaluate(PICKED)}")
    page.keyboard.press("Shift+ArrowLeft")
    expect(len(page.evaluate(PICKED)) == 2, f"Shift+← selected {page.evaluate(PICKED)}")
    # Archive from the bar: both, as one commit; then Unarchive.
    commits = int(git("rev-list", "--count", "HEAD"))
    page.locator("#picked button", has_text="Archive").click()
    page.wait_for_timeout(600)
    deck._PRES["at"] = 0.0
    archived = [n for n in cards if deck.load(n).get("archived")]
    expect(sorted(archived) == sorted([first, second]) and int(git("rev-list", "--count", "HEAD")) == commits + 1,
           f"Archive from the bar: {archived}, {int(git('rev-list', '--count', 'HEAD')) - commits} commit(s)")
    post("/api/archive", {"decks": archived, "archived": False})
    page.reload()
    page.wait_for_selector(".talk-card")
    # A second click opens; so does Enter.
    card(first).locator(".card-meta").click()
    card(first).locator(".card-meta").click()
    page.wait_for_url("**/editor/**")
    page.goto(base)
    page.wait_for_selector(".talk-card")
    card(second).locator(".cover").click()
    page.keyboard.press("Enter")
    page.wait_for_url("**/editor/**")
    # The list view's rows select alike.
    page.goto(base)
    page.wait_for_selector(".talk-card")
    page.locator('.view-switch [data-view="list"]').click()
    page.wait_for_selector("tr.talk")
    page.locator(f'tr.talk[data-name="{first}"] td').nth(2).click()
    expect(page.evaluate(PICKED) == [first] and "/editor/" not in page.url, f"a click on a row: {page.evaluate(PICKED)}")
    bar = page.locator("#picked button").all_inner_texts()
    expect(bar == ["Open", "Present", "Export…", "Archive", "Delete…", "✕"], f"the bar for one presentation: {bar}")
    # One line at 1280 px wide; Export… the one Export dialog (PowerPoint and Beamer are formats in it), Esc closing it alone.
    page.set_viewport_size({"width": 1280, "height": 800})
    tops = page.evaluate("() => [...document.querySelectorAll('#picked > *')].map((e) => Math.round(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2))")
    expect(max(tops) - min(tops) <= 2, f"the bar is not one line at 1280 px: the middles of its parts at {tops}")
    page.locator("#picked button", has_text="Export…").click()
    page.wait_for_selector(".ex-dialog")
    formats = page.locator(".ex-dialog select option").evaluate_all("(os) => os.map((o) => o.value)")
    expect(formats == ["html", "pdf", "slides", "pptx", "beamer"], f"Export…: the formats {formats}")
    page.keyboard.press("Escape")
    expect(page.locator(".ex-dialog").count() == 0 and page.evaluate(PICKED) == [first], "Esc did not close the Export dialog alone")
    page.locator(f'tr.talk[data-name="{first}"] .title a').click()
    page.wait_for_url("**/editor/**")
    page.goto(base)
    page.wait_for_selector("tr.talk")
    page.locator('.view-switch [data-view="grid"]').click()
    # A view chosen and the page opened again at once opens as chosen: the choice is written as the page closes, and
    # that write may reach the server after the new page has read the preferences.
    opened = []
    for view, shown in (("list", "tr.talk"), ("grid", ".talk-card"), ("list", "tr.talk"), ("grid", ".talk-card")):
        page.locator(f'.view-switch [data-view="{view}"]').click()
        page.reload()
        page.wait_for_selector(".view-switch")
        page.wait_for_selector("tr.talk, .talk-card")
        opened.append(page.locator(shown).count() > 0)
    expect(all(opened), f"a view chosen and the page reloaded at once opens in that view (list, grid, list, grid): {opened}")

    # Slides: Ctrl+click two rows, the bar, Delete asks first and Esc keeps them.
    page.locator("#tab-slides").click()
    page.wait_for_selector("tr.lib")
    rows = page.evaluate("() => [...document.querySelectorAll('tr.lib')].map((r) => r.dataset.slide)")
    page.locator(f'tr.lib[data-slide="{rows[0]}"] .lib-pic').click()
    page.locator(f'tr.lib[data-slide="{rows[1]}"] .title').click(modifiers=["Control"])
    expect(page.evaluate(BAR) == "2 slides selected" and "/editor/" not in page.url, f"two slides: {page.evaluate(BAR)!r}")
    page.keyboard.press("Delete")
    page.wait_for_selector("dialog[open]")
    expect("Delete 2 slides?" in page.locator("dialog[open] h2").inner_text(), "Delete did not ask about the two slides")
    page.keyboard.press("Escape")
    expect(page.locator("dialog[open]").count() == 0 and len(page.evaluate(PICKED)) == 2, "Esc on the question lost the selection")
    page.keyboard.press("Escape")
    expect(page.evaluate(PICKED) == [], "Esc after the question did not clear the selection")
    # Each tab keeps its own: the presentations' bar is gone on Slides.
    page.locator("#tab-talks").click()
    expect(page.evaluate(BAR) == "", "the Slides tab's selection shows on Presentations")

    # Delete (item 2): a presentation that shows a slide of its own and slides of another. The dialog ticks
    # only its own slide and names the other presentation; Delete is one commit; Bring back is another.
    fights_title = deck.load("fights").get("title")
    post("/api/new", {"name": "scratch", "from": "fights", "title": "Scratch"})
    lonely = post("/api/new-slide", {"slide": "spare/lonely", "title": "Lonely"})["file"]
    post("/api/add-reference", {"deck": "scratch", "slides": [lonely]})
    page.goto(base)
    try:
        page.wait_for_selector('.talk-card[data-name="scratch"]')
    except Exception:
        print("  selection: no Grid card for the new presentation:", page.evaluate("""() => ({
          view: SlideCore.chosen('library.view'), on: [...document.querySelectorAll('.view-switch .on, .view-switch [aria-pressed="true"]')].map((b) => b.dataset.view),
          cards: [...document.querySelectorAll('.talk-card')].map((c) => c.dataset.name), rows: [...document.querySelectorAll('tr.talk')].map((r) => r.dataset.name),
          tab: (document.querySelector('[role="tab"][aria-selected="true"]') || {}).id })"""),
              "settings.json:", fixture.read(os.path.join(fixture.config_dir(s.work), "settings.json")) if os.path.isfile(os.path.join(fixture.config_dir(s.work), "settings.json")) else None)
        raise
    card("scratch").locator(".card-meta").click()
    commits = int(git("rev-list", "--count", "HEAD"))
    page.keyboard.press("Delete")
    page.wait_for_selector("dialog.delete-talks .del-slide")
    boxes = page.evaluate("""() => [...document.querySelectorAll('dialog.delete-talks .del-slide')].map((l) => ({
      slide: l.querySelector('input').dataset.slide, on: l.querySelector('input').checked, where: l.querySelector('.del-where').textContent }))""")
    mine = [b for b in boxes if b["slide"] == lonely]
    theirs = [b for b in boxes if b["slide"] != lonely]
    expect(len(mine) == 1 and mine[0]["on"] and mine[0]["where"] == "Only in this presentation"
           and theirs and all(not b["on"] and b["where"] == f"Also in {fights_title}" for b in theirs),
           f"the dialog's boxes: {boxes}")
    buttons = page.locator("dialog.delete-talks .other-ask-buttons button").all_inner_texts()
    # Every question's one order (DECISIONS, cohesion audit 16): Cancel at the left, the main action at the right.
    expect(buttons == ["Cancel", "Archive instead", "Delete, with 1 slide"] and page.evaluate("() => document.activeElement.textContent") == "Archive instead",
           f"the dialog's buttons: {buttons}, focus on {page.evaluate('() => document.activeElement.textContent')!r}")
    expect("Bring back" in page.locator("dialog.delete-talks").inner_text(), "the dialog does not say how to bring it back")
    s.shot("delete")
    # A slide another presentation shows, ticked: the one delete warning (core/delete.js) names that presentation
    # first, with "Delete everywhere"; Cancel there leaves both questions' answers as they were.
    shared_box = page.locator(f'dialog.delete-talks input[data-slide="{theirs[0]["slide"]}"]')
    shared_box.check()
    page.locator("dialog.delete-talks button.danger").click()
    page.wait_for_selector("dialog.core-ask.dw[open]")
    warned = page.locator("dialog.dw").inner_text()
    expect(page.locator("dialog.dw button.danger").inner_text() == "Delete everywhere" and fights_title in page.locator("dialog.dw .dw-users").inner_text()
           and page.locator("dialog.dw .dw-thing").count() == 1, f"a ticked slide another presentation shows: {warned!r}")
    page.locator("dialog.dw button", has_text="Cancel").click()
    page.wait_for_timeout(200)
    expect(page.locator("dialog.delete-talks").count() == 1 and "scratch" in deck.names(), "Cancel on the warning deleted, or closed the presentation's question")
    shared_box.uncheck()
    page.locator("dialog.delete-talks button.danger").click()
    page.wait_for_function("() => !document.querySelector('.talk-card[data-name=\"scratch\"]')")
    deck._PRES["at"] = 0.0
    expect("scratch" not in deck.names() and not os.path.exists(os.path.join(work, "slides", os.path.dirname(lonely)))
           and all(os.path.isfile(os.path.join(work, "slides", b["slide"])) for b in theirs)
           and int(git("rev-list", "--count", "HEAD")) == commits + 1 and left_over() == "",
           f"Delete: names {deck.names()}, {int(git('rev-list', '--count', 'HEAD')) - commits} commit(s), status {left_over()!r}")
    page.locator("#toast button", has_text="Bring back").click()
    page.wait_for_selector('.talk-card[data-name="scratch"]')
    deck._PRES["at"] = 0.0
    expect("scratch" in deck.names() and os.path.isfile(os.path.join(work, "slides", lonely)) and lonely in deck.slide_files("scratch")
           and int(git("rev-list", "--count", "HEAD")) == commits + 2, "Bring back did not restore the presentation and its slide as one commit")
    # Archive instead: the gentler choice from the same dialog.
    card("scratch").locator(".card-meta").click()
    page.locator("#picked button", has_text="Delete…").click()
    page.locator("dialog.delete-talks button", has_text="Archive instead").click()
    page.wait_for_timeout(800)
    deck._PRES["at"] = 0.0
    expect(deck.load("scratch").get("archived") is True and "scratch" in deck.names(), "Archive instead did not archive it")
    # Archived (item 3): a section at the bottom with its count, folded at first; open is remembered.
    page.reload()
    page.wait_for_selector(".archived-part .archived-toggle")
    said = page.locator(".archived-toggle").inner_text()
    expect("Archived (1)" in said and card("scratch").count() == 0, f"the Archived section says {said!r}, scratch shown: {card('scratch').count()}")
    page.locator(".archived-toggle").click()
    page.wait_for_selector('.archived-part .talk-card[data-name="scratch"]')
    page.reload()
    page.wait_for_selector('.archived-part .talk-card[data-name="scratch"]')
    expect(page.locator("#archived").is_checked(), "the open Archived section and View → Archived presentations disagree")
    card("scratch").locator(".card-meta").click()
    bar = page.locator("#picked button").all_inner_texts()
    expect(bar[:4] == ["Open", "Present", "Export…", "Unarchive"], f"the bar for an archived presentation: {bar}")
    fixture.shot(page, "archived", full_page=True)
    page.locator("#picked button", has_text="Unarchive").click()
    page.wait_for_function("() => !document.querySelector('.archived-part')")
    expect(card("scratch").count() == 1, "Unarchive did not bring it back to the list")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
