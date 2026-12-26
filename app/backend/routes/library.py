"""The library: its presentations and slides for the library page, search, who shows a slide, several libraries
(app/backend/libraries.py), the first run's library, the examples, and the system's save dialog and file manager."""
import hashlib
import json
import os
import subprocess
import sys

import browsers
import deck
import history as versions
import libraries
import opened
import places
from pictures import RENDER, download_browser, first_run
from routes import NOT_THERE


CHOOSER = r"""
import json, sys
try:
    import tkinter
    from tkinter import filedialog
    root = tkinter.Tk()
    root.withdraw()
    root.attributes("-topmost", True)
    folder, name, title = sys.argv[1:4]
    chosen = filedialog.asksaveasfilename(parent=root, title=title or "Export as", initialdir=folder or None, initialfile=name,
                                          defaultextension=name[name.rfind("."):] if "." in name else "",
                                          filetypes=[("PDF", "*.pdf")] if name.endswith(".pdf") else [("Web page", "*.html")])
    print(json.dumps({"path": chosen or "", "cancelled": not chosen}))
except Exception as e:
    print(json.dumps({"unavailable": str(e) or e.__class__.__name__}))
"""


def choose_file(folder, name, title):
    """The system's save dialog (tkinter, in a process of its own); {"path"}, {"cancelled": true} or {"unavailable": why}."""
    if os.environ.get("SLIDE_DECK_CHOOSE"):  # (the checks answer for the dialog: a path, or "unavailable")
        given = os.environ["SLIDE_DECK_CHOOSE"]
        return {"unavailable": "no dialog here (check)"} if given == "unavailable" else {"path": given, "cancelled": False}
    folder = os.path.expanduser(folder) if folder and os.path.isdir(os.path.expanduser(folder)) else os.path.expanduser("~")
    try:
        done = subprocess.run([sys.executable, "-c", CHOOSER, folder, name or "presentation.html", title or ""], capture_output=True, text=True, timeout=600)
        return json.loads(done.stdout.strip().splitlines()[-1]) if done.stdout.strip() else {"unavailable": done.stderr.strip()[-200:] or "no dialog"}
    except (OSError, subprocess.TimeoutExpired, ValueError) as e:
        return {"unavailable": str(e)}


