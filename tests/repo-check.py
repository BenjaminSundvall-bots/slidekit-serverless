#!/usr/bin/env python3
"""Try the library as a repository of its own, in temporary folders only: ./slide library init,
heavy media kept out of git and listed in media.json, quick saves merged into one history
entry, and ./slide library adopt moving a talk out of a copy of the tool's repository with
its history; the tool's own repository never synced; the converters (app/convert/) apart from the pages. Nothing
here touches the real library, the real settings file or this repository.

usage: repo-check.py
"""
import ast
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time

sys.dont_write_bytecode = True
scratch = tempfile.mkdtemp(prefix="slide-deck-repo-check-")
# The settings file goes to the scratch folder: the real one is never read or written here.
os.environ["XDG_CONFIG_HOME"] = os.path.join(scratch, "config")
os.environ["SLIDE_DECK_CONFIG_DIR"] = os.path.join(scratch, "config", "slide-deck")  # (one set outside would win over XDG_CONFIG_HOME)
os.environ.pop("SLIDE_DECK_HOME", None)
os.environ.pop("SLIDE_DECK_CONFIG_DIR", None)  # (it would win over XDG_CONFIG_HOME, and the commands run here would read another settings file)
# (git may keep its identity under XDG_CONFIG_HOME too, which is moved above: the commits here get one of their own.)
for key in ("GIT_AUTHOR_NAME", "GIT_COMMITTER_NAME"):
    os.environ[key] = "slide-deck check"
for key in ("GIT_AUTHOR_EMAIL", "GIT_COMMITTER_EMAIL"):
    os.environ[key] = "check@localhost"
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect, git  # noqa: E402  (one copy for every check)


# Each format's own words in a string of app/convert/ (boundary): the pattern, and the files that may hold them.
WORDS = {"PowerPoint's XML": (re.compile(r"</?(?:a|p|m|mc|a14|p14|asvg|dgm|r):\w|^(?:a|p|r|m|mc|dgm|p14|a14):\w|[/.]/?(?:a|p):\w"),
                              {"pptx_in.py", "pptx_out.py", "omml.py"}),
         "LaTeX": (re.compile(r"\\(?:begin|end)\{|\\(?:documentclass|usepackage|frametitle|includegraphics|item|section|textbf|emph)\b"),
                   {"beamer_in.py", "beamer_out.py", "omml.py"}),
         "the format's HTML": (re.compile(r"<(?:section|aside|svg|div|span|img|video|audio|youtube-video|table|ul|ol|li|p|cite|mark)[\s>]|\bdata-[a-z]+(?:-[a-z]+)*"),
                               {"deck_in.py", "deck_out.py", "html_out.py"})}

# Two of the tutorial's slides, by id (from 2.0 a slide's folder is its id): "The outline at the left", with a heading
# a save can change, and the quote slide.
OUTLINE, QUOTE = "tall-raft", "grassy-drum"


# The files that keep what was written before the folder split (2026-12-09) as it was: they may name scripts/ paths.
# (the decisions, the two changelogs, the plans of 0.3 and 0.4)
HISTORY = re.compile(r"(?:^|/)CHANGELOG\.md$|^docs/(?:DECISIONS|PLAN-0\.[34])\.md$")


def layout():
    """The repository's folders (docs/DECISIONS.md, 2026-12-09): every check is in tests/, where the suite finds it by
    name; one anywhere else would never run. And no file but the history names a scripts/ path of a file that moved to
    app/backend/ or tests/ (the model or a check under scripts/, or a join of "scripts" and the server's file): such
    a path is a command or a pointer that no longer works."""
    files = git(deck.ROOT, "ls-files").splitlines()
    astray = [f for f in files if f.endswith("-check.py") and not (f.startswith("tests/") and f.count("/") == 1)]
    expect(not astray, f"layout: a check outside tests/ (the suite never runs it): {astray[:5]}")
    here = {f.split("/", 1)[1] for f in files if f.startswith("scripts/")}
    moved = sorted({f.rsplit("/", 1)[1] for f in files if (f.startswith("app/backend/") and f.count("/") == 2) or (f.startswith("tests/") and f.count("/") == 1)} - here)
    names = "|".join(re.escape(n) for n in sorted(moved, key=len, reverse=True))
    stale = re.compile(r"(?<![\w/.-])scripts/(?:" + names + r"|<[\w ]+>-check|\{[\w ]+\}-check|\*-check)(?![\w-])(?!\.\w)"
                       r"|[\"']scripts[\"'], [\"'](?:" + names + r")[\"']")
    named = []
    for f in files:
        if HISTORY.search(f):
            continue
        try:
            with open(os.path.join(deck.ROOT, f), encoding="utf-8") as text:
                named += [f"{f}:{n}" for n, line in enumerate(text, 1) if stale.search(line)]
        except (UnicodeDecodeError, IsADirectoryError, FileNotFoundError):
            pass
    expect(not named, f"layout: a moved file named by its old scripts/ path (now app/backend/ or tests/): {named[:5]}")


def backend():
    """The command line and the server, split by what they do (docs/DECISIONS.md, 2026-12-09). A command is one file in
    app/backend/commands/, named in its ORDER, with add(sub); deck.py, the model, registers none. A route's handler
    lives in its area's file in app/backend/routes/, named in the one table (routes.ROUTES), never a lambda; serve.py
    compares no path with an /api/ address and no route file imports serve. And the model is loaded once when deck.py
    runs as a program (./slide): a second copy had classes of its own, so its DeckError was not the one caught."""
    backend = os.path.join(deck.APP, "backend")
    sys.path.insert(0, backend)
    import commands  # noqa: PLC0415
    import routes  # noqa: PLC0415
    files = sorted(f[:-3] for f in os.listdir(os.path.join(backend, "commands")) if f.endswith(".py") and f != "__init__.py")
    expect(files == sorted(commands.ORDER), f"backend: commands/ and its ORDER differ: {sorted(set(files) ^ set(commands.ORDER))}")
    lacking = [f for f in files if "\ndef add(sub)" not in fixture.read(os.path.join(backend, "commands", f + ".py"))]
    expect(not lacking, f"backend: a command file without add(sub): {lacking}")
    expect("add_parser(" not in fixture.read(os.path.join(backend, "deck.py")), "backend: deck.py registers a command; it goes in commands/")
    areas = {f[:-3] for f in os.listdir(os.path.join(backend, "routes")) if f.endswith(".py") and f != "__init__.py"}
    astray = [f"{r.method} {r.path}: {r.handler.__module__}.{r.handler.__name__}" for r in routes.ROUTES
              if r.handler.__name__ == "<lambda>" or r.handler.__module__.split(".")[0] != "routes" or r.handler.__module__.split(".")[-1] not in areas]
    expect(not astray, f"backend: a route whose handler is not a function of its area's file in routes/: {astray[:3]}")
    serve = ast.parse(fixture.read(os.path.join(backend, "serve.py")))
    inline = sorted({c.value for n in ast.walk(serve) if isinstance(n, ast.Compare) for c in [n.left, *n.comparators]
                     if isinstance(c, ast.Constant) and isinstance(c.value, str) and c.value.startswith("/api/")})
    inline = [a for a in inline if a not in ("/api/convert", "/api/export")]  # (gates: an import refused in a format not known; export past git-busy)
    expect(not inline, f"backend: serve.py answers {inline[:3]} itself; a route's handler goes in its area's file in routes/")
    importers = [a for a in sorted(areas | {"__init__"}) if re.search(r"^\s*(?:import serve\b|from serve import)", fixture.read(os.path.join(backend, "routes", a + ".py")), re.M)]
    expect(not importers, f"backend: routes/{importers} imports serve (run as __main__, it would be loaded a second time)")
    once = ("import gc, runpy, sys\nsys.argv = [sys.argv[1], '--help']\ntry:\n    runpy.run_path(sys.argv[0], run_name='__main__')\n"
            "except SystemExit:\n    pass\nsys.stderr.write(str(sum(isinstance(o, type) and o.__name__ == 'DeckError' for o in gc.get_objects())))\n")
    done = subprocess.run([sys.executable, "-B", "-c", once, os.path.join(backend, "deck.py")], capture_output=True, text=True, cwd=backend,
                          env={**os.environ, "PYTHONPATH": backend})
    expect(done.stderr.strip() == "1", f"backend: deck.py run as a program makes {done.stderr.strip()[-300:]!r} DeckError classes, not 1 (the model loaded twice)")


