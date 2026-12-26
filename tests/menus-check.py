#!/usr/bin/env python3
"""The editor bar's Present ▾ opens a menu that looks and behaves as its other menus do; Export is one button.

Benjamin (2026-12-02): the two dropdowns "look strange". What was off, and is checked here at 1366
and 1920 px wide, in dark and light: the menu hung from the ▾'s left edge to the window's edge,
over the buttons beside it (it now ends at its button's right edge); a long label ran into its key
(the key is muted, at the right, well apart); Present's ▾ stood 5 px off Present and 4 px shorter
(one button in two parts now). A ▾ clicked again closes its menu, and says so (aria-expanded).
Later the same day Benjamin could not tell the export options apart: Export is one button with no ▾,
and it, Ctrl+Alt+E, Present ▾'s "Export…" and the Checklist's "Make a backup" all open the one Export
dialog, filled with the last settings and its Export button focused; a key bound under the old name
"keys.editor.export-as" opens it too.
The button that opened a menu stays pressed while it is open, and not after a choice, Esc, a click elsewhere, another
menu or its button again: the row's Text style and font boxes, the menu bar, the library page's ⋯ (pressed_part); the
font list's surface is the menu bar's and its groups are headed (2026-12-09). Every menu is the one menu and takes the
same keys: End, Home, a letter, ↑ round, → and ←, Esc (same_keys, 2026-12-23).

usage: menus-check.py [--browser chromium|firefox]
"""
import os
import re
import sys
from urllib.parse import parse_qs, urlsplit

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402


LOOK = """(more) => {
  const box = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, h: r.height }; };
  const menu = document.querySelector('.tb-menu');
  const items = [...menu.querySelectorAll('button')].map((b) => { const label = b.querySelector(':scope > span'), key = b.querySelector(':scope > small');
    return { gap: key ? box(key).l + parseFloat(getComputedStyle(key).paddingLeft) - box(label).r : 99, right: key ? box(b).r - box(key).r : 0, h: box(b).h,
             faint: key ? getComputedStyle(key).color !== getComputedStyle(label).color : true }; });
  return { menu: box(menu), more: box(document.querySelector(more)), main: box(document.querySelector('.ws-present')),
           items, expanded: document.querySelector(more).getAttribute('aria-expanded'), names: [...menu.querySelectorAll('button')].map((b) => b.dataset.item) };
}"""


# A button's state as a menu's opener: whether it says its menu is open, and its background as drawn.
OPENER = """(sel) => { const b = document.querySelector(sel); if (!b) return null;
  return { expanded: b.getAttribute('aria-expanded'), bg: getComputedStyle(b).backgroundColor }; }"""
# A menu's surface as drawn: its corners, shadow and padding (the --menu-* tokens).
SURFACE = """(sel) => { const m = document.querySelector(sel); if (!m) return null; const c = getComputedStyle(m);
  return [c.borderTopLeftRadius, c.boxShadow, c.paddingTop, c.paddingLeft, c.backgroundColor].join(' | '); }"""


