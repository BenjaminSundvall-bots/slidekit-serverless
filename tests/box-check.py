#!/usr/bin/env python3
"""A text box's look, headings included (2026-12-04), with real clicks: fill (No fill), border colour, border width,
border style (none, solid, dashed, dotted, double), corners and padding, from the text's row (the Box group),
Format → and the right-click menu's Box ▸; a heading keeps them itself (never wrapped, still placed by its layout,
Align text still greyed), a paragraph is put in a text box; drawn in the editor and the viewer; one Ctrl+Z each;
valid in the format. A picture's own corners (Picture ▸ Corners, data-radius) the same way, and a paragraph's line spacing,
space before and indent (Box ▸ Line and paragraph spacing), a list's own marks, and a titled block (Box ▸ Titled block, its
title a bar across the top), and a contents list (Insert → Contents and cross references ▸ Contents, filled from the sections in the editor and the viewer), and a
cross reference (Insert → Contents and cross references ▸ Cross reference, the other slide's number counted again where the slides move). On a throw-away copy
of the library.

usage: box-check.py [--shots DIR]
"""
import os
import re
import subprocess
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


SLIDE = """<section id="boxed-words">
  <div class="el el-text"><h2>A heading in a box</h2></div>
  <div class="el el-text"><p>Some words of the slide's own.</p></div>
</section>
"""
OTHER = '<section id="boxed-other">\n  <div class="el el-text"><h2>Other</h2></div>\n</section>\n'

LOOK ="""(sel) => { const e = document.querySelector(sel); if (!e) return null; const s = getComputedStyle(e);
  return { bg: s.backgroundColor, bw: s.borderTopWidth, bs: s.borderTopStyle, bc: s.borderTopColor, r: s.borderTopLeftRadius, pad: s.paddingTop }; }"""


