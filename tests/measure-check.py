#!/usr/bin/env python3
"""Guides and distances while placing by hand, as Figma's (2026-12-11): a nudged thing shows lines with their length
to its nearest neighbour on each side, else to the edge of the shape it lies on, else the slide's edge, for a moment;
with a thing selected, pointing at another shows nothing, and with Alt held the gap between the two (at the shape that
holds it, the four sides inside; off the slide, the selection's all round), gone when Alt is let go, a lone Alt's keyup
kept from the browser. A plain drag shows no distances, only the guides: a short line from it to what it lines up
with, an x at each point that lines up, that thing outlined; the slide's middle line spanning the slide. Alt held
during the drag shows the distances, gone when let go; Preferences → Show distances while dragging shows them in
every drag. Nothing is in the file. In Chromium and Firefox, on a throw-away copy of the library; with --shots, a
drag and a resize held mid-air on a light and a dark theme (Chromium).

usage: measure-check.py [--shots DIR]
"""
import os
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


# A shape holding three boxes (as Benjamin's quiz slides): A, B to its right, C under it.
SLIDE = """<section id="measured-boxes">
  <div class="el el-shape" style="position:absolute; left:60px; top:60px; width:1160px; height:600px">
    <svg class="shape" data-shape="rect" data-fill="#f8edcb" aria-hidden="true" viewBox="0 0 1160 600" preserveAspectRatio="none" data-stroke="none">
      <rect class="geom" x="0" y="0" width="1160" height="600" style="fill:#f8edcb; stroke:none"></rect>
    </svg>
  </div>
  <div class="el el-text" data-fit="fixed" style="position:absolute; left:100px; top:200px; width:200px; height:100px"><p>Box A</p></div>
  <div class="el el-text" data-fit="fixed" style="position:absolute; left:500px; top:200px; width:200px; height:100px"><p>Box B</p></div>
  <div class="el el-text" data-fit="fixed" style="position:absolute; left:100px; top:450px; width:200px; height:100px"><p>Box C</p></div>
</section>
"""
# Three boxes on a bare slide, for the pictures on a light and a dark theme.
THEMED = """<section id="guided-boxes">
  <div class="el el-text" data-fit="fixed" style="position:absolute; left:100px; top:200px; width:240px; height:120px; background:rgba(128,128,128,0.25)"><p>Box A</p></div>
  <div class="el el-text" data-fit="fixed" style="position:absolute; left:620px; top:200px; width:240px; height:120px; background:rgba(128,128,128,0.25)"><p>Box B</p></div>
  <div class="el el-text" data-fit="fixed" style="position:absolute; left:100px; top:440px; width:240px; height:120px; background:rgba(128,128,128,0.25)"><p>Box C</p></div>
</section>
"""

SAID = """(where) => [...document.querySelectorAll(where + ' .ag-dist > span')].map((s) => Number(s.textContent)).sort((a, b) => a - b)"""
# The guides drawn in the overlay's layer, in slide px: lines [x, y, w, h], the x marks [x, y], the outlines [x, y, w, h].
GUIDES = """(() => {
  const s = document.querySelector('body > .reveal .present').getBoundingClientRect(), k = s.width / 1280, r = (v) => Math.round(v / k);
  const box = (el) => { const b = el.getBoundingClientRect(); return [r(b.left - s.left), r(b.top - s.top), r(b.width), r(b.height)]; };
  const all = (sel) => [...document.querySelectorAll('.ov-layer ' + sel)];
  return { lines: all('.ag-line').map(box), crosses: all('.ag-x').map((el) => box(el).slice(0, 2)), targets: all('.ag-target').map(box), dists: all('.ag-dist').length };
})()"""


