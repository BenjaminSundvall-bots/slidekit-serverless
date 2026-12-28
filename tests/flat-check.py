#!/usr/bin/env python3
"""Slides directly in slides/ and in a person's own folders, read by the Python side (DECISIONS 2026-12-28: the
browser version makes every new slide slides/<id>/ and lets people keep slides in folders of their own), without a
browser, each in a temporary library of its own:

- three libraries: only top-level slides; only slides in a folder with a space in its name ("Course intro", and a
  folder inside it); both, beside a slide in a topic as before (slides/robots/<id>/);
- each: format/validate.py finds nothing wrong; the model lists the slides with their ids, folders and topics (""
  for a top-level slide); a presentation naming them by id shows them, each with its own files' folder; the command
  line (slide list, list --library, search, validate) never says None; an HTML export and a PowerPoint export
  (--no-browser) succeed and hold the slides' words and a slide's own picture;
- writing from Python: a copy of a top-level slide stands beside it, a copy of a slide in a folder in that folder, a
  new slide goes into the folder named (a topic is still required), a slide moves from slides/ into a folder; two
  top-level slides with one id: the newer gets a fresh id and its folder that name.

usage: python3 -B tests/flat-check.py
"""
import contextlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile

sys.dont_write_bytecode = True
scratch = tempfile.mkdtemp(prefix="slide-deck-flat-")
for key, value in (("XDG_CONFIG_HOME", "config"), ("XDG_DATA_HOME", "data"), ("SLIDE_DECK_HOME", "none")):
    os.environ[key] = os.path.join(scratch, value)
os.environ["SLIDE_DECK_CONFIG_DIR"] = os.path.join(scratch, "config", "slide-deck")
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402

sys.path.insert(0, deck.APP)
from convert import cli  # noqa: E402

sys.path.insert(0, os.path.join(deck.ROOT, "format"))
import validate  # noqa: E402

FOLDER = "Course intro"
SLIDE = '<section id="{id}">\n  <div class="el el-text"><h2>{title}</h2></div>\n  <div class="el el-text"><p>{words}</p></div>\n</section>\n'
PICTURE = ('<section id="{id}">\n  <div class="el el-text"><h2>{title}</h2></div>\n'
           '  <div class="el el-picture"><img src="dot.png" alt="A dot"></div>\n</section>\n')
# (folder under slides/, id, title, whether it has a picture of its own)
TOP = [("", "quiet-otter", "Flat one", True), ("", "amber-finch", "Flat two", False)]
IN_FOLDER = [(FOLDER, "brisk-heron", "Kept in a folder", True), (FOLDER + "/Week 1", "calm-badger", "Kept two folders deep", False)]
TOPIC = [("robots", "eager-lynx", "In a topic as before", False)]
LIBRARIES = {"top": TOP, "folder": IN_FOLDER, "both": TOP + IN_FOLDER + TOPIC}


def write(work, slides):
    """The library: these slides, library.json, and the presentation "talk" naming each slide by its id."""
    for folder, slide_id, title, picture in slides:
        there = os.path.join(work, "slides", *folder.split("/") if folder else [], slide_id)
        os.makedirs(there)
        with open(os.path.join(there, "slide.html"), "w", encoding="utf-8") as f:
            f.write((PICTURE if picture else SLIDE).format(id=slide_id, title=title, words=f"Words of {slide_id}."))
        if picture:
            with open(os.path.join(there, "dot.png"), "wb") as f:
                f.write(fixture.png(40, 30, (200, 60, 20)))
    os.makedirs(os.path.join(work, "presentations"))
    fixture.own_library(work)
    deck.HOME = work
    deck._INDEX["at"] = 0.0
    deck.save("talk", {"title": "Flat and in folders", "meta": {"date": "2026-12-28"}, "outline": [{"slide": slide_id} for _f, slide_id, _t, _p in slides]})
    fixture.start(work)
    fixture.LIBRARIES.append(os.path.abspath(work))  # (validated again when the check ends: what Python wrote into it too)


def key(folder, slide_id):
    return f"{folder}/{slide_id}/slide.html".lstrip("/")


def command(work, *arguments):
    """The tool's command line on this library: (exit code, what it printed)."""
    done = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "cli", "main.py"), *arguments], capture_output=True, text=True,
                          env={**os.environ, "SLIDE_DECK_HOME": work, "SLIDE_DECK_CHECK_SLOT": "1"})
    return done.returncode, done.stdout + done.stderr


