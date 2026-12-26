#!/usr/bin/env python3
"""Customize toolbars… (2026-12-23, app/editor/customize.js): the editor's bars changed in place over one's own
arrangement (core/bar.js SlideArrange, the preferences bars.*). The mode opens three ways (View, a right-click on the
row, Preferences → Fonts and size) and Esc leaves it; its panel finds a tool by name and by what it does, and says when
nothing fits; a tool is added (Add to…), moved (its menu, Shift+→), taken off (Delete, ×), a separator added after one;
dragged in from the panel, along the strip and out of it; Undo (Ctrl+Z and the button) takes back the last change, a
move between the row's two parts as one; Reset this bar and Reset all put the tool's own back and write null; a menu of
the menu bar (its title clicked in the mode) loses an entry and the menu drawn lacks it; the side panel's rail hides a
button taken off and takes no registry tool, and what it lost is put back from "Not on this bar"; a change is in the
preferences file and still there after a reload; with an arrangement of one's own written by an older version, a tool
it does not name shows in its default place and a tool it took off stays off.

usage: uv run --with playwright==1.64.1 python -B tests/customize-check.py [--browser chromium|firefox] [--shots DIR]
"""
import json
import os
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402

SLIDE = '<section id="{id}">\n  <div class="el el-text"><h2>A slide</h2></div>\n</section>\n'
TALK = {"title": "Bars", "theme": {"name": "generic"}, "outline": [{"slide": "bars/one"}]}
CHIPS = "(n) => [...document.querySelectorAll(`.cz-box[data-name='${n}'] .cz-chip`)].map((c) => c.dataset.id)"
START = "[...document.querySelectorAll('.tb-start [data-tool]')].map((e) => e.dataset.tool)"
DEFAULTS = "(n) => SlideToolbar.containers().concat(SlideMenubar.containers()).find((c) => c.name === n).defaults"


def chips(page, name):
    return page.evaluate(CHIPS, name)


def settle(page, name, want, what):
    """Waits until the strip's part `name` holds `want` (a list of ids, or a test on the list in JS), then expects it."""
    test = want if isinstance(want, str) else f"(l) => JSON.stringify(l) === {json.dumps(json.dumps(want, separators=(',', ':')))}"
    try:
        page.wait_for_function(f"(n) => ({test})(({CHIPS})(n))", arg=name, timeout=6000)
    except Exception:  # (the expect below says what it was)
        pass
    got = chips(page, name)
    expect(page.evaluate(f"({test})({json.dumps(got)})"), f"{what}: {got}")
    return got


def own(work, key):
    """One's own value of a preference as the file has it now."""
    path = os.path.join(fixture.config_dir(work), "settings.json")
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f).get(key)
    except (OSError, ValueError):
        return None


def editor(s):
    page = s.new_page(viewport=(1400, 860))
    page.goto(f"{s.base}/editor/?talk=bars")
    page.wait_for_selector(".reveal .present h2")
    page.wait_for_selector(".tb-start [data-tool]")
    page.wait_for_timeout(300)
    return page


def opened(page):
    page.wait_for_selector(".cz-panel .cz-tool", timeout=6000)
    return page.evaluate("SlideCustomize.isOpen()")


def leave(page):
    page.keyboard.press("Escape")
    page.wait_for_function("!SlideCustomize.isOpen()", timeout=4000)


def ways_in(page):
    page.click(".mb-title[data-menu='View']")
    page.locator(".mb-item", has_text="Customize toolbars").click()
    expect(opened(page), "View → Customize toolbars… opens the mode")
    expect(page.evaluate("document.activeElement.classList.contains('cz-search')"), "the search has the keys at once")
    leave(page)
    expect(page.locator(".cz-strip, .cz-panel").count() == 0, "Esc leaves it: no strip, no panel")
    page.click(".edit-context", button="right", position={"x": 700, "y": 20})
    page.wait_for_selector(".sd-menu [data-tool='customize-bars']")
    page.click(".sd-menu [data-tool='customize-bars']")
    expect(opened(page), "a right-click on the row → Customize toolbars… opens it")
    leave(page)
    page.click(".ui-cog")
    page.wait_for_selector(".prefs-pop .prefs-tabs")
    page.locator(".prefs-pop .prefs-tabs button", has_text="Fonts and size").click()
    page.locator(".prefs-pop button", has_text="Customize toolbars").click()
    expect(opened(page) and page.locator(".prefs-pop").count() == 0, "Preferences → Fonts and size → Customize toolbars… opens it, Preferences closed")
    leave(page)


