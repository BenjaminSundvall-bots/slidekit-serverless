#!/usr/bin/env python3
"""The layout editor (editor/layout-edit.js), the Layout panel's second view, and what the first view says of a slide
(editor/layout-panel.js). Choosing a layout draws no areas on the slide. Edit layout… (also View → Edit this slide's
layout, and the library's Layouts tab) edits a draft: the slide's own things in the layout's areas, each area outlined
with its number and nothing else, the slide's file never written. A click chooses an area; an edge dragged moves what
shares it (Esc mid-drag puts it back; View → Snap to guides); Split across and Split down, Delete, Mirror, the order
(Earlier, Later), what a new slide has, Continues into, Header and Footer, Advanced; Ctrl+Z steps the draft; Esc a layer at a time,
asked when changed; Sample content. Save changes to X asks about the slides in it, Save as new layout… is the slide's
layout after; another slide then says that the layout has changed (the rail's dot, Apply, Apply to all…). Blank starts
with one area. A slide without areas in its file. On a throw-away copy of the library, validated at the end.

usage: layout-editor-check.py [--shots DIR]
"""
import json
import os
import re
import shutil
import subprocess
import sys
import traceback

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import areas  # noqa: E402
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect, read  # noqa: E402  (one copy for every check)


COLUMNS = """<section id="{id}" class="two-col" data-layout="two-col {version}">
  <div data-area="1">
    <div class="el el-text"><h2>{title}</h2></div>
  </div>
  <div data-area="2">
    <div class="el el-text"><p>Left words</p></div>
  </div>
  <div data-area="3"></div>
</section>
"""

BARE = """<section id="{id}" class="two-col">
  <div class="el el-text"><h2>Bare picture</h2></div>
  <div class="el el-picture"><img data-placeholder alt=""></div>
  <div class="el el-text"><p>Some words beside it</p></div>
</section>
"""

STATE = """() => { const p = document.querySelector('.sp-panel[data-panel=layout]');
  return { open: !!p && !p.hidden, editing: !!(window.SlideLayoutPanel && window.SlideLayoutPanel.editing()), note: p ? (p.querySelector('.sp-changed-note span') || {}).textContent || '' : '',
    boxes: [...document.querySelectorAll('.lp-layer:not([hidden], .lp-viewing) .lp-box')].map((b) => {
    const r = b.getBoundingClientRect(); return { area: b.dataset.area, on: b.classList.contains('on'), x: r.x, y: r.y, w: r.width, h: r.height, says: b.textContent.trim() }; }),
    dot: !!document.querySelector('.sp-rail [data-panel=layout].lp-updated') }; }"""
DRAFT = "window.SlideLayoutPanel.draftText()"
TOAST = "() => [...document.querySelectorAll('.edit-toast, .toast, [role=status]')].map((t) => t.textContent).join(' | ')"


