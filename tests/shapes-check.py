#!/usr/bin/env python3
"""More shapes (review item 20), on a throw-away copy of the library:
- every kind written by hand with only its settings is drawn (its outline fills its box: touches all four sides),
  in the editor and in the viewer, the older kinds pixel for pixel as before (the same markup);
- Insert ▸ Shape (the row's and the menu bar's) and Change the shape list every kind with its picture, the row's in two columns;
- a star drawn by dragging on the slide; the shape changed to a heart from the floating list; the library valid;
- a shape's words in several looks; a gradient, a shadow and soft edges from the row, each one step, drawn in the editor
  and the viewer, and a text box's written by hand;
- a picture fill from Fill ▸ Picture… (stored beside the slide, one step, drawn covering the shape in the editor and the
  viewer), taken away by Picture fill ▸ None and by a colour; a picture dropped on a selected shape stays a picture;
- a shape's corner handle: free without Shift, in proportion with it; drawn at its live size mid-drag, as after the drop;
- a freeform shape drawn by its corners (Insert ▸ Line or arrow ▸ Freeform shape), its data-path, one Ctrl+Z.

usage: shapes-check.py [--shots DIR]
"""
import base64
import os
import re
import subprocess
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)

KINDS = ["rect", "rounded", "ellipse", "triangle", "right-triangle", "diamond", "parallelogram", "trapezoid", "pentagon", "hexagon", "octagon",
         "star", "star-6", "plus", "heart", "arrow", "arrow-left", "arrow-up", "arrow-down", "arrow-left-right", "chevron", "pointed-box", "callout"]


