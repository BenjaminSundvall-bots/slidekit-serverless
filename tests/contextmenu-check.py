#!/usr/bin/env python3
"""The editor's right-click menus (editor/contextmenu.js, Benjamin via RELAY, 2026-12-04), with real right-clicks:
in the menu bar's look (.mb-menu), modelled on Google Slides and PowerPoint. The slide's background and the room
around the slide: Paste, Change background… (the Background panel), Layout ▸ (the slide's layout ticked, another
taken as one Ctrl+Z), Theme…, Transition…, New slide, Hide slide, Edit header and footer…, Select all. A thing:
selected by the right-click (a line by its stroke), Cut, Copy, Paste, Duplicate, Delete, Copy and Paste format,
the kind's own (Crop, Replace picture…, Alt text…, Change the shape, Rows ▸ and Columns ▸, Ungroup, Edit the
equation), Arrange ▸, Placement ▸ (Manual or Auto), Format options…, Comment, Show code. Typing: Cut and Copy
only with words selected, Paste without formatting, Link…, Bold on the selected words with the typing kept, the
foot saying Shift+right-click. The keys: ↓ moves, → opens a submenu and never a menu bar menu, Esc closes one
layer and keeps the selection. Shift+right-click and the speaker notes: the browser's own menu.

usage: contextmenu-check.py [--shots DIR]
"""
import os
import shutil
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
import deck  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


BODY = """
  <div class="el el-text"><h2>Things</h2></div>
  <div class="el el-text" style="position:absolute; left:80px; top:180px; width:300px"><p>Some words here</p></div>
  <div class="el el-shape" id="sh" style="position:absolute; left:450px; top:180px; width:180px; height:120px"><svg class="shape" data-shape="rect" data-fill="panel" aria-hidden="true"></svg></div>
  <div class="el el-line" id="ln" style="position:absolute; left:700px; top:200px; width:300px; height:24px"><svg class="shape" data-shape="arrow-line" data-from="0.03,0.5" data-to="0.97,0.5" aria-hidden="true"></svg></div>
  <div class="el el-picture" style="position:absolute; left:80px; top:360px; width:200px"><img src="robot.svg" alt="A robot"></div>
  <div class="el el-table" style="position:absolute; left:450px; top:360px; width:300px"><table><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></table></div>
  <div class="el el-group" style="position:absolute; left:850px; top:360px; width:300px; height:120px"><div class="el el-text" style="position:absolute; left:0px; top:0px; width:140px"><p>G1</p></div><div class="el el-text" style="position:absolute; left:150px; top:60px; width:140px"><p>G2</p></div></div>
  <div class="el el-text" style="position:absolute; left:850px; top:540px; width:300px"><p>Maths \\(x^2+1\\) here</p></div>
"""
BOX = ".el-text:has-text('Some words')"  # (the text box placed by hand)

MENU = """() => { const m = document.querySelector('.mb-menu.mb-context');
  return m ? { kind: m.dataset.context, items: [...m.querySelectorAll('.mb-item')].map((b) => ({ label: b.dataset.label, off: b.classList.contains('off'), on: b.classList.contains('on') })),
    foot: (m.querySelector('.mb-foot') || {}).textContent || '', menus: document.querySelectorAll('.mb-menu').length } : null; }"""
SEL = "() => { const h = window.SlideEditor.host; return { tag: h.selected ? h.selected.localName : '', id: h.selected ? h.selected.id : '', cls: h.selected ? h.selected.className.baseVal ?? h.selected.className : '', editing: !!h.editing, kind: window.SlideToolbar.kindOf() }; }"


def things(work):
    """A slide of its own with one thing of each kind; its key."""
    key = deck.new_slide("examples/things", "Things", "plain")
    path = os.path.join(work, "slides", key)
    with open(path, encoding="utf-8") as f:
        text = f.read()
    head = text[: text.index(">", text.index("<section")) + 1]
    with open(path, "w", encoding="utf-8") as f:
        f.write(head + BODY + "</section>\n")
    shutil.copy(os.path.join(work, "slides", "examples", "two-col", "robot.svg"), os.path.dirname(path))
    return key