def export(*argv):
    said = io.StringIO()
    with contextlib.redirect_stdout(said), contextlib.redirect_stderr(said):
        try:
            code = cli.export(list(argv))
        except SystemExit as e:
            code = e.code
    return code, said.getvalue()


def read(work, name, slides):
    """Everything that reads the library."""
    found = validate.validate(work)
    expect(not found.items, f"{name}: the validator finds nothing wrong: {[(os.path.relpath(f['file'], work), f['text'][:90]) for f in found.items][:4]}")
    keys = sorted(key(f, i) for f, i, _t, _p in slides)
    expect(deck.all_slides() == keys, f"{name}: the model finds every slide, at any depth: {deck.all_slides()}")
    index = deck.index()
    expect(all(index["ids"].get(i) == key(f, i) for f, i, _t, _p in slides), f"{name}: each id leads to its slide: {index['ids']}")
    _talks, listed = deck.library()
    by_id = {s["id"]: s for s in listed}
    for folder, slide_id, title, _picture in slides:
        s = by_id.get(slide_id) or {}
        expect((s.get("slide"), s.get("topic"), s.get("folder"), s.get("title")) == (key(folder, slide_id), folder, key(folder, slide_id)[:-len("/slide.html")], title),
               f"{name}: {slide_id} is listed with its key, topic {folder!r}, folder and title: {s.get('slide')!r}, {s.get('topic')!r}, {s.get('folder')!r}, {s.get('title')!r}")
        expect(deck.topic_of(slide_id) == folder and deck.key_of(slide_id) == key(folder, slide_id) and os.path.isfile(deck.slide_path(slide_id)),
               f"{name}: {slide_id} is found by its id, its topic {folder!r}")
        expect([u["talk"] for u in s.get("uses", [])] == ["talk"], f"{name}: {slide_id} is used in the presentation: {s.get('uses')}")
    expect(all(isinstance(s["topic"], str) for s in listed), f"{name}: every topic is text")
    data = deck.bundle("talk")
    expect([s["file"] for s in data["slides"]] == [key(f, i) for f, i, _t, _p in slides], f"{name}: the presentation shows its slides in order: {[s['file'] for s in data['slides']]}")
    expect(all(os.path.isdir(os.path.join(deck.slides_dir(), s["assets"])) and "missing" not in s["text"][:40] for s in data["slides"]),
           f"{name}: each slide's own files are looked for in its folder: {[s['assets'] for s in data['slides']]}")
    expect(deck.load("talk")["outline"] == [{"slide": key(f, i)} for f, i, _t, _p in slides] and not any(deck.is_missing(e["slide"]) for e in deck.walk(deck.load("talk")["outline"])),
           f"{name}: the presentation file's ids are read as the slides' keys, none missing")
    hits, _total = deck.search("Words")
    expect(sorted(h["id"] for h in hits if h.get("id")) == sorted(i for _f, i, _t, p in slides if not p), f"{name}: the search finds the slides by their words: {[h.get('id') for h in hits]}")
    # The command line.
    code, said = command(work, "slide", "list", "--library")
    heads = [line for line in said.splitlines() if line.startswith("slides/")]
    expect(code == 0 and "None" not in said and all(i in said for _f, i, _t, _p in slides), f"{name}: slide list --library lists them:\n{said}")
    expect(heads == [f"slides/{f}/" if f else "slides/" for f in sorted({f for f, _i, _t, _p in slides})], f"{name}: under slides/ and each folder once: {heads}")
    code, said = command(work, "slide", "list", "talk")
    expect(code == 0 and "None" not in said and "missing" not in said and all(t in said or i in said for _f, i, t, _p in slides), f"{name}: slide list talk:\n{said}")
    code, said = command(work, "slide", "search", "Words")
    expect(code == 0 and "None" not in said and "slides//" not in said, f"{name}: slide search:\n{said}")
    code, said = command(work, "validate")
    expect(code == 0 and "0 error(s), 0 warning(s)" in said, f"{name}: validate from the command line: {code}\n{said}")
    # Exports, by the converter's own entry point.
    out = os.path.join(scratch, f"{name}.html")
    code, said = export("talk", "--out", out, "--force")
    html = fixture.read(out) if os.path.isfile(out) else ""
    expect(code == 0 and all(t in html for _f, _i, t, _p in slides), f"{name}: the HTML export holds every slide: {code}\n{said[-600:]}")
    expect("data:image/png;base64," in html or not any(p for _f, _i, _t, p in slides), f"{name}: the HTML export holds the slide's own picture")
    expect("None" not in said and "missing" not in said.lower(), f"{name}: the HTML export says nothing of a missing slide: {said[-300:]}")
    out = os.path.join(scratch, f"{name}.pptx")
    code, said = export("talk", "--pptx", "--no-browser", "--out", out, "--force")
    parts = {}
    if os.path.isfile(out):
        with zipfile.ZipFile(out) as z:
            parts = {n: z.read(n) for n in z.namelist()}
    shown = sorted(n for n in parts if n.startswith("ppt/slides/slide") and n.endswith(".xml"))
    expect(code == 0 and len(shown) == len(slides), f"{name}: the PowerPoint export has a slide for each: {code}, {shown}\n{said[-600:]}")
    words = b"".join(parts[n] for n in shown).decode("utf-8", "replace")
    expect(all(t in words for _f, _i, t, _p in slides), f"{name}: the PowerPoint export holds every slide's heading")
    pictures = [n for n in parts if n.startswith("ppt/media/") and n.endswith(".png")]
    expect(bool(pictures) == any(p for _f, _i, _t, p in slides), f"{name}: the PowerPoint export holds the slide's own picture: {pictures}")


