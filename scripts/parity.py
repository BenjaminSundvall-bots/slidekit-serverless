#!/usr/bin/env python3
"""Pictures of every slide of a library, and a comparison of two sets: the gate of every step that changes how
slides are drawn or stored (the folder per slide 2026-12-01, the looks, layers and areas migrations, 0.5's wrappers:
docs/PLAN-0.5.md). Run with Playwright under uv:

    uv run --with playwright==1.64.1 python -B scripts/parity.py shoot <library> <folder> [<library> <folder> …] [--tool DIR] [--modes M,…]
    uv run --with playwright==1.64.1 python -B scripts/parity.py compare <folder a> <folder b> [--tolerance N]
    uv run --with playwright==1.64.1 python -B scripts/parity.py twins <library a> <library b> <folder> [--modes M,…]
    uv run --with playwright==1.64.1 python -B scripts/parity.py before <git ref> <folder> [<library> …] [--modes M,…]

`shoot` copies the library into <folder>/library (only what a library holds: the server may write caches), adds a
presentation that shows every slide (`parity-every-slide`, none hidden, so a hidden slide or one in no presentation
is drawn too), starts the tool's server on the copy (the tool at --tool DIR, this one without) and draws each slide
of each presentation at 1280×720 as <folder>/<talk>-<n>-<mode>.png. The modes (comma-separated; thumb by default):
  thumb    as the thumbnails and ./slide shot draw it (?thumb=n);
  present  the presentation page, the slide on screen with its steps as they start;
  read     Read (?read), the slide as the reader's column shows it;
  export   the one-file export (./slide export --open single) opened from file://.
`compare` compares the pictures of the same name in two folders: equal when no channel of any pixel differs by
more than --tolerance (0 by default: exactly equal; the looks migration of 2026-11-30 allowed 24). It prints each
picture, the largest difference and how many channel values are over the tolerance, and exits 1 when one differs
or is missing.
`twins` shoots two libraries of the same slides with this tool and compares them by picture name: what
`./slide migrate --dry-run --pictures` runs on a library and its migrated copy. Since step 6 (0.5) this tool draws
format 2.0 only, so a format 1 library (tests/twins, a library before its migration) is not drawn as 0.4 drew it:
for a faithful "before" shoot it with --tool set to a 0.4 tool and `compare` the folders.
`before` draws the libraries (the tool's examples, tests/library and format/examples/library without any named)
with the tool as it was at <git ref> (`git archive` into <folder>/tool; its pictures drawn once per folder and kept)
and as it is now, and compares each; thumb and present by default.
Every command but compare holds the machine's one check slot (app/backend/slot.py) at the lowest priority, as a check
run does, and writes its line in out/TEST-TIME.md.
"""
import argparse
import base64
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import time
import urllib.request

from playwright.sync_api import sync_playwright

sys.dont_write_bytecode = True
ROOT = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "app", "backend"))
import slot  # noqa: E402 (the machine's one slot for check runs)

MODES = ("thumb", "present", "read", "export")
LIBRARY_PARTS = ("slides", "presentations", "themes", "layouts", "fonts", "library.json", "references.bib", "media.json")
EVERY = "parity-every-slide"
# (each wait at most 5 s: a picture that never loads, one not drawn or lazy, would hold the slot for good)
SETTLED = """async () => {
  const most = (promise) => Promise.race([promise, new Promise((done) => setTimeout(done, 5000))]);
  await most(Promise.all([...document.images].map((image) => image.decode().catch(() => {}))));
  await most(document.fonts.ready);
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
}"""
STILL = ("*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; }"
         " .deck-about { visibility: hidden !important; }")  # (an export's "Made <time>" line: when, not how, it draws)
DIFF = """async ([a, b, tolerance]) => {
  const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
  const [x, y] = await Promise.all([load(a), load(b)]);
  if (x.width !== y.width || x.height !== y.height) return { size: true, worst: 255, count: 0 };
  const pixels = (img) => { const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d"); g.drawImage(img, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
  const p = pixels(x), q = pixels(y);
  let worst = 0, count = 0;
  for (let i = 0; i < p.length; i++) { const d = Math.abs(p[i] - q[i]); if (d > worst) worst = d; if (d > tolerance) count++; }
  return { size: false, worst, count };
}"""


