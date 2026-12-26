#!/usr/bin/env python3
"""The library's git as the History panel shows it (5e, 2026-12-01): status, the upstream, push
and pull, the commit list, restoring, and syncing by itself.

Setting an upstream is the opt-in to syncing: with one, and with auto-sync on (library.json
"sync": {"auto": true, "interval": 5}, the default), the server fetches every `interval` minutes
and pushes a minute after the last commit (SLIDE_DECK_PUSH_DELAY seconds, batched: several commits
in that minute are one push). Off, the panel has Push and Pull buttons. The tool pushes only to
the upstream the user set, and only while auto-sync is on or when Push is pressed.

Pulling brings the upstream's commits in. When every local commit not yet pushed is one of the
tool's automatic ones (trailer "Slide-Deck: auto"), they are rebased onto the upstream, so the
history stays a line and nobody's own commit is ever rewritten. When any is the user's own, it is
a merge, which rewrites nothing. A pull that would conflict is never resolved silently: it is
tried first without touching anything (git merge-tree), and if it conflicts, syncing pauses, the
local work stays committed as it is, and the panel lists the files with "keep mine" or "take
theirs" for each (or the command to do it in a terminal).
"""
import os
import re
import threading
import time

import deck
import history
import places

STATE = {"lock": threading.RLock(), "paused": False, "conflict": None, "error": "", "pushed": 0.0, "pulled": 0.0, "thread": None, "after_pull": [],
         "resting": None}
PUSH_DELAY = float(os.environ.get("SLIDE_DECK_PUSH_DELAY", "60"))
AUTO = "Slide-Deck: auto"


def top():
    return deck.top_of(deck.HOME)


def git(*arguments, timeout=60):
    """git in the library; (it worked, its output or its error). Never asks for a password: a
    remote that wants one fails at once, with a plain error (GIT_TERMINAL_PROMPT=0)."""
    where = top()
    if not where:
        return False, deck.NO_GIT
    return deck.git(where, *arguments, timeout=timeout, either=True,
                    env={**os.environ, "GIT_TERMINAL_PROMPT": "0", "GIT_ASKPASS": "", "SSH_ASKPASS": "", "GIT_SSH_COMMAND": os.environ.get("GIT_SSH_COMMAND", "ssh -o BatchMode=yes")})


def plain_error(text):
    """A git error as a sentence a person can act on."""
    low = (text or "").lower()
    if any(w in low for w in ("authentication failed", "permission denied", "could not read username", "access denied", "403", "publickey")):
        return "The upstream refused: you are not signed in to it, or have no right to it (authentication)."
    if any(w in low for w in ("not found", "does not appear to be a git repository", "repository not found", "no such file or directory", "404")):
        return "There is no repository at that address (not found)."
    if any(w in low for w in ("could not resolve host", "connection refused", "timed out", "network is unreachable")):
        return "The upstream could not be reached (no network, or a wrong address)."
    if "index.lock" in low or "another git process" in low:
        return "Another program was using the library's git just then: try again in a moment."
    if "non-fast-forward" in low or "fetch first" in low or "rejected" in low:
        return "The upstream has commits this library has not: pull first."
    return (text or "git failed").strip().splitlines()[-1] if (text or "").strip() else "git failed"


# ---------------------------------------------------------------- settings
def settings():
    found = deck.settings().get("sync")
    found = found if isinstance(found, dict) else {}
    interval = found.get("interval", 5)
    return {"auto": found.get("auto", True) is not False, "interval": max(1.0, float(interval)) if isinstance(interval, (int, float)) else 5.0}


def set_settings(auto=None, interval=None):
    now = settings()
    if auto is not None:
        now["auto"] = bool(auto)
    if isinstance(interval, (int, float)) and interval > 0:
        now["interval"] = max(1.0, min(1440.0, float(interval)))
    deck.set_setting("sync", now)
    wake()
    if now["auto"]:
        with STATE["lock"]:
            STATE["error"] = ""
    return now


# ---------------------------------------------------------------- status
OWN = "These are the examples that come with the tool, kept in the tool's own folder: the tool never syncs that. A library of your own can be synced."


