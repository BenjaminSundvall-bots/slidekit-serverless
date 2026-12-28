#!/usr/bin/env python3
"""Slides and presentations on disk: the one model behind every tool.

A SLIDE is a folder in the library, slides/<id>/ or inside folders (slides/<topic>/<id>/), always: slide.html in it is its
content, its layout (the class of its <section>), its speaker notes and its handout text, and
everything else in the folder is the slide's own (pictures, videos, data, code, sources), named
in slide.html relative to the folder ("gripper.jpg"). A slide knows nothing about any talk.
Its identity is its id, two words on its <section id="quiet-otter"> (app/backend/ids.py), which
names its folder too (format 2.0); its name for people is data-name, else its heading. In this
program a slide is named by its path in slides/, "robots/quiet-otter/slide.html" (the "key"),
found from the id through index().

A PRESENTATION is one JSON file, presentations/<name>.json. It holds everything that belongs
to a talk and nothing of any slide: "title" and "meta" (short_title, author, date, event),
"theme", "size" (SIZES), "footer", "header", "transition", "reveal", "archived", and the "outline": an ordered
list whose items are a slide reference, by id alone

    {"slide": "quiet-otter"}                             (also "hidden": true, "transition": "fade")

(load() turns ids into keys and save() keys into ids; an id the library does not have stays as
it is and is shown as a missing slide)

or a chapter, which has a title and items of its own (chapters may hold chapters):

    {"chapter": "Method", "items": [ … ]}

Every talk that names a slide shows that one folder, so "used in N talks" is a count of
references, and a copy is another folder with an id of its own.

./slide is a thin wrapper around this file: main() hands the line to app/backend/commands/, one file per
command (its export and import are app/convert/'s, cli.py); app/backend/serve.py imports it. `deck.py --help`
lists the commands.
"""
import datetime
import filecmp
import fnmatch
import hashlib
import html
import json
import math
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.parse

import ids
import places

if __name__ == "__main__":
    # Run as a program (./slide, `python deck.py`): the model is imported once, as `deck`, which every other file
    # imports too, and its main() runs; this copy defines nothing more. (Defined here too, it was a second model with
    # classes of its own: a DeckError raised in `deck` was not the one this copy caught.)
    import deck
    sys.exit(deck.main(sys.argv[1:]))

ROOT =os.path.dirname(os.path.dirname(os.path.dirname(os.path.realpath(__file__))))  # (this file is app/backend/deck.py)
# The app's code: the pages' folders (served at /core/, /editor/, /library/, /viewer/ and /theme/: tool_file) and cli/.
APP = os.path.join(ROOT, "app")
PAGES = ("core", "editor", "library", "viewer", "theme")


def tool_file(address):
    """The tool's file a page's address names: /editor/editor.js is app/editor/editor.js; an address outside the
    pages' folders is where it says in the tool's folder."""
    parts = [part for part in address.split("/") if part and part not in (".", "..")]
    return os.path.join(APP if parts[:1] and parts[0] in PAGES else ROOT, *parts)


# The library is the folder that holds slides/ and presentations/: the content, as opposed to
# this tool. Where it is, is a setting, looked for in this order: SLIDE_DECK_HOME (also what
# ./run --library sets, and what the checks use to work on a throw-away copy); "library" in
# the settings file below, which ./slide library init and ./slide library use write; and
# otherwise this folder itself, whose slides/ and presentations/ are the small demo library
# that comes with the tool. A library of one's own lives outside the tool's folder
# (~/slides is proposed), so that deleting the tool never takes the slides with it,
# and is a git repository of its own: its history is the slides' history. Where the settings
# file and the downloads live on each platform: app/backend/places.py.
CONFIG = os.path.join(places.config_dir(), "config.json")
DEFAULT_LIBRARY = places.default_library()


def vendor_dir():
    """Where reveal.js and KaTeX are: the tool's own vendor/ (a clone after ./install, or a
    package that ships them), else the user's data folder (fetched there on first run by an
    installed package, app/backend/fetch-vendor.py). The first that has reveal.js; the tool's own
    when neither has."""
    for place in (os.path.join(ROOT, "vendor"), os.path.join(places.data_dir(), "vendor")):
        if os.path.isfile(os.path.join(place, "reveal.js", "dist", "reveal.js")):
            return place
    return os.path.join(ROOT, "vendor")


def configured():
    """The tool's own settings file: {"library": "<path>"}. {} when there is none."""
    return places.config(CONFIG)


def library_home():
    if os.environ.get("SLIDE_DECK_HOME"):
        return os.path.abspath(os.path.expanduser(os.environ["SLIDE_DECK_HOME"]))
    wanted = configured().get("library")
    if isinstance(wanted, str) and wanted and os.path.isdir(os.path.expanduser(wanted)):
        return os.path.abspath(os.path.expanduser(wanted))
    return ROOT


def is_examples(path=None):
    """Whether a folder (the open library when none is given) is the tool's own: its examples, the demo library."""
    return os.path.realpath(path or HOME) == os.path.realpath(ROOT)


HOME = library_home()
TEMPLATES = os.path.join(ROOT, "templates")
# A library of its own says how it wants to be kept in library.json at its top. Without that
# file (the demo library, a fixture of the checks) the defaults stand and nothing below about
# heavy media applies.
SETTINGS = {
    # Saves of one slide (or changes to one outline) from the editor within this many minutes become one history entry; 0 turns that off.
    "merge_minutes": 10,
    # Files kept out of git: by name, and anything larger than max_mb. They are listed in media.json, which is in git.
    "media": {"max_mb": 10, "patterns": ["*.mp4", "*.mov", "*.m4v", "*.webm", "*.mkv", "*.avi"]},
}
MEDIA = "media.json"
IGNORE_START, IGNORE_END = "# >>> heavy media (written by slide-deck; listed in media.json)", "# <<< heavy media"
# The server gives its process a name here; commits it makes carry it, and only those are merged.
SESSION = None


def _format_file():
    try:
        with open(os.path.join(ROOT, "format", "version.json"), encoding="utf-8") as f:
            found = json.load(f)
        return found if isinstance(found, dict) else {}
    except (OSError, ValueError):
        return {}


def format_version():
    """The format's version (format/version.json, its one place): what this tool reads and writes."""
    return str(_format_file().get("format") or "1.0-draft")


def format_reads():
    """The major versions of the format this tool opens to change (format/version.json "reads")."""
    return [str(major) for major in _format_file().get("reads") or [format_version().split(".")[0]]]


def format_unknown(home=None):
    """Plain words when a library (the open one when none is given) is not in a format this tool changes, else "".
    Such a library is opened and nothing in it is written (format/SPEC.md §1): write_slide and save refuse, and so do
    the server's writes. An older one is not drawn as it was made, since only ./slide migrate knows the old form, and
    the sentence says so. Three cases: a formatVersion whose major version this tool does
    not know (a newer one); one older than the tool's (format 1, at 0.5's switch); and a library.json that does not
    say its format, which only a library older than formatVersion has. A folder without library.json (a library
    made by hand, the checks' own) is read as the tool's own version."""
    kind, given = format_age(home)
    own = format_version()
    migrate = (f"nothing in it is changed, and until it is brought to {own} its slides are not shown as they were made and "
               f"cannot be exported to PowerPoint or Beamer; bring it to {own} with "
               "./slide migrate (in a copy of the tool made with git clone), then open it again")
    if kind == "unsaid":
        return f"this library's library.json does not say which slide-deck format it is in, so it is taken to be older than this tool's ({own}): " + migrate
    if kind == "older":
        return f"this library is in slide-deck format {given}, older than this tool's ({own}): " + migrate
    if kind == "newer":
        return (f"this library is in slide-deck format {given}, which this tool (format {own}) does not know: "
                "it is open to read, present and export, and nothing in it is changed; open it with a newer slide-deck to change it")
    return ""


def format_age(home=None):
    """How a library's format stands to the tool's, with the formatVersion it gives: ("", given) when the tool
    changes it (its own major, or no library.json), "older", "unsaid" (a library.json without formatVersion) or
    "newer" (a major this tool does not know). format_unknown says it in words; the library page's badge in two."""
    path = os.path.join(home or HOME, "library.json")
    given = places.read_json(path, {}, dict_only=True).get("formatVersion")
    if not isinstance(given, str) or not given.strip():
        return ("unsaid" if os.path.isfile(path) else ""), ""
    major, mine = given.split(".")[0], format_version().split(".")[0]
    if major.isdigit() and mine.isdigit() and int(major) < int(mine):
        return "older", given
    return ("" if major in format_reads() else "newer"), given


def readonly_said():
    """Why the open library is not written to, in plain words ("" when it is): an installed tool's examples, or a format it does not know."""
    return READONLY_SAID if examples_readonly() else format_unknown()


def tool_version():
    """The tool's version, from pyproject.toml (its one place), as semantic versioning writes it:
    "0.1.0.dev0" there is "0.1.0-dev" here."""
    try:
        with open(os.path.join(ROOT, "pyproject.toml"), encoding="utf-8") as f:
            found = re.search(r'(?m)^version\s*=\s*"([^"]+)"', f.read())
    except OSError:
        found = None
    raw = found.group(1) if found else "0.0.0"
    return re.sub(r"\.dev\d*$", "-dev", raw)


SERVING = {"commit": ""}  # the commit the server was started at (serve.py main): its Python, while the pages' files are read anew


def tool_build():
    """Which commit the tool runs from, for a report of a problem: "a20cc806" in a git clone, "a20cc806 with changes" when
    files it tracks are changed, "…, its server started at 5d6e3834" when that was another commit, what
    scripts/package.py wrote in BUILD in a package; "" when nothing says."""
    if os.path.exists(os.path.join(ROOT, ".git")):
        known, commit = git(ROOT, "rev-parse", "--short=8", "HEAD")
        if known and commit.strip():
            changed = git(ROOT, "status", "--porcelain", "--untracked-files=no")
            started = SERVING["commit"].split(" ")[0]
            return (commit.strip() + (" with changes" if changed[0] and changed[1].strip() else "")
                    + (f", its server started at {started}" if started and started != commit.strip() else ""))
    try:
        with open(os.path.join(ROOT, "BUILD"), encoding="utf-8") as f:
            return f.read().strip()[:60]
    except OSError:
        return ""


def is_library():
    """Whether the open library is one of its own (it has a library.json), not the demo that comes with the tool."""
    return os.path.isfile(os.path.join(HOME, "library.json"))


def tool_is_clone():
    """The tool is a git clone one may write to (its examples may be changed there: Benjamin edits the
    pitch so); an installed package's folder (site-packages) is never written to."""
    return os.path.isdir(os.path.join(ROOT, ".git")) and os.access(ROOT, os.W_OK)


def examples_readonly():
    """The open library is an installed tool's own folder: its examples, shown and presented but never
    changed (2026-12-01, issue #1: a package with no library set served site-packages as the library).
    What the tool keeps for them (pictures, exports, recent steps) goes to the user's data folder."""
    return is_examples() and not tool_is_clone()


def cache_dir():
    """The open library's .cache/ (never in git); for an installed tool's examples, cache/ in the user's data folder."""
    return os.path.join(places.data_dir(), "cache") if examples_readonly() else os.path.join(HOME, ".cache")


READONLY_SAID = ("the examples that come with the installed tool are read only: make a library of your own first "
                 "(the welcome on the library page, or `slide-deck slide library init`), or copy them into one")


def settings():
    found = places.read_json(os.path.join(HOME, "library.json"), {}, dict_only=True)
    media = found.get("media") if isinstance(found.get("media"), dict) else {}
    out = {**SETTINGS, **found, "media": {**SETTINGS["media"], **media}}
    if os.environ.get("SLIDE_DECK_MERGE_MINUTES", "").strip():
        out["merge_minutes"] = float(os.environ["SLIDE_DECK_MERGE_MINUTES"])
    return out


def set_setting(key, value):
    """One setting of the library's library.json (the history mode, say), written atomically; the
    file is the library's own and its other keys stay as they are."""
    path = os.path.join(HOME, "library.json")
    # (A library without library.json is the tool's format: the file made here says so, or the library would be read-only.)
    found = places.read_json(path, {}, dict_only=True) if os.path.isfile(path) else {"formatVersion": format_version()}
    found[key] = value
    places.write_atomic(path, json.dumps(found, indent=2, ensure_ascii=False) + "\n", sync=True)
    return path


def thumbnails_dir():
    """The library page's pictures of slides: a cache that app/backend/pictures.py fills (see thumb_key
    below). A library of its own keeps it in itself, where git ignores it; the demo library's is the tool's.
    Any other folder opened as the library (a check's copy, a folder without library.json) keeps its own too: in
    the tool's folder each server's tidy() removed the pictures of every other library."""
    if not is_examples():
        return os.path.join(HOME, ".cache", "thumbnails")
    return os.path.join(places.data_dir(), "thumbnails") if examples_readonly() else os.path.join(ROOT, "thumbnails")


def exports_dir():
    """The open library's own exports/ (which git ignores in a library; an export of a presentation goes to that
    presentation's exports/, presentation_exports), whatever folder is open: never the tool's for another folder.
    For an installed tool's examples, the user's data folder."""
    return os.path.join(places.data_dir(), "exports") if examples_readonly() else os.path.join(HOME, "exports")


THUMB_SIZE = [480, 270]  # pixels; shown at 206x116, so it stays sharp on a dense screen
THUMB_VERSION = 2  # raise it when app/backend/thumbnails.py draws the pictures differently

# The browser check runs Playwright through uv. The version is pinned because each Playwright
# release wants one exact browser build; this one matches the Chromium already on this machine.
# After changing it: uv run --with <the new pin> playwright install chromium
PLAYWRIGHT = os.environ.get("SLIDE_DECK_PLAYWRIGHT", "playwright==1.64.1")

NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]*$")
# One folder name of a slide's path: what a file manager may give it too (letters of any
# language, digits, spaces, dots, dashes), but not starting with _ or . (those are skipped).
SEGMENT = r"[^\W_](?:[\w .-]*[\w-])?"
SLIDE_FILE = "slide.html"
# A slide's key, its path in slides/: the folders it is in (none: it stands directly in slides/, as the browser
# version makes every new slide, DECISIONS 2026-12-28), the slide's folder, slide.html.
SLIDE = re.compile(rf"^(?:{SEGMENT}/)+slide\.html$")
# A folder in slides/: a topic, or a slide's folder.
FOLDER = re.compile(rf"^(?:{SEGMENT}/)*{SEGMENT}$")
# The layouts of theme/deck.css. A slide picks one as <section class="…">; plain needs none.
LAYOUTS = ("title", "plain", "section", "two-col", "statement", "blank")  # the built-in ones


def layout_names():
    """Every layout there is: the tool's built-in ones and the library's own (app/backend/looks.py)."""
    import looks  # (it imports this file)
    return looks.names("layout")
# A slide's own files are named relative to its folder in the attributes that load a file
# (src, href, data-src, poster, reveal's data-background…) and in url(…) inside a tag (a style's, a
# shape's picture fill, data-picture="url(photo.jpg)"). Only real
# tags count: "&lt;img src=…&gt;" written as text in a slide is left alone. theme/deck.js reads
# them the same way (sectionsOf), so what is found here is what is shown.
TAG = re.compile(r"<[A-Za-z][\w:-]*(?:\s[^<>]*)?>")
FILE_ATTRIBUTE = re.compile(r"""(\s(?:src|href|data-src|poster|data-background|data-background-image|data-background-video)\s*=\s*)(["'])(.*?)\2""", re.I)
FILE_URL = re.compile(r"""(url\(\s*)(["']?)([^"')]+)\2(\s*\))""", re.I)
NOT_RELATIVE = re.compile(r"^(?:[A-Za-z][A-Za-z0-9+.-]*:|[/#?{\\]|\s*$)")


def relative_file(value):
    """The file a reference names in the slide's folder ("robot.svg", "data/runs.csv"), or None
    for an address, an anchor, an absolute path or one that leaves the folder."""
    value = html.unescape(value or "").split("#", 1)[0].split("?", 1)[0].strip()
    if not value or NOT_RELATIVE.match(value):
        return None
    parts = [part for part in value.split("/") if part not in ("", ".")]
    if not parts or ".." in parts or parts[-1] == SLIDE_FILE:
        return None
    return "/".join(urllib.parse.unquote(part) for part in parts)


def rewrite_files(text, change):
    """The slide's text with every reference to a file of its own given to `change(written,
    file)`, which returns what to write instead (or None to leave it)."""
    def tag(match):
        def attribute(m):
            found = relative_file(m.group(3))
            made = change(m.group(3), found) if found else None
            return m.group(0) if made is None else f"{m.group(1)}{m.group(2)}{made}{m.group(2)}"

        def url(m):
            found = relative_file(m.group(3))
            made = change(m.group(3), found) if found else None
            return m.group(0) if made is None else f"{m.group(1)}{m.group(2)}{made}{m.group(2)}{m.group(4)}"
        return FILE_URL.sub(url, FILE_ATTRIBUTE.sub(attribute, match.group(0)))
    return TAG.sub(tag, text)


def files_of(text):
    """The files of its own folder a slide's text names, sorted."""
    found = set()
    rewrite_files(text, lambda written, file: found.add(file))
    return sorted(found)
# The keys of a presentation file in the order they are written; any other key is kept, after these.
KEYS = ("id", "title", "meta", "theme", "size", "footer", "header", "transition", "reveal", "archived")
# A presentation's slide size ("size" in its file; format/SPEC.md): its name, then the slide's width and height in
# px. The height is always 720, so a text size and a theme mean the same at every size; 16:9 is the default and is
# never written. app/core/core.js's SIZES says the same for the pages (sizes-check compares them).
SIZES = {"16:9": (1280, 720), "4:3": (960, 720), "16:10": (1152, 720), "a4": (1018, 720)}
SIZE_WORDS = {"16:9": "Widescreen (16:9)", "4:3": "Standard (4:3)", "16:10": "16:10", "a4": "A4 paper, landscape"}
# A size of one's own ("1080x1920": its width and height in px, 96 an inch as PowerPoint counts them): each side 96 to
# 5376 px (1 to 56 inches, PowerPoint's least and most), the longer at most 4 times the shorter (32:9 fits). It is
# drawn 720 px high like the others, as wide as its proportions make it (a text size means the same at every size);
# its width and height are what an export to PowerPoint makes the page. core.js CUSTOM and format/validate.py say the
# same (sizes-check compares them).
CUSTOM = {"least": 96, "most": 5376, "ratio": 4}
CUSTOM_NAME = re.compile(r"^([1-9][0-9]{1,3})x([1-9][0-9]{1,3})$")
SIDE = 1280  # the width a box placed in px is written for when its slide's width is not known (16:9's)


def custom_size(name):
    """A size of one's own's width and height in px ("1080x1920" → (1080, 1920)), or None: a preset, or out of bounds."""
    m = CUSTOM_NAME.match(name) if isinstance(name, str) else None
    if not m:
        return None
    w, h = int(m[1]), int(m[2])
    fits = all(CUSTOM["least"] <= v <= CUSTOM["most"] for v in (w, h)) and max(w, h) <= CUSTOM["ratio"] * min(w, h)
    return (w, h) if fits else None


