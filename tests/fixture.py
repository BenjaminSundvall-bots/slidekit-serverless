#!/usr/bin/env python3
"""What the browser checks work on: a throw-away copy of the library with fixed presentations.

The checks must not change a real slide, and must not depend on how a real library happens
to be arranged today. Their slides are kept apart from every library, in tests/library/: one
slide of each kind (examples/) and five slides with YouTube videos and two chapters
(bitforce/, with their outline). Each check copies those into a temporary folder, writes its
presentation files there (the outline below as "check", the bitforce outline as "fights"),
makes the folder a git repository of its own, and points the tools at it (deck.HOME here,
SLIDE_DECK_HOME for the server it starts).
"""
import argparse
import atexit
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck
import slot

# A check started by hand holds one of the machine's slots for checks, at the lowest priority, and writes its line in
# out/TEST-TIME.md (app/backend/slot.py); one the suite or another holder started does neither.
_MAIN = getattr(sys.modules.get("__main__"), "__file__", None) or ""
if _MAIN.endswith("-check.py"):
    slot.check(os.path.basename(_MAIN)[:-len("-check.py")], sys.argv[1:])

# Every server a check starts goes with the check: when it ends, fails or is stopped with Ctrl+C
# (atexit, SIGTERM), and even when it is killed outright (Linux: the server asks the kernel for a
# SIGTERM when its parent dies). A server left running would hold its port and its temporary library.
SERVERS = []

# The library page shows presentations as a Grid by default (as Google Slides does); checks that
# look at the List's rows (tr.talk) start a fresh browser in List with this, as page.add_init_script
# before the page is opened. A view the check switches to itself is kept.
# (The view is the preference library.view: chosen once per browser, as the page's own switch chooses it, when
# core.js has made SlideCore; settings.json then holds it.)
# (A script before this one may watch for SlideCore the same way, as scripts/docs-dump.py does: its setter is called too.)
LIST_VIEW = ("try { if (localStorage.getItem('check:list-view') === null) { let core; const was = Object.getOwnPropertyDescriptor(window, 'SlideCore'); "
             "Object.defineProperty(window, 'SlideCore', { configurable: true, get: () => core, "
             "set: (made) => { if (was && was.set) { was.set.call(window, made); core = was.get ? was.get.call(window) : made; } else core = made; if (localStorage.getItem('check:list-view') === null) { localStorage.setItem('check:list-view', '1'); made.choose('library.view', 'list'); } } }); } } catch (e) {}")


def _stop_all():
    for server in SERVERS:
        if server.poll() is None:
            server.terminate()
            try:
                server.wait(timeout=5)
            except subprocess.TimeoutExpired:
                server.kill()


atexit.register(_stop_all)

# The tool obeys the format in its own checks (5g, 2026-12-01): every library a check makes is
# validated (format/validate.py) when the check removes it, so whatever the tool wrote during the
# check is held to the schemas and the rules; an error fails the check, after it says why. A check
# that writes something invalid on purpose (duplicate ids, the one-file form) says so with
# make(..., validate=False). It runs when the library goes, not after each operation: a file made
# invalid and then fixed again within one check is not seen.
LIBRARIES, INVALID = [], []
sys.path.insert(0, os.path.join(deck.ROOT, "format"))
import validate as _format  # noqa: E402


def _check(path):
    for work in [w for w in LIBRARIES if w == path or w.startswith(os.path.join(path, ""))]:
        LIBRARIES.remove(work)
        if os.path.isdir(work):
            found = _format.validate(work)
            INVALID.extend(f"{os.path.basename(os.path.dirname(work))}/{f['file']}:{f['line']}: {f['text']}" for f in found.errors)


_rmtree = shutil.rmtree


def _rmtree_checked(path, *args, **kwargs):
    _check(os.path.abspath(path))
    return _rmtree(path, *args, **kwargs)


shutil.rmtree = _rmtree_checked


def _report():
    for work in list(LIBRARIES):
        _check(work)
    if INVALID:
        sys.stdout.flush()
        print("  ! format: the tool wrote what the format does not allow:\n    " + "\n    ".join(INVALID[:12]), flush=True)
        if SUITE:
            raise SystemExit(1)
        slot.ended(1)
        os._exit(1)


