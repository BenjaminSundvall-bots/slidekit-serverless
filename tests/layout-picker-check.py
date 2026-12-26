#!/usr/bin/env python3
"""Choosing a layout in the Layout panel (editor/layout-panel.js; Benjamin via RELAY, 2026-12-03 and -22), with real clicks
and pointer moves: one grid of tiles, Built in and Yours, the slide's layout lit (a search field over twelve layouts only),
✎, copy and ⋯ in a tile's corner; under them the layout's switches, one line when the slide differs from its layout (Reset),
Edit layout… and All layouts…; no areas on the slide. Pointing at a tile draws this slide in that layout for a look (nothing
saved, no step), leaving puts it back; a click takes it (one Ctrl+Z), the slide's own tile resetting it. A built-in layout's
changes are saved as a new layout only, one of your own takes them, the other slides in it updated or left; Rename… and
Delete… of one's own. The Themes panel: tiles of the same size, pointing draws a theme for a look. On a throw-away copy
of the library.

usage: layout-picker-check.py [--shots DIR]
"""
import json
import os
import re
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
import deck  # noqa: E402
from fixture import expect, read  # noqa: E402  (one copy for every check)


SLIDE = """() => { const s = document.querySelector('.reveal .slides section.present');
  const st = window.SlideEditor.state();
  return { cls: s ? s.className : '', steps: st.steps, text: st.text, looking: document.documentElement.classList.contains('sp-looking') }; }"""