def commits(where):
    return int(git(where, "rev-list", "--count", "HEAD").strip() or 0)


def boundary():
    """The converters apart from the pages (docs/archive/PLAN-0.4.md, Structure): no page of the editor, the library or the
    viewer names app/convert/ or its modules; core/convert.js is the one page file that names its route; app/convert/
    reads nothing of the editor's and imports only the standard library, its own modules and app/backend/ (Playwright too in
    html_thumbs.py and pdf_out.py, scripts run apart under uv); no reader or writer (deck_in, deck_out, pptx_*, beamer_*)
    imports another: they meet only in model.py and the front. html_out.py and pdf_out.py may read app/viewer/, app/theme/
    and app/core/ files, since bundling the viewer into one file is their job; no other file of app/convert/ does. A
    format's words (WORDS: PowerPoint's XML, LaTeX, the format's HTML) are in its own modules' strings alone."""
    app = deck.APP
    named = re.compile(r"app/convert|\bconvert/|\b(?:deck|pptx|beamer)_(?:in|out)\b")
    pages = [os.path.join(top, f) for top, _dirs, files in os.walk(app) for f in files
             if f.endswith((".js", ".html", ".css")) and os.path.relpath(top, app).split(os.sep)[0] in ("core", "editor", "library", "viewer", "theme")]
    for path in pages:
        text = fixture.read(path)
        where = os.path.relpath(path, app)
        if where.split(os.sep)[0] in ("editor", "library", "viewer"):
            expect(not named.search(text), f"boundary: {where} names the converters ({named.search(text) and named.search(text).group(0)})")
        expect("/api/convert" not in text or where == os.path.join("core", "convert.js"), f"boundary: {where} names /api/convert; only core/convert.js may")
    # (format/: the format's own validator, as the scripts import it; a sibling imported by its bare name too.)
    scripts = {f[:-3] for folder in (os.path.join("app", "backend"), "format", os.path.join("app", "convert")) for f in os.listdir(os.path.join(deck.ROOT, folder)) if f.endswith(".py")}
    for f in sorted(os.listdir(os.path.join(app, "convert"))):
        if not f.endswith(".py"):
            continue
        tree = ast.parse(fixture.read(os.path.join(app, "convert", f)))
        for node in ast.walk(tree):
            if isinstance(node, (ast.Import, ast.ImportFrom)) and not (isinstance(node, ast.ImportFrom) and node.level):
                for top in [a.name.split(".")[0] for a in node.names] if isinstance(node, ast.Import) else [node.module.split(".")[0]]:
                    expect(top in sys.stdlib_module_names or top in scripts or (top == "playwright" and f in ("html_thumbs.py", "pdf_out.py")),
                           f"boundary: app/convert/{f} imports {top}, neither the standard library nor app/backend/")
        docs = {id(n.value) for n in ast.walk(tree) if isinstance(n, ast.Expr)}
        reads = [n.value for n in ast.walk(tree) if isinstance(n, ast.Constant) and isinstance(n.value, str) and id(n) not in docs
                 and re.search(r"(?:^|/)editor/", n.value)]
        reads += [ast.unparse(n) for n in ast.walk(tree) if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and n.func.attr == "join"
                  and any(isinstance(a, ast.Constant) and a.value == "editor" for a in n.args)]  # os.path.join(…, "editor", …)
        expect(not reads, f"boundary: app/convert/{f} reads the editor's files: {reads[:2]}")
        # The viewer's own files (to bundle them into one HTML file): html_out.py and pdf_out.py alone.
        pages_read = [ast.unparse(n) for n in ast.walk(tree) if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and n.func.attr == "join"
                      and any(isinstance(a, ast.Constant) and a.value in ("viewer", "theme", "core") for a in n.args)]
        expect(not pages_read or f in ("html_out.py", "pdf_out.py"), f"boundary: app/convert/{f} reads the viewer's files: {pages_read[:2]}; only html_out.py and pdf_out.py bundle them")
        # Readers and writers meet only in the model and the front: none imports another (deck_in, deck_out, pptx_*, beamer_*).
        if re.fullmatch(r"\w+_(?:in|out)\.py", f):
            mine = set()
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    mine |= {a.name.split(".")[-1] for a in node.names}
                elif isinstance(node, ast.ImportFrom):
                    mine |= {node.module.split(".")[-1]} if node.module else set()
                    mine |= {a.name for a in node.names}
            others = sorted(m for m in mine if re.fullmatch(r"(?:deck|pptx|beamer)_(?:in|out)", m) and m != f[:-3])
            expect(not others, f"boundary: app/convert/{f} imports {', '.join(others)}: readers and writers meet only in model.py and the front")
        # A format's words in its own two modules alone (omml.py is PowerPoint's equations as TeX); docstrings may name anything.
        strings = [n.value for n in ast.walk(tree) if isinstance(n, ast.Constant) and isinstance(n.value, str) and id(n) not in docs]
        for kind, (pattern, owners) in WORDS.items():
            hits = [s for s in strings if pattern.search(s)]
            expect(not hits or f in owners, f"boundary: app/convert/{f} holds {kind} ({hits[:1]}); only {', '.join(sorted(owners))} may")
    # One table of what ./slide export writes, each writer a file here.
    sys.path.insert(0, app)
    import convert  # noqa: PLC0415
    missing = [m for m, _ext, _model in convert.WRITES.values() if not os.path.isfile(os.path.join(app, "convert", m + ".py"))]
    expect(set(convert.WRITES) >= {"html", "pdf", "pptx", "beamer"} and not missing, f"boundary: WRITES names no file for {missing} or lacks a format: {sorted(convert.WRITES)}")