atexit.register(_report)
signal.signal(signal.SIGTERM, lambda number, frame: sys.exit(128 + number))


def _die_with_parent():
    try:
        import ctypes
        ctypes.CDLL("libc.so.6", use_errno=True).prctl(1, signal.SIGTERM)  # PR_SET_PDEATHSIG
    except (OSError, AttributeError):
        pass  # not Linux: atexit and the checks' own finally blocks stop it

# Run by tests/suite.py (SLIDE_DECK_SUITE set: many checks in one process, one browser shared, several such
# processes at once): the seconds this module spends on setup (copying the library, starting servers, removing
# the copy) are counted for the suite's timings (the suite adds the fixed sleeps), a server takes any free port,
# and a library the tool made invalid fails the check without ending the process.
SUITE = bool(os.environ.get("SLIDE_DECK_SUITE"))
TIMES = {"make": 0.0, "serve": 0.0, "close": 0.0, "sleep": 0.0}
_RUNNING = set()  # (a key's outermost call counts: make calls start)


def _timed(key, function):
    def wrapper(*args, **kwargs):
        if key in _RUNNING:
            return function(*args, **kwargs)
        began = time.time()
        _RUNNING.add(key)
        try:
            return function(*args, **kwargs)
        finally:
            _RUNNING.discard(key)
            TIMES[key] += time.time() - began
    return wrapper


SOURCE = os.path.join(deck.ROOT, "tests", "library")

# The example slides in the order the checks expect: sixteen slides, three chapters. They are
# named here by folder; deck.save writes each one's id into the presentation file.
EXAMPLES = [
    {"slide": "examples/title"},
    {"section": "Layouts", "items": [{"slide": f"examples/{name}"} for name in
                                     ("section", "plain", "two-col", "image-full", "image-left", "image-right", "quote")]},
    {"section": "Video", "items": [{"slide": "examples/video"}, {"slide": "examples/local-video"}]},
    {"section": "Code, maths and steps", "items": [{"slide": f"examples/{name}"} for name in
                                                   ("code", "maths", "speaker-notes", "steps", "background")]},
    {"slide": "examples/closing"},
]


def make(scratch, commit=True, validate=True):
    """A copy of the library in <scratch>/repository with the talks "check" (the outline
    above) and "fights" (the bitforce talk). Returns that folder, which deck.HOME then is."""
    work = os.path.join(scratch, "repository")
    shutil.copytree(os.path.join(SOURCE, "slides"), os.path.join(work, "slides"), ignore=shutil.ignore_patterns("renames.json"))
    deck.HOME = work
    deck.save("check", {"title": "Examples: one slide of each kind", "meta": {"date": "auto"}, "theme": {"name": "liu", "colour": "blue"},
                        "outline": json.loads(json.dumps(EXAMPLES))})
    with open(os.path.join(os.path.dirname(SOURCE), "fights.json"), encoding="utf-8") as f:
        deck.save("fights", json.load(f))
    if commit:
        start(work)
    if validate:
        LIBRARIES.append(os.path.abspath(work))
    # Everything the check starts (an export, a server, a script) reads the check's own preferences,
    # never one's real ones: an export carries its exporter's preferences.
    os.environ["SLIDE_DECK_CONFIG_DIR"] = config_dir(work)
    return work


def examples_copy(into):
    """A throw-away copy of the tool's examples (its slides/ and presentations/, never exports or the slides' pictures)
    in <into>/examples, for a check that exports, draws pictures or saves them: never in the tool's own folder."""
    work = os.path.join(into, "examples")
    for name in ("slides", "presentations"):
        shutil.copytree(os.path.join(deck.ROOT, name), os.path.join(work, name), ignore=shutil.ignore_patterns(".cache", "exports", deck.THUMB_FILE))
    return work


def start(work, **environment):
    """Makes the folder a git repository with one commit that holds everything in it."""
    for command in (["init", "-q"], ["config", "user.name", "check"], ["config", "user.email", "check@localhost"],
                    ["config", "commit.gpgsign", "false"], ["add", "-A"], ["commit", "-q", "-m", "as copied"]):
        subprocess.run(["git", "-C", work, *command], check=True, capture_output=True, env={**os.environ, **environment})


