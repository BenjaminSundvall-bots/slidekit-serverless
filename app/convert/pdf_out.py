#!/usr/bin/env python3
"""Print an exported presentation to PDF with a headless Chromium (called by html_out.py, run apart under uv
with Playwright: the one file of app/convert/ that is a script, with html_thumbs.py, and not imported).
Not through the neutral model: the PDF is the exported file's own print view.

Chromium's own --print-to-pdf prints the moment the page has loaded, before the page has laid
itself out for print, and the result is empty. Playwright waits until the page says it is
ready. It drives the Chromium or Chrome given as the third argument when there is one,
otherwise the Chromium that Playwright installed. The browser is offline: an exported file
must not need the network.

--pairs prints the file's ?pairs view (handout/handout.js): landscape pages in pairs, each
slide and then its handout text. --slides prints reveal.js's own print view, one slide per page.

usage: pdf_out.py --pairs|--slides <exported.html> <out.pdf> [<browser executable>]
"""
import pathlib
import sys

from playwright.sync_api import sync_playwright

flags = [a for a in sys.argv[1:] if a.startswith("--")]
arguments = [a for a in sys.argv[1:] if not a.startswith("--")]
mode = "slides" if "--slides" in flags else "pairs"
source, target = arguments[0], arguments[1]
executable = arguments[2] if len(arguments) > 2 else None
with sync_playwright() as p:
    try:
        browser = p.chromium.launch(executable_path=executable)
    except Exception as e:
        sys.exit(f"could not start {executable or 'the Playwright Chromium'}: {str(e).splitlines()[0]}")
    context = browser.new_context(offline=True)
    page = context.new_page()
    page.goto(pathlib.Path(source).resolve().as_uri() + ("?pairs" if mode == "pairs" else "?print-pdf&present"))
    page.wait_for_selector("html.deck-ready", timeout=60000)
    page.wait_for_selector("html.pairs-ready" if mode == "pairs" else ".pdf-page", state="attached", timeout=60000)
    page.evaluate("document.fonts.ready")
    page.wait_for_timeout(300)
    page.pdf(path=target, prefer_css_page_size=True, print_background=True)
    browser.close()