def main():
    def picture(work):
        with open(os.path.join(work, "slides", "examples", "boxed-words", "dot.png"), "wb") as f:
            f.write(fixture.png(40, 24, (30, 90, 200)))
    s = fixture.session(slides={"examples/boxed-words": SLIDE, "examples/boxed-other": OTHER},
                        talks={"boxed": {"title": "Boxed", "theme": {"name": "generic"}, "outline": [{"section": "Boxes", "items": [{"slide": "examples/boxed-words"}, {"slide": "examples/boxed-other"}]}]}}, setup=picture,
                        viewport=(1700, 950), timeout=8000, url="/editor/?talk=boxed", ready=".reveal .present h2", settle=600)
    page, work, text, pick, tool, swatch, undo = s.page, s.work, s.text, s.pick, s.tool, s.swatch, s.undo
    look = lambda sel: page.evaluate(LOOK, ".reveal .present " + sel)  # noqa: E731
    heading = lambda: s.line("<h2")  # noqa: E731

    def menu(name, item):
        tool(name)
        page.locator(f'.tb-menu [data-item="{item}"]').click()
        page.wait_for_timeout(250)

    original = text()
    where = page.evaluate("(() => { const r = document.querySelector('.reveal .present h2').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; })()")

    # ---- a heading: the Box group's tools on, Align text greyed
    pick("h2")
    on = {t: page.locator(f'.tb-context [data-tool="{t}"]').count() == 1 and not page.locator(f'.tb-context [data-tool="{t}"]').is_disabled()
          for t in ("box-fill", "box-stroke", "box-width", "box-dash", "box-radius", "box-pad")}
    expect(all(on.values()) and page.locator('.tb-context [data-tool="valign"]').is_disabled(), f"a heading's Box tools: {on}")
    # fill
    tool("box-fill")
    swatch("Panel (the theme's)")
    expect('data-fill="panel"' in heading() and "text-box" not in text(), f"Box fill on a heading wrote {heading()!r}")
    drawn = look("h2")
    expect(drawn and drawn["bg"] not in ("rgba(0, 0, 0, 0)", "transparent") and drawn["r"] == "10px" and drawn["pad"] != "0px", f"the heading's fill is drawn {drawn}")
    # border colour, then width, style and corners
    tool("box-stroke")
    expect(page.locator(".cp-picker .cp-none").count() == 1, "the border's colour picker has no No border")
    swatch("#ff0000")
    expect('data-stroke="#ff0000"' in heading(), f"Border colour wrote {heading()!r}")
    drawn = look("h2")
    expect(drawn and drawn["bc"] == "rgb(255, 0, 0)" and drawn["bw"] == "2px" and drawn["bs"] == "solid", f"the border is drawn {drawn}")
    menu("box-width", "box-width-6")
    expect('data-width="6"' in heading() and look("h2")["bw"] == "6px", f"Border width 6: {heading()!r}, {look('h2')}")
    menu("box-dash", "box-dash-dash")
    expect('data-dash="dash"' in heading() and look("h2")["bs"] == "dashed", f"Border style dashed: {look('h2')}")
    menu("box-dash", "box-dash-double")
    expect(look("h2")["bs"] == "double", f"Border style double: {look('h2')}")
    menu("box-radius", "box-radius-0")
    expect('data-radius="0"' in heading() and look("h2")["r"] == "0px", f"Corners square: {look('h2')}")
    menu("box-pad", "box-pad-l")
    expect('data-pad="l"' in heading(), f"Padding large: {heading()!r}")
    after = page.evaluate("(() => { const r = document.querySelector('.reveal .present h2').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; })()")
    expect(abs(after[0] - where[0]) <= 2 and abs(after[1] - where[1]) <= 2 and heading().count("<div") == 1, f"the heading moved from {where} to {after} or was wrapped")
    s.shot("heading-box")
    # the file is valid
    slide_file = os.path.join(work, "slides", "examples", "boxed-words", "slide.html")
    page.keyboard.press("Control+s")
    page.wait_for_timeout(800)
    checked = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "format", "validate.py"), work], capture_output=True, text=True)
    mine = [x for x in checked.stdout.splitlines() if "examples/boxed-words" in x and ("error" in x or "warning" in x) and "0 error(s), 0 warning(s)" not in x]
    expect(not mine and "examples/boxed-words" in checked.stdout + slide_file, f"the boxed heading is not valid: {mine}")
    # the viewer draws it alike
    viewer = s.goto("/presentations/boxed/", ".reveal .present h2", 500, page=s.new_page(viewport=(1280, 720)))
    shown = viewer.evaluate(LOOK, ".reveal .present h2")
    expect(shown and shown["bc"] == "rgb(255, 0, 0)" and shown["bs"] == "double" and shown["r"] == "0px", f"the viewer draws the heading's box {shown}")
    viewer.close()
    # one Ctrl+Z each (seven steps), back to the start
    for _ in range(7):
        undo()
    expect("data-" not in heading(), f"seven Ctrl+Z left {heading()!r}")

    # ---- No border takes width and style with it; Border style None the same
    pick("h2")
    menu("box-dash", "box-dash-dot")
    expect('data-stroke="text"' in heading() and 'data-dash="dot"' in heading(), f"a style without a border gives it the text's colour: {heading()!r}")
    menu("box-width", "box-width-4")
    tool("box-stroke")
    page.locator(".cp-picker .cp-none").click()
    page.wait_for_timeout(250)
    expect("data-stroke" not in heading() and "data-width" not in heading() and "data-dash" not in heading(), f"No border left {heading()!r}")
    undo()
    menu("box-dash", "box-dash-none")
    expect("data-stroke" not in heading() and "data-dash" not in heading(), f"Border style None left {heading()!r}")
    for _ in range(3):
        undo()
    expect("data-" not in heading(), f"Ctrl+Z left {heading()!r}")

    # ---- Format → Border style ▸ Dashed, and the right-click menu's Box ▸ Corners ▸ 18 px
    page.keyboard.press("Escape")
    pick("p")
    page.click('.mb-title[data-menu="Format"]')
    page.click('.mb-item[data-label="Border dash"]')
    page.wait_for_timeout(150)
    page.click('.mb-item[data-label="Dashed"]')
    page.wait_for_timeout(250)
    now = text()
    expect('class="el el-text"' in now and 'data-dash="dash"' in now and 'data-stroke="text"' in now, f"Format → Border dash → Dashed on a paragraph: {now[:300]!r}")
    box = page.locator(".reveal .present .el-text:has(> p)").first.bounding_box()
    page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2, button="right")
    page.wait_for_timeout(200)
    entry = page.locator('.mb-menu.mb-context .mb-item[data-label="Box"]')
    if expect(entry.count() == 1, "the right-click menu has no Box ▸"):
        entry.hover()
        page.wait_for_timeout(200)
        page.locator('.mb-menu .mb-item[data-label="Corners"]').hover()
        page.wait_for_timeout(200)
        page.locator('.mb-menu .mb-item[data-label="18 px"]').click()
        page.wait_for_timeout(250)
        expect('data-radius="18"' in text() and look(".el-text:has(> p)")["r"] == "18px", f"Box ▸ Corners ▸ 18 px: {look('.el-text')}")
        undo()
    undo()
    expect(text() == original, "Ctrl+Z did not take the paragraph's box back")

    # ---- a picture's own corners (2026-12-06): Picture ▸ Corners, the theme's without data-radius
    s.set_text(SLIDE.replace('  <div class="el el-text"><p>', '  <div class="el el-picture" style="position:absolute; left:500px; top:300px; width:200px; height:120px"><img src="dot.png" alt=""></div>\n  <div class="el el-text"><p>', 1))
    pick("img")
    expect(look("img")["r"] == "10px", f"a picture has the theme's corners: {look('img')}")
    menu("picture-corners", "picture-corners-0")
    expect('data-radius="0"' in s.line("<img") and look("img")["r"] == "0px", f"Corners ▸ Square on a picture: {s.line('<img')!r} {look('img')}")
    menu("picture-corners", "picture-corners-30")
    expect('data-radius="30"' in s.line("<img") and look("img")["r"] == "30px", f"Corners ▸ 30 px on a picture: {look('img')}")
    page.keyboard.press("Control+s")
    page.wait_for_timeout(800)
    viewer = s.goto("/presentations/boxed/", ".reveal .present img", 500, page=s.new_page(viewport=(1280, 720)))
    shown = viewer.evaluate(LOOK, ".reveal .present img")
    expect(shown and shown["r"] == "30px", f"the viewer draws the picture's corners {shown}")
    viewer.close()
    checked = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "format", "validate.py"), work], capture_output=True, text=True)
    mine = [x for x in checked.stdout.splitlines() if "examples/boxed-words" in x and ("error" in x or "warning" in x) and "0 error(s), 0 warning(s)" not in x]
    expect(not mine, f"a picture's corners are valid: {mine}")
    menu("picture-corners", "picture-corners-theme")
    expect("data-radius" not in s.line("<img") and look("img")["r"] == "10px", f"Corners ▸ The theme's corners: {s.line('<img')!r}")

    # ---- a paragraph's spacing (2026-12-06): Box ▸ Line and paragraph spacing, in its style, drawn by CSS
    s.set_text(SLIDE)
    pick("p")
    spaced = """() => { const s = getComputedStyle(document.querySelector('.reveal .present p'));
      return { line: parseFloat(s.lineHeight) / parseFloat(s.fontSize), top: s.marginTop, indent: s.textIndent }; }"""
    before = page.evaluate(spaced)
    menu("spacing", "line-1.5")
    menu("spacing", "before-24px")
    menu("spacing", "indent-first")
    para, now = s.line("<p"), page.evaluate(spaced)
    expect("line-height:1.5" in para and "margin-top:24px" in para and "text-indent:40px" in para, f"Line and paragraph spacing wrote {para!r}")
    expect(abs(now["line"] - 1.5) < 0.02 and now["top"] == "24px" and now["indent"] == "40px", f"the paragraph's spacing is drawn {now} (before {before})")
    page.keyboard.press("Control+s")
    page.wait_for_timeout(800)
    checked = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "format", "validate.py"), work], capture_output=True, text=True)
    mine = [x for x in checked.stdout.splitlines() if "examples/boxed-words" in x and ("error" in x or "warning" in x) and "0 error(s), 0 warning(s)" not in x]
    expect(not mine, f"a paragraph's spacing is valid: {mine}")
    for _ in range(3):
        undo()
    expect("style" not in s.line("<p"), f"three Ctrl+Z left {s.line('<p')!r}")

    # ---- a list's own marks (2026-12-06): Paragraph ▸ Bullet and number style, on the list, drawn by CSS
    s.set_text(SLIDE.replace("  <div class=\"el el-text\"><p>Some words of the slide's own.</p></div>", "  <div class=\"el el-text\">\n    <ul>\n      <li>First</li>\n      <li>Second</li>\n    </ul>\n  </div>\n  <div class=\"el el-text\">\n    <ol>\n      <li>One</li>\n    </ol>\n  </div>"))
    marker = "(sel) => getComputedStyle(document.querySelector('.reveal .present ' + sel)).listStyleType"
    pick("ul")
    menu("list-marks", "mark-■")
    expect("list-style-type:'■ '" in s.line("<ul") and page.evaluate(marker, "ul li") in ('"■ "', "'■ '"), f"Bullet style ▸ Square: {s.line('<ul')!r} {page.evaluate(marker, 'ul li')}")
    menu("list-marks", "mark-none")
    expect("list-style-type:none" in s.line("<ul") and page.evaluate(marker, "ul li") == "none", f"Bullet style ▸ None: {s.line('<ul')!r}")
    page.keyboard.press("Escape")  # (the selected list's Auto / Manual button lies over the list under it)
    pick("ol")
    menu("list-marks", "mark-a")
    expect('type="a"' in s.line("<ol") and page.evaluate(marker, "ol li") == "lower-alpha", f"Number style ▸ a, b, c: {s.line('<ol')!r} {page.evaluate(marker, 'ol li')}")
    page.locator('.tb-context [data-tool="list-marks"]').count() and tool("list-marks")
    page.locator('.tb-menu [data-item="mark-start"]').click()
    page.wait_for_timeout(200)
    page.keyboard.type("4")
    page.keyboard.press("Enter")
    page.wait_for_timeout(300)
    expect('start="4"' in s.line("<ol"), f"Start at… 4: {s.line('<ol')!r}")
    page.keyboard.press("Control+s")
    page.wait_for_timeout(800)
    checked = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "format", "validate.py"), work], capture_output=True, text=True)
    mine = [x for x in checked.stdout.splitlines() if "examples/boxed-words" in x and ("error" in x or "warning" in x) and "0 error(s), 0 warning(s)" not in x]
    expect(not mine, f"a list's own marks are valid: {mine}")
    viewer = s.goto("/presentations/boxed/", ".reveal .present ol", 500, page=s.new_page(viewport=(1280, 720)))
    expect(viewer.evaluate(marker, "ol li") == "lower-alpha" and viewer.evaluate(marker, "ul li") == "none", "the viewer draws the lists' own marks")
    viewer.close()
    for _ in range(4):
        undo()
    expect("type=" not in s.line("<ol") and "style" not in s.line("<ul") and "start" not in s.line("<ol"), f"four Ctrl+Z left {s.line('<ul')!r} {s.line('<ol')!r}")

    # ---- a titled block (2026-12-06): Box ▸ Titled block, a title put above a lone paragraph, its bar drawn by CSS
    s.set_text(SLIDE)
    pick("p")
    menu("box-block", "box-block-alert")
    now = text()
    expect('data-block="alert"' in now and "<p>Title</p>" in now and 'class="el el-text"' in now, f"Titled block ▸ Alert block: {now[:400]!r}")
    bar = """() => { const box = document.querySelector('.reveal .present .el-text[data-block]'), t = box && box.firstElementChild; if (!t) return null;
      const a = getComputedStyle(box), b = getComputedStyle(t), r = box.getBoundingClientRect(), q = t.getBoundingClientRect();
      return { box: a.backgroundColor, bar: b.backgroundColor, weight: b.fontWeight, top: Math.round(q.top - r.top), left: Math.round(q.left - r.left), wide: Math.round(r.width - q.width) }; }"""
    drawn = page.evaluate(bar)
    expect(drawn and drawn["bar"] not in ("rgba(0, 0, 0, 0)", drawn["box"]) and drawn["box"] != "rgba(0, 0, 0, 0)" and int(drawn["weight"]) >= 600
           and drawn["top"] == 0 and drawn["left"] == 0 and drawn["wide"] == 0, f"the block's title is a bar across its top, the body on the panel: {drawn}")
    menu("box-block", "box-block-example")
    expect('data-block="example"' in text() and text().count("<p>Title</p>") == 1, f"Titled block ▸ Example block: {text()[:300]!r}")
    page.keyboard.press("Control+s")
    page.wait_for_timeout(800)
    checked = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "format", "validate.py"), work], capture_output=True, text=True)
    mine = [x for x in checked.stdout.splitlines() if "examples/boxed-words" in x and "error" in x and "0 error(s)" not in x]  # (format 1 warns of data-block on an el-text: a format 1.x library, 2.0 at step 6)
    expect(not mine, f"a titled block is valid: {mine}")
    viewer = s.goto("/presentations/boxed/", ".reveal .present .el-text", 500, page=s.new_page(viewport=(1280, 720)))
    shown = viewer.evaluate(bar)
    expect(shown and shown["top"] == 0 and int(shown["weight"]) >= 600 and shown["bar"] != shown["box"], f"the viewer draws the block {shown}")
    viewer.close()
    menu("box-block", "box-block-none")
    expect("data-block" not in text(), f"Titled block ▸ None: {text()[:300]!r}")
    for _ in range(3):
        undo()
    expect("data-block" not in text() and "Title" not in text(), f"three Ctrl+Z left {text()[:300]!r}")

    # ---- a handle's double click (2026-12-09): the box fits what it holds along that side, one step each; the turn
    # handle's turns it straight; a shape has no size of its own and stays as it is
    page.keyboard.press("Escape")
    fits = SLIDE.replace("  <div class=\"el el-text\"><p>Some words of the slide's own.</p></div>",
                         '  <div class="el el-text" style="position:absolute; left:100px; top:300px; width:700px; height:200px; rotate:30deg"><p>Fit me</p></div>\n'
                         '  <div class="el el-picture" style="position:absolute; left:900px; top:300px; width:300px; height:300px"><img src="dot.png" alt=""></div>\n'
                         '  <div class="el el-shape" style="position:absolute; left:100px; top:600px; width:200px; height:100px"><svg class="shape" data-shape="rect"></svg></div>')
    s.set_text(fits)
    size = lambda part: [float(v) if v else None for v in re.search(r"width:\s*([\d.]+)px.*?(?:height:\s*([\d.]+)px)?\"", s.line(part)).groups()]  # noqa: E731

    def twice(selector, handle):
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")  # (a fresh selection: a second click on the selected text would type in it)
        pick(selector)
        was = text()
        page.locator(f'.edit-box .edit-handle[data-h="{handle}"]' if handle != "turn" else ".edit-box .edit-rotate").dblclick()
        page.wait_for_timeout(300)
        return int(text() != was)  # (a change, then one Ctrl+Z below: the steps counted by what one Ctrl+Z takes back)

    made = twice("svg.shape", "e")
    expect(made == 0 and text() == fits, f"a double click on a shape's handle (no size of its own) changed {made} step(s): {s.line('el-shape')!r}")
    made = twice(".el-text p", "turn")
    expect(made == 1 and "rotate" not in s.line("Fit me") and not s.state()["typing"], f"the turn handle's double click: {made} step(s), {s.line('Fit me')!r}, typing {s.state()['typing']}")
    made = twice(".el-text p", "e")
    w, h = size("Fit me")
    expect(made == 1 and w < 400 and h == 200 and not s.state()["typing"], f"a side handle's double click fits the width to the words: {made} step(s), {s.line('Fit me')!r}")
    undo()
    expect(size("Fit me") == [700, 200], f"one Ctrl+Z takes the fit back: {s.line('Fit me')!r}")
    made = twice(".el-text p", "s")
    w, h = size("Fit me")
    expect(made == 1 and w == 700 and h < 150 and 'data-fit="fixed"' in s.line("Fit me"), f"the bottom handle's double click fits the height (Manual size): {s.line('Fit me')!r}")
    undo()
    made = twice(".el-text p", "se")
    w, h = size("Fit me")
    expect(made == 1 and w < 400 and h < 150, f"a corner's double click fits both: {s.line('Fit me')!r}")
    undo()
    expect(size("Fit me") == [700, 200] and "data-fit" not in s.line("Fit me"), f"one Ctrl+Z takes a corner's fit back, size and Manual size together: {s.line('Fit me')!r}")
    made = twice("img", "e")
    w, h = size("dot.png")
    expect(made == 1 and abs(w - 500) <= 1 and h == 300, f"a picture's side handle: its own proportions along that side (40 × 24 at 300 high: 500 wide): {s.line('dot.png')!r}")
    made = twice("img", "s")
    w, h = size("dot.png")
    expect(made == 0 and abs(w - 500) <= 1 and abs(h - 300) <= 1, f"a picture that fits already: no step: {s.line('dot.png')!r}")
    s.shot("handle-fit")
    s.set_text(SLIDE)

    # ---- a contents list (2026-12-06): Insert → Contents and cross references ▸ Contents, filled from the sections when drawn, Mark this slide's section
    page.keyboard.press("Escape")
    page.click('.mb-title[data-menu="Insert"]')
    page.click('.mb-item[data-label="Contents and cross references"]')
    page.wait_for_timeout(150)
    page.click('.mb-item[data-label="Contents"]')
    page.wait_for_timeout(400)
    listed = "(sel) => [...document.querySelectorAll(sel + ' div[data-contents] li')].map((li) => [li.firstElementChild.textContent, li.className, li.firstElementChild.dataset.go])"
    expect('<div class="el el-contents" data-contents></div>' in text() and page.evaluate(listed, ".reveal .present") == [["Boxes", "", "0"]],
           f"Insert → Contents and cross references ▸ Contents: {text()[:300]!r} {page.evaluate(listed, '.reveal .present')}")
    page.click('.mb-title[data-menu="Format"]')
    page.click('.mb-item[data-label="Mark this slide\'s section"]')
    page.wait_for_timeout(300)
    expect('data-contents="current"' in text() and page.evaluate(listed, ".reveal .present") == [["Boxes", "current", "0"]], f"Mark this slide's section: {page.evaluate(listed, '.reveal .present')}")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+s")
    page.wait_for_timeout(1200)
    checked = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "format", "validate.py"), work], capture_output=True, text=True)
    mine = [x for x in checked.stdout.splitlines() if "examples/boxed-words" in x and ("error" in x or "warning" in x) and "0 error(s), 0 warning(s)" not in x]
    expect(not mine, f"a contents list is valid: {mine}")
    viewer = s.goto("/presentations/boxed/", ".reveal .present", 500, page=s.new_page(viewport=(1280, 720)))
    expect(viewer.evaluate(listed, ".reveal .present") == [["Boxes", "current", "0"]],
           f"the viewer fills the contents list from the sections: {viewer.evaluate('() => document.querySelector(\".reveal .present\").outerHTML.slice(0, 900)')}")
    viewer.close()
    for _ in range(2):
        undo()
    expect("data-contents" not in text(), f"two Ctrl+Z left {text()[:300]!r}")

    # ---- a cross reference (2026-12-06): Insert → Contents and cross references ▸ Cross reference ▸ 2 · Other ▸ Its number, counted again where the slides move
    page.keyboard.press("Escape")
    page.click('.mb-title[data-menu="Insert"]')
    page.click('.mb-item[data-label="Contents and cross references"]')
    page.wait_for_timeout(150)
    page.locator('.mb-menu .mb-item[data-label="Cross reference"]').hover()
    page.wait_for_timeout(200)
    page.locator('.mb-menu .mb-item[data-label="2 · Other"]').hover()
    page.wait_for_timeout(200)
    page.locator('.mb-menu .mb-item[data-label="Its number"]').click()
    page.wait_for_timeout(400)
    shown = "(sel) => [...document.querySelectorAll(sel + ' a[data-show]')].map((a) => [a.getAttribute('href'), a.dataset.show, a.textContent])"
    expect('data-show="number">2</a>' in text() and page.evaluate(shown, ".reveal .present") == [["#boxed-other", "number", "2"]],
           f"Insert → Contents and cross references ▸ Cross reference: {text()[:400]!r} {page.evaluate(shown, '.reveal .present')}")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+s")
    page.wait_for_timeout(1200)
    checked = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "format", "validate.py"), work], capture_output=True, text=True)
    mine = [x for x in checked.stdout.splitlines() if "examples/boxed-words" in x and ("error" in x or "warning" in x) and "0 error(s), 0 warning(s)" not in x]
    expect(not mine, f"a cross reference is valid: {mine}")
    deck.save("boxed", {"title": "Boxed", "theme": {"name": "generic"}, "outline": [{"slide": "examples/boxed-other"}, {"slide": "examples/boxed-words"}]})  # (the slides moved)
    viewer = s.goto("/presentations/boxed/#/1", ".reveal .present", 500, page=s.new_page(viewport=(1280, 720)))
    expect(viewer.evaluate(shown, ".reveal .present") == [["#boxed-other", "number", "1"]],
           f"the viewer counts the slide again where it moved first: {viewer.evaluate(shown, '.reveal .present')} {open(slide_file).read()[-300:]!r}")
    viewer.close()
    page.wait_for_timeout(800)  # (the editor takes in the outline moved on disk first)
    undo()
    expect("data-show" not in text(), f"one Ctrl+Z left {text()[:300]!r}")

    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
