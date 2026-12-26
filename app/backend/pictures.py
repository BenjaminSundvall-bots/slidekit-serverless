"""The slides' pictures, drawn in the background for the server (app/backend/serve.py): RENDER, the drawer
(app/backend/thumbnails.py in a headless browser), each slide's own picture, the backfill, and what the welcome asks
(first_run). Moved out of serve.py whole (docs/DECISIONS.md, 2026-12-09); the addresses that hand the pictures out are
in routes/pictures.py. Never imports serve (run as __main__, it would be loaded a second time)."""
import json
import os
import queue
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.parse

import browsers
import deck

# The library page's pictures of slides live in thumbnails/, one PNG per slide, named by a hash of
# what the slide shows (deck.thumb_key). A picture that is missing is drawn when it is asked
# for, by app/backend/thumbnails.py in a headless Chromium through uv and Playwright. That script
# is kept running while pictures are being asked for (the browser starts once, a picture then
# takes about a tenth of a second) and is stopped after a minute without work, so that nothing
# heavy stays in memory. Without uv, Playwright or its browser the answer is 404 and the library page
# shows a live frame instead. uv runs with --offline: nothing is downloaded.
# "possible" is None until probe() has found out (at the server's start, in a second or so), then
# True or False; the pages ask /api/pictures, and where it is False they ask for no pictures at all
# (issue #1: without Playwright the library page asked for every picture about once a second, for good).
RENDER = {"lock": threading.Lock(), "possible": None if shutil.which("uv") else False, "failed": set(),
          "drawer": None, "said": queue.Queue(), "keys": {}, "keys_lock": threading.Lock(), "tidied": 0.0,
          "jobs": queue.Queue(), "waiting": {}, "thread": None, "missed": set(), "browser": None, "probed": threading.Event()}
CANNOT_DRAW = "serve: slide pictures cannot be drawn here (uv, Playwright or its Chromium is missing); the pages show the slides live or by title\n"


def probe():
    """Whether pictures can be drawn here: uv, offline, with Playwright, and a browser (an installed
    Chrome, Chromium or Edge, else Playwright's Chromium: app/backend/browsers.py), which RENDER["browser"]
    names. Asked once, at the server's start; a drawer that then fails to start says False too (drawer)."""
    try:
        return _probe()
    finally:
        RENDER["probed"].set()


def _probe():
    if RENDER["possible"] is False:
        sys.stderr.write(CANNOT_DRAW)
        return False
    # A Chrome, Chromium or Edge already installed, else Playwright's own Chromium (app/backend/browsers.py).
    found = browsers.probe(deck.PLAYWRIGHT)
    ok = bool(found.get("browser"))
    RENDER["browser"] = found.get("browser")
    if RENDER["possible"] is not False:  # (a drawer that failed meanwhile has said so)
        RENDER["possible"] = ok
    if ok:
        sys.stderr.write(f"serve: slide pictures are drawn with {found['browser']}\n")
    else:
        sys.stderr.write(CANNOT_DRAW.replace("(uv, Playwright or its Chromium is missing)", f"({found.get('why') or 'no browser'})"))
    return ok


def download_browser(base):
    """The welcome's "Download a private browser for slide pictures": Playwright's Chromium,
    fetched in the background, then the probe again and the pictures drawn."""
    def run():
        browsers.remember(True)
        sys.stderr.write("serve: downloading Playwright's Chromium for slide pictures\n")
        if browsers.download(deck.PLAYWRIGHT):
            RENDER["possible"] = None
            if probe():
                backfill(base)
    threading.Thread(target=run, daemon=True).start()
PICTURE = re.compile(r"^[0-9a-f]{20}\.png$")
IDLE = 60  # seconds without a picture to draw before the drawer is stopped


