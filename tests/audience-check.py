#!/usr/bin/env python3
"""The presenter view's Checklist button and audience's window (0.1, 2026-12-01), in a browser:

- no Checklist card pops up when the presenter view opens; the Checklist button at the top right opens it;
- "Present without an audience window" opens none and is remembered: next time nothing is offered,
  and presenting works on this screen alone;
- the Audience button opens the audience's window and closes it again (the presentation goes on),
  saying which it is;
- sharing in a meeting (2026-12-22): the audience's window is titled "Audience View: <name>" on every slide and
  the presenter's "Presenter View: <name>", also when the editor's Present opened both (its own title back at the
  end); the bar's line names the window to share and brings it to the front, says in its tooltip when the browser
  refuses, and with the window closed says so and opens it; it makes the bar no taller;
- ending (2026-12-22): no dialog; the page presenting was started from is back (the editor, or Read) at the slide,
  with how long it ran and Resume, which presents again at that slide, the clock going on; the message goes by itself.

usage: uv run --with playwright==1.64.1 python -B tests/audience-check.py [--shots DIR]
"""
import json
import os
import re
import sys
import time

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def sharing(s, page, context):
    """The two titles, and the line in its two states. The audience's window is closed when this starts."""
    name = page.evaluate("SlideViewer.title()")
    line = lambda: page.locator(".pv-share-text").inner_text()  # noqa: E731
    show = page.locator(".pv-share-show")
    tall = lambda: page.evaluate("[document.querySelector('.pv-bar').offsetHeight, document.querySelector('.pv-share').offsetHeight]")  # noqa: E731
    expect(page.title() == f"Presenter View: {name}", f"the presenter view's title: {page.title()!r}")
    expect(line() == "The audience window is closed" and show.inner_text() == "Open audience window", f"with the window closed the line says {line()!r}, {show.inner_text()!r}")
    with context.expect_page() as opened:
        show.click()
    audience = opened.value
    audience.wait_for_selector("html.deck-ready")
    page.wait_for_function("document.querySelector('.pv-share-show').textContent === 'Show audience window'", timeout=8000)
    title = audience.title()
    expect(title == f"Audience View: {name}", f"the audience's title: {title!r}")
    expect(line() == f"Share the window named {title}", f"the line names the window: {line()!r}")
    page.locator(".present-view").focus()
    page.keyboard.press("ArrowRight")
    audience.wait_for_function("Reveal.getIndices().h > 0", timeout=5000)
    expect(audience.title() == title and page.title() == f"Presenter View: {name}", f"the titles stay on another slide: {audience.title()!r}, {page.title()!r}")
    bar, middle = tall()
    expect(bar <= 60 and middle <= bar, f"the line makes the bar no taller: {bar}, {middle}")
    if "--shots" in sys.argv:
        folder = sys.argv[sys.argv.index("--shots") + 1]
        os.makedirs(folder, exist_ok=True)
        page.screenshot(path=os.path.join(folder, "audience-share.png"))
    # To the front. (A headless browser has no front: the window's own focus() is counted, and what hasFocus says is set.)
    audience.evaluate("window.focus = () => { window.fronted = (window.fronted || 0) + 1; }; 0")
    for has, said in (("true", "did not bring it to the front"), ("false", f"Bring “{title}” to the front")):
        page.evaluate(f"document.hasFocus = () => {has}")
        show.click()
        page.wait_for_timeout(600)
        expect(said in show.get_attribute("title"), f"with the focus {'kept here' if has == 'true' else 'gone there'} the tooltip says {show.get_attribute('title')!r}")
    expect(audience.evaluate("window.fronted") == 2 and len(context.pages) == 2, f"the button brings the open window forward and opens no other: {audience.evaluate('window.fronted')} times, {len(context.pages)} windows")
    # The presenter view loaded again finds the window by its name.
    page.reload()
    page.wait_for_function("document.querySelector('.pv-share-show') && document.querySelector('.pv-share-show').textContent === 'Show audience window'", timeout=8000)
    show.click()
    page.wait_for_timeout(600)
    expect(audience.evaluate("window.fronted") == 3 and len(context.pages) == 2, f"loaded again, it still reaches the window: {audience.evaluate('window.fronted')}, {len(context.pages)} windows")
    page.locator(".pv-window").click()
    page.wait_for_function("document.querySelector('.pv-share-text').textContent === 'The audience window is closed'", timeout=8000)

    # Present in the editor: its tab is the presenter view's window, and gets its title back.
    editor = s.new_page(viewport=(1500, 900))
    context = editor.context  # (a context of its own)
    s.goto("/editor/?talk=check", "html.deck-ready.editing", page=editor)
    was = editor.title()
    editor.wait_for_selector(".ws-present")
    with context.expect_page(timeout=10000) as opened:
        editor.locator(".ws-present").click()
    audience = opened.value
    audience.wait_for_selector("html.deck-ready")
    cockpit = editor.frame_locator("iframe.ws-presenter")
    cockpit.locator(".pv-share-show", has_text="Show audience window").wait_for(timeout=10000)
    expect(was == name and editor.title() == f"Presenter View: {name}" and audience.title() == f"Audience View: {name}", f"from the editor: {was!r}, {editor.title()!r}, {audience.title()!r}")
    audience.evaluate("window.focus = () => { window.fronted = (window.fronted || 0) + 1; }; 0")
    windows = len(context.pages)
    cockpit.locator(".pv-share-show").click()
    editor.wait_for_timeout(600)
    expect(audience.evaluate("window.fronted") == 1 and len(context.pages) == windows, "over the editor too, the button reaches the window the editor opened")
    cockpit.locator(".pv-end").click()
    editor.wait_for_function("!document.documentElement.classList.contains('presenting')", timeout=8000)
    expect(editor.title() == was, f"the editor's title is back: {editor.title()!r}")