def slide_size(value):
    """A presentation's slide size from its "size" (or a bundle's): (name, width, height) as drawn, 720 high; 16:9 for
    none or one unknown."""
    name = value.get("size") if isinstance(value, dict) else value
    if name in SIZES:
        return (name, *SIZES[name])
    own = custom_size(name)
    return (name, round(720 * own[0] / own[1]), 720) if own else ("16:9", *SIZES["16:9"])


def size_words(name):
    """A size in plain words: the preset's ("Standard (4:3)"), or "1080 × 1920" for a size of one's own."""
    own = custom_size(name)
    return f"{own[0]} × {own[1]}" if own else SIZE_WORDS.get(name, SIZE_WORDS["16:9"])


def nearest_size(width, height):
    """The size of the tool's nearest to a slide of these proportions: (name, width, height, whether it is the same
    within 1 %)."""
    name = min(SIZES, key=lambda k: abs(SIZES[k][0] / SIZES[k][1] - width / height))
    same = abs(SIZES[name][0] / SIZES[name][1] / (width / height) - 1) <= 0.01 or (name == "a4" and abs(width / height - 1.444) <= 0.01)
    return (name, *SIZES[name], same)


def size_for(width, height):
    """The size a slide of this width and height (px, 96 an inch) is written as: a preset of the same proportions
    within 1 % ("4:3"), else one of its own ("1080x1920") within CUSTOM's bounds; None beyond them. An import keeps
    a file's size so; the Slide size dialog says the same of what is typed."""
    name, *_, same = nearest_size(width, height)
    if same:
        return name
    own = f"{round(width)}x{round(height)}"
    return own if custom_size(own) else None
MAX_SLIDE = 1024 * 1024
MAX_ASSET = 100 * 1024 * 1024
# Sounds (<audio>): their types said here once, as not every platform's table knows them (the server, an export).
SOUNDS = {".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".wav": "audio/wav", ".ogg": "audio/ogg", ".oga": "audio/ogg",
          ".opus": "audio/ogg", ".aac": "audio/aac", ".flac": "audio/flac"}
