#!/usr/bin/env python3
"""Open one presentation in a headless browser and walk through every slide.

Reports script errors, files that failed to load, content that overflows the 1280x720 slide,
embedded frames loaded on a slide that is not on screen, and anything the page itself fetches
from the internet (only an embedded player may). In the picker it checks that every slide's
thumbnail is visible on a first visit, at its size, with no frame or video inside it. It also prints how much the picker and the
presentation load, so that a regression in weight is visible. Run it through
`./slides check <name> --browser`, which supplies Playwright with uv.

usage: browser-check.py <presentation> [--shots DIR]
"""
import atexit
import os
import shutil
import subprocess
import sys
import tempfile
import time

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402  (options and shots; a check's server goes with the check)
import looks  # noqa: E402
chapter_title = None  # set per talk in chapter_check: the title of a chapter id

from playwright.sync_api import sync_playwright  # noqa: E402

WALK = """async (i) => {
  const slide = Reveal.getSlides()[i];
  const at = Reveal.getIndices(slide);
  Reveal.slide(at.h, at.v, Infinity);
  await new Promise((r) => setTimeout(r, 380)); // a player loads 300 ms after its slide came on screen
  const config = Reveal.getConfig();
  const loaded = [...document.querySelectorAll('.slides iframe[src]')];
  return {
    file: (slide.closest('section[data-file]') || slide).dataset.file || '',
    overflow: slide.scrollHeight > config.height + 2 || slide.scrollWidth > config.width + 2,
    size: slide.scrollWidth + 'x' + slide.scrollHeight,
    strayFrames: loaded.filter((f) => !slide.contains(f)).length,
  };
}"""


# The picker's thumbnails at a 1280 px window: 70 % of the 294x165 they had before 2026-11-28.
THUMB_SIZE = "206x116"

# True (as the time in ms) once every thumbnail shows its slide: a loaded picture, or, where
# the server cannot draw pictures, a live frame whose deck has started.
THUMBS_SHOWN = """() => {
  const thumbs = [...document.querySelectorAll('.thumb')];
  const ready = (thumb) => {
    const image = thumb.querySelector('img');
    if (image) return image.complete && image.naturalWidth > 0;
    const frame = thumb.querySelector('iframe');
    return !!frame && !!frame.contentDocument && frame.contentDocument.documentElement.classList.contains('deck-ready');
  };
  return (document.querySelector('.empty') || (thumbs.length && thumbs.every(ready))) && Math.round(performance.now());
}"""

THUMBS = """() => {
  const thumbs = [...document.querySelectorAll('.thumb')];
  const box = (el) => { const r = el.getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); };
  const live = thumbs.map((t) => t.querySelector('iframe')).filter(Boolean);
  // Inside a picture there is nothing; inside a live frame there must be no player or video.
  const inside = live.reduce((sum, f) => sum + f.contentDocument.querySelectorAll('iframe, video, audio').length, 0);
  return {
    switchedOn: document.getElementById('thumbs').checked,
    visible: thumbs.filter((t) => t.offsetWidth > 0 && getComputedStyle(t).visibility === 'visible').length,
    sizes: [...new Set(thumbs.map(box))],
    pictures: thumbs.filter((t) => t.querySelector('img')).length,
    chapters: [...document.querySelectorAll('h3.chapter')].map((h) => [h.textContent, h.nextElementSibling.querySelectorAll('.thumb').length]),
    live: live.length,
    embedded: inside + document.querySelectorAll('.thumb video, .thumb audio, .thumb iframe iframe').length,
  };
}"""


def chapter_check(page, name, problems, shots):
    """Chapters in the viewer: the bar on the slides, ↑ ↓, and the overview by chapter. A talk
    without chapters must have none of it and keep reveal.js's own overview."""
    data = deck.bundle(name)
    order, titles = data["order"], [c["title"] for c in data["chapters"]]
    chapter_title = lambda c: {x["id"]: x["title"] for x in data["chapters"]}.get(c, "")  # noqa: E731
    place = lambda: page.evaluate("Reveal.getIndices().h")  # noqa: E731  (one slide per file, so h is the place)
    wrong = lambda what: problems.append("chapters: " + what)  # noqa: E731
    if not titles:
        if page.locator(".chrome-chapters, .deck-overview").count():
            wrong("a talk without chapters shows a chapter bar")
        page.keyboard.press("o")
        if not page.evaluate("Reveal.isOverview()") or page.locator(".deck-overview").count():
            wrong("a talk without chapters does not open reveal.js's own overview on O")
        page.keyboard.press("o")
        return
    groups = []  # runs of places: each chapter, and each stretch between chapters
    for i, chapter in enumerate(order):
        if groups and order[groups[-1][0]] == chapter:
            groups[-1].append(i)
        else:
            groups.append([i])
    inside = [g for g in groups if order[g[0]]]

    # Presenting is one line: → at a chapter's last slide goes to the next slide, ← back.
    border = inside[0][-1]
    if border + 1 < len(order):
        # (its steps shown first: with one still hidden, → shows that step and stays, as it should)
        page.evaluate("(n) => { Reveal.slide(n); while (Reveal.nextFragment()) {} }", border)
        page.keyboard.press("ArrowRight")
        if place() != border + 1:
            wrong(f"→ on the last slide of a chapter went to {place() + 1}, not {border + 2}")
        page.keyboard.press("ArrowLeft")
        if place() != border:
            wrong("← did not come back across the chapter's border")
    # Shift+↓ and Shift+↑: the first slide of the next and the previous chapter.
    if len(groups) > 1:
        page.evaluate("(n) => Reveal.slide(n)", groups[0][-1])
        page.keyboard.press("Shift+ArrowDown")
        if place() != groups[1][0]:
            wrong(f"Shift+↓ went to slide {place() + 1}, not to the next chapter's first, {groups[1][0] + 1}")
        page.evaluate("(n) => Reveal.slide(n)", groups[1][-1])
        page.keyboard.press("Shift+ArrowUp")
        if place() != groups[0][0]:
            wrong(f"Shift+↑ went to slide {place() + 1}, not to the previous chapter's first, {groups[0][0] + 1}")

    # The bar, on the second slide of the first chapter that has two (a plain slide in both talks).
    at = next((g[1] for g in inside if len(g) > 1), inside[0][0])
    page.evaluate("(n) => Reveal.slide(n)", at)
    page.wait_for_timeout(150)
    bar = page.evaluate("""() => {
      const bar = document.querySelector('.present .chrome-chapters');
      return bar && {
        shown: getComputedStyle(bar).display !== 'none' && bar.getBoundingClientRect().height > 0,
        titles: [...bar.querySelectorAll('.name')].map((n) => n.textContent),
        current: [...bar.querySelectorAll('.chapter.current .name')].map((n) => n.textContent),
        dots: [...bar.querySelectorAll('.chapter')].map((c) => c.querySelectorAll('.dots i').length),
        marked: [...bar.querySelectorAll('.dots i.current')].map((d) => Number(d.dataset.go)),
        done: [...bar.querySelectorAll('.dots i.done')].map((d) => Number(d.dataset.go)),
      };
    }""")
    if not bar or not bar["shown"]:
        wrong(f"slide {at + 1} shows no chapter bar")
    else:
        if bar["titles"] != titles or bar["current"] != [titles[inside.index(next(g for g in inside if at in g))]]:
            wrong(f"the bar lists {bar['titles']} with {bar['current']} current; the chapters are {titles}")
        if bar["dots"] != [len(g) for g in inside]:
            wrong(f"the bar has {bar['dots']} dots; the chapters have {[len(g) for g in inside]} slides")
        if bar["marked"] != [at] or bar["done"] != [i for g in inside for i in g if i < at]:
            wrong(f"on slide {at + 1} the bar marks {bar['marked']} as current and {bar['done']} as shown")
        fixture.shot(page, "header", clip={"x": 0, "y": 0, "width": 1280, "height": 200})
        target = inside[-1][-1]
        page.locator(f'.present .chrome-chapters i[data-go="{target}"]').click()
        if place() != target:
            wrong(f"a click on the dot of slide {target + 1} went to slide {place() + 1}")
        page.evaluate("(n) => Reveal.slide(n)", at)
        page.locator(".present .chrome-chapters .chapter .name").nth(len(inside) - 1).click()
        if place() != inside[-1][0]:
            wrong(f"a click on the last chapter's title went to slide {place() + 1}, not {inside[-1][0] + 1}")

    # The overview: a row per chapter, in order, the slides of each from left to right.
    page.evaluate("(n) => Reveal.slide(n)", at)
    page.keyboard.press("o")
    seen = page.evaluate("""() => [...document.querySelectorAll('.deck-overview .overview-row')].map((row) => ({
      title: row.querySelector('.overview-title').textContent,
      places: [...row.querySelectorAll('.overview-cell')].map((c) => Number(c.dataset.place)),
      drawn: [...row.querySelectorAll('.overview-cell')].every((c) => c.querySelector('.slides > section .slide-body')),
    }))""")
    if [row["places"] for row in seen] != groups or [row["title"] for row in seen] != [chapter_title(order[g[0]]) for g in groups]:
        wrong(f"the overview's rows are {[(row['title'], row['places']) for row in seen]}")
    if not all(row["drawn"] for row in seen):
        wrong("a slide in the overview is empty")
    marked = lambda: page.evaluate("Number(document.querySelector('.overview-cell.marked').dataset.place)")  # noqa: E731
    current = page.evaluate("[...document.querySelectorAll('.overview-cell.here')].map((c) => Number(c.dataset.place))")
    if seen and (marked() != at or current != [at]):
        wrong(f"the overview opens with {marked()} marked and {current} as the slide on screen, not {at}")
    if shots:
        page.mouse.move(4, 4)
        page.wait_for_timeout(300)
        fixture.shot(page, "overview")
    g = next(i for i, group in enumerate(groups) if at in group)
    row, k = groups[g], groups[g].index(at)
    # → along the row and, from its end, on to the next row; ← back the same way.
    for _ in range(len(row) - 1 - k):
        page.keyboard.press("ArrowRight")
    if marked() != row[-1]:
        wrong(f"→ in the overview ended at {marked()}, not at the row's last slide {row[-1]}")
    if g + 1 < len(groups):
        page.keyboard.press("ArrowRight")
        if marked() != groups[g + 1][0]:
            wrong("→ at the end of a row did not go on to the next row's first slide")
        page.keyboard.press("ArrowLeft")
        if marked() != row[-1]:
            wrong("← at the start of a row did not go back to the row before's last slide")
        # ↓ and ↑ keep the column, or take the row's last slide when it is shorter.
        page.keyboard.press("ArrowDown")
        below = groups[g + 1][min(len(row) - 1, len(groups[g + 1]) - 1)]
        if marked() != below:
            wrong(f"↓ in the overview went to {marked()}, not to {below} in the same column")
        page.keyboard.press("ArrowUp")
        back = row[min(groups[g + 1].index(below), len(row) - 1)]
        if marked() != back:
            wrong(f"↑ in the overview went to {marked()}, not to {back}")
        page.keyboard.press("ArrowDown")
    chosen = marked()
    if place() != at:
        wrong("moving the mark in the overview moved the talk")
    page.keyboard.press("Enter")
    if page.locator(".deck-overview").count() or place() != chosen:
        wrong(f"Enter in the overview did not open slide {chosen + 1}")
    # Esc leaves it with the talk where it was; the control bar's button opens it; a click opens a slide.
    page.keyboard.press("o")
    page.keyboard.press("ArrowLeft")
    page.keyboard.press("Escape")
    if page.locator(".deck-overview").count() or place() != chosen:
        wrong("Esc did not leave the overview with the talk where it was")
    # Esc never opens it, and Q in a talk that is only shown does nothing but leave full screen.
    page.keyboard.press("Escape")
    page.keyboard.press("q")
    page.wait_for_timeout(200)
    if page.locator(".deck-overview").count() or page.evaluate("Reveal.isOverview()") or place() != chosen:
        wrong("Esc opened the overview, or Q did something in a talk that is only shown")
    page.mouse.move(640, 360)
    page.mouse.move(650, 370)
    page.locator('.deck-controls [data-action="overview"]').click()
    if not page.locator(".deck-overview").count():
        wrong("the control bar's overview button did not open the overview")
    else:
        page.locator(f'.overview-cell[data-place="{at}"]').dblclick()
        if page.locator(".deck-overview").count() or place() != at:
            wrong("a double click on a slide in the overview did not open it")


def speaker_check(browser, base, name, problems):
    """The speaker view (the viewer's cockpit, ?present) and the audience's window: keys pressed
    quickly in the speaker view must reach the audience at once, and slides passed over must not
    load their players."""
    context = fixture.offline(browser.new_context(viewport={"width": 1280, "height": 720}))
    # A stand-in for the player, so that the check does not depend on the internet.
    context.route("**/*youtube*/**", lambda route: route.fulfill(content_type="text/html", body="<body style='background:#000'>player</body>"))
    page = context.new_page()
    page.goto(f"{base}presentations/{name}/?audience")
    page.wait_for_selector("html.deck-ready")
    page.evaluate("""() => {
      window.loads = 0;
      new MutationObserver((records) => {
        for (const r of records) if (r.target.tagName === 'IFRAME' && /^https?:/.test(r.target.getAttribute('src') || '')) window.loads += 1;
      }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['src'] });
    }""")
    try:
        speaker = context.new_page()
        speaker.goto(f"{base}presentations/{name}/?present")
        speaker.wait_for_function("window.SlidePresenter && SlidePresenter.state().attached", timeout=10000)
        lead = next(frame for frame in speaker.frames if "relay" in frame.url)
        lead.wait_for_selector("html.deck-ready", timeout=10000)
        speaker.locator(".present-view").focus()
        speaker.wait_for_timeout(800)
        presses = min(15, page.evaluate("Reveal.getTotalSlides()") + 2)
        where = "JSON.stringify([Reveal.getState().indexh, Reveal.getState().indexf])"
        for _ in range(presses):
            speaker.keyboard.press("ArrowRight")
            speaker.wait_for_timeout(55)  # fifteen in about a second
        pressed = time.monotonic()
        target = lead.evaluate(where)
        while page.evaluate(where) != target and time.monotonic() - pressed < 3:
            time.sleep(0.005)
        late = (time.monotonic() - pressed) * 1000
        page.wait_for_timeout(600)
        loads = page.evaluate("window.loads")
        if page.evaluate(where) != lead.evaluate(where) or late > 300:
            problems.append(f"speaker view: after {presses} quick presses the main window was at {page.evaluate(where)} "
                            f"and the speaker view at {lead.evaluate(where)}, {late:.0f} ms after the last press")
        if loads > 1:
            problems.append(f"speaker view: {loads} players were loaded while passing over slides quickly; at most the last slide's should be")
        print(f"  speaker view: {presses} presses in about a second, main window there {late:.0f} ms after the last, {loads} player(s) loaded on the way")
    except Exception as e:
        problems.append("speaker view: " + (str(e).splitlines() or [type(e).__name__ + ", the speaker view did not open as expected"])[0])
    context.close()


def annotate_check(browser, base, name, problems, shots):
    """Marking on a slide while presenting: every tool, the settings, eraser, undo and clear,
    that marks are kept per slide but never saved, and that the main window and the speaker
    view's preview show each other's marks."""
    wrong = lambda what: problems.append("marking: " + what)  # noqa: E731
    status = lambda: subprocess.run(["git", "-C", deck.ROOT, "status", "--porcelain"], capture_output=True, text=True).stdout  # noqa: E731
    before = status()
    context = fixture.offline(browser.new_context(viewport={"width": 1280, "height": 720}))
    context.route("**/*youtube*/**", lambda route: route.fulfill(content_type="text/html", body="<body style='background:#000'>player</body>"))
    page = context.new_page()
    fetched = []
    page.on("request", lambda r: fetched.append(r.url))
    page.on("pageerror", lambda e: problems.append(f"script error while marking: {e}"))
    page.goto(f"{base}presentations/{name}/")
    page.wait_for_selector("html.deck-ready")
    kinds = lambda target=page: target.evaluate("[...document.querySelectorAll('.present > .deck-marks [data-mark]')].map((g) => g.dataset.kind)")  # noqa: E731
    last = "(() => { const p = [...document.querySelectorAll('.present > .deck-marks [data-mark] path:first-child')].pop(); const b = p.getBBox(); " \
           "return { stroke: p.getAttribute('stroke'), width: p.getAttribute('stroke-width'), dash: p.getAttribute('stroke-dasharray'), w: b.width, h: b.height }; })()"

    def drag(mouse, start, end, steps=6):
        mouse.move(*start)
        mouse.down()
        for i in range(1, steps + 1):
            mouse.move(start[0] + (end[0] - start[0]) * i / steps, start[1] + (end[1] - start[1]) * i / steps)
        mouse.up()

    if any("annotate.js" in url for url in fetched):
        wrong("annotate.js was fetched before a tool was asked for")
    # One key per tool; each leaves the mark it should.
    page.keyboard.press("p")
    page.wait_for_function("window.SlideMarks && SlideMarks.active()")
    drag(page.mouse, (300, 300), (460, 380))
    page.keyboard.press("a")
    drag(page.mouse, (520, 300), (700, 380))
    page.keyboard.press("r")
    drag(page.mouse, (200, 450), (400, 560))
    page.keyboard.press("c")
    page.keyboard.down("Shift")
    drag(page.mouse, (600, 440), (760, 500))
    page.keyboard.up("Shift")
    round_ = page.evaluate(last)
    if kinds() != ["pen", "arrow", "rect", "ellipse"] or abs(round_["w"] - round_["h"]) > 2:
        wrong(f"pen, arrow, box and a circle with Shift gave {kinds()}, the last {round_['w']:.0f}x{round_['h']:.0f}")
    # Colour, width and line type apply to the next mark.
    for key in ("2", "]", "]", "]", "]", "d"):
        page.keyboard.press(key)
    drag(page.mouse, (850, 300), (1000, 420))
    styled = page.evaluate(last)
    if (styled["stroke"], styled["width"], bool(styled["dash"])) != ("#ff8a00", "12", True):
        wrong(f"orange, thickest and dashed gave {styled}")
    if shots:
        page.mouse.move(1150, 690)
        page.wait_for_timeout(350)
        fixture.shot(page, "annotate")
    # The laser follows the mouse and leaves nothing.
    page.keyboard.press("l")
    page.mouse.move(400, 200)
    page.mouse.move(500, 240, steps=4)
    if not page.locator(".present > .deck-marks .laser").count() or len(kinds()) != 5:
        wrong("the laser shows no dot, or left a mark")
    # The eraser takes away the mark it touches; U undoes the last step (here the erasing: the box is back); Delete all of the slide's.
    page.keyboard.press("x")
    page.mouse.click(200, 505)
    if kinds() != ["pen", "arrow", "ellipse", "ellipse"]:
        wrong(f"the eraser on the box's edge left {kinds()}")
    page.keyboard.press("u")
    if kinds() != ["pen", "arrow", "rect", "ellipse", "ellipse"]:
        wrong(f"U left {kinds()}")
    # Keys still change slide with a tool in hand; marks stay with their slide.
    page.keyboard.press("ArrowRight")
    there = page.evaluate("Reveal.getIndices().h")
    page.keyboard.press("p")
    if there != 1 or kinds() != [] or not page.evaluate("SlideMarks.active()"):
        wrong(f"→ with a tool active went to slide {there + 1} showing {kinds()}")
    page.keyboard.press("ArrowLeft")
    if kinds() != ["pen", "arrow", "rect", "ellipse", "ellipse"]:
        wrong(f"coming back to the slide shows {kinds()}")
    page.keyboard.press("Delete")
    if kinds() != []:
        wrong(f"Delete left {kinds()}")
    # Esc puts the tool away: the mouse draws no more, and Esc did not open the overview.
    drag(page.mouse, (300, 300), (460, 380))
    page.keyboard.press("Escape")
    drag(page.mouse, (300, 500), (460, 560))
    if page.evaluate("SlideMarks.active()") or kinds() != ["pen"] or page.locator(".deck-overview").count() or page.evaluate("Reveal.isOverview()"):
        wrong("Esc did not just put the tool away")
    # The speaker view (the viewer's cockpit): a box drawn on its preview shows in the audience's window.
    try:
        h = page.evaluate("Reveal.getIndices().h")
        audience = context.new_page()
        audience.goto(f"{base}presentations/{name}/?audience#/{h}")
        audience.wait_for_selector("html.deck-ready")
        speaker = context.new_page()
        speaker.goto(f"{base}presentations/{name}/?present#/{h}")
        speaker.wait_for_function("window.SlidePresenter && SlidePresenter.state().attached", timeout=10000)
        lead = next(frame for frame in speaker.frames if "relay" in frame.url)
        lead.wait_for_selector("html.deck-ready", timeout=10000)
        box = speaker.locator("iframe.pv-now").bounding_box()
        inside = lambda fx, fy: (box["x"] + box["width"] * fx, box["y"] + box["height"] * fy)  # noqa: E731
        speaker.locator(".present-view").focus()
        speaker.keyboard.press("r")
        lead.wait_for_function("window.SlideMarks && SlideMarks.active()")
        drag(speaker.mouse, inside(0.3, 0.3), inside(0.6, 0.6))
        audience.wait_for_function("document.querySelectorAll('.present > .deck-marks [data-mark]').length === 1", timeout=5000)
        if kinds(audience) != ["rect"] or kinds(lead) != ["rect"]:
            wrong(f"after a box drawn in the speaker view the audience has {kinds(audience)} and the preview {kinds(lead)}")
        speaker.close()
        audience.close()
    except Exception as e:
        wrong("the speaker view and the audience's window do not share marks: " + (str(e).splitlines() or [type(e).__name__])[0])
    # Nothing is kept: a reload clears everything, and nothing was written anywhere.
    page.reload()
    page.wait_for_selector("html.deck-ready")
    if page.locator(".deck-marks [data-mark]").count() or page.evaluate("!!window.SlideMarks"):
        wrong("marks survived a reload")
    if status() != before:
        wrong("marking changed files in the repository")
    size = os.path.getsize(os.path.join(deck.APP, "theme", "annotate.js"))
    print(f"  marking: every tool, settings, eraser, undo, clear and the speaker view tried; annotate.js is {size / 1024:.0f} kB, fetched on first use")
    context.close()


def exported_check(browser, name, problems):
    """The single file and its print view (what the PDF is printed from) hold the chapter bar."""
    if not deck.bundle(name)["chapters"]:
        return
    folder = tempfile.mkdtemp(prefix="slide-deck-export-check-")
    try:
        target = os.path.join(folder, "talk.html")
        done = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", name, "--no-posters", "--out", target],
                              capture_output=True, text=True)
        if done.returncode != 0:
            problems.append("chapters: the export failed: " + (done.stderr or done.stdout).strip()[-200:])
            return
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        fixture.offline(page.context)
        page.goto("file://" + target + "#/1")
        page.wait_for_selector("html.deck-ready")
        bars = page.locator(".chrome-chapters").count()
        # The last dot the bar shows: slides outside every chapter have none, wherever they stand.
        goal = page.evaluate("(() => { const dots = [...document.querySelectorAll('.present .chrome-chapters i[data-go]')]; return dots.length ? Number(dots[dots.length - 1].dataset.go) : -1; })()")
        if not bars or goal < 0:
            problems.append("chapters: the exported file has no chapter bar")
        else:
            page.locator(f'.present .chrome-chapters i[data-go="{goal}"]').click()
            if page.evaluate("Reveal.getIndices().h") != goal:
                problems.append("chapters: a dot in the exported file does not go to its slide")
        page.goto("file://" + target + "?print-pdf")
        page.wait_for_selector(".pdf-page", state="attached")
        page.wait_for_timeout(300)
        printed = page.evaluate("[...document.querySelectorAll('.pdf-page .chrome-chapters')].filter((b) => getComputedStyle(b).display !== 'none' && b.querySelector('.dots i.current')).length")
        if not printed:
            problems.append("chapters: the print view, from which the PDF is made, shows no chapter bar")
        numbers = page.evaluate("[...document.querySelectorAll('.pdf-page .chrome-footer .footer-right')].map((f) => f.textContent)")
        # (LiU writes "3/11", the generic theme "3 / 11".) Only where the footer's right slot holds the number:
        # a theme or presentation may put something else there (the pitch theme: its QR code).
        data = deck.bundle(name)
        right = data["footer"].get("right", looks.effective((data["theme"] or {}).get("name") or "generic").get("footer", {}).get("right", "{n} / {total}"))
        if "{n}" in right and (not numbers or not all("".join(text.split()).endswith(f"/{len(numbers)}") for text in numbers)):
            problems.append(f"the print view's footers do not end in the slide's number and the total: {numbers[:3]}")
        page.close()
    finally:
        shutil.rmtree(folder, ignore_errors=True)


