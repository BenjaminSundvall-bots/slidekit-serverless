#!/usr/bin/env python3
"""The affected map (tests/affected.py, what `./slide check --affected` runs) keeps its safety: for a sample of
files, the checks known to exercise them are selected (deck.css: the drawing checks; tables.js: tables and typing;
beamer_out.py: the Beamer and round-trip checks); a file no check reads, and the suite itself, select everything; a
change to the docs selects only the repository's checks; and the map is not stale: every gate names a file and a
def that are there, every page folder is there, and no check fetched a file in its last run (out/loads.json, or the
file given with --loads) that the map does not give it. Plain Python, no browser.

usage: affected-check.py [--loads FILE]
"""
import ast
import json
import tempfile
import os
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import affected  # noqa: E402
import fixture  # noqa: E402
import places  # noqa: E402
import suite  # noqa: E402
from fixture import expect  # noqa: E402

# file → the checks that must be among those it selects (each one that exists; others may come and go)
MUST = {
    "app/theme/deck.css": ("draw", "shapes", "layouts", "viewer", "editor", "browser:pitch", "text", "columns"),
    "app/editor/tables.js": ("tables", "typing"),
    "app/editor/editor.js": ("editor", "typing", "draw", "tables", "esc"),
    "app/core/core.js": ("editor", "library", "viewer", "pen", "history"),
    "app/library/library.js": ("library", "library-tabs", "firstrun", "libraries"),
    "app/viewer/viewer.js": ("viewer", "pen", "audience", "study-shell", "export"),
    "app/convert/beamer_out.py": ("beamer-out", "beamer-compile", "roundtrip", "convert-out"),
    "app/convert/pptx_out.py": ("pptx", "convert-out", "roundtrip", "convert-page"),
    "app/convert/html_out.py": ("export", "toolbar", "print"),
    "app/core/settings.defaults.jsonc": ("prefkeys", "prefs", "esc"),
    "app/backend/serve.py": ("editor", "library", "viewer", "tables"),
    "app/backend/deck.py": ("format", "repo", "editor", "beamer-out"),
    "tests/fixture.py": ("editor", "convert-out", "roundtrip"),
    "format/validate.py": ("format", "editor", "migrate"),
    "scripts/migrate.py": ("migrate",),
    "app/backend/thumbnails.py": ("thumbs", "filmthumbs", "library"),
    "tests/tables-check.py": ("tables",),
    "tests/library/slides/examples/plain/slide.html": ("editor", "tables"),
}
# file → checks that must NOT be selected (the map is tighter than "everything")
MUST_NOT = {
    "app/convert/beamer_out.py": ("tables", "typing", "pen"),
    "app/editor/tables.js": ("beamer-out", "pptx"),  # (pen and audience open the editor too, since presenting from it is tried there; history since the save status in the editor's bar)
    "app/library/library.js": ("tables", "typing", "pen"),
    "tests/tables-check.py": ("typing", "editor"),
}


