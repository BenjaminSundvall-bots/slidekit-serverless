#!/usr/bin/env python3
"""Print (Ctrl+P, File → Print…, review item 18): the Export dialog as Print, never the browser printing the editor
page. It offers the two PDFs only (the slides, or each slide with its slide notes), its Print… button focused so that
Enter prints; Save as PDF beside it. Print… makes the PDF in the presentation's exports/ and opens the system's print
dialog for it (here the "slide-deck-print" event is cancelled and its address checked). Print's choice of PDF is kept
apart from Export's. Esc closes it. On a throw-away copy of the library.

usage: print-check.py [--shots DIR]
"""
import os
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def main():
    s = fixture.session(viewport=(1400, 900), timeout=60000, url="/editor/?talk=check", ready="html.deck-ready.editing", settle=500)
    work, page = s.work, s.page
    page.evaluate("window.printed = []; addEventListener('slide-deck-print', (e) => { e.preventDefault(); printed.push(e.detail.url); })")

    # Ctrl+P: the dialog as Print, the PDFs only, Print… focused.
    page.click("body > .reveal", position={"x": 5, "y": 5})
    page.keyboard.press("Control+p")
    page.wait_for_selector(".ex-dialog")
    title = page.locator(".ex-dialog h3").inner_text()
    options = page.evaluate("[...document.querySelectorAll('.ex-dialog select option')].map((o) => o.value)")
    chosen = page.evaluate("document.querySelector('.ex-dialog select').value")
    focused = page.evaluate("document.activeElement && document.activeElement.textContent")
    buttons = page.evaluate("[...document.querySelectorAll('.ex-foot button')].map((b) => b.textContent)")
    expect(title.startswith("Print ") and options == ["pdf", "slides"] and chosen == "slides" and focused == "Print…" and buttons == ["Cancel", "Save as PDF", "Print…"],
           f"Ctrl+P: {title!r}, {options}, chosen {chosen}, focused {focused!r}, buttons {buttons}")
    s.shot("print-dialog")
    # Esc closes it, nothing made.
    page.keyboard.press("Escape")
    page.wait_for_timeout(150)
    expect(page.locator(".ex-dialog").count() == 0 and page.evaluate("printed.length") == 0, "Esc did not close the Print dialog")

    # Enter: the PDF made and printed.
    page.keyboard.press("Control+p")
    page.wait_for_selector(".ex-dialog")
    page.keyboard.press("Enter")
    page.wait_for_function("printed.length > 0", timeout=120000)
    url = page.evaluate("printed[0]")
    pdf = os.path.join(work, "presentations", "check", "exports", "check.pdf")
    expect(url.startswith("/api/exported?open=1&path=") and url.endswith(".pdf") and (os.path.isfile(pdf) or any(f.endswith(".pdf") for _, _, fs in os.walk(os.path.join(work, "presentations")) for f in fs)),
           f"Enter in Print did not make the PDF and print it: {url}")
    served = page.evaluate("(u) => fetch(u).then((r) => r.headers.get('content-type'))", url)
    expect(served == "application/pdf", f"the PDF printed is served as {served}")

    # The choice kept for Print, not for Export; File → Print… opens it too.
    page.click('.mb-title[data-menu="File"]')
    page.click('.mb-item[data-label="Print…"]')
    page.wait_for_selector(".ex-dialog")
    page.select_option(".ex-dialog select", "pdf")
    page.locator(".ex-print-go").click()
    page.wait_for_function("printed.length > 1", timeout=120000)
    page.keyboard.press("Control+p")
    page.wait_for_selector(".ex-dialog")
    again = page.evaluate("document.querySelector('.ex-dialog select').value")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+Alt+e")
    page.wait_for_selector(".ex-dialog")
    export_as = page.evaluate("document.querySelector('.ex-dialog select').value")
    export_title = page.locator(".ex-dialog h3").inner_text()
    page.keyboard.press("Escape")
    expect(again == "pdf" and export_as == "html" and export_title.startswith("Export "), f"Print's choice kept {again}; Export still offers {export_as} ({export_title!r})")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
