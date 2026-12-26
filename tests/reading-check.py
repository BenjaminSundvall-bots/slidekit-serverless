#!/usr/bin/env python3
"""Try the files made for an audience: the handout (./slide export --handout) and the student file
(./slide export --student), on throw-away copies of the two talks.

Both are exported from a temporary presentations folder (SLIDE_DECK_PRESENTATIONS) and opened
from disk in a headless Chromium that is offline, as a reader would open them. Looked at:
the manuscripts are there and the speaker notes are not, a slide marked presenter-only is
left out, a shared slide brings its manuscript to both talks, the handout prints to pages,
and in the student file the reader's notes stay after a reload, download, import, survive a
new order of the slides, and are kept when their slide is removed. Run by `./slides check --browser`.

usage: reading-check.py [--shots DIR]
"""
import glob
import json
import os
import re
import subprocess
import sys
import urllib.request

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect, read  # noqa: E402  (one copy for every check)
SECRET = "The audience does not see this"


def main():
    args = fixture.options()
    s = fixture.session(browser=False, commit=False)  # a copy of the library with the talks "check" and "fights"
    home, scratch = s.work, s.scratch
    out = os.path.join(scratch, "out")
    os.makedirs(out)
    slides = os.path.join(home, "slides", "examples")

    def export(*arguments):
        result = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", *arguments, "--no-posters"],
                                capture_output=True, text=True, env={**os.environ, "SLIDE_DECK_HOME": home})
        expect(result.returncode == 0, f"export {' '.join(arguments)} failed: {result.stderr.strip()}")
        return result.stdout

    # A slide only the presenter should have, and a slide shared by both talks.
    os.makedirs(os.path.join(slides, "secret"), exist_ok=True)
    with open(os.path.join(slides, "secret", "slide.html"), "w", encoding="utf-8") as f:
        f.write('<section id="secret" data-export="presenter-only">\n  <div class="el el-text"><h2>Only for the presenter</h2></div>\n</section>\n')  # (its folder its id)
    deck.add_reference("check", "examples/secret/slide.html", chapter="Layouts")
    deck.add_reference("fights", "examples/maths/slide.html")
    # (How many of the sixteen example slides have a handout text is the examples' own business.)
    with_text = sum(1 for slide in deck.slide_files("check") if deck.manuscript_of(deck.read_slide(slide)))
    expect("[manuscript]" in subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "list", "check"], capture_output=True,
                                            text=True, env={**os.environ, "SLIDE_DECK_HOME": home}).stdout,
           "./slides list does not mark the slides that have a manuscript")
    expect([hit["slide"] for hit in deck.search("Newton second law")[0]][:1] == ["examples/maths/slide.html"] and with_text >= 3,
           "the search does not find words of a manuscript")

    handout = os.path.join(out, "handout.html")
    said = export("check", "--handout", "--out", handout)
    expect(f"{with_text} of 16 slides have slide notes" in said and "1 slide(s) marked presenter-only left out" in said, f"the handout export said: {said.strip()}")
    text = read(handout)
    expect(SECRET not in text and "Only for the presenter" not in text, "the handout file holds speaker notes or a presenter-only slide")
    other = os.path.join(out, "fights.html")
    export("fights", "--handout", "--out", other)
    expect("Why the square" in text and "Why the square" in read(other), "a shared slide's manuscript is not in both talks' handouts")
    short = os.path.join(out, "short.html")
    export("check", "--handout", "--only-with-text", "--out", short)
    student = os.path.join(out, "student.html")
    export("check", "--open", "read", "--out", student)
    expect(SECRET not in read(student) and "Only for the presenter" not in read(student), "the student file holds speaker notes or a presenter-only slide")
    pdf = os.path.join(out, "handout.pdf")
    printed = export("check", "--pdf", "--out", pdf)
    pages = re.search(r"(\d+) pages", printed)
    expect(pages and int(pages.group(1)) >= 3, f"the handout PDF: {printed.strip()}")

    # The handout page, served: the talk as a reader has it. And the four pages each fetch
    # only their own files, core/ and theme/ (and reveal.js and its kin from vendor/).
    base = s.base
    page = s.new_page(viewport=(1280, 800))
    own = lambda: sorted({part for part in page.evaluate(  # noqa: E731
        "performance.getEntriesByType('resource').map((r) => new URL(r.name).pathname.split('/')[1])") if part not in ("api", "vendor", "slides", "thumbnails", "presentations")})  # (a talk shown in a frame is reached by its address)
    given = json.load(urllib.request.urlopen(base + "/api/deck/check?read=1"))
    expect(SECRET not in json.dumps(given) and "examples/secret/slide.html" not in [s["file"] for s in given["slides"]] and len(given["slides"]) == 16
           and all(s["id"] and s["id"] == deck.id_of(s["file"]) for s in given["slides"]), "the handout page is given speaker notes, a presenter-only slide, or slides without ids")
    page.goto(base + "/handout/?talk=check&slide=examples/maths/slide.html")
    page.wait_for_selector("html.deck-ready .st-notes")
    page.wait_for_function("document.querySelector('.st-title').textContent.includes('Maths')")
    seen = page.evaluate("""() => ({ text: document.querySelector('.st-body').textContent.includes('Why the square'),
      mark: document.querySelectorAll('.deck-controls [data-action=annotate]').length, edit: document.querySelectorAll('.deck-controls [data-action=edit]').length,
      editor: !!window.SlideEditor, back: document.querySelector('.vw-back').getAttribute('href'), caveat: document.querySelector('.st-saved').title })""")
    expect(seen["text"] and seen["mark"] == 1 and seen["edit"] == 0 and not seen["editor"] and seen["back"] == "/" and "Marks drawn on a slide are not kept" in seen["caveat"],
           f"the handout page: {seen}")
    page.fill(".st-area", "A note taken on the handout page.")
    page.evaluate("document.activeElement.blur()")
    page.keyboard.press("p")
    page.wait_for_function("document.documentElement.classList.contains('marking')")
    page.mouse.move(300, 300)
    page.mouse.down()
    page.mouse.move(420, 360, steps=4)
    page.mouse.up()
    expect(page.locator(".deck-marks > *").count() > 0, "the marking tools do not draw on the handout page")
    page.keyboard.press("Escape")
    if args.shots:
        page.wait_for_timeout(300)
        fixture.shot(page, "handout-app")
    expect(own() == ["core", "theme", "viewer"], f"Study mode (the handout page's address) fetched files from {own()}")  # (core: the colours of the pages, chrome.css)
    page.reload()
    page.wait_for_selector("html.deck-ready .st-notes")
    expect(page.evaluate("Object.keys(SlideReading.notes())") == [deck.id_of("examples/maths")] and page.locator(".deck-marks > *").count() == 0,
           "on the handout page a note was not kept under its slide's path, or marks were kept")
    page.add_init_script(fixture.LIST_VIEW)  # (the List's rows; Grid is the default)
    page.goto(base + "/")
    page.wait_for_selector("tr.talk")
    expect(own() == ["core", "library"], f"the library page fetched files from {own()}")
    page.goto(base + "/editor/?talk=check")
    page.wait_for_selector("html.deck-ready.editing")
    # (format: the format's own rules, format/rules/slide-html.json, which the editor reads its things' wrappers by: main.js)
    expect(own() == ["core", "editor", "format", "theme"], f"the editor page fetched files from {own()}")
    # The editor's parts a visit may never open come when first opened (editor/panel.js later()), each once:
    # at the start none of them, the rest of editor/ there.
    later = ["/editor/layout-panel.js", "/editor/layers.js", "/editor/theme-panel.js", "/editor/chat.js"]
    fetched = lambda name: page.evaluate("(name) => performance.getEntriesByType('resource').filter((r) => new URL(r.name).pathname === name).length", name)  # noqa: E731
    page.wait_for_selector('.sp-rail [data-panel="layers"]')
    expect([fetched(name) for name in later] == [0, 0, 0, 0] and fetched("/editor/editor.js") == 1 and fetched("/editor/builds.js") == 1,
           f"the editor fetched at its start a part loaded when first opened: {[fetched(name) for name in later]}")
    for panel in ("layout", "layers", "layout", "layers"):  # (opened twice each: asked for once)
        page.click(f'.sp-rail [data-panel="{panel}"]')
        page.wait_for_selector(f'.sp-panel:not([hidden])[data-panel="{panel}"] .sp-body > *')
    page.evaluate("SlideChat.toggle(true)")
    page.wait_for_selector("html.chatting .ws-chat")
    page.evaluate("SlideLooksMode.enter('theme')")  # (a built-in asks to make a copy: left with Esc)
    page.wait_for_function("document.querySelector('dialog[open]') || (window.SlideThemePanel && SlideThemePanel.editing())")
    page.keyboard.press("Escape")
    expect([fetched(name) for name in later] == [1, 1, 1, 1], f"a part loaded when first opened was fetched other than once: {[fetched(name) for name in later]}")
    page.goto(base + "/presenter/?talk=check")
    page.wait_for_selector(".present-view")
    expect(own() == ["core", "theme", "viewer"] and "/viewer/study.js" not in page.evaluate("performance.getEntriesByType('resource').map((r) => new URL(r.name).pathname).join(' ')"),
           f"the cockpit (the presenter page's address) fetched files from {own()}, or Study mode's")
    # Opened by its address, the cockpit offers to open the window for the audience, and then steers it.
    page.wait_for_selector(".pv-say:not([hidden]) button")
    with page.context.expect_page() as opened:
        page.locator(".pv-say button.pv-main").click()
    shown = opened.value
    shown.wait_for_selector("html.deck-ready")
    page.wait_for_function("SlidePresenter.state().attached")
    page.locator(".present-view").focus()
    page.keyboard.press("ArrowRight")
    shown.wait_for_function("Reveal.getIndices().h === 1")
    page.keyboard.press("q")  # Q asks, Q again ends it; Esc ends nothing
    page.keyboard.press("q")
    page.wait_for_selector(".st-said:not([hidden])")  # (Read, at that slide)
    shown.wait_for_event("close") if not shown.is_closed() else None
    expect(shown.is_closed() and "Presentation ended" in page.locator(".st-said").inner_text(), "ending from the presenter page did not close the audience's window, or did not come back to Read")

    page = s.new_page(offline=True, accept_downloads=True, viewport=(1280, 800))
    errors, asked = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("request", lambda r: None if r.url.startswith(("file:", "data:", "blob:")) else asked.append(r.url))
    address = lambda path: "file://" + path  # noqa: E731

    # The handout: one page, every slide with its text, chapter by chapter.
    page.goto(address(handout))
    page.wait_for_selector(".deck-reading")
    seen = page.evaluate("""() => ({
      items: document.querySelectorAll('.reading-item').length,
      chapters: [...document.querySelectorAll('.reading-chapter > h2')].map((h) => h.textContent),
      contents: document.querySelectorAll('.reading-contents li').length,
      maths: document.querySelectorAll('.reading-text .katex').length,
      copies: [...document.querySelectorAll('.reading-slide .slide-copy')].filter((c) => c.getBoundingClientRect().width > 400).length,
      talk: getComputedStyle(document.querySelector('body > .reveal')).display,
      scrolls: document.documentElement.scrollHeight > innerHeight * 2,
      hidden: [...document.querySelectorAll('.reading-slide .fragment')].filter((f) => getComputedStyle(f).opacity !== '1' || getComputedStyle(f).visibility === 'hidden').length,
      video: document.querySelectorAll('.reading-slide .video-box a[href*="youtube.com/watch"]').length,
      beside: (() => { const item = [...document.querySelectorAll('.reading-item')].find((i) => i.querySelector('.reading-text'));
        const a = item.querySelector('.reading-slide').getBoundingClientRect(), b = item.querySelector('.reading-text').getBoundingClientRect(); return b.left > a.right; })(),
    })""")
    expect(seen["items"] == 16 and seen["copies"] == 16, f"the handout shows {seen['items']} slides ({seen['copies']} drawn) of 16")
    expect(seen["chapters"] == ["Layouts", "Video", "Code, maths and steps"] and seen["contents"] == 3, f"the handout's chapters: {seen['chapters']}, contents {seen['contents']}")
    expect(seen["maths"] >= 5, f"the manuscript's maths is not drawn in the handout ({seen['maths']} formulas)")
    expect(seen["talk"] == "none" and seen["scrolls"], "the handout is not a page that scrolls on its own")
    expect(seen["hidden"] == 0, f"{seen['hidden']} step(s) of a slide are hidden in the handout")
    expect(seen["video"] == 1, "the YouTube slide is not a picture with a link in the handout")
    expect(seen["beside"], "on a wide screen the manuscript is not beside its slide")
    if args.shots:
        page.evaluate("[...document.querySelectorAll('.reading-item')].find((i) => i.querySelector('.reading-text .katex')).scrollIntoView({ block: 'center' })")
        fixture.shot(page, "handout")
    page.set_viewport_size({"width": 600, "height": 800})
    page.reload()
    page.wait_for_selector(".deck-reading")
    expect(page.evaluate("""() => { const item = [...document.querySelectorAll('.reading-item')].find((i) => i.querySelector('.reading-text'));
        return item.querySelector('.reading-text').getBoundingClientRect().top > item.querySelector('.reading-slide').getBoundingClientRect().bottom - 1
          && document.documentElement.scrollWidth <= innerWidth; }"""), "on a narrow screen the manuscript is not below its slide")
    page.set_viewport_size({"width": 1280, "height": 800})
    page.goto(address(short))
    page.wait_for_selector(".deck-reading")
    expect(page.locator(".reading-item").count() == with_text, "--only-with-text does not show just the slides with a manuscript")

    # The student file: the talk with the text beside it, and the reader's own notes.
    page.goto(address(student))
    page.wait_for_selector("html.deck-ready")
    # The checks name the example slides by their short names; a slide is found by its file.
    go = lambda slide: page.evaluate("(f) => Reveal.slide(SLIDE_DECK.slides.findIndex((s) => s.file === f))", f"examples/{slide}/slide.html")  # noqa: E731  (a slide's id is its word id now; found by its file)
    place = lambda slide: page.evaluate("(f) => SLIDE_DECK.slides.findIndex((s) => s.file === f)", f"examples/{slide}/slide.html")  # noqa: E731
    expect(page.evaluate("SLIDE_DECK.slides.length") == 16 and place("secret") == -1, "the student file has the presenter-only slide")
    expect(page.evaluate("!window.SlideEditor && !document.querySelector('.deck-controls [data-action=edit]')"), "the student file has the editor")
    box = page.evaluate("(() => { const a = document.querySelector('.st-slot').getBoundingClientRect(), b = document.querySelector('.st-notes').getBoundingClientRect(), t = document.querySelector('.st-paper').getBoundingClientRect(); return [a.right, b.left, a.height, b.height, t.top, a.bottom]; })()")
    expect(box[1] > box[0] and abs(box[2] - box[3]) < 1 and box[4] > box[5], f"the notes are not beside the slide at its height, with the text under them: {box}")
    go("maths")
    page.wait_for_function("document.querySelector('.st-title').textContent.includes('Maths')")
    expect(page.locator(".st-body .katex").count() >= 5 and "Why the square" in page.locator(".st-body").inner_text(), "the page does not show the slide's manuscript")
    go("steps")
    page.wait_for_function("document.querySelector('.st-body .reading-none')")
    go("maths")
    page.wait_for_function("document.querySelector('.st-title').textContent.includes('Maths')")
    page.fill(".st-area", "Ask about the factor one half.")
    go("two-col")
    page.wait_for_function("document.querySelector('.st-title').textContent.includes('Two columns')")
    page.fill(".st-area", "The robot picture is from the examples.")
    before = place("maths")
    dots = page.evaluate("[...new Set([...document.querySelectorAll('.chrome-chapters .dots i.noted')].map((d) => d.dataset.go))].sort()")
    expect(dots == sorted([str(before), str(place("two-col"))]), f"the dots of the slides with a note: {dots}")
    page.evaluate("document.activeElement.blur()")  # keys typed in the notes box are text, not commands
    page.keyboard.press("o")
    page.wait_for_selector(".deck-overview")
    expect(page.locator(".overview-cell.noted").count() == 2, "the overview does not mark the slides with a note")
    page.keyboard.press("Escape")
    page.reload()
    page.wait_for_selector("html.deck-ready")
    go("maths")
    page.wait_for_function("document.querySelector('.st-title').textContent.includes('Maths')")
    expect(page.input_value(".st-area") == "Ask about the factor one half.", "a note is gone after the page was loaded again")
    if args.shots:
        page.wait_for_timeout(400)
        fixture.shot(page, "student")

    # Search, and the reading view with the notes in it.
    page.fill(".st-search", "factor half")
    expect(page.locator(".st-found li").count() == 1 and "Maths" in page.locator(".st-found li").first.inner_text(), "the search in the file does not find a word of a note")
    page.fill(".st-search", "Newton")
    expect("Maths" in page.locator(".st-found li").first.inner_text(), "the search in the file does not find a word of a manuscript")
    page.fill(".st-search", "")
    page.evaluate("document.activeElement.blur()")
    # Print with your notes: the whole presentation as a page for the printer (the reading view on screen is gone, 2026-12-01).
    page.evaluate("window.print = () => {}")
    page.click(".vw-bar button[title^='Print']")
    page.locator(".vw-menu button", has_text="Print with your notes").click()
    page.wait_for_selector(".deck-reading.print-only", state="attached")
    shown = page.evaluate("""() => ({ items: document.querySelectorAll('.deck-reading .reading-item').length,
      text: document.querySelector('.deck-reading').textContent.includes('Why the square'),
      notes: [...document.querySelectorAll('.deck-reading textarea')].map((t) => t.value).filter(Boolean) })""")
    expect(shown["items"] == 16 and shown["text"] and len(shown["notes"]) == 2, f"the printed page: {shown}")
    page.evaluate("dispatchEvent(new Event('afterprint'))")
    expect(page.locator(".deck-reading").count() == 0, "the printed page stays after printing")
    before_w = page.evaluate("document.querySelector('.st-slot').getBoundingClientRect().width")
    page.click(".st-notes-close")
    expect(not page.locator(".st-notes").is_visible() and page.evaluate("document.querySelector('.st-slot').getBoundingClientRect().width") >= before_w,
           "hiding the notes does not leave the slide its room")
    page.click(".vw-bar button[aria-label^='Your notes']")

    # Download, and import into a browser that has no notes.
    with page.expect_download() as download:
        page.click(".vw-bar button[title^='Print']")
        page.click(".vw-menu button:has-text('Download your notes')")
    notes = os.path.join(out, "notes.md")
    download.value.save_as(notes)
    written = read(notes)
    expect(f"<!-- slide: {deck.id_of('examples/maths')} -->" in written and "Ask about the factor one half." in written and "## " in written, f"the downloaded notes: {written!r}")
    second = s.new_page(offline=True, viewport=(1280, 800))
    fresh = second.context
    second.goto(address(student))
    second.wait_for_selector("html.deck-ready")
    expect(second.locator(".chrome-chapters .dots i.noted").count() == 0, "a browser that never saw the file already has notes")
    second.set_input_files("input[type=file]", notes)
    second.wait_for_function("document.querySelector('.st-said') && document.querySelector('.st-said').textContent.includes('Loaded 2')")
    second.evaluate("Reveal.slide(SLIDE_DECK.slides.findIndex((s) => s.file === 'examples/maths/slide.html'))")
    second.wait_for_function("document.querySelector('.st-title').textContent.includes('Maths')")
    expect(second.input_value(".st-area") == "Ask about the factor one half.", "imported notes are not on their slides")
    fresh.close()

    # A new order, a slide renamed and a slide taken out: the notes follow their slides, and none is lost.
    changed = deck.load("check")
    code = changed["outline"][3]["items"]
    code.append(code.pop(1))  # the maths slide goes last in its chapter
    deck.save("check", changed)
    deck.move_slide("examples/maths/slide.html", "examples/energy")  # (to another topic: its folder goes with it)
    deck.remove_reference("check", "examples/two-col/slide.html")
    export("check", "--open", "read", "--out", student)
    page.goto(address(student))
    page.wait_for_selector("html.deck-ready")
    expect(place("maths") == -1 and place("energy/maths") not in (-1, before) and page.evaluate(f"SLIDE_DECK.slides[{place('energy/maths')}].id") == deck.id_of("examples/energy/maths"),  # (a moved slide keeps its id, which its notes are kept under)
           f"the slide did not move (place {place('energy/maths')}, before {before})")
    go("energy/maths")
    page.wait_for_function("document.querySelector('.st-title').textContent.includes('Maths')")
    expect(page.input_value(".st-area") == "Ask about the factor one half.", "a note did not follow its slide to its new place")
    with page.expect_download() as download:
        page.click(".vw-bar button[title^='Print']")
        page.click(".vw-menu button:has-text('Download your notes')")
    download.value.save_as(notes)
    written = read(notes)
    expect("# Notes on removed slides" in written and written.index("robot picture") > written.index("# Notes on removed slides"),
           f"the note of a removed slide is not kept in the download: {written!r}")
    expect(not asked, f"a file for readers asked the network for {asked[:3]}")
    expect(not errors, f"errors in the page: {errors[:3]}")  # (its console errors too: kept)

    # The tutorial that comes with the tool is its manual in Read mode and in the PDF: every slide
    # carries a handout text and speaker notes, inside the slide (a file that is one <section> keeps them in it).
    tutorial = sorted(glob.glob(os.path.join(deck.ROOT, "slides", "tutorial", "*", "slide.html")))
    bare = []
    for path in tutorial:
        with open(path, encoding="utf-8") as f:
            text = f.read()
        whole = text.lstrip().startswith("<section")
        inside = text.rstrip().endswith("</section>") and text.rstrip().rfind("</aside>") < text.rstrip().rfind("</section>") if whole else True
        if not deck.manuscript_of(text) or 'class="notes"' not in text or not inside:
            bare.append(os.path.basename(os.path.dirname(path)))
    expect(len(tutorial) >= 25 and not bare, f"tutorial slides without handout text or notes, or with them outside the slide: {bare}")

    sizes = []
    examples = fixture.examples_copy(scratch)  # (an export writes beside the presentation: never in the tool's own folder)
    for mode in ("--handout", "--open=read"):
        target = os.path.join(scratch, f"slide-deck-size{mode}.html")  # (the check's own folder: two browsers' runs shared one in /tmp)
        # The tutorial, from a copy of the examples that come with the tool, whichever library is open.
        result = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", "tutorial", mode, "--no-posters", "--out", target],
                                capture_output=True, text=True, env={**os.environ, "SLIDE_DECK_HOME": examples})
        if result.returncode == 0:
            sizes.append(f"{mode[2:]} {os.path.getsize(target) / 1048576:.1f} MB")
            os.remove(target)
    if sizes:
        print(f"  reading: the tutorial as {' and '.join(sizes)}, opened from disk and offline")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