def own_library(work, **settings):
    """<work>/library.json: the folder a library of its own, in the tool's format (deck.format_version(), its one
    place), with these settings (history="manual", say). A library.json without formatVersion is opened read only."""
    path = os.path.join(work, "library.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"formatVersion": deck.format_version(), **settings}, f, indent=2)
        f.write("\n")
    return path


def config_dir(work):
    """The checks' own ~/.config/slide-deck (beside the copy of the library): one's real
    preferences, schemes and chrome.css never change what a check sees."""
    return os.path.join(os.path.dirname(work), "config", "slide-deck")


def prefer(work, preferences):
    """The checks' own preferences file (core/settings.defaults.jsonc names the keys)."""
    os.makedirs(config_dir(work), exist_ok=True)
    with open(os.path.join(config_dir(work), "settings.json"), "w", encoding="utf-8") as f:
        json.dump(preferences, f)


# What a check counts (`from fixture import done, expect, problems`): every expect() is one check done, a false one is a
# problem said in words. One list per check: the suite's worker loads this module afresh for each check.
problems, done = [], [0]


def expect(ok, what):
    done[0] += 1
    if not ok:
        problems.append(what)
    return ok


def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def frames(page):
    """Until the page has drawn twice: what a click or a key changed is on screen (instead of a short sleep)."""
    page.evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))")


def centre(locator):
    """The middle of what a locator finds (the first), in the page's pixels: where a real pointer presses."""
    box = locator.first.bounding_box()
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


def until(test, timeout=8.0):
    """test() again and again until it is true or the time is up; its last value. For what the tool does by itself
    after a moment (a file saved, a commit made), instead of a fixed sleep long enough for a slow machine."""
    end = time.time() + timeout
    while not (got := test()) and time.time() < end:
        time.sleep(0.05)
    return got


def chromium(context):
    """Whether this context's browser is Chromium (under the suite a check written for it may run in Firefox)."""
    return context.browser.browser_type.name == "chromium"


def count_loads(context, page, stats, wanted=lambda url: True):
    """Adds each request the page finishes loading, and its bytes on the wire, to stats["requests"] and stats["bytes"]:
    by the DevTools protocol in Chromium (README's numbers come from it), by Playwright's own events in Firefox."""
    if not chromium(context):
        def done(request):
            if wanted(request.url):
                sizes = request.sizes()
                stats["requests"] += 1
                stats["bytes"] += sizes["responseBodySize"] + sizes["responseHeadersSize"]
        page.on("requestfinished", done)
        return
    urls = {}
    cdp = context.new_cdp_session(page)
    cdp.send("Network.enable")
    cdp.on("Network.requestWillBeSent", lambda e: urls.__setitem__(e["requestId"], e["request"]["url"]))

    def finished(event):
        if wanted(urls.get(event["requestId"], "")):
            stats["requests"] += 1
            stats["bytes"] += int(event.get("encodedDataLength", 0))
    cdp.on("Network.loadingFinished", finished)


# A check that drives both browsers itself loops `for kind in fixture.BOTH:` (suite.py then runs it once, in its Chromium pass).
BOTH = ("chromium", "firefox")
# Firefox without asking, as Chromium's permissions do: the clipboard read by script, a fake microphone (suite.py's shared
# Firefox too); and the permissions Firefox does not know, left out when one is granted there.
FIREFOX_PREFS = {"dom.events.asyncClipboard.readText": True, "dom.events.testing.asyncClipboard": True,
                 "media.navigator.streams.fake": True, "media.navigator.permission.disabled": True}
CHROMIUM_ONLY = {"clipboard-read", "clipboard-write", "microphone", "camera"}


def permitted(kind, permissions):
    return [p for p in permissions if kind == "chromium" or p not in CHROMIUM_ONLY]


# The checks are offline: every browser context a check uses aborts each request that leaves this machine (the fights
# presentation's YouTube players, their fonts), so no check depends on a site out there. offline(context) is called where
# contexts are made: Session.new_page, suite.py's worker for every context in it, and the checks with a Playwright of their own.
# Only outside addresses are intercepted (the pattern goes to the browser, local requests never wait for Python), and a route
# a check adds itself runs before this one. A check that needs the network: s.new_page(network=True), or online(context).
# file:, data:, blob: and about: never reach a route; BLOCKED lists what was stopped, for the check's last lines.
OUTSIDE = re.compile(r"^(?:https?|wss?)://(?!(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:[/?#]|$))")
BLOCKED = []


