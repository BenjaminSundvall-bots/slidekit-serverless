"""Typing in text boxes and lists as PowerPoint and Google Slides do (2026-12-02, Benjamin's report),
with real keys and clicks on a copy of the fixture:

- Enter makes a new paragraph in the same text box (a box placed by hand becomes
  <div class="el el-text"> holding its paragraphs, one per line in the file), or a new bullet in the
  same list; Shift+Enter a line break in the same paragraph;
- Backspace at the start of a paragraph or bullet joins it to the one before, Delete at the end joins
  the next one; an indented bullet steps out first;
- Tab and Shift+Tab indent and outdent a bullet;
- selected text shows on every background (the LiU title and section slides, dark, white, yellow, grey, table cells, the notes): contrast numbers;
- a text box emptied by typing keeps a line's height and at least 120 px (or its own width), Auto and Manual, with the greyed
  placeholder, and can be clicked and typed in again;
- a placeholder's look (grey, italic) goes at the first key typed, and when text is pasted over it; a new bullet is empty and plain;
- the arrows, Home and End move across a box's bullets and paragraphs;
- pasting several lines makes as many paragraphs or bullets in the same box, list or table's cell;
- text is one thing (step 4c): a heading, paragraphs and lists in one text thing or a cell typed in as one,
  Bullets and Numbering per paragraph, Text style on a point, a lone display line still text,
  pasted paragraphs and lists one text thing;
- Ctrl+Z while typing undoes the last burst of typing, Ctrl+Y redoes it, and typing goes on;
- a text box fits its text as it is typed (its outline follows); resized in height by hand it is Fixed
  (data-fit="fixed", a mark when its text runs over); Shrink makes its text smaller to fit; Fit text
  gives it back to its text.

    uv run --quiet --with playwright==1.64.1 python -B tests/typing-check.py
"""
import base64
import re
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def main():
    s = fixture.session(prefs={"editor.autosave": False}, viewport=(1400, 900), permissions=["clipboard-read", "clipboard-write"], timeout=8000,
                        url="/editor/?talk=check&slide=examples/plain/slide.html", ready="html.deck-ready.editing", settle=600)
    page, state, text = s.page, s.state, s.text
    key = lambda k: s.key(k, 120)  # noqa: E731
    typed = lambda words: (page.keyboard.type(words), page.wait_for_timeout(80))  # noqa: E731

    def type_in(selector):
        """A click chooses the box, a second click types in it; in a table the second chooses the cell and a third types."""
        loc = page.locator(selector).first
        loc.click()
        page.wait_for_timeout(120)
        if not state()["typing"]:
            loc.click()
            page.wait_for_timeout(120)
        if not state()["typing"]:
            page.wait_for_timeout(500)  # (a click of its own, not the end of a double click)
            loc.click()
            page.wait_for_timeout(120)

    def set_slide(body):
        s.set_text("<section>\n" + body + "\n</section>\n")

    # ---- a text box of one's own: Enter makes a second paragraph in the same box
    set_slide('<div class="el el-text"><h2>Typing</h2></div>')
    (page.click('.edit-context [data-tool="insert"]') if page.locator('.edit-context [data-tool="insert"]').count() else page.keyboard.press("Alt+N"))
    page.click('.tb-menu [data-item="text"]')
    typed("One")
    key("Enter")
    typed("Two")
    key("Escape")
    box = re.search(r'(?s)<div class="el el-text"[^>]*>\n\s+<p>One</p>\n\s+<p>Two</p>\n\s+</div>', text())
    expect(bool(box), f"Enter in a text box did not make a second paragraph in the same box, one per line:\n{text()}")
    r1 = page.locator("section.present .el-text p").nth(0).bounding_box()
    r2 = page.locator("section.present .el-text p").nth(1).bounding_box() if page.locator("section.present .el-text p").count() > 1 else None
    expect(r2 and abs(r1["x"] - r2["x"]) < 2 and 0 < r2["y"] - r1["y"] < 120, f"the second paragraph does not stand under the first in the box: {r1} {r2}")
    expect(state()["selected"] == "div", f"after typing, the box is not what is chosen: {state()['selected']}")
    # One click on a paragraph chooses the box (moved as one), the second types in that paragraph.
    page.mouse.click(5, 300)
    type_in("section.present .el-text p >> text=Two")
    expect(state()["typing"] and state()["selected"] == "div", f"two clicks on a box's paragraph did not type in it: {state()}")
    # Shift+Enter: a line break in the same paragraph.
    key("End")
    key("Shift+Enter")
    typed("Three")
    key("Escape")
    expect("<p>Two<br>Three</p>" in text(), f"Shift+Enter did not make a line break in the paragraph: {text()}")
    # Backspace at the start of a paragraph joins it to the one before.
    # (The arrows go across the box's paragraphs: Ctrl+Home to the box's start, ↓ to the next paragraph, Home to its start.)
    type_in("section.present .el-text p >> text=Two")
    key("Control+Home")
    key("ArrowDown")
    key("Home")
    key("Backspace")
    typed("+")
    key("Escape")
    expect("<p>One+Two<br>Three</p>" in text() and text().count("<p>") == 1, f"Backspace at the start did not join the paragraph to the one before, cursor at the join: {text()}")
    # Delete at the end joins the next one.
    type_in("section.present .el-text p")
    key("Control+Home")
    key("End")  # the end of the first line: 'One+Two'
    key("Enter")
    typed("Mid")
    key("Escape")
    type_in("section.present .el-text p >> text=One+Two")
    key("Control+Home")
    key("End")
    key("Delete")
    key("Escape")
    expect("<p>One+TwoMid<br>Three</p>" in text(), f"Delete at the end did not join the next paragraph: {text()}")

    # ---- a list: Enter a new bullet in the same list; the placeholder's look goes at once
    set_slide('<div class="el el-text"><h2>List</h2></div>\n<div class="el el-text">\n<ul>\n<li>Alpha</li>\n<li>Beta</li>\n</ul>\n</div>')
    type_in("section.present li >> text=Beta")
    key("End")
    key("Enter")
    # The new bullet is empty and plain, the cursor in it (no grey placeholder words to type over).
    fresh = page.evaluate("(() => { const s = getSelection(), n = s.anchorNode, li = n && (n.nodeType === 3 ? n.parentElement : n).closest('li'); return li && [li.textContent, getComputedStyle(li).fontStyle, li.hasAttribute('data-placeholder')]; })()")
    expect(fresh == ["", "normal", False], f"Enter at the end of a bullet did not give an empty plain bullet with the cursor in it: {fresh}")
    typed("G")
    typed("amma")
    # Tab indents, Shift+Tab outdents.
    key("Tab")
    expect('<li class="level-2">Gamma</li>' in text() or state()["typing"] and page.evaluate("document.querySelector('section.present .edit-typing').classList.contains('level-2')"),
           f"Tab did not indent the bullet: {text()}")
    key("Escape")
    expect('<li class="level-2">Gamma</li>' in text(), f"Tab did not indent the bullet: {text()}")
    type_in("section.present li >> text=Gamma")
    key("Shift+Tab")
    key("Escape")
    expect("<li>Gamma</li>" in text(), f"Shift+Tab did not outdent the bullet: {text()}")
    # Backspace at the start of an indented bullet steps it out; at the start of a bullet it joins.
    type_in("section.present li >> text=Gamma")
    key("Tab")
    key("Home")
    key("Backspace")
    key("Escape")
    expect("<li>Gamma</li>" in text(), f"Backspace at the start of an indented bullet did not step it out: {text()}")
    type_in("section.present li >> text=Beta")
    key("Home")
    key("Backspace")
    key("Escape")
    expect("<li>AlphaBeta</li>" in text() and text().count("<li") == 2 and text().count("<ul>") == 1, f"Backspace at the start of a bullet did not join it to the one before: {text()}")

    # ---- several lines pasted: as many bullets in the same list
    type_in("section.present li >> text=Gamma")
    key("End")
    page.evaluate("navigator.clipboard.writeText('Delta\\nEpsilon\\nZeta')")
    key("Control+v")
    key("Escape")
    expect(re.search(r"<li>GammaDelta</li>\n\s+<li>Epsilon</li>\n\s+<li>Zeta</li>", text()) and text().count("<ul>") == 1, f"pasted lines did not become bullets in the same list: {text()}")
    # In a text box: as many paragraphs in the same box.
    set_slide('<div class="el el-text" style="position:absolute; left:100px; top:300px; width:400px"><p>Start</p></div>')
    type_in("section.present p >> text=Start")
    key("End")
    page.evaluate("navigator.clipboard.writeText('North\\nSouth')")
    key("Control+v")
    key("Escape")
    expect(re.search(r'<div class="el el-text" style="position:absolute; left:100px; top:300px; width:400px">\n\s+<p>StartNorth</p>\n\s+<p>South</p>', text()),
           f"pasted lines did not become paragraphs in the same text box, keeping its place: {text()}")
    # In a table's cell (typed in as a text box): as many paragraphs in the same cell, plain and with formatting.
    set_slide('<div class="el el-table">\n<table class="deck-table">\n<thead><tr><th>Head</th></tr></thead>\n<tbody><tr><td>Cell</td></tr></tbody>\n</table>\n</div>')
    type_in("section.present td >> text=Cell")
    key("End")
    page.evaluate("navigator.clipboard.writeText('North\\nSouth')")
    key("Control+v")
    key("Escape")
    cell_lines = lambda: [x.strip() for x in text().splitlines() if "<t" in x or "<p" in x]  # noqa: E731
    expect(re.search(r"<td>\s*<p>CellNorth</p>\s*<p>South</p>\s*</td>", text()), f"plain lines pasted in a cell did not become its paragraphs: {cell_lines()}")
    type_in("section.present td >> text=South")
    key("Control+End")  # (the cell's end)
    page.evaluate("""() => { const d = new DataTransfer(); d.setData('text/html', '<p><b>East</b></p><p>West</p>'); d.setData('text/plain', 'East\\nWest');
        document.activeElement.dispatchEvent(SlideCore.pasteEvent(d)); }""")
    page.wait_for_timeout(120)
    key("Escape")
    expect(re.search(r"<td>\s*<p>CellNorth</p>\s*<p>South<b>East</b></p>\s*<p>West</p>\s*</td>", text()), f"formatted lines pasted in a cell did not become its paragraphs: {cell_lines()}")
    # A cell's three stored forms (words, <p>s, a list) and an old one of <br>s: each typed in as one, left as it was
    # it is no step and the slide is not drawn anew; Backspace at a cell's start and Delete at its end join no cells;
    # Enter in a cell's list a new point; the last paragraph's Backspace back into words.
    forms = ('<div class="el el-table">\n<table class="deck-table">\n<tbody><tr><td>w1</td><td>x<br>y</td></tr>\n'
             '<tr><td><p>p1</p><p>p2</p></td><td><ul><li>l1</li><li>l2</li></ul></td></tr></tbody>\n</table>\n</div>')
    set_slide(forms)
    page.mouse.click(5, 300)
    for words in ("w1", "x", "p2", "l2"):
        mark = f"(() => {{ const c = [...document.querySelectorAll('section.present td')].find((t) => t.textContent.includes('{words}')); c.stillHere = true; return true; }})()"
        page.evaluate(mark)
        before, steps0 = text(), page.evaluate("SlideEditor.host.steps().length")
        type_in(f"section.present td >> text={words}")
        typing = state()["typing"]
        key("Escape")
        kept = page.evaluate(f"!![...document.querySelectorAll('section.present td')].find((t) => t.textContent.includes('{words}') && t.stillHere)")
        expect(typing and text() == before and page.evaluate("SlideEditor.host.steps().length") == steps0 and kept,
               f"a cell holding {words!r} typed in and left: typing {typing}, file kept {text() == before}, no step {page.evaluate('SlideEditor.host.steps().length') == steps0}, not drawn anew {kept}")
        page.mouse.click(5, 300)
    before = text()
    type_in("section.present td >> text=w1")
    key("Control+Home")
    key("Backspace")
    key("Control+End")
    key("Delete")
    key("Escape")
    expect(text() == before, f"Backspace at a cell's start or Delete at its end changed the table: {cell_lines()}")
    type_in("section.present li >> text=l2")
    key("Control+End")
    key("Enter")
    typed("l3")
    key("Alt+Shift+ArrowRight")  # (a point's level in a cell: Tab is the next cell's)
    key("Escape")
    expect(re.search(r'<td>\s*<ul>\s*<li>l1</li>\s*<li>l2</li>\s*<li class="level-2">l3</li>\s*</ul>\s*</td>', text()), f"Enter and Alt+Shift+→ in a cell's list did not make a new point a level in: {cell_lines()}")
    type_in("section.present td >> text=w1")
    key("End")
    key("Enter")
    typed("w2")
    key("Backspace")
    key("Backspace")
    key("Backspace")
    key("Escape")
    expect("<td>w1</td>" in text(), f"a second paragraph typed and taken back did not leave the cell's words as they were: {cell_lines()}")

    # ---- Ctrl+Z while typing undoes the last burst, Ctrl+Y redoes it, typing goes on
    set_slide('<div class="el el-text" style="position:absolute; left:100px; top:300px; width:400px"><p>abc</p></div>')
    type_in("section.present p >> text=abc")
    key("End")
    typed("def")
    key("Control+z")
    expect(state()["typing"] and page.evaluate("document.querySelector('section.present .edit-typing').textContent") == "abc" and ">abc</p>" in text(),
           f"Ctrl+Z while typing did not take back the burst and go on typing: typing {state()['typing']}, {text()}")
    key("Control+y")
    expect(state()["typing"] and ">abcdef</p>" in text(), f"Ctrl+Y while typing did not bring the burst back: {text()}")
    typed("g")
    key("Escape")
    expect(">abcdefg</p>" in text(), f"typing after Ctrl+Y did not go on at the end: {text()}")

    # ---- the arrows move the cursor between bullets and stay in the list; Shift+arrows choose across bullets
    set_slide('<div class="el el-text"><h2>Arrows</h2></div>\n<div class="el el-text" style="position:absolute; left:100px; top:250px; width:500px">\n<ul>\n<li>First line</li>\n<li>Second line</li>\n<li>Third line</li>\n</ul>\n</div>')
    where = lambda: page.evaluate("(() => { const s = getSelection(), n = s.focusNode; const li = n && (n.nodeType === 3 ? n.parentElement : n).closest('li'); return li ? li.textContent : null; })()")  # noqa: E731
    type_in("section.present li >> text=First line")
    key("End")
    key("ArrowDown")
    down = where()
    key("ArrowDown")
    key("ArrowDown")  # on the last line already: stays
    last = where()
    key("Control+Home")
    key("ArrowUp")  # on the first line already: stays
    first = where()
    key("Shift+ArrowDown")
    key("Shift+End")
    chosen = page.evaluate("getSelection().toString()")
    key("Control+End")
    end = where()
    expect(down == "Second line" and last == "Third line" and first == "First line" and end == "Third line" and state()["typing"],
           f"the arrows did not move between bullets, staying in the list: ↓ {down}, ↓↓↓ {last}, Ctrl+Home ↑ {first}, Ctrl+End {end}, typing {state()['typing']}")
    expect("First line" in chosen and "Second line" in chosen, f"Shift+↓ and Shift+End did not choose across bullets: {chosen!r}")
    expect("left:100px; top:250px" in text(), f"the arrows while typing nudged the list: {text()}")
    key("Escape")
    key("ArrowDown")
    expect("left:100px; top:251px" in text(), f"with the list chosen, not typed in, ↓ did not nudge it: {text()}")
    # A letter typed with the list chosen replaces all its text, as in PowerPoint: one bullet, holding what is typed.
    typed("Zed")
    key("Escape")
    expect(re.search(r"<ul[^>]*>\n\s+<li>Zed</li>\n\s+</ul>", text()), f"typing with the list chosen did not replace its text with one bullet: {text()}")

    # ---- selected text, on every background: the usual blue at 30% behind words that keep their colour (docs/DESIGN-LANGUAGE.md,
    # Selected text; chrome.css --ui-selection), never the accent
    table = '<div class="el el-table"><table class="deck-table"><thead><tr><th>Head</th></tr></thead><tbody><tr><td%s>Cell</td></tr></tbody></table></div>'
    BLUE = "(() => { const p = document.createElement('i'); p.style.cssText = 'background: var(--ui-selection)'; document.body.append(p); const c = getComputedStyle(p).backgroundColor; p.remove(); return c; })()"
    blue = page.evaluate(BLUE)
    expect(re.sub(r"\s", "", blue) in ("rgba(59,130,246,0.3)", "color(srgb0.2313730.5098040.964706/0.3)") or "0.3" in blue, f"--ui-selection is #3b82f6 at 30%: {blue}")
    # (the words in their own colour: Firefox reports it; Chromium reports black for a ::selection that sets no colour, and
    # paints the words in their own, seen in a screenshot of white words in a dark cell, 2026-12-23)
    own = lambda got: got[0] == got[2] or (fixture.chromium(page.context) and got[0] == "rgb(0, 0, 0)")  # noqa: E731
    painted = {}
    for name, attrs, body, where in (
            ("the LiU title slide", ' class="title"', '<div class="el el-text"><h1>Words</h1></div>', "h1"),
            ("the LiU section slide", ' class="section"', '<div class="el el-text"><h2>Words</h2></div>', "h2"),
            ("a dark slide", ' class="bg-dark"', '<div class="el el-text"><p>Words</p></div>', ".el-text p"),
            ("a white slide", "", '<div class="el el-text"><p>Words</p></div>', ".el-text p"),
            ("a yellow slide", ' data-background-color="#ffd400"', '<div class="el el-text"><p>Words</p></div>', ".el-text p"),
            ("a table's cell", "", table % "", "td"),
            ("a dark cell on a white slide", "", table % ' style="background:#0a2a5e; color:#ffffff"', "td")):
        s.set_text(f"<section{attrs}>\n{body}\n</section>\n")
        page.wait_for_timeout(300)
        type_in("section.present " + where)
        key("Control+a")
        got = page.evaluate("""(where) => { const one = document.querySelector('section.present ' + where), s = getComputedStyle(one, '::selection');
          return [s.color, s.backgroundColor, getComputedStyle(one).color]; }""", where)
        painted[name] = got[1] == blue and own(got)
        expect(state()["typing"] and painted[name], f"selected text on {name}: {got[:2]}: the blue {blue} behind words in their own colour {got[2]} (typing {state()['typing']})")
        if name in ("the LiU title slide", "a white slide"):
            fixture.shot(page, "selected-" + name.split()[-2])
        if name == "a dark cell on a white slide":
            # (what Chromium reports is not what it paints: the selected white words read from the screen, the brightest
            # pixel in the cell light, as black words on it under the blue would not leave one)
            png = base64.b64encode(page.locator("section.present " + where).screenshot()).decode()
            light = page.evaluate("""(png) => new Promise((done) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height;
              const g = c.getContext('2d'); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let most = 0;
              for (let k = 0; k < d.length; k += 4) most = Math.max(most, Math.min(d[k], d[k + 1], d[k + 2])); done(most); }; i.src = 'data:image/png;base64,' + png; })""", png)
            expect(light >= 200, f"selected white words in a dark cell are painted white (the brightest pixel's least channel {light}, at least 200)")
        key("Escape")
        key("Escape")
    print("  selected text, the blue behind words in their colour:", painted)
    if page.locator(".edit-notes .notes-area").count():
        got = page.evaluate("(() => { const n = document.querySelector('.edit-notes .notes-area'), s = getComputedStyle(n, '::selection'); return [s.color, s.backgroundColor, getComputedStyle(n).color]; })()")
        expect(got[1] == blue and own(got), f"selected text in the notes: {got}, the blue {blue}")
    else:
        expect(False, "no notes field to look at")

    # ---- a text box emptied by typing keeps a line's height and a width, and can be clicked and typed in again
    size = "(() => { const r = document.querySelector('section.present #left').getBoundingClientRect(), k = Reveal.getScale(); return [r.width / k, r.height / k]; })()"
    for name, style, inside in (("Auto", "", "<p>abc</p>"), ("Auto, a heading", "", "<h2>abc</h2>"), ("Manual", ' style="position:absolute; left:100px; top:300px"', "<p>abc</p>"),
                                ("Manual, 200 px wide", ' style="position:absolute; left:100px; top:300px; width:200px"', '<p style="font-size:40px">abc</p>')):
        set_slide('<div class="el el-text"><h2>Left empty</h2></div>\n<div class="el el-text" id="left"' + style + ">" + inside + "</div>")
        line = page.evaluate(size)[1]
        type_in("section.present #left :is(p, h2)")
        key("End")
        for _ in range(3):
            key("Backspace")
        typing = page.evaluate(size)
        words = page.evaluate("getComputedStyle(document.querySelector('section.present #left .edit-empty'), '::before').content")
        still = state()["typing"] and "edit-empty" not in text()
        page.mouse.click(1000, 780)
        page.wait_for_timeout(250)
        after = page.evaluate(size)
        held = page.evaluate("[...document.querySelectorAll('section.present #left [data-placeholder]')].map((e) => e.textContent)")
        type_in("section.present #left")
        typed("again")
        key("Escape")
        wide = 200 if "width" in style else 120
        expect(still and typing[1] >= line - 1 and after[1] >= line - 1 and typing[0] >= wide - 1 and after[0] >= wide - 1 and "Click to add" in words and len(held) == 1 and held[0].startswith("Click to add")
               and ">again</" in text() and "data-placeholder" not in text() and ("font-size:40px" in text()) == ("font-size" in inside),
               f"{name}: a text box emptied shrank, or could not be typed in again: a line {line}, while typing {typing} {words}, after {after} {held}, {text()}")

    # Benjamin's case (2026-12-22): a new box in Auto under a list, the title still a placeholder; italic words typed, then all erased, the cursor still in it.
    for way in ("Backspace", "select all, Delete", "cut", "undo"):
        set_slide('<div class="el el-text"><h2 data-placeholder>Click to add title</h2></div>\n<div class="el el-text"><ul><li>asdf</li></ul></div>')
        page.click('.edit-context [data-tool="insert"]')
        page.click('.tb-menu [data-item="text"]')
        if page.locator('text="Auto"').count():
            page.locator('text="Auto"').last.click()
        page.wait_for_timeout(200)
        if not state()["typing"]:
            type_in("section.present [data-placeholder] >> nth=-1")
        key("Control+i")
        typed("Hello")
        if way == "Backspace":
            for _ in range(7):
                key("Backspace")
        elif way == "undo":
            key("Control+z")
            key("Control+z")
        else:
            key("Control+a")
            key("Delete" if way == "select all, Delete" else "Control+x")
        box = page.evaluate("(() => { const e = [...document.querySelectorAll('section.present .el-text')].pop(), r = e.getBoundingClientRect(), k = Reveal.getScale(), o = document.querySelector('.edit-box').getBoundingClientRect(); return [r.width / k, r.height / k, o.width / k, e.outerHTML, !e.style.position]; })()")
        expect(box[0] >= 119 and box[1] >= 25 and box[2] >= 119 and (box[4] or way == "undo") and "Hello" not in box[3], f"a new text box in Auto, italic words typed and erased ({way}), shrank: {box}")
        key("Escape")
        key("Escape")
    # The rule itself, with no typing and without the script's own mark: every empty form, Auto and Manual, wherever it stands.
    for style in ("", ' style="position:absolute; left:100px; top:300px"'):
        for inside in ("", "<br>", "<p></p>", "<p><br></p>", "<p><b></b></p>", "<p><i><br></i></p>", '<p><span style="color:red"></span></p>', "<h2></h2>", "<ul><li></li></ul>"):
            set_slide('<div class="el el-text"><h2>Rule</h2></div>\n<div class="el el-text" id="left"' + style + ">" + inside + "</div>")
            got = page.evaluate("(() => { for (const e of document.querySelectorAll('.edit-empty')) e.classList.remove('edit-empty'); const r = document.querySelector('section.present #left').getBoundingClientRect(), k = Reveal.getScale(); return [r.width / k, r.height / k]; })()")
            expect(got[0] >= 119 and got[1] >= 25, f"an empty text box {inside!r}{style} has no size without the script's mark: {got}")

    # ---- a placeholder ("Click to add text") loses its grey and italic at the first key
    set_slide('<div class="el el-text"><h2>Placeholder</h2></div>')
    (page.click('.edit-context [data-tool="insert"]') if page.locator('.edit-context [data-tool="insert"]').count() else page.keyboard.press("Alt+N"))
    page.click('.tb-menu [data-item="text"]')
    before = page.evaluate("getComputedStyle(document.querySelector('section.present .edit-typing > p, section.present p.edit-typing')).fontStyle")
    typed("W")
    after = page.evaluate("(() => { const e = document.querySelector('section.present .edit-typing > p, section.present p.edit-typing'); return [e.textContent, getComputedStyle(e).fontStyle]; })()")
    expect(before == "italic" and after == ["W", "normal"], f"the placeholder's look did not go at the first key: {before} → {after}")
    key("Escape")
    # Pasted over, the same: the pasted words plain, the mark gone from the file.
    set_slide('<div class="el el-text"><h2>Placeholder</h2></div>')
    (page.click('.edit-context [data-tool="insert"]') if page.locator('.edit-context [data-tool="insert"]').count() else page.keyboard.press("Alt+N"))
    page.click('.tb-menu [data-item="text"]')
    page.evaluate("navigator.clipboard.writeText('Pasted words')")
    key("Control+v")
    after = page.evaluate("(() => { const e = document.querySelector('section.present .edit-typing > p, section.present p.edit-typing'); return [e.textContent, getComputedStyle(e).fontStyle, e.hasAttribute('data-placeholder')]; })()")
    key("Escape")
    expect(after == ["Pasted words", "normal", False] and "<p>Pasted words</p>" in text() and "data-placeholder" not in text(),
           f"text pasted over a placeholder kept its grey and italic: {after} {text()}")

    # ---- a text box fits its text as it is typed; resized in height by hand it is Fixed; Shrink makes its text smaller
    set_slide('<div class="el el-text" id="fitme" style="position:absolute; left:100px; top:200px; width:300px"><p>Short</p></div>')
    frame = lambda: page.locator(".edit-box:not(.also)").bounding_box()  # noqa: E731
    type_in("section.present #fitme")
    key("End")
    tall0 = frame()["height"]
    typed(" and then a good deal more text, so that it needs several lines in the box")
    tall1 = frame()["height"]
    expect(tall1 > tall0 * 1.8 and abs(frame()["height"] - page.locator("section.present #fitme").bounding_box()["height"]) < 6,
           f"the box's outline did not follow its text while typing: {tall0} → {tall1}")
    key("Escape")
    line = lambda: next((l for l in text().splitlines() if 'id="fitme"' in l), "")  # noqa: E731
    expect("data-fit" not in line() and "height" not in line(), f"a box fitting its text has a size mode or a height in the file: {line()!r}")
    handle = page.locator('.edit-box:not(.also) .edit-handle[data-h="s"]').bounding_box()
    hx, hy = handle["x"] + handle["width"] / 2, handle["y"] + handle["height"] / 2
    page.mouse.move(hx, hy)
    page.mouse.down()
    page.mouse.move(hx, hy - 40, steps=5)
    page.mouse.up()
    page.wait_for_timeout(200)
    expect('data-fit="fixed"' in line() and re.search(r"height:\d+px", line()), f"resizing the box's height by hand did not make it Fixed with that height: {line()!r}")
    expect(page.locator(".edit-box.overflow").count() == 1, "a Fixed box whose text runs over shows no mark")
    fit_button = page.locator('.tb-context [data-tool="box-fit"]')
    said = fit_button.inner_text().strip() if fit_button.count() else page.locator('.tb-context [data-holds~="box-fit"]').count()
    expect(said == "Fixed", f"the row's Box size does not say Fixed: {said!r}")
    fit_button.click()
    page.click('.tb-menu [data-item="fit-shrink"]')
    page.wait_for_timeout(250)
    shrunk = page.evaluate("(() => { const e = document.querySelector('section.present #fitme'); return [e.scrollHeight <= e.clientHeight + 1, e.firstElementChild.style.fontSize]; })()")  # (its one paragraph made smaller)
    expect('data-fit="shrink"' in line() and shrunk[0] and shrunk[1], f"Shrink did not make the text smaller to fit the box: {line()!r}, {shrunk}")
    page.locator('.tb-context [data-tool="box-fit"]').click()
    page.click('.tb-menu [data-item="fit-text"]')
    page.wait_for_timeout(250)
    expect("data-fit" not in line() and "height" not in line(), f"Fit text did not give the box back to its text: {line()!r}")

    # ---- a title alone in its layout's place (an area with a box): Box size offers As set and Shrink; Shrink makes it
    # fit the place (data-fit="shrink" on the heading, its size not written), As set gives it its size back
    words = "A title far too long for its place, " * 6
    s.set_text(f'<section data-layout="plain 0000">\n  <div data-area="1" style="left:80px; top:40px; width:1120px; height:100px">\n    <div class="el el-text" id="longtitle"><h2>{words.strip()}</h2></div>\n  </div>\n</section>\n')
    page.wait_for_timeout(300)
    page.locator("section.present #longtitle").click()
    page.wait_for_timeout(200)
    line = lambda: next((l for l in text().splitlines() if 'id="longtitle"' in l), "")  # noqa: E731
    # (the wrapper measured, its heading's size read: the heading is what Shrink makes smaller)
    measure = "(() => { const e = document.querySelector('section.present #longtitle'); return [e.scrollHeight <= e.clientHeight + 1, parseFloat(getComputedStyle(e.firstElementChild).fontSize)]; })()"
    before = page.evaluate(measure)
    fit_button = page.locator('.tb-context [data-tool="box-fit"]')
    said = fit_button.inner_text().strip() if fit_button.count() else ""
    expect(not before[0] and said == "As set", f"a title too long for its place: Box size says {said!r}, fits already {before}")
    if fit_button.count():
        fit_button.click()
        items = page.locator(".tb-menu [data-item]").evaluate_all("(els) => els.map((e) => e.dataset.item)")
        page.click('.tb-menu [data-item="fit-shrink"]')
        page.wait_for_timeout(300)
        after = page.evaluate(measure)
        expect(items == ["fit-text", "fit-shrink"] and 'data-fit="shrink"' in line() and "font-size" not in line() and after[0] and after[1] < before[1],
               f"Shrink on a title: offered {items}, the file {line()!r}, drawn {before} → {after}")
        page.locator('.tb-context [data-tool="box-fit"]').click()
        page.click('.tb-menu [data-item="fit-text"]')
        page.wait_for_timeout(300)
        back = page.evaluate(measure)
        expect("data-fit" not in line() and back[1] == before[1], f"As set did not give the title its size back: {line()!r}, {back} against {before}")
    key("Escape")

    # ---- a heading: Enter is a new line in it, not a new box
    set_slide('<div class="el el-text"><h2>Title</h2></div>')
    type_in("section.present h2")
    key("End")
    key("Enter")
    typed("more")
    key("Escape")
    expect("<h2>Title<br>more</h2>" in text(), f"Enter in a heading did not make a new line in it: {text()}")

    # ---- a blank line between a text box's paragraphs stays; one at the end goes (PowerPoint; the tool sweep)
    set_slide('<div class="el el-text"><h2>Blank</h2></div>')
    (page.click('.edit-context [data-tool="insert"]') if page.locator('.edit-context [data-tool="insert"]').count() else page.keyboard.press("Alt+N"))
    page.click('.tb-menu [data-item="text"]')
    typed("Up")
    key("Enter")
    key("Enter")
    typed("Down")
    key("Enter")
    key("Escape")
    expect(re.search(r"<p>Up</p>\n\s+<p><br></p>\n\s+<p>Down</p>\n\s+</div>", text()), f"a blank line between paragraphs was not kept (or one at the end was): {text()}")

    # ---- text is one thing (step 4c): a heading, paragraphs and a list in one text thing, typed in as one
    run = lambda tool: page.evaluate(f"() => {{ const c = SlideTools.ctx(); SlideTools.get('{tool}').run(c); }}")  # noqa: E731
    lit = lambda tool: page.evaluate(f"(() => {{ const s = SlideTools.state('{tool}', SlideTools.ctx()); return s ? [!!s.on, s.enabled !== false] : null; }})()")  # noqa: E731
    mixed = '<div class="el el-text">\n<h3>Head</h3>\n<p>Para one</p>\n<ul>\n<li>Point a</li>\n<li>Point b</li>\n</ul>\n<p>After</p>\n</div>'
    set_slide(mixed)
    type_in("section.present .el-text li >> text=Point b")
    whole = page.evaluate("(() => { const e = document.querySelector('section.present .edit-typing'); return e ? e.className : null; })()")
    key("End")
    key("ArrowDown")
    key("End")
    typed("!")
    on_point = None
    key("Escape")
    expect(whole and "el-text" in whole and "<p>After!</p>" in text() and "<li>Point b</li>" in text() and "<h3>Head</h3>" in text(),
           f"a text thing of a heading, paragraphs and a list was not typed in as one (typing in {whole!r}), the arrows across it: {text()}")
    # Enter at a point's end: a new point; at a heading's end: a Normal paragraph (Word, Google Docs).
    type_in("section.present .el-text li >> text=Point a")
    key("End")
    key("Enter")
    typed("Point c")
    on_point = lit("bullets")
    key("Control+Home")
    key("End")
    key("Enter")
    typed("Under")
    key("Escape")
    expect(re.search(r"<h3>Head</h3>\n\s+<p>Under</p>\n\s+<p>Para one</p>\n\s+<ul>\n\s+<li>Point a</li>\n\s+<li>Point c</li>\n\s+<li>Point b</li>", text()) and on_point == [True, True],
           f"Enter in a point or at a heading's end (Bullets lit in a point: {on_point}): {text()}")
    # Bullets per paragraph: the paragraph at the cursor joins the list after it; again, it is a paragraph again.
    type_in("section.present .el-text p >> text=Para one")
    before = lit("bullets")
    run("bullets")
    page.wait_for_timeout(150)
    typed("+")
    page.wait_for_timeout(150)
    joined = text()
    run("bullets")
    page.wait_for_timeout(150)
    key("Escape")
    expect(before == [False, True] and re.search(r"<p>Under</p>\n\s+<ul>\n\s+<li>Para[^<]*</li>\n\s+<li>Point a</li>", joined) and joined.count("<ul") == 1
           and re.search(r"<p>Under</p>\n\s+<p>Para[^<]*</p>\n\s+<ul>", text()),
           f"Bullets on a paragraph among others (lit {before}) did not make it a point of the list after it, and back:\n{joined}\n{text()}")
    # Numbering on one point of a bulleted list: the list splits round it; Backspace at the first point's start takes its bullet away.
    type_in("section.present .el-text li >> text=Point c")
    run("numbered")
    page.wait_for_timeout(150)
    key("Escape")
    expect(re.search(r"<ul>\n\s+<li>Point a</li>\n\s+</ul>\n\s+<ol>\n\s+<li>Point c</li>\n\s+</ol>\n\s+<ul>\n\s+<li>Point b</li>", text()),
           f"Numbering on one point did not split the list round it: {text()}")
    type_in("section.present .el-text li >> text=Point a")
    key("Home")
    key("Backspace")
    key("Escape")
    expect(re.search(r"<p>Para[^<]*</p>\n\s+<p>Point a</p>\n\s+<ol>", text()), f"Backspace at a list's first point did not make it a paragraph: {text()}")
    # Text style on a point: it leaves its list as that paragraph.
    type_in("section.present .el-text li >> text=Point b")
    page.evaluate("() => { const c = SlideTools.ctx(); SlideTools.get('text-style').options(c).find((e) => e.id === 'style-heading').run(); }")
    page.wait_for_timeout(200)
    key("Escape")
    key("Escape")
    expect(re.search(r"</ol>\n\s+<h2>Point b</h2>\n\s+<p>After!</p>", text()) and "<ul>" not in text().split("</ol>")[1],
           f"Heading on a point did not take it out of its list as a heading: {text()}")
    # A text thing left holding one display formula line stays text: there is no equation thing (Benjamin (RELAY), 2026-12-10).
    set_slide('<div class="el el-text">\n<p>\\[ x^2 \\]</p>\n<p>Gone</p>\n</div>')
    type_in("section.present .el-text p >> text=Gone")
    key("End")
    key("Shift+Home")
    key("Backspace")
    key("Escape")
    expect('<div class="el el-text">' in text() and "el-equation" not in text() and "Gone" not in text(), f"a text thing left with one display formula is not text still: {text()}")
    # A table's cell on the same code: its paragraph and its list typed in as one, Numbering on the paragraph at the cursor.
    set_slide('<div class="el el-table">\n<table>\n<tr>\n<td>\n<p>Cell one</p>\n<ul>\n<li>Cell two</li>\n</ul>\n</td>\n<td>b</td>\n</tr>\n</table>\n</div>')
    type_in("section.present td li >> text=Cell two")
    in_cell = page.evaluate("(() => { const e = document.querySelector('section.present .edit-typing'); return e ? e.localName : null; })()")
    key("Control+Home")
    run("numbered")
    page.wait_for_timeout(150)
    key("Escape")
    key("Escape")
    expect(in_cell == "td" and re.search(r"<td>\n\s+<ol>\n\s+<li>Cell one</li>\n\s+</ol>\n\s+<ul>\n\s+<li>Cell two</li>", text()),
           f"a cell of a paragraph and a list was not typed in as one (typing in {in_cell!r}), or Numbering did not take its first paragraph: {text()}")
    # Pasted text is one text thing: paragraphs and a list from a page in one wrapper (the heading's is the other one).
    set_slide('<div class="el el-text"><h2>Paste</h2></div>')
    page.mouse.click(5, 300)
    page.evaluate("""() => { const dt = new DataTransfer(); dt.setData('text/html', '<p>First</p><ul><li>Second</li><li>Third</li></ul><p>Fourth</p>');
      dt.setData('text/plain', 'First\\nSecond\\nThird\\nFourth'); document.dispatchEvent(SlideCore.pasteEvent(dt)); }""")
    page.wait_for_timeout(300)
    expect(text().count('class="el el-text"') == 2 and re.search(r"<p>First</p>\n\s+<ul>\n\s+<li>Second</li>\n\s+<li>Third</li>\n\s+</ul>\n\s+<p>Fourth</p>", text()),
           f"pasted paragraphs and a list did not come in as one text thing: {text()}")

    # ---- Tab with something chosen chooses the next thing on the slide, Shift+Tab the one before
    set_slide('<div class="el el-text"><h2>One</h2></div>\n  <div class="el el-text"><p>Two</p></div>\n  <div class="el el-text"><p>Three</p></div>')
    page.locator("section.present h2").click()
    page.wait_for_timeout(120)
    seen = []
    for k in ("Tab", "Tab", "Tab", "Shift+Tab"):
        key(k)
        shown = page.evaluate("(() => { const b = document.querySelector('.edit-box:not(.also)'); const r = b && b.getBoundingClientRect(); const e = r && document.elementsFromPoint(r.x + r.width / 2, r.y + r.height / 2).find((x) => x.closest('section.present') && /^(h2|p)$/.test(x.localName)); return e ? e.textContent : null; })()")
        seen.append(shown)
    expect(seen == ["Two", "Three", "One", "Three"] and not state()["typing"], f"Tab and Shift+Tab with something chosen chose {seen} (want Two, Three, One, Three)")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
