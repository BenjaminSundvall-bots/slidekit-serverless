#!/usr/bin/env python3
"""Try what makes the editor and the presenter view work as PowerPoint and Google Slides do.

A fixture library is made in a temporary git repository (fixture.py), with a config folder of
its own. Checked: Ctrl+M makes a new slide, whose body text is
a placeholder shown only while editing; in the slide list Enter makes one, Ctrl+D duplicates
into a file of its own, Ctrl+C and Ctrl+V paste copies; on the slide Shift+click adds to the
selection, Ctrl+A chooses all, the right-click menu has cut, copy, paste and the order of
things, and Bring to front works; copy and paste of a thing; while typing Ctrl+U underlines,
Tab indents a bullet, several pasted lines become several bullets; find and replace changes
the slides; the presenter view has a white screen (W) and goes to a slide by its number and
Enter; the keys for next, previous, first, last and the sections are the same in the presenter
view, the audience's window, a presentation only shown and an exported file; the wording that explains what differs (Remove from this presentation, linked slides).
Run by `./slide check --browser`.

usage: familiar-check.py [--shots DIR]
"""
import os
import subprocess
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def moving_keys(s, base, work, sv):
    """Next, previous, first and last as in PowerPoint, Google Slides and Keynote, in each of the four places."""
    out = os.path.join(work, "keys.html")
    made = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", "check", "--no-posters", "--force", "--out", out],
                          capture_output=True, text=True, env={**os.environ, "SLIDE_DECK_HOME": work})
    expect(made.returncode == 0, f"the talk is exported: {made.stderr[-300:]}")
    audience = s.new_page()
    audience.goto(f"{base}/presentations/check/?audience")
    single = s.new_page()
    single.goto(f"{base}/presentations/check/?single")
    exported = s.new_page()
    exported.goto(f"file://{out}?audience")
    firsts = next(f for f in sv.frames if f != sv.main_frame and "relay" in f.url).evaluate("SlideDeck.groups.map((g) => g.items[0])")
    slides = "Reveal.getSlides().filter((x) => !x.matches('.stack'))"
    for where, page in (("the presenter view", sv), ("the audience's window", audience), ("a presentation only shown", single), ("an exported file", exported)):
        talk = page
        if page is sv:
            talk = next(f for f in sv.frames if f != sv.main_frame and "relay" in f.url)
        else:
            page.wait_for_selector("html.deck-ready")
        at = lambda: talk.evaluate("Reveal.getIndices().h")  # noqa: E731,B023
        last = talk.evaluate(slides + ".length - 1")

        def press(key, want):
            page.keyboard.press(key)  # noqa: B023
            return fixture.until(lambda: at() == want, 3)  # noqa: B023
        wrong = []
        for step in ("ArrowDown", "Enter", "ArrowRight", "Space", "PageDown"):
            for back in ("ArrowUp", "Backspace", "ArrowLeft", "PageUp"):
                talk.evaluate("Reveal.slide(1); while (Reveal.nextFragment()) {}")
                page.wait_for_timeout(60)
                if not press(step, 2) or not press(back, 1):
                    wrong.append(f"{step} then {back}: {at()}")
        expect(not wrong, f"{where}: next and previous: {wrong}")
        expect(press("End", last) and press("Home", 0), f"{where}: End is the last slide, Home the first: {at()}")
        expect(len(firsts) > 1 and press("Shift+ArrowDown", firsts[1]) and press("Shift+ArrowUp", firsts[0]), f"{where}: Shift+↓ and Shift+↑ go by section: {at()} of {firsts}")
        numbers(page, talk, where, last)
        talk.evaluate("Reveal.slide(1); while (Reveal.nextFragment()) {}")
        page.wait_for_timeout(60)
        page.keyboard.press("n")
        page.wait_for_timeout(500)
        tool = talk.evaluate("window.SlideMarks ? SlideMarks.state().tool : null")
        expect(at() == 1 and tool == "number", f"{where}: N is the numbered marker, never next: {at()}, {tool}")
        page.keyboard.press("p")
        talk.wait_for_function("window.SlideMarks && SlideMarks.active()")
        here = at()
        expect(press("ArrowDown", here + 1) and press("Backspace", here), f"{where}: the keys change slide with the pen in hand: {at()}")
        page.keyboard.press("p")
    single.keyboard.press("Shift+?")
    single.wait_for_selector(".r-overlay-help")
    help_rows = single.locator(".r-overlay-help tr").all_inner_texts()
    expect(sum("Next" in r for r in help_rows) == 1 and sum(r.endswith("\tPrevious") for r in help_rows) == 1 and any("Enter" in r for r in help_rows)
           and not any("J" in r.split("\t")[0] for r in help_rows if "slide" in r), f"the keys help says these keys once: {help_rows}")


