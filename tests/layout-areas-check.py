#!/usr/bin/env python3
"""Layout areas in the editor (docs/TEXT-AND-LAYOUT.md §7): a slide whose file holds its layout's areas
(<div data-area>) is edited as any other, and written back with its areas: opening and saving changes
nothing; typing keeps each thing in its area; a drag moves a thing among the layout's places, into another
area that takes it, and Ctrl+Shift+A places it by hand outside the areas (a drag then keeps it there) (an emptied one stays, empty); Ctrl+Z puts it back; a new thing the layout places goes in
an area; an area with a box of its own is drawn there and keeps its box; the editor's own marks
(data-in-area) never reach the file. On a throw-away copy of the library, validated at the end.

usage: layout-areas-check.py [--shots DIR]
"""
import json
import os
import re
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
import uses  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


COLUMNS = """<section id="{id}" class="two-col" data-layout="two-col c888">
  <div data-area="1">
    <div class="el el-text"><h2>Columns</h2></div>
  </div>
  <div data-area="2">
    <div class="el el-text" id="pl"><p>Left words</p></div>
  </div>
  <div data-area="3">
    <div class="el el-text" id="pr"><p>Right words</p></div>
  </div>
</section>
"""
BOXED = """<section id="{id}" data-layout="plain 7e55">
  <div data-area="1">
    <div class="el el-text"><h2>Boxed</h2></div>
  </div>
  <div data-area="2" style="left:600px; top:300px; width:400px; height:200px">
    <div class="el el-text" id="pb"><p>In a box</p></div>
  </div>
</section>
"""

LONG = """<section id="{id}" data-layout="plain 7e55">
  <div data-area="1">
    <div class="el el-text"><h2>Long</h2></div>
  </div>
  <div data-area="2">
    <div class="el el-text">
      <ul>
""" + "".join(f"        <li>Item number {n} with some words</li>\n" for n in range(14)) + """      </ul>
    </div>
  </div>
</section>
"""
TALL = """<section id="{id}" class="two-col" data-layout="two-col c888">
  <div data-area="1">
    <div class="el el-text"><h2>Tall</h2></div>
  </div>
  <div data-area="2">
    <div class="el el-text">
      <ul>
""" + "".join(f"        <li>Left {n}</li>\n" for n in range(14)) + """      </ul>
    </div>
  </div>
  <div data-area="3">
    <div class="el el-text"><p>Right</p></div>
  </div>
</section>
"""

# Four lists in the left column, more than it holds, and a line of the right column's own.
LINKED = """<section id="{id}" class="two-col" data-layout="two-col {version}">
  <div data-area="1">
    <div class="el el-text"><h2>Linked</h2></div>
  </div>
  <div data-area="2" data-continues="3">
""" + "".join(f"""    <div class="el el-text" id="part-{k}">
      <ul>
""" + "".join(f"        <li>Point {3 * k + n}</li>\n" for n in range(3)) + """      </ul>
    </div>
""" for k in range(4)) + """  </div>
  <div data-area="3">
    <div class="el el-text" id="own"><p>The right column's own</p></div>
  </div>
</section>
"""
# A list taller than its column, then a paragraph: the list stays and runs over, the paragraph goes on in the right column.
LONGLINKED = """<section id="{id}" class="two-col" data-layout="two-col {version}">
  <div data-area="1">
    <div class="el el-text"><h2>Long linked</h2></div>
  </div>
  <div data-area="2" data-continues="3">
    <div class="el el-text" id="steps">
      <ol>
""" + "".join(f"        <li>Step {n}</li>\n" for n in range(16)) + """      </ol>
    </div>
    <div class="el el-text" id="after"><p>After the steps</p></div>
  </div>
  <div data-area="3"></div>
</section>
"""


# Two layouts of the library's own: one whose heading area is its third, one with no heading area.
EXTRA = {"low": {"name": "low", "label": "Low", "positioned": False, "css": [], "slots": [
    {"x": 64, "y": 36, "w": 1152, "h": 200}, {"x": 64, "y": 250, "w": 1152, "h": 200},
    {"default": "heading", "x": 64, "y": 500, "w": 1152, "h": 96}]},
    "pair": {"name": "pair", "label": "Pair", "positioned": False, "css": [], "slots": [
        {"x": 64, "y": 36, "w": 1152, "h": 300}, {"x": 64, "y": 360, "w": 1152, "h": 300}]}}


