#!/usr/bin/env python3
"""The overview as a slide sorter (2026-12-01), in the talk's own overview (O) and the Presenter view's:

- it opens with the slide on show marked, and that slide keeps a mark of its own ("now");
- each chapter's slides wrap into a grid; ↓ goes to the slide straight below on screen (across a
  chapter's band too), ← → go in reading order, on to the next row at a row's end;
- Home and End go to the first and last slide of the talk;
- a click marks a slide (the overview stays open), a double click opens it.

usage: uv run --with playwright==1.64.1 python -B tests/overview-check.py
"""
import os
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


MARK = "document.querySelector('.overview-cell.marked') ? Number(document.querySelector('.overview-cell.marked').dataset.place) : -1"
BOX = "(i) => { const r = document.querySelector(`.overview-cell[data-place=\"${i}\"]`).getBoundingClientRect(); return [r.left + r.width / 2, r.top]; }"


def main():
    s = fixture.session(browser=False, prefs={"presenter.audience_window": False})
    work, base = s.work, s.base
    # A full-bleed picture over a slide, placed with a z-index and shown as a step (as the pitch's cold open is): its number stays on top.
    full = os.path.join(work, "slides", "examples", "image-full", "slide.html")
    text = open(full, encoding="utf-8").read()
    with open(full, "w", encoding="utf-8") as f:
        f.write(text.replace("</section>", '  <div class="el el-picture fragment" style="position:absolute; left:0px; top:0px; width:1280px; height:720px; z-index:2"><img src="arena.svg" alt=""></div>\n</section>'))
    fixture.git(work, "commit", "-qam", "a full-bleed picture as a step")
    page = s.goto("/presentations/check/?single#/4", "html.deck-ready", 400, page=s.new_page(viewport=(1280, 800)))
    page.keyboard.press("o")
    page.wait_for_selector(".deck-overview .overview-cell")
    page.wait_for_timeout(300)
    here = page.evaluate("Reveal.getIndices().h")
    expect(page.evaluate(MARK) == here and page.locator(".overview-cell.here").count() == 1, f"it opens on the slide on show: marked {page.evaluate(MARK)}, on show {here}")
    wraps = page.evaluate("[...document.querySelectorAll('.overview-strip')].some((s) => getComputedStyle(s).flexWrap === 'wrap' && s.scrollWidth <= s.clientWidth + 1)")
    expect(wraps, "the chapters' slides do not wrap into a grid")
    covered = page.evaluate("""[...document.querySelectorAll('.overview-cell > b')].filter((n) => { const r = n.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })
      .map((n) => { const r = n.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return n.contains(top) ? null : n.textContent + ' under ' + top.tagName + '.' + top.className; }).filter(Boolean)""")
    full_at = page.evaluate("[...document.querySelectorAll('.overview-cell')].findIndex((c) => c.querySelector('.bg-dark'))")
    expect(not covered and full_at >= 0, f"every slide's number is on top of its slide, the full-bleed one's too (cell {full_at}): covered {covered}")
    # ↓ straight below on screen, whichever band it is in.
    page.keyboard.press("Home")
    expect(page.evaluate(MARK) == 0, f"Home did not go to the first slide: {page.evaluate(MARK)}")
    for _ in range(3):
        before = page.evaluate(MARK)
        at = page.evaluate(BOX, before)
        page.keyboard.press("ArrowDown")
        page.wait_for_timeout(250)
        now = page.evaluate(MARK)
        below = page.evaluate(BOX, now)
        lower = page.evaluate("""([x, top]) => { const all = [...document.querySelectorAll('.overview-cell')].map((c) => c.getBoundingClientRect()).filter((r) => r.top > top + 20);
          if (!all.length) return null; const row = Math.min(...all.map((r) => r.top)); return Math.min(...all.filter((r) => Math.abs(r.top - row) < 20).map((r) => Math.abs(r.left + r.width / 2 - x))); }""", at)
        expect(below[1] > at[1] and lower is not None and abs(abs(below[0] - at[0]) - lower) < 2, f"↓ from slide {before + 1} went to {now + 1}, not the nearest below ({at} → {below}, nearest {lower})")
    # → at a row's end goes on to the next row; End to the last slide.
    ends = page.evaluate("""(() => { const cells = [...document.querySelectorAll('.overview-cell')]; for (let k = 0; k + 1 < cells.length; k++) {
      if (cells[k + 1].getBoundingClientRect().top > cells[k].getBoundingClientRect().top + 20) return Number(cells[k].dataset.place); } return -1; })()""")
    page.keyboard.press("Home")
    for _ in range(ends):
        page.keyboard.press("ArrowRight")
    page.keyboard.press("ArrowRight")
    expect(page.evaluate(MARK) == ends + 1, f"→ at the end of a row went to {page.evaluate(MARK) + 1}, not {ends + 2}")
    page.keyboard.press("End")
    last = page.evaluate("document.querySelectorAll('.overview-cell').length - 1")
    expect(page.evaluate(MARK) == last, f"End went to {page.evaluate(MARK) + 1}, not the last slide")
    # A click marks, a double click opens.
    page.locator('.overview-cell[data-place="2"]').click()
    page.wait_for_timeout(200)
    expect(page.locator(".deck-overview").count() == 1 and page.evaluate(MARK) == 2, "a click opened the slide, or did not mark it")
    styles = page.evaluate("[getComputedStyle(document.querySelector('.overview-cell.marked')).outlineColor, getComputedStyle(document.querySelector('.overview-cell.here')).boxShadow]")
    expect(styles[0] != styles[1] and "255, 255, 255" in styles[1], f"the marked slide and the slide on show look alike: {styles}")
    if os.environ.get("SHOT"):
        page.screenshot(path=os.environ["SHOT"])
    page.locator('.overview-cell[data-place="2"]').dblclick()
    page.wait_for_timeout(300)
    expect(page.locator(".deck-overview").count() == 0 and page.evaluate("Reveal.getIndices().h") == 2, "a double click did not open the slide")
    # The Presenter view's overview: the same keys, Home and End included, never moving the talk until Enter.
    pv = s.new_page(viewport=(1440, 900))
    pv.goto(f"{base}/presentations/check/?present#/3")
    pv.wait_for_selector(".pv-count")
    pv.wait_for_timeout(1200)
    pv.locator(".present-view").focus()
    pv.keyboard.press("o")
    lead = next(f for f in pv.frames if "relay" in f.url)
    lead.wait_for_function("SlideDeck.overview.isOpen()", timeout=5000)
    lead.wait_for_selector(".overview-cell")
    pv.wait_for_timeout(300)
    pv.keyboard.press("End")
    pv.wait_for_timeout(200)
    end_mark = lead.evaluate(MARK)
    pv.keyboard.press("Home")
    pv.keyboard.press("ArrowDown")
    pv.wait_for_timeout(300)
    down = lead.evaluate(MARK)
    expect(end_mark == lead.evaluate("document.querySelectorAll('.overview-cell').length - 1") and down > 0 and lead.evaluate("Reveal.getIndices().h") == 3,
           f"the Presenter view's overview: End {end_mark}, Home then ↓ {down}, the talk at {lead.evaluate('Reveal.getIndices().h')}")
    pv.keyboard.press("Enter")
    pv.wait_for_function(f"document.querySelector('.pv-count').textContent.startsWith('{down + 1} /')", timeout=5000)
    expect(True, "")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
