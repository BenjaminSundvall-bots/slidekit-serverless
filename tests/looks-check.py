#!/usr/bin/env python3
"""Try themes and layouts as layered resources (app/backend/looks.py) and their editors.

A fixture library is made in a temporary git repository (fixture.py), so nothing real changes.
Checked: a library's own theme or layout wins over the tool's by name, everywhere a talk is
drawn; a customised copy of a built-in (same name, based_on <name>@<tool version>) that is not
changed draws exactly as the built-in; a change is one commit and
shows; Reset goes back; ./slide export bundles the customised theme; duplicate, and delete with the
"used by" refusal; the theme editor's contrast warning; dragging a slot on the layout editor's
canvas writes the layout file and moves the element on a slide; a layout of the library's own
can be given to a new slide; the editor's theme picker and layout gallery mark what is the
library's. Run by `./slide check --browser`.

usage: looks-check.py [--shots DIR]
"""
import json
import os
import subprocess
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
import looks  # noqa: E402
from fixture import expect, read  # noqa: E402  (one copy for every check)


def main():
    s = fixture.session()
    page, base, work, scratch = s.page, s.base, s.work, s.scratch
    git = lambda *arguments: fixture.git(work, *arguments)  # noqa: E731
    get = lambda path, raw=False: fixture.get(base + path, raw)  # noqa: E731
    post = s.post

    def theme_json(name):
        with open(os.path.join(work, "themes", name, "theme.json"), encoding="utf-8") as f:
            return json.load(f)

    def pictures(talk, ns):
        out = []
        for n in ns:
            page.goto(f"{base}/presentations/{talk}/?thumb={n}")
            page.wait_for_selector("html.deck-ready")
            page.evaluate("document.fonts.ready")
            out.append(page.screenshot())
        return out

    def accent(talk="check"):
        page.goto(f"{base}/presentations/{talk}/")
        page.wait_for_selector("html.deck-ready")
        return page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()")

    # --- the tool's own, then the library's
    listed = get("/api/looks")
    names = {t["name"]: t for t in listed["themes"]}
    expect({"liu", "generic"} <= set(names) and all(t["source"] == "built-in" for t in listed["themes"]) and len(listed["layouts"]) == len(deck.LAYOUTS),
           f"the built-in themes and layouts are there: {sorted(names)}, {len(listed['layouts'])} layouts")
    expect(not os.path.exists(os.path.join(work, "themes")) and not os.path.exists(os.path.join(work, "layouts")), "nothing is copied into a library by itself")
    expect("#00c5ec" in get("/theme/looks/theme/liu.css", raw=True) and accent() == "#00c5ec", "a talk in LiU gets the tool's LiU")
    before = pictures("check", (1, 2, 4, 6, 16))
    # A copy of a built-in by its own name (looks.fork: what setting a built-in theme's footer does)
    forked = theme_json("liu") if looks.fork("theme", "liu") else {}
    expect(forked.get("based_on") == f"liu@{looks.tool_version()}", f"a customised copy is based_on liu@version: {forked.get('based_on')}")
    expect(next(t for t in get("/api/looks")["themes"] if t["name"] == "liu")["source"] == "customised", "the copy is marked customised")
    expect(pictures("check", (1, 2, 4, 6, 16)) == before, "a customised copy that is not changed draws exactly as the built-in")
    code, answer = post("/api/look/save", {"kind": "theme", "name": "liu", "data": {**forked, "palette": {**forked["palette"], "accent": "#ff3300"}}})
    expect(code == 200 and theme_json("liu")["palette"]["accent"] == "#ff3300" and accent() == "#ff3300", f"the library's copy wins by name: {answer}")
    expect(git("log", "-1", "--format=%s").strip() == "auto theme/liu: edit", "a save is one commit")
    # --- ./slide export bundles the theme as it resolves
    exported = os.path.join(scratch, "check.html")
    done_export = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", "check", "--out", exported], cwd=scratch,
                                 capture_output=True, text=True, env={**os.environ, "SLIDE_DECK_HOME": work})
    html = open(exported, encoding="utf-8").read() if os.path.isfile(exported) else ""
    expect(done_export.returncode == 0 and "#ff3300" in html and "data:image/svg+xml;base64" in html and 'url("/theme/looks' not in html,
           f"./slide export bundles the customised theme with its logo inside: {done_export.stderr[-300:]}")
    # --- Reset
    code, answer = post("/api/look/reset", {"kind": "theme", "name": "liu"})
    expect(code == 200 and not os.path.exists(os.path.join(work, "themes", "liu")) and accent() == "#00c5ec", f"Reset goes back to the tool's own: {answer}")
    # --- Duplicate, use, and delete with the refusal
    code, answer = post("/api/look/duplicate", {"kind": "theme", "name": "generic", "to": "plainer"})
    expect(code == 200 and theme_json("plainer")["based_on"].startswith("generic@") and "plainer" in [t["name"] for t in get("/api/looks")["themes"]],
           f"Duplicate makes a library theme: {answer}")
    post("/api/settings", {"deck": "fights", "set": {"theme": {"name": "plainer"}}})
    code, answer = post("/api/look/delete", {"kind": "theme", "name": "plainer"})
    expect(code == 409 and answer.get("used") == ["fights"], f"deleting a theme in use is refused, naming who uses it: {code} {answer}")
    code, answer = post("/api/look/delete", {"kind": "theme", "name": "plainer", "force": True})
    expect(code == 200 and not os.path.exists(os.path.join(work, "themes", "plainer")) and accent("fights") == "#b45309",
           "deleted when meant; the talk falls back to the generic theme")
    # --- light and dark are themes of their own
    def drawn(talk):
        page.goto(f"{base}/presentations/{talk}/")
        page.wait_for_selector("html.deck-ready")
        return page.evaluate("[getComputedStyle(document.documentElement).getPropertyValue('--background').trim(), document.documentElement.classList.contains('dark')]")
    names = {t["name"]: t for t in get("/api/looks")["themes"]}
    expect(names.get("generic", {}).get("label") == "Generic light" and names.get("generic-dark", {}).get("label") == "Generic dark"
           and names["generic-dark"].get("extends") == "generic" and names["generic-dark"].get("scheme") == "dark" and names["generic"].get("scheme") == "light"
           and "liu-dark" not in names, f"Generic light and Generic dark are two themes, the dark one extending the light: {sorted(names)}")
    expect(names["generic-dark"]["palette"].get("background") == "#1d1c1a" and names["generic"]["palette"].get("background") == "#fdfcfa"
           and names["liu"]["fonts"].get("heading", "").startswith("Calibri"), "the list gives each theme's colours and fonts, for its swatch card")
    post("/api/settings", {"deck": "fights", "set": {"theme": {"name": "generic-dark"}}})
    dark_css = get("/theme/looks/theme/generic-dark.css", raw=True)
    expect(drawn("fights") == ["#1d1c1a", True] and "/* theme generic: theme.css */" in dark_css and "--theme-scheme: dark" in dark_css,
           "Generic dark draws dark, with Generic's own CSS under its palette")
    # --- Duplicate as dark: a theme of the library's own extending the light one, with a palette made from it
    code, answer = post("/api/look/duplicate-dark", {"kind": "theme", "name": "liu"})
    made = theme_json("liu-dark") if code == 200 else {}
    p = made.get("palette", {})
    expect(code == 200 and made.get("extends") == "liu" and made.get("scheme") == "dark" and set(made) <= {"name", "label", "extends", "scheme", "palette", "code"}
           and made.get("label") == "LiU dark" and looks.contrast(p.get("text", "#000000"), p.get("background", "#000000")) >= 7
           and looks.contrast(p.get("accent", "#000000"), p.get("background", "#000000")) >= 4.5, f"Duplicate as dark makes liu-dark, its palette readable: {answer} {made}")
    liu_dark = get("/theme/looks/theme/liu-dark.css", raw=True)
    # (A small logo is inside the CSS, on the served pages as in an export: the dark one's is LiU's own.)
    logo_of = lambda css: (__import__("re").search(r"--logo-dark: (url\([^)]*\))", css) or [None, None])[1]  # noqa: E731
    expect(logo_of(liu_dark) and logo_of(liu_dark) == logo_of(get("/theme/looks/theme/liu.css", raw=True))
           and "/* theme liu: theme.css */" in liu_dark and "Calibri" in liu_dark,
           "the dark one takes the light one's logos, fonts and CSS")
    shown = get("/api/look?kind=theme&name=liu-dark")["data"]
    code, answer = post("/api/look/save", {"kind": "theme", "name": "liu-dark", "data": {**shown, "palette": {**shown["palette"], "accent": "#33ddff"}}})
    saved = theme_json("liu-dark")
    expect(code == 200 and shown.get("type", {}).get("base") == "29px" and set(saved) <= {"name", "label", "extends", "scheme", "palette", "code"}
           and saved["palette"]["accent"] == "#33ddff", f"the editor shows it as it draws, and a save writes only what differs: {sorted(saved)}")
    code, answer = post("/api/look/delete", {"kind": "theme", "name": "liu-dark"})
    expect(code == 200 and not os.path.exists(os.path.join(work, "themes", "liu-dark")), f"a dark theme of the library's own is deleted like any: {answer}")

    # --- the Themes tab: a gallery that opens the editor's Theme mode (0.2 polish, all editing in the editor)
    page.set_viewport_size({"width": 1400, "height": 1000})
    page.goto(f"{base}/#themes")
    page.wait_for_selector(".looks .sp-card[data-theme='liu']")
    cards = page.eval_on_selector_all(".looks .sp-card", "(all) => all.map((r) => [r.dataset.theme, getComputedStyle(r.querySelector('.theme-swatch')).backgroundColor])")
    expect(len(cards) == len(get("/api/looks")["themes"]) and ["generic-dark", "rgb(20, 22, 27)"] in cards and ["liu", "rgb(255, 255, 255)"] in cards,
           f"the Themes tab shows each theme as a swatch card in its own colours: {cards}")
    listed = page.inner_text(".look-gallery")
    expect("start with it" in page.get_attribute(".looks .sp-card[data-theme='generic']", "title") and "@" not in listed and "./slide" not in listed,
           f"the gallery is in plain words: the default theme says new presentations start with it, no versions or commands: {listed[:300]!r}")
    page.click(".looks .sp-card[data-theme='generic']")  # (selects it: library-tabs-check)
    page.keyboard.press("ArrowRight")
    expect(page.evaluate("document.activeElement.dataset.theme") == "generic-dark", "→ moves the selection to the next theme")
    s.shot("themes-gallery")
    page.click(".looks .sp-card[data-theme='liu']")
    with page.expect_navigation():
        page.click(".looks .sp-card[data-theme='liu']")
    # A built-in theme is not changed directly (2026-12-03): the editor asks, and Make a copy to edit opens the Themes panel on LiU (copy).
    page.wait_for_selector("dialog.core-ask[open]", timeout=15000)
    expect("talk=" in page.url and "look=" not in page.url and "built in" in page.inner_text("dialog.core-ask"),
           f"a second click opens the editor on a presentation in that theme, which offers a copy of the built-in to edit: {page.url}")
    page.locator("dialog.core-ask").get_by_role("button", name="Make a copy to edit").click()
    page.wait_for_function("window.SlideThemePanel && window.SlideThemePanel.editing() === 'liu-copy'", timeout=10000)
    page.wait_for_selector(".sp-panel .tp-head")
    # LiU's own cyan is a brand colour that white titles stand on at 2.1:1: the panel says so, and does not stop it.
    expect(page.locator(".tp-contrast .bad", has_text="White titles on the accent colour").count() == 1, "the theme panel warns about LiU's white titles on its cyan")
    actions = page.locator(".tp-library button").all_inner_texts()
    expect(any(a.startswith("Duplicate") for a in actions) and any(a.startswith("Make a dark one") for a in actions) and any(a.startswith("Delete theme") for a in actions)
           and "Use in this presentation" in actions, f"the copy, the library's own, has Duplicate…, Make a dark one…, Delete theme… and Use in this presentation: {actions}")
    page.evaluate("SlideThemePanel.stop()")
    # Generic as the library's changed copy (customised) is edited directly; shown on the slides while edited.
    looks.fork("theme", "generic")
    page.evaluate("SlideLooksMode.enter('theme', 'generic')")
    page.wait_for_function("window.SlideThemePanel.editing() === 'generic'", timeout=10000)
    page.wait_for_selector(".sp-panel .tp-head")
    fill = "getComputedStyle(document.querySelector('.reveal .slide-background.present')).backgroundColor"
    expect(page.evaluate(fill) != "rgb(0, 197, 236)", f"the title slide's fill follows the theme being edited, not LiU's cyan: {page.evaluate(fill)}")
    expect(page.locator(".tp-contrast .bad").count() == 0, "the generic theme's colours pass AA")
    expect(page.locator(".tp-library button", has_text="Use in this presentation").count() == 1 and page.evaluate("[...document.querySelectorAll('link[rel=stylesheet]')].some((l) => /theme\\/generic\\.css/.test(l.href))"),
           "a theme the presentation does not use is drawn on its slides while edited, with Use in this presentation")
    # Plain first (library audit item 8): swatches; the colour codes, code colours and CSS fold under Advanced.
    expect(page.locator(".tp-pick[data-role='accent']").is_visible() and not page.locator(".tp-hex[data-role='text']").is_visible()
           and not page.locator(".tp-css").is_visible(), "the theme panel opens on colour swatches, the codes and CSS under Advanced")
    s.shot("theme-panel-plain")
    page.click(".sp-panel .tp-advanced summary")
    page.fill(".tp-hex[data-role='text']", "#bbbbbb")
    page.wait_for_selector(".tp-contrast .bad", timeout=3000)
    expect("Text hard to read" in page.locator(".tp-contrast .bad").first.inner_text(), "a text colour too light for its background is warned about")
    page.fill(".tp-hex[data-role='text']", "#000000")
    # Make a dark one: a name asked in the page, the panel goes on with the copy.
    browser_asked = []
    page.on("dialog", lambda d: (browser_asked.append(d.message), d.dismiss()))
    page.locator(".tp-library button", has_text="Make a dark one").click()
    page.wait_for_selector("dialog.core-ask[open] input[name=label]")
    expect(page.input_value("dialog.core-ask input[name=label]") == "Generic dark", "Make a dark one offers a name in words")
    page.fill("dialog.core-ask input[name=label]", "Night")
    page.keyboard.press("Enter")
    page.wait_for_function("window.SlideThemePanel.editing() === 'night'", timeout=10000)
    page.wait_for_timeout(500)
    night = theme_json("night") if os.path.isfile(os.path.join(work, "themes", "night", "theme.json")) else {}
    expect(night.get("extends") == "generic" and night.get("scheme") == "dark" and night.get("label") == "Night"
           and page.locator(".tp-library button", has_text="Delete theme").count() == 1 and not browser_asked
           and page.evaluate("document.documentElement.classList.contains('dark')"),
           f"Make a dark one makes the theme from the name typed and edits it, drawn dark: {night} {browser_asked}")
    page.locator(".tp-library button", has_text="Delete theme").click()
    # The one delete warning (core/delete.js): the theme's card; no presentation uses it, so its button is "Delete".
    page.wait_for_selector("dialog.core-ask.dw[open]")
    said = page.locator("dialog.dw").inner_text()
    expect(page.locator("dialog.dw .dw-thing .theme-swatch").count() == 1 and "No presentation uses it" in said and "Night" in said
           and page.locator("dialog.dw button.danger").inner_text() == "Delete", f"the warning for a theme nothing uses: {said!r}")
    page.locator("dialog.dw").get_by_role("button", name="Delete", exact=True).click()
    page.wait_for_function("window.SlideThemePanel.editing() === null", timeout=10000)
    page.wait_for_timeout(800)
    expect(not os.path.exists(os.path.join(work, "themes", "night")) and deck.load("check")["theme"].get("name") == "liu"
           and page.evaluate("[...document.querySelectorAll('link[rel=stylesheet]')].some((l) => /theme\\/liu\\.css/.test(l.href))"),
           "Delete… in the mode takes the library's own theme away and puts the presentation's own look back")
    expect(page.evaluate(fill) == "rgb(0, 197, 236)", f"back on the slide, its fill is the presentation's theme's again: {page.evaluate(fill)}")

    # --- the Layouts tab: a gallery; opening goes to the editor's layout editor
    # (dragging, splitting, saving and applying there: layout-editor-check)
    page.goto(f"{base}/#layouts")
    page.wait_for_selector(".looks .sp-card[data-layout='two-col']")
    pic = page.eval_on_selector(".looks .sp-card[data-layout='two-col'] .layout-pic", "(p) => [...p.children].map((i) => i.className)")
    expect(pic == ["lt-heading", "", ""] and page.locator(".look-gallery .layout-pic").count() == len(get("/api/looks")["layouts"]),
           f"each layout in the gallery has a picture of its places: {pic}")
    page.click(".looks .sp-card[data-layout='two-col']")
    with page.expect_navigation():
        page.keyboard.press("Enter")
    page.wait_for_function("window.SlideLayoutPanel && window.SlideLayoutPanel.editing()", timeout=15000)
    page.wait_for_selector(".lp-box[data-area='2']", timeout=5000)
    shown = page.evaluate("[...document.querySelector('.reveal .slides section.present').classList]")
    expect("/editor/" in page.url and "two-col" in shown, f"Enter opens the layout in the layout editor, on a slide of that layout: {page.url} {shown}")
    expect(page.locator(".lp-advanced").count() == 1 and page.locator(".lp-mirror").count() == 1 and page.locator(".lp-box").count() == 3,
           "the layout editor has the areas, Mirror and Advanced")
    s.shot("layout-panel-test")
    expect(not os.path.isfile(os.path.join(work, "layouts", "two-col.json")), "opening a layout in the editor writes nothing")

    # --- a layout of the library's own, for a new slide
    code, answer = post("/api/look/save", {"kind": "layout", "name": "big-number", "data": {"label": "A big number", "positioned": True,
                        "slots": [{"default": "heading", "x": 80, "y": 160, "w": 1120, "h": 300}, {"x": 80, "y": 480, "w": 1120, "h": 160}]}})
    made = deck.new_slide("examples/big", "42", "big-number") if code == 200 else ""
    expect(code == 200 and made and 'class="big-number"' in deck.read_slide(made), f"a slide can take a layout of the library's own: {answer}")
    css = get("/theme/looks/layouts.css", raw=True)
    # (Only for slides without their areas in the file: a slide with data-layout carries its own boxes.)
    expect(".reveal section.big-number.big-number:not([data-layout]) .slide-body > :nth-child(1 of .el-text:has(> :is(h1, h2, h3):first-child):not(" in css
           and "{ position: absolute; left: calc(80px * var(--slide-x, 1)); top: 160px;" in css,
           "a positioned layout's CSS is made from its slots (its left and width times the slide's width / 1280)")

    # --- one of the library's own renamed and deleted on the Layouts tab: ⋯ on its tile, and a right-click; a built-in one has neither
    page.goto(f"{base}/#layouts")
    tile = ".looks .sp-card[data-layout='big-number']"
    page.wait_for_selector(tile)
    big = os.path.join(work, "layouts", "big-number.json")
    expect(page.locator('.looks .sp-card-more[data-edit="big-number"]').count() == 1 and page.locator('.looks .sp-card-more[data-edit="statement"]').count() == 0, "⋯ is on the library's own layout only")

    def choose(name, by):
        page.locator(tile).hover()
        page.locator('.looks .sp-card-more[data-edit="big-number"]').click() if by == "more" else page.locator(tile).click(button="right")
        page.get_by_role("menuitem", name=name).or_(page.locator("button:visible", has_text=name)).first.click()
        page.wait_for_selector("dialog.core-ask[open]")
    slide_was = deck.read_slide(made)
    choose("Rename…", "more")
    page.fill("dialog.core-ask input[name=label]", "Huge number")
    page.keyboard.press("Enter")
    page.wait_for_function("(t) => { const c = document.querySelector(t); return c && c.querySelector('.sp-card-name').textContent.trim() === 'Huge number'; }", arg=tile, timeout=8000)
    data = json.loads(read(big))
    expect(data["label"] == "Huge number" and data["name"] == "big-number" and deck.read_slide(made) == slide_was, f"Rename… changes the name people see, not the file's nor the slide: {data['label']!r} {data['name']!r}")
    choose("Delete…", "right")
    said = page.locator("dialog.dw").inner_text()
    page.keyboard.press("Escape")
    page.wait_for_selector("dialog.dw", state="detached")
    expect(os.path.isfile(big) and "Used in 1 slide:" in said, f"the warning names the slide, and Esc deletes nothing: {said!r}")
    choose("Delete…", "right")
    page.locator("dialog.dw button.danger").click()
    page.wait_for_selector(tile, state="detached", timeout=8000)
    expect(not os.path.isfile(big) and deck.read_slide(made) == slide_was, "Delete… takes the layout and its tile away; the slide's file, with its own copy of the areas, stays as it was")
    code, answer = post("/api/look/save", {"kind": "layout", "name": "big-number", "data": data})  # (back, for the gallery below)

    # --- the editor: the theme picker and the layout gallery mark the library's
    looks.fork("layout", "two-col")  # (generic is the library's changed copy since the theme panel above)
    page.goto(f"{base}/editor/?talk=check")
    # (The themes are the side panel's Themes since the familiar layout: swatch cards, marked.)
    page.wait_for_selector(".sp-rail [data-panel='themes']")
    page.click(".sp-rail [data-panel='themes']")
    page.wait_for_selector(".sp-panel .sp-card")
    items = page.eval_on_selector_all(".sp-panel .sp-card:not(.sp-current)", "(all) => all.map((b) => [b.dataset.item, b.querySelector('.sp-card-name') ? b.querySelector('.sp-card-name').textContent : '', "
                                      "b.title || '', "
                                      "b.querySelector('.theme-swatch') ? getComputedStyle(b.querySelector('.theme-swatch')).backgroundColor : '', b.getAttribute('aria-checked')])")
    themed = [i for i in items if i[0].startswith("theme-")]
    expect(len(themed) == len(get("/api/looks")["themes"]) and all(i[3] for i in themed)
           and ["theme-generic", "Generic light"] == next(i[:2] for i in themed if i[0] == "theme-generic") and "changed in your library" in next(i[2] for i in themed if i[0] == "theme-generic")
           and next(i for i in themed if i[0] == "theme-generic-dark")[3] == "rgb(20, 22, 27)" and "comes with the tool" in next(i[2] for i in themed if i[0] == "theme-liu"),
           f"the Themes panel shows a swatch card per theme in its colours, named, where it comes from on hover: {items}")
    expect([i[0] for i in themed if i[4] == "true"] == ["theme-liu"]
           and not any(i[0].startswith("mode-") for i in items), "the talk's theme is marked; there are no Light/Dark entries")
    s.shot("theme-picker")
    page.click(".sp-panel .sp-close")
    page.click(".edit-context [data-tool='layout']") if page.locator(".edit-context [data-tool='layout']").count() else None
    page.wait_for_selector(".edit-gallery .sp-card", timeout=5000)
    # (marked as the Layout panel marks them: the library's own and the built-ins it changed under Your library, each said on hover)
    marks = page.eval_on_selector_all(".edit-gallery .sp-card", "(all) => all.map((t) => [t.dataset.layout, t.closest('.sp-group').querySelector('h4').textContent, t.title])")
    group = {m[0]: m[1] for m in marks}
    expect(group.get("two-col") == "Yours" and "changed in your library" in next(m[2] for m in marks if m[0] == "two-col")
           and group.get("big-number") == "Yours" and "your library's own" in next(m[2] for m in marks if m[0] == "big-number")
           and group.get("plain") == "Built in" and len(marks) == len(deck.LAYOUTS) + 1, f"the layout gallery lists built-in and library layouts, marked: {marks}")
    # Picking a card in the Theme menu sets the talk's theme (one commit) and draws it.
    page.keyboard.press("Escape")
    page.wait_for_selector(".edit-gallery", state="hidden", timeout=3000)
    page.click(".sp-rail [data-panel='themes']")
    page.click(".sp-panel .sp-card[data-item='theme-generic-dark']:not(.sp-current)")
    page.wait_for_function("document.documentElement.dataset.theme === 'generic-dark'", timeout=10000)  # (in place: retheme-check)
    expect(deck.load("check")["theme"].get("name") == "generic-dark", "a card picked in the Themes panel sets the talk's theme")

    # --- the tutorial that comes with the tool: nothing can be customised there
    deck.HOME = deck.ROOT
    try:
        looks.fork("theme", "liu")
        refused = False
    except deck.DeckError:
        refused = True
    expect(refused, "the tool's own tutorial cannot be customised")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
