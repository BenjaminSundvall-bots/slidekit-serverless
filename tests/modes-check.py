#!/usr/bin/env python3
"""The editor's theme and layout editors (editor/theme-panel.js, editor/layout-panel.js): both are side
panels of the same editor, as Google Slides' and PowerPoint's design panes; the old Theme mode with its
own bar is gone. A built-in theme is not changed directly (Benjamin, 2026-12-03): View → Edit the theme
on a presentation in one asks, and Make a copy to edit puts "LiU (copy)" in the library and opens the
Themes panel on it, the menus and rail staying; a change is drawn on the slides at once (a draft) and
saved by itself; Esc leaves a field first; Ctrl+Z takes the saved change back. A built-in theme's pen
offers Make a copy to edit in a menu, the library's own copy's pen edits it at once. The rail's Layout
opens the Layout panel with the layout's areas over the slide; a built-in layout's pen in Other layouts
offers a copy too, shown on the test slide. On a throw-away copy of the library.

usage: modes-check.py [--shots DIR]
"""
import os
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect, shot  # noqa: E402


STATE = """() => {
  const vis = (sel) => { const e = document.querySelector(sel); return !!e && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden'; };
  const head = document.querySelector('.sp-panel .tp-head b');
  return { editing: window.SlideThemePanel.editing(), name: head ? head.textContent : '', title: (document.querySelector('.sp-panel .sp-head h3') || {}).textContent || '',
    menus: vis('.mb-bar'), rail: vis('.sp-rail'), panel: vis('.sp-panel'), here: window.SlideDeck.here(),
    draft: [...document.querySelectorAll('link[rel=stylesheet]')].some((l) => /draft=/.test(l.href)),
    state: (document.querySelector('.sp-panel .tp-state') || {}).textContent || '' };
}"""


def look(page, base, kind, name):
    return page.evaluate(f"fetch('{base}/api/look?kind={kind}&name={name}').then((r) => r.json())")