def run(s, kind):
    page = s.new_page(viewport=(1600, 950), timeout=8000, kind=kind)
    name = kind
    s.goto("/editor/?slide=examples/measured-boxes/slide.html", "html.deck-ready.editing", 500, page=page)
    # Slide px to the screen.
    frame = page.evaluate("(() => { const r = document.querySelector('body > .reveal .present').getBoundingClientRect(); return [r.left, r.top, r.width / 1280]; })()")
    at = lambda x, y: (frame[0] + x * frame[2], frame[1] + y * frame[2])  # noqa: E731
    said = lambda: page.evaluate(SAID, ".ag-measure:not([hidden])")  # noqa: E731
    shown = lambda: page.evaluate("!!document.querySelector('.ag-measure:not([hidden]) .ag-dist')")  # noqa: E731
    during = lambda: page.evaluate(SAID, ".ov-layer")  # noqa: E731

    page.mouse.click(*at(150, 220))
    page.wait_for_timeout(250)
    expect(page.evaluate("!!SlideEditor.host.selected && SlideEditor.host.selected.textContent.trim() === 'Box A'"), f"{name}: Box A not selected by a click")
    page.mouse.move(*at(1250, 700))  # (off the shape and the boxes, still on the slide)
    page.wait_for_timeout(150)
    expect(not shown(), f"{name}: distances shown with a selection and nothing pointed at: {said()}")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(200)
    expect(said() == [41, 140, 150, 199], f"{name}: after a nudge, A's distances (left to the shape 41, up to the shape 140, down to C 150, right to B 199): {said()}")
    fixture.shot(page, f"measure-nudge-{name}")
    page.wait_for_timeout(1600)
    expect(not shown(), f"{name}: the nudge's distances did not go a moment after: {said()}")

    # Pointing at B with A selected: nothing without Alt; with Alt held the gap between them, B outlined.
    page.mouse.move(*at(600, 230))
    page.wait_for_timeout(200)
    expect(not shown(), f"{name}: pointing at B without Alt shows distances: {said()}")
    page.evaluate("window.altUp = null; addEventListener('keyup', (e) => { if (e.key === 'Alt') window.altUp = e.defaultPrevented; })")
    page.keyboard.down("Alt")
    page.wait_for_timeout(200)
    expect(said() == [199] and page.locator(".ag-measure .ag-target").count() == 1, f"{name}: pointing at B with Alt held: {said()}")
    fixture.shot(page, f"measure-hover-{name}")
    # Pointing at C, which is below and not across: the gap down.
    page.mouse.move(*at(200, 500))
    page.wait_for_timeout(200)
    expect(said() == [150], f"{name}: pointing at C with Alt held: {said()}")
    # Pointing at the shape that holds A: its four sides inside the shape.
    page.mouse.move(*at(900, 600))
    page.wait_for_timeout(200)
    expect(said() == [41, 140, 360, 919], f"{name}: pointing at the shape that holds A with Alt held: {said()}")
    # Off the slide: the selection's all round while Alt is held, none when it is let go (a lone Alt: its keyup kept from the browser).
    page.mouse.move(5, 5)
    page.wait_for_timeout(200)
    expect(said() == [41, 140, 150, 199], f"{name}: Alt held, pointing at nothing: {said()}")
    page.keyboard.up("Alt")
    page.wait_for_timeout(200)
    expect(not shown(), f"{name}: Alt let go, distances still shown: {said()}")
    expect(page.evaluate("window.altUp") is True, f"{name}: a lone Alt's keyup reached the browser (its menu bar): {page.evaluate('window.altUp')}")

    # A plain drag: no distances, the guides to B (whose top, middle and bottom A's are on) from A to B only, an x at each point, B outlined.
    # (On whole page pixels from a whole start: Firefox gives the pointer in whole pixels, so a start between two of
    # them could make the 30 px drag 29 or 31 at a slide scale of about 1.)
    x0, y0 = (round(v) for v in at(150, 220))
    k = frame[2]
    page.mouse.move(x0, y0)
    page.mouse.down()
    page.mouse.move(x0 + round(20 * k), y0 + round(5 * k), steps=4)
    page.mouse.move(x0 + round(30 * k), y0 + round(3 * k), steps=4)
    page.wait_for_timeout(150)
    g = page.evaluate(GUIDES)
    expect(during() == [] and g["dists"] == 0, f"{name}: distances in a plain drag: {during()}")
    # (30 across and 3 down, its top snapped back to B's top line: A 131..331, B 500..700, both 200..300)
    near = lambda a, b: all(abs(p - q) <= 1 for p, q in zip(a, b))  # noqa: E731
    top = [line for line in g["lines"] if line[3] <= 1 and abs(line[1] - 200) <= 1]
    expect(len(top) == 1 and near(top[0], [131, 200, 569]), f"{name}: the guide along the tops runs from A to B only: {top} of {g['lines']}")
    mid = [c for c in g["crosses"] if abs(c[1] - 250) <= 1]
    expect(len(mid) == 2 and any(near(c, [231, 250]) for c in mid) and any(near(c, [600, 250]) for c in mid), f"{name}: the middles' guide has two x marks, A's and B's: {mid}")
    expect(any(near(c, [131, 200]) for c in g["crosses"]) and any(near(c, [700, 200]) for c in g["crosses"]), f"{name}: an x at each end of the tops' guide: {g['crosses']}")
    expect(len(g["targets"]) == 1 and near(g["targets"][0], [500, 200, 200, 100]), f"{name}: B (only) outlined: {g['targets']}")
    # Alt held during the drag: the distances to its neighbours; gone when let go.
    page.keyboard.down("Alt")
    page.wait_for_timeout(150)
    held = during()
    page.keyboard.up("Alt")
    page.wait_for_timeout(150)
    expect(held == [71, 140, 150, 169] and during() == [], f"{name}: Alt held while dragging A: {held}, let go: {during()}")
    # Its middle on the slide's middle (and the shape's): that guide spans the whole slide.
    page.mouse.move(x0 + round(440 * k), y0 + round(3 * k), steps=6)
    page.wait_for_timeout(150)
    g = page.evaluate(GUIDES)
    middle = [line for line in g["lines"] if line[2] <= 1 and abs(line[0] - 640) <= 1]
    expect(len(middle) == 1 and middle[0][1] <= 1 and abs(middle[0][3] - 720) <= 1, f"{name}: the guide on the slide's middle spans the slide: {middle} of {g['lines']}")
    page.mouse.move(x0 + round(30 * k), y0 + round(3 * k), steps=6)
    page.wait_for_timeout(100)
    page.mouse.up()
    page.wait_for_timeout(300)
    expect(during() == [] and page.evaluate(GUIDES)["lines"] == [], f"{name}: guides or distances left after the drag")
    # Preferences → Show distances while dragging: shown in every drag, without Alt.
    page.evaluate("SlideCore.prefs()['editor.show-distances'] = true")
    page.mouse.move(x0 + round(30 * k), y0 + round(3 * k))
    page.mouse.down()
    page.mouse.move(x0 + round(40 * k), y0 + round(3 * k), steps=4)
    page.mouse.move(x0 + round(30 * k), y0 + round(3 * k), steps=4)
    page.wait_for_timeout(150)
    pref = during()
    page.mouse.up()
    page.evaluate("SlideCore.prefs()['editor.show-distances'] = false")
    page.wait_for_timeout(300)
    expect(pref == [71, 140, 150, 169], f"{name}: with Show distances while dragging on, a plain drag's distances: {pref}")
    # Typing: none, even pointing at another thing with Alt held.
    page.keyboard.press("Enter")
    page.wait_for_timeout(200)
    page.mouse.move(*at(600, 230))
    page.keyboard.down("Alt")
    page.wait_for_timeout(200)
    expect(not shown(), f"{name}: distances shown while typing: {said()}")
    page.keyboard.up("Alt")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.wait_for_timeout(1200)
    with open(os.path.join(s.work, "slides", "examples", "measured-boxes", "slide.html"), encoding="utf-8") as f:
        written = f.read()
    expect("ag-" not in written and "left:131px" in written, f"{name}: the file after the moves: {written[:500]!r}")
    page.close()


