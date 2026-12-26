#!/usr/bin/env python3
"""Every inserted thing is a wrapper from the start (docs/PLAN-0.5.md step 4b): each kind inserted on its own with a
single line or element (a text box of one line, a title, a list, a quote, an equation, a picture, a video, a sound, a
table, a chart, code, each shape family, a line, a contents list, a group), the slide saved, and its file read: the new
thing is <div class="el el-TYPE"> holding the right element, and the slide is valid at format 2.0 by format/validate.py's
own check_slide. On a throw-away copy of the library.

usage: inserts-check.py [--shots DIR]
"""
import base64
import os
import re
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)

sys.path.insert(0, os.path.join(deck.ROOT, "format"))
import validate  # noqa: E402  (the format's own rules, at 2.0)

# The slide starts with its title already a thing, so that all it holds is valid at 2.0.
BASE = '<section id="{id}">\n  <div class="el el-text"><h2>Inserts</h2></div>\n</section>\n'

RUN = "(id) => { const c = SlideTools.ctx(); SlideTools.get(id).run(c); }"  # (not awaited: a tool may wait on a question)
FILE = """([name, type, bytes]) => {
  const file = new File([new Uint8Array(bytes)], name, { type });
  return SlideEditor.host.addFile(file);  // (waited for: the upload and the insert are done when this answers, however loaded the machine)
}"""
SELECT_TWO = """() => {
  const h = SlideEditor.host, things = h.things().filter((t) => !t.querySelector('h2'));
  h.selectThese(things.slice(0, 2));
}"""