def offline(context):
    """Every outside request of this context (its pages, frames, popups and web sockets) aborted; once per context."""
    if not hasattr(context, "network"):
        context.network = False

        def outside(route):
            if context.network:
                return route.fallback()
            BLOCKED.append(route.request.url)
            route.abort()

        def socket(ws):
            if context.network:
                return ws.connect_to_server()
            BLOCKED.append(ws.url)
            ws.close()
        context.route(OUTSIDE, outside)
        context.route_web_socket(OUTSIDE, socket)
    return context


def online(context):
    """A check that really needs the network lets this context out (say why where it is called)."""
    offline(context).network = True
    return context


def serve(work, port, env=None, stderr=None):
    """A server on that folder (None: no library set): (the process, its address with a slash at the end). env adds to
    the server's environment (a None value takes the name out); stderr: a file for its log. SLIDE_DECK_OPENER: no
    check's server ever opens a real editor (prefs.open_file writes the path to that file instead)."""
    library = {"SLIDE_DECK_HOME": work, "XDG_CONFIG_HOME": os.path.dirname(config_dir(work)), "SLIDE_DECK_CONFIG_DIR": config_dir(work)} if work else {}
    server = subprocess.Popen([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "serve.py"), "--no-open", "--port", str(0 if SUITE else port)],
                              stdout=subprocess.PIPE, stderr=stderr or subprocess.DEVNULL, text=True,
                              env={k: v for k, v in {"SLIDE_DECK_SLIDE_THUMBS": "0", "SLIDE_DECK_OPENER": os.devnull, **os.environ, **library, **(env or {})}.items() if v is not None},
                              preexec_fn=_die_with_parent if sys.platform.startswith("linux") else None)
    SERVERS.append(server)
    first = server.stdout.readline()
    if " at " not in first:
        sys.exit("error: the server did not start (has ./install been run?)")
    return server, first.split(" at ", 1)[1].split()[0]


if SUITE:
    make, start, serve = _timed("make", make), _timed("make", start), _timed("serve", serve)
    shutil.rmtree = _timed("close", shutil.rmtree)


# ------------------------------------------------------------------ a check's start, end and common steps
# How a check is written (and an older one converted, step by step; tests/pen-check.py is a small example):
#  1. s = session(slides={"topic/name": html}, talks={"name": outline}, prefs={...}, url="/editor/?talk=name",
#     ready="html.deck-ready.editing", settle=600, viewport=(1400, 900), timeout=8000, permissions=[...], init_script=...,
#     args=[Chromium's flags]) replaces
#     argparse with --shots and --browser (options(), from the docstring), mkdtemp, make, writing slides (an "{id}"
#     in the html becomes the name, or a fresh id when it is taken, s.ids["topic/name"], its folder fixture.folder("topic/name")), deck.save, start, prefer, serve, sync_playwright, launch,
#     new_context/new_page, set_default_timeout, the pageerror list, goto and its waits. Setup that does not fit:
#     setup=lambda work: ... (before the commit and the server). Then the body is flat (no try/finally, no `with`):
#     s.page, s.base (no slash at the end: f"{s.base}/editor/"), s.work, s.errors.
#  2. Drop server.terminate(), shutil.rmtree, browser.close() and the check's expect(not errors, ...): report() (or
#     the exit, after an exception) asserts "errors on the page" for every page the session opened, closes the
#     browsers and Playwright, stops the server and removes the copy, validated as it goes. A check's own validate.py
#     run of the same copy at its end repeats that and goes; one mid-check, with edits after it, stays.
#  3. End main() with `return fixture.report()`: each problem, then "<name>: N of M checks passed", the exit code.
#  4. `if args.shots: page.screenshot(path=os.path.join(args.shots, "x.png"), clip=...)` is s.shot("x", clip=...)
#     (shot(page, "x", ...)); page.goto(url) and wait_for_selector(ready, state=...) is s.goto(url, ready, state=...).
#  5. Local helpers with the same body as these go: on the session s.text(), s.state(), s.line(part), s.set_text()
#     (set_slide), s.pick(), s.tool(), s.swatch(), s.key(), s.undo(), s.post(path, body); here drag(page, ...),
#     at(page, x, y), centre(locator), get(url), post(url, body) (raw=True: no Origin, an error status raises),
#     git(work, ...), png(), add_slides(), serve(work, port, env=, stderr=). One with other waits passes them
#     (s.undo(500)); one that differs in more stays local. Every wait stays exactly as it was.
#  6. Every page is offline (offline() above); one that needs the network: s.new_page(network=True), saying why.
#     More pages: s.new_page(viewport=..., **context options); another browser: s.new_page(kind="firefox"), both in
#     turn: `for kind in fixture.BOTH:`; more options: options(more=lambda parser: ...) before the session. No
#     browser: session(browser=False).
ARGS, SESSIONS = None, []


