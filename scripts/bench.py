#!/usr/bin/env python3
"""The benchmark: how fast and how light the tool is, measured on fixed data (docs/BENCH.md). From a checkout of the tool.

Four generated libraries (bench_data.py; each tool gets them in the slide format it reads, format 1
or 2.0, from one description), each served by a fresh server of the tool under test with
an empty configuration, opened in a headless browser at 1366×768 with nothing leaving the machine.
Openings are timed inside the page, from the navigation's start to the frame after the page's ready
mark; actions from the real key or pointer press (a capture listener in the page) to the second frame
after the change is in the page. One warm-up round is thrown away, then the rounds are taken in turn
across the measures of a dataset. It measures and never judges: nothing fails.

This file stands alone (it imports nothing of the tool's), so it can drive an older version's tree.

usage: bench.py [--browser chromium|firefox|both] [--rounds N] [--repeats N] [--data one,talk,...]
                [--only opening,working,memory,size] [--full] [--out FILE] [--md FILE]
                [--compare FILE_OR_REF] [--tool PATH] [--keep] [--no-wait]
  --rounds   rounds after the warm-up (3; 5 with --full)
  --full     every measure on every dataset docs/BENCH.md names, 5 rounds (the default leaves typing
             and saving on the 300-slide talk out: they came out as on the 30-slide one)
  --out      the result as JSON (default out/bench/<date>-<commit>.json in this checkout)
  --md       the report as Markdown too
  --compare  a saved result, or a git tag or commit: that version is unpacked (git archive) and the
             two are measured in turn, each on its own server and its own copy of the data in the
             form it reads, so a busy moment lands on both
  --tool     the tool's folder to measure (default this checkout)
  --keep     keep the temporary folder (the libraries, the exports) and say where it is
  --no-wait  it runs alone, waiting for every check run to end (app/backend/slot.py); with this it ends at once
"""
import argparse
import datetime
import fnmatch
import io
import json
import os
import platform
import re
import shutil
import signal
import statistics
import subprocess
import sys
import tarfile
import tempfile
import textwrap
import threading
import time
import urllib.parse
import urllib.request

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(1, os.path.join(os.path.dirname(HERE), "app", "backend"))  # (slot.py)
import bench_data  # noqa: E402
import bench_report  # noqa: E402
import slot  # noqa: E402 (the machine's slots for check runs, all taken by the bench; standard library only, as this file)

CHECKOUT = os.path.dirname(HERE)
VIEWPORT = (1366, 768)
PHRASE = "sediment basin"  # typed a letter at a time into the searches (the data's words)
OPEN_TIMEOUT, ACTION_TIMEOUT = 60000, 10000
OUTSIDE = re.compile(r"^(?:https?|wss?)://(?!(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:[/?#]|$))")

# id, question, what, unit, scale, datasets (None: no dataset)
MEASURES = [
    ("open.library", "opening", "Library page ready", "ms", "open", ("one", "library")),
    ("open.editor", "opening", "Editor ready", "ms", "open", ("one", "talk", "long")),
    ("open.read", "opening", "Read ready (live)", "ms", "open", ("one", "talk", "long")),
    ("open.file", "opening", "Read ready, the exported file from disk", "ms", "open", ("talk", "long")),
    ("open.export", "opening", "Making the export (./slide export, no browser)", "ms", "open", ("talk", "long")),
    ("work.search", "working", "Library page: a letter in the search to the list drawn", "ms", "action", ("library",)),
    ("work.reuse", "working", "Reuse slides: a letter to the list drawn", "ms", "action", ("library",)),
    ("work.present", "working", "Presenting: next slide", "ms", "action", ("talk", "long")),
    ("work.switch", "working", "Editor: another slide, click to drawn", "ms", "action", ("talk", "long")),
    ("work.type", "working", "Editor: a letter typed to drawn", "ms", "action", ("talk", "long")),
    ("work.save", "working", "Saving a slide: sent to the server's answer", "ms", "open", ("talk", "long")),
    *[(f"mem.{page}.{kind}", "memory", f"{label}: {'memory' if kind == 'heap' else 'DOM nodes'}", "MB" if kind == "heap" else "count",
       "heap" if kind == "heap" else None, sets)
      for page, label, sets in (("library", "Library page", ("talk", "library")), ("editor", "Editor", ("talk", "long")), ("read", "Read", ("talk", "long")))
      for kind in ("heap", "nodes")],
    ("mem.read.after", "memory", "Read: memory after every slide", "MB", "heap", ("talk", "long")),
    ("mem.server", "memory", "The server's memory after its pages were served", "MB", "process", ("talk", "library")),
    # A first visit: the code (the page, scripts, styles, fonts, the API's answers) with the word, the talk's pictures
    # beside it without one, the requests as one count; the total (size.visit, code and pictures together, as before
    # the split) is kept in the result for older results and shown only beside one (bench_report.FIRST_VISIT).
    *[(f"size.{what}.{page}", "size", f"{label}: {said}", unit, "visit" if what == "code" else None, ("talk",))
      for page, label in (("library", "Library page"), ("editor", "Editor"), ("read", "Read"))
      for what, said, unit in (("code", "code downloaded on a first visit", "kB"), ("pictures", "pictures downloaded on a first visit", "kB"),
                               ("requests", "requests on a first visit", "count"), ("visit", "everything downloaded on a first visit", "kB"))],
    ("size.export", "size", "The exported file", "MB", "export", ("one", "talk", "long")),
    ("size.tool", "size", "On disk: the tool's own files", "MB", "disk", (None,)),
    ("size.vendor", "size", "On disk: reveal.js with KaTeX (vendor/)", "MB", "disk", (None,)),
    ("size.fonts", "size", "On disk: the fonts that come with the tool (app/theme/fonts/)", "MB", "disk", (None,)),
]
BY_ID = {m[0]: m for m in MEASURES}
# No browser takes part in these: measured once per run ("browser": null); the heap only in Chromium (through its DevTools).
ANY_BROWSER = {"open.export", "size.export", "mem.server", "size.tool", "size.vendor", "size.fonts"}
# What the default run leaves out and --full takes (row id, dataset).
NOT_DEFAULT = {("work.type", "long"), ("work.save", "long")}
# One figure, not a timing: one sample, from the last round.
VISIT = ("code", "pictures", "requests", "visit")  # (a first visit's rows, size.<what>.<page>)
ONCE = {"mem.read.after", "size.export"} | {f"size.{what}.{page}" for what in VISIT for page in ("library", "editor", "read")}
# The library page lists slides by their words (View → Pictures of slides off): with no picture browser it would
# otherwise draw every slide it shows as a live frame, which is not the normal case.
WORDS_VIEW = "try { localStorage.setItem('library:thumbnails', '\"off\"'); } catch (e) {}\n"
CHROMIUM_ONLY = {m[0] for m in MEASURES if m[0].startswith("mem.") and m[0] != "mem.server"}
# The pages: address, ready mark (the one the checks wait for), the rows a visit to it gives.
PAGES = {
    "library": ("{base}/", ".talk-card, tr.talk", ["open.library", "mem.library.heap", "mem.library.nodes", *[f"size.{w}.library" for w in VISIT], "work.search"]),
    "editor": ("{base}/editor/?talk={talk}", "html.deck-ready.editing", ["open.editor", "mem.editor.heap", "mem.editor.nodes", *[f"size.{w}.editor" for w in VISIT],
                                                                        "work.switch", "work.type", "work.save", "work.reuse"]),
    "read": ("{base}/presentations/{talk}/?study", "html.deck-ready .st-notes", ["open.read", "mem.read.heap", "mem.read.nodes", *[f"size.{w}.read" for w in VISIT], "mem.read.after"]),
    "single": ("{base}/presentations/{talk}/?single", "html.deck-ready", ["work.present"]),
    "file": ("file://{file}?study", "html.deck-ready .st-notes", ["open.file"]),
}