def keys(s, start, case, typed):
    """One key inserts (keys.editor.insert-…), as the Insert menu's entry; a letter still types where it typed before."""
    page = s.page
    png = os.path.join(s.work, "dot.png")
    with open(png, "wb") as f:
        f.write(fixture.png(40, 24, (30, 90, 200)))

    def press(key):
        page.keyboard.press("Escape")
        page.evaluate("document.activeElement.blur()")
        page.keyboard.press(key)
        page.wait_for_timeout(300)

    def text():
        press("t")
        typed("By key: trolaimcT")

    def drawn(key):
        def draw():
            press(key)
            box = page.locator(".draw-veil").bounding_box()
            page.mouse.move(box["x"] + box["width"] * 0.3, box["y"] + box["height"] * 0.4)
            page.mouse.down()
            page.mouse.move(box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.6, steps=4)
            page.mouse.up()
            page.wait_for_timeout(300)
        return draw

    def picture():
        with page.expect_file_chooser() as chooser:
            press("i")
        chooser.value.set_files(png)
        page.wait_for_timeout(300)

    def table():
        press("Shift+T")
        page.wait_for_selector(".ask-grid")
        page.keyboard.press("Enter")
        page.wait_for_timeout(400)

    case("key-text", text, "text", r"<p>", also=lambda now: expect("By key: trolaimcT" in now, f"the insert keys' letters are typed in a text box: {now!r}"))
    case("key-rectangle", drawn("r"), "shape", r'<svg class="shape" data-shape="rect"')
    case("key-ellipse", drawn("o"), "shape", r'<svg class="shape" data-shape="ellipse"')
    case("key-line", drawn("l"), "line", r'<svg class="shape" data-shape="line"')
    case("key-arrow", drawn("a"), "line", r'<svg class="shape" data-shape="arrow-line"')
    case("key-picture", picture, "picture", r"<img ")
    case("key-table", table, "table", r"<table")
    case("key-code", lambda: press("c"), "code", r"<pre>")
    case("key-equation", lambda: (press("m"), page.wait_for_timeout(600)), "text", r"<p>")
    # A text box selected: the letter types over its words, as before; a shape selected: in its words.
    s.set_text(start)
    text()
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    page.keyboard.press("r")
    page.wait_for_timeout(200)
    state = s.state()
    expect(state["typing"] and page.locator(".draw-veil").count() == 0, f"R with a text box selected types in it: typing {state['typing']}")
    s.set_text(start)
    drawn("r")()
    now = [s.state()["selected"], page.evaluate("document.activeElement.className")]
    page.keyboard.press("t")
    page.wait_for_timeout(300)
    words = page.locator(".tb-shape-words").all_inner_texts()
    expect(s.text().count("el-text") == 1 and set(words) == {"t"}, f"T with a shape selected types in it: {words}, selected and focus {now}")
    page.keyboard.press("Escape")
    s.set_text(start)
    # Where the keys are said.
    press("Escape")
    want = {"Text box": "T", "Picture": "I", "Table": "Shift+T", "Code": "C", "Equation": "M", "Rectangle": "R", "Ellipse": "O", "Line": "L", "Arrow": "A"}
    said = {x["label"].rstrip("…"): x["keys"] for x in page.evaluate("SlideMenubar.insertItems().map(({ label, keys }) => ({ label, keys }))")}
    expect(all(said.get(k) == v for k, v in want.items()), f"the Insert menu (the right-click's too) says the keys: {said}")
    page.mouse.move(700, 600)
    page.keyboard.press("/")
    page.wait_for_selector(".qi-pop")
    rows = page.evaluate("Object.fromEntries([...document.querySelectorAll('.qi-row')].map((r) => [r.dataset.item.replace('…', ''), (r.querySelector('.qi-keys') || {}).textContent]))")
    expect(all(rows.get(k) == v for k, v in want.items()), f"the insert popup says the keys: {rows}")
    fixture.shot(page, "insert-keys-popup")
    page.keyboard.press("Escape")
    tips = page.evaluate("Object.fromEntries(['ins-text', 'ins-picture', 'ins-shape', 'ins-line', 'ins-table', 'ins-code', 'ins-maths'].map((id) => [id, (document.querySelector(`[data-tool=\"${id}\"]`) || {}).title]))")
    expect("(T)" in (tips["ins-text"] or "") and "(I)" in (tips["ins-picture"] or "") and "R: rectangle, O: ellipse" in (tips["ins-shape"] or "") and "L: line, A: arrow" in (tips["ins-line"] or "")
           and "(Shift+T)" in (tips["ins-table"] or "") and "(C)" in (tips["ins-code"] or "") and "(M)" in (tips["ins-maths"] or ""), f"the tooltips say the keys: {tips}")
    page.click('[data-tool="ins-shape"]')
    page.wait_for_selector(".tb-menu")
    fixture.shot(page, "insert-keys-shapes")
    page.keyboard.press("Escape")
    # The row's Insert ▾ shows the menu bar's Insert: one list (menubar.js), a group's tools in the list itself.
    page.keyboard.press("Alt+N")
    page.wait_for_selector(".tb-menu")
    row = page.evaluate("[...document.querySelectorAll('.tb-menu button')].map((b) => b.dataset.item)")
    bar = page.evaluate("(() => { const ids = (l) => l.flatMap((e) => e === '-' ? [] : typeof e === 'string' ? [e] : e.id ? [e.id] : ids(e.sub)); return ids(SlideMenubar.menuIds('Insert')).map((id) => id.replace(/^ins-/, '')); })()")
    soon = page.locator(".tb-menu button.soon").count()
    expect(row == bar and "contents" in row and "crossref" in row and soon == 3, f"the row's Insert ▾ holds the menu bar's Insert, the tools to come stamped Soon ({soon}): {row} against {bar}")
    fixture.shot(page, "insert-row-menu")
    page.keyboard.press("Escape")
    page.click('.mb-title[data-menu="Insert"]')
    page.wait_for_selector(".mb-menu")
    fixture.shot(page, "insert-keys-menu")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.keyboard.press("F1")
    page.wait_for_selector(".coach")
    page.locator(".coach-b", has_text="All keys").click()
    helped = dict(page.evaluate("[...document.querySelectorAll('.coach-row')].map((r) => [r.children[0].textContent.replace('…', ''), r.children[1].textContent])"))
    expect(all(helped.get(k) == v for k, v in want.items()), f"the keys help says the keys: {helped}")
    page.keyboard.press("Escape")
    # Reference has an icon of its own, not Quote's (2026-12-22): drawn, and the same for Cite and Manage references.
    icons = page.evaluate("(() => { const of = (id) => SlideTools.dump().find((t) => t.id === id) || {}; return ['ins-quote', 'ins-reference', 'cite', 'manage-references'].map((id) => [of(id).icon, (of(id).iconSvg || '').length > 40]); })()")
    expect(icons == [["quote", True], ["reference", True], ["reference", True], ["reference", True]] and page.evaluate("SlideToolbar.svg('reference') !== SlideToolbar.svg('quote')"),
           f"Reference's icon is its own, drawn, and not the quote's: {icons}")
    problems = page.evaluate("SlideTools.problems()")
    expect(not problems, f"the registry finds nothing wrong: {problems}")


