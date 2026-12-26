#!/usr/bin/env python3
"""Try the one viewer (viewer/): the same Study mode and cockpit served live and compiled into an export.

A fixture library is made in a temporary git repository (fixture.py) and exported twice, for
students and for the presenter. Checked: the exported file opens in Study mode from disk; the
reader's notes are typed, kept in this browser across a reload, downloaded as Markdown with the
slide titles, and loaded back; Present opens the cockpit from the file itself, and the audience's
window it opens (the same file) follows the speaker view; the student copy holds no speaker-note
text anywhere, the presenter's copy does and its cockpit shows them; the old minimal presenter
(reveal.js's notes plugin, S) is gone from the file and the tool; Study mode at phone width puts
the notes under the slide with no page scrolling sideways; the same slide is drawn pixel for
pixel alike in Study mode and in the cockpit, live and from the export; the editor's split Present
button: its main part opens the cockpit, each item of its ▾ its mode, the keys work, and the
preference presenter.default_mode changes what the main part does; selected text readable in Read, presenting and an export, in numbers; a video's poster (a YouTube video's over its
player until a click). Run by `./slide check --browser`.

usage: viewer-check.py [--shots DIR]
"""
import base64
import os
import re
import subprocess
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
import parity  # noqa: E402  (its DIFF: two pictures' differing colour values, in the browser)
from fixture import expect  # noqa: E402  (one copy for every check)


def export(work, scratch, name, *flags):
    out = os.path.join(scratch, name + ("-notes" if "--with-notes" in flags else "") + ".html")
    run = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", name, "--no-posters", "--force", "--out", out, *flags],
                         capture_output=True, text=True, env={**os.environ, "SLIDE_DECK_HOME": work})
    if run.returncode != 0:
        sys.exit("export failed: " + run.stderr[-400:])
    return out


def pictures(work):
    """The talk "pictures": eight slides, each with a picture of its own (p0.png … p7.png)."""
    fixture.add_slides(work, {f"pics/p{n}": f'<section id="{{id}}">\n  <div class="el el-text"><h2>Picture {n}</h2></div>\n  <div class="el el-picture"><img src="p{n}.png" alt="Picture {n}"></div>\n</section>\n' for n in range(8)})
    for n in range(8):
        with open(os.path.join(work, "slides", "pics", f"p{n}", f"p{n}.png"), "wb") as f:
            f.write(fixture.png(64, 36, (30 * n, 90, 160)))
    deck.save("pictures", {"title": "Pictures", "outline": [{"slide": f"pics/p{n}"} for n in range(8)]})
    # The talk "posters": a YouTube video and a video of the slide's own, each with a poster beside it (still.png).
    fixture.add_slides(work, {"films/online": '<section id="{id}">\n  <div class="el el-text"><h2>Online</h2></div>\n  <div class="el el-video"><youtube-video src="https://youtu.be/dQw4w9WgXcQ" poster="still.png"></youtube-video></div>\n</section>\n',
                              "films/own": '<section id="{id}">\n  <div class="el el-text"><h2>Own</h2></div>\n  <div class="el el-video"><video data-src="clip.mp4" poster="still.png" controls></video></div>\n</section>\n',
                              # (placed by hand, its width and height given, and no poster: its still is the play mark alone)
                              "films/placed": '<section id="{id}">\n  <div class="el el-video" style="position:absolute; left:130px; top:72px; width:1020px; height:576px"><youtube-video src="https://youtu.be/dQw4w9WgXcQ"></youtube-video></div>\n</section>\n'})
    for name in ("online", "own"):
        with open(os.path.join(work, "slides", "films", name, "still.png"), "wb") as f:
            f.write(fixture.png(64, 36, (200, 120, 40)))
    with open(os.path.join(work, "slides", "films", "own", "clip.mp4"), "wb") as f:
        f.write(b"\x00\x00\x00\x18ftypmp42")
    deck.save("posters", {"title": "Posters", "outline": [{"slide": "films/online"}, {"slide": "films/own"}, {"slide": "films/placed"}]})


