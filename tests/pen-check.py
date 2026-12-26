#!/usr/bin/env python3
"""The Pen's undo and redo in the presenter view (2026-12-01), on a copy of the fixture: two strokes
drawn on the slide on show reach the audience's window; Ctrl+Z takes the last away there too, Ctrl+Y
brings it back; clearing the slide is one step that Ctrl+Z undoes whole. The Pen's tools have a row
of their own under the slide on show, always in sight, in every shape of window. Shift with the pen
(2026-12-22): a straight segment from where Shift went down to the pointer, level or upright within 3 degrees; let go,
it is fixed and freehand goes on from its end, without a jump after a snapped one; several in one stroke; held from the
start, one straight line; the laser and the eraser ignore it; the Comments panel's pen does the same.

usage: uv run --with playwright==1.64.1 python -B tests/pen-check.py [--shots DIR]
"""
import os
import re
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def straight(page, audience):
    """Shift with the pen in hand, on the presenter view's slide: the stroke under way read there, a finished one in the
    audience's window."""
    box = page.locator(".pv-now").bounding_box()
    at = lambda x, y: (box["x"] + x / 1280 * box["width"], box["y"] + y / 720 * box["height"])  # noqa: E731
    marks = ".reveal .slides section.present .deck-marks [data-mark]"
    count = lambda: audience.locator(marks).count()  # noqa: E731
    path = f"[...document.querySelectorAll('{marks}')].pop().querySelector('path').getAttribute('d')"
    drawing = next(f for f in page.frames if "relay" in f.url)
    live = lambda: drawing.evaluate(path)  # noqa: E731
    pairs = lambda d: [(float(x), float(y)) for x, y in re.findall(r"(-?[\d.]+) (-?[\d.]+)", d)]  # noqa: E731
    # (Firefox floors a pointer to whole screen px, on the page and again in the slide's frame: up to 3.2 of the slide's px here.)
    near = lambda p, x, y: abs(p[0] - x) < 4 and abs(p[1] - y) < 4  # noqa: E731

    def stroke(*steps):
        """steps: (x, y) moves, "shift" and "free" the key down and up. Returns the path as the audience has it, and the
        path shown in the presenter view after each step."""
        had, down, seen = count(), False, []
        for step in steps:
            if isinstance(step, str):
                (page.keyboard.down if step == "shift" else page.keyboard.up)("Shift")
                page.wait_for_timeout(50)
            else:
                page.mouse.move(*at(*step), steps=6 if down else 1)
                if not down:
                    page.mouse.down()
                    down = True
            seen.append(live() if down else "")
        page.mouse.up()
        page.keyboard.up("Shift")
        audience.wait_for_function(f"document.querySelectorAll('{marks}').length === {had + 1}", timeout=5000)
        return audience.evaluate(path), seen

    # Every point a path goes through or bends at, and what of a path is a straight run between two places.
    def runs(d, x0, y0, x1, y1):
        """Whether the path passes exactly straight from near (x0, y0) to near (x1, y1): both ends on it, and every
        point named between them on the line."""
        p = pairs(d)
        j = next((k for k in range(len(p) - 1, -1, -1) if near(p[k], x1, y1)), None)
        i = j is not None and next((k for k in range(j - 1, -1, -1) if near(p[k], x0, y0)), None)  # (the last point near the start: a freehand point may come near it first)
        if i is None or j is None or j <= i:
            return False
        (ax, ay), (bx, by) = p[i], p[j]
        long = ((bx - ax) ** 2 + (by - ay) ** 2) ** 0.5
        return all(abs((bx - ax) * (q[1] - ay) - (by - ay) * (q[0] - ax)) / long < 3 for q in p[i:j + 1])

    # Freehand, a segment, freehand, a second segment, the pointer up with Shift held.
    d, seen = stroke((300, 100), (340, 60), (420, 160), "shift", (700, 300), (800, 200), "free", (860, 280), (900, 260), "shift", (1000, 400))
    before, pressed, during, fixed, after = seen[2], seen[3], seen[5], seen[6], seen[8]
    kept = before[:before.rindex(" L")]
    expect(len(pairs(before)) > 10 and pressed.startswith(kept) and during.startswith(kept) and d.startswith(kept),
           f"Shift pressed: the freehand part stays as it is: {before} / {during}")
    expect(runs(during, 420, 160, 800, 200) and not any(near(q, 700, 300) for q in pairs(during)), f"a straight segment from there follows the pointer: {during}")
    expect(runs(fixed, 420, 160, 800, 200) and near(pairs(fixed)[-1], 800, 200), f"Shift let go: the segment is fixed: {fixed}")
    expect(runs(after, 420, 160, 800, 200) and near(pairs(after)[-1], 900, 260) and any(near(q, 860, 280) for q in pairs(after)),
           f"and freehand goes on from its end: {after}")
    expect(runs(d, 420, 160, 800, 200) and runs(d, 900, 260, 1000, 400) and near(pairs(d)[-1], 1000, 400) and d == seen[-1],
           f"a second segment in the same stroke, ending where the pointer went up: {d}")
    fixture_shot(page, "pen-segment.png")
    # Shift from the start, let go on the way; and a snapped end 14 off the pointer: no jump, and back under the pointer.
    d, seen = stroke((200, 350), "shift", (600, 364), "free", (604, 366), (760, 420))
    p = pairs(d)
    snapped = pairs(seen[2])
    expect(len(snapped) == 2 and near(snapped[0], 200, 350) and snapped[0][1] == snapped[1][1], f"Shift from the start: one straight line: {seen[2]}")
    # (points along the path, at most: a step of the pointer's own 27 or so; a jump would be 14 down at one place)
    rest = [q for q in p if q[0] >= snapped[1][0] - 0.1]
    steps = [(b[1] - a[1]) - (b[0] - a[0]) * 54 / 156 for a, b in zip(rest, rest[1:])]
    expect(near(p[-1], 760, 420) and abs(pairs(seen[4])[-1][1] - 350) < 5 and max(steps) < 9, f"after a snapped segment the freehand starts at its end and eases back under the pointer: {seen[4]} / {d}")
    d, seen = stroke((200, 600), (300, 640), "shift", "free", (400, 600))
    plain, _ = stroke((200, 600), (300, 640), (400, 600))
    expect(d == plain, f"Shift only pressed and let go leaves no trace: {d} / {plain}")
    # Snapping: 2 degrees is, 5 is not (tan 2 = 0.035, tan 5 = 0.087).
    p = pairs(stroke("shift", (200, 450), (700, 467.5))[0])
    expect(len(p) == 2 and p[0][1] == p[1][1] and abs(p[1][0] - 700) < 3, f"2 degrees from level is exactly level: {p}")
    p = pairs(stroke("shift", (200, 560), (700, 603.7))[0])
    expect(len(p) == 2 and abs(p[1][0] - 700) < 4.5 and abs(p[1][1] - 603.7) < 4.5, f"5 degrees is not: {p}")
    p = pairs(stroke("shift", (1000, 150), (1014, 550))[0])
    expect(len(p) == 2 and p[0][0] == p[1][0] and abs(p[1][1] - 550) < 3, f"2 degrees from upright is exactly upright: {p}")
    p = pairs(stroke("shift", (1080, 150), (1115, 550))[0])
    expect(len(p) == 2 and abs(p[1][0] - 1115) < 4.5 and abs(p[1][1] - 550) < 4.5, f"5 degrees is not: {p}")
    p = pairs(stroke("shift", (1200, 300))[0])
    expect(len(p) == 2 and abs(p[1][0] - p[0][0]) < 0.2 and p[0][1] == p[1][1], f"a click with Shift is a dot: {p}")

    # The laser leaves nothing, and the eraser takes what it passes over, Shift or not: a line itself, never what it encloses.
    drawn = count()
    page.mouse.move(*at(400, 220))
    page.mouse.down()
    for spot in ((400, 640), (900, 640), (900, 220)):
        page.mouse.move(*at(*spot), steps=8)
    page.mouse.up()
    audience.wait_for_function(f"document.querySelectorAll('{marks}').length === {drawn + 1}", timeout=5000)
    had = count()
    page.click('[data-tool="laser"]')
    page.keyboard.down("Shift")
    page.mouse.move(*at(300, 250))
    page.mouse.down()
    page.mouse.move(*at(500, 300), steps=5)
    page.mouse.up()
    page.wait_for_timeout(200)
    expect(count() == had, "the laser ignores Shift")
    page.click('[data-tool="eraser"]')
    page.wait_for_function("SlidePresenter.state().marking.tool === 'eraser'", timeout=5000)
    paths = lambda: audience.evaluate(f"[...document.querySelectorAll('{marks}')].map((m) => m.querySelector('path').getAttribute('d'))")  # noqa: E731
    before = paths()
    page.mouse.move(*at(800, 560))  # (inside the last stroke, a U; and over none)
    page.mouse.down()
    page.mouse.move(*at(860, 610), steps=8)
    page.mouse.up()
    page.wait_for_timeout(300)
    expect(count() == had, f"the eraser inside a curve takes nothing: {had} before, {count()} after")
    page.mouse.move(*at(800, 655))
    page.mouse.down()
    page.mouse.move(*at(805, 652), steps=3)  # (beside its line, within a finger's reach)
    page.mouse.up()
    page.keyboard.up("Shift")
    try:
        audience.wait_for_function(f"document.querySelectorAll('{marks}').length === {had - 1}", timeout=5000)
        expect(True, "")
    except Exception:  # noqa: BLE001
        expect(False, f"the eraser with Shift took {[d for d in before if d not in paths()]}, not the one it passed over")
    page.click('[data-tool="eraser"]')