def search(page):
    page.evaluate("SlideCustomize.open()")
    opened(page)
    page.fill(".cz-search", "presenter")
    page.wait_for_function("document.querySelector(\".cz-tool[data-id='present']\") && !document.querySelector(\".cz-tool[data-id='bold']\")", timeout=4000)
    expect(True, "the search finds Present with presenter view by its name, and Bold is gone")
    page.fill(".cz-search", "readers get with each slide")
    page.wait_for_selector(".cz-tool[data-id='slide-notes']", timeout=4000)
    expect(True, "the search finds Slide notes by what its tip says it does")
    page.fill(".cz-search", "zzqx")
    page.wait_for_selector(".cz-none", timeout=4000)
    expect("No tool by that name" in page.inner_text(".cz-none"), "a search that fits nothing says so")
    page.focus(".cz-search")
    page.keyboard.press("Escape")
    expect(page.input_value(".cz-search") == "" and page.evaluate("SlideCustomize.isOpen()"), "Esc in the search clears it first and the mode stays")


def edit_row(s, page):
    start = page.evaluate(DEFAULTS, "row.start")
    flat = [i for sec in start for i in sec + ["-"]][:-1]
    expect(chips(page, "row.start") == flat, f"the strip shows the row's start as the tool has it: {chips(page, 'row.start')}")
    # Add to…
    page.fill(".cz-search", "present with presenter view")
    page.click(".cz-tool[data-id='present']")
    page.click(".sd-menu [data-tool='cz-add-row.start']")
    settle(page, "row.start", "(l) => l[l.length - 1] === 'present'", "Add to the row's start puts Present at its end")
    page.wait_for_function("[...document.querySelectorAll('.tb-start [data-tool]')].some((e) => e.dataset.tool === 'present')", timeout=4000)
    expect(True, "the row itself has it at once")
    expect(page.locator(".cz-tool[data-id='present'] .cz-tool-in").count() == 1, "the panel marks Present as in the row")
    expect(own(s.work, "bars.row.start") is not None and "present" in own(s.work, "bars.row.start")["sections"][-1],
           f"the preferences file has it: {own(s.work, 'bars.row.start')}")
    # Move: the chip's menu, then the keys
    page.click(".cz-box[data-name='row.start'] .cz-chip[data-id='undo']")
    page.click(".sd-menu [data-tool='cz-right']")
    got = settle(page, "row.start", "(l) => l.indexOf('undo') === l.indexOf('redo') + 1", "Move right puts Undo after Redo")
    page.keyboard.press("Shift+ArrowRight")
    settle(page, "row.start", "(l) => l.indexOf('undo') === l.indexOf('painter') + 1", "Shift+→ on it moves it once more, after Copy format")
    expect(page.evaluate("document.activeElement.dataset.id") == "undo", "the moved chip keeps the keys")
    # Take off: Delete, then Ctrl+Z
    page.keyboard.press("Delete")
    settle(page, "row.start", "(l) => !l.includes('undo')", "Delete takes Undo off")
    expect("undo" in own(s.work, "bars.row.start")["hidden"], f"the file says it is taken off: {own(s.work, 'bars.row.start')}")
    page.keyboard.press("Control+z")
    settle(page, "row.start", "(l) => l.includes('undo')", "Ctrl+Z puts it back")
    # × on the slide's row, and a separator after a tool
    slide = chips(page, "row.slide")
    page.hover(".cz-box[data-name='row.slide'] .cz-chip[data-id='hide']")
    page.click(".cz-box[data-name='row.slide'] .cz-chip[data-id='hide'] .cz-x")
    settle(page, "row.slide", "(l) => !l.includes('hide')", "× takes Hide off the slide's row")
    page.wait_for_function("!SlideToolbar.tools().includes('hide')", timeout=4000)
    expect(True, "the row for the slide no longer has it")
    first = slide[0]
    page.click(f".cz-box[data-name='row.slide'] .cz-chip[data-id='{first}']")
    page.click(".sd-menu [data-tool='cz-sep-after']")
    settle(page, "row.slide", f"(l) => l[0] === '{first}' && l[1] === '-'", "Add a separator after it puts a line after the first tool")
    page.locator(".cz-foot button", has_text="Undo").click()
    settle(page, "row.slide", f"(l) => l[1] !== '-'", "the Undo button takes the separator back")
    # Reset this bar: the start and the slide's tools as the tool has them, null in the file
    page.locator(".cz-foot button", has_text="Reset this bar").click()
    settle(page, "row.start", flat, "Reset this bar: the start as the tool has it")
    settle(page, "row.slide", "(l) => l.includes('hide')", "Reset this bar: the slide's tools as the tool has them")
    expect(own(s.work, "bars.row.start") is None and own(s.work, "bars.row.slide") is None,
           f"Reset this bar writes null: {own(s.work, 'bars.row.start')} {own(s.work, 'bars.row.slide')}")
    return flat