def closing(s):
    """The Audience button closes only that window, from Read and from the editor; the one it opens again is where the
    talk is, with its marks; a window closed by hand still ends the presentation."""
    for start in ("Read", "the editor"):
        page = s.new_page(viewport=(1500, 900))
        context = page.context
        marks = ".reveal .slides section.present .deck-marks [data-mark]"
        if start == "Read":
            s.goto("/presentations/check/?present#/2", ".pv-say:not([hidden]) button", page=page)
            cockpit = lambda: page.main_frame  # noqa: E731
            going = lambda: page.locator(".present-view").count() == 1  # noqa: E731
            opener = lambda: page.locator(".pv-say button.pv-main").click()  # noqa: E731
            back = ".st-said:not([hidden])"
        else:
            s.goto("/editor/?talk=check", "html.deck-ready.editing", page=page)
            page.wait_for_selector(".ws-present")
            cockpit = lambda: next((f for f in page.frames if "?present" in f.url), None)  # noqa: E731
            going = lambda: page.locator("iframe.ws-presenter").count() == 1  # noqa: E731
            opener = lambda: page.locator(".ws-present").click()  # noqa: E731
            back = ".edit-toast:not([hidden])"
        with context.expect_page() as opened:
            opener()
        first = opened.value
        if start != "Read":
            page.frame_locator("iframe.ws-presenter").locator(".present-view").wait_for()
        cockpit().wait_for_function("window.SlidePresenter && SlidePresenter.state().attached && SlidePresenter.state().n > 0", timeout=10000)
        n = cockpit().evaluate("SlidePresenter.state().n")
        cockpit().locator(".present-view").focus()
        page.keyboard.press("p")
        cockpit().wait_for_function("SlidePresenter.state().marking.tool === 'pen'")
        box = cockpit().locator(".pv-now").bounding_box()
        page.mouse.move(box["x"] + 300, box["y"] + 200)
        page.mouse.down()
        page.mouse.move(box["x"] + 500, box["y"] + 300, steps=5)
        page.mouse.up()
        first.wait_for_function(f"document.querySelectorAll('{marks}').length === 1")
        clock = cockpit().evaluate("SlidePresenter.state().clock")
        button = cockpit().locator(".pv-window")
        button.click()
        page.wait_for_timeout(2500)  # (longer than every wait there is for a window that has gone)
        if not (going() and cockpit()):
            expect(False, f"from {start}: the Audience button ended the presentation")
            continue
        now = cockpit().evaluate("SlidePresenter.state()")
        expect(first.is_closed() and not now["ended"] and now["n"] == n and now["clock"] >= clock + 2 and button.inner_text() == "Audience: closed",
               f"from {start}: the Audience button closes the window and the presentation goes on: {first.is_closed()}, {now['n']}, {clock} to {now['clock']}, {button.inner_text()!r}")
        cockpit().locator('.pv-bar [data-tool="next"]').click()
        cockpit().wait_for_function(f"SlidePresenter.state().n === {n + 1}")
        with context.expect_page() as opened:
            button.click()
        second = opened.value
        second.wait_for_function(f"window.Reveal && Reveal.isReady() && Reveal.getIndices().h === {n}", timeout=8000)
        cockpit().wait_for_function("SlidePresenter.state().attached")
        cockpit().locator('.pv-bar [data-tool="prev"]').click()
        try:
            second.wait_for_function(f"document.querySelectorAll('{marks}').length === 1", timeout=5000)
            there = True
        except Exception:  # noqa: BLE001
            there = False
        expect(there and going() and button.inner_text() != "Audience: closed", f"from {start}: opened again it is at the slide on show, with the marks made before: {there}")
        # Once more by the button, then by hand.
        button.click()
        page.wait_for_timeout(1500)
        with context.expect_page() as opened:
            button.click()
        cockpit().wait_for_function("SlidePresenter.state().attached")
        still = going()
        opened.value.close()
        try:
            page.wait_for_selector(back, timeout=8000)
            over = "Presentation ended" in page.locator(back).inner_text()
        except Exception:  # noqa: BLE001
            over = False
        expect(still and over, f"from {start}: a window closed by hand ends the presentation: {still}, {over}")
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)
        expect(page.locator(back).count() == 0 and (start == "Read" or page.evaluate("SlideEditor.state().on")), f"back in {start}: Esc closes the message, and editing goes on")


