#!/usr/bin/env python3
"""A picture of one slide at a readable size, for Claude to look at: `./slide shot`.

    ./slide shot <presentation> <n | id | topic/name> [--staged] [--final] [--comments] [--out FILE]

draws slide n of the presentation (from 1, hidden slides counted, as in the editor's list), or
the named slide in the presentation's theme, to a PNG of its own size (1280×720 at 16:9, 960×720 at 4:3), and prints where it is (by
default the library's .cache/shots/). With --staged the slide is drawn as Claude's suggestions
would have it (app/backend/proposals.py), with the real pictures; with --comments, with the marks drawn
with its open comments (comments.json), each numbered as its comment. It is drawn by app/backend/thumbnails.py,
the renderer of the library page's thumbnails, in a headless Chromium through uv and Playwright,
from a server of its own on this computer (or the editor's, when it is given with --server).
measure() is the same way for ./slide export --pptx: every slide drawn and measured (the viewer's ?measure).
"""
import argparse
import contextlib
import json
import os
import shutil
import socket
import subprocess
import sys
import urllib.parse

sys.dont_write_bytecode = True
import browsers  # noqa: E402
import deck  # noqa: E402

SIZE = (1280, 720)


def shots_dir():
    return os.path.join(deck.cache_dir(), "shots")


def draw(base, talk, which, staged=False, out=None, final=False, comments=False):
    """Draws the slide through the server at `base`; returns the PNG's path. DeckError when it cannot."""
    deck.load(talk)
    query = {}
    if isinstance(which, int) or str(which).isdigit():
        n = int(which)
        files = deck.slide_files(talk, everything=False)  # (numbered as presented: a picture's number skips hidden slides)
        if not 1 <= n <= len(files):
            raise deck.DeckError(f"{talk} shows slides 1 to {len(files)}, not {n}")
        name = f"{talk}-{n}"
    else:
        slide = deck.key_of(str(which))
        if not deck.SLIDE.match(slide) and deck.FOLDER.match(deck.folder_wanted(slide)):
            slide = deck.folder_wanted(slide) + "/" + deck.SLIDE_FILE  # a slide only in Claude's staging copy, named by its folder
        if not deck.SLIDE.match(slide):
            raise deck.DeckError(f"'{which}' is neither a slide number nor a slide (its id, or its folder <topic>/<id>)")
        # A slide of the presentation is drawn at its own place, so its footer says its own number
        # ("7 / 18", not "1 / 18"); one that is not in it (new, or only staged) is drawn alone.
        files = deck.slide_files(talk, everything=False)  # (a hidden slide is drawn alone, below)
        if slide in files:
            n = files.index(slide) + 1
        else:
            n, query["slide"] = 1, slide
        name = f"{talk}-{deck.folder_of(slide).replace('/', '-')}"
    if staged:
        query["staged"] = "1"
    if final:
        query["final"] = "1"  # every step (fragment) of the slide shown, as it ends
    if comments:
        query["comments"] = "1"  # the open comments' marks and areas drawn over it, numbered (theme/comment-marks.js)
    out = os.path.abspath(out) if out else os.path.join(shots_dir(), name + ("-staged" if staged else "") + ("-final" if final else "") + ("-comments" if comments else "") + ".png")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    key = os.path.basename(out)[:-4] if out.endswith(".png") else os.path.basename(out)
    command = ["uv", "run", "--offline", "--quiet", "--with", deck.PLAYWRIGHT, "python", "-B",
               os.path.join(deck.ROOT, "app", "backend", "thumbnails.py"), base, os.path.dirname(out), str(SIZE[0]), str(SIZE[1])]
    job = {"deck": talk, "n": n, "key": key, "extra": "&" + urllib.parse.urlencode(query) if query else ""}
    try:
        done = subprocess.run(command, input="\n" + json.dumps(job) + "\n", capture_output=True, text=True, timeout=120)
    except (OSError, subprocess.TimeoutExpired) as e:
        raise deck.DeckError(f"the slide could not be drawn: {e}")
    answers = [json.loads(line) for line in done.stdout.splitlines() if line.startswith("{")]
    if not answers or not answers[-1].get("ok"):
        why = (done.stderr.strip().splitlines() or ["no browser to draw with (has ./install been run?)"])[-1]
        raise deck.DeckError(f"the slide could not be drawn: {why}")
    return os.path.join(os.path.dirname(out), key + ".png")


@contextlib.contextmanager
def serving(port=8850, pictures=True):
    """A server of this library for the length of a command (the next free port from `port`): its address.
    pictures=False: it draws no slide pictures of its own meanwhile (SLIDE_DECK_SLIDE_THUMBS=0)."""
    server = subprocess.Popen([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "serve.py"), "--no-open", "--port", str(port)],
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
                              env={**os.environ, "SLIDE_DECK_HOME": deck.HOME, **({} if pictures else {"SLIDE_DECK_SLIDE_THUMBS": "0"})})
    try:
        first = server.stdout.readline()
        if " at " not in first:
            raise deck.DeckError("no server could be started (has ./install been run?)")
        yield first.split(" at ", 1)[1].split()[0].rstrip("/") + "/"
    finally:
        server.terminate()
        server.wait()