# In every page: the ready mark watched for (its frame's time kept), and the clock for actions. arm(event, test) starts
# at that event in a capture listener on window (before the page's own), and stops two frames after test() holds,
# looked at whenever the page's DOM changes.
INIT = """(() => {
  if (window.top !== window) return;
  try { performance.setResourceTimingBufferSize(100000); } catch (e) {}
  const B = window.__bench = { ready: null, done: [], off: null };
  const want = %READY%;
  // What the page transferred so far: in all, and the pictures apart (picture() in docs/BENCH.md's words: an <img> or an
  // SVG <image> asked for it, or its address's path ends in a picture's extension; a CSS background is "css", as a font
  // is in Chromium, and Firefox names fonts and icons "other", so there the extension decides). The rest is code: the page, scripts, styles,
  // fonts, the API's answers.
  const kinds = ["png", "jpg", "jpeg", "webp", "gif", "svg", "avif"];
  const picture = (e) => { if (e.initiatorType === "img" || e.initiatorType === "image") return true;
    let path = e.name; try { path = new URL(e.name).pathname; } catch (x) {}
    return kinds.includes(path.slice(path.lastIndexOf(".") + 1).toLowerCase()); };
  B.loaded = () => { const all = performance.getEntriesByType("resource"), nav = performance.getEntriesByType("navigation")[0];
    const out = { requests: all.length + 1, bytes: (nav && nav.transferSize) || 0, pictures: { requests: 0, bytes: 0 } };
    for (const e of all) { const n = e.transferSize || 0; out.bytes += n; if (picture(e)) { out.pictures.requests += 1; out.pictures.bytes += n; } }
    out.code = { requests: out.requests - out.pictures.requests, bytes: out.bytes - out.pictures.bytes };
    return out; };
  const look = () => {
    if (B.seen || !document.querySelector(want)) return;
    B.seen = true;
    watch.disconnect();
    requestAnimationFrame(() => { const t = performance.now(); B.at = B.loaded(); B.ready = t; });
  };
  const watch = new MutationObserver(look);
  watch.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  const shown = () => document.querySelector("body > .reveal section.present");
  const tests = {
    slide: [() => Reveal.getCurrentSlide(), (from) => Reveal.getCurrentSlide() !== from],
    found: [() => document.getElementById("found").firstChild, (from) => document.getElementById("found").firstChild !== from],
    grid: [() => document.querySelector(".reuse-grid").firstChild, (from) => document.querySelector(".reuse-grid").firstChild !== from],
    text: [() => shown().textContent.length, (from) => shown().textContent.length > from],
  };
  B.arm = (type, name) => {
    if (B.off) B.off();
    const [take, test] = tests[name], from = take();
    let t0 = null, seen = null, done;
    B.pending = new Promise((resolve) => { done = resolve; });
    const end = () => {
      if (!seen || !test(from)) return;
      seen.disconnect();
      seen = null;
      requestAnimationFrame(() => requestAnimationFrame(() => done(performance.now() - t0)));
    };
    const start = () => {
      window.removeEventListener(type, start, true);
      t0 = performance.now();
      seen = new MutationObserver(end);
      seen.observe(document, { childList: true, subtree: true, characterData: true, attributes: true });
    };
    B.off = () => { window.removeEventListener(type, start, true); if (seen) seen.disconnect(); };
    window.addEventListener(type, start, true);
  };
  // The time of the action armed last, once it is drawn; refused after `ms` (nothing drawn, or the event never came).
  B.wait = (ms) => Promise.race([B.pending, new Promise((_, no) => setTimeout(() => no(new Error("nothing drawn within " + ms + " ms")), ms))]);
})();"""
# Every slide of Read shown in turn, quickly: the page's own work after each change done (a task), a frame drawn every
# tenth slide (a frame for each would be 5 s of a 300-slide talk, every round).
VISIT_ALL = """async () => { const n = Reveal.getTotalSlides();
  for (let k = 0; k < n; k++) { Reveal.slide(k); await new Promise((r) => (k % 10 === 9 ? requestAnimationFrame(r) : setTimeout(r, 0))); }
  Reveal.slide(0); return n; }"""


