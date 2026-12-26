#!/usr/bin/env python3
"""A slide's own picture, thumbnail.png in its folder (queue item 1, 2026-12-01), on a throw-away copy:

- the theme it is drawn in: the talk's that shows it (or that it was saved from), generic for a slide no talk shows;
- a save answers at once, and the picture is drawn a few seconds later, off the save; it is never in git (each library's .gitignore leaves it out);
- GET /api/slide-thumb draws a missing picture (202 until it is there), also for a slide in no talk;
- a copy of a slide does not carry its original's picture; ./slide thumbnails draws the missing ones, no commit;
- a fresh clone (no pictures): the server draws every missing one in the background when it starts.

usage: uv run --with playwright==1.64.1 python -B tests/thumbs-check.py
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request

sys.dont_write_bytecode = True
scratch = tempfile.mkdtemp(prefix="slide-deck-thumbs-check-")
os.environ["XDG_CONFIG_HOME"] = os.path.join(scratch, "config")
os.environ["SLIDE_DECK_SLIDE_THUMBS"] = "1"  # the fixture's server draws them for this check
os.environ["SLIDE_DECK_BACKFILL"] = "0"  # (not in the background until the last part, which is about it)
for key in ("GIT_AUTHOR_NAME", "GIT_COMMITTER_NAME"):
    os.environ[key] = "slide-deck check"
for key in ("GIT_AUTHOR_EMAIL", "GIT_COMMITTER_EMAIL"):
    os.environ[key] = "check@localhost"
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402

from fixture import expect, git  # noqa: E402  (one copy for every check)


def get(url):
    try:
        with urllib.request.urlopen(url) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, b""


def post(base, path, body):
    request = urllib.request.Request(base + path, data=json.dumps(body).encode(), method="POST", headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(request) as r:
        return json.load(r)


def wait_for(test, seconds):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if test():
            return True
        time.sleep(0.25)
    return False


def setup(work):
    global spare
    fixture.start(work)
    with open(os.path.join(work, ".gitignore"), "w", encoding="utf-8") as f:
        f.write(deck.THUMBS_IGNORE)  # as a library of one's own has it
    spare =deck.new_slide("spare/lonely", "Nobody shows me")
    git(work, "add", "-A")
    git(work, "commit", "-q", "-m", "a slide no talk shows")
    expect(deck.thumbnail_theme("examples/plain") == "liu", f"a slide of the LiU talk is drawn in {deck.thumbnail_theme('examples/plain')}")
    expect(deck.thumbnail_theme(spare) == "generic", f"a slide no talk shows is drawn in {deck.thumbnail_theme(spare)}")
    expect(deck.thumbnail_theme("bitforce/grand-final", "fights") == deck.thumbnail_theme("bitforce/grand-final"), "the talk a slide was saved from is not the one asked")


def main():
    s = fixture.session(browser=False, setup=setup, commit=False)
    work, base = s.work, s.base + "/"

    # A slide no talk shows: its picture is drawn when asked for.
    status, body = 0, b""
    for _ in range(120):
        status, body = get(base + "api/slide-thumb?slide=" + urllib.parse.quote(spare))
        if status == 200:
            break
        time.sleep(0.5)
    expect(status == 200 and body[:8] == b"\x89PNG\r\n\x1a\n" and os.path.isfile(deck.thumbnail_path(spare)),
           f"the picture of a slide in no talk was not drawn: {status}")

    # A save answers at once; the picture is drawn after it, and git ignores it.
    plain = "examples/plain/slide.html"
    picture = deck.thumbnail_path(plain)
    text = open(os.path.join(work, "slides", plain), encoding="utf-8").read()
    started = time.monotonic()
    answer = post(base, "api/save-slide", {"deck": "check", "file": plain, "text": text.replace("</h2>", " (edited)</h2>", 1), "all": True})
    took = time.monotonic() - started
    expect(not answer.get("error") and took < 2.0 and not os.path.isfile(picture), f"the save took {took:.2f} s or drew on the way: {answer.get('error')}")
    expect(wait_for(lambda: os.path.isfile(picture), 60), "no picture was drawn after the save")
    expect(subprocess.run(["git", "-C", work, "check-ignore", "-q", picture]).returncode == 0 and not git(work, "ls-files", "--", picture).strip(),
           f"the picture is in git: {git(work, 'log', '-3', '--name-only', '--format=%s')}")

    # A copy has no picture of its original's; ./slide thumbnails draws the missing ones, and commits nothing.
    made, _files = deck.copy_slide(plain, "examples/plain-again")
    expect(not os.path.isfile(deck.thumbnail_path(made)), "the copy carries its original's picture")
    git(work, "add", "-A")
    git(work, "commit", "-q", "-m", "a copy")
    before = int(git(work, "rev-list", "--count", "HEAD").strip())
    run = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "thumbnails"], capture_output=True, text=True,
                         env={**os.environ, "SLIDE_DECK_HOME": work}, timeout=600)
    missing = [s for s in deck.all_slides() if not os.path.isfile(deck.thumbnail_path(s))]
    expect(run.returncode == 0 and not missing and int(git(work, "rev-list", "--count", "HEAD").strip()) == before,
           f"./slide thumbnails left {missing[:3]}: {run.stdout.strip()} {run.stderr.strip()[-200:]}")

    # ./slide shot by a slide's id draws it at its place in the presentation: the same picture
    # as by its number (its footer says "4 / n", not "1 / n").
    fourth = deck.slide_files("check")[3]
    shots = os.path.join(scratch, "shots")
    env = {**os.environ, "SLIDE_DECK_HOME": work}
    drawn = [subprocess.run([os.path.join(deck.ROOT, "slide"), "shot", "check", which, "--out", os.path.join(shots, name)], env=env, capture_output=True, text=True, timeout=180)
             for which, name in (("4", "by-number.png"), (deck.id_of(fourth) or fourth, "by-id.png"))]
    same = all(d.returncode == 0 for d in drawn) and open(os.path.join(shots, "by-number.png"), "rb").read() == open(os.path.join(shots, "by-id.png"), "rb").read()
    expect(same, f"./slide shot by id draws another picture than by number: {[d.stderr[-200:] for d in drawn]}")

    # A fresh clone: no pictures at all. The server draws every one in the background when it
    # starts, one at a time, before anyone asks.
    s.server.terminate()
    s.server.wait()
    for slide in deck.all_slides():
        if os.path.isfile(deck.thumbnail_path(slide)):
            os.remove(deck.thumbnail_path(slide))
    os.environ["SLIDE_DECK_BACKFILL"] = "1"
    s.server, base = fixture.serve(work, 8890)
    expect(wait_for(lambda: all(os.path.isfile(deck.thumbnail_path(s)) for s in deck.all_slides()), 240),
           f"the background drawer left {[s for s in deck.all_slides() if not os.path.isfile(deck.thumbnail_path(s))][:4]} without a picture")
    # Then every talk's pictures (its theme, footer, number: the Presenter view's filmstrip), before anyone asks.
    talk_missing = lambda: [(t["name"], s["n"]) for t in deck.describe_all() for s in t["slides"]  # noqa: E731
                            if not s.get("missing") and not os.path.isfile(os.path.join(deck.thumbnails_dir(), s["thumb"] + ".png"))]
    expect(wait_for(lambda: not talk_missing(), 300), f"the background drawer left talk pictures undrawn: {talk_missing()[:4]}")
    # The library page loads a slide's own picture where it stands for the talk's (same theme), by its version.
    described = deck.describe("check")["slides"]
    expect(all(s["pic"] for s in described if not s.get("missing")), f"slides of check without a picture to stand for theirs: {[s['file'] for s in described if not s['pic']][:3]}")
    status, body = get(base + f"api/slide-thumb?slide={urllib.parse.quote(described[0]['file'])}&v={described[0]['pic']}")
    expect(status == 200 and body[:4] == b"\x89PNG", f"a slide's own picture by its version: {status}")

    # A slide changed outside the tool (the chat, git, by hand): its picture is older than its
    # file, so the server draws it again in the background when it starts.
    s.server.terminate()
    s.server.wait()
    quote = "examples/quote/slide.html"
    drawn_at = os.path.getmtime(deck.thumbnail_path(quote))
    time.sleep(0.05)
    with open(os.path.join(work, "slides", quote), "a", encoding="utf-8") as f:
        f.write("\n")
    expect(deck.own_picture(quote) and deck.own_picture(quote, fresh=True) is None, "a picture older than its slide's file still counts as current")
    s.server, base = fixture.serve(work, 8890)
    expect(wait_for(lambda: os.path.getmtime(deck.thumbnail_path(quote)) > drawn_at, 120), "a slide changed by hand was not drawn again")
    code = fixture.report()
    shutil.rmtree(scratch, ignore_errors=True)
    return code


if __name__ == "__main__":
    sys.exit(main())