def options(more=None):
    """--shots DIR (the folder made) and --browser (the suite's by default) from the check's docstring; more(parser) adds."""
    global ARGS
    parser = argparse.ArgumentParser(description=(sys.modules["__main__"].__doc__ or "").split("\n\n")[0])
    # (SLIDE_DECK_CHECK_SHOTS: the same under the suite, which passes no arguments of its own to a check)
    parser.add_argument("--shots", metavar="DIR", default=os.environ.get("SLIDE_DECK_CHECK_SHOTS") or None, help="save screenshots in this folder")
    parser.add_argument("--browser", choices=("chromium", "firefox"), default=os.environ.get("SLIDE_DECK_CHECK_BROWSER", "chromium"))
    if more:
        more(parser)
    ARGS = parser.parse_args()
    if ARGS.shots:
        os.makedirs(ARGS.shots, exist_ok=True)
    return ARGS


def shot(page, name, **options):
    """With --shots: <name>.png of the page; options are page.screenshot's (clip=, full_page=)."""
    if ARGS and ARGS.shots:
        page.screenshot(path=os.path.join(ARGS.shots, name if name.endswith(".png") else name + ".png"), **options)


# A slide add_slides put in a folder other than the one asked for: {"topic/name": "topic/<its id>"}.
MOVED = {}


def folder(where):
    """The folder ("topic/name", under slides/) a slide asked for as `where` is in: add_slides may have moved it."""
    return MOVED.get(where, where)


def add_slides(work, slides):
    """slides/<topic>/<name>/slide.html for each {"topic/name": html}, "{id}" the name (a slide's folder is its id from
    format 2.0). When the name is no id or is taken (examples/plain, say), a fresh id, and the slide in the folder of
    that id, slides/<topic>/<id>/: folder(where) says which (a session's talks name it so by themselves); {"topic/name": id}."""
    taken, ids = set(deck.index()["ids"]), {}
    for where, html in slides.items():
        if "{id}" in html:
            name = where.rsplit("/", 1)[-1]
            taken.add(ids.setdefault(where, name if deck.ids.valid(name) and name not in taken else deck.ids.fresh(taken)))
            html = html.replace("{id}", ids[where])
            if ids[where] != name:
                MOVED[where] = where[:len(where) - len(name)] + ids[where]
        os.makedirs(os.path.join(work, "slides", folder(where)), exist_ok=True)
        with open(os.path.join(work, "slides", folder(where), "slide.html"), "w", encoding="utf-8") as f:
            f.write(html)
    deck._INDEX["at"] = 0.0  # (read afresh: deck.save sees them)
    return ids


def _moved(outline):
    """An outline (a talk's, or part of one) with each slide add_slides moved named by its folder."""
    if isinstance(outline, list):
        return [_moved(item) for item in outline]
    if isinstance(outline, dict):
        return {k: (folder(v) if k == "slide" and isinstance(v, str) else _moved(v)) for k, v in outline.items()}
    return outline


def post(url, body, timeout=30, raw=False):
    """JSON to the server as the page sends it: (status, the answer's JSON). raw: as a script sends it, without an
    Origin; the answer's JSON alone, an error status raising (urllib's HTTPError)."""
    origin = {} if raw else {"Origin": "{0.scheme}://{0.netloc}".format(urllib.parse.urlsplit(url))}
    request = urllib.request.Request(url, json.dumps(body).encode(), {"Content-Type": "application/json", **origin})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as r:
            return json.load(r) if raw else (r.status, json.load(r))
    except urllib.error.HTTPError as e:
        if raw:
            raise
        return e.code, json.load(e)