def main():
    shot = fixture.shot
    files, bare_id, version = {}, None, None

    def setup(work):
        nonlocal bare_id, version
        version = areas.version(areas.load_layouts()["two-col"])
        for name, title in (("one", "First columns"), ("two", "Second columns")):
            folder = os.path.join(work, "slides", "panel", name)
            os.makedirs(folder)
            sid = name  # (the folder is the slide's id, format 2.0)
            files[name] = os.path.join(folder, "slide.html")
            with open(files[name], "w", encoding="utf-8") as f:
                f.write(COLUMNS.format(id=sid, version=version, title=title))
        deck.save("panel", {"title": "Layout panel", "theme": {"name": "generic"}, "outline": [{"slide": "panel/one"}, {"slide": "panel/two"}]})
        # A slide with no areas in its file (a library not migrated to areas, as Benjamin's): in a presentation of its own.
        folder = os.path.join(work, "slides", "panel", "bare")
        os.makedirs(folder)
        bare_id = "bare"
        files["bare"] = os.path.join(folder, "slide.html")
        with open(files["bare"], "w", encoding="utf-8") as f:
            f.write(BARE.format(id=bare_id))
        deck.save("bare", {"title": "Bare", "theme": {"name": "generic"}, "outline": [{"slide": "panel/bare"}]})
        # Two columns as a copy in the library (customised): a built-in layout is not changed directly
        # (2026-12-03), so the library's own copy is what Save changes to Two columns writes here.
        os.makedirs(os.path.join(work, "layouts"), exist_ok=True)
        shutil.copy(os.path.join(deck.APP, "theme", "layouts", "two-col.json"), os.path.join(work, "layouts", "two-col.json"))

    session = fixture.session(setup=setup, viewport=(1500, 900), timeout=8000, url="/editor/?talk=panel&slide=panel/one/slide.html", ready="html.deck-ready.editing")
    page, base, work = session.page, session.base, session.work
    one, two = files["one"], files["two"]
    try:
        def autosaved(path):
            """Until the editor has saved its text to the slide's file by itself (autosave)."""
            fixture.until(lambda: not page.evaluate("SlideEditor.state().dirty") and read(path) == page.evaluate("SlideEditor.internal.text()"))

        def boxes_of(text):
            return {n: [float(v) for v in b.split()] for n, b in re.findall(r'data-area="(\d+)"[^>]*?data-box="([^"]+)"', text or "")}

        def draft():
            return boxes_of(page.evaluate(DRAFT))

        def box(area):
            page.evaluate("() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))")  # (the areas are drawn with the next frame)
            return next((b for b in page.evaluate(STATE)["boxes"] if b["area"] == area), None)

        def choose(area):
            b = box(area)
            if not b["on"]:
                page.mouse.click(b["x"] + b["w"] / 2, b["y"] + b["h"] * 0.6)
            page.wait_for_selector(f'.lp-box.on[data-area="{area}"]')

        def drag(area, side, dx, drop=True):
            box(area)  # (drawn; then found and measured in one go: a locator's bounding_box is None when the areas are drawn anew in between)
            x, y = page.evaluate("""(css) => { const r = document.querySelector(css).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }""",
                                 f'.lp-box[data-area="{area}"] .lp-edge.{side}')
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(x + dx / 2, y, steps=4)
            page.mouse.move(x + dx, y, steps=4)
            if drop:
                page.mouse.up()
                page.wait_for_timeout(300)

        def edit():
            page.locator(".lp-edit").click()
            page.wait_for_selector(".lp-layer:not([hidden], .lp-viewing) .lp-box")

        def answer(name):
            page.wait_for_selector("dialog.core-ask[open]")
            page.locator("dialog.core-ask").get_by_role("button", name=name).click()
            page.wait_for_timeout(400)

        # The first view: a layout chosen, no areas on the slide, nothing said of a slide that is as its layout says.
        page.locator('.sp-rail [data-panel="layout"]').click()
        page.wait_for_selector(".lp-edit")
        s = page.evaluate(STATE)
        expect(s["open"] and not s["boxes"] and not s["editing"] and not s["note"], f"choosing a layout draws no areas and says nothing of the slide: {s}")
        shot(page, "choose")
        file0 = read(one)

        # Edit layout…: the head, the areas with their numbers, the slide's own things in them.
        edit()
        s = page.evaluate(STATE)
        at = {b["area"]: b for b in s["boxes"]}
        expect(s["editing"] and page.locator(".lp-head h3").inner_text() == "Editing: Two columns" and page.locator(".sp-panel .sp-card").count() == 0, "the head names the layout edited, the tiles are gone")
        expect(sorted(b["says"] for b in s["boxes"]) == ["1", "2", "3"], f"each area is outlined with its number and nothing else: {[b['says'] for b in s['boxes']]}")
        expect(at["2"]["x"] + at["2"]["w"] < at["3"]["x"] + 2 and abs(at["2"]["w"] - at["3"]["w"]) < 4, f"two columns side by side, alike: {at}")
        expect("Left words" in page.evaluate("document.querySelector('.reveal .slides section.present').textContent"), "the slide's own things stand in the areas")
        expect(page.locator(".lp-default").count() == 0 and page.locator(".lp-ticks input").count() == 2, "no area chosen: the layout's own settings, nothing of an area")
        expect(page.locator(".lp-save-changes").is_disabled(), "nothing changed: nothing to save")
        shot(page, "editing")

        # The divider: Esc mid-drag puts it back; dropped, both columns follow, in the draft only; Ctrl+Z and Ctrl+Y.
        before = page.evaluate(DRAFT)
        drag("2", "r", 120, drop=False)
        expect(box("2")["w"] > at["2"]["w"] + 40 and box("3")["x"] > at["3"]["x"] + 40, "while dragging, both columns follow the divider")
        page.keyboard.press("Escape")
        page.mouse.up()
        page.wait_for_timeout(300)
        expect(page.evaluate(DRAFT) == before and abs(box("2")["w"] - at["2"]["w"]) < 2, "Esc mid-drag puts the areas back")
        drag("2", "r", 120)
        got = draft()
        expect(got["2"][2] > 0.55 and abs(got["2"][0] + got["2"][2] - got["3"][0]) < 0.0002 and abs(got["3"][0] + got["3"][2] - 1) < 0.0002, f"the divider moved, the columns still meet: {got}")
        wide = page.evaluate("() => { const p = [...document.querySelectorAll('.reveal .slides section.present p')].find((e) => e.textContent === 'Left words'); return p.getBoundingClientRect().width; }")
        expect(wide > at["2"]["w"] + 40, f"the slide's words are drawn in the wider column: {wide}")
        changed = page.evaluate(DRAFT)
        page.keyboard.press("Control+z")
        page.wait_for_timeout(200)
        expect(page.evaluate(DRAFT) == before, "one Ctrl+Z takes the whole drag back")
        page.keyboard.press("Control+y")
        page.wait_for_timeout(200)
        expect(page.evaluate(DRAFT) == changed, "Ctrl+Y brings it back")
        page.wait_for_timeout(1500)
        expect(read(one) == file0 and page.evaluate("window.SlideEditor.internal.text()") == file0, "the slide itself is not written while its layout is edited")
        page.locator('.lp-ticks input[data-frame="header"]').uncheck()

        # Save changes to Two columns, the other slides left: the library has the areas, the slide the new version.
        page.locator(".lp-save-changes").click()
        page.wait_for_selector("dialog.core-ask[open]")
        said = page.locator("dialog.core-ask").inner_text()
        expect("Save changes to Two columns?" in said and re.search(r"\d+ other slides? uses? it", said) is not None, f"the question says how many slides use it: {said!r}")
        shot(page, "save-changes")
        answer(re.compile("leave the slides"))
        mine = os.path.join(work, "layouts", "two-col.json")
        fixture.until(lambda: '"box"' in read(mine) and not page.evaluate(STATE)["editing"])
        autosaved(one)
        data = json.loads(read(mine))
        slots = data.get("slots") or []
        expect(len(slots) == 3 and all(isinstance(sl.get("box"), list) and "name" not in sl for sl in slots) and [sl.get("default") for sl in slots] == ["heading", None, None],
               f"the library's two-col has the boxes in their order, the heading still the first's: {slots}")
        expect(data.get("header") is False and data.get("css"), f"the header off, the layout's own CSS kept: {data.get('header')}")
        new = areas.version(data)
        saved = read(one)
        expect(f'data-layout="two-col {new}"' in saved and "data-header" not in saved, f"the slide has the new version and nothing the layout says already:\n{saved}")
        expect(not page.evaluate(STATE)["note"] and page.locator(".lp-edit").count() == 1, "saved: the first view again, nothing to say")
        page.keyboard.press("Control+z")
        page.wait_for_timeout(300)
        expect(page.evaluate("window.SlideEditor.internal.text()") == file0, "taking the saved layout is one step of the slide's")
        page.keyboard.press("Control+y")
        autosaved(one)
        viewer = session.new_page(viewport=(1280, 720))
        viewer.goto(f"{base}/presentations/panel/")
        viewer.wait_for_selector(".reveal .slides section.present")
        viewer.wait_for_timeout(500)
        seen = viewer.evaluate("""() => { const s = document.querySelector('.reveal .slides section.present'), k = s.getBoundingClientRect().width / 1280;
              return [...s.querySelectorAll('p')].find((e) => e.textContent === 'Left words').getBoundingClientRect().width / k; }""")
        expect(seen > 600, f"the viewer draws the left column in its wider box: {seen}")
        viewer.close()

        # The other slide: the dot, the one line, and Apply to all….
        page.keyboard.press("PageDown")
        fixture.until(lambda: page.evaluate(STATE)["note"], 3)
        s = page.evaluate(STATE)
        expect("has changed since" in s["note"] and s["dot"], f"another slide in the layout says that it has changed, with the rail's dot: {s['note']!r} {s['dot']}")
        expect("data-box" not in read(two), "the library's change did not move the other slide")
        shot(page, "outdated")
        page.locator(".sp-changed-note button", has_text="Apply to all").click()
        page.wait_for_selector(".lp-apply")
        listed = page.locator(".lp-apply-list li").all_inner_texts()
        expect(any("Second columns" in li for li in listed) and not any("First columns" in li for li in listed), f"the list first: the slides with an older copy: {listed}")
        page.locator(".lp-apply button.primary").click()
        fixture.until(lambda: not page.evaluate(STATE)["note"], 10)
        after = read(two)
        expect(f'data-layout="two-col {new}"' in after and after.count("data-box") == 3, f"Apply to all gave the other slide the layout's areas:\n{after}")
        log = subprocess.run(["git", "-C", work, "log", "-1", "--format=%B"], capture_output=True, text=True).stdout
        expect(f"applied the layout two-col to {len(listed)} slide" in log, f"one commit for the slides applied: {log!r}")
        expect(not page.evaluate(STATE)["dot"], "the rail's dot is gone")

        # View → Edit this slide's layout leads to the editor; Save as new layout… from it, the slide's after.
        page.locator('.sp-rail [data-panel="layout"]').click()
        page.wait_for_timeout(200)
        expect(not page.evaluate(STATE)["open"], "the rail's Layout button pressed again closes the panel")
        page.locator(".mb-title", has_text="View").click()
        page.locator(".mb-item", has_text="Edit this slide's layout").click()
        page.wait_for_selector(".lp-layer:not([hidden], .lp-viewing) .lp-box")
        expect(page.evaluate(STATE)["editing"], "View → Edit this slide's layout opens the layout editor")
        drag("2", "r", -60)
        page.locator(".lp-save-new").click()
        page.locator("dialog input[name=label]").fill("Wide columns")
        page.locator("dialog").get_by_role("button", name="Save", exact=True).click()
        page.wait_for_function("() => document.querySelector('.reveal .slides section.present').classList.contains('wide-columns')", timeout=10000)
        made = os.path.join(work, "layouts", "wide-columns.json")
        fixture.until(lambda: os.path.isfile(made))
        autosaved(two)
        expect([sl.get("default") for sl in json.loads(read(made))["slots"]] == ["heading", None, None], "Save as new layout… writes a layout of one's own")
        expect('class="wide-columns"' in read(two) and 'data-layout="wide-columns ' in read(two), f"and this slide has it:\n{read(two)}")

        # ---- building the areas
        edit()
        before = draft()
        choose("2")
        shot(page, "area")
        page.locator(".lp-split-across").click()
        after = draft()
        expect(len(after) == 4 and abs(after["2"][2] - before["2"][2] / 2) < 0.002 and abs(after["3"][0] - (after["2"][0] + after["2"][2])) < 0.0002,
               f"Split across halves the area, the new one beside it: {before.get('2')} -> {after}")
        expect(after["4"] == before["3"] and box("3")["on"], f"the new area is number 3 and chosen, the one after it is number 4 now: {after}")
        page.locator(".lp-delete").click()
        merged = draft()
        expect(set(merged) == {"1", "2", "3"} and merged["3"] == before["3"] and abs(merged["2"][2] - before["2"][2]) < 0.002, f"Delete gives its room back to its neighbour: {merged}")
        page.keyboard.press("Control+z")
        expect(len(draft()) == 4, "one Ctrl+Z brings the deleted area back")
        page.keyboard.press("Control+y")
        choose("1")
        text_before = page.evaluate(DRAFT)
        page.locator(".lp-delete").click()
        page.wait_for_timeout(300)
        toast = page.evaluate(TOAST)
        expect(page.evaluate(DRAFT) == text_before and "No area beside" in toast, f"an area with no neighbour sharing a whole edge is not deleted, and says why: {toast[:200]!r}")

        # What a new slide has: a heading is in one area; the order: the numbers change places, the boxes stay.
        page.keyboard.press("3")
        expect(box("3")["on"], "a number key chooses the area that has it")
        page.locator(".lp-default").select_option("picture")
        choose("2")
        page.locator(".lp-default").select_option("heading")
        given = dict(re.findall(r'data-area="(\d+)"[^>]*?data-default="(\w+)"', page.evaluate(DRAFT)))
        expect(given == {"2": "heading", "3": "picture"}, f"what a new slide has in each area, the heading in one only: {given}")
        was = draft()
        expect(page.locator(".lp-earlier").is_enabled() and page.locator(".lp-later").is_enabled(), "area 2 of 3 goes both ways")
        page.locator(".lp-later").click()
        now = draft()
        given = dict(re.findall(r'data-area="(\d+)"[^>]*?data-default="(\w+)"', page.evaluate(DRAFT)))
        expect(now["3"] == was["2"] and now["2"] == was["3"] and given == {"3": "heading", "2": "picture"} and box("3")["on"] and page.locator(".lp-later").is_disabled(),
               f"Later: the number goes with the area, still chosen, and the last goes no later: {was} -> {now} {given}")
        for _ in range(2):
            page.keyboard.press("Control+z")
        page.evaluate("SlideTools.get('undo').run(SlideTools.ctx())")  # (the toolbar's Undo steps the draft too)
        expect(page.evaluate(DRAFT) == text_before, "Ctrl+Z takes each back")

        # Mirror (no area chosen): left and right change sides.
        page.keyboard.press("Escape")
        page.locator(".lp-mirror").click()
        m = draft()
        expect(m["2"][0] > m["3"][0] and abs(m["1"][0]) < 0.0002, f"Mirror flips the areas left to right: {m}")
        page.keyboard.press("Control+z")

        # Continues into: written, a circle refused and said, dropped with the area it ran into, back with Ctrl+Z.
        choose("2")
        page.locator(".lp-continues").select_option("3")
        expect('data-continues="3"' in page.evaluate(DRAFT), "the chosen area goes on in area 3")
        choose("3")
        text_before = page.evaluate(DRAFT)
        page.locator(".lp-continues").select_option("2")
        page.wait_for_timeout(300)
        toast = page.evaluate(TOAST)
        expect(page.evaluate(DRAFT) == text_before and "circle" in toast and page.locator(".lp-continues").input_value() == "", f"a link back round in a circle is refused and said: {toast[:200]!r}")
        page.locator(".lp-delete").click()
        expect("data-continues" not in page.evaluate(DRAFT) and len(draft()) == 2, "deleting the area it ran into drops the link")
        page.keyboard.press("Control+z")
        expect(page.evaluate(DRAFT) == text_before, "Ctrl+Z brings the area and the link back")

        # Snapping: an edge dropped just past the middle catches it; with View → Snap to guides off it does not.
        def drag_left_edge_to(fraction):
            at = draft()["2"]
            R = page.evaluate("window.SlideLayoutPanel.room()")
            k = page.evaluate("document.querySelector('.reveal .slides section.present').getBoundingClientRect().width / 1280")
            drag("2", "r", (fraction - at[0] - at[2]) * R["w"] * k)
            b = draft()["2"]
            return b[0] + b[2]

        def snap_switch():
            page.locator(".mb-title", has_text="View").click()
            page.locator(".mb-item", has_text="Snap to guides").click()
        caught = drag_left_edge_to(0.506)
        expect(abs(caught - 0.5) < 0.0002, f"an edge dropped near the middle catches it: {caught}")
        snap_switch()
        expect(page.evaluate(STATE)["editing"], "a menu used and closed leaves the editor on")
        free = drag_left_edge_to(0.506)
        expect(abs(free - 0.5) > 0.002, f"with Snap to guides off it goes where it is dropped: {free}")
        snap_switch()

        # Advanced: the chosen area in pixels; the layout's CSS with none chosen.
        def open_advanced():
            if not page.evaluate("!!(document.querySelector('.lp-advanced') || {}).open"):
                page.locator(".lp-advanced summary").click()
        choose("2")
        open_advanced()
        page.locator('.lp-px[data-px="w"]').fill("400")
        page.locator('.lp-px[data-px="w"]').press("Enter")
        page.wait_for_timeout(300)
        k = page.evaluate("document.querySelector('.reveal .slides section.present').getBoundingClientRect().width / 1280")
        expect(abs(box("2")["w"] / k - 400) < 2 and "width:" not in page.evaluate(DRAFT), f"a width in pixels is drawn so and kept as proportions: {box('2')['w'] / k:.1f}")

        # What runs over is red, a thing that fits is not.
        page.locator(".lp-filled").check()
        open_advanced()
        page.locator('.lp-px[data-px="h"]').fill("40")
        page.locator('.lp-px[data-px="h"]').press("Enter")
        page.wait_for_selector('.lp-box.over[data-area="2"]', timeout=5000)
        expect(not page.locator('.lp-box.over[data-area="1"]').count(), "an area whose things run over is red, one that fits is not")
        shown = page.evaluate("document.querySelector('.reveal .slides section.present').textContent")
        expect("A title for the slide" in shown and "Second columns" not in shown, "Sample content: something in every area in place of the slide's own")
        shot(page, "sample")
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)
        expect(page.evaluate(STATE)["editing"] and not any(b["on"] for b in page.evaluate(STATE)["boxes"]), "the first Esc lets go of the chosen area")
        open_advanced()
        css = page.locator(".lp-css").input_value()
        page.locator(".lp-css").fill(css + "\n/* checked by layout-editor-check */")
        page.locator(".lp-btn", has_text="Save CSS").click()
        fixture.until(lambda: "checked by layout-editor-check" in read(made))
        expect("/* checked by layout-editor-check */" in json.dumps(json.loads(read(made)).get("css")) and page.evaluate(STATE)["editing"], "Save CSS writes the layout's CSS, the editor still on")
        page.locator(".lp-head h3").click()
        page.keyboard.press("Escape")
        page.wait_for_selector("dialog.core-ask[open]")
        shot(page, "leave")
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        expect(page.evaluate(STATE)["editing"], "Esc on the question keeps editing")
        saved_two = read(two)
        page.locator(".lp-done").click()
        answer("Leave without saving")
        s = page.evaluate(STATE)
        expect(not s["editing"] and not s["boxes"] and "Second columns" in page.evaluate("document.querySelector('.reveal .slides section.present').textContent") and read(two) == saved_two,
               "left: the slide is back, its file untouched")
        edit()
        page.locator(".lp-back").click()
        page.wait_for_timeout(300)
        expect(not page.evaluate(STATE)["editing"] and page.locator("dialog[open]").count() == 0, "with nothing changed the back arrow asks nothing")

        # A slide whose areas are its own (written by hand, or by an earlier version): one line, and Reset.
        text = read(two)
        page.evaluate("(t) => window.SlideEditor.internal.setText(t, true)", re.sub(r'(data-area="2" data-box=")[^"]+', r"\g<1>0 0.2 0.3 0.8", text))
        page.wait_for_timeout(400)
        expect("differs from the layout" in page.evaluate(STATE)["note"], f"a slide with areas of its own says so: {page.evaluate(STATE)['note']!r}")
        shot(page, "differs")
        page.locator(".sp-changed-note button", has_text="Reset").click()
        page.wait_for_timeout(400)
        expect(not page.evaluate(STATE)["note"], "Reset: as the layout has them again")
        autosaved(two)

        # Blank has no areas: its editing starts with one that fills the room.
        page.evaluate("SlideEditor.host.setLayout('blank')")
        page.wait_for_timeout(400)
        edit()
        expect(draft() == {"1": [0, 0, 1, 1]}, f"Blank starts with one area: {draft()}")
        page.locator(".lp-done").click()
        page.wait_for_timeout(300)
        page.keyboard.press("Control+z")
        autosaved(two)

        # The library's Layouts tab opens a layout in the editor; a new one, split there and saved, then deleted.
        page.goto(f"{base}/#layouts")
        page.wait_for_selector(".looks .sp-card[data-layout='two-col']")
        page.click(".looks .sp-card[data-layout='two-col']")
        with page.expect_navigation():
            page.keyboard.press("Enter")
        page.wait_for_function("window.SlideLayoutPanel && window.SlideLayoutPanel.editing()", timeout=15000)
        page.wait_for_selector(".lp-layer:not([hidden], .lp-viewing) .lp-box")
        expect(page.locator(".lp-head h3").inner_text() == "Editing: Two columns", "the Layouts tab opens the layout in the editor")
        page.goto(f"{base}/#layouts")
        page.wait_for_selector("#new:has-text('layout')")
        page.click("#new")
        page.locator("dialog input[name=label]").fill("Checked layout")
        with page.expect_navigation():
            page.get_by_role("button", name="Make it").click()
        page.wait_for_function("window.SlideLayoutPanel && window.SlideLayoutPanel.editing()", timeout=15000)
        page.wait_for_selector('.lp-box[data-area="2"]')
        choose("2")
        page.locator(".lp-split-across").click()
        page.locator(".lp-save-changes", has_text="Save changes to Checked layout").click()
        page.locator("dialog.core-ask").get_by_role("button", name="Save").click()
        ours = os.path.join(work, "layouts", "checked-layout.json")
        fixture.until(lambda: os.path.isfile(ours) and read(ours).count('"box"') == 3)
        got = json.loads(read(ours)) if os.path.isfile(ours) else {}
        expect([sl.get("default") for sl in got.get("slots") or []] == ["heading", None, None], f"a new layout, split in the editor, is written with its boxes: {got.get('slots')}")
        page.locator('.sp-card[data-layout="checked-layout"]').click(button="right")
        page.locator(".mb-context .mb-item", has_text="Delete").click()
        # The one delete warning (core/delete.js): the layout's picture; no slide is laid out in it, so "Delete", never on Enter.
        page.wait_for_selector("dialog.core-ask.dw[open]")
        said = page.locator("dialog.dw").inner_text()
        page.locator("dialog.dw button.danger").focus()
        page.keyboard.press("Enter")
        page.wait_for_timeout(300)
        expect(page.locator("dialog.dw").count() == 1 and os.path.isfile(ours) and page.locator("dialog.dw .dw-thing .dw-pic").count() == 1
               and "No slide is laid out in it" in said and page.locator("dialog.dw button.danger").inner_text() == "Delete",
               f"the warning for a layout no slide uses, Enter not deleting: {said!r}")
        page.locator("dialog.dw").get_by_role("button", name="Delete", exact=True).click()
        fixture.until(lambda: not os.path.isfile(ours))
        expect(not os.path.isfile(ours), "Delete… takes the layout out of the library")

        # A slide with no areas in its file: its layout's areas in the editor, nothing written by opening or leaving it.
        bare = files["bare"]
        with open(bare, "w", encoding="utf-8") as f:  # (Apply to all above gave it areas, being in two columns too)
            f.write(BARE.format(id=bare_id))
        page.goto(f"{base}/editor/?talk=bare&slide=panel/bare/slide.html")
        page.wait_for_selector("html.deck-ready.editing")
        page.locator('.sp-rail [data-panel="layout"]').click()
        edit()
        names = sorted(b["area"] for b in page.evaluate(STATE)["boxes"])
        shot(page, "bare")
        page.locator(".lp-done").click()
        page.wait_for_timeout(1500)
        expect(names == ["1", "2", "3"] and read(bare) == BARE.format(id=bare_id), f"a slide without areas is edited in its layout's, its file as it was: {names}")
        # Text running on from one column into the other writes the areas (its drawing needs them).
        page.evaluate("SlideTools.get('columns-flow').run(SlideTools.ctx())")
        fixture.until(lambda: "data-continues" in page.evaluate("SlideEditor.internal.text()"), 4)
        autosaved(bare)
        t = read(bare)
        expect('data-layout="two-col ' in t and 'data-continues="3"' in t, f"a slide without areas whose columns run on gets its areas: {t}")
        page.keyboard.press("Control+z")
        autosaved(bare)
        leaked = subprocess.run(["grep", "-rlE", "A title for the slide|data-default", os.path.join(work, "slides")], capture_output=True, text=True).stdout
        expect(not leaked.strip(), f"the draft and its sample content are never saved: {leaked}")
    except Exception as error:
        at = [f.lineno for f in traceback.extract_tb(error.__traceback__) if f.filename == __file__]
        expect(False, f"stopped at line {' < '.join(map(str, reversed(at)))}: {(str(error) or repr(error)).splitlines()[0]}")
    return fixture.report()  # (the copy validated as the session closes)


if __name__ == "__main__":
    sys.exit(main())