def reveal(path):
    """Opens the folder that holds `path` in the system's file manager (the file chosen, where it can)."""
    path = os.path.abspath(os.path.expanduser(path or ""))
    if not os.path.exists(path):
        return {"error": "that file is not there any more"}
    try:
        if sys.platform == "darwin":
            subprocess.Popen(["open", "-R", path])
        elif sys.platform.startswith("win"):
            subprocess.Popen(["explorer", "/select,", path])
        else:
            subprocess.Popen(["xdg-open", os.path.dirname(path)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return {"ok": True}
    except OSError as e:
        return {"error": f"no file manager could be opened: {e}"}


def presentations(_asked):
    """The library page's list: one line per talk, no slides. A talk's slides are asked for when it is opened.
    "opened": when it was last opened on this computer (seconds), for Last opened; none for one never opened here."""
    times = opened.all_times()
    listed = [{**t, **({"opened": times[t["name"]]} if t["name"] in times else {})} for t in deck.library()[0]]
    return {"presentations": listed, "pictures": RENDER["possible"], "notices": deck.notices(),
            # Which library is open: its folder, and whether it is one of its own or the demo that comes with the tool.
            "library": {"path": deck.HOME.replace(os.path.expanduser("~"), "~", 1), "own": deck.is_library(),
                        "examples": deck.is_examples(), "readonly": deck.examples_readonly(),
                        # (a format this tool does not know: the page says so in its one line; "" otherwise)
                        "format": deck.format_unknown(),
                        # (why, for the badge: "older" or "unsaid", which ./slide migrate brings up, or "newer")
                        "formatAge": deck.format_age()[0],
                        # (whether a deletion can be brought back: the library is in git)
                        "versioned": deck.git(deck.HOME, "rev-parse", "--git-dir")[0], **first_run()}}


def deck_stamp(asked):
    """What the open presentation is on disk, in short: its file and every slide it shows (time and
    size). The editor asks every few seconds; when it changed (Claude, a git pull, a terminal),
    it reads the presentation again and shows what differs (editor/outline.js, sync)."""
    name = asked.get("deck", "")
    parts = [deck.file_stamp(name)]
    for slide in deck.slide_files(name):
        try:
            status = os.stat(os.path.join(deck.slides_dir(), slide))
            parts.append(f"{slide}:{status.st_mtime_ns}:{status.st_size}")
        except OSError:
            parts.append(f"{slide}:gone")
    return {"stamp": hashlib.sha1("|".join(parts).encode()).hexdigest()[:16]}


def library_slides(asked):
    """Every slide of the library, by topic, with the talks that use it."""
    if asked.get("index") == "1":
        # The editor's Reuse slides searches this in the browser, on every keystroke: compact,
        # the words cut short, and when each slide file last changed (for "recent").
        top, dates = deck.change_dates()
        where = lambda s: os.path.relpath(os.path.join(deck.slides_dir(), s), top).replace(os.sep, "/") if top else s  # noqa: E731
        return {"slides": [{"slide": s["slide"], "id": s["id"], "folder": s["folder"], "topic": s["topic"], "title": s["title"], "text": s["text"][:600], "notes": (s["notes"] or "")[:400],
                            "uses": [{"talk": u["talk"], "title": u["title"], "shown": u["shown"]} for u in s["uses"]],
                            "changed": dates.get(where(s["slide"]), ""), "pic": deck.own_picture(s["slide"])} for s in deck.library()[1]]}
    # "pic": the slide's own picture's version (deck.own_picture), so the page's address for it is kept by the browser.
    # ("name": its own, data-name, "" for none; "placeholder": what shows without one, the card's Rename… field's grey words.)
    return {"slides": [{**{k: s[k] for k in ("slide", "id", "folder", "topic", "title", "name", "placeholder", "manuscript", "uses")}, "pic": deck.own_picture(s["slide"])} for s in deck.library()[1]],
            "notices": deck.notices()}


def refs(asked):
    deck.slide_path(asked.get("slide", ""))
    return {"uses": deck.users_of(asked.get("slide", ""))}


def uses_of(asked):
    """The editor's "Used in N" panel (editor/uses.js): every place that shows a slide, and its likely copies."""
    import uses  # noqa: PLC0415 (app/backend/uses.py)
    deck.slide_path(asked.get("slide", ""))
    return {"places": uses.places(asked.get("slide", "")), "copies": uses.copies(asked.get("slide", ""))}


def search(asked):
    found, total = deck.search(asked.get("q", ""), min(int(asked.get("limit", "60") or 60), 200) if asked.get("limit", "60").isdigit() else 60)
    return {"matches": found, "total": total}


# Several libraries (app/backend/libraries.py): the ones known, the open one, the built-in examples.
def get_libraries(_a):
    return {"libraries": libraries.known()}


# Another library, for the side panel: its presentations, slides, themes and layouts (read from its folder).
def get_libraries_view(a):
    return libraries.summary(a.get("path", ""))


def get_talk(self, asked, m, **_):
    # ?all=1: the hidden slides too (the speaker view's filmstrip shows them ghosted).
    return self.send_answer(lambda: deck.describe(m.group(1), everything=asked.get("all") == "1"), NOT_THERE, 404)


def post_choose_file(self, text, **_):
    # The Export dialog in a browser without showSaveFilePicker (Firefox): the system's own save dialog,
    # opened by this server on this computer (tkinter, in the standard library). None there (no
    # tkinter, no display): the answer says so, and the page asks for a path in a field instead.
    return self.send_json(choose_file(text("folder"), text("name"), text("title")))


def post_reveal(self, text, **_):
    # "Show in folder": the system's file manager at the file.
    return self.send_json(reveal(text("path")))


def post_libraries(self, path, request, text, **_):
    # Several libraries: add one to those known, open one (the server's library from now on),
    # or copy or move a slide, a presentation, a theme or a layout from one to another.
    try:
        if path == "/api/libraries/add":
            return self.send_json({"path": libraries.remember(text("path")), "libraries": libraries.known()})
        if path == "/api/libraries/open":
            root, builtin = libraries.root_of(text("path"))
            if libraries.readonly(root, builtin):
                raise libraries.Refused("the built-in examples are read only in an installed tool: copy them into a library of your own")
            if libraries.is_library(deck.HOME) and not deck.is_examples():
                libraries.remember(deck.HOME)  # the one left stays known, to go back to
            deck.HOME = root
            deck._INDEX["at"] = deck._PRES["at"] = deck._LIBRARY["at"] = 0.0
            if not builtin:
                libraries.remember(root)
            places.set_config({"library": root}, deck.CONFIG)
            RENDER["keys"].clear()
            return self.send_json({"path": root, "libraries": libraries.known()})
        target = text("to") or deck.HOME
        target = libraries.BUILTIN if deck.is_examples(target) else target
        if path == "/api/libraries/clashes":
            # What a copy or move would meet there with the same id: the page then offers Replace or Keep both.
            return self.send_json(libraries.clashes(text("kind"), text("name"), text("from"), target))
        if path == "/api/libraries/transfer":
            done = libraries.transfer(text("kind"), text("name"), text("from"), target,
                                      move=request.get("move") is True, replace=request.get("replace") is True)
            deck._INDEX["at"] = deck._PRES["at"] = deck._LIBRARY["at"] = 0.0
            return self.send_json(done)
    except libraries.Refused as e:
        return self.send_json({"error": str(e)}, 400)
    return self.send_json({"error": "no such action"}, 404)


def post_library_init(self, request, text, **_):
    # The first run's welcome: make the library one asked for (a git repository when git is
    # there), with the examples unless told not to, and open it from now on (the config file).
    if not first_run():
        return self.send_json({"error": "a library is set already"}, 400)
    wanted = text("path").strip() or deck.DEFAULT_LIBRARY
    said = deck.library_init(wanted, tutorial=request.get("examples", True) is not False)
    deck._INDEX["at"] = deck._PRES["at"] = deck._LIBRARY["at"] = 0.0
    # The welcome's "Download a private browser for slide pictures", where it was offered: in the background.
    if request.get("chromium") is True and not RENDER["possible"]:
        download_browser(self.base)
    elif request.get("chromium") is False:
        browsers.remember(False)
    return self.send_json({"said": said, "path": deck.HOME, "open": deck.EXAMPLES[0] if os.path.isdir(os.path.join(deck.presentations_dir(), deck.EXAMPLES[0])) else ""})


def post_tutorial(self, **_):
    # The library page's "Start with the examples": the tool's pitch and tutorial copied into this library, as one commit;
    # the page then opens the first one copied (the pitch).
    written = deck.add_tutorial()
    if not written:
        return self.send_json({"error": "the examples are part of this library already"}, 400)
    first = next((name for name in deck.EXAMPLES if any(os.sep + os.path.join("presentations", name) + os.sep in w for w in written)), deck.EXAMPLES[0])
    return self.send_json({"name": first, "history": versions.commit_now(written, [("lib", "examples", "the examples added")], "new")})