def drag(page, flat):
    start, slide = ".cz-box[data-name='row.start']", ".cz-box[data-name='row.slide']"
    first = chips(page, "row.slide")[0]
    page.fill(".cz-search", "present with presenter view")
    page.locator(".cz-tool[data-id='present']").drag_to(page.locator(f"{start} .cz-chip[data-id='redo']"), target_position={"x": 3, "y": 10})
    settle(page, "row.start", "(l) => l.indexOf('present') === l.indexOf('redo') - 1", "a tool dragged from the panel lands where it is dropped, before Redo")
    page.locator(f"{start} .cz-chip[data-id='menu-search']").drag_to(page.locator(f"{start} .cz-chip[data-id='painter']"), target_position={"x": 25, "y": 10})
    settle(page, "row.start", "(l) => l.indexOf('menu-search') === l.indexOf('painter') + 1", "a chip dragged along the strip moves, after Copy format")
    page.locator(f"{start} .cz-chip[data-id='present']").drag_to(page.locator(f"{slide} .cz-chip[data-id='{first}']"), target_position={"x": 3, "y": 10})
    settle(page, "row.slide", "(l) => l[0] === 'present'", "a chip dragged to the row's other part goes there")
    settle(page, "row.start", "(l) => !l.includes('present')", "and leaves the start")
    page.keyboard.press("Control+z")
    settle(page, "row.start", "(l) => l.includes('present')", "one Ctrl+Z takes the move between the two parts back whole")
    settle(page, "row.slide", "(l) => !l.includes('present')", "and out of the slide's tools")
    page.locator(f"{start} .cz-chip[data-id='present']").drag_to(page.locator(".cz-list"))
    settle(page, "row.start", "(l) => !l.includes('present')", "a chip dragged out of the strip onto the panel is taken off")
    page.fill(".cz-search", "")
    page.hover(".cz-tool-sep")
    page.mouse.down()
    box = page.locator(f"{slide} .cz-chip").nth(1).bounding_box()
    page.mouse.move(box["x"] + 4, box["y"] + 10, steps=6)
    page.mouse.move(box["x"] + 3, box["y"] + 10, steps=2)
    expect(page.locator(".cz-drop").count() == 1, "while dragging, a line shows where it will go")
    page.mouse.up()
    settle(page, "row.slide", "(l) => l[1] === '-'", "the Separator dragged from the panel lands there")
    page.locator(".cz-foot button", has_text="Reset all").click()
    settle(page, "row.start", flat, "Reset all: the start as the tool has it")
    settle(page, "row.slide", "(l) => l[1] !== '-'", "Reset all: the slide's tools too")
    expect(page.evaluate("Object.entries(SlideCore.prefs()).filter(([k, v]) => k.startsWith('bars.') && v !== null).length") == 0, "Reset all leaves no bar of one's own")


def menus(s, page):
    page.click(".mb-title[data-menu='View']")
    page.wait_for_selector(".cz-box[data-name='menu.view']", timeout=4000)
    expect(not page.evaluate("SlideMenubar.isOpen()") and "View menu" in page.inner_text(".cz-kind"), "a menu's title clicked in the mode shows that menu in the strip, not the menu")
    page.hover(".cz-box[data-name='menu.view'] .cz-chip[data-id='rehearse']")
    page.click(".cz-box[data-name='menu.view'] .cz-chip[data-id='rehearse'] .cz-x")
    settle(page, "menu.view", "(l) => !l.includes('rehearse')", "Rehearse timings taken off the View menu")
    page.wait_for_selector(".cz-off[data-id='rehearse']", timeout=4000)
    expect(True, "the panel lists it under Not on this bar")
    page.locator(".cz-box[data-name='menu.view'] .cz-chip[data-id='group.zoom']").drag_to(page.locator(".cz-box[data-name='menu.view'] .cz-chip[data-id='present']"), target_position={"x": 3, "y": 10})
    settle(page, "menu.view", "(l) => l[0] === 'group.zoom'", "the Zoom submenu dragged first, whole")
    leave(page)
    page.click(".mb-title[data-menu='View']")
    page.wait_for_selector(".mb-menu .mb-item")
    drawn = page.evaluate("[...document.querySelector('.mb-menu').querySelectorAll('.mb-item')].map((i) => i.dataset.label || i.textContent.trim())")
    expect(drawn and drawn[0].startswith("Zoom") and not any(x.startswith("Rehearse") for x in drawn), f"the View menu drawn: Zoom first, no Rehearse timings: {drawn[:4]}")
    page.keyboard.press("Escape")
    page.evaluate("SlideCustomize.open()")
    opened(page)
    page.click(".mb-title[data-menu='View']")
    page.wait_for_selector(".cz-off[data-id='rehearse']")
    page.click(".cz-off[data-id='rehearse']")
    settle(page, "menu.view", "(l) => l.indexOf('rehearse') === l.indexOf('read') + 1", "Put back puts Rehearse timings where it was, after Read")