# A style rule that asks the whole page: `:root:has(…)`, `html:has(…)`, `body:has(…)` (also with classes before the :has).
# With one in a style sheet the browser works out every style on the page again whenever anything inside changes, and
# every measurement the editor makes waits for it: a new slide took 850 ms instead of 40 (acf49038, 2026-12-22). Ask the
# nearest thing that can know (the slide: `section:has(…) > …`), or set a class from the script. A rule shown to be
# harmless is allowed here by its file and selector, never by loosening the pattern.
WHOLE_PAGE = re.compile(r"(?<![\w.#-])(?::root|html|body)[^\s,{>+~]*:has\(")
WHOLE_PAGE_ALLOWED = set()  # ("editor/editor.css", "the selector as written")


def styles():
    """No style sheet of the app asks the whole page with :has() (WHOLE_PAGE above says why)."""
    for top, _dirs, files in os.walk(deck.APP):
        for f in sorted(files):
            if not f.endswith(".css"):
                continue
            where = os.path.relpath(os.path.join(top, f), deck.APP).replace(os.sep, "/")
            text = re.sub(r"/\*.*?\*/", "", fixture.read(os.path.join(top, f)), flags=re.S)
            for selector in re.findall(r"(?:^|[{};])\s*([^{};@]+?)\s*\{", text):
                if WHOLE_PAGE.search(selector) and (where, selector) not in WHOLE_PAGE_ALLOWED:
                    expect(False, f"styles: {where} asks the whole page with :has() ({selector[:90]}): every measurement then restyles the page; ask the slide, or set a class")
    probe = [bool(WHOLE_PAGE.search(one)) for one in (":root:has(.x) .y", "html.dark:has(.x)", "a, body:has(b)", ":root.editing .a:has(.b)", "tbody:has(td)", ".reveal section:has(.x) > .y")]
    expect(probe == [True, True, True, False, False, False], f"styles: the pattern for a whole-page :has() reads its samples as {probe}")


# The design language (docs/DESIGN-LANGUAGE.md): an interface stylesheet (app/core, editor, library, viewer) names a role
# (--ui-*, app/core/chrome.css) where one exists, never a raw colour, a px text size or radius, or a 1px line. What may
# keep a raw value, by selector or property, and why:
RAW_ALLOWED = [
    (r"--read-|\.handout|\.pairs|\.deck-pairs|\.hd-|\.pair-|\.deck-reading|\.st-paper|\.reading-|--paper",
     "paper: Read, the handout and printing are drawn on paper, not in a scheme"),
    (r"\.layout-pic|\.theme-swatch|\.mk-preview|\.tb-swatch|\.tp-logo|\.start-blank|\.reuse-preview-frame|\.tb-tex|\.lp-pic|\.sw-",
     "a slide in miniature: a theme's colours"),
    (r"\.cp-", "the colour picker: its square, hue strip and swatches are colours themselves"),
    (r"\.thumb|\.lib-thumb|\.ws-single|video|iframe|\.pv-black|\.pv-blank|\.pv-white|\.pf-camera|\.st-slot|\.pv-now|\.pv-film|\.st-full|\.ov-legend|\.edit-stage|\.reveal",
     "black or white behind a slide, the blank screen, labels over slide pictures"),
    (r"\.lp-|\.ov-|\.ft-edge|\.ft-chip|\.crop-|\.edit-overflow|\.overflow|--suggest|--selection|::selection|\.cm-drawn|\.edit-end|\.edit-port|\.edit-rotate|\.edit-handle|\.edit-angle|\.pause-chip|\.notes-area",
     "on the slide: the layout editor's orange, crop, overflow and suggestion marks, the pen's red, hollow handles, the notes paper"),
    (r"^mask|mask-image|-webkit-mask", "a mask: only its alpha counts"),
]
RAW_TINY = re.compile(r"\.cm-count|\.soon-tag|\.ss-badge|\.tb-fold|\.cover-words")  # under 12 px on purpose: badges, SOON stamps, miniature words
RAW_COLOUR = re.compile(r"#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(")
RAW_PX = re.compile(r"(?<![\w.-])\d+(?:\.\d+)?px")


def raw_values(css):
    """The (selector, property, what) of every raw value in a stylesheet's text that RAW_ALLOWED does not let through."""
    text = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    kept, i = [], 0  # the printed page (@media print { … }) is paper
    for m in re.finditer(r"@media print[^{]*\{", text):
        if m.start() < i:
            continue
        kept.append(text[i:m.start()])
        depth, i = 1, m.end()
        while depth and i < len(text):
            depth += {"{": 1, "}": -1}.get(text[i], 0)
            i += 1
    kept.append(text[i:])
    found = []
    for rule in re.finditer(r"([^{}]+)\{([^{}]*)\}", "".join(kept)):
        sel = " ".join(rule.group(1).split())
        if sel.startswith("@font-face"):
            continue
        for d in re.finditer(r"([\w-]+)\s*:([^;]*)", rule.group(2)):
            prop, value = d.group(1), d.group(2)
            if prop.startswith("--ui-") or "var(--k" in value or "var(--ui-scale" in value:
                continue  # a role's own value; a size in the slide's scale
            bare = re.sub(r"/\d+(?:\.\d+)?px", "", value) if prop == "font" else value  # (a line height in px is a box's)
            bare = re.sub(r"var\([^()]*(?:\([^()]*\)[^()]*)*\)", "", bare)
            what = [w for w, hit in (
                ("colour", RAW_COLOUR.search(value)),
                ("size", (prop in ("font-size", "font") or re.fullmatch(r"border(?:-\w+)*-radius", prop)) and RAW_PX.search(bare) and not RAW_TINY.search(sel)),
                ("line", re.search(r"(?<![\d.])1px (?:solid|dashed|dotted)", bare))) if hit]
            if what and not any(re.search(p, sel) or re.search(p, prop) for p, _why in RAW_ALLOWED):
                found.append((sel, prop, "+".join(what)))
    return found