def _die_with_parent():
    try:
        import ctypes
        ctypes.CDLL("libc.so.6", use_errno=True).prctl(1, signal.SIGTERM)  # PR_SET_PDEATHSIG
    except (OSError, AttributeError):
        pass


def git(folder, *arguments, check=False):
    p = subprocess.run(["git", "-C", folder, *arguments], capture_output=True, text=True)
    if check and p.returncode:
        raise RuntimeError(p.stderr.strip() or f"git {arguments[0]} failed")
    return p.stdout.strip() if p.returncode == 0 else None


def tool_python(tool, name):
    """A Python file of the tool in `tool`: app/backend/ since the folder split (2026-12-09), scripts/ in a tool before it
    (--compare with an older tag)."""
    for folder in (("app", "backend"), ("scripts",)):
        if os.path.isfile(os.path.join(tool, *folder, name)):
            return os.path.join(tool, *folder, name)
    return os.path.join(tool, "app", "backend", name)


def environment(lib, config):
    """The tool's environment for this library: its own empty configuration, and no browser for slide pictures, so they
    are "not possible" and the pages ask for none (SLIDE_DECK_SLIDE_THUMBS=0 too: no drawing ahead, in any version)."""
    return {**os.environ, "SLIDE_DECK_HOME": lib, "XDG_CONFIG_HOME": os.path.dirname(config), "SLIDE_DECK_CONFIG_DIR": config,
            "SLIDE_DECK_BROWSER": "none", "SLIDE_DECK_SLIDE_THUMBS": "0"}


def serve(tool, lib, config):
    """The tool's server on this library, on a free port: (the process, its address without a slash at the end)."""
    server = subprocess.Popen([sys.executable, "-B", tool_python(tool, "serve.py"), "--no-open", "--port", "0"],
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, env=environment(lib, config),
                              preexec_fn=_die_with_parent if sys.platform.startswith("linux") else None)
    first = server.stdout.readline()
    if " at " not in first:
        server.kill()
        raise RuntimeError(f"the server did not start: {first.strip() or 'no answer'}")
    threading.Thread(target=server.stdout.read, daemon=True).start()  # (whatever else it says, so it never blocks)
    return server, first.split(" at ", 1)[1].split()[0].rstrip("/")


def stop(server):
    server.terminate()
    try:
        server.wait(timeout=10)
    except subprocess.TimeoutExpired:
        server.kill()


def resident_mb(pid):
    """A process's resident memory in MB."""
    try:
        with open(f"/proc/{pid}/status", encoding="utf-8") as f:
            kb = next(int(line.split()[1]) for line in f if line.startswith("VmRSS:"))
    except (OSError, StopIteration):
        kb = int(subprocess.run(["ps", "-o", "rss=", "-p", str(pid)], capture_output=True, text=True, check=True).stdout.split()[0])
    return kb * 1024 / 1e6


def cpu_ns(pid):
    """The server's CPU time so far in ns, all its threads (Linux); None elsewhere."""
    try:
        return sum(int(open(f"/proc/{pid}/task/{t}/schedstat").read().split()[0]) for t in os.listdir(f"/proc/{pid}/task"))
    except (OSError, ValueError, IndexError):
        return None


def children(pid):
    """The server's child processes (a git it started, say)."""
    try:
        return [c for t in os.listdir(f"/proc/{pid}/task") for c in open(f"/proc/{pid}/task/{t}/children").read().split()]
    except OSError:
        p = subprocess.run(["pgrep", "-P", str(pid)], capture_output=True, text=True)
        return p.stdout.split()


def leftover(server, lib, base, talk):
    """What is still going on from the measure before, in words; empty when nothing is: the server using CPU (over 1 ms
    in 50 ms; Linux only), a process it started, git's index lock in the library, a presenter view the server still
    thinks is showing the talk (Read would then follow it)."""
    said, before = [], cpu_ns(server.pid)
    time.sleep(0.05)
    after = cpu_ns(server.pid)
    if before is not None and after is not None and after - before > 1e6:
        said.append(f"server busy ({(after - before) / 1e6:.0f} ms of CPU in 50 ms)")
    if children(server.pid):
        said.append("a process of the server's")
    if os.path.exists(os.path.join(lib, ".git", "index.lock")):
        said.append("git at work")
    try:
        with urllib.request.urlopen(f"{base}/api/live?talk={urllib.parse.quote(talk)}", timeout=2) as r:
            if json.load(r).get("live"):
                said.append("a presenter view still live")
    except (OSError, ValueError):
        pass  # (an older server without it)
    return said


def settle(server, lib, base, talk, limit=5.0):
    """Until nothing is left from the measure before (leftover), at most `limit` s: (ms waited, what was there at first,
    what is still there when the limit ran out)."""
    began = time.time()
    first = said = leftover(server, lib, base, talk)
    while said and time.time() - began < limit:
        said = leftover(server, lib, base, talk)
    return round((time.time() - began) * 1000), first, said


def offline(context):
    """Every request that leaves this machine aborted."""
    context.route(OUTSIDE, lambda route: route.abort())
    context.route_web_socket(OUTSIDE, lambda ws: ws.close())


