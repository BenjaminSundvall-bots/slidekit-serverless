#!/usr/bin/env python3
"""Several things dragged together into the layout: an all-Auto set drops into the layout after one another at the
drop point, in the file's order, with stand-ins for the whole set and one outline with its insertion line while
dragging; Manual things Tabbed into the layout go in as they stood (top to bottom, then left to right); a mixed set
stays Manual unless Tab, then all go in; Tab takes an all-Auto set out; Esc in mid-drag changes nothing; one Ctrl+Z
each. And the box around several things selected (editor/several.js): each a thin solid outline, one box with the
handles, the buttons and the edges; resized, turned and moved together. With real drags, in Chromium and Firefox, on a throw-away copy of the library.

usage: manydrag-check.py [--shots DIR]
"""
import re
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


SLIDE = ('<section id="many-things">\n'
         '  <div class="el el-text"><h2>Many</h2></div>\n'
         '  <div class="el el-text" id="pa"><p>Alpha words</p></div>\n'
         '  <div class="el el-text" id="pb"><p>Bravo words</p></div>\n'
         '  <div class="el el-text" id="pc"><p>Charlie words</p></div>\n'
         '  <div class="el el-shape" id="blue" style="position:absolute; left:900px; top:420px; width:160px; height:100px"><svg class="shape" data-shape="rect" data-fill="#2563eb"></svg></div>\n'
         '  <div class="el el-shape" id="red" style="position:absolute; left:1000px; top:200px; width:160px; height:100px"><svg class="shape" data-shape="rect" data-fill="#e11d48"></svg></div>\n'
         '</section>\n')

HAND = ('<section id="several-by-hand">\n'
        '  <div class="el el-text"><h2>By hand</h2></div>\n'
        '  <div class="el el-shape" id="sa" style="position:absolute; left:200px; top:200px; width:200px; height:100px"><svg class="shape" data-shape="rect" data-fill="#2563eb"></svg></div>\n'
        '  <div class="el el-shape" id="sb" style="position:absolute; left:500px; top:400px; width:100px; height:100px; rotate:30deg"><svg class="shape" data-shape="rect" data-fill="#e11d48"></svg></div>\n'
        '  <div class="el el-text" id="sc" style="position:absolute; left:200px; top:400px; width:200px"><p>Some words here</p></div>\n'
        '  <div class="el el-line" id="sl" style="position:absolute; left:640px; top:200px; width:160px; height:100px"><svg class="shape" data-shape="line" data-from="0,0" data-to="1,1"></svg></div>\n'
        '</section>\n')
BOX = "section.present .edit-box:not(.also)"


