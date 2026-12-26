#!/usr/bin/env python3
"""Where slide pictures cannot be drawn, nothing asks for them; an installed tool's examples are never written to.

Issue #1 (2026-12-01): an installed package without Playwright's Chromium asked for every picture
of a slide about once a second, for good, and served its own site-packages folder as the library.
Checked, with a server whose Playwright has no browser (PLAYWRIGHT_BROWSERS_PATH an empty folder):
/api/pictures says false within a few seconds; the library page, with a presentation open in both
views and the Slides tab, asks for no picture at all and shows the slides live; a stray picture
request is answered 410 (gone, do not ask again); the miss is said once in the server's log, not per
request; /favicon.ico is an icon. Then, in plain Python, the open library being an installed tool's
own folder (a copy of the examples, deck.tool_is_clone made False): it is read only, and the pictures, exports, cache and the
slides' own pictures go to the user's data folder, and `./slide new` is refused.
The real install (pipx or uv tool) is tried by hand: docs/DECISIONS.md, 2026-12-01, says how.

usage: pictures-check.py
"""
import os
import shutil
import sys
import tempfile
import time
import urllib.error
import urllib.request

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402

from playwright.sync_api import sync_playwright  # noqa: E402

from fixture import expect  # noqa: E402  (one copy for every check)


def status(url):
    try:
        with urllib.request.urlopen(url) as answer:
            return answer.status, answer.headers.get("Content-Type", ""), answer.read()
    except urllib.error.HTTPError as e:
        return e.code, "", b""