def open_page(browser, url, ready, first=""):
    """A new context at url (`first` run before the page's own scripts), timed in the page to the frame after `ready`:
    (context, page, what the page said)."""
    context = browser.new_context(viewport={"width": VIEWPORT[0], "height": VIEWPORT[1]})
    offline(context)
    context.add_init_script(first + INIT.replace("%READY%", json.dumps(ready)))
    page = context.new_page()
    page.flight = [0]
    page.on("request", lambda r: page.flight.__setitem__(0, page.flight[0] + 1))
    page.on("requestfinished", lambda r: page.flight.__setitem__(0, page.flight[0] - 1))
    page.on("requestfailed", lambda r: page.flight.__setitem__(0, page.flight[0] - 1))
    try:
        page.goto(url, wait_until="commit", timeout=OPEN_TIMEOUT)
        page.wait_for_function("window.__bench && __bench.ready !== null", timeout=OPEN_TIMEOUT)
    except Exception:
        context.close()
        raise
    said = page.evaluate("({ ready: __bench.ready, ...__bench.at })")
    try:  # (the first paint's entry may be handed to the page a moment after it is ready)
        said["paint"] = page.wait_for_function("(performance.getEntriesByName('first-contentful-paint')[0] || {}).startTime", timeout=2000).json_value()
    except Exception:  # noqa: BLE001
        said["paint"] = None
    return context, page, said


def quiet(page, calm=0.3, limit=15):
    """Until no request has been under way for `calm` seconds (at most `limit`)."""
    end, since = time.time() + limit, None
    while time.time() < end:
        if page.flight[0] <= 0:
            since = since or time.time()
            if time.time() - since >= calm:
                return
        else:
            since = None
        page.wait_for_timeout(50)


def heap(page):
    """(JS heap in use in MB, DOM nodes) after two full garbage collections, through Chromium's DevTools."""
    cdp = page.context.new_cdp_session(page)
    cdp.send("HeapProfiler.collectGarbage")
    cdp.send("HeapProfiler.collectGarbage")
    cdp.send("Performance.enable")
    m = {x["name"]: x["value"] for x in cdp.send("Performance.getMetrics")["metrics"]}
    cdp.detach()
    return m["JSHeapUsedSize"] / 1e6, m["Nodes"]


def act(page, event, test, do, n, before=None):
    """n times: before(k), the clock armed for `event`, do(k), then the time the page gives two frames after the change."""
    times = []
    for k in range(n):
        if before:
            before(k)
        page.evaluate("([e, t]) => __bench.arm(e, t)", [event, test])
        do(k)
        times.append(page.evaluate("(ms) => __bench.wait(ms)", ACTION_TIMEOUT))
    return times


def press(page, locator):
    """A real pointer press and release on the middle of what the locator finds (scrolled to only when out of sight):
    a click without Playwright's own checks between one press and the next."""
    box = locator.bounding_box()
    if not box or box["y"] < 0 or box["y"] + box["height"] > VIEWPORT[1]:
        locator.scroll_into_view_if_needed()
        box = locator.bounding_box()
    page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)


def typing(page, selector, test, n):
    """A letter at a time of PHRASE into the box (emptied before each pass through it), each timed to the list drawn."""
    def before(k):
        if k and k % len(PHRASE) == 0:
            page.fill(selector, "")
            page.wait_for_timeout(300)  # (the library page searches 90 ms after the last change: its emptying lands before the clock)
    page.click(selector)
    letter = lambda k: PHRASE[k % len(PHRASE)].replace(" ", "Space")  # noqa: E731
    return act(page, "keydown", test, lambda k: page.keyboard.press(letter(k)), n, before)


def heading(page):
    """The editor at the first slide after the title with a heading, that heading selected; its locator."""
    at = page.evaluate("Reveal.getSlides().findIndex((s, i) => i > 0 && s.querySelector('h2'))")
    if at < 0:
        raise RuntimeError("no slide with a heading")
    page.locator(f'.ws-row[data-i="{at}"]').click()
    page.wait_for_timeout(200)
    target = page.locator("body > .reveal section.present h2").first
    target.click()
    page.wait_for_timeout(150)
    return target


def export(tool, lib, config, name, out):
    """./slide export of the talk into out, without a browser: the seconds it took, in ms."""
    older = os.path.join(tool, "scripts", "export.py")  # (a tool before 0.4, measured by --compare; since, app/convert/html_out.py)
    source = older if os.path.isfile(older) else os.path.join(tool, "app", "convert", "html_out.py")
    with open(source, encoding="utf-8") as f:
        known = f.read()
    flags = [f for f in ("--no-copy", "--no-posters", "--no-thumbs") if f in known]  # (an older export has fewer)
    command = [older] if source == older else [tool_python(tool, "deck.py"), "export"]
    began = time.perf_counter()
    p = subprocess.run([sys.executable, "-B", *command, name, "--out", out, *flags], capture_output=True, text=True, env=environment(lib, config), timeout=600)
    took = (time.perf_counter() - began) * 1000
    if p.returncode or not os.path.isfile(out):
        raise RuntimeError("export failed: " + ((p.stderr or p.stdout).strip().splitlines() or ["no output"])[-1])
    return took