def measure(talk, timeout=300):
    """Every slide of the talk drawn in the browser that draws slide pictures and measured (the viewer's
    ?measure, viewer/measure.js), through app/backend/thumbnails.py and a server of its own on a free port:
    ({measured, pictures, slides}, "") or (None, why not) for ./slide export --pptx's estimate instead."""
    if not shutil.which("uv"):
        return None, "uv is not installed"
    if not browsers.choices():
        return None, "SLIDE_DECK_BROWSER is none"
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    command = ["uv", "run", "--offline", "--quiet", "--with", deck.PLAYWRIGHT, "python", "-B",
               os.path.join(deck.ROOT, "app", "backend", "thumbnails.py"), "", deck.cache_dir(), "1280", "720"]
    try:
        with serving(port, pictures=False) as base:
            command[command.index("")] = base
            job = json.dumps({"deck": talk, "key": "measure", "measure": True, "timeout": timeout - 30})
            done = subprocess.run(command, input=job + "\n", capture_output=True, text=True, timeout=timeout)
    except (deck.DeckError, OSError, subprocess.TimeoutExpired) as e:
        return None, str(e).splitlines()[0] if str(e) else "the browser took too long"
    answers = [json.loads(line) for line in done.stdout.splitlines() if line.startswith("{")]
    if answers and answers[-1].get("ok"):
        return answers[-1]["measured"], ""
    if "network was disabled" in done.stderr:
        return None, "Playwright is not fetched yet (./install fetches it)"
    why = (done.stderr.strip().splitlines() or ["no browser could be started"])[-1]
    return None, why.split(": ", 1)[-1] if why.startswith("thumbnails: ") else why


def main(argv=None):
    parser = argparse.ArgumentParser(prog="./slide shot", description=__doc__.split("\n\n")[0])
    parser.add_argument("presentation")
    parser.add_argument("slide", help="the slide's number in the presentation (from 1), or its path")
    parser.add_argument("--staged", action="store_true", help="as Claude's suggestions would have it")
    parser.add_argument("--final", action="store_true", help="with every step of the slide shown (its fragments), as it ends")
    parser.add_argument("--comments", action="store_true", help="with the marks drawn with its open comments, each numbered as its comment (c3: 3)")
    parser.add_argument("--out", metavar="FILE", help="where to write the PNG")
    parser.add_argument("--server", metavar="URL", help="a running server of this library to draw through")
    args = parser.parse_args(argv)
    shoot = lambda base: print(draw(base.rstrip("/") + "/", args.presentation, args.slide, args.staged, args.out, args.final, args.comments))  # noqa: E731
    try:
        if args.server:
            shoot(args.server)
        else:
            with serving() as base:
                shoot(base)
        return 0
    except deck.DeckError as e:
        print(f"shot: {e}", file=sys.stderr)
        return 1


def own_pictures(argv=None):
    """./slide thumbnails [--all] [--no-commit]: every slide's own picture, thumbnail.png in its
    folder (deck.THUMB_FILE), drawn where it is missing (with --all: drawn again everywhere), in
    one browser run, in the theme deck.thumbnail_theme picks. They are not in git (each library's
    .gitignore leaves them out); --no-commit is still accepted and does nothing."""
    parser = argparse.ArgumentParser(prog="./slide thumbnails", description=own_pictures.__doc__.split("\n\n")[0])
    parser.add_argument("--all", action="store_true", help="draw every slide's picture again, not only the missing ones")
    parser.add_argument("--no-commit", action="store_true")
    args = parser.parse_args(argv)
    wanted = [s for s in deck.all_slides() if args.all or not os.path.isfile(deck.thumbnail_path(s))]
    if not wanted:
        print("every slide has its picture")
        return 0
    jobs = "\n" + "\n".join(json.dumps({"deck": "_slide", "n": 1, "key": f"own-{k}", "path": deck.thumbnail_path(s),
                                        "extra": "&" + urllib.parse.urlencode({"slide": s, "theme": deck.thumbnail_theme(s)})})
                            for k, s in enumerate(wanted)) + "\n"
    try:
        with serving(8851, pictures=False) as base:
            command = ["uv", "run", "--offline", "--quiet", "--with", deck.PLAYWRIGHT, "python", "-B",
                       os.path.join(deck.ROOT, "app", "backend", "thumbnails.py"), base, deck.cache_dir(), str(deck.THUMB_SIZE[0]), str(deck.THUMB_SIZE[1])]
            done = subprocess.run(command, input=jobs, capture_output=True, text=True, timeout=60 + 5 * len(wanted))
    except deck.DeckError as e:
        print(f"thumbnails: {e}", file=sys.stderr)
        return 1
    except (OSError, subprocess.TimeoutExpired) as e:
        print(f"thumbnails: could not draw: {e}", file=sys.stderr)
        return 1
    made = [deck.thumbnail_path(s) for s in wanted if os.path.isfile(deck.thumbnail_path(s))]
    failed = sum(1 for line in done.stdout.splitlines() if line.startswith("{") and not json.loads(line).get("ok"))
    print(f"drew {len(made)} slide picture(s)" + (f"; {failed} could not be drawn" if failed else ""))
    # (Not committed: the pictures are not in git since 2026-12-01.)
    return 0 if not failed else 1


if __name__ == "__main__":
    sys.exit(main())
