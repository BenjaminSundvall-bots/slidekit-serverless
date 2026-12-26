#!/usr/bin/env python3
"""The library's version history as the server keeps it (5d, 2026-12-01).

The editor writes every change to disk at once (atomically: a temporary file, fsync, rename);
git gets one commit per *entry*, never amended. An entry is a visit to a slide, or a run of
changes to an outline, named by the page. The server owns it: it is committed when it closes,

- when the page says so (leaving the slide, Ctrl+S "Save version", the page closing),
- when the page goes silent (its heartbeat stops for SILENT seconds: a browser killed, a laptop shut),
- after the idle gap or at the cap (the preferences editor.autosave.idle and .cap, in minutes),
- when the server stops, and when it starts (what a crash left: the open entries are journaled
  in .cache/entries.json, so the next start commits what is on disk).

Single actions (a new slide, a move, a theme saved) are entries that open and close at once.

The history mode is the library's (library.json "history": "automatic" or "manual", mirrored
in Preferences → History). Automatic asks nothing: it commits only the files the tool wrote
(`git commit --only`), so nothing else staged or changed is swept in, never amends, squashes,
rebases or pushes, and marks its commits by their subject (subject() below) and the trailer
"Slide-Deck: auto". Manual writes to disk only: "Save version…" (or Ctrl+S) commits the changed
files of slides/, presentations/, themes/ and layouts/ with the user's own message. Switching from
Manual to Automatic commits what manual mode left as one automatic entry; from Automatic to
Manual, the open entries are committed first. Nothing is ever rewritten.
"""
import json
import os
import re
import threading
import time

import deck
import places

TRAILER = "Slide-Deck: auto"
SILENT = float(os.environ.get("SLIDE_DECK_SILENT", "12"))  # seconds without a heartbeat before an entry closes
KINDS = ("slide", "pres", "theme", "layout", "lib")
ACTIONS = ("new", "edit", "delete", "move", "rename", "restore", "reorder")
LOCK = threading.RLock()
ENTRIES = {}  # entry id -> {"paths": [...], "items": [[kind, id, title]], "action", "detail", "began", "last", "beat"}


# ---------------------------------------------------------------- the subject of an automatic commit
def cut(text, n=40):
    text = " ".join(str(text or "").split())
    return text if len(text) <= n else text[:n - 1].rstrip() + "…"


def subject(items, action, detail=""):
    """The one place a commit's subject is made (Benjamin's format, 2026-12-01; a change of format
    is a change here only): short and machine-like, the readable part in the body (message()).
    items: [(kind, id, title)], kind one of KINDS, action one of ACTIONS.

        auto slide/quiet-otter: edit
        auto pres/brave-lynx: reorder
        auto slides: edit ×4
    """
    items = [tuple(i) for i in dict.fromkeys(tuple(i) for i in items)]
    if len(items) == 1:
        kind, ident, _title = items[0]
        return f"auto {kind}/{ident}: {action}"
    kinds = {kind for kind, _ident, _title in items}
    kind = (next(iter(kinds)) + "s") if len(kinds) == 1 else "lib"
    return f"auto {kind}: {action} ×{len(items)}"


def body(items, detail=""):
    """The readable part, for a person and for the History panel (its first line is the title shown):
    one item: its title, then what changed ("text, +img"); several: a line each, "id  title  (what)"."""
    items = [tuple(i) for i in dict.fromkeys(tuple(i) for i in items)]
    if len(items) == 1:
        return cut(items[0][2] or items[0][1], 72) + ("\n" + detail if detail else "")
    return "\n".join(f"{ident}  {cut(title or ident, 60)}" + (f"  ({detail})" if detail and k == 0 else "") for k, (_kind, ident, title) in enumerate(items))


def message(items, action, detail=""):
    """The whole message: the subject, the readable body, the trailer."""
    return subject(items, action) + "\n\n" + body(items, detail) + "\n\n" + TRAILER


def layout_label(name):
    """A layout's label ("Two columns"), from its file; the name when it has none."""
    for where in (os.path.join(deck.HOME, "layouts"), os.path.join(deck.APP, "theme", "layouts")):
        try:
            with open(os.path.join(where, name + ".json"), encoding="utf-8") as f:
                return json.load(f).get("label") or name
        except (OSError, ValueError):
            continue
    return name