def finger(context, page, a, b, steps=10):
    """One finger from a to b on the page, as a touch screen says it (Chromium's own touch events)."""
    cdp = context.new_cdp_session(page)
    say = lambda kind, at: cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": at[0], "y": at[1], "id": 1}] if at else []})  # noqa: E731
    say("touchStart", a)
    for k in range(1, steps + 1):
        if a != b:
            say("touchMove", (a[0] + (b[0] - a[0]) * k / steps, a[1] + (b[1] - a[1]) * k / steps))
            page.wait_for_timeout(16)
    say("touchEnd", None)
    page.wait_for_timeout(400)
    cdp.detach()


def touching(s):
    """A finger with a tool in hand draws and neither swipes nor taps on; without one the same drag changes slide. In the
    presenter view, the audience's window, a talk only shown, and Read on a phone. Only Chromium lets a check drag a finger
    (its CDP session): in Firefox the drags are left out, and the sizes, the strip and its popups on a phone are looked at."""
    fingers = s.kind == "chromium"
    page = s.new_page(viewport=(1366, 768), has_touch=True)
    context = page.context
    s.goto("/presentations/check/?present#/2", ".pv-say:not([hidden]) button", page=page)
    with context.expect_page() as opened:
        page.locator(".pv-say button.pv-main").click()
    audience = opened.value
    audience.wait_for_selector("html.deck-ready")
    page.wait_for_function("SlidePresenter.state().attached && SlidePresenter.state().n === 3")
    drawing = next(f for f in page.frames if "relay" in f.url)
    box = page.locator(".pv-now").bounding_box()
    marks = ".reveal .slides section.present .deck-marks [data-mark]"

    def tried(name, where, frame, area, tool, away):
        """The same drag, to the left and up, for every tool, then a tap; then without a tool. frame: the window's page with the slide."""
        if not fingers:
            return
        here = lambda: frame.evaluate("Reveal.getIndices().h")  # noqa: E731
        at = lambda x, y: (area["x"] + area["width"] * x, area["y"] + area["height"] * y)  # noqa: E731
        start, wrong = here(), []
        for k, kind in enumerate(("pen", "arrow", "rect", "ellipse", "laser", "eraser")):
            tool(kind)
            frame.wait_for_function(f"document.documentElement.dataset.markTool === '{kind}'")
            finger(context, where, at(0.7, 0.35), at(0.3, 0.45))
            want = {"pen": 1, "arrow": 3, "rect": 4}.get(kind, 5)  # (the pen's tap below is a dot)
            if here() != start or (kind != "eraser" and frame.locator(marks).count() != want):
                wrong.append((kind, here(), frame.locator(marks).count()))
            finger(context, where, at(0.5, 0.7), at(0.5, 0.7))
            if here() != start:
                wrong.append((kind, "tap", here()))
        expect(not wrong, f"{name}: a finger with a tool in hand draws, once, on the same slide: {wrong}")
        away()
        frame.wait_for_function("!document.documentElement.classList.contains('marking')")
        finger(context, where, at(0.7, 0.35), at(0.3, 0.45))
        try:
            frame.wait_for_function(f"Reveal.getIndices().h === {start + 1}", timeout=3000)
            on = True
        except Exception:  # noqa: BLE001
            on = False
        expect(on, f"{name}: with no tool the same drag changes slide: {start}, {here()}")

    def held(kind):
        page.wait_for_function("getComputedStyle(document.querySelector('.pv-pen')).visibility === 'visible'")
        page.locator(f'.pv-pen [data-tool="{kind}"]').click()

    page.mouse.move(box["x"] + 300, box["y"] + 200)
    sizes = page.evaluate("[...document.querySelectorAll('.pv-pen [data-tool]')].filter((b) => b.offsetParent).map((b) => { const r = b.getBoundingClientRect(); return [r.width, r.height, r.top]; })")
    tray, slide = page.locator(".pv-pen").bounding_box(), box
    expect(len(sizes) == 14 and all(w >= 40 and h >= 40 for w, h, _ in sizes) and len({t for _, _, t in sizes}) == 1 and tray["height"] <= slide["height"] * 0.12,
           f"the pen's tools take a finger, in one row: {sizes}, {tray}")
    expect(page.locator('.pv-pen [data-tool="undo"]').is_disabled() and page.locator('.pv-pen [data-tool="redo"]').is_disabled(), "with nothing drawn Undo and Redo are greyed alike")
    tried("the presenter view", page, drawing, box, held, lambda: page.locator('.pv-pen [data-tool="eraser"]').click())
    expect(not fingers or audience.evaluate("Reveal.getIndices().h") == 3, "the audience's window followed that one swipe, and no other")
    KEYS = {"pen": "p", "arrow": "a", "rect": "r", "ellipse": "c", "laser": "l", "eraser": "x"}
    whole = {"x": 0, "y": 0, **audience.evaluate("({ width: innerWidth, height: innerHeight })")}
    tried("the audience's window", audience, audience, whole, lambda kind: audience.keyboard.press(KEYS[kind]), lambda: audience.keyboard.press("Escape"))
    # A talk only shown: the strip's sizes too.
    alone = s.new_page(viewport=(1280, 720), has_touch=True)
    context = alone.context
    s.goto("/presentations/check/#/2", "html.deck-ready", page=alone)
    whole = {"x": 0, "y": 0, "width": 1280, "height": 720}
    tried("a presentation only shown", alone, alone, whole, lambda kind: alone.keyboard.press(KEYS[kind]), lambda: alone.keyboard.press("Escape"))
    alone.keyboard.press("p")
    corner(alone)
    small = alone.evaluate("""(() => { const strip = document.querySelector('.deck-annotate'), out = [];
      for (const b of [...strip.querySelectorAll('button')].filter((x) => x.offsetParent)) { const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        for (const [dx, dy] of [[-19, 0], [19, 0], [0, -19], [0, 19]]) { const hit = document.elementFromPoint(x + dx, y + dy); if (!hit || hit.closest('button') !== b) out.push([b.title.slice(0, 20), dx, dy]); } }
      return out; })()""")
    room = alone.locator(".deck-annotate").bounding_box()
    expect(not small and room["height"] <= 56, f"the strip's buttons take a finger, 40 px round each: {small}, {room}")
    fixture_shot(alone, "pen-strip.png")
    # Read on a phone, whose cards are swiped by a handler of its own.
    phone = s.new_page(viewport=(390, 844), has_touch=True, **({"is_mobile": True} if fingers else {}))  # (Firefox has no is_mobile)
    context = phone.context
    s.goto("/presentations/check/?read#/2", "html.deck-ready.st-phone", page=phone)
    phone.keyboard.press("p")
    phone.wait_for_function("document.documentElement.classList.contains('marking')")
    spot = phone.locator(".reveal .slides section.present").bounding_box()
    path = ((spot["x"] + spot["width"] * 0.8, spot["y"] + spot["height"] * 0.2), (spot["x"] + spot["width"] * 0.2, spot["y"] + spot["height"] * 0.3))
    phone.wait_for_timeout(400)
    phone.locator(".deck-annotate .deck-fold").tap()
    phone.wait_for_timeout(400)
    room = phone.locator(".deck-annotate").bounding_box()
    inside = phone.evaluate("[...document.querySelectorAll('.deck-annotate button')].filter((b) => b.offsetParent).map((b) => { const r = b.getBoundingClientRect(); return [b.dataset.tool, r.left, r.right, r.height]; })")
    expect(room["height"] <= 56 and room["x"] >= 0 and all(a >= 0 and b <= 390 and h >= 44 for _, a, b, h in inside) and [x[0] for x in inside] == ["pen", "eraser", "stroke", "undo", "more", "fold"],
           f"on a phone the strip is one row, all of it on the screen: {room}, {inside}")
    phone.locator(".deck-annotate .more").tap()
    on_screen(phone, "what the bar folds away, on a phone")
    fixture_shot(phone, "pen-phone-more.png")
    more = phone.evaluate("[...document.querySelectorAll('.sd-menu [data-tool]')].map((b) => b.dataset.tool)")
    cut = phone.evaluate("(() => { const p = document.querySelector('.sd-menu').getBoundingClientRect(); return [...document.querySelectorAll('.sd-menu [data-tool]')].filter((b) => { const r = b.getBoundingClientRect(); return r.left < p.left || r.right > p.right || r.bottom > p.bottom; }).map((b) => b.dataset.tool); })()")
    expect(cut == [], f"every button of that popup is inside it: {cut}")
    phone.locator('.sd-menu [data-tool="ellipse"]').tap()
    ringed = phone.evaluate("[SlideMarks.state().tool, document.querySelectorAll('.sd-menu, .mk-pop').length, [...document.querySelectorAll('.deck-annotate button.on')].filter((b) => b.offsetParent).map((b) => b.dataset.tool)]")
    expect(more == ["laser", "arrow", "rect", "ellipse", "number", "colour-0", "colour-4", "colour-5", "redo", "clear"], f"what does not fit is behind the three dots, in the bar's order: {more}")
    phone.locator(".deck-annotate .stroke").tap()
    six = phone.locator(".mk-pop .mk-swatch").count()
    on_screen(phone, "the stroke's popup on a phone")
    fixture_shot(phone, "pen-phone-popup.png")
    phone.locator('.mk-pop [data-tool="colour-3"]').tap()
    phone.locator(".deck-annotate .pen").tap()
    expect(ringed == ["ellipse", 0, ["ellipse"]] and six == 6 and phone.evaluate("SlideMarks.state().colour") == 3, f"a tool taken from there is on the bar while it is in hand, and all six colours are in the stroke's popup: {ringed}, {six}")
    fixture_shot(phone, "pen-phone.png")
    if not fingers:
        return
    finger(context, phone, *path)
    drew, stayed = phone.locator(marks).count(), phone.evaluate("Reveal.getIndices().h")
    phone.keyboard.press("Escape")
    phone.wait_for_function("!document.documentElement.classList.contains('marking')")
    finger(context, phone, *path)
    phone.wait_for_timeout(600)
    expect(drew == 1 and stayed == 2 and phone.evaluate("Reveal.getIndices().h") == 3, f"Read on a phone: drew {drew} on slide {stayed + 1}; without the pen the swipe goes on: {phone.evaluate('Reveal.getIndices().h') + 1}")


