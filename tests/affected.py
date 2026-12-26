#!/usr/bin/env python3
"""Which checks a change can touch: the map behind `suite.py --tier affected` (and `./slide check --affected`).

It is worked out from the code each time it is asked (about a second; nothing generated, so nothing goes stale):
- Python: each check's script and what it imports, followed (ast: `import`, `from … import`, relative imports, a
  package's modules named as strings for importlib), the project's scripts it runs by name ("deck.py",
  "thumbnails.py", the root `slide`), and the files and folders it names (a "file.ext" string, an os.path.join of
  constant parts, a "/core/x.js" address). A docstring names nothing.
- Pages: a check opens the pages its text names (`/editor/`, `/presentations/…`, `/presenter/`, `/handout/`, `file://`
  for an exported file, the library at `/`); a page loads its own folder (app/editor/, app/library/, app/viewer/) and
  the shared app/core/ and app/theme/ (CLAUDE.md: no page loads another's files). A check that goes to an address
  held in a variable opens every page. Of a page's files a check gets those its browser fetched in its last run by
  the suite (out/loads.json), when that record can be trusted: the run passed, it is dated, and the check's script and
  its own helpers have not changed since. A file no record knows, and a check without such a record, fall back on the
  whole page. So a viewer file selects the checks that present or read, not every check that opens the editor.
- GATES, the hand-written remainder: code behind a door most checks never open. An edge inside a gated function
  (deck.py's command line, the server's converters, the picture drawer, …) counts for a check only when the check's
  own text (or a helper of its own) shows it goes through that door. Each gate says why.

What selects everything: EVERYTHING (the suite itself), and a changed file of the tool's code (CODE) that no check is
found to read. A Markdown or other file outside the code selects the checks that name it and DOCS. A check's own
script selects that check. The worker records the tool's files each browser check fetched (out/loads.json); after a
run the suite says when a check fetched a file this map does not give it, and affected-check fails on it.

usage: affected.py [FILE ...] [--since REF]   (the checks each file selects, and why; default: the changes since REF)
"""
import ast
import functools
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))
TESTS = os.path.join(ROOT, "tests")
PAGES = {"library": "app/library/", "editor": "app/editor/", "viewer": "app/viewer/"}
SHARED = ("app/core/", "app/theme/")  # loaded by every page
EMBEDS = {"editor": {"viewer"}}  # a page that shows another in frames: the editor's preview, Used in, a slide shown in a slide
CODE = ("app/", "format/", "templates/", "scripts/", "tests/", "slide", "run", "install", "uninstall")
EVERYTHING = {"tests/suite.py": "the suite itself: how every check is run"}
ONLY = {"tests/affected.py": ("affected",),  # this map: it changes which checks run, never how one runs
        "app/backend/slot.py": ("slot",),
        "tests/progress.py": ("progress", "slot"),  # (the suite's progress line: what is printed while it runs, never what a check does; slot runs the suite)
        "scripts/readme-shots.py": ("repo", "docs"),  # (takes the README's pictures: no check runs it, and it changes none)
        "app/cli/launcher.py": ("package",), "app/cli/desktop.py": ("package",), "scripts/package.py": ("package",)}  # the machine's slots: when a run starts and its line in out/TEST-TIME.md, never what a check does
EXAMPLES = ("slides/", "presentations/")  # the tool's two example presentations (browser-check walks them)
DOCS = ("repo", "docs")  # what a change outside the code runs at least: the repository's own checks
PY_ROOTS = ("app/backend", "tests", "scripts", "format", "app")  # where `import x` is found: the tool's own, the checks' helpers, format/x.py, app/x/ (a package)
WORDS = {  # the root's entry points, run by name: what each one runs
    "slide": "app/cli/main.py", "run": "app/backend/serve.py",
}

