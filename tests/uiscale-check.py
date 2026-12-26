#!/usr/bin/env python3
"""The preference ui.scale ("Size of bars and panels") on the editor's menus, popups and side panel, all at once
(core/chrome.css --menu-zoom; SlideCore.put and sizeOf place them): at 1 and at 1.5, in Chromium and Firefox, a
menu of the menu bar, the row's New slide ▾ menu, the right-click menu, the side panel (Themes) and the Preferences
popup are each zoomed by the scale, open where they belong (under their button, at the pointer, beside the rail
and under the bars) and stay inside the window; a menu's row is 1.5 times as tall at 1.5. Typing in a table's cell
in a window 1280 px wide, the row's tools fold to fit it and the floating toolbar stays inside it. The library
page's header (Import presentation… beside New, the tabs and Fonts…) at 1600×1000 and 844×390: zoomed, nothing
over another part or past the window's edge.

usage: uiscale-check.py [--shots DIR]
"""
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)

URL = "/editor/?talk=check&slide=examples/two-col/slide.html"
READY = "html.deck-ready.editing"
# A surface's zoom and box, and its anchor's box, in the window's pixels.
MEASURE = """([surface, anchor]) => { const s = document.querySelector(surface), a = anchor && document.querySelector(anchor);
  const box = (e) => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
  return s && { zoom: s.currentCSSZoom, box: box(s), anchor: a && box(a), row: (s.querySelector('.mb-item, button') || s).getBoundingClientRect().height,
    inside: box(s).left >= 0 && box(s).top >= 0 && box(s).right <= innerWidth + 0.5 && box(s).bottom <= innerHeight + 0.5 }; }"""


def near(a, b, by=2):
    return abs(a - b) <= by


def measure(page, scale, name):
    """Each surface opened in turn at this scale: {surface: its measures}."""
    got = {}

    def take(key, surface, anchor=None):
        page.wait_for_selector(surface)
        got[key] = page.evaluate(MEASURE, [surface, anchor])
        fixture.shot(page, f"uiscale-{name}-{scale}-{key}")
        page.keyboard.press("Escape")
        page.wait_for_timeout(150)

    page.locator('.mb-bar [data-menu="Insert"]').click()
    take("menu", ".mb-menu", '.mb-bar [data-menu="Insert"]')
    page.locator(".tb-new [data-tool=new-slide-layout]").click()
    take("row-menu", ".tb-menu", ".tb-new [data-tool=new-slide-layout]")
    slide = page.locator(".reveal .slides section.present").bounding_box()
    point = (slide["x"] + slide["width"] * 0.5, slide["y"] + slide["height"] * 0.85)
    page.mouse.click(*point, button="right")
    take("context", ".mb-menu")
    got["context"]["point"] = point
    page.locator('.sp-rail [data-panel="themes"]').click()
    page.wait_for_selector(".sp-panel:not([hidden])")
    got["panel"] = page.evaluate(MEASURE, [".sp-panel", ".sp-rail"])
    got["panel"]["bars"] = page.evaluate("document.querySelector('.edit-context').getBoundingClientRect().bottom")
    fixture.shot(page, f"uiscale-{name}-{scale}-panel")
    page.locator('.sp-rail [data-panel="themes"]').click()
    page.locator(".edit-bar .ui-cog").click()
    take("prefs", ".prefs-pop", ".edit-bar .ui-cog")
    return got


def check(name, scale, got):
    for key, m in got.items():
        expect(m and near(m["zoom"], scale, 0.01), f"{name} at {scale}: the {key} is zoomed by {m and m['zoom']}")
        expect(m and m["inside"], f"{name} at {scale}: the {key} runs out of the window: {m and m['box']}")
    m = got["menu"]
    # (Under its title, or pushed up just enough to fit: Insert is 910 px tall at 1.5.)
    expect(near(m["box"]["left"], m["anchor"]["left"]) and (near(m["box"]["top"], m["anchor"]["bottom"] + 2) or near(m["box"]["bottom"], 1000 - 6)),
           f"{name} at {scale}: the Insert menu is not under its title: {m['box']} under {m['anchor']}")
    m = got["row-menu"]
    expect(near(m["box"]["top"], m["anchor"]["bottom"] + 6) and m["box"]["left"] <= m["anchor"]["right"] and m["box"]["right"] >= m["anchor"]["left"],
           f"{name} at {scale}: the New slide ▾ menu is not under its button: {m['box']} under {m['anchor']}")
    m = got["context"]
    x, y = m["point"]
    expect((near(m["box"]["left"], x + 2) or near(m["box"]["right"], x - 2)) and (near(m["box"]["top"], y + 2) or m["box"]["bottom"] <= 1000 - 5),
           f"{name} at {scale}: the right-click menu is not at the pointer {m['point']}: {m['box']}")
    m = got["panel"]
    expect(near(m["box"]["right"], m["anchor"]["left"], 1.5) and near(m["box"]["top"], m["bars"], 1.5) and near(m["box"]["width"], 300 * scale, 2),
           f"{name} at {scale}: the side panel is not beside the rail and under the bars, {300 * scale:g} px wide: {m['box']}, rail {m['anchor']}, bars end at {m['bars']}")
    m = got["prefs"]
    expect(near(m["box"]["top"], m["anchor"]["bottom"] + 6) and m["box"]["right"] <= m["anchor"]["right"] + 1,
           f"{name} at {scale}: Preferences is not under the cog: {m['box']} under {m['anchor']}")


