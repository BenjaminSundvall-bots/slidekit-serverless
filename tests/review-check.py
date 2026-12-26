"""The text items of 0.2's editor review, with real clicks and keys on a copy of the fixture:

- 1: a click just after a heading's last letter (on the frame's edge) puts the cursor there and changes nothing in
  the file; typing then adds to the heading;
- a click without a drag never changes the file, on the edge or on a handle (also not with the next step);
- 2: Tab and Shift+Tab move between a table's cells while typing, and Tab in the last cell adds a row typed in.

    uv run --quiet --with playwright==1.64.1 python -B tests/review-check.py
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)

# What Word, Google Docs and a web page put on the clipboard (shortened, as they write it).
WORD = ('<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style>p.MsoNormal{font-family:Calibri}</style></head><body>'
        '<p class=MsoNormal><span style="font-family:Calibri;color:#1F3864">Intro with <b>bold</b> and <i>italic</i></span><o:p></o:p></p>'
        '<p class=MsoListParagraphCxSpFirst style="mso-list:l0 level1 lfo1"><span style="font-family:Symbol"><span style="mso-list:Ignore">·<span>&nbsp;&nbsp;</span></span></span>One</p>'
        '<p class=MsoListParagraphCxSpLast style="mso-list:l0 level2 lfo1"><span style="mso-list:Ignore">o<span>&nbsp;&nbsp;</span></span>Two</p>'
        '</body></html>')
DOCS = ('<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1234"><span style="font-size:11pt;font-weight:700;color:#000000">Bold</span>'
        '<span style="font-size:11pt;font-weight:400"> and </span><span style="font-size:11pt;font-style:italic;font-weight:400">italic</span> '
        '<a href="https://example.com" style="text-decoration:none"><span style="text-decoration:underline;color:#1155cc">link</span></a></b>')
TABLE_HTML = '<table style="border:1px solid"><tr><th>A</th><th>B</th></tr><tr><td><strong>1</strong></td><td style="color:red">2</td></tr></table>'

TABLE = ('<section>\n  <div class="el el-text"><h2>Table</h2></div>\n  <div class="el el-table"><table class="deck-table"><thead><tr><th>A</th><th>B</th></tr></thead>'
         '<tbody><tr><td>a</td><td>b</td></tr></tbody></table></div>\n</section>\n')


def setup(work):
    fixture.start(work)  # (the theme below changed after the commit, as before)
    deck.save("check", {**deck.load("check"), "theme": {"name": "generic"}})


def main():
    s = fixture.session(prefs={"editor.autosave": False}, setup=setup, commit=False, viewport=(1400, 900), timeout=8000,
                        url="/editor/?talk=check&slide=examples/two-col/slide.html", ready="html.deck-ready.editing", settle=800)
    page, base = s.page, s.base + "/"
    text = lambda: page.evaluate("SlideEditor.internal.text()")  # noqa: E731

    # ---- 1: a click just after the heading's last letter
    before = text()
    heading = page.locator("section.present h2").first
    heading.click()
    page.wait_for_timeout(300)
    end = page.evaluate("""() => { const h = document.querySelector('section.present h2'); const r = document.createRange();
              r.selectNodeContents(h); const b = [...r.getClientRects()].pop(); const box = h.getBoundingClientRect();
              return { x: b.right + 2, y: b.top + b.height / 2, right: box.right }; }""")
    under = page.evaluate("([x, y]) => { const e = document.elementFromPoint(x, y); return e && e.className; }", [end["x"], end["y"]])
    expect(under == "edit-edge", f"the click after the heading's end is not on the frame's edge ({under}): the check no longer tries item 1")
    page.mouse.click(end["x"], end["y"])
    page.wait_for_timeout(400)
    expect(text() == before, "a click after the heading's last letter changed the file:\n" + text())
    expect(page.evaluate("!!document.querySelector('section.present h2[contenteditable], section.present h2 [contenteditable]') || document.activeElement.closest('section.present h2') !== null"),
           "a click after the heading's last letter does not start typing")
    page.keyboard.type("AAA")
    page.wait_for_timeout(200)
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    line = next((x for x in text().splitlines() if "<h2" in x), "")
    expect("AAA" in line and len(line.replace("AAA", "")) > len("<h2></h2>") + 4, "typing after the click did not add to the heading: " + line)

    # ---- a click on a handle without a drag: nothing written (the press lifts it out of the layout for a drag that never comes)
    before = text()
    for handle in ["e", "se", "n"]:
        spot = page.evaluate("(h) => { const e = document.querySelector(`.edit-box:not(.also) .edit-handle[data-h='${h}']`); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }", handle)
        if not spot:
            expect(False, f"no {handle} handle on the selected heading")
            continue
        page.mouse.click(spot[0], spot[1])
        page.wait_for_timeout(250)
        expect(text() == before, f"a click on the {handle} handle changed the file:\n" + text())
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    expect(text() == before, "Esc after clicks on the handles changed the file:\n" + text())
    # (what a press writes shows with the next step: typing in the heading must not bring a position along)
    for handle in ["e", "se"]:
        heading.click()
        page.wait_for_timeout(200)
        spot = page.evaluate("(h) => { const e = document.querySelector(`.edit-box:not(.also) .edit-handle[data-h='${h}']`); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }", handle)
        page.mouse.click(spot[0], spot[1])
        page.wait_for_timeout(200)
        heading.click()
        page.wait_for_timeout(300)
        page.keyboard.press("End")
        page.keyboard.type("Z")
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
    line = next((x for x in text().splitlines() if "<h2" in x), "")
    expect("ZZ" in line and "position" not in line, "a click on a handle, then typing, wrote a position: " + line)

    # ---- 2: Tab in a table cell goes to the next cell, and Tab in the last cell adds a row
    page.evaluate("(t) => SlideEditor.internal.setText(t, true)", TABLE)
    page.wait_for_timeout(900)
    cell = page.locator("section.present td").first
    cell.click()
    page.wait_for_timeout(250)
    cell.click()
    page.wait_for_timeout(300)
    page.keyboard.press("Control+a")
    page.keyboard.type("one")
    page.keyboard.press("Tab")
    page.keyboard.type("two")
    page.keyboard.press("Tab")
    page.keyboard.type("three")
    page.keyboard.press("Shift+Tab")
    page.keyboard.type("TWO")
    page.keyboard.press("Tab")
    page.keyboard.press("Tab")
    page.keyboard.type("four")
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    got = text()
    expect("<td>one</td>" in got and "<td>TWO</td>" in got and "<td>three</td>" in got, "Tab did not move between the cells:\n" + got)
    expect(got.count("<tr>") == 3 and "<td>four</td>" in got, "Tab in the last cell did not add a row typed in:\n" + got)

    # ---- 3: Ctrl+M, then typing: the new slide's title, nothing hidden; letters in the slide list do nothing
    page = s.new_page(viewport=(1400, 900), timeout=8000)
    page.goto(f"{base}editor/?talk=check&slide=examples/plain/slide.html")
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_timeout(800)
    count = page.evaluate("SlideOutline.slides().length")
    drawn = page.evaluate("SlideOutline.drawn()")
    page.locator(".ws-row.current").click()  # (the keyboard in the slide list, as after a click there)
    page.wait_for_timeout(200)
    page.keyboard.press("Control+m")
    page.wait_for_function("(n) => SlideOutline.drawn() > n", arg=drawn)
    page.wait_for_timeout(500)
    # (a new slide's placeholders are written as the editor writes them: ending typing there changes nothing)
    unchanged = page.evaluate("(() => { const t0 = SlideEditor.internal.text(); SlideEditor.host.endText(); const ok = t0 === SlideEditor.internal.text(); SlideEditor.typeTitle(); return ok; })()")
    expect(unchanged, "leaving a new slide's title untouched changed its file (the placeholders are written differently)")
    page.keyboard.type("Hello there")
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)
    heading = page.evaluate("(document.querySelector('section.present h1, section.present h2') || {}).textContent")
    expect(heading == "Hello there", f"after Ctrl+M typing did not go into the new slide's title (it says {heading!r})")
    hidden = page.evaluate("SlideOutline.slides().filter((s) => s.hidden).length")
    expect(page.evaluate("SlideOutline.slides().length") == count + 1 and hidden == 0, f"after Ctrl+M and typing: {hidden} hidden slides")
    page.locator(".ws-row.current").click()
    page.wait_for_timeout(200)
    before = page.evaluate("JSON.stringify(SlideOutline.slides())")
    page.keyboard.type("hxq")
    page.wait_for_timeout(500)
    expect(page.evaluate("JSON.stringify(SlideOutline.slides())") == before, "letters typed in the slide list changed the presentation")

    # ---- 6: Ctrl+Enter while typing: on to the next text box (never presents); from the last one, a new slide
    pages = len(page.context.pages)
    page.locator("section.present h2").first.click()
    page.wait_for_timeout(200)
    page.locator("section.present h2").first.click()
    page.wait_for_timeout(300)
    page.keyboard.press("Control+Enter")
    page.wait_for_timeout(400)
    page.keyboard.type("First point")
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    got = text()
    expect(len(page.context.pages) == pages and "presenting" not in page.url, "Ctrl+Enter while typing opened the presentation")
    body = got.partition('data-area="2"')[2]
    expect("First point" in body and "Hello there" in got and "Hello there" not in body, "Ctrl+Enter in the title did not go on with a text in the empty area under it:\n" + got)
    count = page.evaluate("SlideOutline.slides().length")
    drawn = page.evaluate("SlideOutline.drawn()")
    page.locator("section.present .el-text", has_text="First point").first.click()
    page.wait_for_timeout(200)
    page.locator("section.present .el-text", has_text="First point").first.click()
    page.wait_for_timeout(300)
    page.keyboard.press("Control+Enter")
    page.wait_for_timeout(600)
    if page.evaluate("SlideEditor.state().asking"):  # (saving by itself is off here: "Save the changes?" first)
        page.keyboard.press("Enter")
    page.wait_for_function("(n) => SlideOutline.drawn() > n", arg=drawn)
    page.wait_for_timeout(500)
    page.keyboard.type("Next title")
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    heading = page.evaluate("(document.querySelector('section.present h2') || {}).textContent")
    expect(page.evaluate("SlideOutline.slides().length") == count + 1 and heading == "Next title",
           f"Ctrl+Enter in the last text did not make a new slide typed in ({heading!r})")
    expect(len(page.context.pages) == pages, "Ctrl+Enter while typing opened a window")

    # ---- 12: a double click on a word (not yet typed in) selects that word
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    spot = page.evaluate("""() => { const h = document.querySelector('section.present h2'), t = h.firstChild, r = document.createRange();
              r.setStart(t, 6); r.setEnd(t, 9); const b = r.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }""")
    page.mouse.dblclick(spot[0], spot[1])
    page.wait_for_timeout(300)
    chosen = page.evaluate("String(getSelection())")
    expect(chosen == "title", f"a double click on a word selected {chosen!r}")
    page.keyboard.type("heading")
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    heading = page.evaluate("(document.querySelector('section.present h2') || {}).textContent")
    expect(heading == "Next heading", f"typing over a double-clicked word gave {heading!r}")

    # ---- 22: a list selected shows Bullets pressed (not "Back to text"); 21: list levels by buttons and Alt+Shift+→ ←
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    # (a new slide holds its title only: the list is made here, by Ctrl+Enter from the title and Bullets)
    page.locator("section.present h2").first.click()
    page.wait_for_timeout(200)
    page.locator("section.present h2").first.click()
    page.wait_for_timeout(300)
    page.keyboard.press("Control+Enter")
    page.wait_for_timeout(400)
    page.keyboard.type("A point")
    page.click('.tb-context [data-tool="bullets"]')
    page.wait_for_selector("section.present ul li")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    page.locator("section.present ul").first.click()
    page.wait_for_timeout(300)
    bullets = page.evaluate("(() => { const b = document.querySelector('.tb-context [data-tool=bullets]'); return b && [b.getAttribute('aria-label'), b.getAttribute('aria-pressed'), b.classList.contains('on')]; })()")
    expect(bullets == ["Bullets", "true", True], f"with a list selected the bullets button is {bullets}")
    li = lambda: next((x for x in text().splitlines() if "<li" in x), "")  # noqa: E731
    page.keyboard.press("Alt+Shift+ArrowRight")
    page.wait_for_timeout(300)
    expect("level-2" in li(), "Alt+Shift+→ on a selected list did not take its points a level in: " + li())
    page.click('.tb-context [data-tool="level-out"]')
    page.wait_for_timeout(300)
    expect("level-" not in li(), "Decrease list level did not take the points back out: " + li())
    page.locator("section.present li").first.click()
    page.wait_for_timeout(300)
    page.keyboard.press("Alt+Shift+ArrowRight")
    page.keyboard.press("Alt+Shift+ArrowRight")
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    expect("level-3" in li(), "Alt+Shift+→ twice while typing did not take the point two levels in: " + li())

    # ---- 10: typing on a selected shape puts the words in it (Enter opens them); Esc keeps what was typed
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.evaluate("SlideDraw.place(SlideEditor.host, 'rect', { x: 760, y: 420, w: 260, h: 140 })")
    page.wait_for_timeout(400)
    page.keyboard.press("Escape")
    box = page.locator("section.present svg.shape").first.bounding_box()
    page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.wait_for_timeout(300)
    page.keyboard.type("Hi there")
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    expect('data-text="Hi there"' in text(), "typing on a selected shape did not put the words in it:\n" + next((x for x in text().splitlines() if "<svg" in x), ""))
    page.keyboard.press("Enter")
    page.wait_for_timeout(300)
    # (on the shape itself, as PowerPoint: the field lies over the shape, the drawn words hidden meanwhile)
    on = page.evaluate("""() => { const a = document.activeElement, s = document.querySelector('section.present svg.shape');
              if (!a || !a.classList.contains('tb-shape-words')) return null; const f = a.parentElement.getBoundingClientRect(), b = s.getBoundingClientRect();
              const label = s.querySelector('text.label');
              return { text: a.innerText, over: Math.abs(f.x - b.x) < 2 && Math.abs(f.y - b.y) < 2 && Math.abs(f.width - b.width) < 2, hidden: !!label && getComputedStyle(label).visibility === 'hidden' }; }""")
    expect(on and on["text"] == "Hi there" and on["over"] and on["hidden"], f"Enter on a selected shape did not open its words on the shape itself: {on}")
    page.keyboard.press("End")
    page.keyboard.press("Enter")
    page.keyboard.type("again")
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    expect('data-text="Hi there|again"' in text() and page.locator(".tb-shape-words").count() == 0,
           "Enter while typing on a shape did not start a second line, or Esc left the field:\n" + next((x for x in text().splitlines() if "<svg" in x), ""))
    page.wait_for_timeout(200)

    # ---- 7: pasted from Word, Google Docs or a page: bold, italic, links, lists (with levels) and tables kept, styles left
    paste = lambda html, plain: page.evaluate("""([html, plain]) => { const d = new DataTransfer(); d.setData('text/html', html); d.setData('text/plain', plain);
              (document.activeElement || document.body).dispatchEvent(SlideCore.pasteEvent(d)); }""", [html, plain])  # noqa: E731
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    paste(WORD, "Intro\nOne\nTwo")
    page.wait_for_timeout(500)
    got = text()
    expect('<p>Intro with <b>bold</b> and <i>italic</i></p>' in got, "a Word paragraph lost its bold or italic:\n" + got)
    expect(re.search(r'<ul>\s*<li>One</li>\s*<li class="level-2">Two</li>\s*</ul>', got) and "mso" not in got and "·" not in got and "font-family" not in got and "1F3864" not in got,
           "a Word list did not come in as a list with its levels:\n" + got)
    paste(TABLE_HTML, "A\tB\n1\t2")
    page.wait_for_timeout(500)
    got = text()
    expect(re.search(r"<table class=\"deck-table\">\s*<thead>\s*<tr>\s*<th>A</th>\s*<th>B</th>", got) and re.search(r"<td><b>1</b></td>\s*<td>2</td>", got),
           "a pasted table did not come in as a table:\n" + got)
    # while typing in a paragraph: Google Docs' spans become b, i and a link, in the text
    page.locator("section.present p").first.click()
    page.wait_for_timeout(200)
    page.locator("section.present p").first.click()
    page.wait_for_timeout(200)
    page.keyboard.press("End")
    paste(DOCS, "Bold and italic link")
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    line = next((x for x in text().splitlines() if "Intro with" in x), "")
    expect('italic</i><b>Bold</b> and <i>italic</i> <a href="https://example.com">link</a></p>' in line and "docs-internal" not in line and "style" not in line,
           "Docs' formatting pasted while typing came in as " + line)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