# The doors. "in": the file; "function": the def the edge is inside (any level); "to": only edges to this file;
# "when": what in a check's own text (or a helper of its own, not the shared deck/serve/fixture) shows it goes through.
# (Words in code only: a check's comments and docstrings are left out, and a sentence it prints says nothing.)
CLI = r"deck\.py|deck\.main\(|ROOT, ['\"]slide['\"]\)|cli/main\.py"
GATES = [
    {"in": "app/backend/deck.py", "function": "main", "when": CLI + r"|/api/export|export\.js|SlideExport|exportDialog|\.ex-dialog",
     "draws": {"viewer"},
     "why": "deck.py's command line (./slide new, export, import, validate, shot, fonts …): a check that runs it, or the "
            "server's /api/export (the page's Export and Print dialog), which runs deck.py export; shot and the PDF draw the viewer"},
    {"in": "app/backend/routes/convert.py", "function": "converters",
     "when": r"/api/(?:convert|measure)|convert\.js|SlideConvert|importFile|importChosen|set_input_files|filechooser|\?measure|\.pptx['\"]|\.tex['\"]",
     "draws": {"viewer"},
     "why": "the server's converters (app/convert/), behind /api/convert (core/convert.js: a file imported, Download as) "
            "and /api/measure (the viewer's measuring page)"},
    {"in": "app/backend/pictures.py", "function": "drawer", "when": r"thumb|/api/pictures|SLIDE_THUMBS", "pages": {"library"}, "draws": {"viewer"},
     "why": "the server's picture drawer (app/backend/thumbnails.py, the viewer in a browser of its own): pictures, the library page"},
    # app/convert/'s front loads a reader or a writer by its format's name (its table, importlib): each one only for a
    # check that asks for that format (an HTML export, the most common, loads none of them).
    *({"in": "app/convert/__init__.py", "function": None, "to": f"app/convert/{module}.py", "when": when,
       "why": f"app/convert/{module}.py, loaded by the converters' front for {what}"}
      for module, when, what in (
          ("beamer_out", r"[Bb]eamer|\.tex['\"]", "a Beamer file"), ("beamer_in", r"[Bb]eamer|\.tex['\"]", "a Beamer file"),
          ("pptx_out", r"pptx|PowerPoint", "a PowerPoint file"), ("pptx_in", r"pptx|PowerPoint", "a PowerPoint file"),
          ("deck_in", r"pptx|PowerPoint|[Bb]eamer|\.tex['\"]|deck_in|/api/measure|\?measure", "any other format (the model from a presentation)"),
          ("deck_out", r"pptx|PowerPoint|[Bb]eamer|\.tex['\"]|deck_out|import", "an import (the model written as a presentation)"))),
    {"in": "app/backend/serve.py", "function": "main", "to": "app/backend/fetch-vendor.py", "when": r"fetch-vendor",
     "why": "fetching vendor/ when it is missing, never in a check"},
    {"in": "tests/fixture.py", "function": "examples_copy", "when": r"examples_copy",
     "why": "a copy of the tool's examples, for the checks that ask for one"},
    {"in": "tests/fixture.py", "function": "serve", "when": r"session\(|Session\(|\bserve\(",
     "why": "the server, for the checks that start one"},
]
HUBS = ("tests/fixture.py", "app/backend/serve.py", "app/backend/deck.py")  # shared: their text says nothing of one check

# The pages, in a check's code (comments and docstrings left out; quotes either kind).
EDITOR = r"editor/"
VIEWER = r"(?:presentations|presenter|handout)/|file://"
LIBRARY = (r"(?:goto\(|url=)f?['\"]/['\"#?]|base\b[^\n,]{0,12}?\+\s*['\"]/['\"#?]?['\"]?\s*\)|\{(?:s\.)?base\}/?['\"#?]"
           r"|goto\((?:s\.)?base(?:\.rstrip\([^)]*\))?\s*\)|/library/")
# A check with a browser of its own (a session has one unless it says browser=False).
BROWSER = r"\bgoto\(|\burl=|sync_playwright|new_page\(|\.launch\(|session\((?![^)]*browser=False)"
# An address held in a variable (goto(url), goto(base + where)): every page.
VARIABLE = r"\bgoto\((?!['\"]|f['\"]|(?:s\.)?base\b)|\bgoto\((?:s\.)?base\s*\+\s*(?!['\"]|f['\"])"


def git(*args):
    return subprocess.run(["git", "-C", ROOT, *args], capture_output=True, text=True).stdout


