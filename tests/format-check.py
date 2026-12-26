#!/usr/bin/env python3
"""The format (format/, 5g, 2026-12-01) and the tool kept in step, without a browser:

- one version everywhere: format/version.json, the schemas, the rules, SPEC.md, the format's
  CHANGELOG and the tool (deck.format_version());
- SPEC.md's reference sections are what the schemas and rules say (format/docs.py --check);
- the validator finds nothing wrong in format/examples/library and format/examples/library-2.0 (every
  type of thing in a wrapper), the tool's tutorial, the checks' fixtures, and (read only, when it is
  there) Benjamin's library: SLIDE_DECK_HOME, else ~/slide-deck; a library at 1.x is one error,
  naming ./slide migrate;
- each library of format/examples/invalid fails with the error expected.json names, a bare thing at
  2.0 with its fix (./slide migrate <slide>);
- the tool round-trips both example libraries: every presentation and every slide read and written
  back by deck.py is the same text, and the library is still valid;
- the validator is fast: the whole example library in well under a second;
- a library at a major version the tool does not know (3.x today) is read only: deck.py refuses to
  write a slide or a presentation into it, in plain words; so is one in format 1, or whose
  library.json does not say its format, naming ./slide migrate, while a folder without library.json
  is the tool's own format.

usage: python3 -B tests/format-check.py
"""
import json
import os
import re
import shutil
import sys
import tempfile
import time

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402

sys.path.insert(0, os.path.join(deck.ROOT, "format"))
import docs  # noqa: E402
import validate  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def main():
    fmt = os.path.join(deck.ROOT, "format")
    version = json.load(open(os.path.join(fmt, "version.json")))["format"]
    found = {"schemas/" + n: json.load(open(os.path.join(fmt, "schemas", n))).get("x-format-version") for n in os.listdir(os.path.join(fmt, "schemas"))}
    found["rules/slide-html.json"] = json.load(open(os.path.join(fmt, "rules", "slide-html.json"))).get("x-format-version")
    found["the tool"] = deck.format_version()
    found["validate.py"] = validate.VERSION
    spec = open(os.path.join(fmt, "SPEC.md"), encoding="utf-8").read()
    found["SPEC.md"] = version if f"slide-deck format {version}" in spec else "(other)"
    found["CHANGELOG.md"] = version if f"## {version}" in open(os.path.join(fmt, "CHANGELOG.md"), encoding="utf-8").read() else "(none)"
    expect(all(v == version for v in found.values()), f"one version everywhere ({version}): {found}")
    expect(docs.main(["--check"]) == 0, "SPEC.md's generated sections are stale: ./slide format-docs")

    # The validator on what must be valid: the example libraries, both 2.0 (the first migrated at the switch).
    started = time.perf_counter()
    examples = validate.validate(os.path.join(fmt, "examples", "library"))
    took = time.perf_counter() - started
    expect(not examples.items, f"format/examples/library is not clean: {examples.items[:3]}")
    expect(took < 0.5, f"the validator took {took:.2f} s on the example library")
    two = validate.validate(os.path.join(fmt, "examples", "library-2.0"))
    expect(not two.items, f"format/examples/library-2.0 is not clean: {two.items[:3]}")
    older_is_one_error(fmt)
    said = {t for path in [os.path.join(dp, "slide.html") for dp, _d, files in os.walk(os.path.join(fmt, "examples", "library-2.0")) if "slide.html" in files]
            for t in re.findall(r'class="[^"]*\b' + re.escape(validate.PREFIX) + r'([a-z]+)', open(path, encoding="utf-8").read())}
    expect(said == set(validate.TYPES), f"format/examples/library-2.0 lacks the types {sorted(set(validate.TYPES) - said)}")
    # (Benjamin's library, read only: the one SLIDE_DECK_HOME names when it is set, so that a check run on a copy reads nothing else.)
    own = os.environ.get("SLIDE_DECK_HOME") or os.path.expanduser("~/slide-deck")
    for name, place in (("the tool's tutorial", deck.ROOT), ("the checks' fixtures", os.path.join(deck.ROOT, "tests", "library")),
                        ("Benjamin's library", own)):
        if not os.path.isdir(os.path.join(place, "slides")):
            continue
        result = validate.validate(place)
        expect(not result.errors, f"{name} has format errors: {result.errors[:3]}")

    # The invalid set: each fails with its error.
    invalid = os.path.join(fmt, "examples", "invalid")
    expected = json.load(open(os.path.join(invalid, "expected.json")))
    for case, (file, words) in expected.items():
        result = validate.validate(os.path.join(invalid, case))
        expect(any(f["file"] == file and words in f["text"] for f in result.errors), f"invalid/{case}: no error in {file} saying {words!r}: {result.errors[:2]}")
    # (Every format 2 case whose mistake is a bare thing names its fix, the command and the slide.)
    for case, (file, words) in expected.items():
        if case.startswith("wrap-bare"):
            result = validate.validate(os.path.join(invalid, case))
            expect(any("./slide migrate slides/t/bad" in f["text"] for f in result.errors), f"invalid/{case}: the error names no fix: {result.errors[:2]}")

    # The tool reads and writes both example libraries back unchanged, and they stay valid.
    for example in ("library", "library-2.0"):
        round_trip(fmt, example)
    newer_is_read_only(fmt)
    return fixture.report()