def get(url, raw=False, timeout=30):
    with urllib.request.urlopen(url, timeout=timeout) as r:
        return r.read().decode() if raw else json.load(r)


def git(work, *arguments):
    return subprocess.run(["git", "-C", work, *arguments], capture_output=True, text=True).stdout


def png(width, height, rgb, noise=None):
    """A small PNG of one colour, without a picture library; with `noise` (a seed) random pixels instead, the same
    for the same seed, as large as a photo of its size."""
    import random
    import struct
    import zlib
    chunk = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)  # noqa: E731
    dots = random.Random(noise)
    rows = b"".join(b"\x00" + (bytes(rgb) * width if noise is None else dots.randbytes(3 * width)) for _ in range(height))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


def drag(page, start, end, steps=8, held=(), during=(), via=None, wait=250):
    """Press at start, move (through via; `steps` moves a leg) to end, let go; keys `held` from before the press,
    `during` from after it; then `wait` ms."""
    for k in held:
        page.keyboard.down(k)
    page.mouse.move(*start)
    page.mouse.down()
    for k in during:
        page.keyboard.down(k)
    for point in ([via] if via else []) + [end]:
        page.mouse.move(*point, steps=steps)
    page.mouse.up()
    for k in (*during, *held):
        page.keyboard.up(k)
    if wait:
        page.wait_for_timeout(wait)


def at(page, x, y):
    """The page's point for a point of the slide on show, in slide px."""
    return page.evaluate("""([x, y]) => { const s = document.querySelector('.reveal .slides section.present'), r = s.getBoundingClientRect(),
        k = r.width / s.offsetWidth; return [r.left + x * k, r.top + y * k]; }""", [x, y])


def name():
    return os.path.basename(sys.argv[0]).removesuffix(".py").removesuffix("-check")