# Slides as a person has them: the layout's areas without a box (a new slide's) and with one (a layout changed by hand).
AREAS = ('<section id="inserts-slide" data-layout="plain 0000">\n  <div data-area="1"%s>\n    <div class="el el-text"><h2>Inserts</h2></div>\n  </div>\n'
         '  <div data-area="2"%s>\n    <div class="el el-text"><p>Some words</p></div>\n  </div>\n</section>\n')
FLOWING = AREAS % ("", "")
BOXED = AREAS % (' style="left:80px; top:40px; width:1120px; height:100px"', ' style="left:80px; top:170px; width:1120px; height:470px"')
BOX = """() => { const h = SlideEditor.host, el = h.selected; if (!el) return null; const l = h.liveOf(el), b = (e) => { const r = h.rectOf(e); return [r.x, r.y, r.w, r.h].map(Math.round); };
  return { type: h.inner(el).localName, manual: h.lifted(el), area: el.getAttribute('data-in-area'), box: b(l), holds: b(h.inner(l)) }; }"""


def places(s):
    """Where a new thing lands and how large: by hand on every slide, inside the slide, its frame round all of it."""
    page = s.page

    def put(on, insert, wait=900):
        s.set_text(on)
        insert()
        page.wait_for_timeout(wait)
        return page.evaluate(BOX)

    def picture(w, h, where="null"):
        data = list(fixture.png(w, h, (30, 90, 200)))
        return lambda: page.evaluate("([b, at]) => { SlideEditor.host.addFile(new File([new Uint8Array(b)], 'p.png', { type: 'image/png' }), JSON.parse(at)); }", [data, where])

    for name, on in (("areas", FLOWING), ("areas with a box", BOXED)):
        for w, h in ((400, 240), (64, 64), (3000, 2000), (600, 2000)):
            at = put(on, picture(w, h))
            x, y, wide, high = at["box"]
            expect(at["manual"] and wide <= w and abs(wide / high - w / h) < 0.03 and x >= 0 and y >= 0 and x + wide <= 1280 and y + high <= 721,
                   f"a {w} × {h} picture on a slide with {name}: by hand, no larger than it is, whole on the slide: {at}")
        at = put(on, picture(600, 2000, '{"x": 700, "y": 400}'))
        expect(at["manual"] and at["box"][3] <= 481 and at["box"][1] >= 0, f"a tall picture dropped on a slide with {name}: whole on it: {at}")
        for tool in ("ins-text", "ins-quote", "ins-code"):
            at = put(on, lambda: page.evaluate(RUN, tool), 400)
            expect(at and at["manual"] and at["box"][0] >= 64 and abs(at["box"][2] - at["holds"][2]) <= 1 and abs(at["box"][3] - at["holds"][3]) <= 1,
                   f"{tool} on a slide with {name}: by hand, its frame round all of it: {at}")
            if tool == "ins-text":
                expect(at["box"][2] == 480, f"a new text box has room for a sentence: {at}")
                page.keyboard.type("A sentence of a usual length")
                page.wait_for_timeout(150)
                expect(page.evaluate(BOX)["box"][3] < 60, "a sentence typed in a new text box stays on one line")
    # Several put in one after another, none on another: under it, or a step aside where the slide ends.
    page.keyboard.press("Escape")
    s.set_text(FLOWING)
    spots = []
    for tool in ("ins-code", "ins-quote", "ins-text", "ins-text", "ins-text", "ins-text", "ins-text"):
        page.evaluate(RUN, tool)
        page.wait_for_timeout(300)
        spots.append(page.evaluate(BOX)["box"])
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
    clash = [(a, b) for k, a in enumerate(spots) for b in spots[:k] if abs(a[0] - b[0]) < 12 and abs(a[1] - b[1]) < 12]
    expect(not clash and spots[1][1] >= spots[0][1] + spots[0][3] and all(b[0] + b[2] <= 1280 and b[1] + b[3] <= 721 for b in spots), f"things put in one after another do not land on each other: {spots}")
    # What is put on a new slide goes in its first empty area, not the title's, and the layout places it; the next thing in
    # the next one; with none empty it is placed by hand.
    page.keyboard.press("Escape")
    video = lambda: page.evaluate(FILE, ["clip.mp4", "video/mp4", [0] * 64])  # noqa: E731
    for layout, insert, area in (("plain", picture(400, 240), "2"), ("plain", video, "2"), ("plain", picture(3000, 2000), "2"), ("two-col", picture(400, 240), "2"), ("two-col", video, "2"), ("statement", video, "2")):
        at = put(deck.new_text("New", layout), insert)
        expect(at and at["area"] == area and not at["manual"] and at["box"][2] >= 200 and at["box"][3] >= 100 and at["box"][1] + at["box"][3] <= 721, f"on a new slide in {layout}, in the {area} area: {at}")
    s.set_text(deck.new_text("New", "two-col"))
    where = []
    for tool in ("ins-text", "ins-quote", "ins-code"):
        page.keyboard.press("Escape")
        page.evaluate(RUN, tool)
        page.wait_for_timeout(300)
        where.append(page.evaluate(BOX))
    page.keyboard.press("Escape")
    expect([(w["area"], w["manual"]) for w in where[:2]] == [("2", False), ("3", False)] and where[2]["manual"] and s.text().index('data-area="3"') < s.text().index("A quote"),
           f"three things on a new slide in two columns: left, right, and by hand: {where}")
    # New things are: Auto, no area empty: last in the area last worked in.
    page.evaluate("SlideCore.prefs()['editor.new-things'] = 'auto'")
    s.set_text(deck.new_text("New", "two-col").replace('<div data-area="2"></div>', '<div data-area="2">\n    <div class="el el-text" id="one"><p>Left</p></div>\n  </div>').replace('<div data-area="3"></div>', '<div data-area="3">\n    <div class="el el-text"><p>Right</p></div>\n  </div>'))
    s.pick("#one")
    page.evaluate(RUN, "ins-quote")
    page.wait_for_timeout(300)
    at = page.evaluate(BOX)
    page.evaluate("SlideCore.prefs()['editor.new-things'] = 'manual'")
    expect(at and at["type"] == "blockquote" and at["area"] == "2" and not at["manual"], f"New things are: Auto puts one in the area last worked in: {at}")
    # A video in a column has a size, placed by the layout and by hand.
    for layout in ("plain", "two-col"):
        full = re.sub(r'(<div data-area="[23]">)(</div>)', r'\1\n    <div class="el el-text"><p>Words</p></div>\n  \2', deck.new_text("New", layout))
        at = put(full, video)
        expect(at["manual"] and at["box"][2] >= 200 and abs(at["box"][2] / at["box"][3] - 16 / 9) < 0.03, f"a video on a full slide in {layout} has a size: {at}")
    page.keyboard.press("Escape")
    # A new chart is placed as the other new things are: by hand under the words already there, never on them; and with
    # Preferences → New things are: Auto it stays the layout's.
    def chart():
        page.evaluate(RUN, "ins-chart")
        page.locator("dialog.core-ask button", has_text="Insert chart").first.click()

    # (the words' first line: in an area with a box the paragraph takes the room the chart leaves when it is lifted)
    words = "(() => { const r = SlideEditor.host.rectOf(document.querySelector('.reveal .present .el-text p')); return Math.round(r.y + 40); })()"
    for name, on in (("areas", FLOWING), ("areas with a box", BOXED)):
        at = put(on, chart)
        under = page.evaluate(words)
        x, y, wide, high = at["box"]
        expect(at["type"] == "figure" and at["manual"] and y >= under - 1 and x >= 0 and x + wide <= 1280 and y + high <= 721 and wide >= 300 and high >= 180,
               f"a new chart on a slide with {name}: by hand, under the words (which end at {under}), whole on the slide: {at}")
    page.evaluate("SlideCore.prefs()['editor.new-things'] = 'auto'")
    at = put(FLOWING, chart)
    sound = lambda: page.evaluate(FILE, ["s.mp3", "audio/mpeg", [0] * 64])  # noqa: E731
    heard = put(FLOWING, sound)
    page.evaluate("SlideCore.prefs()['editor.new-things'] = 'manual'")
    expect(at["type"] == "figure" and not at["manual"] and at["box"][2] >= 300, f"New things are: Auto is followed by a new chart: {at}")
    expect(heard and heard["type"] == "audio" and not heard["manual"], f"New things are: Auto is followed by a new sound: {heard}")
    heard = put(FLOWING, sound)
    expect(heard and heard["type"] == "audio" and heard["manual"], f"a new sound is placed by hand when New things are: Manual: {heard}")
    page.keyboard.press("Escape")