def pictures(s):
    """With --shots: a drag lined up with B and a resize of C reaching B's left edge, each held mid-air, on a light
    theme and a dark one (Esc puts each back)."""
    for theme in ("light", "dark"):
        page = s.new_page(viewport=(1400, 860), timeout=8000)
        s.goto(f"/editor/?talk=guides-{theme}", "html.deck-ready.editing", 600, page=page)
        frame = page.evaluate("(() => { const r = document.querySelector('body > .reveal .present').getBoundingClientRect(); return [r.left, r.top, r.width / 1280]; })()")
        at = lambda x, y: (round(frame[0] + x * frame[2]), round(frame[1] + y * frame[2]))  # noqa: E731
        k = frame[2]
        page.mouse.click(*at(160, 240))
        page.wait_for_timeout(200)
        x0, y0 = at(160, 240)
        page.mouse.move(x0, y0)
        page.mouse.down()
        page.mouse.move(x0 + round(30 * k), y0 + round(8 * k), steps=4)
        page.mouse.move(x0 + round(60 * k), y0 + round(3 * k), steps=4)
        page.wait_for_timeout(200)
        g = page.evaluate(GUIDES)
        expect(g["lines"] and g["targets"] and not g["dists"], f"{theme}: the drag's guides: {g}")
        fixture.shot(page, f"guides-drag-{theme}")
        page.keyboard.press("Escape")
        page.mouse.up()
        page.wait_for_timeout(200)
        page.mouse.click(*at(160, 500))
        page.wait_for_timeout(200)
        hb = page.locator('.edit-box:not(.also) .edit-handle[data-h="e"]').bounding_box()
        h0 = (round(hb["x"] + hb["width"] / 2), round(hb["y"] + hb["height"] / 2))
        page.mouse.move(*h0)
        page.mouse.down()
        page.mouse.move(h0[0] + round(150 * k), h0[1], steps=4)
        page.mouse.move(h0[0] + round(278 * k), h0[1], steps=4)
        page.wait_for_timeout(200)
        pill = page.evaluate("[...document.querySelectorAll('.ov-layer .ag-pill')].map((p) => p.textContent)")
        expect(pill == ["520 × 120"], f"{theme}: the resize's pill: {pill}")
        drawn = page.evaluate("[...document.querySelectorAll('.ov-layer .ag-line')].map((l) => { const c = getComputedStyle(l); return [c.borderLeftColor, c.borderLeftWidth, c.width, c.opacity, getComputedStyle(l.parentElement).opacity]; })")
        expect(drawn and all(d[0] == "rgb(255, 36, 189)" and d[1] == "1px" and d[3] == "1" and d[4] == "1" for d in drawn), f"{theme}: the resize's guide in the guides' colour, 1 px: {drawn}")
        fixture.shot(page, f"guides-resize-{theme}")
        # The up-and-down guide painted 1 px wide on a whole page pixel at a fit zoom that is not 100% (a line between two
        # pixels is painted faint over both); its pixels are the guides' colour (above), as a line across is.
        box = page.evaluate("(() => { const b = document.querySelector('.ov-layer .ag-line.x').getBoundingClientRect(); return [b.left, b.width, devicePixelRatio]; })()")
        expect(abs(k - 1) > 0.02 and box[1] == 1 and abs(box[0] * box[2] - round(box[0] * box[2])) < 0.05, f"{theme}: the up-and-down guide at zoom {k:.2f}: left {box[0]}, width {box[1]} (whole pixel, 1 px)")
        page.keyboard.press("Escape")
        page.mouse.up()
        page.close()


def main():
    s = fixture.session(browser=False, slides={"examples/measured-boxes": SLIDE, "examples/guided-boxes": THEMED},
                        talks={f"guides-{theme}": {"title": f"Guides {theme}", "theme": {"name": name}, "outline": [{"slide": "examples/guided-boxes"}]}
                               for theme, name in (("light", "generic"), ("dark", "generic-dark"))})
    if fixture.ARGS and fixture.ARGS.shots:
        pictures(s)  # (first: under the suite the check's Chromium is not open after the Firefox run)
    folder = os.path.join(s.work, "slides", "examples", "measured-boxes")
    for kind in fixture.BOTH:
        with open(os.path.join(folder, "slide.html"), "w", encoding="utf-8") as f:
            f.write(SLIDE)
        deck._INDEX["at"] = 0.0
        run(s, kind)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