def shipped(tool):
    """Bytes of the files the tool's wheel ships (pyproject.toml's only-include, less its exclude; git's ignores kept out)."""
    import tomllib  # (Python 3.11; on an older one this row says so and the rest is measured)
    with open(os.path.join(tool, "pyproject.toml"), "rb") as f:
        wheel = tomllib.load(f)["tool"]["hatch"]["build"]["targets"]["wheel"]
    include, exclude = wheel["only-include"], wheel.get("exclude", [])
    listed = git(tool, "ls-files", "-z", "--cached", "--others", "--exclude-standard")
    if listed is not None and git(tool, "rev-parse", "--show-prefix") == "":
        files = [p for p in listed.split("\0") if p]
    else:
        files = [os.path.relpath(os.path.join(r, f), tool).replace(os.sep, "/") for top in include for r, _, fs in os.walk(os.path.join(tool, top)) for f in fs]
        files += [top for top in include if os.path.isfile(os.path.join(tool, top))]
    out = lambda path: any(fnmatch.fnmatch(part, p) for p in exclude for part in [path] + ["/".join(path.split("/")[:k]) for k in range(1, path.count("/") + 1)])  # noqa: E731
    return sum(os.path.getsize(os.path.join(tool, p)) for p in files
               if any(p == top or p.startswith(top + "/") for top in include) and not out(p) and os.path.isfile(os.path.join(tool, p)))


def folder_bytes(path):
    return sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(path) for f in fs if not os.path.islink(os.path.join(r, f)))


def font_bytes(tool):
    """Bytes of the fonts the tool comes with (app/theme/fonts/: 0 for a tool with none), and each family's: the file
    name's part before its style (LiberationSans-Bold.woff2), the licences under "licences", Google Fonts' family list
    (google-fonts.json, what the Fonts window searches offline) under "list"."""
    top, families = os.path.join(tool, "app", "theme", "fonts"), {}
    for name in sorted(os.listdir(top)) if os.path.isdir(top) else []:
        family = name.split("-")[0] if name.lower().endswith((".woff2", ".woff", ".ttf", ".otf")) else "list" if name.endswith(".json") else "licences"
        families[family] = families.get(family, 0) + os.path.getsize(os.path.join(top, name))
    return sum(families.values()), families