def first_run():
    """What the library page needs to welcome a newcomer: {"first": true, …} when no library of
    one's own is set (neither SLIDE_DECK_HOME, --library nor the config file names one), with the
    folder to offer, whether git is there, and whether the tool's own folder may serve as the demo
    for now (a clone may; an installed package's folder must not be written to). {} otherwise."""
    if deck.is_library() or os.environ.get("SLIDE_DECK_HOME") or deck.configured().get("library") or not deck.is_examples():
        return {}
    # "chromium": the welcome offers to download a private browser for slide pictures, where none
    # draws them (no Chrome, Chromium or Edge, and Playwright's own not there) and uv can fetch it.
    # The probe (a second or two at start) is waited for here: this is the first run only.
    if shutil.which("uv"):
        RENDER["probed"].wait(15)
    return {"first": True, "offer": deck.DEFAULT_LIBRARY, "git": shutil.which("git") is not None,
            "demo": os.path.exists(os.path.join(deck.ROOT, ".git")) and os.access(deck.ROOT, os.W_OK),
            "chromium": {"mb": browsers.DOWNLOAD_MB} if shutil.which("uv") and RENDER["possible"] is False and not browsers.system()
            and browsers.remembered() is None and os.environ.get("SLIDE_DECK_BROWSER", "").strip() != "none" else None}


def stop_drawer():
    drawer, RENDER["drawer"] = RENDER["drawer"], None
    if drawer and drawer.poll() is None:
        try:
            drawer.stdin.close()
            drawer.wait(timeout=5)
        except (OSError, subprocess.TimeoutExpired):
            drawer.kill()


def drawer(base):
    """The running thumbnails.py, started if need be; None when pictures cannot be drawn here."""
    if RENDER["drawer"] and RENDER["drawer"].poll() is None:
        return RENDER["drawer"]
    command = ["uv", "run", "--offline", "--quiet", "--with", deck.PLAYWRIGHT, "python", "-B",
               os.path.join(deck.ROOT, "app", "backend", "thumbnails.py"), base, deck.thumbnails_dir(), *(str(side) for side in deck.THUMB_SIZE)]
    try:
        started = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    except OSError:
        started = None
    said = RENDER["said"] = queue.Queue()
    if started:
        def read():
            for line in started.stdout:
                said.put(line)
            said.put(None)  # it has ended: whoever waits hears so at once, not after the timeout
        threading.Thread(target=read, daemon=True).start()
        try:
            first = said.get(timeout=60)
            if first is not None and first.strip() == "ready":
                RENDER["drawer"] = started
                return started
        except queue.Empty:
            pass
        started.kill()
    if RENDER["possible"] is not False:
        sys.stderr.write(CANNOT_DRAW)
    RENDER["possible"] = False
    return None


def tidy():
    """Remove pictures no slide uses any more. Now and then, and never one just drawn."""
    if time.time() - RENDER["tidied"] < 600 or not os.path.isdir(deck.thumbnails_dir()):
        return
    RENDER["tidied"] = time.time()
    wanted = {s["thumb"] for d in deck.describe_all() for s in d["slides"]}
    for file in os.listdir(deck.thumbnails_dir()):
        path = os.path.join(deck.thumbnails_dir(), file)
        if PICTURE.match(file) and file[:-4] not in wanted and time.time() - os.path.getmtime(path) > 300:
            os.remove(path)


def draw_pictures():
    """The one thread that draws: it takes the pictures asked for, one after the other, and
    stops the browser when none has been asked for a minute."""
    while True:
        try:
            name, n, key, base, *more = RENDER["jobs"].get(timeout=IDLE)
        except queue.Empty:
            if RENDER["drawer"]:
                stop_drawer()
                tidy()  # when nothing has been asked for a while: the moment that disturbs nobody
            continue
        # A slide's own picture (more: the address's extra part, its file) is drawn again even when there is one.
        extra, own = (more + ["", None])[:2]
        path = own or os.path.join(deck.thumbnails_dir(), key + ".png")
        gone = own and not os.path.isdir(os.path.dirname(own))  # (a slide deleted since it was put in line; thumbnails.py checks again)
        if (own or not os.path.isfile(path)) and not gone and RENDER["possible"] is not False:
            running = drawer(base)
            if running:
                try:
                    running.stdin.write(json.dumps({"deck": name, "n": n, "key": key, "extra": extra, **({"path": own} if own else {})}) + "\n")
                    running.stdin.flush()
                    answer = RENDER["said"].get(timeout=40)
                    if answer is None:
                        raise ValueError("the drawer ended")
                    if not json.loads(answer).get("ok") and not own:
                        RENDER["failed"].add(key)  # not tried again; the library page shows that slide live
                except (OSError, ValueError, queue.Empty):
                    stop_drawer()
        with RENDER["lock"]:
            waiting = RENDER["waiting"].pop(key, None)
        if waiting:
            waiting.set()


