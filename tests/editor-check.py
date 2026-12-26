#!/usr/bin/env python3
"""Try the slide editor (editor/editor.js) in a headless browser, on a throw-away copy of a talk.

The examples talk is copied into a temporary folder that is made a git repository of its own,
and the server is pointed at it (SLIDE_DECK_HOME), so nothing here can change a real
slide. The check then edits, moves, resizes, adds, saves and reverts as a person would, with
mouse and keys, and reads the slide files back from disk after every step: a change must
arrive in the file as the one line it is. It also asks the server for things it must refuse.
Run by `./slides check --browser`, which supplies Playwright with uv.

usage: editor-check.py [--shots DIR]
"""
import datetime
import difflib
import glob
import json
import os
import re
import struct
import subprocess
import sys
import zlib
import urllib.error
import urllib.request

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect, read  # noqa: E402  (one copy for every check)


def picture_bytes(width=320, height=200):
    """A small PNG file, made here so that the check needs no picture of its own."""
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    rows = b"".join(b"\x00" + bytes((0x00, 0xC5 - y // 4, 0xEC)) * width for y in range(height))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


PNG = picture_bytes()
ADDED = r"slide-body|deck-chrome|video-box|data-file|contenteditable|edit-typing|data-fragment-index|hljs|katex|\sloading=" \
        r'|class="[^"]*\b(?:present|past|future|visible|current-fragment)\b'
PLACED = r'style="position:absolute; left:-?\d+px; top:-?\d+px; width:\d+px"'


def changed(before, after):
    """(lines removed, lines added) between two texts."""
    diff = list(difflib.ndiff(before.splitlines(), after.splitlines()))
    return [line[2:] for line in diff if line.startswith("- ")], [line[2:] for line in diff if line.startswith("+ ")]


def fetch(base, path):
    """GET from the server; returns (status, answer)."""
    try:
        with urllib.request.urlopen(base.rstrip("/") + path.replace(" ", "%20"), timeout=10) as response:
            return response.status, json.loads(response.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def ask(base, path, body, headers):
    """POST to the server as a script would; returns (status, answer)."""
    request = urllib.request.Request(base.rstrip("/") + path, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            return response.status, json.loads(response.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def setup(work):
    # One slide more, which shows values of the talk it is in (data-meta), and an event for it to show.
    os.makedirs(os.path.join(work, "slides", "examples", "thanks"))
    with open(os.path.join(work, "slides", "examples", "thanks", "slide.html"), "w", encoding="utf-8") as f:
        f.write('<section id="thanks">\n  <div class="el el-text"><h2>Thanks</h2></div>\n  <div class="el el-text"><p>Thanks, <span data-meta="event"></span>! See you <span data-meta="date"></span>.</p></div>\n</section>\n')
    manifest = deck.load("check")
    deck.save("check", {**manifest, "meta": {**manifest["meta"], "event": "RoboCup"}, "outline": manifest["outline"] + [{"slide": "examples/thanks/slide.html"}]})
    # The talk "pictures": 24 slides, each with a picture of its own (q0.png … q23.png), for the lazy pictures.
    fixture.add_slides(work, {f"pics/q{n}": f'<section id="{{id}}">\n  <div class="el el-text"><h2>Picture {n}</h2></div>\n  <div class="el el-picture"><img src="q{n}.png" alt="Picture {n}"></div>\n</section>\n' for n in range(24)})
    for n in range(24):
        with open(os.path.join(work, "slides", "pics", f"q{n}", f"q{n}.png"), "wb") as f:
            f.write(fixture.png(64, 36, (10 * n, 90, 160)))
    # … and a 25th: a connector from a note to the bottom of the slide's picture (its geometry in the file not yet laid).
    fixture.add_slides(work, {"pics/joined": '<section id="{id}">\n'
                                             '  <div class="el el-text"><h2>Joined</h2></div>\n'
                                             '  <div class="el el-picture" id="joined-pic"><img src="joined.png" alt=""></div>\n'
                                             '  <div class="el el-text" id="joined-note" style="position:absolute; left:900px; top:560px; width:200px"><p>Note</p></div>\n'
                                             '  <div class="el el-line" style="position:absolute; left:600px; top:300px; width:200px; height:200px"><svg class="shape" data-shape="arrow-line" data-from-on="joined-note:left" data-to-on="joined-pic:bottom" data-from="0,0" data-to="1,1"></svg></div>\n'
                                             '</section>\n'})
    with open(os.path.join(work, "slides", "pics", "joined", "joined.png"), "wb") as f:
        f.write(fixture.png(240, 160, (200, 90, 40)))
    # … a 26th and 27th: a picture with a paragraph below it the layout places, for commands that measure (a key, a tool).
    for name, size in (("held", (240, 160)), ("fill", (200, 120))):
        fixture.add_slides(work, {f"pics/{name}": f'<section id="{{id}}">\n  <div class="el el-text"><h2>{name.title()}</h2></div>\n  <div class="el el-picture"><img src="{name}.png" alt=""></div>\n  <div class="el el-text" id="{name}-text"><p>Below</p></div>\n</section>\n'})
        with open(os.path.join(work, "slides", "pics", name, f"{name}.png"), "wb") as f:
            f.write(fixture.png(*size, (40, 160, 90)))
    # … and a 28th: a picture placed by hand, copied before it arrives.
    fixture.add_slides(work, {"pics/copied": '<section id="{id}">\n  <div class="el el-text"><h2>Copied</h2></div>\n  <div class="el el-picture" style="position:absolute; left:100px; top:200px; width:240px"><img src="copied.png" alt=""></div>\n</section>\n'})
    with open(os.path.join(work, "slides", "pics", "copied", "copied.png"), "wb") as f:
        f.write(fixture.png(240, 160, (90, 40, 160)))
    deck.save("pictures", {"title": "Pictures", "outline": [{"slide": f"pics/q{n}"} for n in range(24)] + [{"slide": f"pics/{name}"} for name in ("joined", "held", "fill", "copied")]})


def main():
    # The real slide files, read before anything is redirected: the editor must write each back unchanged.
    # (The tutorial that comes with the tool, and the checks' own slides in tests/library/.)
    real = sorted(path for folder in (os.path.join(deck.ROOT, "slides"), os.path.join(deck.ROOT, "tests", "library", "slides"))
                  for path in glob.glob(os.path.join(folder, "**", "*.html"), recursive=True) if "/assets/" not in path)
    real = {os.path.relpath(path, deck.ROOT): read(path) for path in real + [os.path.join(deck.ROOT, "templates", "title.html")]}

    # The copy (from here on this script reads the copy too, deck.HOME); the editor's saves are commits made by the
    # server, so the repository itself says who commits. Its server's refusals are the point.
    # (saving by itself off: this checks the editing itself and its explicit saves; saving by itself is autosave-check.py's)
    s = fixture.session(setup=setup, prefs={"editor.autosave": False}, viewport=(1280, 720))
    page, base, work, scratch = s.page, s.base + "/", s.work, s.scratch
    day = datetime.date.today()
    today = f"{day.day} {day.strftime('%b')} {day.year}"  # as the slides show a date
    weight = sum(os.path.getsize(os.path.join(deck.APP, "editor", name)) for name in ("editor.js", "slidetext.js", "editor.css"))
    # Slides are named here as the checks always named them ("030-plain.html"); `place` gives the slide's path in the library.
    place = lambda file: "examples/" + re.sub(r"^\d+-", "", file)[:-5] + "/slide.html"  # noqa: E731
    slide = lambda file: os.path.join(work, "slides", place(file))  # noqa: E731
    environment = {**os.environ, "SLIDE_DECK_HOME": work}
    page.on("dialog", lambda dialog: dialog.accept())
    fetched = []
    page.on("request", lambda r: fetched.append(r.url))
    state = lambda: page.evaluate("SlideEditor.state()")  # noqa: E731
    saved = lambda: page.wait_for_function("!SlideEditor.state().dirty && !SlideEditor.state().typing")  # noqa: E731
    centre = lambda selector: fixture.centre(page.locator(selector))  # noqa: E731

    def open_slide(file):
        number = deck.slide_files("check").index(place(file))
        page.evaluate("(n) => Reveal.slide(n)", number)
        page.wait_for_function("(f) => SlideEditor.state().file === f && !SlideEditor.state().dirty", arg=place(file))

    def leave_slide(choice=None, back=None):
        """Goes to a neighbouring slide, which is where unsaved changes are asked about; answers; comes back when told to."""
        page.evaluate("(() => { const h = Reveal.getIndices().h; Reveal.slide(h > 0 ? h - 1 : h + 1); })()")
        if choice:
            page.wait_for_function("SlideEditor.state().asking")
            page.locator(".edit-dialog button", has_text=choice).click()
        page.wait_for_function("!SlideEditor.state().asking && !SlideEditor.state().dirty")
        if back:
            open_slide(back)

    # The temporary repository's history: every save must add exactly one commit holding the slide's file.
    history = lambda *arguments: subprocess.run(["git", "-C", work, *arguments], capture_output=True, text=True).stdout  # noqa: E731
    count = lambda: int(history("rev-list", "--count", "HEAD"))  # noqa: E731
    commits = [count()]

    def one_commit(file, more=()):
        held = sorted(name for name in history("diff-tree", "--no-commit-id", "--name-only", "-r", "-z", "HEAD").split("\0") if name)
        expect(count() == commits[0] + 1 and held == sorted(["slides/" + place(file), *more]),
               f"saving {file} made {count() - commits[0]} commit(s), the last holding {held}")
        commits[0] = count()

    def drag(start, by, steps=8, alt=False, shift=False):
        """Drags with the mouse; with Alt, which moves a thing freely where the layout would otherwise place it;
                with Shift (held after the press), the other mode: an Auto thing placed by hand."""
        if alt:
            page.keyboard.down("Alt")
        page.mouse.move(*start)
        page.mouse.down()
        if shift:
            page.keyboard.down("Shift")
        for i in range(1, steps + 1):
            page.mouse.move(start[0] + by[0] * i / steps, start[1] + by[1] * i / steps)
        page.mouse.up()
        if shift:
            page.keyboard.up("Shift")
        if alt:
            page.keyboard.up("Alt")

    box_of = lambda selector: page.locator(selector).first.bounding_box()  # noqa: E731
    # Who places the selected element: the control under it shows every mode as an icon, the one in force lit.
    mode = lambda: page.locator(".edit-mode button.on").get_attribute("data-mode")  # noqa: E731
    to_mode = lambda name: page.locator(f".edit-mode [data-mode={name}]").click(force=True)  # noqa: E731

    def tool(name, menu=None):
        """Presses a tool of the bar's context zone, or an entry of a tool's menu (also the "…" of a context)."""
        if page.locator(f'.tb-context [data-tool="{name}"]').count():
            page.locator(f'.tb-context [data-tool="{name}"]').click()
            if menu:
                page.locator(f'.tb-menu [data-item="{menu}"]').click()
        else:
            # A group folded for room, or "…": the button that holds it.
            page.locator(f'.tb-context [data-holds~="{name}"]').click()
            page.locator(f'.tb-menu [data-item="{name}"]').click()
            if menu:
                page.locator(f'.tb-menu [data-item="{menu}"]').click()

    def insert(item):
        """Insert, in the bar, and one of its entries."""
        if page.locator('.edit-context [data-tool="insert"]').count():
            page.locator('.edit-context [data-tool="insert"]').click()
        else:
            page.keyboard.press("Alt+N")  # (Insert is in the slide's own row; with something chosen, Alt+N)
        page.locator(f'.tb-menu [data-item="{item}"]').click()

    def set_layout(name):
        """Opens the layout gallery and takes a layout there (Layout ▾ is in the slide's own row: nothing chosen)."""
        if not page.locator('[data-tool="layout"]').count():
            page.evaluate("SlideEditor.internal.select(null)")
        page.locator('[data-tool="layout"]').click()
        page.locator(f".edit-gallery .sp-card[data-layout={name}]").click()

    # A talk that is only shown fetches nothing of the editor; E there goes to the editor page, on the slide on screen.
    page.goto(f"{base}presentations/check/#/{deck.slide_files('check').index(place('030-plain.html'))}")
    page.wait_for_selector("html.deck-ready")
    expect(not any("editor" in url or "workspace" in url for url in fetched), "the editor was fetched by a talk that is only shown")
    expect(page.locator('.deck-controls [data-action="edit"]').count() == 1, "the control bar has no pencil button")
    page.keyboard.press("e")
    page.wait_for_selector("html.editing .edit-bar")
    expect(state()["on"] and state()["file"] == place("030-plain.html") and "/editor/?talk=check" in page.url and "slide=" not in page.url,
           f"E did not open the editor page on the slide on screen: {page.url}, {state()['file']}")

    # Every slide file of the project is written back byte for byte when nothing changed.
    for path, text in real.items():
        expect(page.evaluate("(t) => SlideEditor.format(t)", text) == text, f"{path} would be rewritten differently without any change")
    # A shape's label (an SVG <text> with a <tspan> per line) stays on its one line: a break inside it is drawn as a space.
    label = ('<section class="plain">\n'
             '  <div class="el el-shape">\n'
             '    <svg class="shape" viewBox="0 0 200 130">\n'
             '      <text class="label" x="100" y="52" text-anchor="middle"><tspan x="100" dy="0">lecture-3</tspan><tspan x="100" dy="25">.pptx</tspan></text>\n'
             '    </svg>\n'
             '  </div>\n'
             '</section>\n')
    expect(page.evaluate("(t) => SlideEditor.format(t)", label) == label, "a shape's label (<text> with <tspan>s) is written back as it was, on one line")

    # A heading: click, type, Ctrl+S. One line of the file changes.
    before = read(slide("030-plain.html"))
    heading = next(line for line in before.splitlines() if line.strip().startswith('<div class="el el-text"><h2>'))
    page.mouse.dblclick(*centre(".present h2"))
    expect(state()["typing"], "a double click on the heading did not start typing (a first click only chooses it, as in PowerPoint)")
    page.keyboard.press("Control+a")
    page.keyboard.type("A new heading")
    page.keyboard.press("Control+s")
    saved()
    after = read(slide("030-plain.html"))
    expect(changed(before, after) == ([heading], ['  <div class="el el-text"><h2>A new heading</h2></div>']),
           f"editing the heading changed the file by {changed(before, after)}")
    one_commit("030-plain.html")
    expect(history("log", "-1", "--format=%s").strip() == f"auto slide/{deck.id_of(place('030-plain.html'))}: edit" and history("log", "-1", "--format=%b").startswith("A new heading") and "Slide-Deck: auto" in history("log", "-1", "--format=%B"),
           f"the save's commit is called {history('log', '-1', '--format=%s').strip()!r}")

    # On the editor page E is a letter, and Esc steps out of the text and the selection and no further.
    page.keyboard.press("e")
    expect(state()["on"], "E left the editor")
    page.mouse.dblclick(*centre(".present h2"))
    page.keyboard.press("End")
    page.keyboard.type(" X")
    for _ in range(3):  # out of the text, out of the selection, and once more
        page.keyboard.press("Escape")
    expect(state()["on"] and not state()["asking"] and state()["dirty"] and state()["selected"] is None, "Esc on the editor page did more than step out of the selection")
    # Going to another slide with unsaved changes asks. Esc (Cancel) stays, with the change still there.
    page.keyboard.press("PageDown")
    page.wait_for_function("SlideEditor.state().asking")
    expect([b.inner_text() for b in page.locator(".edit-dialog button").all()] == ["Cancel", "Discard", "Save"],
           "the question does not offer Cancel, Discard and Save in that order (Cancel left, the action right)")
    page.keyboard.press("Escape")
    expect(not state()["asking"] and state()["dirty"] and state()["file"] == place("030-plain.html"), "Esc on the question did not stay on the slide with the change")
    # Discard: on to the other slide, the file untouched, no new version.
    leave_slide("Discard")
    expect(read(slide("030-plain.html")) == after and count() == commits[0] and state()["file"] != place("030-plain.html"), "Discard changed the file, made a version or stayed")
    open_slide("030-plain.html")
    expect(page.locator(".present h2").inner_text().strip() == "A new heading", "after Discard the page still shows the discarded text")
    # Enter on the question is Save: the change is written, one version more, and the other slide is opened.
    page.mouse.dblclick(*centre(".present h2"))
    page.keyboard.press("End")
    page.keyboard.type("!")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.keyboard.press("PageDown")
    page.wait_for_function("SlideEditor.state().asking")
    page.keyboard.press("Enter")
    page.wait_for_function("(f) => !SlideEditor.state().asking && SlideEditor.state().file !== f", arg=place("030-plain.html"))
    expect("<h2>A new heading!</h2>" in read(slide("030-plain.html")), "Enter on the question did not save")
    one_commit("030-plain.html")
    open_slide("030-plain.html")

    # History (Ctrl+Alt+Shift+H, as Google Docs): the slide's versions from git, newest first.
    page.keyboard.press("Control+Alt+Shift+H")
    page.wait_for_selector(".edit-versions button[data-id]")
    rows = page.locator(".edit-versions button[data-id]")
    expect(rows.count() == 3 and "edit · A new heading" in rows.nth(0).inner_text() and "as copied" in rows.nth(2).inner_text(),
           f"the history lists {[r.inner_text() for r in rows.all()]}")
    # A click shows that version instead of the slide, read-only; the file stays as it is.
    rows.nth(1).click()
    page.wait_for_function("SlideEditor.state().viewing")
    expect(page.locator(".present h2").inner_text().strip() == "A new heading" and "A new heading!" in read(slide("030-plain.html")),
           "the preview of the older version does not show its text, or changed the file")
    page.mouse.dblclick(*centre(".present h2"))
    expect(not state()["typing"] and not state()["dirty"], "an old version on screen can be edited")
    fixture.shot(page, "history")
    page.locator(".edit-history button", has_text="Compare with current").click()
    sides = [c.inner_text() for c in page.locator(".edit-compare .slide-copy h2").all()]
    expect([s.strip() for s in sides] == ["A new heading", "A new heading!"], f"the comparison shows {sides}")
    page.keyboard.press("Escape")
    expect(page.locator(".edit-compare").count() == 0 and state()["viewing"], "Esc did not close the comparison only")
    # Restore saves the old version as a new one: the history grows, nothing is rewritten.
    page.locator(".edit-history button", has_text="Restore this version").click()
    page.wait_for_function("!SlideEditor.state().viewing && document.querySelectorAll('.edit-versions button[data-id]').length === 4")
    expect(read(slide("030-plain.html")) == after, "Restore did not bring the old version back into the file")
    one_commit("030-plain.html")
    expect(history("log", "-1", "--format=%s").strip().endswith(": restore"), f"the restoring commit does not say it restored: {history('log', '-1', '--format=%s')}")
    page.keyboard.press("Control+Alt+Shift+H")
    expect(page.locator(".edit-history:not([hidden])").count() == 0, "its key did not close the history panel")

    # Bold with Ctrl+B, and Enter for a new bullet.
    before = read(slide("030-plain.html"))
    page.mouse.dblclick(*centre(".present li"))
    page.keyboard.press("Control+a")
    page.keyboard.press("Control+b")
    page.keyboard.press("End")
    page.keyboard.press("Enter")
    page.keyboard.type("A bullet more")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+s")
    saved()
    removed, added = changed(before, read(slide("030-plain.html")))
    expect(removed == ["      <li>One idea per slide</li>"] and added == ["      <li><b>One idea per slide</b></li>", "      <li>A bullet more</li>"],  # (in its wrapper, 2.0)
           f"bold and a new bullet changed the file by {(removed, added)}")
    one_commit("030-plain.html")

    # A slide that shows values of the talk (data-meta): the page fills them in, the file keeps
    # the empty markers, also through an edit of the very paragraph they are in.
    open_slide("950-thanks.html")
    before = read(slide("950-thanks.html"))
    shown = page.locator(".present .slide-body p").inner_text().strip()
    expect(shown == f"Thanks, RoboCup! See you {today}.", f"the slide with values of the talk shows {shown!r}")
    box = page.locator(".present .slide-body p").bounding_box()
    page.mouse.dblclick(box["x"] + 12, box["y"] + box["height"] / 2)
    page.keyboard.press("Home")
    page.keyboard.type("Many ")
    page.keyboard.press("Control+s")
    saved()
    expect(changed(before, read(slide("950-thanks.html"))) == (
        ['  <div class="el el-text"><p>Thanks, <span data-meta="event"></span>! See you <span data-meta="date"></span>.</p></div>'],
        ['  <div class="el el-text"><p>Many Thanks, <span data-meta="event"></span>! See you <span data-meta="date"></span>.</p></div>']),
        f"editing beside the markers changed the file by {changed(before, read(slide('950-thanks.html')))}")
    one_commit("950-thanks.html")
    # An element that is nothing but such a value cannot be typed in: it is the talk's, not the slide's.
    open_slide("010-title.html")
    page.mouse.dblclick(*centre('.present [data-meta="date"]'))
    expect(not state()["typing"] and page.locator('.present [data-meta="date"]').inner_text().strip() == today,
           "the talk's date on the title slide is missing or can be typed over")

    # A YouTube slide: saving untouched writes nothing; editing its heading leaves the video line alone.
    open_slide("080-video.html")
    before = read(slide("080-video.html"))
    stamp = os.stat(slide("080-video.html")).st_mtime_ns
    expect(page.locator(".present iframe").count() == 0, "a player is loaded while editing")
    page.keyboard.press("Control+s")
    page.wait_for_timeout(200)
    expect(os.stat(slide("080-video.html")).st_mtime_ns == stamp and count() == commits[0], "saving an untouched slide wrote its file or made a version")
    page.mouse.dblclick(*centre(".present h2"))
    page.keyboard.press("End")
    page.keyboard.type("!")
    page.keyboard.press("Control+s")
    saved()
    removed, added = changed(before, read(slide("080-video.html")))
    expect(len(removed) == 1 and len(added) == 1 and "<h2>" in added[0] and added[0].endswith("!</h2></div>"),
           f"editing the video slide's heading changed the file by {(removed, added)}")
    one_commit("080-video.html")
    expect(next(line for line in before.splitlines() if "<youtube-video" in line) in read(slide("080-video.html")).splitlines(),
           "the <youtube-video> line did not survive a save as written")

    # A picture: drag it. Its line gains the position and nothing else changes.
    open_slide("040-two-col.html")
    before = read(slide("040-two-col.html"))
    line = '  <div class="el el-picture"><img src="robot.svg" alt="A small robot"></div>'
    words_at = ".present .slide-body > .el:has(> ul)"  # (the list's thing: the layout places its wrapper)
    # Placed by the layout, a drag keeps it there and moves it between the layout's places: outlines show them, and the file only changes its order.
    start, to = centre(".present img"), centre(words_at)
    page.mouse.move(*start)
    page.mouse.down()
    page.mouse.move(start[0] - 60, start[1] + 5)
    slots = page.evaluate("[...document.querySelectorAll('.edit-slot')].map((s) => s.dataset.slot + (s.classList.contains('on') ? '*' : ''))")
    page.mouse.move(to[0], to[1] + 5)
    page.mouse.move(*to)
    onto = page.evaluate("[...document.querySelectorAll('.edit-slot.on')].map((s) => s.dataset.slot)")
    outline, shown = box_of(".edit-slot.on"), box_of(".present .el:not(.edit-standin) > img")  # (the stand-in is a copy of the wrapper, 2.0)
    page.mouse.up()
    expect(slots == ["3*"] and onto == ["2"], f"dragging a picture in two-col outlined {slots}, then {onto} (one outline: where it lands)")
    # (it follows the pointer, the outline showing where it would land: 2026-12-03)
    expect(abs(shown["x"] + shown["width"] / 2 - to[0]) < 70 and abs(outline["x"] - shown["x"]) > 3, f"the picture did not keep following the pointer: {shown}, the pointer at {to}, the outline at {outline}")
    flowed = state()["text"].splitlines()
    expect(line in flowed and flowed.index(line) < flowed.index('  <div class="el el-text">') and "position" not in state()["text"] and page.locator(".edit-slot").count() == 0
           and box_of(".present img")["x"] < box_of(words_at)["x"], f"dropping the picture in the left place gave {flowed}")
    shown_modes = page.evaluate("[...document.querySelectorAll('.edit-mode button')].map((b) => [b.dataset.mode, !!b.querySelector('svg'), b.textContent.trim(), b.classList.contains('on')])")
    expect(shown_modes == [["manual", True, "Manual", False], ["auto", True, "Auto", True]] and box_of(".edit-mode")["width"] < 160,
           f"the control under the selection does not show every mode as an icon and its name with the one in force lit: {shown_modes}, {box_of('.edit-mode')}")
    page.keyboard.press("Control+z")
    expect(state()["text"] == before, "Ctrl+Z did not take the move between places back")
    # Ctrl+Shift+A places it by hand (Manual; a drag never changes the mode, Benjamin 2026-12-04), and a drag then moves it freely.
    page.mouse.click(*centre(".present img"))
    page.keyboard.press("Control+Shift+A")
    page.wait_for_timeout(200)
    drag(centre(".present img"), (-130, 45))
    expect(state()["selected"] == "img" and state()["dirty"], "dragging the picture did not move it")
    commits[0] = count()
    if fixture.ARGS.shots:
        page.mouse.move(640, 700)
        fixture.shot(page, "editor")
    page.keyboard.press("Control+s")
    saved()
    moved = read(slide("040-two-col.html"))
    removed, added = changed(before, moved)
    # (the place on the wrapper, format 2.0: the picture inside unchanged)
    expect(removed == [line] and len(added) == 1 and re.fullmatch(re.escape('  <div class="el el-picture" ') + PLACED + re.escape('><img src="robot.svg" alt="A small robot"></div>'), added[0]),
           f"moving the picture changed the file by {(removed, added)}")
    one_commit("040-two-col.html")
    width = int(re.search(r"width:(\d+)px", moved).group(1))
    # The button under the selection: Manual gives it back to the layout (the outline shows where), Auto pins it where it is.
    expect(mode() == "manual", "the control under the selection does not light Manual for a thing placed by hand")
    page.locator(".edit-mode [data-mode=auto]").hover(force=True)
    expect(page.locator(".edit-slot.on").count() == 1, "hovering Auto does not show where the layout would put the picture")
    to_mode("manual")
    expect(state()["text"] == moved, "clicking the mode that is in force changed something")
    to_mode("auto")
    expect("position" not in state()["text"] and line in state()["text"].splitlines() and mode() == "auto",
           f"Manual → Auto gave {state()['text']!r}")
    # Another layout: what the layout places goes to the new layout's places.
    set_layout("plain")
    page.wait_for_function("!SlideEditor.state().text.includes('class=\"two-col')")
    picture, words = box_of(".present img"), box_of(words_at)
    middle = (lambda b: b["x"] + b["width"] / 2)(box_of("body > .reveal"))  # of the slide, which on the editor page is not the window's
    expect(picture["x"] < middle and words["x"] < middle, f"in Plain the picture is at {picture}, the list at {words}, the slide's middle at {middle}")
    page.keyboard.press("Control+z")
    where = box_of(".present img")
    page.mouse.click(*centre(".present img"))
    to_mode("manual")
    pinned = box_of(".present img")
    expect("position:absolute" in state()["text"] and abs(pinned["x"] - where["x"]) < 2 and abs(pinned["y"] - where["y"]) < 2 and abs(pinned["width"] - where["width"]) < 2,
           f"Auto → Manual moved the picture from {where} to {pinned}")
    # … and what is placed by hand stays where it is when the layout changes.
    set_layout("plain")
    page.wait_for_function("!SlideEditor.state().text.includes('class=\"two-col')")
    stays = box_of(".present img")
    expect(abs(stays["x"] - pinned["x"]) < 2 and abs(stays["y"] - pinned["y"]) < 2, f"a picture placed by hand moved with the layout: {pinned} to {stays}")
    if fixture.ARGS.shots:
        page.keyboard.press("Control+z")
        page.keyboard.press("Control+z")
        start = centre(".present img")
        page.mouse.move(*start)
        page.mouse.down()
        page.mouse.move(start[0] - 80, start[1] + 5)
        page.mouse.move(start[0] - 200, start[1] + 10)
        fixture.shot(page, "editor-slots")
        page.mouse.move(*start)
        page.mouse.up()
    while state()["text"] != moved:
        page.keyboard.press("Control+z")
    page.mouse.click(*centre(".present img"))

    # Resize by the corner handle (Benjamin, 2026-12-11): freely, width and height both written, the proportions
    # changed; then undo and redo. With Shift (below) a corner keeps the proportions.
    was = box_of(".present img")
    drag(centre('.edit-handle[data-h="se"]'), (80, 10))
    resized = state()["text"]
    size = re.search(r"width:(\d+)px; height:(\d+)px", resized)
    wider = int(size.group(1)) if size else 0
    expect(size and wider > width + 40 and abs(wider / int(size.group(2)) - was["width"] / was["height"]) > 0.05,
           f"a corner without Shift did not resize freely (width {wider} from {width}, proportions {was['width'] / was['height']:.2f} before): {resized!r}")
    page.keyboard.press("Control+z")
    expect(state()["text"] == moved, "Ctrl+Z did not bring back the size before the resize")
    page.keyboard.press("Control+Shift+z")
    expect(state()["text"] == resized, "Ctrl+Shift+Z did not redo the resize")
    page.keyboard.press("Control+z")
    # A side handle stretches the picture one way only (as PowerPoint): the bottom one sets a height.
    page.mouse.click(*centre(".present img"))
    drag(centre('.edit-handle[data-h="s"]'), (0, 50))
    expect(re.search(r"width:%dpx; height:\d+px" % width, state()["text"]), "the bottom handle did not change the height alone")
    page.keyboard.press("Control+z")
    # With Shift a corner keeps the proportions: only the width is written, the height following the picture.
    page.mouse.click(*centre(".present img"))
    drag(centre('.edit-handle[data-h="se"]'), (80, 10), shift=True)
    kept = state()["text"]
    grown = re.search(r"width:(\d+)px", kept)
    expect(grown and int(grown.group(1)) > width + 40 and "height:" not in kept, f"Shift and a corner did not keep the proportions: {kept!r}")
    page.keyboard.press("Control+z")
    # Arrow keys nudge by 1 px, with Shift by 10.
    left = int(re.search(r"left:(-?\d+)px", moved).group(1))
    page.mouse.click(*centre(".present img"))
    start = state()["text"]
    page.keyboard.press("ArrowRight")
    page.keyboard.press("Shift+ArrowRight")
    expect(f"left:{left + 11}px" in state()["text"], "the arrow keys did not nudge the picture by 1 and 10 px")
    # A run of nudges is one step (2026-12-03): three more, then one Ctrl+Z puts it back where the run began.
    steps = state()["steps"]
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Shift+ArrowLeft")
    page.keyboard.press("ArrowRight")
    expect(state()["steps"] == steps and f"left:{left + 2}px" in state()["text"], f"five nudges in a run made more than one step: {steps} → {state()['steps']}")
    page.keyboard.press("Control+z")
    expect(state()["text"] == start, "one Ctrl+Z did not take back a run of five nudges")
    # After a pause of over a second, the next nudge is a step of its own.
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(1100)
    page.keyboard.press("ArrowRight")
    page.keyboard.press("Control+z")
    expect(f"left:{left + 1}px" in state()["text"], "a nudge after a pause was not a step of its own")
    page.keyboard.press("Control+z")

    # The slide's name (docs/PLAN-0.5.md, "A slide's id is its folder, its name is its own"; the owner's mockup, 2026-12-09):
    # one row over the slide, the Header button on its left, the name centred over the slide (its heading in grey italics without
    # one, "Untitled" with no words either), "ID: <id>" ending at the slide's right edge; typing writes data-name on the <section> and nothing else, Esc puts
    # an unfinished edit back, clearing takes the attribute away. (By the slide as drawn: reveal.js rounds its scale, so the
    # stage around it is up to a few px wider or narrower.)
    field = page.locator(".edit-name-bar .edit-name")
    said = lambda: field.evaluate("(e) => e.textContent")  # noqa: E731  (a text that wraps, typed in place)
    section_tag = lambda: re.search(r"<section\b[^>]*>", state()["text"]).group(0)  # noqa: E731
    unnamed = state()["text"]
    bar, stage, own, idbox, head = box_of(".edit-name-bar"), box_of(".reveal .slides"), box_of(".edit-name-bar .edit-name"), box_of(".edit-name-bar .edit-name-id"), box_of(".ft-edges .ft-edge")
    id_said = page.locator(".edit-name-bar .edit-name-id").inner_text()
    one_row = bar and stage and own and idbox and head and abs(bar["y"] + bar["height"] + 1 - stage["y"]) <= 2 and abs(head["y"] + head["height"] - own["y"] - own["height"]) <= 3
    expect(field.is_visible() and one_row and abs(own["x"] + own["width"] / 2 - (stage["x"] + stage["width"] / 2)) <= 3
           and abs(idbox["x"] + idbox["width"] - (stage["x"] + stage["width"])) <= 3 and own["x"] >= head["x"] + head["width"]
           and field.get_attribute("data-placeholder") == page.evaluate("SlideCore.slideTitle(SlideEditor.state().text)") != "Untitled" and id_said.startswith("ID: ") and id_said[4:] in section_tag() and said() == "",
           f"one row over the slide: the Header button, the name centred, the id at the slide's right edge, its heading in grey: bar {bar}, slide {stage}, "
           f"name {own}, id {idbox} {id_said!r}, header {head}, {field.get_attribute('data-placeholder')!r}")
    # Without a name: the heading in grey italics, its tooltip; a click starts empty and writes nothing; it follows the heading as it is typed.
    look = lambda: field.evaluate("(e) => { const s = getComputedStyle(e, '::before'); return [e.dataset.placeholder, s.fontStyle, s.color === getComputedStyle(e).color, e.title]; }")  # noqa: E731
    called = look()
    field.click()
    inside = [said(), field.get_attribute("title")]
    page.keyboard.press("Enter")
    page.wait_for_timeout(200)
    expect(called[1:] == ["italic", False, "Named after its heading. Type to give it a name of its own."] and inside == ["", ""] and state()["text"] == unnamed,
           f"a slide without a name shows its heading: {called}, clicked into {inside}, the file changed {state()['text'] != unnamed}")
    fixture.shot(page, "name-from-heading")
    follows = page.evaluate("""() => { const text = SlideEditor.state().text; return ["<section><p>Only words</p></section>", "<section></section>", '<section class="two-col"><h2 data-placeholder>Click to add title</h2></section>',
        '<section><div class="el el-text" style="position:absolute"><p>By hand</p></div><div data-area="1"></div><div data-area="2"><div class="el el-text"><p>In an area</p></div></div></section>'].map((t) => SlideCore.slideStandInOf(t)); }""")
    expect(follows == [["Only words", "text"], ["Untitled", ""], ["Untitled", ""], ["In an area", "text"]], f"what stands for a name, and where from: {follows}")
    heading = page.locator("section.present h2").first
    heading.click()
    if not state()["typing"]:
        heading.click()
    page.keyboard.press("End")
    page.keyboard.type(" now")
    page.wait_for_timeout(100)
    live = look()[0]
    page.keyboard.press("Control+a")
    page.keyboard.press("Backspace")
    page.wait_for_timeout(100)
    emptied = look()[0]
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    for _ in range(6):
        if state()["text"] != unnamed:
            page.keyboard.press("Control+z")
    page.wait_for_timeout(200)
    expect(live == called[0] + " now" and emptied != live and look()[0] == called[0] and state()["text"] == unnamed, f"the grey name follows the heading as it is typed: {called[0]!r}, {live!r}, emptied {emptied!r}, undone {look()[0]!r}")
    field.click()
    page.keyboard.type("Energy, kinetic")
    page.keyboard.press("Enter")
    page.wait_for_timeout(200)
    expect('data-name="Energy, kinetic"' in section_tag() and state()["text"].replace(' data-name="Energy, kinetic"', "") == unnamed,
           f"typing a name wrote {section_tag()!r} and changed the slide otherwise")
    fixture.shot(page, "name-field")
    field.click()
    page.keyboard.press("Control+a")
    page.keyboard.type("Something else")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    expect('data-name="Energy, kinetic"' in section_tag() and said() == "Energy, kinetic", f"Esc did not put the unfinished name back: {section_tag()!r}, {said()!r}")
    field.click()
    page.keyboard.press("Control+a")
    page.keyboard.press("Backspace")
    page.keyboard.press("Enter")
    page.wait_for_timeout(200)
    expect("data-name" not in section_tag() and state()["text"] == unnamed and said() == "" and look() == called, f"clearing the name left {section_tag()!r}")
    # A long name wraps (the owner, 2026-12-10): the row grows by its lines, the slide moves down as much, its size kept;
    # the name grows upward, its last line level with the Header button and the id, which stay next to the slide as with one line; past three lines an ellipsis, the whole name its tooltip (only
    # then); typed in, all of it shows.
    line = field.evaluate("(e) => parseFloat(getComputedStyle(e).lineHeight)")
    before, bar_one = box_of("body > .reveal"), box_of(".edit-name-bar")["height"]
    # (Each one's bottom's distance to the slide's top edge: the Header button's, the id's, the name's last line's.)
    gaps = lambda _stage, head, idbox, own: [round(box_of(".reveal .slides")["y"] - (b["y"] + b["height"]), 1) for b in (head, idbox, own)]  # noqa: E731
    gaps_one = gaps(before, box_of(".ft-edges .ft-edge"), box_of(".edit-name-bar .edit-name-id"), box_of(".edit-name-bar .edit-name"))
    same = lambda now: all(abs(a - b) <= 1.5 for a, b in zip(now, gaps_one))  # noqa: E731
    room = field.evaluate("(e) => e.parentElement.getBoundingClientRect().width - 2 * parseFloat(e.parentElement.style.getPropertyValue('--name-side'))")
    def named_as(words):
        field.click()
        page.keyboard.press("Control+a")
        if words:
            page.keyboard.type(words)
        else:
            page.keyboard.press("Backspace")
        page.keyboard.press("Enter")
        page.wait_for_timeout(300)
        return box_of(".edit-name-bar .edit-name"), box_of("body > .reveal"), box_of(".edit-name-bar"), box_of(".ft-edges .ft-edge"), box_of(".edit-name-bar .edit-name-id")
    word = "Energy "
    wide = field.evaluate("(e, w) => { const s = document.querySelector('.edit-name-probe'); s.textContent = w; return s.getBoundingClientRect().width; }", word)
    two = (word * int(room * 1.5 / wide)).strip()
    # (The slide moves down into the room under it; what that room lacks the row takes from the space over the slide; only
    # where both are too short does the slide get smaller, its bottom at the room's: here the slide fills the room's height,
    # 14 px under it and 15 over its row, so two lines move it down and three make it a little smaller.)
    floor = before["y"] + before["height"] + 14  # (the room under a slide that fills the room's height: its 16 px pad, less 2)
    own, stage, bar, head, idbox = named_as(two)
    lines = round((own["height"] - 2) / line)
    expect(lines == 2 and 0 < stage["y"] - before["y"] <= line + 1 and stage["y"] + stage["height"] <= floor + 1 and abs(bar["height"] - (bar_one + line)) <= 1
           and (abs(stage["height"] - before["height"]) <= 1 or stage["y"] + stage["height"] >= floor - 1) and abs(bar["y"] + bar["height"] + 1 - stage["y"]) <= 2
           and same(gaps(stage, head, idbox, own)) and own["y"] < head["y"] - line + 3 and field.get_attribute("title") == "Clear to use the heading again.",
           f"a two-line name: {lines} lines (line {line}), the slide {before} → {stage}, row {bar}, header {head}, id {idbox}, "
           f"gaps to the slide {gaps(stage, head, idbox, own)} (one line: {gaps_one}), tooltip {field.get_attribute('title')!r}")
    long = ("WWWWWWWWW " * 20).strip()
    own, stage, bar, head, idbox = named_as(long)
    lines = round((own["height"] - 2) / line)
    cut = field.evaluate("(e) => e.scrollHeight > e.clientHeight + 1")
    expect(lines == 3 and cut and field.get_attribute("title") == long + "\nClear to use the heading again." and abs(bar["height"] - (bar_one + 2 * line)) <= 1 and abs(bar["y"] + bar["height"] + 1 - stage["y"]) <= 2
           and stage["y"] + stage["height"] <= floor + 1 and (abs(stage["height"] - before["height"]) <= 1 or stage["y"] + stage["height"] >= floor - 1)
           and same(gaps(stage, head, idbox, own)) and own["y"] < head["y"] - 2 * line + 3,
           f"a name longer than three lines (room {room} px): {lines} lines, cut {cut}, tooltip {field.get_attribute('title')!r}, the slide {before} → {stage}, row {bar} (one line {bar_one}), floor {floor}, header {head}")
    field.click()
    page.wait_for_timeout(300)
    typing = box_of(".edit-name-bar .edit-name")
    whole = field.evaluate("(e) => e.scrollHeight <= e.clientHeight + 1")
    tip = field.get_attribute("title")
    fixture.shot(page, "name-row-editing")
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    expect(round((typing["height"] - 2) / line) > 3 and whole and not tip, f"typed in, the whole long name shows: {typing}, all shown {whole}, tooltip {tip!r}")
    named_as("")
    page.keyboard.press("Escape")
    after = box_of("body > .reveal")
    expect("data-name" not in section_tag() and abs(after["y"] - before["y"]) <= 1 and abs(after["height"] - before["height"]) <= 1, f"the name cleared, the slide back at {after} (was {before})")
    # A text box. (These steps check what the layout does with new things: Preferences → New things are → Auto.
    # By default they come in placed by hand where the layout put them, pointer-check.)
    page.evaluate("SlideCore.prefs()['editor.new-things'] = 'auto'")
    insert("text")
    page.keyboard.type("Hello box")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+s")
    saved()
    removed, added = changed(moved, read(slide("040-two-col.html")))
    expect(removed == [] and added == ['  <div class="el el-text"><p>Hello box</p></div>'],  # placed by the layout: no position of its own
           f"adding a text box changed the file by {(removed, added)}")
    one_commit("040-two-col.html")

    # A picture from a file, and one pasted from the clipboard: both land in assets/ and are referenced.
    picture = os.path.join(scratch, "Team photo (1).png")
    with open(picture, "wb") as f:
        f.write(PNG)
    steps = state()["steps"]
    page.locator('.edit-bar input[type="file"]').set_input_files(picture)
    page.wait_for_function("(n) => SlideEditor.state().steps > n", arg=steps)
    steps = state()["steps"]
    # (SlideCore.pasteEvent: Firefox empties the clipboardData of a paste event a script makes.)
    page.evaluate("""(bytes) => {
              const data = new DataTransfer();
              data.items.add(new File([new Uint8Array(bytes)], "image.png", { type: "image/png" }));
              document.dispatchEvent(SlideCore.pasteEvent(data));
            }""", list(PNG))
    page.wait_for_function("(n) => SlideEditor.state().steps > n", arg=steps)
    page.keyboard.press("Control+s")
    saved()
    text = read(slide("040-two-col.html"))
    names = re.findall(r'<img src="([^"/]+)" alt="">', text)
    expect(len(names) == 2 and names[0] == "Team-photo-1.png" and re.fullmatch(r"pasted-\d{8}-\d{6}\.png", names[1] or ""),
           f"the added pictures are referenced as {names}")
    expect(all(os.path.isfile(os.path.join(work, "slides", "examples", "two-col", name)) for name in names), "an added picture is not in the slide's folder")
    expect(page.evaluate("[...document.querySelectorAll('.present img')].every((i) => i.complete && i.naturalWidth > 0)"),
           "an added picture does not load on the slide")
    # The version that brought the pictures in holds the slide and the two pictures, nothing else.
    one_commit("040-two-col.html", ["slides/examples/two-col/" + name for name in names])

    # Delete removes the selected thing; the layout menu changes the class on <section>.
    page.keyboard.press("Delete")
    expect(state()["text"].count("<img") == 2, "Delete did not remove the selected picture")
    set_layout("statement")
    expect(re.fullmatch(r'<section id="[a-z0-9-]+" class="statement">', state()["text"].splitlines()[1]) is not None, "the layout menu did not set the layout class")
    page.keyboard.press("Control+z")
    page.keyboard.press("Control+z")

    # The bar's tools for a text, snapping and a video, on the quote slide; nothing of it is saved.
    open_slide("100-quote.html")
    before = read(slide("100-quote.html"))
    line = lambda: next(l for l in state()["text"].splitlines() if "attributed" in l)  # noqa: E731
    source_at = ".present .slide-body > .el:has(> p)"  # (the source's thing: the layout places its wrapper)
    page.mouse.dblclick(*centre(source_at))
    page.keyboard.press("Escape")
    expect(state()["selected"] == "p" and not state()["typing"], "Esc did not end typing with the paragraph still selected")
    for name in ("larger", "align-center"):
        tool(name)
    sourced = '  <div class="el el-text"><p class="size-l" style="text-align:center">attributed to Albert Einstein</p></div>'
    expect(line() == sourced, f"larger and centred gave {line()!r}")
    # (Bring forward is for things placed by hand: the layout is one layer; layers-check tries the order.)
    # (At 1280 px the row folds Arrange into "Arrange ▾" or ⋯, review item 23: the button is looked for there.)
    if page.locator('.tb-context [data-tool="forward"]').count():
        greyed = page.locator('.tb-context [data-tool="forward"]').first.is_disabled()
    else:
        page.locator('.tb-context [data-holds~="forward"]').first.click()
        page.wait_for_timeout(200)
        greyed = page.locator('.tb-menu [data-item="forward"]').first.is_disabled()
        page.keyboard.press("Escape")
        page.wait_for_timeout(150)
    expect(greyed, "Bring forward is not greyed for a thing the layout places")
    # An Auto thing and the arrow keys (docs/TEXT-AND-LAYOUT.md): it stays Auto and moves among the layout's
    # places (stack-check tries the moving); the quote layout has no place for the source above the quote.
    page.keyboard.press("ArrowUp")
    expect("position:absolute" not in line(), f"an arrow key took an Auto paragraph out of the flow: {line()!r}")
    to_mode("manual")  # (placed by hand, then Back to its place takes the place away)
    tool("reset-place")
    expect(line() == sourced, f"Back to its place gave {line()!r}")
    to_mode("manual")  # placed by hand from here on: it moves freely and snaps to guide lines
    box = page.locator(source_at).bounding_box()
    start = (box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.mouse.move(*start)
    page.mouse.down()
    page.mouse.move(start[0] + 40, start[1] + 60)
    page.mouse.move((lambda b: b["x"] + b["width"] / 2)(box_of("body > .reveal")) - 1, start[1] + 90)  # the pointer holds the paragraph by its middle
    page.wait_for_timeout(80)  # (the smart guides, editor/areas.js, draw on the next frame)
    expect(page.locator(".ov-layer .ag-line.x").count() > 0, "no guide line shows when the paragraph is near the slide's middle")
    page.mouse.up()
    at = {name: int(value) for name, value in re.findall(r"(left|width):(-?\d+)px", line())}
    expect(abs(at.get("left", 0) + at.get("width", 0) / 2 - 640) <= 1, f"the paragraph did not snap to the slide's middle: {line()!r}")
    insert("video")
    page.locator("dialog.core-ask input").nth(0).fill("https://youtu.be/4RzodaTA6g4")
    page.locator("dialog.core-ask input").nth(1).fill("0:30")
    page.locator("dialog.core-ask input").nth(1).press("Enter")
    expect('  <div class="el el-video"><youtube-video src="https://youtu.be/4RzodaTA6g4" start="0:30"></youtube-video></div>' in state()["text"].splitlines()
           and mode() == "auto", "+ Video did not add a <youtube-video> line for the layout to place")
    page.evaluate("SlideCore.prefs()['editor.new-things'] = 'manual'")
    expect(read(slide("100-quote.html")) == before, "the quote slide's file changed before anything was saved")
    # Going to another slide with unsaved changes asks the same question; Cancel stays on this slide.
    quote = deck.slide_files("check").index(place("100-quote.html"))
    other = deck.slide_files("check").index(place("040-two-col.html"))
    page.evaluate("(n) => Reveal.slide(n)", other)
    page.wait_for_function("SlideEditor.state().asking")
    expect(page.evaluate("Reveal.getIndices().h") == quote, "the question about unsaved changes is asked on another slide than the one they are on")
    page.keyboard.press("Escape")
    expect(state()["file"] == place("100-quote.html") and state()["dirty"] and page.evaluate("Reveal.getIndices().h") == quote,
           "Cancel did not stay on the slide with its changes")
    page.evaluate("(n) => Reveal.slide(n)", other)
    page.wait_for_function("SlideEditor.state().asking")
    page.locator(".edit-dialog button", has_text="Discard").click()
    page.wait_for_function("(f) => SlideEditor.state().file === f && !SlideEditor.state().dirty", arg=place("040-two-col.html"))
    expect(read(slide("100-quote.html")) == before, "Discard on the way to another slide changed the file")

    # The Code view: the file's HTML as text beside the slide. Fetched only when asked for.
    open_slide("080-video.html")
    before = read(slide("080-video.html"))
    expect(not any("/editor/code.js" in url for url in fetched), "the Code view was fetched before it was asked for")  # (not /editor/tools/code.js, the code block's tools)
    page.keyboard.press("Control+/")
    page.wait_for_selector(".edit-code .code-area")
    area = page.locator(".code-area")
    expect(state()["coding"] and area.input_value() == before, "the Code view does not show the slide file's text")
    pick = "(find) => { const a = document.querySelector('.code-area'); const i = a.value.indexOf(find); a.focus(); a.setSelectionRange(i, i + find.length); }"
    # Typing changes the slide beside it after a moment; odd spacing is kept as typed.
    page.evaluate(pick, "</h2>")
    page.keyboard.type("   typed</h2>")
    page.wait_for_function("document.querySelector('.present h2').textContent.trim().endsWith('typed')")
    typed = before.replace("</h2>", "   typed</h2>", 1)
    expect(area.input_value() == typed and state()["dirty"] and page.locator(".present iframe").count() == 0,
           "typing in the Code view did not change the text, or the preview loaded a player")
    fixture.shot(page, "code-view")
    # A click on something on the slide chooses it there and lights up its line in the code.
    page.mouse.click(*centre(".present .video-box"))
    video_line = typed.split("\n").index(next(line for line in typed.split("\n") if "<youtube-video" in line)) + 1
    lit = page.evaluate("SlideCode.marks()")
    expect(state()["selected"] == "youtube-video" and lit == [[video_line, video_line]], f"a click on the video lit up {lit} in the code (its line is {video_line})")
    # Half-typed HTML: a line says so, the slide keeps its last good state, nothing breaks.
    area.click()
    page.keyboard.press("Control+End")
    page.keyboard.type("<div")
    page.wait_for_selector(".code-hint:not([hidden])")
    expect("parse cleanly" in page.locator(".code-hint").inner_text() and page.locator(".present h2").inner_text().strip().endswith("typed")
           and page.locator(".present .video-box").count() == 1, "half-typed HTML disturbed the slide, or no hint says it does not parse")
    # Saving it asks first, and Esc goes back.
    page.keyboard.press("Control+s")
    page.wait_for_function("SlideEditor.state().asking")
    expect("does not parse cleanly" in page.locator(".edit-dialog").inner_text(), "saving half-typed HTML does not ask")
    page.keyboard.press("Escape")
    expect(read(slide("080-video.html")) == before and not state()["asking"], "Esc on that question saved the half-typed HTML")
    for _ in range(4):
        page.keyboard.press("Backspace")
    page.wait_for_selector(".code-hint", state="hidden")
    # Back in the visual view the change is there; saving writes the text exactly as typed.
    page.keyboard.press("Control+/")
    page.wait_for_function("!SlideEditor.state().coding")
    expect(state()["text"] == typed and page.locator(".edit-code:not([hidden])").count() == 0 and page.locator(".present h2").inner_text().strip().endswith("typed"),
           "switching back to the visual view lost the typed change")
    page.keyboard.press("Control+s")
    saved()
    expect(read(slide("080-video.html")) == typed, f"the Code view's text was not saved as typed: {changed(typed, read(slide('080-video.html')))}")
    one_commit("080-video.html")
    # Tab indents, Enter keeps the indentation, and a typed tag gets its end at the end of a line.
    page.keyboard.press("Control+/")
    page.wait_for_function("SlideEditor.state().coding")
    page.keyboard.press("Control+End")
    page.keyboard.type("<ul>")
    page.keyboard.press("Enter")
    page.keyboard.type("<li>one")
    made = area.input_value()[len(typed):]
    expect(made == "<ul>\n  <li>one</li>\n</ul>", f"typing a list in the Code view gave {made!r}")
    leave_slide("Discard")
    expect(read(slide("080-video.html")) == typed and state()["coding"], "leaving the slide from the Code tab with Discard changed the file, or closed the tab")
    page.keyboard.press("Control+/")
    page.wait_for_function("!SlideEditor.state().coding")
    # The slide fills the room beside the list and under the bar, its row of tools and the row over it (its header button, name and id, 20 px), and above the notes and its Footer row's air (14 px), as wide or as high as it can.
    expect(page.evaluate("(() => { const b = document.querySelector('body > .reveal').getBoundingClientRect(), n = document.querySelector('.edit-notes:not([hidden])'), under = n ? n.getBoundingClientRect().height : 0;"
                         " return b.width >= innerWidth - 200 - 56 - 34 || b.height >= innerHeight - 104 - 20 - 24 - under - 48; })()"), "closing the Code tab did not give the slide its room back")
    # The row over the slide follows the slide, not the room (the owner, 2026-12-10): with a pane opened or closed, the window
    # resized, or zoomed with the slide's top edge in view, the name's last line, the id and Header sit on the slide's top
    # edge, the name centred on the slide and the id ending at its right edge. (The slide as drawn: reveal.js rounds its
    # scale, so it is a few pixels off the stage.) Pinned to the room's top only with that edge scrolled out of view.
    name_bar = lambda: page.evaluate("() => { const e = document.querySelector('.edit-name-bar'), r = e.getBoundingClientRect(); return { y: r.y, height: r.height, pinned: e.classList.contains('pinned') }; }")  # noqa: E731
    def row_on_slide(when):
        page.wait_for_timeout(500)
        drawn, own, idbox, head, bar = box_of("body > .reveal .slides"), box_of(".edit-name-bar .edit-name"), box_of(".edit-name-bar .edit-name-id"), box_of(".ft-edges .ft-edge"), name_bar()
        now = [round(drawn["y"] - (b["y"] + b["height"]), 1) for b in (head, idbox, own)]
        expect(all(abs(g - 1) <= 1.5 for g in now) and abs(own["x"] + own["width"] / 2 - (drawn["x"] + drawn["width"] / 2)) <= 1.5
               and abs(idbox["x"] + idbox["width"] - (drawn["x"] + drawn["width"])) <= 1.5 and not bar["pinned"],
               f"{when}: the row is not on the slide's top edge: gaps {now}, slide {drawn}, name {own}, id {idbox}, header {head}, row {bar}")
    row_on_slide("at Fit")
    page.evaluate("SlideEditor.host.toggleCode()")
    page.wait_for_selector(".ws-code-close")
    row_on_slide("the Code pane open")
    fixture.shot(page, "name-row-code-pane")
    page.click(".ws-code-close")
    row_on_slide("the Code pane closed")
    page.set_viewport_size({"width": 1000, "height": 640})
    row_on_slide("the window made smaller")
    page.set_viewport_size({"width": 1280, "height": 720})
    page.evaluate("SlideZoom.zoomTo(SlideZoom.state().fit * 0.6)")
    row_on_slide("zoomed out, the slide smaller than its room")
    page.evaluate("SlideZoom.zoomTo(SlideZoom.state().fit * 3, 640, 680)")  # (about a point near the slide's bottom: its top goes up out of view)
    page.wait_for_timeout(500)
    drawn, bar = box_of("body > .reveal .slides"), name_bar()
    expect(drawn["y"] < bar["y"] and bar["pinned"], f"zoomed in, the slide's top edge scrolled out of view: the row is not pinned to the room's top: slide {drawn}, row {bar}")
    page.evaluate("SlideZoom.fit()")
    row_on_slide("back at Fit")

    # The Handout focus: the whole talk's handout as one document, a section per slide.
    open_slide("120-maths.html")
    before = read(slide("120-maths.html"))
    page.keyboard.press("Control+Shift+H")
    page.wait_for_selector("html.handout-focus .hd-section.current .hd-text")
    section = page.locator(".hd-section.current .hd-text")
    expect(state()["focus"] == "handout" and not state()["dirty"] and "Why the square" in section.inner_text() and section.locator(".katex").count() >= 5,
           "the Handout focus does not show the slide's handout text with its maths drawn")
    expect(page.locator(".hd-section").count() == len(deck.slide_files("check")) and page.locator("body > .reveal").evaluate("(r) => getComputedStyle(r).visibility") == "hidden",
           "the Handout focus does not have a section per slide, or the slide is still shown")
    # Switching back and forth without typing changes nothing.
    page.keyboard.press("Control+Shift+H")
    page.wait_for_function("SlideEditor.state().focus === 'slide'")
    expect(state()["text"] == before and not state()["dirty"], "going to the Handout focus and back changed the slide's text")
    page.keyboard.press("Control+Shift+H")
    page.wait_for_selector("html.handout-focus .hd-section.current .hd-text")
    # Typing in a section changes only that slide's handout text, written in the editor's form; its maths stays drawn
    # while writing and is written back as the TeX it was (editor/maths.js, maths-check); TeX typed as TeX stays TeX.
    section.click()
    page.wait_for_function("document.activeElement.classList.contains('hd-text') && document.activeElement.querySelector('.katex')")
    # (The caret at the end of the last words, as a click there puts it: a range collapsed at the end of the whole
    # field lies after its last paragraph, where Firefox types a paragraph of its own and Chromium moves it in.)
    page.evaluate("(() => { const a = document.activeElement, w = document.createTreeWalker(a, NodeFilter.SHOW_TEXT, { acceptNode: (n) => n.parentElement.closest('.katex') || !n.data.trim() ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT }); "
                  "let last = null; while (w.nextNode()) last = w.currentNode; const r = document.createRange(); r.setStart(last, last.data.length); r.collapse(true); "
                  "const s = getSelection(); s.removeAllRanges(); s.addRange(r); })()")
    page.keyboard.type(" More words.")
    page.keyboard.press("Enter")
    page.keyboard.type("A new paragraph with ")
    page.keyboard.press("Control+b")
    page.keyboard.type("bold")
    page.keyboard.press("Control+b")
    page.keyboard.type(" text and \\( a^2 \\).")
    page.keyboard.press("Enter")
    page.locator('.tb-context [data-tool="notes-bullets"]').click()
    page.keyboard.type("one")
    page.keyboard.press("Enter")
    page.keyboard.type("two")
    page.wait_for_function("SlideEditor.state().text.includes('<li>two</li>')")
    wanted = before.replace("60 seconds.</p>\n", "60 seconds. More words.</p>\n    <p>A new paragraph with <strong>bold</strong> text and \\( a^2 \\).</p>\n"
                            "    <ul>\n      <li>one</li>\n      <li>two</li>\n    </ul>\n")
    expect(state()["text"] == wanted and state()["dirty"], f"typing in the Handout focus gave: {changed(wanted, state()['text'])}")
    fixture.shot(page, "manuscript-view")
    page.keyboard.press("Control+s")
    saved()
    expect(read(slide("120-maths.html")) == wanted, f"the handout text was not saved as written: {changed(wanted, read(slide('120-maths.html')))}")
    one_commit("120-maths.html")
    # Leaving the section draws its maths again.
    page.locator(".hd-head").click()
    page.wait_for_function("document.querySelector('.hd-section.current .hd-text .katex')")
    # Speaker notes, in the strip under the slide: typing writes only the notes aside.
    page.keyboard.press("Control+Shift+H")
    page.wait_for_function("SlideEditor.state().focus === 'slide'")
    page.locator(".edit-notes .notes-area").click()
    page.keyboard.type("Ask who remembers this.")
    page.wait_for_function("SlideEditor.state().text.includes('Ask who remembers this.')")
    cue = wanted.replace("</section>\n", '  <aside class="notes">Ask who remembers this.</aside>\n</section>\n')
    expect(state()["text"] == cue, f"typing speaker notes gave: {changed(cue, state()['text'])}")
    page.keyboard.press("Enter")
    page.keyboard.type("Second cue.")
    page.wait_for_function("SlideEditor.state().text.includes('Second cue.')")
    wanted = wanted.replace("</section>\n", '  <aside class="notes">\n    <p>Ask who remembers this.</p>\n    <p>Second cue.</p>\n  </aside>\n</section>\n')
    expect(state()["text"] == wanted, f"a second line of speaker notes gave: {changed(wanted, state()['text'])}")
    page.keyboard.press("Control+s")
    saved()
    expect(read(slide("120-maths.html")) == wanted, "the speaker notes were not saved as written")
    one_commit("120-maths.html")
    # Another slide shows its own texts: its notes under it, its section in the handout.
    open_slide("130-speaker-notes.html")
    both = read(slide("130-speaker-notes.html"))
    expect("The audience does not see this" in page.locator(".edit-notes .notes-area").inner_text(), "the notes strip does not show the speaker notes of the slide that was opened")
    page.keyboard.press("Control+Shift+H")
    page.wait_for_selector("html.handout-focus .hd-section.current")
    expect("two kinds of text" in page.locator(".hd-section.current .hd-text").inner_text(), "the Handout focus does not come to the section of the slide that was opened")
    page.keyboard.press("Control+Shift+H")
    page.wait_for_function("SlideEditor.state().focus === 'slide'")
    expect(state()["text"] == both and not state()["dirty"], "looking at a slide's texts changed its text")
    open_slide("120-maths.html")
    # Where a new manuscript goes, and that an emptied one is taken out again.
    put = lambda text, written, kind="manuscript": page.evaluate("([text, written, kind]) => SlideManuscript.with(text, written, kind)", [text, written, kind])  # noqa: E731
    first = put("<h2>A</h2>\n", "cue", "notes")
    expect(first == '<h2>A</h2>\n<aside class="notes">cue</aside>\n', f"first speaker notes: {first!r}")
    after = put('<h2>A</h2>\n<aside class="lecture-notes">\n  <p>x</p>\n</aside>\n', "<p>cue</p><ul><li>one</li></ul>", "notes")
    expect(after == '<h2>A</h2>\n<aside class="lecture-notes">\n  <p>x</p>\n</aside>\n<aside class="notes">\n  <p>cue</p>\n  <ul>\n    <li>one</li>\n  </ul>\n</aside>\n',
           f"speaker notes on a slide with a manuscript: {after!r}")
    expect(put(first, "<p><br></p>", "notes") == "<h2>A</h2>\n", "emptied speaker notes stay in the file")
    expect(put("<h2>A</h2>\n", "<p>x</p>") == '<h2>A</h2>\n<aside class="lecture-notes">\n  <p>x</p>\n</aside>\n', f"a first manuscript: {put('<h2>A</h2>', '<p>x</p>')!r}")
    whole = put('<section class="two-col">\n  <div class="el el-text"><h2>A</h2></div>\n</section>\n', '<div>x</div><div><span style="color:red"><i>y</i></span></div>')
    expect(whole == '<section class="two-col">\n  <div class="el el-text"><h2>A</h2></div>\n  <aside class="lecture-notes">\n    <p>x</p>\n    <p><em>y</em></p>\n  </aside>\n</section>\n',
           f"a manuscript in a slide that is one section: {whole!r}")
    noted = put('<h2>A</h2>\n<aside class="notes">n</aside>\n', "<p>x</p>")
    expect(noted == '<h2>A</h2>\n<aside class="lecture-notes">\n  <p>x</p>\n</aside>\n<aside class="notes">n</aside>\n', f"a manuscript beside speaker notes: {noted!r}")
    expect(put(noted, "<p><br></p>") == '<h2>A</h2>\n<aside class="notes">n</aside>\n', "an emptied manuscript stays in the file")
    # A box and a picture in the handout text are kept, written readably.
    boxed = put("<h2>A</h2>\n", '<div class="box theorem"><p>x</p></div><img src="/slides/examples/two-col/robot.svg" alt="r">')
    expect(boxed == '<h2>A</h2>\n<aside class="lecture-notes">\n  <div class="box theorem">\n    <p>x</p>\n  </div>\n  <img src="robot.svg" alt="r">\n</aside>\n',
           f"a box and a picture in the handout text: {boxed!r}")
    # Leaving with unsaved words asks, and Discard keeps the file.
    page.locator(".edit-notes .notes-area").click()
    page.keyboard.type(" and three")
    page.wait_for_function("SlideEditor.state().dirty")
    leave_slide("Discard")
    expect(read(slide("120-maths.html")) == wanted, "leaving the slide with unsaved notes and Discard changed the file")
    # Where the talk is shown, the manuscript is not on the slide; the speaker view gets it under the notes, folded.
    page.goto(f"{base}presentations/check/#/{deck.slide_files('check').index(place('120-maths.html'))}")
    page.wait_for_selector("html.deck-ready")
    shown = page.evaluate("""() => { const s = Reveal.getCurrentSlide(); return {
              hidden: getComputedStyle(s.querySelector('aside.lecture-notes')).display,
              notes: Reveal.getSlideNotes(s) || '' }; }""")
    expect("Second cue." in shown["notes"] and shown["notes"].index("Second cue.") < shown["notes"].index("<details"),
           "the speaker notes written in the editor are not what the speaker view gets first")
    expect(shown["hidden"] == "none" and "<details" in shown["notes"] and "Why the square" in shown["notes"],
           f"the manuscript on the slide is displayed as {shown['hidden']!r}, or the speaker view does not get it")
    expect(page.locator(".edit-box, .edit-bar, .ws-list").count() == 0, "a talk that is only shown has parts of the editor on its page")

    # No file holds what the page added.
    for file in deck.slide_files("check"):
        text = read(os.path.join(work, "slides", file))
        expect(not re.search(ADDED, text),
               f"{file} holds something the page added")
    expect(history("status", "--porcelain").strip() == "", f"after the saves git still sees uncommitted changes: {history('status', '--porcelain')!r}")
    if fixture.ARGS.shots:
        print(f"  editor: screenshots in {fixture.ARGS.shots}")
    page.close()

    # --- the editor's pictures load as their slides come near (theme/deck.js's lazy pictures, as in the viewer): at the
    # start those of the slide on show, the two either side and the slide list's rows in sight (and within the browser's
    # reach for lazy pictures below them: Chromium's about 1250 px, 18 rows here), not the far ones; a far
    # slide's at once when it is reached, its neighbours ahead; a picture that arrives after its slide was drawn
    # measured again (the selection's box); nothing of it in a saved file.
    lazy = s.new_page(viewport=(1280, 720))
    lazy.on("dialog", lambda dialog: dialog.accept())
    fetched, held = set(), []
    lazy.on("request", lambda request: fetched.update(int(n) for n in re.findall(r"/q(\d+)\.png", request.url)))
    joined = []
    lazy.route("**/joined.png", lambda route: joined.append(route))  # (the 25th slide's picture, held back until let go below)
    later = {"held": [], "fill": [], "copied": []}  # (the 26th's, 27th's and 28th's, alike)
    for name in later:
        lazy.route(f"**/{name}.png", (lambda routes: lambda route: routes.append(route))(later[name]))
    lazy.goto(f"{base}editor/?talk=pictures")
    lazy.wait_for_function("window.SlideEditor && SlideEditor.state().on && SlideEditor.state().file === 'pics/q0/slide.html'")
    lazy.wait_for_function("document.querySelector('.reveal .slides section.present img').complete")
    lazy.wait_for_timeout(600)
    first = sorted(fetched)
    expect({0, 1, 2} <= set(first) and not set(first) & set(range(21, 24)),
           f"on opening, the pictures of the slide on show and the two after it are fetched, not the far ones: {first}")
    lazy.route("**/q23.png", lambda route: held.append(route))  # (held back: the picture arrives after the slide is drawn)
    lazy.evaluate("Reveal.slide(23)")
    lazy.wait_for_function("SlideEditor.state().file === 'pics/q23/slide.html'")
    lazy.wait_for_timeout(300)
    early = lazy.evaluate("""() => { const img = document.querySelector('.reveal .slides section.present img');
        SlideEditor.host.select(SlideEditor.host.sourceOf(img)); return { loading: img.getAttribute('loading'), complete: img.complete && img.naturalWidth > 0 }; }""")
    asked = 23 in fetched and len(held) >= 1
    for route in held:
        route.continue_()
    lazy.wait_for_function("(() => { const img = document.querySelector('.reveal .slides section.present img'); return img.complete && img.naturalWidth === 64; })()")
    lazy.wait_for_timeout(300)
    boxes = lazy.evaluate("""() => { const r = (el) => { const b = el.getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; };
        return [r(document.querySelector('.reveal .slides section.present img')), r(document.querySelector('.edit-box:not(.also)'))]; }""")
    expect(asked and early["loading"] != "lazy" and not early["complete"] and {21, 22} <= fetched,
           f"a far slide's picture is asked for at once when it is reached, eager, its neighbours ahead: asked {asked}, {early}, {sorted(fetched)}")
    expect(boxes[0][2] > 0 and all(abs(a - b) <= 3 for a, b in zip(*boxes)),
           f"a picture that arrives after its slide was drawn has the selection's box measured again around it: picture {boxes[0]}, box {boxes[1]}")
    lazy.unroute("**/q23.png")
    lazy.keyboard.press("Escape")
    lazy.mouse.dblclick(*fixture.centre(lazy.locator(".present h2")))
    lazy.keyboard.press("End")
    lazy.keyboard.type("!")
    lazy.keyboard.press("Control+s")
    lazy.wait_for_function("!SlideEditor.state().dirty && !SlideEditor.state().typing")
    text = read(os.path.join(work, "slides", "pics", "q23", "slide.html"))
    shown = lazy.evaluate("[...document.querySelectorAll('.reveal .slides > section')].map((s) => (s.querySelector('img') || {}).getAttribute?.('loading') || '')")
    expect("<h2>Picture 23!</h2>" in text and "loading" not in text and "loading" not in lazy.evaluate("SlideEditor.state().chosen.join('')")
           and "lazy" in shown[10] and "lazy" not in shown[23],
           f"after an edit and a save of a slide with a picture its file has no loading=, which stays on the page's far slides only: {text!r}, {shown}")
    # A step committed on a slide just reached, before its picture has arrived: the connector attached to the picture
    # is not measured against a picture with no size (in the step, nor in the file: Ctrl+S meanwhile waits); once the
    # picture arrives the connector's geometry is written into that same step (no step more) and saved, on the
    # picture's real bottom.
    path = os.path.join(work, "slides", "pics", "joined", "slide.html")
    line = lambda text: re.search(r'<div class="el el-line"[^>]*>\s*<svg[^>]*data-to-on[^>]*>', text).group(0)  # noqa: E731  (its place on the wrapper)
    shape = lambda text: re.findall(r'\b(style|data-from|data-to)="([^"]*)"', line(text))  # noqa: E731
    original = shape(read(path))
    lazy.evaluate("Reveal.slide(0)")
    lazy.wait_for_function("SlideEditor.state().file === 'pics/q0/slide.html'")
    lazy.evaluate("Reveal.slide(24)")
    lazy.wait_for_function("SlideEditor.state().file === 'pics/joined/slide.html'")
    lazy.wait_for_timeout(300)
    lazy.mouse.dblclick(*fixture.centre(lazy.locator(".present h2")))
    lazy.keyboard.press("End")
    lazy.keyboard.type("!")
    lazy.keyboard.press("Escape")  # (the typing ends: a step, the slide drawn anew)
    early = lazy.evaluate("""() => ({ text: SlideEditor.state().text, steps: SlideEditor.state().steps,
        complete: document.querySelector('.reveal .slides section.present img').complete })""")
    lazy.keyboard.press("Control+s")  # (saved while the picture is held: the save waits for it, three seconds at most)
    lazy.wait_for_timeout(1500)
    waited = read(path)
    expect(joined and not early["complete"] and "Joined!" in early["text"] and shape(early["text"]) == original and shape(waited) == original,
           f"a step committed before the slide's picture arrived keeps the connector attached to it as it was, in the step and the file: "
           f"held {len(joined)}, {early['complete']}, {original} → {shape(early['text'])}, file {shape(waited)}")
    for route in joined:
        route.continue_()
    lazy.unroute("**/joined.png")
    lazy.wait_for_function("(() => { const img = document.querySelector('.reveal .slides section.present img'); return img.complete && img.naturalWidth === 240; })()")
    lazy.wait_for_function("!SlideEditor.state().dirty")
    saved = read(path)
    after = lazy.evaluate("""(text) => {
        const t = document.createElement('template'); t.innerHTML = text; const svg = t.content.querySelector('svg[data-to-on]'), style = svg.closest('.el').getAttribute('style');
        const n = (name) => parseFloat(style.match(new RegExp('(?:^|;)\\\\s*' + name + '\\\\s*:\\\\s*(-?[\\\\d.]+)px'))[1]);
        const end = SlideShapes.lineEnds({ x: n('left'), y: n('top'), w: n('width'), h: n('height') }, svg.getAttribute('data-from'), svg.getAttribute('data-to'))[1];
        const section = document.querySelector('.reveal .slides section.present'), base = section.getBoundingClientRect(), k = base.width / section.offsetWidth;
        const r = section.querySelector('img').getBoundingClientRect();
        return { end, port: { x: (r.left + r.width / 2 - base.left) / k, y: (r.bottom - base.top) / k }, h: r.height / k, steps: SlideEditor.state().steps }; }""", saved)
    expect("Joined!" in saved and after["h"] > 20 and abs(after["end"]["x"] - after["port"]["x"]) <= 1.5 and abs(after["end"]["y"] - after["port"]["y"]) <= 1.5
           and after["steps"] == early["steps"],
           f"once the picture arrives the connector's end in the file is on the picture's real bottom, in the same step: {after}, steps {early['steps']}, {shape(saved)}")
    # A new text box is placed by hand where the layout put it, under the picture: measured once the slide's pictures
    # are there (in Firefox they come again after every redraw, never at once), in the step that inserted it.
    lazy.evaluate("SlideEditor.host.addText()")
    lazy.keyboard.type("Late")
    lazy.keyboard.press("Escape")
    lazy.wait_for_timeout(500)
    late = lazy.evaluate("""() => { const text = SlideEditor.state().text, p = [...new DOMParser().parseFromString(text, 'text/html').querySelectorAll('p')].find((el) => el.textContent === 'Late');
        const section = document.querySelector('.reveal .slides section.present'), base = section.getBoundingClientRect(), k = base.width / section.offsetWidth;
        return { style: p && (p.closest('.el') || p).getAttribute('style'), bottom: (section.querySelector('img').getBoundingClientRect().bottom - base.top) / k, steps: SlideEditor.state().steps }; }""")
    top = re.search(r"top:(-?\d+)px", late["style"] or "")
    expect(top and "position:absolute" in late["style"] and int(top.group(1)) >= late["bottom"] - 2 and late["steps"] <= after["steps"] + 2,
           f"a new text box on a slide with a picture is placed by hand under the picture, in its own step: {late}, steps before {after['steps']}")
    # A command that measures the slide waits for its pictures (editor.js whenPictures): Manual by its key on the paragraph
    # under a picture held back writes nothing meanwhile and the arrow presses after it are dropped; once the picture
    # arrives the paragraph is placed by hand where it stands, under the picture, in one step. The row's Fill on a
    # picture held back alike: nothing meanwhile, then its box at the picture's real size, one step.
    measure = """() => { const section = document.querySelector('.reveal .slides section.present'), base = section.getBoundingClientRect(), k = base.width / section.offsetWidth;
        const box = (el) => { const r = el.getBoundingClientRect(); return { x: (r.left - base.left) / k, y: (r.top - base.top) / k, w: r.width / k, h: r.height / k }; };
        const text = SlideEditor.state().text, doc = new DOMParser().parseFromString(text, 'text/html');
        const style = (el) => [el.closest('.el'), el].filter(Boolean).map((e) => e.getAttribute('style') || '').filter(Boolean).join('; ');  // (place and size on the wrapper)
        return { text, steps: SlideEditor.state().steps, img: box(section.querySelector('img')), p: box(section.querySelector('p')),
                 imgStyle: style(doc.querySelector('img')), pStyle: style(doc.querySelector('p')) }; }"""

    def held_back(n, name, tag, act, width):
        lazy.keyboard.press("Control+s")  # (saved first: leaving a slide with changes asks)
        lazy.wait_for_function("!SlideEditor.state().dirty")
        lazy.evaluate(f"Reveal.slide({n})")
        lazy.wait_for_function(f"SlideEditor.state().file === 'pics/{name}/slide.html'")
        lazy.wait_for_timeout(300)
        lazy.evaluate(f"SlideEditor.host.select(SlideEditor.host.sourceOf(document.querySelector('.reveal .slides section.present {tag}')))")
        before = lazy.evaluate(measure)
        act()
        lazy.wait_for_timeout(500)
        meanwhile = lazy.evaluate(measure)
        for route in later[name]:
            route.continue_()
        lazy.unroute(f"**/{name}.png")
        lazy.wait_for_function(f"(() => {{ const img = document.querySelector('.reveal .slides section.present img'); return img.complete && img.naturalWidth === {width}; }})()")
        lazy.wait_for_timeout(500)
        return before, meanwhile, lazy.evaluate(measure)

    def by_key():
        lazy.keyboard.press("Control+Shift+A")
        for _ in range(3):
            lazy.keyboard.press("ArrowDown")
    before, meanwhile, done = held_back(25, "held", "p", by_key, 240)
    top = re.search(r"top:(-?\d+)px", done["pStyle"])
    expect(later["held"] and before["img"]["h"] == 0 and meanwhile["text"] == before["text"] and meanwhile["steps"] == before["steps"]
           and "position:absolute" in done["pStyle"] and top and abs(int(top.group(1)) - done["p"]["y"]) <= 2
           and done["p"]["y"] >= done["img"]["y"] + done["img"]["h"] - 2 and done["steps"] == before["steps"] + 1,
           f"Manual by its key under a picture held back waits for it, the arrows meanwhile dropped, then one step where it stands: "
           f"before {before['img']}, meanwhile {meanwhile['pStyle']!r} ({meanwhile['steps']} steps, {before['steps']} before), "
           f"after {done['pStyle']!r} at {done['p']}, picture {done['img']}, {done['steps']} steps")
    before, meanwhile, done = held_back(26, "fill", "img", lambda: lazy.evaluate("SlideTools.get('fit').run(SlideTools.ctx())"), 200)
    size = [int(n) for n in re.findall(r"(?:^|;)\s*(?:width|height):(\d+)px", done["imgStyle"])]
    expect(later["fill"] and before["img"]["h"] == 0 and meanwhile["text"] == before["text"] and meanwhile["steps"] == before["steps"]
           and "object-fit:cover" in done["imgStyle"] and len(size) == 2 and size[1] > 20
           and abs(size[0] - done["img"]["w"]) <= 2 and abs(size[1] - done["img"]["h"]) <= 2 and done["steps"] == before["steps"] + 1,
           f"the row's Fill on a picture held back waits for it, then fills its real size, one step: before {before['img']}, "
           f"meanwhile {meanwhile['imgStyle']!r} ({meanwhile['steps']} steps, {before['steps']} before), after {done['imgStyle']!r}, picture {done['img']}, {done['steps']} steps")
    # A picture placed by hand copied before it has arrived (its box of no size), pasted at the pointer once it has: the
    # copy's middle is at the pointer, in the paste's one step (editor.js clipOut, centrePaste).
    lazy.keyboard.press("Control+s")
    lazy.wait_for_function("!SlideEditor.state().dirty")
    lazy.evaluate("Reveal.slide(27)")
    lazy.wait_for_function("SlideEditor.state().file === 'pics/copied/slide.html'")
    lazy.wait_for_timeout(300)
    copied = lazy.evaluate("""() => { const img = document.querySelector('.reveal .slides section.present img');
        SlideEditor.host.select(SlideEditor.host.sourceOf(img)); const complete = img.complete; SlideEditor.host.clipOut(false); return complete; }""")
    for route in later["copied"]:
        route.continue_()
    lazy.unroute("**/copied.png")
    lazy.wait_for_function("(() => { const img = document.querySelector('.reveal .slides section.present img'); return img.complete && img.naturalWidth === 240; })()")
    lazy.wait_for_timeout(300)
    steps = lazy.evaluate("SlideEditor.state().steps")
    lazy.mouse.move(*fixture.at(lazy, 700, 400))
    lazy.wait_for_timeout(100)
    lazy.evaluate("SlideEditor.host.clipIn()")
    lazy.wait_for_timeout(800)
    pasted = lazy.evaluate("""() => { const section = document.querySelector('.reveal .slides section.present'), base = section.getBoundingClientRect(), k = base.width / section.offsetWidth;
        const imgs = section.querySelectorAll('img'), r = imgs[imgs.length - 1].getBoundingClientRect();
        return { n: imgs.length, x: (r.left + r.width / 2 - base.left) / k, y: (r.top + r.height / 2 - base.top) / k, h: r.height / k, steps: SlideEditor.state().steps }; }""")
    expect(not copied and pasted["n"] == 2 and pasted["h"] > 100 and abs(pasted["x"] - 700) <= 2 and abs(pasted["y"] - 400) <= 2 and pasted["steps"] == steps + 1,
           f"a picture copied before it arrived, pasted at the pointer (700, 400) once it has, is centred there in one step: complete when copied {copied}, {pasted}, steps before {steps}")
    lazy.close()

    # Chapters are items of the outline. A talk that starts without any has no bar and reveal.js's own overview.
    outline = lambda name: deck.load(name)["outline"]  # noqa: E731

    def liu_new(name):
        """A new presentation in the LiU theme, whose frame (logo, footer) these parts look at;
                a new presentation is Generic light by itself (newcomer audit, 2026-12-02)."""
        deck.new(name)
        deck.save(name, {**deck.load(name), "theme": {"name": "liu", "colour": "blue"}})
    liu_new("plain")
    made = {"title": deck.slide_files("plain")[0]}  # (each slide in the folder of its fresh id: by what it was made as)
    for name in ("second", "third"):
        made[name] = deck.new_slide(f"plain/{name}")
        deck.add_reference("plain", made[name])
    page = s.new_page(viewport=(1280, 720))
    page.goto(f"{base}presentations/plain/")
    page.wait_for_selector("html.deck-ready")
    expect(page.locator(".chrome-chapters, .has-header, .deck-overview").count() == 0 and page.evaluate("Reveal.getConfig().overview !== false"),
           "a talk without chapters has a chapter bar or lost reveal.js's overview")
    page.keyboard.press("ArrowDown")
    expect(page.evaluate("Reveal.getIndices().h") == 1, "↓ is no longer reveal.js's own (the next slide) in a talk without chapters")
    # The frame of a slide: the chapter bar (if any), where the content starts, and the footer's three slots.
    frame = """(() => {
              const box = (s) => { const e = document.querySelector('.present ' + s); return e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0 ? e.getBoundingClientRect() : null; };
              const bar = box('.chrome-chapters'), foot = box('.chrome-footer');
              return { bar: bar && [bar.top, bar.bottom, bar.height], logo: !!box('.chrome-logo'), footer: foot && foot.top,
                       slots: ['left', 'center', 'right'].map((s) => document.querySelector('.present .footer-' + s).textContent),
                       content: document.querySelector('.present .slide-body').firstElementChild.getBoundingClientRect().top };
            })()"""
    bare = page.evaluate(frame)
    expect(bare["bar"] is None and bare["slots"] == ["", "Plain", f"{today} · 2/3"] and bare["logo"],
           f"a talk without chapters: header {bare['bar']}, footer {bare['slots']}")
    page.keyboard.press("o")
    expect(page.evaluate("Reveal.isOverview()") and page.locator(".deck-overview").count() == 0, "O does not open reveal.js's overview in a talk without chapters")
    deck.chapter_add("plain", "Första delen: åäö", 2, 3)
    expect(outline("plain") == [{"slide": made["title"]}, {"chapter": "Första delen: åäö", "items": [{"slide": made["second"]}, {"slide": made["third"]}]}],
           f"making a chapter of slides 2-3 gave {outline('plain')}")
    deck.chapter_add("plain", "Results")
    made["results"] = deck.new_slide("plain/results", layout="section")
    deck.add_reference("plain", made["results"], chapter="Results")
    made["numbers"] = deck.new_slide("plain/numbers")
    deck.add_reference("plain", made["numbers"], chapter="2")
    moved = outline("plain")
    moved.insert(1, moved.pop(2))
    deck.set_outline("plain", moved)
    deck.chapter_rename("plain", "Results", "Findings")
    copied, _written = deck.copy_slide("examples/plain/slide.html", "plain")
    deck.add_reference("plain", copied, chapter="Findings")
    expect(deck.slide_files("plain") == [made["title"], made["results"], made["numbers"], copied, made["second"], made["third"]]
           and [item.get("chapter") for item in outline("plain")] == [None, "Findings", "Första delen: åäö"],
           f"adding, moving and renaming chapters gave {outline('plain')}")
    expect(deck.check("plain") == [], f"after the chapter changes ./slide check says {deck.check('plain')}")
    written = read(os.path.join(work, "presentations", "plain", "presentation.json"))
    expect('    {"section": "Findings", "items": [\n      {"slide": "' + deck.id_of(made["results"]) + '"},\n' in written and written.index('"title"') < written.index('"outline"'),
           f"the presentation file is not written one slide per line: {written!r}")
    bar = "[...document.querySelectorAll('.present .chrome-chapters .chapter')].map((c) => [c.querySelector('.name').firstChild.textContent, c.querySelectorAll('.dots i').length, c.querySelectorAll('.line').length])"
    page.goto(f"{base}presentations/plain/#/2")
    page.reload()
    page.wait_for_selector("html.deck-ready")
    expect(page.evaluate(bar) == [["Findings", 3, 0], ["Första delen: åäö", 2, 0]], f"the bar of the new chapters is {page.evaluate(bar)}")
    # A chapter inside a chapter: the bar names the top level and, beside the current one, the part; the overview's row marks where the part begins.
    nested = outline("plain")
    nested[1]["items"] = [nested[1]["items"][0], {"chapter": "Details", "items": nested[1]["items"][1:]}]
    deck.set_outline("plain", nested)
    page.reload()
    page.wait_for_selector("html.deck-ready")
    part = page.evaluate("(() => { const p = document.querySelector('.present .chrome-chapters .current .part'); return p && p.textContent; })()")
    expect(part == "Details" and page.evaluate(bar) == [["Findings", 3, 0], ["Första delen: åäö", 2, 0]] and deck.slide_files("plain")[2] == made["numbers"],
           f"in a chapter of a chapter the bar says {page.evaluate(bar)} with the part {part!r}")
    page.keyboard.press("o")
    rows = page.evaluate("[...document.querySelectorAll('.deck-overview .overview-row')].map((r) => [r.querySelector('.overview-title').textContent, r.querySelectorAll('.overview-cell').length, [...r.querySelectorAll('.overview-part')].map((p) => p.textContent)])")
    expect(rows == [["", 1, []], ["Findings", 3, ["Details"]], ["Första delen: åäö", 2, []]], f"the overview of a talk with a chapter in a chapter: {rows}")
    page.keyboard.press("Escape")
    # "header": false in the presentation file takes the bar away and leaves the overview by chapter.
    deck.save("plain", {**deck.load("plain"), "header": False})
    page.reload()
    page.wait_for_selector("html.deck-ready")
    page.keyboard.press("o")
    expect(page.locator(".chrome-chapters").count() == 0 and page.locator(".deck-overview .overview-row").count() == 3,
           '"header": false did not hide the bar, or took the overview by chapter with it')
    # A long talk: nine chapters, one of them with 17 slides. The bar must still fit in its line.
    liu_new("long")
    for part in range(1, 10):
        deck.chapter_add("long", f"Part {part} with quite a long title")
        deck.add_reference("long", deck.new_slide(f"long/part-{part}", layout="section"), chapter=str(part))
    more = []  # (each in the folder of its fresh id)
    for extra in range(16):
        more.append(deck.new_slide(f"long/more-{extra}"))
        deck.add_reference("long", more[-1], chapter="1")
    page.goto(f"{base}presentations/long/#/3")
    page.wait_for_selector("html.deck-ready")
    long = page.evaluate("(() => { const b = document.querySelector('.present .chrome-chapters'); return [b.classList.contains('many'), b.scrollWidth <= b.clientWidth + 1, b.getBoundingClientRect().height]; })()")
    shown = page.evaluate(bar)
    expect(long[0] and long[1] and long[2] <= 26, f"the bar of a long talk does not fit in one line: many, fits, height = {long}")
    expect(shown[0] == ["Part 1 with quite a long title", 0, 1] and [row[0] for row in shown[1:]] == [str(n) for n in range(2, 10)]
           and all(row[1] == 0 and row[2] == 1 for row in shown[1:]), f"the bar of a long talk shows {shown}")
    # The header holds the chapter bar alone, one line; the talk's title, date and number are in the footer.
    total = len(deck.slide_files("long"))
    liu = page.evaluate(frame)
    expect(liu["bar"] and liu["bar"][2] <= 26 and liu["bar"][1] <= liu["content"] and liu["slots"] == ["", "Long", f"{today} · 4/{total}"] and liu["logo"],
           f"the LiU frame of a talk with chapters: {liu}")
    expect(bare["content"] < liu["content"] - 10, f"without chapters the content starts at {bare['content']}, with them at {liu['content']}: no room was given back")
    fixture.shot(page, "header-long", clip={"x": 0, "y": 0, "width": 1280, "height": 150})
    fixture.shot(page, "footer", clip={"x": 0, "y": 600, "width": 1280, "height": 120})
    # The presentation file decides what the footer says, for every slide at once and without touching a slide file.
    slides_before = history("status", "--porcelain", "--", "slides")
    deck.save("long", {**deck.load("long"), "meta": {"short_title": "Short", "date": "2027-01-15", "event": "Workshop", "room": "B2"},
                       "footer": {"left": "{author}{room}", "right": "{event} · {chapter} ({chapter_n}/{chapters}) · {n}/{total}"}})
    page.reload()
    page.wait_for_selector("html.deck-ready")
    changed_meta = page.evaluate(frame)
    expect(changed_meta["slots"] == ["B2", "Short", f"Workshop · Part 1 with quite a long title (1/9) · 4/{total}"] and not changed_meta["logo"]
           and history("status", "--porcelain", "--", "slides") == slides_before,
           f"after changing meta and footer in the presentation file the footer says {changed_meta['slots']}")
    # The neutral theme: the slide's number at the right, no logo, the same one-line header.
    deck.save("long", {k: v for k, v in deck.load("long").items() if k != "footer"} | {"theme": {"mode": "light"}})
    page.reload()
    page.wait_for_selector("html.deck-ready")
    neutral = page.evaluate(frame)
    expect(neutral["bar"] and neutral["bar"][2] <= 26 and neutral["bar"][1] <= neutral["content"] and neutral["slots"] == ["", "", f"4 / {total}"]
           and not neutral["logo"], f"the neutral theme's frame: {neutral}")
    # A transition the talk gives one slide, on its reference, and the talk's own default.
    styled = deck.load("long")
    next(e for e in deck.walk(styled["outline"]) if e["slide"] == more[0])["item"]["transition"] = "zoom"
    deck.save("long", {**styled, "transition": "fade"})
    page.reload()
    page.wait_for_selector("html.deck-ready")
    moves = page.evaluate("([a, b]) => [Reveal.getConfig().transition, document.querySelector(`section[data-file=\"${a}\"]`).getAttribute('data-transition'), document.querySelector(`section[data-file=\"${b}\"]`).getAttribute('data-transition')]", more[:2])
    expect(moves == ["fade", "zoom", None] and "transition" not in read(os.path.join(work, "slides", more[0])),
           f"the talk's transition and one slide's own are {moves}")
    print(f"  editor: the header (chapter bar) is {liu['bar'][2]:.0f} px high, y {liu['bar'][0]:.0f} to {liu['bar'][1]:.0f}, content from y {liu['content']:.0f}; "
          f"without chapters there is no header and content starts at y {bare['content']:.0f}; neutral theme bar {neutral['bar'][2]:.0f} px")
    page.close()

    # One slide in two talks: both presentation files name the same file of the library.
    liu_new("second")
    two_col = place("040-two-col.html")
    deck.add_reference("second", two_col)
    expect(deck.slide_files("second")[1:] == [two_col] and deck.slide_files("second")[0].startswith("second/") and [u["talk"] for u in deck.users_of(two_col, "check")] == ["second"],
           f"a second talk naming the slide: {deck.slide_files('second')}, used by {deck.users_of(two_col)}")
    history("add", "-A")
    history("commit", "-q", "-m", "a second talk")
    commits[0] = count()
    where = deck.slide_files("check").index(two_col)
    texts = lambda talk: [s["text"] for s in fetch(base, f"/api/deck/{talk}")[1]["slides"]]  # noqa: E731
    loaded = "[...document.querySelectorAll('.present img')].map((i) => [new URL(i.src).pathname.split('/').slice(2, 4).join('/'), i.complete && i.naturalWidth > 0])"
    page = s.new_page(viewport=(1280, 720))
    state = lambda: page.evaluate("SlideEditor.state()")  # noqa: E731
    saved = lambda: page.wait_for_function("!SlideEditor.state().dirty && !SlideEditor.state().typing && !SlideEditor.state().asking")  # noqa: E731
    # The library page marks the slide as used by two talks, in both.
    page.add_init_script(fixture.LIST_VIEW)  # (the List's rows; Grid is the default)
    page.goto(base)
    page.wait_for_selector("tr.talk")
    marks = []
    for shown in ("check", "second"):
        if not page.locator(f'tr.talk.open[data-name="{shown}"]').count():
            page.locator(f'tr.talk[data-name="{shown}"] .row-more').click()
            page.locator(".row-menu button", has_text="Show its slides").click()
        page.wait_for_selector("tr.detail .thumb")
        marks += page.evaluate("[...document.querySelectorAll('tr.detail .shared')].map((m) => [m.textContent, m.title])")
    expect([text for text, _title in marks] == ["in 2 presentations"] * 2 and "Second (slide 2)" in marks[0][1], f"the library page marks slides used twice as {marks}")
    # In the second talk the slide shows, with its pictures read from beside it in the library.
    page.goto(f"{base}presentations/second/#/1")
    page.wait_for_selector("html.deck-ready")
    page.wait_for_timeout(300)
    pictures = page.evaluate(loaded)
    expect(pictures and all(folder == "examples/two-col" and ok for folder, ok in pictures), f"the slide's pictures in the second talk: {pictures}")
    # The same slide file shows each talk's own title, number and chapters: nothing of that is in the file.
    there = page.evaluate(frame)
    expect(there["slots"] == ["", "Second", f"{today} · 2/2"] and there["bar"] is None, f"the slide in the second talk is framed as {there}")
    # Saving it there asks first, naming the other talk and where the slide is in it.
    page.keyboard.press("e")
    page.wait_for_selector("html.editing")
    expect(state()["shared"] == 1 and page.locator(".edit-shared").inner_text() == "linked · in 2 presentations", "the editor does not say that another talk shows the slide too")
    page.mouse.dblclick(*centre(".present h2"))
    page.keyboard.press("End")
    page.keyboard.type(" (shared)")
    page.keyboard.press("Control+s")
    page.wait_for_function("SlideEditor.state().asking")
    said = page.locator(".edit-dialog").inner_text()
    expect(deck.load("check")["title"] in said and f"slide {where + 1}" in said and "Save for all 2 presentations" in said
           and "Save a copy just for this presentation" in said and two_col in said, f"the question before saving a slide two talks show says: {said!r}")
    fixture.shot(page, "shared-save")
    # Preview opens the other talk at the slide, with the change that is not saved yet.
    with page.context.expect_page() as opened:
        page.locator(".edit-users button", has_text="Preview").click()
    other = opened.value
    other.wait_for_selector("html.deck-ready")
    expect("/presentations/check/" in other.url and other.locator(".present h2").inner_text().strip().endswith("(shared)")
           and other.locator(".deck-preview-note").count() == 1 and other.evaluate("Reveal.getIndices().h") == where,
           f"the preview opened {other.url} showing {other.locator('.present h2').inner_text()!r}")
    other.close()
    expect("(shared)" not in read(slide("040-two-col.html")) and count() == commits[0], "the preview or the question already saved the change")
    # Save for all: the one file changes, in one commit, and both talks have the new text.
    page.locator(".edit-dialog button", has_text="Save for all").click()
    saved()
    one_commit("040-two-col.html")
    expect(all("(shared)</h2>" in texts(talk)[n] for talk, n in (("check", where), ("second", 1))), "after saving for all, a talk still has the old text")
    # The other way round: edited from the first talk, the second changes too.
    page.goto(f"{base}presentations/check/#/{where}")
    page.reload()
    page.wait_for_selector("html.deck-ready")
    here = page.evaluate(frame)
    expect(here["slots"] == ["", deck.load("check")["title"], f"{today} · {where + 1}/{len(deck.slide_files('check'))}"] and here["bar"]
           and page.locator(".present .chrome-chapters .current .name").inner_text() == "Layouts",
           f"the slide in the first talk is framed as {here}")
    page.keyboard.press("e")
    page.wait_for_selector("html.editing")
    page.mouse.dblclick(*centre(".present h2"))
    page.keyboard.press("End")
    page.keyboard.type("!")
    page.keyboard.press("Control+s")
    page.wait_for_function("SlideEditor.state().asking")
    expect("Second" in page.locator(".edit-dialog").inner_text(), "saving from the first talk does not name the other talk that shows the slide")
    page.keyboard.press("Enter")
    saved()
    one_commit("040-two-col.html")
    expect("(shared)!</h2>" in texts("second")[1], "a change made in the first talk did not reach the second")
    # Both talks export with the slide's pictures inside the file.
    for which in ("check", "second"):
        out = os.path.join(scratch, which + "-shared.html")
        subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", which, "--no-posters", "--out", out],
                       check=True, capture_output=True, env=environment)
        expect("(shared)!</h2>" in read(out).replace("\\/", "/") and "data:image/svg+xml;base64," in read(out) and "assets/robot.svg" not in read(out),
               f"the export of {which} does not hold the slide with its picture")
    # A slide moved to another topic is the same slide in every talk that names it, and keeps its history.
    quote = place("100-quote.html")
    deck.add_reference("second", quote)
    history("add", "-A")
    history("commit", "-q", "-m", "the quote in both")
    made, _touched = deck.move_slide(quote, "quotes")
    history("add", "-A")
    history("commit", "-q", "-m", "moved")
    followed = history("log", "--follow", "--format=%s", "--", "slides/" + made)
    expect(made == f"quotes/{deck.slug_of(quote)}/slide.html" and made in deck.slide_files("check") and made in deck.slide_files("second") and quote not in deck.slide_files("check")
           and deck.check("second") == [] and "as copied" in followed,
           f"moving a slide: {made}, history {followed.split()}")
    # A file moved by hand breaks the references, and ./slide check says so and where it went.
    os.rename(os.path.join(work, "slides", deck.folder_of(made)), os.path.join(scratch, "elsewhere"))  # out of the library: moved within it, it would still be found
    deck._INDEX.update(at=0.0)
    broken = deck.check("second")
    expect(len(broken) == 1 and "not in the library" in broken[0] and "Missing slide" in texts("second")[2],
           f"a reference broken by hand is reported as {broken}")
    os.rename(os.path.join(scratch, "elsewhere"), os.path.join(work, "slides", deck.folder_of(made)))
    deck._INDEX.update(at=0.0)
    # Deleting a slide file that talks name is refused until told to take it out of them too.
    try:
        deck.delete_slide(made)
        refused = ""
    except deck.DeckError as e:
        refused = str(e)
    expect("second" in refused and "--force" in refused and os.path.isfile(os.path.join(work, "slides", made)), f"deleting a slide two talks show said {refused!r}")
    deck.delete_slide(made, force=True)
    expect(not os.path.exists(os.path.join(work, "slides", made)) and made not in deck.slide_files("second") + deck.slide_files("check")
           and deck.check("second") == [] and deck.check("check") == [], f"deleting with force left {deck.check('check') + deck.check('second')}")
    history("add", "-A")
    history("commit", "-q", "-m", "quote deleted")
    commits[0] = count()
    # "Save a copy just for this presentation": this talk gets a file of its own; the other talk is untouched.
    before = read(slide("040-two-col.html"))
    page.goto(f"{base}presentations/second/#/1")
    page.reload()
    page.wait_for_selector("html.deck-ready")
    page.keyboard.press("e")
    page.wait_for_selector("html.editing")
    page.mouse.dblclick(*centre(".present h2"))
    page.keyboard.press("End")
    page.keyboard.type(" only here")
    page.keyboard.press("Control+s")
    page.wait_for_function("SlideEditor.state().asking")
    page.locator(".edit-dialog button", has_text="Save a copy just for this presentation").click()
    # The page loads again, since the slide is another file now: the editor is back on it, and no other talk shows it.
    # (The copy is in the folder of its own id beside the original, saying what it was copied from.)
    two_col = place("040-two-col.html")
    page.wait_for_function("document.documentElement.classList.contains('deck-ready') && window.SlideEditor && SlideEditor.state().on && /^examples\\/[a-z0-9-]+\\/slide\\.html$/.test(SlideEditor.state().file) && SlideEditor.state().file !== " + json.dumps(two_col) + " && SlideEditor.state().shared === 0")
    own_key = page.evaluate("SlideEditor.state().file")
    own = os.path.join(work, "slides", own_key)
    # (This script's own index of the library is kept for half a second (deck.index): the server made the copy, so it is read again
    # now, before id_of is asked about it; read later, a quick run asked a stale index and found no id.)
    deck._INDEX.update(at=0.0)
    expect(own_key == f"examples/{deck.id_of(own_key)}/slide.html" and os.path.isfile(own) and "only here</h2>" in read(own) and f'data-copy-of="{deck.id_of(two_col)}"' in read(own)
           and deck.slide_files("second")[1:] == [own_key],
           f"saving a copy did not give the talk a file of its own: {own_key} (id {deck.id_of(own_key)!r}), {deck.slide_files('second')}")
    expect(read(slide("040-two-col.html")) == before and "shared" not in fetch(base, "/api/deck/check")[1]["slides"][where],
           "saving a copy for one talk changed the other talk's slide, or left it marked as used by two")
    held = sorted(name for name in history("diff-tree", "--no-commit-id", "--name-only", "-r", "-z", "HEAD").split("\0") if name)
    expect(count() == commits[0] + 1 and held[0] == "presentations/second/presentation.json" and f"slides/{own_key}" in held and all(h.startswith("slides/" + os.path.dirname(own_key) + "/") for h in held[1:]), f"saving a copy made {count() - commits[0]} commit(s) holding {held}")
    page.wait_for_timeout(300)
    pictures = page.evaluate(loaded)
    expect(pictures and all(folder == os.path.dirname(own_key) and ok for folder, ok in pictures), f"after the copy the slide's pictures are {pictures}")
    page.close()
    # A new talk made from another shows the same slides; --copy gives it copies of its own, with their pictures.
    deck.new("third", "check")
    deck.new("fourth", "check", copy=True)
    expect(deck.slide_files("third") == deck.slide_files("check") and deck.check("third") == [] and deck.load("third")["meta"]["date"] == "auto",
           f"a talk made from another has {deck.slide_files('third')}, {deck.check('third')}")
    expect(all(f.startswith("fourth/") for f in deck.slide_files("fourth")) and len(deck.slide_files("fourth")) == len(deck.slide_files("check"))
           and deck.check("fourth") == [] and any(os.path.isfile(os.path.join(work, "slides", os.path.dirname(f), "robot.svg")) and deck.copy_of(deck.read_slide(f)) == deck.id_of(two_col) for f in deck.slide_files("fourth"))
           and [u["talk"] for u in deck.users_of(two_col)] == ["check", "third"],
           f"a talk made from another with --copy has {deck.slide_files('fourth')}, {deck.check('fourth')}")

    # What the server must refuse. A script's request has no Origin; a page of another site has one.
    own = {"Content-Type": "application/json"}
    body = lambda **fields: json.dumps(fields).encode()  # noqa: E731
    title = place("010-title.html")
    good = read(slide("010-title.html"))
    for what, request in {
        "a slide path that leaves the library": ask(base, "/api/save-slide", body(deck="check", file="../presentations/check.json", text="x", all=True), own),
        "a slide path that leaves through a topic": ask(base, "/api/save-slide", body(deck="check", file="examples/../../presentations/check.json", text="x", all=True), own),
        "a slide path into an assets folder": ask(base, "/api/save-slide", body(deck="check", file="examples/assets/robot.html", text="x", all=True), own),
        "a presentation name that leaves the folder": ask(base, "/api/save-slide", body(deck="../check", file=title, text="x", all=True), own),
        "an outline for a presentation name that leaves the folder": ask(base, "/api/outline", body(deck="../../x", outline=[]), own),
        "an outline that names a slide outside the library": ask(base, "/api/outline", body(deck="check", outline=[{"slide": "../README.html"}]), own),
        "a slide file that does not exist": ask(base, "/api/save-slide", body(deck="check", file="examples/999-new/slide.html", text="x", all=True), own),
        "a save over a file that changed on disk": ask(base, "/api/save-slide", body(deck="check", file=title, text="x", was="old", all=True), own),
        "an upload that is not a picture or video": ask(base, "/api/upload-asset?slide=examples/title&name=run.html", b"<script>", {"X-Slide-Deck": "1"}),
        "an upload into a folder outside the library": ask(base, "/api/upload-asset?slide=../../x&name=a.png", PNG, {"X-Slide-Deck": "1"}),
        "the history of a file outside the library": fetch(base, "/api/history?file=../../.git/config"),
        "a version that is not one of the slide's": fetch(base, f"/api/version?file={title}&id=" + history("rev-parse", "HEAD").strip()),
    }.items():
        # A file changed on disk is a question for the person (409, with what the file holds now), not a bad request.
        wanted = 409 if what == "a save over a file that changed on disk" else 400
        expect(request[0] == wanted and (wanted == 400 or (request[1].get("changed") and request[1].get("theirs") == good)), f"the server did not refuse {what}: {request}")
    # A talk's date, when it gives none: the day its slides were last changed, from git.
    # Tried in a repository of its own whose one commit is dated long ago.
    dated = os.path.join(scratch, "dated")
    deck.HOME = dated
    for name in ("a", "b", "c"):
        deck.new(name)
    one, two = deck.new_slide("a/one"), deck.new_slide("a/two")
    deck.add_reference("a", one)
    deck.add_reference("a", two)
    deck.add_reference("b", one)
    deck.save("c", {**deck.load("c"), "meta": {"date": "2019-05-05"}})
    deck.add_reference("c", two)
    fixture.start(dated, GIT_AUTHOR_DATE="2020-01-02T12:00:00", GIT_COMMITTER_DATE="2020-01-02T12:00:00")

    def dates():
        deck._CHANGES["at"] = 0.0  # look again now, not in a second
        return [deck.bundle(name)["meta"]["date"] for name in ("a", "b", "c")]
    now = datetime.date.today().isoformat()
    expect(dates() == ["2020-01-02", "2020-01-02", "2019-05-05"], f"the dates of talks committed long ago are {dates()}")
    with open(os.path.join(dated, "slides", two), "a", encoding="utf-8") as f:
        f.write("<p>changed</p>\n")
    expect(dates() == [now, "2020-01-02", "2019-05-05"],
           f"after changing a slide only talk a shows (c shows it too but gives its own date) the dates are {dates()}")
    with open(os.path.join(dated, "slides", one), "a", encoding="utf-8") as f:
        f.write("<p>changed</p>\n")
    expect(dates() == [now, now, "2019-05-05"], f"after changing the slide that a and b show the dates are {dates()}")

    # Without git there is no history, and saving works all the same.
    deck.HOME = os.path.join(scratch, "loose")
    deck.new("alone")
    lone_title = deck.slide_files("alone")[0]  # (alone/<its id>/slide.html)
    kept = deck.save_slide(lone_title, "<h1>Saved without git</h1>\n", talk="alone")
    expect(kept["history"] == deck.NO_GIT and read(os.path.join(scratch, "loose", "slides", lone_title)) == kept["text"]
           and deck.slide_history(lone_title)["git"] is False, f"outside a git repository saving gave {kept}")
    deck.HOME = work
    for what, request in {
        "a save from another site's page": ask(base, "/api/save-slide", body(deck="check", file=title, text="x", all=True),
                                               {**own, "Origin": "http://evil.example"}),
        "an upload from another site's page": ask(base, "/api/upload-asset?slide=examples/title&name=a.png", PNG,
                                                  {"X-Slide-Deck": "1", "Origin": "http://evil.example"}),
        "an upload without the header a page must send": ask(base, "/api/upload-asset?slide=examples/title&name=a.png", PNG, {"Content-Type": "image/png"}),
        "a save addressed to another host name": ask(base, "/api/save-slide", body(deck="check", file=title, text="x", all=True),
                                                     {**own, "Host": "evil.example"}),
    }.items():
        expect(request[0] == 403, f"the server did not refuse {what}: {request}")
    expect(read(slide("010-title.html")) == good, "a refused request changed a file")
    escaped = ask(base, "/api/upload-asset?slide=examples/title&name=../../../escape.png", PNG, {"X-Slide-Deck": "1"})
    outside = [os.path.join(folder, "escape.png") for folder in (scratch, work, os.path.join(work, "slides"), os.path.join(work, "slides", "examples"))]
    expect(escaped == (200, {"path": "escape.png"}) and os.path.isfile(os.path.join(work, "slides", "examples", "title", "escape.png")) and not any(os.path.exists(path) for path in outside),
           f"an upload named ../../../escape.png went to {escaped}")

    # The exported file holds no editor: not its code, not its button, and E does nothing.
    exported = os.path.join(scratch, "check.html")
    subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", "check", "--no-posters", "--out", exported],
                   check=True, capture_output=True, env=environment)
    text = read(exported)
    expect(not re.search(r"edit-handle|edit-bar|edit-typing|caretPositionFromPoint", text), "the exported file holds editor code")
    page = s.new_page(viewport=(1280, 720))
    page.goto("file://" + exported)
    page.wait_for_selector("html.deck-ready")
    page.keyboard.press("e")
    page.wait_for_timeout(300)
    expect(page.locator('[data-action="edit"], .edit-bar').count() == 0 and not page.evaluate("document.documentElement.classList.contains('editing')"),
           "the exported file can be edited")
    print(f"  editor: editor.js, slidetext.js and editor.css are {weight / 1024:.0f} kB, fetched only by the editor page")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
