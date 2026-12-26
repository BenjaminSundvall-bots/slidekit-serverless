#!/usr/bin/env python3
"""Read as a carousel (0.1, 2026-12-01), in a browser:

- scrolling the strip sideways (what a swipe or a touchpad does) moves to the next or previous slide,
  the strip centres again, and the address follows;
- scrolling a page up and down, or typing in one's notes, does not change slide;
- the arrow keys change slide the same way;
- on a phone the slide stays at the top while the text scrolls, and shrinks;
- full screen (F) shows the slide alone at 390×844 and 844×390: it fills the width or the height,
  nothing else of the page shows, and Esc comes back.

usage: uv run --with playwright==1.64.1 python -B tests/carousel-check.py
"""
import json
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


# Each card of the strip: where its slide, Your notes and slide notes sit within it.
CARDS = """(() => [...document.querySelector('.st-strip').children].filter((c) => !c.hidden).map((card) => {
  const page = card.classList.contains('st-main') ? card : card.querySelector('.st-main');
  const c = card.getBoundingClientRect();
  const rel = (sel, n) => { const e = page && page.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left - c.left, r.top - c.top, r.width, r.height].map(Math.round).slice(0, n); };
  return { live: card === document.querySelector('.st-strip > .st-main'), at: [rel('.st-slot', 4), rel('.st-notes', 4), rel('.st-paper', 3)] };
}))()"""
# The share of pixels two pictures differ in.
DIFF = """async ([a, b]) => {
  const load = (s) => new Promise((done) => { const i = new Image(); i.onload = () => done(i); i.src = s; });
  const [x, y] = await Promise.all([load(a), load(b)]);
  const c = document.createElement('canvas'); c.width = x.width; c.height = x.height;
  const g = c.getContext('2d'); g.drawImage(x, 0, 0); const p = g.getImageData(0, 0, c.width, c.height).data;
  g.clearRect(0, 0, c.width, c.height); g.drawImage(y, 0, 0); const q = g.getImageData(0, 0, c.width, c.height).data;
  let off = 0; for (let k = 0; k < p.length; k += 4) if (Math.abs(p[k] - q[k]) + Math.abs(p[k + 1] - q[k + 1]) + Math.abs(p[k + 2] - q[k + 2]) > 48) off++;
  return off / (p.length / 4);
}"""


def swipe(page, cdp, x, y, dx, dy):
    """A finger drawn across the screen, as a phone sends it (headless Chromium scrolls by these;
    it ignores synthesized scroll gestures)."""
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
    for k in range(1, 16):
        cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x + dx * k / 15, "y": y + dy * k / 15}]})
        page.wait_for_timeout(16)
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})


def until(page, test, arg=None, timeout=5000):
    """Whether a page function came true within the time (the expect after it says what was wrong)."""
    try:
        page.wait_for_function(test, arg=arg, timeout=timeout)
        return True
    except Exception:  # noqa: BLE001 (a timeout: said by the expect that follows)
        return False


# Read at rest on the slide at place i: drawn, the strip centred on it with its snap on (study.js: besides, glide).
AT_REST = """(i) => { const s = document.querySelector('.st-strip');
  return document.documentElement.classList.contains('deck-ready') && !!s && Reveal.getIndices().h === i
    && s.style.scrollSnapType === '' && Math.abs(s.scrollLeft - s.clientWidth) < 1; }"""

# Read on the slide at place i with the address on its id (written just after the slide changes, theme/deck.js idHere:
# an address given before that was written over).
AT = "([i, id]) => Reveal.getIndices().h === i && location.hash === '#' + id"

# Full screen as asserted below: the slide filling the window's width or height, only its own box at the corners, the ✕ shown.
FULL = """() => { const box = document.querySelector('.st-slot .reveal').getBoundingClientRect(), w = innerWidth, h = innerHeight;
  const close = document.querySelector('.st-full-close');
  return document.documentElement.classList.contains('st-full') && (Math.abs(box.width - w) < 2 || Math.abs(box.height - h) < 2)
    && [[2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3], [w / 2, h / 2]].every(([x, y]) => { const e = document.elementFromPoint(x, y); return e && !!e.closest('.st-slot'); })
    && !!close && close.getClientRects().length > 0; }"""

# The slide shown and the strip, said when Read is not where it should be.
SHOWN = """(() => { const s = document.querySelector('.st-strip');
  return window.Reveal && s ? `${Reveal.getIndices().h + 1} (${location.hash}), the strip at ${Math.round(s.scrollLeft)} of ${s.clientWidth}, snap '${s.style.scrollSnapType}'` : 'not drawn'; })()"""