def in_line(key, job):
    """A job for the drawer, put in line once (the drawing thread started if need be); returns its waiting event."""
    with RENDER["lock"]:
        if RENDER["thread"] is None:
            RENDER["thread"] = threading.Thread(target=draw_pictures, daemon=True)
            RENDER["thread"].start()
        waiting = RENDER["waiting"].get(key)
        if waiting is None:
            waiting = RENDER["waiting"][key] = threading.Event()
            RENDER["jobs"].put(job)
    return waiting


def talk_job(name, n, key, base):
    """The drawer's job for picture n of a talk."""
    return in_line(key, (name, n, key, base))


def picture(name, n, base):
    """(key, path, later) for the picture of slide n. A missing picture is put in line to be
    drawn and waited for only a moment: `later` then says "not yet, ask again", so that a
    request never sits on one of the browser's few connections while pictures are drawn.
    path is None with later False when the picture cannot be drawn at all."""
    kept = RENDER["keys"].get(name)
    if not kept or time.monotonic() - kept[0] > 2:  # a talk's pictures are asked for in a burst: work its keys out once
        # Under a lock, looked at again inside: the burst's other requests wait for that one answer instead of
        # each working it out (fifteen at once took 280-300 ms each on the interpreter lock, against 5 ms for one).
        with RENDER["keys_lock"]:
            kept = RENDER["keys"].get(name)
            if not kept or time.monotonic() - kept[0] > 2:
                kept = RENDER["keys"][name] = (time.monotonic(), [s["thumb"] for s in deck.describe(name)["slides"]])
    if not 1 <= n <= len(kept[1]):
        raise deck.DeckError(f"{name} has no slide {n}")
    key = kept[1][n - 1]
    path = os.path.join(deck.thumbnails_dir(), key + ".png")
    if os.path.isfile(path):
        return key, path, False
    if RENDER["possible"] is False or key in RENDER["failed"]:
        return key, None, False
    job = talk_job(name, n, key, base)
    if RENDER["drawer"] and RENDER["drawer"].poll() is None:  # (while the drawer starts, no picture comes in 30 ms: answer at once)
        job.wait(0.03)
    if os.path.isfile(path):
        return key, path, False
    return key, None, RENDER["possible"] is not False and key not in RENDER["failed"]


# A slide's own picture, thumbnail.png in its folder (deck.THUMB_FILE), shown wherever a slide is
# shown apart from a talk (Reuse slides, the library's Slides tab), also for a slide no talk
# shows. It is drawn by the same drawer as the talks' pictures, through /presentations/_slide/
# (the slide alone, in the theme deck.thumbnail_theme picks), a few seconds after the last save
# of the slide and never while saving, so a save answers at once. The pictures are not in git
# (2026-12-01): every missing one, and one older than its slide's file, is drawn in the background
# when the server starts, after a pull and a few seconds after any change (backfill, refresh_later),
# one at a time and only while nothing else waits to be drawn, so a fresh clone has every picture
# before anyone looks. The backfill then draws the talks' own pictures (thumbnails/) that are
# missing too, so a page finds them rather than having them drawn (instant pictures, 2026-12-02). SLIDE_DECK_SLIDE_THUMBS=0 turns both off (the checks of other things do).
OWN = {"lock": threading.Lock(), "due": {}, "thread": None, "backfill": None, "again": False, "refresh": None}
OWN_DELAY = 3.0    # seconds after a slide's last save before its picture is drawn


def own_on():
    return os.environ.get("SLIDE_DECK_SLIDE_THUMBS", "1") != "0"