# The box around several things selected: its handles, its turn handle, its edges.
def several(s, kind):
    page = s.new_page(viewport=(1600, 950), timeout=8000, kind=kind)
    text = lambda: page.evaluate("SlideEditor.internal.text()")  # noqa: E731
    centre = lambda sel: fixture.centre(page.locator(sel))  # noqa: E731
    scale = lambda: page.evaluate("Reveal.getScale()")  # noqa: E731
    # A thing's box as the page draws it, in slide px, about its middle: [middle x, middle y, width, height, turn, left, top].
    seen = lambda: page.evaluate("""Object.fromEntries([...document.querySelectorAll('section.present .slide-body .el[id]')].map((e) => {
        const h = SlideEditor.host, r = h.rectOf(e), b = h.boxOf(e); return [e.id, [r.x + r.w / 2, r.y + r.h / 2, b.w, b.h, h.turnOf(e), b.x, b.y].map((n) => Math.round(n * 10) / 10)]; }))""")  # noqa: E731
    style = lambda one: re.search(rf'<div\b[^>]*\bid="{one}"[^>]*>', text()).group(0)  # noqa: E731
    near = lambda a, b, by=1.6: len(a) == len(b) and all(abs(x - y) <= by for x, y in zip(a, b))  # noqa: E731
    drawn = lambda b: [b[2] - 25, b[3] - 25]  # noqa: E731  (a line drawn anew: its box has 12.5 px round the stroke)
    ids = lambda: page.evaluate("[SlideEditor.host.selected, ...SlideEditor.host.also].filter(Boolean).map((e) => e.id)")  # noqa: E731

    def pick(*some):
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        page.evaluate("(ids) => { const h = SlideEditor.host; h.selectThese(ids.map((id) => h.sourceOf(document.querySelector(`section.present #${id}`)))); }", list(some))
        page.wait_for_timeout(150)

    def pull(sel, dx, dy, shift=False, look=None):
        c, k = centre(sel), scale()
        page.mouse.move(*c)
        page.mouse.down()
        if shift:
            page.keyboard.down("Shift")
        page.keyboard.down("Control")  # (no snapping)
        page.mouse.move(c[0] + dx * k / 2, c[1] + dy * k / 2, steps=4)
        page.mouse.move(c[0] + dx * k, c[1] + dy * k, steps=4)
        page.wait_for_timeout(80)
        if look:
            fixture.shot(page, look)
        page.mouse.up()
        page.keyboard.up("Control")
        if shift:
            page.keyboard.up("Shift")
        page.wait_for_timeout(350)

    handle = lambda h: f'{BOX} .edit-handle[data-h="{h}"]'  # noqa: E731
    shown = lambda: page.evaluate(f"[...document.querySelectorAll('{BOX} .edit-handle')].filter((d) => d.offsetParent).map((d) => d.dataset.h).sort().join()")  # noqa: E731

    def undo():
        page.keyboard.press("Control+z")
        page.wait_for_timeout(300)

    s.goto("/editor/?slide=examples/several-by-hand/slide.html", "html.deck-ready.editing", 400, page=page)
    text0 = text()
    was = seen()
    # 6. How it looks: a thin solid outline on each, all alike; one box round them all with every handle and the buttons under it.
    pick("sa", "sb", "sl")
    looks = page.evaluate(f"""(() => {{ const h = SlideEditor.host, f = (e) => {{ const c = getComputedStyle(e); return c.outlineStyle + ' ' + c.outlineColor + ' ' + c.outlineWidth; }};
        const all = [...document.querySelectorAll('section.present .edit-box.also')], b = document.querySelector('{BOX}').getBoundingClientRect(), k = Reveal.getScale(), s = h.slideShown().getBoundingClientRect(),
          rs = [h.selected, ...h.also].map((e) => h.rectOf(h.liveOf(e)));
        return {{ n: all.length, kinds: new Set(all.map(f)).size, solid: all.every((e) => getComputedStyle(e).outlineStyle === 'solid'), handles: all.reduce((n, e) => n + e.children.length, 0),
          box: [(b.left - s.left) / k, (b.top - s.top) / k, b.width / k, b.height / k],
          want: [Math.min(...rs.map((r) => r.x)), Math.min(...rs.map((r) => r.y)), Math.max(...rs.map((r) => r.x + r.w)) - Math.min(...rs.map((r) => r.x)), Math.max(...rs.map((r) => r.y + r.h)) - Math.min(...rs.map((r) => r.y))] }}; }})()""")
    out = 3 / scale()  # (the box stands 3 px outside them on screen)
    expect(looks["n"] == 3 and looks["kinds"] == 1 and looks["solid"] and looks["handles"] == 0, f"{kind}: three things selected: a solid outline each, all alike, without handles: {looks}")
    expect(near(looks["box"], [n + by for n, by in zip(looks["want"], (-out, -out, 2 * out, 2 * out))]), f"{kind}: the box is around all three: {looks}")
    expect(shown() == "e,n,ne,nw,s,se,sw,w" and page.locator(f"{BOX} .edit-rotate").is_visible() and page.locator(f"{BOX} .edit-mode").is_visible(), f"{kind}: the box has the eight handles, the turn handle and the buttons: {shown()}")
    fixture.shot(page, f"several-hand-{kind}")

    # 7. A corner with Shift: places and sizes in proportion from the corner across, the turned one and the line too; one step.
    x, y, w, h = looks["want"]
    pull(handle("se"), w / 2, h / 2, shift=True, look=f"several-resize-{kind}")
    now = seen()
    want = lambda one, f=1.5: [x + (was[one][0] - x) * f, y + (was[one][1] - y) * f, was[one][2] * f, was[one][3] * f, was[one][4]]  # noqa: E731
    expect(all(near(now[one][:5], want(one), 2.5) for one in ("sa", "sb")) and near(now["sl"][:2], want("sl")[:2], 2.5) and near(drawn(now["sl"]), [240, 150], 2), f"{kind}: half as large again, all three in proportion: {now} from {was}")
    expect(near(now["sc"], was["sc"]) and sorted(ids()) == ["sa", "sb", "sl"], f"{kind}: what is not selected stays, and the three stay selected: {ids()}")
    undo()
    expect(text() == text0, f"{kind}: one Ctrl+Z takes the resize back")
    # A side: that way only; text gets the width and its height follows.
    pick("sa", "sc")
    pull(handle("e"), 100, 0)
    now = seen()
    expect(near(now["sa"][2:4], [300, 100]) and near(now["sc"][2:3], [300]) and "height" not in style("sc") and near(now["sa"][5:], [200, 200]), f"{kind}: the right side pulled out: both wider from the left side: {now}")
    undo()
    # Pressed and let go: nothing in the file.
    pick("sa", "sc")
    page.mouse.click(*centre(handle("se")))
    page.wait_for_timeout(500)
    expect(text() == text0, f"{kind}: a handle pressed and let go changed the file")

    # 8. Turned together, a quarter round the box's middle: places round it, each turned with it.
    pick("sa", "sb", "sl")
    knob, k = centre(f"{BOX} .edit-rotate"), scale()
    mid = page.evaluate(f"(() => {{ const b = document.querySelector('{BOX}').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }})()")
    page.mouse.move(*knob)
    page.mouse.down()
    page.mouse.move(mid[0] + 120, mid[1] - 120, steps=4)
    page.mouse.move(mid[0] + 200, mid[1], steps=4)
    page.wait_for_timeout(80)
    said = page.locator(f"{BOX} .edit-angle").inner_text()
    fixture.shot(page, f"several-turn-{kind}")
    page.mouse.up()
    page.wait_for_timeout(350)
    now, cx, cy = seen(), x + w / 2, y + h / 2
    round_ = lambda one: [cx - (was[one][1] - cy), cy + (was[one][0] - cx)]  # noqa: E731
    expect(said == "90°" and all(near(now[one][:2], round_(one), 2.5) for one in ("sa", "sb", "sl")) and now["sa"][4] == 90 and now["sb"][4] == 120 and near(drawn(now["sl"]), [100, 160], 2),
           f"{kind}: turned a quarter together ({said}): {now}")
    undo()
    expect(text() == text0, f"{kind}: one Ctrl+Z takes the turn back")

    # 9. The box's edge moves them all; a click on it is one on the thing under it.
    pick("sa", "sc")
    b = page.locator(BOX).bounding_box()
    page.mouse.move(b["x"] + 1, b["y"] + b["height"] / 4)
    page.mouse.down()
    page.keyboard.down("Control")
    page.mouse.move(b["x"] + 1 + 60 * k, b["y"] + b["height"] / 4 + 30 * k, steps=6)
    page.mouse.up()
    page.keyboard.up("Control")
    page.wait_for_timeout(350)
    now = seen()
    expect(near(now["sa"][5:], [260, 230]) and near(now["sc"][5:], [260, 430]), f"{kind}: the box's edge moved both: {now}")
    undo()
    # A thing clicked alone has the handles alone.
    c = centre("section.present #sa")
    page.mouse.click(*c)
    page.wait_for_timeout(600)
    expect(ids() == ["sa"] and page.locator(".edit-box.also").count() == 0, f"{kind}: one of several clicked is selected alone: {ids()}")

    # 10. What the layout places: only the left and right handles; widths follow by the same share, still Auto; Fill at the area's edge.
    s.goto("/editor/?slide=examples/many-things/slide.html", "html.deck-ready.editing", 400, page=page)
    text1 = text()
    pick("pa", "pb", "pc")
    expect(shown() == "e,w", f"{kind}: things the layout places: only the left and right handles: {shown()}")
    fixture.shot(page, f"several-layout-{kind}")
    was = seen()
    wide = max(was[one][2] for one in ("pa", "pb", "pc"))
    pull(handle("e"), -wide / 2, 0)
    now = seen()
    expect(all(near(now[one][2:3], [wide / 2]) and "position" not in style(one) and "height" not in style(one) for one in ("pa", "pb", "pc")), f"{kind}: each half as wide as the widest, still placed by the layout: {now} from {was}")
    pull(handle("e"), 700, 0)
    pull(handle("e"), 450, 0)
    expect(all('data-w="fill"' in style(one) and "width" not in style(one) for one in ("pa", "pb", "pc")), f"{kind}: pulled past the area's edge they fill it: {style('pa')}")
    for _ in range(3):
        undo()
    expect(text() == text1, f"{kind}: a Ctrl+Z each takes them back")
    # One common width (Benjamin, 2026-12-22): Bravo made narrower alone, then all three by the box's side: every one as
    # wide as the widest from the start, and all follow the handle together.
    pick("pb")
    pull(handle("e"), -wide / 2, 0)
    narrow = seen()["pb"][2]
    pick("pa", "pb", "pc")
    pull(handle("e"), -100, 0, look=f"several-common-{kind}")
    now = seen()
    expect(narrow < wide - 50 and all(near(now[one][2:3], [wide - 100], 3) and "position" not in style(one) for one in ("pa", "pb", "pc")),
           f"{kind}: three of two widths pulled by the side have one width, the widest's with the handle: {now}, Bravo was {narrow} of {wide}")
    undo()
    undo()
    expect(text() == text1, f"{kind}: a Ctrl+Z each takes the common width back")
    # Turned, what the layout places is placed by hand where it stands, and they go round the box's middle as one; one step.
    pick("pa", "pb")
    was = seen()
    knob, k = centre(f"{BOX} .edit-rotate"), scale()
    mid = page.evaluate(f"(() => {{ const b = document.querySelector('{BOX}').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }})()")
    page.mouse.move(*knob)
    page.mouse.down()
    page.mouse.move(mid[0] + 120, mid[1] - 120, steps=4)
    page.mouse.move(mid[0] + 200, mid[1], steps=4)
    page.wait_for_timeout(80)
    fixture.shot(page, f"several-layout-turn-{kind}")
    page.mouse.up()
    page.wait_for_timeout(350)
    now = seen()
    # (A quarter round one middle: Alpha above Bravo before, so to its right now by as much, on one line.)
    apart = was["pb"][6] - was["pa"][6]
    expect(all("position:absolute" in style(one) and "rotate:90deg" in style(one) for one in ("pa", "pb")) and near([now["pa"][0] - now["pb"][0], now["pa"][1]], [apart, now["pb"][1]], 2.5) and "position" not in style("pc"),
           f"{kind}: two things of the layout turned a quarter are by hand, round the box's middle together: {now} from {was}, {style('pa')}")
    undo()
    expect(text() == text1, f"{kind}: one Ctrl+Z takes the turn and the places back")
    # With Charlie right under the two chosen, the buttons stand beside the box, over nothing chosen.
    pick("pa", "pb")
    over = page.evaluate("""() => { const h = SlideEditor.host, m = document.querySelector('section.present .edit-box .edit-mode').getBoundingClientRect();
        return [...document.querySelectorAll('section.present .slide-body .el')].filter((e) => { const o = e.getBoundingClientRect(); return o.left < m.right && o.right > m.left && o.top < m.bottom && o.bottom > m.top; }).map((e) => e.id); }""")
    expect(over == [], f"{kind}: the buttons of two things with a third right under them cover {over}")
    pick("pa", "blue")
    expect(shown() == "e,w", f"{kind}: one by hand and one by the layout: only the left and right handles: {shown()}")
    page.close()