def own():
    """The open library is in the tool's own git repository (a clone showing its examples, which is
    what opens when no library is set): its upstream is the tool's, where a developer's commits go
    by hand. Nothing here ever fetches into it, pulls or pushes it."""
    where, tool = top(), deck.top_of(deck.ROOT)
    return bool(where and tool and os.path.realpath(where) == os.path.realpath(tool))


def upstream():
    """(remote, branch name on it) of the checked-out branch's upstream, or (None, None): always
    none for the tool's own repository, so that nothing below syncs it."""
    if own():
        return None, None
    known, out = git("rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}")
    if not known or "/" not in out.strip():
        return None, None
    remote, _, branch = out.strip().partition("/")
    return remote, branch


def busy_explained():
    """A merge, rebase… left half done, in words."""
    why = deck.git_busy(deck.HOME)
    if not why:
        return ""
    return why + " Until it is finished (in a terminal: git status says how), the tool saves nothing and does not sync."


def status():
    where = top()
    if not where:
        return {"git": False, "reason": deck.NO_GIT}
    branch = git("rev-parse", "--abbrev-ref", "HEAD")[1].strip()
    remote, theirs = upstream()
    mine = own()
    url = git("remote", "get-url", remote or "origin")[1].strip() if not mine and git("remote", "get-url", remote or "origin")[0] else ""
    ahead = behind = 0
    if remote:
        known, out = git("rev-list", "--left-right", "--count", "HEAD...@{u}")
        if known and out.split():
            ahead, behind = (int(n) for n in out.split()[:2])
    fetched = os.path.join(where, ".git", "FETCH_HEAD")
    changed = [line[3:] for line in git("status", "--porcelain")[1].splitlines() if len(line) > 3]
    with STATE["lock"]:
        sync = {**settings(), "paused": STATE["paused"], "conflict": STATE["conflict"], "error": STATE["error"],
                "pushed": STATE["pushed"], "pulled": STATE["pulled"]}
    return {"git": True, "branch": branch, "upstream": f"{remote}/{theirs}" if remote else "", "remote": remote or "", "url": url,
            "ahead": ahead, "behind": behind, "fetched": os.path.getmtime(fetched) if os.path.isfile(fetched) else 0,
            "uncommitted": changed, "busy": busy_explained(), "mode": history.mode(), "sync": sync, "library": deck.HOME,
            "own": OWN if mine else ""}


def brief():
    """What the editor's save status says about the upstream, asked of git here only (never the network): whether
    there is one, how many versions it has not got, when this server last sent some (0: not since it started), and
    what is wrong ("problem", "" when nothing). The page asks this after a save and while something waits."""
    remote, _branch = upstream()
    if not remote:
        return {"upstream": False}
    known, out = git("rev-list", "--count", "@{u}..HEAD")
    with STATE["lock"]:
        return {"upstream": True, "ahead": int(out.strip()) if known and out.strip().isdigit() else 0, "pushed": STATE["pushed"],
                "problem": STATE["error"], "paused": STATE["paused"], "auto": settings()["auto"]}  # (not "error": the page's get() takes that for a failed request)


def now():
    """Sync now, the save status's button: what the upstream has is brought in, then what it lacks is sent."""
    got = pull()
    if not got["ok"]:
        return {**got, "brief": brief()}
    sent = push() if unpushed() else {"ok": True, "error": ""}
    return {**sent, "brief": brief()}


# ---------------------------------------------------------------- upstream
def test(url=None):
    """Whether the upstream (or `url`) answers: {"ok", "error"}."""
    if own():
        return {"ok": False, "error": OWN}
    target = url or (git("remote", "get-url", upstream()[0] or "origin")[1].strip())
    if not target:
        return {"ok": False, "error": "No upstream is set."}
    known, out = git("ls-remote", "--heads", target, timeout=30)
    return {"ok": known, "error": "" if known else plain_error(out)}


