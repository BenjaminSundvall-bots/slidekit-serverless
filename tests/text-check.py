"""How text looks, whole or in part, as in PowerPoint and Google Slides (editor/text.js, Benjamin 2026-12-03),
with real keys and clicks on a copy of the fixture:

- the slide list's pictures draw text in the slide's colours (not the link colour);
- the row and the floating toolbar light Bold at the cursor and show the size in points;
- colour (the picker's palette), size (the size box) and Strikethrough (Ctrl+Shift+X) on words selected while
  typing, written as <span style> and <s> around those words only;
- a highlight on a text selected, one step that Ctrl+Z takes back;
- All caps on a word selected while typing (a span, the letters as typed) and on a whole heading, and off again;
- a link is one colour with one underline whatever is inside it, and its card's Remove keeps the words;
- a colour of one's own is kept in the presentation's file ("colours") and offered again after a reload;
- typing in a table's cell, Bold and Italic are lit by the words at the cursor; Format's Text, Paragraph and Colour and
  font are the cell's; Clear formatting with no words chosen makes all of the cell's words plain.

    uv run --quiet --with playwright==1.64.1 python -B tests/text-check.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


BODY = ('<section>\n  <div class="el el-text"><h2>New slide</h2></div>\n  <div class="el el-text"><p>Alpha beta gamma delta</p></div>\n'
        '  <div class="el el-text"><p><a href="https://example.com">Linked <b>bold</b> <i>italic</i> <u>under</u> <b><i><u>all</u></i></b></a></p></div>\n</section>\n')


def main():
    s = fixture.session(prefs={"editor.autosave": False}, setup=lambda work: deck.save("check", {**deck.load("check"), "theme": {"name": "generic"}}),
                        viewport=(1400, 900), timeout=8000, url="/editor/?talk=check&slide=examples/plain/slide.html", ready="html.deck-ready.editing", settle=600)
    page, text, line = s.page, s.text, s.line
    s.set_text(BODY, wait=1200, escape=False)

    # ---- the slide list's picture: plain text in the slide's colour
    colours = page.evaluate("""() => {
      const slide = getComputedStyle(document.querySelector('.reveal .slides section.present p')).color;
      const thumb = document.querySelector('.ws-row.current .ws-thumb p');
      return [slide, thumb ? getComputedStyle(thumb).color : null];
    }""")
    expect(colours[0] == colours[1], f"the slide list draws a paragraph {colours[1]}, the slide {colours[0]}")

    # ---- typing: "beta" selected, Bold lit, then colour, size and strikethrough on it alone
    para = page.locator("section.present p").first
    para.click()
    page.wait_for_timeout(150)
    para.click()
    page.wait_for_timeout(200)
    page.evaluate("""() => { const t = document.querySelector('section.present p').firstChild; const r = document.createRange();
      r.setStart(t, 6); r.setEnd(t, 10); getSelection().removeAllRanges(); getSelection().addRange(r); }""")
    page.wait_for_timeout(200)
    expect(page.evaluate("(document.querySelector('.tb-context .tx-size-input') || {}).value") == "24", "the size box does not show the text's 24 pt")
    page.keyboard.press("Control+b")
    page.wait_for_timeout(250)
    expect(page.evaluate("!!document.querySelector('.tb-context [data-tool=bold].on') && !!document.querySelector('.edit-float [data-tool=bold].on')"),
           "Bold is not lit in the row and the floating toolbar for bold words")
    page.click('.tb-context [data-tool="colour"]')
    page.locator('.cp-picker [aria-label="#4a86e8"]').click()
    page.wait_for_timeout(250)
    page.fill(".tb-context .tx-size-input", "40")
    page.press(".tb-context .tx-size-input", "Enter")
    page.wait_for_timeout(250)
    expect(page.evaluate("document.querySelector('.tb-context .tx-size-input').value") == "40", "the size box does not show 40 after 40 was typed")
    page.keyboard.press("Control+Shift+X")
    page.wait_for_timeout(250)
    # the picker marks the words' colour now (and only it); the theme's shades are offered as a grid under its colours
    page.click('.tb-context [data-tool="colour"]')
    page.wait_for_timeout(200)
    marked = page.evaluate("[...document.querySelectorAll('.cp-picker .on')].map((b) => b.getAttribute('aria-label') || b.textContent)")
    expect(marked == ["#4a86e8"], f"the picker marks {marked} for words coloured #4a86e8")
    expect(page.locator(".cp-picker .cp-grid .cp-swatch").count() == 80, "the picker has no grid of ten columns and eight rows")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    # the whole paragraph (its own colour and the theme's): mixed, nothing marked; no highlight marks "No highlight"
    page.click('.tb-context [data-tool="colour"]')
    page.wait_for_timeout(200)
    marked = page.evaluate("[...document.querySelectorAll('.cp-picker .on')].map((b) => b.getAttribute('aria-label') || b.textContent)")
    expect(marked == [], f"the picker marks {marked} for a text of two colours")
    page.keyboard.press("Escape")
    page.click('.tb-context [data-tool="text-highlight"]')
    page.wait_for_timeout(200)
    marked = page.evaluate("[...document.querySelectorAll('.cp-picker .on')].map((b) => b.getAttribute('aria-label') || b.textContent)")
    expect(marked == ["No highlight"], f"the highlight picker marks {marked} for a text without one")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    expect(line("Alpha") == '  <div class="el el-text"><p>Alpha <b><span style="color:#4a86e8; font-size:53.3px"><s>beta</s></span></b> gamma delta</p></div>',
           f"colour, size and strikethrough on one word wrote {line('Alpha')!r}")

    # ---- the whole text selected: a highlight, one step
    before = text()
    page.click('.tb-context [data-tool="text-highlight"]')
    page.locator('.cp-picker [aria-label="#ffff00"]').click()
    page.wait_for_timeout(300)
    expect('<mark style="background-color:#ffff00">Alpha </mark>' in line("Alpha"), f"a highlight on the text wrote {line('Alpha')!r}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)
    expect(text() == before, "Ctrl+Z did not take the highlight back in one step")

    # ---- All caps (Format → Text): on a word selected while typing, its letters as typed; on a whole heading, and back
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    para.click()
    page.wait_for_timeout(150)
    para.click()
    page.wait_for_timeout(200)
    page.evaluate("""() => { const p = document.querySelector('section.present p'); const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      let t = null; while (w.nextNode()) if (w.currentNode.data.includes('gamma')) { t = w.currentNode; break; }
      const at = t.data.indexOf('gamma'), r = document.createRange(); r.setStart(t, at); r.setEnd(t, at + 5); getSelection().removeAllRanges(); getSelection().addRange(r); }""")
    page.wait_for_timeout(150)
    run_caps = "() => window.SlideTools.get('caps').run(window.SlideTools.ctx())"
    page.evaluate(run_caps)
    page.wait_for_timeout(200)
    lit = page.evaluate("window.SlideText.state().caps")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    drawn = page.evaluate("[...document.querySelectorAll('section.present p span')].map((e) => [e.textContent, getComputedStyle(e).textTransform])")
    expect(lit and '<span style="text-transform:uppercase">gamma</span> delta' in line("Alpha") and ["gamma", "uppercase"] in drawn,
           f"All caps on a word wrote {line('Alpha')!r}, drawn {drawn}, lit {lit}")
    before = text()
    page.locator(".reveal .present h2").first.click()
    page.wait_for_timeout(200)
    page.evaluate(run_caps)
    page.wait_for_timeout(300)
    expect('<h2 style="text-transform:uppercase">New slide</h2>' in text(), f"All caps on a heading wrote {line('<h2')!r}")
    page.evaluate(run_caps)
    page.wait_for_timeout(300)
    expect(text() == before, f"All caps again did not take it off the heading: {line('<h2')!r}")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)

    # ---- a link: one colour, one underline; its card's Remove keeps the words
    page.keyboard.press("Escape")
    look = page.evaluate("""() => [...document.querySelectorAll('section.present a, section.present a *')].filter((e) => e.closest('.slide-body, section.present > p, section.present'))
      .slice(0, 7).map((e) => [getComputedStyle(e).color, getComputedStyle(e).textDecorationLine])""")
    expect(len({c for c, _ in look}) == 1 and look[0][1] == "underline" and all(d == "none" for _, d in look[1:]),
           f"a link with styles inside is drawn {look}")
    page.locator("section.present a").first.hover()
    page.wait_for_timeout(800)
    buttons = page.evaluate("[...document.querySelectorAll('.tx-link-card button')].map((b) => b.textContent)")
    expect(buttons == ["Open link", "Edit", "Remove"], f"a link's card offers {buttons}")
    if buttons:
        page.click(".tx-link-card button:text('Remove')")
        page.wait_for_timeout(300)
    expect("<a " not in text() and "Linked <b>bold</b>" in text(), f"Remove did not keep the words without the link: {line('Linked')!r}")

    # ---- a colour of one's own, kept with the presentation
    page.locator(".reveal .present h2").first.click()
    page.wait_for_timeout(200)
    page.click('.tb-context [data-tool="colour"]')
    page.wait_for_timeout(200)
    marked = page.evaluate("[...document.querySelectorAll('.cp-picker .on')].map((b) => b.getAttribute('aria-label') || b.textContent)")
    expect(marked == ["Default"], f"the picker marks {marked} for a heading in the theme's colour")
    page.click('.cp-picker [aria-label="Add a colour of your own"]')
    page.fill(".cp-picker .cp-hex", "#123abc")
    page.click(".cp-picker .cp-ok")
    page.wait_for_timeout(800)
    expect(deck.load("check").get("colours") == ["#123abc"], f"the presentation keeps {deck.load('check').get('colours')}")
    page.keyboard.press("Control+s")
    page.wait_for_timeout(800)
    page.reload()
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_timeout(600)
    page.locator(".reveal .present h2").first.click()
    page.wait_for_timeout(200)
    page.click('.tb-context [data-tool="colour"]')
    page.wait_for_timeout(300)
    expect(page.locator('.cp-picker .cp-customs [aria-label="#123abc"]').count() == 1, "one's own colour is not offered again after a reload")
    marked = page.evaluate("[...document.querySelectorAll('.cp-picker .on')].map((b) => b.getAttribute('aria-label') || b.textContent)")
    expect(marked == ["#123abc"], f"the picker marks {marked} for a heading in one's own #123abc")
    page.keyboard.press("Escape")

    # ---- typing in a table's cell: Bold and Italic lit at the cursor, in the row and the floating toolbar, as in a text
    s.set_text('<section>\n  <div class="el el-text"><h2>Cells</h2></div>\n  <div class="el el-table">\n  <table class="deck-table">\n    <thead><tr><th>Head</th></tr></thead>\n'
               '    <tbody><tr><td>plain <b><i>strong</i></b></td></tr></tbody>\n  </table>\n  </div>\n</section>\n', wait=800)
    cell = page.locator("section.present td").first
    cell.click()
    page.wait_for_timeout(200)
    cell.click()
    page.wait_for_timeout(200)
    caret = """(word) => { const td = document.querySelector('section.present td'), w = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) { const k = w.currentNode.data.indexOf(word); if (k >= 0) { getSelection().collapse(w.currentNode, k + 2); return; } } }"""
    lit_now = "['bold', 'italic'].map((t) => !!document.querySelector(`.tb-context [data-tool=${t}].on`) && !!document.querySelector(`.edit-float [data-tool=${t}].on`))"
    page.evaluate(caret, "strong")
    page.wait_for_timeout(250)
    on_strong = page.evaluate(lit_now)
    page.evaluate(caret, "plain")
    page.wait_for_timeout(250)
    on_plain = page.evaluate(lit_now)
    expect(s.state()["typing"] and on_strong == [True, True] and on_plain == [False, False],
           f"Bold and Italic at the cursor in a cell: lit {on_strong} in bold italic words, {on_plain} in plain ones (typing {s.state()['typing']})")
    # Format → Text, Paragraph and Colour and font are a cell's while typing in it (greyed before: a table is not text).
    fmt = next(m for m in page.evaluate("SlideMenubar.items()") if m["name"] == "Format")["items"]
    parts = {i["label"]: i["enabled"] for i in fmt if i.get("label") in ("Text", "Paragraph", "Colour and font")}
    expect(parts == {"Text": True, "Paragraph": True, "Colour and font": True}, f"Format's parts while typing in a cell: {parts}")
    # Clear formatting with no words chosen: the cell's words plain, the table's look kept.
    page.locator('.tb-context [data-tool="clear"], .tb-context [data-holds~="clear"]').first.click()
    if page.locator('.tb-menu [data-item="clear"]').count():
        page.locator('.tb-menu [data-item="clear"]').click()
    page.wait_for_timeout(250)
    page.keyboard.press("Escape")
    page.wait_for_timeout(250)
    expect("<td>plain strong</td>" in s.text() and 'class="deck-table"' in s.text(), f"Clear formatting in a cell: {[x.strip() for x in s.text().splitlines() if 'strong' in x]}")
    page.keyboard.press("Escape")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