def writing(work):
    """What Python writes into such a library (the library "both")."""
    deck.HOME = work
    deck._INDEX["at"] = 0.0
    made, _files = deck.copy_slide("quiet-otter")
    expect(made.count("/") == 1 and deck.topic_of(made) == "" and os.path.isfile(os.path.join(os.path.dirname(deck.slide_path(made)), "dot.png")),
           f"a copy of a top-level slide stands beside it, with its files: {made}")
    made, _files = deck.copy_slide("brisk-heron")
    expect(deck.topic_of(made) == FOLDER, f"a copy of a slide in a folder is in that folder: {made}")
    made, _files = deck.copy_slide("quiet-otter", FOLDER)
    expect(deck.topic_of(made) == FOLDER, f"a copy sent to a folder is there: {made}")
    made = deck.new_slide(f"{FOLDER}/a new one")
    expect(deck.topic_of(made) == FOLDER and deck.ids.valid(deck.slug_of(made)), f"a new slide goes into the folder named: {made}")
    try:
        deck.new_slide("")
        expect(False, "a new slide without a topic is refused by Python (a topic is still required)")
    except deck.DeckError as e:
        expect("not a slide's folder" in str(e), f"a new slide without a topic is refused in words: {e}")
    now, _touched = deck.move_slide("amber-finch", FOLDER)
    deck._INDEX["at"] = 0.0
    expect(now == f"{FOLDER}/amber-finch/slide.html" and deck.key_of("amber-finch") == now and not os.path.exists(os.path.join(work, "slides", "amber-finch")),
           f"a top-level slide moves into a folder: {now}")
    expect([s["file"] for s in deck.bundle("talk")["slides"]][1] == now, "and the presentation still shows it")
    # Two top-level slides with one id (a folder copied by hand): the newer one gets a fresh id, and its folder that name.
    shutil.copytree(os.path.join(work, "slides", "quiet-otter"), os.path.join(work, "slides", "copied by hand"))
    deck._INDEX["at"] = 0.0
    index = deck.index()
    twins = [k for k in deck.all_slides() if k.count("/") == 1]
    expect(index["ids"].get("quiet-otter") == "quiet-otter/slide.html" and "copied by hand/slide.html" not in twins
           and all(deck.id_of(k) == deck.slug_of(k) for k in twins), f"the copy made by hand has an id of its own, its folder's name: {twins}")
    found = validate.validate(work)
    expect(not found.errors, f"what Python wrote is valid: {[f['text'][:90] for f in found.errors][:3]}")


try:
    for name, slides in LIBRARIES.items():
        work = os.path.join(scratch, name, "repository")
        write(work, slides)
        read(work, name, slides)
    writing(os.path.join(scratch, "both", "repository"))
finally:
    code = fixture.report()
    shutil.rmtree(scratch, ignore_errors=True)
sys.exit(code)