def set_upstream(url):
    """The library's upstream, set from the panel: tested first, then the remote "origin" (made or
    changed), and the first push with tracking. {"ok", "error", "status"}."""
    url = (url or "").strip()
    wake()
    if own():
        return {"ok": False, "error": OWN}
    if not url:
        return {"ok": False, "error": "Say where the upstream is (an address, or a folder on this computer)."}
    tried = test(url)
    if not tried["ok"]:
        return tried
    has = git("remote", "get-url", "origin")[0]
    known, out = git("remote", "set-url" if has else "add", "origin", url)
    if not known:
        return {"ok": False, "error": plain_error(out)}
    history.close_all("before the first push")
    branch = git("rev-parse", "--abbrev-ref", "HEAD")[1].strip()
    known, out = git("push", "-u", "origin", f"HEAD:refs/heads/{branch}", timeout=300)
    if not known:
        return {"ok": False, "error": plain_error(out), "status": status()}
    git("fetch", "origin", timeout=120)
    with STATE["lock"]:
        STATE["pushed"] = time.time()
        STATE["error"] = ""
    return {"ok": True, "error": "", "status": status()}


# ---------------------------------------------------------------- push and pull
def fetch():
    remote, _branch = upstream()
    if not remote:
        return {"ok": False, "error": "No upstream is set."}
    known, out = git("fetch", remote, timeout=120)
    return {"ok": known, "error": "" if known else plain_error(out)}


def push():
    wake()
    remote, _branch = upstream()
    if not remote:
        return {"ok": False, "error": "No upstream is set: set one first."}
    if deck.git_busy(deck.HOME):
        return {"ok": False, "error": busy_explained()}
    history.close_all("before a push")
    known, out = git("push", timeout=300)
    with STATE["lock"]:
        if known:
            STATE["pushed"] = time.time()
            STATE["error"] = ""
        else:
            STATE["error"] = plain_error(out)
    return {"ok": known, "error": "" if known else plain_error(out)}


def unpushed():
    """The local commits the upstream has not: [(sha, it is the tool's automatic one)]."""
    known, out = git("log", "--format=%H%x1f%(trailers:key=Slide-Deck,valueonly,separator=%x2C)", "@{u}..HEAD")
    return [(line.split("\x1f")[0], "auto" in (line.split("\x1f") + [""])[1]) for line in out.splitlines() if line.strip()] if known else []


def conflicts():
    """The files a merge of the upstream would conflict in, found without touching anything ([] when none)."""
    known, out = git("merge-tree", "--write-tree", "--name-only", "--no-messages", "HEAD", "@{u}")
    if known:
        return []
    lines = [line.strip() for line in out.splitlines()[1:] if line.strip()]
    return lines or ["(the upstream's history and this one cannot be joined)"]


def in_the_way(again):
    """Why a pull or a resolve must not start, or "": changes not yet a version (Manual history keeps
    them so; a file edited by hand) in files the upstream changed too. Those would have to be put
    aside and back, and putting back can fail and leave them in git's stash. Changes elsewhere are
    never touched: a merge leaves them in place, and a rebase puts them back cleanly (2026-12-05)."""
    known, theirs = git("diff", "--name-only", "--no-renames", "HEAD...@{u}")
    seen, mine = git("diff", "--name-only", "--no-renames", "HEAD")
    listed, new = git("ls-files", "--others", "--exclude-standard")
    marked = git("diff", "--cached", "--name-only", "--no-renames", "HEAD")
    if not (known and seen and listed and marked[0]):
        return plain_error(theirs if not known else mine if not seen else new if not listed else marked[1])
    if marked[1].strip():  # (git add by hand: a merge would refuse, and a rebase would unmark them)
        return (f"Some changes here are marked for a commit but not committed ({', '.join(marked[1].split())}): nothing was changed."
                f" Commit them in a terminal first (or unmark them), then {again}.")
    both = sorted(set(theirs.split("\n")) & set(mine.split("\n") + new.split("\n")) - {""})
    if not both:
        return ""
    return (f"Some changes here are not yet a version, in files the upstream changed too ({', '.join(both)}): nothing was changed."
            f" Make them a version first (Save version, or commit them in a terminal), then {again}.")


def abort(what):
    """A merge or rebase given up: `git <what> --abort`, tried again for a few seconds while another git
    holds the library a moment, so that it is not left half done (a rebase's put-aside changes with it).
    "" when given up, else what is left half done, in words."""
    for _ in range(15):
        git(what, "--abort")
        if not deck.git_busy(deck.HOME):
            return ""
        time.sleep(0.2)
    return busy_explained()


