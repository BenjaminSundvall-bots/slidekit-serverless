"""Esc steps back one layer at a time and keeps the work (Benjamin's rule, 2026-12-02).

From each deep state, Esc is pressed again and again; after a few presses the page must be in its
calm home state, nothing typed lost, nothing deleted, no question asked:

- the editor: typing (the text kept, the box left chosen, then nothing chosen), typing in a table's
  cell (the words kept, the table left chosen), cells lit (let go, the table still chosen), an open menu, the
  layout gallery, a drag in mid-air (put back where it was, no step recorded), a selection rectangle
  in mid-air, drawing a shape, the History panel and an old version on screen, the floating toolbar,
  Find, Preferences, the Export dialog, a shape's text typed into its small window (kept), a crop
  (kept), the code pane's text area (left, the pane kept);
- the Presenter view: Esc closes the overview and the help and never ends the talk;
- the library page: Esc empties the search, then leaves it; Preferences closes.

    uv run --quiet --with playwright==1.64.1 python -B tests/esc-check.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


# What is open on the editor page beyond the slide itself.
OPEN = """() => [...document.querySelectorAll('.tb-menu, .tb-pop, .tb-crop-bar, .edit-gallery, .edit-dialog, .ws-find, .edit-history, .edit-compare, .prefs-pop, .ex-dialog, .draw-veil, .hp, .edit-marquee, dialog.core-ask, .edit-save-pop')]
  .filter((e) => !e.hidden && e.checkVisibility()).map((e) => e.className)"""


def main():
    session = fixture.session(prefs={"editor.autosave": False}, viewport=(1400, 900), timeout=8000,
                              url="/editor/?talk=check&slide=examples/plain/slide.html", ready="html.deck-ready.editing", settle=600)
    page, base = session.page, session.base + "/"
    state, text = session.state, session.text
    box = page.evaluate("(() => { const r = document.querySelector('body > .reveal .slides').getBoundingClientRect(); return [r.x, r.y, r.width / 1280]; })()")
    at = lambda x, y: (box[0] + x * box[2], box[1] + y * box[2])  # noqa: E731  (slide px → screen)
    centre = lambda sel: fixture.centre(page.locator(sel))  # noqa: E731

    def esc(n=1):
        for _ in range(n):
            page.keyboard.press("Escape")
            page.wait_for_timeout(120)

    def home(where, presses=5):
        """A few presses reach the calm home state: nothing open, nothing typed in or chosen, no question."""
        esc(presses)
        s, still = state(), page.evaluate(OPEN)
        return expect(not s["typing"] and not s["selected"] and not s["asking"] and not s["viewing"] and not still,
                      f"{where}: {presses} presses of Esc did not reach the home state: typing {s['typing']}, chosen {s['selected']}, "
                      f"asking {s['asking']}, viewing {s['viewing']}, open {still}")

    def insert(item):
        page.keyboard.press("Alt+N")
        page.wait_for_selector(".tb-menu")
        page.click(f'.tb-menu [data-item="{item}"]')

    # ---- typing: Esc leaves the box chosen with the text kept, then nothing chosen
    insert("text")
    page.keyboard.type("Kept by Esc")
    esc()
    s = state()
    expect(not s["typing"] and s["selected"] == "p" and "Kept by Esc" in text(), f"Esc while typing did not leave the box chosen with its text: {s['typing']}, {s['selected']}")
    esc()
    expect(state()["selected"] is None, "a second Esc did not let go of the box")
    home("after typing")
    expect("Kept by Esc" in text() and state()["dirty"], "Esc lost the typed text")

    # ---- typing in a table's cell: Esc leaves the table selected with the words kept, then nothing; cells lit: Esc lets
    # them go, the table still selected (the slide as it was put back after)
    kept = text()
    page.evaluate("(t) => SlideEditor.internal.setText(t, true)", '<section>\n  <h2>Cells</h2>\n  <table class="deck-table">\n'
                  '    <thead><tr><th>One</th><th>Two</th></tr></thead>\n    <tbody><tr><td>a</td><td>b</td></tr></tbody>\n  </table>\n</section>\n')
    page.wait_for_timeout(500)
    cell = page.locator("section.present td").first
    for _ in range(3):  # (the table, the cell, the cursor in the cell: each click one level deeper)
        cell.click()
        page.wait_for_timeout(600)
    page.keyboard.press("End")
    page.keyboard.type(" kept")
    typing0 = state()["typing"]
    esc()
    s = state()
    expect(typing0 and not s["typing"] and s["selected"] == "table" and "<td>a kept</td>" in text(), f"Esc while typing in a cell: typing {typing0} → {s['typing']}, chosen {s['selected']}")
    a, b = fixture.centre(page.locator("section.present td").first), fixture.centre(page.locator("section.present td").nth(1))
    fixture.drag(page, a, b, steps=4, wait=300)
    lit = lambda: page.locator("section.present .edit-cell-on").count()  # noqa: E731
    lit0 = lit()
    esc()
    expect(lit0 == 2 and lit() == 0 and state()["selected"] == "table", f"Esc with cells lit: {lit0} lit → {lit()}, chosen {state()['selected']}")
    home("after typing in a cell")
    expect("<td>a kept</td>" in text(), "Esc lost the words typed in a cell")
    page.evaluate("(t) => SlideEditor.internal.setText(t, true)", kept)
    page.wait_for_timeout(500)

    # ---- a menu, then the layout gallery
    page.click("section.present h2")
    page.keyboard.press("Alt+N")
    page.wait_for_selector(".tb-menu")
    esc()
    expect(not page.evaluate(OPEN) and state()["selected"] == "h2", f"Esc in a menu did more than close it: open {page.evaluate(OPEN)}, chosen {state()['selected']}")
    home("after a menu")
    page.click('.edit-context [data-tool="layout"]')
    page.wait_for_selector(".edit-gallery")
    esc()
    expect(not page.evaluate(OPEN), f"Esc did not close the layout gallery: {page.evaluate(OPEN)}")
    page.click('.edit-context [data-tool="layout"]')
    page.wait_for_selector(".edit-gallery")
    page.mouse.click(*at(640, 700))  # the focus away from the gallery: Esc still closes it
    page.keyboard.press("Alt+N")
    page.keyboard.press("Escape")
    home("after the layout gallery")

    # ---- a drag in mid-air: put back, nothing recorded, still chosen
    target = "section.present p:has-text('Kept by Esc')"
    steps, before = state()["steps"], page.locator(target).bounding_box()
    start = centre(target)
    page.mouse.move(*start)
    page.mouse.down()
    page.keyboard.down("Alt")
    page.mouse.move(start[0] + 160, start[1] + 90, steps=6)
    page.keyboard.up("Alt")
    moved = page.locator(target).bounding_box()
    esc()
    page.mouse.move(start[0] + 200, start[1] + 120, steps=3)
    page.mouse.up()
    page.wait_for_timeout(200)
    after = page.locator(target).bounding_box()
    expect(abs(moved["x"] - before["x"]) > 100 and abs(after["x"] - before["x"]) < 2 and abs(after["y"] - before["y"]) < 2 and state()["steps"] == steps,
           f"Esc in a drag did not put it back unrecorded: {before} → {moved} → {after}, steps {steps} → {state()['steps']}")
    expect(state()["selected"] == "p", f"after Esc in a drag the box is not chosen: {state()['selected']}")
    home("after a drag")
    # The same with Alt still held when Esc is pressed (the layouts track's report, 2026-12-03).
    start = centre(target)
    page.mouse.move(*start)
    page.mouse.down()
    page.keyboard.down("Alt")
    page.mouse.move(start[0] + 160, start[1] + 90, steps=6)
    moved = page.locator(target).bounding_box()
    esc()
    page.mouse.up()
    page.keyboard.up("Alt")
    page.wait_for_timeout(200)
    after = page.locator(target).bounding_box()
    expect(abs(moved["x"] - before["x"]) > 100 and abs(after["x"] - before["x"]) < 2 and abs(after["y"] - before["y"]) < 2 and state()["steps"] == steps,
           f"Esc with Alt held in a drag did not put it back unrecorded: {before} → {moved} → {after}, steps {steps} → {state()['steps']}")
    page.keyboard.press("Escape")
    home("after a drag with Alt held")
    # A resize by a handle, the same.
    page.mouse.click(*centre(target))
    handle = page.locator('.edit-box:not(.also) .edit-handle[data-h="e"]')
    if expect(handle.count() == 1, "no east handle on the chosen box"):
        h = centre('.edit-box:not(.also) .edit-handle[data-h="e"]')
        page.mouse.move(*h)
        page.mouse.down()
        page.mouse.move(h[0] + 120, h[1], steps=5)
        esc()
        page.mouse.up()
        page.wait_for_timeout(200)
        w = page.locator(target).bounding_box()["width"]
        expect(abs(w - before["width"]) < 2 and state()["steps"] == steps, f"Esc in a resize did not put it back: width {before['width']} → {w}, steps {state()['steps']}")
    home("after a resize")

    # ---- a selection rectangle in mid-air
    page.mouse.move(*at(30, 30))
    page.mouse.down()
    page.mouse.move(*at(1200, 690), steps=6)
    chosen = state()["selected"]
    esc()
    page.mouse.up()
    page.wait_for_timeout(150)
    expect(chosen and state()["selected"] is None and not page.evaluate(OPEN), f"Esc in drag-to-select did not drop the rectangle and its choice: {chosen} → {state()['selected']}, {page.evaluate(OPEN)}")
    home("after drag-to-select")

    # ---- drawing a shape: armed, then mid-draw
    n = text().count("<svg")
    page.keyboard.press("Alt+N")
    page.click('.tb-menu [data-item="shape"]')
    page.click('.tb-menu [data-item="shape-rect"]')
    page.wait_for_selector(".draw-veil")
    esc()
    expect(not page.evaluate(OPEN), f"Esc did not stop drawing: {page.evaluate(OPEN)}")
    page.keyboard.press("Alt+N")
    page.click('.tb-menu [data-item="shape"]')
    page.click('.tb-menu [data-item="shape-rect"]')
    page.wait_for_selector(".draw-veil")
    page.mouse.move(*at(200, 200))
    page.mouse.down()
    page.mouse.move(*at(400, 350), steps=4)
    esc()
    page.mouse.up()
    page.wait_for_timeout(200)
    expect(text().count("<svg") == n, "Esc in the middle of drawing a shape still drew it")
    home("after drawing")

    # ---- a shape's text, typed on the shape: Esc keeps it (Ctrl+Z undoes)
    insert("shape")
    page.click('.tb-menu [data-item="shape-rect"]')
    page.wait_for_selector(".draw-veil")
    page.mouse.click(*at(900, 450))
    page.wait_for_timeout(250)
    tool = page.locator('.edit-context [data-tool="shape-text"], .edit-float [data-tool="shape-text"]').first
    if expect(tool.count() == 1, "no Text in the shape tool for a new shape"):
        tool.click()
        page.wait_for_selector(".tb-shape-words")
        page.keyboard.type("Shape words")
        esc()
        expect('data-text="Shape words"' in text(), "Esc in a shape's text window lost the words")
        page.keyboard.press("Control+z")
        page.wait_for_timeout(150)
        expect("Shape words" not in text(), "Ctrl+Z did not undo the shape's text")
    home("after a shape's text")

    # ---- the History panel, and an old version on screen
    page.keyboard.press("Control+s")
    page.wait_for_function("!SlideEditor.state().dirty")
    page.keyboard.press("Control+Alt+Shift+H")
    page.wait_for_selector(".edit-history:not([hidden]) .edit-versions button, .edit-history:not([hidden]) button[data-id]", timeout=10000)
    old = page.locator(".edit-history button[data-id]")
    if old.count():
        old.first.click()
        page.wait_for_function("SlideEditor.state().viewing")
    esc()
    expect(not state()["viewing"], "Esc did not leave the old version")
    home("after the history")

    # ---- the floating toolbar, Find, Preferences, Export
    page.mouse.click(*centre("section.present h2"))
    page.keyboard.press("Alt+F10")
    page.wait_for_timeout(150)
    esc()
    expect(state()["selected"] == "h2", f"Esc in the floating toolbar did more than step back to the slide: {state()['selected']}")
    home("after the floating toolbar")
    page.keyboard.press("Control+f")
    page.wait_for_selector(".ws-find")
    page.keyboard.type("Kept")
    home("after Find")
    page.click(".edit-bar .ui-cog")
    page.wait_for_selector(".prefs-pop")
    home("after Preferences")
    page.keyboard.press("Control+Alt+E")
    page.wait_for_selector(".ex-dialog")
    home("after the Export dialog")

    # ---- Help's sheets and Insert → Video…: one Esc closes them (cohesion audit 4 and 6)
    for label in ["How this differs from PowerPoint", "About slide-deck"]:
        page.click('.mb-title[data-menu="Help"]')
        page.click(f'.mb-item[data-label="{label}"]')
        page.wait_for_selector(".mb-sheet")
        esc()
        expect(page.locator(".mb-sheet").count() == 0, f"Esc did not close Help → {label}")
    was = text()
    page.click('.mb-title[data-menu="Insert"]')
    page.click('.mb-item[data-label="Video…"]')
    page.wait_for_selector("dialog.core-ask")
    page.keyboard.type("https://youtu.be/x")
    esc()
    expect(page.locator("dialog.core-ask").count() == 0 and text() == was, "Esc did not close Insert → Video… without adding anything")
    home("after Help and Insert → Video…")

    # ---- the small popups over a selection, the side panel open: one Esc closes the popup and nothing else (the
    # selection, the typing and the panel stay, the focus goes where the popup puts it); a click inside keeps it; a
    # click outside closes it and goes on to do what it does there (on the slide's empty area: lets go of the selection)
    page.click('.sp-rail [data-panel="transition"]')
    page.wait_for_function("SlidePanel.now() === 'transition'")
    panel = lambda: page.evaluate("SlidePanel.now()")  # noqa: E731
    focused = lambda: page.evaluate("(() => { const a = document.activeElement; return a && a !== document.body ? a.dataset.tool || a.className || a.localName : ''; })()")  # noqa: E731
    slide = page.locator("body > .reveal .slides").bounding_box()  # (smaller beside the panel)
    spots = [(slide["x"] + x * slide["width"] / 1280, slide["y"] + y * slide["width"] / 1280) for x, y in ((1150, 640), (1150, 250), (60, 640))]
    free = "([x, y, sel]) => !document.elementFromPoint(x, y).closest(sel)"  # (the slide's empty area, not under the popup)

    def popup(name, sel, show, focus="", typing=False):
        page.mouse.click(*centre("section.present h2"))
        if typing:
            page.mouse.dblclick(*centre("section.present h2"))
            page.wait_for_function("SlideEditor.state().typing")
        show()
        page.wait_for_selector(sel)
        was = state()
        page.keyboard.press("Escape")
        fixture.frames(page)
        s = state()
        expect(page.locator(sel).count() == 0, f"{name}: one Esc did not close it")
        expect(s["selected"] == was["selected"] and s["typing"] == typing == was["typing"] and panel() == "transition",
               f"{name}: one Esc did more than close it: chosen {was['selected']} → {s['selected']}, typing {was['typing']} → {s['typing']}, panel {panel()}")
        expect(focus in focused() if focus else not focused(), f"{name}: after Esc the focus is on {focused()!r}, not {focus or 'the page'!r}")
        if not page.locator(sel).count():  # (still open when Esc failed: the rest goes on from there)
            show()
        page.wait_for_selector(sel)
        r = page.locator(sel).bounding_box()
        page.mouse.click(r["x"] + 3, r["y"] + r["height"] / 2)
        fixture.frames(page)
        expect(page.locator(sel).count() == 1, f"{name}: a click inside closed it")
        page.mouse.click(*next(p for p in spots if page.evaluate(free, [*p, sel])))
        fixture.frames(page)
        s = state()
        expect(page.locator(sel).count() == 0 and s["selected"] is None and not s["typing"] and panel() == "transition",
               f"{name}: a click on the slide's empty area did not close it and let go: open {page.locator(sel).count()}, chosen {s['selected']}, panel {panel()}")
        home(f"after {name}")

    def menu_item(title, label):
        page.click(f'.mb-title[data-menu="{title}"]')
        page.click(f'.mb-item[data-label="{label}"]')

    def insert_table():
        page.keyboard.press("Alt+N")
        page.click('.tb-menu [data-item="table"]')

    def quick():
        page.mouse.move(*at(1150, 300))
        page.keyboard.press("/")

    # (The focus: back on the button that opened it, or in the text being typed; else nowhere. A click on the footer lets go
    # of the selection itself.)
    popup("Where is this slide used", ".us-pop", lambda: menu_item("Slide", "Where is this slide used…"), focus="ws-slide-used")
    popup("the colour picker", ".cp-picker", lambda: page.click('.tb-context [data-tool="colour"]'), focus="colour")
    popup("the colour picker while typing", ".cp-picker", lambda: page.click('.tb-context [data-tool="colour"]'), focus="edit-typing", typing=True)
    popup("the footer's panel", ".ft-pop", lambda: page.locator("section.present .footer-right").click())
    popup("the insert popup", ".qi-pop", quick)
    popup("the insert popup while typing", ".qi-pop", lambda: page.keyboard.press("Control+Shift+Space"), focus="edit-typing", typing=True)
    popup("Insert → Table's grid", ".ask-grid", insert_table)
    popup("Search the menus", ".mb-search", lambda: page.keyboard.press("Alt+/"))
    # (The save popup comes from the status, which says something only while saving by itself: on for this part.)
    fixture.prefer(session.work, {"editor.autosave": True})
    page.evaluate("SlideCore.prefsChanged()")
    page.keyboard.press("Control+s")
    page.wait_for_function("document.querySelector('.edit-status.calm')", timeout=20000)
    popup("the save popup", ".edit-save-pop", lambda: page.click(".edit-status"))  # (the status is no button: the focus stays where it was)
    # The save popup and Search the menus leave no press listener on the page, however they close: counted on the document.
    page.evaluate("""() => { const live = window.presses = new Set(), add = document.addEventListener, remove = document.removeEventListener;
      document.addEventListener = function (type, f, o) { if (type === "pointerdown") live.add(f); return add.call(this, type, f, o); };
      document.removeEventListener = function (type, f, o) { if (type === "pointerdown") live.delete(f); return remove.call(this, type, f, o); }; }""")
    presses = lambda: page.evaluate("window.presses.size")  # noqa: E731
    for _ in range(3):
        page.click(".edit-status")
        page.wait_for_selector(".edit-save-pop")
        page.click(".edit-status")
    expect(page.locator(".edit-save-pop").count() == 0 and presses() == 0, f"the save popup closed by the status again, three times, left {presses()} press listeners")
    before = presses()
    page.click(".edit-status")
    page.click(".edit-save-pop button")
    page.wait_for_selector(".edit-save-pop", state="detached")
    expect(presses() == before, f"the save popup closed by Version history left {presses() - before} press listeners")
    home("after the save popup's Version history")
    for how, close in (("Esc", lambda: page.keyboard.press("Escape")), ("a press outside", lambda: page.mouse.click(*spots[0]))):
        before = presses()
        if not page.locator(".edit-save-pop").count():  # (still open when Esc failed)
            page.click(".edit-status")
            page.wait_for_selector(".edit-save-pop")
        close()
        fixture.frames(page)
        expect(page.locator(".edit-save-pop").count() == 0 and presses() == before, f"the save popup closed by {how} left {presses() - before} press listeners")
    before = presses()
    page.keyboard.press("Alt+/")
    page.wait_for_selector(".mb-search")
    page.keyboard.press("Escape")
    expect(page.locator(".mb-search").count() == 0 and presses() == before, f"Search the menus closed by Esc left {presses() - before} press listeners until the next press")
    home("after the press listeners")
    fixture.prefer(session.work, {"editor.autosave": False})
    page.evaluate("SlideCore.prefsChanged()")
    page.click('.sp-rail [data-panel="transition"]')

    # ---- the code pane's text area: Esc leaves it, the pane stays open
    page.keyboard.press("Control+/")
    page.wait_for_selector(".edit-code textarea")
    page.click(".edit-code textarea")
    esc()
    expect(page.evaluate("document.activeElement.localName") != "textarea" and state()["coding"], "Esc in the code pane did not just leave its text area")
    home("after the code pane")
    page.keyboard.press("Control+/")

    expect("Kept by Esc" in text() and not state()["asking"], "the typed text did not survive the whole run")
    page.close()

    # ---- the Presenter view: Esc closes what is open and never ends the talk
    page = session.new_page(viewport=(1400, 900))
    page.goto(f"{base}presentations/check/?present#/1")
    page.wait_for_selector("button.pv-checklist")
    page.keyboard.press("o")
    page.wait_for_timeout(300)
    page.keyboard.press("?")
    page.wait_for_timeout(200)
    for _ in range(5):
        page.keyboard.press("Escape")
        page.wait_for_timeout(150)
    expect(page.locator("button.pv-checklist").count() == 1 and "present" in page.url, f"Esc ended the talk: {page.url}")
    expect(not page.evaluate("document.querySelector('.reveal.overview') !== null"), "Esc did not close the overview in the Presenter view")
    page.close()

    # ---- the library page: the search, then Preferences
    page = session.new_page(viewport=(1400, 900))
    page.goto(base)
    page.wait_for_selector(".ui-cog")
    search = page.locator("input[type=search]").first
    if search.count():
        search.click()
        page.keyboard.type("zzz")
        page.keyboard.press("Escape")
        expect(search.input_value() == "", "Esc did not empty the library's search")
        page.keyboard.press("Escape")
        expect(page.evaluate("document.activeElement === document.body"), "a second Esc did not leave the library's search")
    page.click(".ui-cog")
    page.wait_for_selector(".prefs-pop")
    page.keyboard.press("Escape")
    page.wait_for_timeout(150)
    expect(page.locator(".prefs-pop").count() == 0 or not page.locator(".prefs-pop").is_visible(), "Esc did not close Preferences on the library page")
    # Other libraries (View → Other libraries…): Esc closes the panel (cohesion audit 21)
    page.locator("#view").click()
    page.locator("#libraries").click()
    page.wait_for_selector("#other .other-head")
    page.keyboard.press("Escape")
    page.wait_for_timeout(150)
    expect(page.locator("#other").is_hidden(), "Esc did not close the Other libraries panel")
    # A presentation's ⋯ menu and the clock's dropdown over a selection: one Esc closes them alone, the focus back on
    # their button; a click inside keeps them; a click on the other presentation closes them and selects it.
    picked = lambda: page.evaluate("[...document.querySelectorAll('.pickable.selected')].map((e) => e.dataset.key)")  # noqa: E731
    for name, sel, opener in [("the ⋯ menu", ".row-menu", '.talk-card[data-name="check"] .row-more'), ("the clock's dropdown", ".hm", ".ui-history")]:
        page.locator('.talk-card[data-name="check"] h3, .talk-card[data-name="check"]').first.click()
        chosen = picked()
        page.click(opener)
        page.wait_for_selector(sel)
        page.keyboard.press("Escape")
        fixture.frames(page)
        expect(page.locator(sel).count() == 0 and picked() == chosen and len(chosen) == 1, f"{name}: one Esc did more than close it: open {page.locator(sel).count()}, selected {chosen} → {picked()}")
        expect(page.evaluate("(s) => document.activeElement === document.querySelector(s)", opener), f"{name}: after Esc the focus is not on its button")
        page.click(opener)
        page.wait_for_selector(sel)
        r = page.locator(sel).bounding_box()
        page.mouse.click(r["x"] + 3, r["y"] + r["height"] / 2)
        fixture.frames(page)
        expect(page.locator(sel).count() == 1, f"{name}: a click inside closed it")
        page.mouse.click(*fixture.centre(page.locator('.talk-card[data-name="fights"]')))
        fixture.frames(page)
        expect(page.locator(sel).count() == 0 and picked() != chosen and len(picked()) == 1,
               f"{name}: a click on the other presentation did not close it and select that one: open {page.locator(sel).count()}, selected {picked()}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