def draw(window, area, x, y):
    window.mouse.move(area["x"] + area["width"] * x, area["y"] + area["height"] * y)
    window.mouse.down()
    window.mouse.move(area["x"] + area["width"] * (x + 0.1), area["y"] + area["height"] * (y + 0.1), steps=4)
    window.mouse.up()


def numbered(page, audience):
    """The numbered marker: 1, 2, 3 by presses, a number used again after Undo, one with a pointer line by a drag, the audience's."""
    page.locator('.pv-pen [data-tool="clear"]').click()
    page.locator(".present-view").focus()
    page.keyboard.press("n")
    page.wait_for_function("SlidePresenter.state().marking.tool === 'number'")
    page.keyboard.press("1")
    box = page.locator(".pv-now").bounding_box()
    at = lambda x, y: (box["x"] + x * box["width"] / 1280, box["y"] + y * box["height"] / 720)  # noqa: E731
    look = """[...document.querySelectorAll('.reveal .slides section.present .deck-marks [data-kind="number"]')].map((g) => { const c = g.querySelector('circle'), t = g.querySelector('text');
      return [t.textContent, Math.round(+c.getAttribute('cx')), Math.round(+c.getAttribute('cy')), +c.getAttribute('r'), c.getAttribute('fill'), t.getAttribute('fill'), g.querySelector('path').getAttribute('d')]; })"""

    def there(n):
        audience.wait_for_function(f"document.querySelectorAll('.reveal .slides section.present .deck-marks [data-kind=\"number\"]').length === {n}", timeout=5000)
        page.wait_for_timeout(150)
        return audience.evaluate(look)
    for x in (300, 500, 700):
        page.mouse.click(*at(x, 300))
    three = there(3)
    page.keyboard.press("Control+z")
    there(2)
    page.keyboard.press("3")  # (yellow: dark figures)
    page.wait_for_function("SlidePresenter.state().marking.colour === 2")
    page.mouse.click(*at(700, 420))
    again = there(3)
    expect([m[0] for m in three] == ["1", "2", "3"] and all(abs(m[1] - x) < 3 and m[3] >= 22 and m[4:] == ["#e5193c", "#ffffff", ""] for m, x in zip(three, (300, 500, 700)))
           and again[2][0] == "3" and again[2][4:6] == ["#ffd400", "#111317"], f"three presses are 1 2 3 in the audience's window, and after Undo 3 is given again: {three}, {again}")
    page.mouse.move(*at(900, 200))
    page.mouse.down()
    page.mouse.move(*at(1000, 290), steps=4)
    page.keyboard.down("Shift")
    page.mouse.move(*at(1100, 390), steps=4)
    page.mouse.up()
    page.keyboard.up("Shift")
    dragged = there(4)[3]
    ends = [float(v) for v in re.findall(r"-?[\d.]+", dragged[6])][:4]
    expect(dragged[0] == "4" and abs(dragged[1] - 900) < 4 and len(ends) == 4 and abs((ends[2] - dragged[1]) - (ends[3] - dragged[2])) < 3 and ends[2] > 1050 and ends[0] > 910,
           f"a drag gives a number with a line to what it points at, at 45 degrees with Shift: {dragged}")
    fixture_shot(page, "pen-numbers.png")
    page.keyboard.press("x")
    page.wait_for_function("SlidePresenter.state().marking.tool === 'eraser'")
    page.mouse.click(*at(500, 300))
    left = [m[0] for m in there(3)]
    page.keyboard.press("n")
    page.wait_for_function("SlidePresenter.state().marking.tool === 'number'")
    page.mouse.click(*at(500, 500))
    more = [m[0] for m in there(4)]
    page.locator('.pv-pen [data-tool="clear"]').click()
    there(0)
    page.mouse.click(*at(500, 500))
    anew = [m[0] for m in there(1)]
    expect(left == ["1", "3", "4"] and more == ["1", "3", "4", "5"] and anew == ["1"], f"the eraser takes one, the others keep their numbers; after Clear all it is 1 again: {left}, {more}, {anew}")
    page.locator('.pv-pen [data-tool="clear"]').click()
    there(0)
    page.keyboard.press("1")
    page.keyboard.press("Escape")
    page.wait_for_function("!SlidePresenter.state().marking.tool")