def bench(tools, pristine, work, args, kinds, browsers):
    """Every wanted measure of each tool folder in `tools`, on its own copy of the generated data and its own server:
    a list of rows per tool. Two tools (a comparison) are measured in turn, step by step within every round and the
    other one first in every second round, so a busy moment on the machine lands on both."""
    rows = [[] for _ in tools]

    def new_row(mid, data, kind):
        _, question, what, unit, scale, _ = BY_ID[mid]
        return {"id": mid, "question": question, "what": what, "data": data, "browser": None if mid in ANY_BROWSER else kind, "unit": unit,
                "scale": scale, "samples": [], "all": [], "extra": {}, "error": None}

    def wanted(mid, data, kind):
        m = BY_ID[mid]
        return (m[1] in args.only and data in m[5] and (mid not in ANY_BROWSER or kind == kinds[0])
                and (mid not in CHROMIUM_ONLY or kind == "chromium") and (args.full or (mid, data) not in NOT_DEFAULT))

    # On disk: once, no dataset.
    for i, tool in enumerate(tools):
        for mid, measure in (("size.tool", lambda: shipped(tool)), ("size.vendor", lambda: folder_bytes(os.path.join(tool, "vendor")) or None),
                             ("size.fonts", lambda: font_bytes(tool))):
            if wanted(mid, None, kinds[0]):
                row = new_row(mid, None, kinds[0])
                try:
                    got = measure()
                    if got is None:
                        raise RuntimeError("no vendor/ folder")
                    if isinstance(got, tuple):  # (a total and its parts: the parts kept beside it)
                        got, row["extra"]["bytes"] = got
                    row["samples"] = [got / 1e6]
                except Exception as e:  # noqa: BLE001 (one failing measure never stops the run)
                    row["error"] = str(e).splitlines()[0][:200]
                rows[i].append(row)

    for name in args.data:
        if not any(wanted(m[0], name, kind) for m in MEASURES for kind in kinds):
            continue
        talk, began, spent, sides = DATA[name]["open"], time.time(), {}, []
        for i, tool in enumerate(tools):  # each tool its own copy of the data, in the form it reads, configuration and server
            lib, form = os.path.join(work, f"{i}-{name}"), bench_data.form_of(tool)
            shutil.copytree(os.path.join(pristine, form, name), lib)
            for command in (["init", "-q"], ["config", "user.name", "bench"], ["config", "user.email", "bench@localhost"],
                            ["config", "commit.gpgsign", "false"], ["add", "-A"], ["commit", "-q", "-m", "the benchmark's data"]):
                git(lib, *command, check=True)
            config = os.path.join(work, f"{i}-{name}-config", "slide-deck")
            os.makedirs(config)
            side = {"i": i, "tool": tool, "lib": lib, "form": form, "config": config, "exported": os.path.join(work, f"{i}-{name}.html")}
            try:
                side["server"], side["base"] = serve(tool, lib, config)
            except Exception as e:  # noqa: BLE001
                rows[i] += [{**new_row(m[0], name, kind), "error": str(e)[:200]} for kind in kinds for m in MEASURES if wanted(m[0], name, kind)]
                continue
            sides.append(side)

        def plan(side, kind):
                """One tool's measures of this dataset in one browser: (its rows by id, the round's steps, the round's two marks, attempt)."""
                tool, lib, config, exported, server, base = (side[k] for k in ("tool", "lib", "config", "exported", "server", "base"))
                browser = browsers[kind]
                mine = {m[0]: new_row(m[0], name, kind) for m in MEASURES if wanted(m[0], name, kind)}
                rows[side["i"]].extend(mine.values())
                dead, warm, last = set(), [True], [False]

                def got(mid, value, every=None, **extra):
                    if warm[0] or mid not in mine or (mid in ONCE and not last[0]):
                        return
                    mine[mid]["samples"].append(value)
                    mine[mid]["all"].extend(every or [])
                    for k, v in extra.items():
                        mine[mid]["extra"].setdefault(k, []).append(v)

                def attempt(ids, run):
                    ids = [i for i in ids if i in mine]
                    if not ids or all(i in dead for i in ids):
                        return
                    try:
                        run()
                    except Exception as e:  # noqa: BLE001 (a measure that cannot be taken is a row with its error)
                        said = (str(e).strip().splitlines() or [type(e).__name__])[0][:200]
                        for i in ids:
                            mine[i]["extra"].setdefault("failed", []).append(said)
                        if warm[0]:
                            dead.update(ids)

                def want(*ids):
                    return any(i in mine and i not in dead for i in ids)

                def page_of(page_name):
                    address, ready, _ = PAGES[page_name]
                    return open_page(browser, address.format(base=base, talk=talk, file=exported), ready, WORDS_VIEW if page_name == "library" else "")

                def opening(page_name):
                    # On its own: nothing left from the measure before, a context that does nothing else.
                    waited, there, still = settle(server, lib, base, talk)
                    context, page, said = page_of(page_name)
                    context.close()
                    if page_name == "file" and not said.get("bytes"):  # (Firefox gives no size for a file from disk)
                        said["bytes"] = os.path.getsize(exported)
                    got(f"open.{page_name}", said["ready"], paint=said.get("paint"), requests=said.get("requests"), kB=(said.get("bytes") or 0) / 1000,
                        settled_ms=waited, waited_for=", ".join(there), unsettled=", ".join(still))

                def visit(page_name):
                    ids = [i for i in PAGES[page_name][2] if not i.startswith("open.")]
                    context, page, _ = page_of(page_name)
                    try:
                        if want(*[i for i in ids if i.startswith(("mem.", "size."))]):
                            t = time.time()
                            quiet(page)
                            spent["quiet"] = spent.get("quiet", 0) + time.time() - t
                        if want(*[f"size.{w}.{page_name}" for w in VISIT]):
                            loaded = page.evaluate("__bench.loaded()")
                            got(f"size.code.{page_name}", loaded["code"]["bytes"] / 1000, requests=loaded["code"]["requests"])
                            got(f"size.pictures.{page_name}", loaded["pictures"]["bytes"] / 1000, requests=loaded["pictures"]["requests"])
                            got(f"size.requests.{page_name}", loaded["requests"], code=loaded["code"]["requests"], pictures=loaded["pictures"]["requests"])
                            got(f"size.visit.{page_name}", loaded["bytes"] / 1000)
                        if want(f"mem.{page_name}.heap"):
                            used, nodes = heap(page)
                            got(f"mem.{page_name}.heap", used)
                            got(f"mem.{page_name}.nodes", nodes)
                        for mid, run in AFTER.get(page_name, []):
                            if want(mid) and (mid not in ONCE or last[0]):
                                t = time.time()
                                attempt([mid], lambda: run(page))
                                spent[mid] = spent.get(mid, 0) + time.time() - t
                    finally:
                        context.close()

                def present(page):
                    times = act(page, "keydown", "slide", lambda k: page.keyboard.press("ArrowRight"), args.repeats)
                    got("work.present", statistics.median(times), times)
                    # Left as a presenter leaves: the page says it has gone (pagehide), or the server would think the talk
                    # is still being presented for 30 s, and Read opened meanwhile would follow it.
                    page.goto("about:blank")

                def search(page):
                    times = typing(page, "#search", "found", args.repeats)
                    got("work.search", statistics.median(times), times)

                def switch(page):
                    rows_there = page.locator(".ws-row").count()
                    times = act(page, "pointerdown", "slide", lambda k: press(page, page.locator(".ws-row").nth(1 + k % (rows_there - 1))), args.repeats)
                    got("work.switch", statistics.median(times), times)

                def type_in(page):
                    heading(page)
                    page.keyboard.press("x")  # (a letter on a selected heading starts typing over it, as in PowerPoint)
                    page.wait_for_selector('body > .reveal [contenteditable="true"]', timeout=3000)
                    times = act(page, "keydown", "text", lambda k: page.keyboard.press("abcdefghij"[k % 10]), args.repeats)
                    got("work.type", statistics.median(times), times)
                    page.keyboard.press("Escape")
                    page.keyboard.press("Escape")

                def save(page):
                    heading(page)
                    page.keyboard.press("y")
                    page.wait_for_selector('body > .reveal [contenteditable="true"]', timeout=3000)
                    page.keyboard.press("z")
                    saves = "performance.getEntriesByType('resource').filter((e) => e.name.includes('/api/save-slide'))"
                    count = page.evaluate(f"{saves}.length")
                    page.keyboard.press("Control+s")  # (or saved by itself a second later: the request's own time either way)
                    page.wait_for_function(f"(n) => {saves}.length > n", arg=count, timeout=ACTION_TIMEOUT)
                    ms = page.evaluate(f"{saves}.pop().duration")
                    got("work.save", ms)
                    try:  # (the visit's version is committed a moment later: not while the next measure runs)
                        page.wait_for_event("response", predicate=lambda r: "/api/close-entry" in r.url, timeout=3000)
                    except Exception:  # noqa: BLE001 (an older editor commits otherwise)
                        pass

                def reuse(page):
                    page.click(".tb-new [data-tool=new-slide-layout]")
                    item = page.locator(".tb-menu [data-item=reuse-slides], .tb-menu [data-item=from-library]")
                    item.first.click()
                    page.wait_for_selector(".ws-reuse .reuse-card", timeout=OPEN_TIMEOUT)
                    quiet(page)
                    times = typing(page, ".reuse-search", "grid", args.repeats)
                    own = page.evaluate("Number(document.querySelector('.ws-reuse').dataset.ms) || null")  # (the app's own figure, the last letter's)
                    got("work.reuse", statistics.median(times), times, app_ms=own)

                def after_all(page):
                    page.evaluate(VISIT_ALL)
                    quiet(page)
                    got("mem.read.after", heap(page)[0])

                AFTER = {"library": [("work.search", search)], "editor": [("work.switch", switch), ("work.type", type_in), ("work.save", save), ("work.reuse", reuse)],
                         "read": [("mem.read.after", after_all)], "single": [("work.present", present)]}

                def make_export():
                    took = export(tool, lib, config, talk, exported)
                    got("open.export", took)
                    got("size.export", os.path.getsize(exported) / 1e6, data_bytes=DATA[name]["forms"][side["form"]]["bytes"])

                # Each round: the export (the file page needs it), the openings pass (each opening on its own), then the work
                # pass (first-visit sizes, memory and actions, each page opened again, untimed), then the server's memory.
                steps = [("export", ["open.export", "size.export"], make_export)]
                steps += [(f"open {p}", [f"open.{p}"], lambda p=p: opening(p)) for p in ("library", "editor", "read", "file")]
                steps += [(p, [i for i in PAGES[p][2] if not i.startswith("open.")], lambda p=p: visit(p)) for p in ("library", "editor", "read", "single")]
                steps.append(("server", ["mem.server"], lambda: got("mem.server", resident_mb(server.pid))))
                return mine, steps, warm, last, attempt

        try:
            for kind in kinds:
                plans = [plan(side, kind) for side in sides]
                for r in range(args.rounds + 1):
                    for s in range(len(plans[0][1]) if plans else 0):
                        for mine, steps, warm, last, attempt in plans[::-1] if r % 2 else plans:
                            warm[0], last[0] = r == 0, r == args.rounds
                            label, ids, run = steps[s]
                            t = time.time()
                            attempt(ids, run)
                            spent[label] = spent.get(label, 0) + time.time() - t
                for mine, *_ in plans:
                    for row in mine.values():
                        failed = row["extra"].get("failed")
                        if not row["samples"]:
                            row["error"] = failed[0] if failed else "not measured"
                            row["all"] = []
        finally:
            for side in sides:
                stop(side["server"])
        print(f"bench: {name} measured in {time.time() - began:.0f} s (" + ", ".join(f"{k} {v:.0f}" for k, v in sorted(spent.items(), key=lambda x: -x[1]) if v >= 0.5) + ")",
              file=sys.stderr, flush=True)
    for row in (r for mine in rows for r in mine):
        bench_report.finish(row)
    return rows