ASSET_KINDS = (".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".svg", ".mp4", ".webm", *SOUNDS)
for _ext, _type in SOUNDS.items():
    mimetypes.add_type(_type, _ext)


class DeckError(Exception):
    """A mistake the person can fix; the message is shown as is."""


class Changed(DeckError):
    """A file was changed on disk after the page opened it (in a text editor, by git, in another
    window): it is not written over without being asked. `theirs` is what the file holds now."""

    def __init__(self, what, theirs=None):
        super().__init__(f"{what} was changed on disk after it was opened here (in a text editor, by git, or in another window)")
        self.theirs = theirs


def git_busy(where):
    """Why nothing may be written and recorded now: a merge, rebase, cherry-pick, revert or bisect
    is going on in the repository at `where`, which is someone's work half done. "" when none is."""
    top = top_of(where)
    if not top:
        return ""
    for marker, what in (("MERGE_HEAD", "a merge"), ("rebase-merge", "a rebase"), ("rebase-apply", "a rebase"), ("CHERRY_PICK_HEAD", "a cherry-pick"),
                         ("REVERT_HEAD", "a revert"), ("BISECT_LOG", "a bisect")):
        found, path = git(top, "rev-parse", "--git-path", marker)
        path = os.path.join(top, path.strip()) if found and not os.path.isabs(path.strip()) else path.strip()
        if found and os.path.exists(path):
            return f"{what} is in progress in {top}; finish it with git (git status says how), then save again. Nothing was written."
    return ""


def file_stamp(name):
    """What a presentation file holds now, in short: the editor sends back the stamp of the file it
    read, and a file that has changed since is not written over without asking."""
    with open(presentation_path(name), "rb") as f:
        return hashlib.sha1(f.read()).hexdigest()[:16]


class Shared(DeckError):
    """A save was asked for a slide that other presentations use too, without saying that all of them are meant."""

    def __init__(self, users):
        super().__init__("this slide is used in other presentations too")
        self.users = users


def slides_dir():
    return os.path.join(HOME, "slides")


def presentations_dir():
    return os.path.join(HOME, "presentations")


# ---------------------------------------------------------------- presentations: reading and writing

# A presentation is a folder since 2026-12-01: presentations/<name>/presentation.json, with its
# brief.md and its own files beside it, and exports/ (git-ignored) for its exported copy. Its id,
# two words as a slide's ("id": "brave-lynx" in the file), is what everything else names it by,
# so the folder can be renamed or moved by hand without breaking anything. The earlier form, one
# file presentations/<name>.json with <name>.brief.md, is not read.
PRES_FILE = "presentation.json"
BRIEF_FILE = "brief.md"
_PRES = {"at": 0.0, "home": None, "ids": {}, "of": {}}


def linked(folder):
    """Whether a library's folder is a link, or reaches outside the folder that holds it: then it is not the
    library's, and nothing writes or deletes through it (a slide in such a folder is never walked either:
    slide_folders, slide_path)."""
    parent = os.path.realpath(os.path.dirname(folder.rstrip(os.sep)))
    return os.path.islink(folder.rstrip(os.sep)) or os.path.dirname(os.path.realpath(folder)) != parent


def presentation_folders(root):
    """The folders of <root>/presentations that hold a presentation.json, sorted, whatever their names; a
    linked folder is not one of them (linked)."""
    there = os.path.join(root, "presentations")
    return sorted(f for f in (os.listdir(there) if os.path.isdir(there) else [])
                  if os.path.isfile(os.path.join(there, f, PRES_FILE)) and not linked(os.path.join(there, f)))


def names():
    return [f for f in presentation_folders(HOME) if NAME.match(f)]


def manifests():
    """(name, its manifest) of every presentation of the library, in order; one that does not load is passed over."""
    for name in names():
        try:
            manifest = load(name)
        except DeckError:
            continue
        yield name, manifest


def presentation_path(name):
    """The presentation's file, by its name (its folder) or its id."""
    name = name_of(name)
    if not NAME.match(name or ""):
        raise DeckError(f"'{name}' is not a presentation name (letters, digits, - and _)")
    folder = os.path.join(presentations_dir(), name)
    if os.path.lexists(folder) and linked(folder):
        raise DeckError(f"presentations/{name} is a link to another folder: the library does not read or write through it")
    return os.path.join(folder, PRES_FILE)


def presentation_dir(name):
    """The presentation's own folder."""
    return os.path.dirname(presentation_path(name))


def brief_path(name):
    return os.path.join(presentation_dir(name), BRIEF_FILE)


def presentation_index():
    """{id: name} and {name: id} of the library's presentations, read again after any write (and
    each second). Two presentations with one id (a copy made by hand, a merge): the newer gets a
    fresh id, written into its file, with a notice; the older keeps it."""
    now = time.time()
    if _PRES["home"] == HOME and now - _PRES["at"] < 1.0:
        return _PRES
    found, of = {}, {}
    there = presentations_dir()
    listed = [(name, os.path.join(there, name, PRES_FILE)) for name in names()]
    for own, path in sorted(listed, key=lambda item: os.path.getmtime(item[1])):
        try:
            with open(path, encoding="utf-8") as f:
                given = json.load(f).get("id")
        except (OSError, ValueError, AttributeError):
            given = None
        if isinstance(given, str) and ids.valid(given) and given not in found:
            found[given], of[own] = own, given
        elif isinstance(given, str) and given in found and found[given] != own and not format_unknown():
            fresh = ids.fresh(set(found) | set(index(repair=False)["ids"]))
            try:
                with open(path, encoding="utf-8") as f:
                    manifest = json.load(f)
                manifest["id"] = fresh
                places.write_atomic(path, dumps(manifest))
                found[fresh], of[own] = own, fresh
                notice(f"The presentations {found[given]} and {own} had the same id, {given}; {own} (the newer) is {fresh} now.")
            except (OSError, ValueError):
                pass
    _PRES.update(at=now, home=HOME, ids=found, of=of)
    return _PRES


def name_of(given):
    """A presentation's name (its folder) from its name or its id; unchanged when neither."""
    given = str(given or "")
    there = presentations_dir()
    if NAME.match(given) and os.path.isfile(os.path.join(there, given, PRES_FILE)):
        return given
    if ids.valid(given):
        return presentation_index()["ids"].get(given, given)
    return given


def presentation_exports(name):
    """presentations/<name>/exports/, where Export keeps its copies; for an installed tool's examples,
    which are never written to, exports/<name>/ in the user's data folder."""
    return os.path.join(places.data_dir(), "exports", name) if examples_readonly() else os.path.join(presentation_dir(name), "exports")


def latest_export(name):
    """The presentation's own copies in its exports/ (one HTML, one PDF at most), newest first:
    [{"file", "path", "time", "notes", "pdf"}]."""
    there = presentation_exports(name)
    found = []
    for file in (os.listdir(there) if there and os.path.isdir(there) else []):
        if file.endswith((".html", ".pdf")) and not file.startswith("."):
            path = os.path.join(there, file)
            found.append({"file": file, "path": path, "time": os.path.getmtime(path), "notes": "(with notes)" in file, "pdf": file.endswith(".pdf")})
    return sorted(found, key=lambda e: -e["time"])


def presentation_id(name):
    """The presentation's id (its name when it has none yet: before the migration)."""
    return presentation_index()["of"].get(name_of(name)) or name_of(name)


def load(name):
    """The presentation file as it is written, with its outline brought to one form."""
    path = presentation_path(name)
    if not os.path.isfile(path):
        raise DeckError(f"no presentation '{name}' (there is: {', '.join(names()) or 'none yet'})")
    try:
        with open(path, encoding="utf-8") as f:
            manifest = json.load(f)
    except json.JSONDecodeError as e:
        raise DeckError(f"presentations/{name}.json does not parse: {e}")
    if not isinstance(manifest, dict):
        raise DeckError(f"presentations/{name}.json must be an object")
    manifest["outline"] = tidy_outline(manifest.get("outline"), name, file=True)
    return manifest


def reference_of(given):
    """What an outline item may name a slide by, in the form kept in memory: a slide's key when
    the library has it ("robots/gripper/slide.html"), else the id as written (a missing slide).
    The file names slides by id; a key and a slide's folder are read too (an outline typed by
    hand) and written back as ids by save()."""
    given = given.strip()
    if ids.valid(given):
        found = index()["ids"].get(given)
        if found is None and time.monotonic() - _INDEX["at"] > 0.01:
            # An id the index has not seen may be a slide made a moment ago (by hand, by another
            # program): the library is looked at afresh once before the slide is called missing.
            _INDEX["at"] = 0.0
            found = index()["ids"].get(given)
        return found or given
    if SLIDE.match(given):
        return given
    if FOLDER.match(given) and os.path.isfile(os.path.join(slides_dir(), given, SLIDE_FILE)):
        return given + "/" + SLIDE_FILE
    return None


def is_missing(reference):
    """Whether an outline's reference names no slide the library has (an unknown id, a path that is gone)."""
    return not (SLIDE.match(reference) and os.path.isfile(os.path.join(slides_dir(), reference)))


def tidy_outline(outline, name="the presentation", file=False):
    """An outline in its one form: slide references as {"slide": key or unknown id, …} (see
    reference_of) and sections as {"chapter": title, "items": [ … ]} in memory. The file says
    {"section": title, …} (PowerPoint's and Google Slides' word, 2026-12-01), and only that: with
    `file` (the outline as load() reads it) a "chapter" is refused. An outline sent in memory (the
    editor's, a copy's) may say either. A bare string is read as a slide reference. Whatever else
    an item holds is kept. DeckError for what is neither."""
    if outline is None:
        return []
    if not isinstance(outline, list):
        raise DeckError(f"the outline of {name} must be a list")
    keys = ("section",) if file else ("section", "chapter")
    out = []
    for item in outline:
        if isinstance(item, str):
            item = {"slide": item}
        if isinstance(item, dict) and isinstance(item.get("slide"), str):
            reference = reference_of(item["slide"])
            if reference is None:
                raise DeckError(f"'{item['slide']}' is not a slide's id (two words, as quiet-otter)")
            out.append({"slide": reference, **{k: v for k, v in item.items() if k != "slide" and not (k == "hidden" and v is not True)}})
        elif isinstance(item, dict) and any(k in item for k in keys):
            title = " ".join(str(item.get("section", item.get("chapter")) or "").split())
            if not title:
                raise DeckError(f"a section of {name} has no title")
            out.append({"chapter": title, **{k: v for k, v in item.items() if k not in ("section", "chapter", "items")}, "items": tidy_outline(item.get("items"), name, file)})
        elif file and isinstance(item, dict) and "chapter" in item:
            raise DeckError(f"the outline of {name} has a section written {{\"chapter\": …}}, the name before 2026-12-01, which is not read: write {{\"section\": …}}")
        else:
            raise DeckError(f"the outline of {name} holds something that is neither a slide nor a section: {json.dumps(item)[:80]}")
    return out


def dumps(manifest):
    """A presentation file's text, written to be read and changed by hand: two spaces of
    indentation, the known keys in a fixed order, and in the outline one slide per line."""
    def value(v):
        return json.dumps(v, indent=2, ensure_ascii=False).replace("\n", "\n  ")

    def items(listed, depth):
        lines, pad = [], "  " * depth
        for i, item in enumerate(listed):
            comma = "," if i < len(listed) - 1 else ""
            if "section" in item or "chapter" in item:
                head = json.dumps({k: v for k, v in item.items() if k != "items"}, ensure_ascii=False)[:-1]
                inner = items(item.get("items") or [], depth + 1)
                lines += [f'{pad}{head}, "items": [' + ("]}" + comma if not inner else "")] + (inner + [f"{pad}]}}{comma}"] if inner else [])
            else:
                lines.append(pad + json.dumps(item, ensure_ascii=False) + comma)
        return lines

    keys = [k for k in KEYS if k in manifest] + [k for k in manifest if k not in KEYS and k != "outline"]
    lines = [f"  {json.dumps(k)}: {value(manifest[k])}," for k in keys]
    outline = items(manifest.get("outline") or [], 2)
    lines += ['  "outline": [' + ("]" if not outline else "")] + (outline + ["  ]"] if outline else [])
    return "{\n" + "\n".join(lines) + "\n}\n"


def by_id(outline):
    """The outline as the file has it: every slide named by its id (a missing one as it was
    written), every section as {"section": title, …}. A slide written a moment ago without an id
    (the index has not seen it yet) gets one first: the library is read again, which gives it one."""
    known = index()["of"]
    if any(SLIDE.match(e["slide"]) and e["slide"] not in known and os.path.isfile(os.path.join(slides_dir(), e["slide"])) for e in walk(outline)):
        _INDEX["at"] = 0.0
        known = index()["of"]
    out = []
    for item in outline:
        if "chapter" in item:
            out.append({"section": item["chapter"], **{k: v for k, v in item.items() if k not in ("chapter", "items")}, "items": by_id(item.get("items") or [])})
        else:
            out.append({**item, "slide": known.get(item["slide"], item["slide"])})
    return out


def save(name, manifest):
    """Writes the presentation file, naming every slide by its id. Returns its path, for the
    commit that records it."""
    refused = format_unknown()  # (a library of a format this tool does not know is not written to: SPEC §1)
    if refused:
        raise DeckError(refused)
    manifest = {**manifest, "outline": by_id(tidy_outline(manifest.get("outline"), name))}
    path = presentation_path(name)
    # Every presentation the tool writes has an id (the format requires one): one written before
    # without it gets a fresh one now, never another's.
    if not (isinstance(manifest.get("id"), str) and ids.valid(manifest["id"])):
        others = {k: v for k, v in presentation_index()["ids"].items() if v != name}
        made = presentation_index()["of"].get(name)
        manifest = {"id": made if made and made not in others else ids.fresh(set(others) | set(index(repair=False)["ids"])), **{k: v for k, v in manifest.items() if k != "id"}}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    places.write_atomic(path, dumps(manifest), sync=True)
    _PRES["at"] = 0.0
    return path


def walk(outline, chapters=(), keys=()):
    """Every slide reference of an outline, in order. A slide may be named more than once: each
    reference is an occurrence of it, with its own place and its own "hidden" and "transition",
    while the slide's content, notes and history are the one file's. An occurrence is told
    from another by its place in this order. {"slide", "item" (the reference itself),
    "chapters" (the titles of the chapters it is in, outermost first), "keys" (those chapters'
    places, as "2" or "2.0": the place among the items of each level)}."""
    for i, item in enumerate(outline):
        if "chapter" in item or "section" in item:  # (a raw outline, as the file has it, says "section")
            yield from walk(item.get("items") or [], (*chapters, item.get("chapter", item.get("section"))), (*keys, ".".join((keys[-1], str(i))) if keys else str(i)))
        else:
            yield {"slide": item["slide"], "item": item, "chapters": list(chapters), "keys": list(keys)}


def entries(name, manifest=None, everything=True):
    """The slides a presentation shows, in order (see walk); without `everything`, not the hidden ones."""
    manifest = manifest or load(name)
    return [e for e in walk(manifest["outline"]) if everything or not e["item"].get("hidden")]


def slide_files(name, everything=True):
    return [e["slide"] for e in entries(name, everything=everything)]


# ---------------------------------------------------------------- slides: the library

def key_of(slide):
    """A slide's key from any way of naming it: its key, its folder ("robots/gripper") or its id.
    Unchanged when it names no slide."""
    if not isinstance(slide, str):
        return slide
    slide = slide.strip().removeprefix("slides/")
    if SLIDE.match(slide):
        return slide
    found = reference_of(slide) if slide else None
    return found if found and SLIDE.match(found) else slide


def slide_path(slide, must_exist=True):
    """The file of a slide of the library (its slide.html); anything that is not a slide in slides/ is refused."""
    slide = key_of(slide)
    if not isinstance(slide, str) or not SLIDE.match(slide):
        raise DeckError(f"'{slide}' is not a slide (its id, or its folder in slides/)")
    base = os.path.realpath(slides_dir())
    path = os.path.realpath(os.path.join(base, slide))
    if not path.startswith(base + os.sep) or (must_exist and not os.path.isfile(path)):
        raise DeckError(f"there is no slide '{slide}' in slides/")
    return path


def folder_of(slide):
    """A slide's folder in slides/: 'robots/gripper' for 'robots/gripper/slide.html'. Its own files are in it."""
    return key_of(slide).removesuffix("/" + SLIDE_FILE)


def topic_of(slide):
    """The topic a slide is in: 'robots' for 'robots/gripper/slide.html' (the folder its folder is in); '' for a
    slide that stands directly in slides/ ('quiet-otter/slide.html'), which is in no folder."""
    return folder_of(slide).rpartition("/")[0]


def slide_dir(slide):
    """The absolute folder of a slide, where its own files are."""
    return os.path.dirname(slide_path(slide, must_exist=False))


def all_slides():
    """Every slide of the library, by key, in order: every folder that holds a slide.html. A
    slide's folder is its own, so nothing below it is looked at; folders starting with _ or . are skipped."""
    return sorted(key for key, _folder in slide_folders(slides_dir()) if SLIDE.match(key))


def slide_folders(base, topics=None):
    """(key, folder) of every slide under `base` (a library's slides/), in the order of a walk:
    every folder that holds a slide.html, directly in slides/ or inside folders (a topic, a person's own folder),
    nothing below it looked at; folders starting with _ or . skipped. `topics`: only these topics."""
    for where, dirs, files in os.walk(base):
        relative = os.path.relpath(where, base).replace(os.sep, "/")
        if relative != "." and SLIDE_FILE in files:
            yield relative + "/" + SLIDE_FILE, where
            dirs[:] = []
            continue
        dirs[:] = sorted(d for d in dirs if not d.startswith(("_", ".")) and (topics is None or relative != "." or d in topics))


# A slide's own picture, in its folder and in git, so that a fresh clone has pictures and a slide
# no talk shows has one too (app/backend/pictures.py draws it a moment after a save; ./slide thumbnails
# draws the missing ones). PNG, since that is what the headless browser writes without a converter.
THUMB_FILE = "thumbnail.png"


def thumbnail_path(slide):
    if examples_readonly():  # (an installed tool's examples: their pictures in the user's data folder, by folder)
        return os.path.join(places.data_dir(), "slide-pictures", *folder_of(slide).split("/"), THUMB_FILE)
    return os.path.join(slide_dir(slide), THUMB_FILE)


def thumbnail_theme(slide, talk=None):
    """The theme a slide's own picture is drawn in: that of the talk it was last shown or edited
    in (`talk`, when the editor saved it there), else of the talk naming it whose slides changed
    last, else the built-in generic theme, neutral, for a slide no talk shows."""
    slide = key_of(slide)
    users = [use["talk"] for use in users_of(slide)]
    if talk and talk not in users:
        talk = None
    if not talk and users:
        talk = max(dict.fromkeys(users), key=lambda name: (latest_change(name), name))
    return picture_theme(talk) if talk else "generic"


def picture_theme(talk):
    """The theme a talk's slides are drawn in for their own pictures (thumbnail_theme)."""
    try:
        name = str((_talk_theme(load(talk).get("theme")) or {}).get("name") or "")
        if re.fullmatch(r"[a-z0-9-]+", name) and name != "neutral":
            return name
    except DeckError:
        pass
    return "generic"


def own_picture(slide, fresh=False):
    """A slide's own picture as a version stamp (its file's time in ms), or None when there is none.
    A page shows the one there is, even a moment old (it is drawn again in the background after a
    change, and the next listing names the new one); with `fresh`, one older than the slide's file
    counts as none (what the background drawer looks for)."""
    try:
        picture = os.path.getmtime(thumbnail_path(slide))
        return None if fresh and picture < os.path.getmtime(slide_path(slide)) else int(picture * 1000)
    except (OSError, DeckError):
        return None


def missing_text(reference):
    """What stands in a talk for a slide it names and the library does not have."""
    return ('<section class="missing-slide">\n  <h2>Missing slide</h2>\n'
            f"  <p>This presentation names the slide <code>{html.escape(str(reference))}</code>, which is not in the library.</p>\n"
            "  <p>Open the presentation in the editor to link it to a slide of the library again.</p>\n</section>\n")


def read_slide(slide):
    """A slide's text; for a reference to a slide that is not there, a slide that says so."""
    try:
        with open(slide_path(slide), encoding="utf-8") as f:
            return f.read()
    except DeckError:
        return missing_text(slide)


def slug_of(slide):
    """A slide's name: the name of its folder ('gripper'); for a missing slide, how the talk names it."""
    if not SLIDE.match(str(slide)):
        return os.path.splitext(str(slide).rpartition("/")[2])[0] or "slide"
    return folder_of(slide).rpartition("/")[2] or "slide"


# ---------------------------------------------------------------- slide ids: the index

# <section … id="…"> at the top of a slide file: the slide's id (comments may stand above it).
SECTION = re.compile(r"(?is)^(\s*(?:<!--.*?-->\s*)*)<section\b([^>]*)>")
ID_ATTRIBUTE = re.compile(r"""(?i)(\sid\s*=\s*)(["'])([^"']*)\2""")
_INDEX = {"at": 0.0, "stamp": None, "ids": {}, "of": {}, "texts": {}}
NOTICES = []  # what the index repaired, newest last: {"at": seconds since 1970, "text": "…"}; the pages show them


def id_in(text):
    """The id a slide file gives itself, or None."""
    top = SECTION.match(text or "")
    found = ID_ATTRIBUTE.search(top.group(2)) if top else None
    return found.group(3).strip() if found else None


def with_id(text, slide_id):
    """The slide file's text with its id set: on its <section>, or, for a file that is only the
    inside of a slide, on a <section> made around it. The lines inside are not indented anew: a
    file that only gains its first and last line stays similar enough for git to see a moved file
    as moved, so its history follows (`git log --follow`); the editor indents it on its next save."""
    top = SECTION.match(text)
    if top:
        attributes = top.group(2)
        if ID_ATTRIBUTE.search(attributes):
            attributes = ID_ATTRIBUTE.sub(lambda m: f"{m.group(1)}{m.group(2)}{slide_id}{m.group(2)}", attributes, count=1)
        else:
            attributes = f' id="{slide_id}"' + attributes
        return f"{top.group(1)}<section{attributes}>" + text[top.end():]
    lead = re.match(r"(?s)^(\s*(?:<!--.*?-->\s*)*)", text).group(1)
    body = text[len(lead):].rstrip("\n")
    return f'{lead.rstrip()}{chr(10) if lead.strip() else ""}<section id="{slide_id}">\n' + body + "\n</section>\n"


def notice(text):
    NOTICES.append({"at": time.time(), "text": text})
    del NOTICES[:-20]


def notices(since=0.0):
    return [n for n in NOTICES if n["at"] > since]


def created(slide):
    """When a slide came to be, for telling which of two slides with one id is the newer: the
    commit that added its file (through moves), the file's time without git, and now for a file
    git does not know yet (a copy made by hand is the newer one). As (time, place in the history, place in the
    history of this very path): two commits within one second tie on their time, and the one made first has fewer
    commits behind it; a copy committed as it was made is followed back (--follow) to its original's first commit,
    and only when its own path came is it the newer. (The paths' order would choose otherwise, which from 2.0 is a
    random id's.)"""
    path = os.path.join(slides_dir(), slide)
    where = os.path.dirname(path)
    known, out = git(where, "log", "--follow", "--diff-filter=A", "--format=%at %H", "--", SLIDE_FILE)
    if known and out.strip():
        def behind(commit):  # (the commits up to it: fewer is older)
            counted, n = git(where, "rev-list", "--count", commit)
            return int(n.strip()) if counted and n.strip().isdigit() else math.inf
        at, commit = out.strip().splitlines()[-1].split()
        _own, came = git(where, "log", "--no-renames", "--diff-filter=A", "--format=%H", "--", SLIDE_FILE)
        return (float(at), behind(commit), behind(came.strip().splitlines()[-1]) if came.strip() else math.inf)
    if known or git(where, "rev-parse", "--git-dir")[0]:
        return (time.time(), math.inf, math.inf)
    try:
        return (os.path.getmtime(path), math.inf, math.inf)
    except OSError:
        return (time.time(), math.inf, math.inf)


def index(repair=True):
    """{"ids": {id: key}, "of": {key: id}} for every slide of the library, from scanning
    slides/ (read again when a slide file's size or time changes, looked at no more than twice a
    second). A slide without an id gets one written into its file. Two slides with one id (a
    folder copied by hand, a merge) are repaired: the older keeps it, so talks keep pointing at
    the original, and the newer gets a fresh id, written into its file; each repair is a notice
    (notices()) and, for a file git knows, one commit. Nothing is written while git is busy with
    a merge or the like (git_busy): the duplicate is then said, and repaired afterwards."""
    if time.monotonic() - _INDEX["at"] < 0.5 and _INDEX["stamp"] is not None and _INDEX.get("home") == HOME:
        return _INDEX
    found = all_slides()
    marks = [stamp(os.path.join(slides_dir(), slide)) for slide in found]
    if marks != _INDEX["stamp"] or _INDEX.get("home") != HOME:
        _INDEX["home"] = HOME
        texts = {}
        for slide in found:
            try:
                with open(os.path.join(slides_dir(), slide), encoding="utf-8") as f:
                    texts[slide] = f.read()
            except (OSError, UnicodeDecodeError):
                texts[slide] = ""
        owners = {}
        for slide in found:
            owners.setdefault(id_in(texts[slide]) or "", []).append(slide)
        wrong = {k: v for k, v in owners.items() if (not k or not ids.valid(k) or len(v) > 1)}
        repair = repair and not (wrong and format_unknown())  # (nothing is written into a library of a format this tool does not know)
        busy = git_busy(slides_dir()) if wrong and repair and os.path.isdir(slides_dir()) else ""
        changed = []
        if wrong and repair and not busy:
            taken = {k for k in owners if k and ids.valid(k)}
            moved_files = []
            for written, slides in sorted(wrong.items()):
                keep = None
                if written and ids.valid(written):
                    # (The one in the folder of its id keeps it, format SPEC §1: a folder copied by hand has another name.)
                    ordered = sorted(slides, key=lambda s: (slug_of(s) != written, created(s), s))
                    keep, slides = ordered[0], ordered[1:]
                for slide in slides:
                    made = ids.fresh(taken)
                    taken.add(made)
                    texts[slide] = with_id(texts[slide], made)
                    write_slide(slide, texts[slide])
                    was = folder_of(slide)
                    # Its folder goes to its new id too (format SPEC §1: a slide's folder is its id), with its files, in the same commit.
                    if slug_of(slide) != made:  # (also one that stands directly in slides/, in no folder)
                        known_to_git = git(slides_dir(), "ls-files", "--error-unmatch", "--", os.path.join(slides_dir(), slide))[0]
                        try:
                            files = move_folder(was, f"{topic_of(slide)}/{made}".lstrip("/"))
                        except DeckError:
                            files = []
                        if files:
                            now = f"{topic_of(slide)}/{made}/{SLIDE_FILE}".lstrip("/")
                            found[found.index(slide)] = now
                            texts[now] = texts.pop(slide)
                            moved_files += files if known_to_git else []  # (a folder git does not have stays out of the history, as before)
                            slide = now
                    changed.append(slide)
                    where = f"slides/{was}" + (f" (now slides/{folder_of(slide)})" if folder_of(slide) != was else "")
                    if keep:
                        notice(f"Two slides had the id {written}: slides/{folder_of(keep)} keeps it (the older one, which presentations name), "
                               f"and {where}, the newer one, now has the id {made}.")
                    elif written:
                        notice(f"{where} had the id \"{written}\", which is not a slide id; it now has the id {made}.")
                    else:
                        notice(f"{where} had no id; it now has the id {made}.")
            tracked = [os.path.join(slides_dir(), s) for s in changed if git(slides_dir(), "ls-files", "--error-unmatch", "--", os.path.join(slides_dir(), s))[0]]
            if tracked or moved_files:
                record(tracked + moved_files, "slide: ids repaired (" + ", ".join(folder_of(s) for s in changed) + ")")
            marks = [stamp(os.path.join(slides_dir(), slide)) for slide in found]
        elif busy and any(len(v) > 1 for v in wrong.values()):
            for written, slides in wrong.items():
                if written and len(slides) > 1 and not any(n["text"].startswith(f"Two slides have the id {written}") for n in NOTICES[-5:]):
                    notice(f"Two slides have the id {written} ({', '.join('slides/' + folder_of(s) for s in slides)}); "
                           "it is repaired when git has finished what it is doing.")
        known, of = {}, {}
        for slide in found:
            slide_id = id_in(texts[slide])
            if slide_id and ids.valid(slide_id):
                known.setdefault(slide_id, slide)  # (while a duplicate waits: the first by path)
                of[slide] = slide_id
        _INDEX.update(stamp=marks, ids=known, of=of, texts=texts)
    _INDEX["at"] = time.monotonic()
    return _INDEX


def id_of(slide):
    """A slide's id ('' when it has none yet)."""
    return index()["of"].get(key_of(slide), "")


def plain(text):
    """The visible text of a slide, on one line."""
    text = re.sub(r"(?is)<(script|style|aside)\b.*?</\1>", " ", text)
    text = re.sub(r"(?s)<!--.*?-->", " ", text)
    return " ".join(html.unescape(re.sub(r"(?s)<[^>]+>", " ", text)).split())


# A slide's handout text: what is said on the slide, written out, in <aside class="lecture-notes">.
# It is never shown on the slide; the handout, the reader's view and the speaker view show it.
# Speaker notes (<aside class="notes">) are the speaker's own and go into no file for readers.
# Classes are matched as whole tokens: "notes" must not be found inside "lecture-notes".
MANUSCRIPT = re.compile(r"""(?is)<aside\b[^>]*\bclass\s*=\s*["'][^"']*(?<![\w-])lecture-notes(?![\w-])[^"']*["'][^>]*>(.*?)</aside>""")
SPEAKER_NOTES = re.compile(r"""(?is)[ \t]*<aside\b[^>]*\bclass\s*=\s*["'][^"']*(?<![\w-])notes(?![\w-])[^"']*["'][^>]*>.*?</aside>[ \t]*\n?""")
# <section data-export="presenter-only">: a slide left out of what is exported for readers.
PRESENTER_ONLY = re.compile(r"""(?is)^\s*(?:<!--.*?-->\s*)*<section\b[^>]*\bdata-export\s*=\s*["']presenter-only["']""")


def plain_words(fragment):
    return " ".join(html.unescape(re.sub(r"(?s)<[^>]+>", " ", fragment)).split())


def manuscript_of(text):
    """The slide's handout text as HTML, "" when it has none (or an empty one)."""
    found = MANUSCRIPT.search(text)
    return found.group(1).strip() if found and plain_words(found.group(1)) else ""


def humanise(name):
    words = re.sub(r"[-_]+", " ", name).strip()
    return words[:1].upper() + words[1:]


def _bare(text, asides=False):
    """A slide's text without comments and placeholders ("Click to add title" is no title); with `asides`, without its notes too."""
    text = re.sub(r"(?s)<!--.*?-->", " ", text or "")
    text = re.sub(r"(?is)<aside\b.*?</aside>", " ", text) if asides else text
    return re.sub(r"(?is)<(\w+)\b[^>]*\bdata-placeholder\b[^>]*>.*?</\1>", " ", text)


def first_heading(text, levels="1-4"):
    """The first heading of `text` among h<levels> in plain words, "" without one (or when it is empty)."""
    m = re.search(rf"(?is)<h([{levels}])\b[^>]*>(.*?)</h\1>", text)
    return plain(m.group(2)) if m else ""


def layout_of(text):
    """The layout a slide's <section> names among its classes (a built-in one or the library's), "" for none."""
    top = SECTION.match(text or "")
    classes = re.search(r"""\bclass\s*=\s*["']([^"']*)""", top.group(0)) if top else None
    known = set(layout_names()) if classes else set()
    return next((c for c in classes.group(1).split() if c in known), "") if classes else ""


UNTITLED = "Untitled"  # a slide with neither a name nor words (core.js slideTitle says the same)


def slide_title(text, uses=()):
    """The slide's name, shown wherever it is listed (format SPEC §3, A slide's name): its own, data-name on its
    <section>; without one, what stands for it (stand_in). Never its id."""
    return name_in(text) or stand_in(text, uses)


def stand_in(text, uses=()):
    """default_title, and for a slide without words of its own that shows its presentation's (data-meta: a title slide),
    the title of the first presentation that uses it (`uses`: references()'s for the slide); else "Untitled"."""
    said = default_title(text)
    if not said and uses and re.search(r"(?i)<\w[^>]*\sdata-meta\s*=", _bare(text)):
        said = plain(str(uses[0].get("title") or ""))
    return said or UNTITLED


def default_title(text):
    """What stands for a slide without a name of its own, and the name field's grey placeholder: its first heading;
    without one (a statement, a picture), the first text in its layout's areas from the first area on, shortened;
    without that, its first text placed by hand; "" for a slide with no words."""
    text = _bare(text)
    heading = first_heading(text)
    if heading:
        return heading
    body = re.sub(r"(?is)<aside\b.*?</aside>|<(script|style|pre)\b.*?</\1>", " ", text)
    area = re.search(r"(?i)<div\b[^>]*\sdata-area\s*=", body)  # (what is placed by hand may stand before the areas in the file)
    for part in (body[area.start():] if area else "", body):
        first = next((plain(t) for t in re.findall(r"(?is)<(?:p|li|blockquote|figcaption|td)\b[^>]*>(.*?)</(?:p|li|blockquote|figcaption|td)>", part) if plain(t)), "")
        if first:
            return first if len(first) <= 60 else first[:57].rsplit(" ", 1)[0] + "…"
    return ""


# data-name="…" on a slide's <section>: its name (format SPEC §3, A slide's name).
NAME_ATTRIBUTE = re.compile(r"""(?i)(\sdata-name\s*=\s*)(["'])([^"']*)\2""")
MAX_NAME = 200


def name_in(text):
    """A slide's own name, data-name on its <section> in plain words; "" without one."""
    top = SECTION.match(text or "")
    found = NAME_ATTRIBUTE.search(top.group(2)) if top else None
    return " ".join(html.unescape(found.group(3)).split()) if found else ""


def with_name(text, name):
    """The slide's text with `name` as its name (data-name beside its id), or without one for "". Only the
    <section>'s start tag changes."""
    top = SECTION.match(text or "")
    if not top:
        raise DeckError("the slide has no <section> to name")
    name = " ".join(str(name or "").split())
    if len(name) > MAX_NAME:
        raise DeckError(f"a slide's name is at most {MAX_NAME} characters")
    attributes = NAME_ATTRIBUTE.sub("", top.group(2))
    if name:
        written = f' data-name="{html.escape(name, quote=True)}"'
        at = ID_ATTRIBUTE.search(attributes)
        attributes = attributes[:at.end()] + written + attributes[at.end():] if at else written + attributes
    return text[:top.start(2)] + attributes + text[top.end(2):]


def set_name(slide, name):
    """Gives a slide its own name (data-name on its <section>), or takes it away for "" so that what stands for
    it shows again (default_title). Nothing moves: its folder is its id. Returns {"slide", "name" (its own, "" for
    none), "title" (the name shown), "placeholder" (what shows without a name), "file" (the file written, "" when
    nothing changed)}."""
    slide = key_of(slide)
    path = slide_path(slide)
    with open(path, encoding="utf-8") as f:
        text = f.read()
    new = with_name(text, name)
    written = write_slide(slide, new) if new != text else text
    _INDEX["at"] = 0.0
    return {"slide": slide, "name": name_in(written), "title": slide_title(written, users_of(slide)), "placeholder": stand_in(written, users_of(slide)),
            "file": path if new != text else ""}


def slide_uses():
    """Every place a presentation shows a slide, presentation by presentation, in order: (slide, {"talk",
    "title", "n" (its number in the editor, hidden ones counted), "shown" (its number when presented, 0
    when hidden there), "section" (the innermost section's title, or ""), "hidden"})."""
    for name, manifest in manifests():
        meta = manifest.get("meta") if isinstance(manifest.get("meta"), dict) else {}
        title, shown = str(meta.get("title") or manifest.get("title") or name), 0
        for n, entry in enumerate(walk(manifest["outline"]), start=1):
            hidden = bool(entry["item"].get("hidden"))
            shown += 0 if hidden else 1
            yield entry["slide"], {"talk": name, "title": title, "n": n, "shown": 0 if hidden else shown,
                                   "section": entry["chapters"][-1] if entry["chapters"] else "", "hidden": hidden}


def references():
    """Where every slide is used: {slide path: [{"talk", "title", "n", "shown"}]} (see slide_uses)."""
    found = {}
    for slide, use in slide_uses():
        found.setdefault(slide, []).append({k: use[k] for k in ("talk", "title", "n", "shown")})
    return found


def users_of(slide, but=None, index=None):
    """The presentations that show a slide, without `but`."""
    return [use for use in (index if index is not None else references()).get(key_of(slide), []) if use["talk"] != but]


# ---------------------------------------------------------------- dates

def today():
    return datetime.date.today().isoformat()


def git(directory, *arguments, timeout=30, env=None, either=False):
    """Run git in a folder. Returns (it worked, what it printed): on failure its error (`either`: or,
    with none, what it printed). `env`: the environment it runs in (None: this one).
    GIT_OPTIONAL_LOCKS=0: a `git status` (the History panel's, a save's) never takes the index's lock
    for itself, so that it cannot make a merge, checkout or commit running beside it fail."""
    try:
        done = subprocess.run(["git", "-C", directory, *arguments], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout,
                              env={**(os.environ if env is None else env), "GIT_OPTIONAL_LOCKS": "0"})
    except (OSError, subprocess.TimeoutExpired) as e:
        return False, str(e)
    return done.returncode == 0, done.stdout if done.returncode == 0 else (done.stderr or done.stdout if either else done.stderr)


def top_of(where):
    """The top folder of the git repository `where` is in, or None."""
    known, out = git(where, "rev-parse", "--show-toplevel")
    return out.strip() if known else None


def changed_paths(status):
    """The paths `git status --porcelain -z` names (from the repository's top), a rename's or copy's
    new name only (the old one, the field after it, is skipped)."""
    fields, found = status.split("\0"), []
    while fields:
        field = fields.pop(0)
        if len(field) > 3:
            found.append(field[3:])
            if field[0] in "RC" and fields:
                fields.pop(0)
    return found


_CHANGES = {"at": 0.0, "key": None, "top": None, "dates": {}}


def change_dates():
    """When each file under slides/ was last changed, from git: (the repository's top folder,
    {path from there: YYYY-MM-DD}). A file with changes not yet committed, or not yet in git
    at all, counts as changed today. Worked out once and kept until HEAD or the set of
    uncommitted files changes (looked at no more than once a second), so that showing a talk
    stays fast. Without git: (None, {}), and the files' own times are used instead."""
    if time.monotonic() - _CHANGES["at"] < 1.0:
        return _CHANGES["top"], _CHANGES["dates"]
    where = slides_dir()
    top = top_of(where) if os.path.isdir(where) else None
    key = None
    if top:
        waiting = git(top, "status", "--porcelain", "-z", "--untracked-files=all", "--", where)[1]
        key = (top, git(top, "rev-parse", "HEAD")[1].strip(), waiting)
    if key != _CHANGES["key"] or key is None:
        dates = {}
        if top:
            # Newest first, following moves: a file's date is the last commit that changed what it
            # holds, under any of its names. A move alone (git's R100) is not a change to the slide,
            # and neither is a Slide-Deck-Migration commit (its trailer: the move of 2026-12-01 that
            # only gave each slide its folder and its id).
            log = git(top, "-c", "core.quotepath=off", "log", "-M", "--format=%x1e%ad%x1f%B%x1f", "--date=short", "--name-status", "--", where)[1]
            alias = {}
            for entry in log.split("\x1e")[1:]:
                date, body, changes = (entry.split("\x1f", 2) + ["", ""])[:3]
                skip = "Slide-Deck-Migration:" in body
                for line in changes.splitlines():
                    parts = line.split("\t")
                    if len(parts) < 2 or not parts[0]:
                        continue
                    status, path = parts[0], parts[-1]
                    now = alias.get(path, path)
                    if not skip and now not in dates and status != "R100" and status[0] != "D":
                        dates[now] = date.strip()
                    if status[0] in "RC" and len(parts) == 3:
                        alias[parts[1]] = now
            dates.update(dict.fromkeys(changed_paths(waiting), today()))
        _CHANGES.update(key=key, top=top, dates=dates)
    _CHANGES["at"] = time.monotonic()
    return _CHANGES["top"], _CHANGES["dates"]


def latest_change(name, manifest=None):
    """The date a presentation's slides were last changed: the latest change to any slide file
    it names. The presentation file itself does not count: changing a talk's meta or order is
    not a change to its slides."""
    top, dates = change_dates()
    found = []
    for slide in [e["slide"] for e in walk((manifest or load(name))["outline"])]:
        if is_missing(slide):
            continue
        path = os.path.join(slides_dir(), slide)
        date = dates.get(os.path.relpath(os.path.realpath(path), top).replace(os.sep, "/")) if top else None
        try:
            found.append(date or datetime.date.fromtimestamp(os.path.getmtime(path)).isoformat())
        except OSError:
            continue
    return max(found) if found else today()


def meta_of(manifest, name):
    """What a presentation says about itself: "meta" in its file (title, short_title, author,
    date, event, and anything else it likes to name), with defaults. Nothing of this is ever
    written in a slide file: the footer, the title slide and any <span data-meta="…"> in a
    slide are filled from here for the talk being shown, so one slide shows each talk's own
    values. "title" and "date" may also stand at the top of the file. A date that is given
    stands (the day the talk is held, say); when it is absent or "auto", the date is the day
    the talk's slides were last changed."""
    given = manifest.get("meta") if isinstance(manifest.get("meta"), dict) else {}
    meta = {str(key): "" if value is None else str(value) for key, value in given.items()}
    meta["title"] = meta.get("title") or str(manifest.get("title") or name)
    meta["short_title"] = meta.get("short_title") or meta["title"]
    date = meta.get("date") or str(manifest.get("date") or "")
    meta["date"] = latest_change(name, manifest) if date in ("", "auto") else date
    for key in ("author", "event"):
        meta.setdefault(key, "")
    return meta


# ---------------------------------------------------------------- what the pages are given

def bundle(name, only=None, everything=False, generated=True):
    """Everything a page needs to show a presentation, in one object: the presentation file's
    settings and the text of every slide it names, in order. `only` (1 = first) keeps a single
    slide, for thumbnails. Hidden slides are left out, unless `everything` is asked for (the
    editor), where they are marked. Each slide: "file" (its path in slides/, its identity),
    "text", "assets" (the topic folder its assets/ are in), "chapter" (the id of its top-level
    chapter, "" outside any), "sub" (the titles of the chapters below that), "hidden",
    "transition", "shared" when other presentations show it too, and "times" when this
    presentation shows it more than once.

    "references" holds what the slides cite (app/backend/references.py), and unless `generated` is
    False (the editor, which changes only real slides) the References slides that end the talk
    follow the real ones, marked "generated"."""
    import references as refs_  # (app/backend/references.py imports this file)
    manifest = load(name)
    meta = meta_of(manifest, name)
    listed = entries(name, manifest, everything)
    texts = {}
    text_of = lambda slide: texts.setdefault(slide, read_slide(slide))  # noqa: E731
    cites = refs_.for_talk(name, [text_of(e["slide"]) for e in listed if not e["item"].get("hidden")], manifest,
                           more=[text_of(e["slide"]) for e in listed if e["item"].get("hidden")])
    extra = refs_.slides(cites) if generated else []
    # `order` names every slide's chapter, also when only one slide is sent: the chapter bar
    # at the top of a slide shows the whole talk.
    order = [("c" + e["keys"][0]) if e["keys"] else "" for e in listed] + [""] * len(extra)
    titles = {("c" + e["keys"][0]): e["chapters"][0] for e in listed if e["keys"]}
    uses = references()
    chosen = listed if only is None else (listed[only - 1:only] if only >= 1 else [])
    extra_chosen = extra if only is None else (extra[only - 1 - len(listed):only - len(listed)] if only > len(listed) else [])
    every = [e["slide"] for e in walk(manifest["outline"])]

    known = index()["of"]

    def slide(e):
        missing = is_missing(e["slide"])
        made = {"file": e["slide"], "id": known.get(e["slide"], e["slide"] if missing else ""), "chapter": ("c" + e["keys"][0]) if e["keys"] else "", "sub": e["chapters"][1:],
                "text": text_of(e["slide"]), "assets": "" if missing else folder_of(e["slide"])}
        if missing:
            made["missing"] = e["slide"]  # the editor offers to link the place to a slide of the library
        if e["item"].get("hidden"):
            made["hidden"] = True
        if isinstance(e["item"].get("transition"), str):
            made["transition"] = e["item"]["transition"]
        if every.count(e["slide"]) > 1:
            made["times"] = every.count(e["slide"])  # this talk shows the slide at several places
        users = users_of(e["slide"], name, uses)
        return {**made, "shared": {"users": users}} if users else made

    reveal = dict(manifest["reveal"]) if isinstance(manifest.get("reveal"), dict) else {}
    if isinstance(manifest.get("transition"), str):
        reveal.setdefault("transition", manifest["transition"])  # the talk's default; a reference may name its own
    size = slide_size(manifest)
    if size[0] != "16:9":  # (16:9 adds nothing: the pages' default, so an existing presentation's bundle is as it was)
        reveal.update(width=size[1], height=size[2])
    return {"name": name, "id": presentation_id(name), "title": meta["title"], "date": meta["date"], "meta": meta,
            **({"size": size[0]} if size[0] != "16:9" else {}),
            # "footer": {"left": …, "center": …, "right": …} replaces single slots of the theme's footer.
            "footer": {k: str(v) for k, v in manifest["footer"].items()} if isinstance(manifest.get("footer"), dict) else {},
            "theme": _talk_theme(manifest.get("theme")),
            "reveal": reveal,
            "chapters": [{"id": c, "title": titles[c]} for c in dict.fromkeys(o for o in order if o)],
            "order": order,
            "subs": [e["chapters"][1:] for e in listed] + [[] for _ in extra],
            "header": manifest.get("header") is not False,  # "header": false hides the chapter bar
            "outline": manifest["outline"] if everything else None,  # the editor changes it; nobody else needs it
            "stamp": file_stamp(name) if everything else None,  # and sends this back, so that a file changed meanwhile is not written over
            "references": cites,
            # The colour picker's own colours for this presentation (editor/text.js).
            "colours": [c for c in manifest.get("colours", []) if isinstance(c, str)] if everything and isinstance(manifest.get("colours"), list) else [],
            "slides": [slide(e) for e in chosen] + extra_chosen}


def _talk_theme(theme):
    """The talk's "theme" as the pages draw it: {} when it names none."""
    return dict(theme) if isinstance(theme, dict) else {}


def lone(slide):
    """One slide of the library as a presentation of its own, for the editor opened on a slide
    and on no talk: the look of a new talk, no outline to change, and every talk that shows the
    slide named as sharing it. The name is empty, which is how the pages tell."""
    slide = key_of(slide)  # (an address's ?slide=: its id, or <topic>/<id>)
    slide_path(slide)
    text = read_slide(slide)
    theme = {}
    try:
        with open(os.path.join(TEMPLATES, "presentation.json"), encoding="utf-8") as f:
            theme = json.load(f).get("theme") or {}
    except (OSError, ValueError):
        pass
    users = users_of(slide)
    title = slide_title(text, users)
    made = {"file": slide, "id": id_of(slide), "chapter": "", "sub": [], "text": text, "assets": folder_of(slide)}
    # Drawn as it will be seen (core 3, 2026-12-02): in the theme of the first presentation that
    # shows it; a slide no presentation shows keeps the look of a new presentation.
    drawn_as, size = "", slide_size(None)
    for use in users:
        try:
            first = load(use["talk"])
            theme, size = first.get("theme") or theme, slide_size(first)  # (and at its size)
            drawn_as = use["talk"]
            break
        except (DeckError, OSError):
            continue
    sized = {"size": size[0], "reveal": {"width": size[1], "height": size[2]}} if size[0] != "16:9" else {"reveal": {}}
    return {"name": "", "lone": slide, "drawn_as": drawn_as, "title": title, "date": today(), "footer": {}, "theme": theme, **sized, "chapters": [], "order": [""],
            "meta": {"title": title, "short_title": title, "author": "", "event": "", "date": today()},
            "subs": [[]], "header": False, "outline": [{"slide": slide}], "slides": [{**made, "shared": {"users": users}} if users else made]}


def for_readers(data, keep_notes=False, keep_presenter=None):
    """Makes a bundle fit to hand to the talk's audience (the handout page and the exported
    files for reading): slides marked <section data-export="presenter-only"> are left out, the
    speaker notes are taken out of every slide, and each slide has its id, which the reader's
    own notes are kept under: it is the same in every talk and in every export, whatever the
    order, and whatever folder the slide is moved to. "aliases" names what notes were kept
    under before (the slide's path, as files exported before 2026-12-01 had it, and its bare
    name, which files exported before the library used), so notes taken in an older file still
    find their slide. Returns how many slides were left out.

    With `keep_notes` (the presenter's own copy, ./slide export --with-notes) the speaker notes and
    the slides marked presenter-only stay: that copy is the presenter's, not the audience's.
    `keep_presenter` says apart whether those slides stay (None: as the notes; a PowerPoint or Beamer
    export keeps them unless --no-presenter, app/convert/deck_in.py)."""
    keep_presenter = keep_notes if keep_presenter is None else keep_presenter
    keep = [i for i, s in enumerate(data["slides"]) if keep_presenter or not PRESENTER_ONLY.match(s["text"])]
    left = len(data["slides"]) - len(keep)
    data["order"] = [data["order"][i] for i in keep]
    data["subs"] = [data["subs"][i] for i in keep]
    data["slides"] = [data["slides"][i] for i in keep]
    data["chapters"] = [c for c in data["chapters"] if c["id"] in data["order"]]
    for s in data["slides"]:
        s["id"] = s.get("id") or s["file"]
    names = [slug_of(s["file"]) for s in data["slides"]]
    aliases = {}
    for s in data["slides"]:
        if not keep_notes:
            s["text"] = re.sub(r"""\sdata-notes\s*=\s*("[^"]*"|'[^']*')""", "", SPEAKER_NOTES.sub("", s["text"]))
        if SLIDE.match(s["file"]):
            aliases.setdefault(s["file"], s["id"])
        if names.count(slug_of(s["file"])) == 1:
            aliases.setdefault(slug_of(s["file"]), s["id"])
    for s in data["slides"]:
        s.pop("shared", None)  # which other talks use a slide is the presenter's business
    data["aliases"] = aliases
    return left


def stamp(path):
    """A file's size and time: changes when the file does, without reading it."""
    try:
        status = os.stat(path)
    except OSError:
        return [path, None]
    return [os.path.relpath(path, ROOT), status.st_size, status.st_mtime_ns]


def look_stamp():
    """Changes when anything that draws every slide changes: the theme files and reveal.js."""
    stamps = [stamp(os.path.join(vendor_dir(), "reveal.js", "dist", "reveal.js"))]
    for base, dirs, files in os.walk(os.path.join(APP, "theme")):
        dirs.sort()
        stamps += [stamp(os.path.join(base, file)) for file in sorted(files)]
    import looks  # (app/backend/looks.py imports this file) the library's own themes and layouts draw slides too
    return stamps + looks.stamp()


def thumb_key(data, n, slide, look):
    """The name of a slide's picture in thumbnails/. It is a hash of everything the picture
    shows: the slide's path and text, its place in the talk (the frame prints the number), the
    talk's title, date and theme, the assets the slide uses, and the theme files. Any change
    gives a new name, so a stale picture is never shown."""
    assets = [stamp(os.path.join(slides_dir(), slide["assets"], relative)) for relative in files_of(slide["text"])] if slide.get("assets") else []
    shown = [THUMB_VERSION, THUMB_SIZE, data["name"], n, slide["file"], slide["text"], slide.get("transition"),
             data["title"], data["date"], data["theme"], data["reveal"], assets, look,
             data["order"], data["subs"], data["header"],  # the chapter bar: every chapter and its number of slides
             data["meta"], data["footer"]]  # the footer, and what a slide shows of the talk's meta
    if data.get("references") and (slide.get("generated") or "data-ref" in slide["text"]):
        shown.append(data["references"])  # what its citations and footnotes say (app/backend/references.py)
    return hashlib.sha256(json.dumps(shown, sort_keys=True).encode("utf-8")).hexdigest()[:20]


def _own_pic(name, s, themes):
    """"pic" of a slide in describe(): its own picture's version stamp where that picture can stand
    for this talk's (every talk showing the slide has this talk's theme, so it is drawn in it), else None and the page asks for the talk's own picture (thumbnails/). The library
    page then loads a file that is always there instead of one drawn when asked for."""
    if s.get("missing") or s.get("generated"):
        return None
    theme = lambda talk: themes.setdefault(talk, picture_theme(talk))  # noqa: E731
    users = {u["talk"] for u in ((s.get("shared") or {}).get("users") or [])}
    if any(theme(talk) != theme(name) for talk in users):
        return None
    return own_picture(key_of(s["file"]))


def describe(name, look=None, everything=False):
    """What the library page and ./slide show about one presentation: the slides it shows, or
    with `everything` also the hidden ones. "at" is a slide's place among all of them (1 =
    first), which is where the editor has it."""
    data = bundle(name, everything=everything)
    look = look_stamp() if look is None else look
    listed = entries(name)
    places = [at for at, e in enumerate(listed, start=1) if everything or not e["item"].get("hidden")]
    places += [len(listed) + k for k in range(1, len(data["slides"]) - len(places) + 1)]  # the References slides that end it (generated)
    titles = {c["id"]: c["title"] for c in data["chapters"]}
    themes = {}
    slides = [{"n": i, "at": places[i - 1], "hidden": bool(s.get("hidden")), "times": s.get("times", 1), "file": s["file"], "id": s.get("id", ""),
               "missing": bool(s.get("missing")), "title": slide_title(s["text"], [data]), **({"generated": s["generated"]} if s.get("generated") else {}),
               "folder": s["chapter"], "chapter": " › ".join([titles[s["chapter"]], *s["sub"]]) if s["chapter"] else "",
               "text": plain(s["text"])[:300], "shared": s.get("shared"), "manuscript": bool(manuscript_of(s["text"])),
               "thumb": thumb_key(data, i, s, look), "pic": _own_pic(name, s, themes)}
              for i, s in enumerate(data["slides"], start=1)]
    return {"name": name, "title": data["title"], "date": data["date"], "slides": slides,
            "chapters": [c["title"] for c in data["chapters"]]}


def describe_all(everything=False):
    """Newest first, so the talk being worked on is at the top; undated ones last."""
    out = []
    look = look_stamp()
    for name in names():
        try:
            out.append(describe(name, look, everything))
        except (DeckError, OSError, UnicodeDecodeError) as e:
            out.append({"name": name, "title": name, "date": "", "slides": [], "error": str(e)})
    return sorted(sorted(out, key=lambda d: d["name"]), key=lambda d: d["date"], reverse=True)


# ---------------------------------------------------------------- the library index: every talk and slide, searchable

_LIBRARY = {"at": 0.0, "stamp": None, "talks": [], "slides": []}


def library():
    """Every presentation and every slide of the library, read once and kept in memory for the
    library page and the search: (talks, slides). It is read again when a slide file or a
    presentation file has changed, which is looked for at most twice a second by the files'
    sizes and times. A talk: name, title, date, changed (the day its slides last changed),
    slides, chapters, archived, meta. A slide: slide (its path), topic, title, text and notes
    as plain words, manuscript (whether it has a handout text), uses (see references)."""
    if time.monotonic() - _LIBRARY["at"] < 0.5:
        return _LIBRARY["talks"], _LIBRARY["slides"]
    _INDEX["at"] = 0.0  # (looked at afresh whenever the library is: it has its own half second otherwise)
    scanned = index()  # the same scan: every slide file read once, ids repaired first
    found = sorted(scanned["texts"])
    # (A presentation's exports/ counts too: the list shows its latest export.)
    marks = [stamp(presentation_path(name)) for name in names()] + [stamp(presentation_exports(name)) for name in names()] + scanned["stamp"]
    if marks != _LIBRARY["stamp"]:
        talks, slides = [], []
        for name in names():
            try:
                manifest = load(name)
                meta = meta_of(manifest, name)
                listed = list(walk(manifest["outline"]))
            except DeckError as e:
                talks.append({"name": name, "title": name, "date": "", "changed": "", "slides": 0, "chapters": [], "archived": False, "meta": {}, "error": str(e)})
                continue
            talks.append({"name": name, "id": presentation_id(name), "exports": latest_export(name), "title": meta["title"], "date": meta["date"], "changed": latest_change(name, manifest), "slides": len(listed),
                          "chapters": list(dict.fromkeys(e["chapters"][0] for e in listed if e["chapters"])),
                          "archived": manifest.get("archived") is True, "meta": meta})
        uses = references()
        for slide in found:
            text = scanned["texts"][slide]
            aside = " ".join(plain(inner) for inner in re.findall(r"(?is)<aside\b(?![^>]*\bevents\b)[^>]*>(.*?)</aside>", text))  # (not the events list)
            slides.append({"slide": slide, "id": scanned["of"].get(slide, ""), "folder": folder_of(slide), "topic": topic_of(slide),
                           "title": slide_title(text, uses.get(slide)), "name": name_in(text), "placeholder": stand_in(text, uses.get(slide)), "copyOf": copy_of(text), "text": plain(text), "notes": aside,
                           "manuscript": bool(manuscript_of(text)), "uses": uses.get(slide, [])})
        _LIBRARY.update(stamp=marks, talks=talks, slides=slides)
    _LIBRARY["at"] = time.monotonic()
    return _LIBRARY["talks"], _LIBRARY["slides"]


def search(query, limit=60):
    """Slides of the library matching every word of `query`, best first. A word may be in the
    slide's text, its speaker notes or handout text, its path, or the title, chapters and meta
    of a talk that uses it. Each match names the talks that use the slide. Returns (matches,
    how many there were in all)."""
    talks, slides = library()
    about = {t["name"]: t for t in talks}
    words = [word for word in query.lower().split() if word]
    if not words:
        return [], 0
    found = []
    for slide in slides:
        used = [about[use["talk"]] for use in slide["uses"] if use["talk"] in about]
        around = " ".join(" ".join([t["title"], t["name"], " ".join(t["chapters"]), " ".join(str(v) for v in t["meta"].values())]) for t in used)
        lowered = [(6, slide["title"].lower()), (2, slide["text"].lower()), (1, slide["notes"].lower()), (2, slide["slide"].lower()), (4, slide["id"]), (1, around.lower())]
        score = 0
        for word in words:
            best = max((weight for weight, text in lowered if word in text), default=0)
            if not best:
                score = 0
                break
            score += best
        if not score:
            continue
        if query.lower().strip() in slide["title"].lower():
            score += 4
        at = slide["text"].lower().find(words[0])
        first = slide["uses"][0] if slide["uses"] else None
        found.append({"score": score, "slide": slide["slide"], "file": slide["slide"], "id": slide["id"], "topic": slide["topic"], "title": slide["title"], "uses": slide["uses"],
                      # Shown as part of the first talk that uses it, where there is one.
                      "talk": first["talk"] if first else "", "talkTitle": first["title"] if first else "", "n": first["n"] if first else 0,
                      "shown": first["shown"] if first else 0,
                      "archived": bool(used) and all(t["archived"] for t in used),
                      "snippet": slide["text"][max(0, at - 40):at + 110] if at >= 0 else slide["text"][:150]})
    ranked = sorted(found, key=lambda e: (-e["score"], e["archived"], e["slide"]))
    return ranked[:limit], len(ranked)


# ---------------------------------------------------------------- YouTube

def youtube_id(source):
    """The video id from a YouTube address (watch?v=, youtu.be/, /embed/) or a bare id."""
    source = (source or "").strip()
    m = re.search(r"(?:[?&]v=|youtu\.be/|/embed/|/shorts/|/live/)([A-Za-z0-9_-]{11})", source)
    if m:
        return m.group(1)
    return source if re.match(r"^[A-Za-z0-9_-]{11}$", source) else None


def seconds(value):
    """'4526', '75:26' or '1:15:26' -> seconds; None when it is neither."""
    value = str(value or "").strip().rstrip("s")
    if not re.match(r"^\d+(:\d{1,2}){0,2}$", value):
        return None
    total = 0
    for part in value.split(":"):
        total = total * 60 + int(part)
    return total


# ---------------------------------------------------------------- history: git

NO_GIT = "the slides are not in a git repository (or git is not installed), so no history is kept"


def is_heavy(path, conf=None):
    """Whether a file of a slide is kept out of git: its name matches the media patterns, or it is larger than max_mb."""
    conf = conf or settings()["media"]
    if any(fnmatch.fnmatch(os.path.basename(path).lower(), str(pattern).lower()) for pattern in conf.get("patterns") or []):
        return True
    limit = float(conf.get("max_mb") or 0) * 1048576
    try:
        return bool(limit) and os.path.getsize(path) > limit
    except OSError:
        return False


def media_listing():
    """media.json as {sha256: {"size", "paths": [paths from the library's top]}}: one entry per
    content, however many slides hold that file."""
    out = {}
    for key, value in places.read_json(os.path.join(HOME, MEDIA), {}, dict_only=True).items():
        if isinstance(value, dict) and isinstance(value.get("paths"), list):
            out[key] = {"size": value.get("size", 0), "paths": sorted(str(p) for p in value["paths"])}
    return out


def _hash_cache():
    """sha256 of the heavy files by path, size and time, kept in .cache/ so that a video is hashed once, not at every save."""
    return places.read_json(os.path.join(cache_dir(), "media-hashes.json"), {}, dict_only=True)


def media_sync(refresh=True):
    """Looks through the slides' folders for heavy files (see SETTINGS["media"]) and keeps
    media.json and the heavy block of .gitignore in step with what is there: a heavy file is not
    in git, and media.json (which is) lists it by its content's sha256, with its size and every
    path that holds it, so that a video that has gone missing or changed is noticed, and a copy
    of it in another slide is known to be the same file (a copy shares the original's blocks where
    the disk can clone, else is a hard link, see place_file, so it is on the disk once). Without `refresh` (what ./slide check does) a
    file that is listed already keeps what was listed, so that a change to it is reported and
    not taken in. Returns the files it wrote. Only for a library of its own, of a format this tool knows."""
    if not is_library() or format_unknown():
        return []
    conf = settings()["media"]
    patterns = [str(pattern).lower() for pattern in conf.get("patterns") or []]
    listed = media_listing()
    was_at = {path: sha for sha, entry in listed.items() for path in entry["paths"]}
    cache, cache_now = _hash_cache(), {}
    found, large = {}, []
    for folder, dirs, files in os.walk(slides_dir()):
        dirs[:] = sorted(d for d in dirs if not d.startswith("."))
        for name in sorted(files):
            path = os.path.join(folder, name)
            if name == SLIDE_FILE or name.startswith(".") or not is_heavy(path, conf):
                continue
            relative = os.path.relpath(path, HOME).replace(os.sep, "/")
            size, mtime = os.path.getsize(path), int(os.path.getmtime(path))
            known = cache.get(relative) if isinstance(cache.get(relative), dict) else {}
            if not refresh and relative in was_at:
                sha = was_at[relative]
            elif known.get("size") == size and known.get("mtime") == mtime and known.get("sha256"):
                sha = known["sha256"]
            else:
                sha = sha256_of(path)
            cache_now[relative] = {"size": size, "mtime": mtime, "sha256": sha}
            entry = found.setdefault(sha, {"size": size, "paths": []})
            entry["paths"].append(relative)
            if not any(fnmatch.fnmatch(name.lower(), pattern) for pattern in patterns):
                large.append(relative)
    # A file that is listed but not here stays listed: that it is missing is what ./slide check reports.
    here = {path for entry in found.values() for path in entry["paths"]}
    for sha, entry in listed.items():
        for relative in entry["paths"]:
            if relative not in here and not os.path.exists(os.path.join(HOME, relative)):
                found.setdefault(sha, {"size": entry["size"], "paths": []})["paths"].append(relative)
                if not any(fnmatch.fnmatch(os.path.basename(relative).lower(), pattern) for pattern in patterns):
                    large.append(relative)
    for entry in found.values():
        entry["paths"] = sorted(set(entry["paths"]))
    written = []
    if cache_now != cache:
        os.makedirs(cache_dir(), exist_ok=True)
        places.write_atomic(os.path.join(cache_dir(), "media-hashes.json"), json.dumps(cache_now))
    raw = places.read_json(os.path.join(HOME, MEDIA))
    if found != raw and (found or raw is not None):
        places.write_atomic(os.path.join(HOME, MEDIA), json.dumps(dict(sorted(found.items())), indent=2, ensure_ascii=False) + "\n")
        written.append(os.path.join(HOME, MEDIA))
    ignore = os.path.join(HOME, ".gitignore")
    try:
        with open(ignore, encoding="utf-8") as f:
            text = f.read()
    except OSError:
        text = ""
    head, _, rest = text.partition(IGNORE_START)
    tail = rest.partition(IGNORE_END)[2].lstrip("\n") if rest else ""
    block = "\n".join([IGNORE_START, *patterns, *("/" + relative for relative in sorted(set(large))), IGNORE_END]) + "\n"
    wanted = head.rstrip("\n") + ("\n" if head.strip() else "") + block + tail
    if THUMBS_IGNORED not in wanted:  # (the slides' own pictures left git on 2026-12-01)
        wanted = THUMBS_IGNORE + wanted
    if EXPORTS_IGNORED not in wanted:  # (each presentation's exported copy, in its folder since 2026-12-01)
        wanted = EXPORTS_IGNORE + wanted
    if wanted != text:
        with open(ignore, "w", encoding="utf-8", newline="\n") as f:
            f.write(wanted)
        written.append(ignore)
    return written


EXPORTS_IGNORED = "presentations/*/exports/"
EXPORTS_IGNORE = "# Each presentation's exported copy: made again by Export, never in git.\n" + EXPORTS_IGNORED + "\n"
THUMBS_IGNORED = "slides/**/thumbnail.png"
THUMBS_IGNORE = "# Each slide's own picture: drawn again when missing, never in git.\n" + THUMBS_IGNORED + "\n"


def sha256_of(path):
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1048576), b""):
            digest.update(chunk)
    return digest.hexdigest()