def human_title(text):
    """What a person would call the slide (RELAY, 2026-12-01; never generated): its name as every page shows it
    (deck.slide_title: its own, data-name, else its first heading, else its first words), else its layout's
    label ("Picture slide"), which says more in a history than "Untitled"."""
    said = deck.name_in(text or "") or deck.default_title(text or "")
    if said:
        return said
    layout = deck.layout_of(text)
    return (layout_label(layout) + " slide") if layout else "Plain slide"


TAGS = (("img", "img"), ("video", "video"), ("youtube-video", "video"), ("table", "table"), ("svg", "shape"), ("pre", "code"))


def what_changed(before, after):
    """A short word on what changed, read off the two texts (slides are one element per line):
    "text", "+img", "−table", "layout → two-col", "notes", "slide notes". "" when unsure."""
    if before is None or after is None or before == after:
        return ""
    said = []
    was, now = deck.layout_of(before), deck.layout_of(after)
    if was != now:
        said.append(f"layout → {now or 'plain'}")
    for tag, word in TAGS:
        a = len(re.findall(rf"(?i)<{tag}\b", before))
        b = len(re.findall(rf"(?i)<{tag}\b", after))
        if b > a:
            said.append("+" + word)
        elif b < a:
            said.append("−" + word)
    part = lambda t, cls: "".join(re.findall(rf"(?is)<aside\b[^>]*class=\"[^\"]*(?<![\w-]){cls}(?![\w-])[^\"]*\"[^>]*>.*?</aside>", t))  # noqa: E731
    if part(before, "notes") != part(after, "notes"):
        said.append("notes")
    if part(before, "lecture-notes") != part(after, "lecture-notes"):
        said.append("slide notes")
    strip = lambda t: deck.plain(re.sub(r"(?is)<aside\b.*?</aside>", " ", t))  # noqa: E731
    if strip(before) != strip(after) and not said:
        said.append("text")
    elif strip(before) != strip(after):
        said.insert(0, "text")
    return ", ".join(dict.fromkeys(said))


def slide_item(slide, text=None):
    """(kind, id, title) of a slide, from its key."""
    slide = deck.key_of(slide)
    if text is None:
        try:
            with open(deck.slide_path(slide), encoding="utf-8") as f:
                text = f.read()
        except (OSError, deck.DeckError):
            text = ""
    return ("slide", deck.id_of(slide) or deck.folder_of(slide), human_title(text) if text else deck.folder_of(slide))


def committed_text(path):
    """A file's text as the last commit has it; None when it has none."""
    top = deck.top_of(os.path.dirname(path) if os.path.isdir(os.path.dirname(path)) else deck.HOME)
    if not top:
        return None
    relative = os.path.relpath(os.path.realpath(path) if os.path.exists(path) else path, os.path.realpath(top)).replace(os.sep, "/")
    done, out = deck.git(top, "show", "HEAD:" + relative)
    return out if done else None


def reorder_detail(before, after):
    """What an outline change did, in counts: "3 moved, 1 added, 1 removed" ("" when nothing)."""
    added = sum(1 for s in after if s not in before)
    removed = sum(1 for s in before if s not in after)
    kept_before = [s for s in before if s in after]
    kept_after = [s for s in after if s in before]
    # Moved: those not on the longest run kept in the same order.
    best, ends = 0, []
    import bisect  # noqa: PLC0415
    place = {s: k for k, s in enumerate(kept_before)}
    for s in kept_after:
        k = bisect.bisect_left(ends, place[s])
        ends[k:k + 1] = [place[s]]
        best = max(best, len(ends))
    moved = len(kept_after) - best
    said = [f"{n} {word}" for n, word in ((moved, "moved"), (added, "added"), (removed, "removed")) if n]
    return ", ".join(said)


def outline_action(before, after):
    """reorder when only the order or the set of slides changed; edit otherwise (sections, hiding)."""
    return "reorder" if before != after else "edit"


def items_of(paths):
    """The history's items for files written: their slides, presentations, themes and layouts."""
    out = []
    for path in paths:
        relative = os.path.relpath(path, deck.HOME).replace(os.sep, "/")
        parts = relative.split("/")
        if parts[0] == "slides" and len(parts) >= 3:
            key = "/".join(parts[1:3]) + "/" + deck.SLIDE_FILE
            out.append(slide_item(key) if os.path.isfile(os.path.join(deck.slides_dir(), key)) else ("slide", "/".join(parts[1:3]), "/".join(parts[1:3])))
        elif parts[0] == "presentations" and len(parts) >= 3 and relative.endswith(".json"):
            out.append(pres_item(parts[1]))  # (presentations/<name>/presentation.json)
        elif parts[0] in ("themes", "layouts") and len(parts) >= 2:
            name = parts[1].rsplit(".", 1)[0] if parts[0] == "layouts" else parts[1]
            out.append((parts[0][:-1], name, name))
    return [list(i) for i in dict.fromkeys(tuple(i) for i in out)] or [("lib", "library", "files")]