GESTURES = ('<section id="inserts-slide">\n  <div class="el el-text"><h2>Inserts</h2></div>\n'
            '  <div class="el el-shape" id="g-shape" style="position:absolute; left:80px; top:200px; width:200px; height:120px"><svg class="shape" data-shape="rect" data-fill="panel" aria-hidden="true"></svg></div>\n'
            '  <div class="el el-line" id="g-line" style="position:absolute; left:80px; top:400px; width:240px; height:120px"><svg class="shape" data-shape="line" data-from="0.05,0.1" data-to="0.95,0.9" aria-hidden="true"></svg></div>\n'
            '  <div class="el el-chart" id="g-chart" style="position:absolute; left:400px; top:200px; width:360px; height:260px"><figure class="chart" data-chart="bar"><figcaption>C</figcaption><table><tbody><tr><th>a</th><td>1</td></tr></tbody></table></figure></div>\n'
            '  <div class="el el-text" id="g-text" style="position:absolute; left:400px; top:520px; width:300px"><p>Plain words</p></div>\n'
            '  <div class="el el-picture" id="g-slide" style="position:absolute; left:820px; top:200px; width:300px"><figure class="slide-link"><a href="#other-slide"><img src="none.svg" alt="A slide" width="300" height="170"></a><figcaption>Other</figcaption></figure></div>\n</section>\n')