def copy_library(library, to):
    """The parts of a library (not a checkout's code, caches or history) copied to `to`, with a presentation of every slide."""
    shutil.rmtree(to, ignore_errors=True)
    os.makedirs(to)
    for part in LIBRARY_PARTS:
        src = os.path.join(library, part)
        if os.path.isdir(src):
            shutil.copytree(src, os.path.join(to, part), ignore=shutil.ignore_patterns(".cache", "exports", "thumbnail.png"))
        elif os.path.isfile(src):
            shutil.copy2(src, os.path.join(to, part))
    ids = []
    for where, dirs, files in os.walk(os.path.join(to, "slides")):
        dirs.sort()
        if "slide.html" in files:
            with open(os.path.join(where, "slide.html"), encoding="utf-8") as f:
                m = re.search(r"<section\b[^>]*\sid=\"([^\"]+)\"", f.read())
            if m:
                ids.append(m.group(1))
    os.makedirs(os.path.join(to, "presentations", EVERY), exist_ok=True)
    # (in the order of their ids, not their folders: a picture names the same slide when folders are renamed, as
    # the move to folders named by id does, 2026-12-09)
    with open(os.path.join(to, "presentations", EVERY, "presentation.json"), "w", encoding="utf-8") as f:
        json.dump({"id": EVERY, "title": "Every slide", "outline": [{"slide": i} for i in sorted(ids)]}, f, indent=2)
    return to


def serve_py(tool):
    """The tool's server: app/backend/ since the folder split (2026-12-09), scripts/ in a tool before it (`before REF`)."""
    for folder in (("app", "backend"), ("scripts",)):
        if os.path.isfile(os.path.join(tool, *folder, "serve.py")):
            return os.path.join(tool, *folder, "serve.py")
    return os.path.join(tool, "app", "backend", "serve.py")


def server(tool, library, config, port):
    """The tool's server on the library: (process, its address)."""
    env = {**os.environ, "SLIDE_DECK_HOME": library, "SLIDE_DECK_CONFIG_DIR": config, "XDG_CONFIG_HOME": config, "SLIDE_DECK_SLIDE_THUMBS": "0"}
    proc = subprocess.Popen([sys.executable, "-B", serve_py(tool), "--no-open", "--port", str(port)],
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, env=env)
    first = proc.stdout.readline()
    if " at " not in first:
        proc.terminate()
        sys.exit("error: the server did not start")
    return proc, first.split(" at ", 1)[1].split()[0].rstrip("/") + "/"


def shoot(library, folder, tool=ROOT, modes=("thumb",), port=8871):
    """Every slide of every presentation of a copy of `library`, drawn by the tool at `tool`, in each mode."""
    os.makedirs(folder, exist_ok=True)
    copy = copy_library(os.path.abspath(library), os.path.join(folder, "library"))
    config = os.path.join(folder, ".config")  # the tool's own preferences never change a picture
    os.makedirs(config, exist_ok=True)
    proc, base = server(tool, copy, config, port)
    made = 0
    try:
        with urllib.request.urlopen(base + "api/presentations", timeout=60) as r:
            listed = json.load(r)
        talks = sorted(t["name"] for t in (listed.get("presentations") if isinstance(listed, dict) else listed))
        counts = {}
        for talk in talks:
            with urllib.request.urlopen(base + "api/deck/" + talk, timeout=60) as r:
                counts[talk] = len(json.load(r).get("slides") or [])
        with sync_playwright() as p:
            browser = p.chromium.launch()
            context = browser.new_context(viewport={"width": 1280, "height": 720})
            context.route("**/*", lambda route: route.continue_() if route.request.url.startswith((base, "data:", "blob:", "file:")) else route.abort())
            page = context.new_page()
            page.set_default_timeout(30000)
            page.on("pageerror", lambda e: print(f"script error ({page.url}): {e}", flush=True))
            for talk in talks:
                for mode in modes:
                    made += SHOOTERS[mode](page, base, talk, counts[talk], folder, tool, copy, config)
            browser.close()
    finally:
        proc.terminate()
        proc.wait(timeout=10)
    print(f"{made} pictures of {len(talks)} presentations in {folder}", flush=True)
    return made