def main():
    fixture.options()
    session = fixture.session(viewport=(1400, 860), timeout=8000)
    work, base, page = session.work, session.base, session.page
    page.goto(f"{base}/editor/?talk=fights")
    page.wait_for_selector("html.deck-ready.editing")
    page.evaluate("window.SlideDeck.go(1)")
    page.wait_for_timeout(400)
    here = page.evaluate("window.SlideDeck.here()")

    # View → Edit the theme on a built-in theme: the page's question offers a copy.
    page.locator(".mb-title", has_text="View").click()
    page.locator(".mb-item", has_text="Edit the theme").click()
    page.wait_for_selector("dialog.core-ask")
    expect("built in" in page.locator("dialog.core-ask").inner_text(), "the question says LiU is built in")
    page.locator("dialog.core-ask").get_by_role("button", name="Make a copy to edit").click()
    page.wait_for_selector(".sp-panel .tp-head", timeout=10000)
    page.wait_for_timeout(400)
    s = page.evaluate(STATE)
    expect(s["editing"] == "liu-copy" and s["name"] == "LiU (copy)" and s["title"] == "Edit theme", f"the Themes panel edits the copy, LiU (copy): {s}")
    expect(os.path.isfile(os.path.join(work, "themes", "liu-copy", "theme.json")), "the copy is in the library's themes/")
    expect(not os.path.exists(os.path.join(work, "themes", "liu")), "the built-in LiU is not copied over or changed")
    expect(s["menus"] and s["rail"] and s["panel"] and s["here"] == here, f"the menus, rail and slide stay: {s}")
    accent0 = look(page, base, "theme", "liu-copy")["data"]["palette"]["accent"]

    # A change is drawn at once (a draft) and saved by itself.
    page.click(".sp-panel .tp-advanced summary")
    hexed = page.locator(".sp-panel .tp-hex[data-role=accent]")
    hexed.fill("#ff0000")
    page.wait_for_function("[...document.querySelectorAll('link[rel=stylesheet]')].some((l) => /draft=/.test(l.href))", timeout=5000)
    page.wait_for_function("(document.querySelector('.sp-panel .tp-state') || {}).textContent === 'Saved'", timeout=8000)
    expect(look(page, base, "theme", "liu-copy")["data"]["palette"]["accent"] == "#ff0000", "the change was saved to the copy")
    shot(page, "theme-panel")
    # Esc leaves the field and keeps the panel; Ctrl+Z then takes the saved change back.
    page.keyboard.press("Escape")
    expect(page.evaluate("window.SlideThemePanel.editing()") == "liu-copy" and hexed.input_value() == "#ff0000", "Esc only leaves the field")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(1500)
    expect(look(page, base, "theme", "liu-copy")["data"]["palette"]["accent"] == accent0, "Ctrl+Z takes the saved change to the theme back")

    # Back to the cards (RELAY for Benjamin): compact, a search at the top, two icons in a card's corner
    # (✎ and copy) on hover or keyboard focus; a built-in theme has only the copy icon.
    page.locator(".sp-panel .tp-others").click()
    page.wait_for_selector('.sp-panel .sp-card-copy[data-edit="generic"]')
    expect(page.locator('.sp-panel .sp-card-edit[data-edit="generic"]').count() == 0 and page.locator('.sp-panel .sp-card-edit[data-edit="liu-copy"]').count() >= 1,
           "a built-in theme has no pen, only the copy icon; the library's own has both")
    expect(page.locator(".sp-panel .sp-card-note").count() == 0 and "built in" in page.locator('.sp-panel .sp-card[data-theme="generic"]').first.get_attribute("title"),
           "no origin under the cards; it is said on hover")
    rows = page.locator(".sp-panel .sp-row").all_inner_texts()
    expect(not any("Edit this theme" in r for r in rows) and any("Open themes library" in r for r in rows), f"no Edit this theme button; Open themes library: {rows}")
    tools = '.sp-panel .sp-card-wrap:has(.sp-card[data-theme="generic"]:not(.sp-current)) .sp-card-tools'
    page.mouse.move(5, 5)
    expect(page.eval_on_selector(tools, "(t) => getComputedStyle(t).opacity") == "0", "the icons are hidden until wanted")
    page.locator('.sp-panel .sp-card[data-theme="generic"]:not(.sp-current)').focus()
    page.wait_for_timeout(200)
    expect(page.eval_on_selector(tools, "(t) => getComputedStyle(t).opacity") == "1", "the icons show when the keyboard is on the card")
    page.locator(".sp-panel .sp-search").fill("dark")
    page.wait_for_timeout(100)
    visible = page.eval_on_selector_all(".sp-panel .sp-card-wrap:not([hidden]) .sp-card:not(.sp-current)", "(all) => all.map((c) => c.dataset.theme)")
    expect(visible == ["generic-dark"], f"the search keeps the themes whose name has the words: {visible}")
    shot(page, "themes-search")
    page.locator(".sp-panel .sp-search").press("Escape")
    expect(page.locator(".sp-panel .sp-search").input_value() == "" and page.locator(".sp-panel .sp-card-wrap[hidden]").count() == 0, "Esc empties the search")
    page.locator('.sp-panel .sp-card-copy[data-edit="generic"]').click()
    page.wait_for_function("window.SlideThemePanel.editing() === 'generic-light-copy'", timeout=10000)
    expect(os.path.isfile(os.path.join(work, "themes", "generic-light-copy", "theme.json")) and page.locator(".sp-panel .tp-head b").inner_text() == "Generic light (copy)",
           "a built-in's copy icon makes Generic light (copy) and edits it")
    page.locator(".sp-panel .tp-others").click()
    page.wait_for_selector('.sp-panel .sp-card-edit[data-edit="liu-copy"]')
    page.locator('.sp-panel .sp-card-edit[data-edit="liu-copy"]').first.click()
    page.wait_for_selector(".sp-panel .tp-head")
    expect(page.evaluate("window.SlideThemePanel.editing()") == "liu-copy", "the library's own theme's pen edits it directly")

    # The rail's Layout: the Layout panel; Edit layout…: its areas drawn over the slide itself.
    page.locator(".sp-rail [data-panel=layout]").click()
    page.locator(".sp-panel[data-panel=layout] .lp-edit").click()
    page.wait_for_selector(".sp-panel[data-panel=layout] .lp-head")
    page.wait_for_selector(".lp-layer:not([hidden], .lp-viewing) .lp-box", timeout=5000)
    expect(page.evaluate("window.SlideThemePanel.editing()") is None, "opening another panel ends the theme editor")
    inside = page.evaluate("""() => { const b = document.querySelector('.reveal .slides section.present').getBoundingClientRect();
      return [...document.querySelectorAll('.lp-layer:not(.lp-viewing) .lp-box')].every((x) => { const r = x.getBoundingClientRect();
        return r.left >= b.left - 2 && r.top >= b.top - 2 && r.right <= b.right + 2 && r.bottom <= b.bottom + 2; }); }""")
    expect(inside, "the layout's areas lie over the slide itself")
    # A built-in layout: saved as a new one only; its tile has no pen, only the copy icon, which opens the copy in the editor.
    expect(page.locator(".lp-save-new").count() == 1 and page.locator(".lp-save-changes").count() == 0, "a built-in layout is saved as a new one only")
    page.locator(".lp-back").click()
    page.wait_for_selector('.sp-panel .sp-card[data-layout="statement"]')
    expect(page.locator('.sp-panel .sp-card-edit[data-edit="statement"]').count() == 0, "a built-in layout has no pen")
    page.locator('.sp-panel .sp-card-copy[data-edit="statement"]').first.click()
    page.wait_for_function("window.SlideLayoutPanel && window.SlideLayoutPanel.editing()", timeout=8000)
    page.wait_for_timeout(600)
    expect(os.path.isfile(os.path.join(work, "layouts", "statement-copy.json")), f"the layout's copy is in the library: {os.listdir(os.path.join(work, 'layouts')) if os.path.isdir(os.path.join(work, 'layouts')) else []}")
    shot(page, "layout-copy")
    page.keyboard.press("Escape")
    page.wait_for_selector('.sp-panel .sp-card-edit[data-edit="statement-copy"]', state="attached")
    expect(True, "Esc goes back to the tiles; the copy, the library's own, has a pen")
    expect(page.locator(".sp-panel[data-panel=layout]").is_visible(), "Esc keeps the side panel open")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
