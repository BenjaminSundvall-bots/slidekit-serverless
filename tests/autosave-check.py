#!/usr/bin/env python3
"""Try saving by itself: every change written to the slide's file, and a light version history.

A fixture library of its own (library.json) is made in a temporary git repository (fixture.py),
with a config folder of its own. Checked: a change is in the file a moment later and the bar
says "Saved on disk"; the changes of one visit are one commit, made when the visit ends (never an
amend); going to another slide saves on the way, with no question, and closes the entry; Ctrl+S
closes it, and a close the server refuses is said with no version claimed; a pause longer than the idle gap closes it; a page that goes silent (no heartbeat, no
unload: as a browser killed) has its entry committed within seconds; a server killed in the
middle of an entry commits it when it starts again; automatic commits are marked ("auto …",
"Slide-Deck: auto") and never sweep in what the user has staged; Manual history never commits,
says so, and Save version commits with the user's words; switching both ways (5d, 2026-12-01).
A change made to the file outside the editor still asks before anything is written; with
editor.autosave false nothing is written until asked.
Run by `./slide check --browser`.

usage: autosave-check.py [--shots DIR]
"""
import os
import sys
import time

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def main():
    def setup(work):
        fixture.own_library(work)  # a library of its own
        os.environ["SLIDE_DECK_SILENT"] = "5"  # (a page silent for 5 s has gone: quick, for the check; the page beats every 2 s)
        deck.add_reference("fights", "examples/two-col/slide.html")  # a linked slide
        deck.media_sync()

    s = fixture.session(setup=setup, prefs={"editor.autosave.delay": 0.3}, viewport=(1400, 860),
                        url="/editor/?talk=check&slide=examples/plain/slide.html", ready="html.deck-ready.editing")
    page, work = s.page, s.work
    prefer = lambda data: fixture.prefer(work, data)  # noqa: E731
    slide = os.path.join(work, "slides", "examples", "plain", "slide.html")
    git = lambda *a: fixture.git(work, *a)  # noqa: E731
    entries = lambda: len(git("log", "--format=%H", "--", "slides/examples/plain/slide.html").split())  # noqa: E731
    text = lambda: open(slide, encoding="utf-8").read()  # noqa: E731
    wait = lambda what, seconds=10: next((True for _ in range(int(seconds * 10)) if what() or time.sleep(0.1)), False)  # noqa: E731
    files = deck.slide_files("check")
    here, other = files.index("examples/plain/slide.html"), files.index("examples/section/slide.html")
    free = lambda: page.locator("body > .reveal .slides section.present p", has_text="Placed by hand").first  # noqa: E731
    saved = lambda: page.wait_for_function("!SlideEditor.state().dirty && document.querySelector('.edit-status').textContent.startsWith('Saved')", timeout=8000)  # noqa: E731

    def nudge():
        free().click()
        if page.evaluate("!!document.querySelector('.edit-typing')"):
            page.keyboard.press("Escape")
        page.keyboard.press("ArrowRight")

    # --- a change is written by itself
    start, before = entries(), text()
    nudge()
    saved()
    expect(text() != before and "left:718px" in text(), "a change is in the slide's file a moment later, and the bar says Saved")
    expect(page.locator(".edit-file").inner_text().strip().endswith(".html") and page.locator(".edit-dialog").count() == 0, "no dot and no question")
    status = page.locator(".edit-status")
    expect(status.inner_text().strip() == "Saved on disk just now" and "calm" in status.get_attribute("class"),
           f"the status says when it was saved, calmly (its words, which a screen reader reads): {status.inner_text()!r}")
    # The words are not shown: the status is two pictures the size of the bar's icons, a disk with a check and a cloud;
    # nothing in it moves; hover says the time in one line; a library without a remote has the cloud faint and without
    # a badge, and its hover says so; saving by itself, the Save button is put away.
    drawn = page.evaluate("""() => { const s = document.querySelector('.edit-status'), said = s.querySelector('.ss-said').getBoundingClientRect(), i = s.querySelector('.ss-disk .ss-icon'), b = document.querySelector('.tb-save'), c = s.querySelector('.ss-cloud');
      return { ...SlideSaveStatus.state(), said: [said.width, said.height], icon: i.getBoundingClientRect().width, faint: getComputedStyle(c).opacity, cloudTip: c.title,
        moving: [s, ...s.querySelectorAll('*')].filter((x) => getComputedStyle(x).animationName !== 'none' || parseFloat(getComputedStyle(x).transitionDuration) > 0).length,
        wide: s.getBoundingClientRect().width, title: s.title, save: b ? getComputedStyle(b).display : 'gone' }; }""")
    import re as _re
    expect(drawn["kind"] == "saved" and drawn["said"] == [1, 1] and drawn["icon"] >= 16 and drawn["disk"] == "check" and drawn["cloud"] == "none" and float(drawn["faint"]) < 0.6
           and "No remote" in drawn["cloudTip"] and not drawn["moving"] and drawn["wide"] < 70
           and _re.fullmatch(r"Saved \d\d[:.]\d\d( [AP]M)?", drawn["title"]) and drawn["save"] == "none" and drawn["brief"] == {"upstream": False},
           f"the status is a disk with a check and a faint cloud, still, with no words in sight: {drawn}")
    status.click()
    pop = page.locator(".edit-save-pop").inner_text()
    fixture.shot(page, "save-indicator", clip={"x": 760, "y": 0, "width": 640, "height": 200})
    why = page.locator(".edit-save-pop p", has_text="Not a version yet").get_attribute("title") or ""
    expect(pop.startswith("Saved ") and "Not a version yet" in pop and "become one version when you leave the slide" in why and "Version history" in pop and len(pop) < 80 and entries() == start,
           f"a click on it says in few words when it was saved and that it is not a version yet, the hover when it becomes one: {pop!r}, {why!r}")
    page.locator(".edit-save-pop button", has_text="Version history").click()
    page.wait_for_selector(".edit-history:not([hidden])")
    expect(True, "and opens the version history")
    page.keyboard.press("Control+Alt+Shift+H")
    # While the delay runs, the changes waiting are counted.
    prefer({"editor.autosave.delay": 3})
    page.wait_for_function("SlideCore.pref('editor.autosave.delay') === 3", timeout=8000)
    free().click()
    if page.evaluate("!!document.querySelector('.edit-typing')"):
        page.keyboard.press("Escape")
    page.keyboard.press("ArrowLeft")
    page.keyboard.press("ArrowRight")
    page.keyboard.press("ArrowRight")
    waiting = status.inner_text()
    saved()
    expect(waiting == "1 change not saved yet", f"while a save waits the bar counts the changes (a run of nudges is one, 2026-12-03): {waiting!r}")
    prefer({"editor.autosave.delay": 0.3})
    page.wait_for_function("SlideCore.pref('editor.autosave.delay') === 0.3", timeout=8000)
    free().click()
    if page.evaluate("!!document.querySelector('.edit-typing')"):
        page.keyboard.press("Escape")
    page.keyboard.press("ArrowLeft")  # back where the first change put it
    saved()
    # --- several changes in one visit: written at once, committed as one entry when the visit ends
    for _ in range(3):
        page.keyboard.press("ArrowRight")
        page.wait_for_timeout(500)
    saved()
    expect(entries() == start and "left:721px" in text(), f"while the visit goes on, the changes are on disk and not committed ({entries() - start} commits)")
    # A file the user staged by hand is never swept into an automatic commit.
    with open(os.path.join(work, "mine.txt"), "w") as f:
        f.write("the user's own work\n")
    git("add", "mine.txt")
    # --- going to another slide saves on the way, with no question, and closes the entry: one commit
    page.keyboard.press("ArrowRight")
    page.evaluate(f"SlideDeck.go({other})")
    page.wait_for_function("document.querySelector('.edit-file').textContent.startsWith('examples/section/slide.html')", timeout=8000)
    expect("left:722px" in text() and page.locator(".edit-dialog").count() == 0, "going to another slide saved the change on the way, with no question")
    expect(wait(lambda: entries() == start + 1), f"leaving the slide made the visit one commit ({entries() - start})")
    body = git("log", "-1", "--format=%B")
    expect(body.startswith("auto slide/" + deck.id_of("examples/plain/slide.html") + ": edit\n\n") and "Slide-Deck: auto" in body and "Slide-Deck-Saves" not in body,
           f"an automatic commit is marked by its subject and its trailer: {body!r}")
    expect("mine.txt" not in git("show", "--name-only", "--format=", "HEAD") and "A  mine.txt" in git("status", "--porcelain"),
           "the user's staged file stayed staged and out of the automatic commit")
    git("reset", "-q", "mine.txt")
    os.remove(os.path.join(work, "mine.txt"))
    page.evaluate(f"SlideDeck.go({here})")
    page.wait_for_function("document.querySelector('.edit-file').textContent.startsWith('examples/plain/slide.html')")
    nudge()
    saved()
    expect(entries() == start + 1, f"coming back is a new entry, open until it closes ({entries() - start})")
    # --- Ctrl+S closes the entry
    page.keyboard.press("Control+s")
    expect(wait(lambda: entries() == start + 2), f"Ctrl+S closes the entry: one commit ({entries() - start})")
    page.wait_for_function("document.querySelector('.edit-status').textContent.includes('· version')", timeout=8000)
    expect(True, "and the bar says when the version was recorded")
    # --- closing an entry that the server refuses is said, and no version is claimed (2026-12-05)
    recorded = lambda: next((line for line in page.locator(".edit-save-pop p").all_inner_texts() if line.startswith("Version ")), "")  # noqa: E731
    fresh = lambda: (status.click(), recorded(), status.click())[1]  # noqa: E731  (the popup is written when it opens)
    was = fresh()
    page.route("**/api/close-entry", lambda route: route.fulfill(status=500, content_type="application/json", body='{"error": "the history could not be written"}'))
    count = entries()
    nudge()
    saved()
    page.keyboard.press("Control+s")
    page.wait_for_selector(".edit-toast.bad:not([hidden])", timeout=8000)
    said, now = page.locator(".edit-toast").inner_text(), fresh()
    expect(said == "No version was recorded: the history could not be written" and was and now == was and entries() == count,
           f"a refused close is said as Save version's refusal, and no new version is claimed: {said!r} {was!r} {now!r}")
    page.unroute("**/api/close-entry")
    expect(wait(lambda: entries() == count + 1, 15), f"the refused entry, gone silent, is still committed by the server ({entries() - count})")
    count = entries()
    nudge()
    saved()
    page.keyboard.press("Control+s")
    expect(wait(lambda: entries() == count + 1), f"after that, Ctrl+S closes an entry as before ({entries() - count})")
    expect(wait(lambda: fresh() not in ("", was)), f"and the version is claimed again: {fresh()!r}")
    # --- the idle gap (the server's watcher, every 2 s)
    prefer({"editor.autosave.delay": 0.3, "editor.autosave.idle": 0.05})
    page.wait_for_function("SlideCore.pref('editor.autosave.idle') === 0.05", timeout=8000)
    count = entries()
    page.keyboard.press("ArrowRight")
    saved()
    expect(wait(lambda: entries() == count + 1, 12), f"a pause longer than the idle gap closes the entry ({entries() - count})")
    prefer({"editor.autosave.delay": 0.3})
    page.wait_for_function("SlideCore.pref('editor.autosave.idle') === 5", timeout=8000)
    # --- a page that goes silent (as a browser killed: no unload, no heartbeat) has its entry committed
    count = entries()
    page.route("**/api/beat", lambda route: route.abort())
    page.route("**/api/close-entry", lambda route: route.abort())
    page.keyboard.press("ArrowRight")
    saved()
    expect(wait(lambda: entries() == count + 1, 15), f"the entry of a page gone silent is committed within seconds ({entries() - count})")
    page.unroute("**/api/beat")
    page.unroute("**/api/close-entry")
    # --- a server killed in the middle of an entry: the next start commits what is on disk
    count = entries()
    page.keyboard.press("ArrowRight")
    saved()
    s.server.kill()
    s.server.wait()
    on_disk = text()
    page.route("**/api/**", lambda route: route.abort())  # (the page must not reach the new server and keep the entry open)
    s.server, _again = fixture.serve(work, 8798)
    expect(wait(lambda: entries() == count + 1, 10) and git("show", "HEAD:slides/examples/plain/slide.html") == on_disk,
           f"after a crash the next start commits the open entry as it is on disk ({entries() - count})")
    page.unroute("**/api/**")
    page.goto(f"{_again.rstrip('/')}/editor/?talk=check&slide=examples/plain/slide.html")
    page.wait_for_selector("html.deck-ready.editing")
    s.base = _again.rstrip("/")
    # --- Manual history: written to disk, never committed, and said so; Save version commits with one's words
    mode = lambda wanted: page.evaluate("(m) => fetch('/api/history-mode', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: m }) }).then((r) => r.json())", wanted)  # noqa: E731
    mode("manual")
    count = entries()
    nudge()
    page.wait_for_function("document.querySelector('.edit-status').textContent.startsWith('Saved on disk · not committed (manual history)')", timeout=8000)
    page.evaluate(f"SlideDeck.go({other})")
    page.wait_for_function("document.querySelector('.edit-file').textContent.startsWith('examples/section/slide.html')", timeout=8000)
    time.sleep(4)
    expect(entries() == count and "slides/examples/plain/slide.html" in git("status", "--porcelain"), "Manual history never commits; the change waits on disk")
    page.evaluate(f"SlideDeck.go({here})")
    page.wait_for_function("document.querySelector('.edit-file').textContent.startsWith('examples/plain/slide.html')")
    page.keyboard.press("Control+s")
    page.wait_for_selector("dialog.core-ask[open] input[name=words]")  # (asked in the page, never the browser's prompt box)
    page.keyboard.type("Tightened the layout")
    page.keyboard.press("Enter")
    expect(wait(lambda: entries() == count + 1) and git("log", "-1", "--format=%B").strip() == "Tightened the layout",
           f"Save version commits the changed files with the user's words, no trailer: {git('log', '-1', '--format=%B')!r}")
    # Manual → Automatic: what manual mode left is committed as one automatic entry, without a question.
    nudge()
    page.wait_for_function("document.querySelector('.edit-status').textContent.startsWith('Saved on disk · not committed')", timeout=8000)
    switched = mode("automatic")
    expect(switched.get("committed") == ["slides/examples/plain/slide.html"] and git("log", "-1", "--format=%s") == "auto lib: edit\n" and "Changes made in manual mode (1 file)" in git("log", "-1", "--format=%b"),
           f"switching to Automatic commits what manual mode left, as one automatic entry: {switched} {git('log', '-1', '--format=%s')!r}")
    # Automatic → Manual: the open entry is committed first.
    page.reload()
    page.wait_for_selector("html.deck-ready.editing")
    count = entries()
    nudge()
    saved()
    mode("manual")
    expect(entries() == count + 1 and git("log", "-1", "--format=%s").startswith("auto slide/"), f"switching to Manual commits the open entry first ({entries() - count})")
    mode("automatic")
    page.reload()
    page.wait_for_selector("html.deck-ready.editing")
    # --- a change made outside the editor still asks, and nothing is written over
    with open(slide, "a", encoding="utf-8") as f:
        f.write("<!-- changed in a text editor -->\n")
    theirs = text()
    nudge()
    page.wait_for_selector(".edit-dialog", timeout=8000)
    expect("changed outside the editor" in page.locator(".edit-dialog").inner_text() and text() == theirs,
           "a change made outside the editor asks first and is not written over")
    page.locator(".edit-dialog button", has_text="Cancel").click()
    page.wait_for_selector(".edit-status.bad .edit-retry")
    expect(status.inner_text().startswith("Not saved: the file was changed outside the editor"), f"a save that did not happen is said loudly, with Retry: {status.inner_text()!r}")
    page.click(".edit-status .edit-retry")
    page.wait_for_selector(".edit-dialog", timeout=8000)
    page.locator(".edit-dialog button", has_text="Load theirs").click()
    page.wait_for_timeout(300)
    # --- the server gone: said in plain words, not the browser's own; Retry saves once it answers again
    page.route("**/api/save-slide", lambda route: route.abort())
    nudge()
    page.wait_for_selector(".edit-status.bad .edit-retry", timeout=8000)
    expect(status.inner_text().startswith("Not saved: slide-deck does not answer. Is it still running?"), f"a save with no answer is said in plain words: {status.inner_text()!r}")
    page.unroute("**/api/save-slide")
    page.click(".edit-status .edit-retry")
    saved()
    # --- a linked slide is not asked about in the middle of work: the bar says so, a click asks
    linked = os.path.join(work, "slides", "examples", "two-col", "slide.html")
    before = open(linked, encoding="utf-8").read()
    page.evaluate(f"SlideDeck.go({files.index('examples/two-col/slide.html')})")
    page.wait_for_function("document.querySelector('.edit-file').textContent.startsWith('examples/two-col/slide.html')")
    page.locator("body > .reveal .slides section.present h2").first.click()
    if page.evaluate("!!document.querySelector('.edit-typing')"):
        page.keyboard.press("Escape")
    page.keyboard.press("ArrowRight")
    page.wait_for_function("document.querySelector('.edit-status').textContent.startsWith('Linked slide')", timeout=8000)
    expect(page.locator(".edit-dialog").count() == 0 and open(linked, encoding="utf-8").read() == before,
           "a linked slide's change waits, with no question popping up, and the bar says so")
    page.click(".edit-status")
    page.wait_for_selector(".edit-dialog")
    page.locator(".edit-dialog button", has_text="Save for all").click()
    saved()
    expect(open(linked, encoding="utf-8").read() != before, "a click on it asks, and Save for all writes it")
    page.keyboard.press("ArrowRight")
    saved()
    expect(page.locator(".edit-dialog").count() == 0, "after that, the visit's changes save by themselves")
    page.evaluate(f"SlideDeck.go({here})")
    page.wait_for_function("document.querySelector('.edit-file').textContent.startsWith('examples/plain/slide.html')")
    # --- typed text is taken in after a pause, with the typing going on and the cursor where it was
    para = page.locator("body > .reveal .slides section.present p", has_text="Centred text").first
    para.click()
    para.click()
    page.wait_for_selector(".edit-typing")
    page.keyboard.press("End")
    page.keyboard.type(" typed on")
    page.wait_for_function("document.querySelector('.edit-status').textContent.startsWith('Saved')", timeout=8000)
    page.wait_for_timeout(1500)
    expect("Centred text typed on" in text() and page.evaluate("!!document.querySelector('.edit-typing') && document.activeElement.classList.contains('edit-typing')"),
           "typed text is in the file after a pause, while typing goes on")
    page.keyboard.type("X")
    page.wait_for_timeout(1800)
    expect("typed onX" in text(), "the cursor stayed where it was: typing goes on at the same place")
    page.evaluate("document.activeElement.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))")
    page.keyboard.type("Y")
    page.wait_for_timeout(1800)
    during = text()
    page.evaluate("document.activeElement.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'Y' }))")
    page.wait_for_timeout(1800)
    expect("onXY" not in during and "onXY" in text(), "nothing is taken during an input method's composition; it is taken when the composition ends")
    page.keyboard.press("Escape")
    # --- the recent steps outlive a reload: Ctrl+Z goes back through them
    page.reload()
    page.wait_for_selector("html.deck-ready.editing")
    nudge()
    saved()
    page.keyboard.press("ArrowRight")
    saved()
    moved = text()
    page.wait_for_timeout(2000)  # (the steps are kept 1.5 s after the last change)
    page.reload()
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_function("SlideEditor.state().steps > 1", timeout=8000)
    page.keyboard.press("Escape")
    page.keyboard.press("Control+z")
    saved()
    expect(text() != moved and page.evaluate("SlideEditor.state().steps") > 1, "after a reload Ctrl+Z still goes back a step, and the file follows")
    page.keyboard.press("Control+Alt+Shift+H")
    page.wait_for_selector(".edit-steps")
    kept_bytes = os.path.getsize(next(os.path.join(work, ".cache", "undo", n) for n in os.listdir(os.path.join(work, ".cache", "undo"))))
    print(f"  autosave: a slide's kept steps take {kept_bytes} bytes on disk ({page.evaluate('SlideEditor.state().steps')} steps, as diffs)")
    expect("back with Ctrl+Z" in page.locator(".edit-steps").inner_text() and "kept, also after a reload" in page.locator(".edit-steps").inner_text() and kept_bytes < 8192,
           f"the history panel shows the recent steps beside the versions: {page.locator('.edit-steps').inner_text()!r}")
    page.keyboard.press("Control+Alt+Shift+H")
    # --- autosave off: the old way
    prefer({"editor.autosave": False})
    page.wait_for_function("SlideCore.pref('editor.autosave', true) === false", timeout=8000)
    before = text()
    nudge()
    page.wait_for_timeout(1500)
    expect(text() == before and page.evaluate("SlideEditor.state().dirty") and page.locator(".edit-file").inner_text().endswith("•"),
           "with autosave off nothing is written until asked, and the file is marked as changed")
    # A change after an undo that lands where the last save was is still a change to save (2026-12-06: it said Saved and Ctrl+S did nothing).
    page.keyboard.press("Control+s")
    wait(lambda: text() != before)
    written = text()
    page.keyboard.press("Escape")
    page.keyboard.press("Control+z")
    page.wait_for_function("SlideEditor.state().dirty", timeout=8000)
    free().click()
    if page.evaluate("!!document.querySelector('.edit-typing')"):
        page.keyboard.press("Escape")
    page.keyboard.press("ArrowDown")
    page.wait_for_timeout(300)
    marked = page.evaluate("SlideEditor.state().dirty") and page.locator(".edit-file").inner_text().endswith("•")
    page.keyboard.press("Control+s")
    wrote = wait(lambda: text() not in (written, before))
    clean = wait(lambda: not page.evaluate("SlideEditor.state().dirty"), 5)  # (the file is written a moment before the page hears so)
    expect(marked and wrote and clean,
           f"after Ctrl+Z a new change on the saved step's place is marked as changed, and Ctrl+S writes it: marked {marked}, written {wrote}, clean {clean}")
    before = text()
    nudge()
    page.wait_for_timeout(300)
    page.evaluate(f"SlideDeck.go({other})")
    page.wait_for_selector(".edit-dialog", timeout=8000)
    expect("Save the changes" in page.locator(".edit-dialog").inner_text(), "and going to another slide asks Save, Discard or Cancel")
    page.locator(".edit-dialog button", has_text="Save").first.click()
    page.wait_for_function("document.querySelector('.edit-file').textContent.startsWith('examples/section/slide.html')", timeout=8000)
    expect(text() != before, "Save there writes the change")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