def main():
    shot = fixture.shot
    # A second slide in two columns.
    created = {}
    own = "examples/two-col/slide.html"
    s = fixture.session(setup=lambda work: created.setdefault("other", deck.new_slide("examples/other-two", "Another two", "two-col")),
                        viewport=(1400, 900), timeout=8000, url=f"/editor/?talk=check&slide={own}", ready="html.deck-ready.editing", settle=600)
    page, work = s.page, s.work
    other = created["other"]
    other_file = os.path.join(work, "slides", other)
    own_file = os.path.join(work, "slides", own)
    layouts = os.path.join(work, "layouts")
    page.locator(".sp-rail [data-panel=layout]").click()
    page.wait_for_selector(".sp-panel .sp-picker[data-kind=layout] .sp-card[data-layout]")
    panel = ".sp-panel .sp-picker[data-kind=layout]"

    def drag_divider(dx):
        page.locator(".lp-edit").click()
        box = page.locator('.lp-box[data-area="2"] .lp-edge.r').bounding_box()
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        page.mouse.down()
        page.mouse.move(box["x"] + dx, box["y"] + box["height"] / 2, steps=8)
        page.mouse.up()
        page.wait_for_timeout(300)

    def save_new(label):
        page.locator(".lp-save-new").click()
        page.wait_for_selector("dialog.core-ask[open] input[name=label]")
        page.fill("dialog.core-ask input[name=label]", label)
        page.keyboard.press("Enter")

    # The parts: one grid of tiles, no search field with so few layouts, no tile apart for this slide; its layout lit.
    order = page.eval_on_selector(panel, "(p) => [...p.children].filter((c) => !c.hidden).map((c) => c.matches('.sp-group') ? c.querySelector('h4').textContent : c.className)")
    expect(order == ["Built in"], f"the tiles under Built in, nothing else around them: {order}")
    expect(page.locator(f'{panel} .sp-card.on').evaluate_all("(all) => all.map((c) => c.dataset.layout)") == ["two-col"], "this slide's layout is the lit tile")
    expect(page.locator(".lp-edit").inner_text() == "Edit layout…" and page.locator(".lp-all").inner_text() == "All layouts…", "Edit layout… and All layouts… at the bottom")
    ticks = page.locator(".lp-switches label").all_inner_texts()
    expect([t.strip() for t in ticks] == ["Columns from the top", "Text runs on into the right column", "Header", "Footer"], f"the switches of the slide's layout: {ticks}")
    # The slide's layout's areas drawn on it as the layout editor draws them, only to look at (Benjamin, 2026-12-23): numbered,
    # no edges to drag, clicks going through to the slide.
    page.wait_for_selector(".lp-layer.lp-viewing:not([hidden]) .lp-box", timeout=5000)
    areas = page.evaluate("""() => { const l = document.querySelector('.lp-layer'); return [[...l.querySelectorAll('.lp-tag')].map((t) => t.textContent),
      l.querySelectorAll('.lp-edge').length, getComputedStyle(l).pointerEvents]; }""")
    expect(areas[0] == ["1", "2", "3"] and areas[1] == 0 and areas[2] == "none", f"Two columns' three areas (the title and the columns) drawn, numbered, not to drag, not in the way of clicks: {areas}")
    expect(page.locator(".sp-changed-note").count() == 0, "nothing said of a slide that is as its layout says")
    shot(page, "layout-choose")
    title = page.locator(f'{panel} .sp-card[data-layout="two-col"]').first.get_attribute("title")
    expect("used by" in title and "slide" in title, f"how many slides use it, on hover: {title}")
    expect(page.locator(f'{panel} .sp-card-edit[data-edit="two-col"]').count() == 0 and page.locator(f'{panel} .sp-card-copy[data-edit="two-col"]').count() >= 1,
           "a built-in layout has the copy icon only")
    # 1. Pointing at a tile: this slide in that layout, for a look; nothing saved, no step; leaving puts it back.
    before = page.evaluate(SLIDE)
    page.locator(f'{panel} .sp-card[data-layout="statement"]').first.hover()
    page.wait_for_timeout(450)
    looked = page.evaluate(SLIDE)
    expect("statement" in looked["cls"] and looked["steps"] == before["steps"] and looked["text"] == before["text"] and looked["looking"],
           f"pointing at Statement draws the slide in it, no step: {looked['cls']} {before['steps']}->{looked['steps']}")
    expect("statement" not in read(own_file), "nothing is saved by looking")
    shot(page, "layout-peek")
    page.mouse.move(5, 450)
    page.wait_for_timeout(500)
    back = page.evaluate(SLIDE)
    expect("two-col" in back["cls"] and "statement" not in back["cls"] and not back["looking"], f"leaving the tiles puts the slide back: {back['cls']}")

    # Areas of the slide's own (written by hand, or by an earlier version): one line, Reset beside it, one Ctrl+Z back.
    own_now = "window.SlideLayoutPanel.own()"
    page.evaluate("""() => { const it = window.SlideEditor.internal; it.setText(it.areasText('two-col').replace(/data-area="2"/, 'data-area="2" data-box="0 0.2 0.3 0.8"'), true); }""")
    page.wait_for_timeout(500)
    changed_text = page.evaluate("window.SlideEditor.state().text")
    expect(page.evaluate(own_now) and "This slide differs from the layout." in page.locator(".sp-changed-note").inner_text(), "a slide that differs from its layout says so in one line")
    shot(page, "layout-changed")
    page.locator(".sp-changed-note button", has_text="Reset").click()
    page.wait_for_timeout(500)
    expect(not page.evaluate(own_now) and page.locator(".sp-changed-note").count() == 0, "Reset gives the slide its layout's areas")
    # (the panel drawn anew moves a tile under the resting pointer: not looked at until the pointer moves)
    after = page.evaluate(SLIDE)
    expect(not after["looking"] and "two-col" in after["cls"], f"a tile sliding under the resting pointer is not looked at: {after['cls']} {after['looking']}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(500)
    expect(page.evaluate(own_now) and page.evaluate("window.SlideEditor.state().text") == changed_text, "one Ctrl+Z brings the change back")
    # Clicking this slide's own tile resets it too.
    page.locator(f'{panel} .sp-card[data-layout="two-col"]').click()
    page.wait_for_timeout(500)
    expect(not page.evaluate(own_now), "a click on the slide's own tile, changed, resets it")

    # A built-in layout's changes are kept as a new layout only, which this slide takes.
    drag_divider(-120)
    expect(page.locator(".lp-save-changes").count() == 0, "no Save changes to a built-in layout")
    save_new("Two columns (copy)")
    page.wait_for_function("document.querySelector('.reveal .slides section.present') && /two-columns-copy/.test(document.querySelector('.reveal .slides section.present').className)", timeout=10000)
    made = os.path.join(layouts, "two-columns-copy.json")
    expect(os.path.isfile(made) and json.loads(read(made)).get("label") == "Two columns (copy)" and not os.path.exists(os.path.join(layouts, "two-col.json")),
           f"Save as new layout… makes Two columns (copy) with the edited areas: {os.listdir(layouts) if os.path.isdir(layouts) else []}")
    page.wait_for_timeout(500)
    expect(page.locator(f'{panel} .sp-card.on[data-layout="two-columns-copy"]').count() >= 1, "the slide is in it, lit under Yours")
    # … and a layout of the library's own takes the changes itself: the question says how many slides use it, and updates them.
    spare = os.path.join(work, "slides", other)
    was_other = read(spare)
    with open(spare, "w", encoding="utf-8") as f:
        f.write(re.sub(r'class="two-col"', 'class="two-columns-copy"', was_other))
    page.reload()
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_timeout(600)
    if not page.locator(".sp-panel[data-panel=layout]").is_visible():
        page.locator(".sp-rail [data-panel=layout]").click()
    drag_divider(80)
    was = read(made)
    page.locator(".lp-save-changes", has_text="Save changes to Two columns (copy)").click()
    page.wait_for_selector("dialog.core-ask[open]")
    said = page.locator("dialog.core-ask").inner_text()
    expect("1 other slide uses it" in said, f"the question says how many slides use it: {said!r}")
    shot(page, "layout-save-changes")
    page.locator("dialog.core-ask").get_by_role("button", name="Save and update 1 slide").click()
    page.wait_for_timeout(1200)
    expect(read(made) != was and page.locator(f'{panel} .sp-card.on[data-layout="two-columns-copy"]').count() >= 1, "Save changes saves the areas into the library's own; the tiles again")
    now_slots = [sl.get("box") for sl in json.loads(read(made))["slots"]]
    wide = " ".join(f"{v:g}" for v in now_slots[1])
    expect(f'data-area="2" data-box="{wide}"' in read(spare), f"the other slide in it has the new areas: {now_slots} {read(spare)[:400]}")
    with open(spare, "w", encoding="utf-8") as f:
        f.write(was_other)

    # Save as new layout… from one of one's own.
    page.locator(".lp-edit").click()
    save_new("My columns")
    page.wait_for_function("/my-columns/.test(document.querySelector('.reveal .slides section.present').className)", timeout=10000)
    expect(os.path.isfile(os.path.join(layouts, "my-columns.json")), "Save as new layout… makes My columns, the slide takes it")

    # Save this slide's arrangement as a layout…, from the Layout menu with the panel closed: a built-in's name refused, the
    # name of one of your own offered as an overwrite, a new one saved and taken by the slide.
    page.locator(".sp-rail [data-panel=layout]").click()
    page.wait_for_timeout(200)
    def save_from_menu(name):
        page.locator(".edit-context [data-tool=layout]").click()
        page.locator(".edit-gallery-save").click()
        page.wait_for_selector("dialog.core-ask[open] input[name=label]")
        page.fill("dialog.core-ask input[name=label]", name)
        page.keyboard.press("Enter")
        page.wait_for_timeout(200)
    save_from_menu("Plain")
    expect("built-in layout" in page.locator("dialog.core-ask .core-ask-error").inner_text(), "a built-in layout's name is refused")
    page.fill("dialog.core-ask input[name=label]", "my columns")
    shot(page, "layout-save-menu")
    page.keyboard.press("Enter")
    page.wait_for_selector("dialog.core-ask:has-text('Save changes to My columns?')")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    expect(sorted(os.listdir(layouts)) == ["my-columns.json", "two-columns-copy.json"], f"its own name is an overwrite, cancelled here: {os.listdir(layouts)}")
    save_from_menu("From the menu")
    taken = fixture.until(lambda: "from-the-menu" in page.evaluate(SLIDE)["cls"], 8)
    expect(taken and json.loads(read(os.path.join(layouts, "from-the-menu.json")))["label"] == "From the menu" and page.locator(".sp-panel[data-panel=layout]:visible").count() == 0,
           "a new name makes the layout and the slide takes it, the panel still closed")
    page.locator(".edit-context [data-tool=layout]").click()
    page.locator('.edit-gallery .sp-card[data-layout="my-columns"]').click()
    page.locator(".sp-rail [data-panel=layout]").click()
    page.wait_for_selector(f'{panel} .sp-card.on[data-layout="my-columns"]')

    # A click on another tile takes it (one step), Ctrl+Z gives the old one back.
    page.locator(f'{panel} .sp-card[data-layout="statement"]').first.click()
    page.wait_for_timeout(600)
    expect("statement" in page.evaluate(SLIDE)["cls"] and 'class="statement' in page.evaluate("window.SlideEditor.state().text"), "a click on a tile takes that layout")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(600)
    expect("my-columns" in page.evaluate(SLIDE)["cls"], "Ctrl+Z gives the slide its layout back")

    # 5. The dot when the library's is newer.
    page.wait_for_timeout(2500)  # (saved by itself before the reload)
    data = json.loads(read(os.path.join(layouts, "my-columns.json")))
    data["slots"][0]["box"] = [0, 0, 0.4, 1]
    page.evaluate("(d) => fetch('/api/look/save', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({kind: 'layout', name: 'my-columns', data: d})})", data)
    page.reload()
    page.wait_for_selector("html.deck-ready.editing")
    page.locator(".sp-rail [data-panel=layout]").click() if not page.locator(".sp-panel[data-panel=layout]").is_visible() else None
    page.wait_for_selector(f'{panel} .sp-card[data-layout="my-columns"]')
    expect(page.locator(f'{panel} .sp-card[data-layout="my-columns"] .sp-card-dot').count() >= 1,
           f"an orange dot on the tile when the library's is newer: {page.evaluate('window.SlideLayoutPanel.outdated()')} {read(own_file)[:120]!r}")
    # ✎ on the library's own, copy on any: the corner tools show on hover and on keyboard focus.
    tools = f'{panel} .sp-card-wrap:has(.sp-card[data-layout="my-columns"]) .sp-card-tools'
    page.mouse.move(5, 450)
    page.wait_for_timeout(200)
    hidden = page.eval_on_selector(tools, "(t) => getComputedStyle(t).opacity")
    mc = page.locator(f'{panel} .sp-card[data-layout="my-columns"]').first
    expect("on" in mc.get_attribute("class").split() and "changed" not in mc.get_attribute("class"), f"newer in the library: lit with the dot, not 'changed': {mc.get_attribute('class')}")
    page.locator(f'{panel} .sp-card[data-layout="my-columns"]').focus()
    page.wait_for_timeout(600)
    expect(hidden == "0" and page.eval_on_selector(tools, "(t) => getComputedStyle(t).opacity") == "1" and page.locator(f'{panel} .sp-card-edit[data-edit="my-columns"]').count() >= 1,
           f"✎ and copy hidden until hover or focus; the library's own has ✎: {hidden} {page.eval_on_selector(tools, '(t) => getComputedStyle(t).opacity')}")
    expect(page.evaluate("document.activeElement && document.activeElement.dataset.item") == "layout-my-columns", "the keyboard stays on the tile while its look redraws the panel")

    # Rename… and Delete… of a layout of one's own: ⋯ in its corner and a right-click, in the panel and in the Layout
    # menu; a built-in one has neither. A name another layout has is refused; the file's name and the slides stay.
    mine_file, tile = os.path.join(layouts, "my-columns.json"), f'{panel} .sp-card[data-layout="my-columns"]'
    slide_was = read(own_file)
    expect(page.locator(f'{panel} .sp-card-more[data-edit="my-columns"]').count() >= 1 and page.locator(f'{panel} .sp-card-more[data-edit="statement"]').count() == 0,
           "a layout of one's own has ⋯, a built-in one not")
    page.locator(tile).click(button="right")
    said = page.locator(".mb-context .mb-label").all_inner_texts()
    expect(said == ["Rename…", "Delete…"], f"a right-click on the tile: Rename… and Delete…: {said}")
    page.locator(".mb-context .mb-item", has_text="Rename").click()
    page.wait_for_selector("dialog.core-ask[open] input[name=label]")
    said = page.locator("dialog.core-ask").inner_text()
    expect("layouts/my-columns.json" in said and "the 1 slide in it names" in said, f"the question says the file keeps its name: {said!r}")
    page.fill("dialog.core-ask input[name=label]", "statement")
    page.keyboard.press("Enter")
    expect("called statement already" in page.locator("dialog.core-ask .core-ask-error").inner_text(), "a name another layout has is refused")
    page.fill("dialog.core-ask input[name=label]", "Side by side: mine")
    shot(page, "layout-rename")
    page.keyboard.press("Enter")
    renamed = fixture.until(lambda: json.loads(read(mine_file)).get("label") == "Side by side: mine" and page.locator(tile).inner_text().strip() == "Side by side: mine", 5)
    expect(renamed and json.loads(read(mine_file))["name"] == "my-columns" and read(own_file) == slide_was, "renamed: the tile has the name, whole; the file's name and the slide as they were")
    gallery = ".edit-gallery"
    page.mouse.move(5, 450)
    page.locator(".edit-context [data-tool=layout]").click()
    boxes = page.eval_on_selector_all(f"{gallery} .sp-card", "(all) => all.map((c) => [c.dataset.layout, [...c.querySelectorAll('.layout-pic > i')].map((s) => s.className), c.querySelectorAll('img, section').length])")
    expect(["two-col", ["lt-heading", "", ""], 0] in boxes and ["blank", [], 0] in boxes and all(not b[2] for b in boxes), f"the Layout menu's tiles are the areas as plain boxes, a new slide's heading sketched, not the slide: {boxes}")
    page.locator(f'{gallery} .sp-card[data-layout="statement"]').hover()
    looked = fixture.until(lambda: "statement" in page.evaluate(SLIDE)["cls"], 3)
    expect(looked, "pointing at a tile still shows the slide in it")
    shot(page, "layout-gallery")
    page.locator(f'{gallery} .sp-card[data-layout="two-columns-copy"]').hover()
    page.locator(f'{gallery} .sp-card-more[data-edit="two-columns-copy"]').click()
    shot(page, "layout-menu-more")
    page.locator(".tb-menu button", has_text="Rename…").click()
    page.wait_for_selector("dialog.core-ask[open] input[name=label]")
    page.fill("dialog.core-ask input[name=label]", "Wide left")
    page.keyboard.press("Enter")
    page.wait_for_selector(gallery)
    expect(page.locator(f'{gallery} .sp-card[data-layout="two-columns-copy"] .sp-card-name').inner_text().strip() == "Wide left", "renamed in the Layout menu, which opens again with the new name")
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)

    # The arrow keys across the groups (core/picker.js): ← from Yours' first tile to Built in's last, → back; ↑ into Built
    # in's last row in the same column, ↓ back; at the very first tile the keys stop. Each tile reached is looked at.
    groups = page.eval_on_selector(panel, """(p) => [...p.querySelectorAll('.sp-group:not([hidden]) .sp-cards')].map((g) => ({ title: g.closest('.sp-group').querySelector('h4').textContent,
      cols: getComputedStyle(g).gridTemplateColumns.split(' ').length, tiles: [...g.querySelectorAll('.sp-card-wrap:not([hidden]) > .sp-card')].map((c) => c.dataset.layout) }))""")
    built, lib = groups[-2], groups[-1]
    focused = lambda: page.evaluate("(() => { const a = document.activeElement; return a && a.closest('.sp-group') ? [a.closest('.sp-group').querySelector('h4').textContent, a.dataset.layout] : null; })()")  # noqa: E731
    # (Plain adds no class of its own: its look is this slide's layout gone)
    shows = lambda name: fixture.until(lambda: (name in page.evaluate(SLIDE)["cls"].split()) if name != "plain" else "my-columns" not in page.evaluate(SLIDE)["cls"].split(), 3)  # noqa: E731

    def step(key, want, look=True):
        page.keyboard.press(key)
        page.wait_for_timeout(250)
        got = focused()
        expect(got == want and (not look or shows(want[1])), f"{key} goes to {want}, looked at: {got} {page.evaluate(SLIDE)['cls']!r}")
    page.locator(f"{panel} .sp-group:last-of-type .sp-card").first.focus()
    page.wait_for_timeout(300)
    up = built["tiles"][min((len(built["tiles"]) - 1) // built["cols"] * built["cols"], len(built["tiles"]) - 1)]
    if built["title"] == "Built in" and lib["title"] == "Yours":
        step("ArrowLeft", ["Built in", built["tiles"][-1]])
        step("ArrowRight", ["Yours", lib["tiles"][0]])
        step("ArrowUp", ["Built in", up])
        step("ArrowDown", ["Yours", lib["tiles"][0]])
    else:
        expect(False, f"the Layout panel's groups: {groups}")
    page.wait_for_timeout(800)  # (the last look's redraw settled before the focus moves)
    page.locator(f"{panel} .sp-card").first.focus()
    page.wait_for_timeout(300)
    step("ArrowLeft", ["Built in", built["tiles"][0]])
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    after = page.evaluate(SLIDE)
    expect("my-columns" in after["cls"] and built["tiles"][0] not in after["cls"].split() and not after["looking"] and page.locator(".sp-panel[data-panel=layout]").is_visible()
           and focused() == ["Built in", built["tiles"][0]], f"Esc takes the look back, the panel and the focus kept: {after['cls']!r} {focused()}")
    page.wait_for_timeout(400)
    expect(not page.evaluate(SLIDE)["looking"] and "my-columns" in page.evaluate(SLIDE)["cls"], "the tile, focused again, is not looked at again after Esc")

    # The Themes panel alike: the same tile size; pointing at a theme draws it for a look.
    lsize = page.eval_on_selector(f"{panel} .sp-card", "(c) => [Math.round(c.getBoundingClientRect().width), Math.round(c.getBoundingClientRect().height)]")
    page.locator(".sp-rail [data-panel=themes]").click()
    tpanel = ".sp-panel .sp-picker[data-kind=theme]"
    page.wait_for_selector(f"{tpanel} .sp-card[data-theme]")
    tsize = page.eval_on_selector(f"{tpanel} .sp-card", "(c) => [Math.round(c.getBoundingClientRect().width), Math.round(c.getBoundingClientRect().height)]")
    expect(abs(tsize[0] - lsize[0]) <= 1 and abs(tsize[1] - lsize[1]) <= 1, f"the Themes panel alike: {tsize} vs {lsize}")
    ttitle = page.locator(f'{tpanel} .sp-card[data-theme="generic-dark"]').first.get_attribute("title")
    expect("used by" in ttitle and "presentation" in ttitle, f"how many presentations use a theme, on hover: {ttitle}")
    talk = deck.load("check")["theme"].get("name")
    page.locator(f'{tpanel} .sp-card[data-theme="generic-dark"]').first.hover()
    page.wait_for_function("document.documentElement.dataset.theme === 'generic-dark'", timeout=5000)
    expect(deck.load("check")["theme"].get("name") == talk and page.evaluate("window.SlideDeck.deck.theme.name") == talk, "pointing at a theme draws it, nothing saved")
    shot(page, "theme-peek")
    page.mouse.move(5, 450)
    page.wait_for_function(f"document.documentElement.dataset.theme === '{talk}'", timeout=5000)
    expect(True, "leaving the tiles puts the presentation's theme back")

    # Delete…, from the Layout menu: the one delete warning with the slide that uses it; the slide becomes a plain one,
    # its things where they were.
    PLACES = """() => { const s = document.querySelector('.reveal .slides section.present');
      return { cls: s.className, areas: [...s.querySelectorAll('.slide-body > .el')].map((a) => [a.dataset.inArea, Math.round(a.offsetLeft), Math.round(a.offsetTop), Math.round(a.offsetWidth), Math.round(a.offsetHeight)]) }; }"""
    places = page.evaluate(PLACES)
    page.locator(".edit-context [data-tool=layout]").click()
    page.locator(f'{gallery} .sp-card[data-layout="my-columns"]').click(button="right")
    page.locator(".mb-context .mb-item", has_text="Delete").click()
    page.wait_for_selector("dialog.core-ask.dw[open]")
    said = page.locator("dialog.dw").inner_text()
    expect("Used in 1 slide:" in said and "keeps everything on it where it is" in said and "history keeps a copy" in said, f"the delete warning names the slide: {said!r}")
    shot(page, "layout-delete")
    with page.expect_navigation():
        page.locator("dialog.dw").get_by_role("button", name="Delete everywhere").click()
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_timeout(500)
    page.wait_for_selector(".reveal .slides section.present .slide-body > .el", state="attached")
    page.wait_for_timeout(400)
    now = page.evaluate(PLACES)
    expect(not os.path.exists(mine_file) and now["areas"] == places["areas"], f"deleted; the slide's things stay where they were: {places} -> {now}")
    shot(page, "layout-deleted")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
