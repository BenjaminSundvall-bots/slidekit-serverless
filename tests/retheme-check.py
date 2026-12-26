#!/usr/bin/env python3
"""A change of theme drawn in place (Benjamin, 2026-12-03; theme/deck.js SlideDeck.retheme): a card picked in
the editor's Themes panel sets the presentation's theme without loading the page again. The page stays alive
(no navigation, the same window), the slide is drawn in the new look (stylesheet, fill, footer, dark), and the
selection, the slide list's scroll, the open panel and the one Undo are kept; Ctrl+Z puts the theme back, in
place too. On a throw-away copy of the library.

usage: retheme-check.py [--shots DIR]
"""
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
import deck  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


LOOK = """() => {
  const r = document.documentElement, s = document.querySelector('.reveal .slides section.present');
  return { alive: window.__alive || null, theme: r.dataset.theme, dark: r.classList.contains('dark'),
    links: [...document.querySelectorAll('link[rel=stylesheet]')].map((l) => l.getAttribute('href')).filter((h) => /theme\\/looks\\/theme\\//.test(h)),
    bg: [s, document.querySelector('.reveal .slide-background.present'), document.querySelector('.reveal'), document.querySelector('.reveal-viewport'), document.body, r]
      .filter(Boolean).map((e) => getComputedStyle(e).backgroundColor).find((c) => c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') || '',
    heading: s && s.querySelector('h1, h2') ? getComputedStyle(s.querySelector('h1, h2')).color : '',
    chrome: s ? s.querySelectorAll(':scope > .deck-chrome').length : -1,
    selected: window.SlideEditor.internal.selectedAt(), here: window.SlideDeck.here(),
    scroll: (document.querySelector('.ws-list') || {}).scrollTop || 0,
    panel: window.SlidePanel.now() };
}"""


def main():
    s = fixture.session(viewport=(1400, 860), timeout=8000, url="/editor/?talk=fights", ready="html.deck-ready.editing")
    page = s.page
    navigations = []
    # (reveal.js moving its #/2 is not a navigation; a load of another document is)
    start = page.url.split("#")[0]
    page.on("framenavigated", lambda f: f == page.main_frame and f.url.split("#")[0] != start and navigations.append(f.url))
    page.evaluate("window.addEventListener('beforeunload', () => { window.name = 'unloaded'; })")
    page.evaluate("window.SlideDeck.go(2)")
    page.wait_for_timeout(400)
    page.evaluate("window.__alive = 'same window'; window.SlideEditor.internal.selectAt(window.SlideEditor.internal.selectedAt() >= 0 ? window.SlideEditor.internal.selectedAt() : 1)")
    page.evaluate("(() => { const l = document.querySelector('.ws-list'); if (l) l.scrollTop = 40; })()")
    page.locator(".sp-rail [data-panel='themes']").click()
    page.wait_for_selector(".sp-panel .sp-card")
    before = page.evaluate(LOOK)
    s.shot("retheme-before")

    # A card picked: drawn in place, nothing loaded again.
    page.locator(".sp-panel .sp-card[data-item='theme-generic-dark']:not(.sp-current)").click()
    page.wait_for_function("document.documentElement.dataset.theme === 'generic-dark'", timeout=10000)
    page.wait_for_timeout(600)
    after = page.evaluate(LOOK)
    s.shot("retheme-after")
    expect(not navigations and after["alive"] == "same window", f"no navigation, the same window: {navigations} {after['alive']}")
    expect(deck.load("fights")["theme"].get("name") == "generic-dark", "the presentation file names the new theme")
    expect(after["links"] and all("generic-dark.css" in h for h in after["links"]) and len(after["links"]) == 1,
           f"one theme stylesheet, the new one: {after['links']}")
    expect(after["dark"] and after["bg"] != before["bg"] and after["heading"] != before["heading"],
           f"the slide is drawn in the new look (dark, its background and heading colour changed): {before} -> {after}")
    expect(after["chrome"] == 1, f"each slide keeps one footer, drawn again from the new theme: {after['chrome']}")
    expect(after["here"] == before["here"] and after["selected"] == before["selected"] and after["selected"] >= 0,
           f"the same slide and the same thing selected: {before['selected']} -> {after['selected']}")
    expect(after["scroll"] == before["scroll"], f"the slide list's scroll kept: {before['scroll']} -> {after['scroll']}")
    expect(after["panel"] == "themes" and page.locator(".sp-panel .sp-card.sp-current[data-item='theme-generic-dark'], .sp-panel .sp-card[data-item='theme-generic-dark'][aria-checked='true']").count() >= 1,
           "the Themes panel stays open and marks the new theme")

    # Ctrl+Z: the theme it had, in place too.
    page.keyboard.press("Control+z")
    page.wait_for_function(f"document.documentElement.dataset.theme === '{before['theme']}'", timeout=10000)
    page.wait_for_timeout(600)
    back = page.evaluate(LOOK)
    expect(not navigations and back["alive"] == "same window" and back["bg"] == before["bg"] and back["dark"] == before["dark"]
           and back["selected"] == before["selected"], f"Ctrl+Z puts the theme back in place, the selection kept: {back}")
    expect(page.evaluate("window.name") != "unloaded", "the page was never unloaded")
    expect(deck.load("fights")["theme"].get("name") == before["theme"], "the file names the old theme again")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