def pressed_part(s):
    """The button that opened a menu stays pressed while the menu is open (SlideCore.opened, one rule in chrome.css), over
    several kinds of menu: the row's Text style and font boxes, the menu bar, the library page's ⋯; and not after each way
    of closing: a choice, Esc, a click elsewhere, another menu opening, its button again. The font list's surface is the
    menu bar's (radius, shadow, padding, background), and its groups are headed."""
    page = s.new_page(viewport=(1400, 900))
    page.goto(f"{s.base}/editor/?talk=check")
    page.wait_for_selector("html.deck-ready.editing .tb-context")
    state = lambda sel: page.evaluate(OPENER, sel) or {}  # noqa: E731
    style, font = '.tb-context [data-tool="text-style"]', '.tb-context [data-tool="font-family"]'

    def is_open(sel, what):
        now = state(sel)
        expect(now.get("expanded") == "true" and now.get("bg") not in (None, "rgba(0, 0, 0, 0)", "transparent"), f"pressed: {what}: its button pressed while its menu is open: {now}")

    def is_shut(sel, what):
        page.wait_for_timeout(100)
        expect(state(sel).get("expanded") != "true", f"pressed: {what}: its button no longer pressed: {state(sel)}")

    page.locator(".reveal .slides > section.present :is(h1, h2)").first.click()
    page.wait_for_selector(style)
    # Text style: open, Esc.
    page.click(style)
    is_open(style, "Text style")
    page.keyboard.press("Escape")
    is_shut(style, "Text style after Esc")
    # The font box: open, a click elsewhere (the bar's empty middle).
    page.click(font)
    page.wait_for_selector(".tb-menu .tb-menu-head")
    is_open(font, "the font box")
    heads = page.locator(".tb-menu .tb-menu-head").all_inner_texts()
    look_font = page.evaluate(SURFACE, ".tb-menu")
    page.mouse.click(700, 22)
    is_shut(font, "the font box after a click elsewhere")
    # Another menu opening: the font box's, then Text style's; then Text style's button again.
    page.click(font)
    page.click(style)
    is_shut(font, "the font box when Text style's menu opened")
    is_open(style, "Text style, opened over the font box's")
    page.click(style)
    is_shut(style, "Text style clicked again")
    expect(page.locator(".tb-menu").count() == 0, "Text style clicked again closes its menu")
    # A choice: the font list's current entry picked.
    page.click(font)
    page.locator('.tb-menu [role="menuitemradio"][aria-checked="true"]').first.click()
    is_shut(font, "the font box after a choice")
    # The menu bar: Format pressed; another title on hover takes it; Esc.
    page.keyboard.press("Escape")
    page.click('.mb-title[data-menu="Format"]')
    is_open('.mb-title[data-menu="Format"]', "the menu bar's Format")
    look_bar = page.evaluate(SURFACE, ".mb-menu")
    page.hover('.mb-title[data-menu="Edit"]')
    is_shut('.mb-title[data-menu="Format"]', "Format when Edit's menu opened")
    is_open('.mb-title[data-menu="Edit"]', "the menu bar's Edit, opened on hover")
    page.keyboard.press("Escape")
    is_shut('.mb-title[data-menu="Edit"]', "Edit after Esc")
    expect(heads[:1] == ["THE THEME'S"] or heads[:1] == ["The theme's"], f"the font list's groups are headed: {heads}")
    expect(look_font == look_bar, f"the font list's surface is the menus' own: {look_font} against the menu bar's {look_bar}")
    page.close()
    # The library page: a presentation's ⋯, then Esc.
    page = s.new_page(viewport=(1400, 900))
    page.goto(f"{s.base}/")
    page.wait_for_selector(".row-more, .card-more")
    more = page.locator(".row-more, .card-more").first
    more.evaluate("(b) => b.setAttribute('data-probe', '1')")
    more.click()
    page.wait_for_selector(".row-menu")
    is_open("[data-probe]", "the library page's ⋯")
    page.keyboard.press("Escape")
    is_shut("[data-probe]", "the library page's ⋯ after Esc")
    page.close()


def same_keys(s):
    """Every menu is the one menu (core/menu.js) and answers the same keys (0.6 Toolbars and Menus, step 2): the slide
    list's right-click menu, the row's Text style menu and a menu bar submenu take End, Home, a letter typed (the next row
    it starts), ↑ round to the last, → into a submenu and ← out, and Esc, which closes it and nothing else."""
    page = s.new_page(viewport=(1400, 900))
    page.goto(f"{s.base}/editor/?talk=check")
    page.wait_for_selector("html.deck-ready.editing .tb-context")
    focused = "() => { const a = document.activeElement; return a && a.closest('.sd-menu') ? a.dataset.label : null; }"
    page.locator(".ws-row[data-slide]").first.click(button="right")
    page.wait_for_selector(".ws-menu.sd-menu")
    first, last = page.locator(".ws-menu .sd-row").first.get_attribute("data-label"), page.locator(".ws-menu .sd-row:not([aria-disabled='true'])").last.get_attribute("data-label")
    page.keyboard.press("End")
    at_end = page.evaluate(focused)
    page.keyboard.press("Home")
    at_home = page.evaluate(focused)
    page.keyboard.press("h")
    typed = page.evaluate(focused)
    expect(at_end == last and at_home == first and (typed or "").lower().startswith("h"), f"keys: the slide list's menu: End {at_end!r} (last {last!r}), Home {at_home!r}, h {typed!r}")
    page.keyboard.press("Escape")
    expect(page.locator(".sd-menu").count() == 0, "keys: Esc closes the slide list's menu")
    page.locator(".reveal .slides > section.present :is(h1, h2)").first.click()
    page.click('.tb-context [data-tool="text-style"]')
    page.wait_for_selector(".tb-menu.sd-menu")
    page.keyboard.press("q")
    typed = page.evaluate(focused)
    page.keyboard.press("Home")
    page.keyboard.press("ArrowUp")
    wrapped = page.evaluate(focused)
    rows = page.locator(".tb-menu .sd-row:not([aria-disabled='true'])").evaluate_all("(rows) => rows.map((r) => r.dataset.label)")
    expect(typed == "Quote" and wrapped == rows[-1], f"keys: Text style's menu: q {typed!r}, ↑ from the first {wrapped!r} (last {rows[-1]!r})")
    page.keyboard.press("Escape")
    expect(page.locator(".sd-menu").count() == 0 and page.evaluate("!!SlideEditor.host.selected"), "keys: Esc closes Text style's menu and keeps the selection")
    page.click('.mb-title[data-menu="View"]')
    page.wait_for_selector(".mb-menu.sd-menu")
    page.keyboard.press("z")
    page.keyboard.press("ArrowRight")
    inside = page.evaluate(focused)
    depth = page.locator(".mb-menu.sd-menu").count()
    page.keyboard.press("ArrowLeft")
    back = page.evaluate(focused)
    expect(depth == 2 and inside == "Zoom in" and back == "Zoom" and page.locator(".mb-menu.sd-menu").count() == 1, f"keys: View → z, → into Zoom ▸ ({depth} menus, {inside!r}), ← back to {back!r}")
    page.keyboard.press("Escape")
    page.close()