DATA = {}


def tool_info(tool, ref=None):
    """Version (pyproject.toml), short commit, uncommitted changes, and the tag (or the ref asked for)."""
    try:
        with open(os.path.join(tool, "pyproject.toml"), encoding="utf-8") as f:
            version = re.search(r'(?m)^version = "([^"]+)"', f.read()).group(1)
    except (OSError, AttributeError):
        version = None
    if ref:
        return {"version": version, "commit": git(CHECKOUT, "rev-parse", "--short", ref + "^{commit}"), "dirty": False, "ref": ref}
    return {"version": version, "commit": git(tool, "rev-parse", "--short", "HEAD"), "dirty": bool(git(tool, "status", "--porcelain")),
            "ref": git(tool, "describe", "--tags", "--exact-match", "HEAD")}


def machine():
    processor = platform.processor() or platform.machine()
    try:
        with open("/proc/cpuinfo", encoding="utf-8") as f:
            processor = next((line.split(":", 1)[1].strip() for line in f if line.startswith("model name")), processor)
    except OSError:
        pass
    try:
        memory = round(os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 1e9, 1)
    except (ValueError, OSError, AttributeError):
        memory = None
    return {"system": f"{platform.system()} {platform.release()}", "processor": processor, "cores": os.cpu_count(), "memory_gb": memory,
            "load": round(os.getloadavg()[0], 2) if hasattr(os, "getloadavg") else None, "python": platform.python_version()}


def unpack(ref, into):
    """The tree of a tag or commit of this checkout, by git archive (the repository is not touched), with its vendor/."""
    p = subprocess.run(["git", "-C", CHECKOUT, "archive", "--format=tar", ref], capture_output=True)
    if p.returncode:
        raise SystemExit(f"bench: --compare {ref}: neither a file nor a tag or commit here ({p.stderr.decode().strip()})")
    with tarfile.open(fileobj=io.BytesIO(p.stdout)) as t:
        t.extractall(into, filter="data")
    mine, theirs = (tool_python(root, "fetch-vendor.py") for root in (CHECKOUT, into))
    with open(mine, "rb") as a, open(theirs, "rb") as b:
        same = a.read() == b.read()
    if same and os.path.isdir(os.path.join(CHECKOUT, "vendor")):
        shutil.copytree(os.path.join(CHECKOUT, "vendor"), os.path.join(into, "vendor"))
    else:
        subprocess.run([sys.executable, "-B", theirs, into], check=True, capture_output=True)
    return into


def run(tools, pristine, scratch, args, kinds, browsers, versions):
    """One result for each (tool folder, ref) in `tools`, measured together (bench())."""
    began = time.time()
    when = datetime.datetime.now().astimezone().isoformat(timespec="seconds")
    load = machine()
    work = tempfile.mkdtemp(prefix="run-", dir=scratch)
    measured = bench([tool for tool, _ in tools], pristine, work, args, kinds, browsers)
    import importlib.metadata
    return [{"bench": 1, "data": bench_data.VERSION, "thresholds": bench_report.THRESHOLDS, "when": when, "tool": tool_info(tool, ref), "machine": load,
             "browsers": versions, "playwright": importlib.metadata.version("playwright"),
             "settings": {"rounds": args.rounds, "repeats": args.repeats, "viewport": list(VIEWPORT), "full": args.full, "in_turn": len(tools) > 1},
             "datasets": datasets(tool, args.data), "seconds": round(time.time() - began, 1), "rows": rows}
            for (tool, ref), rows in zip(tools, measured)]


