#!/usr/bin/env python3
"""The library page's tabs alike (Benjamin, 2026-12-04), with real clicks in Chromium and Firefox:
- every tab has the same top bar (tab.js): the search box (its words name what it searches) and the one New button,
  worded per tab (New presentation, New slide, New layout, New theme); the tiles selected as every tab's things;
- the Themes and Layouts tabs are the editor's picker (core/picker.js): the same tiles as the editor's Themes panel,
  Built in then Your library, where it comes from and how many use it on hover, a built-in with the copy icon alone,
  one of the library's own with ✎ and the copy icon, shown on hover;
- the search box narrows the tiles as one types, Esc empties it;
- a click selects, a second click opens the editor; the copy icon makes "… (copy)" and opens it there;
- New theme… and New layout… ask a name and open what they made in the editor.
On a throw-away copy of the library.

usage: library-tabs-check.py [--shots DIR]
"""
import os
import re
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


NEW = {"talks": "New presentation…", "slides": "New slide…", "layouts": "New layout…", "themes": "New theme…"}
WORDS = {"talks": "Search ( / )", "slides": "Search slides ( / )", "layouts": "Search layouts ( / )", "themes": "Search themes ( / )"}


def run(s, kind):
    base, work = s.base, s.work
    page = s.new_page(viewport=(1400, 900), timeout=15000, kind=kind)
    tag = kind[:2]

    def tab(name):
        page.goto(f"{base}/")
        page.wait_for_selector("#tab-talks")
        page.click(f"#tab-{name}")
        if name in ("themes", "layouts"):
            page.wait_for_selector(".looks .sp-card")
        page.wait_for_timeout(300)

    # The top bar, the same on every tab.
    for name in ("talks", "slides", "layouts", "themes"):
        tab(name)
        said = page.locator("#new").inner_text().strip() if page.locator("#new").is_visible() else ""
        expect(page.locator("#search").is_visible() and page.get_attribute("#search", "placeholder") == WORDS[name],
               f"{kind}: the {name} tab's search box is shown and says {WORDS[name]!r}: {page.get_attribute('#search', 'placeholder')!r}")
        expect(said == NEW[name] and page.locator("button.new-button").count() == 1, f"{kind}: the {name} tab's one New button says {NEW[name]!r}: {said!r}")

    # Grid or List, one switch (tab.js) on Presentations and Slides, the choice kept per tab: the Slides tab a list
    # first, its grid a card per slide selected and opened as every tab's things.
    tab("slides")
    switch = "#slides .view-switch"
    expect(page.locator(f"{switch} [data-view='list'][aria-pressed='true']").count() == 1 and page.locator("#slides tr.lib").count() > 0,
           f"{kind}: the Slides tab starts as a list with the Grid or List switch")
    page.click(f"{switch} [data-view='grid']")
    cards = page.locator("#slides .slides .slide[data-slide]")
    expect(cards.count() > 0 and page.locator("#slides tr.lib").count() == 0 and page.evaluate("document.activeElement.dataset.view") == "grid",
           f"{kind}: Grid draws a card per slide, focus kept on the switch: {cards.count()} cards")
    cards.first.click()
    expect(page.locator("#slides .slide.selected").count() == 1 and "1 slide selected" in page.inner_text("#picked"), f"{kind}: a click selects a slide's card")
    fixture.shot(page, f"tabs-{kind}-slides-grid")
    with page.expect_navigation():
        cards.first.click()
    expect("/editor/" in page.url, f"{kind}: a second click opens the slide in the editor: {page.url}")
    tab("talks")
    expect(page.locator("#talks .view-switch [data-view='grid'][aria-pressed='true']").count() == 1, f"{kind}: Presentations keeps its own choice (Grid)")
    page.click("#tab-slides")
    page.wait_for_selector("#slides .slides .slide")
    page.click(f"{switch} [data-view='list']")
    expect(page.locator("#slides tr.lib").count() > 0, f"{kind}: the Slides tab remembered Grid and goes back to List")

    # Themes: the editor's tiles, built-ins copy-only, the hover's words.
    tab("themes")
    built = page.locator(".looks .sp-group", has=page.locator("h4", has_text="Built in"))
    expect(built.count() == 1 and page.locator(".looks .sp-picker .sp-card-wrap > .sp-card[data-theme='generic']").count() == 1,
           f"{kind}: the Themes tab is the editor's picker, a Built in group of tiles")
    tile = page.locator(".looks .sp-card[data-theme='generic']")
    title = tile.get_attribute("title") or ""
    expect("built in" in title and "used by" in title, f"{kind}: a tile's hover says where it comes from and how many use it: {title!r}")
    wrap = page.locator(".looks .sp-card-wrap", has=page.locator(".sp-card[data-theme='generic']"))
    tools = wrap.locator(".sp-card-tools")
    expect(float(tools.evaluate("(t) => getComputedStyle(t).opacity")) < 0.5, f"{kind}: the corner icons are hidden until pointed at")
    tile.hover()
    page.wait_for_timeout(250)
    expect(float(tools.evaluate("(t) => getComputedStyle(t).opacity")) > 0.5 and wrap.locator(".sp-card-copy").is_visible() and wrap.locator(".sp-card-edit").count() == 0,
           f"{kind}: pointing at a built-in shows its copy icon alone")
    fixture.shot(page, f"tabs-{kind}-themes")

    # The search narrows the tiles; Esc empties it.
    page.click("#search")
    page.keyboard.type("dark")
    page.wait_for_timeout(200)
    seen = [t.get_attribute("data-theme") for t in page.locator(".looks .sp-card").all() if t.is_visible()]
    expect(seen == ["generic-dark"], f"{kind}: typing 'dark' in the search box leaves Generic dark alone: {seen}")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    seen = [t for t in page.locator(".looks .sp-card").all() if t.is_visible()]
    expect(len(seen) >= 4 and page.input_value("#search") == "", f"{kind}: Esc empties the search and every tile is back: {len(seen)}")

    # A click selects, the copy icon makes "Generic light (copy)" and opens it in the editor.
    tile.click()
    expect(page.locator(".looks .sp-card.selected[data-theme='generic']").count() == 1 and "/editor/" not in page.url, f"{kind}: a click selects a tile")
    # The selection of every tab (tab.js): the bar at the bottom, the arrow keys, Ctrl+click for more, Esc for none.
    expect(page.locator("#picked").is_visible() and "1 theme selected" in page.inner_text("#picked") and page.locator("#picked button", has_text="Open").count() == 1,
           f"{kind}: a selected tile shows the bar with Open: {page.inner_text('#picked') if page.locator('#picked').is_visible() else 'no bar'}")
    page.keyboard.press("ArrowRight")
    moved = page.evaluate("[...document.querySelectorAll('.looks .sp-card.selected')].map((b) => b.dataset.theme)")
    expect(len(moved) == 1 and moved[0] != "generic", f"{kind}: → moves the selection to the next tile: {moved}")
    page.locator(".looks .sp-card[data-theme='generic']").click(modifiers=["Control"])
    expect(page.locator(".looks .sp-card.selected").count() == 2 and "2 themes selected" in page.inner_text("#picked"), f"{kind}: Ctrl+click selects one more")
    page.keyboard.press("Escape")
    expect(page.locator(".looks .sp-card.selected").count() == 0 and not page.locator("#picked").is_visible(), f"{kind}: Esc selects none")
    tile.click()
    tile.hover()
    with page.expect_navigation() as went:
        wrap.locator(".sp-card-copy").click()
    page.wait_for_selector("html.deck-ready")
    copied = [n for n in os.listdir(os.path.join(work, "themes"))] if os.path.isdir(os.path.join(work, "themes")) else []
    expect("/editor/" in page.url and "look=theme:" in went.value.url and any(n.startswith("generic-light-copy") for n in copied),
           f"{kind}: the copy icon makes a copy in the library and opens it in the editor: {page.url} {copied}")
    mine = next((n for n in copied if n.startswith("generic-light-copy")), "")

    # The library's own: ✎ and the copy icon; ✎ opens it in the editor.
    tab("themes")
    own = page.locator(".looks .sp-group", has=page.locator("h4", has_text="Your library"))
    tile = own.locator(f".sp-card[data-theme='{mine}']")
    expect(tile.count() == 1, f"{kind}: the copy is under Your library")
    wrap = own.locator(".sp-card-wrap", has=page.locator(f".sp-card[data-theme='{mine}']"))
    tile.hover()
    page.wait_for_timeout(250)
    expect(wrap.locator(".sp-card-edit").is_visible() and wrap.locator(".sp-card-copy").is_visible(), f"{kind}: one of the library's own shows ✎ and the copy icon")
    with page.expect_navigation() as went:
        wrap.locator(".sp-card-edit").click()
    expect(f"look=theme:{mine}" in went.value.url, f"{kind}: ✎ opens it in the editor: {page.url}")
    page.wait_for_selector("html.deck-ready")

    # New theme…: a name asked in the page, the theme made and opened in the editor.
    tab("themes")
    page.click("#new")
    page.wait_for_selector("dialog.core-ask[open] input[name=label]")
    page.fill("dialog.core-ask input[name=label]", f"Brand {tag}")
    with page.expect_navigation() as went:
        page.keyboard.press("Enter")
    expect(f"look=theme:brand-{tag}" in went.value.url and os.path.isdir(os.path.join(work, "themes", f"brand-{tag}")),
           f"{kind}: New theme… makes the theme from the name typed and opens it in the editor: {page.url}")
    page.wait_for_selector("html.deck-ready")

    # A long title, made twice: the second name is the first with -2 and the server takes both.
    long_title = f"{kind} the quick brown fox jumps over the lazy dog today"  # (the library is shared by both browsers' runs)
    names = []
    for _ in range(2):
        tab("themes")
        page.click("#new")
        page.wait_for_selector("dialog.core-ask[open] input[name=label]")
        page.fill("dialog.core-ask input[name=label]", long_title)
        with page.expect_navigation() as went:
            page.keyboard.press("Enter")
        names.append(went.value.url.split("look=theme:")[-1].split("&")[0])
        page.wait_for_selector("html.deck-ready")
    first, second = names
    expect(page.locator(".toast.error").count() == 0 and all(os.path.isdir(os.path.join(work, "themes", n)) for n in names),
           f"{kind}: a long title made two themes without an error: {names}")
    expect(first != second and second == first + "-2", f"{kind}: the second theme with the same long title ends in -2: {names}")
    expect(all(len(n) <= 41 and re.match(r"^[a-z0-9][a-z0-9-]*$", n) and not n.endswith("-") for n in names),
           f"{kind}: the names are at most 41 letters, small letters and dashes, none ending in a dash: {names}")

    # Layouts: the same tiles and search; New layout… makes one and opens it.
    tab("layouts")
    expect(page.locator(".looks .sp-picker .sp-card-wrap > .sp-card[data-layout='two-col'] .layout-pic").count() == 1, f"{kind}: the Layouts tab has the same tiles, each a picture of its places")
    page.click("#search")
    page.keyboard.type("two col")
    page.wait_for_timeout(200)
    seen = sorted(t.get_attribute("data-layout") for t in page.locator(".looks .sp-card").all() if t.is_visible())
    expect(seen and all(s.startswith("two-col") for s in seen), f"{kind}: typing 'two col' leaves the two-column layouts: {seen}")
    page.keyboard.press("Escape")
    fixture.shot(page, f"tabs-{kind}-layouts")
    page.click("#new")
    page.wait_for_selector("dialog.core-ask[open] input[name=label]")
    page.fill("dialog.core-ask input[name=label]", f"Grid {tag}")
    with page.expect_navigation() as went:
        page.keyboard.press("Enter")
    expect(f"look=layout:grid-{tag}" in went.value.url, f"{kind}: New layout… makes the layout and opens it in the editor: {page.url}")
    page.wait_for_selector("html.deck-ready")

    # The editor's Themes panel draws the same tiles (one picker).
    page.goto(f"{base}/editor/?talk=check")
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_selector(".sp-rail [data-panel='themes']")
    page.click(".sp-rail [data-panel='themes']")
    page.wait_for_selector(".sp-panel .sp-picker .sp-card-wrap > .sp-card[data-theme='generic']")
    expect(page.locator(".sp-panel .sp-group h4", has_text="Built in").count() == 1, f"{kind}: the editor's Themes panel has the same groups and tiles")
    page.context.close()


def main():
    s = fixture.session(browser=False)
    for kind in fixture.BOTH:
        run(s, kind)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