def _thumb(page, base, talk, count, folder, *_):
    for n in range(1, count + 1):
        page.goto(f"{base}presentations/{talk}/?thumb={n}")
        page.wait_for_selector("html.deck-ready", timeout=15000)
        page.evaluate(SETTLED)
        page.screenshot(path=os.path.join(folder, f"{talk}-{n}-thumb.png"), type="png")
    return count


def _walk(page, folder, talk, count, mode, element=None):
    """Each slide of the talk open in `page` (reveal.js), on screen in turn, pictured (the whole page, or `element`)."""
    page.add_style_tag(content=STILL)
    for n in range(1, count + 1):
        page.evaluate("(i) => Reveal.slide(i, 0, -1)", n - 1)
        page.wait_for_function("(i) => Reveal.getIndices().h === i", arg=n - 1)
        page.evaluate(SETTLED)
        page.mouse.move(0, 0)
        target = page.locator(element).first if element else page
        target.screenshot(path=os.path.join(folder, f"{talk}-{n}-{mode}.png"), type="png")
    return count


def _present(page, base, talk, count, folder, *_):
    page.goto(f"{base}presentations/{talk}/")
    page.wait_for_selector("html.deck-ready", timeout=15000)
    return _walk(page, folder, talk, count, "present")


def _read(page, base, talk, count, folder, *_):
    page.goto(f"{base}presentations/{talk}/?read")
    page.wait_for_selector("html.deck-ready", timeout=15000)
    return _walk(page, folder, talk, count, "read", ".reveal")


def _export(page, base, talk, count, folder, tool, library, config):
    out = os.path.join(folder, "exports", talk + ".html")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    env = {**os.environ, "SLIDE_DECK_HOME": library, "SLIDE_DECK_CONFIG_DIR": config, "XDG_CONFIG_HOME": config}
    done = subprocess.run([os.path.join(tool, "slide"), "export", talk, "--out", out, "--no-copy", "--no-pdf-backup", "--no-posters",
                           "--no-thumbs", "--force", "--open", "single"], env=env, capture_output=True, text=True)
    if done.returncode or not os.path.isfile(out):
        sys.exit(f"error: ./slide export {talk} failed: {(done.stderr or done.stdout).strip()[-400:]}")
    page.goto("file://" + out)
    page.wait_for_selector("html.deck-ready", timeout=30000)
    return _walk(page, folder, talk, count, "export")


SHOOTERS = {"thumb": _thumb, "present": _present, "read": _read, "export": _export}


def compare(a, b, tolerance=0, quiet=False, modes=None):
    """(pictures, differing, the largest difference) for the pictures of the same name in folders a and b (of those
    modes only, when given)."""
    names = sorted(set(f for f in os.listdir(a) if f.endswith(".png")) | set(f for f in os.listdir(b) if f.endswith(".png")))
    if modes:
        names = [n for n in names if n.rsplit("-", 1)[-1][:-len(".png")] in modes]
    bad, largest = [], 0
    uri = lambda path: "data:image/png;base64," + base64.b64encode(open(path, "rb").read()).decode()  # noqa: E731
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page()
        for name in names:
            left, right = os.path.join(a, name), os.path.join(b, name)
            if not (os.path.isfile(left) and os.path.isfile(right)):
                print(f"MISSING {name} in {'the second' if os.path.isfile(left) else 'the first'} set")
                bad.append(name)
                continue
            found = page.evaluate(DIFF, [uri(left), uri(right), tolerance])
            same = not found["size"] and found["count"] == 0
            largest = max(largest, found["worst"])
            if not same:
                bad.append(name)
            if not same or not quiet:
                print(f"{'same' if same else 'DIFFERS'} {name} (largest difference {found['worst']}/255, {found['count']} channel values over {tolerance})")
        browser.close()
    print(f"{len(names) - len(bad)} of {len(names)} pictures alike (tolerance {tolerance}/255; largest difference {largest}/255)", flush=True)
    return len(names), bad, largest