def badge(page, audience):
    """The filmstrip's pen badge: with a slide's first mark, gone with its last (undo, the eraser, Clear all), never the audience's."""
    page.locator(".present-view").focus()
    look = lambda: page.evaluate("""[...document.querySelectorAll('.pv-film-marks')].map((b, i) => [i, b]).filter(([, b]) => b.offsetWidth).map(([i]) => i)""")  # noqa: E731
    here = page.evaluate("[...document.querySelectorAll('.pv-film')].findIndex((f) => f.classList.contains('current'))")
    box = page.locator(".pv-now").bounding_box()
    at = lambda x, y: (box["x"] + x * box["width"] / 1280, box["y"] + y * box["height"] / 720)  # noqa: E731
    start = look()
    page.keyboard.press("n")
    page.wait_for_function("SlidePresenter.state().marking.tool === 'number'")
    seen = {}

    def step(name, act, want):
        act()
        fixture.until(lambda: look() == want, 3)
        seen[name] = look() == want
    place = lambda: page.mouse.click(*at(640, 600))  # noqa: E731
    step("a mark", place, [here])
    fixture_shot(page, "pen-badge.png")
    film = page.locator(".pv-film-marks").nth(here)
    where = page.evaluate("(b) => { const r = b.getBoundingClientRect(), f = b.parentElement.getBoundingClientRect(); return [f.right - r.right, r.top - f.top, b.title]; }", film.element_handle())
    step("undone", lambda: page.keyboard.press("Control+z"), [])
    step("redone", lambda: page.keyboard.press("Control+y"), [here])
    page.keyboard.press("x")
    page.wait_for_function("SlidePresenter.state().marking.tool === 'eraser'")
    step("erased", place, [])
    page.keyboard.press("n")
    page.wait_for_function("SlidePresenter.state().marking.tool === 'number'")
    step("again", place, [here])
    page.keyboard.press("Escape")
    page.keyboard.press("o")
    now = page.frame_locator(".pv-now")
    now.locator(".overview-cell").first.wait_for()
    grid = now.locator('.overview-cell .deck-marks [data-kind="number"]').count()
    page.keyboard.press("o")
    step("cleared", lambda: page.locator('.pv-pen [data-tool="clear"]').click(), [])
    expect(start == [] and all(seen.values()) and 0 <= where[0] < 8 and 0 <= where[1] < 8 and where[2] == "Has marks from this run", f"the filmstrip's pen badge comes and goes with the slide's marks: {start}, {seen}, {where}")
    expect(grid == 1 and audience.locator(".pv-film-marks").count() == 0, f"the overview shows the mark on its slide, the audience's window no badge: {grid}")


def corner(page):
    """A presentation in one window: the bar folded to a button by default, unfolded and folded, out of the way of a stroke,
    and Esc one layer at a time. Leaves the pen in hand and the bar unfolded."""
    handle, strip = page.locator(".deck-annotate .deck-fold"), page.locator(".deck-annotate")
    page.wait_for_selector(".deck-annotate.active.folded")
    page.wait_for_timeout(400)
    small, look = strip.bounding_box(), handle.get_attribute("data-icon")
    fixture_shot(page, "pen-corner.png")
    at = [small["x"] + small["width"] / 2, small["y"] + small["height"] / 2]
    # A stroke begun beside it runs on where it sits: it is out of sight meanwhile, and back when the stroke ends.
    n = page.evaluate("SlideMarks.state().marks.length")
    seen = lambda: strip.evaluate("(e) => getComputedStyle(e).opacity + getComputedStyle(e).visibility")  # noqa: E731
    page.mouse.move(at[0] - 200, at[1])
    page.mouse.down()
    page.mouse.move(at[0], at[1], steps=6)
    page.wait_for_timeout(250)
    during = seen()
    page.mouse.move(at[0] + 10, at[1] + 40, steps=3)
    page.mouse.up()
    page.wait_for_timeout(400)
    after = [seen(), page.evaluate("SlideMarks.state().marks.length") - n]
    page.keyboard.press("Control+z")
    handle.click()
    page.wait_for_timeout(300)
    wide = strip.bounding_box()
    expect(small["width"] < 52 and small["height"] < 52 and look == "pen" and during == "0hidden" and after == ["1visible", 1] and wide["width"] > 400 and not handle.is_visible(),
           f"the bar is a small button until it is pressed, away while a stroke is drawn: {small}, {look}, {during}, {after}, {wide}")
    # Remembered: put away and taken again it is unfolded still; folded by its own button it stays so.
    page.keyboard.press("Escape")
    page.keyboard.press("p")
    page.wait_for_selector(".deck-annotate.active:not(.folded)")
    page.locator('.deck-annotate [data-tool="fold"]').click()
    page.keyboard.press("Escape")
    page.keyboard.press("a")
    page.wait_for_selector('.deck-annotate.active.folded .deck-fold[data-icon="arrow"]')
    handle.click()
    # Esc: the popup, then the tool, then what lies under them (here the help, opened before the tool was taken).
    page.keyboard.press("Escape")
    page.evaluate("Reveal.toggleHelp()")
    page.wait_for_selector(".r-overlay")
    page.evaluate("SlideMarks.act('tool', 'pen')")
    page.locator('.deck-annotate [data-tool="stroke"]').evaluate("(b) => b.click()")
    order = []
    for _ in range(3):
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)
        order.append(page.evaluate("[document.querySelectorAll('.mk-pop').length, SlideMarks.active(), document.querySelectorAll('.r-overlay').length]"))
    expect(order == [[0, True, 1], [0, False, 1], [0, False, 0]], f"Esc: the popup, then the tool, then the help: {order}")
    # A press on the tool in hand puts it away too.
    page.keyboard.press("p")
    page.wait_for_timeout(400)
    page.locator('.deck-annotate [data-tool="pen"]').click()
    away = page.evaluate("SlideMarks.active()")
    page.keyboard.press("p")
    page.wait_for_selector(".deck-annotate.active:not(.folded)")
    page.wait_for_timeout(400)
    expect(away is False, "a press on the tool in hand puts it away")


def on_screen(page, what):
    """The popup open, the stroke's or a "⋯" menu (core/menu.js): wholly on the screen, nothing over it."""
    pop = ".mk-pop, .sd-menu"
    r = page.locator(pop).bounding_box()
    size = page.evaluate("[innerWidth, innerHeight]")
    seen = page.evaluate(f"(() => {{ const b = document.querySelector('{pop}').getBoundingClientRect(); return [0.1, 0.5, 0.9].map((k) => {{ const e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height * k); return !!(e && e.closest('{pop}')) || (e && (e.className || e.tagName)); }}); }})()")
    expect(seen == [True] * 3, f"{what}: nothing is over it or cuts it off: {seen}")
    expect(r and r["x"] >= 0 and r["y"] >= 0 and r["x"] + r["width"] <= size[0] and r["y"] + r["height"] <= size[1], f"{what}: the popup is on the screen: {r}, {size}")