def main():
    s = fixture.session(browser=False)
    for kind in fixture.BOTH:
        rows = {}
        for scale in (1, 1.5):
            status, _ = fixture.post(s.base + "/api/preferences", {"set": {"ui.scale": scale}})
            expect(status == 200, f"ui.scale {scale} not set: {status}")
            page = s.new_page(viewport=(1600, 1000), kind=kind)
            s.goto(URL, READY, page=page)
            page.wait_for_function("(k) => Math.abs(document.querySelector('.sp-rail').currentCSSZoom - k) < 0.01", arg=scale)
            got = measure(page, scale, kind)
            check(kind, scale, got)
            rows[scale] = got["menu"]["row"]
            page.close()
            # Typing in a table's cell at 1280 px: the row's text and table groups fold to fit (nothing past the window's
            # edge), and the floating toolbar stays inside the window.
            page = s.new_page(viewport=(1280, 800), kind=kind)
            s.goto(URL, READY, page=page)
            page.evaluate("(t) => SlideEditor.internal.setText(t, true)", '<section>\n  <div class="el el-text"><h2>Cells</h2></div>\n  <div class="el el-table"><table class="deck-table">\n'
                          '    <thead><tr><th>One</th><th>Two</th></tr></thead>\n    <tbody><tr><td>a</td><td>b</td></tr></tbody>\n  </table></div>\n</section>\n')
            page.wait_for_timeout(400)
            cell = page.locator(".reveal .present td").first
            # (the table's three levels: the table, then the cell Selected, then a third click types in it, as toolbar-check)
            for _ in range(3):
                cell.click()
                page.wait_for_timeout(300)
            page.wait_for_function("!!document.querySelector('.edit-typing')", timeout=5000)
            page.wait_for_timeout(100)
            fit = page.evaluate("""() => { const tools = [...document.querySelectorAll('.edit-context [data-tool], .edit-context [data-holds]')].filter((b) => b.offsetParent);
              const f = document.querySelector('.edit-float:not([hidden])'), r = f && f.getBoundingClientRect();
              return { kind: SlideToolbar.typesNow().join(' '), shown: tools.length, past: tools.filter((b) => b.getBoundingClientRect().right > innerWidth + 0.5).map((b) => b.dataset.tool || b.dataset.holds),
                float: !!r && r.left >= 0 && r.right <= innerWidth + 0.5 && r.top >= 0 && r.bottom <= innerHeight + 0.5 }; }""")
            fixture.shot(page, f"uiscale-{kind}-{scale}-cell")
            expect(fit["kind"] == "text table" and fit["shown"] > 0 and not fit["past"] and fit["float"], f"{kind} at {scale}: typing in a cell at 1280 px, the row and the floating toolbar: {fit}")
            page.close()
            # The library page's header (the whole page zoomed by the scale), its widest and tightest: Import presentation…
            # beside New, the tabs and Fonts…, nothing on top of another part or past the window's edge.
            for w, hgt in ((1600, 1000), (844, 390)):
                page = s.new_page(viewport=(w, hgt), kind=kind)
                s.goto("/", ".talk-grid .talk-card", page=page)
                head = page.evaluate("""() => { const parts = [...document.querySelectorAll('header.top > :not(.view-wrap), header.top .tabs button, header.top .view-wrap > button')]
                  .filter((el) => el.checkVisibility() && !el.matches('nav.tabs')).map((el) => [el.id || el.textContent.trim(), el.getBoundingClientRect()]);
                  const out = []; parts.forEach(([a, r], i) => { if (r.right > innerWidth + 1) out.push(a + ' past the edge');
                    parts.slice(i + 1).forEach(([b, q]) => { if (r.left < q.right - 1 && q.left < r.right - 1 && r.top < q.bottom - 1 && q.top < r.bottom - 1) out.push(a + ' over ' + b); }); });
                  return { out, shown: !!document.querySelector('#import').checkVisibility(), zoom: document.querySelector('#import').currentCSSZoom }; }""")
                fixture.shot(page, f"uiscale-{kind}-{scale}-library-{w}")
                expect(head["shown"] and not head["out"] and near(head["zoom"], scale, 0.01), f"{kind} at {scale}, the library page at {w}×{hgt}: its header {head}")
                page.close()
        expect(near(rows[1.5] / rows[1], 1.5, 0.08), f"{kind}: a menu's row is {rows[1]} px at 1 and {rows[1.5]} px at 1.5")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