def pres_item(name):
    """(kind, id, title) of a presentation: its id (its name before it has one)."""
    try:
        title = deck.load(name).get("title") or name
    except deck.DeckError:
        title = name
    return ("pres", deck.presentation_id(name), title)


# ---------------------------------------------------------------- the mode
def mode():
    """"automatic" (the default) or "manual", the library's (library.json "history")."""
    return "manual" if str(deck.settings().get("history") or "").lower() == "manual" else "automatic"


def set_mode(wanted):
    """Switches the library's history mode. Automatic → Manual: the open entries are committed
    first. Manual → Automatic: what manual mode left uncommitted is committed as one automatic
    entry. Returns {"mode", "history": "" or why nothing was recorded, "committed": [paths]}."""
    wanted = "manual" if wanted == "manual" else "automatic"
    was = mode()
    out = {"mode": wanted, "history": "", "committed": []}
    if wanted == was:
        return out
    if wanted == "manual":
        close_all("switched to manual history")
    deck.set_setting("history", wanted)
    if wanted == "automatic":
        left = uncommitted()
        if left:
            out["history"] = deck.record(left, f"auto lib: edit\n\nChanges made in manual mode ({len(left)} file{'s' if len(left) != 1 else ''})\n"
                                         + "\n".join(os.path.relpath(p, deck.HOME) for p in left) + "\n\n" + TRAILER)
            out["committed"] = [os.path.relpath(p, deck.HOME).replace(os.sep, "/") for p in left]
    return out


def uncommitted():
    """The library's files the tool keeps that have changes not committed: slides, presentations,
    themes, layouts, media.json (never anything else of the repository)."""
    top = deck.top_of(deck.HOME)
    if not top:
        return []
    places = [p for p in (deck.slides_dir(), deck.presentations_dir(), os.path.join(deck.HOME, "themes"), os.path.join(deck.HOME, "layouts"),
                          os.path.join(deck.HOME, deck.MEDIA)) if os.path.exists(p)]
    if not places:
        return []
    _done, out = deck.git(top, "status", "--porcelain", "-z", "--untracked-files=all", "--", *places)
    paths = [os.path.join(top, name) for name in deck.changed_paths(out)]
    return [p for p in paths if os.path.basename(p) != deck.THUMB_FILE and not git_ignored(top, p)]


def git_ignored(top, path):
    return deck.git(top, "check-ignore", "-q", "--", path)[0]


def save_version(text):
    """Manual mode's "Save version…": every changed file the tool keeps, as one commit with the
    user's message (no trailer: it is theirs). Returns {"history", "committed"}."""
    close_all("a version saved by hand", commit=False)
    left = uncommitted()
    text = (text or "").strip() or "Saved version"
    if not left:
        return {"history": "", "committed": []}
    why = deck.record(left, text, by_hand=True)
    return {"history": why, "committed": [os.path.relpath(p, deck.HOME).replace(os.sep, "/") for p in left]}


# ---------------------------------------------------------------- the open entries
def journal_path(pid=None):
    """This server's journal of open entries. Each running server has its own (./slide thumbnails
    starts a second one on the same library), and a start recovers only the journals of servers
    that are gone."""
    return os.path.join(deck.cache_dir(), f"entries-{pid or os.getpid()}.json")