def own_job(slide, talk, base):
    """The drawer's job for a slide's own picture."""
    extra = "&" + urllib.parse.urlencode({"slide": slide, "theme": deck.thumbnail_theme(slide, talk)})
    return in_line("own:" + slide, ("_slide", 1, "own:" + slide, base, extra, deck.thumbnail_path(slide)))


def backfill(base):
    """Every slide's missing picture, drawn in the background at the lowest priority: one at a time,
    and only when no other picture waits (a picture asked for on a page always goes first). Started
    when the server starts and after a pull; started again while running, it goes over the library once more."""
    if not own_on() or not RENDER["possible"] or os.environ.get("SLIDE_DECK_BACKFILL", "1") == "0":
        return
    with OWN["lock"]:
        if OWN["backfill"] is not None and OWN["backfill"].is_alive():
            OWN["again"] = True
            return

        def yields():
            while not RENDER["jobs"].empty() or OWN["due"]:
                time.sleep(0.5)  # pictures asked for, and those after saves, first

        def run():
            while True:
                # Each slide's own picture: missing, or older than its file (changed by the chat, git or by hand).
                for slide in deck.all_slides():
                    if not RENDER["possible"]:
                        break
                    if deck.own_picture(slide, fresh=True) is not None:
                        continue
                    yields()
                    try:
                        own_job(slide, None, base).wait(60)
                    except (deck.DeckError, OSError):
                        continue
                # Then each talk's pictures (its theme, footer and number: the Presenter view's
                # filmstrip and overview, and the library page where a slide's own picture cannot
                # stand for it), so that a page finds them there rather than having them drawn.
                try:
                    talks = deck.describe_all()
                except (deck.DeckError, OSError):
                    talks = []
                for talk in talks:
                    for s in talk.get("slides", []):
                        if not RENDER["possible"]:
                            break
                        if s.get("missing") or s["thumb"] in RENDER["failed"] or os.path.isfile(os.path.join(deck.thumbnails_dir(), s["thumb"] + ".png")):
                            continue
                        yields()
                        talk_job(talk["name"], s["n"], s["thumb"], base).wait(60)
                with OWN["lock"]:
                    if not OWN["again"]:
                        OWN["backfill"] = None
                        return
                    OWN["again"] = False
        OWN["backfill"] = threading.Thread(target=run, daemon=True, name="backfill")
        OWN["backfill"].start()


def own_later(slide, talk, base):
    """After a save: the slide's picture is drawn again once it has not been saved for OWN_DELAY seconds."""
    if not own_on() or RENDER["possible"] is False:
        return
    with OWN["lock"]:
        OWN["due"][slide] = (time.monotonic() + OWN_DELAY, talk, base)
        if OWN["thread"] is None:
            OWN["thread"] = threading.Thread(target=own_loop, daemon=True)
            OWN["thread"].start()


def refresh_later(base):
    """After a change: the backfill goes over the library again once nothing has changed for
    OWN_DELAY seconds (stale pictures of slides and talks drawn before a page asks for them)."""
    if not own_on() or RENDER["possible"] is False:
        return
    with OWN["lock"]:
        OWN["refresh"] = (time.monotonic() + OWN_DELAY, base)
        if OWN["thread"] is None:
            OWN["thread"] = threading.Thread(target=own_loop, daemon=True)
            OWN["thread"].start()


def own_loop():
    while True:
        time.sleep(0.5)
        now = time.monotonic()
        with OWN["lock"]:
            ready = [(slide, talk, base) for slide, (when, talk, base) in OWN["due"].items() if when <= now]
            for slide, _talk, _base in ready:
                OWN["due"].pop(slide, None)
            refresh = OWN.get("refresh")
            if refresh and refresh[0] <= now and not OWN["due"]:
                OWN["refresh"] = None
            else:
                refresh = None
        if refresh:
            backfill(refresh[1])
        for slide, talk, base in ready:
            try:
                own_job(slide, talk, base)
            except (deck.DeckError, OSError):
                continue  # the slide went meanwhile
        # (The pictures are not in git since 2026-12-01: each library's .gitignore leaves them out.)