def pull():
    """Brings the upstream's commits in (fetch, then rebase or merge: see the top of this file).
    A conflict pauses syncing and is said, never resolved here. Changes not yet a version stay in the
    working tree as they are: in files the upstream changed too, nothing is pulled (in_the_way)."""
    wake()
    remote, _branch = upstream()
    if not remote:
        return {"ok": False, "error": "No upstream is set."}
    if deck.git_busy(deck.HOME):
        return {"ok": False, "error": busy_explained()}
    history.close_all("before a pull")
    fetched = fetch()
    if not fetched["ok"]:
        return fetched
    behind = int((git("rev-list", "--count", "HEAD..@{u}")[1].strip() or "0"))
    if not behind:
        return {"ok": True, "error": "", "how": "nothing to bring in"}
    clash = conflicts()
    if clash:
        with STATE["lock"]:
            STATE["paused"] = True
            STATE["conflict"] = {"files": clash, "upstream": git("rev-parse", "--short", "@{u}")[1].strip(), "at": time.time()}
        return {"ok": False, "error": "The upstream changed the same lines as this library: syncing is paused until you choose, file by file.", "conflict": STATE["conflict"]}
    why = in_the_way("pull again")
    if why:
        with STATE["lock"]:
            STATE["error"] = why
        return {"ok": False, "error": why}
    mine = unpushed()
    if mine and all(auto for _sha, auto in mine):
        how = "rebase"  # (a rebase wants no changes about: the others are put aside and back, cleanly, as none is in a file it changes)
        known, out = git("rebase", "--autostash", "@{u}", timeout=300)
    else:
        how = "merge"  # (no --autostash: a merge leaves changes in other files where they are)
        known, out = git("merge", "--no-edit", "-m", f"Merge the upstream into this library (sync){chr(10)}{chr(10)}{AUTO}", "@{u}", timeout=300)
    error = "" if known else abort(how) or plain_error(out)
    with STATE["lock"]:
        if known:
            STATE["pulled"] = time.time()
        STATE["error"] = error
    if known:
        deck._LIBRARY["at"] = deck._CHANGES["at"] = deck._INDEX["at"] = 0.0
        for hook in STATE["after_pull"]:
            try:
                hook()
            except Exception:  # noqa: BLE001 (a hook never stops a pull)
                pass
    return {"ok": known, "error": error, "how": how}


def resolve(choices):
    """The paused pull, done with the user's choice per file: {"<file>": "mine" | "theirs"}. One
    merge commit that says what was kept; syncing goes on."""
    wake()
    with STATE["lock"]:
        conflict = STATE["conflict"]
    if not conflict:
        return {"ok": False, "error": "Nothing is waiting to be resolved."}
    files = conflict["files"]
    missing = [f for f in files if choices.get(f) not in ("mine", "theirs")]
    if missing:
        return {"ok": False, "error": "Choose mine or theirs for: " + ", ".join(missing)}
    history.close_all("before resolving")
    why = in_the_way("choose again")
    if why:
        return {"ok": False, "error": why}
    # Every step's answer is looked at: a step that failed (another git at work in the library a moment)
    # must not end in a commit of the file with git's conflict marks in it, nor in "nothing to commit".
    # No --autostash: changes not yet a version are in other files (in_the_way), and stay where they are.
    known, out = git("merge", "--no-commit", "--no-ff", "@{u}", timeout=300)
    if not git("rev-parse", "-q", "--verify", "MERGE_HEAD")[0]:  # (a merge that conflicts fails too, but has begun)
        return {"ok": False, "error": plain_error(out)}
    for file in files:
        # The side chosen has the file: it is taken; it has none (that side deleted it): it goes.
        if git("cat-file", "-e", f"{'HEAD' if choices[file] == 'mine' else 'MERGE_HEAD'}:{file}")[0]:
            known, out = git("checkout", "--ours" if choices[file] == "mine" else "--theirs", "--", file)
            if known:
                known, out = git("add", "--", file)
        else:
            known, out = git("rm", "-q", "--ignore-unmatch", "--", file)
        if not known:
            return {"ok": False, "error": abort("merge") or plain_error(out)}
    said = ", ".join(f"{f}: {'mine' if choices[f] == 'mine' else 'theirs'}" for f in files)
    known, out = git("commit", "--no-edit", "-m", f"Merge the upstream into this library, choosing per file\n\n{said}\n\n{AUTO}")
    if not known:
        return {"ok": False, "error": abort("merge") or plain_error(out)}
    with STATE["lock"]:
        STATE["paused"] = False
        STATE["conflict"] = None
        STATE["pulled"] = time.time()
    deck._LIBRARY["at"] = deck._CHANGES["at"] = deck._INDEX["at"] = 0.0
    for hook in STATE["after_pull"]:
        try:
            hook()
        except Exception:  # noqa: BLE001
            pass
    return {"ok": True, "error": "", "status": status()}