def rest(page, i):
    """Waits for Read at rest on place i, then two frames (the first sizes after a load are laid out in one:
    study.js arrange, then besides a frame later); whether it came to rest there."""
    ok = until(page, AT_REST, i)
    page.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))")
    return ok


def main():
    s = fixture.session(browser=False)
    deck.HOME = s.work
    deck._INDEX["at"] = deck._PRES["at"] = 0.0
    ids = [s["id"] for s in deck.bundle("check")["slides"]]
    page = s.goto(f"/presentations/check/?read#{ids[2]}", "html.deck-ready .st-strip", 400, page=s.new_page(viewport=(1280, 800)))
    h = lambda: page.evaluate("Reveal.getIndices().h")  # noqa: E731
    centred = lambda: page.evaluate("(() => { const s = document.querySelector('.st-strip'); return Math.abs(s.scrollLeft - s.clientWidth) < 2; })()")  # noqa: E731
    expect(h() == 2 and centred(), f"Read opens on slide 3 with the strip centred: {h()}, centred {centred()}")
    # Sideways: the next slide, the strip centred again, the address on its id.
    page.evaluate("document.querySelector('.st-strip').scrollBy({ left: document.querySelector('.st-strip').clientWidth, behavior: 'instant' })")
    until(page, AT, [3, ids[3]])
    rest(page, 3)
    expect(centred() and page.evaluate("location.hash") == "#" + ids[3], f"a sideways scroll: slide {h() + 1}, centred {centred()}, address {page.evaluate('location.hash')}")
    page.evaluate("document.querySelector('.st-strip').scrollBy({ left: -document.querySelector('.st-strip').clientWidth, behavior: 'instant' })")
    expect(rest(page, 2), f"a sideways scroll back: slide {page.evaluate(SHOWN)}, not 3")
    # Up and down in the text: the same slide (a change would come once the strip had been still for 90 ms, study.js settle).
    page.evaluate("document.querySelector('.st-reader').scrollTop = 400")
    page.wait_for_timeout(200)
    expect(h() == 2, "scrolling the text changed slide")
    # Typing in one's notes, with the strip nudged sideways: the same slide, the strip back.
    page.locator(".st-area").click()
    page.keyboard.type("A note")
    page.evaluate("document.querySelector('.st-strip').scrollBy({ left: 900, behavior: 'instant' })")
    rest(page, 2)  # (put back once the strip has been still for 90 ms: study.js settle)
    expect(h() == 2 and centred(), f"typing in the notes: slide {h() + 1}, centred {centred()}")
    page.evaluate("document.activeElement.blur()")
    # The keys.
    page.keyboard.press("ArrowRight")
    until(page, AT, [3, ids[3]])
    rest(page, 3)
    expect(centred() and page.evaluate("location.hash") == "#" + ids[3], f"→ did not move the strip and the address along: slide {h() + 1}, centred {centred()}, address {page.evaluate('location.hash')}")
    # A phone: the slide stays at the top and shrinks while the text scrolls.
    phone = s.new_page(viewport=(390, 844), has_touch=True, is_mobile=True)
    phone.goto(f"{s.base}/presentations/check/?read#{ids[10]}")
    expect(rest(phone, 10), f"on a phone Read opens on slide 11, at rest: slide {phone.evaluate(SHOWN)}")
    phone.evaluate("(() => { const b = document.querySelector('.st-main .st-body'); for (let k = 0; k < 30; k++) { const p = document.createElement('p'); p.textContent = 'Long slide notes, line ' + k + '.'; b.append(p); } })()")  # (long notes)
    top = phone.evaluate("document.querySelector('.st-stage').getBoundingClientRect().top")
    phone.evaluate("document.querySelector('.st-main').scrollTop = 400")
    until(phone, "() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--st-shrink') || 1) < 1")  # (study.js: set as the text scrolls)
    after =phone.evaluate("({ top: document.querySelector('.st-stage').getBoundingClientRect().top, k: getComputedStyle(document.documentElement).getPropertyValue('--st-shrink'), st: document.querySelector('.st-main').scrollTop, sh: document.querySelector('.st-main').scrollHeight, ch: document.querySelector('.st-main').clientHeight, phone: document.documentElement.classList.contains('st-phone') })")
    expect(abs(after["top"] - top) < 2 and float(after["k"] or 1) < 1, f"on a phone the slide stays at the top ({top} → {after['top']}) and shrinks ({after})")
    # Full screen, upright and sideways: the slide alone, filling the width or the height.
    for size in ({"width": 390, "height": 844}, {"width": 844, "height": 390}):
        phone.set_viewport_size(size)
        until(phone, "([w, h]) => innerWidth === w && innerHeight === h", [size["width"], size["height"]])
        phone.keyboard.press("f")
        # (Laid out a frame after F, study.js slideFull; and in Firefox once the window is the screen's size.)
        until(phone, FULL)
        box =phone.evaluate("(() => { const r = document.querySelector('.st-slot .reveal').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()")
        w, ht = phone.evaluate("[innerWidth, innerHeight]")  # (the window in full screen: headless Firefox makes it the screen's size)
        fills = abs(box[2] - w) < 2 or abs(box[3] - ht) < 2
        corners = phone.evaluate("([w, h]) => [[2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3], [w / 2, h / 2]].every(([x, y]) => { const e = document.elementFromPoint(x, y); return e && !!e.closest('.st-slot'); })", [w, ht])
        expect(fills and corners and phone.locator(".st-full-close").is_visible(),
               f"full screen at {w}×{ht}: the slide {box}, only the slide's own box at the corners {corners}")
        phone.keyboard.press("Escape")
        until(phone, "() => !document.documentElement.classList.contains('st-full') && !document.fullscreenElement")
        expect(not phone.evaluate("document.documentElement.classList.contains('st-full')"), f"Esc did not leave full screen at {w}×{ht}")
    # Anywhere on the card, at a phone's and a tablet's width: a sideways swipe on the notes
    # changes slide (the real neighbour filled as it slides in), an upright one does not; a slide
    # with steps shows them all, and → goes straight to the next slide.
    steps = ids.index("steps")
    blank = s.new_page()
    # (Swipes are touches sent through Chromium's DevTools: not in Firefox.)
    for size, how in (({"width": 390, "height": 844}, "phone"), ({"width": 820, "height": 1180}, "tablet")) if fixture.chromium(blank.context) else ():
        touch = s.new_page(viewport=(size["width"], size["height"]), has_touch=True, is_mobile=True)
        ctx = touch.context
        touch.goto(f"{s.base}/presentations/check/?read#{ids[2]}")
        expect(rest(touch, 2), f"{how}: Read opens on slide 3, at rest: slide {touch.evaluate(SHOWN)}")
        cdp = ctx.new_cdp_session(touch)
        th =lambda: touch.evaluate("Reveal.getIndices().h")  # noqa: E731
        touch.evaluate("(() => { const b = document.querySelector('.st-main .st-body'); for (let k = 0; k < 30; k++) { const p = document.createElement('p'); p.textContent = 'Long slide notes, line ' + k + '.'; b.append(p); } })()")
        where = touch.evaluate("(() => { const r = document.querySelector('.st-main .st-body').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(Math.min(r.top + 40, innerHeight - 80))]; })()")
        where[1] = max(where[1], 0)
        if where[1] < size["height"] * 0.4:  # (the notes' own place on screen, below the slide)
            where[1] = int(size["height"] * 0.7)
        on = touch.evaluate("([x, y]) => { const e = document.elementFromPoint(x, y); return e ? (e.closest('.st-body, .st-notes, .st-area') ? 'notes' : e.className || e.tagName) : null; }", where)
        swipe(touch, cdp, where[0], where[1], 0, -300)
        until(touch, "() => document.querySelector('.st-main').scrollTop + document.querySelector('.st-reader').scrollTop > 50")
        moved =touch.evaluate("document.querySelector('.st-main').scrollTop + document.querySelector('.st-reader').scrollTop")
        expect(th() == 2 and moved > 50, f"{how}: an upright swipe on the notes: slide {th() + 1}, the text scrolled {moved}px")
        touch.evaluate("window.__filled = []; document.querySelector('.st-strip').addEventListener('scroll', () => { const g = document.querySelector('.st-ghost:not(.st-before)'); if (g) window.__filled.push(g.textContent.trim().length); }, { passive: true })")
        swipe(touch, cdp, where[0] + size["width"] // 4, where[1], -int(size["width"] * 0.6), 0)
        until(touch, AT, [3, ids[3]])
        filled = touch.evaluate("window.__filled")
        expect(th() == 3, f"{how}: a sideways swipe on the notes ({on}) did not change slide ({th() + 1})")
        expect(filled and max(filled) > 0, f"{how}: the neighbour sliding in was empty: {filled[:5]}")
        # (A new address on the open page moves it there, theme/deck.js byId; loaded again from it for a fresh page.)
        touch.goto(f"{s.base}/presentations/check/?read#{ids[steps]}")
        until(touch, AT, [steps, ids[steps]])
        touch.reload()
        expect(rest(touch, steps), f"{how}: Read opened at #{ids[steps]} shows slide {touch.evaluate(SHOWN)}, not {steps + 1}")
        shown =touch.evaluate("[...document.querySelectorAll('.st-main .reveal .slides > section.present .fragment')].map((e) => getComputedStyle(e).opacity)")
        expect(th() == steps and shown and all(float(o) == 1 for o in shown), f"{how}: the steps slide shows every step in Read: {shown}")
        touch.keyboard.press("ArrowRight")
        until(touch, AT, [steps + 1, ids[steps + 1]])
        expect(th() == steps + 1, f"{how}: → from the steps slide went to slide {th() + 1}, not {steps + 2}")
        # One rigid card: in every frame of a swipe the slide, Your notes and the slide notes keep their
        # places within each card, the card coming in has them where the live page will; no transition
        # plays; and the card fully in is the live page after it settles, to the pixel.
        # (Until 2026-12-05 the address typed here was written over by reveal.js with the slide on show, #/14,
        # up to a second later; on a busy machine the reload came after that and opened slide 15.)
        touch.goto(f"{s.base}/presentations/check/?read#{ids[2]}")
        until(touch, AT, [2, ids[2]])
        touch.reload()
        expect(rest(touch, 2), f"{how}: Read opened at #{ids[2]} shows slide {touch.evaluate(SHOWN)}, not 3")
        x, y = int(size["width"] * 0.8), int(size["height"] * 0.6)
        seen = {True: set(), False: set()}
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
        for k in range(1, 13):
            cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x - size["width"] * 0.6 * k / 12, "y": y}]})
            touch.wait_for_timeout(30)
            for card in touch.evaluate(CARDS):
                seen[card["live"]].add(json.dumps(card["at"]))
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        expect(until(touch, "(i) => Reveal.getIndices().h === i", 3), f"{how}: a slow swipe from slide 3 did not reach slide 4: slide {touch.evaluate(SHOWN)}")
        expect(len(seen[True]) == 1 and seen[True] == seen[False], f"{how}: the cards kept their parts in place, alike: live {seen[True]}, coming in {seen[False]}")
        still = touch.evaluate("[Reveal.getConfig().transition, Reveal.getConfig().backgroundTransition, getComputedStyle(Reveal.getCurrentSlide()).transitionDuration]")
        expect(still == ["none", "none", "0s"], f"{how}: a transition in Read: {still}")
        shot = lambda: "data:image/png;base64," + cdp.send("Page.captureScreenshot", {"format": "png"})["data"]  # noqa: E731 (a page's own screenshot stops a touch gesture)
        # The strip at rest first: Read centres it on the new slide and turns its snap back on a frame after
        # the slide changes (study.js glide); a scroll made before that was put back by it, and nothing settled
        # (the 0.1 leftover "carousel's swipe-settle wait", seen only on a busy machine).
        rest(touch, 3)
        touch.evaluate("(() => { const s = document.querySelector('.st-strip'); s.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch' })); s.style.scrollSnapType = 'none'; s.scrollLeft += s.clientWidth; })()")
        touch.wait_for_timeout(40)
        coming = shot()
        touch.evaluate("document.querySelector('.st-strip').style.scrollSnapType = ''")
        try:
            touch.wait_for_function("Reveal.getIndices().h === 4", timeout=5000)
        except Exception:  # noqa: BLE001 (said, with what the strip was doing)
            state = touch.evaluate("(() => { const s = document.querySelector('.st-strip'); return { h: Reveal.getIndices().h, x: s.scrollLeft, w: s.clientWidth, max: s.scrollWidth, snap: getComputedStyle(s).scrollSnapType, sel: String(getSelection()).length, active: document.activeElement && document.activeElement.className }; })()")
            expect(False, f"{how}: the strip scrolled a card on did not settle on the next slide: {state}")
        rest(touch, 4)  # (the live page after it settled: centred again with its snap on, study.js glide)
        off =blank.evaluate(DIFF, [coming, shot()])
        expect(off < 0.01, f"{how}: the card fully in and the live page after it settled differ in {off:.1%} of the picture")
        # Quick: a flick let go arrives at the next card within 320 ms (the browser's own settle took 0.55 to
        # 0.8 s), the slide changing as it arrives, and only once.
        at = th()
        touch.evaluate("window.__moves = []; Reveal.on('slidechanged', () => window.__moves.push(performance.now()))")
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
        for k in range(1, 9):
            cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x - size["width"] * 0.25 * k / 8, "y": y}]})
            touch.wait_for_timeout(16)
        let_go = touch.evaluate("performance.now()")
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        rest(touch, at + 1)
        # (Then longer than the 90 ms a still strip waits before it settles, study.js: a second change would come in that.)
        touch.wait_for_timeout(200)
        moves =[round(m - let_go) for m in touch.evaluate("window.__moves")]
        expect(th() == at + 1 and len(moves) == 1 and moves[0] < 320, f"{how}: a flick let go: slide {at + 1} → {th() + 1}, changed at {moves} ms after")
        ctx.close()
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