@functools.lru_cache(maxsize=None)
def tracked():
    """The repository's files (and the new ones not ignored), as paths from the root with /."""
    return sorted(set(git("ls-files", "-z").split("\0") + git("ls-files", "-z", "--others", "--exclude-standard").split("\0")) - {""})


@functools.lru_cache(maxsize=None)
def by_name():
    named = {}
    for f in tracked():
        named.setdefault(os.path.basename(f), []).append(f)
    return named


def under(folder):
    folder = folder.rstrip("/") + "/"
    return [f for f in tracked() if f.startswith(folder)]


@functools.lru_cache(maxsize=None)
def text(rel):
    try:
        with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
            return f.read()
    except (OSError, UnicodeDecodeError):
        return ""


def docstringless(body):
    return body[1:] if body and isinstance(body[0], ast.Expr) and isinstance(getattr(body[0], "value", None), ast.Constant) else body


@functools.lru_cache(maxsize=None)
def code(rel):
    """A Python file's code without its comments and docstrings (what it does, not what it says), else its text."""
    try:
        tree = ast.parse(text(rel))
    except SyntaxError:
        return text(rel)
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            node.body = docstringless(node.body) or [ast.Pass()]
    return ast.unparse(tree)


def module_file(name, here=None, level=0):
    """The project's file for a module name (a.b), or None: PY_ROOTS (app/ a package), or relative to `here`."""
    parts = name.split(".") if name else []
    if level:
        base = os.path.dirname(here)
        for _ in range(level - 1):
            base = os.path.dirname(base)
        roots = [base]
    else:
        roots = PY_ROOTS
    for root in roots:
        stem = "/".join([root, *parts]) if parts else root
        for candidate in (stem + ".py", stem + "/__init__.py"):
            if os.path.isfile(os.path.join(ROOT, candidate)):
                return candidate
    return None


def named_paths(value, path=False, here=None):
    """The tracked files a string constant names: a path from the root or from app/ (with a / in it, or `path`: the
    constant parts of an os.path.join from the tool's folder, or from `here`, the file's own folder), an address
    /core/…, a file's own name with an extension (every file of that name, unless the name is a common one: slide.html,
    README.md …)."""
    value = value.strip()
    if not value or len(value) > 200 or "\n" in value:
        return []
    found = []
    clean = re.split(r"[*?{\[]", value.split("?")[0].split("#")[0], maxsplit=1)[0].strip("/")
    if value.startswith("/") and not re.search(r"\.\w{1,6}$", clean):
        return []  # (an address of a page or a folder, /editor/: what it loads is the page's)
    if clean and ("/" in value or path):
        for candidate in (clean, "app/" + clean) + ((here + "/" + clean,) if here else ()):
            if candidate in by_name().get(os.path.basename(candidate), []):
                found.append(candidate)
            elif candidate.count("/") >= 1 and os.path.isdir(os.path.join(ROOT, candidate)) and not candidate.startswith("app/app") \
                    and candidate not in PY_ROOTS:
                found += under(candidate)  # (a folder two deep or more: one at the top, "slides/", "format", is a root, not a read;
                # nor is a folder put on the import path, app/backend/: what is imported from it is followed)
    if re.fullmatch(r"[\w.+-]+\.\w{1,6}", value):
        same = [f for f in by_name().get(value, []) if "/" not in f or (f.startswith(NAMED) and not f.startswith("format/examples/"))
                or (f.startswith("tests/") and f.count("/") == 1 and f.endswith(".py"))]
        found += same if len(same) <= COMMON else []
    return found


COMMON = 2  # a file's name that more files have than this is a kind of file (slide.html, README.md), not one file
NAMED = ("app/", "scripts/", "format/", "templates/")  # where a file's bare name is looked for (not slides or test data),
# and tests/'s own Python (the checks and their helpers, not the test data beside them)
TOOL = re.compile(r"ROOT|APP|SCRIPTS|__file__|HERE|TOOL")  # an os.path.join from the tool's own folder