# Selected text on the slide shown, over its background or each colour given: [words to block, block to background].
SELECTED = """(colours) => { const slide = document.querySelector('.reveal .slides section.present:not(.stack)'), words = slide.querySelector('h1, h2, p, li'), was = slide.getAttribute('style');
  const lum = (c) => { const n = c.match(/-?[\\d.]+(?:e-?\\d+)?/g).map(Number), at = /^color\\(srgb-linear/.test(c) ? n.slice(0, 3) : n.slice(0, 3).map((v) => { v = /^color/.test(c) ? v : v / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * at[0] + 0.7152 * at[1] + 0.0722 * at[2]; };
  const apart = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return Math.round((x + 0.05) / (y + 0.05) * 10) / 10; };
  const read = (behind) => { const s = getComputedStyle(words, '::selection'); return [apart(s.color, s.backgroundColor), apart(s.backgroundColor, behind)]; };
  if (colours) return colours.map((c) => { slide.classList.remove('has-dark-background', 'has-light-background'); slide.style.setProperty('--slide-background', c); const got = read(c); slide.setAttribute('style', was || ''); return got; });
  const back = getComputedStyle(Reveal.getSlideBackground(slide)).backgroundColor, probe = document.createElement('i');
  probe.style.background = 'var(--background)'; slide.append(probe);
  const theme = getComputedStyle(probe).backgroundColor; probe.remove();
  return read(back.startsWith('rgba') ? theme : back); }"""


def selected(page, where):
    """The LiU title slide and a white one, in the view the page shows (it is left at slide 3)."""
    for at, name in ((0, "the LiU title slide"), (2, "a white slide")):
        page.evaluate(f"Reveal.slide({at})")
        page.wait_for_function(f"Reveal.getIndices().h === {at}")
        got = page.evaluate(SELECTED, None)
        expect(got[0] >= 7 and got[1] >= 3, f"selected text, {where}, {name}: the words {got[0]} to 1 on the block, the block {got[1]} to 1 on the slide")
        print(f"  selected text, {where}, {name}: {got}")


