#!/usr/bin/env python3
"""The first run for a newcomer (item 7 of 0.1), in a browser: a server with no library set (no
SLIDE_DECK_HOME, an empty config folder of the check's own) shows the welcome on the library page;
"Not now" hides it in that browser (a clone may show its own demo first); "Make my library"
makes the folder asked for, a git repository with one commit, with the examples (the pitch and the
tutorial), names it in the config file and opens the pitch in the editor; afterwards there is no
welcome. One's real config and ~/slides are never touched.

usage: uv run --with playwright==1.64.1 python -B tests/firstrun-check.py
"""
import json
import os
import shutil
import sys
import tempfile

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

from fixture import expect  # noqa: E402  (one copy for every check)


def main():
    scratch = tempfile.mkdtemp(prefix="slide-deck-firstrun-check-")
    config, library = os.path.join(scratch, "config"), os.path.join(scratch, "my slides")
    # With no library set the server opens the tool's own folder: what it keeps for it goes to the check's own data
    # folder, and the page asks for no pictures of slides, so none is drawn into the tool's thumbnails/ either.
    os.makedirs(config)
    with open(os.path.join(config, "settings.json"), "w", encoding="utf-8") as f:
        f.write('{"library.thumbnails": false}')  # (no pictures of slides asked for)
    server, base = fixture.serve(None, 8811, env={"SLIDE_DECK_CONFIG_DIR": config, "SLIDE_DECK_SLIDE_THUMBS": "0", "SLIDE_DECK_BACKFILL": "0", "SLIDE_DECK_HOME": None,
                                                  "SLIDE_DECK_DATA_DIR": os.path.join(scratch, "data")})
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            page = browser.new_page()
            fixture.offline(page.context)
            page.goto(base)
            page.wait_for_selector(".first-run")
            offered = page.locator(".first-run input[type=text]").input_value()
            expect(offered == deck.places.default_library(), f"the welcome offers {offered!r}, not ~/slides")
            expect(page.locator(".first-run label", has_text="With the examples").locator("input").is_checked(), "the examples are not ticked by default")
            # Pictures of slides can be drawn here (Playwright's Chromium), so no browser download is offered.
            expect(page.locator(".first-run-browser").count() == 0, "the welcome offers a browser download where one draws pictures already")
            expect(page.locator(".first-run button", has_text="Not now").count() == 1, "a clone's welcome has no Not now")
            page.locator(".first-run button", has_text="Not now").click()
            expect(page.locator(".first-run").count() == 0, "Not now did not hide the welcome")
            page.reload()
            page.wait_for_selector("#where")
            page.wait_for_timeout(300)
            expect(page.locator(".first-run").count() == 0, "the welcome came back after Not now and a reload")
            page.evaluate("localStorage.clear()")
            page.reload()
            page.wait_for_selector(".first-run")
            page.locator(".first-run input[type=text]").fill(library)
            page.locator(".first-run button", has_text="Make my library").click()
            page.wait_for_url("**/editor/?talk=pitch", timeout=30000)
            page.wait_for_selector("html.deck-ready.editing")
            expect(all(os.path.isfile(os.path.join(library, "presentations", n, "presentation.json")) for n in deck.EXAMPLES)
                   and os.path.isfile(os.path.join(library, "library.json")), f"the library has not got the examples: {os.listdir(library) if os.path.isdir(library) else 'no folder'}")
            log = fixture.git(library, "log", "--format=%s").splitlines()
            expect(log == ["library: created"], f"the library's history is {log}")
            named = json.load(open(os.path.join(config, "config.json"), encoding="utf-8")).get("library")
            expect(named == library, f"the config file names {named!r}")
            page.goto(base)
            page.wait_for_selector("#where")
            page.wait_for_timeout(300)
            expect(page.locator(".first-run").count() == 0 and "my slides" in page.locator("#where").inner_text(),
                   f"after the library is made the page says {page.locator('#where').inner_text()!r} (welcome shown: {page.locator('.first-run').count()})")
            browser.close()
    finally:
        server.terminate()
        server.wait(timeout=10)
        shutil.rmtree(scratch, ignore_errors=True)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