@functools.lru_cache(maxsize=None)
def edges(rel):
    """What one Python file reaches: [(the defs it is inside, the file reached)], imports, scripts and files named."""
    try:
        tree = ast.parse(text(rel))
    except SyntaxError:
        return []
    found = []

    def add(stack, files):
        found.extend((stack, f) for f in files if f and f != rel)

    siblings = {}
    if rel.endswith("__init__.py"):  # (a package that imports its modules by name: importlib)
        folder = os.path.dirname(rel)
        siblings = {os.path.basename(f)[:-3]: f for f in under(folder) if f.endswith(".py") and f.count("/") == folder.count("/") + 1}

    def visit(node, stack):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            stack = stack + (node.name,)
            for child in [*node.decorator_list, *docstringless(node.body)] + (list(node.args.defaults) if hasattr(node, "args") else []):
                visit(child, stack)
            return
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr in ("insert", "append") \
                and ast.unparse(node.func.value) == "sys.path":
            return  # (a folder put on the import path is not read: what is imported from it is)
        if isinstance(node, ast.Compare) and any(ast.unparse(c) == "sys.path" for c in node.comparators):
            return
        if isinstance(node, ast.Import):
            add(stack, [module_file(a.name) for a in node.names])
        elif isinstance(node, ast.ImportFrom):
            base = module_file(node.module or "", rel, node.level)
            add(stack, [base])
            for a in node.names:
                add(stack, [module_file(((node.module or "") + "." + a.name).lstrip("."), rel, node.level)])
        elif isinstance(node, ast.Constant) and isinstance(node.value, str):
            add(stack, named_paths(node.value, here=os.path.dirname(rel)))
            if node.value in siblings:
                add(stack, [siblings[node.value]])
        elif joined(node) is not None:
            add(stack, named_paths(joined(node), path=True, here=os.path.dirname(rel)))
        for child in ast.iter_child_nodes(node):
            visit(child, stack)

    folders = {}  # a name given a folder of the tool's: fmt = os.path.join(deck.ROOT, "format")

    def joined(node):
        """The tool's path an os.path.join of constant parts names (from the tool's folder or a name above), or None."""
        if not (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "join" and node.args):
            return None
        base = ast.unparse(node.args[0])
        prefix = folders.get(base, "" if TOOL.search(base) else None)
        if prefix is None:
            return None
        consts = []
        for arg in node.args[1:]:
            if not (isinstance(arg, ast.Constant) and isinstance(arg.value, str)):
                break
            consts.append(arg.value)
        return "/".join([p for p in (prefix, *consts) if p]) if consts else None

    for _ in range(2):  # (a name defined from another)
        for node in ast.walk(tree):
            if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name) and joined(node.value):
                folders[node.targets[0].id] = joined(node.value)
    for node in docstringless(tree.body):
        visit(node, ())
    return found


def prose(rel):
    return rel.endswith((".md", ".txt")) or rel.startswith(("docs/", "plugin/"))


def gated(rel, stack, target):
    """The gate an edge is behind, or None."""
    for gate in GATES:
        if gate["in"] == rel and (gate["function"] is None or gate["function"] in stack) and gate.get("to", target) == target:
            return gate
    return None


def closure(start, opened=frozenset(), barrier=frozenset(), mute=None):
    """Every file reached from `start`, with the gates in `opened` (their index) open; a file in `barrier` is not
    followed; from a file in `mute` (None: every file) an edge to prose or to the root's entry points is not followed."""
    seen, todo = set(), list(start)
    while todo:
        rel = todo.pop()
        if rel in seen:
            continue
        seen.add(rel)
        if rel in barrier:
            continue
        if rel in WORDS:
            todo.append(WORDS[rel])
        if rel.endswith(".py"):
            for stack, target in edges(rel):
                if rel in ("app/backend/deck.py", "app/backend/serve.py") and target.startswith(EXAMPLES):
                    continue  # (the tool's examples, read by the model only when they are the open library: never in a check's copy)
                if target in EVERYTHING or target in ONLY:
                    continue  # (the suite and this map: their own rules say what they select)
                if (prose(target) or target in ENTRIES) and (mute is None or rel in mute):
                    continue  # (the shared code names them in help texts and the Chat panel's prompt: it does not read or run them)
                if target.startswith(tuple(PAGES.values())) and (mute is None or rel in mute):
                    continue  # (the server serves a page's files to the browser that opens it: the pages below say which)
                gate = gated(rel, stack, target)
                if gate is None or GATES.index(gate) in opened:
                    todo.append(target)
        elif rel in ENTRIES:
            todo += [f for f in re.findall(r"(?:scripts|app)/[\w/.-]+\.py", text(rel)) if f in tracked()]
    return seen


