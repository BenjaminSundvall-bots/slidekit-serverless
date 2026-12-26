#!/usr/bin/env python3
"""The one colour picker (core/colour.js) for everything that takes a colour, with real clicks and keys:
Default, No fill, the THEME row as classes or role names (its pen), CUSTOM with ⊕ (a square, a hue slider,
a hex field, OK adding the colour to Custom and applying it), the ten-column grid, the check mark on what is
drawn, the arrows between swatches, Esc one layer at a time, each pick one Ctrl+Z; text colour, highlight,
a shape's fill and outline, a text box's fill, a table's cells and borders, the slide's background, the
theme panel's swatches; no system colour dialog anywhere. On a throw-away copy of the library.

usage: colour-check.py [--shots DIR]
"""
import re
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


SLIDE = """<section id="many-colours">
  <div class="el el-text"><h2>Colours everywhere</h2></div>
  <div class="el el-text" data-fit="fixed" style="position:absolute; left:80px; top:200px; width:400px; height:120px"><p>Some plain words</p></div>
  <div class="el el-shape" style="position:absolute; left:620px; top:180px; width:300px; height:200px"><svg class="shape" data-shape="rect"></svg></div>
  <div class="el el-table" style="position:absolute; left:80px; top:440px; width:600px">
    <table class="deck-table">
      <thead><tr><th>Name</th><th>Note</th></tr></thead>
      <tbody><tr><td>one</td><td>two</td></tr></tbody>
    </table>
  </div>
</section>
"""

MARKED = "[...document.querySelectorAll('.cp-picker .on')].map((b) => b.getAttribute('aria-label') || b.textContent)"


