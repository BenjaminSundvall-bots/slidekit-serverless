#!/usr/bin/env python3
"""Try the viewer's one shell (viewer/shell.js): Study mode and the cockpit as one, and Study made for learning.

A fixture library is made in a temporary git repository (fixture.py) and served. Checked: both
modes have the same bar, with the Study | Present switch in the same place and the mode in use
lit; in Study mode the reader's notes are a panel beside the slide at its height, kept per slide
as they are typed, marked in the contents; N hides them and they stay hidden after a reload
(the reading view then shows no note boxes), and N brings them back; the contents light the
slide shown, count those seen and go to a slide on a click, and stay closed once closed; Study
opens where the reader left off and offers the beginning; / searches; Print has a version with
and without the notes; S in the cockpit opens Study mode over it at the slide on show, slides
read there never move the audience's window, and S comes back to the audience's slide and says
how to go to the one read; with no audience yet the cockpit goes to the slide read; Present in
Study mode opens the cockpit at the slide read; on a phone the notes are under the slide and fold
with a tap, and nothing scrolls sideways. Run by `./slide check --browser`.

usage: study-shell-check.py [--shots DIR]
"""
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def main():
    args = fixture.options()
    s = fixture.session(viewport=(1366, 768))
    base, page, context = s.base, s.page, s.page.context
    study_at = f"{base}/presentations/check/?study"
    cockpit_at = f"{base}/presentations/check/?present"
    box = lambda sel: page.locator(sel).first.bounding_box()  # noqa: E731

    # --- one bar for both modes
    page.goto(study_at + "#/2")
    page.wait_for_selector("html.deck-ready .st-notes")
    page.wait_for_timeout(400)
    study_bar, study_modes = box(".vw-bar"), box(".vw-modes")
    lit = page.eval_on_selector_all(".vw-mode.on", "(all) => all.map((b) => b.textContent)")
    font = page.evaluate("getComputedStyle(document.querySelector('.vw-bar')).fontFamily")
    s.shot("study")
    cockpit = context.new_page()
    cockpit.on("pageerror", lambda e: s.errors.append(str(e)))
    cockpit.goto(cockpit_at + "#/2")
    cockpit.wait_for_selector(".pv-count")
    cockpit.wait_for_function("document.querySelector('.pv-count').textContent.startsWith('3 /')")
    present_bar, present_modes = cockpit.locator(".vw-bar").bounding_box(), cockpit.locator(".vw-modes").bounding_box()
    expect(lit == ["Read"] and cockpit.eval_on_selector_all(".vw-mode.on", "(all) => all.map((b) => b.textContent)") == ["Present"],
           f"each mode lights itself in the switch: {lit}")
    expect(study_bar == present_bar and abs(study_modes["x"] - present_modes["x"]) < 1 and study_modes["width"] == present_modes["width"]
           and font == cockpit.evaluate("getComputedStyle(document.querySelector('.vw-bar')).fontFamily"),
           f"the same bar, the switch in the same place, the same type: {study_bar} {present_bar}, {study_modes} {present_modes}")
    if args.shots:
        cockpit.wait_for_timeout(1200)
        cockpit.evaluate("document.querySelectorAll('.pv-say').forEach((s) => { s.hidden = true; })")
        fixture.shot(cockpit, "present")
        cockpit.evaluate("document.querySelectorAll('.pv-say').forEach((s) => { s.hidden = false; })")  # (its offer is used below)

    # --- the notes: beside the slide, at its height; kept per slide; marked in the contents
    slot, notes = box(".st-slot"), box(".st-notes")
    expect(notes["x"] > slot["x"] + slot["width"] and abs(notes["y"] - slot["y"]) < 1 and abs(notes["height"] - slot["height"]) < 1,
           f"the notes are beside the slide, as tall as it: {slot} {notes}")
    expect(page.get_attribute(".st-area", "placeholder") == "Your notes for this slide", "an empty panel says quietly what it is for")
    page.fill(".st-area", "Bullets: one idea each")
    page.evaluate("document.activeElement.blur()")
    page.keyboard.press("ArrowRight")
    page.wait_for_function("Reveal.getIndices().h === 3")
    expect(page.input_value(".st-area") == "", "the next slide has its own, empty, note")
    page.fill(".st-area", "Two columns")
    page.evaluate("document.activeElement.blur()")
    page.keyboard.press("ArrowLeft")
    page.wait_for_function("Reveal.getIndices().h === 2")
    expect(page.input_value(".st-area") == "Bullets: one idea each", "a note is kept with its slide as it is typed")
    noted = page.eval_on_selector_all(".vw-ol-item.noted", "(all) => all.map((r) => r.dataset.key)")
    expect(noted == ["2", "3"], f"the contents mark the slides with a note: {noted}")

    # --- off is respected: N hides them, and they stay hidden
    page.keyboard.press("n")
    page.wait_for_timeout(200)
    page.wait_for_function("location.hash === '#' + SlideDeck.deck.slides[2].id")  # (Read writes the slide's id as the address just after the slide changes, theme/deck.js)
    wider = box(".st-slot")
    expect(not page.locator(".st-notes").is_visible() and wider["width"] >= slot["width"], "N hides the notes, and the slide keeps or gains its room")
    page.reload()
    page.wait_for_selector("html.deck-ready .st-slot")
    page.wait_for_timeout(300)
    expect(not page.locator(".st-notes").is_visible() and page.get_attribute(".vw-bar button[aria-label^='Your notes']", "aria-pressed") == "false",
           "hidden notes stay hidden after the page is opened again")
    # Print (the reading view on screen was taken out, 2026-12-01): the page made for the printer only, then gone.
    page.evaluate("window.print = () => {}")
    page.locator(".vw-bar button[title^='Print']").click()
    page.locator(".vw-menu button", has_text="Print").first.click()
    page.wait_for_selector(".deck-reading.print-only", state="attached")
    expect(page.locator(".deck-reading textarea").count() == 0 and not page.locator(".deck-reading.print-only").is_visible()
           and page.locator(".vw-bar button[title^='Reading view']").count() == 0,
           "with the notes off, the printed page has no note boxes; it is not on screen; there is no reading view")
    page.evaluate("dispatchEvent(new Event('afterprint'))")
    page.wait_for_selector(".deck-reading", state="detached")
    page.keyboard.press("n")
    page.wait_for_selector(".st-notes", state="visible")
    expect(page.input_value(".st-area") == "Bullets: one idea each", "N brings the notes back, with what was written")

    # --- print, with and without the notes
    page.locator(".vw-bar button[title^='Print']").click()
    items = page.eval_on_selector_all(".vw-menu button", "(all) => all.map((b) => b.firstChild.textContent)")
    expect(items[:2] == ["Print", "Print with your notes"] and "Download your notes" in items and "Load notes…" in items and page.locator(".st-link").count() == 1,
           f"the print menu (Copy link to this slide a button of its own beside it, cohesion 23): {items}")
    page.keyboard.press("Escape")

    # --- the contents: a slide without a heading (the closing one) is titled by its first text, never by its id
    names = page.eval_on_selector_all(".vw-ol-item", "(all) => all.map((r) => r.textContent)")
    expect(any("www.liu.se" in n for n in names) and not any("windy" in n.lower() for n in names), f"the closing slide in the contents: {names[-2:]}")
    # --- the contents: the slide shown, those seen, a click
    here = page.eval_on_selector_all(".vw-ol-item.here", "(all) => all.map((r) => r.dataset.key)")
    seen = page.locator(".vw-ol-count").inner_text()
    page.locator(".vw-ol-item[data-key='11']").click()
    page.wait_for_function("Reveal.getIndices().h === 11")
    expect(here == ["2"] and "of 16 seen" in seen and page.eval_on_selector_all(".vw-ol-item.here", "(all) => all.map((r) => r.dataset.key)") == ["11"]
           and "Maths" in page.locator(".st-title").text_content() and "Why the square" in page.locator(".st-body").inner_text(),
           f"the contents light the slide shown ({here}), count those seen ({seen}) and go to a slide clicked, with its handout text: "
           f"{page.eval_on_selector_all('.vw-ol-item.here', '(all) => all.map((r) => r.dataset.key)')} {page.locator('.st-title').inner_text()!r} {page.locator('.st-body').inner_text()[:80]!r}")
    page.locator(".vw-bar button[title^='Contents']").click()
    page.wait_for_function("location.hash === '#' + SlideDeck.deck.slides[11].id")  # (Read writes the slide's id as the address just after the slide changes, theme/deck.js)
    page.reload()
    page.wait_for_selector("html.deck-ready .st-slot")
    expect(not page.locator(".vw-outline").is_visible(), "the contents, once closed, stay closed")
    page.locator(".vw-bar button[title^='Contents']").click()

    # --- where one left off
    page.goto("about:blank")
    page.goto(study_at)
    page.wait_for_selector("html.deck-ready .st-slot")
    page.wait_for_function("Reveal.getIndices().h === 11")
    expect("left off" in page.locator(".st-said").inner_text(), "Study opens where the reader left off, and says so")
    page.locator(".st-said button", has_text="Start from the beginning").click()
    page.wait_for_function("Reveal.getIndices().h === 0")

    # --- search
    page.keyboard.press("/")
    expect(page.evaluate("document.activeElement.classList.contains('st-search')"), "/ goes to the search")
    page.keyboard.type("one idea")
    page.wait_for_selector(".st-found li")
    page.keyboard.press("Enter")
    page.wait_for_function("Reveal.getIndices().h === 2")
    expect(True, "the search finds a slide by its words and Enter goes there")

    # --- Study inside the cockpit, with no audience yet: S goes there, and back at the slide read
    cockpit.locator(".present-view").focus()
    cockpit.keyboard.press("s")
    cockpit.wait_for_selector("iframe.pv-study", state="visible")
    inner = next(f for f in cockpit.frames if "inside" in f.url)
    inner.wait_for_selector("html.deck-ready .st-slot")
    inner.wait_for_function("Reveal.getIndices().h === 2")
    expect(inner.eval_on_selector_all(".vw-mode.on", "(all) => all.map((b) => b.textContent)") == ["Read"], "S in the cockpit opens Read at the slide on show")
    inner.evaluate("Reveal.slide(5)")
    inner.wait_for_timeout(200)
    inner.locator(".vw-mode", has_text="Present").click()
    cockpit.wait_for_selector("iframe.pv-study", state="hidden")
    cockpit.wait_for_function("document.querySelector('.pv-count').textContent.startsWith('6 /')")
    expect(True, "with no audience yet, Present comes back at the slide read")

    # --- with an audience: what is read never reaches it
    with cockpit.expect_popup() as pop:
        cockpit.locator(".pv-say button, button:has-text(\"Open the audience's window\")").first.click()
    audience = pop.value
    audience.wait_for_selector("html.deck-ready")
    cockpit.wait_for_function("SlidePresenter.state().attached")
    audience.wait_for_function("Reveal.getIndices().h === 5")
    cockpit.locator(".present-view").focus()
    cockpit.keyboard.press("s")
    cockpit.wait_for_selector("iframe.pv-study", state="visible")
    inner.wait_for_function("Reveal.getIndices().h === 5")
    inner.wait_for_selector(".vw-live:not([hidden])")
    inner.locator("body").press("ArrowRight")
    inner.locator("body").press("ArrowRight")
    inner.wait_for_function("Reveal.getIndices().h === 7")
    cockpit.wait_for_timeout(600)
    expect(audience.evaluate("Reveal.getIndices().h") == 5, "slides read in Study mode never move the audience's window")
    inner.locator("body").press("s")
    cockpit.wait_for_selector("iframe.pv-study", state="hidden")
    cockpit.wait_for_timeout(300)
    expect(cockpit.locator(".pv-count").inner_text().startswith("6 /") and "You were reading slide 8" in cockpit.locator(".pv-jump").inner_text(),
           f"S comes back to the audience's slide and says how to go to the one read: {cockpit.locator('.pv-jump').inner_text()!r}")
    cockpit.keyboard.press("Enter")
    audience.wait_for_function("Reveal.getIndices().h === 7", timeout=5000)
    expect(True, "Enter then takes the audience to the slide read")
    cockpit.keyboard.press("q")
    cockpit.keyboard.press("q")
    # (Ended, the presenter view goes back to Read. Its page is closed only once it is there: a close sent while that
    # navigation is under way never returns, and the check hung without a word.)
    cockpit.wait_for_url("**/?read*")
    cockpit.wait_for_load_state("load")
    cockpit.close()

    # --- Present from Study mode opens the cockpit at the slide read
    page.evaluate("Reveal.slide(9)")
    page.wait_for_timeout(200)
    page.locator(".vw-mode", has_text="Present").click()
    page.wait_for_selector(".pv-count")
    page.wait_for_function("document.querySelector('.pv-count').textContent.startsWith('10 /')")
    expect("slide=" in page.url and "#/9" in page.url, f"Present in Study mode opens the presenter view at the slide read: {page.url}")

    # --- a phone: the notes under the slide, folded with a tap
    phone = context.new_page()
    phone.set_viewport_size({"width": 390, "height": 844})
    phone.goto(study_at + "#/2")
    phone.wait_for_selector("html.deck-ready .st-notes")
    slot, notes = phone.locator(".st-slot").bounding_box(), phone.locator(".st-notes").bounding_box()
    expect(notes["y"] >= slot["y"] + slot["height"] - 1 and phone.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"),
           f"on a phone the notes are under the slide, and nothing scrolls sideways: {slot} {notes}")
    if args.shots:
        phone.wait_for_timeout(500)
        fixture.shot(phone, "study-phone")
    phone.locator(".st-notes-title").click()
    expect(not phone.locator(".st-area").is_visible() and phone.locator(".st-notes-title").is_visible(), "a tap folds the notes away on a phone")
    phone.locator(".st-notes-title").click()
    phone.close()
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