def datasets(tool, names):
    """What a result keeps of each dataset for one tool: its size, and the form that tool was given with its bytes and hash."""
    form = bench_data.form_of(tool)
    return {n: {**{k: v for k, v in DATA[n].items() if k not in ("open", "forms")}, "form": form, **DATA[n]["forms"][form]} for n in names}


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--browser", choices=("chromium", "firefox", "both"), default="chromium")
    parser.add_argument("--rounds", type=int)
    parser.add_argument("--repeats", type=int, default=10)
    parser.add_argument("--data", default=",".join(bench_data.NAMES))
    parser.add_argument("--only", default="opening,working,memory,size")
    parser.add_argument("--full", action="store_true")
    parser.add_argument("--out")
    parser.add_argument("--md")
    parser.add_argument("--compare")
    parser.add_argument("--tool", default=CHECKOUT)
    parser.add_argument("--keep", action="store_true")
    parser.add_argument("--no-wait", action="store_true", help=f"when a check run holds one of the machine's slots, end at once (exit {slot.NO_WAIT})")
    args = parser.parse_args()
    # Never measured beside a check run: it takes every one of the machine's slots (app/backend/slot.py), at its usual priority.
    if not slot.take(" ".join(["bench.py", *sys.argv[1:]]), wait=False if args.no_wait else None, every=True):
        return slot.NO_WAIT
    began, done = time.time(), False
    try:
        done = measure(args) == 0
    finally:
        slot.log("bench " + " ".join(sys.argv[1:]), args.browser, 1, 1, int(done), time.time() - began)
        slot.release()
    return 0


def measure(args):
    args.rounds = args.rounds or (5 if args.full else 3)
    args.data = [n for n in bench_data.NAMES if n in args.data.split(",")]
    args.only = set(args.only.split(","))
    args.tool = os.path.abspath(args.tool)
    kinds = ["chromium", "firefox"] if args.browser == "both" else [args.browser]
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        sys.exit("bench: Playwright is not installed here: run it as uv run --with playwright==1.64.1 python scripts/bench.py")
    began = time.time()
    scratch = tempfile.mkdtemp(prefix="slide-deck-bench-")
    try:
        before, tree = None, None
        if args.compare and os.path.isfile(args.compare):
            before = bench_report.load(args.compare)
        elif args.compare:
            tree = unpack(args.compare, os.path.join(scratch, "before"))
        # One description, written in each form a tool measured here reads (bench_data.form_of): pristine/<form>/<name>.
        pristine = os.path.join(scratch, "data")
        forms = sorted({bench_data.form_of(t) for t in (args.tool, tree) if t})
        for name in args.data:
            DATA[name] = bench_data.make(name, {form: os.path.join(pristine, form, name) for form in forms})
        print(f"bench: data made in {time.time() - began:.0f} s (format {' and '.join(forms)})", file=sys.stderr, flush=True)
        with sync_playwright() as p:
            browsers, versions = {}, {}
            for kind in kinds:
                try:
                    browsers[kind] = getattr(p, kind).launch()
                except Exception:  # noqa: BLE001
                    sys.exit(f"bench: Playwright finds no {kind.title()}: run ./install --chromium, or uv run --with playwright==1.64.1 playwright install {kind}.")
                versions[kind] = browsers[kind].version
            if tree:
                print(f"bench: measuring {args.compare} and this version in turn", file=sys.stderr, flush=True)
                before, result = run([(tree, args.compare), (args.tool, None)], pristine, scratch, args, kinds, browsers, versions)
            else:
                result = run([(args.tool, None)], pristine, scratch, args, kinds, browsers, versions)[0]
            for b in browsers.values():
                b.close()
        out = args.out or os.path.join(CHECKOUT, "out", "bench", f"{datetime.date.today().isoformat()}-{result['tool']['commit'] or 'tool'}.json")
        if before:  # (kept in the result: a release page's short table is made from it, scripts/release-notes.py)
            result["compared_with"], result["compared"] = before["tool"], bench_report.summary(before, result)
        bench_report.save(result, out)
        if args.compare and not os.path.isfile(args.compare):
            there = os.path.join(CHECKOUT, "out", "bench", f"{datetime.date.today().isoformat()}-{before['tool']['commit'] or args.compare}.json")
            if os.path.abspath(there) == os.path.abspath(out):
                there = os.path.splitext(out)[0] + "-before.json"
            bench_report.save(before, there)
            print(f"bench: {args.compare} written to {there}", file=sys.stderr)
        sys.stdout.write(bench_report.table(result, before))
        m = result["machine"]
        if m["load"] and m["cores"] and m["load"] > m["cores"] / 4:  # (other work on the machine has moved openings by a factor of two)
            print(f"The computer was busy when this started (load {m['load']} on {m['cores']} cores): the times may be longer than they would be on a quiet one.")
        if not args.full:
            left = (["typing a letter and saving on the 300-slide talk"] if "long" in args.data and "working" in args.only else [])
            left += [{4: "round 5", 3: "rounds 4 and 5"}.get(args.rounds, f"rounds {args.rounds + 1} to 5")] if args.rounds < 5 else []
            if left:
                print("\n".join(textwrap.wrap(f"Not in this run: {' and '.join(left)}; ./slide bench --full takes every measure on every dataset in 5 rounds.", 108)))
        if args.md:
            with open(args.md, "w", encoding="utf-8") as f:
                f.write(bench_report.markdown(result, before))
        print(f"bench: written to {out}" + (f" and {args.md}" if args.md else ""), file=sys.stderr)
    finally:
        if args.keep:
            print(f"bench: the temporary folder is kept: {scratch}", file=sys.stderr)
        else:
            shutil.rmtree(scratch, ignore_errors=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