def gestures(s):
    """The same gesture on every thing: a second click or Enter edits it, a click takes the whole of it."""
    page = s.page

    def click(what, times=1, gap=700):
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        at = fixture.centre(page.locator(".reveal .present #" + what))
        for k in range(times):
            page.mouse.click(*at)
            page.wait_for_timeout(gap)
        return at

    s.set_text(GESTURES)
    click("g-shape", 2)
    page.keyboard.type("abc")
    words = page.locator(".tb-shape-words").all_inner_texts()
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    expect(words == ["abc"] and 'data-text="abc"' in s.text(), f"a second click on a shape types in it, the letters kept: {words}")
    at = click("g-line")
    page.mouse.dblclick(*at)
    page.wait_for_timeout(300)
    expect(page.locator(".tb-shape-words").count() == 1, "a double click on a line opens its words")
    page.keyboard.press("Escape")
    click("g-chart")
    page.keyboard.press("Enter")
    page.wait_for_timeout(300)
    expect(page.locator("dialog.core-ask .tb-chart-grid").count() == 1, "Enter on a chart opens its data, as a second click does")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    click("g-slide")
    now = page.evaluate(BOX)
    expect(now and now["type"] == "figure" and s.state()["thing"] == "picture", f"a click on a slide shown small takes the whole of it, not its picture: {now}")
    page.keyboard.press("Delete")
    page.wait_for_timeout(200)
    expect("slide-link" not in s.text(), "Delete takes the whole of a slide shown small")
    for what, entry in (("g-shape", "Text in the shape"), ("g-chart", "Chart data…"), ("g-text", "Edit text")):
        at = click(what)
        page.mouse.click(*at, button="right")
        page.wait_for_timeout(200)
        said = page.evaluate("[...document.querySelectorAll('.mb-context .mb-item')].map((b) => b.dataset.label)")
        expect(entry in said, f"the right-click menu on {what} has {entry}: {said}")
        page.keyboard.press("Escape")
    page.keyboard.press("Escape")


def one_line(s):
    """A few words pasted, and a new quote, stay on one line: the width kept is never less than the words need."""
    page = s.page
    for words in ("Pasted words", "https://example.org/page", "A few more words", "Illinois", "Waving at two"):
        s.set_text(FLOWING)
        page.evaluate("(t) => { const d = new DataTransfer(); d.setData('text/plain', t); document.dispatchEvent(SlideCore.pasteEvent(d)); }", words)
        page.wait_for_timeout(300)
        now = page.evaluate(BOX)
        expect(now and now["box"][3] < 60, f"{words!r} pasted stays on one line: {now}")
    s.set_text(FLOWING)
    page.evaluate(RUN, "ins-quote")
    page.wait_for_timeout(400)
    now = page.evaluate(BOX)
    expect(now and now["box"][3] < 80, f"a new quote is on one line: {now}")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")


def quoted(s):
    """Typing in a new quote replaces its words, not the quote (Firefox took the <blockquote> with them)."""
    s.set_text(GESTURES)
    s.page.evaluate(RUN, "ins-quote")
    s.page.wait_for_timeout(400)
    s.page.keyboard.type("Said well")
    s.page.keyboard.press("Escape")
    s.page.wait_for_timeout(200)
    expect("<blockquote>Said well</blockquote>" in s.text(), f"a quote typed in stays a quote: {s.text()[-300:]}")
    s.page.keyboard.press("Escape")