def media_problems(thorough=True):
    """What is wrong with the heavy files media.json lists: missing, or not the file that was
    listed. They are not in git, so nothing else would notice; they need a backup of their own."""
    if not is_library():
        return []
    problems = []
    for sha, entry in sorted(media_listing().items()):
        present = [p for p in entry["paths"] if os.path.isfile(os.path.join(HOME, p))]
        for relative in entry["paths"]:
            path = os.path.join(HOME, relative)
            if not os.path.isfile(path):
                twin = next((p for p in present if os.path.getsize(os.path.join(HOME, p)) == entry["size"]), None)
                problems.append(f"{relative} is missing ({entry['size'] / 1048576:.1f} MB; it is not kept in git: "
                                + (f"{twin} is the same file, copy it from there)" if twin else "bring it back from your backup)"))
            elif os.path.getsize(path) != entry["size"] or (thorough and sha256_of(path) != sha):
                problems.append(f"{relative} is not the file that media.json lists (another size or content); if the change is meant, any save in the editor or ./slide library lists it anew")
    return problems


FICLONE = 0x40049409  # (Linux's ioctl that makes one file share another's blocks; fcntl.FICLONE from Python 3.12)


def clone_file(source, target):
    """A copy-on-write clone of `source` at `target` where the disk can make one (btrfs, XFS, bcachefs on Linux): a file
    of its own that shares the original's blocks until one of them is changed, its times and mode kept. Returns False,
    and leaves no target behind, where it cannot (another disk or system; macOS's clonefile and Windows' block cloning
    are not in the standard library). The caller has made sure the two are not the same file."""
    if not sys.platform.startswith("linux"):
        return False
    try:
        import fcntl
        with open(source, "rb") as s, open(target, "wb") as t:
            fcntl.ioctl(t.fileno(), getattr(fcntl, "FICLONE", FICLONE), s.fileno())
        shutil.copystat(source, target)
        return True
    except OSError:
        try:
            os.remove(target)  # (what was begun: the copy or link that follows makes it anew)
        except OSError:
            pass
        return False