ENTRIES = ("slide", "run", "install", "uninstall")  # the root's commands


@functools.lru_cache(maxsize=None)
def hubs():
    """The shared code (deck, serve, fixture and what they import, every door shut): what it says is no sign of what one
    check does."""
    return frozenset(closure(HUBS))


LOADS = os.path.join(ROOT, "out", "loads.json")  # what each browser check fetched in its last run by the suite
WHEN = "@when"  # in it: {check: the time of that run}, only for a run that passed


@functools.lru_cache(maxsize=None)
def record():
    """The fetch record: {check: the files fetched}, {check: when}, and every file some check fetched."""
    try:
        with open(LOADS, encoding="utf-8") as f:
            loads = json.load(f)
    except (OSError, ValueError):
        return {}, {}, frozenset()
    when = loads.pop(WHEN, {}) if isinstance(loads, dict) else {}
    loads = {c: frozenset(files) for c, files in loads.items()} if isinstance(loads, dict) else {}
    return loads, when, frozenset(f for files in loads.values() for f in files)


@functools.lru_cache(maxsize=None)
def later():
    """When each file of the checks was last changed, for those changed since the oldest dated record: {file: time}
    (a file changed and not committed, or new: now)."""
    when = record()[1]
    if not when:
        return {}
    out, at = {}, None
    for line in git("log", f"--since=@{min(when.values()) - 1}", "--format=@%ct", "--name-only", "--", "tests").splitlines():
        if line.startswith("@"):
            at = int(line[1:])
        elif line.strip() and at is not None:
            out.setdefault(line.strip(), at)  # (newest first: the first time seen is the last change)
    for line in git("status", "--porcelain", "--", "tests").splitlines():
        out[line[3:].split(" -> ")[-1].strip().strip('"')] = float("inf")
    return out


def fetched(check, own):
    """What the check's browser fetched in its last run, when that record can be trusted: the run passed and is dated,
    and neither the check's script nor a helper of its own (`own`) has changed since. Else None: the whole page."""
    loads, when, _known = record()
    if check not in loads or check not in when:
        return None
    if any(later().get(f, 0) >= when[check] for f in own):
        return None
    return loads[check]


def pages_in(words):
    """The pages a check's code goes to (none without a browser of its own)."""
    if not re.search(BROWSER, words):
        return set()
    if re.search(VARIABLE, words):
        return set(PAGES)
    found = set()
    if re.search(EDITOR, words):
        found.add("editor")
    if re.search(VIEWER, words):
        found.add("viewer")
    if re.search(LIBRARY, words):
        found.add("library")
    return found