def main():
    scratch = tempfile.mkdtemp(prefix="slide-deck-pictures-check-")
    try:
        work = fixture.make(scratch)
        no_browsers = os.path.join(scratch, "no-browsers")
        os.makedirs(no_browsers)
        log_file = os.path.join(scratch, "serve.log")
        logged = open(log_file, "w", encoding="utf-8")
        server, base = fixture.serve(work, 8851, env={"SLIDE_DECK_SLIDE_THUMBS": "0", "PLAYWRIGHT_BROWSERS_PATH": no_browsers, "SLIDE_DECK_BROWSER": "playwright"}, stderr=logged)
        base = base.rstrip("/")
        known = None
        for _ in range(120):
            known = status(base + "/api/pictures")[2]
            if b"false" in known or b"true" in known:
                break
            time.sleep(0.25)
        expect(b'"pictures": false' in known, f"/api/pictures without a browser says {known!r}")
        asked = []
        with sync_playwright() as p:
            browser = p.chromium.launch()
            page = browser.new_page(viewport={"width": 1300, "height": 900})
            fixture.offline(page.context)
            page.on("request", lambda r: asked.append(r.url) if ("/thumbnails/" in r.url or "slide-thumb" in r.url) else None)
            page.add_init_script(fixture.LIST_VIEW)  # (the List's rows; Grid is the default)
            page.goto(base + "/")
            page.wait_for_selector("tr.talk")
            if not page.locator("tr.talk.open").count():
                page.locator("tr.talk .row-more").first.click()
                page.locator(".row-menu button", has_text="Show its slides").click()
            page.wait_for_selector(".thumb iframe")
            page.wait_for_timeout(2500)
            frames = page.locator(".thumb iframe").count()
            page.locator("#tab-slides").click()
            page.wait_for_timeout(1500)
            expect(not asked and frames > 0, f"without a browser the library page asked for {len(asked)} pictures ({asked[:3]}), showed {frames} live frames")
            # A search typed letter by letter shows each found slide's words and makes no frame; once it rests, only the
            # cards in view become live frames (each a whole page: 360 of them for six letters on 1,500 slides before).
            page.locator("#tab-talks").click()
            page.set_viewport_size({"width": 1300, "height": 520})
            page.locator("#search").press_sequentially("slide", delay=60)
            page.wait_for_selector("#found .thumb")
            page.locator("#found .thumb").first.scroll_into_view_if_needed()
            page.wait_for_timeout(60)
            typing = page.evaluate("() => ({ frames: document.querySelectorAll('#found .thumb iframe').length, words: document.querySelectorAll('#found .thumb-words').length })")
            page.wait_for_timeout(1500)
            rested = page.evaluate("""() => { const all = [...document.querySelectorAll('#found .thumb')];
              const seen = all.filter((t) => { const r = t.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
              return { all: all.length, seen: seen.length, frames: document.querySelectorAll('#found .thumb iframe').length,
                       framed: seen.filter((t) => t.querySelector('iframe')).length }; }""")
            expect(typing["frames"] == 0 and typing["words"] > 0 and rested["all"] > rested["seen"] > 0 and rested["frames"] == rested["framed"] == rested["seen"],
                   f"a search without pictures: words while typing, then live frames for the cards in view only: typing {typing}, resting {rested}")
            # Reuse slides asks for no slide's picture where none can be drawn, even before the page knows it.
            reuse = browser.new_page(viewport={"width": 1300, "height": 900})
            fixture.offline(reuse.context)
            reuse.on("request", lambda r: asked.append(r.url) if "slide-thumb" in r.url else None)
            reuse.goto(base + "/editor/?talk=check")
            reuse.wait_for_selector("html.deck-ready.editing")
            reuse.click(".tb-new [data-tool=new-slide-layout]")
            reuse.locator(".tb-menu [data-item=reuse-slides]").first.click()
            reuse.wait_for_selector(".ws-reuse .reuse-card")
            reuse.wait_for_timeout(1500)
            expect(not asked and reuse.locator(".ws-reuse .reuse-pic-text").count() > 0,
                   f"Reuse slides without a browser asked for {len(asked)} slide pictures ({asked[:2]})")
            browser.close()
        stray = status(base + "/thumbnails/check/1.png")[0]
        expect(stray == 410, f"a stray picture request is not answered 410: {stray}")
        expect(status(base + "/api/slide-thumb?slide=examples/plain/slide.html")[0] == 410, "a stray request for a slide's own picture is not answered 410")
        code, kind, body = status(base + "/favicon.ico")
        expect(code == 200 and kind == "image/svg+xml" and body.startswith(b"<svg"), f"/favicon.ico: {code} {kind}")
        server.terminate()
        server.wait(timeout=20)
        logged.close()
        log = open(log_file, encoding="utf-8").read()
        expect(log.count("cannot be drawn here") == 1 and log.count("/thumbnails/") == 0 and log.count("no picture") <= 1,
               f"the server's log says the miss more than once: {log[-600:]!r}")

        # An installed tool's own folder as the open library: read only, its caches in the data folder. (A copy of the
        # examples stands for the tool's folder, so that a regression writes there.)
        data = os.path.join(scratch, "data")
        examples = fixture.examples_copy(scratch)
        os.environ["SLIDE_DECK_DATA_DIR"] = data
        was_home, was_root, was_clone = deck.HOME, deck.ROOT, deck.tool_is_clone
        deck.HOME = deck.ROOT = examples
        deck.tool_is_clone = lambda: False
        try:
            under = lambda path: os.path.realpath(path).startswith(os.path.realpath(data) + os.sep)  # noqa: E731
            slide = next(iter(deck.all_slides()))
            expect(deck.examples_readonly(), "the installed tool's own folder is not read only")
            expect(all(under(p) for p in (deck.thumbnails_dir(), deck.exports_dir(), deck.cache_dir(), deck.thumbnail_path(slide))),
                   f"what is kept for the examples is not in the data folder: {deck.thumbnails_dir()}, {deck.exports_dir()}, {deck.cache_dir()}, {deck.thumbnail_path(slide)}")
            named = deck.names()[0]
            expect(not deck.presentation_dir(named) or under(deck.presentation_exports(named)), f"an example's exports go to {deck.presentation_exports(named)}")
            expect(deck.main(["new", "examples/never"]) == 1 and not os.path.exists(os.path.join(examples, "slides", "examples", "never")), "./slide new was not refused")
        finally:
            deck.HOME, deck.ROOT, deck.tool_is_clone = was_home, was_root, was_clone
            del os.environ["SLIDE_DECK_DATA_DIR"]
        expect(not deck.examples_readonly(), "a clone's library is read only")
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