def seconds(text):
    """The time in a text such as "Presentation ended, 0:11"."""
    m, sec = re.search(r"(\d+):(\d\d)", text).groups()
    return int(m) * 60 + int(sec)


def quit_from(window, page):
    try:
        window.keyboard.press("q")
        window.wait_for_timeout(200)
        window.keyboard.press("q")
    except Exception:  # noqa: BLE001  (the audience's window closes on the key going down)
        pass


def asking(s):
    """Q asks before it ends: its two buttons, q and Esc, a held Q, other keys meanwhile, Cancel, then q and Enter,
    q and q, Stop presenting, and Q in the audience's window."""
    page = s.new_page(viewport=(1500, 900))
    context = page.context
    ended = lambda: page.locator(".present-view").count() == 0  # noqa: E731

    def start():
        s.goto("/presentations/check/?present#/2", ".pv-say:not([hidden]) button", page=page)
        with context.expect_page() as opened:
            page.locator(".pv-say button.pv-main").click()
        opened.value.wait_for_selector("html.deck-ready")
        page.wait_for_function("SlidePresenter.state().attached && SlidePresenter.state().n === 3")
        page.locator(".present-view").focus()
        return opened.value

    def over():
        page.wait_for_selector(".st-said:not([hidden])", timeout=10000)
        return "Presentation ended" in page.locator(".st-said").inner_text()

    note = page.locator(".pv-ask")
    audience = start()
    page.keyboard.press("q")
    note.wait_for(timeout=5000)
    page.wait_for_timeout(700)
    room, slide = note.bounding_box(), page.locator(".pv-now").bounding_box()
    buttons = note.locator("button")
    names, tall = buttons.all_inner_texts(), [buttons.nth(k).bounding_box()["height"] for k in range(2)]
    expect(names == ["Cancel (Esc)", "Stop presenting (Q)"] and min(tall) >= 40 and page.evaluate("document.activeElement.textContent") == names[1]
           and room["height"] * room["width"] < 0.1 * slide["height"] * slide["width"], f"Q asks, small, with two buttons and the focus on the last: {names}, {tall}, {room}")
    laid = lambda: page.evaluate("""(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(), a = r('.pv-ask'), p = r('.pv-ask p'), [c, s] = [...document.querySelectorAll('.pv-ask button')].map((b) => b.getBoundingClientRect()), pen = r('.pv-pen');
      return { row: c.top === s.top && c.right < s.left && p.bottom < c.top, pads: [p.top - a.top, c.left - a.left, a.right - s.right, a.bottom - s.bottom].map(Math.round), clear: a.bottom <= pen.top + 1, inside: a.left >= 0 && a.right <= innerWidth }; })()""")  # noqa: E731
    wide = laid()
    page.set_viewport_size({"width": 600, "height": 800})
    page.wait_for_timeout(400)
    slim = laid()
    page.set_viewport_size({"width": 1500, "height": 900})
    page.wait_for_timeout(400)
    expect(all(x["row"] and x["clear"] and x["inside"] and max(x["pads"]) - min(x["pads"]) <= 1 for x in (wide, slim)), f"the question on its own line, both buttons in one row under it, even padding, clear of the Pen's tools: {wide}, at 600 px {slim}")
    expect(not audience.is_closed() and "Stop presenting" not in audience.locator("body").inner_text(), "the audience's window shows nothing of the question")
    if "--shots" in sys.argv:
        folder = sys.argv[sys.argv.index("--shots") + 1]
        os.makedirs(folder, exist_ok=True)
        page.screenshot(path=os.path.join(folder, "end-question.png"))
    page.keyboard.press("Escape")
    gone = note.is_hidden()
    page.keyboard.press("Enter")
    page.wait_for_function("SlidePresenter.state().n === 4", timeout=5000)
    page.wait_for_timeout(300)
    expect(gone and not ended() and not audience.is_closed(), "q then Esc goes back, and Enter then ends nothing: it is the next slide again")
    page.keyboard.down("q")
    page.keyboard.down("q")  # (held: the second is a repeat)
    page.keyboard.up("q")
    page.keyboard.press("ArrowRight")
    page.wait_for_function("SlidePresenter.state().n === 5", timeout=5000)
    page.keyboard.press("Space")
    page.wait_for_function("SlidePresenter.state().n === 6", timeout=5000)
    page.wait_for_timeout(5500)
    expect(note.is_visible() and not ended(), "Q held down asks once; other keys, Space too, do what they do, and the question stays")
    page.keyboard.press("3")
    page.keyboard.press("Enter")
    page.wait_for_function("SlidePresenter.state().n === 3", timeout=5000)
    expect(note.is_visible() and not ended(), "a slide's number and Enter goes there meanwhile")
    buttons.nth(0).click()
    expect(note.is_hidden() and not ended() and page.evaluate("document.activeElement.classList.contains('present-view')"), "Cancel goes back")
    page.keyboard.press("q")
    page.keyboard.press("Shift+Tab")
    page.keyboard.press("Enter")
    page.wait_for_timeout(300)
    expect(note.is_hidden() and not ended(), "Enter on Cancel, reached with Shift+Tab, goes back")
    page.keyboard.press("q")
    page.keyboard.press("Enter")
    expect(over() and audience.is_closed(), "q then Enter ends it")
    audience = start()
    page.keyboard.press("q")
    page.keyboard.press("q")
    expect(over() and audience.is_closed(), "q and q ends it")
    audience = start()
    page.keyboard.press("q")
    note.locator("button").last.click()
    expect(over() and audience.is_closed(), "Stop presenting ends it")
    shut(page, page.locator(".st-said"), "Read")
    # In the audience's window: asked in the presenter view; Esc and Enter there answer too.
    audience = start()
    audience.keyboard.press("q")
    note.wait_for(timeout=5000)
    audience.wait_for_timeout(1300)  # (longer than it waits for a presenter view to ask)
    asked = "Stop presenting" not in audience.locator("body").inner_text() and not audience.is_closed()
    audience.keyboard.press("Escape")
    note.wait_for(state="hidden", timeout=3000)
    audience.keyboard.press("q")
    note.wait_for(timeout=5000)
    try:
        audience.keyboard.press("Enter")
    except Exception:  # noqa: BLE001  (it closes on the key)
        pass
    expect(asked and over() and audience.is_closed(), "Q in the audience's window asks in the presenter view, and Enter there ends it")