def copy_file(source, target):
    """The one way the tool copies a file (a slide's, a talk's, a theme's): a clone where the disk can make one
    (clone_file), so identical files share their blocks until one of them is changed, and a plain copy anywhere else;
    the file's times and mode kept either way (as shutil.copy2). Never a hard link: an edit to one would change both
    (place_file alone links, and only heavy media). Returns True when it was a clone."""
    if os.path.isdir(target):
        target = os.path.join(target, os.path.basename(source))
    if os.path.exists(target) and os.path.samefile(source, target):  # (before the target is opened for writing)
        raise shutil.SameFileError(f"{source} and {target} are the same file")
    if clone_file(source, target):
        return True
    shutil.copy2(source, target)
    return False


def copy_tree(source, target, **how):
    """shutil.copytree with copy_file for each file (its ignore=, dirs_exist_ok=… as they are)."""
    return shutil.copytree(source, target, copy_function=copy_file, **how)


def place_file(source, target):
    """Copies a file of a slide into another slide's folder. A clone where the disk can make one (clone_file: a file of
    its own sharing the original's blocks until one is changed). Where it cannot, a heavy file (not in git: a video, a
    file over max_mb) is a hard link, so a video shown by two slides takes its room once (DECISIONS 2026-12-01,
    "A folder per slide", (7); kept); any other file, a picture among them, is a plain copy, never a link, and git stores identical files once
    anyway. Returns the target."""
    os.makedirs(os.path.dirname(target), exist_ok=True)
    if os.path.exists(target) and os.path.samefile(source, target):
        raise shutil.SameFileError(f"{source} and {target} are the same file")
    if clone_file(source, target):
        return target
    if is_library() and is_heavy(source):
        try:
            os.link(source, target)
            return target
        except OSError:
            pass
    shutil.copy2(source, target)
    return target


def record(paths, message, by_hand=False):
    """The history of a slide and of a presentation is git's. This makes one commit that holds
    exactly the given files as they are now (a file that is gone is recorded as removed) and
    nothing else that may be waiting in the repository (`git commit --only`: what else is staged
    or changed stays as it is). Returns "" when done or nothing had changed, otherwise the reason
    no commit was made.

    Heavy media (see media_sync) are left out of the commit and listed in media.json instead.

    Since 2026-12-01 every commit is new: nothing is ever amended, squashed or rebased, and
    nothing is pushed. The editor's saves are gathered into entries by app/backend/history.py, which
    calls this once per entry. In a library whose history is "manual" (library.json), nothing is
    committed unless `by_hand` (the user's "Save version…", or a command they ran)."""
    paths = [p for p in dict.fromkeys(paths) if p]
    if not paths:
        return ""
    if not by_hand and str(settings().get("history") or "").lower() == "manual":
        return ""
    where = os.path.dirname(paths[0])
    while not os.path.isdir(where) and os.path.dirname(where) != where:  # the file's folder may be gone with it
        where = os.path.dirname(where)
    top = top_of(where)
    if not top:
        return NO_GIT
    busy = git_busy(top)
    if busy:
        return busy.replace(" Nothing was written.", "")  # (the server refuses to write at all then; this is for the command line)
    if is_library() and os.path.realpath(top) == os.path.realpath(HOME):
        paths += media_sync()
    # What git ignores (the heavy files, the slides' pictures) is not offered to it.
    paths = [p for p in paths if not git(top, "check-ignore", "-q", "--", p)[0]]
    # A file that is gone is recorded as removed when git knew it: in the index, or (after a git mv) only in the last commit.
    in_head = lambda p: git(top, "cat-file", "-e", "HEAD:" + os.path.relpath(os.path.realpath(p) if os.path.exists(p) else os.path.join(os.path.realpath(os.path.dirname(p)), os.path.basename(p)), os.path.realpath(top)).replace(os.sep, "/"))[0]  # noqa: E731
    paths = [p for p in paths if os.path.exists(p) or git(top, "ls-files", "--error-unmatch", "--", p)[0] or in_head(p)]
    if not paths:
        return ""
    done, why = False, ""
    for _attempt in range(6):
        added, why = git(top, "add", "-A", "--", *paths)
        if added and git(top, "diff", "--cached", "--quiet", "--", *paths)[0]:
            return ""
        done, why = git(top, "commit", "--quiet", "--only", "-m", message, "--", *paths) if added else (False, why)
        # Another git command at the same moment (a status in a terminal, say) holds the index for an instant: try again.
        if done or "index.lock" not in why:
            break
        time.sleep(0.25)
    return "" if done else "git did not take the change: " + (why.strip().splitlines() or ["no reason given"])[-1]