def rail(page):
    page.click(".cz-kind")
    page.click(".sd-menu [data-tool='cz-rail']")
    page.wait_for_selector(".cz-box[data-name='rail']")
    expect(page.locator(".cz-tool:not(.cz-off):not(.cz-tool-sep)").count() == 0, "the rail lists no registry tool to add")
    page.hover(".cz-box[data-name='rail'] .cz-chip[data-id='background']")
    page.click(".cz-box[data-name='rail'] .cz-chip[data-id='background'] .cz-x")
    settle(page, "rail", "(l) => !l.includes('background')", "Background taken off the rail")
    page.wait_for_function("getComputedStyle(document.querySelector('.sp-rail [data-panel=background]')).display === 'none'", timeout=4000)
    expect(True, "the rail's Background button is hidden")
    page.click(".cz-off[data-id='background']")
    settle(page, "rail", "(l) => l.includes('background')", "put back from Not on this bar")
    page.wait_for_function("getComputedStyle(document.querySelector('.sp-rail [data-panel=background]')).display !== 'none'", timeout=4000)
    expect(True, "and the rail shows it again")


def menu_bar(page):
    """The menu bar's titles are a bar of their own (core/bar.js, 0.6 step 3): its menus only, moved and taken off."""
    titles = "() => [...document.querySelectorAll('.mb-bar .mb-title')].map((t) => t.dataset.menu)"
    page.click(".cz-kind")
    page.click(".sd-menu [data-tool='cz-menubar']")
    page.wait_for_selector(".cz-box[data-name='menubar']")
    expect(page.locator(".cz-tool:not(.cz-off):not(.cz-tool-sep)").count() == 0, "the menu bar lists no registry tool to add")
    box = ".cz-box[data-name='menubar']"
    page.locator(f"{box} .cz-chip[data-id='help']").drag_to(page.locator(f"{box} .cz-chip[data-id='file']"), target_position={"x": 3, "y": 10})
    settle(page, "menubar", "(l) => l[0] === 'help' && l[1] === 'file'", "Help dragged before File")
    page.hover(f"{box} .cz-chip[data-id='tools']")
    page.click(f"{box} .cz-chip[data-id='tools'] .cz-x")
    settle(page, "menubar", "(l) => !l.includes('tools')", "Tools taken off the menu bar")
    drawn = page.evaluate(titles)
    expect(drawn[:2] == ["Help", "File"] and "Tools" not in drawn, f"the menu bar drawn so: {drawn}")
    page.click(".cz-off[data-id='tools']")
    settle(page, "menubar", "(l) => l.indexOf('tools') === l.indexOf('arrange') + 1", "Tools put back where it was, after Arrange")


def persists(s):
    page = editor(s)
    page.evaluate("SlideCustomize.open()")
    opened(page)
    page.fill(".cz-search", "present with presenter view")
    page.click(".cz-tool[data-id='present']")
    page.click(".sd-menu [data-tool='cz-add-row.start']")
    settle(page, "row.start", "(l) => l.includes('present')", "Present added to the row's start")
    leave(page)
    page.reload()
    page.wait_for_selector(".tb-start [data-tool]")
    expect("present" in page.evaluate(START), f"after a reload the row's start still has Present: {page.evaluate(START)}")
    page.close()


def older(s):
    """An arrangement written by an older version: it names neither Search the menus nor Copy format; Copy format it took off."""
    fixture.prefer(s.work, {"bars.row.start": {"sections": [["undo", "redo"], ["new-slide"]], "hidden": ["painter"]}})
    page = editor(s)
    got = page.evaluate(START)
    expect(got[:1] == ["menu-search"], f"a tool the arrangement does not name shows in its default place, first: {got}")
    expect("painter" not in got and "undo" in got, f"a tool it took off stays off: {got}")
    page.close()


def main():
    fixture.options()
    s = fixture.session(slides={"bars/one": SLIDE}, talks={"bars": TALK}, browser=False)
    page = editor(s)
    ways_in(page)
    search(page)
    flat = edit_row(s, page)
    drag(page, flat)
    menus(s, page)
    rail(page)
    if fixture.ARGS.shots:
        os.makedirs(fixture.ARGS.shots, exist_ok=True)
        page.screenshot(path=os.path.join(fixture.ARGS.shots, "customize-rail.png"))
    menu_bar(page)
    leave(page)
    page.close()
    fixture.prefer(s.work, {})
    persists(s)
    older(s)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