def go_on():
    """Syncing again after a pause, the conflict left to the next pull."""
    with STATE["lock"]:
        STATE["paused"] = False
        STATE["conflict"] = None
        STATE["resting"] = None
    return {"ok": True}


# ---------------------------------------------------------------- the commit list
def log(what="all", value="", n=200):
    """The library's commits, newest first: {"id", "short", "time", "subject", "auto", "pushed",
    "items": [{"kind", "id", "path", "file", "title"}]}. what: all, manual, slide (value: a slide's key or id),
    presentation (value: its name)."""
    paths = []
    if what == "slide" and value:
        key = deck.key_of(value)
        paths = ["--", os.path.relpath(os.path.dirname(deck.slide_path(key)), top())]
    elif what == "presentation" and value:
        paths = ["--", os.path.relpath(deck.presentation_path(value), top())]
    known, out = git("log", f"-{int(n)}", "--name-only", "--format=%x1e%H%x1f%h%x1f%at%x1f%s%x1f%(trailers:key=Slide-Deck,valueonly,separator=%x2C)%x1f%b%x1d", *paths)
    if not known:
        return []
    remote, _branch = upstream()
    waiting = {sha for sha, _auto in unpushed()} if remote else set()
    by_folder = {deck.folder_of(s): s for s in deck.all_slides()}
    named = {}

    def title_of(kind, key):
        """What the panel shows for a slide or a presentation: its title, never its id (cohesion audit 8)."""
        if (kind, key) not in named:
            try:
                named[(kind, key)] = deck.slide_title(deck.read_slide(key), deck.users_of(key)) if kind == "slide" else (deck.load(key).get("title") or "")
            except Exception:  # noqa: BLE001  (a file gone since: the id stands in)
                named[(kind, key)] = ""
        return named[(kind, key)]
    out_list = []
    for block in out.split("\x1e")[1:]:
        head, _, names = block.partition("\x1d")
        sha, short, at, subject, trailer, text = (head.split("\x1f", 5) + [""] * 6)[:6]
        # The readable part is the body's first line (the tool's own: the title; one's own: what one wrote, often nothing).
        title = next((line.strip() for line in text.splitlines() if line.strip() and not line.startswith("Slide-Deck")), "")
        auto = "auto" in trailer
        if what == "manual" and auto:
            continue
        items = []
        for name in [line.strip() for line in names.splitlines() if line.strip()]:
            parts = name.split("/")
            if parts[0] == "slides" and len(parts) >= 4:
                folder = "/".join(parts[1:3])
                slide = by_folder.get(folder)
                items.append({"kind": "slide", "id": deck.id_of(slide) if slide else folder, "path": slide or "", "file": name,
                              "title": title_of("slide", slide) if slide else ""})
            elif parts[0] == "presentations" and name.endswith(".json"):
                talk = parts[1] if len(parts) >= 3 else parts[-1][:-5]
                items.append({"kind": "presentation", "id": deck.presentation_id(talk), "path": talk, "file": name,
                              "title": title_of("presentation", talk)})
        seen, unique = set(), []
        for item in items:
            if (item["kind"], item["id"]) not in seen:
                seen.add((item["kind"], item["id"]))
                unique.append(item)
        out_list.append({"id": sha, "short": short, "time": int(at or 0), "subject": subject, "title": title if auto else "", "auto": auto,
                         "pushed": bool(remote) and sha not in waiting, "items": unique})
    return out_list


