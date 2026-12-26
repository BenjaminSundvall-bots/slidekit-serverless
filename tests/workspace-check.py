#!/usr/bin/env python3
"""Try the editor page (/editor/?talk=<name>) and the presenter page it shows while a talk is
presented: the outline at the left with its changes of order, chapters and hidden slides, the
panel at the right, Present.

A fixture library is made in a temporary git repository and the server is pointed at it
(SLIDE_DECK_HOME), so nothing here changes a real slide. Every change made in the outline
must be written to the presentation file as one commit, and must be shown without the page
being loaded again. Run by `./slide check --browser`.

usage: workspace-check.py [--shots DIR]
"""
import json
import re
import os
import subprocess
import sys
import urllib.request

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


LINK = "examples/maths/slide.html"  # One slide that both talks show.


def setup(work):
    deck.add_reference("fights", LINK)
    with open(os.path.join(work, ".gitignore"), "w", encoding="utf-8") as f:
        f.write(".cache/\n" + deck.THUMBS_IGNORE + deck.EXPORTS_IGNORE)  # as a library of one's own has it: the cache, pictures and exports are not history


def main():
    link = LINK
    # (explicit saves: unsaved steps, Discard; and the speaker view with its "next" preview: saving by itself and the filmstrip have checks of their own)
    s = fixture.session(setup=setup, prefs={"editor.autosave": False, "presenter.strip": False,
                                            "keys.outline.hide": ["H"]},  # (no key by default since review item 3; the list's keys are tried with one)
                        viewport=(1280, 720))
    page, base, work, scratch = s.page, s.base, s.work, s.scratch
    git = lambda *arguments: fixture.git(work, *arguments)  # noqa: E731
    env = {**os.environ, "SLIDE_DECK_HOME": work}
    commits = lambda: int(git("rev-list", "--count", "HEAD"))  # noqa: E731
    last = lambda: git("log", "-1", "--format=%B").strip()  # noqa: E731  (the subject is short and machine-like; what was done is in the body)
    fetch = lambda path: json.load(urllib.request.urlopen(base + path))  # noqa: E731
    context = page.context
    asked, answers = [], []
    page.on("request", lambda r: asked.append(r.url))
    page.on("dialog", lambda d: d.accept(answers.pop(0)) if d.type == "prompt" and answers else d.accept())
    state = lambda: page.evaluate("SlideEditor.state()")  # noqa: E731
    here = lambda: page.evaluate("SlideDeck.deck.slides[SlideDeck.here()].file")  # noqa: E731
    titles = lambda: page.locator(".ws-chapter .ws-title").all_inner_texts()  # noqa: E731

    def ready():
        page.wait_for_selector("html.deck-ready.editing")
        page.wait_for_selector(".ws-list .ws-row.current, .ws-list .ws-chapter.current")  # (a slide, or a section selected)

    def after(act, said=None, count=1):
        """Does something that changes the talk's files and waits until the page shows it:
                in place, without being loaded again."""
        before = commits()
        drawn = page.evaluate("(window.__same = true, SlideOutline.drawn())")
        act()
        page.wait_for_function("(n) => window.SlideOutline && SlideOutline.drawn() > n", arg=drawn)
        ready()
        expect(page.evaluate("window.__same === true"), f"the page was loaded again after {said or 'a change'}")
        told = page.locator(".edit-toast").inner_text() if page.locator(".edit-toast:not([hidden])").count() else ""
        # (Exactly one commit per change; its words are the version history's own, checked by history-check.)
        expect(commits() == before + count,
               f"expected {count} commit(s) saying {said!r}; there are {commits() - before}, the last: {last()!r}; the page said {told!r}")

    # Showing a talk does not load the editor; opening it in the picker goes to the editor page.
    page.goto(base + "/presentations/check/")
    page.wait_for_selector("html.deck-ready")
    expect(not any("workspace" in url or "editor.js" in url for url in asked), "showing a talk fetched the editor's files")
    page.add_init_script(fixture.LIST_VIEW)  # (the List's rows; Grid is the default)
    page.goto(base + "/")
    page.wait_for_selector("tr.talk")
    opens = page.evaluate("[...document.querySelectorAll('tr.talk .actions a.primary')].map((a) => a.getAttribute('href'))")
    expect(opens and all(href.startswith("/editor/?talk=") for href in opens), f"the library page's Open goes to {opens}")
    # The address the editor had before it was a page of its own still leads to it.
    page.goto(base + "/presentations/check/?edit")
    ready()
    expect("/editor/?talk=check" in page.url, f"the old ?edit address leads to {page.url}")
    page.goto(base + "/editor/?talk=check")
    ready()
    seen = page.evaluate("""() => ({ rows: document.querySelectorAll('.ws-row').length, on: SlideEditor.state().on,
              list: document.querySelector('.ws-list').getBoundingClientRect().width,
              stage: (() => { const box = document.querySelector('body > .reveal').getBoundingClientRect(); return box.left >= 200 && box.top >= 104 && box.right <= innerWidth && box.bottom <= innerHeight && Math.abs(box.width / box.height - 16 / 9) < 0.01; })(),
              bar: document.querySelector('.edit-bar').getBoundingClientRect().height, pictures: document.querySelectorAll('.ws-thumb .slide-copy').length,
              row: (() => { const box = document.querySelector('.edit-context').getBoundingClientRect(); return [box.left, box.top, box.right, box.height]; })(),
              inBar: document.querySelectorAll('.edit-bar .tb-context').length,
              back: document.querySelector('.ws-back').getAttribute('href'), talk: document.querySelector('.ws-talk').textContent,
              present: !!document.querySelector('.ws-present'), controls: getComputedStyle(document.querySelector('.deck-controls')).display })""")
    expect(seen["rows"] == 16 and seen["on"] and seen["list"] == 200 and seen["stage"] and seen["bar"] == 64, f"the editor page: {seen}")
    # The tools for what is selected are a row of their own under the bar, over the room for the slide.
    expect(seen["row"] == [0, 64, 1280, 40] and seen["inBar"] == 0, f"the row of tools under the bar: {seen['row']}, {seen['inBar']} in the bar")
    expect(seen["back"] == "/" and "Examples" in seen["talk"] and seen["present"] and seen["controls"] == "none", f"the editor page's bar: {seen}")
    # The mark at the top left rests as the slide (its bullet small) and winks under the pointer, then is a slide again.
    bullet = lambda: float(page.evaluate("document.querySelector('.ws-back svg circle').getAttribute('r')"))  # noqa: E731
    rest = bullet()
    page.hover(".ws-back")
    page.wait_for_timeout(450)
    over = bullet()
    page.mouse.move(640, 500)
    page.wait_for_timeout(450)
    expect(rest == 2.6 and over == 3.5 and bullet() == 2.6, f"the mark rests as a slide and is the face under the pointer: {rest}, {over}, then {bullet()}")
    page.wait_for_function("document.querySelectorAll('.ws-thumb .slide-copy').length === 16")
    expect(titles() == ["Layouts", "Video", "Code, maths and steps"], f"the list's chapters: {titles()}")
    if fixture.ARGS.shots:
        page.locator(".ws-row").nth(3).click()
        page.wait_for_function("SlideEditor.state().file.endsWith('two-col/slide.html')")
        page.wait_for_timeout(300)

    # Choosing: a click, and the arrows when the list has the focus.
    page.locator(".ws-row").nth(2).click()
    page.wait_for_function("SlideEditor.state().file.endsWith('plain/slide.html')")
    page.keyboard.press("ArrowDown")
    page.wait_for_function("SlideEditor.state().file.endsWith('two-col/slide.html')")
    expect(page.locator(".ws-row.current").get_attribute("data-i") == "3", "the arrows in the list do not choose the next slide")
    page.keyboard.press("ArrowUp")
    page.wait_for_function("SlideEditor.state().file.endsWith('plain/slide.html')")

    # The layout gallery: every layout's areas as plain boxes. Pointing at one shows the slide that way without changing anything.
    two_col = os.path.join(work, "slides", "examples", "two-col", "slide.html")
    page.locator(".ws-row").nth(3).click()
    page.wait_for_function("SlideEditor.state().file.endsWith('two-col/slide.html')")
    kept, on_disk = state()["text"], open(two_col, encoding="utf-8").read()
    page.locator('[data-tool="layout"]').click()
    page.wait_for_selector(".edit-gallery .sp-card")
    tiles = page.evaluate("""[...document.querySelectorAll('.edit-gallery .sp-card')].map((t) => [t.dataset.layout, t.classList.contains('on'), t.textContent.includes('Text on the left'),
              [...t.querySelectorAll('.layout-pic > i')].map((a) => a.className)])""")
    expect(len(tiles) == page.evaluate("SlideEditor.host.layouts().length") >= 6 and not any(t[2] for t in tiles) and [t[0] for t in tiles if t[1]] == ["two-col"] and ["two-col", True, False, ["lt-heading", "", ""]] in tiles,
           f"the gallery's tiles: {tiles}")
    look = lambda: page.evaluate("document.querySelector('body > .reveal .slides > section.present').className")  # noqa: E731
    # Its tiles: the current one lit and focused, five columns of one width, each name centred under its picture.
    grid = page.evaluate("""(() => { const cards = [...document.querySelectorAll('.edit-gallery .sp-card')], first = cards[0].getBoundingClientRect().top;
      const row = cards.filter((c) => Math.round(c.getBoundingClientRect().top) === Math.round(first)).map((c) => Math.round(c.getBoundingClientRect().width));
      const off = cards.map((c) => { const r = c.getBoundingClientRect(), n = c.querySelector('.sp-card-name').getBoundingClientRect(), p = c.querySelector('.layout-pic').getBoundingClientRect();
        return Math.max(Math.abs((n.left + n.right) / 2 - (r.left + r.right) / 2), Math.abs((p.left + p.right) / 2 - (r.left + r.right) / 2)); });
      return { row, widths: [...new Set(cards.map((c) => Math.round(c.getBoundingClientRect().width)))], off: Math.max(...off),
               focused: document.activeElement.dataset.layout, align: getComputedStyle(cards[0].querySelector('.sp-card-name')).textAlign }; })()""")
    expect(len(grid["row"]) == 5 and len(grid["widths"]) == 1 and grid["off"] <= 1 and grid["align"] == "center" and grid["focused"] == "two-col",
           f"the gallery's tiles: five columns of one width, pictures and names centred, the slide's own layout focused: {grid}")
    # (a tile's border against the accent, as the page computes it)
    border = lambda name: page.evaluate("""(name) => { const e = document.createElement('i'); e.style.color = 'var(--ui-accent)'; document.querySelector('.edit-gallery').append(e);
      const want = getComputedStyle(e).color; e.remove(); const c = getComputedStyle(document.querySelector(`.edit-gallery .sp-card[data-layout="${name}"]`));
      return [c.borderTopColor === want, c.backgroundColor, c.borderTopColor, want]; }""", name)  # noqa: E731
    page.locator(".edit-gallery .sp-card[data-layout=statement]").hover()
    page.wait_for_function("document.querySelector('body > .reveal .slides > section.present').classList.contains('statement')")
    lit = border("statement")
    expect(lit[0] and lit[1] not in ("rgba(0, 0, 0, 0)", "transparent"), f"the tile pointed at is lit: the accent border, tinted: {lit}")
    s.shot("layout-gallery")
    expect("statement" in look() and "two-col" not in look() and state()["text"] == kept and not state()["dirty"] and state()["steps"] == 1
           and open(two_col, encoding="utf-8").read() == on_disk, f"pointing at a layout: the slide is {look()!r}, the text {'changed' if state()['text'] != kept else 'kept'}")
    page.locator(".ws-talk").hover()
    fixture.until(lambda: "statement" not in look(), 2)  # (the picker's moment before a look goes)
    expect("two-col" in look() and "statement" not in look(), f"moving away from the gallery left the slide as {look()!r}")
    # With the keys: arrows go from tile to tile and show each, Esc puts everything back.
    # (Two tiles on from Two columns, whichever layouts the gallery has.)
    tiles = page.evaluate("[...document.querySelectorAll('.edit-gallery .sp-card[data-layout]')].map((t) => t.dataset.layout)")
    two_on = tiles[tiles.index("two-col") + 2] if "two-col" in tiles and tiles.index("two-col") + 2 < len(tiles) else "blank"
    page.keyboard.press("ArrowRight")
    page.keyboard.press("ArrowRight")
    fixture.until(lambda: two_on in look().split(), 2)
    seen = look()
    # ↓ a row of five on, lit and shown; ↑ back to the same tile.
    below = tiles[tiles.index(two_on) + 5] if tiles.index(two_on) + 5 < len(tiles) else None
    if below:
        page.keyboard.press("ArrowDown")
        fixture.until(lambda: below in look().split(), 2)
        down = [look(), page.evaluate("document.activeElement.dataset.layout"), border(below)[0]]
        page.keyboard.press("ArrowUp")
        fixture.until(lambda: two_on in look().split(), 2)
        expect(below in down[0].split() and down[1] == below and down[2] and two_on in look().split() and page.evaluate("document.activeElement.dataset.layout") == two_on,
               f"↓ goes a row of five on and shows it, lit, ↑ back: {below} {down}, then {look()!r}")
    page.keyboard.press("Escape")
    expect(two_on in seen.split() and "two-col" in look() and page.locator(".edit-gallery").count() == 0 and state()["text"] == kept and not state()["dirty"],
           f"arrow keys in the gallery showed {seen!r}; after Esc the slide is {look()!r}")
    expect(page.evaluate("document.activeElement.dataset.tool") == "layout", "Esc gives the focus back to the Layout button")
    # A click takes the layout: one step, undone by Ctrl+Z, saved with the slide like any change.
    page.locator('[data-tool="layout"]').click()
    page.locator(".edit-gallery .sp-card[data-layout=statement]").click()
    expect('class="statement">' in state()["text"] and state()["dirty"] and state()["steps"] == 2 and "statement" in look()
           and page.locator(".edit-gallery").count() == 0 and open(two_col, encoding="utf-8").read() == on_disk, "a click on a tile did not take the layout as one unsaved step")
    page.locator('[data-tool="undo"]').click()
    expect(state()["text"] == kept and not state()["dirty"] and "two-col" in look(), "Undo did not take the layout back")

    # The speaker notes: a strip under the slide, in the Slide focus.
    maths = os.path.join(work, "slides", "examples", "maths", "slide.html")
    original = open(maths, encoding="utf-8").read()
    page.locator(".ws-row").nth(11).click()
    page.wait_for_function("SlideEditor.state().file.endsWith('maths/slide.html')")
    box = lambda selector: page.locator(selector).first.bounding_box()  # noqa: E731
    stage, notes = box("body > .reveal"), box(".edit-notes")
    expect(notes["y"] >= stage["y"] + stage["height"] and abs(notes["x"] - 200) <= 1 and abs(notes["x"] + notes["width"] - (1280 - 68)) <= 1 and notes["height"] >= 70
           and abs(stage["width"] / stage["height"] - 16 / 9) < 0.02 and "Speaker notes" in (page.locator(".edit-notes .notes-area").get_attribute("aria-label") or ""),  # (the strip's head is hidden in the familiar layout: the grey words say it)
           f"the speaker notes are not under the slide: slide {stage}, notes {notes}")
    if fixture.ARGS.shots:
        page.wait_for_timeout(300)
        s.shot("focus-slide")
    # A slide without notes says so in grey, which is no text: typing takes it away, and it is never written.
    grey = page.evaluate("(() => { const a = document.querySelector('.edit-notes .notes-area'); return [a.classList.contains('empty'), getComputedStyle(a, '::before').content]; })()")
    expect(grey == [True, '"Click to add speaker notes"'] and "click to add" not in state()["text"], f"empty notes show {grey}")
    fresh = [deck.starter(layout, "A title") for layout in ("plain", "title", "section", "two-col", "statement", "blank")]
    with open(os.path.join(deck.ROOT, "templates", "title.html"), encoding="utf-8") as f:
        fresh.append(f.read())
    expect(not any('class="notes"' in text for text in fresh), "a new slide comes with speaker notes")
    page.locator(".edit-notes .notes-area").click()
    page.keyboard.type("Ask who remembers this.")
    expect(not page.evaluate("document.querySelector('.edit-notes .notes-area').classList.contains('empty')"), "the grey words stay while notes are typed")
    page.wait_for_function("SlideEditor.state().text.includes('Ask who remembers this.')")
    squeeze = lambda text: re.sub(r"\s+", "", text)  # noqa: E731  (the notes go inside the section, on a line of their own)
    expect(squeeze(state()["text"].replace('<aside class="notes">Ask who remembers this.</aside>', '', 1)) == squeeze(original) and '<aside class="notes">Ask who remembers this.</aside>' in state()["text"], "typing speaker notes under the slide changed more than the notes")
    # The slide above the notes is edited as always, and that keeps what was just written.
    page.keyboard.down("Shift")  # Shift+click selects text without starting to type in it
    page.mouse.click(*[box(".present h2")[k] + 20 for k in ("x", "y")])
    page.keyboard.up("Shift")
    expect(state()["selected"] == "h2", f"with the notes written a click on the slide selects {state()['selected']!r}")
    page.locator(".edit-mode [data-mode=manual]").click(force=True)
    expect("position:absolute" in state()["text"] and "Ask who remembers this." in state()["text"], "a change on the slide took back what was written in the notes")
    page.keyboard.press("Control+z")
    # The notes fold away, and the slide takes the room; the fold is remembered.
    page.locator(".ws-notes-toggle").click()
    folded = box("body > .reveal")
    expect(folded["height"] > stage["height"] and page.locator(".edit-notes .notes-area").is_hidden(), "folding the notes does not give the slide their room")
    page.locator(".ws-notes-toggle").click()
    # The strip's top edge is dragged for its height, between one line and half of the room;
    # a double-click folds it and opens it again at that height, which this browser remembers.
    def drag_notes(to_y):
        top = box(".notes-grip")
        page.mouse.move(top["x"] + top["width"] / 2, top["y"] + top["height"] / 2)
        page.mouse.down()
        page.mouse.move(top["x"] + top["width"] / 2, to_y, steps=4)
        page.mouse.up()
        return box(".edit-notes")["height"]
    before = box(".edit-notes")["height"]
    expect(page.locator(".notes-grip").evaluate("(g) => getComputedStyle(g).cursor") == "row-resize", "the notes' top edge does not show that it can be dragged")
    taller = drag_notes(720 - before - 100)
    smaller_slide = box("body > .reveal")
    expect(abs(taller - before - 100) <= 3 and smaller_slide["height"] < stage["height"] and smaller_slide["y"] + smaller_slide["height"] <= box(".edit-notes")["y"],
           f"dragging the notes' edge up 100 px made them {before} → {taller} px high, the slide {smaller_slide}")
    most, least = drag_notes(60), drag_notes(715)
    expect(abs(most - (720 - 104) / 2) <= 2 and abs(least - 44) <= 2, f"the notes' height runs from {least} to {most} px, not from one line to half of the room")
    drag_notes(720 - 200)
    page.locator(".notes-grip").dblclick()
    expect(page.locator(".edit-notes .notes-area").is_hidden() and box("body > .reveal")["height"] > smaller_slide["height"], "a double-click on the notes' edge does not fold them")
    page.locator(".notes-grip").dblclick()
    remembered = page.evaluate("JSON.parse(localStorage.getItem('slide-deck-texts'))")
    expect(abs(box(".edit-notes")["height"] - 200) <= 2 and remembered.get("height") == 200 and not remembered.get("folded"),
           f"the notes did not open again at the height they had, or it was not remembered: {box('.edit-notes')['height']}, {remembered}")
    drag_notes(720 - before)
    # The code pane shows the same unsaved text, beside the slide when asked to; the notes strip stays; where it goes and its width are remembered.
    page.keyboard.press("Control+/")  # (View → Code; no button in the bar since the familiar layout)
    page.wait_for_function("SlideEditor.state().coding")
    if page.locator(".ws-tabs .ws-orient:text('Beside')").is_visible():
        page.click(".ws-tabs .ws-orient:text('Beside')")
    expect(page.locator(".code-area").input_value() == state()["text"] and "Ask who remembers" in state()["text"] and state()["dirty"]
           and page.locator(".edit-notes:not([hidden])").count() == 1 and abs(box(".edit-code")["width"] - page.evaluate("Math.round(Math.max(280, Math.min(innerWidth - 268 - 240, (innerWidth - 268) * 0.36)))")) <= 1,
           f"the code pane does not show the text as it stands, unsaved, beside the slide with the notes: {box('.edit-code')}")
    first = box(".edit-code")["width"]
    grip = box(".ws-divider")
    page.mouse.move(grip["x"] + 3, 400)
    page.mouse.down()
    page.mouse.move(grip["x"] - 100, 400, steps=4)
    page.mouse.up()
    wide = box(".edit-code")["width"]
    expect(abs(wide - (first + 100)) <= 4 and box("body > .reveal")["x"] + box("body > .reveal")["width"] <= box(".edit-code")["x"], f"dragging the panel's edge gave a width of {wide}")
    page.keyboard.press("Control+s")
    page.wait_for_function("SlideEditor.state().asking")  # the slide is shared with the other talk: saving asks, as in every view
    page.locator(".edit-dialog button", has_text="Save for all").click()
    page.wait_for_function("!SlideEditor.state().dirty")
    expect(squeeze(open(maths, encoding="utf-8").read().replace('<aside class="notes">Ask who remembers this.</aside>', "", 1)) == squeeze(original) and "Ask who remembers this." in open(maths, encoding="utf-8").read(),
           "saving from the Code tab did not write the notes as one commit")
    page.reload()
    ready()
    page.wait_for_function("SlideEditor.state().coding")
    expect(abs(box(".edit-code")["width"] - wide) <= 1 and state()["file"].endswith("maths/slide.html"), "the open tab or the panel's width was not remembered")
    expect(not page.evaluate("document.body.classList.contains('reveal-scroll')"), "the narrow slide beside a wide panel was turned into reveal.js's scrolling view")
    page.locator(".ws-code-close").click()
    page.wait_for_function("!SlideEditor.state().coding")
    expect(abs(box("body > .reveal")["width"] - stage["width"]) <= 2 and page.locator(".ws-tabs:not([hidden])").count() == 0,
           f"closing the panel does not give the slide the room back: {box('body > .reveal')['width']} px wide, {stage['width']} before")
    page.evaluate("localStorage.removeItem('slide-deck-panel')")

    # Present (F5): the talk opens in a window of its own and this tab becomes the speaker view.
    def present(act):
        with context.expect_page() as opened:
            act()
        shown = opened.value
        shown.wait_for_selector("html.deck-ready")
        page.wait_for_selector("iframe.ws-presenter")
        speaker().wait_for_selector(".present-view")
        speaker().wait_for_function("window.SlidePresenter && SlidePresenter.state().attached")
        return shown

    # The speaker view is the viewer's cockpit (?present), in a frame over the editor.
    speaker = lambda: next(f for f in page.frames if "?present" in f.url)  # noqa: E731

    count_is = lambda n: speaker().wait_for_function("(n) => document.querySelector('.pv-count') && document.querySelector('.pv-count').textContent.startsWith(n + ' /')", arg=str(n))  # noqa: E731
    audience = present(lambda: page.keyboard.press("Shift+F5"))  # from this slide; F5 starts at the first
    count_is(12)
    # (The tab's icon, viewer/index.html's /core/icons/present.*, is the viewer's own: Firefox lists its fetch, Chromium does not.
    # core/sanitize.js is the viewer's own too: every page that draws slides cleans them first.)
    fetched_there = audience.evaluate("performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /editor|workspace|manuscript|code\\.js|\\/presenter\\/|\\/handout\\/|\\/library\\/|\\/core\\//.test(n) && !/\\/core\\/(icons\\/present\\.|sanitize\\.js)/.test(n))")
    # The audience's window is clean: no bar, no marking strip; the controls are in the speaker view.
    there = audience.evaluate("({ h: Reveal.getIndices().h, bar: document.querySelectorAll('.deck-controls').length, strip: document.querySelectorAll('.deck-annotate').length, search: location.search })")
    expect(there == {"h": 11, "bar": 0, "strip": 0, "search": "?audience"} and fetched_there == [],
           f"the audience's window: {there}, fetched {fetched_there}")
    said = speaker().locator(".pv-notes").inner_html()
    fetched_here = speaker().evaluate("performance.getEntriesByType('resource').map((r) => new URL(r.name).pathname).filter((n) => /\\.(js|css)$/.test(n))")
    # The cockpit is the viewer's page in its Present mode: the page's own files (deck.js draws nothing there), then the cockpit's.
    # (chrome-user.css is fetched again when a preference changes, here the Code panel closed just before: once is what counts.)
    # (The pen's bar is core/bar.js's, with the menu, the registry and the icons it is drawn from.)
    expect(sorted(set(fetched_here)) == ["/core/bar.js", "/core/chrome-user.css", "/core/chrome.css", "/core/core.js", "/core/fuzzy.js", "/core/icons.js", "/core/menu.js", "/core/registry.js", "/core/sanitize.js", "/theme/deck.css", "/theme/deck.js", "/theme/markbar.js",
                                    "/vendor/reveal.js/dist/reset.css", "/vendor/reveal.js/dist/reveal.css", "/vendor/reveal.js/dist/reveal.js",
                                    "/viewer/preflight.js", "/viewer/present.css", "/viewer/present.js", "/viewer/shell.css", "/viewer/shell.js", "/viewer/viewer.js"], f"the cockpit fetched {fetched_here}")
    expect("Ask who remembers this." in said and "<details" in said and "Why the square" in said and said.index("Ask who") < said.index("<details"),
           f"the speaker view's notes: {said[:200]!r}")
    expect(speaker().locator(".pv-now").count() == 1 and speaker().locator(".pv-next").count() == 1 and ":" in speaker().locator(".pv-clock").inner_text()
           and speaker().evaluate("document.activeElement.classList.contains('present-view')") and page.evaluate("document.activeElement.classList.contains('ws-presenter')"),
           "the speaker view lacks the current slide, the next one or the clock, or does not have the keys")
    # The notes get more room: the side's edge and the edge above the notes are dragged, A− and A+ size the type.
    sp = speaker()
    sbox = lambda selector: sp.locator(selector).first.bounding_box()  # noqa: E731
    notes_size = lambda: sp.locator(".pv-notes").evaluate("(n) => parseFloat(getComputedStyle(n).fontSize)")  # noqa: E731
    side, high, size = sbox(".pv-side"), sbox(".pv-notes")["height"], notes_size()
    sp.locator(".pv-size", has_text="A+").click()
    sp.locator(".pv-size", has_text="A+").click()
    expect(notes_size() > size + 4 and sp.evaluate("document.activeElement.classList.contains('present-view')"), f"A+ made the notes {size} → {notes_size()} px, or took the keys")
    edge = sbox(".pv-grip-side")
    page.mouse.move(edge["x"] + 4, 400)
    page.mouse.down()
    page.mouse.move(edge["x"] - 96, 400, steps=4)
    page.mouse.up()
    wider = sbox(".pv-side")
    expect(abs(wider["width"] - side["width"] - 100) <= 4, f"dragging the side's edge made it {side['width']} → {wider['width']} px wide")
    between, high = sbox(".pv-grip-next"), sbox(".pv-notes")["height"]  # the wider side shows a larger next slide
    page.mouse.move(between["x"] + between["width"] / 2, between["y"] + 7)
    page.mouse.down()
    page.mouse.move(between["x"] + between["width"] / 2, between["y"] - 80, steps=4)
    page.mouse.up()
    roomier = sbox(".pv-notes")["height"]
    expect(roomier > high + 60, f"dragging the edge above the notes gave them {high} → {roomier} px")
    sp.locator(".pv-grip-next").dblclick()
    expect(sp.locator(".pv-next").is_hidden() and sbox(".pv-notes")["height"] > roomier + 100, "a double-click above the notes does not fold the next slide away")
    kept_room = page.evaluate("JSON.parse(localStorage.getItem('slide-deck-speaker'))")
    expect(kept_room.get("folded") is True and kept_room.get("font", 0) > 19 and kept_room.get("side", 0) > 400, f"the speaker view's room is not remembered: {kept_room}")
    sp.locator(".pv-grip-next").dblclick()
    sp.locator(".pv-grip-side").dblclick()
    page.evaluate("localStorage.removeItem('slide-deck-speaker')")
    sp.locator(".present-view").focus()
    frame_at = lambda part, skip="": next(f for f in page.frames if part in f.url and (not skip or skip not in f.url)).evaluate("Reveal.getIndices().h")  # noqa: E731
    # Keys pressed in the speaker view steer the audience's window, and the other way round.
    page.keyboard.press("ArrowRight")
    audience.wait_for_function("Reveal.getIndices().h === 12")
    count_is(13)
    page.wait_for_timeout(300)
    expect(frame_at("relay") == 12 and frame_at("receiver", "relay") == 13, f"the previews are at {frame_at('relay')} and {frame_at('receiver', 'relay')}, not 12 and 13")
    page.wait_for_timeout(700)  # for 0.6 s after a key of its own the preview takes no state from outside, which would be its own echo
    audience.keyboard.press("ArrowLeft")
    count_is(12)
    # The speaker view is the cockpit: its bar holds every control, always shown.
    lead = next(f for f in page.frames if "relay" in f.url)
    wanted = ["prev", "next", "chapter-up", "chapter-down", "overview", "blank", "white", "clock", "reset", "window", "teleprompter"]  # (the Checklist is a button at the top right, with the keys, ?, are in the bar along the top, shared with Study mode; the Pen's tools are over the slide on show)
    shown_tools = sp.evaluate("[...document.querySelectorAll('.pv-bar [data-tool]')].filter((b) => b.offsetWidth > 0).map((b) => b.dataset.tool)")
    expect(shown_tools == wanted and sp.locator(".pv-bar .pv-end").is_visible(), f"the speaker view's bar has {shown_tools}")
    expect(sbox(".pv-bar")["height"] <= 60, f"the speaker view's bar takes two lines at 1280 px: {sbox('.pv-bar')['height']} px high")
    sp.locator('[data-tool="next"]').click()
    audience.wait_for_function("Reveal.getIndices().h === 12")
    sp.locator('[data-tool="prev"]').click()
    audience.wait_for_function("Reveal.getIndices().h === 11")
    count_is(12)
    expect(sp.evaluate("document.activeElement.classList.contains('present-view')"), "a click on the bar took the keys from the speaker view")
    # Chapters: the chapter after, then back; the overview opens in the speaker view only.
    sp.locator('[data-tool="chapter-down"]').click()
    audience.wait_for_function("Reveal.getIndices().h > 11")
    moved = audience.evaluate("Reveal.getIndices().h")
    expect(lead.evaluate("Reveal.getIndices().h") == moved and lead.evaluate("SlideDeck.slide(%d) === Reveal.getCurrentSlide()" % moved), f"the chapter after is not shown alike: {moved}")
    sp.locator('[data-tool="chapter-up"]').click()
    audience.wait_for_function("(at) => Reveal.getIndices().h < at", arg=moved)
    sp.locator('[data-tool="overview"]').click()
    lead.wait_for_function("SlideDeck.overview.isOpen()")
    sp.wait_for_selector('[data-tool="overview"].on')
    expect(not audience.evaluate("Reveal.isOverview() || !!document.querySelector('.deck-overview')"), "the overview opened in the audience's window too")
    sp.locator('[data-tool="overview"]').click()
    lead.wait_for_function("!SlideDeck.overview.isOpen()")
    lead.evaluate("Reveal.slide(11)")
    audience.wait_for_function("Reveal.getIndices().h === 11")
    count_is(12)
    # Drawing: a tool from the Pen's tools under the slide, a line drawn on the large preview, and the audience sees it.
    over = sbox(".pv-now")
    page.mouse.move(over["x"] + over["width"] / 2, over["y"] + over["height"] / 2)
    sp.wait_for_function("getComputedStyle(document.querySelector('.pv-pen')).visibility === 'visible'", timeout=5000)
    sp.locator('[data-tool="pen"]').click()
    sp.wait_for_function("SlidePresenter.state().marking.tool === 'pen'")
    sp.locator('[data-tool="colour-4"]').click()
    sp.wait_for_function("SlidePresenter.state().marking.colour === 4")
    surface = sbox(".pv-now")
    page.mouse.move(surface["x"] + surface["width"] * 0.3, surface["y"] + surface["height"] * 0.4)
    page.mouse.down()
    page.mouse.move(surface["x"] + surface["width"] * 0.6, surface["y"] + surface["height"] * 0.6, steps=8)
    page.mouse.up()
    try:
        audience.wait_for_function("document.querySelectorAll('.reveal .slides section.present .deck-marks [data-mark]').length === 1", timeout=5000)
        drawn = audience.evaluate("document.querySelector('.reveal .slides section.present .deck-marks [data-mark] path').getAttribute('stroke')")
    except Exception:
        drawn = None
    expect(drawn == "#1e6fff", f"a line drawn on the speaker view's preview reached the audience as {drawn!r}")
    expect(audience.locator(".deck-annotate").count() == 0 and lead.locator(".deck-annotate").count() == 0, "a marking strip appeared in the audience's window or the preview")
    if fixture.ARGS.shots:
        page.wait_for_timeout(500)
        s.shot("present")
    sp.locator('[data-tool="undo"]').click()
    audience.wait_for_function("document.querySelectorAll('.reveal .slides section.present .deck-marks [data-mark]').length === 0")
    sp.locator('[data-tool="pen"]').click()
    sp.wait_for_function("SlidePresenter.state().marking.tool === null")
    # A black screen for the audience: the button, B in the speaker view, and B in the audience's window are one switch.
    sp.locator('[data-tool="blank"]').click()
    audience.wait_for_function("Reveal.isPaused()")
    expect(sp.evaluate("SlidePresenter.state().blank") and sp.locator(".pv-black").is_visible() and not lead.evaluate("Reveal.isPaused()"),
           "the black screen is not shown as such in the speaker view, or the preview went black too")
    sp.locator(".present-view").focus()
    page.keyboard.press("b")
    audience.wait_for_function("!Reveal.isPaused()")
    audience.keyboard.press("b")
    sp.wait_for_function("SlidePresenter.state().blank")
    page.keyboard.press("b")
    audience.wait_for_function("!Reveal.isPaused()")
    sp.wait_for_function("!SlidePresenter.state().blank")
    # The clock: paused, it stands; reset, it starts from 0:00. The audience's pointer hides once it rests.
    audience.mouse.move(200, 200)
    sp.locator('[data-tool="clock"]').click()
    stood = sp.evaluate("SlidePresenter.state().clock")
    page.wait_for_timeout(2300)
    expect(sp.evaluate("SlidePresenter.state().stopped") and sp.evaluate("SlidePresenter.state().clock") == stood, "the paused clock went on")
    expect(audience.evaluate("document.documentElement.classList.contains('deck-idle') && getComputedStyle(document.body).cursor === 'none'"),
           "the pointer stays on the audience's screen while it rests")
    sp.locator('[data-tool="reset"]').click()
    sp.locator('[data-tool="clock"]').click()
    expect(sp.evaluate("SlidePresenter.state().clock") <= 1 and not sp.evaluate("SlidePresenter.state().stopped"), "the clock did not start again from 0:00")
    sp.locator('[data-tool="help"]').click()
    sp.locator(".coach-card").wait_for()
    page.keyboard.type("black")
    expect(any("Black screen" in r for r in sp.locator(".coach-row").all_inner_texts()), "the speaker view's keys are not shown (the coach marks, typed into)")
    for _ in range(3):
        page.keyboard.press("Escape")
    expect(sp.locator(".coach").count() == 0, "Esc does not close the speaker view's coach marks and keys")
    sp.locator(".present-view").focus()
    page.wait_for_timeout(700)
    # A mark drawn for the audience shows in the speaker's preview too.
    audience.keyboard.press("p")
    audience.wait_for_function("document.documentElement.classList.contains('marking')")
    audience.mouse.move(400, 300)
    audience.mouse.down()
    audience.mouse.move(600, 380, steps=5)
    audience.mouse.up()
    lead = next(f for f in page.frames if "relay" in f.url)
    try:
        lead.wait_for_function("document.querySelectorAll('.deck-marks > *').length > 0", timeout=5000)
        mirrored = True
    except Exception:
        mirrored = False
    expect(mirrored, "a mark drawn in the audience's window does not show in the speaker view")
    if audience.evaluate("document.documentElement.classList.contains('marking')"):
        audience.keyboard.press("Escape")  # puts the pen away
    if audience.locator(".deck-overview").count():
        audience.keyboard.press("Escape")
    page.wait_for_timeout(300)
    # E in the audience's window ends the presentation; the editor is back, on that slide.
    audience.keyboard.press("ArrowRight")
    count_is(13)
    try:
        audience.keyboard.press("e")
    except Exception:
        pass  # the window closes on the key going down, before the key is let go
    page.wait_for_selector("iframe.ws-presenter", state="detached")
    page.wait_for_function("SlideEditor.state().file.endsWith('speaker-notes/slide.html')")
    expect(audience.is_closed() and state()["on"], "E in the audience's window did not close it and bring the editor back")
    # Present, the main button, starts at the first slide. Esc in the speaker view does nothing: no overview for the audience, no end.
    # Q ends it: back on the slide where it stopped.
    audience = present(lambda: page.locator(".ws-present").click())
    count_is(1)
    page.keyboard.press("ArrowRight")
    count_is(2)
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    expect(not audience.is_closed() and page.locator("iframe.ws-presenter").count() == 1
           and not audience.evaluate("Reveal.isOverview() || !!document.querySelector('.deck-overview')"),
           "Esc in the speaker view ended the presentation or opened the overview for the audience")
    audience.keyboard.press("Escape")
    page.wait_for_timeout(300)
    expect(not audience.evaluate("Reveal.isOverview() || !!document.querySelector('.deck-overview')"), "Esc in the audience's window opened the overview")
    page.keyboard.press("q")
    page.keyboard.press("q")
    page.wait_for_selector("iframe.ws-presenter", state="detached")
    page.wait_for_function("SlideEditor.state().file.endsWith('section/slide.html')")
    expect(audience.is_closed(), "Q in the speaker view did not close the audience's window")
    # Q in the audience's window ends it too, from there. First the videos.
    # YouTube is not reached from the checks: its player is told to load and never answers,
    # and its answers are played to the audience's window by hand below.
    context.route("https://www.youtube.com/**", lambda route: route.abort())
    audience = present(lambda: page.locator(".ws-present").click())
    count_is(1)
    sp = speaker()
    lead = next(f for f in page.frames if "relay" in f.url)
    sbox = lambda selector: sp.locator(selector).first.bounding_box()  # noqa: E731
    vstate = lambda: sp.evaluate("SlidePresenter.state().videos")  # noqa: E731
    toggle_state = lambda: sp.locator('[data-tool="video-toggle"]').get_attribute("data-state")  # noqa: E731
    place = lambda name: lead.evaluate("(f) => SlideDeck.deck.slides.findIndex((s) => s.file === f)", "examples/" + name)  # noqa: E731
    expect(sp.locator(".pv-video").is_hidden(), "the video strip shows on a slide without a video")
    # A video file: played, paused, from its start again, ten seconds on, without sound; the speaker view shows what it does.
    at = place("local-video/slide.html")
    lead.evaluate("(i) => Reveal.slide(i)", at)
    audience.wait_for_function("(i) => Reveal.getIndices().h === i", arg=at)
    sp.wait_for_selector(".pv-video:not([hidden])")
    previews = [f for f in page.frames if "receiver" in f.url]
    quiet = all(f.evaluate("document.querySelectorAll('.reveal .slides video, .reveal .slides iframe[data-deck-src]').length === 0") for f in previews)
    expect(len(previews) == 2 and quiet, "a preview in the speaker view has a player, which could make a sound")
    audience.wait_for_function("SlideVideos.state()[0] && SlideVideos.state()[0].ready")
    sp.wait_for_function("SlidePresenter.state().videos.length === 1 && SlidePresenter.state().videos[0].ready")
    expect(vstate()[0]["kind"] == "file" and vstate()[0]["name"] == "clip.mp4" and sp.locator(".pv-pick").is_hidden(), f"the speaker view's videos: {vstate()}")
    film = "document.querySelector('.reveal .slides section.present video')"
    sp.locator('[data-tool="video-toggle"]').click()
    audience.wait_for_function(f"!{film}.paused && {film}.currentTime > 0.3")
    sp.wait_for_function("SlidePresenter.state().videos[0].playing")
    expect(toggle_state() == "playing" and sp.locator(".pv-time").inner_text().endswith("/ 0:03"), f"the speaker view shows {toggle_state()}, {sp.locator('.pv-time').inner_text()!r}")
    sp.locator(".present-view").focus()
    page.keyboard.press("v")
    audience.wait_for_function(f"{film}.paused")
    sp.wait_for_function("!SlidePresenter.state().videos[0].playing")
    audience.evaluate(f"{film}.currentTime = 2.5")
    sp.locator('[data-tool="video-back"]').click()
    audience.wait_for_function(f"{film}.currentTime < 0.2")
    sp.locator('[data-tool="video-forward"]').click()
    audience.wait_for_function(f"{film}.currentTime > 2.5")
    # Seeking needs the server to hand out part of a file.
    ranged = urllib.request.Request(audience.evaluate(f"{film}.currentSrc"), headers={"Range": "bytes=10-19"})
    with urllib.request.urlopen(ranged) as answer:
        part = (answer.status, answer.headers.get("Content-Range", ""), len(answer.read()))
    expect(part[0] == 206 and part[1].startswith("bytes 10-19/") and part[2] == 10, f"a Range request for the video got {part}")
    sp.locator('[data-tool="video-restart"]').click()
    audience.wait_for_function(f"!{film}.paused && {film}.currentTime < 1.5")
    muted = audience.evaluate(f"{film}.muted")
    sp.locator('[data-tool="video-mute"]').click()
    audience.wait_for_function(f"(was) => {film}.muted !== was", arg=muted)
    sp.wait_for_function("(was) => SlidePresenter.state().videos[0].muted !== was", arg=muted)
    sp.locator('[data-tool="video-toggle"]').click()
    audience.wait_for_function(f"{film}.paused")
    # A click on the video in the audience's window plays it as ever, and the speaker view sees it.
    audience.evaluate(f"{film}.play()")
    sp.wait_for_function("SlidePresenter.state().videos[0].playing")
    audience.evaluate(f"{film}.pause()")
    expect(all(f.evaluate("[...document.querySelectorAll('video, audio')].every((m) => m.paused)") for f in previews), "a preview played the video")
    # A YouTube player: until it is ready a press waits, and the button says so; when it is, the command goes, and its state comes back.
    at = place("video/slide.html")
    lead.evaluate("(i) => Reveal.slide(i)", at)
    audience.wait_for_function("(i) => Reveal.getIndices().h === i", arg=at)
    sp.wait_for_function("SlidePresenter.state().videos.length === 1 && SlidePresenter.state().videos[0].kind === 'youtube'")
    audience.wait_for_function("document.querySelector('.reveal .slides section.present iframe[data-deck-src]').getAttribute('src')")
    src = audience.evaluate("document.querySelector('.reveal .slides section.present iframe').getAttribute('src')")
    expect("enablejsapi=1" in src and "start=4526" in src and toggle_state() == "loading", f"the YouTube player: {src}, the button {toggle_state()}")
    sp.locator('[data-tool="video-toggle"]').click()
    sp.wait_for_function("SlidePresenter.state().videos[0].waiting")
    kept = audience.evaluate("SlideVideos.records()[0]")
    expect(toggle_state() == "waiting" and "waiting" in sp.locator(".pv-time").inner_text() and [w[0] for w in kept["waiting"]] == ["playVideo"] and kept["sent"] == [],
           f"a press before the player is ready: button {toggle_state()}, kept {kept}")
    answer = """(data) => { const frame = document.querySelector('.reveal .slides section.present iframe');
              window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data), origin: 'https://www.youtube.com', source: frame.contentWindow })); }"""
    audience.evaluate(answer, {"event": "onReady", "id": 1, "channel": "widget"})
    audience.wait_for_function("SlideVideos.records()[0].sent.includes('playVideo')")
    audience.evaluate(answer, {"event": "infoDelivery", "info": {"playerState": 1, "currentTime": 4530.2, "duration": 5400, "muted": False}})
    sp.wait_for_function("SlidePresenter.state().videos[0].playing")
    expect(toggle_state() == "playing" and sp.locator(".pv-time").inner_text() == "75:30 / 90:00", f"YouTube playing: button {toggle_state()}, {sp.locator('.pv-time').inner_text()!r}")
    for tool_name in ["video-toggle", "video-restart", "video-back", "video-mute"]:
        sp.locator(f'[data-tool="{tool_name}"]').click()
    audience.wait_for_function("SlideVideos.records()[0].sent.length === 6")
    sent = audience.evaluate("SlideVideos.records()[0].sent")
    expect(sent == ["playVideo", "pauseVideo", "seekTo", "playVideo", "seekTo", "mute"], f"the commands sent to the YouTube player: {sent}")
    expect(audience.evaluate("SlideVideos.records()[0].waiting.length") == 0 and sp.locator(".pv-time").is_visible(), "commands are still waiting after the player was ready")
    # Leaving the slide: the strip goes, and the player starts unready next time.
    lead.evaluate("Reveal.slide(0)")
    count_is(1)
    sp.wait_for_selector(".pv-video", state="hidden")
    context.unroute("https://www.youtube.com/**")
    page.keyboard.press("ArrowRight")
    count_is(2)
    try:
        audience.keyboard.press("q")  # (asked about in the speaker view)
        audience.wait_for_timeout(200)
        audience.keyboard.press("q")
    except Exception:
        pass  # the window closes on the key going down
    page.wait_for_selector("iframe.ws-presenter", state="detached")
    page.wait_for_function("SlideEditor.state().file.endsWith('section/slide.html')")
    expect(audience.is_closed() and state()["on"], "Q in the audience's window did not end the presentation and bring the editor back")
    # Present right after an edit, still typing, its save not due yet: the presentation shows the slide as it is on screen.
    page.locator(".reveal .slides > section.present :is(h1, h2)").first.dblclick()
    page.wait_for_function("SlideEditor.state().typing")
    page.keyboard.press("End")
    page.keyboard.type(" Fresh words")

    def save_asked():  # (this check saves by hand: the usual question comes first, Enter saves)
        page.keyboard.press("Shift+F5")
        page.wait_for_selector(".edit-dialog")
        page.keyboard.press("Enter")
    audience = present(save_asked)
    audience.wait_for_function("document.querySelector('.reveal .slides > section.present') !== null")
    fresh = audience.evaluate("document.querySelector('.reveal .slides > section.present').textContent")
    expect("Fresh words" in fresh and not state()["dirty"], f"Present right after an edit showed the slide as it was before it: {fresh[:120]!r}")
    try:
        audience.keyboard.press("q")  # (asked about in the speaker view)
        audience.wait_for_timeout(200)
        audience.keyboard.press("q")
    except Exception:
        pass
    page.wait_for_selector("iframe.ws-presenter", state="detached")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+z")
    page.keyboard.press("Control+s")
    page.wait_for_function("!SlideEditor.state().dirty")
    # A browser that blocks the window: one line says what to do, and nothing else happens.
    page.evaluate("window.open = () => null")
    page.locator(".ws-present").click()
    page.wait_for_selector(".edit-toast.bad:not([hidden])")
    expect("Allow pop-ups" in page.locator(".edit-toast").inner_text() and page.locator("iframe.ws-presenter").count() == 0, "a blocked window is not explained")
    page.reload()
    ready()
    page.locator(".ws-row").nth(2).click()
    page.wait_for_function("SlideEditor.state().file.endsWith('plain/slide.html')")
    page.locator(".ws-list").focus()
    # ---- The outline at the left. Every change writes presentations/check.json, as one commit, and moves no slide file.
    outline = lambda name: deck.load(name)["outline"]  # noqa: E731
    row = lambda name: f".ws-row[data-slide='examples/{name}/slide.html']"  # noqa: E731
    chosen = lambda: sorted(page.evaluate("SlideOutline.chosen()"))  # noqa: E731
    held = lambda: sorted(name for name in git("diff-tree", "--no-commit-id", "--name-only", "-r", "-z", "HEAD").split("\0") if name)  # noqa: E731
    names = lambda items: [item.get("section") or item.get("chapter") or deck.key_of(item["slide"]).split("/")[1] for item in items]  # noqa: E731
    order = deck.slide_files("check")
    # Alt+arrow moves the slide one step; Ctrl+Z in the list takes that back.
    after(lambda: page.keyboard.press("Control+ArrowDown"), "moved a slide")
    moved = deck.slide_files("check")
    expect(moved.index("examples/plain/slide.html") == order.index("examples/plain/slide.html") + 1 and here() == "examples/plain/slide.html" and held() == ["presentations/check/presentation.json"]
           and sorted(moved) == sorted(order), f"Ctrl+↓ gave {moved}, on {here()}, in a commit of {held()}")
    after(lambda: page.keyboard.press("Control+z"), "took back")
    expect(deck.slide_files("check") == order and here() == "examples/plain/slide.html", f"taking the move back gave {deck.slide_files('check')}, on {here()}")
    # Dragging a slide to a place in another chapter.
    drag = """([from, to]) => { const data = new DataTransfer(); const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data,
              clientX: el.getBoundingClientRect().left + 20, clientY: el.getBoundingClientRect().top + 2 }));
              const a = document.querySelector(from), b = document.querySelector(to); fire(a, 'dragstart'); fire(b, 'dragover'); fire(b, 'drop'); }"""
    after(lambda: page.evaluate(drag, [row("plain"), ".ws-gap[data-path='2'][data-k='1']"]), "moved a slide")
    expect(names(outline("check")[2]["items"]) == ["video", "plain", "local-video"], f"dragging a slide into another chapter gave {names(outline('check')[2]['items'])}")
    after(lambda: page.keyboard.press("Control+z"), "took back")
    expect(deck.slide_files("check") == order, "taking the drag back did not restore the order")
    # A change of the outline leaves the list where it was scrolled to, with the moved slide in sight.
    page.locator(row("closing")).click()
    page.wait_for_function("SlideEditor.state().file.endsWith('closing/slide.html')")
    page.evaluate("document.querySelector('.ws-scroll').scrollTop = 1e6")
    low = page.evaluate("document.querySelector('.ws-scroll').scrollTop")
    in_sight = f"(() => {{ const r = document.querySelector(\"{row('closing')}\").getBoundingClientRect(), s = document.querySelector('.ws-scroll').getBoundingClientRect(); return r.top >= s.top - 1 && r.bottom <= s.bottom + 1; }})()"
    page.locator(".ws-list").focus()
    after(lambda: page.keyboard.press("Control+ArrowUp"), "moved a slide")
    kept = page.evaluate("document.querySelector('.ws-scroll').scrollTop")
    expect(low > 300 and abs(kept - low) <= 12 and page.evaluate(in_sight), f"moving a slide scrolled the list from {low} to {kept}, or out of the moved slide's sight")
    after(lambda: page.keyboard.press("Control+z"), "took back")
    expect(abs(page.evaluate("document.querySelector('.ws-scroll').scrollTop") - low) <= 12 and deck.slide_files("check") == order, "taking a move back scrolled the list")
    # In the Handout focus the document is filled again in the new order, where it was read.
    page.locator('[data-tool="slide-notes"]').click()
    page.wait_for_selector("html.handout-focus .hd-section.current")
    page.evaluate("document.querySelector('.hd-section.current').scrollIntoView({ block: 'center' })")
    read_at = page.evaluate("document.querySelector('.hd-doc').scrollTop")
    page.locator(".ws-list").focus()
    after(lambda: page.keyboard.press("Alt+ArrowUp"), "moved a slide")
    titles_now = page.evaluate("[...document.querySelectorAll('.hd-section .hd-title b')].map((b) => b.textContent)")
    expect(abs(page.evaluate("document.querySelector('.hd-doc').scrollTop") - read_at) <= 12 and len(titles_now) == len(order)
           and page.evaluate("(() => { const c = document.querySelector('.hd-section.current'), r = c.getBoundingClientRect(), d = document.querySelector('.hd-doc').getBoundingClientRect(); return c.querySelector('.hd-title b').textContent.endsWith('www.liu.se') && r.bottom > d.top && r.top < d.bottom; })()"),
           f"after a move the handout document is at {page.evaluate('document.querySelector(\".hd-doc\").scrollTop')} (was {read_at}), titles {titles_now[-3:]}")
    after(lambda: page.keyboard.press("Control+z"), "took back")
    page.locator('[data-tool="slide-notes"]').click()  # (the rail's Slide notes again: back to the slide; no Slide button since the familiar layout)
    page.wait_for_function("SlideEditor.state().focus === 'slide'")
    page.locator(row("plain")).click()
    page.wait_for_function("SlideEditor.state().file.endsWith('plain/slide.html')")
    # A slide changed outside the editor (a text editor, git) is not written over: saving asks, and "Load theirs" shows it.
    plain_file = os.path.join(work, "slides", "examples", "plain", "slide.html")
    with open(plain_file, encoding="utf-8") as f:
        theirs = f.read().replace("</section>", '  <div class="el el-text"><p>Written in a text editor.</p></div>\n</section>')
    with open(plain_file, "w", encoding="utf-8") as f:
        f.write(theirs)
    git("commit", "-q", "-am", "check: plain.html changed by hand")
    page.evaluate("SlideEditor.internal.setText(SlideEditor.state().text + '<div class=\"el el-text\"><p>Written in the editor.</p></div>\\n', true)")
    page.keyboard.press("Control+s")
    page.wait_for_function("document.querySelector('.edit-dialog h2') && document.querySelector('.edit-dialog h2').textContent.includes('changed outside the editor')")
    offered = page.evaluate("[...document.querySelectorAll('.edit-dialog button')].map((b) => b.textContent)")
    page.locator(".edit-dialog button", has_text="Load theirs").click()
    page.wait_for_function("!SlideEditor.state().asking")
    with open(plain_file, encoding="utf-8") as f:
        kept_on_disk = f.read()
    expect(offered == ["Cancel", "Overwrite with mine", "Load theirs"] and kept_on_disk == theirs and state()["text"] == theirs and not state()["dirty"],
           f"saving over a slide changed on disk offered {offered}; the file {'kept' if kept_on_disk == theirs else 'lost'} its change; the editor holds theirs: {state()['text'] == theirs}")
    # The presentation file changed outside the editor: an outline change asks first; Cancel writes nothing.
    renamed = deck.load("check")
    renamed["title"] = renamed["title"] + " (renamed by hand)"
    deck.save("check", renamed)
    git("commit", "-q", "-am", "check: renamed by hand")
    on_disk = open(os.path.join(work, "presentations", "check", "presentation.json"), encoding="utf-8").read()
    before = commits()
    page.locator(".ws-list").focus()
    page.keyboard.press("Alt+ArrowDown")
    page.wait_for_function("document.querySelector('.edit-dialog h2') && document.querySelector('.edit-dialog h2').textContent.includes('presentation was changed outside')")
    page.locator(".edit-dialog button", has_text="Cancel").click()
    page.wait_for_timeout(300)
    expect(open(os.path.join(work, "presentations", "check", "presentation.json"), encoding="utf-8").read() == on_disk and commits() == before,
           "an outline change was written over a presentation file changed on disk")
    page.keyboard.press("Alt+ArrowDown")
    page.wait_for_function("document.querySelector('.edit-dialog h2') && document.querySelector('.edit-dialog h2').textContent.includes('presentation was changed outside')")
    drawn = page.evaluate("SlideOutline.drawn()")
    page.locator(".edit-dialog button", has_text="Load theirs").click()
    page.wait_for_function("(n) => SlideOutline.drawn() > n", arg=drawn)
    expect(page.evaluate("SlideDeck.deck.stamp") == deck.file_stamp("check") and commits() == before, "\"Load theirs\" did not read the presentation file as it is now")
    renamed["title"] = renamed["title"].replace(" (renamed by hand)", "")
    deck.save("check", renamed)
    git("commit", "-q", "-am", "check: the name back")
    page.reload()
    ready()
    page.locator(row("plain")).click()
    page.wait_for_function("SlideEditor.state().file.endsWith('plain/slide.html')")
    page.locator(".ws-list").focus()

    # Several slides at once: Shift+click chooses a range, Ctrl+click adds one or takes one away.
    page.locator(row("two-col")).click()
    page.locator(row("image-left")).click(modifiers=["Shift"])
    expect(chosen() == ["examples/image-full/slide.html", "examples/image-left/slide.html", "examples/two-col/slide.html"] and page.locator(".ws-row.chosen").count() == 3
           and page.locator(".ws-count").inner_text() == "3 chosen", f"Shift+click chose {chosen()}")
    if fixture.ARGS.shots:
        page.wait_for_timeout(300)
        s.shot("editor-main")
    page.locator(row("quote")).click(modifiers=["Control"])
    page.locator(row("image-full")).click(modifiers=["Control"])
    expect(chosen() == ["examples/image-left/slide.html", "examples/quote/slide.html", "examples/two-col/slide.html"] and here() == "examples/image-left/slide.html",
           f"Ctrl+click left {chosen()} chosen, with {here()} in the editor")
    # Alt+arrow moves them together, as one change: here out of their chapter, to just after it.
    after(lambda: page.keyboard.press("Alt+ArrowDown"), "moved 3 slides")
    now = outline("check")
    expect(names(now) == ["title", "Layouts", "two-col", "image-left", "quote", "Video", "Code, maths and steps", "closing"]
           and names(now[1]["items"]) == ["section", "plain", "image-full", "image-right"] and len(chosen()) == 3,
           f"moving three slides out of their chapter gave {names(now)} with {names(now[1]['items'])} left in it; chosen {chosen()}")
    # H hides them all, and shows them all again.
    after(lambda: page.keyboard.press("h"), "hid 3 slides")
    numbers = page.evaluate("[...document.querySelectorAll('.ws-row .ws-side b')].map((b) => b.textContent)")
    expect(sum(1 for e in deck.entries("check") if e["item"].get("hidden")) == 3 and page.locator(".ws-row.hidden").count() == 3 and numbers == [str(k) for k in range(1, 17)] and page.locator(".ws-row.hidden .ws-struck").count() == 3,
           f"hiding three slides: the list numbers them {numbers}")
    after(lambda: page.keyboard.press("h"), "showed 3 slides")
    # "Move to chapter…" puts them, in their order, at the end of a chapter.
    page.locator(row("two-col")).click(button="right")
    page.locator(".ws-menu button", has_text="Move to section").click()
    after(lambda: page.locator(".ws-pick button", has_text="Layouts").click(), 'moved 3 slides to "Layouts"')
    expect(names(outline("check")[1]["items"]) == ["section", "plain", "image-full", "image-right", "two-col", "image-left", "quote"], f"Move to chapter gave {names(outline('check')[1]['items'])}")
    # Duplicate: a copy of each as a file of its own, after it; the commit holds the new files too.
    page.locator(row("two-col")).click()
    page.locator(row("quote")).click(modifiers=["Control"])
    page.locator(row("quote")).click(button="right")
    after(lambda: page.locator(".ws-menu button[data-label='Duplicate slide']").click(), "duplicated 2 slides")
    # (Each copy in the folder of its own id: format SPEC §1; found by its place.)
    copies = [deck.key_of(outline("check")[1]["items"][k]["slide"]) for k in (5, 8)]
    two_col2, quote2 = copies
    keyed = lambda key: f".ws-row[data-slide='{key}']"  # noqa: E731
    expect(names(outline("check")[1]["items"])[4:] == ["two-col", deck.id_of(two_col2), "image-left", "quote", deck.id_of(quote2)]
           and all(k == f"examples/{deck.id_of(k)}/slide.html" for k in copies)
           and held() == sorted(["presentations/check/presentation.json", f"slides/{quote2}", f"slides/{os.path.dirname(two_col2)}/robot.svg", f"slides/{two_col2}"]), f"Duplicate gave {names(outline('check')[1]['items'])} in {held()}")
    # The same slide at two places of the talk. Each place is an occurrence with its own number and its own "hidden"; the file is one.
    again = "examples/section/slide.html"
    page.locator(row("section")).click()
    page.locator(row("section")).click(button="right")
    after(lambda: page.locator(".ws-menu button[data-label='Duplicate as linked slide']").click(), f"shows {again} again")
    twice = [i for i, slide in enumerate(deck.slide_files("check")) if slide == again]
    expect(len(twice) == 2 and twice[1] == twice[0] + 1 and page.evaluate("SlideDeck.here()") == twice[1] and page.locator(row("section")).count() == 2
           and page.locator(".ws-row.current .ws-times").inner_text() == "×2" and "appears 2 times in this presentation" in page.locator(".edit-shared").inner_text()
           and held() == ["presentations/check/presentation.json"], f"showing a slide again gave it at {twice}, on {page.evaluate('SlideDeck.here()')}, in {held()}")
    after(lambda: page.keyboard.press("h"), "hid")
    items = [e["item"] for e in deck.entries("check") if e["slide"] == again]
    given = [slide["file"] for slide in fetch("/api/deck/check")["slides"]]
    numbers = page.evaluate("[...document.querySelectorAll('.ws-row[data-slide=\"examples/section/slide.html\"] .ws-side b')].map((b) => b.textContent)")
    expect(items == [{"slide": again}, {"slide": again, "hidden": True}] and given.count(again) == 1 and len(given) == len(deck.slide_files("check")) - 1 and numbers == ["2", "3"] and page.locator(".ws-row.hidden[data-slide=\"examples/section/slide.html\"] .ws-struck").count() == 1,
           f"hiding one of two places of a slide wrote {items}; the talk shows it {given.count(again)} time(s); the list numbers them {numbers}")
    # A change made at one place is the file's: it shows at the other place too, and is one commit of that file.
    page.evaluate("SlideEditor.internal.setText(SlideEditor.state().text.replace('</h2>', ' (twice)</h2>'))")
    page.keyboard.press("Control+s")
    page.wait_for_function("!SlideEditor.state().dirty")
    other = page.evaluate("(at) => document.querySelector(`.reveal > .slides > section[data-at='${at}'] h2`).textContent", twice[0])
    expect("(twice)" in other and "(twice)" in open(os.path.join(work, "slides", again), encoding="utf-8").read() and held() == ["slides/examples/section/slide.html"],
           f"after saving at one place the other place shows {other!r}, in a commit of {held()}")
    out = os.path.join(scratch, "twice.html")
    exported = lambda: (subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", "check", "--no-posters", "--out", out], capture_output=True, text=True, env=env),  # noqa: E731
                        open(out, encoding="utf-8").read().count("(twice)<"))[1]
    once = exported()
    after(lambda: page.keyboard.press("h"), "showed")
    # Shown, the talk has the slide at both places: it counts both, and → goes from the one to the other.
    watch = context.new_page()
    watch.goto(f"{base}/presentations/check/#/{twice[0]}")
    watch.wait_for_selector("html.deck-ready")
    first = watch.evaluate("({ file: Reveal.getCurrentSlide().dataset.file, at: Reveal.getCurrentSlide().dataset.at, total: Reveal.getTotalSlides(), footer: Reveal.getCurrentSlide().querySelector('.chrome-footer').textContent })")
    watch.keyboard.press("ArrowRight")
    watch.wait_for_function("(at) => Reveal.getCurrentSlide().dataset.at === String(at)", arg=twice[1])
    second = watch.evaluate("({ file: Reveal.getCurrentSlide().dataset.file, footer: Reveal.getCurrentSlide().querySelector('.chrome-footer').textContent, dots: Reveal.getCurrentSlide().querySelectorAll('.chrome-chapters .dots i.current').length })")
    watch.close()
    total = len(deck.slide_files("check"))
    expect(first["file"] == again and second["file"] == again and first["total"] == total and f"{twice[0] + 1}/{total}" in first["footer"].replace(" ", "")
           and f"{twice[1] + 1}/{total}" in second["footer"].replace(" ", "") and second["dots"] == 1 and once == 1 and exported() == 2,
           f"a slide at two places: shown as {first} then {second}; exported {once} time(s) with one hidden and {exported()} with both shown")
    page.keyboard.press("Delete")
    page.wait_for_function("document.querySelector('dialog.core-ask')")
    offered = page.evaluate("[...document.querySelectorAll('dialog.core-ask button')].map((b) => b.textContent)")
    expect(offered == ["Cancel", "Remove from this presentation", "Delete slide file…"] and "also appears 1 more time in this presentation" in page.locator("dialog.core-ask").inner_text(),
           f"Delete in the list asks {offered}: {page.locator('dialog.core-ask').inner_text()!r}")
    after(lambda: page.locator("dialog.core-ask button", has_text="Remove from this presentation").click(), f"took out {again}")
    expect(deck.slide_files("check").count(again) == 1 and page.locator(row("section") + " .ws-times").count() == 0, "taking out one place of a slide took out both, or left the mark")
    # Taking slides out of the talk leaves their files in the library; deleting the files is another action, and says so.
    page.locator(keyed(two_col2)).click()
    page.locator(keyed(quote2)).click(modifiers=["Control"])
    page.locator(".ws-list").focus()
    page.keyboard.press("Delete")
    page.wait_for_function("document.querySelector('dialog.core-ask')")
    page.locator("dialog.core-ask button", has_text="Cancel").click()
    expect(quote2 in deck.slide_files("check"), "Cancel on the question took the slides out")
    page.keyboard.press("Backspace")
    page.wait_for_function("document.querySelector('dialog.core-ask')")
    said = page.locator("dialog.core-ask").inner_text()
    after(lambda: page.keyboard.press("Enter"), "took out 2 slides")  # taking out is what Enter does
    expect("files stay in the library" in said and not {quote2, two_col2} & set(deck.slide_files("check"))
           and os.path.isfile(os.path.join(work, "slides", quote2)) and held() == ["presentations/check/presentation.json"], f"taking two slides out: {said!r}, commit {held()}")
    after(lambda: page.keyboard.press("Control+z"), "took back")
    # Two files no other talk shows: one question, and one commit for both.
    page.locator(keyed(two_col2)).click()
    page.locator(keyed(quote2)).click(modifiers=["Control"])
    page.locator(keyed(quote2)).click(button="right")
    page.locator(".ws-menu button", has_text="Remove or delete").click()
    page.wait_for_function("document.querySelector('dialog.core-ask')")
    page.locator("dialog.core-ask button", has_text="Delete 2 slide files").click()
    # The one delete warning (core/delete.js): both pictures, nothing else loses them, so its button is "Delete".
    page.wait_for_selector("dialog.core-ask.dw[open]")
    said = page.locator("dialog.dw").inner_text()
    offered = page.evaluate("[...document.querySelectorAll('dialog.dw button')].map((b) => b.textContent)")
    expect(offered == ["Cancel", "Delete"] and page.locator("dialog.dw .dw-thing .dw-pic").count() == 2, f"the warning for two slides no other talk shows: {offered}, {page.locator('dialog.dw .dw-thing .dw-pic').count()} pictures")
    after(lambda: page.locator("dialog.dw button.danger").click(), "deleted", count=1)
    expect("No other presentation shows them" in said and "history keeps a copy" in said and not os.path.exists(os.path.join(work, "slides", quote2))
           and two_col2 not in deck.slide_files("check") and sorted(held()) == sorted(["presentations/check/presentation.json", f"slides/{quote2}", f"slides/{os.path.dirname(two_col2)}/robot.svg", f"slides/{two_col2}"])
           and deck.check("check") == [] and git("status", "--porcelain").strip() == "", f"deleting two slide files: {said[:60]!r}, commit {held()}, {deck.check('check')}, status {git('status', '--porcelain')!r}")
    # A slide two other presentations show: the question names them and their places, and deleting needs a second, red answer.
    os.makedirs(os.path.join(work, "slides", "examples", "doomed"), exist_ok=True)
    with open(os.path.join(work, "slides", "examples", "doomed", "slide.html"), "w", encoding="utf-8") as f:
        f.write('<section id="doomed">\n  <div class="el el-text"><h2>Doomed</h2></div>\n</section>\n')  # (its folder is its id)
    deck._INDEX["at"] = 0.0  # (this process's index of ids is read again: the slide was written just now)
    for talk, title, at in (("other-a", "Other A", 1), ("other-b", "Other B", 0)):
        made = deck.load("check")
        made.pop("id", None)  # a presentation of its own: save() gives it an id
        made["title"] = title
        made["outline"] = [{"slide": "examples/plain/slide.html"}, {"slide": "examples/doomed/slide.html"}, {"slide": "examples/quote/slide.html"}, {"slide": "examples/doomed/slide.html"}][at:]
        deck.save(talk, made)
    made = deck.load("check")
    made["outline"].append({"slide": "examples/doomed/slide.html"})
    deck.save("check", made)
    git("add", "-A")
    git("commit", "-q", "-m", "check: a slide three talks show")
    page.reload()
    ready()
    page.locator(row("doomed")).click()
    page.locator(row("plain")).click(modifiers=["Control"])
    page.locator(".ws-list").focus()
    page.keyboard.press("Delete")
    page.wait_for_function("document.querySelector('dialog.core-ask')")
    first = page.locator("dialog.core-ask").inner_text()
    page.locator("dialog.core-ask button", has_text="Delete 2 slide files").click()
    page.wait_for_selector("dialog.core-ask.dw[open]")
    said = page.locator("dialog.dw").inner_text()
    expect("Also in 2 other presentations" in first and "Used in 2 other presentations" in said and "Doomed: slides 1, 3" in said and "A heading and bullets: slide 1; Doomed: slides 2, 4" in said
           and page.locator("dialog.dw a", has_text="Other B").count() == 1 and page.locator("dialog.dw .dw-thing .dw-pic").count() == 2,
           f"the warning for two slides, one of them in two other talks: {first!r} then {said!r}")
    # Enter never deletes, not even on the red button itself; Esc closes the warning only.
    page.locator("dialog.dw button.danger").focus()
    page.keyboard.press("Enter")
    page.wait_for_timeout(300)
    expect(page.locator("dialog.dw").count() == 1 and os.path.isfile(os.path.join(work, "slides", "examples", "doomed", "slide.html")), "Enter on Delete everywhere deleted")
    page.keyboard.press("Escape")
    page.wait_for_function("!document.querySelector('dialog.core-ask')")
    page.locator(row("doomed")).click()
    page.locator(".ws-list").focus()
    page.keyboard.press("Delete")
    page.wait_for_function("document.querySelector('dialog.core-ask')")
    page.locator("dialog.core-ask button", has_text="Delete slide file").click()
    page.wait_for_selector("dialog.core-ask.dw[open]")
    expect(page.locator("dialog.dw button.danger", has_text="Delete everywhere").count() == 1 and page.evaluate("document.activeElement.textContent") == "Cancel"
           and page.locator("dialog.dw .dw-thing .dw-pic").count() == 1 and "Delete the slide “Doomed”?" in page.locator("dialog.dw h2").inner_text()
           and os.path.isfile(os.path.join(work, "slides", "examples", "doomed", "slide.html")),
           "the warning for a slide other talks show: its picture, a red Delete everywhere, Cancel focused, the file still there")
    page.keyboard.press("Enter")  # Enter is Cancel here
    page.wait_for_function("!document.querySelector('dialog.core-ask')")
    expect(os.path.isfile(os.path.join(work, "slides", "examples", "doomed", "slide.html")), "Enter on the warning deleted the file")
    page.locator(".ws-list").focus()
    page.keyboard.press("Delete")
    page.wait_for_function("document.querySelector('dialog.core-ask')")
    page.locator("dialog.core-ask button", has_text="Delete slide file").click()
    page.wait_for_selector("dialog.core-ask.dw[open]")
    after(lambda: page.locator("dialog.dw button", has_text="Delete everywhere").click(), "deleted", count=1)
    expect(sorted(held()) == ["presentations/check/presentation.json", "presentations/other-a/presentation.json", "presentations/other-b/presentation.json", "slides/examples/doomed/slide.html"]
           and all("examples/doomed/slide.html" not in deck.slide_files(t) for t in ("check", "other-a", "other-b")) and all(deck.check(t) == [] for t in ("check", "other-a", "other-b")),
           f"deleting a slide three talks show: one commit of {held()}")
    git("rm", "-q", "presentations/other-a/presentation.json", "presentations/other-b/presentation.json")
    git("commit", "-q", "-m", "check: the other talks go")
    page.reload()
    ready()
    # "Show in another presentation": the other talk names the same files, in one commit of its own file.
    page.locator(row("section")).click()
    page.locator(row("plain")).click(modifiers=["Control"])
    page.locator(row("plain")).click(button="right")
    page.locator(".ws-menu button", has_text="Link into another presentation").click()
    before = commits()
    page.locator(".ws-pick button", has_text="Bitforce").click()
    page.wait_for_function("document.querySelector('.ws-library, .edit-dialog p:last-of-type') && /now shows 2 slides/.test(document.querySelector('.edit-dialog').textContent)")
    expect(deck.slide_files("fights")[-2:] == ["examples/section/slide.html", "examples/plain/slide.html"] and commits() == before + 1 and held() == ["presentations/fights/presentation.json"],
           f"showing two slides in another talk: {deck.slide_files('fights')}, commit {held()}")
    drawn = page.evaluate("SlideOutline.drawn()")
    page.locator(".edit-dialog button", has_text="Close").click()
    page.wait_for_function("(n) => SlideOutline.drawn() > n", arg=drawn)
    ready()
    expect(page.locator(row("plain") + " .ws-shared").count() == 1 and page.locator(row("section") + " .ws-shared").count() == 1, "the list does not mark the slides another talk shows too")

    # Chapters. A new one inside a chapter is a chapter of that chapter; it is set in, and its pictures are a little smaller.
    # (Add section then asks where it ends, all that follows lit at first: Enter takes that; the name in place.)
    after(lambda: (page.locator(".ws-gap[data-path='1'][data-k='2']").hover(), page.locator(".ws-gap[data-path='1'][data-k='2'] .ws-split").click(),
                   page.keyboard.press("Enter"), page.keyboard.type("Pictures"), page.keyboard.press("Enter")), 'new section "Pictures"')
    layouts = outline("check")[1]["items"]
    widths = page.evaluate("[...document.querySelectorAll('.ws-group.depth2 .ws-thumb')].map((t) => t.getBoundingClientRect().width)")
    expect(names(layouts) == ["section", "plain", "Pictures"] and names(layouts[2]["items"]) == ["image-full", "image-right", "two-col", "image-left", "quote"]
           and titles() == ["Layouts", "Pictures", "Video", "Code, maths and steps"] and page.locator(".ws-group.depth2").count() == 1 and widths and all(w == 128 for w in widths),
           f"a chapter inside a chapter: {names(layouts)}, list {titles()}, picture widths {widths[:2]}")
    expect(deck.slide_files("check")[:9] == order[:3] + ["examples/image-full/slide.html", "examples/image-right/slide.html", "examples/two-col/slide.html", "examples/image-left/slide.html", "examples/quote/slide.html", "examples/video/slide.html"],
           "making a chapter changed the order of the slides")
    page.locator(".ws-chapter .ws-title").nth(1).dblclick()
    page.locator(".ws-rename").fill("More layouts")
    after(lambda: page.keyboard.press("Enter"), "renamed")
    expect(titles()[1] == "More layouts" and outline("check")[1]["items"][2]["chapter"] == "More layouts", f"renaming a chapter gave {titles()}")
    # A slide walks out of the inner chapter and on, one step at a time.
    page.locator(row("image-full")).click()
    page.locator(".ws-list").focus()
    after(lambda: page.keyboard.press("Alt+ArrowUp"), "moved a slide")
    expect(names(outline("check")[1]["items"]) == ["section", "plain", "image-full", "More layouts"], f"Alt+↑ out of a chapter of a chapter gave {names(outline('check')[1]['items'])}")
    after(lambda: page.evaluate("SlideOutline.act('dissolve', 'examples/quote/slide.html', [1, 3])"), "removed the section")
    expect(titles() == ["Layouts", "Video", "Code, maths and steps"] and len(outline("check")[1]["items"]) == 7, f"removing the inner chapter gave {titles()}")
    after(lambda: page.evaluate("SlideOutline.act('shift', 'examples/video/slide.html', [2], -1)"), "moved the section")
    expect(titles() == ["Video", "Layouts", "Code, maths and steps"], f"moving a chapter up gave {titles()}")
    after(lambda: page.evaluate("SlideOutline.act('merge', 'examples/section/slide.html', [2])"), 'merged "Layouts" into "Video"')
    expect(titles() == ["Video", "Code, maths and steps"] and len(outline("check")[1]["items"]) == 9, f"merging gave {titles()}")
    # Dragging a chapter's heading moves the chapter with all it holds.
    after(lambda: page.evaluate(drag, [".ws-chapter[data-path='2']", ".ws-gap[data-path=''][data-k='1']"]), "moved the section")
    expect(titles() == ["Code, maths and steps", "Video"] and sorted(deck.slide_files("check")) == sorted(order) and git("status", "--porcelain").strip() == "",
           f"dragging a chapter gave {titles()}")

    # A new slide after the one on screen, in the same topic folder; a slide from the library, as itself and as a copy.
    page.locator(row("plain")).click()
    after(lambda: page.locator(".tb-new [data-tool=new-slide]").first.click(), "added a slide")
    listed = deck.slide_files("check")
    fresh_slide = listed[listed.index("examples/plain/slide.html") + 1]  # (in the folder of its fresh id)
    expect(fresh_slide == f"examples/{deck.id_of(fresh_slide)}/slide.html" and here() == fresh_slide and state()["on"]
           and held() == ["presentations/check/presentation.json", f"slides/{fresh_slide}"], f"+ Slide gave {here()} in {held()}")
    # Reuse slides (+ From library): its grid is searched as one types; a card's buttons show on hover.
    page.click(".tb-new [data-tool=new-slide-layout]"); page.click(".tb-menu [data-item=reuse-slides]")
    page.wait_for_selector(".ws-reuse .reuse-card")
    page.fill(".reuse-search", "grand final")
    page.wait_for_function("document.querySelector('.reuse-card') && document.querySelector('.reuse-card').dataset.slide === 'bitforce/grand-final/slide.html'")
    wanted = page.locator(".reuse-card").first.get_attribute("data-slide")
    page.locator(".reuse-card").first.hover()
    after(lambda: page.locator(".reuse-card").first.locator(".reuse-actions button", has_text="Insert linked").click(), f"shows {wanted}")
    expect(wanted == "bitforce/grand-final/slide.html" and here() == wanted and page.locator(".ws-row.current .ws-shared").count() == 1 and held() == ["presentations/check/presentation.json"],
           f"adding {wanted} from the library gave {here()}")
    page.click(".tb-new [data-tool=new-slide-layout]"); page.click(".tb-menu [data-item=reuse-slides]")
    page.wait_for_selector(".ws-reuse .reuse-card")
    page.fill(".reuse-search", "grand final")
    page.wait_for_function("document.querySelector('.reuse-card') && document.querySelector('.reuse-card').dataset.slide === 'bitforce/grand-final/slide.html'")
    expect("here" in page.locator(".reuse-card").first.get_attribute("class").split(),
           "a slide the talk shows already is marked as in this talk")
    page.locator(".reuse-card").first.hover()
    after(lambda: page.locator(".reuse-card").first.locator(".reuse-actions button", has_text="Insert copy").click(), "shows a copy of")
    expect(here() == f"bitforce/{deck.id_of(here())}/slide.html" and deck.copy_of(deck.read_slide(here())) == deck.id_of("bitforce/grand-final/slide.html")
           and page.locator(".ws-row.current .ws-shared").count() == 0, f"adding a copy from the library gave {here()}")

    # Hidden is the talk's own business: the slide both talks show is hidden in one of them only.
    page.goto(base + "/editor/?talk=fights")
    ready()
    page.locator(f".ws-row[data-slide='{link}']").click()
    page.wait_for_function("(f) => SlideEditor.state().file === f", arg=link)
    total = len(deck.slide_files("fights"))
    text = open(os.path.join(work, "slides", link), encoding="utf-8").read()
    page.locator(".ws-list").focus()
    after(lambda: page.keyboard.press("h"), "hid")
    item = next(e["item"] for e in deck.entries("fights") if e["slide"] == link)
    expect(item == {"slide": link, "hidden": True} and page.locator(".ws-row.current.hidden").count() == 1 and here() == link, f"hiding wrote {item} and shows {here()}")
    expect(open(os.path.join(work, "slides", link), encoding="utf-8").read() == text and git("status", "--porcelain").strip() == "", "hiding a slide touched its file")
    shown, both = fetch("/api/deck/fights"), fetch("/api/deck/fights?edit=1")
    expect(len(shown["slides"]) == total - 1 and len(both["slides"]) == total and link not in [s["file"] for s in shown["slides"]]
           and link in [s["file"] for s in fetch("/api/deck/check")["slides"]], "a hidden slide is not left out of the talk it is hidden in, or is left out of the other")
    listing = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "list", "fights"], capture_output=True, text=True, env=env).stdout
    expect("[hidden]" in listing, "./slide list does not mark the hidden slide")
    out = os.path.join(scratch, "fights.html")
    for mode in ([], ["--handout"], ["--open", "read"]):
        subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", "fights", *mode, "--no-posters", "--out", out], capture_output=True, text=True, env=env)
        expect(os.path.isfile(out) and "Why the square" not in open(out, encoding="utf-8").read(), f"the hidden slide is in the export {mode or 'as one file'}")
    # Presenting skips it, and the numbers on the slides do not count it.
    with context.expect_page() as opened:
        page.locator(".ws-present").click()
    audience = opened.value
    audience.wait_for_selector("html.deck-ready")
    watched = audience.evaluate("({ slides: Reveal.getTotalSlides(), editor: !!window.SlideEditor || !!document.querySelector('.ws-list'), edit: location.search })")
    footer = audience.evaluate("document.querySelector('.reveal .slides > section.present .chrome-footer').textContent")
    expect(watched == {"slides": total - 1, "editor": False, "edit": "?audience"} and f"/{total - 1}" in footer.replace(" ", ""), f"the window Present opens: {watched}, footer {footer!r}")
    # Closing the audience's window ends the presentation: the tab is the editor again.
    audience.close()
    page.wait_for_selector("iframe.ws-presenter", state="detached")
    page.locator(".ws-row.hidden").click()
    page.wait_for_function("(f) => SlideEditor.state().file === f", arg=link)
    page.locator(".ws-list").focus()
    after(lambda: page.keyboard.press("h"), "showed")
    expect("hidden" not in open(os.path.join(work, "presentations", "fights", "presentation.json"), encoding="utf-8").read(), "showing the slide again left it marked in the presentation file")
    # "Make a copy just for this talk": this talk then names a file of its own, and the other keeps the slide.
    page.locator(f".ws-row[data-slide='{link}']").click(button="right")
    after(lambda: page.locator(".ws-menu button", has_text="Unlink: a copy just for this presentation").click(), "has its own copy")
    expect(here() == f"examples/{deck.id_of(here())}/slide.html" and here() != link and link not in deck.slide_files("fights") and link in deck.slide_files("check")
           and page.locator(".ws-row.current .ws-shared").count() == 0 and held() == ["presentations/fights/presentation.json", f"slides/{here()}"],
           f"a copy just for this talk gave {here()} in {held()}")
    expect(deck.check("check") == [] and deck.check("fights") == [] and git("status", "--porcelain").strip() == "",
           f"after all this: {deck.check('check')} {deck.check('fights')} {git('status', '--porcelain')!r}")
    kb = lambda folder: sum(os.path.getsize(os.path.join(deck.APP, folder, name)) for name in os.listdir(os.path.join(deck.APP, folder))) / 1024  # noqa: E731
    print(f"  workspace: the editor's own files are {kb('editor'):.0f} kB and the viewer's {kb('viewer'):.0f} kB, each fetched only by its page")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
