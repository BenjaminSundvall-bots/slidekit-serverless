#!/usr/bin/env python3
"""Try the editor's familiar layout: the menu bar (editor/menubar.js) with
every menu, items greyed when they do not apply and coming-soon items stamped SOON (a click says
what and when, nothing else), Alt+letter, F10 and the arrows, Esc one layer at a time, Search the
menus; the preference editor.soon hiding coming-soon items everywhere; the side panel and its rail
(editor/panel.js); the status bar; the Code view apart from the chat (under the slide, Show code,
Layout view); the faint layout while dragging. On a throw-away copy of the library.

usage: menubar-check.py [--shots DIR]
"""
import json
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402,F401
import fixture  # noqa: E402
from fixture import expect  # noqa: E402


MENUS = ["File", "Edit", "View", "Insert", "Format", "Slide", "Arrange", "Tools", "Help"]
OPEN = "(document.querySelector('.mb-menu[data-depth=\"0\"]') || {dataset: {}}).dataset.menu || ''"


def main():
    fixture.options()
    s = fixture.session(viewport=(1440, 900))
    page, base = s.page, s.base
    two_col = "examples/two-col/slide.html"
    page.goto(f"{base}/editor/?talk=check&slide={two_col}")
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_timeout(400)
    state = lambda: page.evaluate("window.SlideEditor.state()")  # noqa: E731

    # The bar: every menu, in order, under the title; the status bar; the rail.
    titles = page.evaluate("[...document.querySelectorAll('.mb-bar .mb-title')].map((t) => t.textContent)")
    expect(titles == MENUS, f"the menu bar holds {titles}")
    items = page.evaluate("SlideMenubar.items()")
    expect([m["name"] for m in items] == MENUS and all(len(m["items"]) >= 3 for m in items), "a menu is empty: " + json.dumps([(m["name"], len(m["items"])) for m in items]))
    expect(page.locator(".ws-status .ws-where").inner_text().startswith("Slide 4 of"), "the status bar does not say the slide's place: " + page.locator(".ws-status .ws-where").inner_text())
    rail = page.evaluate("[...document.querySelectorAll('.sp-rail .sp-rail-b')].map((b) => b.getAttribute('aria-label'))")
    expect(rail[:5] == ["Themes", "Layout", "Background", "Transition", "Format"] and "Chat" in rail and "Code" in rail,
           f"the rail holds {rail} (Code on it since 2026-12-03)")
    cut = page.evaluate("[...document.querySelectorAll('.sp-rail .sp-rail-b > span:not(.soon-tag):not(.cm-count)')].filter((s) => s.scrollWidth > s.clientWidth + 1).map((s) => s.textContent)")
    expect(not cut, f"the rail's words fit, none cut short: {cut}")
    expect(page.locator(".edit-bar [data-tool='chat']").count() == 0, "Chat is on the rail only, not in the top bar")
    s.shot("rail")

    # Greyed versus coming soon: nothing selected, Arrange's order commands and Group are greyed (Rotate too, built 2026-12-03); Tools → Spelling is SOON.
    arrange = next(m for m in items if m["name"] == "Arrange")["items"]
    front = next(i for i in arrange if i["label"] == "Bring to front")
    group = next(i for i in arrange if i["label"] == "Group")
    rotate = next(i for i in arrange if i["label"] == "Rotate")
    spelling = next(i for m in items if m["name"] == "Tools" for i in m["items"] if i["label"] == "Spelling…")
    expect(not front["enabled"] and not front["soon"] and not group["enabled"] and not group["soon"] and not rotate["enabled"] and not rotate["soon"] and spelling["soon"],
           f"with nothing selected Bring to front, Group and Rotate are greyed, Spelling stamped soon: {front}, {group}, {rotate}, {spelling}")
    page.click('.mb-title[data-menu="Arrange"]')
    off = page.locator('.mb-item.off[data-label="Bring to front"]').count()
    page.click('.mb-title[data-menu="Tools"]')
    page.wait_for_timeout(150)
    if not page.locator('.mb-item[data-label="Spelling…"]').count():
        page.click('.mb-title[data-menu="Tools"]')
        page.wait_for_timeout(150)
    soon = page.locator('.mb-item.soon[data-label="Spelling…"] .soon-tag').count()
    expect(off == 1 and soon == 1, f"the menu draws greyed ({off}) and SOON ({soon}) items")
    # Every SOON item says what it will do and never when: no version, no "after 1.0", no "later" (Benjamin,
    # 2026-12-22: the roadmap's numbers move, and a tooltip that names one goes stale).
    import re
    notes = [(i["label"], i["note"]) for m in page.evaluate("SlideMenubar.items()") for i in m["items"] if i["soon"]]
    dated = [label for label, note in notes if re.search(r"\b\d+\.\d+\b|\(later\)|\bversion\b", note)]
    wordless = [label for label, note in notes if len(note) < 20 or not note.endswith(".")]
    # (The count falls as planned commands are built: 0.4 built Import and Animation effects.)
    expect(len(notes) >= 8 and not dated and not wordless, f"SOON items that name a version: {dated}; that do not say what they will do: {wordless} (of {len(notes)})")
    colours = page.evaluate("""() => { const g = getComputedStyle(document.querySelector('.mb-item.soon .soon-tag')); return [g.color, g.borderTopStyle, g.textTransform]; }""")
    expect(colours[1] == "solid" and colours[2] == "uppercase", f"the SOON stamp is not a stamp: {colours}")
    s.shot("menu-arrange")
    before = deck.read_slide(two_col)
    page.click('.mb-item.soon[data-label="Spelling…"]')
    page.wait_for_timeout(200)
    toast = page.evaluate("(document.querySelector('.edit-toast') || {}).textContent || ''")
    expect("coming soon" in toast.lower() and "spelling" in toast.lower(), f"a click on a SOON item says what: {toast!r}")
    expect(deck.read_slide(two_col) == before and state()["selected"] is None, "a SOON item did something")
    page.keyboard.press("Escape")

    # The Format menu follows the selection. The order commands stay greyed for a thing the layout
    # places, such as the heading (the layers rule, TEXT-AND-LAYOUT §3b: the layout is one layer).
    page.locator(".reveal .present h2").first.click()
    page.wait_for_timeout(150)
    arrange = next(m for m in page.evaluate("SlideMenubar.items()") if m["name"] == "Arrange")["items"]
    expect(not next(i for i in arrange if i["label"] == "Bring to front")["enabled"], "a heading the layout places selected, Bring to front is not greyed")

    # Keys: Alt+letter opens, the arrows walk the menus, Esc closes one layer and keeps the selection.
    page.keyboard.press("Alt+e")
    expect(page.evaluate(OPEN) == "Edit", "Alt+E did not open Edit: " + page.evaluate(OPEN))
    page.keyboard.press("ArrowRight")
    expect(page.evaluate(OPEN) == "View", "→ did not go on to View: " + page.evaluate(OPEN))
    page.keyboard.press("Escape")
    expect(page.evaluate(OPEN) == "" and state()["selected"] == "h2", f"Esc closed the menu and kept the heading selected: {page.evaluate(OPEN)!r}, {state()['selected']}")
    page.keyboard.press("F10")
    expect(page.evaluate("document.activeElement.dataset.menu") == "File", "F10 did not put the keys on the menu bar")
    page.keyboard.press("Escape")

    # Search the menus.
    page.keyboard.press("Alt+/")
    page.keyboard.type("bring to front")
    page.wait_for_timeout(150)
    first = page.evaluate("(document.querySelector('.mb-results .mb-hit .mb-label') || {}).textContent || ''")
    expect(first == "Bring to front", f"Search the menus finds {first!r}")
    page.keyboard.press("Escape")
    expect(page.locator(".mb-search").count() == 0 and state()["selected"] == "h2", "Esc in the search closed it and kept the selection")

    # The side panel: Themes as cards, Format options for the selection, × closes.
    page.click('.sp-rail [data-panel="format"]')
    page.wait_for_selector(".sp-panel:not([hidden])")
    expect(page.locator('.sp-panel [data-tool="bold"]').count() == 1,
           f"Format options does not list the heading's tools (selected: {state()['selected']}): " + page.locator(".sp-panel").inner_text()[:200])
    page.click('.sp-rail [data-panel="themes"]')
    expect(page.locator(".sp-panel .sp-card").count() >= 2 and page.locator(".sp-panel .sp-card.on").count() >= 1, "the Themes panel shows no cards, or not the presentation's")
    page.click(".sp-panel .sp-close")
    expect(page.locator(".sp-panel[hidden]").count() == 1, "× did not close the side panel")

    # The rail: History is one of its panels (2026-12-03: the top bar's clock is gone in the editor), every
    # button a toggle, one thing open at a time and lit; a menu or a key opening something else closes it too.
    expect(page.locator('.sp-rail [data-panel="history"]').count() == 1 and page.locator(".edit-bar .ui-history").count() == 0,
           "History is not on the rail, or the top bar still has its clock")
    lit = "[...document.querySelectorAll('.sp-rail .sp-rail-b.on')].map((b) => b.dataset.panel || b.dataset.rail)"
    opened = "(document.documentElement.className.match(/chatting|paneling|commenting|handout-focus/g) || [])"
    walk = []
    for button in ["[data-panel=layout]", "[data-rail=chat]", "[data-rail=comments]", "[data-rail=lecture]", "[data-panel=themes]"]:
        page.click(".sp-rail " + button)
        page.wait_for_timeout(400)
        walk.append([page.evaluate(lit), page.evaluate(opened)])
    expect(walk == [[["layout"], ["paneling"]], [["chat"], ["chatting"]], [["comments"], ["commenting"]], [["lecture"], ["handout-focus"]], [["themes"], ["paneling"]]],
           f"the rail does not open one thing at a time, lit: {walk}")
    page.click(".sp-rail [data-panel=themes]")
    page.wait_for_timeout(300)
    expect(page.evaluate(lit) == [] and page.evaluate(opened) == [], "the rail's Themes pressed again did not close it")
    page.click(".sp-rail [data-rail=chat]")
    page.wait_for_timeout(300)
    page.evaluate("SlideEditor.host.toggleHistory()")  # (File → Version history → This slide's versions; the key would type in the chat)
    page.wait_for_timeout(600)
    expect(page.evaluate(opened) == [] and page.evaluate(lit) == ["history"], f"this slide's versions did not close the chat, or the rail's History is not lit: {page.evaluate(opened)}, {page.evaluate(lit)}")
    page.click('.sp-rail [data-panel="history"]')  # (lit for this slide's versions: pressed, it closes them)
    page.wait_for_timeout(300)
    expect(not page.evaluate("SlideEditor.host.state().history") and page.evaluate(lit) == [], "the rail's History did not close this slide's versions")

    # The rail's History panel: this slide's versions (a click shows one in the slide's place, Restore
    # beside it), then the presentation's, then Show all versions; Esc puts the current slide back and
    # leaves the panel open (a side mode); History pressed again closes it.
    page.click('.sp-rail [data-panel="history"]')
    page.wait_for_function("[...document.querySelectorAll('.sp-panel .hm-in h4')].map((x) => x.textContent).join() === 'This slide,This presentation'")
    expect(page.evaluate(lit) == ["history"] and page.evaluate(opened) == ["paneling"], f"the History panel is not the one open and lit: {page.evaluate(lit)}, {page.evaluate(opened)}")
    rows = page.locator(".sp-panel .hm-row[data-id]:not([data-id=''])")
    expect(rows.count() >= 1 and page.locator(".sp-panel .hm-all").count() == 1, f"the History panel lists no version of this slide: {rows.count()}")
    rows.first.locator(".hm-pick").click()
    page.wait_for_function("!!SlideEditor.host.versions.shown()")
    expect(page.locator(".sp-panel .hm-row.on .hm-restore").is_visible(), "the version shown has no Restore beside it")
    s.shot("history-panel")
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    expect(page.locator(".sp-panel .hm-in").count() == 1 and not page.evaluate("SlideEditor.host.versions.shown()"), "Esc did not put the current slide back, or closed the History panel")
    rows.first.locator(".hm-pick").click()
    page.wait_for_function("!!SlideEditor.host.versions.shown()")
    page.click('.sp-rail [data-panel="history"]')
    page.wait_for_timeout(300)
    expect(page.locator(".sp-panel[hidden]").count() == 1 and not page.evaluate("SlideEditor.host.versions.shown()") and page.evaluate(lit) == [],
           "History pressed again did not close the panel and put the current slide back")
    # Show all versions… gives way to the whole History panel, the rail's History lit for it.
    page.click('.sp-rail [data-panel="history"]')
    page.wait_for_selector(".sp-panel .hm-all")
    page.click(".sp-panel .hm-all")
    page.wait_for_selector("aside.hp")
    page.wait_for_timeout(300)
    expect(page.locator(".sp-panel[hidden]").count() == 1 and page.evaluate(lit) == ["history"], f"Show all versions did not give way to the whole panel, lit: {page.evaluate(lit)}")
    page.click('.sp-rail [data-panel="history"]')
    page.wait_for_timeout(300)
    expect(page.locator("aside.hp").count() == 0 and page.evaluate(lit) == [], "the rail's History did not close the whole History panel")

    # Code: a panel beside the slide (Code on the rail, 2026-12-03), one thing there at a time.
    page.keyboard.press("Escape")
    page.locator(".reveal .present img").first.click(button="right")
    page.click('.mb-menu.mb-context .mb-item[data-label="Show code"]')
    page.wait_for_selector("html.coding:not(.code-below)")
    page.wait_for_timeout(300)
    marks = page.evaluate("SlideCode.marks()")
    # (the picture's line: its wrapper's, <div class="el el-picture"><img …></div>, in the text the code shows)
    line = next(k for k, said in enumerate(page.evaluate("SlideEditor.internal.text()").split("\n"), 1) if "<img" in said)
    expect(state()["selected"] == "img" and marks and marks[0][0] == line, f"Show code opens the code at the picture's line {line}, still selected: {marks}, {state()['selected']}")
    if page.evaluate("!!window.SlideChat"):
        page.evaluate("SlideChat.toggle(true)")
        page.wait_for_timeout(300)
        both = page.evaluate("[document.documentElement.classList.contains('coding'), document.documentElement.classList.contains('chatting')]")
        expect(both == [False, True], f"the chat did not take the code's place beside the slide (code, chat): {both}")
        page.evaluate("SlideChat.toggle(false)")
        page.click('.sp-rail [data-rail="code"]')
        page.wait_for_selector("html.coding")
    page.click(".ws-code-close")
    expect(not page.evaluate("document.documentElement.classList.contains('coding')"), "× did not close the code")

    # View → Layout view: the overlay and the code together; again: both off.
    page.click('.mb-title[data-menu="View"]')
    page.click('.mb-item[data-label="Layout view"]')
    page.wait_for_timeout(400)
    on = page.evaluate("[SlideOverlay.on(), document.documentElement.classList.contains('coding')]")
    expect(on == [True, True], f"Layout view did not turn on the overlay and the code: {on}")
    page.click('.mb-title[data-menu="View"]')
    page.click('.mb-item[data-label="Layout view"]')
    page.wait_for_timeout(300)
    on = page.evaluate("[SlideOverlay.on(), document.documentElement.classList.contains('coding')]")
    expect(on == [False, False], f"Layout view again did not turn both off: {on}")

    # Dragging an Auto thing (it goes into the layout) shows the layout's places faintly; a select does not,
    # Shift held keeps them (it stays Auto, only locked across or down: 2026-12-04), and the drop hides them.
    box = page.locator(".reveal .present img").first.bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    page.mouse.click(x, y)
    page.wait_for_timeout(150)
    expect(page.evaluate("document.querySelector('.ov-layer').hidden"), "a plain select shows the layout")
    page.mouse.down()
    page.mouse.move(x - 40, y + 20, steps=5)
    page.wait_for_timeout(200)
    faint = page.evaluate("[!document.querySelector('.ov-layer').hidden, document.querySelector('.ov-layer').classList.contains('ov-faint'), document.querySelectorAll('.ov-slot').length]")
    page.keyboard.down("Shift")
    page.mouse.move(x - 44, y + 22, steps=2)
    page.wait_for_timeout(200)
    shifted = page.evaluate("document.querySelectorAll('.ov-slot').length")
    page.keyboard.up("Shift")
    page.mouse.move(x - 40, y + 20, steps=2)
    page.mouse.up()
    page.wait_for_timeout(200)
    expect(shifted == faint[2] and faint[0] and faint[1] and faint[2] >= 2, f"dragging an Auto thing does not show the layout's places faintly, or with Shift (still Auto) they go: {faint}, {shifted}")
    expect(page.evaluate("document.querySelector('.ov-layer').hidden"), "the faint layout stays after the release")
    page.keyboard.press("Control+z")

    # The preference hides coming-soon items in the menus, the row of tools and the rail.
    page.evaluate("SlideCore.post('/api/preferences', { set: { 'editor.soon': false } })")
    page.reload()
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_timeout(300)
    soon_items = sum(1 for m in page.evaluate("SlideMenubar.items()") for i in m["items"] if i["soon"])
    expect(soon_items == 0 and page.locator(".sp-rail .soon, .edit-context .soon").count() == 0, f"editor.soon false still shows {soon_items} SOON items")
    page.evaluate("SlideCore.post('/api/preferences', { set: { 'editor.soon': true } })")

    # Zoom (zoom.js): Ctrl and the wheel zoom about the pointer (the slide's point under it stays), one
    # notch a stop of the status bar's box (Benjamin, 2026-12-04), which says it; the browser never zooms
    # the page over the slide, not over the selection's box either; the plain wheel then moves the slide,
    # Fit puts it back.
    page.evaluate("""() => { window.__pageZoom = 0; addEventListener('wheel', (e) => { if (e.ctrlKey && !e.defaultPrevented) window.__pageZoom += 1; }); }""")
    stops = page.evaluate("SlideZoom.PRESETS")
    img = page.locator(".reveal .present img").first.bounding_box()
    px, py = img["x"] + img["width"] * 0.3, img["y"] + img["height"] * 0.3
    page.mouse.move(px, py)
    fit0 = page.evaluate("SlideZoom.state().fit")
    page.keyboard.down("Control")
    page.mouse.wheel(0, -100)
    page.wait_for_timeout(120)
    one = page.evaluate("SlideZoom.state().scale")
    page.mouse.wheel(0, -100)
    page.wait_for_timeout(120)
    page.mouse.wheel(0, -100)
    page.keyboard.up("Control")
    page.wait_for_timeout(300)
    after = page.locator(".reveal .present img").first.bounding_box()
    z = page.evaluate("SlideZoom.state()")
    drift = abs(after["x"] + after["width"] * 0.3 - px) + abs(after["y"] + after["height"] * 0.3 - py)
    first = min(s for s in stops if s > fit0 * 1.01)
    expect(abs(one - first) < 0.001, f"one notch of Ctrl+wheel is one stop of the zoom box: Fit {fit0} -> {one} (the next stop is {first})")
    expect(not z["isFit"] and any(abs(z["scale"] - s) < 0.001 for s in stops) and z["scale"] > z["fit"] * 1.5 and drift < 3,
           f"Ctrl+wheel did not zoom about the pointer through the box's stops: {z}, drift {drift:.1f}")
    said = page.evaluate("document.querySelector('.zm-pick').selectedOptions[0].textContent")
    expect(said == f"{round(z['scale'] * 100)}%", f"the status bar says {said!r} at {z['scale']}")
    # A trackpad's pinch: many small steps with Ctrl, a stop for each 50 px or so of them, still about the pointer.
    before_pinch = z["scale"]
    page.keyboard.down("Control")
    for _ in range(12):
        page.mouse.wheel(0, 5)
    page.keyboard.up("Control")
    page.wait_for_timeout(300)
    pinched = page.evaluate("SlideZoom.state().scale")
    lower = max(s for s in stops + [fit0] if s < before_pinch * 0.99)
    expect(abs(pinched - lower) < 0.001, f"a pinch's small steps add up to one stop down: {before_pinch} -> {pinched} (expected {lower})")
    # Over the selection's box (an image selected): the slide zooms, the page does not.
    page.locator(".reveal .present img").first.click()
    page.wait_for_timeout(200)
    box = page.locator(".edit-box").first.bounding_box()
    if box:
        page.mouse.move(box["x"] + 2, box["y"] + box["height"] / 2)
        page.keyboard.down("Control")
        page.mouse.wheel(0, -100)
        page.keyboard.up("Control")
        page.wait_for_timeout(300)
    expect(box and page.evaluate("SlideZoom.state().scale") > pinched * 1.01, f"Ctrl+wheel over the selection's box zooms the slide: {pinched} -> {page.evaluate('SlideZoom.state()')}")
    expect(page.evaluate("window.__pageZoom") == 0, f"the browser zoomed the page {page.evaluate('window.__pageZoom')} times while over the slide")
    page.keyboard.press("Escape")
    page.mouse.move(px, py)
    page.mouse.wheel(0, 200)
    page.wait_for_timeout(300)
    moved = page.evaluate("SlideZoom.state()")
    expect(moved["top"] < z["top"] - 100 and moved["scale"] == z["scale"], f"the plain wheel did not move the zoomed slide: {z} → {moved}")
    page.click(".zm-fit")
    page.wait_for_timeout(300)
    back = page.evaluate("[SlideZoom.state().isFit, document.querySelector('.reveal').style.clipPath]")
    expect(back == [True, ""], f"Fit did not put the slide back: {back}")
    page.click('.mb-title[data-menu="View"]')
    page.hover('.mb-item[data-label="Zoom"]')
    page.wait_for_timeout(200)
    page.click('.mb-item[data-label="200%"]')
    page.wait_for_timeout(300)
    expect(abs(page.evaluate("SlideZoom.state().scale") - 2) < 0.001, "View → Zoom → 200% did not zoom to 200%")
    page.keyboard.press("Control+Alt+0")
    page.wait_for_timeout(300)
    expect(page.evaluate("SlideZoom.state().isFit"), "Ctrl+Alt+0 did not fit the slide")
    # Ctrl+0 fits too; at Fit already it is left to the browser (the page's own zoom back to 100%).
    page.evaluate("SlideZoom.zoomTo(2)")
    page.wait_for_timeout(200)
    page.evaluate("""() => { window.__zero = []; addEventListener('keydown', (e) => { if (e.key === '0') setTimeout(() => window.__zero.push(e.defaultPrevented), 0); }, true); }""")
    page.keyboard.press("Control+0")
    page.wait_for_timeout(300)
    fitted = page.evaluate("SlideZoom.state().isFit")
    page.keyboard.press("Control+0")
    page.wait_for_timeout(200)
    expect(fitted and page.evaluate("window.__zero") == [True, False], f"Ctrl+0 fits the slide, then is the browser's: {fitted}, {page.evaluate('window.__zero')}")

    # A new slide (Ctrl+M) draws the talk again in place: the bar and the row of tools are never
    # hidden meanwhile (they made the whole top blink), and the menu bar is not built again.
    page.evaluate("""() => { window.__hid = 0; window.__bar = document.querySelector('.mb-bar');
      new MutationObserver((r) => r.forEach((x) => { if (x.target.hidden) window.__hid += 1; }))
        .observe(document.querySelector('.edit-bar'), { attributes: true, attributeFilter: ['hidden'] });
      new MutationObserver((r) => r.forEach((x) => { if (x.target.hidden) window.__hid += 1; }))
        .observe(document.querySelector('.edit-context'), { attributes: true, attributeFilter: ['hidden'] }); }""")
    count = page.evaluate("document.querySelectorAll('.reveal .slides > section').length")
    page.keyboard.press("Control+m")
    page.wait_for_function(f"document.querySelectorAll('.reveal .slides > section').length > {count}", timeout=8000)
    page.wait_for_timeout(500)
    blink = page.evaluate("[window.__hid, document.querySelector('.mb-bar') === window.__bar, SlideEditor.state().on]")
    expect(blink == [0, True, True], f"a new slide hid the bar or built it again (hidden, same bar, editing): {blink}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