def main():
    ids, linked_version = {}, None

    def setup(work):
        nonlocal linked_version
        import areas  # noqa: E402  (app/backend/areas.py: the layout's version)
        linked_version = areas.version(areas.load_layouts()["two-col"])
        for name, text in (("columns", COLUMNS), ("boxed", BOXED), ("long", LONG), ("tall", TALL), ("linked", LINKED), ("long-linked", LONGLINKED)):
            folder = os.path.join(work, "slides", "areas", name)
            os.makedirs(folder)
            ids[name] = name  # (the folder is the slide's id, format 2.0; no slide of tests/library has these)
            with open(os.path.join(folder, "slide.html"), "w", encoding="utf-8") as f:
                f.write(text.format(id=ids[name], version=linked_version))
        os.makedirs(os.path.join(work, "layouts"), exist_ok=True)
        for name, data in EXTRA.items():
            with open(os.path.join(work, "layouts", f"{name}.json"), "w", encoding="utf-8") as f:
                json.dump(data, f)
        with open(os.path.join(work, "layouts", "film.json"), "w", encoding="utf-8") as f:  # (a layout with no place for text)
            f.write('{"name": "film", "label": "Film", "positioned": false, "css": [], "slots": [{"default": "heading", "x": 64, "y": 36, "w": 1152, "h": 96}, '
                    '{"default": "picture", "x": 64, "y": 148, "w": 1152, "h": 536}]}')
        deck.save("areas", {"title": "Areas", "theme": {"name": "generic"},
                            "outline": [{"slide": "areas/columns"}, {"slide": "areas/boxed"}, {"slide": "areas/long"}, {"slide": "areas/tall"}, {"slide": "areas/linked"}, {"slide": "areas/long-linked"}]})

    session = fixture.session(setup=setup, viewport=(1280, 760))
    page, base, work = session.page, session.base, session.work

    # The areas read as HTML (areas.has_areas): an area's markup in a comment or a code block's text is no area, so
    # such a slide still gets its areas (a new slide, Apply to all), and a "<section" in the comment above it is not its tag.
    import areas  # noqa: E402
    layouts = areas.load_layouts()
    said = ('<!-- an example: <section data-layout="x"> holding <div data-area="2"> -->\n<section id="said-so" class="two-col">\n'
            '  <div class="el el-text"><h2>Said in words</h2></div>\n'
            '  <div class="el el-code"><pre><code>&lt;div data-area="2"&gt;</code></pre></div>\n'
            '  <div class="el el-text"><p>Right</p></div>\n</section>\n')
    made, _said = areas.rewrite(said, layouts)
    expect(not areas.has_areas(said) and areas.has_areas(made) and made.count('\n  <div data-area="') == 3 and made.startswith("<!-- an example"),
           f"a comment and a code block saying data-area kept the slide from its areas:\n{made}")
    moved = areas.relayout(said, "plain", layouts)
    expect(moved.startswith("<!-- an example: <section data-layout=\"x\">") and '<section id="said-so" data-layout="plain ' in moved and moved.count('\n  <div data-area="') == 2,
           f"changing the layout of a slide with \"<section\" in a comment above it:\n{moved}")
    state = lambda: page.evaluate("SlideEditor.state()")  # noqa: E731
    text = lambda: state()["text"]  # noqa: E731
    shot = session.shot

    def open_slide(name):
        page.goto(f"{base}/editor/?talk=areas&slide=areas/{name}/slide.html")
        page.wait_for_selector("html.deck-ready.editing")
        page.wait_for_timeout(300)

    def at(sel):
        return page.locator(f"body > .reveal .slides section.present {sel}").bounding_box()

    def order(t, *marks):
        where = [t.find(m) for m in marks]
        return all(w >= 0 for w in where) and where == sorted(where)

    # Opening: the file as written, drawn in its columns.
    open_slide("columns")
    original = COLUMNS.format(id=ids["columns"])
    expect(text() == original, f"opening a slide with areas changed its text: {text()!r}")
    pl, pr = at("#pl"), at("#pr")
    expect(pl and pr and pl["x"] + pl["width"] <= pr["x"] + 1, f"the left area's paragraph is not left of the right one's: {pl} {pr}")
    # Typing in a thing keeps it in its area.
    page.locator("body > .reveal .slides section.present #pl").click()
    page.locator("body > .reveal .slides section.present #pl").click()
    page.keyboard.press("End")
    page.keyboard.type(" more")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    t = text()
    expect("Left words more" in t and order(t, 'data-area="2"', 'id="pl"', 'data-area="3"', 'id="pr"'),
           f"typing moved the paragraph out of its area: {t}")
    expect("data-in-area" not in t, f"the editor's data-in-area reached the file: {t}")
    shot("typed")
    def drag(sel, to, shift=False, held=None):
        box = page.locator(f"body > .reveal .slides section.present {sel}").bounding_box()
        c = (box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        page.mouse.move(*c)
        page.mouse.down()
        page.mouse.move(c[0] + 30, c[1] + 30, steps=3)
        if shift:
            page.keyboard.down("Shift")
        page.mouse.move(*to, steps=6)
        page.wait_for_timeout(300)
        seen = held() if held else None
        page.mouse.up()
        if shift:
            page.keyboard.up("Shift")
        page.wait_for_timeout(600)
        return seen

    original_after_typing = text()
    # A plain drag keeps an Auto thing in the layout: under the right column's paragraph it goes to the right
    # area, the left one left empty; Ctrl+Z brings it back.
    target = page.locator("body > .reveal .slides section.present #pr").bounding_box()
    outline = drag("#pl", (target["x"] + target["width"] / 2, target["y"] + target["height"] + 30), held=lambda: at(".edit-slot.on"))
    t = text()
    expect('<div data-area="2"></div>' in t and order(t, 'data-area="3"', 'id="pl"') and "position" not in t,
           f"a drag into the right column did not move the paragraph into the right area: {t}")
    pl, pr = at("#pl"), at("#pr")
    expect(pl and pr and abs(pl["x"] - pr["x"]) < 3, f"the moved paragraph is not drawn in the right column: {pl} {pr}")
    expect(outline and all(abs(outline[k] - pl[k]) < 3 for k in ("x", "y", "width", "height")), f"the outline before the drop is not where the paragraph landed: {outline} {pl}")
    shot("moved")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(250)
    expect(order(text(), 'data-area="2"', 'id="pl"', 'data-area="3"'), f"Ctrl+Z did not bring it back to the left area: {text()}")
    # Dragged sideways within its own column, or low in it beside the other column's end, it stays in that column.
    column = page.evaluate("(() => { const r = document.querySelector('body > .reveal .slides section.present').getBoundingClientRect(); return { x: r.x, y: r.y, k: r.width / 1280 }; })()")
    for x, y, side in ((520, 400, "left"), (580, 600, "left"), (700, 600, "right")):
        outline = drag("#pl", (column["x"] + x * column["k"], column["y"] + y * column["k"]), held=lambda: at(".edit-slot.on"))
        t = text()
        expect(outline and (outline["x"] < column["x"] + 600 * column["k"]) == (side == "left"), f"dragged to {x}, {y} the outline is not in the {side} column: {outline}")
        expect(order(t, 'data-area="2"', 'id="pl"', 'data-area="3"') if side == "left" else order(t, 'data-area="3"', 'id="pl"'), f"dropped at {x}, {y} it is not in the {side} area: {t}")
        if t != original_after_typing:
            page.keyboard.press("Control+z")
            page.wait_for_timeout(250)
    # A tall thing let go high in a column goes to that column: its place under the heading reaches down over both.
    page.evaluate("(t) => SlideEditor.internal.setText(t, true)", original_after_typing.replace('<div class="el el-text" id="pl">',
                  '<div class="el el-shape" id="tall" style="width:240px; height:220px"><svg class="shape" data-shape="rect" data-fill="panel"></svg></div>\n    <div class="el el-text" id="pl">'))
    page.wait_for_timeout(200)
    with_tall = text()
    for x, y, side in ((900, 240, "right"), (300, 300, "left"), (900, 340, "right")):
        outline = drag("#tall", (column["x"] + x * column["k"], column["y"] + y * column["k"]), held=lambda: at(".edit-slot.on"))
        t, landed = text(), at("#tall")
        expect(order(t, 'data-area="2"', 'id="tall"', 'data-area="3"') if side == "left" else order(t, 'data-area="3"', 'id="tall"'),
               f"a tall shape dropped at {x}, {y} is not in the {side} area: {t}")
        expect(outline and all(abs(outline[k] - landed[k]) < 3 for k in ("x", "y", "width", "height")), f"a tall shape dragged to {x}, {y}: the outline {outline} is not where it landed: {landed}")
        page.evaluate("(t) => SlideEditor.internal.setText(t, true)", with_tall)
        page.wait_for_timeout(200)
    page.evaluate("(t) => SlideEditor.internal.setText(t, true)", original_after_typing)
    page.wait_for_timeout(200)
    # Any area takes anything: dragged just under the heading it goes in the title's area, after the heading.
    heading = page.locator("body > .reveal .slides section.present h2").bounding_box()
    drag("#pl", (heading["x"] + heading["width"] / 2, heading["y"] + heading["height"] + 4))
    t = text()
    expect(order(t, 'data-area="1"', "<h2", 'id="pl"', 'data-area="2"'), f"a paragraph dragged under the heading did not go into its area: {t}")
    # Drawn there: across the slide, over both columns, also when the left column runs on into the right.
    for linked in (False, True):
        if linked:
            page.evaluate("SlideEditor.internal.setText(SlideEditor.internal.text().replace('<div data-area=\"2\"', '<div data-area=\"2\" data-continues=\"3\"'), true)")
            page.wait_for_timeout(300)
        pl, pr, head = at("#pl"), at("#pr"), at("h2")
        expect(head["y"] + head["height"] <= pl["y"] + 1 and pl["y"] + pl["height"] <= pr["y"] + 1 and abs(pl["x"] - head["x"]) < 3,
               f"a second thing in the area over the columns is not between the heading and the columns (linked {linked}): {head} {pl} {pr}")
        shot(f"over-columns-{'linked' if linked else 'plain'}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(250)
    page.keyboard.press("Control+z")
    page.wait_for_timeout(250)
    # Ctrl+Shift+A places it by hand: outside the areas, after them; the left area stays, empty; dropped then onto
    # the right column it stays by hand (a drag never changes the mode). Ctrl+Z twice puts it back.
    pl = page.locator("body > .reveal .slides section.present #pl").bounding_box()
    page.mouse.click(pl["x"] + pl["width"] / 2, pl["y"] + pl["height"] / 2)
    if page.evaluate("SlideEditor.state().typing"):  # (a second click types: Esc back to it selected)
        page.keyboard.press("Escape")
    page.keyboard.press("Control+Shift+A")
    page.wait_for_timeout(250)
    target = page.locator("body > .reveal .slides section.present #pr").bounding_box()
    drag("#pl", (target["x"] + target["width"] / 2, target["y"] + target["height"] + 30))
    t = text()
    line = next((l for l in t.splitlines() if 'id="pl"' in l), "")
    expect("position:absolute" in line and '<div data-area="2"></div>' in t and order(t, 'data-area="3"', 'id="pr"', 'id="pl"'),
           f"a paragraph placed by hand did not leave its area for after the areas, or dropped on the right column it left Manual: {t}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(250)
    # (the Manual and Auto buttons under it, as for any thing: shown for a thing in an area too)
    expect(page.locator(".edit-box:not(.also) .edit-mode:not([hidden]) button").count() == 2, "the Manual and Auto buttons are not under a paragraph of an area")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(250)
    t = text()
    expect(order(t, 'data-area="2"', 'id="pl"', 'data-area="3"') and "position:absolute" not in t,
           f"Ctrl+Z did not put the paragraph back in its area: {t}")
    # Choosing a layout keeps each thing in the area of its number (Benjamin, 2026-12-22): of two columns into one the
    # third area's things go last in the second; Ctrl+Z brings the columns back as one step; one column into two keeps
    # everything in the second area and the third is empty.
    before = text()
    page.evaluate("SlideEditor.host.setLayout('plain')")
    page.wait_for_timeout(300)
    t = text()
    expect('data-layout="plain 7e55"' in t and "class=" not in t.splitlines()[0] and 'data-area="3"' not in t
           and order(t, 'data-area="1"', "<h2>", 'data-area="2"', 'id="pl"', 'id="pr"'),
           f"two columns into plain did not join the columns in order in the body: {t}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(250)
    expect(text() == before, f"Ctrl+Z after choosing a layout did not bring the slide back as it was: {text()}")
    page.evaluate("SlideEditor.host.setLayout('plain')")
    page.wait_for_timeout(200)
    page.evaluate("SlideEditor.host.setLayout('two-col')")
    page.wait_for_timeout(300)
    t = text()
    expect(t.splitlines()[0].startswith(f'<section id="{ids["columns"]}" class="two-col" data-layout="two-col ')
           and order(t, 'data-area="2"', 'id="pl"', 'id="pr"', '<div data-area="3"></div>'),
           f"one column into two did not keep everything in the first: {t}")
    # Any area takes anything: the library's Film, whose second area was a picture's, has the paragraphs there.
    page.evaluate("SlideEditor.host.setLayout('film')")
    page.wait_for_timeout(300)
    t = text()
    expect(order(t, 'data-area="1"', "<h2>", 'data-area="2"', 'id="pl"', 'id="pr"'), f"the second area's things are not in Film's second area: {t}")
    shot("relayout")
    page.keyboard.press("Control+z")
    page.keyboard.press("Control+z")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)
    expect(text() == before, f"three Ctrl+Z did not bring the two columns back: {text()}")
    # Right-click → Move to area ▸: the other areas, its own greyed; one step, Ctrl+Z back.
    page.locator("body > .reveal .slides section.present #pl").click(button="right")
    page.locator('.mb-menu.mb-context .mb-item[data-label="Placement"]').hover()
    page.locator('.mb-menu[data-depth="1"] .mb-item[data-label="Move to area"]').hover()
    title_on = page.locator('.mb-menu[data-depth="2"] .mb-item[data-label^="Area 1"]').get_attribute("aria-disabled") != "true"
    here_off = page.locator('.mb-menu[data-depth="2"] .mb-item[data-label^="Area 2"]').get_attribute("aria-disabled") == "true"
    page.locator('.mb-menu[data-depth="2"] .mb-item[data-label="Area 3"]').click()
    page.wait_for_timeout(300)
    t = text()
    expect(title_on and here_off and '<div data-area="2"></div>' in t and order(t, 'data-area="3"', 'id="pr"', 'id="pl"'),
           f"Move to area ▸ Area 3 did not put the paragraph last in the right area (title offered {title_on}, own greyed {here_off}): {t}")
    expect(page.evaluate("SlideEditor.state().selected") == "p", "the moved paragraph is not still selected")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(250)
    expect(order(text(), 'data-area="2"', 'id="pl"', 'data-area="3"'), f"Ctrl+Z did not bring it back from Move to area: {text()}")
    # The arrow keys keep it in its area: → in two columns moves nothing across.
    page.locator("body > .reveal .slides section.present #pl").click()
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(200)
    expect(order(text(), 'data-area="2"', 'id="pl"', 'data-area="3"'), f"an arrow key moved the paragraph to another area: {text()}")
    page.keyboard.press("Escape")
    # A new thing the layout places (Preferences → New things are → Auto) goes in an area.
    page.evaluate("SlideCore.prefs()['editor.new-things'] = 'auto'")
    page.locator("body > .reveal .slides section.present #pr").click()
    page.keyboard.press("Escape")
    page.keyboard.press("Alt+N")
    page.locator('.tb-menu [data-item="text"]').click()
    page.keyboard.type("Hello box")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.wait_for_timeout(250)
    t = text()
    inside = re.search(r'<div data-area="(\w+)">\n(?:    .*\n)*?    <div class="el el-text"><p>Hello box</p></div>', t)
    expect(inside is not None and "data-in-area" not in t, f"a new text the layout places is not in an area: {t}")
    # Saving writes what the editor shows.
    page.keyboard.press("Control+s")
    page.wait_for_timeout(600)
    with open(os.path.join(work, "slides", "areas", "columns", "slide.html"), encoding="utf-8") as f:
        on_disk = f.read()
    expect(on_disk == text(), f"the saved file is not the editor's text: {on_disk!r}")

    # An area with a box of its own: drawn there, typing keeps the box.
    open_slide("boxed")
    original = BOXED.format(id=ids["boxed"])
    expect(text() == original, f"opening a slide with a boxed area changed its text: {text()!r}")
    b = page.evaluate("""() => { const s = document.querySelector('body > .reveal .slides section.present'), r = s.getBoundingClientRect(), k = r.width / 1280;
              const e = s.querySelector('#pb').getBoundingClientRect(); return [(e.x - r.x) / k, (e.y - r.y) / k, e.width / k, e.height / k].map(Math.round); }""")
    expect(b == [600, 300, 400, 200], f"the boxed area's one thing is not drawn in the area's box: {b}")
    page.locator("body > .reveal .slides section.present #pb").click()
    page.locator("body > .reveal .slides section.present #pb").click()
    page.keyboard.press("End")
    page.keyboard.type("!")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    t = text()
    expect('<div data-area="2" style="left:600px; top:300px; width:400px; height:200px">' in t and "In a box!" in t
           and order(t, 'data-area="2"', 'id="pb"'), f"typing in a boxed area's thing lost the box or the area: {t}")
    shot("boxed")
    # Overflow: a list past the body's bottom is marked red with its menu; nothing changes by itself.
    open_slide("long")
    marks = page.locator("body > .reveal .slides section.present .edit-overflow")
    expect(marks.count() == 1 and text() == LONG.format(id=ids["long"]), f"a list running past the body is not marked once, or the file changed: {marks.count()}")
    shot("overflow")
    page.locator(".edit-overflow-button").click()
    expect(page.locator(".edit-overflow-menu .edit-overflow-item").count() == 2, "the overflow menu does not offer Fit text and Continue on a new slide")
    page.keyboard.press("Escape")
    page.wait_for_timeout(100)
    expect(page.locator(".edit-overflow-menu").count() == 0 and marks.count() == 1, "Esc did not close only the overflow menu")
    # Fit text: a size of its own in the file, the mark gone; Ctrl+Z takes it back.
    page.locator(".edit-overflow-button").click()
    page.locator(".edit-overflow-menu .edit-overflow-item", has_text="Fit text").click()
    page.wait_for_timeout(300)
    t = text()
    expect(re.search(r'<ul style="font-size:\d+px">', t) is not None and marks.count() == 0, f"Fit text did not give the list a size of its own that fits: {t[:300]} / {marks.count()}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)
    expect(text() == LONG.format(id=ids["long"]) and marks.count() == 1, "Ctrl+Z after Fit text did not bring the list and its mark back")
    # Continue on a new slide: the list split between its items, the rest on a copy right after, same title and layout.
    page.locator(".edit-overflow-button").click()
    page.locator(".edit-overflow-menu .edit-overflow-item", has_text="Continue").click()
    page.wait_for_timeout(1500)
    after = deck.load("areas")
    files = [re.sub(r"/slide\.html$", "", s.get("slide") or "") for s in after["outline"]]
    expect(len(files) == 7 and files[2] == "areas/long" and files[3] not in ("areas/long", "areas/tall"), f"Continue did not put a new slide right after: {files}")
    if len(files) == 7:
        with open(os.path.join(work, "slides", files[2], "slide.html"), encoding="utf-8") as f:
            kept = f.read()
        with open(os.path.join(work, "slides", files[3], "slide.html"), encoding="utf-8") as f:
            went = f.read()
        kept_items = re.findall(r"Item number (\d+)", kept)
        went_items = re.findall(r"Item number (\d+)", went)
        expect(kept_items and went_items and kept_items + went_items == [str(n) for n in range(14)],
               f"the list was not split between its items in order: {kept_items} / {went_items}")
        expect("<h2>Long</h2>" in went and 'data-layout="plain 7e55"' in went and f'id="{ids["long"]}"' not in went,  # (its own id)
               f"the new slide does not have the same title and layout, or kept the old id: {went}")
        # (A new slide, not a copy (Benjamin, 2026-12-10): no data-copy-of, and Used in does not list it among the copies.)
        listed = [c["slide"] for c in uses.copies(files[2])] + [c["slide"] for c in uses.copies(files[3])]
        expect("data-copy-of" not in went and files[3] not in listed and files[2] not in listed, f"the continued slide says or is listed as a copy: {listed} {went[:200]}")
    expect(marks.count() == 0, "the new slide still runs over")
    # In two columns only the column that runs over is marked.
    open_slide("tall")
    expect(page.locator(".edit-overflow-button").count() == 1 and page.locator(".edit-overflow-button").get_attribute("data-area") == "2",
           "in two columns the long left column is not the only one marked")
    # Linked areas (Benjamin, 2026-12-22): the first whole thing that runs over the left column and every one after it go
    # on in the right, before its own things, in order, no list split; only on the page (the file keeps each in the area
    # it was written in), and nothing is marked as running over.
    # (first the slide list's picture of a linked slide not opened yet: drawn the same way)
    open_slide("columns")
    small = page.evaluate("""() => { const s = [...document.querySelectorAll('.ws-thumb section')].find((e) => e.querySelector('#part-0')), r = s.getBoundingClientRect();
              return [...s.querySelectorAll('.el[id]')].map((e) => [e.id, (e.getBoundingClientRect().x - r.x) / r.width > 0.47]); }""")
    expect([on for _id, on in small] == [False, False, False, True, True] or [on for _id, on in small] == [False, False, True, True, True], f"the slide list's picture of a linked slide not opened yet does not send on what runs over: {small}")
    open_slide("linked")
    original = LINKED.format(id=ids["linked"], version=linked_version)
    parts = [f"part-{k}" for k in range(4)] + ["own"]
    # (every thing with its column, in the order they are read: down the left, then down the right)
    spread = lambda: page.evaluate("""() => { const s = document.querySelector('body > .reveal .slides section.present'), r = s.getBoundingClientRect(), k = r.width / 1280;
              const at = [...s.querySelectorAll('.el[id]')].map((e) => { const b = e.getBoundingClientRect(); return { id: e.id, right: (b.x - r.x) / k > 600, top: (b.y - r.y) / k, bottom: (b.bottom - r.y) / k, items: e.querySelectorAll('li').length }; });
              return at.sort((a, b) => a.right - b.right || a.top - b.top); }""")  # noqa: E731

    def whole(where, limit=690):
        got = spread()
        lefts, rights = [g["id"] for g in got if not g["right"]], [g["id"] for g in got if g["right"]]
        expect(len(lefts) >= 2 and len(rights) >= 2 and lefts + rights == parts, f"{where}: what runs over did not go on in the right column in order: {lefts} / {rights}")
        expect(all(g["items"] == 3 for g in got if g["id"] != "own"), f"{where}: a list was split: {got}")
        expect(all(g["bottom"] <= limit for g in got) and all(-0.5 < b["top"] - a["bottom"] < 60 for a, b in zip(got, got[1:]) if a["right"] == b["right"]),
               f"{where}: a column runs over, or its things do not stand one under another: {got}")
        return lefts, rights
    lefts, rights = whole("the editor")
    expect(text() == original and page.locator(".edit-overflow").count() == 0, "a linked slide changed on opening, or was marked as running over")
    shot("linked")
    # What went on comes back when there is room: the first list deleted, one more fits on the left; Ctrl+Z.
    page.evaluate("SlideEditor.host.select(SlideEditor.host.things().find((t) => t.id === 'part-0'))")
    page.keyboard.press("Delete")
    page.wait_for_timeout(400)
    back = [g["id"] for g in spread() if not g["right"]]
    expect(rights[0] in back and "part-0" not in text(), f"a thing deleted on the left did not let the next come back from the right: {back}, before {lefts}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(400)
    expect(text() == original and [g["id"] for g in spread() if not g["right"]] == lefts, "Ctrl+Z did not put the columns back")
    # Dragged in linked columns: the outline stands where the thing lands, and the columns stay stacked, with no hole
    # where it was and nothing on top of another, while it is held and after the drop.
    origin = page.evaluate("(() => { const r = document.querySelector('body > .reveal .slides section.present').getBoundingClientRect(); return { x: r.x, y: r.y, k: r.width / 1280 }; })()")

    def stacked(got):
        return all(-0.5 < b["top"] - a["bottom"] < 60 for a, b in zip(got, got[1:]) if a["right"] == b["right"])
    for sel, x, y in (("#own", 200, 160), ("#part-0", 200, 420), ("#part-0", 900, 640), ("#part-1", 300, 170), ("#own", 640, 660), ("#part-3", 820, 200), ("#part-0", 260, 200)):
        def held():
            page.wait_for_timeout(250)
            others = page.evaluate(f"""() => {{ const s = document.querySelector('body > .reveal .slides section.present'), r = s.getBoundingClientRect(), k = r.width / 1280;
                const at = [...s.querySelectorAll('.el[id]:not({sel}), .el.edit-standin')].map((e) => {{ const b = e.getBoundingClientRect(); return {{ right: (b.x - r.x) / k > 600, top: (b.y - r.y) / k, bottom: (b.bottom - r.y) / k }}; }});
                return at.sort((a, b) => a.right - b.right || a.top - b.top); }}""")
            return at(".edit-slot.on"), others
        outline, others = drag(sel, (origin["x"] + x * origin["k"], origin["y"] + y * origin["k"]), held=held)
        landed = at(sel)
        expect(outline and all(abs(outline[k] - landed[k]) < 3 for k in ("x", "y", "width", "height")), f"{sel} dragged to {x}, {y} in linked columns: the outline {outline} is not where it landed {landed}")
        expect(stacked(others), f"{sel} held at {x}, {y}: the columns are not stacked: {others}")
        expect(stacked(spread()) and page.locator(".edit-standin, .edit-slot").count() == 0, f"{sel} dropped at {x}, {y}: the columns are not stacked: {spread()}")
        if text() != original:
            page.keyboard.press("Control+z")
            page.wait_for_timeout(400)
        expect(text() == original, f"Ctrl+Z after dragging {sel} to {x}, {y} did not bring the slide back")
    # In the viewer the same.
    page.goto(f"{base}/presentations/areas/#{ids['linked']}")
    page.wait_for_selector("html.deck-ready")
    page.wait_for_timeout(500)
    expect(whole("the viewer") == (lefts, rights), "the viewer does not break the columns where the editor does")
    linked_has = page.evaluate("!!window.SlideFlow")
    page.goto(f"{base}/presentations/check/")
    page.wait_for_selector("html.deck-ready")
    expect(linked_has and not page.evaluate("!!window.SlideFlow"), "theme/flow.js is not loaded for linked areas, or is loaded by a talk without any")
    # The divider dragged in the layout editor and saved as a layout of one's own, which the slide takes: both columns get
    # boxes (data-box), the link stays in the file, and what runs over still goes on in the right column's box, whole and in order, in the editor
    # and the viewer (theme/deck.js flow() with boxed areas).
    open_slide("linked")
    page.locator('.sp-rail [data-panel="layout"]').click()
    page.locator(".lp-edit").click()
    page.wait_for_selector('.lp-box[data-area="2"] .lp-edge.r')
    r = page.locator('.lp-box[data-area="2"] .lp-edge.r').bounding_box()
    x, y = r["x"] + r["width"] / 2, r["y"] + r["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 60, y, steps=6)
    page.mouse.up()
    page.wait_for_timeout(300)
    page.locator(".lp-save-new").click()
    page.locator("dialog.core-ask input[name=label]").fill("Linked columns")
    page.keyboard.press("Enter")
    page.wait_for_function("document.querySelector('.reveal .slides section.present.linked-columns')", timeout=8000)
    page.wait_for_timeout(1500)
    t = text()
    expect(re.search(r'<div data-area="2" data-continues="3" data-box="[^"]+">', t) is not None or re.search(r'<div data-area="2" data-box="[^"]+" data-continues="3">', t) is not None,
           f"the dragged linked column lost its link or got no box: {t}")
    page.locator('.sp-rail [data-panel="layout"]').click()
    page.wait_for_timeout(500)
    boxed = whole("with boxes")
    expect(page.locator(".edit-overflow").count() == 0, "linked columns with boxes are marked as running over")
    shot("linked-boxed")
    page.goto(f"{base}/presentations/areas/#{ids['linked']}")
    page.wait_for_selector("html.deck-ready")
    page.wait_for_timeout(500)
    expect(whole("the viewer with boxes") == boxed, "the viewer does not break the boxed columns where the editor does")
    # Two columns' switch, the text running on into the right column: under the layouts to choose from and in the
    # Slide menu. It writes the link on the left area and moves nothing; the layout applied anew keeps it.
    open_slide("columns")
    was = text()
    page.locator('.edit-context [data-tool="layout"]').click()
    page.wait_for_selector('.edit-gallery-switches [data-tool="columns-flow"]')
    shot("switch")
    page.locator('.edit-gallery-switches [data-tool="columns-flow"]').click()
    fixture.until(lambda: "data-continues" in text(), 4)
    t = text()
    expect(re.sub(r' data-continues="3"', "", t) == was and '<div data-area="2" data-continues="3">' in t and page.locator(".edit-gallery").count() == 0,
           f"the switch did not write the link on the left column alone: {t}")
    page.evaluate("SlideEditor.internal.applyLayout('two-col')")
    page.wait_for_timeout(300)
    expect('data-continues="3"' in text(), "Two columns applied anew lost its switch")
    moved = areas.relayout(t, "two-col", layouts)
    expect('<div data-area="2" data-continues="3"' in moved, f"Apply to all lost the switch: {moved}")
    # Statement's first area takes a heading: the heading is the statement, large and in the middle, the two columns in its
    # second area. The same for Apply to all (areas.relayout).
    page.evaluate("SlideEditor.host.setLayout('statement')")
    page.wait_for_timeout(300)
    s = text()
    expect(order(s, 'data-area="1"', "<h2", 'data-area="2"', 'id="pl"', 'id="pr"') and "data-continues" not in s, f"Statement did not take the heading, the rest under it: {s}")
    shot("statement")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)
    s = areas.relayout(t, "statement", layouts)
    expect(order(s, 'data-area="1"', "<h2", 'data-area="2"', 'id="pl"', 'id="pr"'), f"Apply to all with Statement: {s}")
    # The rule itself, the editor and the server alike: a layout whose heading area is its third. The heading goes there,
    # before what came by number; what else was in the first stays in the first; written out of order, the areas still
    # count in the layout's order; a thing placed by hand stays as it was, after the areas.
    mixed = ('<section id="columns" class="two-col" data-layout="two-col x">\n  <div data-area="3">\n    <div class="el el-text" id="r1"><p>R1</p></div>\n  </div>\n'
             '  <div data-area="1">\n    <div class="el el-text" id="h1"><h2>H</h2></div>\n    <div class="el el-text" id="h2"><p>Under it</p></div>\n  </div>\n'
             '  <div data-area="2">\n    <div class="el el-text" id="l1"><p>L1</p></div>\n    <div class="el el-text" id="l2"><p>L2</p></div>\n  </div>\n'
             '  <div class="el el-text" id="free" style="position:absolute; left:700px; top:500px"><p>By hand</p></div>\n</section>\n')
    marks = lambda s: re.findall(r'data-area="(\w+)"|id="(h1|h2|l1|l2|r1|free)"', s)  # noqa: E731
    flat = lambda s: [a or b for a, b in marks(s)]  # noqa: E731
    want = {"low": ["1", "h2", "2", "l1", "l2", "3", "h1", "r1", "free"], "pair": ["1", "h1", "h2", "2", "l1", "l2", "r1", "free"], "plain": ["1", "h1", "h2", "2", "l1", "l2", "r1", "free"]}
    for name, wanted in want.items():
        s = areas.relayout(mixed, name, dict(layouts, **{n: deck.areas_numbered(d) for n, d in EXTRA.items()}))
        expect(flat(s) == wanted and 'style="position:absolute; left:700px; top:500px"' in s, f"{name} on the server: {flat(s)}, not {wanted}")
    with open(os.path.join(work, "slides", "areas", "columns", "slide.html"), encoding="utf-8") as f:
        kept_file = f.read()
    with open(os.path.join(work, "slides", "areas", "columns", "slide.html"), "w", encoding="utf-8") as f:
        f.write(mixed)
    open_slide("columns")
    for name, wanted in want.items():
        page.evaluate(f"SlideEditor.host.setLayout('{name}')")
        page.wait_for_timeout(250)
        s = text()
        expect(flat(s) == wanted and 'style="position:absolute; left:700px; top:500px"' in s, f"{name} in the editor: {flat(s)}, not {wanted}")
        page.keyboard.press("Control+z")
        page.wait_for_timeout(250)
        expect(text() == mixed, f"one Ctrl+Z did not take {name} back: {text()}")
    with open(os.path.join(work, "slides", "areas", "columns", "slide.html"), "w", encoding="utf-8") as f:
        f.write(kept_file)
    open_slide("columns")
    page.evaluate("SlideEditor.host.setLayout('plain')")
    page.wait_for_timeout(300)
    t = text()
    expect("data-continues" not in t and 'data-layout="plain ' in t, f"another layout kept the link: {t}")
    listed = [s.get("slide") for s in deck.load("areas")["outline"]]
    page.keyboard.press("Control+z")
    page.wait_for_timeout(500)
    # (The one Undo takes back whichever came last: choosing the layout, not the slide list's older Continue,
    # which the list keeps across reloads; setLayout once left the slide's change unstamped.)
    expect('data-layout="two-col ' in text() and [s.get("slide") for s in deck.load("areas")["outline"]] == listed,
           f"Ctrl+Z after choosing a layout did not take the layout back, or changed the slide list: {listed} → {[s.get('slide') for s in deck.load('areas')['outline']]}")
    # A list taller than its column stays there and runs over, marked on that column; the paragraph after it goes on in the
    # right. Continue on a new slide, asked for, breaks the list where the column runs over: the rest and the paragraph
    # go to a copy right after, still linked.
    open_slide("long-linked")
    marks = page.locator("body > .reveal .slides section.present .edit-overflow")
    got = spread()
    expect([(g["id"], g["right"]) for g in got] == [("steps", False), ("after", True)] and got[0]["items"] == 16 and got[0]["bottom"] > 690, f"a list taller than its column did not stay whole, the paragraph after it going on: {got}")
    expect(marks.count() == 1 and page.locator(".edit-overflow-button").get_attribute("data-area") == "2",
           f"a list taller than its linked column is not marked once, on that column: {marks.count()}")
    shot("linked-tall")
    page.locator(".edit-overflow-button").click()
    cont = page.locator(".edit-overflow-menu .edit-overflow-item", has_text="Continue")
    expect(cont.count() == 1 and not cont.is_disabled(), "Continue on a new slide is not offered for linked areas")
    cont.click()
    page.wait_for_timeout(1500)
    after = deck.load("areas")
    files = [re.sub(r"/slide\.html$", "", s.get("slide") or "") for s in after["outline"]]
    expect(len(files) == 8 and files[6] == "areas/long-linked" and files[7] != "areas/long-linked", f"Continue did not put a new slide right after the linked one: {files}")
    if len(files) == 8:
        with open(os.path.join(work, "slides", files[6], "slide.html"), encoding="utf-8") as f:
            kept = f.read()
        with open(os.path.join(work, "slides", files[7], "slide.html"), encoding="utf-8") as f:
            went = f.read()
        kept_steps = re.findall(r"Step (\d+)", kept)
        went_steps = re.findall(r"Step (\d+)", went)
        expect(kept_steps and went_steps and kept_steps + went_steps == [str(n) for n in range(16)], f"the linked list was not broken in order where its column runs over: {kept_steps} / {went_steps}")
        expect("After the steps" in went and "After the steps" not in kept, "the paragraph after the list did not go with the rest")
        expect("<h2>Long linked</h2>" in went and '<div data-area="2" data-continues="3">' in went and f'id="{ids["long-linked"]}"' not in went,
               f"the new slide is not linked with the same title, or kept the old id: {went}")
    shot("linked-continued")
    expect(marks.count() == 0, "the linked slide still runs over after Continue")
    return fixture.report()  # (the copy validated as the session closes)


if __name__ == "__main__":
    sys.exit(main())
