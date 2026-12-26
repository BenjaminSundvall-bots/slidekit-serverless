#!/usr/bin/env python3
"""The editor page's first frames, in Chromium and Firefox (Benjamin, 2026-12-04): on a load and a reload, no frame
shows the slide before the editor's frame is there (the bare slide over a grey page, its raw text, a stray bullet,
"4 / 4" and reveal's blue progress bar were seen for half a second). Every frame from the first is looked at: the
page is the desk alone until the menu bar, the slide list and the slide come together. On a throw-away copy of the
library.

usage: startup-check.py [--shots DIR]
"""
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


# Run in the page before anything of its own: each animation frame says what it would paint.
FRAMES = """(() => {
  window.__frames = [];
  const seen = (el) => { if (!el) return false; const s = getComputedStyle(el), r = el.getBoundingClientRect();
    return s.visibility === 'visible' && s.display !== 'none' && r.width > 0 && r.height > 0; };
  const tick = () => {
    const reveal = document.querySelector('body > .reveal');
    window.__frames.push({ t: Math.round(performance.now()), slide: seen(reveal), progress: seen(document.querySelector('body > .reveal .progress')),
      number: seen(document.querySelector('body > .reveal .slide-number')), shell: seen(document.querySelector('.ws-list')) && seen(document.querySelector('.edit-bar, .mb-bar')),
      ready: document.documentElement.classList.contains('deck-ready') });
    if (!document.documentElement.classList.contains('deck-ready') || window.__frames.filter((f) => f.ready).length < 3) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})()"""


def main():
    fixture.options()
    s = fixture.session(browser=False)
    base = s.base
    for kind in fixture.BOTH:
        page = s.new_page(kind=kind, viewport=(1400, 860), timeout=20000, init_script=FRAMES)
        for how in ("load", "reload"):
            if how == "load":
                page.goto(f"{base}/editor/?talk=fights")
            else:
                page.reload()
            page.wait_for_selector("html.deck-ready.editing")
            page.wait_for_function("window.__frames.filter((f) => f.ready).length >= 3")
            frames = page.evaluate("window.__frames")
            bare = [f for f in frames if (f["slide"] or f["progress"] or f["number"]) and not f["shell"]]
            first = next((f["t"] for f in frames if f["shell"]), None)
            print(f"startup-check: {kind} {how}: {len(frames)} frames, the editor whole at {first} ms")
            expect(frames and not bare, f"{kind}, {how}: no frame shows the slide, its number or the progress bar before the editor's frame: {bare[:3]}")
            expect(any(f["shell"] and f["slide"] for f in frames), f"{kind}, {how}: the editor and its slide come on together: {frames[-3:]}")
            fixture.shot(page, f"startup-{kind}-{how}")
        # A server older than the page (2026-12-04): none with this server; a stale answer or none at all (an
        # older server: 404) one plain line on the editor and the library page; never in the viewer.
        stale = ".core-stale"
        page.wait_for_timeout(500)
        expect(page.locator(stale).count() == 0, f"{kind}: the 'older server' line shows with a current server")
        for answer in ("stale", "404"):
            page.route("**/api/server", (lambda r: r.fulfill(status=200, content_type="application/json", body='{"stale": true}')) if answer == "stale" else (lambda r: r.fulfill(status=404, body="")))
            for where in ("/editor/?talk=fights", "/"):
                page.goto(base + where)
                if where != "/":
                    page.wait_for_selector("html.deck-ready.editing")
                try:
                    page.wait_for_selector(stale, state="visible", timeout=5000)
                except Exception:  # noqa: BLE001 (said below)
                    pass
                words = page.locator(stale).first.inner_text() if page.locator(stale).is_visible() else ""
                if answer == "stale":
                    fixture.shot(page, f"stale-{kind}-{'editor' if where != '/' else 'library'}")
                expect("The slide server is older than this page: restart it" in words, f"{kind}: a {answer} server on {where} gave no plain line: {words!r}")
            page.unroute("**/api/server")
        page.route("**/api/server", lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{base}/presentations/fights/")
        page.wait_for_timeout(800)
        expect(page.locator(stale).count() == 0, f"{kind}: the 'older server' line shows in the viewer")
        page.unroute("**/api/server")
        page.context.close()
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