def settings(page, audience):
    """The bar's one stroke button and its popup: what it holds, what closes it, the keys followed, the audience's marks."""
    size = page.viewport_size
    marks = ".reveal .slides section.present .deck-marks [data-mark]"
    last = f"(() => {{ const p = [...document.querySelectorAll('{marks}')].pop().querySelector('path'); return [p.getAttribute('stroke'), p.getAttribute('stroke-width'), p.getAttribute('stroke-dasharray')]; }})()"
    box = page.locator(".pv-now").bounding_box()
    page.mouse.move(box["x"] + 400, box["y"] + 200)
    pen = lambda name: page.locator(f'.pv-pen [data-tool="{name}"]')  # noqa: E731
    pop = lambda name: page.locator(f'.mk-pop [data-tool="{name}"]')  # noqa: E731
    now = lambda *wanted: page.wait_for_function("(w) => { const m = SlidePresenter.state().marking; return JSON.stringify([m.colour, m.width, m.dash]) === JSON.stringify(w); }", arg=list(wanted), timeout=5000)  # noqa: E731
    sample = lambda: page.evaluate("(() => { const p = document.querySelector('.pv-pen .stroke path:last-child'); return [p.getAttribute('stroke'), Number(p.getAttribute('stroke-width')), !!p.getAttribute('stroke-dasharray')]; })()")  # noqa: E731
    # A colour pressed takes the pen when nothing that draws is in hand; its key never does (it is a slide's number then).
    tool = lambda: page.evaluate("(() => { const m = SlidePresenter.state().marking; return [m.tool, m.colour]; })()")  # noqa: E731
    took = {}
    for name, key in (("none", ""), ("laser", "l"), ("eraser", "x"), ("arrow", "a"), ("box", "r"), ("pen", "p")):
        page.keyboard.press("Escape")
        page.wait_for_function("!SlidePresenter.state().marking.tool")
        if key:
            page.keyboard.press(key)
            page.wait_for_function("SlidePresenter.state().marking.tool")
        pen("colour-4" if name != "arrow" else "colour-0").click()
        page.wait_for_function(f"SlidePresenter.state().marking.colour === {0 if name == 'arrow' else 4}")
        took[name] = tool()[0]
        page.keyboard.press("1")
        page.wait_for_timeout(80)
    page.keyboard.press("Escape")
    page.wait_for_function("!SlidePresenter.state().marking.tool")
    page.keyboard.press("5")
    page.wait_for_timeout(150)
    by_key = tool()
    page.keyboard.press("Escape")
    pen("stroke").click()
    pop("dash-1").click()
    page.wait_for_function("SlidePresenter.state().marking.dash === 1")
    set_first = tool()[0]
    pop("colour-2").click()
    page.wait_for_function("SlidePresenter.state().marking.colour === 2")
    in_popup = tool()[0]
    pop("dash-0").click()
    pen("stroke").click()
    expect(took == {"none": "pen", "laser": "pen", "eraser": "pen", "arrow": "arrow", "box": "rect", "pen": "pen"} and by_key == [None, 0] and set_first is None and in_popup == "pen",
           f"a colour pressed takes the pen, unless one draws already: {took}, in the popup {in_popup} (a line type alone: {set_first}); its key does not: {by_key}")
    page.keyboard.press("Escape")
    page.wait_for_function("!SlidePresenter.state().marking.tool")
    page.keyboard.press("p")
    page.wait_for_function("SlidePresenter.state().marking.tool === 'pen'")
    page.keyboard.press("1")
    now(0, 6, 0)
    first = sample()
    k = box["width"] / 1280
    preview = lambda: page.evaluate("(() => { const p = document.querySelector('.mk-preview path:last-child'); return [p.getAttribute('stroke'), Number(p.getAttribute('stroke-width')), !!p.getAttribute('stroke-dasharray')]; })()")  # noqa: E731
    is_open = lambda: page.locator(".mk-pop").count() == 1  # noqa: E731
    # The popup: a preview that follows, any width on the slider, the types, the colours; none of them closes it.
    pen("stroke").click()
    on_screen(page, "the stroke's popup")
    was = preview()
    parts = page.evaluate("[...document.querySelectorAll('.mk-pop .mk-preview, .mk-pop input, .mk-pop button')].map((e) => e.getAttribute('aria-label') ? (e.dataset.tool || e.getAttribute('aria-label')) : 'preview')")
    width = page.locator('.mk-pop input[aria-label="Width"]')
    r = width.bounding_box()
    page.mouse.move(r["x"] + r["width"] * 0.6, r["y"] + r["height"] / 2)
    page.mouse.down()
    page.mouse.move(r["x"] + r["width"] * 0.8, r["y"] + r["height"] / 2, steps=4)
    page.mouse.up()
    page.wait_for_function("SlidePresenter.state().marking.width > 9.5")
    slid = page.evaluate("SlidePresenter.state().marking.width")
    page.wait_for_function(f"Math.abs(Number(document.querySelector('.mk-preview path:last-child').getAttribute('stroke-width')) - {slid * k}) < 0.05")
    pop("dash-2").click()
    now(0, slid, 2)
    pop("colour-3").click()
    now(3, slid, 2)
    page.wait_for_function("document.querySelector('.mk-preview path:last-child').getAttribute('stroke') === '#1faa59'")
    after, lit = preview(), page.evaluate("[...document.querySelectorAll('.pv-pen .on')].map((b) => b.dataset.tool)")
    fixture_shot(page, "pen-stroke-popup.png")
    lay = page.evaluate("""(() => { const r = (e) => e.getBoundingClientRect(), box = r(document.querySelector('.mk-pop')), rows = [...document.querySelectorAll('.mk-pop .mk-line-row')].filter((e) => e.offsetParent);
      return { width: box.width, names: rows.map((e) => e.firstChild.textContent), starts: [...new Set(rows.map((e) => Math.round(r(e.lastChild).left)))], swatches: new Set([...document.querySelectorAll('.mk-swatches button')].map((b) => Math.round(r(b).top))).size,
        px: document.querySelector('.mk-pop output').textContent, lines: document.querySelectorAll('.mk-preview path').length, ringed: [...document.querySelectorAll('.mk-pop .mk-swatch.on')].map((b) => b.dataset.tool) }; })()""")
    expect(lay["width"] < 288 and lay["names"] == ["Width", "Style", "Colour"] and len(lay["starts"]) == 1 and lay["swatches"] == 1 and lay["px"] == f"{slid:g} px" and lay["lines"] == 1 and lay["ringed"] == ["colour-3"],
           f"its rows have one form, the names at the left, the controls lined up, the width said in px: {lay}")
    expect(parts == ["preview", "Width", "dash-0", "dash-1", "dash-2", *[f"colour-{i}" for i in range(6)], "colour-more", "Hue", "Shade"], f"the stroke's popup holds, in order, {parts}")
    expect(is_open() and was[0] == "#e5193c" and abs(was[1] - 6 * k) < 0.2 and not was[2] and after[0] == "#1faa59" and abs(after[1] - slid * k) < 0.2 and after[2] and 9.5 < slid < 11,
           f"it stays open while the width, the type and the colour are chosen, its preview following, as thick as on the slide: {was} then {after}, width {slid}")
    expect(lit == ["pen", "stroke"] and sample()[0] == "#1faa59", f"a colour of the popup's: the stroke button lit in it, none of the three quick ones: {lit}, {sample()}")
    # The keys while it is open; [ and ] go to their next step: 3, 4.5, 6, 7.5, 9, 10.5, 12.
    page.keyboard.press("[")
    now(3, next(w for w in (10.5, 9) if w < slid), 2)
    page.keyboard.press("[" if slid > 10.5 else "Shift")
    now(3, 9, 2)
    steps = []
    for _ in range(7):
        page.keyboard.press("[")
        page.wait_for_timeout(60)
        steps.append(page.evaluate("SlidePresenter.state().marking.width"))
    for _ in range(3):
        page.keyboard.press("]")
    now(3, 7.5, 2)
    expect(steps == [7.5, 6, 4.5, 3, 3, 3, 3] and is_open() and abs(float(width.input_value()) - 7.5) < 0.01, f"[ and ] step along the slider with the popup open: {steps}, the slider at {width.input_value()}")
    # What closes it: its button again, a press elsewhere, Esc (which keeps the pen).
    closed = []
    pen("stroke").click()
    closed.append(not is_open())
    pen("stroke").click()
    page.locator(".pv-notes").click()
    closed.append(not is_open())
    pen("stroke").click()
    folded = page.locator('.mk-pop input[aria-label="Hue"]').is_visible()
    pop("colour-more").click()
    kept = page.evaluate("SlidePresenter.state().marking.colour")
    page.locator('.mk-pop input[aria-label="Hue"]').fill("180")
    page.wait_for_function("/^#/.test(SlidePresenter.state().marking.colour)")
    own = page.evaluate("SlidePresenter.state().marking.colour")
    pop("colour-own").and_(page.locator(".on")).wait_for()
    fixture_shot(page, "pen-stroke-own.png")
    on_screen(page, "the stroke's popup with a colour being mixed")
    page.locator('.mk-pop input[aria-label="Hue"]').focus()
    page.keyboard.press("Escape")
    closed.append(not is_open() and page.evaluate("SlidePresenter.state().marking.tool") == "pen")
    pen("stroke").click()
    again = page.locator('.mk-pop input[aria-label="Hue"]').is_visible()
    pop("colour-4").click()
    now(4, 7.5, 2)
    pen("stroke").click()
    pen("stroke").click()
    later = [page.locator('.mk-pop input[aria-label="Hue"]').is_visible(), pop("colour-own").count()]
    pop("colour-own").click()
    now(own, 7.5, 2)
    pen("stroke").click()
    expect(not folded and kept == 3 and again and later == [False, 1], f"the plus opens the sliders and changes no colour by itself ({folded}, {kept}); they are open again only with one's own colour in hand ({again}, {later}), which stays among the colours")
    before = audience.locator(marks).count()
    draw(page, box, 0.5, 0.6)
    audience.wait_for_function(f"document.querySelectorAll('{marks}').length === {before + 1}")
    seen = audience.evaluate(last)
    expect(closed == [True] * 3 and seen[0] == own and seen[1] == "7.5" and seen[2] and audience.locator(".mk-pop, .mk-bar").count() == 0, f"its button, a press elsewhere and Esc close it, Esc keeping the pen: {closed}; the audience sees the stroke, never the popup: {own}, {seen}")
    # A short, wide window: its halves beside each other, on the screen and not on the bar.
    page.set_viewport_size({"width": 900, "height": 340})
    page.wait_for_timeout(400)
    spot = page.locator(".pv-now").bounding_box()
    page.mouse.move(spot["x"] + spot["width"] / 2, spot["y"] + spot["height"] / 2)
    pen("stroke").click()
    on_screen(page, "the stroke's popup in a short window")
    a, b = page.locator(".mk-pop").bounding_box(), page.locator(".pv-pen").bounding_box()
    expect(a["y"] + a["height"] <= b["y"] or a["y"] >= b["y"] + b["height"], f"the popup is not on the bar: {a}, {b}")
    fixture_shot(page, "pen-stroke-short.png")
    page.keyboard.press("Escape")
    page.set_viewport_size({"width": size["width"], "height": size["height"]})
    page.wait_for_timeout(400)
    box = page.locator(".pv-now").bounding_box()
    page.mouse.move(box["x"] + 400, box["y"] + 200)
    # Drawing closes an open popup.
    pen("stroke").click()
    draw(page, box, 0.2, 0.2)
    page.wait_for_function("!document.querySelector('.mk-pop')")
    page.keyboard.press("Control+z")
    page.keyboard.press("Control+z")
    page.keyboard.press("1")
    page.keyboard.press("d")
    page.keyboard.press("[")
    now(0, 6, 0)
    page.keyboard.press("Escape")
    page.wait_for_function("SlidePresenter.state().marking.tool === null")