EDITED = ('<section id="inserts-slide">\n  <div class="el el-text"><h2>Inserts</h2></div>\n'
          '  <div class="el el-audio" id="e-audio" style="position:absolute; left:80px; top:200px; width:300px"><audio data-src="none.mp3" controls></audio></div>\n'
          '  <div class="el el-code" id="e-code" style="position:absolute; left:80px; top:300px; width:300px"><pre><code class="language-python" data-trim>one two</code></pre></div>\n'
          '  <div class="el el-table" id="e-table" style="position:absolute; left:80px; top:420px; width:300px"><table><tbody><tr><td>cell</td></tr></tbody></table></div>\n'
          '  <div class="el el-picture" id="e-picture" style="position:absolute; left:600px; top:200px; width:300px"><img src="data:image/png;base64,%s" alt=""></div>\n</section>\n') % base64.b64encode(fixture.png(300, 180, (30, 90, 200))).decode()


def edited(s):
    """What each type says edits it (SlideTools.type): a second click, Enter, a letter, a double click on a picture."""
    page = s.page
    s.set_text(EDITED)
    page.wait_for_timeout(400)

    def click(what, times=1):
        for _ in range(3):
            page.keyboard.press("Escape")
        at = fixture.centre(page.locator(".reveal .present #" + what))
        for _ in range(times):
            page.mouse.click(*at)
            page.wait_for_timeout(700)
        return at

    typing = lambda: s.state()["typing"]  # noqa: E731
    player = lambda: page.locator(".edit-player").count()  # noqa: E731
    click("e-audio")
    first = player()
    click("e-audio", 2)
    second = player()
    click("e-audio")
    page.keyboard.press("Enter")
    page.wait_for_timeout(200)
    expect([first, second, player()] == [0, 1, 1], f"a sound plays in place by a second click and by Enter, not by the first: {[first, second, player()]}")
    for what in ("e-code", "e-table"):
        click(what)
        first = typing()
        click(what, 2)
        second = typing()
        click(what)
        page.keyboard.press("Enter")
        page.wait_for_timeout(200)
        enter = typing()
        click(what)
        page.keyboard.type("z")
        page.wait_for_timeout(200)
        letter = typing()
        # (a table has three levels, the table, a cell, the cursor in the cell: its second click chooses the cell, a third types)
        deep = what == "e-table" and bool(click(what, 3)) and typing()
        expect([first, second, enter, letter] == [False, what != "e-table", True, True] and deep == (what == "e-table"),
               f"{what}: typed in by a second click (a table: a third), Enter and a letter, not by the first click: {[first, second, enter, letter, deep]}")
        page.keyboard.press("Escape")
        expect(">z<" in s.text(), f"{what}: a letter typed replaces what it says: {s.text()[-700:]}")
    at = click("e-picture", 2)
    slow = page.get_by_role("button", name="No crop").count() > 0
    page.keyboard.press("Escape")
    page.wait_for_timeout(700)
    page.mouse.dblclick(*at)
    page.wait_for_timeout(400)
    expect(not slow and page.get_by_role("button", name="No crop").count() == 1, f"a double click on a picture crops it, two slow clicks do not: {slow}")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")


