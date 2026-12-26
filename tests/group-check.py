#!/usr/bin/env python3
"""Try grouping in the editor (editor.js, groups) with real pointer events and keys.

Checked: two things selected and Ctrl+G make one <div class="el el-group"> in the file, placed at their
bounding box, its members placed from its corner; a click selects the group, a drag moves it as one
(the members' own places unchanged in the file, a connector to a member following); a second click
selects a member, Esc takes the group again; a member dragged out grows the group's box; the east
handle scales the members with the group; copy and paste brings the group whole; Ctrl+Shift+G takes
it apart, the members where they were on the slide; Undo takes back each as one step; the menu bar's
Group and Ungroup, the row's Ungroup and the right-click menu's; the viewer draws the group's members
where the editor does. A group inside a group: the group and another thing grouped again, nothing
moved; clicks go in a group at a time, Esc out one; the Layers list nests it; the viewer draws it
where the editor does; the file valid; ungrouping the outer one leaves the inner one; Undo each.
On a throw-away copy of the library.

usage: group-check.py [--shots DIR] [--browser NAME]
"""
import os
import re
import subprocess
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


SLIDE = ('<section>\\n<div class="el el-text" id="ga" style="position:absolute; left:100px; top:300px; width:150px"><p>Alpha</p></div>\\n'
         '<div class="el el-text" id="gb" style="position:absolute; left:320px; top:340px; width:150px"><p>Beta</p></div>\\n'
         '<div class="el el-text" id="gout" style="position:absolute; left:700px; top:120px; width:150px"><p>Outside</p></div>\\n'
         '<div class="el el-line" style="position:absolute; left:400px; top:200px; width:200px; height:200px"><svg class="shape" data-shape="arrow-line"'
         ' data-from-on="gout:bottom" data-to-on="gb:right" data-from="0,0" data-to="1,1"></svg></div>\\n</section>\\n')


