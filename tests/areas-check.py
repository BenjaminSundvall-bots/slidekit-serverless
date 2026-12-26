#!/usr/bin/env python3
"""Try lining up with the layout and the smart guides (editor/areas.js): Arrange → Put in the
layout's area lists the layout's areas in plain words, greys out those the selection cannot go
in and ticks the one it is in; putting a picture placed by hand into the left column makes it
placed by the layout there (one step, Ctrl+Z takes it back), from the menu bar and from the
floating toolbar's Area (which previews where it lands); what was put in an area follows a change
of layout. Several things put into one column stand one after the other in that area's <div
data-area>, each its own thing, in their order (no wrapping <div>, 2026-12-10): stacked, the other
column untouched, the file valid, Ctrl+Z giving the file back byte for byte; on a slide whose file
has no areas the same, the slide gaining its areas and its other things staying where they were;
one thing moved from the right column to the left lands in the left area of the file. While a thing is dragged by hand, guides
show what it lines up with (an x at each point, that thing outlined, no distances) and it snaps to the other things' edges
(with View → Snap to guides off: not), no layout area is shown or snapped to (2026-12-03), equal gaps are drawn and
snapped to; all gone on release, nothing in the file. View → Smart guides turns them off. On a
throw-away copy of the library.

usage: areas-check.py [--shots DIR]
"""
import os
import re
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


SHOWN = ".reveal .slides section.present"
BODY = SHOWN + " .slide-body"
# The slide's things in the file's order, each by what its wrapper holds (a text of several: div), a bare <div> with its children.
ORDER = """(() => { const tag = (c) => c.classList.contains('el') ? (c.children.length === 1 ? c.firstElementChild.localName : 'div')
  : c.localName === 'div' ? 'div(' + [...c.children].map(tag).join(',') + ')' : c.localName;
  return [...document.querySelector('BODY').children].filter((c) => c.deckSrc !== undefined && !c.matches('aside')).map(tag); })()""".replace("BODY", BODY)
PICTURE, LIST = BODY + " > .el-picture", BODY + " > .el:has(> ul)"
OFFERED = "SlideAreas.offered().map((a) => [a.name, a.label, a.can, a.now])"
GUIDES = """(() => ({ lines: document.querySelectorAll('.ov-layer .ag-line').length, gaps: [...document.querySelectorAll('.ov-layer .ag-gap span')].map((s) => s.textContent),
  crosses: document.querySelectorAll('.ov-layer .ag-x').length, targets: document.querySelectorAll('.ov-layer .ag-target').length,
  dists: document.querySelectorAll('.ov-layer .ag-dist').length,
  area: (document.querySelector('.ov-layer .ag-area') || { dataset: {} }).dataset.area || null, label: (document.querySelector('.ov-layer .ag-area span') || {}).textContent || '',
  inSlide: document.querySelector('.reveal .slides').querySelectorAll('.ag-line, .ag-gap, .ag-area').length }))()"""


AREAS = """<section id="column-areas" class="two-col" data-layout="two-col {version}">
  <div data-area="1">
    <div class="el el-text"><h2>Areas</h2></div>
  </div>
  <div data-area="2">
    <div class="el el-text" id="l1"><p>Left one</p></div>
  </div>
  <div data-area="3">
    <div class="el el-text" id="r1"><p>Right one</p></div>
    <div class="el el-text" id="r2"><p>Right two</p></div>
    <div class="el el-text" id="r3"><p>Right three</p></div>
  </div>
</section>
"""
# No areas in the file: two columns take the things under the heading in turn, left, right, left, right.
FLOW = """<section id="column-flow" class="two-col">
  <div class="el el-text" id="ft"><h2>Flow</h2></div>
  <div class="el el-text" id="fa"><p>First, on the left</p></div>
  <div class="el el-text" id="fb"><p>Second, on the right</p></div>
  <div class="el el-text" id="fc"><p>Third, on the left</p></div>
  <div class="el el-text" id="fd"><p>Fourth, on the right</p></div>
</section>
"""


def areas_in(text):
    """{area: [ids of its things, in order]} of a slide file's text (a thing without an id: "")."""
    out = {}
    for part in re.split(r'<div data-area="', text)[1:]:
        name = part.split('"', 1)[0]
        out[name] = re.findall(r'<div class="el [^"]*"(?: id="([^"]*)")?', part)
    return out


