#!/usr/bin/env python3
"""Try the build order (editor/builds.js, the Events panel): the rail's Events button and Slide → Events
are real; the panel lists the steps slide's two steps numbered 1 and 2; a row dragged above the other writes
data-fragment-index, Ctrl+Z puts the file's order back (no numbers); "With the last one" (a selected row's
trigger menu) puts two on one click, and no events list is written for it; the heading made a step from the Format menu's Appear on a click; a shape and an arrow made
steps; a list's items one per click and back; a row's × and Delete show a thing from the start; the
click numbers stand on the slide only while the panel is open, never in the file; the presenter's
viewer steps through them in the panel's order; the library is valid in the format; "At a cue in the speaker
notes" puts its "[step auto]" where the text cursor is in the notes, a "⚡ auto" chip, else at their end. On a
throw-away copy of the library.

usage: builds-check.py [--shots DIR]
"""
import re
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


TEXT = "SlideEditor.internal.text()"
HOST = "SlideEditor.host"


def main():
    s = fixture.session(viewport=(1400, 860), timeout=8000)
    steps, plain = deck.key_of("examples/steps"), deck.key_of("examples/plain")
    s.goto(f"/editor/?talk=check&slide={steps}", "html.deck-ready.editing", 500)
    page, text = s.page, s.text
    rows = lambda: page.locator(".sp-panel .bo-row")  # noqa: E731

    def until(condition, what, timeout=6000):
        try:
            page.wait_for_function(condition, timeout=timeout)
            return True
        except Exception:  # noqa: BLE001 (playwright's TimeoutError)
            return expect(False, f"{what} (text: {text()[-500:]})")

    # ---- the ways in: the rail's Events (no SOON), Slide → Events
    rail = page.locator('.sp-rail [data-panel="builds"]')
    expect(rail.count() == 1 and " ".join(rail.inner_text().split()) == "Events", f"the rail has no Events button: {page.locator('.sp-rail').inner_text()!r}")
    expect(page.locator(".sp-rail .soon", has_text="Events").count() == 0, "the SOON Events stayed on the rail")
    item = page.evaluate("SlideMenubar.items().find((m) => m.name === 'Slide').items.find((i) => i.label === 'Events')")
    expect(bool(item) and not item.get("soon") and item.get("enabled"), f"Slide → Events is not real: {item}")
    rail.click()
    page.wait_for_selector(".sp-panel .bo-row")
    expect(page.locator(".sp-panel .sp-head h3").inner_text() == "Events", "the panel is not called Events")
    expect(rows().count() == 2, f"the panel does not list the two steps: {rows().all_inner_texts()}")
    nums = page.locator(".sp-panel .bo-num").all_inner_texts()
    expect(nums == ["1", "2"], f"the steps are not numbered 1, 2: {nums}")
    expect("first press" in rows().nth(0).inner_text(), f"the first row is not the first step: {rows().nth(0).inner_text()!r}")
    badges = page.locator(".bo-badges .bo-badge")
    expect(badges.count() == 2, f"the slide shows {badges.count()} click numbers, not 2")
    s.shot("builds-panel")

    # ---- a row dragged above the other: numbers written; Ctrl+Z takes them back
    second, first = rows().nth(1).bounding_box(), rows().nth(0).bounding_box()
    page.mouse.move(second["x"] + 8, second["y"] + second["height"] / 2)
    page.mouse.down()
    page.mouse.move(second["x"] + 8, first["y"] + 10, steps=6)
    page.mouse.move(second["x"] + 8, first["y"] + 3, steps=2)
    page.mouse.up()
    until(f"{TEXT}.includes('data-fragment-index')", "dragging a row wrote no order")
    t = text()
    expect(re.search(r'data-fragment-index="0"[^>]*>Appears on the second|class="fragment" data-fragment-index="0">Appears on the second', t) is not None
           or re.search(r'<li[^>]*data-fragment-index="0"[^>]*>Appears on the second', t) is not None, f"the dragged row is not first in the file: {t[-400:]}")
    until("document.querySelector('.sp-panel .bo-row') && document.querySelector('.sp-panel .bo-row').innerText.includes('second')", "the panel did not follow the new order")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+z")
    until(f"!{TEXT}.includes('data-fragment-index')", "Ctrl+Z did not put the file's order back")

    # ---- With the last one: one click for both (the row selected first, then its trigger's menu)
    def trigger(k, item):
        rows().nth(k).click(position={"x": 6, "y": 8})
        page.wait_for_selector(f".sp-panel .bo-row.on[data-k='{k}']")
        rows().nth(k).locator(".bo-when").click()
        page.locator(f".tb-menu [data-item='{item}']").click()
    expect(page.evaluate("getComputedStyle(document.querySelectorAll('.sp-panel .bo-when')[1]).pointerEvents") == "none", "an unselected row's trigger answers the first click")
    trigger(1, "with")
    until(f"({TEXT}.match(/data-fragment-index=\"0\"/g) || []).length === 2", "With the last one did not put both on one click")
    expect(page.locator(".sp-panel .bo-num").all_inner_texts() == ["1", ""], f"the second row still has a number of its own: {page.locator('.sp-panel .bo-num').all_inner_texts()}")
    trigger(1, "click")
    until(f"!{TEXT}.includes('data-fragment-index')", "On a click again did not put the file's order back")
    expect("<aside" not in text(), "a slide of plain clicks was given an events list")
    page.keyboard.press("Escape")

    # ---- the heading made a step from the Format menu (format 2.0: the step on its wrapper)
    page.click(".reveal section.present h2")
    until(f"{HOST}.selected && SlideEditor.state().selected === 'h2'", "the heading could not be selected")
    fmt = page.evaluate("SlideMenubar.items().find((m) => m.name === 'Format').items.find((i) => i.label === 'Appear on a click')")
    expect(bool(fmt) and fmt.get("enabled") and not fmt.get("on"), f"Format → Appear on a click is missing or wrong: {fmt}")
    page.evaluate("SlideBuilds.toggle()")
    until(f"/<div class=\"el el-text fragment\"[^>]*><h2/.test({TEXT})", "the heading did not become a step")
    expect(rows().count() == 3 and "One step at a time" in rows().nth(2).inner_text(), f"the heading is not the last row: {rows().all_inner_texts()}")
    expect(page.evaluate("SlideBuilds.isStep()"), "the heading, selected, is not seen as a step (Appear on a click's tick)")

    # ---- a row's × and Delete: back to shown from the start
    rows().nth(2).locator(".bo-drop").click()
    until(f"!/<div class=\"el el-text fragment\"[^>]*><h2/.test({TEXT})", "the row's × did not take the step off")
    rows().nth(0).focus()
    page.keyboard.press("Delete")
    until(f"({TEXT}.match(/<li class=\"fragment\"/g) || []).length === 1", "Delete on a row did not take its step off")
    expect(page.evaluate("document.querySelectorAll('.reveal section.present li').length") == 3, "Delete on a row removed the item itself")
    page.keyboard.press("Control+z")
    until(f"({TEXT}.match(/<li class=\"fragment\"/g) || []).length === 2", "Ctrl+Z did not bring the step back")

    # ---- Ctrl+↓ on a focused row moves it
    rows().nth(0).focus()
    page.keyboard.press("Control+ArrowDown")
    until(f"{TEXT}.includes('data-fragment-index')", "Ctrl+↓ on a row did not move it")
    page.keyboard.press("Control+z")
    until(f"!{TEXT}.includes('data-fragment-index')", "Ctrl+Z after Ctrl+↓")

    # ---- a shape and an arrow made steps; the badges never reach the file
    s.goto(f"/editor/?talk=check&slide={plain}", "html.deck-ready.editing", 400)
    page.evaluate("SlideDraw.place(SlideEditor.host, 'rect', { x: 120, y: 420, w: 200, h: 120 })")
    until(f"{TEXT}.includes('data-shape=\"rect\"')", "no shape was drawn")
    page.evaluate(f"(() => {{ const s = document.querySelector('.reveal section.present svg.shape'); {HOST}.select({HOST}.sourceOf(s)); }})()")
    page.evaluate("SlideBuilds.toggle()")
    until(f"/class=\"el el-shape fragment\"/.test({TEXT})", "the shape did not become a step")
    page.evaluate("SlideDraw.place(SlideEditor.host, 'arrow-line', { x: 400, y: 560, w: 300, h: 0, dx: 300, dy: 0 })")
    until(f"{TEXT}.includes('data-shape=\"arrow-line\"')", "no arrow was drawn")
    page.evaluate(f"(() => {{ const s = [...document.querySelectorAll('.reveal section.present svg.shape')].find((e) => e.dataset.shape === 'arrow-line'); {HOST}.select({HOST}.sourceOf(s)); }})()")
    page.evaluate("SlideBuilds.toggle()")
    until(f"({TEXT}.match(/class=\"el el-(?:shape|line) fragment\"/g) || []).length === 2", "the arrow did not become a step")
    page.evaluate("SlideBuilds.open()")
    page.wait_for_selector(".sp-panel .bo-row")
    labels = rows().all_inner_texts()
    expect(len(labels) == 2 and "rectangle" in labels[0].lower() and "arrow" in labels[1].lower(), f"the shape and arrow rows: {labels}")
    expect("bo-badge" not in text() and "edit-bo-hover" not in text(), "the panel's marks reached the file")
    rows().nth(0).hover()
    expect(page.locator(".reveal section.present .edit-bo-hover").count() == 1, "pointing at a row does not outline its thing")
    page.mouse.move(5, 5)
    expect("edit-bo-hover" not in text(), "the outline reached the file")

    # ---- a list's items one per click, and the whole list again
    page.evaluate(f"(() => {{ const u = document.querySelector('.reveal section.present ul').closest('.el'); {HOST}.select({HOST}.sourceOf(u)); }})()")
    page.wait_for_timeout(150)
    each = page.locator(".sp-panel .sp-row", has_text="Each item on its own click")
    expect(each.count() == 1, f"a list offers no 'Each item on its own click': {page.locator('.sp-panel .bo-tools').inner_text()!r}")
    if each.count():
        each.click()
    until(f"({TEXT}.match(/<li class=\"fragment\"/g) || []).length === 3", "the list's items did not become steps (three top-level items)")
    whole = page.locator(".sp-panel .sp-row", has_text="Whole list at once")
    if expect(whole.count() == 1, "a stepped list offers no 'Whole list at once'"):
        whole.click()
    until(f"!/<li class=\"fragment\"/.test({TEXT})", "Whole list at once left steps on the items")

    # ---- closing the panel takes the numbers off the slide
    page.locator(".sp-panel .sp-close").click()
    page.wait_for_timeout(100)
    expect(page.locator(".bo-badges .bo-badge").count() == 0, "the click numbers stayed after the panel closed")
    s.shot("builds-shapes")
    page.keyboard.press("Control+s")
    page.wait_for_timeout(600)

    # ---- the viewer steps in the panel's order: the second item first
    s.goto(f"/editor/?talk=check&slide={steps}", "html.deck-ready.editing", 400)
    page.evaluate("SlideBuilds.open()")
    page.wait_for_selector(".sp-panel .bo-row")
    page.evaluate("SlideBuilds.moveTo(1, 0)")
    until(f"{TEXT}.includes('data-fragment-index')", "moveTo wrote no order")
    page.keyboard.press("Control+s")
    page.wait_for_timeout(800)

    view = s.goto(f"/presentations/check/#{deck.id_of(steps)}", "html.deck-ready", 500, page=s.new_page(viewport=(1280, 720)))
    view.keyboard.press("ArrowRight")
    view.wait_for_timeout(400)
    shown = view.evaluate("[...document.querySelectorAll('.reveal section.present li.fragment.visible')].map((l) => l.textContent.trim())")
    expect(shown == ["Appears on the second"], f"the first press did not show the step moved first: {shown}")
    view.close()

    # ---- At a cue in the speaker notes (Benjamin, 2026-12-08): the "[step auto]" goes where the text cursor is in the
    # speaker notes, a "⚡ auto" chip there; without a cursor there, at their end
    s.goto(f"/editor/?talk=check&slide={plain}", "html.deck-ready.editing", 400)
    page.locator(".edit-notes .notes-area").click()
    page.keyboard.press("Control+a")
    page.keyboard.type("Before the cue. After it.")
    until(f"{TEXT}.includes('Before the cue. After it.')", "the speaker notes typed were not written")
    page.evaluate("""(() => { const area = document.querySelector('.edit-notes .notes-area'), walk = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) { const at = n.data.indexOf('After'); if (at > 0) { const r = document.createRange(); r.setStart(n, at - 1); r.collapse(true);
        getSelection().removeAllRanges(); getSelection().addRange(r); return; } } })()""")
    page.evaluate("SlideBuilds.open()")
    page.wait_for_selector(".sp-panel .bo-row")
    trigger(0, "cue")
    until(f"{TEXT}.includes('Before the cue. [step auto] After it.')", "the cue did not go where the text cursor was in the speaker notes")
    chip = page.locator(".edit-notes .pause-chip.auto")
    expect(chip.count() == 1 and chip.inner_text() == "⚡ auto", f"the cue in the notes is not one '⚡ auto' chip: {chip.all_inner_texts()}")
    page.keyboard.press("Escape")
    s.goto(f"/editor/?talk=check&slide={plain}", "html.deck-ready.editing", 400)  # (the notes shown anew: no cursor in them)
    page.evaluate("SlideBuilds.open()")
    page.wait_for_selector(".sp-panel .bo-row")
    trigger(0, "cue")
    until(f"{TEXT}.includes('Before the cue. [step auto] After it. [step auto]')", "without a cursor in the speaker notes the cue did not go at their end")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