def growing(page, audience):
    """A mark shows in the audience's window while it is drawn: the pen with a Shift segment, arrow, box and circle."""
    marks = ".reveal .slides section.present .deck-marks [data-mark]"
    live = ".reveal .slides section.present .deck-marks [data-drawing]"
    path = lambda which: f"(document.querySelector('{which}') || {{ querySelector: () => ({{ getAttribute: () => '' }}) }}).querySelector('path').getAttribute('d')"  # noqa: E731
    drawing = next(f for f in page.frames if "relay" in f.url)
    under_way = "(() => { const all = [...document.querySelectorAll('.deck-marks [data-mark]')]; return all.length ? all.pop().querySelector('path').getAttribute('d') : ''; })()"
    box = page.locator(".pv-now").bounding_box()
    at = lambda x, y: (box["x"] + x / 1280 * box["width"], box["y"] + y / 720 * box["height"])  # noqa: E731

    def same():
        """The audience's live mark, once it is as the presenter view's; None when it does not come to be."""
        want = drawing.evaluate(under_way)
        try:
            audience.wait_for_function(f"(want) => {path(live)} === want", arg=want, timeout=3000)
            return want
        except Exception:  # noqa: BLE001
            return None

    page.locator('.pv-pen [data-tool="clear"]').click()
    audience.wait_for_function(f"document.querySelectorAll('{marks}').length === 0")
    audience.evaluate("""() => { window.heardDrawing = []; const pipe = new BroadcastChannel('slide-deck-present:check');
      pipe.onmessage = (e) => { const d = e.data.data; if (e.data.kind === 'marks' && d.op === 'drawing') window.heardDrawing.push([d.keep, (d.points || []).length]); }; }""")
    if page.evaluate("SlidePresenter.state().marking.tool") != "pen":
        page.locator('.pv-pen [data-tool="pen"]').click()
        page.wait_for_function("SlidePresenter.state().marking.tool === 'pen'")
    page.mouse.move(*at(300, 150))
    page.mouse.down()
    page.mouse.move(*at(420, 260), steps=30)
    seen = [same()]
    page.keyboard.down("Shift")
    for x, y in ((600, 200), (640, 330)):
        page.mouse.move(*at(x, y), steps=4)
        seen.append(same())
    page.keyboard.up("Shift")
    page.mouse.move(*at(760, 300), steps=10)
    seen.append(same())
    expect(all(seen) and len(set(seen)) == 4 and audience.locator(marks).count() == 0, f"a pen stroke and its Shift segment show in the audience's window as they are drawn: {seen}")
    fixture_shot(audience, "pen-live-audience.png")
    # (A step of the pointer is a point or so; each is told once, but for the last ones that Shift moves.)
    told = audience.evaluate("window.heardDrawing")
    points = len(re.findall("[MLQ]", seen[-1] or ""))
    expect(told[0][0] == 0 and all(keep for keep, _ in told[1:]) and sum(n for _, n in told) < points + 20, f"only new points are sent: {told} for {points} points")
    page.mouse.up()
    audience.wait_for_function(f"document.querySelectorAll('{marks}').length === 1")
    expect(audience.locator(live).count() == 0 and audience.evaluate(path(marks)) == drawing.evaluate(under_way) == seen[-1], "let go, it is the mark, the same, and once")
    for k, kind in enumerate(("arrow", "rect", "ellipse")):
        page.locator(f'.pv-pen [data-tool="{kind}"]').click()
        page.wait_for_function(f"SlidePresenter.state().marking.tool === '{kind}'")
        page.mouse.move(*at(300 + 250 * k, 400))
        page.mouse.down()
        seen = []
        for d in (60, 120):
            page.mouse.move(*at(300 + 250 * k + d, 400 + d), steps=3)
            seen.append(same())
        page.mouse.up()
        audience.wait_for_function(f"document.querySelectorAll('{marks}').length === {k + 2}")
        expect(all(seen) and seen[0] != seen[1] and audience.locator(live).count() == 0, f"{kind} shows while it is dragged: {seen}")
    # Undo while a mark is drawn, and a drag that comes back to where it began: nothing is left over.
    page.mouse.move(*at(900, 150))
    page.mouse.down()
    page.mouse.move(*at(1000, 250), steps=3)
    page.locator(".present-view").focus()
    page.keyboard.press("Control+z")
    audience.wait_for_function(f"document.querySelectorAll('{marks}').length === 3")
    still = audience.locator(live).count() == 1
    page.mouse.move(*at(1040, 300), steps=3)
    again = same()
    page.mouse.move(*at(901, 151), steps=3)
    page.mouse.up()
    page.wait_for_timeout(300)
    expect(still and again and audience.locator(live).count() == 0 and audience.locator(marks).count() == 3 == drawing.locator(marks).count(),
           f"undo during a drag, and a drag that comes to nothing: {still}, {again}, {audience.locator(live).count()}, {audience.locator(marks).count()}")