def shut(page, message, where):
    """The message's ×: its tooltip, 40 px to hit, and it closes the message at once."""
    cross = message.locator("button").last
    hit = page.evaluate("""(b) => { const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      return [[-19, 0], [19, 0], [0, -19], [0, 19]].every(([dx, dy]) => document.elementFromPoint(x + dx, y + dy) === b); }""", cross.element_handle())
    tip = cross.get_attribute("title")
    if "--shots" in sys.argv:
        page.screenshot(path=os.path.join(sys.argv[sys.argv.index("--shots") + 1], f"ended-{where.split()[-1]}.png"))
    cross.click()
    expect(hit and tip == "Close" and message.is_hidden(), f"the message's × in {where}: 40 px {hit}, {tip!r}, closed {message.is_hidden()}")


def ending(s):
    """From Read and from the editor: end, the message, Resume, and the ways of ending."""
    # Read: started there, ended with End, back there.
    page = s.new_page(viewport=(1500, 900))
    context = page.context
    said = page.locator(".st-said")
    s.goto("/presentations/check/?read#/2", "html.deck-ready .st-notes", page=page)
    page.locator(".vw-mode", has_text="Present").click()
    page.wait_for_selector(".pv-say:not([hidden]) button")
    with context.expect_page() as opened:
        page.locator(".pv-say button.pv-main").click()
    audience = opened.value
    page.wait_for_function("SlidePresenter.state().attached")
    page.locator(".present-view").focus()
    page.keyboard.press("ArrowRight")
    page.wait_for_function("SlidePresenter.state().n === 4")
    page.wait_for_function("SlidePresenter.state().clock >= 2")
    page.locator(".pv-end").click()
    said.wait_for(timeout=10000)
    words = said.inner_text()
    shown_at = time.monotonic()
    ran = seconds(words)
    expect(re.fullmatch(r"Presentation ended, \d+:\d\d\s*Resume from slide 4\s*×", words) and 2 <= ran < 30 and said.locator("button").count() == 2, f"the message in Read: {words!r}")
    expect("?read" in page.url and "ended" not in page.url and page.evaluate("Reveal.getIndices().h") == 3 and page.locator(".present-view, .pv-say, .pv-clock").count() == 0
           and audience.is_closed(), f"End comes back to Read at the slide, nothing of the presenter view left: {page.url}")
    if "--shots" in sys.argv:
        folder = sys.argv[sys.argv.index("--shots") + 1]
        os.makedirs(folder, exist_ok=True)
        page.screenshot(path=os.path.join(folder, "ended-read.png"))
    page.wait_for_selector(".st-said", state="hidden", timeout=12000)
    stood = time.monotonic() - shown_at
    expect(6 < stood < 10, f"the message goes by itself after about 8 s: {stood:.1f}")
    # The audience's window closed by hand, after Resume; a second Resume keeps the clock.
    page.locator(".vw-mode", has_text="Present").click()
    page.wait_for_selector(".pv-say:not([hidden]) button")
    with context.expect_page() as opened:
        page.locator(".pv-say button.pv-main").click()
    page.wait_for_function("SlidePresenter.state().attached && SlidePresenter.state().clock >= 3")
    opened.value.close(run_before_unload=False)
    said.wait_for(timeout=10000)
    ran = seconds(said.inner_text())
    with context.expect_page() as opened:
        said.locator("button").first.click()
    page.wait_for_function("window.SlidePresenter && SlidePresenter.state().attached && SlidePresenter.state().n > 0", timeout=10000)
    now = page.evaluate("SlidePresenter.state()")
    opened.value.wait_for_function("window.Reveal && Reveal.getIndices().h === 3", timeout=8000)
    expect(ran >= 3 and now["n"] == 4 and ran <= now["clock"] < ran + 8, f"Resume lands on slide 4 with the audience's window, the clock going on from {ran}: {now['n']}, {now['clock']}")

    # The library page: started there, ended there, with the same message; Resume, and ended there again.
    page.locator(".pv-end").click()
    said.wait_for(timeout=10000)
    s.goto("/", "#talks button[aria-label^='More for']", page=page)
    title = page.evaluate("SlideCore.get('/api/presentations').then((r) => (r.presentations || r).find((t) => t.name === 'check').title)")
    page.get_by_label(f"More for {title}", exact=True).first.evaluate("(b) => b.click()")
    page.get_by_text("Present", exact=True).last.click()
    page.wait_for_selector(".pv-say:not([hidden]) button")
    with context.expect_page() as opened:
        page.locator(".pv-say button.pv-main").click()
    page.wait_for_function("SlidePresenter.state().attached")
    talk = page.url.split("/presentations/")[1].split("/")[0]
    page.locator(".present-view").focus()
    page.keyboard.press("ArrowRight")
    page.wait_for_function("SlidePresenter.state().n === 2 && SlidePresenter.state().clock >= 1")
    page.locator(".pv-end").click()
    toast = page.locator("#toast")
    toast.wait_for(timeout=10000)
    words, there = toast.inner_text(), page.url
    with context.expect_page() as opened:
        toast.locator("button").first.click()
    page.wait_for_function("window.SlidePresenter && SlidePresenter.state().attached && SlidePresenter.state().n === 2", timeout=10000)
    again = page.url
    page.locator(".pv-end").click()
    toast.wait_for(timeout=10000)
    page.keyboard.press("Escape")
    expect(re.fullmatch(r"Presentation ended, \d+:\d\d\s*Resume from slide 2\s*×", words) and there.replace(s.base, "").split("#")[0] == "/" and f"/presentations/{talk}/" in again
           and page.url.replace(s.base, "").split("#")[0] == "/" and toast.is_hidden(), f"started from the library page it ends there, twice: {words!r}, {there}, {again}, {page.url}")

    # The editor: Present on the first slide, two on, ended from the audience's window.
    editor = s.new_page(viewport=(1500, 900))
    context = editor.context
    s.goto("/editor/?talk=check", "html.deck-ready.editing", page=editor)
    editor.wait_for_selector(".ws-present")
    cockpit = lambda: next(f for f in editor.frames if "?present" in f.url)  # noqa: E731

    def attached(n):
        editor.wait_for_selector("iframe.ws-presenter")
        editor.frame_locator("iframe.ws-presenter").locator(".present-view").wait_for()
        cockpit().wait_for_function("(n) => SlidePresenter.state().attached && SlidePresenter.state().n === n", arg=n, timeout=10000)

    with context.expect_page() as opened:
        editor.locator(".ws-present").click()
    attached(1)
    # (a slide hidden for this run only: the slide's number is not its place, and Resume keeps the run)
    cockpit().evaluate("document.querySelectorAll('.pv-film-eye')[1].click()")
    cockpit().locator(".present-view").focus()
    editor.keyboard.press("ArrowRight")
    attached(2)
    editor.wait_for_timeout(300)
    quit_from(opened.value, editor)
    toast = editor.locator(".edit-toast")
    toast.wait_for(timeout=8000)
    words = toast.inner_text()
    ran = seconds(words)
    expect(re.fullmatch(r"Presentation ended, \d+:\d\d\s*Resume from slide 2\s*×", words) and editor.locator("iframe.ws-presenter").count() == 0
           and editor.evaluate("Reveal.getIndices().h") == 2, f"the editor is back on the slide, with the message: {words!r}, {editor.evaluate('Reveal.getIndices().h')}")
    with context.expect_page() as opened:
        toast.locator("button").first.click()
    attached(2)
    now = cockpit().evaluate("SlidePresenter.state()")
    expect(now["clock"] >= ran and cockpit().evaluate("document.querySelector('.pv-film.current') && document.querySelectorAll('.pv-film')[2].classList.contains('current')") and toast.is_hidden(),
           f"Resume in the editor: the same slide, this run's hidden slide still hidden, the clock going on from {ran}: {now['n']}, {now['clock']}")
    cockpit().locator(".pv-end").click()
    toast.wait_for(timeout=8000)
    shut(editor, toast, "the editor")

    # On this screen only: Esc leaves, the same message, and Resume is this screen again.
    editor.keyboard.press("Alt+F5")
    editor.wait_for_selector("iframe.ws-single")
    single = lambda: next(f for f in editor.frames if "?single" in f.url)  # noqa: E731
    editor.frame_locator("iframe.ws-single").locator("html.deck-ready").wait_for()
    toast.wait_for(state="hidden", timeout=12000)
    single().locator("body").press("Escape")
    editor.evaluate("document.fullscreenElement && document.exitFullscreen()")
    toast.wait_for(timeout=8000)
    words = toast.inner_text()
    toast.locator("button").first.click()
    editor.wait_for_selector("iframe.ws-single")
    expect("Presentation ended" in words and "Resume from slide 3" in words, f"after presenting on this screen only: {words!r}")