def main():
    made = []
    s = fixture.session(setup=lambda work: made.append(things(work)), viewport=(1400, 900), timeout=8000)
    key, shot = made[0], fixture.shot
    page, goto = s.page, s.goto  # (s is the slide's box further down)
    page.add_init_script("window.__ctx = []; addEventListener('contextmenu', (e) => window.__ctx.push(e.defaultPrevented));")
    sel = ".reveal .slides section.present "

    centre = lambda selector: fixture.centre(page.locator(selector))  # noqa: E731

    def right(x, y, shift=False):
        page.evaluate("window.__ctx = []")
        if shift:
            page.keyboard.down("Shift")
        page.mouse.click(x, y, button="right")
        if shift:
            page.keyboard.up("Shift")
        page.wait_for_timeout(200)
        return page.evaluate(MENU)

    def labels(menu):
        return [i["label"] for i in (menu or {}).get("items", [])]

    def item(label):
        return page.locator(f".mb-menu.mb-context .mb-item[data-label=\"{label}\"]")

    def close():
        for _ in range(3):
            if not page.evaluate(MENU):
                break
            page.keyboard.press("Escape")
        page.wait_for_timeout(100)

    # ---- the slide's background, in a presentation
    goto("/editor/?talk=check&slide=examples/plain/slide.html", "html.deck-ready.editing", 800)
    s = page.locator(sel).bounding_box()
    bx, by = s["x"] + s["width"] - 60, s["y"] + s["height"] - 120
    menu = right(bx, by)
    shot(page, "slide-menu")
    wanted = ["Paste", "Paste in place", "Change background…", "Layout", "Theme…", "Transition…", "New slide", "Hide slide", "Header and footer…", "Select all"]
    expect(menu and menu["kind"] == "slide" and all(w in labels(menu) for w in wanted), f"the slide's menu holds {wanted}: {menu}")
    expect(page.evaluate("window.__ctx") == [True], "the browser's menu is not shown over ours")
    # The keys: ↓ moves, → on a plain item opens no menu bar menu, Esc closes.
    first = page.evaluate("document.activeElement.dataset.label")
    page.keyboard.press("ArrowDown")
    expect(page.evaluate("document.activeElement.dataset.label") != first, "↓ moves to the next item")
    page.keyboard.press("ArrowRight")
    expect(page.locator(".mb-menu[data-menu]").count() == 0 and page.evaluate(MENU), "→ on a plain item opens no menu bar menu")
    page.keyboard.press("Escape")
    expect(not page.evaluate(MENU), "Esc closes the menu")
    # Change background… opens the Background panel.
    right(bx, by)
    item("Change background…").click()
    page.wait_for_timeout(300)
    expect(page.evaluate("window.SlidePanel.now()") == "background", f"Change background… opens the Background panel: {page.evaluate('window.SlidePanel.now()')}")
    # Layout ▸: the slide's own ticked, another taken, one Ctrl+Z.
    s = page.locator(sel).bounding_box()
    bx, by = s["x"] + s["width"] - 60, s["y"] + s["height"] - 120
    right(bx, by)
    item("Layout").hover()
    page.wait_for_timeout(200)
    sub = page.evaluate("() => [...document.querySelectorAll('.mb-menu[data-depth=\"1\"] .mb-item')].map((b) => [b.dataset.label, b.classList.contains('on')])")
    expect(any(on for _, on in sub) and len(sub) > 3, f"Layout ▸ lists the layouts with this slide's ticked: {sub}")
    two = next((label for label, on in sub if "two" in label.lower() or "column" in label.lower()), None)
    before = page.evaluate("window.SlideEditor.state().text")
    if expect(two, f"a two-column layout in Layout ▸: {sub}"):
        page.locator(f".mb-menu[data-depth=\"1\"] .mb-item[data-label=\"{two}\"]").click()
        page.wait_for_timeout(400)
        expect("two-col" in page.locator(sel).get_attribute("class"), "a layout chosen in the menu is the slide's")
        page.keyboard.press("Control+z")
        page.wait_for_timeout(400)
        expect(page.evaluate("window.SlideEditor.state().text") == before, "one Ctrl+Z takes it back")
    # The room around the slide gives the slide's menu too.
    menu = right(s["x"] - 8, s["y"] + s["height"] / 2) if s["x"] > 270 else right(s["x"] + s["width"] / 2, s["y"] + s["height"] + 8)
    rx, ry = (s["x"] - 8, s["y"] + s["height"] / 2) if s["x"] > 270 else (s["x"] + s["width"] / 2, s["y"] + s["height"] + 8)
    expect(menu and menu["kind"] == "slide", f"the room around the slide: the slide's menu: {menu} at {rx},{ry} {s} on {page.evaluate(f'document.elementFromPoint({rx}, {ry}).outerHTML.slice(0, 120)')}")
    close()
    # The speaker notes keep the browser's own menu.
    menu = right(*centre(".edit-notes"))
    expect(not menu and page.evaluate("window.__ctx") == [False], "the speaker notes keep the browser's menu")
    page.keyboard.press("Escape")

    # ---- things, on a slide of its own
    goto(f"/editor/?slide={key}", "html.deck-ready.editing", 900)
    # A shape: selected by the right-click, its menu.
    menu = right(*centre(sel + "#sh"))
    shot(page, "shape-menu")
    common = ["Cut", "Copy", "Paste", "Duplicate", "Delete", "Copy format", "Paste format", "Arrange", "Format options…", "Comment", "Show code"]
    expect(menu and menu["kind"] == "thing" and all(w in labels(menu) for w in common + ["Change the shape", "Placement"]), f"a shape's menu: {labels(menu)}")
    expect(page.evaluate(SEL)["id"] == "sh", f"the right-click selects the shape: {page.evaluate(SEL)}")
    # Placement ▸: Manual ticked (it is placed by hand).
    item("Placement").hover()
    page.wait_for_timeout(200)
    sub = page.evaluate("() => [...document.querySelectorAll('.mb-menu[data-depth=\"1\"] .mb-item')].map((b) => [b.dataset.label, b.classList.contains('on')])")
    expect(sub and sub[0][1] and not sub[1][1], f"Placement ▸ ticks Manual for a thing placed by hand: {sub}")
    # Arrange ▸ is the menu bar's Arrange.
    item("Arrange").hover()
    page.wait_for_timeout(200)
    sub = page.evaluate("() => [...document.querySelectorAll('.mb-menu[data-depth=\"1\"] .mb-item')].map((b) => b.dataset.label)")
    expect("Bring to front" in sub and "Group" in sub and "Rotate" in sub, f"Arrange ▸ is the menu bar's Arrange: {sub}")
    page.keyboard.press("ArrowRight")
    page.keyboard.press("Escape")
    expect(page.evaluate(MENU) and page.locator('.mb-menu[data-depth="1"]').count() == 0, "→ into Arrange ▸, then Esc closes the submenu only")
    page.keyboard.press("Escape")
    expect(not page.evaluate(MENU) and page.evaluate(SEL)["id"] == "sh", "a second Esc closes the menu, the shape still selected")
    # A line: taken by its stroke.
    menu = right(*centre(sel + "#ln"))
    expect(page.evaluate(SEL)["id"] == "ln" and menu and menu["kind"] == "thing", f"a right-click on a line's stroke selects the line: {page.evaluate(SEL)}")
    close()
    # A picture: Crop, Replace picture…, Alt text….
    menu = right(*centre(sel + "img"))
    expect(all(w in labels(menu) for w in ["Crop", "Replace picture…", "Alt text…"]), f"a picture's menu: {labels(menu)}")
    close()
    # A group: Ungroup.
    menu = right(*centre(sel + ".el-group p"))
    expect(page.evaluate(SEL)["kind"] == "group" and "Ungroup" in labels(menu), f"a group's menu: {labels(menu)}")
    close()
    # A table: Rows ▸ → Insert row below, one Ctrl+Z.
    menu = right(*centre(sel + "td"))
    expect("Rows" in labels(menu) and "Columns" in labels(menu), f"a table's menu: {labels(menu)}")
    item("Rows").hover()
    page.wait_for_timeout(200)
    page.locator(".mb-menu[data-depth=\"1\"] .mb-item[data-label=\"Insert row below\"]").click()
    page.wait_for_timeout(400)
    expect(page.locator(sel + "table tr").count() == 3, f"Rows ▸ Insert row below adds a row: {page.locator(sel + 'table tr').count()}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)
    # Several selected: their menu, Group in Arrange.
    page.keyboard.press("Escape")
    page.mouse.click(*centre(sel + "img"))
    page.keyboard.down("Shift")
    page.mouse.click(*centre(sel + "#sh"))
    page.keyboard.up("Shift")
    menu = right(*centre(sel + "#sh"))
    expect(page.evaluate(SEL)["kind"] == "multi" and "Arrange" in labels(menu) and "Show code" not in labels(menu), f"several selected keep their selection, one menu for them: {labels(menu)}")
    close()
    page.keyboard.press("Escape")
    # An equation in a text: Edit the equation.
    menu = right(*centre(sel + ".katex"))
    expect("Edit the equation" in labels(menu), f"right-click on an equation's drawing: {labels(menu)}")
    if "Edit the equation" in labels(menu):
        item("Edit the equation").click()
        page.wait_for_timeout(500)
        expect(page.evaluate(SEL)["editing"], "Edit the equation starts typing at the equation")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")

    # ---- typing
    tx, ty = centre(sel + BOX)
    page.mouse.click(tx, ty)
    page.wait_for_timeout(150)
    page.mouse.click(tx, ty)
    page.wait_for_timeout(200)
    page.keyboard.press("End")
    menu = right(tx, ty)
    shot(page, "typing-menu")
    by_label = {i["label"]: i for i in (menu or {}).get("items", [])}
    expect(menu and menu["kind"] == "typing" and by_label.get("Cut", {}).get("off") and "Paste without formatting" in by_label and "Link…" in by_label and "Bold" in by_label,
           f"the typing menu (Cut greyed with no words selected): {labels(menu)}")
    expect("Shift+right-click" in (menu or {}).get("foot", ""), f"its foot says Shift+right-click: {menu and menu['foot']}")
    page.keyboard.press("Escape")
    expect(page.evaluate(SEL)["editing"] and page.evaluate("document.activeElement.isContentEditable"), "Esc puts the keys back into the text")
    page.keyboard.press("End")
    page.keyboard.press("Control+Shift+ArrowLeft")
    wx, wy = page.evaluate("() => { const r = getSelection().getRangeAt(0).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }")
    menu = right(wx, wy)
    by_label = {i["label"]: i for i in (menu or {}).get("items", [])}
    expect(not by_label.get("Cut", {}).get("off", True), "with words selected Cut can act")
    item("Bold").click()
    page.wait_for_timeout(300)
    live = page.locator(sel + BOX).inner_html()
    expect(("<b>here</b>" in live or "<strong>here</strong>" in live) and page.evaluate(SEL)["editing"], f"Bold from the menu on the selected word, typing kept: {live}")
    # Shift+right-click: the browser's own.
    menu = right(wx, wy, shift=True)
    expect(not menu and page.evaluate("window.__ctx") in ([False], []), "Shift+right-click gives the browser's own menu")  # (Firefox sends the page no event at all)
    page.keyboard.press("Escape")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