def dialog_ready(page):
    """The Export dialog is open, its Export button focused (so Enter exports)."""
    page.wait_for_selector(".ex-dialog", timeout=10000)
    return page.evaluate("document.activeElement && document.activeElement.classList.contains('ex-main')")


def feedback(s, base):
    """Feedback beside Export: a new issue on the project's GitLab, begun with the facts and nothing of the slides."""
    page = s.new_page(viewport=(1400, 900))
    page.context.route("https://gitlab.liu.se/**", lambda route: route.fulfill(status=200, content_type="text/html", body="<p>GitLab</p>"))
    page.goto(f"{base}editor/?talk=check")
    page.wait_for_selector('.edit-bar [data-tool="feedback"]')
    page.wait_for_function("window.SlideDeck && document.querySelector('.reveal .present h1, .reveal .present h2')")
    version, build = page.evaluate("SlideCore.get('/api/about').then((r) => [r.version, r.build])")
    expect(bool(re.fullmatch(r"[0-9a-f]{8}( with changes)?", build)), f"the server names the commit it runs from: {build!r}")
    words = page.evaluate("[...document.querySelectorAll('.reveal .present :is(h1, h2, p)')].map((x) => x.textContent.trim()).filter((x) => x.length > 5)")
    button = page.locator('.edit-bar [data-tool="feedback"]')

    def issue(press):
        with page.context.expect_page() as opened:
            press()
        opened.value.wait_for_url("https://gitlab.liu.se/**", timeout=8000)
        address = urlsplit(opened.value.url)
        opened.value.close()
        return address, {k: v[0] for k, v in parse_qs(address.query, keep_blank_values=True).items()}

    def menu():
        page.click('.mb-title[data-menu="Help"]')
        page.locator(".mb-item", has_text="Send feedback…").click()
    for how, press in (("the button", button.click), ("Help → Send feedback…", menu)):
        address, asked = issue(press)
        said = asked.get("issue[description]", "")
        expect(address.path == "/ailab-tools/slide-tool/-/issues/new" and asked.get("issue[title]") == "" and all(x in said for x in ("What happened", "What I expected", "Steps", f"slide-deck {version} ({build}), ", "Firefox " if "Firefox" in page.evaluate("navigator.userAgent") else "Chrome ", "editor", "window 1400 × 900")),
               f"{how} opens a new issue of the project, begun with the facts: {address.path}, {asked}")
        # (That GitLab sets the label is not seen here: this check answers in its place.)
        expect(said.endswith("\n\n/label ~feedback") and said.count("/label") == 1, f"{how}: the label is asked for on the last line, after an empty one: {said[-120:]!r}")
        expect(words and version and not any(x in said for x in [*words, "check", "slide.html", "presentations", page.evaluate("SlideDeck.title || 'no title'")]), f"{how}: nothing of the slides is in it: {said!r}")
    expect(button.get_attribute("title").startswith("Report a problem or an idea (opens GitLab"), f"its tooltip: {button.get_attribute('title')}")
    # A server started before an update gives the new page no commit (Benjamin's report of 2026-12-22): the line says so.
    page.route("**/api/about", lambda route: route.fulfill(json={"version": version}))
    _address, asked = issue(button.click)
    expect(f"slide-deck {version} (commit unknown, the server is older than this page: restart it), " in asked.get("issue[description]", ""), f"an older server is named as the reason: {asked}")
    page.unroute("**/api/about")
    # The very first press on a page just opened names the commit.
    page.reload()
    page.wait_for_selector('.edit-bar [data-tool="feedback"]')
    _address, asked = issue(button.click)
    expect(f"({build})" in asked.get("issue[description]", ""), f"the first press after opening names the commit: {asked}")
    page.wait_for_function("window.SlideDeck && document.querySelector('.reveal .present h1, .reveal .present h2')")
    # The commit under a running server moved on: both are named.
    import deck
    deck.SERVING["commit"] = "0123abcd with changes"
    both = deck.tool_build()
    deck.SERVING["commit"] = ""
    expect(both.endswith(", its server started at 0123abcd") and re.match(r"[0-9a-f]{8}", both), f"a server older than the commit says where it started: {both!r}")
    seen = {}
    for width in (1400, 1100, 900):
        page.set_viewport_size({"width": width, "height": 900})
        page.wait_for_timeout(300)
        seen[width] = page.evaluate("""(() => { const all = ['feedback', 'share'].map((t) => document.querySelector(`.edit-bar [data-tool="${t}"]`)).concat(document.querySelector('.ws-present')).map((b) => b.getBoundingClientRect());
          return { word: !!document.querySelector('.edit-bar [data-tool="feedback"] > span').offsetWidth, apart: all[0].right <= all[1].left && (all[1].right <= all[2].left || all[2].right <= all[0].left) && all[0].width > 0, line: Math.abs((all[0].top + all[0].bottom) - (all[1].top + all[1].bottom)) < 3 }; })()""")
        if "--shots" in sys.argv:
            page.screenshot(path=os.path.join(sys.argv[sys.argv.index("--shots") + 1], f"feedback-{width}.png"), clip={"x": width - 700, "y": 0, "width": 700, "height": 110})
    # (In a narrow window Present stands at the left, by the list's button.)
    expect(seen[1400]["word"] and not seen[1100]["word"] and all(x["apart"] and x["line"] for x in seen.values()), f"it stands before Export, its word only where there is room: {seen}")
    page.close()