def slide_history(slide):
    """The versions of a slide file, newest first, from git log: every commit that changed it,
    through renames and moves (also the move into the library), whoever made the commit."""
    path = slide_path(slide)
    directory, base = os.path.split(path)
    top = top_of(directory)
    if not top:
        return {"git": False, "reason": NO_GIT, "versions": []}
    listed, out = git(directory, "log", "--follow", "--name-only", "--format=%x1e%H%x1f%aI%x1f%s%x1f%b%x1d", "--", base)
    versions = []
    for entry in out.split("\x1e")[1:] if listed else []:
        head, _, names_then = entry.partition("\x1d")
        commit, date, subject, text = (head.split("\x1f", 3) + [""])[:4]
        # The tool's automatic versions say what they did in the subject and the slide's title, and what changed, in the body.
        if subject.startswith("auto ") and text.strip():
            lines = [line for line in text.strip().splitlines() if line.strip() and not line.startswith("Slide-Deck")]
            subject = subject[subject.index(": ") + 2:] if ": " in subject else subject
            subject = " · ".join([subject, *lines[:2]])  # "edit · Why drone swarms? · text, +img"
        versions.append({"id": commit, "date": date, "subject": subject,
                         "path": next((line for line in names_then.splitlines() if line.strip()), "")})  # its name at that time
    return {"git": True, "top": top, "versions": versions,
            "uncommitted": bool(git(directory, "status", "--porcelain", "--", base)[1].strip())}


def slide_version(slide, commit):
    """The text a slide file had in one of its versions."""
    history = slide_history(slide)
    version = next((v for v in history["versions"] if v["id"] == commit), None)
    if version is None:
        raise DeckError(f"{slide} has no version {str(commit)[:12]}")
    found, text = git(history["top"], "show", f"{commit}:{version['path']}")
    if not found:
        raise DeckError(f"git could not read that version: {text.strip()}")
    return text


# ---------------------------------------------------------------- writing slides

def starter_things(layout, title):
    """What a new slide in a layout holds: [(area, its lines)], each area's default element (the layout's "default":
    a heading, text or a picture) and nothing in an area without one. Without a title (None) the words are grey,
    "Click to add title": never presented, typed over (deck.css). `title` goes in the heading's area, else in the
    first area with text, else in the first."""
    import areas as arranging
    # Every thing in its wrapper (format 2.0, SPEC §3): one line for one element.
    def el(kind, inner):
        return f'<div class="el el-{kind}">{inner}</div>'
    if layout == "title":  # It takes the talk's own title, author, date and event ("meta"), so it suits any talk.
        return [("1", [el("text", '<h1 data-meta="title"></h1>')]),
                ("2", [el("text", f'<p data-meta="{one}"></p>') for one in ("author", "date", "event")])]
    slots = (arranging.load_layouts(HOME).get(layout) or {}).get("slots") or []
    grey = {"heading": '<h2 data-placeholder>Click to add title</h2>', "text": '<p data-placeholder>Click to add text</p>', "picture": '<img data-placeholder alt="">'}
    kinds = {s["name"]: s["default"] for s in slots if s.get("default") in grey}
    there = next((n for want in ("heading", "text") for n, kind in kinds.items() if kind == want), slots[0]["name"] if slots else None)
    if title is not None and there:
        said = "p" if kinds.get(there) == "text" else "h2"
        kinds[there] = "said"
        grey["said"] = f"<{said}>{html.escape(title)}</{said}>"
    return [(s["name"], [el("picture" if kinds[s["name"]] == "picture" else "text", grey[kinds[s["name"]]])]) for s in slots if s["name"] in kinds]


def starter(layout, title, slide_id=None):
    """The text of a new slide in one of the LAYOUTS (starter_things), in the form the editor also writes:
    one element per line, two spaces of indentation inside <section>, which carries the slide's
    id (a fresh one unless given). It has no speaker notes: an empty notes area is shown as such
    where notes are written, never filled with a placeholder."""
    slide_id = slide_id or ids.fresh(index()["ids"])
    attributes = f' id="{slide_id}"' + ("" if layout == "plain" else f' class="{layout}"')
    return f"<section{attributes}>\n" + "".join(f"  {line}\n" for _area, lines in starter_things(layout, title) for line in lines) + "</section>\n"


def folder_wanted(wanted):
    """The folder a slide is asked for by: "robots/gripper", also written as its key."""
    wanted = str(wanted or "").strip().strip("/").removeprefix("slides/")
    return wanted.removesuffix("/" + SLIDE_FILE)


def numbered(first, nth, taken):
    """`first`, or else nth(2), nth(3), …: the first of them that `taken` does not refuse (a name with -2, -3, …)."""
    candidate, n = first, 2
    while taken(candidate):
        candidate, n = nth(n), n + 1
    return candidate


def topic_wanted(wanted):
    """The topic a new slide is asked for in: "robots" from "robots", "robots/" or "robots/gripper" (the last word
    of a path is the words a new slide was asked for by, never its folder: format SPEC §1)."""
    wanted = folder_wanted(wanted)
    topic = wanted.rpartition("/")[0] if "/" in wanted else wanted
    # Never inside another slide's folder (a page asked for "<topic>/<slide>/<words>"): the folder above it.
    while topic.count("/") and os.path.isfile(os.path.join(slides_dir(), topic, SLIDE_FILE)):
        topic = topic.rpartition("/")[0]
    return topic


def id_folder(topic, slide_id, top=False):
    """The key of a slide's folder: slides/<topic>/<its id>/slide.html (format SPEC §1: from 2.0 a slide's folder is
    its id and never changes). What every new slide, copy and import is written to. A topic is required: what this
    program makes goes into one (the browser version puts new slides directly in slides/, DECISIONS 2026-12-28).
    `top`: no topic is slides/<its id>/, for the copy of a slide that stands there itself."""
    topic = str(topic or "").strip("/").removeprefix("slides/")
    candidate = f"{topic}/{slide_id}".lstrip("/")
    if not (topic or top) or not FOLDER.match(candidate) or not ids.valid(str(slide_id or "")):
        raise DeckError(f"'{candidate}' is not a slide's folder (<topic>/<its id>)")
    if os.path.exists(os.path.join(slides_dir(), candidate)):
        raise DeckError(f"slides/{candidate} is there already")
    if topic and os.path.isfile(os.path.join(slides_dir(), topic, SLIDE_FILE)):
        raise DeckError(f"slides/{topic} is a slide; a slide's folder holds only that slide's own files")
    return candidate + "/" + SLIDE_FILE


DEFAULTS = ("heading", "text", "picture")  # what a layout may put in an area of a new slide ("default" of a slot)


def areas_numbered(data):
    """A layout's data with each area ("slots") named by its number in the layout's order, "1" the first: a layout's
    file holds no names, a slide says the number (data-area)."""
    slots = [dict(s) for s in data.get("slots") or [] if isinstance(s, dict)]
    for k, s in enumerate(slots, 1):
        s["name"] = str(k)
        if s.get("continues"):
            s["continues"] = str(s["continues"])
    return {**data, "slots": slots}


def areas_unnumbered(data):
    """areas_numbered's inverse: the data as a layout's file holds it."""
    slots = [{**{k: v for k, v in s.items() if k not in ("name", "continues")}, **({"continues": int(s["continues"])} if s.get("continues") else {})}
             for s in data.get("slots") or []]
    return {**data, "slots": slots}


def with_areas(text, given=None):
    """A new slide's text with its layout's areas in it (docs/TEXT-AND-LAYOUT.md §7; app/backend/areas.py), as every
    new slide has them. A slide that already has them, or cannot have them, comes back as it is. `given`: the area of
    each of its things, in order; without it the layout decides."""
    import areas as arranging
    return arranging.rewrite(text, arranging.load_layouts(HOME), given and (lambda _name, _data, _things: (given, None)))[0]


def write_slide(slide, text):
    refused = format_unknown()  # (a library of a format this tool does not know is not written to: SPEC §1)
    if refused:
        raise DeckError(refused)
    path = slide_path(slide, must_exist=False)
    if not isinstance(text, str) or len(text.encode("utf-8")) > MAX_SLIDE:
        raise DeckError("a slide file is text of at most 1 MB")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    text = text if text.endswith("\n") else text + "\n"
    places.write_atomic(path, text, sync=True)
    return text


def new_slide(wanted, title=None, layout=None, youtube=None, start=None, placeholder=False, slide_id=None):
    """Write a new slide into the library: a folder of its own, <topic>/<its id>/, with its slide.html and a fresh
    id. `wanted` is its topic, or "<topic>/<words>", the words its heading when no title is given. Returns the
    slide's key. With `placeholder` and no title (the editor's + Slide) the heading is "Click to add title".
    `slide_id`: the id to give it (the editor's, from starter_text), when no slide has it yet."""
    wanted = folder_wanted(wanted)
    title = title or (None if placeholder or "/" not in wanted else humanise(wanted.rpartition("/")[2]))
    text = new_text(title, layout, youtube, start, slide_id)
    slide = id_folder(topic_wanted(wanted), id_in(text))
    write_slide(slide, text)
    _INDEX["at"] = 0.0
    return slide


def starter_text(layout=None):
    """What the editor's New slide writes in a layout (a placeholder heading) with a fresh id, not yet written:
    the editor draws the slide at once from it and sends the id with the outline (new_slide's `slide_id`)."""
    text = new_text(None, layout)
    text = text if text.endswith("\n") else text + "\n"  # (as write_slide writes it)
    return {"text": text, "id": re.search(r'<section id="([a-z0-9-]+)"', text).group(1), "layout": layout or "plain"}


def new_text(title=None, layout=None, youtube=None, start=None, slide_id=None):
    """A new slide's text: the layout's starter with `title` (None: the placeholder) and an id (`slide_id` if
    no slide has it, else a fresh one)."""
    layout = layout or "plain"
    if layout not in layout_names():
        raise DeckError(f"'{layout}' is not a layout (there is: {', '.join(layout_names())})")
    video = None
    if youtube:
        if layout == "blank":
            raise DeckError("a Blank slide has no place for a video (use Plain)")
        if not youtube_id(youtube):
            raise DeckError(f"'{youtube}' is not a YouTube address or video id")
        if start and seconds(start) is None:
            raise DeckError(f"'{start}' is not a time (use seconds, or 1:15:26)")
        video = f'<youtube-video src="{html.escape(youtube)}"' + (f' start="{start}"' if start else "") + "></youtube-video>"
    taken = index()["ids"]
    slide_id = slide_id if isinstance(slide_id, str) and re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)+", slide_id) and slide_id not in taken else ids.fresh(taken)
    text = (f'<section id="{slide_id}"{"" if layout == "plain" else f' class="{layout}"'}>\n  <div class="el el-text"><h2>{html.escape(title)}</h2></div>\n  <div class="el el-video">{video}</div>\n</section>\n' if video
            else starter(layout, title, slide_id))
    return with_areas(text, None if video else [area for area, lines in starter_things(layout, title) for _line in lines])


def own_files(folder):
    """Every file in a slide's folder but its slide.html (paths from the folder), and the folders below it too."""
    found = []
    for where, dirs, files in os.walk(folder):
        dirs[:] = sorted(d for d in dirs if not d.startswith("."))
        found += [os.path.relpath(os.path.join(where, f), folder).replace(os.sep, "/") for f in sorted(files)
                  if not f.startswith(".") and not (where == folder and f == SLIDE_FILE)]
    return found


def copy_slide(slide, wanted=None, text=None, fresh_slide=False):
    """A copy of a slide: its whole folder (its own files with it) with a fresh id, in the folder of that id, so
    that talks naming the original keep showing the original. `wanted` is the copy's topic (or "<topic>/<words>";
    default: the original's); `text` replaces the original's text in the copy. The copy says what it was copied
    from (data-copy-of, format SPEC §3), which Used in reads. Returns (the copy's key, files written).
    fresh_slide: a new slide made from it (Continue on a new slide), not a copy: no data-copy-of, and none it had."""
    slide = key_of(slide)
    source = slide_path(slide)
    if text is None:
        with open(source, encoding="utf-8") as f:
            text = f.read()
    fresh = ids.fresh(index()["ids"])
    made = id_folder(topic_wanted(wanted) if wanted else topic_of(slide), fresh, top=not wanted)  # (beside its original, also directly in slides/)
    text = without_copy_of(text) if fresh_slide else with_copy_of(text, id_of(slide))
    written = []
    for relative in own_files(os.path.dirname(source)):
        if relative == THUMB_FILE:
            continue  # the copy's own picture is drawn for it
        written.append(place_file(os.path.join(os.path.dirname(source), relative), os.path.join(slides_dir(), folder_of(made), relative)))
    text = write_slide(made, with_id(text, fresh))
    _INDEX["at"] = 0.0
    return made, [os.path.join(slides_dir(), made)] + written


COPY_OF = re.compile(r"""(?i)(\sdata-copy-of\s*=\s*)(["'])([^"']*)\2""")


def copy_of(text):
    """The id a slide says it was copied from (data-copy-of on its <section>), "" for none."""
    top = SECTION.match(text or "")
    found = COPY_OF.search(top.group(2)) if top else None
    return found.group(3).strip() if found else ""


def with_copy_of(text, origin):
    """The slide's text saying it is a copy of the slide `origin` (an id), after its id; a copy of a copy names the
    first slide, so the copies of one slide all name it."""
    top = SECTION.match(text or "")
    if not top or not origin:
        return text
    origin = copy_of(text) or origin
    attributes = COPY_OF.sub("", top.group(2))
    at = ID_ATTRIBUTE.search(attributes)
    written = f' data-copy-of="{html.escape(origin, quote=True)}"'
    attributes = attributes[:at.end()] + written + attributes[at.end():] if at else written + attributes
    return text[:top.start(2)] + attributes + text[top.end(2):]


def without_copy_of(text):
    """The slide's text saying it is a copy of nothing (no data-copy-of on its <section>)."""
    top = SECTION.match(text or "")
    return text[:top.start(2)] + COPY_OF.sub("", top.group(2)) + text[top.end(2):] if top else text


def copy_files(source, target, files):
    """Copies files of one slide's folder into another's, for an element pasted from one slide
    into the other: {name in the source: name in the target}. The same file there already is
    used as it is; another file of that name there makes the copy -2, -3, …; a file that is not
    in the source is left out. Returns (that mapping, files written)."""
    source_dir, target_dir = slide_dir(source), slide_dir(target)
    mapping, written = {}, []
    for name in files:
        file = relative_file(name)
        origin = os.path.join(source_dir, file) if file else ""
        if not file or not os.path.isfile(origin):
            continue
        stem, extension = os.path.splitext(file)
        there = numbered(file, lambda n: f"{stem}-{n}{extension}",
                         lambda c: os.path.exists(os.path.join(target_dir, c)) and not filecmp.cmp(origin, os.path.join(target_dir, c), shallow=False))
        if not os.path.exists(os.path.join(target_dir, there)):
            written.append(place_file(origin, os.path.join(target_dir, there)))
        mapping[name] = there
    return mapping, written


def move_folder(source, target):
    """Moves a folder of slides/ (a slide's or a topic's) to another place in slides/, with
    everything in it (also heavy media git does not have). Returns the files touched, both their
    old and their new paths, for the one commit (record) that git sees as renames, so the history
    follows (`git log --follow`)."""
    for name in (source, target):
        if not FOLDER.match(name or ""):
            raise DeckError(f"'{name}' is not a folder of slides/ (letters, digits, spaces, - and .)")
    old, new_ = os.path.join(slides_dir(), source), os.path.join(slides_dir(), target)
    if not os.path.isdir(old):
        raise DeckError(f"there is no folder slides/{source}")
    if os.path.exists(new_):
        raise DeckError(f"slides/{target} is there already")
    if (new_ + os.sep).startswith(old + os.sep):
        raise DeckError(f"slides/{source} cannot be moved into itself")
    if os.path.isfile(os.path.join(os.path.dirname(new_), SLIDE_FILE)) or any(os.path.isfile(os.path.join(slides_dir(), *target.split("/")[:k], SLIDE_FILE)) for k in range(1, target.count("/") + 1)):
        raise DeckError(f"slides/{target} would be inside a slide's folder; a slide's folder holds only that slide's own files")
    before = [os.path.join(where, f) for where, _dirs, files in os.walk(old) for f in files]
    os.makedirs(os.path.dirname(new_), exist_ok=True)
    # Moved on disk, with everything in it; the commit (record) takes the old paths' removal and the
    # new ones' addition, which git sees as renames, so `git log --follow` goes on through the move.
    os.rename(old, new_)
    after = [os.path.join(new_, os.path.relpath(p, old)) for p in before]
    _INDEX["at"] = 0.0
    return before + after


def move_slide(slide, topic):
    """Moves a slide to another topic, its own files with it; its folder keeps its name, the slide's id (format
    SPEC §1). Presentations name it by id, so none of them changes. Returns (the new key, files touched)."""
    slide = key_of(slide)
    slide_path(slide)
    target = folder_wanted(topic)
    if target.endswith("/" + slug_of(slide)):  # ("<topic>/<its folder>" says the same)
        target = target.rpartition("/")[0]
    if not target:
        raise DeckError(f"'{topic}' is not a topic (a folder of slides/)")
    touched = move_folder(folder_of(slide), f"{target}/{slug_of(slide)}")
    return f"{target}/{slug_of(slide)}/{SLIDE_FILE}", touched


