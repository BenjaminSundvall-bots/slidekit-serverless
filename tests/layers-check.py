#!/usr/bin/env python3
"""The Layers panel (the rail's Layers, Arrange → Layers…): the slide's things front to back in three parts (In
front, The layout, Behind), a group's members nested; a click on a row selects; a row dragged within its part, past
the layout to Behind, Ctrl+↓ and one Ctrl+Z each; a layout thing kept among the layout's; F2 and a double click
rename (data-name, Esc keeps the old); Hide on the slide (data-hidden, not shown in the viewer, kept in its place);
Hide while editing (nothing written, a click passing through); Lock (data-locked: a click on the slide passes
through, drag-to-select and Ctrl+A leave it, the row still selects it); valid in the format. With real clicks, in
Chromium and Firefox, on a throw-away copy of the library.

usage: layers-check.py [--shots DIR]
"""
import os
import re
import subprocess
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def shape(kind, x, y, fill, w=200, h=140, indent="  "):
    return (f'{indent}<div class="el el-shape" style="position:absolute; left:{x}px; top:{y}px; width:{w}px; height:{h}px">'
            f'<svg class="shape" data-shape="{kind}" data-fill="{fill}"></svg></div>\n')


# (the folder is the slide's id, format 2.0)
SLIDE = ('<section id="layers">\n'
         + shape("rect", 40, 40, "#16a34a", 1200, 640)                 # behind the layout: a green panel
         + '  <div class="el el-text"><h2>Layers</h2></div>\n  <div class="el el-text"><p>Words of the layout</p></div>\n'
         + shape("rect", 700, 300, "#e11d48")                          # red, in front
         + shape("ellipse", 760, 340, "#2563eb")                       # blue, in front of red
         + '  <div class="el el-group" style="position:absolute; left:300px; top:480px; width:300px; height:120px">\n'
         + shape("rect", 0, 0, "#f59e0b", 120, 120, "    ")
         + shape("ellipse", 180, 0, "#7c3aed", 120, 120, "    ")
         + '  </div>\n'
         + '</section>\n')