def numbers(page, talk, where, last):
    """A slide's number typed, then Enter, wherever the keys are heard: in the presenter view from each of its parts."""
    at = lambda: talk.evaluate("Reveal.getIndices().h")  # noqa: E731
    parts = {"": lambda: None}
    if talk is not page:
        parts = {"the page": lambda: page.locator(".present-view").focus(),
                 "the slide's frame": lambda: page.locator(".pv-now").click(position={"x": 40, "y": 40}),
                 "a slide of the filmstrip clicked": lambda: page.locator(".pv-film.current, .pv-film[aria-current=true]").first.click(),
                 "a slide of the filmstrip focused": lambda: page.locator(".pv-film.current, .pv-film[aria-current=true]").first.focus(),
                 "the notes clicked": lambda: page.locator(".pv-notes").click(),
                 "a button of the bar focused": lambda: page.locator('.pv-bar [data-tool="next"]').focus()}
    wrong = []
    for part, go in parts.items():
        go()
        page.wait_for_timeout(150)
        for keys, want in (("4", 3), ("12", 11), ("0", 0), ("999", last), (("3", "Backspace", "5"), 4)):
            page.wait_for_timeout(100)
            for key in keys:
                page.keyboard.press(key)
            page.keyboard.press("Enter")
            if not fixture.until(lambda: at() == want, 2):  # noqa: B023
                wrong.append(f"{part}: {'+'.join(keys)} Enter: at {at() + 1}, not {want + 1}")
            page.wait_for_timeout(150)
            if at() != want:
                wrong.append(f"{part}: {'+'.join(keys)} Enter went on to {at() + 1}")
        if "focused" in part:
            continue  # (Enter presses the button that has the focus)
        page.keyboard.press("Enter")
        if not fixture.until(lambda: at() == 5 or talk.evaluate("(Reveal.getIndices().f ?? -1) >= 0"), 2):
            wrong.append(f"{part}: Enter with nothing typed is not next: {at() + 1}")
    expect(last >= 11 and not wrong, f"{where}: a number and Enter go to that slide, 0 to the first, one past the end to the last: {wrong}")
    # With the pen in hand 1 to 6 are its colours, not a number.
    marking = "SlideMarks.state()"
    talk.evaluate("Reveal.slide(1)")
    page.keyboard.press("p")
    talk.wait_for_function("window.SlideMarks && SlideMarks.active()")
    page.wait_for_timeout(200)  # (the presenter view's page is told that a tool is in hand)
    page.keyboard.press("3")
    fixture.until(lambda: talk.evaluate(marking)["colour"] == 2, 2)
    with_pen = talk.evaluate(marking)
    page.keyboard.press("p")
    talk.wait_for_function("!SlideMarks.active()")
    page.wait_for_timeout(200)
    page.keyboard.press("4")
    page.keyboard.press("Enter")
    there = fixture.until(lambda: at() == 3, 2)
    after = talk.evaluate(marking)
    expect(with_pen["colour"] == 2 and with_pen["tool"] == "pen" and there and after["colour"] == 2 and after["tool"] is None,
           f"{where}: with the pen in hand 3 is its colour; put away, a number changes neither colour nor tool: {with_pen}, {after}, at {at() + 1}")