def main():
    s = fixture.session(prefs={"editor.autosave": False}, viewport=(1400, 900), timeout=8000,
                        url="/editor/?talk=check&slide=examples/plain/slide.html", ready="html.deck-ready.editing", settle=600)
    page, shot, state, text = s.page, s.shot, s.state, s.text
    page.evaluate(f"SlideEditor.internal.setText('{SLIDE}', true)")
    page.wait_for_timeout(400)
    box = page.evaluate("(() => { const r = document.querySelector('body > .reveal .slides section.present').getBoundingClientRect(); return [r.x, r.y, r.width / 1280]; })()")
    at = lambda x, y: (box[0] + x * box[2], box[1] + y * box[2])  # noqa: E731  (slide px → screen)
    centre = lambda sel: fixture.centre(page.locator(sel))  # noqa: E731
    chosen = lambda: page.evaluate("(() => { const c = document.querySelector('section.present .edit-chosen'); return c ? (c.id || c.className.replace(/ ?edit-\\w+/g, '')) : null; })()")  # noqa: E731
    slide_box = lambda sel: page.evaluate(f"""(() => {{ const s = document.querySelector('section.present').getBoundingClientRect(), k = s.width / 1280,
      r = document.querySelector('section.present {sel}').getBoundingClientRect(); return [Math.round((r.left - s.left) / k), Math.round((r.top - s.top) / k), Math.round(r.width / k)]; }})()""")  # noqa: E731
    style_of = lambda el_id: dict(re.findall(r"(left|top|width|height):(-?\d+)px", re.search(rf'id="{el_id}"[^>]*style="([^"]*)"', text()).group(1)))  # noqa: E731
    group_style = lambda: dict((k, int(v)) for k, v in re.findall(r"(left|top|width|height):(-?\d+)px", re.search(r'class="el el-group"[^>]*style="([^"]*)"', text()).group(1)))  # noqa: E731

    drag = lambda start, end: fixture.drag(page, start, end)  # noqa: E731

    def arrow_end():
        """The connector's end at gb (data-to) in slide px."""
        return page.evaluate("""(() => { const a = document.querySelector('section.present svg[data-shape="arrow-line"]'), s = document.querySelector('section.present').getBoundingClientRect(),
          k = s.width / 1280, r = a.getBoundingClientRect(), [fx, fy] = a.getAttribute('data-to').split(',').map(Number);
          return [Math.round((r.left - s.left) / k + fx * r.width / k), Math.round((r.top - s.top) / k + fy * r.height / k)]; })()""")

    # ---- grouping: Alpha and Beta selected (click, Shift+click), Ctrl+G
    page.mouse.click(*centre("section.present #ga"))
    page.keyboard.down("Shift")
    page.mouse.click(*centre("section.present #gb"))
    page.keyboard.up("Shift")
    page.wait_for_timeout(150)
    expect(state()["also"] == 1, f"Alpha and Beta are not both selected: {state()}")
    page.click('.mb-title[data-menu="Arrange"]')
    enabled = page.locator('.mb-item[data-label="Group"]:not(.off):not(.soon)').count()
    page.keyboard.press("Escape")
    expect(enabled == 1, "Arrange → Group is not there for two selected things")
    before_a, before_b = slide_box("#ga"), slide_box("#gb")
    steps = state()["steps"]
    page.keyboard.press("Control+g")
    page.wait_for_timeout(300)
    t = text()
    expect(t.count('class="el el-group"') == 1 and re.search(r'<div class="el el-group"[^>]*>\n(\s*)<div class="el el-text" id="ga"[^\n]*\n\1<div class="el el-text" id="gb"', t),
           f"Ctrl+G did not write one group div holding Alpha and Beta, one per line:\n{t}")
    g = group_style()
    expect(g.get("left") == before_a[0] and g.get("top") == before_a[1] and abs(g.get("width", 0) - (before_b[0] + before_b[2] - before_a[0])) <= 1,
           f"the group is not at its members' bounding box: {g}, Alpha {before_a}, Beta {before_b}")
    expect(style_of("ga").get("left") == "0" and style_of("gb").get("left") == "220" and style_of("gb").get("top") == "40",
           f"the members are not placed from the group's corner: {style_of('ga')}, {style_of('gb')}")
    expect(slide_box("#ga") == before_a and slide_box("#gb") == before_b, f"grouping moved the things on the slide: {before_a} → {slide_box('#ga')}, {before_b} → {slide_box('#gb')}")
    expect(chosen() == "el el-group" and state()["steps"] == steps + 1, f"after Ctrl+G the group is not selected, or not one step: {chosen()}, steps {steps} → {state()['steps']}")
    expect(page.locator('.edit-context [data-tool="ungroup"]').count() == 1, "the row has no Ungroup for a group")
    # (the group chosen: its members drawn with a thin solid frame, dashed being the Editing level's alone, editor.css; the computed outline, not pixels)
    outline = "(sel) => { const s = getComputedStyle(document.querySelector(sel)); return s.outlineStyle + ' ' + s.outlineWidth; }"
    expect(page.evaluate(outline, "section.present .el-group.edit-chosen > #ga") == "solid 1px", "a chosen group's members show no thin solid frame")
    shot("group-selected")

    # ---- a click takes the group; a drag moves it as one, the connector follows
    page.mouse.click(*at(1200, 690))
    page.mouse.click(*centre("section.present #ga"))
    page.wait_for_timeout(150)
    expect(chosen() == "el el-group", f"a click on a member of a group did not select the group: {chosen()}")
    end_before = arrow_end()
    # (Smart guides off for this drag: they would snap it to the layout's area or an equal gap; areas-check tries them.)
    page.evaluate("SlideCore.prefs()['editor.smart-guides'] = false")
    # Whole screen pixels: Firefox hands pages whole-pixel pointer positions, Chromium fractions,
    # so the expected move is what the whole pixels make in slide px (50, 40 give or take a fraction).
    start = tuple(round(v) for v in centre("section.present #ga"))
    end = (start[0] + round(50 * box[2]), start[1] + round(40 * box[2]))
    dx, dy = round((end[0] - start[0]) / box[2]), round((end[1] - start[1]) / box[2])
    drag(start, end)
    page.evaluate("SlideCore.prefs()['editor.smart-guides'] = true")
    g2 = group_style()
    expect(g2["left"] == g["left"] + dx and g2["top"] == g["top"] + dy and g2["width"] == g["width"]
           and style_of("ga").get("left") == "0" and style_of("gb").get("left") == "220",
           f"dragging the group did not move it as one: {g} → {g2}, members {style_of('ga')}, {style_of('gb')}")
    end_after = arrow_end()
    beta = slide_box("#gb")
    expect(abs(end_after[0] - (beta[0] + beta[2])) <= 2 and abs(end_after[0] - end_before[0] - (g2["left"] - g["left"])) <= 2,
           f"the connector to Beta did not follow the group: end {end_before} → {end_after}, Beta {beta}")
    expect(chosen() == "el el-group", f"after the drag the group is not still selected: {chosen()}")

    # ---- a second click selects a member; Esc takes the group again
    page.mouse.click(*centre("section.present #gb"))
    page.wait_for_timeout(150)
    expect(chosen() == "gb" and not state()["typing"], f"a second click did not select the member alone: {chosen()}, typing {state()['typing']}")
    expect(page.locator("section.present .el-group.edit-entered").count() == 1, "the entered group's box does not show around the member")
    expect(page.evaluate(outline, "section.present .el-group.edit-entered") == "dashed 1px", "the entered group's frame is not drawn (dashed outline)")
    shot("group-entered")
    page.keyboard.press("Escape")
    page.wait_for_timeout(100)
    expect(chosen() == "el el-group", f"Esc from a member did not take the group: {chosen()}")
    page.keyboard.press("Escape")
    expect(state()["selected"] is None, "a second Esc did not let go of the group")

    # ---- a member dragged further out grows the group
    page.mouse.click(*centre("section.present #gb"))
    page.mouse.click(*centre("section.present #gb"))
    page.wait_for_timeout(100)
    drag(centre("section.present #gb"), (centre("section.present #gb")[0] + 100 * box[2], centre("section.present #gb")[1]))
    g3 = group_style()
    expect(style_of("gb").get("left") == "320" and g3["left"] == g2["left"] and g3["width"] == g2["width"] + 100,
           f"a member moved out did not grow the group: member {style_of('gb')}, group {g2} → {g3}")
    expect(chosen() == "gb", f"after moving the member it is not still selected: {chosen()}")

    # ---- the east handle scales the members with the group
    page.keyboard.press("Escape")
    page.wait_for_timeout(100)
    handle = centre('.edit-box:not(.also) .edit-handle[data-h="e"]')
    drag(handle, (handle[0] + g3["width"] * box[2], handle[1]))
    g4 = group_style()
    expect(abs(g4["width"] - 2 * g3["width"]) <= 2 and abs(int(style_of("gb")["left"]) - 640) <= 2 and abs(int(style_of("gb")["width"]) - 300) <= 2,
           f"resizing the group did not scale its members: group {g3} → {g4}, Beta {style_of('gb')}")
    # ---- resizing keeps the type size; Fit text (Benjamin, 2026-12-03) scales it to the group on demand, one step
    size_of = lambda el_id: page.evaluate(f"parseFloat(getComputedStyle(document.querySelector('section.present #{el_id} p')).fontSize)")  # noqa: E731
    sizes = (size_of("ga"), size_of("gb"))
    expect("font-size" not in re.search(r'id="ga".*?</div>', text()).group(0), "resizing a group wrote a type size")
    page.click('.edit-context [data-tool="fit-text"]')
    page.wait_for_timeout(300)
    fitted = (size_of("ga"), size_of("gb"))
    gr = page.evaluate("(() => { const g = document.querySelector('section.present .el-group').getBoundingClientRect(); return [...document.querySelectorAll('section.present .el-group > .el > p')].every((p) => { const r = p.getBoundingClientRect(); return r.right <= g.right + 1 && r.bottom <= g.bottom + 1; }); })()")
    expect(fitted[0] != sizes[0] and abs(fitted[0] / sizes[0] - fitted[1] / sizes[1]) < 0.05 and gr and "font-size" in re.search(r'id="ga".*?</div>', text()).group(0),
           f"Fit text did not scale the group's text together to fit it: {sizes} → {fitted}, inside {gr}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(250)
    expect((size_of("ga"), size_of("gb")) == sizes and group_style() == g4, f"Undo did not take Fit text back as one step: {(size_of('ga'), size_of('gb'))} vs {sizes}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(250)
    expect(group_style() == g3, f"Undo did not take the resize back as one step: {group_style()} vs {g3}")

    # ---- copy and paste brings the group whole
    page.mouse.click(*at(1200, 690))
    page.mouse.click(*centre("section.present #ga"))
    page.keyboard.press("Control+c")
    page.keyboard.press("Control+v")
    page.wait_for_timeout(300)
    expect(text().count('class="el el-group"') == 2 and chosen() == "el el-group", f"copy and paste did not bring a second group, selected: {text().count('class=\"el el-group\"')}, {chosen()}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(250)

    # ---- Ctrl+Shift+G takes it apart, each where it was on the slide
    page.mouse.click(*at(1200, 690))
    page.mouse.click(*centre("section.present #ga"))
    here_a, here_b = slide_box("#ga"), slide_box("#gb")
    page.keyboard.press("Control+Shift+g")
    page.wait_for_timeout(300)
    expect('class="el el-group"' not in text() and slide_box("#ga") == here_a and slide_box("#gb") == here_b
           and style_of("ga").get("left") == str(here_a[0]) and style_of("gb").get("left") == str(here_b[0]),
           f"Ctrl+Shift+G did not set the members free where they were: {here_a} → {slide_box('#ga')}, {style_of('ga')}; {here_b} → {slide_box('#gb')}, {style_of('gb')}")
    expect(state()["selected"] == "p" and state()["also"] == 1, f"after ungrouping both things are not selected: {state()}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(250)
    expect(text().count('class="el el-group"') == 1, "Undo did not bring the group back")

    # ---- the right-click menu
    page.mouse.click(*at(1200, 690))
    page.mouse.click(*centre("section.present #ga"), button="right")
    page.wait_for_timeout(150)
    expect(page.locator('.mb-menu.mb-context .mb-item[data-label="Ungroup"]').count() == 1, "the right-click menu on a group has no Ungroup")
    page.keyboard.press("Escape")

    # ---- the viewer draws the members where the editor does
    page.keyboard.press("Control+s")
    page.wait_for_timeout(500)
    in_editor = slide_box("#gb")
    view = s.goto("/presentations/check/", "html.deck-ready", page=s.new_page(viewport=(1400, 900)))
    view.evaluate(f"Reveal.slide({page.evaluate('Reveal.getIndices().h')})")
    view.wait_for_timeout(500)
    in_viewer = view.evaluate("""(() => { const s = document.querySelector('section.present').getBoundingClientRect(), k = s.width / 1280,
      r = document.querySelector('section.present #gb').getBoundingClientRect(); return [Math.round((r.left - s.left) / k), Math.round((r.top - s.top) / k), Math.round(r.width / k)]; })()""")
    expect(all(abs(a - b) <= 1 for a, b in zip(in_editor, in_viewer)), f"the viewer draws a member elsewhere than the editor: {in_editor} vs {in_viewer}")
    view.close()

    # ---- a group inside a group (2026-12-06): the group and Outside grouped again; clicks go in a level at a time;
    # the Layers list nests it; the viewer draws it; ungrouping the outer one leaves the inner one
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.mouse.click(*centre("section.present #ga"))
    page.keyboard.down("Shift")
    page.mouse.click(*centre("section.present #gout"))
    page.keyboard.up("Shift")
    page.wait_for_timeout(150)
    before_a, before_out = slide_box("#ga"), slide_box("#gout")
    page.keyboard.press("Control+g")
    page.wait_for_timeout(300)
    t = text()
    expect(re.search(r'<div class="el el-group"[^>]*>\n(\s*)<div class="el el-group"[^>]*>\n\1  <div class="el el-text" id="ga"[^\n]*\n\1  <div class="el el-text" id="gb"[^\n]*\n\1</div>\n\1<div class="el el-text" id="gout"', t)
           and slide_box("#ga") == before_a and slide_box("#gout") == before_out,
           f"Ctrl+G on a group and a thing did not put the group inside a new one, nothing moved:\n{t}")
    page.mouse.click(*at(1200, 690))
    page.mouse.click(*centre("section.present #ga"))
    page.wait_for_timeout(150)
    first = page.evaluate("SlideEditor.host.selected && SlideEditor.host.selected.querySelector('#gout') ? 'outer' : null")
    page.mouse.click(*centre("section.present #ga"))
    page.wait_for_timeout(150)
    second = page.evaluate("(() => { const s = SlideEditor.host.selected; return s && s.matches('div.el-group') && !s.querySelector('#gout') ? 'inner' : null; })()")
    page.mouse.click(*centre("section.present #ga"))
    page.wait_for_timeout(150)
    expect((first, second, chosen()) == ("outer", "inner", "ga"), f"clicks on a member go in a group at a time (outer, inner, the thing): {first}, {second}, {chosen()}")
    page.keyboard.press("Escape")
    expect(page.evaluate("(() => { const s = SlideEditor.host.selected; return !!s && s.matches('div.el-group') && !s.querySelector('#gout'); })()"), "Esc from the thing takes its own group")
    page.click('.sp-rail [data-panel="layers"]')
    page.wait_for_timeout(300)
    rows = page.evaluate("[...document.querySelectorAll('.sp-panel .ly-row')].map((li) => [li.querySelector('.ly-name b').textContent, Number(li.dataset.depth || 0)])")
    # (front to back: the line, the outer group; in it Outside, the inner group; in that Beta, Alpha)
    expect([d for _, d in rows] == [0, 0, 1, 1, 2, 2] and [n for n, _ in rows][2] == "Outside" and [n for n, _ in rows][4:] == ["Beta", "Alpha"],
           f"the Layers list nests the inner group's members under it: {rows}")
    page.click('.sp-rail [data-panel="layers"]')
    page.keyboard.press("Control+s")
    page.wait_for_timeout(500)
    in_editor = slide_box("#gb")
    view = s.goto("/presentations/check/", "html.deck-ready", page=s.new_page(viewport=(1400, 900)))
    view.evaluate(f"Reveal.slide({page.evaluate('Reveal.getIndices().h')})")
    view.wait_for_timeout(500)
    in_viewer = view.evaluate("""(() => { const s = document.querySelector('section.present').getBoundingClientRect(), k = s.width / 1280,
      r = document.querySelector('section.present #gb').getBoundingClientRect(); return [Math.round((r.left - s.left) / k), Math.round((r.top - s.top) / k), Math.round(r.width / k)]; })()""")
    expect(all(abs(a - b) <= 1 for a, b in zip(in_editor, in_viewer)), f"the viewer draws a member of the inner group elsewhere than the editor: {in_editor} vs {in_viewer}")
    view.close()
    checked = subprocess.run([sys.executable, "-B", os.path.join(fixture.deck.ROOT, "format", "validate.py"), s.work], capture_output=True, text=True)
    mine = [x for x in checked.stdout.splitlines() if "examples/plain" in x and ("error" in x or "warning" in x) and "0 error(s), 0 warning(s)" not in x]
    expect(not mine, f"a group inside a group is valid: {mine}")
    page.mouse.click(*at(1200, 690))
    page.mouse.click(*centre("section.present #gout"))
    page.keyboard.press("Control+Shift+g")
    page.wait_for_timeout(300)
    t = text()
    expect(t.count('class="el el-group"') == 1 and re.search(r'<div class="el el-group"[^>]*>\n\s*<div class="el el-text" id="ga"', t) and slide_box("#gb") == in_editor,
           f"ungrouping the outer group left the inner one where it was:\n{t}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(250)
    expect(text().count('class="el el-group"') == 2, "Undo did not bring the outer group back")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(250)
    expect(text().count('class="el el-group"') == 1, "a second Undo did not take the grouping of the group back")
    page.keyboard.press("Control+y")
    page.wait_for_timeout(250)
    page.mouse.click(*at(1200, 690))
    page.mouse.click(*centre("section.present #gout"))
    page.wait_for_timeout(150)
    whole, alpha = slide_box("div.el-group:has(#gout)"), slide_box("#ga")
    handle = centre('.edit-box:not(.also) .edit-handle[data-h="e"]')
    drag(handle, (handle[0] + 100 * box[2], handle[1]))
    page.wait_for_timeout(300)
    k = (whole[2] + 100) / whole[2]
    now = slide_box("#ga")
    expect(abs(now[2] - alpha[2] * k) <= 2 and abs((now[0] - whole[0]) - (alpha[0] - whole[0]) * k) <= 2,
           f"the east handle of the outer group did not scale a member of the inner one with it: {alpha} → {now}, ×{k:.3f}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(250)
    expect(slide_box("#ga") == alpha, "Undo did not take the outer group's resize back")

    # ---- things the layout places stay in it when grouped (cohesion audit): nothing else moves; across areas, refused
    areas = ('<section id="laid-out" data-layout="plain 7e55">\n'
             '  <div data-area="1">\n'
             '    <div class="el el-text" id="gh"><h2>Heading</h2></div>\n'
             '  </div>\n'
             '  <div data-area="2">\n'
             '    <div class="el el-text" id="p1"><p>One</p></div>\n'
             '    <div class="el el-text" id="p2"><p>Two</p></div>\n'
             '    <div class="el el-text" id="p3"><p>Three</p></div>\n'
             '  </div>\n'
             '</section>\n')
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.evaluate("(t) => SlideEditor.internal.setText(t, true)", areas)
    page.wait_for_timeout(400)
    left_of = lambda sel: (lambda b: (b["x"] + b["width"] * 0.7, b["y"] + b["height"] / 2))(page.locator(sel).bounding_box())  # noqa: E731  (clear of the floating toolbar and the Auto/Manual switch)
    page.mouse.click(*left_of("section.present #p2"))
    page.wait_for_timeout(150)
    page.keyboard.down("Shift")
    page.mouse.click(*left_of("section.present #p1"))
    page.keyboard.up("Shift")
    page.wait_for_timeout(150)
    expect(state()["also"] == 1, f"One and Two are not both selected: {state()['selected']}, {state()['also']}")
    before3 = slide_box("#p3")
    page.keyboard.press("Control+g")
    page.wait_for_timeout(300)
    t = text()
    expect(re.search(r'<div data-area="2">\s*<div class="el el-group">\s*<div class="el el-text" id="p1"><p>One</p></div>\s*<div class="el el-text" id="p2"><p>Two</p></div>\s*</div>\s*<div class="el el-text" id="p3">', t) and "position:absolute" not in t,
           f"grouping two things the layout places took them out of it:\n{t}")
    expect(slide_box("#p3") == before3, f"grouping moved the layout's other things: {before3} → {slide_box('#p3')}")
    page.keyboard.press("Control+Shift+g")
    page.wait_for_timeout(300)
    t = text()
    expect('class="el el-group"' not in t and re.search(r'<div data-area="2">\s*<div class="el el-text" id="p1"><p>One</p></div>\s*<div class="el el-text" id="p2"><p>Two</p></div>\s*<div class="el el-text" id="p3">', t),
           f"ungrouping did not put them back in their area:\n{t}")
    page.keyboard.press("Escape")
    page.mouse.click(*left_of("section.present #p1"))
    page.keyboard.down("Shift")
    page.mouse.click(*left_of("section.present #gh"))
    page.keyboard.up("Shift")
    was = text()
    page.keyboard.press("Control+g")
    page.wait_for_timeout(300)
    expect(text() == was, "a heading and a paragraph in different areas of the layout were grouped (or lifted):\n" + text())
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
