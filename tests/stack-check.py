#!/usr/bin/env python3
"""Text boxes and stacks (docs/TEXT-AND-LAYOUT.md): a text box's vertical alignment, fill and
padding, and things the layout places sized Fit / Fill / Fixed per axis, drawn by the viewer as the
format says (plain layout and two columns), never overlapping, text never made smaller (but a title alone in its
place set to Shrink, made smaller to fit it: on the slide, in a still copy, printed). Later steps
add the editor's side (arrow keys, Size, the box's settings). On a throw-away copy of the library,
which is validated at the end.

usage: stack-check.py [--shots DIR]
"""
import re
import os
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


SLIDES = {
    "boxes": """<section id="{id}">
  <div class="el el-text"><h2>Boxes</h2></div>
  <div class="el el-text" id="{id}--mid" data-valign="middle" data-fill="panel" style="width:600px; height:300px">
    <p>In the middle</p>
  </div>
  <div class="el el-text" id="{id}--low" data-valign="bottom" data-fill="#ff0000" data-fit="fixed" style="position:absolute; left:900px; top:200px; width:300px; height:300px">
    <p>At the bottom</p>
  </div>
</section>
""",
    "fill": """<section id="{id}">
  <div class="el el-text"><h2>Fill</h2></div>
  <div class="el el-text" id="{id}--a"><p>Before</p></div>
  <div class="el el-text" id="{id}--list" data-w="fill" data-h="fill">
    <ul>
      <li>One point</li>
      <li>Another point</li>
    </ul>
  </div>
  <div class="el el-text" id="{id}--b"><p>After</p></div>
</section>
""",
    "share": """<section id="{id}">
  <div class="el el-text"><h2>Two share</h2></div>
  <div class="el el-text" id="{id}--a" data-h="fill"><p>First</p></div>
  <div class="el el-text" id="{id}--b" data-h="fill"><p>Second</p></div>
</section>
""",
    "columns": """<section id="{id}" class="two-col">
  <div class="el el-text"><h2>Columns</h2></div>
  <div class="el el-text" id="{id}--a" data-w="fill" data-h="fill"><p>Left, filled</p></div>
  <div class="el el-text" id="{id}--b"><p>Right</p></div>
</section>
""",
    # Pictures keep their proportions (Benjamin, 2026-12-03): one axis set, the other follows; both set, the picture
    # fits inside the box. wide.svg is 200 × 100.
    "pictures": """<section id="{id}">
  <div class="el el-text"><h2>Pictures</h2></div>
  <div class="el el-picture" id="{id}--fixw" style="width:240px"><img src="wide.svg" alt=""></div>
  <div class="el el-picture" id="{id}--both" style="width:200px; height:200px"><img src="wide.svg" alt=""></div>
  <div class="el el-picture" id="{id}--fillw" data-w="fill"><img src="wide.svg" alt=""></div>
</section>
""",
    "tall": """<section id="{id}">
  <div class="el el-text"><h2>Height Fill</h2></div>
  <div class="el el-picture" id="{id}--fillh" data-h="fill"><img src="wide.svg" alt=""></div>
</section>
""",
    "column": """<section id="{id}" class="two-col">
  <div class="el el-text"><h2>A picture in a column</h2></div>
  <div class="el el-picture" id="{id}--pic"><img src="wide.svg" alt=""></div>
  <div class="el el-text"><p>Words</p></div>
</section>
""",
    # A title alone in its layout's place (an area with a box) set to Shrink (PowerPoint's Shrink text on overflow,
    # 2026-12-09): made smaller until it fits the place; the same title without it keeps its size and runs over.
    "shrunk": """<section id="{id}" data-layout="plain 0000">
  <div data-area="1" style="left:80px; top:40px; width:1120px; height:100px">
    <div class="el el-text" id="{id}--title" data-fit="shrink"><h2>""" + "A title far too long for its place, " * 6 + """</h2></div>
  </div>
</section>
""",
    "asset": """<section id="{id}" data-layout="plain 0000">
  <div data-area="1" style="left:80px; top:40px; width:1120px; height:100px">
    <div class="el el-text" id="{id}--title"><h2>""" + "A title far too long for its place, " * 6 + """</h2></div>
  </div>
</section>
""",
}
WIDE = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><rect width="200" height="100" fill="#3a7"/></svg>\n'