def run(s, kind):
    page = s.new_page(viewport=(1600, 950), timeout=8000, kind=kind)
    name = kind
    s.goto("/editor/?slide=examples/many-things/slide.html", "html.deck-ready.editing", 400, page=page)
    text = lambda: page.evaluate("SlideEditor.internal.text()")  # noqa: E731
    text0 = text()
    # The things' ids in the file's order, an Auto one bare and a Manual one starred.
    # (format 2.0: the id and the place are on the thing's wrapper)
    order = lambda: [m.group(1) + ("*" if "position:absolute" in m.group(0) else "") for m in re.finditer(r'<div\b(?=[^>]*\bclass="el\b)[^>]*\bid="([^"]+)"[^>]*>', text())]  # noqa: E731
    centre = lambda sel: fixture.centre(page.locator(sel))  # noqa: E731
    lit = lambda: page.evaluate("[...document.querySelectorAll('.edit-box:not(.also) .edit-mode button.on')].map((b) => b.dataset.mode)")  # noqa: E731
    stands = lambda: page.locator("body > .reveal .edit-standin").count()  # noqa: E731
    marked = lambda: page.locator("body > .reveal .edit-slot.on.many").count()  # noqa: E731

    def pick(*ids):
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        page.mouse.click(*centre(f"section.present #{ids[0]}"))
        for one in ids[1:]:
            page.keyboard.down("Shift")
            page.mouse.click(*centre(f"section.present #{one}"))
            page.keyboard.up("Shift")
        page.wait_for_timeout(150)

    def drag(grab, to, tab=0, look=None, esc=False):
        c = centre(f"section.present #{grab}")
        page.mouse.move(*c)
        page.mouse.down()
        page.mouse.move(c[0] + 10, c[1] + 10, steps=2)
        page.mouse.move(*to, steps=8)
        for _ in range(tab):
            page.keyboard.press("Tab")
            page.wait_for_timeout(120)
        page.mouse.move(to[0] + 2, to[1] + 2, steps=2)
        page.wait_for_timeout(250)
        seen = {"lit": lit(), "stand-ins": stands(), "line": marked()}
        if look:
            fixture.shot(page, look)
        if esc:
            page.keyboard.press("Escape")
            page.mouse.up()
        else:
            page.mouse.up()
        page.wait_for_timeout(450)
        return seen

    def undo():
        page.keyboard.press("Escape")
        page.keyboard.press("Control+z")
        page.wait_for_timeout(350)

    # 1. Alpha and Charlie (Auto) dragged below Bravo: stand-ins for both, Auto lit, one outline with its line; dropped
    # after Bravo in the file's order; one Ctrl+Z.
    pick("pa", "pc")
    below = centre("section.present #pc")
    seen = drag("pa", (below[0], below[1] + 60), look=f"manydrag-{name}")
    expect(seen == {"lit": ["auto"], "stand-ins": 2, "line": 1}, f"{name}: dragging two Auto things: stand-ins for both, Auto lit, one outline with its line: {seen}")
    got = order()
    expect(got == ["pb", "pa", "pc", "blue*", "red*"], f"{name}: Alpha and Charlie dropped after Bravo, in the file's order, still Auto: {got}")
    chosen = page.evaluate("[SlideEditor.host.selected, ...SlideEditor.host.also].map((el) => el.id)")
    expect(sorted(chosen) == ["pa", "pc"], f"{name}: both stay selected after the drop: {chosen}")
    undo()
    expect(text() == text0, f"{name}: one Ctrl+Z puts the two Auto things back: {order()}")

    # 2. The two shapes (Manual) Tabbed into the layout over Alpha: they go in before it as they stood, red (higher) first.
    pick("blue", "red")
    seen = drag("blue", centre("section.present #pa"), tab=1)
    expect(seen == {"lit": ["auto"], "stand-ins": 2, "line": 1}, f"{name}: Tab while dragging two Manual things: Auto lit, stand-ins for both: {seen}")
    got = order()
    expect("red" in got and "blue" in got and got.index("blue") == got.index("red") + 1 and got.index("red") <= got.index("pa"),
           f"{name}: the shapes went into the layout together, red then blue, at Alpha's place: {got}")
    undo()
    expect(text() == text0, f"{name}: one Ctrl+Z after the Tabbed drop: {order()}")

    # 3. A mixed set (Bravo Auto, red Manual): moves by hand together, Manual lit; with Tab, both into the layout.
    pick("pb", "red")
    seen = drag("red", (centre("section.present #red")[0] - 200, centre("section.present #red")[1] + 300))
    got = order()
    expect(seen["lit"] == ["manual"] and seen["stand-ins"] == 0 and "pb*" in got and "red*" in got, f"{name}: a mixed set moves by hand together: {seen}, {got}")
    undo()
    pick("pb", "red")
    seen = drag("red", centre("section.present #pa"), tab=1)
    got = order()
    expect(seen["lit"] == ["auto"] and seen["stand-ins"] == 2 and "red" in got and "pb" in got and got.index("pb") == got.index("red") + 1,
           f"{name}: a mixed set Tabbed goes into the layout, red (higher) then Bravo: {seen}, {got}")
    undo()

    # 4. Tab takes an all-Auto set out: both placed by hand where they were let go; Tab twice puts them back in.
    pick("pa", "pb")
    seen = drag("pa", (900, 700), tab=1)
    got = order()
    expect(seen["lit"] == ["manual"] and seen["stand-ins"] == 0 and "pa*" in got and "pb*" in got, f"{name}: Tab took two Auto things out of the layout: {seen}, {got}")
    undo()
    pick("pa", "pb")
    seen = drag("pa", (centre("section.present #pc")[0], centre("section.present #pc")[1] + 60), tab=2)
    expect(seen["lit"] == ["auto"] and seen["stand-ins"] == 2 and "pa*" not in order(), f"{name}: Tab twice: in the layout again: {seen}, {order()}")
    undo()

    # 5. Esc in mid-drag: nothing changed, no stand-in or outline left.
    pick("pa", "pc")
    drag("pa", (centre("section.present #pc")[0], centre("section.present #pc")[1] + 60), esc=True)
    left = page.evaluate("document.querySelectorAll('body > .reveal .edit-standin, body > .reveal .edit-slot').length")
    expect(text() == text0 and left == 0, f"{name}: Esc in mid-drag left {left} marks or changed the slide: {order()}")
    page.close()


def main():
    s = fixture.session(browser=False, slides={"examples/many-things": SLIDE, "examples/several-by-hand": HAND})
    for kind in fixture.BOTH:
        run(s, kind)
        several(s, kind)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