def redo(s, page, audience):
    """The Redo button: in the presenter view, with the audience's window following, then in the strip of a talk only shown."""
    marks = ".reveal .slides section.present .deck-marks [data-mark]"
    ids = f"[...document.querySelectorAll('{marks}')].map((m) => m.dataset.mark)"
    drawing = next(f for f in page.frames if "relay" in f.url)
    box = page.locator(".pv-now").bounding_box()
    button, undo = page.locator('.pv-pen [data-tool="redo"]'), page.locator('.pv-pen [data-tool="undo"]')

    def both(n):
        """The marks once both windows show n of them; [] when they do not come to."""
        try:
            for window in (audience, drawing):
                window.wait_for_function(f"document.querySelectorAll('{marks}').length === {n}", timeout=5000)
        except Exception:  # noqa: BLE001
            return []
        there = audience.evaluate(ids)
        return there if there == drawing.evaluate(ids) else []

    def greyed(want):
        try:
            page.wait_for_function(f"document.querySelector('.pv-pen [data-tool=\"redo\"]').disabled === {str(want).lower()}", timeout=3000)
            return True
        except Exception:  # noqa: BLE001
            return False

    page.locator('.pv-pen [data-tool="clear"]').click()
    both(0)
    for k, kind in enumerate(("pen", "arrow", "rect", "ellipse")):
        if page.evaluate("SlidePresenter.state().marking.tool") != kind:
            page.locator(f'.pv-pen [data-tool="{kind}"]').click()
            page.wait_for_function(f"SlidePresenter.state().marking.tool === '{kind}'")
        draw(page, box, 0.2 + 0.15 * k, 0.3)
    four = both(4)
    tip = button.get_attribute("title")
    expect(len(four) == 4 and greyed(True) and "Ctrl+Y" in tip and "Ctrl+Shift+Z" in tip, f"with nothing undone Redo is greyed, its keys in the tooltip: {four}, {tip!r}")
    for _ in range(3):
        undo.click()
    expect(both(1) == four[:1] and greyed(False) and undo.is_enabled(), "three undone: Redo is not greyed, nor Undo with one step left")
    fixture_shot(page, "pen-redo.png")
    back = []
    for n in (2, 3, 4):
        button.click()
        back.append(both(n))
    expect(back == [four[:2], four[:3], four] and greyed(True), f"Redo brings the marks back in order in both windows, then is greyed: {back}")
    undo.click()
    both(3)
    greyed(False)
    draw(page, box, 0.3, 0.6)
    new = both(4)
    expect(len(new) == 4 and new[:3] == four[:3] and new[3] != four[3] and greyed(True), f"a new mark ends what could be redone: {new}")
    # One drawn in the audience's window is a new mark too.
    undo.click()
    both(3)
    greyed(False)
    audience.keyboard.press("p")
    audience.wait_for_function("window.SlideMarks && SlideMarks.active()")
    draw(audience, {"x": 0, "y": 0, **audience.evaluate("({ width: innerWidth, height: innerHeight })")}, 0.4, 0.5)
    expect(len(both(4)) == 4 and greyed(True), "a mark drawn in the audience's window ends it too")
    audience.keyboard.press("Escape")
    # Clear is one step; each slide has its own.
    page.locator('.pv-pen [data-tool="clear"]').click()
    both(0)
    undo.click()
    all_back = both(4)
    button.click()
    cleared = both(0) == [] and audience.evaluate(ids) == []
    undo.click()
    both(4)
    greyed(False)
    page.locator('.pv-bar [data-tool="next"]').click()
    elsewhere = greyed(True)
    page.locator('.pv-bar [data-tool="prev"]').click()
    expect(len(all_back) == 4 and cleared and elsewhere and greyed(False), f"Clear undone and redone whole, and the steps are the slide's own: {all_back}, {cleared}, {elsewhere}")
    # A talk that is only shown: the strip.
    alone = s.new_page()
    s.goto("/presentations/check/#/2", "html.deck-ready", page=alone)
    alone.keyboard.press("p")
    alone.locator(".deck-annotate.active .deck-fold").click()
    alone.wait_for_selector(".deck-annotate.active .redo")
    draw(alone, {"x": 0, "y": 0, "width": 1280, "height": 720}, 0.3, 0.3)
    strip, first = alone.locator(".deck-annotate .redo"), alone.locator(".deck-annotate .redo").is_disabled()
    alone.locator(".deck-annotate .undo").click()
    gone, lit = alone.locator(marks).count(), strip.is_enabled()
    strip.click()
    # Ctrl+Z and Ctrl+Y, with the pen in hand and with the strip only open; the buttons name them.
    keyed = []
    for pen_in_hand in (True, False):
        if not pen_in_hand:
            alone.keyboard.press("Escape")
            alone.wait_for_function("!SlideMarks.active()")
            alone.evaluate("SlideMarks.act('strip')")
        alone.keyboard.press("Control+z")
        keyed.append(alone.locator(marks).count())
        alone.keyboard.press("Control+y")
        keyed.append(alone.locator(marks).count())
    names = [alone.locator(".deck-annotate .undo").get_attribute("title"), undo.get_attribute("title")]
    expect(keyed == [0, 1, 0, 1] and all("Ctrl+Z" in n and "U)" not in n and "(U" not in n for n in names), f"Ctrl+Z undoes wherever the tools show, and is what Undo names: {keyed}, {names}")
    expect(first and gone == 0 and lit and alone.locator(marks).count() == 1 and strip.is_disabled(), f"the strip's Redo: greyed {first}, undone {gone}, then {lit}, {alone.locator(marks).count()}")


def fixture_shot(page, name):
    if "--shots" in sys.argv:
        folder = sys.argv[sys.argv.index("--shots") + 1]
        os.makedirs(folder, exist_ok=True)
        page.screenshot(path=os.path.join(folder, name))


def in_comments(s):
    """The editor's drawing: the Comments panel's pen, whose points are kept in comments.json."""
    page = s.new_page(viewport=(1400, 860))
    s.goto(f"/editor/?talk=check&slide={deck.key_of('examples/plain')}", "html.deck-ready.editing", page=page)
    page.wait_for_function("!!window.SlideCommentMarks")
    page.evaluate("SlideComments.toggle(true)")
    page.click('.cm-draw [data-draw="pen"]')
    r = page.evaluate("(() => { const b = SlideEditor.host.slideShown().getBoundingClientRect(); return { x: b.left, y: b.top, k: b.width / 1280 }; })()")
    at = lambda x, y: (r["x"] + x * r["k"], r["y"] + y * r["k"])  # noqa: E731
    page.mouse.move(*at(300, 300))
    page.mouse.down()
    page.mouse.move(*at(340, 360), steps=5)
    shown = lambda: page.evaluate("[...document.querySelectorAll('.cmk-sheet > path')].pop().getAttribute('d')")  # noqa: E731
    before = shown()
    page.keyboard.down("Shift")
    page.mouse.move(*at(700, 372), steps=5)
    line = shown()
    page.keyboard.up("Shift")
    page.mouse.move(*at(760, 460), steps=5)
    page.mouse.up()
    drawn = page.evaluate("SlideComments.draft()")["marks"]
    p = drawn[0]["points"] if drawn else []
    corner = [q for q in p if abs(q[0] - 700) < 3]
    expect(before.count(" ") > 8 and line.startswith(before[:before.rindex(" L")]), f"the Comments panel's pen: the freehand part stays when Shift goes down: {before} / {line}")
    expect(len(corner) >= 2 and corner[0] == corner[1] and any(q[1] == corner[0][1] and abs(q[0] - 340) < 3 for q in p)
           and abs(p[-1][0] - 760) < 3 and abs(p[-1][1] - 460) < 3 and set(drawn[0]) == {"kind", "points"},
           f"a level segment, then freehand to the pointer, kept as points: {drawn}")