def several(s):
    """More than one at once: lines pasted as plain text, files dropped together; and a contents list with nothing to list."""
    page = s.page
    s.set_text(GESTURES)
    page.evaluate("() => { const d = new DataTransfer(); d.setData('text/plain', 'One\\r\\nTwo\\n\\nThree'); document.dispatchEvent(SlideCore.pasteEvent(d)); }")
    page.wait_for_timeout(400)
    now = page.evaluate(BOX)
    expect(re.search(r"<p>One</p>\s*<p>Two</p>\s*<p>Three</p>", s.text()) and now and now["manual"], f"three lines pasted are three paragraphs in one text box, by hand: {now}, {s.text()[-400:]}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(200)
    expect("<p>Two</p>" not in s.text(), "one Ctrl+Z takes the pasted lines back")
    # Plain text with a shape (2026-12-22): lines parted by tabs are a table, lines with indentation a code block, each by
    # hand and one Ctrl+Z; Ctrl+Shift+V pastes the same lines as paragraphs, and the message after the paste says so.
    PASTE = "(t) => { const d = new DataTransfer(); d.setData('text/plain', t); document.dispatchEvent(SlideCore.pasteEvent(d)); }"
    rows = "Name\tAge\tTown\r\nAda\t36\tLondon\r\nAlan\t41\r\n"
    start = s.text()
    page.evaluate(PASTE, rows)
    page.wait_for_timeout(400)
    now, text = page.evaluate(BOX), s.text()
    cells = re.findall(r"<td>(.*?)</td>", text)[-9:]
    said = page.evaluate("document.body.innerText.includes('Pasted as a table') && document.body.innerText.includes('pastes it as plain text')")
    expect(now and now["type"] == "table" and now["manual"] and text.count("<tr>") == start.count("<tr>") + 3 and cells == ["Name", "Age", "Town", "Ada", "36", "London", "Alan", "41", ""] and said,
           f"lines parted by tabs pasted are a table by hand, a cell a part, and the message names the plain paste: {now}, {cells}, said {said}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(200)
    expect(s.text() == start, "one Ctrl+Z takes the pasted table back")
    code = "def area(r):\n    if r < 0:\n\treturn 0\n    return 3.14 * r * r\n"
    page.evaluate(PASTE, code)
    page.wait_for_timeout(400)
    now, text = page.evaluate(BOX), s.text()
    expect(now and now["type"] == "pre" and now["manual"] and "<code data-trim>def area(r):\n    if r &lt; 0:\n\treturn 0\n    return 3.14 * r * r\n</code>" in text,
           f"lines with indentation pasted are a code block by hand, the indentation kept: {now}, {text[-300:]!r}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(200)
    expect(s.text() == start, "one Ctrl+Z takes the pasted code back")
    for what, lines in (("tabs", rows), ("indentation", code)):
        page.evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'V', code: 'KeyV', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }))")
        page.evaluate(PASTE, lines)
        page.wait_for_timeout(500)
        now, text = page.evaluate(BOX), s.text()
        expect(now and now["type"] == "div" and text.count("<table") == start.count("<table") and text.count("<pre") == start.count("<pre") and text.count("<p>") == start.count("<p>") + len(lines.strip().splitlines()),
               f"Ctrl+Shift+V pastes lines with {what} as plain paragraphs: {now}, {text[-300:]!r}")
        page.keyboard.press("Control+z")
        page.wait_for_timeout(200)
    page.evaluate(PASTE, "One line\twith a tab in the second only\nno tab here")
    page.wait_for_timeout(400)
    expect(s.text().count("<table") == start.count("<table") and s.text().count("<pre") == start.count("<pre"), "a tab in some lines only, and no indentation, stays paragraphs")
    s.set_text(GESTURES)
    before = s.text().count("<img")
    page.evaluate("""(bytes) => { const d = new DataTransfer(); for (const n of ['a', 'b', 'c']) d.items.add(new File([new Uint8Array(bytes)], n + '.png', { type: 'image/png' }));
      const on = document.querySelector('.reveal .present'), r = on.getBoundingClientRect();
      on.dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 })); }""", list(fixture.png(200, 120, (30, 90, 200))))
    page.wait_for_timeout(2500)
    lefts = re.findall(r'el-picture"[^>]*left:([\d.]+)px[^>]*>\s*<img src="[^"]*[abc][^"]*\.png"', s.text())
    expect(s.text().count("<img") == before + 3 and len(set(lefts)) == 3, f"three pictures dropped together all come in, beside each other: {s.text().count('<img') - before}, {lefts}")
    s.set_text(FLOWING)
    page.evaluate(RUN, "ins-contents")
    page.wait_for_timeout(400)
    now = page.evaluate(BOX)
    expect(now and now["box"][2] > 150, f"a contents list without sections says so while editing: {now}")
    page.keyboard.press("Escape")