def main():
    s = fixture.session(slides={"examples/many-colours": SLIDE}, talks={"colours": {"title": "Colours", "theme": {"name": "generic"}, "outline": [{"slide": "examples/many-colours"}]}},
                        viewport=(1700, 950), timeout=8000, url="/editor/?talk=colours", ready=".reveal .present h2", settle=600)
    page, text, line, pick, tool, swatch, undo = s.page, s.text, s.line, s.pick, s.tool, s.swatch, s.undo
    marked = lambda: page.evaluate(MARKED)  # noqa: E731
    is_open = lambda: page.locator(".cp-picker").count() == 1  # noqa: E731
    original = text()

    # ---- the picker's parts, on a heading's text colour
    pick("h2")
    tool("colour")
    expect(page.locator(".cp-picker .cp-swatch.theme").count() > 0 and page.locator(".cp-picker .cp-plus").count() == 1, "the picker has the theme's swatches and ⊕")
    expect(marked() == ["Default"], f"a heading in the theme's colour marks {marked()}")
    s.shot("colour-picker")
    # the arrows move between swatches; Enter picks; one Ctrl+Z
    page.keyboard.press("ArrowDown")
    first = page.evaluate("document.activeElement.getAttribute('aria-label')")
    page.keyboard.press("ArrowRight")
    second = page.evaluate("document.activeElement.getAttribute('aria-label')")
    roles = [f"{w} (the theme's)" for w in ("Text", "Heading", "Background", "Panel", "Accent", "Muted", "Alert", "Good")]
    expect(first in roles and second in roles and roles.index(second) == roles.index(first) + 1, f"↓ then → went to {first!r}, {second!r}")
    chosen = "tone-" + ["text", "heading", "background", "panel", "accent", "muted", "alert", "ok"][roles.index(second)] if second in roles else "?"
    page.keyboard.press("Enter")
    page.wait_for_timeout(250)
    # (Format 2.0: the colour of a whole text is on its wrapper, and the heading in it is drawn in it.)
    expect(not is_open() and re.search(rf'class="[^"]*\b{chosen}\b', line("<h2")), f"Enter on {second} wrote {line('<h2')!r}")
    drawn = page.evaluate("""(tone) => { const h = document.querySelector('.reveal .present h2'), t = document.createElement('span');
      t.className = tone; h.closest('section').append(t); const want = getComputedStyle(t).color; t.remove(); return [getComputedStyle(h).color, want]; }""", chosen)
    expect(drawn[0] == drawn[1], f"the heading is drawn in {second}: {drawn}")
    undo()
    expect(text() == original, "one Ctrl+Z did not take the heading's colour back")
    # Esc closes, nothing changed
    pick("h2")
    tool("colour")
    page.keyboard.press("Escape")
    page.wait_for_timeout(150)
    expect(not is_open() and text() == original, "Esc did not close the picker without a change")

    # ---- ⊕: a colour of one's own, in the page; Esc there goes back to the swatches; OK adds and applies
    pick("h2")
    tool("colour")
    swatch("Add a colour of your own")
    custom = page.evaluate("(() => { const p = document.querySelector('.cp-picker'); return p && [!!p.querySelector('.cp-square'), !!p.querySelector('input.cp-hue[type=range]'), !!p.querySelector('.cp-hex'), !!p.querySelector('.cp-was'), !!p.querySelector('.cp-will')]; })()")
    expect(custom == [True] * 5, f"⊕ shows {custom}")
    page.locator(".cp-picker .cp-hex").press("Escape")
    page.wait_for_timeout(150)
    expect(is_open() and page.locator(".cp-picker .cp-grid").count() == 1, "Esc in the custom colour did not go back to the swatches")
    swatch("Add a colour of your own")
    before = page.evaluate("getComputedStyle(document.querySelector('.cp-picker .cp-will')).backgroundColor")
    page.locator(".cp-picker .cp-square").focus()
    page.keyboard.press("Shift+ArrowLeft")
    after = page.evaluate("getComputedStyle(document.querySelector('.cp-picker .cp-will')).backgroundColor")
    expect(before != after, f"an arrow in the square did not change the preview ({before} → {after})")
    page.fill(".cp-picker .cp-hex", "#2a7f62")
    page.click(".cp-picker .cp-ok")
    page.wait_for_timeout(800)
    expect('color:#2a7f62' in line("<h2").replace(" ", "") and deck.load("colours").get("colours") == ["#2a7f62"],
           f"OK wrote {line('<h2')!r}, kept {deck.load('colours').get('colours')}")
    pick("h2")
    tool("colour")
    expect(marked() == ["#2a7f62"] and page.locator('.cp-picker .cp-customs [aria-label="#2a7f62"]').count() == 1, f"one's own colour marked: {marked()}")
    swatch("Default")
    expect("color" not in line("<h2"), f"Default wrote {line('<h2')!r}")
    undo()
    undo()
    expect(text() == original, "two Ctrl+Z did not take Default and one's own colour back")

    # ---- highlight: theme colours as mark-* classes, No highlight
    page.keyboard.press("Escape")
    base = text()
    pick("p")
    page.wait_for_timeout(100)
    tool("text-highlight")
    expect(marked() == ["No highlight"], f"a text without a highlight marks {marked()}")
    swatch("Accent (the theme's)")
    expect('class="mark-accent"' in line("Some plain"), f"the highlight wrote {line('Some plain')!r}")
    drawn = page.evaluate("getComputedStyle(document.querySelector('.reveal .present mark.mark-accent')).backgroundColor")
    expect(drawn not in ("rgba(0, 0, 0, 0)", "transparent"), f"mark-accent is drawn {drawn}")
    undo()
    expect(text() == base, f"one Ctrl+Z did not take the highlight back: {[x for x in text().splitlines() if x not in original.splitlines()]} for {[x for x in original.splitlines() if x not in text().splitlines()]}")

    # ---- the right-click menu while typing: Text colour opens the same picker
    page.keyboard.press("Escape")
    base = text()
    pick("p")
    page.locator(".reveal .present p").first.click()
    page.wait_for_timeout(200)
    page.keyboard.press("End")
    page.keyboard.press("Shift+Control+ArrowLeft")
    box = page.locator(".reveal .present p").first.bounding_box()
    page.mouse.click(box["x"] + box["width"] * 0.6, box["y"] + box["height"] / 2, button="right")
    page.wait_for_timeout(200)
    entry = page.locator('.mb-menu.mb-context .mb-item[data-label="Text colour"]')
    if expect(entry.count() == 1, "the right-click menu while typing has no Text colour"):
        entry.click()
        page.wait_for_timeout(200)
        expect(is_open() and page.locator(".cp-picker .cp-grid").count() == 1, "the right-click menu's Text colour did not open the colour picker")
        swatch("Alert (the theme's)")
        expect('class="tone-alert"' in text(), f"Text colour from the right-click menu wrote {line('Some plain')!r}")
        undo()
        expect("tone-alert" not in text(), "one Ctrl+Z did not take the right-click menu's colour back")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.wait_for_timeout(150)

    # ---- a text box's fill
    page.keyboard.press("Escape")
    base = text()
    pick("p")
    tool("box-fill")
    expect(marked() == ["No fill"], f"a text box without a fill marks {marked()}")
    swatch("#d9d9d9")
    expect('data-fill="#d9d9d9"' in text(), "Box fill → #d9d9d9 did not write data-fill")
    undo()
    expect(text() == base, "one Ctrl+Z did not take the box fill back")

    # ---- a shape's fill and outline
    page.keyboard.press("Escape")
    base = text()
    pick("svg.shape")
    tool("shape-fill")
    swatch("Panel (the theme's)")
    expect('data-fill="panel"' in line("<svg"), f"the shape's fill wrote {line('<svg')!r}")
    tool("shape-stroke")
    swatch("#ff0000")
    expect('data-stroke="#ff0000"' in line("<svg"), f"the shape's outline wrote {line('<svg')!r}")
    tool("shape-stroke")
    expect(marked() == ["#ff0000"], f"the outline's colour marks {marked()}")
    swatch("No outline")
    expect('data-stroke="none"' in line("<svg"), f"No outline wrote {line('<svg')!r}")
    for _ in range(3):
        undo()
    expect(text() == base, "three Ctrl+Z did not take the shape's colours back")

    # ---- a table's cells and borders
    page.keyboard.press("Escape")
    base = text()
    pick("table")
    tool("cell-fill")
    swatch("Accent (the theme's)")
    expect("var(--accent)" in text(), "Cell fill → Accent wrote nothing")
    tool("cell-border")
    swatch("#000000")
    expect("#000000" in text(), "Cell borders → black wrote nothing")
    # the weight and the dash keep the colour
    tool("cell-width")
    page.locator('.tb-menu [data-item="cell-width-4"]').click()
    page.wait_for_timeout(250)
    tool("cell-dash")
    page.locator('.tb-menu [data-item="cell-dash-dash"]').click()
    page.wait_for_timeout(250)
    expect("4px dashed #000000" in text(), "Cell border weight and dash did not keep the colour")
    # Border sides: none, then the top alone (written per side), drawn so
    tool("cell-sides", "cell-sides-none")
    expect("border:0" in text() and "4px dashed" not in text(), f"Border sides → No borders wrote {text()[:400]!r}")
    tool("cell-sides", "cell-sides-top")
    td = page.evaluate("(() => { const s = getComputedStyle(document.querySelector('.reveal .present td')); return [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth]; })()")
    expect("border-top:1px solid var(--text); border-right:0; border-bottom:0; border-left:0" in text() and td == ["1px", "0px", "0px"],
           f"Border sides → Top border wrote the top alone {td} {text()[:400]!r}")
    for _ in range(6):
        undo()
    expect(text() == base, "six Ctrl+Z did not take the cells' fill, colour, weight, dash and sides back")

    # ---- the slide's background: a theme background as a class, one's own as data-background-color
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    base = text()
    page.wait_for_timeout(150)
    tool("background")
    expect(marked() == ["Default"], f"the background marks {marked()}")
    swatch("#efefef")
    expect('data-background-color="#efefef"' in text(), f"the background wrote {text()[:120]!r}")
    tool("background")
    swatch("Accent (the theme's)")
    expect('bg-accent' in text() and "data-background-color" not in text(), f"Accent as background wrote {text()[:120]!r}")
    undo()
    undo()
    expect(text() == base, "two Ctrl+Z did not take the background back")

    # ---- a picture behind the slide (editor/background.js): from the library, its fit and veil, and taken away again
    page.click('[data-panel="background"]')
    page.click('[data-bg="library"]')
    page.wait_for_selector(".bg-grid img")
    page.fill('.sp-panel input[type="search"]', "arena")
    expect(page.locator(".bg-grid button").count() >= 1 and page.locator(".bg-grid button:not([title*='arena'])").count() == 0, "the library's pictures, searched by name")
    page.locator(".bg-grid button").first.click()
    page.wait_for_selector(".bg-now")
    expect('data-background-image="arena.svg"' in text() and "opacity" not in text() and "bg-" not in line("<section"), f"a library picture copied and set: {line('<section')}")
    part = lambda name: page.locator(".bg-choice button", has_text=name).click()  # noqa: E731
    drawn = lambda: page.evaluate("""(() => { const s = document.querySelector('.reveal .slides section.present'), b = s.slideBackgroundContentElement, c = document.querySelector('.ws-thumb .slide-copy-back, .slide-copy-back');
      return { shown: b.style.opacity, under: getComputedStyle(s.slideBackgroundElement).backgroundColor, text: getComputedStyle(s.querySelector('h2')).color, copy: !!c && c.style.backgroundImage.includes('arena.svg') }; })()""")  # noqa: E731
    part("Darken")
    page.wait_for_timeout(500)
    look = drawn()
    expect('class="bg-dark"' in line("<section") and 'data-background-opacity="0.6"' in text(), f"Darken is the Dark background through the picture: {line('<section')}")
    expect(look == {"shown": "0.6", "under": "rgb(17, 19, 23)", "text": "rgb(255, 255, 255)", "copy": True}, f"drawn darker with light text, in the slide list too: {look}")
    s.shot("background-picture")
    slider = page.locator(".bg-veil input")
    slider.focus()
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(300)
    expect('data-background-opacity="0.55"' in text(), f"the slider makes the veil stronger: {line('<section')}")
    part("Lighten")
    part("Whole picture")
    page.wait_for_timeout(400)
    look = drawn()
    expect('class="bg-white"' in line("<section") and 'data-background-size="contain"' in text() and look["text"] == "rgb(17, 19, 23)" and look["under"] == "rgb(255, 255, 255)", f"Lighten, the picture whole: {line('<section')} {look}")
    part("None")
    expect("bg-" not in line("<section") and "opacity" not in text(), f"no veil, no colour of its own left: {line('<section')}")
    page.click('[data-bg="remove"]')
    expect(text() == base, f"the picture taken away, the slide as before: {line('<section')}")
    page.click('[data-panel="background"]')

    # ---- the theme panel's swatches open the same picker; no system colour input anywhere
    page.evaluate("SlideLooksMode.enter('theme')")
    page.wait_for_timeout(800)
    if page.locator("dialog.core-ask").count():
        page.locator("dialog.core-ask button", has_text="copy").first.click()
        page.wait_for_timeout(1200)
    sw = page.locator(".tp-pick[data-role='accent']")
    if expect(sw.count() == 1, "the theme panel has no accent swatch"):
        sw.click()
        page.wait_for_timeout(200)
        theme = page.evaluate("(() => { const p = document.querySelector('.cp-picker'); return p && [p.querySelectorAll('.cp-swatch.theme').length, p.querySelectorAll('.cp-grid .cp-swatch').length]; })()")
        expect(theme == [0, 80], f"the theme panel's picker shows {theme} (no theme row, the grid)")
        page.keyboard.press("Escape")
    expect(page.locator("input[type=color]").count() == 0, "a system colour input is still on the page")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