def restore(commit, kind, ident):
    """A slide or a presentation as it was in `commit`, written back as a new commit (never a
    rewrite). kind: "slide" (ident: its key or id) or "presentation" (ident: its name)."""
    if not re.fullmatch(r"[0-9a-f]{4,40}", commit or ""):
        return {"ok": False, "error": "Which version? (a commit id)"}
    if kind == "slide":
        key = deck.key_of(ident)
        path = deck.slide_path(key)
    elif kind == "presentation":
        path = deck.presentation_path(ident)
    else:
        return {"ok": False, "error": "Only a slide or a presentation can be restored here."}
    relative = os.path.relpath(path, top()).replace(os.sep, "/")
    known, text = git("show", f"{commit}:{relative}")
    if not known:
        return {"ok": False, "error": f"That version has no {relative} (it was made before the file was there, or under another name)."}
    places.write_atomic(path, text, sync=True)
    short = git("rev-parse", "--short", commit)[1].strip()
    items = [history.slide_item(key)] if kind == "slide" else [history.pres_item(ident)]
    why = history.commit_now([path], items, "restore", f"to {short}")
    return {"ok": not why, "error": why, "history": why}


# ---------------------------------------------------------------- syncing by itself
def here_now():
    """What a refused or failed pull could depend on here, found without the network: the last version
    and the changes not yet one."""
    return git("rev-parse", "HEAD")[1].strip(), git("status", "--porcelain")[1]


def wake():
    """The watcher tries again at its next turn (a setting changed, or the user pressed a button)."""
    with STATE["lock"]:
        STATE["resting"] = None


def rest(now, error, said=True):
    """The watcher rests from `now` after a fetch, pull or push that failed, the error shown (`said`). → the error"""
    with STATE["lock"]:
        if said:
            STATE["error"] = error
        STATE["resting"] = {"at": now, "here": here_now(), "error": error}
    return error


def tick(now=None):
    """One turn of the watcher: fetch every `interval` minutes, pull what came, and push a minute
    after the last commit. Nothing while paused, without an upstream, with auto-sync off, or while
    git is busy. After a fetch, pull or push that was refused or failed it rests (nothing by itself)
    until a new version or change here, a setting, a button, or `interval` minutes, the error still said."""
    now = now or time.time()
    config = settings()
    remote, _branch = upstream()
    with STATE["lock"]:
        paused, resting = STATE["paused"], STATE["resting"]
    if not config["auto"] or not remote or paused or deck.git_busy(deck.HOME):
        return ""
    if resting and now - resting["at"] < config["interval"] * 60 and resting["here"] == here_now():
        return STATE["error"]
    where = top()
    fetched = os.path.join(where, ".git", "FETCH_HEAD")
    last_fetch = os.path.getmtime(fetched) if os.path.isfile(fetched) else 0
    ahead_known, counts = git("rev-list", "--left-right", "--count", "HEAD...@{u}")
    ahead, behind = (int(n) for n in counts.split()[:2]) if ahead_known and counts.split() else (0, 0)
    last_commit = int(git("log", "-1", "--format=%ct")[1].strip() or "0")
    if now - last_fetch > config["interval"] * 60 or (ahead and now - last_commit > PUSH_DELAY):
        done = fetch()
        if not done["ok"]:  # (no network: a failed fetch leaves FETCH_HEAD's time, so every turn would try again)
            return rest(now, done["error"])
        with STATE["lock"]:  # (reached again: what the rest said, when it was that, is over)
            if resting and STATE["error"] == resting["error"]:
                STATE["error"] = ""
            STATE["resting"] = None
        ahead_known, counts = git("rev-list", "--left-right", "--count", "HEAD...@{u}")
        ahead, behind = (int(n) for n in counts.split()[:2]) if ahead_known and counts.split() else (0, 0)
        if behind:
            done = pull()
            if not done["ok"]:
                return rest(now, done["error"], said=not done.get("conflict"))  # (a conflict pauses instead, and the panel says it its own way)
    if ahead and now - last_commit > PUSH_DELAY:
        done = push()
        return "" if done["ok"] else rest(now, done["error"])
    return ""


def start(period=5.0):
    def loop():
        while True:
            time.sleep(period)
            try:
                tick()
            except Exception as e:  # noqa: BLE001 (the watcher never dies; the panel shows the error)
                with STATE["lock"]:
                    STATE["error"] = str(e)
    if STATE["thread"] is None:
        STATE["thread"] = threading.Thread(target=loop, daemon=True, name="sync")
        STATE["thread"].start()