# The proportions a picture is painted in (its box, then object-fit), and its fit.
PAINTED = """(ids) => {
  const out = {};
  for (const id of ids) {
    // (the picture its wrapper holds: the box is the <img>'s, object-fit its own)
    const box = document.querySelector('.reveal .slides section.present #' + id) || document.getElementById(id), e = box.querySelector('img') || box;
    const b = e.getBoundingClientRect(), fit = getComputedStyle(e).objectFit, nw = e.naturalWidth, nh = e.naturalHeight;
    let w = b.width, h = b.height;
    if (fit === 'contain' || fit === 'scale-down') { const s = Math.min(w / nw, h / nh); w = nw * s; h = nh * s; }
    else if (fit === 'cover') { const s = Math.max(w / nw, h / nh); w = nw * s; h = nh * s; }
    out[id] = { ratio: Math.round(w / h * 100) / 100, fit, box: [Math.round(b.width), Math.round(b.height)] };
  }
  return out;
}"""

# Where things are, in slide pixels from the slide's corner, and their look.
MEASURE = """(ids) => {
  const s = document.querySelector('.reveal .slides section.present'), r = s.getBoundingClientRect(), k = r.width / 1280;
  const at = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return [(b.x - r.x) / k, (b.y - r.y) / k, b.width / k, b.height / k].map(Math.round); };
  const out = {};
  for (const id of ids) {
    const e = document.getElementById(id);
    out[id] = { box: at(e), first: e && at(e.firstElementChild), bg: e && getComputedStyle(e).backgroundColor,
      font: e && parseFloat(getComputedStyle(e.firstElementChild || e).fontSize) };
  }
  out.title = at(s.querySelector('.slide-body > .el-text > h2'));
  return out;
}"""


def pictures(work):
    """wide.svg beside each slide."""
    for name in SLIDES:
        with open(os.path.join(work, "slides", "stacks", name, "wide.svg"), "w", encoding="utf-8") as f:
            f.write(WIDE)