def run(s, kind):
    page = s.new_page(viewport=(1600, 950), timeout=8000, kind=kind)
    name = kind
    s.goto("/editor/?slide=examples/layers/slide.html", "html.deck-ready.editing", 400, page=page)
    frame = lambda: page.evaluate("(() => { const r = document.querySelector('body > .reveal .present').getBoundingClientRect(); return [r.left, r.top, r.width / 1280]; })()")  # noqa: E731
    at = lambda x, y: (lambda f: (f[0] + x * f[2], f[1] + y * f[2]))(frame())  # noqa: E731
    text = lambda: page.evaluate("SlideEditor.internal.text()")  # noqa: E731
    # The rows as shown: their names in each part.
    rows = lambda: page.evaluate("""Object.fromEntries([...document.querySelectorAll('.sp-panel .ly-list')].map((ol) => [ol.dataset.part,
        [...ol.querySelectorAll('.ly-row')].map((li) => (li.classList.contains('member') ? '  ' : '') + li.querySelector('.ly-name b').textContent)]))""")  # noqa: E731
    # (a shape's fill on its <svg>, its name on its wrapper: format 2.0)
    chosen = lambda: page.evaluate("""[SlideEditor.host.selected, ...SlideEditor.host.also].filter(Boolean).map((el) => (el.querySelector(':scope > svg.shape') || el).getAttribute('data-fill') || el.getAttribute('data-name') || el.localName)""")  # noqa: E731
    row = lambda part, k: page.locator(f'.sp-panel .ly-list[data-part="{part}"] .ly-row').nth(k)  # noqa: E731
    # The fills of the slide's top-level things in the file's order (h2, p by name, a group "div"); a shape the editor
    # has written holds its <svg> on the next line.
    order = lambda: [m.group(1) or m.group(2) or "div" for m in re.finditer(r'^  <div class="el el-\w+"[^>]*>\s*(?:<svg[^>]*data-fill="([^"]+)"|<(h2|p)\b)?', text(), re.M)]  # noqa: E731

    page.click('.sp-rail [data-panel="layers"]')
    page.wait_for_timeout(300)
    got = rows()
    expect(list(got) == ["front", "layout", "behind"], f"{name}: the three parts: {list(got)}")
    expect(got.get("front", [None])[0] == "Group" and got["front"][1:3] == ["  Ellipse", "  Rectangle"] and got["front"][3:] == ["Ellipse", "Rectangle"], f"{name}: In front, the group first with its members nested, then blue, then red: {got.get('front')}")
    expect(got.get("layout") == ["Layers", "Words of the layout"], f"{name}: the layout's things in their order: {got.get('layout')}")
    expect(got.get("behind") == ["Rectangle"], f"{name}: the green panel behind: {got.get('behind')}")
    fixture.shot(page, f"layers-{name}")

    # A click on a row selects; a member's row selects the member.
    row("front", 4).click()
    page.wait_for_timeout(200)
    expect(chosen() == ["#e11d48"], f"{name}: a click on the red row selects red: {chosen()}")
    row("front", 2).click()
    page.wait_for_timeout(200)
    expect(chosen() == ["#f59e0b"], f"{name}: a member's row selects the member: {chosen()}")

    # Drag red above blue: red in front, one Ctrl+Z.
    before = order()
    red, blue = row("front", 4).bounding_box(), row("front", 3).bounding_box()
    page.mouse.move(red["x"] + 60, red["y"] + red["height"] / 2)
    page.mouse.down()
    page.mouse.move(red["x"] + 60, red["y"] - 10, steps=4)
    page.mouse.move(blue["x"] + 60, blue["y"] + 2, steps=4)
    page.mouse.up()
    page.wait_for_timeout(300)
    after = order()
    expect(after.index("#e11d48") > after.index("#2563eb"), f"{name}: red dragged above blue comes after it in the file: {after}")
    expect(rows()["front"][3] == "Rectangle", f"{name}: the rows follow: {rows()['front']}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)
    expect(order() == before, f"{name}: one Ctrl+Z puts the order back: {order()}")

    # Ctrl+↓ from the last row of In front goes behind the layout.
    row("front", 4).click()
    page.wait_for_timeout(150)
    row("front", 4).focus()
    page.keyboard.press("Control+ArrowDown")
    page.wait_for_timeout(300)
    o = order()
    expect(o.index("#e11d48") < o.index("h2"), f"{name}: Ctrl+↓ from the last in front puts red behind the layout: {o}")
    expect(rows()["behind"][0] == "Rectangle" and len(rows()["behind"]) == 2, f"{name}: red is the first row of Behind: {rows()['behind']}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)
    expect(order() == before, f"{name}: Ctrl+Z after Ctrl+↓: {order()}")

    # A layout thing: dragged only among the layout's (the line never in front or behind): p above h2.
    pr, hr = row("layout", 1).bounding_box(), row("layout", 0).bounding_box()
    page.mouse.move(pr["x"] + 60, pr["y"] + pr["height"] / 2)
    page.mouse.down()
    page.mouse.move(pr["x"] + 60, hr["y"] - 200, steps=6)
    page.mouse.up()
    page.wait_for_timeout(300)
    o = order()
    expect(o.index("p") < o.index("h2") and o.index("p") > o.index("#16a34a") and o.index("h2") < o.index("#e11d48"), f"{name}: the paragraph dragged far up stays in the layout, first of it: {o}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)

    # Rename: F2, a name, Enter; a double click, Esc keeps it.
    row("front", 3).click()
    row("front", 3).focus()
    page.keyboard.press("F2")
    page.keyboard.type("Blue sun")
    page.keyboard.press("Enter")
    page.wait_for_timeout(300)
    expect('data-name="Blue sun"' in text(), f"{name}: F2 then a name writes data-name")
    expect(rows()["front"][3] == "Blue sun", f"{name}: the row shows the name: {rows()['front']}")
    row("front", 3).locator(".ly-name").dblclick()
    page.keyboard.type("Nope")
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    expect('data-name="Blue sun"' in text() and "Nope" not in text(), f"{name}: Esc while renaming keeps the old name: {[l for l in text().splitlines() if 'Nope' in l or 'Blue' in l]}")
    expect(chosen() == ["Blue sun"] or chosen() == ["#2563eb"], f"{name}: Esc while renaming keeps the selection: {chosen()}")

    # Lock red: a click on it on the slide takes what is behind it (the green panel); its row still selects it.
    page.keyboard.press("Escape")
    row("front", 4).hover()
    row("front", 4).locator('.ly-b[aria-label^="Lock"]').click()
    page.wait_for_timeout(300)
    expect(re.search(r'data-locked\b[^>]*>\s*<svg[^>]*data-fill="#e11d48"', text()), f"{name}: Lock writes data-locked=\"\": {[l for l in text().splitlines() if 'e11d48' in l]}")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.mouse.click(*at(720, 320))
    page.wait_for_timeout(250)
    expect(chosen() == ["#16a34a"], f"{name}: a click on the locked red takes the green panel behind it: {chosen()}")
    page.keyboard.press("Escape")
    page.mouse.click(*at(1250, 700))
    page.keyboard.press("Control+a")
    page.wait_for_timeout(200)
    expect("#e11d48" not in chosen() and len(chosen()) >= 4, f"{name}: Ctrl+A leaves the locked red out: {chosen()}")
    page.keyboard.press("Escape")
    row("front", 4).click()
    page.wait_for_timeout(200)
    expect(chosen() == ["#e11d48"], f"{name}: the locked red's row still selects it: {chosen()}")

    # Hide while editing: blue unseen, a click there takes what is behind, nothing written.
    t0 = text()
    row("front", 3).hover()
    row("front", 3).locator('.ly-b[aria-label^="Hide while editing"]').click()
    page.wait_for_timeout(250)
    expect(text() == t0, f"{name}: Hide while editing writes nothing")
    hidden = page.evaluate("getComputedStyle(SlideEditor.host.liveOf(SlideEditor.host.things().find((el) => el.getAttribute('data-name') === 'Blue sun'))).visibility")
    expect(hidden == "hidden", f"{name}: blue is not drawn while editing: {hidden}")
    page.keyboard.press("Escape")
    page.mouse.click(*at(930, 450))
    page.wait_for_timeout(250)
    expect(chosen() == ["#16a34a"], f"{name}: a click where the unseen blue is takes what is behind it: {chosen()}")

    # Hide on the slide: data-hidden, kept in the file, the viewer does not show it.
    row("front", 0).hover()
    row("front", 0).locator('.ly-b[aria-label^="Hide on the slide"]').click()
    page.wait_for_timeout(300)
    expect(re.search(r'<div class="el el-group"[^>]*data-hidden\b', text()), f"{name}: Hide on the slide writes data-hidden=\"\" on the group")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)
    expect("data-hidden" not in text(), f"{name}: Ctrl+Z shows the group again")
    page.keyboard.press("Control+y")
    page.wait_for_timeout(300)
    expect("data-hidden" in text(), f"{name}: Ctrl+Y hides it again")
    # Saved: the file on disk, for the viewer and the validator.
    page.keyboard.press("Control+s")
    page.wait_for_timeout(800)
    page.close()
    page = s.goto("/editor/?slide=examples/layers/slide.html", "html.deck-ready.editing", page=s.new_page(viewport=(1280, 720), kind=kind))
    seen = page.evaluate("getComputedStyle(document.querySelector('.reveal .present div.el-group svg')).visibility")
    expect(seen == "hidden", f"{name}: the hidden group's member is not drawn on the slide: {seen}")
    page.close()


def main():
    s = fixture.session(browser=False)
    work = s.work
    folder = os.path.join(work, "slides", "examples", "layers")
    os.makedirs(folder, exist_ok=True)
    for kind in fixture.BOTH:
        with open(os.path.join(folder, "slide.html"), "w", encoding="utf-8") as f:
            f.write(SLIDE)
        run(s, kind)
        saved = open(os.path.join(folder, "slide.html"), encoding="utf-8").read()
        expect("data-hidden" in saved and 'data-locked' in saved and 'data-name="Blue sun"' in saved, f"{kind}: the file keeps the name, the lock and the hiding")
        checked = subprocess.run([sys.executable, "-B", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "format", "validate.py"), work],
                                 capture_output=True, text=True)
        expect(checked.returncode == 0, f"{kind}: the slide is not valid in the format: {checked.stdout[-600:]}{checked.stderr[-300:]}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