def main():
    s = fixture.session(browser=False, setup=pictures)
    work, scratch, base = s.work, s.scratch, s.base
    student = export(work, scratch, "check")
    mine = export(work, scratch, "check", "--with-notes")
    notes_text = ("The audience does not see this", "The speaker notes of this slide")
    # --- what the files hold
    held = open(student, encoding="utf-8").read()
    expect(not any(t in held for t in notes_text) and "<aside class=\\\"notes\\\">" not in held,
           "the student copy holds no speaker-note text anywhere in the file")
    expect(all(t in open(mine, encoding="utf-8").read() for t in notes_text), "the presenter's copy holds the speaker notes")
    expect("RevealNotes" not in held and "notes.js" not in held and "Speaker notes view" not in held
           and not os.path.exists(os.path.join(deck.ROOT, "presenter")) and not os.path.exists(os.path.join(deck.ROOT, "handout"))
           and "RevealNotes" not in open(os.path.join(deck.APP, "theme", "deck.js"), encoding="utf-8").read(),
           "the old minimal presenter (reveal.js's notes plugin, S) and the old pages are gone")

    page = s.new_page(viewport=(1280, 800), accept_downloads=True)
    context = page.context

    # --- the export opens in Study mode, from disk
    page.goto("file://" + student + "#/2")
    page.wait_for_selector("html.deck-ready .st-notes")
    expect(page.evaluate("document.documentElement.dataset.viewer") == "study" and "live in this browser" in page.get_attribute(".st-saved", "title"),
           "the exported file opens in Study mode, saying the notes live in this browser")
    fixture.shot(page, "export-study")
    selected(page, "Read in an exported file")
    many = ["rgb(17, 19, 23)", "rgb(118, 118, 118)", "rgb(145, 145, 145)", "rgb(146, 146, 146)", "rgb(255, 212, 0)", "rgb(255, 0, 0)", "rgb(0, 0, 255)", "rgb(0, 199, 239)", "rgb(255, 255, 255)", "rgb(10, 63, 158)", "rgb(0, 130, 60)"]
    got = dict(zip(many, page.evaluate(SELECTED, many)))
    expect(all(a >= 7 and b >= 3 for a, b in got.values()), f"selected text on any theme colour, worked out without a script: {got}")
    single = s.new_page(viewport=(1280, 720))
    single.goto("file://" + student + "?single#/2")
    single.wait_for_selector("html.deck-ready")
    selected(single, "an exported file presented")
    single.goto(base + "/presentations/check/?single#/2")
    single.wait_for_selector("html.deck-ready")
    selected(single, "presenting")
    single.context.close()
    # --- notes: typed, kept across a reload, downloaded as Markdown, loaded back
    page.fill(".st-area", "Ask about bullets")
    page.wait_for_timeout(200)
    page.reload()
    page.wait_for_selector("html.deck-ready .st-notes")
    expect(page.input_value(".st-area") == "Ask about bullets", "a note typed is still there after the file is opened again")
    with page.expect_download() as got:
        page.locator(".vw-bar button[title^='Print']").click()
        page.locator(".vw-menu button", has_text="Download your notes").click()
    text = open(got.value.path(), encoding="utf-8").read()
    expect(text.startswith("# Your notes: ") and "## 3. A heading and bullets" in text and "Ask about bullets" in text and got.value.suggested_filename.endswith(".md"),
           f"the notes download as Markdown, under the slide titles: {text[:160]!r}")
    loaded = os.path.join(scratch, "loaded.md")
    with open(loaded, "w", encoding="utf-8") as f:
        f.write(text.replace("Ask about bullets", "Ask about bullets\n\nAnd about links"))
    page.evaluate("localStorage.clear()")
    page.reload()
    page.wait_for_selector("html.deck-ready .st-notes")
    page.set_input_files("input[type=file]", loaded)
    page.wait_for_timeout(300)
    expect("And about links" in page.input_value(".st-area"), "Load notes reads a Markdown file of notes back")
    # Printing includes them: Print with your notes prints the note under its slide.
    page.evaluate("window.print = () => {}")
    page.locator(".vw-bar button[title^='Print']").click()
    page.locator(".vw-menu button", has_text="Print with your notes").click()
    page.wait_for_selector(".deck-reading.print-only", state="attached")
    expect("And about links" in page.locator('.reading-item[data-place="2"] .reading-printed').text_content(), "the printed page holds the notes")
    page.evaluate("dispatchEvent(new Event('afterprint'))")

    # --- phone width: the notes under the slide, nothing wider than the screen
    phone = context.new_page()
    phone.set_viewport_size({"width": 390, "height": 844})
    phone.goto("file://" + student + "#/2")
    phone.wait_for_selector("html.deck-ready .st-notes")
    side, slide = phone.locator(".st-notes").bounding_box(), phone.locator(".st-slot").bounding_box()
    expect(side["y"] >= slide["y"] + slide["height"] - 2 and phone.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"),
           f"at phone width the notes are under the slide and nothing scrolls sideways: {side}, {slide}")
    fixture.shot(phone, "export-study-phone")
    phone.close()

    # --- Present from the file: the cockpit, and the audience's window from the same file, in step
    page.goto("file://" + mine + "?present#/2")
    page.wait_for_selector(".pv-count")
    page.wait_for_function("document.querySelector('.pv-count').textContent.startsWith('3 /')")
    expect("The audience does not see this" not in page.locator(".pv-notes").inner_text(), "slide 3's notes are its own")
    with page.expect_popup() as pop:
        page.locator("button", has_text="Open the audience's window").click()
    audience = pop.value
    audience.wait_for_selector("html.deck-ready")
    expect(audience.url.startswith("file://" + mine + "?audience"), f"the audience's window is the same file: {audience.url}")
    page.keyboard.press("ArrowRight")
    audience.wait_for_function("Reveal.getIndices().h === 3", timeout=5000)
    audience.keyboard.press("ArrowRight")
    page.wait_for_function("document.querySelector('.pv-count').textContent.startsWith('5 /')", timeout=5000)
    expect(True, "the speaker view and the audience's window, both from the file, follow each other")
    page.goto("about:blank")  # (only the #/n would change: the page would not be opened again)
    page.goto("file://" + mine + "?present#/12")  # the slide about speaker notes, which has some
    page.wait_for_function("document.querySelector('.pv-count') && document.querySelector('.pv-count').textContent.startsWith('13 /')")
    page.wait_for_timeout(500)
    expect("The audience does not see this" in page.locator(".pv-notes").inner_text(), "the presenter's copy's cockpit shows the speaker notes")
    audience.close()
    page.goto("file://" + student + "?present#/12")
    page.wait_for_function("document.querySelector('.pv-count') && document.querySelector('.pv-count').textContent.startsWith('13 /')")
    page.wait_for_timeout(500)
    expect("No notes" in page.locator(".pv-notes").inner_text(), "the student copy's cockpit runs without notes")

    # (The reader's notes of the steps above would ring their slide's dot in the file only.)
    page.evaluate("localStorage.clear()")

    # --- parity: the same slide, live and from the export, in Study mode and in the cockpit
    def study_slide(url):
        page.goto("about:blank")
        page.goto(url)
        page.wait_for_selector("html.deck-ready .st-notes")
        page.evaluate("document.fonts.ready")
        page.wait_for_timeout(600)
        return page.locator(".reveal .slides").screenshot()

    def cockpit_slide(url):
        page.goto("about:blank")
        page.goto(url)
        page.wait_for_selector(".pv-count")
        frame = next(f for f in page.frames if "relay" in f.url)
        frame.wait_for_selector("html.deck-ready")
        frame.evaluate("document.fonts.ready")
        page.wait_for_timeout(800)
        # (The offer to open the audience's window lies over the slide, at its own moment: put away.)
        page.evaluate("document.querySelectorAll('.pv-say').forEach((s) => { s.hidden = true; })")
        # The one known difference: at the preview's small scale the theme's SVG logo is drawn a few pixels'
        # antialiasing apart in the file (decoded before the slide is scaled) and live (after), though the CSS
        # is byte for byte the same. It is left out here, and nothing else; in Study mode it is not.
        frame.evaluate("document.querySelectorAll('.chrome-logo').forEach((e) => { e.style.visibility = 'hidden'; })")
        page.wait_for_timeout(100)
        return page.locator("iframe.pv-now").screenshot()
    # Study mode: a text slide and a picture slide, the whole slide. The cockpit: text, code and maths
    # (a picture, like the logo, is drawn a hair apart at the preview's scale; see cockpit_slide).
    for n in (2, 5):
        live_study, file_study = study_slide(f"{base}/presentations/check/?study#/{n}"), study_slide(f"file://{student}#/{n}")
        expect(live_study == file_study, f"slide {n + 1} in Study mode is the same pixels live and from the export")
    # A font that comes with the tool (the liu theme's Carlito, 2026-12-09) is drawn at the preview's small scale a few
    # glyphs' antialiasing apart live (fetched from /theme/looks/fonts/) and in the file (inside it), as the logo is: the
    # cockpit's pictures may differ in at most a few hundred colour values, the slide's size and everything else alike
    # (text that is missing or in another font differs in thousands). In Study mode, at full size, they are the same.
    uri = lambda shot: "data:image/png;base64," + base64.b64encode(shot).decode()  # noqa: E731
    for n in (2, 10, 11):
        # (The tool's cockpit is the presenter's, with the notes: so is the copy it is held against.)
        live_present, file_present = cockpit_slide(f"{base}/presentations/check/?present#/{n}"), cockpit_slide(f"file://{mine}?present#/{n}")
        found = page.evaluate(parity.DIFF, [uri(live_present), uri(file_present)])
        expect(not found["size"] and found["count"] <= 600,
               f"slide {n + 1} in the cockpit is the same pixels live and from the export (but for a shipped font's antialiasing): {found}")

    # --- the editor's split Present button
    editor = context.new_page()
    editor.goto(f"{base}/editor/?talk=check")
    editor.wait_for_selector(".ws-present")
    with editor.expect_popup() as pop:
        editor.locator(".ws-present").click()
    pop.value.wait_for_selector("html.deck-ready")
    expect(editor.locator("iframe.ws-presenter").get_attribute("src").startswith("/presentations/check/?present"),
           "the main part of Present opens the cockpit, with the audience's window")
    editor.frame_locator("iframe.ws-presenter").locator(".pv-end, button:has-text('End')").first.click()
    editor.wait_for_selector("iframe.ws-presenter", state="detached")
    editor.locator(".ws-present-more").click()
    items = editor.eval_on_selector_all(".tb-menu button", "(all) => all.map((b) => [b.dataset.item, b.querySelector('small') ? b.querySelector('small').textContent : ''])")
    names = [i[0] for i in items]
    expect(names == ["present-cockpit", "present-cockpit-here", "present-single", "present-study", "present-export"]
           and dict(items)["present-cockpit"] == "F5 or Ctrl+Enter" and dict(items)["present-single"] == "Alt+F5",
           f"the ▾ lists every way to open the talk, each with its key: {items}")
    editor.locator(".tb-menu button[data-item='present-single']").click()
    editor.wait_for_selector("iframe.ws-single")
    single = editor.frame_locator("iframe.ws-single")
    single.locator("html.deck-ready.deck-single").wait_for()
    editor.locator("iframe.ws-single").focus()
    editor.keyboard.press("5")
    editor.keyboard.press("Enter")
    editor.wait_for_timeout(300)
    at = editor.evaluate("document.querySelector('iframe.ws-single').contentWindow.Reveal.getIndices().h")
    expect(at == 4 and not any(f.url.endswith("?present") for f in editor.frames), f"on this screen only: no cockpit, and a number and Enter go to that slide ({at})")
    editor.keyboard.press("Escape")
    editor.wait_for_selector("iframe.ws-single", state="detached")
    expect(editor.evaluate("SlideEditor.internal ? true : true"), "Esc leaves the single screen")
    with editor.expect_popup() as pop:
        editor.locator(".ws-present-more").click()
        editor.locator(".tb-menu button[data-item='present-study']").click()
    study = pop.value
    study.wait_for_selector("html.deck-ready .st-notes")
    expect("?read" in study.url, f"Read opens in a tab of its own: {study.url}")
    # The address ?study (Read's mode is called study inside the viewer) opens Read.
    study.goto(study.url.replace("?read", "?study"))
    study.wait_for_selector("html.deck-ready .st-notes")
    expect(study.eval_on_selector_all(".vw-mode.on", "(all) => all.map((b) => b.textContent)") == ["Read"], "?study is not read as Read")
    study.close()
    # The keys: Alt+F5 is the single screen.
    editor.bring_to_front()
    editor.keyboard.press("Alt+F5")
    editor.wait_for_selector("iframe.ws-single")
    editor.frame_locator("iframe.ws-single").locator("html.deck-ready.deck-single").wait_for()
    editor.locator("iframe.ws-single").focus()
    editor.keyboard.press("Escape")
    editor.wait_for_selector("iframe.ws-single", state="detached")
    expect(True, "Alt+F5 presents on this screen only, and Esc leaves")
    # The preference changes what the main part (and F5) does.
    fixture.prefer(work, {"presenter.default_mode": "single"})
    editor.reload()
    editor.wait_for_selector(".ws-present")
    expect("on this screen only" in editor.locator(".ws-present").get_attribute("title"), "the main button says what it does now")
    editor.locator(".ws-present").click()
    editor.wait_for_selector("iframe.ws-single")
    expect(editor.locator("iframe.ws-presenter:not(.ws-single)").count() == 0, "with presenter.default_mode single, Present opens the talk on this screen only")
    fixture.prefer(work, {})

    # --- a slide's pictures load as it comes near (loading="lazy", the two slides either side fetched ahead), and
    # all of them where every slide is on show: the overview, Read
    lazy = s.new_page(viewport=(1280, 720))
    fetched = set()
    lazy.on("request", lambda request: fetched.update(re.findall(r"/(p\d)\.png", request.url)))
    lazy.goto(f"{base}/presentations/pictures/?single")
    lazy.wait_for_selector("html.deck-ready section.present img")
    lazy.wait_for_function("document.querySelector('section.present img').complete")
    lazy.wait_for_timeout(300)
    first = sorted(fetched)
    lazy.keyboard.press("End")
    lazy.wait_for_function("document.querySelector('section.present img[alt=\"Picture 7\"]')?.complete")
    lazy.wait_for_timeout(300)
    last = sorted(fetched)
    lazy.evaluate("Reveal.toggleOverview(true)")
    lazy.wait_for_selector(".reveal.overview")
    lazy.wait_for_timeout(500)
    expect(first == ["p0", "p1", "p2"] and last == ["p0", "p1", "p2", "p5", "p6", "p7"] and len(fetched) == 8 and not open(os.path.join(work, "slides", "pics", "p3", "slide.html")).read().count("loading"),
           f"a slide's pictures load as it comes near, every one in the overview, and nothing is written: at the start {first}, at the end {last}, in the overview {sorted(fetched)}")
    fetched.clear()
    lazy.goto(f"{base}/presentations/pictures/?study")
    lazy.wait_for_selector("html.deck-ready")
    lazy.wait_for_timeout(300)
    read_first = sorted(fetched)
    lazy.keyboard.press("End")
    lazy.wait_for_timeout(800)
    expect("p7" in fetched and len(read_first) < 8, f"in Read the last slide's picture loads when it is reached: at the start {read_first}, at the end {sorted(fetched)}")

    # --- a video's poster: a YouTube video shows its own (the slide's still.png, nothing fetched for it) over the player
    # with a play mark until a click plays it (a loaded player told to through YouTube's messages, else loaded to play
    # at once); a video of the slide's own gives it to the browser's player.
    films = s.new_page(viewport=(1280, 720))
    films.goto(f"{base}/presentations/posters/?single")
    films.wait_for_selector("html.deck-ready")
    films.wait_for_timeout(400)
    cover = films.evaluate("""() => { const b = document.querySelector('section.present .video-box'); const c = b && b.querySelector('.poster-cover');
        const img = c && c.querySelector('img.poster');
        return b && { shown: !!c && getComputedStyle(c).display !== 'none', src: img ? img.getAttribute('src') : '', drawn: img ? img.naturalWidth : 0,
                      ytimg: [...document.querySelectorAll('img')].some((i) => /ytimg/.test(i.src)) }; }""")
    films.click("section.present .poster-cover")
    films.wait_for_timeout(300)
    played = films.evaluate("""() => { const b = document.querySelector('section.present .video-box'); const f = b.querySelector('iframe');
        return { gone: getComputedStyle(b.querySelector('.poster-cover')).display === 'none', playing: /enablejsapi=1/.test(f.getAttribute('src') || '') || /autoplay=1/.test(f.dataset.deckSrc || '') }; }""")
    expect(cover and cover["shown"] and cover["src"].endswith("still.png") and cover["drawn"] == 64 and not cover["ytimg"] and played["gone"] and played["playing"],
           f"a YouTube video's poster over its player until a click plays it: {cover} {played}")
    films.keyboard.press("ArrowRight")
    films.wait_for_timeout(500)
    own = films.evaluate("() => { const v = document.querySelector('section.present video'); return v && (v.getAttribute('poster') || ''); }")
    expect(own and own.endswith("still.png"), f"a video of the slide's own keeps its poster: {own!r}")
    # A thumbnail of a video placed by hand (its wrapper's width and height given): the play mark, its size, in the middle
    # of the video's box, not stretched to the box from its middle (the rules of a placed thing's one element, 2026-12-10).
    films.goto(f"{base}/presentations/posters/?thumb=3")
    films.wait_for_selector("html.deck-ready")
    mark = films.evaluate("""() => { const p = document.querySelector('.video-box .play'); const r = p && p.getBoundingClientRect();
        return r && [r.x, r.y, r.width, r.height].map(Math.round); }""")
    expect(mark == [574, 314, 132, 92], f"a video placed by hand: its thumbnail's play mark in the middle of its box, 132 by 92: {mark}")

    # --- the checks are offline (fixture.offline): the fights presentation's YouTube players, and a window the page opens
    # on an outside address, are asked for and stopped in the browser; nothing from outside this machine is answered.
    fights = s.new_page(viewport=(1280, 720))
    asked, answered = [], []
    fights.context.on("request", lambda r: fixture.OUTSIDE.match(r.url) and asked.append(r.url))
    fights.context.on("requestfinished", lambda r: fixture.OUTSIDE.match(r.url) and answered.append(r.url))
    s.goto("/presentations/fights/", "html.deck-ready", page=fights)
    for i in range(fights.evaluate("Reveal.getTotalSlides()")):
        fights.evaluate("(i) => Reveal.slide(i)", i)
        fights.wait_for_timeout(400)
    with fights.expect_popup() as pop:
        fights.evaluate("window.open('https://example.com/offline')")
    pop.value.wait_for_timeout(500)
    expect(any("youtube" in u for u in asked) and "https://example.com/offline" in asked and not answered,
           f"no request leaves the machine (the players and a popup asked, none answered): asked {asked[:4]}, answered {answered[:4]}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