def docked(page):
    """The Pen's tools in their own row: under the slide, over the filmstrip, one row, on the screen, whatever the window."""
    was = page.viewport_size
    wrong = []
    for w, h in ((1366, 768), (1920, 1080), (1000, 700), (800, 1000), (600, 800), (683, 660), (390, 780), (840, 390)):
        for tele in (False, True):
            page.set_viewport_size({"width": w, "height": h})
            if tele:
                page.locator('.pv-bar [data-tool="teleprompter"]').click()
            page.wait_for_timeout(350)
            r = page.evaluate("""(() => { const r = (q) => { const e = document.querySelector(q), b = e && e.offsetParent !== null ? e.getBoundingClientRect() : null; return b && b.height ? [b.left, b.top, b.right, b.bottom] : null; };
              const tools = [...document.querySelectorAll('.pv-pen button')].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect());
              return { slide: r('.pv-now'), pen: r('.pv-pen'), strip: r('.pv-strip'), bar: r('.pv-bar'), tops: new Set(tools.map((b) => Math.round(b.top))).size, left: Math.min(...tools.map((b) => b.left)), right: Math.max(...tools.map((b) => b.right)), n: tools.length }; })()""")
            under = (r["strip"] or r["bar"])[1]
            if not (r["pen"][1] >= r["slide"][3] - 1 and r["pen"][3] <= under + 1 and r["tops"] == 1 and r["left"] >= r["pen"][0] and r["right"] <= r["pen"][2] and r["n"] in (6, 7, 8, 9, 10, 11, 12, 14) and r["slide"][3] - r["slide"][1] > 100 and r["bar"][3] <= h + 1):
                wrong.append((w, h, "Teleprompter" if tele else "", r))
            if tele:
                page.keyboard.press("t")
            elif w in (1366, 600, 840):
                fixture_shot(page, f"pen-docked-{w}.png")
    page.set_viewport_size(was)
    page.wait_for_timeout(350)
    page.mouse.move(5, 300)
    page.wait_for_timeout(900)
    expect(not wrong and page.locator('.pv-pen [data-tool="pen"]').is_visible(), f"the Pen's tools: one row between the slide and the filmstrip, in sight with the mouse away: {wrong}")


def arranged(page):
    """One's own arrangement of the pen's bar (the preference bars.pen, core/bar.js; 0.6 Toolbars and Menus, step 1): the
    sections as written, a tool it hides gone, a tool of the bar's defaults it does not name in its default place; a value of
    another form refused; null (Reset) gives the bar out of the box again."""
    order = "[...document.querySelectorAll('.pv-pen .mk-row > *')].filter((e) => !e.classList.contains('sd-bar-off')).map((e) => e.dataset.tool || e.localName)"
    before = page.evaluate(order)
    expect(before == ["laser", "pen", "arrow", "rect", "ellipse", "number", "eraser", "i", "colour-0", "colour-4", "colour-5", "stroke", "i", "undo", "redo", "clear"],
           f"the pen's bar out of the box, from its defaults: {before}")
    mine = {"sections": [["pen", "eraser"], ["colour-1", "colour-0", "stroke"], ["undo", "redo"]], "hidden": ["laser", "arrow", "rect", "ellipse", "colour-4", "colour-5"]}
    page.evaluate("(v) => SlideViewer.setPrefs({'bars.pen': v})", mine)
    page.wait_for_function("document.querySelector('.pv-pen [data-tool=\"colour-1\"]') !== null", timeout=5000)
    page.wait_for_timeout(200)
    now = page.evaluate(order)
    expect(now == ["pen", "number", "eraser", "i", "colour-1", "colour-0", "stroke", "i", "undo", "redo", "clear"],
           f"one's own arrangement: its sections in its order, Orange put on, the hidden ones gone, and a tool of the defaults it does not name "
           f"(as one a later version adds) in its default place, after the nearest tool before it that is still there: {now}")
    page.locator('.pv-pen [data-tool="colour-1"]').click()
    try:
        page.wait_for_function("SlidePresenter.state().marking.colour === 1 && !!document.querySelector('.pv-pen [data-tool=\"colour-1\"].on')", timeout=5000)
        lit = True
    except Exception:  # noqa: BLE001
        lit = False
    expect(lit, f"a colour put on the bar picks that colour and is lit: {page.evaluate('SlidePresenter.state().marking.colour')}")
    refused = page.evaluate("SlideViewer.setPrefs({'bars.pen': {sections: 'pen'}}).then(() => '', (e) => e.message)")
    expect("should be" in refused, f"an arrangement of another form is refused, and says what it should be: {refused}")
    page.evaluate("SlideViewer.setPrefs({'bars.pen': null})")
    page.wait_for_function("document.querySelector('.pv-pen [data-tool=\"laser\"]') !== null", timeout=5000)
    page.wait_for_timeout(200)
    back = page.evaluate(order)
    expect(back == before, f"Reset (null): the bar out of the box again: {back}")
    page.keyboard.press("Escape")


def main():
    s = fixture.session(viewport=(1366, 768), url="/presentations/check/?present#/2", ready=".pv-count")
    page, context = s.page, s.page.context
    marks = "document.querySelectorAll('.reveal .slides section.present .deck-marks [data-mark]').length"
    with context.expect_page() as opened:
        page.locator(".pv-say button", has_text="Open the audience's window").click()
    audience = opened.value
    audience.wait_for_selector(".reveal .slides section.present")
    page.wait_for_function("SlidePresenter.state().attached", timeout=10000)
    surface = page.locator(".pv-now").bounding_box()
    page.mouse.move(surface["x"] + surface["width"] / 2, surface["y"] + surface["height"] / 2)
    page.wait_for_timeout(400)
    docked(page)
    page.click('[data-tool="pen"]')
    page.wait_for_function("SlidePresenter.state().marking.tool === 'pen'")
    surface = page.locator(".pv-now").bounding_box()
    for k in range(2):
        page.mouse.move(surface["x"] + surface["width"] * (0.2 + 0.3 * k), surface["y"] + surface["height"] * 0.4)
        page.mouse.down()
        page.mouse.move(surface["x"] + surface["width"] * (0.4 + 0.3 * k), surface["y"] + surface["height"] * 0.6, steps=8)
        page.mouse.up()
        page.wait_for_timeout(300)
    audience.wait_for_function(f"{marks} === 2", timeout=8000)
    expect(True, "two strokes drawn on the presenter view reach the audience")
    page.mouse.move(5, 300)
    page.wait_for_timeout(1000)
    page.locator(".present-view").focus()
    page.keyboard.press("Control+z")
    try:
        audience.wait_for_function(f"{marks} === 1", timeout=5000)
        expect(True, "")
    except Exception:  # noqa: BLE001
        expect(False, f"Ctrl+Z did not take the last stroke away in the audience's window: {audience.evaluate(marks)}")
    page.keyboard.press("Control+y")
    try:
        audience.wait_for_function(f"{marks} === 2", timeout=5000)
        expect(True, "")
    except Exception:  # noqa: BLE001
        expect(False, f"Ctrl+Y did not bring the stroke back: {audience.evaluate(marks)}")
    page.click('[data-tool="clear"]')
    audience.wait_for_function(f"{marks} === 0", timeout=5000)
    page.locator(".present-view").focus()
    page.keyboard.press("Control+Shift+z")  # (redo: nothing to redo after a new step)
    page.keyboard.press("Control+z")
    try:
        audience.wait_for_function(f"{marks} === 2", timeout=5000)
        expect(True, "")
    except Exception:  # noqa: BLE001
        expect(False, f"clearing the slide was not one step that Ctrl+Z undoes: {audience.evaluate(marks)}")
    straight(page, audience)
    page.wait_for_timeout(100)
    growing(page, audience)
    redo(s, page, audience)
    page.keyboard.press("Escape")
    settings(page, audience)
    numbered(page, audience)
    badge(page, audience)
    arranged(page)
    touching(s)
    in_comments(s)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