def roles():
    """No interface stylesheet names a raw colour or size where a role exists (RAW_ALLOWED above lists what may)."""
    for page in ("core", "editor", "library", "viewer"):
        for top, _dirs, files in os.walk(os.path.join(deck.APP, page)):
            for f in sorted(files):
                if f.endswith(".css"):
                    where = os.path.relpath(os.path.join(top, f), deck.APP).replace(os.sep, "/")
                    for sel, prop, what in raw_values(fixture.read(os.path.join(top, f))):
                        expect(False, f"roles: {where} {sel[-70:]} {{ {prop} }} has a raw {what}: name the role (app/core/chrome.css, docs/DESIGN-LANGUAGE.md), or add the case to RAW_ALLOWED with its reason")
    probe = [bool(raw_values(one)) for one in (".a { color: #fff; }", ".a { font-size: 13px; }", ".a { border: 1px solid var(--ui-line); }",
                                               ".a { border-radius: 4px; }", ".a { color: var(--ui-text); font: 700 var(--ui-size-label)/20px var(--ui-font); }",
                                               ".cp-square { background: #000; }", "@media print { .a { color: #000; } }", ".a { --ui-x: #fff; }",
                                               ".a { width: calc(2px * var(--k, 1)); }")]
    expect(probe == [True, True, True, True, False, False, False, False, False], f"roles: the rule reads its samples as {probe}")


def copies(lib, assets):
    """A slide's file copied (deck.copy_file, place_file): a clone where the disk can make one, a file of its own (another
    inode, one link) whose edit leaves the original, its times and mode kept. Where the clone fails (made to, below):
    copy_file and place_file give a picture a plain copy, never a link; place_file gives a heavy file (a video: not in
    git) a hard link, so it is on the disk once (DECISIONS 2026-12-01 (7), kept 2026-12-08). Returns what this disk did,
    for the line printed."""
    import fcntl  # noqa: PLC0415 (Linux and macOS: the clone's ioctl, made to fail below)
    video, picture = os.path.join(assets, "talk.mp4"), os.path.join(assets, "small.png")
    with open(picture, "wb") as f:
        f.write(fixture.png(40, 30, (10, 120, 200), noise=3))
    quote = os.path.join(lib, "slides", "tutorial", QUOTE)
    for source in (video, picture):
        os.chmod(source, 0o640)
        os.utime(source, (1_700_000_000, 1_700_000_000))
    originals = {p: open(p, "rb").read() for p in (video, picture)}
    expect(deck.is_heavy(video) and not deck.is_heavy(picture), "the video is not heavy, or the small picture is")
    cloned = deck.copy_file(video, os.path.join(lib, "copied.mp4"))
    placed = deck.place_file(video, os.path.join(quote, "talk.mp4"))
    real = fcntl.ioctl

    def refused(*_args):
        raise OSError(95, "Operation not supported")
    fcntl.ioctl = refused
    try:
        plain = deck.copy_file(video, os.path.join(lib, "plain.mp4"))
        linked = deck.place_file(video, os.path.join(quote, "linked.mp4"))
        pasted = deck.place_file(picture, os.path.join(quote, "small.png"))
    finally:
        fcntl.ioctl = real
    expect(not plain, "a copy whose clone failed says it was a clone")
    # Its own file: a clone (or, on a disk without clones, copy_file's plain copy), a plain copy, a picture placed.
    own = [os.path.join(lib, "copied.mp4"), os.path.join(lib, "plain.mp4"), pasted] + ([placed] if cloned else [])
    for copy in own:
        source = picture if copy == pasted else video
        was, now = os.stat(source), os.stat(copy)
        expect(was.st_ino != now.st_ino and now.st_nlink == 1 and open(copy, "rb").read() == originals[source]
               and int(now.st_mtime) == 1_700_000_000 and (now.st_mode & 0o777) == 0o640,
               f"a copy of a slide's file ({os.path.basename(copy)}) is not a file of its own with the original's bytes, time and mode: "
               f"inodes {was.st_ino} {now.st_ino}, links {now.st_nlink}, time {now.st_mtime}, mode {oct(now.st_mode)}")
        with open(copy, "r+b") as f:
            f.write(b"edited")
        expect(open(source, "rb").read() == originals[source], f"editing the copy {os.path.basename(copy)} changed the original")
    # A heavy file placed where the clone fails (and, on a disk without clones, every time): a hard link to the original.
    for link in [linked] + ([] if cloned else [placed]):
        expect(os.path.samefile(video, link) and os.stat(video).st_nlink >= 2,
               f"a heavy file placed where no clone can be made is not a hard link: {os.path.basename(link)}, links {os.stat(link).st_nlink}")
    for copy in own + [linked] + ([] if cloned else [placed]):
        if os.path.exists(copy):
            os.remove(copy)
    try:
        deck.copy_file(video, video)
        same = "copied"
    except shutil.SameFileError:
        same = ""
    expect(not same and open(video, "rb").read() == originals[video], "a file copied onto itself was emptied or copied")
    os.remove(picture)
    return "; copies: " + ("clones on this disk (a heavy file linked, a picture copied when the clone fails)" if cloned
                           else "plain copies and heavy files linked (this disk makes no clones)")


def notes():
    """Every version from 0.5.0 on begins its CHANGELOG section with a summary of at most 500 words and holds the rest
    under "### In detail" (scripts/release-notes.py, which folds the detail on the release page; DECISIONS 2026-12-23)."""
    import importlib.util  # noqa: PLC0415
    spec = importlib.util.spec_from_file_location("release_notes", os.path.join(deck.ROOT, "scripts", "release-notes.py"))
    made = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(made)
    wrong = made.every_summary(fixture.read(os.path.join(deck.ROOT, "CHANGELOG.md")))
    expect(not wrong, f"notes: {wrong[:3]}")
    long = "## [0.6.0] — 2027-01-01: X\n\n" + "word " * 501 + "\n\n### In detail\n\n### Added\n- a\n"
    bare = "## [0.6.0] — 2027-01-01: X\n\n### Added\n- a\n\n## [0.4.0] — 2026-12-09: Y\n\n### Added\n- a\n"
    good = "## [0.6.0] — 2027-01-01: X\n\nShort.\n\n### In detail\n\n### Added\n- a\n"
    said = [made.every_summary(text) for text in (long, bare, good)]
    expect(len(said[0]) == 1 and "501 words" in said[0][0] and len(said[1]) == 2 and all("0.6.0" in s for s in said[1]) and said[2] == [],
           f"notes: a summary too long, a section without one (an older version let be) and a good one read as {said}")
    page = made.folded(made.section(good, "0.6.0")[3])
    expect(page.startswith("<details>") and "### In detail" not in page and "### Added" in page, f"notes: the detail is not folded on the release page: {page!r}")