def main():
    parser_loads = sys.argv[sys.argv.index("--loads") + 1] if "--loads" in sys.argv else os.path.join(affected.ROOT, "out", "loads.json")
    every = suite.names()
    some = lambda names: [n for n in names if n in every]  # noqa: E731

    for f, wanted in MUST.items():
        if not expect(f in affected.tracked(), f"the sample file {f} is in the repository"):
            continue
        chosen, why = affected.select([f], every)
        missing = [c for c in some(wanted) if c not in chosen]
        expect(not missing, f"{f} selects {', '.join(missing)} ({why[f]})")
    for f, unwanted in MUST_NOT.items():
        chosen, why = affected.select([f], every)
        extra = [c for c in some(unwanted) if c in chosen]
        expect(not extra, f"{f} does not select {', '.join(extra)} ({why[f]})")

    for f in ("app/editor/no-such-file.js", "scripts/no_such_module.py", "format/no-such-rule.json", "tests/suite.py"):
        chosen, why = affected.select([f], every)
        expect(chosen == every, f"{f} selects everything ({len(chosen)} of {len(every)}: {why[f]})")
    for f in ("docs/DECISIONS.md", "docs/CHECKS.md", "docs/WORKFLOW.md", "ROADMAP.md"):
        chosen, why = affected.select([f], every)  # (this check names them, so it may run too)
        expect(set(chosen) - {"affected"} <= set(affected.DOCS), f"{f} selects only {', '.join(affected.DOCS)}: {chosen}")
    chosen, _why = affected.select(["tests/affected.py"], every)
    expect(chosen == some(["affected"]), f"tests/affected.py selects only its own check: {chosen}")
    chosen, _why = affected.select(["app/backend/slot.py"], every)
    expect(chosen == some(["slot"]), f"app/backend/slot.py selects only its own check: {chosen}")

    # Not stale: the gates name files and defs that are there; the pages' folders are there; every check has its script.
    for gate in affected.GATES:
        path = os.path.join(affected.ROOT, gate["in"])
        if not expect(os.path.isfile(path), f"the gate's file {gate['in']} is there"):
            continue
        with open(path, encoding="utf-8") as f:
            defs = {n.name for n in ast.walk(ast.parse(f.read())) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))}
        expect(gate["function"] is None or gate["function"] in defs,f"the gate's def {gate['in']}:{gate['function']} is there (renamed? tests/affected.py GATES)")
        expect(not gate.get("to") or os.path.isfile(os.path.join(affected.ROOT, gate["to"])), f"the gate's target {gate.get('to')} is there")
    for page, folder in affected.PAGES.items():
        expect(os.path.isfile(os.path.join(affected.ROOT, folder, "index.html")), f"the {page} page is {folder}index.html")
    for check in every:
        expect(os.path.isfile(os.path.join(affected.TESTS, check.split(":")[0] + "-check.py")), f"{check} has its script")

    # A page's files narrowed by the fetch record, on a record made here: only one that is dated and newer than the
    # check's own script narrows, and only for a file some record knows.
    if "tables" in every and "viewer" in every:
        real, far = affected.LOADS, 4102444800  # (the year 2100: no script is newer)
        page = sorted(f for f, why in affected.reads("tables")[0].items() if why.startswith("opens the"))
        made = os.path.join(tempfile.mkdtemp(prefix="slide-deck-affected-check-"), "loads.json")

        def with_record(when):
            with open(made, "w", encoding="utf-8") as f:
                json.dump({"tables": [f for f in page if f != "app/viewer/present.js"], "viewer": ["app/viewer/present.js"], "@when": when}, f)
            affected.LOADS = made
            for cached in (affected.record, affected.later, affected.reads):
                cached.cache_clear()
            return affected.select(["app/viewer/present.js", "app/editor/tables.js", "app/editor/no-record-knows.css"], every)[0], \
                affected.select(["app/viewer/present.js"], every)[0]

        try:
            both, viewer_file = with_record({"tables": far, "viewer": far})
            expect("tables" not in viewer_file and "viewer" in viewer_file, "a viewer file the table check never fetched does not select it, and selects the check that did")
            expect("tables" in both, "the table check is still selected by a file it fetched")
            _both, undated = with_record({})
            expect("tables" in undated, "a record without a date narrows nothing")
            _both, old = with_record({"tables": 1000000000, "viewer": 1000000000})  # (2001)
            expect("tables" in old, "a record older than the check's script narrows nothing")
            expect(with_record({"tables": far})[0] == every, "a file no record knows still selects everything when no check reads it")
        finally:
            affected.LOADS = real
            for cached in (affected.record, affected.later, affected.reads):
                cached.cache_clear()

    # What the browsers fetched in the last run, against the map.
    loads = places.read_json(parser_loads, {})
    missed = affected.misses(loads, every)
    expect(not missed, "the map gives each check what its browser fetched (" + os.path.relpath(parser_loads, affected.ROOT) + "): "
           + "; ".join(f"{c}: {', '.join(files[:4])}" for c, files in list(missed.items())[:5]))
    unread = [f for f in affected.tracked() if f.startswith(affected.CODE) and not affected.prose(f) and f not in affected.EVERYTHING
              and f not in affected.ONLY and not any(f in affected.reads(c)[0] for c in every)]
    print(f"  affected: {len(unread)} file(s) of the code no check is found to read (each selects everything): {', '.join(unread[:8])}{' …' if len(unread) > 8 else ''}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
