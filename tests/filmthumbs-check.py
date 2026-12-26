#!/usr/bin/env python3
"""The filmstrip of an exported file (2026-12-01): ./slide export draws one small picture per slide with
Chromium and puts it in the file, and the presenter view's strip shows those, served as the web
does (GitLab Pages) and opened from disk. Without Chromium the export says so and the strip shows
the slides' titles.

usage: uv run --with playwright==1.64.1 python -B tests/filmthumbs-check.py
"""
import json
import os
import re
import subprocess
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def carried(path):
    """The pictures the file holds (window.SLIDE_DECK.thumbs) and its number of slides."""
    text = open(path, encoding="utf-8").read().replace("<\\/", "</").replace("<\\!--", "<!--")
    start = text.index("window.SLIDE_DECK = ") + len("window.SLIDE_DECK = ")
    data = json.JSONDecoder().raw_decode(text, start)[0]
    return data.get("thumbs"), len(data["slides"])


def export(work, out, env=None):
    return subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", "check", "--out", out, "--no-copy", "--no-posters", "--no-pdf-backup"],
                          env={**os.environ, "SLIDE_DECK_HOME": work, **(env or {})}, capture_output=True, text=True)


def main():
    s = fixture.session(browser=False)
    work, scratch = s.work, s.scratch
    site = os.path.join(scratch, "public")
    os.makedirs(site)
    made = export(work, os.path.join(site, "index.html"))
    expect(made.returncode == 0, f"the export failed: {made.stderr[-300:]}")
    thumbs, slides = carried(os.path.join(site, "index.html"))
    expect(isinstance(thumbs, list) and len(thumbs) == slides and all(t and re.match(r"data:image/(webp|jpeg);base64,", t) for t in thumbs),
           f"the file carries a picture per slide: {slides} slides, {len(thumbs or [])} pictures")
    said = re.search(r"the filmstrip's pictures: (\d+) of (\d+) slides, (WEBP|JPEG) 240×135, ([\d.]+ [kM]B) \(([\d.]+)% of the file\)", made.stdout)
    expect(bool(said) and said.group(1) == said.group(2), f"the export reports the pictures and their size: {made.stdout[-400:]}")
    web = subprocess.Popen([sys.executable, "-m", "http.server", "8837", "--bind", "127.0.0.1", "--directory", site], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    fixture.SERVERS.append(web)  # (stopped at exit by fixture)
    # Without Chromium: no browser can start (nothing on the PATH, Playwright's own nowhere).
    bare = os.path.join(scratch, "bare.html")
    tools = os.path.join(scratch, "bin")
    os.makedirs(tools)
    os.symlink(sys.executable, os.path.join(tools, "python3"))
    plain = export(work, bare, {"PATH": tools, "PLAYWRIGHT_BROWSERS_PATH": os.path.join(scratch, "no-browsers"), "SLIDE_DECK_BROWSER": "playwright"})
    expect(plain.returncode == 0 and carried(bare)[0] is None and "no pictures in the presenter view's filmstrip" in plain.stderr,
           f"without Chromium: the export goes on, says so, and holds no pictures: {plain.returncode}, {plain.stderr[-300:]}")
    for where in ("http://127.0.0.1:8837/index.html", "file://" + os.path.join(site, "index.html"), "file://" + bare):
        page = s.new_page(viewport=(1600, 900))
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        for _ in range(40):
            try:
                page.goto(where + "?present#/1")
                break
            except Exception:  # noqa: BLE001 (the little server is starting)
                page.wait_for_timeout(250)
        how = "without pictures" if where.endswith("bare.html") else "from disk" if where.startswith("file:") else "on the web"
        page.wait_for_selector(".pv-film")
        page.wait_for_timeout(1200)
        drawn = page.evaluate("""(() => { const all = [...document.querySelectorAll('.pv-film')];
          const images = all.map((f) => f.querySelector('img')).filter(Boolean);
          return { films: all.length, images: images.length, data: images.every((i) => i.src.startsWith('data:image/')),
            loaded: images.filter((i) => i.complete && i.naturalWidth === 240).length,
            titles: all.every((f) => f.querySelector('.pv-film-title').textContent.trim().length > 0) }; })()""")
        if how == "without pictures":
            expect(drawn["images"] == 0 and drawn["titles"] and not errors, f"{how}: the strip shows the titles: {drawn}, {errors}")
        else:
            expect(drawn["images"] >= 3 and drawn["data"] and drawn["loaded"] == drawn["images"] and not errors,
                   f"{how}: the strip shows the file's own pictures: {drawn}, {errors}")
        if os.environ.get("SHOT"):
            page.locator(".pv-strip").screenshot(path=os.environ["SHOT"].replace(".png", "-" + how.replace(" ", "-") + ".png"))
        page.close()
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