class Session:
    """A check's copy of the library, its server, browser and page (the guide above); closed by report() or at exit."""

    def __init__(self, slides=None, talks=None, prefs=None, setup=None, commit=True, validate=True, browser=True,
                 url=None, ready=None, settle=0, args=None, **page_options):
        self.kind, self.args = (ARGS or options()).browser, args
        self.errors, self.browsers, self.manager, self.closed, self.page, self.server = [], {}, None, False, None, None
        self.scratch = tempfile.mkdtemp(prefix=f"slide-deck-{name()}-check-")
        SESSIONS.append(self)
        atexit.register(self.close)  # (registered after fixture's own, so it runs before them: browsers, then servers)
        self.work = make(self.scratch, commit=False, validate=validate)
        self.ids = add_slides(self.work, slides) if slides else {}
        for talk, outline in (talks or {}).items():
            deck.save(talk, _moved(outline))
        if prefs is not None:
            prefer(self.work, prefs)
        if setup:
            setup(self.work)
        if commit:
            start(self.work)
        self.server, base = serve(self.work, 0)
        self.base = base.rstrip("/")
        if browser:
            self.page = self.new_page(**page_options)
            if url:
                self.goto(url, ready, settle)

    def new_page(self, viewport=(1280, 720), timeout=None, permissions=None, init_script=None, kind=None, network=False, **context_options):
        """A page in a context of its own (in the browser of that kind, launched once); its script errors counted; offline
        unless network=True. session(args=[...]): Chromium's command-line flags (under the suite a Chromium of the check's own)."""
        kind = kind or self.kind
        if kind not in self.browsers:
            if self.manager is None:
                from playwright.sync_api import sync_playwright
                self.manager = sync_playwright()
                self.playwright = self.manager.__enter__()  # (where the suite's worker hands its shared browsers out)
            launch = {"firefox_user_prefs": FIREFOX_PREFS} if kind == "firefox" else {"args": self.args} if self.args else {}
            self.browsers[kind] = getattr(self.playwright, kind).launch(**launch)
        context = self.browsers[kind].new_context(viewport={"width": viewport[0], "height": viewport[1]}, **context_options)
        (online if network else offline)(context)
        if permissions:
            context.grant_permissions(permitted(kind, permissions), origin=self.base)
        if init_script:
            context.add_init_script(init_script)
        page = context.new_page()
        if timeout:
            page.set_default_timeout(timeout)
        page.on("pageerror", lambda e: self.errors.append(str(e) if kind == self.kind else f"{kind}: {e}"))
        return page

    def goto(self, url, ready=None, settle=0, page=None, state=None):
        """Opens url ("/…" on the server), waits for the selector `ready` (in that state: "attached"), then `settle` ms."""
        page = page or self.page
        page.goto(self.base + url if url.startswith("/") else url)
        if ready:
            page.wait_for_selector(ready, state=state)
        if settle:
            page.wait_for_timeout(settle)
        return page

    def close(self):
        if self.closed:
            return
        self.closed = True
        try:
            if self.browsers:
                expect(not self.errors, f"errors on the page: {self.errors[:3]}")
            for browser in self.browsers.values():
                try:
                    browser.close()
                except Exception:  # noqa: BLE001 (already gone)
                    pass
            if self.manager is not None:
                self.manager.__exit__(None, None, None)
        finally:
            if self.server and self.server.poll() is None:
                self.server.terminate()
                self.server.wait(timeout=10)
            shutil.rmtree(self.scratch, ignore_errors=True)

    # The page as most checks drive it; the waits (ms) are theirs.
    def shot(self, name, **options):
        shot(self.page, name, **options)

    def text(self):
        return self.page.evaluate("SlideEditor.internal.text()")

    def state(self):
        return self.page.evaluate("SlideEditor.state()")

    def line(self, part):
        return next((x for x in self.text().splitlines() if part in x), "")

    def set_text(self, text, wait=300, escape=True):
        """The slide's text replaced as one step, after Esc twice."""
        if escape:
            self.page.keyboard.press("Escape")
            self.page.keyboard.press("Escape")
        self.page.evaluate("(t) => SlideEditor.internal.setText(t, true)", text)
        self.page.wait_for_timeout(wait)

    def pick(self, selector, wait=150):
        self.page.locator(".reveal .present " + selector).first.click()
        self.page.wait_for_timeout(wait)

    def tool(self, name, menu=None, wait=150):
        """A tool of the context row pressed (and an item of its menu)."""
        self.page.locator(f'.tb-context [data-tool="{name}"]').click()
        if menu:
            self.page.locator(f'.tb-menu [data-item="{menu}"]').click()
        self.page.wait_for_timeout(wait)

    def swatch(self, label, wait=250):
        """A swatch of the open colour picker by its label, or a top-row button by its words."""
        by_label = self.page.locator(f'.cp-picker [aria-label="{label}"]')
        (by_label if by_label.count() else self.page.locator(".cp-picker .cp-row-top button", has_text=label)).click()
        self.page.wait_for_timeout(wait)

    def key(self, name, wait=250):
        self.page.keyboard.press(name)
        self.page.wait_for_timeout(wait)

    def undo(self, wait=250):
        self.key("Control+z", wait)

    def post(self, path, body, raw=False):
        return post(self.base + path, body, raw=raw)


session = Session  # (s = fixture.session(...))


def report():
    """A check's end: its sessions closed (copies validated), each problem said, one line last; the exit code."""
    for s in SESSIONS:
        s.close()
    for work in list(LIBRARIES):
        _check(work)
    if INVALID:
        expect(False, "format: the tool wrote what the format does not allow: " + "; ".join(INVALID[:12]))
        INVALID.clear()
    if BLOCKED:
        hosts = {}
        for url in BLOCKED:
            host = urllib.parse.urlsplit(url).hostname
            hosts[host] = hosts.get(host, 0) + 1
        print("  (offline: requests stopped to " + ", ".join(f"{h} {n}" for h, n in sorted(hosts.items())) + ")")
    for problem in problems:
        print(f"  ! {problem}")
    first = f"; first: {problems[0].splitlines()[0][:100]}" if problems else ""
    print(f"{name()}: {done[0] - len(problems)} of {done[0]} checks passed{first}", flush=True)
    return 1 if problems else 0

