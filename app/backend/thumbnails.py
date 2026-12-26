#!/usr/bin/env python3
"""Draw pictures of slides for the picker with a headless Chromium (started by the server's pictures.py).

The picker shows slides as small pictures: a picture costs the page one small file, a live
frame a whole reveal.js start. pictures.py starts this script through uv and Playwright when a
picture is missing and keeps it running while pictures are being asked for, so the browser
is started once and each further picture takes about a tenth of a second. Each slide is
opened as /presentations/<deck>/?thumb=<n>, which shows it alone with no player, video or
embedded page, and nothing but this computer is contacted.

It prints "ready" when the browser is up, then reads jobs from standard input, one JSON
object per line, {"deck": name, "n": 1, "key": file name}, and answers each with a line
{"key": …, "ok": true or false}. It ends when its input ends. Exit status 3 means no
browser could be started. A job with "measure": true reads the talk's measuring page instead
(?measure: every thing's place, for ./slide export --pptx) and answers with it ("measured").

usage: thumbnails.py <server address> <folder> <width> <height>
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import browsers  # noqa: E402

SETTLED = """async () => {
  await Promise.all([...document.images].map((image) => image.decode().catch(() => {})));
  await document.fonts.ready;
}"""


def measure(page, base, job):
    """A job {"deck", "key", "measure": true}: the talk's measuring page (?measure, viewer/measure.js) read
    once it is done; {"key", "ok", "measured": {measured, pictures, slides}} (app/backend/shot.py, measure)."""
    try:
        page.goto(f"{base}presentations/{job['deck']}/?measure")
        page.wait_for_function("() => window.SlideMeasure && window.SlideMeasure.done || document.documentElement.classList.contains('deck-failed')",
                               timeout=int(job.get("timeout", 120)) * 1000)
        got = page.evaluate("() => window.SlideMeasure ? { result: window.SlideMeasure.result, error: window.SlideMeasure.error } : { error: 'the slides could not be drawn' }")
        if got.get("error") or not got.get("result"):
            raise RuntimeError(got.get("error") or "nothing was measured")
        return {"key": job["key"], "ok": True, "measured": got["result"]}
    except Exception as e:  # noqa: BLE001 (said, and the export goes on with its estimate)
        print(f"thumbnails: {job['deck']}: not measured: {str(e).splitlines()[0]}", file=sys.stderr)
        return {"key": job["key"], "ok": False}


def sized(page, width, height):
    """The window as the slide's proportions (a presentation's size: format SPEC), as high as asked: a 4:3 slide's
    picture is 4:3 and fills it, never a 16:9 one with sides. The pages show it whole (object-fit: contain)."""
    ratio = page.evaluate("() => window.Reveal ? Reveal.getConfig().width / Reveal.getConfig().height : 0") or width / height
    want = {"width": max(1, round(height * ratio)), "height": height}
    if page.viewport_size != want:
        page.set_viewport_size(want)
        page.evaluate("() => new Promise((done) => { if (window.Reveal) Reveal.layout(); requestAnimationFrame(() => requestAnimationFrame(done)); })")


def main():
    base, target = sys.argv[1].rstrip("/") + "/", sys.argv[2]
    width, height = int(sys.argv[3]), int(sys.argv[4])
    os.makedirs(target, exist_ok=True)
    with sync_playwright() as p:
        try:
            # A Chrome, Chromium or Edge already installed, else Playwright's own (app/backend/browsers.py).
            browser, _which = browsers.launch(p)
        except Exception as e:
            print(f"thumbnails: no browser: {str(e).splitlines()[0]}", file=sys.stderr)
            return 3
        context = browser.new_context(viewport={"width": width, "height": height})
        # A picture never needs the internet; a slide that asks for it gets nothing.
        context.route("**/*", lambda route: route.continue_() if route.request.url.startswith((base, "data:", "blob:"))
                      else route.abort())
        page = context.new_page()
        print("ready", flush=True)
        for line in sys.stdin:
            try:
                job = json.loads(line)
            except ValueError:
                continue
            if job.get("measure"):
                print(json.dumps(measure(page, base, job)), flush=True)
                continue
            # "path": where to write instead (a slide's own thumbnail.png in its folder, app/backend/pictures.py).
            path = job["path"] if str(job.get("path", "")).endswith(".png") else os.path.join(target, job["key"] + ".png")
            try:
                # "extra": more of the address, "&staged=1&slide=…", for ./slide shot (app/backend/shot.py).
                page.goto(f"{base}presentations/{job['deck']}/?thumb={job['n']}{job.get('extra', '')}")
                page.wait_for_selector("html.deck-ready", timeout=15000)
                sized(page, width, height)
                if "comments=1" in job.get("extra", ""):  # (./slide shot --comments: the marks are drawn after the slide)
                    page.wait_for_selector("html.comment-marks-drawn", state="attached", timeout=8000)
                page.evaluate(SETTLED)
                # Taken as bytes, not with path=: Playwright makes the missing folders for a path, so a job queued
                # for a slide deleted meanwhile put its folder back with only the picture in it. Such a job is dropped.
                picture = page.screenshot(type="png")
                done = os.path.isdir(os.path.dirname(path))
                if done:
                    with open(path + ".part", "wb") as f:
                        f.write(picture)
                    os.replace(path + ".part", path)
            except Exception as e:  # one slide that cannot be drawn must not stop the others
                print(f"thumbnails: {job['deck']} slide {job['n']}: {str(e).splitlines()[0]}", file=sys.stderr)
                done = False
            print(json.dumps({"key": job["key"], "ok": done}), flush=True)
        browser.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