def name_words(title):
    """A folder's name from a title, as the library page makes a presentation's: "Über die Brücke!" → "uber-die-brucke"."""
    import unicodedata  # noqa: PLC0415
    words = unicodedata.normalize("NFKD", str(title or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", words).strip("-")[:40].rstrip("-")


def heading_of(text):
    """A slide's first heading in plain words, "" without one ("Click to add title" is none)."""
    return first_heading(_bare(text, asides=True))


def rename_topic(topic, wanted):
    """Renames or moves a topic, a folder of slides, with every slide in it. Returns the files touched."""
    topic, wanted = str(topic or "").strip("/").removeprefix("slides/"), str(wanted or "").strip("/").removeprefix("slides/")
    if os.path.isfile(os.path.join(slides_dir(), topic, SLIDE_FILE)):
        raise DeckError(f"slides/{topic} is a slide, not a topic; move it as a slide")
    return move_folder(topic, wanted)


def used_in_words(users, by="talk"):
    """'used in 2 other presentations: a (slide 4), b (slides 2, 9)', or 'not used anywhere else':
    the words of the editor's question (which names talks by title), here by the name a command takes."""
    talks = {}
    for use in users:
        talks.setdefault(use[by], []).append(use["n"])
    if not talks:
        return "not used anywhere else"
    parts = [f"{title} (slide{'s' if len(ns) > 1 else ''} {', '.join(str(n) for n in sorted(ns))})" for title, ns in talks.items()]
    return f"used in {len(talks)} other presentation{'s' if len(talks) > 1 else ''}: {', '.join(parts)}"


def delete_slides(slides, force=False):
    """Remove slide files from the library, and every reference to them from every presentation,
    so that nothing is left naming a file that is gone. A slide that presentations still name is
    not removed unless `force`. Returns the files touched, for one commit."""
    slides = [key_of(slide) for slide in slides]
    paths = [slide_path(slide) for slide in slides]
    uses = references()
    users = {slide: users_of(slide, index=uses) for slide in slides}
    named = [slide for slide in slides if users[slide]]
    if named and not force:
        raise DeckError("; ".join(f"{slide} is {used_in_words(users[slide])}" for slide in named)
                        + ". They would lose it. Take it out of them first, or delete with --force, which takes it out of them too; git keeps the file, so it can be restored from the history.")
    touched = []
    for talk in sorted({use["talk"] for slide in named for use in users[slide]}):
        manifest = load(talk)
        manifest["outline"] = without(manifest["outline"], set(slides))
        touched.append(save(talk, manifest))
    for path in paths:
        # The slide's folder goes, with what git has of it (it can be brought back from the
        # history). A file git does not have (a heavy video) is not deleted: it could not be
        # brought back. It stays in the folder, which is no slide any more without its slide.html.
        folder = os.path.dirname(path)
        for relative in [SLIDE_FILE] + own_files(folder):
            file = os.path.join(folder, relative)
            if relative == SLIDE_FILE or git(folder, "ls-files", "--error-unmatch", "--", file)[0] or not git(folder, "rev-parse", "--git-dir")[0] and not is_heavy(file):
                os.remove(file)
                touched.append(file)
        # The slide's own picture is never in git and is drawn again from the slide: it goes too, also one
        # the picture browser wrote while the files above were being removed (its write checks the folder first).
        for where, _dirs, _files in sorted(os.walk(folder), key=lambda w: -len(w[0])):
            if where == folder and os.path.isfile(os.path.join(where, THUMB_FILE)):
                os.remove(os.path.join(where, THUMB_FILE))
            if not os.listdir(where):
                try:
                    os.rmdir(where)
                except OSError:  # (a picture written in the moment between: the folder stays, holding only that)
                    pass
    _INDEX["at"] = 0.0
    return touched


def delete_talks(talks, slides=()):
    """Remove presentations (their folder with its file, brief and own files; the exported
    copies, which can be made again, go too) and, with them, the slide files in `slides`, taken out
    of any other presentation that still shows them. Git keeps every file it had, so all of it can
    be brought back (bring_back). Returns the files touched, for one commit."""
    talks = [name_of(t) for t in talks]
    for talk in talks:
        if talk not in names():
            raise DeckError(f"no presentation '{talk}'")
    versioned = git(HOME, "rev-parse", "--git-dir")[0]
    touched = []
    for talk in talks:
        folder = presentation_dir(talk)
        for where, dirs, files in os.walk(folder):
            dirs[:] = [d for d in dirs if d != "exports"]
            for file in files:
                path = os.path.join(where, file)
                # As delete_slides: what git does not have and is heavy stays (it could not be brought back).
                if not versioned or git(folder, "ls-files", "--error-unmatch", "--", path)[0] or not is_heavy(path):
                    os.remove(path)
                    touched.append(path)
        shutil.rmtree(os.path.join(folder, "exports"), ignore_errors=True)
        for where, _dirs, _files in sorted(os.walk(folder), key=lambda w: -len(w[0])):
            if not os.listdir(where):
                os.rmdir(where)
    _PRES["at"] = 0.0
    if slides:
        touched += delete_slides(list(slides), force=True)
    return touched


def bring_back(commit, paths):
    """Files a deletion removed, as they were in `commit` (the library's last commit before it),
    written back; a slide's or presentation's folder is made again. Returns the files written."""
    if not re.fullmatch(r"[0-9a-f]{4,40}", commit or ""):
        raise DeckError("which version? (a commit id)")
    top = top_of(HOME)
    if not top:
        raise DeckError("this library keeps no versions (git), so nothing can be brought back")
    top = os.path.realpath(top)
    home = os.path.realpath(HOME)
    written = []
    for path in paths:
        full = os.path.realpath(os.path.join(HOME, path))
        if not full.startswith(home + os.sep) or os.path.exists(full):
            continue
        relative = os.path.relpath(full, top).replace(os.sep, "/")
        if git(top, "cat-file", "-e", f"{commit}:{relative}")[0]:
            os.makedirs(os.path.dirname(full), exist_ok=True)
            if git(top, "checkout", commit, "--", relative)[0]:
                written.append(full)
    _PRES["at"] = 0.0
    _INDEX["at"] = 0.0
    return written


def delete_slide(slide, force=False):
    """Remove one slide file from the library (see delete_slides). Returns the files touched."""
    return delete_slides([slide], force)


def save_slide(slide, text, was=None, note=None, everyone=False, talk=None, commit=True):
    """Replace a slide file's text and record it in git as one commit of that file (and of the
    assets it uses that are new). `was` is the text the editor started from: when the file no
    longer holds it, someone else changed the file and nothing is written. A slide that other
    presentations than `talk` use too is only written with `everyone`; without it Shared is
    raised, naming them. Returns {"text": what was written, "history": "" or why no version
    was recorded}."""
    slide = key_of(slide)
    path = slide_path(slide)
    if was is not None:
        with open(path, encoding="utf-8") as f:
            theirs = f.read()
            if theirs != was:
                raise Changed(slide, theirs)
    users = users_of(slide, talk)
    if users and not everyone:
        raise Shared(users)
    # The slide keeps its id whatever the text sent says: a code view that lost it, or an old
    # text, must not leave the talks that name it without their slide.
    keep = id_of(slide)
    if keep and id_in(text) != keep:
        text = with_id(text, keep)
    text = write_slide(slide, text)
    used = [os.path.join(os.path.dirname(path), relative) for relative in files_of(text)]
    note = " ".join(str(note or "edited in browser").split())[:80]
    paths = [path] + [p for p in used if os.path.isfile(p)]
    if not commit:  # (the server gathers the editor's saves into entries: app/backend/history.py)
        return {"text": text, "history": "", "paths": paths}
    history = record(paths, f"slide: {slide} {note}")
    return {"text": text, "history": history, "version": latest_versions(path)}


def latest_versions(path):
    """The slide file's newest version-history entry (when it began, its last save, how many saves
    it holds) and when the one before it was made, as Unix times; {} without git. For the
    editor's save indicator."""
    known, out = git(os.path.dirname(path), "log", "-2", "--format=%at%x1f%ct%x1f%B%x1e", "--", os.path.basename(path))
    entries = [e.strip("\n") for e in out.split("\x1e") if e.strip()] if known else []
    if not entries:
        return {}
    began, last, body = entries[0].split("\x1f", 2)
    saves = re.search(r"(?m)^Slide-Deck-Saves: (\d+)$", body)
    found = {"began": int(began), "last": int(last), "saves": int(saves.group(1)) if saves else 1}
    if len(entries) > 1:
        found["previous"] = int(entries[1].split("\x1f", 2)[1])
    return found


def own_copy(name, slide, text=None):
    """"Save a copy just for this presentation": the slide is copied to a file of its own,
    with `text` when given, and the presentation names the copy in the original's place, at
    every place where it shows the slide. Returns (the copy's path, files touched)."""
    slide = key_of(slide)
    manifest = load(name)
    found = [e for e in walk(manifest["outline"]) if e["slide"] == slide]
    if not found:
        raise DeckError(f"{name} does not show {slide}")
    made, touched = copy_slide(slide, None, text)
    for entry in found:
        entry["item"]["slide"] = made
    return made, touched + [save(name, manifest)]


def save_asset(slide, wanted, chunks, replace=False):
    """Store an uploaded picture, video or sound in the slide's own folder under a plain name made
    from `wanted`. Returns the reference to write in the slide: the file's name. The same file
    uploaded twice is stored once; a different file of the same name gets -2, -3, …"""
    assets = os.path.dirname(slide_path(slide))
    base = os.path.basename(str(wanted or "").replace("\\", "/"))
    stem, extension = os.path.splitext(base)
    extension = extension.lower()
    if extension not in ASSET_KINDS:
        raise DeckError(f"'{base}' is not a picture, video or sound this can store ({' '.join(ASSET_KINDS)})")
    stem = re.sub(r"[^A-Za-z0-9_-]+", "-", stem).strip("-_")[:60] or "file"
    os.makedirs(assets, exist_ok=True)
    temporary = os.path.join(assets, f".upload-{os.getpid()}-{stem}{extension}")
    size = 0
    try:
        with open(temporary, "wb") as f:
            for chunk in chunks:
                size += len(chunk)
                if size > MAX_ASSET:
                    raise DeckError(f"the file is larger than {MAX_ASSET // 1048576} MB")
                f.write(chunk)
        if not size:
            raise DeckError("the file is empty")
        # (With `replace`, "Shrink picture": the file keeps its name and its new content takes the old one's place.)
        file = numbered(stem + extension, lambda n: f"{stem}-{n}{extension}",
                        lambda c: not replace and os.path.exists(os.path.join(assets, c)) and not filecmp.cmp(temporary, os.path.join(assets, c), shallow=False))
        os.replace(temporary, os.path.join(assets, file))
    finally:
        if os.path.exists(temporary):
            os.remove(temporary)
    return file


# ---------------------------------------------------------------- writing presentations

def without(outline, slides):
    """The outline without the references to `slides`; a chapter left empty by that stays, as a place to fill."""
    out = []
    for item in outline:
        if "chapter" in item:
            out.append({**item, "items": without(item.get("items") or [], slides)})
        elif item["slide"] not in slides:
            out.append(item)
    return out


def new(name, source=None, title=None, copy=False, theme=None):
    """Create presentations/<name>/presentation.json, with a fresh id. Without a source: from templates/presentation.json,
    with a title slide of its own in slides/<name>/, in `theme` when one is named (the New presentation dialog). From a source: the same settings and the
    same outline, so the new talk shows the source's slides (one file each, used by both);
    with `copy` every slide is copied to slides/<name>/ and the new talk names the copies.
    Returns the files written."""
    path = presentation_path(name)
    if os.path.exists(path) or name in names():
        raise DeckError(f"there is a presentation '{name}' already")
    written = []
    if theme is not None:
        import looks  # (it imports this file)
        if theme not in looks.names("theme"):
            raise DeckError(f"there is no theme '{theme}'")
    if source is None:
        try:
            with open(os.path.join(TEMPLATES, "presentation.json"), encoding="utf-8") as f:
                text = f.read()
            with open(os.path.join(TEMPLATES, "title.html"), encoding="utf-8") as f:
                first = f.read()
        except OSError:
            raise DeckError("templates/presentation.json or templates/title.html is missing")
        title = title or humanise(name)
        manifest = json.loads(text.replace("{{title}}", json.dumps(title, ensure_ascii=False)[1:-1]).replace("{{date}}", today()))
        fresh = ids.fresh(index()["ids"])
        slide = id_folder(name, fresh)
        first = first.replace("{{title}}", html.escape(title)).replace("{{date}}", today())
        write_slide(slide, with_areas(with_id(first, fresh)))
        _INDEX["at"] = 0.0
        written.append(os.path.join(slides_dir(), slide))
        manifest["outline"] = [{"slide": slide}]
        if theme:
            manifest["theme"] = {**(manifest["theme"] if isinstance(manifest.get("theme"), dict) else {}), "name": theme}
        brief = os.path.join(TEMPLATES, "brief.md")
    else:
        source = name_of(source)
        manifest = load(source)
        manifest.pop("archived", None)
        manifest["meta"] = {**(manifest["meta"] if isinstance(manifest.get("meta"), dict) else {}), "date": "auto"}  # its date follows its own slides from now on
        manifest.pop("date", None)
        if title:
            manifest["title"] = title
            manifest["meta"].pop("title", None)
        if copy:
            for entry in walk(manifest["outline"]):
                if is_missing(entry["slide"]):
                    continue
                made, files = copy_slide(entry["slide"], name)
                entry["item"]["slide"] = made
                written += files
        brief = brief_path(source)
    # Its own id, never the source's: two presentations are never named alike.
    manifest = {"id": ids.fresh(set(presentation_index()["ids"]) | set(index(repair=False)["ids"])), **{k: v for k, v in manifest.items() if k != "id"}}
    written.append(save(name, manifest))
    _PRES["at"] = 0.0
    if os.path.isfile(brief) and os.path.getsize(brief):
        with open(brief, encoding="utf-8") as f:
            words = re.sub(r"(?m)^> UPDATE ME:.*\n\n?", "", f.read()).replace("{{title}}", title or name).replace("{{date}}", today())
        mark = (f"> UPDATE ME: taken from `{source}` on {today()}. This brief still describes that presentation; "
                "rewrite it for this one, then delete this line.\n\n") if source else ""
        target = brief_path(name)
        with open(target, "w", encoding="utf-8") as f:
            f.write(mark + words)
        written.append(target)
    return written


def set_outline(name, outline, basis=None):
    """Give a presentation another outline (the editor's list sends it whole). `basis` is the stamp
    of the file the outline was made from: when the file holds something else now, Changed is
    raised and nothing is written. Returns the file written."""
    if basis and basis != file_stamp(name):
        raise Changed(f"presentations/{name}.json")
    manifest = load(name)
    before = {e["slide"] for e in walk(manifest["outline"])}
    manifest["outline"] = tidy_outline(outline, name)
    for entry in walk(manifest["outline"]):
        if entry["slide"] not in before:
            slide_path(entry["slide"])  # every slide newly named must be there (a missing one the talk had may stay)
    return save(name, manifest)


def find_items(outline, chapter=None):
    """The list of items a new reference goes into: the outline itself, or the items of the
    chapter named by title or by its number among the top-level chapters."""
    if chapter in (None, ""):
        return outline
    tops = [item for item in outline if "chapter" in item]
    for n, item in enumerate(tops, start=1):
        if item["chapter"] == chapter or str(n) == str(chapter):
            return item["items"]
    raise DeckError(f"there is no section '{chapter}' (there is: {', '.join(i['chapter'] for i in tops) or 'none'})")


def add_reference(name, slide, at=None, chapter=None):
    """Make a presentation show a slide of the library: last, or as its `at`-th slide (1 =
    first; it then joins the chapter of the slide that is there), or last in `chapter`. A
    slide the talk shows already is shown once more, at the new place. Returns the file written."""
    slide = key_of(slide)
    slide_path(slide)
    manifest = load(name)
    listed = list(walk(manifest["outline"]))
    if at is not None and chapter is None and 1 <= at <= len(listed):
        there = listed[at - 1]["item"]

        def put(items):
            for i, item in enumerate(items):
                if item is there:
                    items.insert(i, {"slide": slide})
                    return True
                if "chapter" in item and put(item["items"]):
                    return True
            return False
        put(manifest["outline"])
    else:
        find_items(manifest["outline"], chapter).append({"slide": slide})
    return save(name, manifest)


def resolve(reference):
    """'<presentation>/<slide>' -> (presentation, slide path, its place in the outline from 0).
    The slide may be its number in the talk (3), its path in slides/, or its name without
    topic and ending when that is clear. A slide the talk shows several times is named by number."""
    name, _, wanted = reference.partition("/")
    listed = slide_files(name)
    if not wanted:
        raise DeckError(f"'{reference}': say which slide, as {name}/<number or slide>")
    if re.match(r"^[1-9]\d*$", wanted):
        if int(wanted) <= len(listed):
            return name, listed[int(wanted) - 1], int(wanted) - 1
        raise DeckError(f"{name} has {len(listed)} slides; there is no slide {wanted}")
    matches = [s for s in listed if s in (wanted, key_of(wanted))] or [s for s in listed if slug_of(s) == folder_wanted(wanted).rpartition("/")[2]]
    if len(set(matches)) == 1:
        places = [i + 1 for i, s in enumerate(listed) if s == matches[0]]
        if len(places) > 1:
            raise DeckError(f"{name} shows {matches[0]} {len(places)} times, as slides {', '.join(map(str, places))}; say which, as {name}/<number>")
        return name, matches[0], places[0] - 1
    raise DeckError(f"no slide '{wanted}' in {name}" if not matches else f"'{wanted}' matches several slides in {name}: {', '.join(sorted(set(matches)))}")


def occurrences(manifest, name, slide, at=None):
    """The references to `slide` in a presentation's outline: all of them, or only the one at
    place `at` (from 0, among every reference of the outline)."""
    listed = list(walk(manifest["outline"]))
    slide = key_of(slide)
    found = [e for i, e in enumerate(listed) if e["slide"] == slide and (at is None or i == at)]
    if not found:
        raise DeckError(f"{name} does not show {slide}" + ("" if at is None else f" as slide {at + 1}"))
    return found


def remove_reference(name, slide, at=None):
    """Take a slide out of a presentation: every place where it is shown, or only the one at
    place `at` (from 0). The slide's file stays in the library. Returns the file written."""
    manifest = load(name)
    gone = [id(e["item"]) for e in occurrences(manifest, name, slide, at)]

    def rest(items):
        return [{**item, "items": rest(item.get("items") or [])} if "chapter" in item else item for item in items if id(item) not in gone]
    manifest["outline"] = rest(manifest["outline"])
    return save(name, manifest)


def set_hidden(name, slide, hidden=True, at=None):
    """Hide a slide in this talk, or show it again. A hidden slide stays in the outline and in
    the editor's list; presenting, the exports and the slide numbers leave it out. It is a
    property of the reference, so the same slide can be hidden in one talk and shown in
    another, and hidden at one place of a talk and shown at another (`at`, from 0, names the
    place; without it every place is meant). Returns the file written."""
    manifest = load(name)
    for entry in occurrences(manifest, name, slide, at):
        if hidden:
            entry["item"]["hidden"] = True
        else:
            entry["item"].pop("hidden", None)
    return save(name, manifest)


def set_archived(name, archived):
    """An archived presentation is left out of the library page's list; its slides stay searchable."""
    manifest = load(name)
    if archived:
        manifest["archived"] = True
    else:
        manifest.pop("archived", None)
    return save(name, manifest)


def retitle(name, title):
    """A presentation's title, as one changes it in the editor's bar: its file name stays, so
    nothing that names the file breaks. Returns the file written."""
    title = " ".join(str(title or "").split())[:200]
    if not title:
        raise DeckError("a presentation needs a title")
    manifest = load(name)
    manifest["title"] = title
    if isinstance(manifest.get("meta"), dict):
        manifest["meta"].pop("title", None)  # (the title in "meta" would win over it)
    return save(name, manifest)


def talk_pointers(name):
    """What names a presentation by its file name, said before the file is renamed:
    [{"what", "how"}], how each is handled."""
    name = name_of(name)
    presentation_path(name)
    out = []
    brief = brief_path(name)
    if os.path.isfile(brief):
        out.append({"what": f"{os.path.relpath(brief, HOME)}, its brief", "how": "moved with it"})
    try:
        with open(os.path.join(HOME, ".cache", "chat.json"), encoding="utf-8") as f:
            chats = len(((json.load(f).get("talks") or {}).get(name) or {}).get("chats") or [])
    except (OSError, ValueError, AttributeError):
        chats = 0
    if chats:
        out.append({"what": f"its {chats} chat{'s' if chats != 1 else ''} with Claude", "how": "moved to the new name"})
    if os.path.isdir(os.path.join(HOME, ".cache", "proposals", name)):
        out.append({"what": "Claude's suggestions for it not yet decided", "how": "moved to the new name"})
    exported = os.path.join(presentation_dir(name), "exports")
    made = sorted(os.listdir(exported)) if os.path.isdir(exported) else []
    if made:
        out.append({"what": f"its exported copy ({made[0]})", "how": "moved with it, under its old name until the next export"})
    # (Links by id, as the tool writes them since 2026-12-01, do not change; only those by name do.)
    needles = (f"presentations/{name}/", f"talk={name}")
    for where, dirs, files in os.walk(HOME):
        dirs[:] = [d for d in dirs if not d.startswith(".") and d not in ("assets", "exports")]
        for file in files:
            path = os.path.join(where, file)
            if not file.endswith((".html", ".json", ".md")) or path == presentation_path(name):
                continue
            try:
                with open(path, encoding="utf-8") as f:
                    text = f.read()
            except (OSError, UnicodeDecodeError):
                continue
            if any(needle in text for needle in needles):
                out.append({"what": f"{os.path.relpath(path, HOME)} names it in its text", "how": "not changed: change it by hand"})
    return out


def rename_talk(name, new):
    """Gives a presentation another name: its folder renamed (with its brief, its files and its
    exports), so that git sees a rename and `git log --follow` goes on through it. Its id stays,
    so nothing that names it by id changes. Returns the files touched, for one commit."""
    name = name_of(name)
    if not NAME.match(new or ""):
        raise DeckError(f"'{new}' is not a presentation name (letters, digits, - and _)")
    if name not in names():
        raise DeckError(f"no presentation '{name}'")
    if new in names() or os.path.exists(os.path.join(presentations_dir(), new)):
        raise DeckError(f"there is a presentation '{new}' already")
    touched = []
    folder = presentation_dir(name)
    target = os.path.join(presentations_dir(), new)
    for where, _dirs, files in os.walk(folder):
        for file in files:
            touched.append(os.path.join(where, file))
    os.rename(folder, target)
    touched += [os.path.join(target, os.path.relpath(p, folder)) for p in touched]
    for cache in (os.path.join(HOME, ".cache", "proposals", name),):
        if os.path.isdir(cache):
            os.rename(cache, os.path.join(HOME, ".cache", "proposals", new))
    _PRES["at"] = 0.0
    return touched


def chapter_add(name, title, first=None, last=None):
    """Make a top-level chapter. With `first` and `last` (numbers of slides in the talk) those
    slides, which must stand directly in the outline, move into it and the chapter takes their
    place. Without, it comes last and is empty. Returns the file written."""
    manifest = load(name)
    title = " ".join(str(title or "").split())
    if not title:
        raise DeckError("a section needs a title")
    outline = manifest["outline"]
    if first is None:
        outline.append({"chapter": title, "items": []})
        return save(name, manifest)
    listed = list(walk(outline))
    last = first if last is None else last
    if not (1 <= first <= last <= len(listed)):
        raise DeckError(f"{name} has {len(listed)} slides; slides {first} to {last} are not all there")
    chosen = [e["item"] for e in listed[first - 1:last]]
    if any(e["keys"] for e in listed[first - 1:last]):
        raise DeckError("those slides are in a section already; a section inside a section is written in the file by hand or made in the editor")
    at = next(i for i, item in enumerate(outline) if item is chosen[0])
    manifest["outline"] = [item for item in outline[:at] if all(item is not c for c in chosen)] + [{"chapter": title, "items": chosen}] \
        + [item for item in outline[at:] if all(item is not c for c in chosen)]
    return save(name, manifest)


def chapter_rename(name, chapter, title):
    manifest = load(name)
    find_items(manifest["outline"], chapter)  # fails with a clear message when there is none
    tops = [item for item in manifest["outline"] if "chapter" in item]
    item = next(item for n, item in enumerate(tops, start=1) if item["chapter"] == chapter or str(n) == str(chapter))
    item["chapter"] = " ".join(str(title or "").split()) or item["chapter"]
    return save(name, manifest)


# ---------------------------------------------------------------- a library of one's own

# The presentations (presentations/<name>/) and topics (slides/<name>/) that come with the tool, the
# first thing a newcomer sees: the pitch (why slide-deck, made with it), then the tutorial.
EXAMPLES = ("pitch", "tutorial")


def add_tutorial(where=None):
    """Copy the examples that come with the tool (EXAMPLES: the pitch and the tutorial) into a
    library (the open one), each as its own presentation and slides, which can then be changed
    like any other. One the library has already (by folder) is left alone. Returns the files
    written; nothing when the library has them all or is the tool's own folder. A presentation's
    whole folder is copied (its references.bib, say), never its exports, cache or pictures."""
    where = where or HOME
    if is_examples(where):
        return []
    written, missing = [], []
    for name in EXAMPLES:
        source_slides = os.path.join(ROOT, "slides", name)
        source_folder = os.path.join(ROOT, "presentations", name)
        target_slides, target_folder = os.path.join(where, "slides", name), os.path.join(where, "presentations", name)
        target_talk = os.path.join(target_folder, PRES_FILE)
        if not os.path.isdir(source_slides) or not os.path.isfile(os.path.join(source_folder, PRES_FILE)):
            missing.append(name)
            continue
        if os.path.exists(target_slides) or os.path.exists(target_talk):
            continue
        copy_tree(source_slides, target_slides, ignore=shutil.ignore_patterns(THUMB_FILE, ".cache"))
        copy_tree(source_folder, target_folder, dirs_exist_ok=True, ignore=shutil.ignore_patterns(THUMB_FILE, ".cache", "exports"))
        for folder, _dirs, files in os.walk(target_folder):
            written += [os.path.join(folder, file) for file in files]
        for folder, _dirs, files in os.walk(target_slides):
            written += [os.path.join(folder, file) for file in files]
    if len(missing) == len(EXAMPLES):
        raise DeckError("the tool's examples are not there (slides/pitch/, slides/tutorial/, presentations/…)")
    if not written:
        raise DeckError("this library has the examples already (slides/pitch/ and slides/tutorial/)")
    _PRES["at"] = 0.0
    return written


def library_init(path=None, tutorial=False):
    """Make a library: a folder with slides/ and presentations/, its settings (library.json), a
    .gitignore for what does not belong in history (the picture cache, exports, heavy media)
    and media.json, as a git repository of its own with one first commit; with `tutorial` it
    starts with a copy of the tutorial, otherwise empty. Then the tool's settings file names it as the library to
    open. A folder that is a library already is only named. Returns what was done, as sentences."""
    global HOME
    path = os.path.abspath(os.path.expanduser(path or DEFAULT_LIBRARY))
    inside = os.path.commonpath([os.path.realpath(path), os.path.realpath(ROOT)]) == os.path.realpath(ROOT)
    if inside:
        raise DeckError(f"{path} is inside the tool's own folder; a library belongs outside it, so that removing the tool never removes the slides")
    said = []
    fresh = not os.path.isfile(os.path.join(path, "library.json"))
    if fresh:
        if os.path.isdir(path) and any(name not in (".git",) for name in os.listdir(path)) and not os.path.isdir(os.path.join(path, "slides")):
            raise DeckError(f"{path} holds other things already; name an empty or a new folder")
        for folder in ("slides", "presentations"):
            os.makedirs(os.path.join(path, folder), exist_ok=True)
        places.write_atomic(os.path.join(path, "library.json"), json.dumps({"formatVersion": format_version(), **SETTINGS}, indent=2) + "\n")
        with open(os.path.join(path, ".gitignore"), "w", encoding="utf-8", newline="\n") as f:
            f.write("# Drawn again when missing: the library page's pictures of slides.\n.cache/\n" + THUMBS_IGNORE + EXPORTS_IGNORE + "# Written by ./slide export; made again from the slides.\nexports/\n")
        with open(os.path.join(path, "README.md"), "w", encoding="utf-8", newline="\n") as f:
            f.write("# Slide library\n\nSlides (a folder each, `slides/<topic>/<id>/slide.html` with the slide's own files beside it) and "
                    "presentations (`presentations/<name>/presentation.json`, naming slides by id) for slide-deck.\n"
                    "This folder is a git repository of its own: its history is the history of the slides.\n"
                    "The files' format is written down in the tool's `format/SPEC.md`.\n\n"
                    "Videos and other files larger than the limit in `library.json` are NOT in git. `media.json` lists them\n"
                    "(size and sha256), so a missing or changed one is reported by `./slide check`, but they need a backup of their own.\n")
        if tutorial and add_tutorial(path):
            said.append("copied the examples into it (the pitch and the tutorial)")
        said.insert(0, f"made the library {path}")
    was, HOME = HOME, path
    try:
        media_sync()
        if fresh and not shutil.which("git"):
            said.append("git is not installed, so the library keeps no versions yet; install git and run `git init` in it to start its history")
        elif fresh:
            if not git(path, "rev-parse", "--git-dir")[0]:
                made, why = git(path, "init", "--quiet")
                said.append("made it a git repository" if made else f"git init did not work ({why.strip()}): the library has no history yet")
            git(path, "add", "-A")
            made, why = git(path, "commit", "--quiet", "-m", "library: created")
            said.append("recorded it as the first commit" if made else "git did not record it: " + (why.strip().splitlines() or ["no reason given"])[-1])
    finally:
        HOME = was
    places.set_config({"library": path}, CONFIG)
    HOME = path
    said.append(f"the tools now open {path} (written in {CONFIG})")
    return said


def tool_content():
    """What lies in the tool's own folder besides the demo: (presentation names, topic folders of slides/)."""
    talks = [name for name in presentation_folders(ROOT) if name not in EXAMPLES]
    there = os.path.join(ROOT, "slides")
    topics = sorted(name for name in (os.listdir(there) if os.path.isdir(there) else []) if os.path.isdir(os.path.join(there, name)) and name not in EXAMPLES)
    return talks, topics


def library_adopt(dry=False, keep=False):
    """Move what is not the demo (every presentation but the tutorial, every topic folder but
    slides/tutorial) from the tool's folder into the open library, with its history: the
    tool's repository is cloned to a temporary folder, the clone's history is cut down to the
    paths these files have and had (git filter-branch; the tool's own repository is not
    rewritten), and the result is merged into the library, so git log --follow in the library
    reaches the slides' first versions. Then the files are removed from the tool's folder in
    one commit there (not with `keep`); the tool's history keeps them. Returns sentences."""
    if not is_library() or is_examples():
        raise DeckError("there is no library of your own to move things to; make one with ./slide library init")
    talks, topics = tool_content()
    if not talks and not topics:
        return ["the tool's folder holds nothing but the demo; there is nothing to move"]
    now = [f"presentations/{talk}" for talk in talks] + [f"slides/{topic}" for topic in topics]
    now = [relative for relative in now if os.path.exists(os.path.join(ROOT, relative))]
    clash = [relative for relative in now if os.path.exists(os.path.join(HOME, relative))]
    if clash:
        raise DeckError(f"the library has {', '.join(clash)} already; nothing was moved")
    if not git(ROOT, "rev-parse", "--git-dir")[0]:
        raise DeckError("the tool's folder is not a git repository; copy the files by hand")
    dirty = git(ROOT, "status", "--porcelain", "--", *now)[1].strip()
    if dirty:
        raise DeckError("these have changes that are not committed in the tool's repository; commit them first:\n" + dirty)
    said = [f"to move: {', '.join(now)}"]
    if dry:
        return said + [f"into {HOME}, with their history; nothing was changed (dry run)"]
    scratch = tempfile.mkdtemp(prefix="slide-deck-adopt-")
    try:
        clone = os.path.join(scratch, "clone")
        made = subprocess.run(["git", "clone", "--quiet", "--no-local", ROOT, clone], capture_output=True, text=True)
        if made.returncode:
            raise DeckError("git could not copy the tool's repository: " + made.stderr.strip())
        keep_only = "git rm -r -q --cached --ignore-unmatch -- . " + " ".join("':(exclude)" + relative + "'" for relative in now)
        cut = subprocess.run(["git", "-C", clone, "filter-branch", "--prune-empty", "--index-filter", keep_only, "HEAD"], capture_output=True, text=True,
                             env={**os.environ, "FILTER_BRANCH_SQUELCH_WARNING": "1"}, timeout=1800)
        if cut.returncode:
            raise DeckError("git could not cut the history down to these files: " + (cut.stderr.strip().splitlines() or ["no reason given"])[-1])
        commits = git(clone, "rev-list", "--count", "HEAD")[1].strip()
        fetched, why = git(HOME, "fetch", "--quiet", clone, "HEAD")
        merged, why = git(HOME, "merge", "--quiet", "--allow-unrelated-histories", "-m", f"library: {', '.join(talks) or 'slides'} brought in from the tool's repository, with history", "FETCH_HEAD") if fetched else (False, why)
        if not merged:
            raise DeckError("git could not bring the history into the library: " + (why.strip().splitlines() or ["no reason given"])[-1])
        said.append(f"brought {commits} commits of history into {HOME}")
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    if not keep:
        removed = git(ROOT, "rm", "-r", "-q", "--", *now)
        done = removed if not removed[0] else git(ROOT, "commit", "--quiet", "--only", "-m", f"Move {', '.join(talks) or 'slides'} to the library at {HOME}", "--", *now)
        said.append("removed them from the tool's folder in one commit there (its history still has them)" if done[0]
                    else "they are in the library now, but could not be removed from the tool's folder: " + (done[1].strip().splitlines() or ["no reason given"])[-1])
    return said


# ---------------------------------------------------------------- checking

def check(name):
    """Things to look at before presenting: a list of sentences, empty when all is in order."""
    manifest = load(name)
    listed = list(walk(manifest["outline"]))
    problems = [] if listed else ["its outline names no slides yet"]
    theme = (manifest.get("theme") or {}).get("name") if isinstance(manifest.get("theme"), dict) else None
    if theme and theme != "neutral":
        import looks  # (it imports this file)
        if theme not in looks.names("theme"):
            problems.append(f"its theme '{theme}' is neither the library's (themes/{theme}/) nor the tool's: it is drawn in the {looks.DEFAULT_THEME} theme")
    seen = set()
    for entry in listed:
        slide = entry["slide"]
        if slide in seen:
            continue  # shown at several places: looked at once
        seen.add(slide)
        if is_missing(slide):
            problems.append(f"it names the slide {slide}, which is not in the library (the editor offers to link that place to another slide)")
            continue
        path = slide_path(slide)
        with open(path, encoding="utf-8") as f:
            text = f.read()
        if len(MANUSCRIPT.findall(text)) > 1:
            problems.append(f"{folder_of(slide)} has more than one <aside class=\"lecture-notes\">; only the first is used")
        for relative in files_of(text):
            if not os.path.isfile(os.path.join(os.path.dirname(path), relative)):
                problems.append(f"{folder_of(slide)} uses {relative}, which is not in its folder slides/{folder_of(slide)}/")
    try:
        with open(presentation_path(name), encoding="utf-8") as f:
            written = json.load(f)
        by_path = [e["slide"] for e in walk(tidy_outline_raw(written.get("outline"))) if not ids.valid(e["slide"])]
        if by_path:
            problems.append(f"its file names {len(by_path)} slide(s) by path, not by id ({by_path[0]}…); any change to the outline in the editor writes ids")
    except (OSError, ValueError, AttributeError):
        pass
    return problems


def tidy_outline_raw(outline):
    """The outline as the file has it, without looking anything up: for saying how it names its slides."""
    out = []
    for item in outline if isinstance(outline, list) else []:
        item = {"slide": item} if isinstance(item, str) else item
        if isinstance(item, dict) and isinstance(item.get("slide"), str):
            out.append(item)
        elif isinstance(item, dict) and "section" in item:
            out.append({**item, "items": tidy_outline_raw(item.get("items"))})
    return out


def eventlist():
    """format/events.py, a slide's events list read and written (imported when first needed)."""
    if os.path.join(ROOT, "format") not in sys.path:
        sys.path.insert(0, os.path.join(ROOT, "format"))
    import events  # noqa: PLC0415
    return events


def count_steps(shown):
    """The presses a slide's fragments take, as reveal.js counts them: fragments that share a
    data-fragment-index are one step; each one without an index is a step of its own."""
    indices, alone = set(), 0
    for tag in re.findall(r"<[a-zA-Z][^>]*>", shown):
        if not re.search(r"""\bclass\s*=\s*["'][^"']*(?<![\w-])fragment(?![\w-])""", tag):
            continue
        index = re.search(r"""\bdata-fragment-index\s*=\s*["']?\s*(-?\d+)""", tag)
        if index:
            indices.add(int(index.group(1)))
        else:
            alone += 1
    return len(indices) + alone


def check_library():
    """Things wrong with the library as a whole: slides that share an id while git is busy, and
    heavy files that media.json lists and that are missing or changed."""
    index()
    problems = [n["text"] for n in notices() if n["text"].startswith("Two slides have the id")]
    media_sync(refresh=False)
    return problems + media_problems()


# ---------------------------------------------------------------- command line

def print_listing(only=None):
    decks = [describe(only, everything=True)] if only else describe_all(everything=True)
    if not decks:
        print("no presentations yet; make one with ./slide new <name>")
    for deck in decks:
        parts = len(deck.get("chapters") or [])
        print(f"{deck['name']}: {deck['title']} ({deck['date'] or 'no date'}, {len(deck['slides'])} slides"
              + (f" in {parts} section{'s' if parts != 1 else ''}" if parts else "") + ")")
        if deck.get("error"):
            print(f"  ! {deck['error']}")
        width = max((len(s["file"]) for s in deck["slides"]), default=0)
        chapter = ""
        for s in deck["slides"]:
            if s["chapter"] != chapter and s["chapter"]:
                print(f"  {s['chapter']}  (section)")
            chapter = s["chapter"]
            users = (s.get("shared") or {}).get("users") or []
            marks = ("  [hidden]" if s.get("hidden") else "") + ("  [manuscript]" if s.get("manuscript") else "") + (f"  [{s['times']} times here]" if s.get("times", 1) > 1 else "") \
                + (f"  [also in {', '.join(sorted({u['talk'] for u in users}))}]" if users else "")
            print(f"  {s['n']:>2}  {s['file']:<{width}}  {s['title']}{marks}")


def shown(path):
    """A path as said to the user: relative to where they are, or whole when that is not possible (Windows: another drive)."""
    try:
        return os.path.relpath(path)
    except ValueError:
        return path


def main(argv):
    """./slide: the command line, one file per command in app/backend/commands/ (docs/DECISIONS.md, 2026-12-09)."""
    import commands  # noqa: PLC0415 (app/backend/commands/; it imports this file)
    return commands.main(argv)
