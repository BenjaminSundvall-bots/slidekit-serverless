#!/usr/bin/env python3
"""Write the mark and the tabs' icons as files from core/core.js (SlideCore.icons, the one source):

    core/icons/<mode>.svg and <mode>.png (32 px)  each page's tab icon, the PNG for browsers that show no SVG icon
    core/icons/mark-<form>.svg                    the mark's three forms: plain, yellow (the face alone, for a
                                                  yellow ground), one (one colour)
    core/icons/mark-<size>.png                    the plain mark in the favicon and desktop sizes (SIZES)

Run it after changing the mark:

    uv run --with playwright==1.64.1 python -B scripts/icons.py

The pages set their icon from core.js itself (inline, so an exported file has it too); the files are what
/favicon.ico, the PNG fallback, the launcher's window, the menu entry and the packages use (app/cli/desktop.py).
The mark is docs/DESIGN-LANGUAGE.md's (Logo)."""
import os
import sys

from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "app", "backend"))
import browsers  # noqa: E402
import deck  # noqa: E402

SIZES = (16, 32, 48, 64, 128, 256, 512)


def main():
    out = os.path.join(deck.APP, "core", "icons")
    os.makedirs(out, exist_ok=True)
    with sync_playwright() as p:
        browser, _which = browsers.launch(p)
        page = browser.new_page(viewport={"width": 512, "height": 512})
        page.set_content("<!doctype html><html><body style='margin:0;background:transparent'></body></html>")
        page.add_script_tag(path=os.path.join(deck.APP, "core", "core.js"))

        def png(svg, size, path):
            page.set_viewport_size({"width": size, "height": size})
            page.evaluate("([s, n]) => { document.body.innerHTML = s; document.body.firstChild.style.cssText = `display:block;width:${n}px;height:${n}px`; }", [svg, size])
            page.screenshot(path=path, omit_background=True)

        def write(name, svg):
            with open(os.path.join(out, name), "w", encoding="utf-8") as f:
                f.write(svg + "\n")

        for mode in page.evaluate("SlideCore.icons.modes"):
            svg = page.evaluate("(m) => SlideCore.icons.svg(m)", mode)
            write(mode + ".svg", svg)
            png(svg, 32, os.path.join(out, mode + ".png"))
            print(f"icons: app/core/icons/{mode}.svg and .png")
        for form in page.evaluate("SlideCore.icons.forms"):
            write(f"mark-{form}.svg", page.evaluate("(m) => SlideCore.icons.svg(m)", form))
            print(f"icons: app/core/icons/mark-{form}.svg")
        plain = page.evaluate("SlideCore.icons.svg('plain')")
        for size in SIZES:
            png(plain, size, os.path.join(out, f"mark-{size}.png"))
        print("icons: app/core/icons/mark-{%s}.png" % ",".join(map(str, SIZES)))
        browser.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