def main():
    def setup(work):
        fixture.start(work)
        deck.add_reference("fights", "examples/two-col/slide.html")  # a linked slide: in two talks
        subprocess.run(["git", "-C", work, "commit", "-qam", "a linked slide"], capture_output=True)

    s = fixture.session(setup=setup, commit=False, prefs={},
                        viewport=(1400, 860))
    page, base, work = s.page, s.base, s.work
    files = lambda: deck.slide_files("check")  # noqa: E731
    page.on("dialog", lambda d: d.accept())
    page.goto(f"{base}/editor/?talk=check&slide=examples/plain/slide.html")
    page.wait_for_selector("html.deck-ready.editing")
    drawn = lambda: page.evaluate("SlideOutline.drawn()")  # noqa: E731
    wait_drawn = lambda before: page.wait_for_function("(n) => SlideOutline.drawn() > n", arg=before)  # noqa: E731

    # --- the linked slide and hidden slides explain themselves
    expect(page.locator(".ws-row[data-slide='examples/two-col/slide.html'] .ws-shared svg").count() == 1
           and "Linked: also in" in (page.locator(".ws-row[data-slide='examples/two-col/slide.html'] .ws-shared").get_attribute("title") or ""),
           "a slide that is also in another presentation has a chain and says it is linked")

    # --- Ctrl+M: a new slide, with a placeholder shown only while editing
    count, before, had = len(files()), drawn(), set(files())
    page.click("body > .reveal", position={"x": 5, "y": 5})
    page.keyboard.press("Control+m")
    wait_drawn(before)
    page.wait_for_function("!SlideOutline.pending()")  # (drawn before the server wrote it: its answer)
    new = [f for f in files() if f not in had]  # (its folder is its new id, examples/<id>/)
    text = open(os.path.join(work, "slides", new[0]), encoding="utf-8").read() if new else ""
    expect(len(files()) == count + 1 and text.count("data-placeholder") == 1 and "Click to add title" in text,
           f"Ctrl+M makes a new slide with its title's grey words and nothing else: {new}, {text!r}")
    shown = page.evaluate("(() => { const p = document.querySelector('body > .reveal .slides section.present [data-placeholder]'); return p ? getComputedStyle(p).display : 'none'; })()")
    thumb = page.evaluate("(() => { const p = document.querySelector('.ws-thumb [data-placeholder]'); return p ? getComputedStyle(p).display : 'none'; })()")
    expect(shown != "none" and thumb == "none", f"the placeholder shows on the slide being edited ({shown}) and not in a thumbnail ({thumb})")
    # Its text is a text box, inserted (T): it goes in the layout's empty area, as grey words that typing replaces.
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.keyboard.press("t")
    page.keyboard.type("Real point")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+s")
    page.wait_for_timeout(500)
    text = open(os.path.join(work, "slides", new[0]), encoding="utf-8").read()
    expect('<div data-area="2">\n    <div class="el el-text"><p>Real point</p></div>' in text and "Click to add text" not in text and "Click to add title" in text,
           f"a text box on a new slide is in its empty area, and typing replaces its grey words: {text!r}")

    # --- New slide at once (Benjamin, 2026-12-04: it took half a second): drawn, selected and its title
    # ready for typing before the server has written it (its folder is new-<id> until the answer), timed from
    # the key to the first frame that shows it; then the answer names it, and typing goes into the real file.
    page.wait_for_function("SlideOutline.ready() && !SlideOutline.pending()")
    count = len(files())
    page.click("body > .reveal", position={"x": 5, "y": 5})
    page.evaluate("""() => { window.__newAt = null; let t0 = 0; const n0 = SlideDeck.deck.slides.length;
      window.addEventListener('keydown', (e) => { if (e.ctrlKey && e.key.toLowerCase() === 'm') t0 = performance.now(); }, { capture: true });
      const tick = () => { const d = SlideDeck.deck, row = document.querySelector('.ws-row.current');
        if (t0 && d.slides.length > n0 && row) window.__newAt = { ms: Math.round(performance.now() - t0), file: d.slides[SlideDeck.here()].file,
          typing: !!document.querySelector('body > .reveal .slides section.present [contenteditable="true"]') };
        else requestAnimationFrame(tick); };
      requestAnimationFrame(tick); }""")
    page.keyboard.press("Control+m")
    page.wait_for_function("window.__newAt")
    quick = page.evaluate("window.__newAt")
    print(f"familiar-check: New slide on screen {quick['ms']} ms after Ctrl+M")
    expect("/new-" in quick["file"] and quick["typing"],
           f"New slide is drawn and its title ready for typing before the server has written it: {quick}")
    expect(quick["ms"] < 250, f"New slide comes on at once (under 250 ms from the key to the frame): {quick['ms']} ms")
    page.keyboard.type("Quick title")
    page.wait_for_function("!SlideOutline.pending()")
    real = page.evaluate("SlideDeck.deck.slides[SlideDeck.here()].file")
    expect("/new-" not in real and real in files() and len(files()) == count + 1
           and page.evaluate("(f) => !!document.querySelector(`body > .reveal .slides section[data-file='${f}']`) && !!document.querySelector(`.ws-row[data-slide='${f}']`)", real),
           f"the server's answer gives the new slide its folder, in the page and the list: {real}")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+s")
    page.wait_for_timeout(500)
    text = open(os.path.join(work, "slides", real), encoding="utf-8").read() if real in files() else ""
    expect("Quick title" in text and not os.path.exists(os.path.join(work, "slides", quick["file"])),
           f"what is typed at once is saved in the new slide's real file: {text!r}")

    # --- typed at once, while the slide left is still being saved: every letter is in the new slide's title, none in the old one
    page.evaluate("""() => { const fetched = window.fetch; window.fetch = (path, options) => (String(path).includes('/api/save-slide')
      ? new Promise((go) => setTimeout(go, 700)).then(() => fetched(path, options)) : fetched(path, options)); }""")
    for keys, first in (("Control+m", "Fast"), ("Control+Enter", "Rapid")):
        page.evaluate("SlideEditor.typeTitle()")
        page.keyboard.press("End")
        page.keyboard.type(" more")
        if keys == "Control+Enter":  # (from the title to the body, from there to a new slide)
            page.keyboard.press(keys)
            page.wait_for_selector("body > .reveal .slides section.present p[contenteditable='true'], body > .reveal .slides section.present .edit-typing:not(h2)")
            page.keyboard.type("Body")
        left, many = page.evaluate("SlideDeck.here()"), page.evaluate("SlideDeck.deck.slides.length")
        page.keyboard.press(keys)
        page.keyboard.type(first + " wordz")
        page.keyboard.press("Backspace")
        page.keyboard.type("s, all of them")
        page.wait_for_function("(n) => SlideDeck.deck.slides.length === n && !!document.querySelector('body > .reveal .slides section.present h2.edit-typing')", arg=many + 1)
        page.keyboard.type(" here")
        page.keyboard.press("Escape")
        page.wait_for_function("!SlideOutline.pending()")
        page.wait_for_timeout(200)
        fresh, old = page.evaluate("(k) => [SlideEditor.internal.text(), SlideDeck.deck.slides[k].text]", left)
        expect(f"<h2>{first} words, all of them here</h2>" in fresh and first not in old and page.locator(".ws-ahead").count() == 0,
               f"{keys}: what is typed before the new slide is there is its title, whole: {fresh!r}, the slide left: {old!r}")
    page.reload()
    page.wait_for_selector("html.deck-ready.editing")

    # --- the slide list: Enter, Ctrl+D, Ctrl+C / Ctrl+V
    page.locator(".ws-row.current").click()
    count, before = len(files()), drawn()
    page.keyboard.press("Enter")
    wait_drawn(before)
    page.wait_for_function("!SlideOutline.pending()")
    expect(len(files()) == count + 1, "Enter in the slide list makes a new slide after this one")
    count, before = len(files()), drawn()
    page.keyboard.press("Control+d")
    wait_drawn(before)
    wait_drawn(before)
    expect(len(files()) == count + 1 and len(set(files())) == len(files()), "Ctrl+D duplicates the slide into a file of its own")
    count, before = len(files()), drawn()
    # (In Firefox the page's selection is still in the slide typed in above, where it sends copy and paste.)
    page.keyboard.press("Control+c")
    page.keyboard.press("Control+v")
    wait_drawn(before)
    expect(len(files()) == count + 1 and len(set(files())) == len(files()), "Ctrl+C and Ctrl+V in the list paste a copy of the slide")
    page.locator(".ws-row.current").click(button="right")
    menu = page.locator(".ws-menu").inner_text()
    expect("Duplicate slide" in menu and "Duplicate as linked slide" in menu and "Paste as linked slides" in menu and "Remove or delete" in menu,
           f"the slide menu names copies and linked slides as Google does: {menu!r}")
    page.keyboard.press("Escape")
    page.locator(".ws-list").focus()
    page.keyboard.press("Delete")
    page.wait_for_selector(".edit-dialog, [data-choice]")
    said = page.locator("body").inner_text()
    expect("Remove from this presentation" in said, "Delete asks to remove from this presentation (not 'take out')")
    page.keyboard.press("Escape")

    # --- on the slide: Shift+click, Ctrl+A, the right-click menu, order, copy and paste
    page.evaluate(f"SlideDeck.go({files().index('examples/plain/slide.html')})")
    page.wait_for_function("document.querySelector('.edit-file') && document.querySelector('.edit-file').textContent.startsWith('examples/plain/slide.html')")
    present = "body > .reveal .slides section.present"
    page.locator(f"{present} h2").first.click(modifiers=["Shift"])
    page.locator(f"{present} p", has_text="Centred text").first.click(modifiers=["Shift"])
    expect(page.evaluate("SlideEditor.internal.selectedAt() >= 0") and page.locator(".edit-box.also").count() == 2, "Shift+click adds a second thing to the selection")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+a")
    expect(page.locator(".edit-box.also").count() >= 4, f"Ctrl+A chooses everything on the slide ({page.locator('.edit-box.also').count()})")
    page.keyboard.press("Escape")
    free = page.locator("body > .reveal .slides section.present p", has_text="Placed by hand")
    free.click(button="right")
    page.hover('.mb-menu.mb-context .mb-item[data-label="Arrange"]')
    page.wait_for_timeout(200)
    items = page.eval_on_selector_all(".mb-menu .mb-item", "(all) => all.map((b) => b.dataset.label)")
    expect({"Cut", "Copy", "Paste", "Bring to front", "Send to back", "Bring forward", "Send backward"} <= set(items), f"the right-click menu has the clipboard and the order: {items}")
    if fixture.ARGS.shots:
        page.screenshot(path=os.path.join(fixture.ARGS.shots, "context-menu.png"), clip={"x": 500, "y": 200, "width": 700, "height": 520})
    page.click('.mb-menu[data-depth="1"] .mb-item[data-label="Bring to front"]')
    page.keyboard.press("Control+s")
    page.wait_for_timeout(400)
    plain = open(os.path.join(work, "slides", "examples", "plain", "slide.html"), encoding="utf-8").read()
    things = [line.strip() for line in plain.split("<aside")[0].splitlines() if line.startswith("  <") and not line.startswith("   ")]
    expect(things and "Placed by hand" in things[-1] and "z-index" not in plain, f"Bring to front puts it last in the file, with no z-index: {things}")
    n_before = plain.count("Placed by hand")
    free = page.locator("body > .reveal .slides section.present p", has_text="Placed by hand").first
    free.click()
    page.keyboard.press("Escape") if page.evaluate("!!document.querySelector('.edit-typing')") else None
    page.evaluate("document.activeElement && document.activeElement.blur()")
    # (Events made here carry their DataTransfer as their own in Firefox, which empties a made event's clipboardData: SlideCore.pasteEvent.)
    page.evaluate("(() => { const d = new DataTransfer(), e = new ClipboardEvent('copy', { clipboardData: d, bubbles: true }); if (!e.clipboardData) Object.defineProperty(e, 'clipboardData', { value: d }); document.dispatchEvent(e); })()")
    page.evaluate("(() => { const d = new DataTransfer(); d.setData('text/plain', JSON.parse(localStorage.getItem('slide-deck-clip')).text); document.dispatchEvent(SlideCore.pasteEvent(d)); })()")
    page.keyboard.press("Control+s")
    page.wait_for_timeout(400)
    plain = open(os.path.join(work, "slides", "examples", "plain", "slide.html"), encoding="utf-8").read()
    expect(plain.count("Placed by hand") == n_before + 1, "a thing copied and pasted is there twice, the copy a little lower and to the right")

    # --- while typing: underline, Tab, several lines pasted
    bullet = page.locator("body > .reveal .slides section.present li", has_text="One idea per slide")
    bullet.click()
    bullet.click()
    page.wait_for_selector(".edit-typing")
    page.keyboard.press("End")
    page.keyboard.press("Tab")
    page.wait_for_timeout(200)
    expect(page.evaluate("!!document.querySelector('.edit-typing.level-2')"), "Tab in a bullet takes it one level in, and typing goes on")
    page.keyboard.press("Shift+Tab")
    page.wait_for_timeout(200)
    expect(page.evaluate("!!document.querySelector('.edit-typing') && !document.querySelector('.edit-typing.level-2')"), "Shift+Tab takes it out again")
    page.keyboard.press("End")
    page.evaluate("(() => { const d = new DataTransfer(); d.setData('text/plain', ' A\\nSecond pasted\\nThird pasted'); document.querySelector('.edit-typing').dispatchEvent(SlideCore.pasteEvent(d)); })()")
    page.wait_for_timeout(200)
    page.keyboard.down("Shift")
    page.keyboard.press("Home")
    page.keyboard.up("Shift")
    page.keyboard.press("Control+u")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+s")
    page.wait_for_timeout(400)
    plain = open(os.path.join(work, "slides", "examples", "plain", "slide.html"), encoding="utf-8").read()
    expect("<li>Second pasted</li>" in plain, f"several pasted lines become several bullets: {plain[:400]!r}")
    expect("<u>Third pasted</u>" in plain, "Ctrl+U underlines")

    # --- find and replace
    page.keyboard.press("Control+h")
    page.wait_for_selector(".ws-find")
    page.fill(".ws-find input[placeholder='Find']", "Second pasted")
    page.wait_for_selector(".ws-find .ws-hit")
    page.fill(".ws-find input[placeholder='Replace with']", "Replaced bullet")
    before = drawn()
    page.click(".ws-find button:has-text('Replace all')")
    wait_drawn(before)
    plain = open(os.path.join(work, "slides", "examples", "plain", "slide.html"), encoding="utf-8").read()
    expect("Replaced bullet" in plain and "Second pasted" not in plain, "Replace all changes the text in the slide file")
    # Ctrl+Z takes Replace all back, as PowerPoint does (review item 4).
    before = drawn()
    page.keyboard.press("Control+z")
    wait_drawn(before)
    plain = open(os.path.join(work, "slides", "examples", "plain", "slide.html"), encoding="utf-8").read()
    expect("Second pasted" in plain and "Replaced bullet" not in plain, f"Ctrl+Z did not take Replace all back: {plain[:300]!r}")
    # A change of theme too: drawn in place in the new theme (retheme-check), and Ctrl+Z puts the old one back.
    theme_was = deck.load("check").get("theme")
    page.evaluate("SlidePanel.open('themes')")
    other = page.locator(".sp-card:not(.on):not(.sp-current)").first
    shown_was = page.evaluate("document.documentElement.dataset.theme")
    other.click()
    page.wait_for_function(f"document.documentElement.dataset.theme !== '{shown_was}'", timeout=10000)
    changed = deck.load("check").get("theme")
    page.keyboard.press("Control+z")
    page.wait_for_function(f"document.documentElement.dataset.theme === '{shown_was}'", timeout=10000)
    expect(changed != theme_was and deck.load("check").get("theme") == theme_was, f"Ctrl+Z did not put the theme back: {theme_was} → {changed} → {deck.load('check').get('theme')}")

    # --- the presenter view: white screen, a slide by its number
    sv = s.new_page(viewport=(1300, 800))
    sv.goto(f"{base}/presenter/?talk=check")
    sv.wait_for_selector(".present-view")
    sv.wait_for_function("document.querySelector('.pv-count') && document.querySelector('.pv-count').textContent.startsWith('1 /')")
    sv.locator(".present-view").focus()
    sv.keyboard.press("w")
    expect(sv.evaluate("document.querySelector('.present-view').classList.contains('pv-whitened')"), "W makes the audience's screen white")
    sv.keyboard.press("w")
    expect(not sv.evaluate("document.querySelector('.present-view').classList.contains('pv-blanked')"), "W again brings the slide back")
    sv.keyboard.press("3")
    expect("Go to slide 3" in sv.locator(".pv-jump").inner_text(), "a number typed is shown")
    fixture.shot(sv, "speaker-view-jump")
    sv.keyboard.press("Enter")
    sv.wait_for_function("document.querySelector('.pv-count').textContent.startsWith('3 /')", timeout=5000)
    expect(True, "number and Enter go to that slide")
    sv.keyboard.press("Escape")
    sv.wait_for_timeout(400)
    expect(sv.locator(".pv-jump").is_hidden() and sv.locator(".pv-ask").is_hidden() and sv.locator(".present-view").count() == 1
           and sv.evaluate("document.querySelector('.pv-count').textContent").startswith("3 /"), "Esc with nothing to put away does nothing and says nothing")
    moving_keys(s, base, work, sv)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