def older_is_one_error(fmt):
    """A library whose formatVersion is 1.x is one error naming ./slide migrate, its slides not checked."""
    scratch = tempfile.mkdtemp(prefix="slide-deck-format-check-")
    try:
        copy = os.path.join(scratch, "library")
        shutil.copytree(os.path.join(fmt, "examples", "library"), copy)
        with open(os.path.join(copy, "library.json"), "w", encoding="utf-8") as f:
            json.dump({"formatVersion": "1.0-draft"}, f)
        found = validate.validate(copy)
        expect(len(found.items) == 1 and found.items[0]["file"] == "library.json" and "./slide migrate" in found.items[0]["text"],
               f"a library at 1.x is not one error naming ./slide migrate: {found.items[:3]}")
    finally:
        shutil.rmtree(scratch, ignore_errors=True)


def newer_is_read_only(fmt):
    """A library whose formatVersion has a major version the tool does not know is read, never written (SPEC §1):
    the model refuses a slide's and a presentation's write in plain words and writes nothing."""
    scratch = tempfile.mkdtemp(prefix="slide-deck-format-check-")
    try:
        copy = os.path.join(scratch, "library")
        shutil.copytree(os.path.join(fmt, "examples", "library"), copy)
        newer = str(max(int(m) for m in deck.format_reads()) + 1) + ".0"
        with open(os.path.join(copy, "library.json"), "w", encoding="utf-8") as f:
            json.dump({"formatVersion": newer}, f)
        deck.HOME = copy
        deck._INDEX["at"] = deck._PRES["at"] = deck._LIBRARY["at"] = 0.0
        slide, name = deck.all_slides()[0], deck.names()[0]
        path = os.path.join(deck.slides_dir(), slide)
        said = []
        for write in (lambda: deck.write_slide(slide, "<section id=\"x\"></section>\n"), lambda: deck.save(name, deck.load(name))):
            try:
                write()
            except deck.DeckError as e:
                said.append(str(e))
        expect(len(said) == 2 and all(f"format {newer}" in s and "nothing in it is changed" in s for s in said) and deck.readonly_said() == said[0],
               f"a library at format {newer} is not refused in plain words: {said}")
        expect("<section id=\"x\">" not in open(path, encoding="utf-8").read(), "a slide of a library of a newer format was written")
        with open(os.path.join(copy, "library.json"), "w", encoding="utf-8") as f:
            json.dump({"formatVersion": "2.0"}, f)
        expect(not deck.format_unknown(), "a library at 2.0 is taken for one of a format the tool does not know")
        # An older library (format 1), and one whose library.json does not say its format, are read only the same
        # way, and the words name ./slide migrate; a folder without library.json is the tool's own format.
        for said_in, words in (({"formatVersion": "1.0-draft"}, "format 1.0-draft, older than this tool's"), ({"media": {}}, "does not say which slide-deck format")):
            with open(os.path.join(copy, "library.json"), "w", encoding="utf-8") as f:
                json.dump(said_in, f)
            refused = ""
            try:
                deck.write_slide(slide, "<section id=\"x\"></section>\n")
            except deck.DeckError as e:
                refused = str(e)
            expect(words in refused and "./slide migrate" in refused and "nothing in it is changed" in refused and deck.readonly_said() == refused,
                   f"a library saying {said_in} is not refused in plain words naming ./slide migrate: {refused!r}")
        os.remove(os.path.join(copy, "library.json"))
        expect(not deck.format_unknown(), f"a folder without library.json is taken for another format: {deck.format_unknown()!r}")
        expect("<section id=\"x\">" not in open(path, encoding="utf-8").read(), "a slide of a library of an older format was written")
    finally:
        shutil.rmtree(scratch, ignore_errors=True)


def round_trip(fmt, example):
    scratch = tempfile.mkdtemp(prefix="slide-deck-format-check-")
    try:
        copy = os.path.join(scratch, "library")
        shutil.copytree(os.path.join(fmt, "examples", example), copy)
        deck.HOME = copy
        deck._INDEX["at"] = deck._PRES["at"] = deck._LIBRARY["at"] = 0.0
        changed = []
        for name in deck.names():
            path = deck.presentation_path(name)
            before = open(path, encoding="utf-8").read()
            deck.save(name, deck.load(name))
            if open(path, encoding="utf-8").read() != before:
                changed.append(os.path.relpath(path, copy))
        for slide in deck.all_slides():
            path = os.path.join(deck.slides_dir(), slide)
            before = open(path, encoding="utf-8").read()
            deck.write_slide(slide, deck.read_slide(slide))
            if open(path, encoding="utf-8").read() != before:
                changed.append(os.path.relpath(path, copy))
        expect(not changed, f"the tool did not write these back as they were ({example}): {changed}")
        after = validate.validate(copy)
        expect(not after.items, f"after the round trip format/examples/{example} is not clean: {after.items[:3]}")
    finally:
        shutil.rmtree(scratch, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