def tool_at(ref, folder):
    """The tool as it was at the git ref, unpacked into folder (once)."""
    if os.path.isfile(serve_py(folder)):
        return folder
    os.makedirs(folder, exist_ok=True)
    tar = folder.rstrip("/") + ".tar"
    subprocess.run(["git", "-C", ROOT, "archive", "--format=tar", "-o", tar, ref], check=True)
    with tarfile.open(tar) as t:
        try:
            t.extractall(folder, filter="data")
        except TypeError:  # (a Python before 3.11.4 has no filter: git's own archive is trusted)
            t.extractall(folder)
    os.remove(tar)
    return folder


def held(what, run):
    """`run()` holding the machine's one check slot at the lowest priority, written in out/TEST-TIME.md."""
    if not slot.take("parity.py " + what):
        sys.exit(slot.NO_WAIT)
    slot.lower()
    began, code = time.time(), 1
    try:
        code = run()
        return code
    finally:
        slot.log("parity " + what, "chromium", 1, 1, int(code == 0), time.time() - began)
        slot.release()


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0], formatter_class=argparse.RawDescriptionHelpFormatter, epilog=__doc__)
    parser.add_argument("command", choices=("shoot", "compare", "twins", "before"))
    parser.add_argument("paths", nargs="*")
    parser.add_argument("--tool", default=ROOT)
    parser.add_argument("--modes", default="")
    parser.add_argument("--tolerance", type=int, default=0)
    parser.add_argument("--port", type=int, default=8871)
    args = parser.parse_args(argv)
    modes = tuple(m for m in (args.modes or "").split(",") if m)
    if any(m not in MODES for m in modes):
        parser.error(f"modes are {', '.join(MODES)}")
    p = [os.path.abspath(x) for x in args.paths]
    if args.command == "compare":
        if len(p) != 2:
            parser.error("compare <folder a> <folder b>")
        return 1 if compare(p[0], p[1], args.tolerance)[1] else 0
    if args.command == "shoot":
        if len(p) < 2 or len(p) % 2:
            parser.error("shoot <library> <folder> [<library> <folder> …]")
        # (several libraries in one hold of the slot: a baseline of every library at one commit)
        return held("shoot " + " ".join(args.paths), lambda: ([shoot(p[k], p[k + 1], os.path.abspath(args.tool), modes or ("thumb",), args.port)
                                                              for k in range(0, len(p), 2)], 0)[1])
    if args.command == "twins":
        if len(p) != 3:
            parser.error("twins <library a> <library b> <folder>")

        def twins():
            for k, lib in enumerate(p[:2]):
                shoot(lib, os.path.join(p[2], "ab"[k]), ROOT, modes or MODES, args.port)
            return 1 if compare(os.path.join(p[2], "a"), os.path.join(p[2], "b"), args.tolerance)[1] else 0
        return held("twins " + " ".join(args.paths), twins)
    if len(p) < 2:
        parser.error("before <git ref> <folder> [<library> …]")
    ref, folder = args.paths[0], p[1]
    libraries = p[2:] or [ROOT, os.path.join(ROOT, "tests", "library"), os.path.join(ROOT, "format", "examples", "library")]

    def before():
        old = tool_at(ref, os.path.join(folder, "tool"))
        failed, summary = 0, []
        for lib in libraries:
            where = os.path.join(folder, "-".join(os.path.normpath(lib).split(os.sep)[-2:]))
            wanted = modes or ("thumb", "present")
            # (the old tool's pictures are drawn once per folder and mode, and kept: .done-<mode>)
            missing = [m for m in wanted if not os.path.isfile(os.path.join(where, "before", ".done-" + m))]
            if missing:
                shoot(lib, os.path.join(where, "before"), old, missing, args.port)
                for m in missing:
                    open(os.path.join(where, "before", ".done-" + m), "w").close()
            after = os.path.join(where, "after")
            for name in os.listdir(after) if os.path.isdir(after) else []:
                if name.endswith(".png"):
                    os.remove(os.path.join(after, name))
            shoot(lib, after, ROOT, wanted, args.port)
            n, bad, largest = compare(os.path.join(where, "before"), after, args.tolerance, quiet=True, modes=wanted)
            summary.append(f"{lib}: {n - len(bad)} of {n} alike, largest difference {largest}/255")
            failed += len(bad)
        print("\n".join(summary))
        return 1 if failed else 0
    return held("before " + " ".join(args.paths), before)


if __name__ == "__main__":
    sys.exit(main())