def main():
    s = fixture.session(viewport=(1500, 900), url="/presentations/check/?present", ready=".pv-window", settle=1200)
    work, page, context = s.work, s.page, s.page.context
    expect(page.locator(".pv-say button", has_text="Present without an audience window").count() == 1, "no way to present without an audience window is offered")
    expect(page.locator(".pv-window").inner_text() == "Audience: closed", f"the Audience button says {page.locator('.pv-window').inner_text()!r}")
    page.locator("button.pv-checklist").click()
    page.wait_for_selector(".pf-row", timeout=5000)
    expect(page.locator(".pf-row").count() > 3, "the Checklist button did not open the checklist")
    page.keyboard.press("Escape")
    # Without an audience's window: remembered, nothing offered next time, presenting goes on here.
    page.locator(".pv-say button", has_text="Present without an audience window").click()
    page.wait_for_timeout(500)
    kept = json.load(open(os.path.join(fixture.config_dir(work), "settings.json"), encoding="utf-8"))
    expect(kept.get("presenter.audience_window") is False and page.locator(".pv-say").is_hidden(), f"the choice was not kept: {kept}")
    page.reload()
    page.wait_for_selector(".pv-window")
    page.wait_for_timeout(1200)
    page.locator(".present-view").focus()
    page.keyboard.press("ArrowRight")
    page.wait_for_function("document.querySelector('.pv-count').textContent.startsWith('2 /')", timeout=5000)
    expect(page.locator(".pv-say").is_hidden() and len(context.pages) == 1, "presenting without an audience window offered one, or opened one")
    # The Audience button: open, then closed again, the presentation going on.
    with context.expect_page() as opened:
        page.locator(".pv-window").click()
    audience = opened.value
    audience.wait_for_selector("html.deck-ready")
    page.wait_for_function("document.querySelector('.pv-window').textContent.startsWith('Audience: open') || document.querySelector('.pv-window').textContent.includes('other screen')", timeout=8000)
    page.locator(".pv-window").click()
    page.wait_for_function("document.querySelector('.pv-window').textContent === 'Audience: closed'", timeout=8000)
    page.wait_for_timeout(1000)
    expect(audience.is_closed() and not page.evaluate("SlidePresenter.state().ended") and page.locator(".pv-count").is_visible(),
           f"closing the audience's window from the button: closed {audience.is_closed()}, ended {page.evaluate('SlidePresenter.state().ended')}")
    sharing(s, page, context)
    fixture.prefer(work, {})  # (the audience's window is wanted again)
    closing(s)
    asking(s)
    ending(s)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
