"""Moving, typing in and drawing on a slide with the pointer, as PowerPoint does (2026-12-02, Benjamin's
report), with real pointer events on a copy of the fixture:

- a press on a box that is not chosen, dragged, moves it (after a few px), choosing no text;
- a drag keeps the placement: an Auto element moves between the layout's places, a Manual one freely;
  Alt does the other (frees an Auto one, drops a Manual one into the layout); the preference
  "always moves freely" makes a plain drag free;
- a click without a drag chooses it; a second click types in it, the cursor where the click was;
- while typing, a drag chooses words and the box stays; the frame's edge moves it (the move cursor);
- Esc ends typing with the box still chosen, and the arrows nudge it;
- an arrow is drawn by press, drag, release: the line itself follows the pointer while drawn, its ends
  are where the press and the release were (no jump), Shift keeps it at 45°; chosen, it has a handle at
  each end, and a dragged end goes where the pointer is; it is taken by its stroke, not its box.

    uv run --quiet --with playwright==1.64.1 python -B tests/pointer-check.py [--shots DIR] [--browser firefox]
"""
import math
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def main():
    s = fixture.session(prefs={"editor.autosave": False}, viewport=(1400, 900), timeout=8000,
                        url="/editor/?talk=check&slide=examples/plain/slide.html", ready="html.deck-ready.editing")
    page, base, work = s.page, s.base + "/", s.work
    shot = s.shot
    frames = lambda: fixture.frames(page)  # noqa: E731
    state, text = s.state, s.text
    box = page.evaluate("(() => { const r = document.querySelector('body > .reveal .slides').getBoundingClientRect(); return [r.x, r.y, r.width / 1280]; })()")
    at = lambda x, y: (box[0] + x * box[2], box[1] + y * box[2])  # noqa: E731  (slide px → screen)
    centre = lambda sel: fixture.centre(page.locator(sel))  # noqa: E731

    def drag(start, end, steps=8, shift=False):
        page.mouse.move(*start)
        if shift:
            page.keyboard.down("Shift")
        page.mouse.down()
        page.mouse.move(*end, steps=steps)
        page.mouse.up()
        if shift:
            page.keyboard.up("Shift")
        frames()

    # A text box of one's own (Insert → Text box), typed in, then left chosen and then not chosen.
    (page.click('.edit-context [data-tool="insert"]') if page.locator('.edit-context [data-tool="insert"]').count() else page.keyboard.press("Alt+N"))
    page.click('.tb-menu [data-item="text"]')
    page.keyboard.type("Move me please")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    frames()
    target = "section.present p:has-text('Move me please')"
    line = lambda: next((l for l in text().splitlines() if "Move me please" in l), "")  # noqa: E731
    place = lambda: {k: int(v) for k, v in re.findall(r"(left|top):(-?\d+)px", line())}  # noqa: E731

    # A press on it, not chosen, and a drag (placed by the layout, a drag places it by hand): it moves, no words chosen, not typing.
    page.evaluate("SlideCore.prefs()['editor.snap'] = false")  # (exact moves; snapping has its own steps further down)
    before = page.locator(target).bounding_box()
    start = centre(target)
    drag(start, (start[0] + 150, start[1] + 80))
    after = page.locator(target).bounding_box()
    expect(abs(after["x"] - before["x"] - 150) < 3 and abs(after["y"] - before["y"] - 80) < 3, f"dragging an unchosen text box did not move it with the pointer: {before} → {after}")
    expect("position:absolute" in line() and not state()["typing"] and page.evaluate("getSelection().toString()") == "",
           f"a drag chose words or started typing: typing {state()['typing']}, chosen {page.evaluate('getSelection().toString()')!r}, {line()!r}")
    shot("moved")

    # A click chooses; a second click types, the cursor where it was.
    page.mouse.click(*at(1200, 690))
    frames()
    # (on the words: a new text box is wider than they are, and past their end the cursor goes last)
    here = page.evaluate("""(el) => { const r = document.createRange(); r.selectNodeContents(el); const b = r.getBoundingClientRect();
      return [b.x + b.width / 2, b.y + b.height / 2]; }""", page.locator(target).element_handle())
    page.mouse.click(*here)
    frames()
    expect(state()["selected"] == "p" and not state()["typing"], f"a first click did not just choose the box: {state()['selected']}, typing {state()['typing']}")
    page.wait_for_timeout(600)  # (a slower second click: a double click selects the word, review item 12)
    page.mouse.click(*here)
    frames()
    caret = page.evaluate("(() => { const s = getSelection(); return [s.isCollapsed, s.anchorOffset, s.anchorNode && s.anchorNode.textContent]; })()")
    expect(state()["typing"] and caret[0] and 0 < caret[1] < len("Move me please"), f"a second click did not type with the cursor where the click was: typing {state()['typing']}, caret {caret}")

    # Typing: a drag chooses words and the box stays where it is.
    where = place()
    b = page.locator(target).bounding_box()
    drag((b["x"] + 6, b["y"] + b["height"] / 2), (b["x"] + b["width"] * 0.6, b["y"] + b["height"] / 2))
    chosen = page.evaluate("getSelection().toString()")
    expect(len(chosen) >= 4 and state()["typing"] and place() == where, f"a drag while typing did not choose words, or moved the box: {chosen!r}, {where} → {place()}")

    # The frame's edge moves it, also while typing (the move cursor shows there).
    edge = page.locator('.edit-box:not(.also) .edit-edge[data-edge="n"]')
    expect(page.evaluate("getComputedStyle(document.querySelector('.edit-box:not(.also) .edit-edge')).cursor") == "move", "the frame's edge does not show the move cursor")
    eb = page.locator('.edit-box:not(.also) .edit-edge[data-edge="n"]').bounding_box()
    e = (eb["x"] + eb["width"] * 0.25, eb["y"] + eb["height"] / 2)  # (a quarter along: the middle holds the top handle)
    del edge
    drag(e, (e[0] + 60 * box[2], e[1]))
    moved = place()
    expect(abs(moved.get("left", 0) - where.get("left", 0) - 60) <= 1 and not state()["typing"] and state()["selected"] == "p",
           f"dragging the frame's edge while typing did not move the box: {where} → {moved}, typing {state()['typing']}")
    page.evaluate("SlideCore.prefs()['editor.snap'] = true")

    # Esc ends typing and keeps the box chosen: the arrows nudge it.
    page.mouse.click(*centre(target))
    frames()
    expect(state()["typing"], "a click on the chosen box did not type in it")
    page.keyboard.press("Escape")
    was = place()
    page.keyboard.press("ArrowRight")
    frames()
    expect(state()["selected"] == "p" and not state()["typing"] and place().get("left") == was.get("left", 0) + 1, f"Esc then → did not nudge the box: {was} → {place()}")
    expect(page.evaluate("getComputedStyle(document.querySelector('.edit-chosen')).cursor") == "move", "a chosen box does not show the move cursor")
    page.keyboard.press("Escape")

    # An arrow: press, drag, release. The line follows the pointer while drawn; its ends are exactly there.
    def arrow_ends():
        lines = text().splitlines()
        k = [i for i, l in enumerate(lines) if 'data-shape="arrow-line"' in l][-1]
        svg = lines[k]
        # (its place and size on its wrapper, <div class="el el-line">: the line itself, or the one before it)
        wrapper = next(lines[j] for j in range(k, -1, -1) if 'class="el el-line"' in lines[j])
        st = {k: float(v) for k, v in re.findall(r"(left|top|width|height):(-?[\d.]+)px", wrapper.split("<svg")[0])}
        f = [float(v) for v in re.search(r'data-from="([^"]+)"', svg).group(1).split(",")]
        t = [float(v) for v in re.search(r'data-to="([^"]+)"', svg).group(1).split(",")]
        return ((st["left"] + f[0] * st["width"], st["top"] + f[1] * st["height"]), (st["left"] + t[0] * st["width"], st["top"] + t[1] * st["height"]))

    def insert_arrow():
        (page.click('.edit-context [data-tool="insert"]') if page.locator('.edit-context [data-tool="insert"]').count() else page.keyboard.press("Alt+N"))
        page.click('.tb-menu [data-item="line"]')
        page.click('.tb-menu [data-item="line-arrow-line"]')
        page.wait_for_selector(".draw-veil")

    insert_arrow()
    a, z = (300, 420), (700, 432)
    page.mouse.move(*at(*a))
    page.mouse.down()
    page.mouse.move(*at(500, 426), steps=6)
    ghost = page.evaluate("(() => { const l = document.querySelector('.draw-ghost-line line'); const r = document.querySelector('.draw-veil').getBoundingClientRect(); return l ? ['x1','y1','x2','y2'].map((k) => +l.getAttribute(k)).map((v, i) => v + (i % 2 ? r.y : r.x)) : null; })()")
    want = [*at(*a), *at(500, 426)]
    expect(ghost and all(abs(g - w) < 1.5 for g, w in zip(ghost, want)), f"while drawn, the arrow is not shown as a line from the press to the pointer: {ghost} vs {want}")
    shot("arrow-drawing")
    page.mouse.move(*at(*z), steps=6)
    page.mouse.up()
    page.wait_for_function("SlideEditor.internal.text().includes('data-shape=\"arrow-line\"')")
    ends = arrow_ends()
    expect(all(abs(ends[0][k] - a[k]) <= 1 and abs(ends[1][k] - z[k]) <= 1 for k in (0, 1)), f"the drawn arrow's ends are not where it was drawn: {ends} for {a} → {z}")
    shot("arrow-drawn")

    # Chosen: a handle at each end and none of the eight; a dragged end goes where the pointer is.
    seen = page.evaluate("[document.querySelectorAll('.edit-box:not(.also) .edit-end').length, [...document.querySelectorAll('.edit-box:not(.also) .edit-end')].filter((d) => d.offsetParent).length, [...document.querySelectorAll('.edit-box:not(.also) .edit-handle')].filter((d) => d.offsetParent).length]")
    expect(seen == [2, 2, 0], f"a chosen arrow does not show a handle at each end instead of eight: {seen}")
    tip = centre('.edit-box:not(.also) .edit-end[data-end="to"]')
    expect(abs(tip[0] - at(*z)[0]) < 2 and abs(tip[1] - at(*z)[1]) < 2, f"the end handle is not at the arrow's end: {tip} vs {at(*z)}")
    # (Whole screen px, as a real pointer gives them: Firefox floors fractions, Chromium keeps them.)
    to = tuple(round(v) for v in at(640, 600))
    c = ((to[0] - box[0]) / box[2], (to[1] - box[1]) / box[2])
    drag(tip, to)
    ends = arrow_ends()
    expect(all(abs(ends[0][k] - a[k]) <= 1 and abs(ends[1][k] - c[k]) <= 1 for k in (0, 1)), f"dragging the arrow's end did not take it to the pointer, the start staying: {ends}")
    shot("arrow-end-moved")

    # Taken by its stroke: a click inside its box far from the line chooses nothing of it; a click on the line does.
    page.keyboard.press("Escape")
    page.mouse.click(*at(330, 590))
    frames()
    expect(state()["selected"] != "svg", f"a click far from the arrow, inside its box, chose it: {state()['selected']}")
    page.keyboard.press("Escape")
    page.mouse.click(*at((a[0] + c[0]) / 2 + 2, (a[1] + c[1]) / 2))
    frames()
    expect(state()["selected"] == "svg", f"a click on the arrow's line did not choose it: {state()['selected']}")
    page.keyboard.press("Escape")

    # Shift while drawing: 45°.
    insert_arrow()
    drag(at(200, 200), at(420, 410), shift=True)
    page.wait_for_function("(SlideEditor.internal.text().match(/data-shape=\"arrow-line\"/g) || []).length === 2")
    ends = arrow_ends()
    angle = math.degrees(math.atan2(ends[1][1] - ends[0][1], ends[1][0] - ends[0][0]))
    expect(abs(angle - 45) < 0.5 and abs(ends[0][0] - 200) <= 1 and abs(ends[0][1] - 200) <= 1, f"Shift did not keep the drawn arrow at 45°: {angle:.1f}°, {ends}")

    # Connectors: two boxes, an arrow drawn from one's right side to the other's left; its ends attach there.
    page.keyboard.press("Escape")
    page.evaluate("SlideDraw.place(SlideEditor.host, 'rect', { x: 150, y: 470, w: 200, h: 100 })")
    page.keyboard.press("Escape")
    page.evaluate("SlideDraw.place(SlideEditor.host, 'rect', { x: 850, y: 470, w: 200, h: 100 })")
    page.keyboard.press("Escape")
    frames()
    insert_arrow()
    page.mouse.move(*at(340, 530))
    page.mouse.move(*at(345, 522), steps=3)
    frames()
    expect(page.locator("section.present .edit-ports:not([hidden])").count() == 1 and page.locator("section.present .edit-port.on").count() == 1, "near a box, its connection places do not show before the press")
    page.mouse.down()
    page.mouse.move(*at(600, 525), steps=5)
    page.mouse.move(*at(856, 527), steps=5)
    shot("connector-drawing")
    page.mouse.up()
    page.wait_for_function("SlideEditor.internal.text().includes('data-to-on')")
    svg = [l for l in text().splitlines() if 'data-shape="arrow-line"' in l][-1]
    on = dict(re.findall(r'data-(from|to)-on="([^"]+)"', svg))
    ids = re.findall(r'<svg[^>]*\bid="([^"]+)"[^>]*data-shape="rect"|<svg[^>]*data-shape="rect"[^>]*\bid="([^"]+)"', text())
    ends = arrow_ends()
    expect(on.get("from", "").endswith(":right") and on.get("to", "").endswith(":left") and on["from"].split(":")[0] != on["to"].split(":")[0] and "--" in on["from"],
           f"the arrow drawn between two boxes is not attached at their sides: {on}, ids {ids}")
    expect(all(abs(ends[0][k] - (350, 520)[k]) <= 1 and abs(ends[1][k] - (850, 520)[k]) <= 1 for k in (0, 1)), f"the connector's ends are not at the sides' middles: {ends}")

    # The box moved: the connector follows, in the same step (Ctrl+Z takes both back).
    page.keyboard.press("Escape")
    steps = state()["steps"]
    # (Smart guides off for this drag: they would snap the box to the layout's area or an equal gap; areas-check tries them.)
    page.evaluate("SlideCore.prefs()['editor.smart-guides'] = false")
    drag(at(950, 540), at(950, 660))
    page.evaluate("SlideCore.prefs()['editor.smart-guides'] = true")
    ends = arrow_ends()
    expect(abs(ends[1][0] - 850) <= 1 and abs(ends[1][1] - 640) <= 1 and abs(ends[0][0] - 350) <= 1, f"the connector did not follow the box it is attached to: {ends}")
    expect(state()["steps"] == steps + 1, f"moving the box and the connector were not one step: {steps} → {state()['steps']}")
    shot("connector-followed")
    page.keyboard.press("Control+z")
    frames()
    ends = arrow_ends()
    expect(abs(ends[1][1] - 520) <= 1, f"Ctrl+Z did not take the connector back with the box: {ends}")
    # Resized: the end stays on the side's middle.
    page.mouse.click(*at(250, 540))
    frames()
    drag(centre('.edit-box:not(.also) .edit-handle[data-h="se"]'), (lambda c: (c[0] + 60 * box[2], c[1] + 40 * box[2]))(centre('.edit-box:not(.also) .edit-handle[data-h="se"]')))
    ends = arrow_ends()
    first = next(l for l in text().splitlines() if ('data-shape="rect"' in l or 'class="el el-shape"' in l) and "left:150px" in l)  # (its place on its wrapper)
    size = {k: float(v) for k, v in re.findall(r"(left|top|width|height):(-?[\d.]+)px", first)}
    expect(abs(ends[0][0] - (size["left"] + size["width"])) <= 1 and abs(ends[0][1] - (size["top"] + size["height"] / 2)) <= 1 and size["width"] > 250,
           f"the connector's start did not stay on the resized box's side: {ends}, the box {size}")

    # In the viewer: a connector whose box is stale is laid between its attachments as the slide is shown.
    page.keyboard.press("Escape")
    page.keyboard.press("Control+s")
    page.wait_for_timeout(600)
    plain = os.path.join(work, "slides", "examples", "plain", "slide.html")
    with open(plain, encoding="utf-8") as f:
        saved = f.read()
    target = on["to"].split(":")[0]
    moved = re.sub(r'(<(?:svg|div)[^>]*\bid="' + re.escape(target) + r'"[^>]*style="[^"]*top:)(\d+)px', lambda m: m.group(1) + "300px", saved)
    if moved == saved:
        moved = re.sub(r'(<(?:svg|div)[^>]*style="[^"]*top:)(\d+)(px[^>]*\bid="' + re.escape(target) + r'")', lambda m: m.group(1) + "300" + m.group(3), saved)
    with open(plain, "w", encoding="utf-8") as f:
        f.write(moved)
    viewer = s.new_page(viewport=(1280, 720))
    viewer.goto(f"{base}presentations/check/#/2")
    viewer.wait_for_selector("html.deck-ready", state="attached")
    viewer.wait_for_timeout(800)
    shown = viewer.evaluate("""(() => { const s = [...document.querySelectorAll('section.present svg.shape[data-to-on]')].pop(); if (!s) return null;
              const st = Object.fromEntries((s.parentElement.classList.contains('el') ? s.parentElement : s).getAttribute('style').split(';').map((d) => d.split(':').map((x) => x.trim())).filter((d) => d.length === 2));
              const g = (n) => parseFloat(st[n]); const t = s.getAttribute('data-to').split(',').map(Number);
              return [g('left') + t[0] * g('width'), g('top') + t[1] * g('height')]; })()""")
    expect(shown and abs(shown[0] - 850) <= 1.5 and abs(shown[1] - 350) <= 1.5, f"the viewer did not lay the connector to the moved box: its end at {shown}")
    viewer.close()

    # Alt: an end dragged away comes loose.
    page.goto(f"{base}editor/?talk=check&slide=examples/plain/slide.html")
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_timeout(500)
    middle = page.evaluate("""(() => { const s = [...document.querySelectorAll('section.present svg.shape[data-from-on]')].pop();
              const st = Object.fromEntries((s.parentElement.classList.contains('el') ? s.parentElement : s).getAttribute('style').split(';').map((d) => d.split(':').map((x) => x.trim())).filter((d) => d.length === 2));
              const g = (n) => parseFloat(st[n]), f = s.getAttribute('data-from').split(',').map(Number), t = s.getAttribute('data-to').split(',').map(Number);
              return [g('left') + (f[0] + t[0]) / 2 * g('width'), g('top') + (f[1] + t[1]) / 2 * g('height')]; })()""")
    page.mouse.click(*at(*middle))
    frames()
    if state()["selected"] == "svg" and 'data-to-on' in [l for l in text().splitlines() if 'data-shape="arrow-line"' in l and "data-to-on" in l][0]:
        tip = centre('.edit-box:not(.also) .edit-end[data-end="to"]')
        page.mouse.move(*tip)
        page.keyboard.down("Alt")
        page.mouse.down()
        page.mouse.move(*at(700, 200), steps=6)
        page.mouse.up()
        page.keyboard.up("Alt")
        frames()
        svg = [l for l in text().splitlines() if 'data-shape="arrow-line"' in l and "data-from-on" in l]
        expect(svg and "data-to-on" not in svg[0], f"Alt did not let the end come loose: {svg}")
    else:
        expect(False, f"the connector could not be chosen by its line to test Alt: {state()['selected']}")

    # Drag-to-select (a marquee): a drag on empty slide chooses what it touches, as Google Slides does.
    page.keyboard.press("Escape")
    page.evaluate("""SlideEditor.internal.setText('<section>\\n<p id="ma" style="position:absolute;left:100px;top:300px;width:150px">Alpha</p>\\n'
              + '<p id="mb" style="position:absolute;left:320px;top:300px;width:150px">Beta</p>\\n<p id="mc" style="position:absolute;left:700px;top:300px;width:150px">Gamma</p>\\n</section>\\n', true)""")
    frames()
    # (the first one's id, and how many more; each of several has its thin outline)
    chosen = lambda: page.evaluate("""(() => { const h = SlideEditor.host, n = document.querySelectorAll('section.present .edit-box.also').length;
              return [...(h.selected ? [h.selected.id] : []), ...(h.also.length ? ['+' + h.also.length] : []), ...(n === (h.also.length ? h.also.length + 1 : 0) ? [] : ['outlines ' + n])]; })()""")  # noqa: E731
    page.mouse.move(*at(60, 200))
    page.mouse.down()
    page.mouse.move(*at(300, 280), steps=4)
    frames()
    shown = page.evaluate("!document.querySelector('.edit-marquee').hidden")
    page.mouse.move(*at(400, 420), steps=4)  # (Alpha wholly inside, Beta only touched: both)
    page.mouse.up()
    frames()
    expect(shown and page.evaluate("document.querySelector('.edit-marquee').hidden"), "the marquee's rectangle did not show while dragging, or stayed after")
    expect(chosen() == ["ma", "+1"], f"a drag around Alpha and Beta did not choose those two (Gamma left out): {chosen()}")
    # A rectangle touching nothing chooses nothing more, and Shift adds what it touches to what is chosen.
    drag(at(560, 200), at(640, 420), shift=True)
    expect(chosen() == ["ma", "+1"], f"a Shift+drag over empty slide changed what is chosen: {chosen()}")
    drag(at(600, 200), at(760, 420), shift=True)
    expect(chosen() == ["ma", "+2"], f"Shift+drag touching Gamma did not add it to the two chosen: {chosen()}")
    shot("marquee")

    # The arrows with several selected (2026-12-05): every thing placed by hand moves by the same step, a group with its
    # members, a connector on one of them following, a run of presses one step; one Ctrl+Z puts all back. With an Auto
    # thing among them, the Auto one stays where the layout puts it (never made Manual by an arrow).
    page.keyboard.press("Escape")
    # (Format 2.0: each thing in its wrapper, which holds its id and place; the connector's place is its wrapper's.)
    page.evaluate("""SlideEditor.internal.setText('<section>\\n<div class="el el-text"><h2>Nudged together</h2></div>\\n<div class="el el-text" id="nauto"><p>Flowing</p></div>\\n'
              + '<div class="el el-text" id="na" style="position:absolute; left:100px; top:300px; width:150px"><p>Alpha</p></div>\\n'
              + '<div class="el el-text" id="nb" style="position:absolute; left:320px; top:340px; width:150px"><p>Beta</p></div>\\n'
              + '<div class="el el-text" id="nc" style="position:absolute; left:700px; top:500px; width:150px"><p>Gamma</p></div>\\n'
              + '<div class="el el-group" style="position:absolute; left:900px; top:150px; width:150px; height:60px">\\n<div class="el el-text" id="ng" style="position:absolute; left:0px; top:0px; width:150px"><p>Grouped</p></div>\\n</div>\\n'
              + '<div class="el el-line" style="position:absolute; left:400px; top:200px; width:200px; height:200px"><svg class="shape" data-shape="arrow-line" data-from-on="nb:right" data-to-on="nc:left" data-from="0,0" data-to="1,1"></svg></div>\\n</section>\\n', true)""")
    frames()
    hand = lambda i: {k: int(v) for k, v in re.findall(r"(left|top):(-?\d+)px", line_of_id(i))}  # noqa: E731
    line_of_id = lambda i: next((l for l in text().splitlines() if f'id="{i}"' in l or (i == "group" and 'el-group' in l)), "")  # noqa: E731

    def from_x():
        line = re.search(r'(?s)<div class="el el-line" style="([^"]*)">.*?data-from="([^",]+)', text())  # (its place on its wrapper)
        st = {k: float(v) for k, v in re.findall(r"(left|width):\s*(-?[\d.]+)px", line.group(1))}
        return st["left"] + float(line.group(2)) * st["width"]

    page.mouse.click(*centre("section.present #na"))
    page.keyboard.down("Shift")
    page.mouse.click(*centre("section.present #nb"))
    page.mouse.click(*centre("section.present #ng"))
    page.keyboard.up("Shift")
    frames()
    start, steps, was = text(), state()["steps"], {i: hand(i) for i in ("na", "nb", "nc", "group", "ng")}
    expect(state()["also"] == 2 and was["group"] == {"left": 900, "top": 150}, f"Alpha, Beta and the group are not the three selected: {state()['also']}, {was}")
    page.keyboard.press("ArrowRight")
    page.keyboard.press("Shift+ArrowDown")
    frames()
    now = {i: hand(i) for i in ("na", "nb", "nc", "group", "ng")}
    want = {i: ({"left": was[i]["left"] + 1, "top": was[i]["top"] + 10} if i in ("na", "nb", "group") else was[i]) for i in was}
    expect(now == want, f"→ and Shift+↓ did not move the three selected things by the same step (1, 10), the rest staying: {was} → {now}")
    expect(abs(from_x() - (321 + 150)) <= 0.5,f"the connector on Beta did not follow it in the same step: its start at x {from_x()}")
    expect(state()["steps"] == steps + 1 and state()["also"] == 2, f"a run of arrow presses on three things was not one step, or the selection was lost: {steps} → {state()['steps']}, also {state()['also']}")
    page.keyboard.press("Control+z")
    frames()
    expect(text() == start, "one Ctrl+Z did not put the three nudged things and the connector back")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.mouse.click(*centre("section.present #nauto"))
    page.keyboard.down("Shift")
    page.mouse.click(*centre("section.present #na"))
    page.keyboard.up("Shift")
    frames()
    page.wait_for_timeout(1100)  # (a new run)
    before = text()
    page.keyboard.press("ArrowRight")
    frames()
    expect(state()["also"] == 1 and "style" not in line_of_id("nauto") and hand("na") == {"left": 101, "top": 300},
           f"an Auto and a Manual thing selected, →: the Manual one did not move alone by 1, the Auto one staying the layout's: {line_of_id('nauto')!r}, {hand('na')}, also {state()['also']}")
    page.keyboard.press("Control+z")
    frames()
    expect(text() == before, "one Ctrl+Z did not take back → on an Auto and a Manual thing")

    # Manual and Auto (Benjamin via RELAY, 2026-12-03, later; 2026-12-04): a drag keeps the thing's mode and never
    # changes it. An Auto paragraph moves among the layout's places (an outline where it would land, the others
    # moving aside) and drops into the layout; Shift held changes nothing of that. A Manual one moves freely and
    # stays Manual wherever it lands; Shift locks it across or down. Ctrl+Shift+A switches the mode.
    page.keyboard.press("Escape")
    setup = """SlideEditor.internal.setText('<section>\\n<h2>Places</h2>\\n<p id="pa">First</p>\\n<p id="pflow">Flowing text</p>\\n<p id="pb">Last</p>\\n'
              + '<p id="pfree" style="position:absolute; left:760px; top:480px; width:220px">Free one</p>\\n</section>\\n', true)"""
    page.evaluate(setup)
    frames()
    line_of = lambda i: next((l for l in text().splitlines() if f'id="{i}"' in l), "")  # noqa: E731
    rect = lambda sel: page.locator(sel).bounding_box()  # noqa: E731
    lit = lambda: page.evaluate("[...document.querySelectorAll('.edit-box:not(.also) .edit-mode button.on')].map((b) => b.dataset.mode)")  # noqa: E731
    outlined = lambda: page.locator("body > .reveal .edit-slot.on").count()  # noqa: E731
    c = centre("section.present #pflow")
    page.mouse.move(*c)
    page.mouse.down()
    page.mouse.move(c[0] + 200 * box[2], c[1] + 120 * box[2], steps=6)
    plain = {"slots": outlined(), "lit": lit()}
    p1 = rect("section.present #pflow")
    # Shift pressed, the pointer still: still Auto with its outline, put back on its row (locked across, as the drag went
    # mostly across); let go: the same.
    page.keyboard.down("Shift")
    frames()
    p2 = rect("section.present #pflow")
    shifted = {"slots": outlined(), "stand-ins": page.locator("body > .reveal .edit-standin").count(), "lit": lit()}
    page.keyboard.up("Shift")
    frames()
    again = {"slots": outlined(), "lit": lit()}
    expect(plain == {"slots": 1, "lit": ["auto"]} and shifted["slots"] == 1 and shifted["lit"] == ["auto"] and again == {"slots": 1, "lit": ["auto"]}
           and abs(p1["x"] - p2["x"]) < 1 and p2["y"] < p1["y"] - 50,
           f"dragging an Auto thing: the outline and Auto lit, Shift changing nothing of its mode but locking it across (back on its row, the drag going mostly across): {plain}, {shifted}, {again}, {p1} → {p2}")
    # Over the first paragraph: the outline goes there and the first paragraph moves aside (down); the paragraph follows the pointer.
    a1 = rect("section.present #pa")
    to = centre("section.present #pa")
    page.mouse.move(to[0], to[1] - 4, steps=4)
    page.wait_for_timeout(350)
    a2, p3 = rect("section.present #pa"), rect("section.present #pflow")
    expect(a2["y"] > a1["y"] + 5 and abs(p3["x"] + p3["width"] / 2 - to[0]) < 8 and abs(p3["y"] + p3["height"] / 2 - (to[1] - 4)) < 8,  # (snapping may shift it a few px)
           f"dragging an Auto thing the others did not move aside, or it did not follow the pointer: {a1} → {a2}, the paragraph at {p3}, the pointer at {to}")
    shot("auto-drag")
    page.mouse.up()
    frames()
    text_now = text()
    expect("position" not in line_of("pflow") and text_now.index('id="pflow"') < text_now.index('id="pa"'),
           f"an Auto thing dropped did not go into the layout where the outline was: {text_now}")
    expect(page.locator("body > .reveal .edit-standin").count() == 0, "the stand-in stayed on the slide after the drop")
    # After the glide: no outline or stand-in left, and the selection frame on the paragraph's new place.
    on = lambda f, n: f and n and abs(f["x"] - n["x"]) < 3 and abs(f["y"] - n["y"]) < 3  # noqa: E731
    fixture.until(lambda: on(rect(".edit-box:not(.also)"), rect("section.present #pflow")), 3)
    shot("auto-drop")
    frame, now_at = rect(".edit-box:not(.also)"), rect("section.present #pflow")
    left = page.evaluate("document.querySelectorAll('body > .reveal .edit-slot, body > .reveal .edit-standin, .ov-layer .ag-area, .ov-layer .ag-line').length")
    expect(left == 0 and frame and abs(frame["x"] - now_at["x"]) < 3 and abs(frame["y"] - now_at["y"]) < 3,
           f"after an Auto drop and the glide something was left, or the frame is not on the paragraph: {left} left, the frame {frame}, the paragraph {now_at}")
    # An Auto drop far from the outline: it glides the whole way, and nothing stays where it was let go
    # (the layout overlay on: its boxes drawn again when the glide ends, Benjamin's leftover box).
    page.evaluate("SlideOverlay.toggle(true)")
    c = centre("section.present #pflow")
    page.mouse.move(*c)
    page.mouse.down()
    page.mouse.move(c[0] + 30, c[1] + 30, steps=3)
    page.mouse.move(*at(1000, 600), steps=8)
    page.mouse.up()
    page.wait_for_timeout(500)
    shot("auto-drop-far")
    stray = page.evaluate("""(() => {
              const things = [...document.querySelectorAll('body > .reveal .slides section.present .slide-body > *, body > .reveal .slides section.present > *')].map((e) => e.getBoundingClientRect());
              return [...document.querySelectorAll('.ov-layer .ov-el:not(.ov-inner)')].map((b) => b.getBoundingClientRect())
                .filter((b) => !things.some((t) => Math.abs(t.x - b.x) < 3 && Math.abs(t.y - b.y) < 3)).length; })()""")
    strays = page.evaluate("""(() => {
              const things = [...document.querySelectorAll('body > .reveal .slides section.present .slide-body > *, body > .reveal .slides section.present > *')].map((e) => e.getBoundingClientRect());
              return [...document.querySelectorAll('.ov-layer .ov-el:not(.ov-inner)')].filter((b) => { const r = b.getBoundingClientRect(); return !things.some((t) => Math.abs(t.x - r.x) < 3 && Math.abs(t.y - r.y) < 3); })
                .map((b) => [b.textContent, Math.round(b.getBoundingClientRect().x), Math.round(b.getBoundingClientRect().y)]); })()""")
    page.evaluate("SlideOverlay.toggle(false)")
    expect(stray == 0, f"the layout overlay kept {stray} box(es) where nothing is after an Auto drop: {strays}, the paragraph at {rect('section.present #pflow')}")
    frame, now_at = rect(".edit-box:not(.also)"), rect("section.present #pflow")
    left = page.evaluate("document.querySelectorAll('body > .reveal .edit-slot, body > .reveal .edit-standin, .ov-layer .ag-area, .ov-layer .ag-line').length")
    expect("position" not in line_of("pflow") and left == 0 and frame and abs(frame["x"] - now_at["x"]) < 3 and abs(frame["y"] - now_at["y"]) < 3,
           f"after a far Auto drop something was left, or the frame is not on the paragraph: {left} left, the frame {frame}, the paragraph {now_at}, {line_of('pflow')!r}")
    # Shift held at the drop of an Auto thing: it stays Auto, dropped into the layout.
    c = centre("section.present #pflow")
    page.mouse.move(*c)
    page.mouse.down()
    page.mouse.move(c[0] + 20, c[1] + 20, steps=2)
    page.keyboard.down("Shift")
    page.mouse.move(c[0] + 150 * box[2], c[1] + 150 * box[2], steps=5)
    frames()
    during = {"lit": lit(), "stand-ins": page.locator("body > .reveal .edit-standin").count()}
    page.mouse.up()
    page.keyboard.up("Shift")
    page.wait_for_timeout(500)
    expect(during == {"lit": ["auto"], "stand-ins": 1} and "position" not in line_of("pflow"),
           f"Shift held at an Auto thing's drop changed its mode: {during}, {line_of('pflow')!r}")
    # Ctrl+Shift+A switches the selected thing to Manual (and back), one step each.
    page.keyboard.press("Control+Shift+A")
    frames()
    expect("position:absolute" in line_of("pflow") and lit() == ["manual"], f"Ctrl+Shift+A did not make it Manual: {line_of('pflow')!r}, {lit()}")
    page.keyboard.press("Control+Shift+A")
    frames()
    expect("position" not in line_of("pflow") and lit() == ["auto"], f"Ctrl+Shift+A again did not make it Auto: {line_of('pflow')!r}, {lit()}")
    page.keyboard.press("Control+Shift+A")
    frames()
    # A Manual thing dragged without Shift stays by hand: no outline, Manual lit.
    c = centre("section.present #pflow")
    page.mouse.move(*c)
    page.mouse.down()
    page.mouse.move(c[0] - 60 * box[2], c[1] - 30 * box[2], steps=5)
    frames()
    during = {"lit": lit(), "slots": page.locator("body > .reveal .edit-slot").count()}
    page.mouse.up()
    frames()
    expect(during == {"lit": ["manual"], "slots": 0} and "position:absolute" in line_of("pflow"),
           f"a Manual thing dragged without Shift did not stay by hand: {during}, {line_of('pflow')!r}")
    # The Auto button come under a pointer that stays where it is shows no outline (Benjamin, 2026-12-22); the pointer moved
    # onto it does, and off it again takes it away.
    auto = centre(".edit-box:not(.also) .edit-mode [data-mode=auto]")
    page.mouse.move(auto[0], auto[1] + 30 * box[2])
    frames()
    for _ in range(3):
        page.keyboard.press("Shift+ArrowDown")
    page.wait_for_timeout(300)
    under, still = page.evaluate("([x, y]) => !!document.elementFromPoint(x, y).closest('[data-mode=auto]')", [auto[0], auto[1] + 30 * box[2]]), outlined()
    page.mouse.move(auto[0] + 2, auto[1] + 30 * box[2] + 1)
    page.wait_for_timeout(100)
    jiggled = outlined()
    page.mouse.move(auto[0], auto[1] + 200, steps=3)
    page.mouse.move(auto[0], auto[1] + 30 * box[2], steps=3)
    page.wait_for_timeout(100)
    onto = outlined()
    page.mouse.move(auto[0], auto[1] + 200, steps=3)
    page.wait_for_timeout(100)
    expect(under and [still, jiggled, onto, outlined()] == [0, 0, 1, 0], f"the Auto button under a still pointer, a small move on it, the pointer moved onto it, then off: outlines {[still, jiggled, onto, outlined()]}, the button under the pointer {under}")
    # Shift while dragging a Manual thing: only across (the way the drag goes), still Manual, over the layout's places too.
    import re as _re
    place_of = lambda i: tuple(int(v) for v in _re.search(r"left:(-?\d+)px; top:(-?\d+)px", line_of(i)).groups())  # noqa: E731
    before = place_of("pfree")
    c = centre("section.present #pfree")
    page.mouse.move(*c); page.mouse.down(); page.mouse.move(c[0] - 40, c[1] - 6, steps=3); page.keyboard.down("Shift")
    page.mouse.move(c[0] - 400 * box[2], c[1] - 150 * box[2], steps=8); page.mouse.up(); frames()
    page.keyboard.up("Shift")
    after = place_of("pfree")
    expect(after[1] == before[1] and after[0] < before[0] - 300, f"Shift+drag did not keep a Manual paragraph on its line: {before} → {after}")
    c = centre("section.present #pfree")
    page.mouse.move(*c); page.mouse.down(); page.mouse.move(c[0] - 4, c[1] - 40, steps=3); page.keyboard.down("Shift")
    page.mouse.move(c[0] - 150 * box[2], c[1] - 200 * box[2], steps=8); page.mouse.up(); frames()
    page.keyboard.up("Shift")
    again_at = place_of("pfree")
    expect(again_at[0] == after[0] and again_at[1] < after[1] - 150 and "position:absolute" in line_of("pfree"),
           f"Shift+drag down the slide did not keep it in its column, or it left Manual: {after} → {again_at}, {line_of('pfree')!r}")
    # A text's corner (Benjamin, 2026-12-11, unchanged): wider, the same with Shift or without; only a picture's
    # or shape's corner keeps its proportions with Shift (editor-check, shapes-check).
    def corner(shift):
        h = centre('.edit-box:not(.also) .edit-handle[data-h="se"]')
        page.mouse.move(*h); page.mouse.down()
        if shift:
            page.keyboard.down("Shift")
        page.mouse.move(h[0] + 80 * box[2], h[1] + 30 * box[2], steps=6); page.mouse.up(); frames()
        if shift:
            page.keyboard.up("Shift")
        got = line_of("pfree")
        page.keyboard.press("Control+z"); frames()
        return got
    width_of = lambda line: int(_re.search(r"width:(\d+)px", line).group(1)) if _re.search(r"width:(\d+)px", line) else 0  # noqa: E731
    text0 = line_of("pfree")
    plain, shifted = corner(False), corner(True)
    expect(plain == shifted and width_of(plain) > width_of(text0) + 50 and line_of("pfree") == text0,
           f"a text's corner is not the same with Shift and without, or did not widen it: {text0!r} → {plain!r} / {shifted!r}")
    # Tab while dragging (Benjamin via RELAY, 2026-12-04): Manual and Auto switched live, each press again; the drop keeps
    # the mode it has then; the page's focus never moves. A Manual paragraph Tabbed into the layout, then an Auto one out.
    focus0 = page.evaluate("document.activeElement && (document.activeElement.className || document.activeElement.localName)")
    c = centre("section.present #pfree")
    page.mouse.move(*c); page.mouse.down(); page.mouse.move(c[0] - 300 * box[2], c[1] - 200 * box[2], steps=6)
    page.keyboard.press("Tab"); frames()
    one = {"lit": lit(), "stand-ins": page.locator("body > .reveal .edit-standin").count(), "shown": page.locator("section.present #pfree").is_visible()}
    page.keyboard.press("Tab"); frames()
    two = {"lit": lit(), "stand-ins": page.locator("body > .reveal .edit-standin").count()}
    page.keyboard.press("Tab"); frames()
    three = {"lit": lit(), "focus": page.evaluate("document.activeElement && (document.activeElement.className || document.activeElement.localName)")}
    page.mouse.up(); page.wait_for_timeout(400)
    expect(one == {"lit": ["auto"], "stand-ins": 1, "shown": True} and two == {"lit": ["manual"], "stand-ins": 0} and three == {"lit": ["auto"], "focus": focus0},
           f"Tab while dragging a Manual thing did not switch it live (Auto, Manual, Auto) or moved the focus: {one}, {two}, {three}, focus before {focus0}")
    expect("position" not in line_of("pfree") and lit() == ["auto"], f"a Manual thing Tabbed to Auto did not drop into the layout: {line_of('pfree')!r}, {lit()}")
    page.keyboard.press("Control+z"); frames()
    expect("position:absolute" in line_of("pfree"), f"one Ctrl+Z did not put the Tabbed drop back: {line_of('pfree')!r}")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.evaluate(setup)  # (afresh: the Shift drags above left the free paragraph over the last one)
    frames()
    c = centre("section.present #pb")
    page.mouse.move(*c); page.mouse.down(); page.mouse.move(c[0] + 250 * box[2], c[1] + 120 * box[2], steps=6)
    pre = {"lit": lit(), "dragging": page.evaluate("SlideEditor.host.dragging"), "typing": page.evaluate("!!SlideEditor.host.editing")}
    page.keyboard.press("Tab"); frames()
    out = {"lit": lit(), "stand-ins": page.locator("body > .reveal .edit-standin").count(), "pre": pre, "dragging": page.evaluate("SlideEditor.host.dragging")}
    page.mouse.up(); page.wait_for_timeout(400)
    expect(out["lit"] == ["manual"] and out["stand-ins"] == 0 and "position:absolute" in line_of("pb"),
           f"Tab while dragging an Auto thing did not take it out of the layout, Manual where it was let go: {out}, {line_of('pb')!r}")
    page.keyboard.press("Control+z"); frames()
    # The buttons under the selection say their names beside their icons, never cut.
    c = centre("section.present #pfree")
    page.mouse.click(*c); frames()
    named = page.evaluate("[...document.querySelectorAll('.edit-box:not(.also) .edit-mode button')].map((b) => [b.textContent.trim(), !!b.querySelector('svg'), b.scrollWidth <= b.clientWidth + 1])")
    expect(named == [["Manual", True, True], ["Auto", True, True]], f"the mode buttons do not show icon and name, whole: {named}")
    tip = page.evaluate("[...document.querySelectorAll('.edit-mode button')].map((b) => b.title)")
    expect(all("Tab while dragging" in t for t in tip), f"the mode buttons' tips do not name Tab while dragging: {tip}")
    tip = page.evaluate("[...document.querySelectorAll('.edit-mode button')].map((b) => b.title)")
    order = page.evaluate("[...document.querySelectorAll('.edit-mode button')].map((b) => b.dataset.mode || b.textContent.trim())")
    expect(any("Ctrl+Shift+A" in t for t in tip) and not any("hold Shift" in t for t in tip) and order and "anual" in order[0],
           f"the Manual and Auto buttons do not name Ctrl+Shift+A, or Manual is not first: {order}, {tip}")
    # New things come in placed by hand (Preferences → New things are), where the layout put them.
    page.keyboard.press("Escape")
    page.evaluate("SlideEditor.host.addText && SlideEditor.host.addText()")
    page.keyboard.press("Escape")
    frames()
    added = next((l for l in text().splitlines() if "data-placeholder" in l and "<p" in l), "")
    expect("position:absolute" in added, f"a new text box did not come in placed by hand: {added!r}")
    # Resizing: snapped to another thing's width; only its W × H in a pill under it (2026-12-11, as Figma's), the equal
    # widths marked and the distances shown while Alt is held, gone when it is let go.
    page.keyboard.press("Escape")
    page.evaluate("""SlideEditor.internal.setText('<section>\\n<div id="sa" style="position:absolute; left:100px; top:100px; width:300px; height:120px; background:#ccc"></div>\\n'
              + '<div id="sb" style="position:absolute; left:100px; top:400px; width:200px; height:120px; background:#ccc"></div>\\n</section>\\n', true)""")
    frames()
    page.mouse.click(*centre("section.present #sb"))
    frames()
    hb = page.locator('.edit-box:not(.also) .edit-handle[data-h="e"]').bounding_box()
    h0 = (hb["x"] + hb["width"] / 2, hb["y"] + hb["height"] / 2)
    page.mouse.move(*h0)
    page.mouse.down()
    page.mouse.move(h0[0] + 97 * box[2], h0[1], steps=6)
    page.wait_for_timeout(60)
    marks = lambda: page.evaluate("[[...document.querySelectorAll('.ov-layer .ag-pill')].map((p) => p.textContent), document.querySelectorAll('.ov-layer .ag-size, .ov-layer .ag-dist').length]")  # noqa: E731
    plain = marks()
    pill = page.evaluate("(() => { const p = document.querySelector('.ov-layer .ag-pill').getBoundingClientRect(), b = document.querySelector('section.present #sb').getBoundingClientRect(); return [p.top >= b.bottom, Math.abs((p.left + p.right) / 2 - (b.left + b.right) / 2) < 2]; })()")
    page.keyboard.down("Alt")
    page.wait_for_timeout(60)
    held = marks()
    page.keyboard.up("Alt")
    page.wait_for_timeout(60)
    after = marks()
    page.mouse.up()
    frames()
    width = re.search(r'id="sb" style="[^"]*width:(\d+)px', text())
    expect(width and width.group(1) == "300", f"resizing to another thing's width did not snap to it: {width and width.group(1)}")
    expect(plain == [["300 × 120"], 0] and pill == [True, True], f"while resizing only a W × H pill centred under it: {plain}, {pill}")
    expect(held[1] >= 3 and after == plain, f"Alt held while resizing: the equal widths and distances, gone when let go: {held}, then {after}")
    # View → Snap to guides off: no snapping.
    page.evaluate("SlideCore.prefs()['editor.snap'] = false")
    page.mouse.click(*centre("section.present #sb"))
    hb = page.locator('.edit-box:not(.also) .edit-handle[data-h="e"]').bounding_box()
    h0 = (round(hb["x"] + hb["width"] / 2), round(hb["y"] + hb["height"] / 2))  # (whole px: Firefox floors fractions)
    h1 = round(h0[0] - 5 * box[2])
    page.mouse.move(*h0)
    page.mouse.down()
    page.mouse.move(round(h0[0] + 30 * box[2]), h0[1], steps=4); page.mouse.move(h1, h0[1], steps=4)
    page.mouse.up()
    frames()
    width = re.search(r'id="sb" style="[^"]*width:(\d+)px', text())
    want = round(300 + (h1 - h0[0]) / box[2])
    expect(width and abs(int(width.group(1)) - want) <= 1 and width.group(1) != "300", f"with Snap to guides off a resize still snapped: {width and width.group(1)} for {want}")
    page.evaluate("SlideCore.prefs()['editor.snap'] = true")
    # The floating toolbar: a few tools just above what is chosen (below when there is no room), inside the slide,
    # hidden while dragging, faded when the pointer is far, reached with Alt+F10, off in Preferences.
    page.keyboard.press("Escape")
    page.evaluate("""SlideEditor.internal.setText('<section>\\n<p id="fa" style="position:absolute; left:400px; top:400px; width:300px">Floating</p>\\n'
              + '<p id="fb" style="position:absolute; left:400px; top:40px; width:300px">At the top</p>\\n</section>\\n', true)""")
    frames()
    page.mouse.click(*centre("section.present #fa"))
    frames()
    fl = lambda: page.locator(".edit-float:not([hidden])")  # noqa: E731
    tools_in = lambda: page.evaluate("[...document.querySelectorAll('.edit-float:not([hidden]) [data-tool]')].map((b) => b.dataset.tool)")  # noqa: E731
    slide_r = page.locator("body > .reveal .slides section.present").bounding_box()
    fr, er = fl().bounding_box() if fl().count() else None, page.locator("section.present #fa").bounding_box()
    # (the font list's Aa first since 0.4, 2026-12-09)
    expect(tools_in() == ["font-family", "bold", "italic", "underline", "smaller", "size", "larger", "colour", "link", "area"], f"the floating toolbar for text holds {tools_in()}")
    expect(fr and fr["y"] + fr["height"] <= er["y"] and fr["x"] >= slide_r["x"] - 1 and fr["x"] + fr["width"] <= slide_r["x"] + slide_r["width"] + 1,
           f"the floating toolbar is not just above the text, inside the slide: {fr} over {er}")
    page.mouse.click(*centre("section.present #fb"))
    frames()
    fr, er = fl().bounding_box(), page.locator("section.present #fb").bounding_box()
    expect(fr["y"] >= er["y"] + er["height"], f"with no room above, the floating toolbar is not below the text: {fr} under {er}")
    # Hidden while dragging, back after.
    c = centre("section.present #fa")
    page.mouse.click(*c)
    page.mouse.move(*c)
    page.mouse.down()
    page.mouse.move(c[0] + 40, c[1] + 30, steps=4)
    hidden_mid = page.evaluate("getComputedStyle(document.querySelector('.edit-float')).display") == "none"
    page.mouse.up()
    frames()
    expect(hidden_mid and fl().count() == 1 and fl().is_visible(), f"the floating toolbar did not hide while dragging and come back after (hidden mid-drag {hidden_mid})")
    page.mouse.move(5, 5)
    frames()
    expect(page.locator(".edit-float.far").count() == 1, "the floating toolbar does not fade with the pointer far away")
    # Keys: Alt+F10 into it, → to the next button, Esc back out.
    page.keyboard.press("Alt+F10")
    first = page.evaluate("document.activeElement.dataset.tool")
    page.keyboard.press("ArrowRight")
    second = page.evaluate("document.activeElement.dataset.tool")
    page.keyboard.press("Escape")
    out = page.evaluate("!document.activeElement.closest('.edit-float')")
    expect(first == "font-family" and second == "bold" and out and state()["selected"] == "p", f"Alt+F10 / → / Esc in the floating toolbar went {first} → {second}, out {out}, {state()['selected']}")
    # A click on its Bold makes the text bold.
    page.mouse.click(*centre("section.present #fa"))
    page.mouse.click(*centre("section.present #fa"))  # (typing)
    page.keyboard.press("Control+a")
    fl().locator('[data-tool="bold"]').click()
    page.keyboard.press("Escape")
    expect("<b>Floating</b>" in text() or "<strong>Floating</strong>" in text(), f"Bold in the floating toolbar did not make the text bold: {text()}")
    # Several chosen: Line up and Distribute.
    page.keyboard.press("Escape")
    page.keyboard.press("Control+a")
    frames()
    expect(tools_in()[:2] == ["line-up", "distribute"], f"the floating toolbar for several things holds {tools_in()}")
    page.evaluate("SlideCore.prefs()['editor.float'] = false")
    page.mouse.click(*centre("section.present #fa"))
    frames()
    expect(fl().count() == 0, "with the floating toolbar off in Preferences, it still shows")
    page.evaluate("SlideCore.prefs()['editor.float'] = true")
    shot("float")

    # Ctrl+click takes one thing out of several (Ctrl+drag and pasting twice: paste-check).
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.mouse.click(*centre("section.present #fb"))
    page.keyboard.down("Control")
    page.mouse.click(*centre("section.present #fa"))
    frames()
    two = state()["also"]
    page.mouse.click(*centre("section.present #fb"))
    page.keyboard.up("Control")
    frames()
    expect(two == 1 and state()["also"] == 0 and state()["selected"] == "p" and page.evaluate("SlideEditor.host.selected.id") == "fa",
           f"Ctrl+click did not add one thing and then take the first one out: also {two} → {state()['also']}")
    # Turning (Benjamin, 2026-12-03): the handle above the frame, Shift's 15° steps, Ctrl+Z, a side handle along the
    # turned side, a thing placed by the layout turned in place, the slide's edge on the turned box.
    page.evaluate("""SlideEditor.internal.setText('<section>\\n<h2>Turn me</h2>\\n<p id="ra" style="position:absolute; left:400px; top:300px; width:300px; height:60px" data-fit="fixed">Turned box</p>\\n</section>\\n', true)""")
    frames()
    ra = lambda: next(l for l in text().splitlines() if 'id="ra"' in l)  # noqa: E731
    page.mouse.click(*centre("section.present #ra"))
    frames()
    knob = page.locator(".edit-box:not(.also) .edit-rotate")
    if expect(knob.is_visible(), "a selected text box has no turn handle above its frame"):
        c = centre("section.present #ra")
        drag(centre(".edit-box:not(.also) .edit-rotate"), (c[0] + 200, c[1]), steps=12)
        expect("rotate:90deg" in ra() and "left:400px" in ra() and "top:300px" in ra(), f"dragging the turn handle to the right did not turn it a quarter in place: {ra()}")
        page.keyboard.down("Shift")
        drag(centre(".edit-box:not(.also) .edit-rotate"), (c[0] + 160, c[1] + 70), steps=12)
        page.keyboard.up("Shift")
        angle = float(re.search(r"rotate:(-?[\d.]+)deg", ra()).group(1))
        expect(angle % 15 == 0 and angle != 90, f"Shift did not turn it in steps of 15°: {ra()}")
        page.keyboard.press("Control+z")
        frames()
        expect("rotate:90deg" in ra(), f"Ctrl+Z did not take the turn back: {ra()}")
        # Turned a quarter, the right-hand handle sits at the bottom: dragged 50 px down, the box is 50 px wider along
        # its own side, its other end where it was (its centre 25 px lower, so left 25 less and top 25 more).
        e = centre('.edit-box:not(.also) .edit-handle[data-h="e"]')
        drag(e, (e[0], e[1] + 50 * box[2]), steps=10)
        got = {k: int(v) for k, v in re.findall(r"(left|top|width):(-?\d+)px", ra())}
        shot("turned")
        expect(abs(got["width"] - 350) <= 2 and abs(got["left"] - 375) <= 2 and abs(got["top"] - 325) <= 2, f"resizing the turned box did not keep its far side in place: {ra()}")
        # The slide's edge measures the turned box: a long box turned near the right edge crosses it.
        page.evaluate("SlideEditor.internal.setText('<section>\\n<h2>Turn me</h2>\\n<p id=\"ra\" style=\"position:absolute; left:900px; top:300px; width:500px\">Long</p>\\n</section>\\n', true)")
        frames()
        expect(page.evaluate("SlideEdge.shown()") is not None, "a box across the edge is not marked")
        page.evaluate("SlideEditor.internal.setText('<section>\\n<h2>Turn me</h2>\\n<p id=\"ra\" style=\"position:absolute; left:960px; top:200px; width:400px; rotate:90deg\">Long</p>\\n</section>\\n', true)")
        frames()
        expect(page.evaluate("SlideEdge.shown()") is None, "a long box turned upright inside the slide is still marked as crossing the edge (its unturned box was measured)")
        # Placed by the layout: turned (Arrange → Rotate right 90°) it is placed by hand where it stands, the same step
        # (Benjamin, 2026-12-22); the turn handle the same; back to Auto it stands straight.
        heading = lambda: next(l for l in text().splitlines() if "Turn me" in l)  # noqa: E731
        before = text()
        page.mouse.click(*centre("section.present h2"))
        frames()
        stood = page.evaluate("(() => { const h = SlideEditor.host, r = h.rectOf(h.liveOf(h.selected)); return [r.x + r.w / 2, r.y + r.h / 2]; })()")
        page.evaluate("SlideEditor.host.turn(undefined, 90)")
        frames()
        stands = page.evaluate("(() => { const h = SlideEditor.host, r = h.rectOf(h.liveOf(h.selected)); return [r.x + r.w / 2, r.y + r.h / 2]; })()")
        expect("rotate:90deg" in heading() and "position:absolute" in heading() and abs(stood[0] - stands[0]) < 2 and abs(stood[1] - stands[1]) < 2,
               f"a heading placed by the layout, turned, is not placed by hand where it stood: {heading()}, {stood} {stands}")
        # Only the frame turns: the Manual and Auto buttons stay level, under the turned thing's lowest point (RELAY, 2026-12-22).
        level = page.evaluate("""(() => { const m = document.querySelector('.edit-box:not(.also) .edit-mode'), b = m.getBoundingClientRect(), k = b.width / m.offsetWidth, h = SlideEditor.host;
            const t = h.liveOf(h.selected).getBoundingClientRect();
            return { wide: b.width > 2 * b.height, scale: Math.abs(b.height / m.offsetHeight - k) < 0.05, under: b.top - t.bottom, mid: (b.left + b.right) / 2 - (t.left + t.right) / 2 }; })()""")
        expect(level["wide"] and level["scale"] and 0 < level["under"] < 30 and abs(level["mid"]) < 3, f"the Manual and Auto buttons of a turned thing do not stand level under it: {level}")
        page.evaluate("SlideEditor.host.setMode('auto')")
        frames()
        expect("rotate" not in heading() and "position" not in heading(), f"a turned thing set back to Auto is not straight in the layout: {heading()}")
        page.keyboard.press("Control+z")
        page.keyboard.press("Control+z")
        frames()
        expect(text() == before, "one Ctrl+Z each did not take Auto and the turn with its place back")
        page.mouse.click(*centre("section.present h2"))
        frames()
        c = centre("section.present h2")
        drag(centre(".edit-box:not(.also) .edit-rotate"), (c[0] + 200, c[1]), steps=12)
        frames()
        expect("rotate:90deg" in heading() and "position:absolute" in heading(), f"the turn handle on a heading placed by the layout did not place it by hand: {heading()}")
        page.keyboard.press("Control+z")
        frames()
        expect(text() == before, "one Ctrl+Z did not take the turn handle's turn and place back")
    # The Manual and Auto buttons never cover the thing right under the selection: they stand inside its bottom edge then, at
    # the right end of a low thing, and under it as before where there is room (Benjamin, 2026-12-22).
    page.keyboard.press("Escape")
    page.evaluate("""SlideEditor.internal.setText('<section>\\n' + [['tall', 100, 60, 180], ['under', 100, 246, 60], ['low', 600, 60, 44], ['next', 600, 108, 60], ['alone', 600, 400, 180]]
              .map(([id, x, y, h]) => `  <div class="el el-text" id="${id}" data-fit="fixed" style="position:absolute; left:${x}px; top:${y}px; width:400px; height:${h}px"><p>${id}</p></div>\\n`).join('') + '</section>\\n', true)""")
    frames()
    met = lambda p, q: p["x"] < q["x"] + q["width"] - 1 and q["x"] < p["x"] + p["width"] - 1 and p["y"] < q["y"] + q["height"] - 1 and q["y"] < p["y"] + p["height"] - 1  # noqa: E731
    stands = {}
    for name, below in (("tall", "under"), ("low", "next"), ("alone", None)):
        page.mouse.click(*centre(f"section.present #{name}"))
        frames()
        pill, thing = rect(".edit-box:not(.also) .edit-mode"), rect(f"section.present #{name}")
        shot(f"pill-{name}")
        stands[name] = [pill["y"] + pill["height"] <= thing["y"] + thing["height"] + 1, bool(below) and met(pill, rect(f"section.present #{below}")), pill["x"] + pill["width"] > thing["x"] + thing["width"] * 0.9]
        page.keyboard.press("Escape")
    expect(stands == {"tall": [True, False, False], "low": [True, False, True], "alone": [False, False, False]}, f"the Manual and Auto buttons, [inside the thing, over the one below, at its right end]: {stands}")
    # They never come under the pointer that chose the thing: a double click on a short heading with something right under it
    # types in it (they stand beside it), as does one low in the middle of a tall thing (they stand beside it too).
    page.evaluate("""SlideEditor.internal.setText('<section>\\n' + [['short', 100, 60, 190, 44], ['s2', 100, 106, 600, 60], ['high', 100, 300, 300, 160], ['h2', 100, 464, 600, 60]]
              .map(([id, x, y, w, h]) => `  <div class="el el-text" id="${id}" data-fit="fixed" style="position:absolute; left:${x}px; top:${y}px; width:${w}px; height:${h}px"><p>${id} words</p></div>\\n`).join('') + '</section>\\n', true)""")
    frames()
    for name, down in (("short", 0.5), ("high", 0.85)):
        b = rect(f"section.present #{name}")
        spot = (b["x"] + b["width"] / 2, b["y"] + b["height"] * down)
        page.mouse.click(*spot)
        page.wait_for_timeout(600)
        over = page.evaluate("([x, y]) => !!document.elementFromPoint(x, y).closest('.edit-mode')", list(spot))
        shot(f"pill-pointer-{name}")
        page.mouse.dblclick(*spot)
        frames()
        expect(not over and page.evaluate("SlideEditor.state().typing"), f"a click, then a double click on the same spot of the {name} thing did not type in it (the buttons under the pointer: {over})")
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
    # Nor over the thing's own words, however small it is and wherever the pointer comes from later: one word in a wide
    # box, one in the middle of its box, and a box hardly wider than its word, each with something right under it. Selected
    # without the pointer, neither the buttons nor the floating toolbar lie on the word, and a double click on it types.
    page.mouse.move(5, 5)
    page.evaluate("""SlideEditor.internal.setText('<section>\\n' + [['wide', 100, 60, 400, 56, ''], ['w2', 100, 118, 600, 60, ''], ['mid', 100, 240, 400, 56, '; text-align:center'], ['m2', 100, 298, 600, 60, ''],
               ['tiny', 100, 420, 130, 56, ''], ['t2', 100, 478, 600, 60, '']]
              .map(([id, x, y, w, h, more]) => `  <div class="el el-text" id="${id}" style="position:absolute; left:${x}px; top:${y}px; width:${w}px${more}"><p>Gears</p></div>\\n`).join('') + '</section>\\n', true)""")
    frames()
    for name in ("wide", "mid", "tiny"):
        page.evaluate("(id) => { const h = SlideEditor.host; h.selectThese([h.sourceOf(document.querySelector(`section.present #${id}`))]); }", name)
        page.wait_for_timeout(500)
        lies = page.evaluate("""(id) => { const range = document.createRange(); range.selectNodeContents(document.querySelector(`section.present #${id} p`).firstChild);
            const word = range.getBoundingClientRect(), on = (sel) => { const e = document.querySelector(sel); if (!e || !e.offsetParent) return false; const b = e.getBoundingClientRect();
              return b.left < word.right && b.right > word.left && b.top < word.bottom && b.bottom > word.top; };
            return { pill: on('.edit-box:not(.also) .edit-mode'), bar: on('.edit-float'), at: [word.left + word.width / 2, word.top + word.height / 2] }; }""", name)
        shot(f"pill-word-{name}")
        page.mouse.dblclick(*lies["at"])
        frames()
        expect(not lies["pill"] and not lies["bar"] and page.evaluate("SlideEditor.state().typing"), f"the one word of the {name} box selected: the buttons or the floating toolbar lie on it, or a double click on it does not type: {lies}")
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        page.mouse.move(5, 5)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