def main():
    s = fixture.session(slides={"examples/inserts-slide": BASE.replace("{id}", "inserts-slide")},
                        talks={"inserts": {"title": "Inserts", "outline": [{"slide": "examples/inserts-slide"}]}},
                        viewport=(1600, 900), timeout=8000, url="/editor/?talk=inserts", ready=".reveal .present h2", settle=600)
    page, work = s.page, s.work
    path = os.path.join(work, "slides", "examples", "inserts-slide", "slide.html")
    start = s.text()
    png = list(fixture.png(40, 24, (30, 90, 200)))

    def run(tool, wait=400):
        page.evaluate(RUN, tool)
        page.wait_for_timeout(wait)

    def typed(words):
        page.keyboard.type(words)
        page.wait_for_timeout(150)

    def saved():
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)
        page.keyboard.press("Control+s")
        page.wait_for_timeout(700)
        return fixture.read(path)

    def valid(name):
        findings = validate.Findings(work)
        validate.check_slide(findings, path, set(validate.RULES["builtin"]["layouts"]), {}, [])
        bad = [f"{f['line']}: {f['text']}" for f in findings.items if f["level"] == "error"]
        expect(not bad, f"{name}: the saved slide is valid at format 2.0: {bad}")

    def case(name, insert, kind, inner, also=None):
        s.set_text(start)
        insert()
        text = saved()
        # The things the insert added: every wrapper but the title's, at the slide's top level.
        made = [m for m in re.findall(r'<div class="el el-([a-z]+)"[^>]*>\s*(<[a-z0-9-]+[^>]*>)?', text) if "<h2>Inserts" not in m[1]]
        tops = [line.strip() for line in text.splitlines() if line.startswith("  <") and "Inserts" not in line]
        expect(any(t == kind and (re.match(inner, el or "") if inner else True) for t, el in made),
               f"{name}: saved as <div class=\"el el-{kind}\"> holding {inner or 'what it holds'}: {text!r}")
        expect(all(line.startswith(('<div class="el ', "<aside", "</")) for line in tops), f"{name}: nothing bare at the slide's top: {tops}")
        expect(not re.search(r"video-box|audio-box|el-header|el-footer", text), f"{name}: no reader's drawing classes in the file: {text!r}")
        if also:
            also(text)
        valid(name)
        fixture.shot(page, "insert-" + name)

    def text_box():
        run("ins-text")
        typed("One line")

    def title():
        text_box()
        page.keyboard.press("Escape")
        page.wait_for_timeout(150)
        page.evaluate("() => { const c = SlideTools.ctx(); SlideTools.get('text-style').options(c).find((e) => e.id === 'style-title').run(); }")
        page.wait_for_timeout(300)

    def bullets():
        text_box()
        page.keyboard.press("Escape")
        page.wait_for_timeout(150)
        run("bullets")

    def picture():
        page.evaluate(FILE, ["dot.png", "image/png", png])
        page.wait_for_timeout(300)

    def video():
        page.evaluate(FILE, ["clip.mp4", "video/mp4", [0] * 64])
        page.wait_for_timeout(300)

    def audio():
        page.evaluate(FILE, ["sound.mp3", "audio/mpeg", [0] * 64])
        page.wait_for_timeout(300)

    def table():
        # (Insert → Table, past its grid: the table it makes, through the same insert)
        page.evaluate("() => { const h = SlideEditor.host; const made = h.insert(h.parse(SlideDraw.table(2, 2)).firstElementChild); if (made) h.select(made); }")
        page.wait_for_timeout(400)

    def chart():
        run("ins-chart", 500)
        page.locator("dialog.core-ask button", has_text="Insert chart").first.click()
        page.wait_for_timeout(600)

    def shape(kind):
        def draw():
            page.evaluate("(k) => SlideDraw.place(SlideEditor.host, k, { x: 200, y: 200, w: 240, h: 140 })", kind)
            page.wait_for_timeout(400)
        return draw

    def group():
        text_box()
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        text_box()
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)
        page.evaluate(SELECT_TWO)
        page.wait_for_timeout(150)
        page.evaluate("() => SlideEditor.host.group()")
        page.wait_for_timeout(400)

    def one_group(text):
        expect(text.count('class="el el-group"') == 1 and text.count('class="el el-text"') >= 3, f"group: one el-group holding two text things: {text!r}")

    case("text", text_box, "text", r"<p>")
    case("title", title, "text", r"<h1>")
    case("list", bullets, "text", r"<ul>")
    case("quote", lambda: run("ins-quote"), "text", r"<blockquote>")
    case("equation", lambda: run("ins-maths", 900), "text", r"<p>")  # (an equation is text: Insert → Equation, 2026-12-03)
    case("picture", picture, "picture", r"<img ")
    case("video", video, "video", r"<video ")
    case("audio", audio, "audio", r"<audio ")
    case("table", table, "table", r"<table")
    case("chart", chart, "chart", r'<figure class="chart"')
    case("code", lambda: run("ins-code"), "code", r"<pre>")
    for kind in ("rect", "rounded", "ellipse", "triangle", "star", "arrow", "callout", "plus"):
        case("shape-" + kind, shape(kind), "shape", r'<svg class="shape" data-shape="%s"' % kind)
    for kind in ("line", "arrow-line", "elbow"):
        case("line-" + kind, shape(kind), "line", r'<svg class="shape" data-shape="%s"' % kind)
    case("contents", lambda: run("ins-contents"), "contents", None, also=lambda text: expect(re.search(r'<div class="el el-contents" data-contents', text), f"contents: data-contents on its wrapper: {text!r}"))
    case("group", group, "group", None, also=one_group)
    places(s)
    gestures(s)
    edited(s)
    several(s)
    quoted(s)
    one_line(s)
    keys(s, start, case, typed)
    expect(not s.errors, f"no script errors: {s.errors[:3]}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