def main():
    s = fixture.session(slides={"stacks/" + name: text for name, text in SLIDES.items()}, setup=pictures,
                        talks={"stacks": {"title": "Stacks", "theme": {"name": "generic"},
                                          "outline": [{"section": "Stacks", "items": [{"slide": "stacks/" + n} for n in SLIDES]}]}},
                        viewport=(1280, 760), url="/presentations/stacks/?single", ready="html.deck-ready", settle=300)
    ids = {name: s.ids["stacks/" + name] for name in SLIDES}
    page, shot = s.page, s.shot

    def measure(name, *parts):
        return page.evaluate(MEASURE, [f"{ids[name]}--{part}" for part in parts])

    def go(n):
        page.evaluate(f"Reveal.slide({n})")
        page.wait_for_timeout(250)

    # A text box in the stack with a Fixed size, its text in the middle, filled with the panel colour and padded.
    m = measure("boxes", "mid", "low")
    mid, low = m[f"{ids['boxes']}--mid"], m[f"{ids['boxes']}--low"]
    expect(mid["box"][2] == 600 and mid["box"][3] == 300, f"a Fixed box in the stack keeps its width and height: {mid['box']}")
    centre = mid["first"][1] + mid["first"][3] / 2
    expect(abs(centre - (mid["box"][1] + 150)) <= 2, f"data-valign=middle puts the text in the box's middle: {mid}")
    expect(mid["bg"] not in ("rgba(0, 0, 0, 0)", "transparent"), f"data-fill=panel fills the box: {mid['bg']}")
    expect(mid["first"][0] > mid["box"][0] + 5, f"a filled box is padded: {mid}")
    expect(low["bg"] == "rgb(255, 0, 0)", f"data-fill=#ff0000 fills a box with that colour: {low['bg']}")
    bottom = low["box"][1] + low["box"][3]
    expect(0 < bottom - (low["first"][1] + low["first"][3]) <= 30, f"data-valign=bottom puts the text at the box's bottom (above its padding): {low}")
    expect(low["box"][:2] == [900, 200], f"a hand-placed box keeps its place: {low['box']}")
    shot("boxes")

    # Fill in both axes: the list takes the room between its neighbours, across the slide's width; nothing overlaps.
    go(1)
    m = measure("fill", "a", "list", "b")
    a, lst, b = (m[f"{ids['fill']}--{x}"]["box"] for x in ("a", "list", "b"))
    # (a list keeps its own left margin for the bullets: it reaches the stack's right edge)
    expect(lst[2] >= 1000 and abs(lst[0] + lst[2] - (1280 - m["title"][0])) <= 3, f"data-w=fill: the list spans the stack's width: {lst} {m['title']}")
    plain = m[f"{ids['fill']}--a"]["font"]
    expect(lst[3] >= 300, f"data-h=fill: the list takes the room that is left: {lst}")
    expect(a[1] + a[3] <= lst[1] and lst[1] + lst[3] <= b[1], f"in file order, nothing overlapping: {a} {lst} {b}")
    expect(b[1] + b[3] <= 720 - 30, f"the stack stays inside the slide's padding: {b}")
    shot("fill")

    # Two Fill things share the room equally; the text is never made smaller.
    go(2)
    m = measure("share", "a", "b")
    a, b = m[f"{ids['share']}--a"], m[f"{ids['share']}--b"]
    expect(abs(a["box"][3] - b["box"][3]) <= 2 and a["box"][3] > 150, f"two Fill things share the height equally: {a['box']} {b['box']}")
    expect(abs(a["font"] - plain) < 0.5, f"the text keeps its size: {a['font']} (a Fit paragraph's {plain})")
    shot("share")

    # Two columns: Fill is the column's width and height.
    go(3)
    m = measure("columns", "a", "b")
    a, b = m[f"{ids['columns']}--a"]["box"], m[f"{ids['columns']}--b"]["box"]
    expect(a[2] >= 500 and a[0] + a[2] <= b[0], f"two columns: Fill across is the left column's width: {a} {b}")
    expect(a[3] >= 400, f"two columns: Fill along is the column's height: {a}")
    shot("columns")

    # Pictures placed by the layout are never stretched: in a stack with one axis Fixed or Fill (the other
    # follows) or both (it fits inside), and in every layout that holds a picture (bleed covers, cropped).
    def painted(name, *parts):
        return page.evaluate(PAINTED, [f"{ids[name]}--{part}" for part in parts])
    go(4)
    page.wait_for_timeout(200)
    for key, v in painted("pictures", "fixw", "fillw", "both").items():
        expect(abs(v["ratio"] - 2) <= 0.03, f"a picture in a stack ({key.split('--')[1]}) is drawn 2:1 as it is, not {v}")
    shot("pictures")
    go(5)
    v = painted("tall", "fillh")[f"{ids['tall']}--fillh"]
    expect(abs(v["ratio"] - 2) <= 0.03 and v["box"][1] >= 300, f"a picture with Height: Fill takes the room and is drawn 2:1, not {v}")
    go(6)
    page.wait_for_timeout(150)
    v = painted("column", "pic")[f"{ids['column']}--pic"]
    expect(abs(v["ratio"] - 2) <= 0.03, f"a picture in a column is drawn 2:1 as it is, not {v}")

    # A title set to Shrink in its place: a still copy of the slide not shown yet (Read, the overview) draws it shrunk
    # already; shown, it is smaller than the theme's heading and fits its place; the same title without it keeps the
    # theme's size; printed (every slide on the page at once) it is shrunk too.
    # (the wrapper is measured, its heading's size read: the heading is what is made smaller)
    fitted = """(id) => { const e = document.getElementById(id); return [e.scrollHeight <= e.clientHeight + 1, parseFloat(getComputedStyle(e.firstElementChild).fontSize)]; }"""
    order = list(SLIDES)
    copied = page.evaluate("""([n, id]) => new Promise((done) => { const c = SlideDeck.copyOf(Reveal.getSlides()[n], 640); const r = document.createElement('div'); r.className = 'reveal reading-slide'; r.append(c); document.body.append(r);
      requestAnimationFrame(() => requestAnimationFrame(() => { const e = c.querySelector('#' + id); done([e.scrollHeight <= e.clientHeight + 1, parseFloat(getComputedStyle(e.firstElementChild).fontSize)]); r.remove(); })); })""",
                           [order.index("shrunk"), f"{ids['shrunk']}--title"])
    go(order.index("asset"))
    kept = page.evaluate(fitted, f"{ids['asset']}--title")
    go(order.index("shrunk"))
    shrunk = page.evaluate(fitted, f"{ids['shrunk']}--title")
    expect(shrunk[0] and shrunk[1] < kept[1] * 0.95 and not kept[0], f"a title set to Shrink fits its place, smaller than one without it ({shrunk} against {kept})")
    expect(copied[0] and abs(copied[1] - shrunk[1]) < 0.5, f"a still copy of a slide not shown yet draws its title shrunk as the slide does: {copied} against {shrunk}")
    shot("shrunk-title")
    s.goto("/presentations/stacks/?print-pdf", "html.deck-ready", 1200)
    printed = page.evaluate(fitted, f"{ids['shrunk']}--title")
    # (the printed page lays text out a little otherwise: a step of 5 % either way)
    expect(printed[0] and abs(printed[1] - shrunk[1]) <= shrunk[1] * 0.1 and printed[1] < kept[1] * 0.95, f"printed, the title set to Shrink is shrunk as on screen: {printed} against {shrunk}")

    # The editor: the arrow keys move an Auto thing among the layout's places (its line in the file),
    # never placing it by hand; ↑ above the title goes nowhere; a hand-placed thing still nudges.
    state = s.state
    lines = lambda: [l.strip()[:40] for l in state()["text"].splitlines()]  # noqa: E731
    where = lambda part: next(k for k, l in enumerate(state()["text"].splitlines()) if f'{ids["fill"]}--{part}"' in l)  # noqa: E731
    s.goto("/editor/?talk=stacks&slide=stacks/fill/slide.html", "html.deck-ready.editing", 300)
    page.locator(f"#{ids['fill']}--a").first.click()
    expect(state()["selected"] == "p", f"a click selects the paragraph: {state()['selected']}")
    page.keyboard.press("ArrowDown")
    page.wait_for_timeout(150)
    expect(where("list") < where("a") < where("b"), f"↓ moved the Auto paragraph one place later, after the list: {lines()}")
    expect("position:absolute" not in state()["text"], "↓ placed the paragraph by hand")
    expect(state()["selected"] == "p", f"the paragraph stays selected after ↓: {state()['selected']}")
    page.keyboard.press("ArrowDown")
    page.wait_for_timeout(150)
    expect(where("list") < where("b") < where("a"), f"↓ again moved it last: {lines()}")
    page.keyboard.press("ArrowDown")
    page.wait_for_timeout(150)
    expect(where("b") < where("a"), f"↓ at the end leaves it last: {lines()}")
    page.keyboard.press("Control+z")  # (a run of arrow presses is one step, 2026-12-03)
    page.wait_for_timeout(150)
    expect(where("a") < where("list") < where("b"), f"one Ctrl+Z after a run of ↓ put it back first: {lines()}")
    page.locator(f"#{ids['fill']}--a").first.click()
    page.keyboard.press("ArrowUp")
    page.wait_for_timeout(150)
    expect(where("a") < where("list") and "position:absolute" not in state()["text"], f"↑ goes nowhere above the title: {lines()}")
    shot("editor-arrows")

    # Size (step 3): Width and Height Fit / Fill / Fixed for a thing the layout places, from the row and
    # the floating toolbar; each one step; none for a thing placed by hand.
    line = lambda: next(l.strip() for l in state()["text"].splitlines() if f'{ids["fill"]}--a"' in l)  # noqa: E731

    def size(item, where=".edit-float"):  # (the row folds Size into its Size group since the Box group came, 2026-12-04)
        if not page.locator(".tb-rows").count():
            page.locator(f'{where} [data-tool="stack-size"]').first.click()
        page.locator(f'.tb-menu [data-item="{item}"]').click()
        page.wait_for_timeout(200)
        lit = page.locator(".tb-rows button.on").evaluate_all("(all) => all.map((b) => b.dataset.item)")
        expect(len(lit) == 2 and item in lit, f"the Size popup stays open with {item} chosen: {lit}")
    page.locator(f"#{ids['fill']}--a").first.click()
    if state()["typing"]:  # (it was selected already: the click types; Esc back to it selected)
        page.keyboard.press("Escape")
    expect(page.locator('.tb-context [data-tool="stack-size"], .tb-context [data-holds~="stack-size"], .tb-context [data-tool="group-size"]').count() >= 1, "the row has no Size for a thing the layout places")
    expect(page.locator('.edit-float [data-tool="stack-size"]').count() == 1, "the floating toolbar has no Size for a thing the layout places")
    size("size-w-fill")
    expect('data-w="fill"' in line() and "position:absolute" not in line(), f"Width: Fill writes data-w=fill and keeps it in the layout: {line()}")
    box = page.locator(f"body > .reveal .slides section.present #{ids['fill']}--a").bounding_box()
    title = page.locator("body > .reveal .slides section.present h2").bounding_box()
    expect(box["width"] > title["width"] * 1.5, f"Width: Fill makes it as wide as its area: {box['width']} (title {title['width']})")
    rows = page.locator(".tb-rows .tb-row").all_inner_texts()
    tips = page.locator(".tb-rows button").evaluate_all("(all) => all.map((b) => b.title)")
    expect([re.sub(r"\s+", " ", r).strip() for r in rows] == ["Width Fit Fill Fixed", "Height Fit Fill Fixed"] and len(set(tips)) == 6 and all(tips), f"the Size popup is two rows, each part with its tooltip: {rows}, {tips}")
    shot("size-popup")
    size("size-h-fixed", ".edit-float")
    expect('data-w="fill"' in line() and re.search(r"height:\s*\d+(\.\d+)?px", line()), f"Height: Fixed (from the floating toolbar) writes its height now: {line()}")
    size("size-w-fit")
    expect("data-w" not in line() and "height:" in line(), f"Width: Fit takes data-w away, the height stays: {line()}")
    size("size-h-fill")
    expect('data-h="fill"' in line() and "height:" not in line(), f"Height: Fill takes the fixed height away: {line()}")
    page.keyboard.press("Escape")
    expect(page.locator(".tb-menu").count() == 0 and state()["selected"] == "p", f"Esc closes the Size popup alone: {state()['selected']}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(200)
    expect("data-h" not in line() and "height:" in line(), f"one Ctrl+Z takes one Size step back: {line()}")
    expect(state()["selected"] == "p", f"the paragraph stays selected through Size: {state()['selected']}")
    shot("editor-size")

    # The handles on an Auto thing (Benjamin, 2026-12-03: only moving makes a thing hand-placed): a side
    # sets that axis Fixed and it stays in the layout, the things after it reflowing during the drag; at
    # the area's edge it snaps to Fill with a guide; a corner sets both; a double click back to Fit; each
    # one Ctrl+Z; Esc in mid-air puts it back; the Size menu says each axis with its size.
    shown_a = lambda: page.locator(f"body > .reveal .slides section.present #{ids['fill']}--a")  # noqa: E731

    def handle(h):
        b = page.locator(f'.edit-handle[data-h="{h}"]').bounding_box()
        return b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
    page.locator(".edit-handle").first.wait_for()
    page.mouse.dblclick(*handle("s"))
    page.wait_for_timeout(250)
    expect("height:" not in line() and "data-h" not in line() and "position:absolute" not in line(), f"a double click on the bottom handle sets the height back to Fit: {line()}")
    expect(state()["selected"] == "p", "the paragraph stays selected after the double click")
    steps = state()["steps"]
    list_top = page.locator(f"body > .reveal .slides section.present #{ids['fill']}--list").bounding_box()["y"]
    x, y = handle("s")
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x, y + 60, steps=6)
    page.wait_for_timeout(120)
    during = page.locator(f"body > .reveal .slides section.present #{ids['fill']}--list").bounding_box()["y"]
    page.mouse.up()
    page.wait_for_timeout(250)
    expect("position:absolute" not in line() and "data-h" not in line() and re.search(r"height:\s*\d+(\.\d+)?px", line()), f"a side handle sets the height Fixed and keeps it in the layout: {line()}")
    expect(during > list_top + 20, f"the list after it moved down during the drag: {list_top} → {during}")
    expect(state()["steps"] == steps + 1, f"one resize, one step: {state()['steps']} after {steps}")
    page.locator('.edit-float [data-tool="stack-size"]').first.click()
    said = page.locator('.tb-menu [data-item="size-h-fixed"]').get_attribute("title")
    page.keyboard.press("Escape")
    expect(re.search(r"Fixed: \d+ px", said), f"the Size popup says the Fixed height with its size: {said!r}")
    page.wait_for_timeout(150)
    page.keyboard.press("Control+z")
    page.wait_for_timeout(200)
    expect("height:" not in line(), f"one Ctrl+Z takes the resize back: {line()}")
    # To the area's edge: Fill, with the guide shown while it snaps.
    x, y = handle("e")
    slide = page.locator("body > .reveal .slides section.present").bounding_box()
    full = shown_a().bounding_box()
    edge_x = page.evaluate("(sel) => { const s = document.querySelector(sel); const e = s.getAttribute('data-w'); s.setAttribute('data-w', 'fill'); const r = s.getBoundingClientRect(); if (e === null) s.removeAttribute('data-w'); else s.setAttribute('data-w', e); return r.right; }",
                           f"body > .reveal .slides section.present #{ids['fill']}--a")
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 40, y, steps=3)
    page.mouse.move(edge_x - 2, y, steps=4)
    page.wait_for_timeout(120)
    # (the guide at the area's edge spans the area, which is outlined: editor/areas.js)
    guide = page.evaluate("[document.querySelectorAll('.ov-layer .ag-line.x').length, document.querySelectorAll('.ov-layer .ag-target').length]")
    page.mouse.up()
    page.wait_for_timeout(250)
    expect(guide[0] >= 1 and guide[1] >= 1, f"no guide (or no area outlined) while the side snapped to the area's edge: {guide}")
    expect('data-w="fill"' in line() and "width:" not in line() and "position:absolute" not in line(), f"a side dragged to the area's edge is Fill: {line()} (slide {slide['width']}, was {full['width']})")
    # A corner: both axes Fixed.
    x, y = handle("se")
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x - 120, y + 30, steps=5)
    page.mouse.up()
    page.wait_for_timeout(250)
    expect(re.search(r"width:\s*\d", line()) and re.search(r"height:\s*\d", line()) and "data-w" not in line() and "position:absolute" not in line(), f"a corner sets both axes Fixed: {line()}")
    # Esc in mid-air: as it was.
    before = line()
    x, y = handle("e")
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x - 80, y, steps=4)
    page.keyboard.press("Escape")
    page.mouse.up()
    page.wait_for_timeout(250)
    expect(line() == before, f"Esc during a resize puts it back: {line()} (was {before})")
    # A picture the layout places, by a side handle: it grows in proportion (the other axis back to Fit, so it
    # follows the picture); with Shift only that side, the picture fitting inside; never stretched.
    s.goto("/editor/?talk=stacks&slide=stacks/pictures/slide.html", "html.deck-ready.editing", 300)
    pic = lambda: next(l.strip() for l in state()["text"].splitlines() if f'{ids["pictures"]}--both"' in l)  # noqa: E731
    page.locator(f"body > .reveal .slides section.present #{ids['pictures']}--both").click()
    page.locator(".edit-handle").first.wait_for()
    x, y = handle("e")
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 60, y, steps=5)
    page.mouse.up()
    page.wait_for_timeout(250)
    w = re.search(r"width:\s*(\d+)", pic())
    expect(w and int(w.group(1)) > 220 and "height:" not in pic() and "position:absolute" not in pic(), f"a side handle on a picture sets its width and lets the height follow it: {pic()}")
    v = painted("pictures", "both")[f"{ids['pictures']}--both"]
    expect(abs(v["box"][0] / max(v["box"][1], 1) - 2) <= 0.05, f"the picture's box follows its proportions after a side handle: {v}")
    x, y = handle("s")
    page.mouse.move(x, y)
    page.keyboard.down("Shift")
    page.mouse.down()
    page.mouse.move(x, y + 50, steps=5)  # (short of the stack's bottom: 80 px down reached it, and snapped to Fill there)
    page.mouse.up()
    page.keyboard.up("Shift")
    page.wait_for_timeout(250)
    v = painted("pictures", "both")[f"{ids['pictures']}--both"]
    expect(re.search(r"width:\s*\d", pic()) and re.search(r"height:\s*\d", pic()) and abs(v["ratio"] - 2) <= 0.03,
           f"Shift and a side handle change that side only, the picture fitting inside, not stretched: {pic()} {v}")
    s.goto("/editor/?talk=stacks&slide=stacks/boxes/slide.html", "html.deck-ready.editing", 300)
    page.locator(f"#{ids['boxes']}--low").first.click(position={"x": 5, "y": 5})
    page.keyboard.press("ArrowRight")
    page.keyboard.press("Shift+ArrowDown")
    page.wait_for_timeout(150)
    text = state()["text"]
    expect("left:901px" in text and "top:210px" in text, f"a hand-placed box nudges by 1 and 10 px: {[l for l in text.splitlines() if 'low' in l]}")
    expect(page.locator('.tb-context [data-tool="stack-size"], .tb-context [data-holds~="stack-size"]').count() == 0, "a thing placed by hand has a layout Size")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