@functools.lru_cache(maxsize=None)
def reads(check):
    """What one check (its short name: "tables", "browser:pitch") reads: {file: why}, and the pages it opens."""
    script = f"tests/{check.split(':')[0]}-check.py"
    # Its own text: the script and its own helpers (what it reaches with every door shut, the shared code left out).
    own = [f for f in sorted(closure([script], barrier=hubs(), mute=frozenset()) - hubs()) if f.endswith(".py") or f in ENTRIES]
    # (what it does: its script and its helpers, and the tool's own Python it reaches past the shared code; the tool's own modules it imports, app/convert/ …, are not
    # its doing: pdf_out.py's browser opens a page only when a PDF is made)
    # (and a script it runs by name, fetch-vendor.py, is not its doing either: a helper is a module it can import)
    words = "\n".join(code(f) if f.endswith(".py") else text(f) for f in own
                      if f == script or (f.startswith(("tests/", "app/backend/", "scripts/")) and f.endswith(".py") and "-" not in os.path.basename(f)))
    pages = pages_in(words)
    opened = frozenset(i for i, gate in enumerate(GATES) if re.search(gate["when"], words) or pages & gate.get("pages", set()))
    files = closure([script], opened, mute=hubs())
    for i in opened:  # (a door that draws, in a file it reaches: the viewer in a browser of the tool's own)
        if GATES[i]["in"] in files:
            pages |= GATES[i].get("draws", set())
    pages |= {shown for page in pages for shown in EMBEDS.get(page, ())}
    got = {f: "imports or runs it" if f.endswith(".py") else "names it" for f in files}
    # A page's files are narrowed by the record of the check's last run: a file that some check fetched then and
    # this one did not (the viewer's files for a check that never presents, a panel's script fetched when it opens) is
    # not this check's. A file no record knows (new since), a check without a trusted record: the whole page, as before.
    seen, known = fetched(check, own), record()[2]
    for page in sorted(pages):
        for f in under(PAGES[page]) + [f for folder in SHARED for f in under(folder)]:
            if seen is not None and f in known and f not in seen and f not in got:
                continue
            got.setdefault(f, f"opens the {page} page")
    if check.startswith("browser:"):  # (it walks one example presentation of the tool's own)
        example = check.split(":")[1]
        for f in under(f"slides/{example}") + under(f"presentations/{example}"):
            got.setdefault(f, "walks this example")
    return got, frozenset(pages), frozenset(GATES[i]["in"] + ":" + (GATES[i]["function"] or GATES[i]["to"]) for i in opened)


def select(files, every):
    """The checks the changed files can touch, in `every`'s order, and {file: why} for each file (which rule)."""
    files = sorted(set(files))
    chosen, why = set(), {}
    readers = {}
    for check in every:
        got = reads(check)[0]
        for f in files:
            if f in got:
                readers.setdefault(f, []).append(check)
    for f in files:
        if f in EVERYTHING:
            why[f] = "everything: " + EVERYTHING[f]
            chosen |= set(every)
        elif f in ONLY:
            why[f] = "its own check: " + ", ".join(ONLY[f])
            chosen |= {c for c in ONLY[f] if c in every}
        elif f in readers:
            why[f] = f"{len(readers[f])} check(s) read it" + (", and " + ", ".join(DOCS) if prose(f) else "")
            chosen |= set(readers[f]) | ({c for c in DOCS if c in every} if prose(f) else set())
        elif f.startswith(CODE) and not prose(f):
            why[f] = "everything: the tool's code, and no check is found to read it"
            chosen |= set(every)
        else:
            why[f] = "outside the code: " + ", ".join(DOCS)
            chosen |= {c for c in DOCS if c in every}
    return [c for c in every if c in chosen], why


def changed(since="main"):
    """The files changed since `since` (its merge base with HEAD): committed, in the working tree, or new."""
    base = git("merge-base", since, "HEAD").split()
    names = git("diff", "--name-only", "-z", *base[:1]).split("\0") + git("ls-files", "-z", "--others", "--exclude-standard").split("\0")
    return sorted(set(names) - {""})


def misses(loads, every):
    """The files a check's browser fetched in a run (out/loads.json) that the map does not give it: {check: [files]}."""
    out = {}
    for check, fetched in sorted(loads.items()):
        if check not in every:
            continue
        got = reads(check)[0]
        missing = [f for f in fetched if f.startswith("app/") and f not in got and os.path.isfile(os.path.join(ROOT, f))]
        if missing:
            out[check] = missing
    return out


def main():
    import argparse
    sys.path.insert(0, TESTS)
    import paths  # noqa: PLC0415,F401 (the tool's own Python, which suite imports)
    import suite  # noqa: PLC0415
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("files", nargs="*", help="files from the root (default: the changes since --since)")
    parser.add_argument("--since", default=os.environ.get("SLIDE_DECK_SINCE", "main"), help="the branch the changes are counted from (default main)")
    args = parser.parse_args()
    every = suite.names()
    files = args.files or changed(args.since)
    chosen, why = select(files, every)
    for f in sorted(why):
        print(f"{f}: {why[f]}")
    print(f"{len(chosen)} of {len(every)} checks: {', '.join(chosen) or 'none'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