def main():
    fixture.options()
    s = fixture.session(browser=False)
    work, base = s.work, s.base + "/"
    pressed_part(s)
    same_keys(s)
    for mode in ("dark", "light"):
        fixture.prefer(work, {"mode": mode})
        for width, height in ((1366, 768), (1920, 1080)):
            page = s.new_page(viewport=(width, height))
            page.goto(f"{base}editor/?talk=check")
            page.wait_for_selector(".edit-bar .ws-present-more")
            more = ".ws-present-more"
            at = f"{mode} {width}: {more}"
            page.click(more)
            page.wait_for_selector(".tb-menu")
            look = page.evaluate(LOOK, more)
            m, b, main = look["menu"], look["more"], look["main"]
            expect(look["names"] == ["present-cockpit", "present-cockpit-here", "present-single", "present-study", "present-export"], f"{at}: the menu's entries: {look['names']}")
            expect(abs(m["r"] - b["r"]) <= 1 and 0 <= m["t"] - b["b"] <= 10 and m["l"] >= 8,
                   f"{at}: the menu opens under its button and ends at its right edge: menu {m}, button {b}")
            # (No seam: the ▾'s border lies over Present's edge, up to a pixel, never a sliver of bar between them.)
            expect(-1.5 <= b["l"] - main["r"] <= 0.25 and abs(b["h"] - main["h"]) <= 2.5,
                   f"{at}: the ▾ is joined to its button, the same height: {main} | {b}")
            expect(all(i["gap"] >= 20 and i["right"] <= 14 and i["faint"] and 26 <= i["h"] <= 32 for i in look["items"]),
                   f"{at}: each key is muted, at the right, well apart from its label; items alike in height: {look['items']}")
            expect(look["expanded"] == "true", f"{at}: the ▾ says its menu is open")
            page.click(more)
            expect(page.locator(".tb-menu").count() == 0 and page.get_attribute(more, "aria-expanded") == "false", f"{at}: the ▾ clicked again closes its menu")
            expect(page.locator('[data-tool="share"]').count() == 1, f"{mode} {width}: Export is one button, with no ▾")
            page.close()
    feedback(s, base)
    # Every way in opens the one dialog, with its Export button focused.
    fixture.prefer(work, {"export.notes": True})
    page = s.new_page(viewport=(1366, 768))
    page.goto(f"{base}editor/?talk=check")
    page.wait_for_selector(".edit-bar .ws-present-more")
    page.click('[data-tool="share"]')
    expect(dialog_ready(page), "Export opens the Export dialog, its Export button focused")
    expect(page.locator(".ex-check", has_text="Include the speaker notes").locator("input").is_checked(), "the dialog opens with the last settings (with my speaker notes)")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+Alt+E")
    expect(dialog_ready(page), "Ctrl+Alt+E opens the Export dialog")
    page.keyboard.press("Escape")
    page.click(".ws-present-more")
    expect(page.locator('.tb-menu [data-item="present-export"]').inner_text().startswith("Export…"), "Present ▾ says Export…")
    page.click('.tb-menu [data-item="present-export"]')
    expect(dialog_ready(page), "Present ▾ → Export… opens the Export dialog")
    page.keyboard.press("Escape")
    # PowerPoint and Beamer are formats of that dialog (Benjamin, 2026-12-09): the File menu has no Download as
    # PowerPoint… of its own, and Search the menus finds Export… by that name, saying it moved there.
    page.click('.mb-title[data-menu="File"]')
    file_menu = page.locator(".mb-item").evaluate_all("(items) => items.map((i) => i.dataset.label)")
    expect("Export…" in file_menu and "Download as PowerPoint…" not in file_menu, f"the File menu: {file_menu}")
    page.keyboard.press("Escape")
    page.keyboard.press("Alt+/")
    page.wait_for_selector(".mb-search-input")
    page.keyboard.type("Download as PowerPoint")
    page.wait_for_selector(".mb-hit")
    first = page.locator(".mb-hit").first
    hit = [first.locator(".mb-label").inner_text(), first.locator(".mb-path").inner_text()]
    expect(hit[0] == "Export…" and "Moved here: Download as PowerPoint" in hit[1], f"Search the menus for Download as PowerPoint: {hit}")
    page.keyboard.press("Enter")
    expect(dialog_ready(page), "Search the menus → Export… opens the Export dialog")
    page.close()
    # Present right after an edit (saving by itself, the save not due yet, still typing): the
    # presentation shows the slide as it is on screen, the edit saved first with no question.
    fixture.prefer(work, {})
    page = s.new_page(viewport=(1366, 768))
    page.goto(f"{base}editor/?talk=check")
    page.wait_for_selector("html.deck-ready.editing .tb-context")
    page.locator(".reveal .slides > section.present :is(h1, h2)").first.dblclick()
    page.wait_for_function("SlideEditor.state().typing")
    page.keyboard.press("End")
    page.keyboard.type(" Fresh words")
    with page.expect_popup() as opened:
        page.keyboard.press("Shift+F5")
    audience = opened.value
    audience.wait_for_selector("html.deck-ready")
    fresh = audience.evaluate("document.querySelector('.reveal .slides > section.present').textContent")
    expect("Fresh words" in fresh and page.locator(".edit-dialog").count() == 0, f"Present right after an edit showed the slide as it was before it: {fresh[:120]!r}")
    page.close()
    # The Checklist's Make a backup: the same dialog, on the HTML file even when PowerPoint was chosen last (something
    # to present from); Enter exports, and the row says what was made.
    fixture.prefer(work, {"export.as": "pptx"})
    page = s.new_page(viewport=(1366, 768))
    page.goto(f"{base}presentations/check/?present#/0")
    page.wait_for_selector("button.pv-checklist")
    page.click("button.pv-checklist")
    page.wait_for_selector(".pf")
    page.click('.pf button:has-text("Make a backup export")')
    expect(dialog_ready(page), "the Checklist's Make a backup opens the Export dialog")
    expect(page.evaluate("document.querySelector('.ex-dialog select').value") == "html", "the Checklist's Make a backup opens on the HTML file, PowerPoint chosen last")
    page.keyboard.press("Enter")
    page.wait_for_function("[...document.querySelectorAll('.pf-row')].some((r) => r.textContent.includes('Made check.html'))", timeout=120000)
    expect(True, "Enter in it exports, and the Checklist says what was made")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