def alive(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except (PermissionError, OSError):
        return True
    return True


def keep_journal():
    """The open entries on disk, so that a crash or kill -9 loses no entry (written atomically);
    no file while none is open."""
    path = journal_path()
    if not ENTRIES:
        try:
            os.remove(path)
        except OSError:
            pass
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    places.write_atomic(path, json.dumps(ENTRIES), sync=True, newline=None)


def touch(entry, paths, items, action, detail=""):
    """Files just written for an entry: the entry opens if it is new and its heartbeat restarts.
    Nothing is committed now. Returns the entry as the editor's save indicator shows it."""
    now = time.time()
    with LOCK:
        made = ENTRIES.setdefault(entry, {"paths": [], "items": [], "action": action, "detail": detail, "began": now, "last": now, "beat": now})
        made["paths"] = list(dict.fromkeys(made["paths"] + [p for p in paths if p]))
        made["items"] = [list(i) for i in dict.fromkeys(tuple(i) for i in made["items"] + [list(i) for i in items])]
        if action == "restore" or made["action"] not in ("new", "restore"):
            made["action"] = action
        if detail:
            made["detail"] = detail
        made["last"] = made["beat"] = now
        keep_journal()
        return {"began": made["began"], "last": now, "open": True, "mode": mode()}


def beat(entry):
    """The page that edits the entry is still there."""
    with LOCK:
        if entry in ENTRIES:
            ENTRIES[entry]["beat"] = time.time()
            return True
    return False


def close(entry, why="closed", commit=True):
    """Commits the entry (in Automatic mode) and forgets it. "" or why nothing was recorded."""
    with LOCK:
        made = ENTRIES.pop(entry, None)
        keep_journal()
    if not made or not commit or mode() == "manual":
        return ""
    return commit_entry(made)


def commit_entry(made):
    """One entry as one commit. Its subject is worked out now, from the files as they are: the
    titles as they read now, and for one slide edited, what changed since the last commit."""
    paths, items, action, detail = made["paths"], [list(i) for i in made["items"]], made["action"], made.get("detail", "")
    for i in items:
        if i[0] == "slide":
            where = next((p for p in paths if os.path.basename(p) == deck.SLIDE_FILE and deck.id_of(deck.key_of(os.path.relpath(p, deck.slides_dir()).replace(os.sep, "/"))) == i[1]), None)
            if where and os.path.isfile(where):
                with open(where, encoding="utf-8") as f:
                    now = f.read()
                i[2] = human_title(now)
                if action == "edit" and not detail and len(items) == 1:
                    detail = what_changed(committed_text(where), now)
    return deck.record(paths, message(items, action, detail))


def close_all(why="closed", commit=True):
    with LOCK:
        open_ = list(ENTRIES)
    return [close(e, why, commit) for e in open_]


def commit_now(paths, items, action, detail=""):
    """A single action (a new slide, a move, a theme saved): an entry that opens and closes at once.
    In Manual mode nothing is committed. "" or why nothing was recorded."""
    if mode() == "manual":
        return ""
    return deck.record(paths, message(items, action, detail))


def rules():
    """The idle gap and the cap in force, in seconds (0: none)."""
    try:
        import prefs  # noqa: PLC0415 (the preferences, as the server has them)
        effective = prefs.load()["effective"]
    except Exception:  # noqa: BLE001
        effective = {}
    idle = float(effective.get("editor.autosave.idle") or 0) * 60
    cap = float(effective.get("editor.autosave.cap") or 0) * 60 or float(deck.settings().get("merge_minutes") or 0) * 60
    return idle, cap


def sweep(now=None):
    """Closes the entries whose page has gone silent, or that passed the idle gap or the cap."""
    now = now or time.time()
    idle, cap = rules()
    with LOCK:
        due = [e for e, m in ENTRIES.items()
               if now - m["beat"] > SILENT or (idle and now - m["last"] > idle) or (cap and now - m["began"] > cap)]
    return [close(e, "due") for e in due]


def recover():
    """At the server's start: what the last run left open (a crash, a kill) is committed as it is on disk."""
    folder = deck.cache_dir()
    found = []
    for name in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
        m = re.fullmatch(r"entries-(\d+)\.json", name)
        if not m or int(m.group(1)) == os.getpid() or alive(int(m.group(1))):
            continue
        try:
            with open(os.path.join(folder, name), encoding="utf-8") as f:
                left = json.load(f)
        except (OSError, ValueError):
            left = {}
        with LOCK:
            for entry, made in (left.items() if isinstance(left, dict) else []):
                if isinstance(made, dict) and isinstance(made.get("paths"), list):
                    ENTRIES.setdefault(entry, {**made, "beat": 0})
        found.append(os.path.join(folder, name))
    done = close_all("left open by the last run")
    for path in found:
        try:
            os.remove(path)
        except OSError:
            pass
    return done


def start(period=2.0):
    """The server's watcher: recover, then sweep every `period` seconds."""
    recover()

    def loop():
        while True:
            time.sleep(period)
            try:
                sweep()
            except Exception:  # noqa: BLE001 (a failed commit is tried again at the next sweep's turn, never kills the watcher)
                pass
    threading.Thread(target=loop, daemon=True, name="history").start()


def state(entry=None):
    """For the editor's indicator: whether the entry is open, since when, and the mode."""
    with LOCK:
        made = ENTRIES.get(entry) if entry else None
        return {"mode": mode(), "open": bool(made), "began": made and made["began"], "last": made and made["last"],
                "silent": SILENT, "idle": rules()[0], "cap": rules()[1]}