def slide(id_):
    parts = []
    for k, kind in enumerate(KINDS):
        x, y = 40 + (k % 6) * 205, 120 + (k // 6) * 150
        parts.append(f'  <div class="el el-shape" id="s-{kind}" style="position:absolute; left:{x}px; top:{y}px; width:180px; height:120px">'
                     f'<svg class="shape" data-shape="{kind}" data-fill="panel" aria-hidden="true"></svg></div>')
    parts.append('  <div class="el el-text" id="tb1" data-fill="panel" data-shadow="0 4 12 #000000 35%" data-soft-edge="8" style="position:absolute; left:1050px; top:600px; width:200px"><p>Boxed</p></div>')
    parts.append('  <div class="el el-line" id="l1" style="position:absolute; left:600px; top:40px; width:400px; height:24px">'
                 '<svg class="shape" data-shape="arrow-line" data-from="0.03,0.5" data-to="0.97,0.5" aria-hidden="true"></svg></div>')
    return f'<section id="{id_}">\n  <div class="el el-text"><h2>Shapes</h2></div>\n' + "\n".join(parts) + "\n</section>\n"


def thing(text, ident):
    """The lines of the thing with id `ident` in a slide's text: its wrapper's line to its </div> (the editor writes a
    shape's <svg> on a line of its own inside its wrapper); "" when there is none."""
    lines = text.splitlines()
    at = next((k for k, line in enumerate(lines) if f'id="{ident}"' in line), None)
    if at is None:
        return ""
    end = next((k for k in range(at, len(lines)) if lines[k].rstrip().endswith("</div>")), at)
    return "\n".join(lines[at:end + 1])


# Each shape's outline against its box, in page px: how far each side is from touching (0 when it fills the box).
# The outline's own box (getBBox, without the stroke) against the svg's viewBox: getBoundingClientRect on the
# geometry differs by browser (Firefox counts the stroke and a polygon's mitred corners, Chromium does not).
GAPS = """() => [...document.querySelectorAll('.reveal .slides section.present .el[id^="s-"] > svg.shape')].map((s) => {
  const g = s.querySelector('.geom'), v = s.viewBox.baseVal, id = s.parentElement.id;
  if (!g || !v || !v.width) return [id, 99];
  const r = g.getBBox(), k = s.getBoundingClientRect().width / v.width;
  return [id, Math.max(Math.abs(r.x - v.x), Math.abs(r.y - v.y), Math.abs(r.x + r.width - v.x - v.width), Math.abs(r.y + r.height - v.y - v.height)) * k];
})"""


def main():
    s = fixture.session(slides={"shapes/all": slide("{id}")}, talks={"shapes": {"title": "Shapes", "theme": {"name": "generic"}, "outline": [{"slide": "shapes/all"}]}},
                        viewport=(1500, 900), timeout=8000)
    page = s.page

    # The viewer draws every kind from its settings alone.
    s.goto("/presentations/shapes/", ".reveal .slides section.present svg.shape .geom", 400)
    gaps = page.evaluate(GAPS)
    bad = [(i, round(g, 1)) for i, g in gaps if g > 1.5]
    expect(len(gaps) == len(KINDS) and not bad, f"in the viewer, shapes not filling their box: {bad} (of {len(gaps)})")
    s.shot("shapes-viewer")

    # The editor too; the older kinds' markup as before.
    s.goto("/editor/?talk=shapes", ".reveal .slides section.present svg.shape .geom", 600)
    gaps = page.evaluate(GAPS)
    bad = [(i, round(g, 1)) for i, g in gaps if g > 1.5]
    expect(len(gaps) == len(KINDS) and not bad, f"in the editor, shapes not filling their box: {bad}")
    old = page.evaluate("""() => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      s.setAttribute('style', 'width:260px; height:140px'); const out = {};
      for (const k of ['rect', 'triangle', 'arrow', 'callout', 'ellipse']) { s.setAttribute('data-shape', k); out[k] = SlideShapes.geometry(s).inner.split('<text')[0]; }
      return out; }""")
    expect(old["triangle"].startswith('<polygon class="geom" points="130,0 260,140 0,140"')
           and old["arrow"].startswith('<polygon class="geom" points="0,42 161.2,42 161.2,0 260,70 161.2,140 161.2,98 0,98"')
           and old["rect"].startswith('<rect class="geom" x="0" y="0" width="260" height="140" style=')
           and old["ellipse"].startswith('<ellipse class="geom" cx="130" cy="70" rx="130" ry="70"'),
           f"the older kinds are not drawn as before: {old}")

    # The row's Insert ▸ Shape: every kind with its picture, in two columns.
    page.keyboard.press("Escape")
    page.click('[data-tool="ins-shape"]')
    page.wait_for_timeout(300)
    menu = page.evaluate("""() => { const m = document.querySelector('.tb-menu'); return { items: [...m.querySelectorAll('[data-item]')].map((b) => [b.dataset.item, !!b.querySelector('svg .geom, svg polygon, svg rect, svg ellipse, svg path')]),
      columns: getComputedStyle(m).gridTemplateColumns.split(' ').length }; }""")
    expect([i for i, _ in menu["items"]] == ["shape-" + k for k in KINDS] and all(pic for _, pic in menu["items"]) and menu["columns"] == 2,
           f"Insert ▸ Shape lists {menu}")
    s.shot("shapes-menu")

    # A star drawn by dragging.
    page.click('.tb-menu [data-item="shape-star"]')
    page.wait_for_timeout(200)
    sec = page.locator(".reveal .slides section.present").bounding_box()
    k = sec["width"] / 1280
    page.mouse.move(sec["x"] + 1000 * k, sec["y"] + 560 * k)
    page.mouse.down()
    page.mouse.move(sec["x"] + 1150 * k, sec["y"] + 690 * k, steps=6)
    page.mouse.up()
    page.wait_for_timeout(500)
    t = page.evaluate("SlideEditor.internal.text()")
    expect(t.count('data-shape="star"') == 2, f"a star drawn by dragging: {t.count('data-shape=\"star\"')} stars in the file")

    # Change the shape (the row's list) to a heart.
    page.click('[data-tool="shape-kind"]') if page.locator('[data-tool="shape-kind"]').count() else None
    page.wait_for_timeout(300)
    kinds = page.evaluate("[...document.querySelectorAll('.tb-menu [data-item^=\"kind-\"]')].map((b) => b.dataset.item)")
    expect(len(kinds) == len(KINDS), f"Change the shape lists {len(kinds)} kinds")
    if kinds:
        page.click('.tb-menu [data-item="kind-heart"]')
        page.wait_for_timeout(400)
    t = page.evaluate("SlideEditor.internal.text()")
    expect(t.count('data-shape="heart"') == 2 and "<path class=\"geom\"" in t, "the drawn star did not become a heart")

    # The menu bar's Insert → Shape has the pictures too.
    page.keyboard.press("Escape")
    page.click('[data-menu="Insert"]')
    page.wait_for_timeout(200)
    page.locator('.mb-item[data-label="Shape"]').first.hover()
    page.wait_for_timeout(300)
    pics = page.evaluate("[...document.querySelectorAll('.mb-item[data-label=\"Heart\"], .mb-item[data-label=\"Diamond\"]')].map((b) => !!b.querySelector('.mb-icon svg *'))")
    expect(pics == [True, True] or sorted(pics) == [True, True], f"the menu bar's Shape list: pictures {pics}")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")

    # Words on a line: selected, a letter typed opens the field at the line's middle; Esc keeps them, drawn
    # level at the middle; moved with the line; one Ctrl+Z; an elbow's at the middle of its length.
    mid = """() => { const s = document.querySelector('.reveal .slides section.present #l1'), g = s.querySelector('.geom').getBoundingClientRect(),
      t = s.querySelector('text.line-label'); if (!t) return null; const r = t.getBoundingClientRect();
      return [r.left + r.width / 2 - (g.left + g.width / 2), r.top + r.height / 2 - (g.top + g.height / 2), r.width]; }"""
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    b = page.locator(".reveal .slides section.present #l1 .geom").bounding_box()
    page.mouse.click(b["x"] + b["width"] * 0.3, b["y"] + b["height"] / 2)
    page.wait_for_timeout(300)
    expect(page.evaluate("SlideToolbar.kindOf()") == "line" and page.locator('[data-tool="shape-text"]').count() == 1, "a line selected has no Text on the line in the row")
    page.keyboard.type("Ye")
    page.wait_for_timeout(150)
    field = page.locator(".tb-line-text").bounding_box() if page.locator(".tb-line-text").count() else None
    expect(field is not None and abs(field["x"] + field["width"] / 2 - (b["x"] + b["width"] / 2)) < 3, f"the field for a line's words is not at its middle: {field} vs {b}")
    page.keyboard.type("s")
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)
    t = page.evaluate("SlideEditor.internal.text()")
    m = page.evaluate(mid)
    expect('id="l1"' in t and 'data-text="Yes"' in t and m is not None and abs(m[0]) < 2 and abs(m[1]) < 3 and m[2] > 20,
           f"the line's words: data-text {'data-text=\"Yes\"' in t}, off the middle by {m}")
    for _ in range(5):
        page.keyboard.press("Shift+ArrowDown")
    page.wait_for_timeout(500)
    m = page.evaluate(mid)
    expect(m is not None and abs(m[0]) < 2 and abs(m[1]) < 3, f"after moving the line its words are off its middle by {m}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(400)
    page.keyboard.press("Control+z")
    page.wait_for_timeout(500)
    expect('data-text="Yes"' not in page.evaluate("SlideEditor.internal.text()"), "Ctrl+Z after the move and the words leaves the words")
    page.keyboard.press("Control+y")
    page.wait_for_timeout(400)
    elbow = page.evaluate("""() => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      for (const [k, v] of [['data-shape', 'elbow'], ['data-from', '0,0'], ['data-to', '1,1'], ['data-text', 'Hi'], ['style', 'width:200px; height:100px']]) s.setAttribute(k, v);
      const m = SlideShapes.geometry(s).inner.match(/class="label line-label" x="([\\d.]+)" y="([\\d.]+)"/); return m && [+m[1], +m[2]]; }""")
    expect(elbow == [100, 50], f"an elbow's words are not at the middle of its length: {elbow}")
    plain = page.evaluate("""() => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      for (const [k, v] of [['data-shape', 'arrow-line'], ['style', 'width:200px; height:24px']]) s.setAttribute(k, v); return SlideShapes.geometry(s).inner.includes('<text'); }""")
    expect(plain is False, "a line without words draws a text")

    # Words that look different in part (2026-12-06): typed in a shape, a word made not bold (Ctrl+B), one italic (the
    # bar's Italic), one in the accent colour (the bar's Text colour), one a link (Ctrl+K); one step; drawn so.
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    b = page.locator(".reveal .slides section.present #s-rect .geom").bounding_box()
    page.mouse.click(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
    page.wait_for_timeout(300)
    page.keyboard.press("Enter")
    page.wait_for_timeout(300)
    bar = page.evaluate("[...document.querySelectorAll('.tb-shape-bar [data-tool]')].map((b) => b.dataset.tool)")
    expect(bar == ["bold", "italic", "underline", "strike", "colour", "link"], f"the shape's words have the text tools over them: {bar}")
    page.keyboard.type("Red and blue go")
    pick = """(word) => { const w = document.querySelector('.tb-shape-words'), walk = document.createTreeWalker(w, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) { const t = walk.currentNode, at = t.data.indexOf(word); if (at >= 0) { const r = document.createRange(); r.setStart(t, at); r.setEnd(t, at + word.length);
        getSelection().removeAllRanges(); getSelection().addRange(r); return true; } } return false; }"""
    page.evaluate(pick, "and")
    page.keyboard.press("Control+b")
    page.evaluate(pick, "blue")
    page.click('.tb-shape-bar [data-tool="italic"]')
    page.evaluate(pick, "Red")
    page.click('.tb-shape-bar [data-tool="colour"]')
    page.wait_for_timeout(300)
    page.click('.cp-picker .cp-swatch[title^="Accent"]')
    page.wait_for_timeout(200)
    page.evaluate(pick, "go")
    page.keyboard.press("Control+k")
    page.wait_for_selector(".ask-dialog .ask-input")
    page.fill(".ask-dialog .ask-input", "example.org")
    page.click(".ask-dialog .edit-done")
    page.wait_for_timeout(300)
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)
    t = page.evaluate("SlideEditor.internal.text()")
    row = thing(t, "s-rect")
    expect('data-weight="normal"' in row and "tone-accent" in row and "<i>blue</i>" in row and "</b>and<b>" in row and "https://example.org" in row,
           f"the words' looks are in data-text, data-weight normal and the bold words in <b>: {row[:400]!r}")
    drawn = page.evaluate("""() => { const t = document.querySelector('.reveal .slides section.present #s-rect text.label'); if (!t) return null;
      const w = (word) => { const n = [...t.querySelectorAll('tspan')].reverse().find((s) => s.textContent === word) || t; return getComputedStyle(n); };
      return { and: w('and').fontWeight, red: w('Red').fill, go: w('go').fontWeight, blue: w('blue').fontStyle, link: !!t.querySelector('a[href="https://example.org"]') }; }""")
    expect(drawn and int(drawn["and"]) < 600 and int(drawn["go"]) >= 600 and drawn["blue"] == "italic" and drawn["link"] and drawn["red"] == "rgb(37, 99, 235)",
           f"the shape draws its words' looks: {drawn}")
    page.keyboard.press("Enter")
    page.wait_for_timeout(300)
    again = page.evaluate("(() => { const w = document.querySelector('.tb-shape-words'); return w ? w.innerHTML : null; })()")
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    page.keyboard.press("Control+z")
    page.wait_for_timeout(400)
    undone = thing(page.evaluate("SlideEditor.internal.text()"), "s-rect")
    page.keyboard.press("Control+y")
    page.wait_for_timeout(400)
    expect(again is not None and "<i>" in again and "tone-accent" in again and "data-text" not in undone and page.evaluate("SlideEditor.internal.text()") == t,
           f"opened again the field shows the looks; Esc without a change adds no step, one Ctrl+Z takes the words: {again!r} {undone[:200]!r}")

    # A gradient, a shadow and soft edges (2026-12-06): the row's Gradient across, the Fill's colour its first, its second
    # colour from the picker, Shadow and Soft edges; each one step; drawn so (the gradient and the filter in the shape's
    # <defs>, a drop-shadow); a text box's written by hand drawn with a drop-shadow and a mask.
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    b = page.locator(".reveal .slides section.present #s-ellipse .geom").bounding_box()
    page.mouse.click(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
    page.wait_for_timeout(300)
    ellipse = lambda: thing(page.evaluate("SlideEditor.internal.text()"), "s-ellipse")  # noqa: E731

    def choose(tool, item):
        page.click(f'[data-tool="{tool}"]')
        page.wait_for_timeout(250)
        page.click(f'.tb-menu [data-item="{item}"]')
        page.wait_for_timeout(350)
    choose("shape-gradient", "gradient-across")
    first = ellipse()
    page.click('[data-tool="shape-fill"]')
    page.wait_for_timeout(300)
    page.click('.cp-picker .cp-swatch[title^="Accent"]')
    page.wait_for_timeout(350)
    filled = ellipse()
    choose("shape-gradient", "gradient-second")
    page.click('.cp-picker .cp-swatch[title^="Alert"]')
    page.wait_for_timeout(350)
    second = ellipse()
    choose("shadow", "shadow-soft-below")
    choose("soft-edge", "soft-8")
    done = ellipse()
    expect('data-gradient="90deg, panel 0%, background 100%"' in first and 'data-fill="accent"' in filled and 'data-gradient="90deg, accent 0%, background 100%"' in filled
           and 'data-gradient="90deg, accent 0%, alert 100%"' in second and 'data-shadow="0 4 12 #000000 35%"' in done and 'data-soft-edge="8"' in done,
           f"Gradient, Fill, the second colour, Shadow and Soft edges write the shape's settings: {first[:160]!r} {filled[:160]!r} {second[:160]!r} {done[:260]!r}")
    drawn = page.evaluate("""() => { const s = document.querySelector('.reveal .slides section.present #s-ellipse > svg.shape'), g = s.querySelector('linearGradient'), geom = s.querySelector('.geom');
      return { stops: g ? [...g.querySelectorAll('stop')].map((t) => getComputedStyle(t).stopColor) : null, fill: getComputedStyle(geom).fill,
        soft: !!s.querySelector('filter feGaussianBlur') && /url/.test(getComputedStyle(geom).filter), shadow: getComputedStyle(s).filter }; }""")
    expect(drawn["stops"] == ["rgb(37, 99, 235)", "rgb(217, 45, 32)"] and "url(" in drawn["fill"] and drawn["soft"] and "drop-shadow" in drawn["shadow"],
           f"the shape draws its gradient, soft edges and shadow: {drawn}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(400)
    expect("data-soft-edge" not in ellipse() and "data-shadow" in ellipse(), f"one Ctrl+Z takes the soft edges away, and only them: {ellipse()[:260]!r}")
    page.keyboard.press("Control+y")
    page.wait_for_timeout(400)
    boxed = page.evaluate("""() => { const t = getComputedStyle(document.querySelector('.reveal .slides section.present #tb1')); return [t.filter, t.maskImage]; }""")
    expect("drop-shadow" in boxed[0] and "linear-gradient" in boxed[1], f"a text box draws its shadow and soft edges: {boxed}")

    # A picture fill (2026-12-08): Fill ▸ Picture… stores the file beside the slide and writes data-picture="url(…)", one
    # step, drawn as a pattern of the box's size covering the shape (its middle kept) and cut to its outline; the Picture
    # fill tool's None and a colour chosen in Fill take it away; a picture dropped on the selected shape is a picture of
    # its own, never its fill (as before).
    def select_hexagon():  # (an undone or redone step may leave nothing selected)
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        b = page.locator(".reveal .slides section.present #s-hexagon .geom").bounding_box()
        page.mouse.click(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
        page.wait_for_timeout(300)
    select_hexagon()
    hexagon = lambda: thing(page.evaluate("SlideEditor.internal.text()"), "s-hexagon")  # noqa: E731
    photo = os.path.join(s.scratch, "photo.png")
    with open(photo, "wb") as f:
        f.write(fixture.png(60, 20, (30, 160, 60)))
    page.click('[data-tool="shape-fill"]')
    page.wait_for_timeout(300)
    extras = page.evaluate("[...document.querySelectorAll('.cp-picker .cp-extras button')].map((b) => b.textContent)")
    with page.expect_file_chooser() as chooser:
        page.click('.cp-picker .cp-extras button:has-text("Picture")')
    chooser.value.set_files(photo)
    fixture.until(lambda: "data-picture" in hexagon(), 10)
    page.wait_for_timeout(400)
    filled = hexagon()
    folder = os.path.join(s.work, "slides", "shapes", "all")
    look = """async () => { const s = document.querySelector('.reveal .slides section.present #s-hexagon > svg.shape'), p = s && s.querySelector('defs pattern'), i = p && p.querySelector('image'),
      geom = s.querySelector('.geom'); if (!i) return null; const href = i.getAttribute('href'), got = await fetch(href);
      return { fill: geom.getAttribute('style'), units: p.getAttribute('patternUnits'), size: [p.getAttribute('width'), p.getAttribute('height')],
        box: s.getAttribute('viewBox'), slice: i.getAttribute('preserveAspectRatio'), href, loads: got.ok }; }"""
    drawn = page.evaluate(look)
    expect(extras == ["Gradient…", "Picture…"] and 'data-picture="url(photo.png)"' in filled and 'data-fill="panel"' in filled and os.path.isfile(os.path.join(folder, "photo.png"))
           and drawn and drawn["units"] == "userSpaceOnUse" and drawn["slice"] == "xMidYMid slice" and "url(#deck-picture-" in drawn["fill"] and drawn["loads"]
           and drawn["size"] == ["180", "120"] and drawn["href"].endswith("photo.png"),
           f"Fill ▸ Picture… fills the shape with the picture, drawn covering it: {extras} {filled[:220]!r} {drawn}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(400)
    expect("data-picture" not in hexagon(), f"one Ctrl+Z takes the picture fill away: {hexagon()[:200]!r}")
    page.keyboard.press("Control+y")
    page.wait_for_timeout(400)
    select_hexagon()
    choose("shape-picture", "picture-fill-none")
    none = hexagon()
    page.keyboard.press("Control+z")
    page.wait_for_timeout(400)
    select_hexagon()
    page.click('[data-tool="shape-fill"]')
    page.wait_for_timeout(300)
    page.click('.cp-picker .cp-swatch[title^="Accent"]')
    page.wait_for_timeout(350)
    coloured = hexagon()
    page.keyboard.press("Control+z")
    page.wait_for_timeout(400)
    select_hexagon()
    expect("data-picture" not in none and "data-picture" not in coloured and 'data-fill="accent"' in coloured and 'data-picture="url(photo.png)"' in hexagon(),
           f"Picture fill ▸ None and a colour from Fill take the picture away, Ctrl+Z brings it back: {none[:160]!r} {coloured[:160]!r} {hexagon()[:160]!r}")
    pictures = page.evaluate("SlideEditor.internal.text()").count("<img")
    page.evaluate("""(b64) => { const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), dt = new DataTransfer();
      dt.items.add(new File([bytes], 'dropped.png', { type: 'image/png' }));
      const g = document.querySelector('.reveal .slides section.present #s-hexagon .geom'), r = g.getBoundingClientRect();
      g.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 })); }""",
                  base64.b64encode(fixture.png(30, 30, (200, 200, 30))).decode())
    fixture.until(lambda: page.evaluate("SlideEditor.internal.text()").count("<img") > pictures, 10)
    expect(page.evaluate("SlideEditor.internal.text()").count("<img") == pictures + 1 and 'data-picture="url(photo.png)"' in hexagon() and "dropped" not in hexagon(),
           f"a picture dropped on a selected shape is a picture of its own, the shape's fill unchanged: {hexagon()[:200]!r}")

    # Resized by a corner (Benjamin, 2026-12-11): freely without Shift, in proportion with it. And drawn at its live
    # size during the drag: mid-drag, the pointer still down, the rounded rectangle's outline and viewBox are the ones
    # it has after the drop at that size (before, its viewBox was stretched: corners bulging, the outline thick).
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    sec = page.locator(".reveal .slides section.present").bounding_box()
    k = sec["width"] / 1280
    rounded = lambda: thing(page.evaluate("SlideEditor.internal.text()"), "s-rounded")  # noqa: E731
    size_of = lambda: tuple(int(v) for v in re.search(r"width:(\d+)px; height:(\d+)px", rounded()).groups())  # noqa: E731
    drawn = lambda: page.evaluate("""() => { const s = document.querySelector('.reveal .slides section.present #s-rounded > svg.shape'), g = s && s.querySelector(':scope > .geom');
      return s && g ? [s.getAttribute('viewBox'), g.outerHTML] : null; }""")  # noqa: E731

    def corner(by, shift=False, let_go=True):
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        page.mouse.click(sec["x"] + 335 * k, sec["y"] + 180 * k)  # (its middle: 245 + 90, 120 + 60)
        page.wait_for_timeout(250)
        h = page.locator('.edit-box:not(.also) .edit-handle[data-h="se"]').bounding_box()
        x, y = h["x"] + h["width"] / 2, h["y"] + h["height"] / 2
        page.mouse.move(x, y)
        page.mouse.down()
        if shift:
            page.keyboard.down("Shift")
        page.mouse.move(x + by[0] * k, y + by[1] * k, steps=6)
        page.wait_for_timeout(150)
        if let_go:
            page.mouse.up()
            if shift:
                page.keyboard.up("Shift")
            page.wait_for_timeout(400)

    w0, h0 = size_of()
    corner((160, 20))
    free = size_of()
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)
    corner((160, 20), shift=True)
    kept = size_of()
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)
    expect(free[0] > w0 + 120 and abs(free[1] - h0 - 20) <= 3 and kept[0] > w0 + 120 and abs(kept[0] / kept[1] - w0 / h0) < 0.03,
           f"a shape's corner: freely without Shift, in proportion with it ({w0}×{h0} → {free} without, {kept} with)")
    corner((160, 20), let_go=False)
    during = drawn()
    s.shot("shape-resizing", clip={"x": sec["x"] + 200 * k, "y": sec["y"] + 90 * k, "width": 460 * k, "height": 220 * k})
    page.mouse.up()
    page.wait_for_timeout(400)
    after = drawn()
    expect(during and after and during == after and after[0].endswith(f"{free[0]} {free[1]}"),
           f"a shape mid-drag is not drawn as after the drop at that size: {during} / {after} ({free})")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)

    # A freeform shape (2026-12-06): Insert ▸ Line or arrow ▸ Freeform shape, three corners clicked, Backspace taking a
    # fourth back, Enter closing it; data-shape="path" with its corners in data-path, fractions of its box; drawn as a
    # path; one Ctrl+Z takes it away; resized, its outline stretches with it.
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.click('[data-tool="ins-line"]')
    page.wait_for_timeout(300)
    page.click('.tb-menu [data-item="line-freeform"]')
    page.wait_for_timeout(300)
    sec = page.locator(".reveal .slides section.present").bounding_box()
    k = sec["width"] / 1280
    hint = page.evaluate("document.querySelector('.draw-hint') && document.querySelector('.draw-hint').textContent")
    for x, y in ((40, 580), (240, 580), (140, 700), (200, 650)):
        page.mouse.click(sec["x"] + x * k, sec["y"] + y * k)
        page.wait_for_timeout(120)
    page.keyboard.press("Backspace")
    page.keyboard.press("Enter")
    page.wait_for_timeout(500)
    free = lambda: next((line for line in page.evaluate("SlideEditor.internal.text()").splitlines() if 'data-shape="path"' in line), "")  # noqa: E731
    made = free()
    # (Its place is its wrapper's, <div class="el el-shape">, the line before its <svg>.)
    placed = re.search(r'<div class="el el-shape"[^>]*left:(39|40)px; top:(579|580)px; width:200px; height:120px[^>]*>\s*<svg class="shape" data-shape="path"',
                       page.evaluate("SlideEditor.internal.text()"))
    drawn =page.evaluate("""() => { const s = document.querySelector('.reveal .slides section.present svg[data-shape="path"]'), g = s && s.querySelector(':scope > .geom');
      return g ? [g.localName, g.getAttribute('d')] : null; }""")
    expect(hint and "corner" in hint and re.search(r'data-path="M 0 0 L 1 0 L 0\.5 1 Z"', made) and placed  # (a click at a scaled place lands a pixel off in Firefox, to the left or up by how the page is scaled)
           and drawn and drawn[0] == "path" and drawn[1].startswith("M0,0 L200,0 L100,120"),
           f"a freeform shape drawn by its corners: {hint!r} {made!r} {drawn}, its wrapper {re.findall(r'<div class=.el el-shape.[^>]*>(?=\s*<svg class=.shape. data-shape=.path.)', page.evaluate('SlideEditor.internal.text()'))}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(400)
    expect(not free(), f"one Ctrl+Z takes the freeform shape away: {free()!r}")
    page.keyboard.press("Control+y")
    page.wait_for_timeout(400)
    expect(free() == made, f"Ctrl+Y brings it back: {free()!r}")
    page.keyboard.press("Control+s")
    page.wait_for_timeout(1200)
    checked = subprocess.run([sys.executable, "-B", os.path.join(fixture.deck.ROOT, "format", "validate.py"), s.work], capture_output=True, text=True)
    mine = [x for x in checked.stdout.splitlines() if "shapes/all" in x and ("error" in x or "warning" in x) and "0 error(s), 0 warning(s)" not in x]
    expect(not mine, f"a shape's words in several looks are valid: {mine}")
    # The viewer draws the line's words too.
    s.goto("/presentations/shapes/", ".reveal .slides section.present #l1 .geom", 300, state="attached")
    m = page.evaluate(mid)
    expect(m is not None and abs(m[0]) < 2 and abs(m[1]) < 3, f"in the viewer the line's words are off its middle by {m}")
    s.shot("line-words")
    shown = page.evaluate("""() => { const t = document.querySelector('.reveal .slides section.present #s-rect text.label');
      return t ? [!!t.querySelector('a[href="https://example.org"]'), [...t.querySelectorAll('tspan')].some((s) => getComputedStyle(s).fontStyle === 'italic')] : null; }""")
    expect(shown == [True, True], f"the viewer draws the shape's words' looks: {shown}")
    effects = page.evaluate("""() => { const s = document.querySelector('.reveal .slides section.present #s-ellipse > svg.shape');
      return [s.querySelectorAll('linearGradient stop').length, getComputedStyle(s).filter.includes('drop-shadow'), !!s.querySelector('filter')]; }""")
    expect(effects == [2, True, True], f"the viewer draws the shape's gradient, shadow and soft edges: {effects}")
    shown = page.evaluate(look)
    expect(shown and shown["loads"] and shown["slice"] == "xMidYMid slice" and "url(#deck-picture-" in shown["fill"],
           f"the viewer draws the shape's picture fill from the slide's folder: {shown}")
    s.shot("picture-fill")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