def main():
    layout()
    backend()
    boundary()
    styles()
    roles()
    notes()
    deck.CONFIG = os.path.join(scratch, "config", "slide-deck", "config.json")
    tool_home = deck.HOME
    timings = ""
    try:
        # ---- init: a folder outside the tool, a git repository of its own, named in the settings.
        refused = ""
        try:
            deck.library_init(os.path.join(deck.ROOT, "my-library"))
        except deck.DeckError as e:
            refused = str(e)
        expect("outside" in refused and not os.path.exists(os.path.join(deck.ROOT, "my-library")), f"a library inside the tool's folder was made: {refused!r}")
        lib = os.path.join(scratch, "slide-library")
        said = deck.library_init(lib, tutorial=True)
        expect(deck.HOME == lib and deck.is_library() and commits(lib) == 1 and json.load(open(deck.CONFIG))["library"] == lib
               and os.path.isfile(os.path.join(lib, "presentations", "tutorial", "presentation.json")) and git(lib, "status", "--porcelain").strip() == "",
               f"library init: {said}, status {git(lib, 'status', '--porcelain')!r}")
        expect(deck.thumbnails_dir().startswith(lib) and deck.exports_dir().startswith(lib) and git(lib, "check-ignore", "-q", ".cache/thumbnails/x.png") == ""
               and subprocess.run(["git", "-C", lib, "check-ignore", "-q", "exports/a.html"]).returncode == 0,
               "the picture cache or the exports are not in the library and ignored by its git")
        again = deck.library_init(lib)
        expect(commits(lib) == 1 and any("now open" in line for line in again), f"init on an existing library did more than name it: {again}")
        # config.json's keys have several writers (the library, the libraries known, the browser answer): each keeps the others'.
        deck.places.set_config({"chromium": True}, deck.CONFIG)
        deck.places.set_config({"libraries": [lib]}, deck.CONFIG)
        deck.library_init(lib)
        expect(deck.configured() == {"library": lib, "chromium": True, "libraries": [lib]} and not os.path.exists(deck.CONFIG + ".saving"),
               f"a writer of config.json dropped another's key: {deck.configured()}")

        # ---- heavy media: not in git, listed in media.json, a missing or changed one reported.
        assets = os.path.join(lib, "slides", "tutorial", OUTLINE)  # (a slide's files lie beside it in its folder)
        with open(os.path.join(assets, "talk.mp4"), "wb") as f:
            f.write(os.urandom(200_000))
        with open(os.path.join(assets, "scan.png"), "wb") as f:
            f.write(os.urandom(11 * 1048576))
        slide = f"tutorial/{OUTLINE}/slide.html"
        text = deck.read_slide(slide)
        deck.save_slide(slide, text.replace("</h2></div>", "</h2></div>\n<div class=\"el el-video\"><video data-src=\"talk.mp4\" controls></video></div>", 1), everyone=True)
        # media.json lists each content once by its sha256, with its size and the paths that hold it.
        listed = {path: entry["size"] for entry in json.load(open(os.path.join(lib, deck.MEDIA))).values() for path in entry["paths"]}
        tracked = git(lib, "ls-files").split()
        video, picture = f"slides/tutorial/{OUTLINE}/talk.mp4", f"slides/tutorial/{OUTLINE}/scan.png"
        expect(sorted(listed) == [picture, video] and listed[video] == 200_000
               and video not in tracked and picture not in tracked and "media.json" in tracked
               and f"slides/tutorial/{OUTLINE}/slide.html" in git(lib, "show", "--name-only", "--format=", "HEAD"),
               f"heavy media: media.json lists {sorted(listed)}; git tracks the video: {video in tracked}")
        expect(deck.check_library() == [], f"a library in order reports {deck.check_library()}")
        with open(os.path.join(assets, "talk.mp4"), "r+b") as f:
            f.write(b"changed")
        os.remove(os.path.join(assets, "scan.png"))
        found = deck.check_library()
        expect(any("talk.mp4 is not the file" in p for p in found) and any("scan.png is missing" in p for p in found),
               f"a changed and a missing video are reported as {found}")
        out = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "check"], capture_output=True, text=True, env=os.environ)
        expect(out.returncode == 1 and "scan.png is missing" in out.stdout, f"./slide check does not report the missing video: {out.stdout[-300:]!r}")
        with open(os.path.join(assets, "scan.png"), "wb") as f:
            f.write(os.urandom(11 * 1048576))
        deck.media_sync()
        settings = json.load(open(os.path.join(lib, "library.json")))
        settings["media"]["max_mb"] = 50
        json.dump(settings, open(os.path.join(lib, "library.json"), "w"))
        deck.media_sync()
        expect(f"/slides/tutorial/{OUTLINE}/scan.png" not in open(os.path.join(lib, ".gitignore")).read(), "raising max_mb did not let a 11 MB picture back into git")
        os.remove(os.path.join(assets, "scan.png"))
        settings["media"]["max_mb"] = 10
        json.dump(settings, open(os.path.join(lib, "library.json"), "w"))
        git(lib, "add", "-A")
        git(lib, "commit", "-q", "-m", "test: tidy")
        timings += copies(lib, assets)

        # ---- saves: since 2026-12-01 every record() is a commit of its own, never amended or squashed
        # (the editor's saves are gathered into entries by app/backend/history.py: autosave-check and history-check own that).
        deck.SESSION = "test-session"
        before = commits(lib)
        started = time.perf_counter()
        for n in range(20):
            text = deck.read_slide(slide)
            deck.save_slide(slide, text.replace("</h2>", f" {n}</h2>", 1) if n == 0 else text.replace(f" {n - 1}</h2>", f" {n}</h2>", 1), everyone=True)
        took = time.perf_counter() - started
        body = git(lib, "log", "-1", "--format=%B")
        expect(commits(lib) == before + 20 and "Slide-Deck-Saves" not in body and " 19</h2>" in deck.read_slide(slide),
               f"20 saves made {commits(lib) - before} commits, not 20; the last says {body!r}")
        # Another slide is another commit; going back to the first is again another.
        deck.save_slide(f"tutorial/{QUOTE}/slide.html", deck.read_slide(f"tutorial/{QUOTE}/slide.html") + "\n", everyone=True)
        deck.save_slide(slide, deck.read_slide(slide).replace(" 19</h2>", " 20</h2>"), everyone=True)
        expect(commits(lib) == before + 22, f"saves of two slides in turn made {commits(lib) - before - 20} commits, not 2")
        # A restored version is a commit of its own too.
        deck.save_slide(slide, deck.read_slide(slide).replace(" 20</h2>", "</h2>"), note="restored to the version of …", everyone=True)
        deck.save_slide(slide, deck.read_slide(slide) + "\n", everyone=True)
        expect(commits(lib) == before + 24, f"a restore and a save after it made {commits(lib) - before - 22} commits, not 2")
        # Outline changes to a presentation file: one commit each.
        made = commits(lib)
        for step in range(3):
            deck.record([deck.set_hidden("tutorial", slide, step % 2 == 0)], "talk: tutorial hid or showed a slide")
        expect(commits(lib) == made + 3, f"three outline changes made {commits(lib) - made} commits, not 3")
        # Another editor (another server), an old commit and a pushed commit are never amended.
        deck.SESSION = "another-session"
        deck.save_slide(slide, deck.read_slide(slide) + "\n", everyone=True)
        deck.SESSION = "test-session"
        deck.save_slide(slide, deck.read_slide(slide) + "\n", everyone=True)
        expect(commits(lib) == made + 5, "a save by another running editor was folded into this one's")
        remote = os.path.join(scratch, "remote.git")
        subprocess.run(["git", "init", "-q", "--bare", remote])
        git(lib, "remote", "add", "origin", remote)
        branch = git(lib, "rev-parse", "--abbrev-ref", "HEAD").strip()
        git(lib, "push", "-q", "-u", "origin", branch)
        pushed = git(lib, "rev-parse", "HEAD").strip()
        deck.save_slide(slide, deck.read_slide(slide) + "\n", everyone=True)
        expect(git(lib, "rev-parse", "HEAD~1").strip() == pushed and git(remote, "rev-parse", branch).strip() == pushed, "a pushed commit was amended")

        # ---- The editor beside one's own git work in the library.
        # A save commits only its own file: what is staged or changed besides stays staged or changed.
        with open(os.path.join(lib, "mine.txt"), "w", encoding="utf-8") as f:
            f.write("my own file\n")
        git(lib, "add", "mine.txt")
        with open(os.path.join(lib, "README.md"), "a", encoding="utf-8") as f:
            f.write("\nA line of my own, not committed.\n")
        deck.save_slide(slide, deck.read_slide(slide) + "\n", everyone=True)
        held = git(lib, "diff-tree", "--no-commit-id", "--name-only", "-r", "HEAD").split()
        expect(held == ["slides/" + slide] and git(lib, "diff", "--cached", "--name-only").split() == ["mine.txt"] and git(lib, "diff", "--name-only").split() == ["README.md"],
               f"a save committed {held}; staged after it {git(lib, 'diff', '--cached', '--name-only').split()}, changed {git(lib, 'diff', '--name-only').split()}")
        # One's own commit in between: the next save is a new entry, and that commit stays as it was.
        git(lib, "commit", "-q", "-m", "my own commit", "--", "mine.txt")
        own = git(lib, "rev-parse", "HEAD").strip()
        deck.save_slide(slide, deck.read_slide(slide) + "\n", everyone=True)
        expect(git(lib, "rev-parse", "HEAD~1").strip() == own and git(lib, "log", "-1", "--format=%s", own).strip() == "my own commit", "a save was folded into a commit made by hand")
        # A commit on any remote branch, not only the upstream, is never amended.
        git(lib, "push", "-q", "origin", "HEAD:refs/heads/elsewhere")
        there = git(lib, "rev-parse", "HEAD").strip()
        deck.save_slide(slide, deck.read_slide(slide) + "\n", everyone=True)
        expect(git(lib, "rev-parse", "HEAD~1").strip() == there, "a commit on a remote branch other than the upstream was amended")
        git(lib, "checkout", "-q", "--", "README.md")
        # A file changed on disk since it was read is not written over: the editor is told, with what is there now.
        disk = deck.read_slide(slide)
        try:
            deck.save_slide(slide, "<h2>Written over</h2>\n", was="<h2>What the editor read</h2>\n", everyone=True)
            told = None
        except deck.Changed as e:
            told = e.theirs
        expect(told == disk and deck.read_slide(slide) == disk, "a slide changed on disk was written over, or the editor was not given what is there")
        read_as = deck.file_stamp("tutorial")
        changed = deck.load("tutorial")
        changed["title"] = str(changed.get("title") or "") + " (changed in another window)"
        deck.record([deck.save("tutorial", changed)], "talk: tutorial renamed, as if in another window")
        try:
            deck.set_outline("tutorial", deck.load("tutorial")["outline"][:1], basis=read_as)
            refused = ""
        except deck.Changed as e:
            refused = str(e)
        expect("changed on disk" in refused and len(deck.load("tutorial")["outline"]) > 1, f"an outline made from an older presentation file was written: {refused!r}")
        # Half-done git work (a merge, a rebase…): nothing is recorded, and git says why.
        marker = git(lib, "rev-parse", "--git-path", "MERGE_HEAD").strip()
        marker = marker if os.path.isabs(marker) else os.path.join(lib, marker)
        with open(marker, "w", encoding="utf-8") as f:
            f.write(git(lib, "rev-parse", "HEAD"))
        n = commits(lib)
        with open(deck.slide_path(slide), "a", encoding="utf-8") as f:
            f.write("\n")
        why = deck.record([deck.slide_path(slide)], "slide: during a merge")
        busy = deck.git_busy(lib)
        os.remove(marker)
        expect("a merge is in progress" in why and "a merge is in progress" in busy and commits(lib) == n, f"during a merge the editor recorded {commits(lib) - n} commit(s): {why!r}")
        expect(deck.record([deck.slide_path(slide)], "slide: after the merge") == "" and commits(lib) == n + 1 and git(lib, "rev-parse", "--abbrev-ref", "HEAD").strip() == branch,
               "after the merge the change was not recorded, or the branch changed")
        deck.SESSION = None
        timings += f"; {took * 1000 / 20:.0f} ms a save"

        # ---- adopt: a talk moves from a copy of the tool's repository into the library, with history.
        tool = os.path.join(scratch, "tool")
        subprocess.run(["git", "clone", "-q", "--no-local", deck.ROOT, tool], check=True)
        # The tool comes with nothing but its tutorial: the copy is given a talk of someone's own, with a history of two commits.
        # (in the forms of today: a folder per slide with its id, a folder per presentation naming slides by id)
        os.makedirs(os.path.join(tool, "slides", "mine", "mine-only"))
        os.makedirs(os.path.join(tool, "presentations", "mine"))
        with open(os.path.join(tool, "slides", "mine", "mine-only", "slide.html"), "w") as f:
            f.write('<section id="mine-only">\n<div class="el el-text"><h2>Mine</h2></div>\n</section>\n')
        with open(os.path.join(tool, "presentations", "mine", "presentation.json"), "w") as f:
            json.dump({"id": "mine-talk", "title": "Mine", "outline": [{"slide": "mine-only"}]}, f)
        git(tool, "add", "-A")
        git(tool, "commit", "-q", "-m", "mine: made")
        with open(os.path.join(tool, "slides", "mine", "mine-only", "slide.html"), "w") as f:
            f.write('<section id="mine-only">\n<div class="el el-text"><h2>Mine</h2></div>\n<div class="el el-text"><p>More.</p></div>\n</section>\n')
        git(tool, "commit", "-q", "-am", "mine: changed")
        own_talks = sorted(name for name in os.listdir(os.path.join(tool, "presentations")) if name not in deck.EXAMPLES)
        root = deck.ROOT
        deck.ROOT = tool
        try:
            dry = deck.library_adopt(dry=True)
            expect(git(tool, "status", "--porcelain").strip() == "" and any("dry run" in line for line in dry), f"a dry run changed something: {dry}")
            started = time.perf_counter()
            said = deck.library_adopt()
            took = time.perf_counter() - started
        finally:
            deck.ROOT = root
        expect(own_talks == ["mine"], f"the tool's copy holds the talks {own_talks}, not only the one made for this check")
        if own_talks:
            first = own_talks[0]
            try:
                moved = [s for s in deck.slide_files(first)]
            except deck.DeckError as e:  # (the presentation did not come along)
                moved = []
                expect(False, f"adopt left the presentation {first} behind: {e}")
            follow = git(lib, "log", "--follow", "--format=%s", "--", "slides/" + moved[-1]).splitlines() if moved else []
            expect(all(os.path.isfile(os.path.join(lib, "slides", s)) for s in moved) and not os.path.exists(os.path.join(tool, "presentations", first))
                   and git(tool, "log", "-1", "--format=%s").startswith("Move") and len(follow) >= 2 and deck.check(first) == [],
                   f"adopt: {said}; in the library the history of {moved[-1] if moved else '?'} is {follow[:4]}")
            expect(os.path.isfile(os.path.join(tool, "presentations", "tutorial", "presentation.json")) and os.path.isdir(os.path.join(tool, "slides", "tutorial")),
                   "adopt moved the demo too")
            timings += f"; adopt moved {', '.join(own_talks)} with {len(follow)} commits of one slide's history in {took:.1f} s"
        again = ""
        try:
            deck.ROOT = tool
            again = " ".join(deck.library_adopt())
        except deck.DeckError as e:
            again = str(e)
        finally:
            deck.ROOT = root
        expect("nothing to move" in again, f"adopt a second time: {again!r}")

        # ---- the tool's own repository is never synced (2026-12-05): with no library set a clone opens its own
        # folder, and the watcher fetched, pulled and pushed the branch a developer had checked out. The copy's
        # upstream here is a bare repository in the scratch folder, so that a regression pushes there and nowhere else.
        import sync
        bare = os.path.join(scratch, "tool-upstream.git")
        subprocess.run(["git", "init", "-q", "--bare", bare], check=True)
        git(tool, "remote", "set-url", "origin", bare)
        branch = git(tool, "rev-parse", "--abbrev-ref", "HEAD").strip()
        git(tool, "push", "-q", "-u", "origin", f"HEAD:refs/heads/{branch}")
        with open(os.path.join(tool, "README.md"), "a") as f:
            f.write("\na developer's work, not pushed\n")
        git(tool, "commit", "-q", "-am", "a developer's commit")
        there = git(bare, "rev-parse", f"refs/heads/{branch}").strip()
        fetched = os.path.join(tool, ".git", "FETCH_HEAD")
        seen = os.path.getmtime(fetched) if os.path.isfile(fetched) else 0
        deck.ROOT = deck.HOME = tool
        try:
            said = sync.tick(now=time.time() + 3600)
            state = sync.status()
            asked = [sync.set_upstream(bare), sync.push(), sync.pull(), sync.fetch()]
        finally:
            deck.ROOT, deck.HOME = root, lib
        expect(git(bare, "rev-parse", f"refs/heads/{branch}").strip() == there and (os.path.getmtime(fetched) if os.path.isfile(fetched) else 0) == seen,
               f"the tool's own repository was synced: the watcher said {said!r}, the upstream moved or was fetched")
        expect(state["own"] and not state["upstream"] and not state["url"] and not any(a["ok"] for a in asked) and "never syncs" in asked[0]["error"],
               f"the tool's own repository: status {state}, set, push, pull and fetch answered {asked}")
        expect(sync.own() is False and sync.status()["own"] == "", "a library of one's own is taken for the tool's repository")

        # ---- a pull or a resolve never puts changes that are not yet a version (Manual history, a file edited by hand)
        # into git's stash, nor loses them (2026-12-05): with --autostash a change on a line the upstream changed too
        # went into the stash with conflict marks left in the file, and the pull said it went well.
        def synced(name, conflict):
            """A library with an upstream that has one commit more (b.txt's first line; a.txt's too when `conflict`,
            against a commit of its own here); fetched, so the pull or resolve is what is tried."""
            here, up, other = (os.path.join(scratch, f"{name}-{part}") for part in ("lib", "up.git", "other"))
            subprocess.run(["git", "init", "-q", "--bare", up], check=True)
            subprocess.run(["git", "clone", "-q", up, here], check=True, capture_output=True)
            for f in ("a.txt", "b.txt", "c.txt"):
                with open(os.path.join(here, f), "w") as out:
                    out.write(f"{f} 1\n{f} 2\n")
            git(here, "add", "-A")
            git(here, "commit", "-q", "-m", "start")
            git(here, "push", "-q", "-u", "origin", "HEAD")
            subprocess.run(["git", "clone", "-q", up, other], check=True, capture_output=True)
            for f in ("b.txt", "a.txt") if conflict else ("b.txt",):
                with open(os.path.join(other, f), "w") as out:
                    out.write(f"{f} theirs\n{f} 2\n")
            git(other, "commit", "-q", "-am", "theirs")
            git(other, "push", "-q")
            if conflict:
                with open(os.path.join(here, "a.txt"), "w") as out:
                    out.write("a.txt mine\na.txt 2\n")
                git(here, "commit", "-q", "-am", "mine")
            return here

        def unsaved(here, texts):
            for f, text in texts.items():
                with open(os.path.join(here, f), "w") as out:
                    out.write(text)
            return lambda: (all(open(os.path.join(here, f)).read() == text for f, text in texts.items())
                            and git(here, "stash", "list") == "" and not deck.git_busy(here))
        same_line = {"b.txt": "b.txt unsaved\nb.txt 2\n"}  # (the upstream's line: put back from a stash, it conflicts)
        elsewhere = {"c.txt": "c.txt 1\nc.txt unsaved\n", "new.txt": "not in git\n"}
        deck.HOME = synced("pull", conflict=False)
        try:
            kept = unsaved(deck.HOME, same_line)
            head = git(deck.HOME, "rev-parse", "HEAD")
            said = sync.pull()
            expect(not said["ok"] and "not yet a version" in said["error"] and kept() and git(deck.HOME, "rev-parse", "HEAD") == head,
                   f"a pull with an unsaved change in a file the upstream changed: {said}, kept {kept()}, stash {git(deck.HOME, 'stash', 'list')!r}")
            os.remove(os.path.join(deck.HOME, "b.txt"))
            git(deck.HOME, "checkout", "-q", "--", "b.txt")
            kept = unsaved(deck.HOME, elsewhere)
            said = sync.pull()
            expect(said["ok"] and kept() and git(deck.HOME, "rev-parse", "HEAD") == git(deck.HOME, "rev-parse", "@{u}"),
                   f"a pull with unsaved changes in other files: {said}, kept {kept()}, stash {git(deck.HOME, 'stash', 'list')!r}")
            deck.HOME = synced("resolve", conflict=True)
            sync.STATE.update(paused=False, conflict=None, error="")
            paused = sync.pull()
            kept = unsaved(deck.HOME, same_line)
            said = sync.resolve({"a.txt": "theirs"})
            expect(paused.get("conflict") and not said["ok"] and "not yet a version" in said["error"] and kept(),
                   f"a resolve with an unsaved change in a file the upstream changed: {said}, kept {kept()}, stash {git(deck.HOME, 'stash', 'list')!r}")
            os.remove(os.path.join(deck.HOME, "b.txt"))
            git(deck.HOME, "checkout", "-q", "--", "b.txt")
            kept = unsaved(deck.HOME, elsewhere)
            # The commit fails, and so does the first abort: another git holds the index a moment.
            real, calls = sync.git, []

            def held(*arguments, **options):
                calls.append(arguments[0])
                if arguments[0] == "commit" or calls[-2:] == ["commit", "merge"]:
                    lock = os.path.join(deck.HOME, ".git", "index.lock")
                    open(lock, "w").close()
                    try:
                        return real(*arguments, **options)
                    finally:
                        os.remove(lock)
                return real(*arguments, **options)
            sync.git = held
            try:
                failed = sync.resolve({"a.txt": "theirs"})
            finally:
                sync.git = real
            expect(not failed["ok"] and "try again" in failed["error"] and kept() and sync.STATE["paused"],
                   f"a resolve whose commit failed: {failed}, kept {kept()}, busy {deck.git_busy(deck.HOME)!r}, stash {git(deck.HOME, 'stash', 'list')!r}")
            said = sync.resolve({"a.txt": "theirs"})
            expect(said["ok"] and kept() and open(os.path.join(deck.HOME, "a.txt")).read() == "a.txt theirs\na.txt 2\n",
                   f"a resolve with unsaved changes in other files: {said}, kept {kept()}, stash {git(deck.HOME, 'stash', 'list')!r}")

            # ---- a refused pull rests the watcher (2026-12-05): it fetched and was refused every 5 seconds. Ahead (a
            # version to push) and behind, an unsaved change in the file the upstream changed: no fetch again until
            # something here changes, a button is pressed, or the interval has passed; the reason still said.
            deck.HOME = synced("rest", conflict=False)
            sync.STATE.update(paused=False, conflict=None, error="", resting=None)
            with open(os.path.join(deck.HOME, "c.txt"), "a") as out:
                out.write("c.txt mine\n")
            git(deck.HOME, "commit", "-q", "-am", "mine, to push")
            unsaved(deck.HOME, same_line)
            fetches = []

            def counted(*arguments, **options):
                fetches.extend(arguments[:1] if arguments[0] == "fetch" else [])
                return real(*arguments, **options)

            def ticks(*at):
                """[(fetches, the error the panel shows)] for a tick at each time."""
                done = []
                for t in at:
                    del fetches[:]
                    sync.tick(now=t)
                    done.append((len(fetches), sync.STATE["error"]))
                return done
            start = time.time() + sync.PUSH_DELAY + 30
            interval = sync.settings()["interval"] * 60
            sync.git = counted
            try:
                first = ticks(start)
                resting = ticks(start + 5, start + 10, start + 15)
                del fetches[:]
                asked = sync.pull()
                asked = (len(fetches), asked)
                again = ticks(start + 20, start + 25)  # (Pull woke it: one more try at the next tick, then resting again)
                later = ticks(start + 20 + interval + 1, start + 20 + interval + 6)
                os.remove(os.path.join(deck.HOME, "b.txt"))
                git(deck.HOME, "checkout", "-q", "--", "b.txt")
                undone = ticks(start + 20 + interval + 11)
                # A push the upstream refuses (a hook there), and then an upstream that cannot be reached: one try, then rest.
                bare = git(deck.HOME, "remote", "get-url", "origin").strip()
                hook = os.path.join(bare, "hooks", "pre-receive")
                os.makedirs(os.path.dirname(hook), exist_ok=True)
                with open(hook, "w") as out:
                    out.write("#!/bin/sh\nexit 1\n")
                os.chmod(hook, 0o755)
                with open(os.path.join(deck.HOME, "c.txt"), "a") as out:
                    out.write("more of mine\n")
                git(deck.HOME, "commit", "-q", "-am", "mine, refused there")
                late = start + 20 + 2 * interval
                pushing = ticks(late, late + 5, late + 10)
                os.remove(hook)
                git(deck.HOME, "remote", "set-url", "origin", bare + "-gone")
                gone = ticks(late + interval + 1, late + interval + 6)
                git(deck.HOME, "remote", "set-url", "origin", bare)
                back = ticks(late + 2 * interval + 2)
            finally:
                sync.git = real
            expect(pushing[0][0] and pushing[0][1] and pushing[1] == (0, pushing[0][1]) and pushing[2][0] == 0,
                   f"a push the upstream refuses is tried once, then the watcher rests with the reason said: {pushing}")
            expect(gone[0][0] and gone[0][1] and gone[1] == (0, gone[0][1]), f"an upstream that cannot be reached is tried once, then rested from: {gone}")
            there = git(bare, "rev-parse", "HEAD").strip()
            expect(back[0][0] and back[0][1] == "" and sync.STATE["resting"] is None and there == git(deck.HOME, "rev-parse", "HEAD").strip(),
                   f"reached again after the interval: fetched, pushed, nothing said: {back}, there {there[:8]}")
            refused = lambda said: "not yet a version" in said[1]  # noqa: E731
            expect(first[0][0] and refused(first[0]), f"the first tick fetches and is refused: {first}")
            expect(all(n == 0 and "not yet a version" in error for n, error in resting),
                   f"ticks at the same state rest, no fetch, with the reason still said: {resting}")
            expect(asked[0] and not asked[1]["ok"] and "not yet a version" in asked[1]["error"],
                   f"Pull pressed while resting tries at once: {asked}")
            expect(again[0][0] and again[1][0] == 0, f"after Pull, the next tick tries once, then rests: {again}")
            expect(later[0][0] and later[1][0] == 0 and refused(later[1]), f"a tick after the interval fetches once more, then rests: {later}")
            behind = git(deck.HOME, "rev-list", "--count", "HEAD..@{u}").strip()
            expect(undone[0][0] and behind == "0" and sync.STATE["resting"] is None and sync.STATE["error"] == "",
                   f"the unsaved change undone, a tick fetches and pulls: {undone}, behind {behind}, error {sync.STATE['error']!r}")
        finally:
            sync.STATE.update(paused=False, conflict=None, error="")
            deck.HOME = lib
    finally:
        deck.HOME = tool_home
        shutil.rmtree(scratch, ignore_errors=True)
    if timings:
        print("  repo: in temporary folders" + timings)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