def slide_xy(page):
    """The slide's top left corner on the page and its scale."""
    return page.evaluate(f"(() => {{ const r = document.querySelector('{SHOWN}').getBoundingClientRect(); return [r.left, r.top, r.width / 1280]; }})()")


def main():
    two_col = "examples/two-col/slide.html"

    def setup(work):
        import areas  # noqa: E402  (app/backend/areas.py: the two-col layout's version)
        version = areas.version(areas.load_layouts()["two-col"])
        for name, text in (("column-areas", AREAS.format(version=version)), ("column-flow", FLOW)):
            os.makedirs(os.path.join(work, "slides", "columns", name))
            with open(os.path.join(work, "slides", "columns", name, "slide.html"), "w", encoding="utf-8") as f:
                f.write(text)
        deck.save("columns", {"title": "Columns", "theme": {"name": "generic"},
                              "outline": [{"slide": "columns/column-areas"}, {"slide": "columns/column-flow"}]})

    s = fixture.session(setup=setup, viewport=(1400, 860), url=f"/editor/?talk=check&slide={two_col}", ready="html.deck-ready.editing")
    file = os.path.join(s.work, "slides", two_col)
    ABS = lambda t: re.search(r"position:\s*absolute", t) is not None  # noqa: E731 (the editor writes "position:absolute")

    def settled(page, ok, path=file):
        """The file once saving by itself has written it (polled, at most 5 s): ok(text) or the last text."""
        page.evaluate("SlideEditor.save()")
        text = fixture.read(path)
        for _ in range(50):
            if ok(text):
                break
            page.wait_for_timeout(100)
            text = fixture.read(path)
        return text

    page = s.page
    page.wait_for_function("window.SlideAreas && SlideAreas.offered().length === 3")
    expect(page.evaluate(ORDER) == ["h2", "ul", "img"], f"the fixture's two-col slide: {page.evaluate(ORDER)}")

    # 1. The menu bar's Arrange → Put in the layout's area, for the picture (on the right now).
    img = page.locator(PICTURE)
    b = img.bounding_box()
    page.mouse.click(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
    page.wait_for_function("SlideEditor.state().selected === 'img'")
    offered = page.evaluate(OFFERED)
    expect(offered == [["1", "Area 1", False, False], ["2", "Area 2", True, False], ["3", "Area 3", True, True]],
           f"the areas offered for the picture (its own, the third, ticked): {offered}")
    items = page.evaluate("SlideMenubar.items().find((m) => m.name === 'Arrange').items.find((i) => i.label === \"Put in the layout's area\")")
    expect(items and items["enabled"] and items["sub"] and not items["soon"], f"Arrange has Put in the layout's area, enabled: {items}")
    smart = page.evaluate("SlideMenubar.items().find((m) => m.name === 'View').items.find((i) => i.label === 'Smart guides')")
    expect(smart and not smart["soon"] and smart["enabled"], f"View → Smart guides is real now (not SOON): {smart}")
    page.keyboard.press("Alt+A")
    page.wait_for_selector(".mb-menu, [role=menu]")
    page.get_by_role("menuitem", name=re.compile("^Put in the layout's area")).first.click()
    page.get_by_role("menuitem", name=re.compile("^Area 2")).first.click()
    page.wait_for_function(f"(() => {{ const t = {ORDER}; return t.indexOf('img') < t.indexOf('ul'); }})()")
    expect(page.evaluate(ORDER) == ["h2", "img", "ul"], f"the picture went into the left column (before the list in the file): {page.evaluate(ORDER)}")
    expect(page.evaluate("SlideEditor.state().selected") == "img", "the picture stays selected")
    page.keyboard.press("Control+z")
    page.wait_for_function(f"{ORDER}.pop() === 'img'")
    expect(page.evaluate(ORDER) == ["h2", "ul", "img"], f"one Ctrl+Z takes it back: {page.evaluate(ORDER)}")

    # 2. Placed by hand first (Ctrl+Shift+A: a drag never changes the mode), then the floating toolbar's
    # Area → Area 2: placed by the layout again.
    b = img.bounding_box()
    page.mouse.click(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
    page.wait_for_function("SlideEditor.state().selected === 'img'")
    page.mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
    page.keyboard.press("Control+Shift+A")
    page.mouse.down()
    for step in range(1, 7):
        page.mouse.move(b["x"] + b["width"] / 2 - step * 8, b["y"] + b["height"] / 2 + step * 6)
    page.mouse.up()
    expect(ABS(settled(page, lambda t: ABS(t))), "Ctrl+Shift+A, then a drag, did not leave the picture placed by hand")
    page.wait_for_selector(".edit-float:not([hidden]) [data-tool=area]")
    page.locator(".edit-float [data-tool=area]").click()
    page.wait_for_selector(".tb-menu [data-item=area-2]")
    page.hover(".tb-menu [data-item=area-2]")
    page.wait_for_timeout(100)
    preview = page.evaluate(f"[...document.querySelectorAll('{SHOWN} .edit-slot')].map((m) => m.dataset.slot)")
    expect(preview == ["2"], f"pointing at Area 2 shows where it lands: {preview}")
    s.shot("areas-menu")
    page.click(".tb-menu [data-item=area-2]")
    page.wait_for_function(f"!document.querySelector('{SHOWN} .edit-slot')")
    text = settled(page, lambda t: not ABS(t))
    expect(not ABS(text) and text.index("<img") < text.index("<ul>"),
           "the floating toolbar's Area → Area 2 made it placed by the layout, in the left column")
    r = page.evaluate(f"(() => {{ const s = document.querySelector('{SHOWN}').getBoundingClientRect(), i = document.querySelector('{PICTURE} > img').getBoundingClientRect(), k = s.width / 1280; return [(i.left - s.left) / k, (i.right - s.left) / k]; }})()")
    expect(r[0] >= 60 and r[1] <= 620, f"the picture stands in the left column (64 to 616): {r}")

    # 3. A change of layout: the picture placed by the layout follows into Plain, still placed by it, and Ctrl+Z brings
    # it back to its column.
    page.evaluate("SlideEditor.host.setLayout('plain')")
    page.wait_for_function(f"!document.querySelector('{SHOWN}').classList.contains('two-col')")
    text = page.evaluate("SlideEditor.internal.text()")
    expect(not ABS(text) and "<img" in text, f"after a change of layout the picture is still placed by the layout: {text}")
    page.keyboard.press("Control+z")
    page.wait_for_function(f"document.querySelector('{SHOWN}').classList.contains('two-col')")

    # 4. Smart guides while the picture is dragged by hand (Ctrl+Shift+A first: it is Auto): snapped to the list's
    # left edge, a red line drawn, no layout area named (areas only while an Auto thing moves among them).
    page.keyboard.press("Escape")
    b = img.bounding_box()
    page.mouse.click(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
    page.mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
    page.keyboard.press("Control+Shift+A")
    page.wait_for_timeout(150)
    b = img.bounding_box()
    page.mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
    page.mouse.down()
    page.mouse.move(b["x"] + b["width"] / 2 + 10, b["y"] + b["height"] / 2 + 10, steps=3)
    x0, y0, k = slide_xy(page)
    leftOf = lambda sel: page.evaluate(f"(() => {{ const s = document.querySelector('{SHOWN}').getBoundingClientRect(), i = document.querySelector('{sel}').getBoundingClientRect(); return (i.left - s.left) / (s.width / 1280); }})()")  # noqa: E731
    goal = round(leftOf(LIST))
    # Its left edge to 3 px right of the list's left edge: it snaps there.
    target_dx = (goal + 3 - (b["x"] - x0) / k) * k  # (from where it stood before the press: the first moves may have snapped)
    page.mouse.move(b["x"] + b["width"] / 2 + target_dx, b["y"] + b["height"] / 2 + 40, steps=6)
    page.wait_for_timeout(120)
    guides = page.evaluate(GUIDES)
    left = round(leftOf(PICTURE))
    expect(left == goal, f"dragged near the list's left edge it snaps to it: left {left}, the list's {goal}")
    expect(guides["lines"] >= 1 and guides["area"] is None and guides["inSlide"] == 0,
           f"guides show what it lines up with, no layout area named, outside the slide: {guides}")
    expect(guides["crosses"] >= 2 and guides["targets"] >= 1 and guides["dists"] == 0,
           f"an x at the points that line up, what it lines up with outlined, no distances in a plain drag: {guides}")
    s.shot("areas-guides")
    # View → Snap to guides off (editor.snap): no snapping.
    page.evaluate("SlideCore.prefs()['editor.snap'] = false")
    page.mouse.move(b["x"] + b["width"] / 2 + target_dx + 0.5, b["y"] + b["height"] / 2 + 40, steps=1)
    page.wait_for_timeout(80)
    left = round(leftOf(PICTURE))
    expect(left != goal, f"with Snap to guides off it does not snap: left {left}")
    page.evaluate("SlideCore.prefs()['editor.snap'] = true")
    # Ctrl held (Benjamin, 2026-12-04): no snapping while it is held, snapping again when let go.
    page.mouse.move(b["x"] + b["width"] / 2 + target_dx, b["y"] + b["height"] / 2 + 40, steps=1)
    page.wait_for_timeout(80)
    page.keyboard.down("Control")
    page.wait_for_timeout(80)
    held = round(leftOf(PICTURE))
    page.keyboard.up("Control")
    page.wait_for_timeout(80)
    expect(held == goal + 3 and round(leftOf(PICTURE)) == goal, f"Ctrl held did not stop the snapping (3 px off the list's edge), or letting go did not snap again: {held}, {round(leftOf(PICTURE))}, the list's {goal}")
    page.mouse.up()
    page.wait_for_timeout(100)
    guides = page.evaluate(GUIDES)
    expect(guides["lines"] == 0 and guides["area"] is None and not guides["gaps"], f"the guides go on release: {guides}")
    text = settled(page, lambda t: ABS(t))
    expect(ABS(text) and not re.search(r"ag-(line|gap|area)|smart-guides", text), "the drop is saved and nothing of the guides is in the file")

    # 5. Several things into one column (2026-12-10): one after the other in that area of the file, each its own thing.
    chosen = "[SlideEditor.host.selected, ...SlideEditor.host.also].map((e) => e && e.id)"

    def boxes(*ids):
        """Each thing's box on the slide, [x, y, w, h] in slide px."""
        return page.evaluate("""(ids) => { const s = document.querySelector('SHOWN').getBoundingClientRect(), k = s.width / 1280;
          return ids.map((id) => { const r = document.querySelector('SHOWN #' + id).getBoundingClientRect(); return [(r.left - s.left) / k, (r.top - s.top) / k, r.width / k, r.height / k]; }); }""".replace("SHOWN", SHOWN), list(ids))

    def pick(*ids):
        """Selects the first, Ctrl+click the rest."""
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        for k, one in enumerate(ids):
            b = page.locator(f"{SHOWN} #{one}").bounding_box()
            if k:
                page.keyboard.down("Control")
            page.mouse.click(b["x"] + 6, b["y"] + b["height"] / 2)
            if k:
                page.keyboard.up("Control")
        page.wait_for_function(f"SlideEditor.state().also === {len(ids) - 1} && SlideEditor.host.selected && SlideEditor.host.selected.id === '{ids[0]}'")

    def invalid(where):
        """What format/validate.py says against the slide in folder `where` as it is saved now."""
        return [f"{f['file']}:{f['line']}: {f['text']}" for f in fixture._format.validate(s.work).errors if where in f["file"]]

    def below(a, b):
        """Box b stands under box a, in the same column, not overlapping it."""
        return b[1] >= a[1] + a[3] - 0.5 and abs(b[0] - a[0]) < 1

    # 5a. A slide whose file has its areas: two things from the right column into the left.
    s.goto("/editor/?talk=columns&slide=columns/column-areas/slide.html", "html.deck-ready.editing", 300)
    path = os.path.join(s.work, "slides", "columns", "column-areas", "slide.html")
    original = fixture.read(path)
    r1 = boxes("r1")[0]
    pick("r2", "r3")
    offered = page.evaluate(OFFERED)
    expect([a[2] for a in offered] == [True, True, True], f"two text things: any area: {offered}")
    page.evaluate("SlideAreas.putIn('2')")
    text = settled(page, lambda t: t != original, path)
    expect(areas_in(text) == {"1": [""], "2": ["l1", "r2", "r3"], "3": ["r1"]} and "<div>" not in text,
           f"the two stand after the left one in the left area, each its own thing, no <div> round them:\n{text}")
    expect(page.evaluate(chosen) == ["r2", "r3"], f"both stay selected: {page.evaluate(chosen)}")
    expect(not invalid("column-areas"), f"the file is valid: {invalid('column-areas')}")
    l1, r2, r3, r1_now = boxes("l1", "r2", "r3", "r1")
    expect(below(l1, r2) and below(r2, r3), f"they stack under the left one, none overlapping: {l1} {r2} {r3}")
    expect(all(abs(a - b) <= 1 for a, b in zip(r1, r1_now)), f"the right column's own thing did not move: {r1} → {r1_now}")
    s.shot("areas-column")
    page.keyboard.press("Control+z")
    text = settled(page, lambda t: t == original, path)
    expect(text == original, f"one Ctrl+Z gives the file back byte for byte:\n{text}")

    # 5b. One thing from the right column into the left: the file says the left area (moveTo is told the area).
    pick("r1")
    page.evaluate("SlideAreas.putIn('2')")
    text = settled(page, lambda t: t != original, path)
    got = areas_in(text)
    expect(got == {"1": [""], "2": ["r1", "l1"], "3": ["r2", "r3"]}, f"the thing is in the left area of the file:\n{text}")
    page.keyboard.press("Control+z")
    expect(settled(page, lambda t: t == original, path) == original, "and Ctrl+Z gives the file back")

    # 5c. A slide whose file has no areas: it gains them, each thing in the area it was drawn in, and the two go left.
    s.goto("/editor/?talk=columns&slide=columns/column-flow/slide.html", "html.deck-ready.editing", 300)
    path = os.path.join(s.work, "slides", "columns", "column-flow", "slide.html")
    original = fixture.read(path)
    was = boxes("ft", "fa", "fb")
    pick("fc", "fd")
    page.evaluate("SlideAreas.putIn('2')")
    text = settled(page, lambda t: t != original, path)
    expect('data-layout="two-col ' in text and areas_in(text) == {"1": ["ft"], "2": ["fa", "fc", "fd"], "3": ["fb"]} and "<div>" not in text,
           f"the slide gained its areas, the two after the first in the left one:\n{text}")
    expect(page.evaluate(chosen) == ["fc", "fd"], f"both stay selected: {page.evaluate(chosen)}")
    expect(not invalid("column-flow"), f"the file is valid: {invalid('column-flow')}")
    now = boxes("ft", "fa", "fb")
    expect(all(abs(a - b) <= 2 for one, other in zip(was, now) for a, b in zip(one, other)), f"the heading and the first two stay where they were: {was} → {now}")
    fa, fc, fd = boxes("fa", "fc", "fd")
    expect(below(fa, fc) and below(fc, fd), f"they stack under the first, none overlapping: {fa} {fc} {fd}")
    page.keyboard.press("Control+z")
    text = settled(page, lambda t: t == original, path)
    expect(text == original, f"one Ctrl+Z gives the file without areas back byte for byte:\n{text}")

    # 6. Equal spacing: three text boxes placed by hand on a plain slide, the third dragged near an equal gap.
    s.goto("/editor/?talk=check&slide=examples/plain/slide.html", "html.deck-ready.editing")
    page.evaluate("""(() => {
      const h = SlideEditor.host, src = h.sourceOf(document.querySelector('.reveal .slides section.present'));
      const doc = src.ownerDocument;
      for (const [x, w] of [[100, 200], [400, 200], [760, 200]]) {
        const d = doc.createElement('div'); d.className = 'el el-text'; d.id = 'box-' + x;
        d.setAttribute('style', `position: absolute; left: ${x}px; top: 560px; width: ${w}px; height: 80px`);
        const p = doc.createElement('p'); p.textContent = 'Box'; d.append(p); src.append(d);
      }
      h.commit(true);
    })()""")
    page.wait_for_function(f"document.querySelectorAll('{BODY} > [id^=box-]').length === 3")
    box3 = page.locator(BODY + " > [id^=box-]").nth(2)
    b = box3.bounding_box()
    x0, y0, k = slide_xy(page)
    page.mouse.click(b["x"] + 10, b["y"] + b["height"] - 6)
    page.mouse.move(b["x"] + 10, b["y"] + b["height"] - 6)
    page.mouse.down()
    page.mouse.move(b["x"] + 10 - 30 * k, b["y"] + b["height"] - 6, steps=4)
    # Equal gap: 100 after the second box ends at 600, so 700; dragged to about 697.
    page.mouse.move(b["x"] + 10 - 63 * k, b["y"] + b["height"] - 6, steps=4)
    page.wait_for_timeout(120)
    guides = page.evaluate(GUIDES)
    left = page.evaluate(f"(() => {{ const s = document.querySelector('{SHOWN}').getBoundingClientRect(), i = document.querySelectorAll('{BODY} > [id^=box-]')[2].getBoundingClientRect(); return Math.round((i.left - s.left) / (s.width / 1280)); }})()")
    expect(left == 700, f"it snaps to the equal gap (left 700): {left}")
    expect(guides["gaps"] == ["100", "100"] and guides["dists"] == 0, f"both equal gaps are drawn with their size, and no distances: {guides}")
    s.shot("areas-gaps")
    page.keyboard.press("Escape")
    page.mouse.up()

    # 7. View → Smart guides off: no lines while dragging.
    page.evaluate("SlideCore.post('/api/preferences', { set: { 'editor.smart-guides': false } }).then(() => SlideCore.prefsChanged())")
    page.wait_for_function("SlideCore.pref('editor.smart-guides', true) === false")
    b = box3.bounding_box()
    page.mouse.click(b["x"] + 10, b["y"] + b["height"] - 6)
    page.mouse.move(b["x"] + 10, b["y"] + b["height"] - 6)
    page.mouse.down()
    page.mouse.move(b["x"] + 10 - 63 * k, b["y"] + b["height"] - 6, steps=6)
    page.wait_for_timeout(120)
    guides = page.evaluate(GUIDES)
    expect(guides["lines"] == 0 and not guides["gaps"] and guides["area"] is None, f"with Smart guides off nothing is drawn: {guides}")
    page.keyboard.press("Escape")
    page.mouse.up()

    # 8. Manual and Auto with several things selected (Ctrl+Shift+A, 2026-12-22): all of them by hand where they were
    # drawn, all back into their columns in their order, each one step, the same things selected; one placed by hand
    # among others placed by the layout: the key puts it in the layout too.
    s.goto("/editor/?talk=columns&slide=columns/column-flow/slide.html", "html.deck-ready.editing", 500)
    now = lambda: page.evaluate("SlideEditor.internal.text()")  # noqa: E731
    at = lambda: page.evaluate(f"['fa', 'fb', 'fc'].map((id) => {{ const r = document.querySelector('{BODY} > #' + id).getBoundingClientRect(); return [r.x, r.y].map(Math.round); }})")  # noqa: E731
    close = lambda a, b: all(abs(x - y) <= 2 for p, q in zip(a, b) for x, y in zip(p, q))  # noqa: E731
    start, where, steps = now(), at(), page.evaluate("SlideEditor.state().steps")
    page.evaluate(f"SlideEditor.host.selectThese(['fa', 'fb', 'fc'].map((id) => SlideEditor.host.things().find((t) => t.id === id)))")
    chosen = lambda: page.evaluate("SlideEditor.state().chosen.map((t) => (t.match(/id=\"(f.)\"/) || [])[1]).sort().join()")  # noqa: E731
    page.keyboard.press("Control+Shift+A")
    page.wait_for_timeout(250)
    text = now()
    expect(len(re.findall("position:\\s*absolute", text)) == 3 and close(at(), where) and chosen() == "fa,fb,fc" and page.evaluate("SlideEditor.state().steps") == steps + 1,
           f"three things by hand at once, where they were ({where}, now {at()}), one step, still selected ({chosen()}): {text}")
    page.keyboard.press("Control+Shift+A")
    page.wait_for_timeout(250)
    text = now()
    expect(not ABS(text) and close(at(), where) and chosen() == "fa,fb,fc", f"and all back in their columns in their order: {at()} for {where} ({chosen()}): {text}")
    page.keyboard.press("Control+z")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(250)
    expect(now() == start, "each was one step: two Ctrl+Z give the slide back")
    page.evaluate("SlideEditor.host.selectThese([SlideEditor.host.things().find((t) => t.id === 'fc')])")
    page.keyboard.press("Control+Shift+A")
    page.wait_for_timeout(200)
    page.evaluate("SlideEditor.host.selectThese(['fa', 'fc'].map((id) => SlideEditor.host.things().find((t) => t.id === id)))")
    page.keyboard.press("Control+Shift+A")
    page.wait_for_timeout(250)
    text = now()
    expect(not ABS(text) and close(at(), where), f"one by hand among others: the key puts it in the layout too: {at()} for {where}: {text}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