def measured_page(browser, base, problems):
    """A page in a fresh context (nothing cached) that counts what it loads from this server."""
    context = fixture.offline(browser.new_context(viewport={"width": 1280, "height": 720}))
    page = context.new_page()
    stats = {"requests": 0, "bytes": 0}
    fixture.count_loads(context, page, stats, lambda url: url.startswith(base))
    page.on("pageerror", lambda e: problems.append(f"script error: {e}"))
    page.on("response", lambda r: problems.append(f"{r.status} for {r.url}")
            if r.status >= 400 and r.url.startswith(base) else None)
    page.on("request", lambda r: problems.append(f"the page itself fetches {r.url}")
            if r.frame == page.main_frame and not r.is_navigation_request()
            and not r.url.startswith((base, "data:", "blob:", "about:")) else None)
    return context, page, stats


def main():
    args = fixture.options(lambda parser: parser.add_argument("presentation"))
    # The tool's examples are walked in a copy of them: its server draws pictures and keeps caches, never in the tool's folder.
    if deck.is_examples():
        copied = tempfile.mkdtemp(prefix="slide-deck-browser-check-")
        atexit.register(shutil.rmtree, copied, True)
        deck.HOME = os.environ["SLIDE_DECK_HOME"] = fixture.examples_copy(copied)
    try:
        deck.load(args.presentation)
        expected = len(deck.slide_files(args.presentation, everything=False))
    except deck.DeckError as e:
        sys.exit(f"error: {e}")

    server = subprocess.Popen(
        [sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "serve.py"), "--no-open", "--port", "8790"],
        stdout=subprocess.PIPE, text=True, preexec_fn=fixture._die_with_parent if sys.platform.startswith("linux") else None)
    fixture.SERVERS.append(server)  # (stopped at exit by fixture)
    problems = []
    first = server.stdout.readline()
    if " at " not in first:
        sys.exit("error: the server did not start (has ./install been run?)")
    base = first.split(" at ", 1)[1].split()[0]
    with sync_playwright() as p:
        try:
            browser = p.chromium.launch()
        except Exception as e:
            if "Executable doesn't exist" not in str(e):
                raise
            sys.exit(f"error: Playwright's Chromium is not installed for {deck.PLAYWRIGHT}; run\n"
                     f"  uv run --with {deck.PLAYWRIGHT} playwright install chromium")

        # The picker, twice: the first visit lets the server draw any missing picture of a
        # slide, the second is measured, so the numbers are those of an ordinary visit.
        for measured in (False, True):
            context, page, stats = measured_page(browser, base, problems)
            page.add_init_script(fixture.LIST_VIEW)  # (the List's rows; Grid is the default)
            page.goto(base)
            page.wait_for_selector("table.talks, .empty")
            listed = page.evaluate("Math.round(performance.now())")
            # (Nothing is unfolded at the start since library audit item 2: the first talk's slides are asked for by its ⋯.)
            if page.locator("tr.talk").count():
                page.locator("tr.talk .row-more").first.click()
                page.locator(".row-menu button", has_text="Show its slides").click()
            try:
                ready = page.wait_for_function(THUMBS_SHOWN, timeout=60000).json_value()
            except Exception:
                problems.append("picker: the thumbnails did not all appear within a minute")
                ready = 0
            page.wait_for_load_state("networkidle")
            if measured:
                # The list holds every talk; the one unfolded shows its slides.
                seen = page.evaluate(THUMBS)
                rows = page.evaluate("[...document.querySelectorAll('tr.talk')].map((r) => r.dataset.name)")
                opened = page.evaluate("(document.querySelector('tr.talk.open') || { dataset: {} }).dataset.name || ''")
                if sorted(rows) != sorted(d["name"] for d in deck.library()[0] if not d["archived"]):
                    problems.append(f"picker: the list holds {rows}")
                shown = deck.describe(opened) if opened else {"slides": [], "chapters": []}
                slides = len(shown["slides"])
                if not opened or not seen["switchedOn"] or seen["visible"] != slides:
                    problems.append(f"picker: {seen['visible']} of the {slides} thumbnails of the open talk '{opened}' are visible on a first visit")
                if seen["sizes"] != [THUMB_SIZE]:
                    problems.append(f"picker: thumbnails are {seen['sizes']}, expected only {THUMB_SIZE}")
                # (A slide in a chapter of a chapter is listed as "Outer › Inner"; the page groups by the outer one.)
                grouped = [[title, sum(1 for s in shown["slides"] if s["chapter"].split(" › ")[0] == title)] for title in shown.get("chapters", [])]
                if seen["chapters"] != grouped:
                    problems.append(f"picker: thumbnails are grouped as {seen['chapters']}, the chapters are {grouped}")
                if seen["embedded"]:
                    problems.append(f"picker: {seen['embedded']} frame or video element(s) inside the thumbnails")
                how = (f"{seen['pictures']} pictures" if not seen["live"]
                       else f"{seen['pictures']} pictures and {seen['live']} live frames")
                print(f"  picker: {stats['requests']} requests, {stats['bytes'] / 1024:.0f} kB, {len(rows)} talks listed after about "
                      f"{listed} ms, the {seen['visible']} thumbnails of the open talk ({how}, {THUMB_SIZE}) shown after {ready} ms")
            context.close()

        # What a thumbnail is drawn from: the slide alone, with no player, video or frame.
        context, page, stats = measured_page(browser, base, problems)
        for n in range(1, expected + 1):
            page.goto(f"{base}presentations/{args.presentation}/?thumb={n}")
            try:
                page.wait_for_selector("html.deck-ready", timeout=15000)
            except Exception:
                problems.append(f"thumbnail of slide {n}: the slide did not start")
                continue
            embedded = page.evaluate("document.querySelectorAll('iframe, video, audio, [data-background-video], [data-background-iframe]').length")
            if embedded:
                problems.append(f"thumbnail of slide {n}: {embedded} frame or video element(s) in it")
        context.close()

        context, page, stats = measured_page(browser, base, problems)
        page.goto(f"{base}presentations/{args.presentation}/")
        try:
            page.wait_for_selector("html.deck-ready", timeout=15000)
        except Exception:
            problems.append("the deck did not start: " + " ".join(page.inner_text("body").split())[:200])
        else:
            ready = page.evaluate("Math.round(window.deckReadyAt)")
            page.wait_for_timeout(300)
            print(f"  deck: {stats['requests']} requests, {stats['bytes'] / 1024:.0f} kB from this computer, "
                  f"first slide after {ready} ms (an embedded player's own traffic not counted)")
            page.evaluate("Reveal.configure({ transition: 'none' })")  # measure slides at rest
            total = page.evaluate("Reveal.getSlides().length")
            if total != expected:
                problems.append(f"slides/ holds {expected} slide files but the page shows {total} slides")
            for i in range(total):
                seen = page.evaluate(WALK, i)
                label = f"slide {i + 1} ({seen['file'] or '?'})"
                if seen["overflow"]:
                    problems.append(f"{label}: content is {seen['size']}, larger than the 1280x720 slide")
                if seen["strayFrames"]:
                    problems.append(f"{label}: {seen['strayFrames']} embedded frame(s) loaded on other slides")
                fixture.shot(page, f"{i + 1:02d}")
            print(f"  browser: walked {total} slide(s)" + (f", screenshots in {args.shots}" if args.shots else ""))
            page.evaluate("Reveal.slide(0)")
            chapter_check(page, args.presentation, problems, args.shots)
        context.close()
        speaker_check(browser, base, args.presentation, problems)
        annotate_check(browser, base, args.presentation, problems, args.shots)
        exported_check(browser, args.presentation, problems)
        browser.close()
    for problem in dict.fromkeys(problems):
        print(f"  ! {problem}")
    if not problems:
        print("  browser: no problems found")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
