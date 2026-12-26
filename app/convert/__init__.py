"""Converters between the tool's format and other files, around one neutral model (model.py).

The contract is the on-disk format: a reader makes a model.Presentation from files (deck_in: a
presentation folder; pptx_in: a .pptx; beamer_in: a Beamer .tex), a writer makes files from one (pptx_out:
a .pptx; beamer_out: a Beamer .tex; deck_out: slide and presentation folders). None of them knows the editor
or needs a browser, and readers and writers meet only here and in the model. This front is thin: the table
of formats, export() one way out and import_file() one way in (its command line: cli.py), and the report.
A browser only measures: the viewer's measuring page (app/viewer/measure.js) sends each thing's
place and its SVG, WebP and AVIF pictures drawn as PNG, and how things are drawn (colours); measured() and
looks() read what it sent.

Two outputs do not go through the model: html_out.py writes the one HTML file (./slide export) by bundling
the viewer itself (app/viewer/, app/theme/, app/core/ files, never app/editor/), and the PDF is that file
printed by a browser (pdf_out.py; html_thumbs.py draws the file's filmstrip pictures). Those two are scripts
run apart under uv with Playwright, never imported. WRITES below answers "what can this tool write" in one
table; FORMATS is the part of it that goes through the model, with its readers.

The tool's own Python (app/backend/deck.py, looks.py …) is found in app/backend/, as app/cli/main.py finds it;
app/backend/deck.py finds this package by putting app/ on sys.path (`from convert import cli`).
"""
import base64
import hashlib
import importlib
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BACKEND = os.path.join(ROOT, "app", "backend")
if BACKEND not in sys.path:
    sys.path.insert(0, BACKEND)

# name → (its reader, its writer, the file it makes); deck is the tool's own format.
FORMATS = {
    "pptx": ("pptx_in", "pptx_out", ".pptx"),
    "beamer": ("beamer_in", "beamer_out", ".tex"),
    "deck": ("deck_in", "deck_out", ""),
}
# What ./slide export writes: name → (the module that writes it, the file it makes, through the model or not).
WRITES = {
    "html": ("html_out", ".html", False),  # the viewer bundled into one file (and its filmstrip: html_thumbs)
    "pdf": ("pdf_out", ".pdf", False),  # that file printed by a browser (--pdf)
    "pptx": ("pptx_out", ".pptx", True),  # --pptx
    "beamer": ("beamer_out", ".tex", True),  # --beamer
}
# The formats whose file carries the speaker notes unless asked not to (--no-notes): a PowerPoint file is presented
# from, as the original is (Benjamin, 2026-12-06), and a file to share and edit hides nothing, a Beamer .tex too, its
# notes as \note (Benjamin, 2026-12-08). The others (the HTML file, the PDF) only with --with-notes. These formats also
# carry the parts for the presenter only as ordinary content unless --no-presenter (deck_in.read's `presenter`).
WITH_NOTES = {"pptx", "beamer"}


def module(name):
    return importlib.import_module("." + name, __name__)


def report(simplified):
    """The report's lines in plain words, the whole presentation's first, then slide by slide."""
    return [sentence for _n, sentence in sorted(simplified, key=lambda item: item[0])]


def measured(sent):
    """What the measuring page sent ({"measured": {slide: {key: [x, y, w, h, font px]}}, "pictures":
    {slide: {file: "data:image/png;base64,…"}}}) as read()'s `measured` and `pictures`; anything
    malformed is left out (that thing keeps the estimate, that picture its own file)."""
    sent = sent if isinstance(sent, dict) else {}
    boxes, pictures = {}, {}
    for slide, keys in (sent.get("measured") or {}).items():
        if isinstance(keys, dict):
            boxes[str(slide)] = {str(k): tuple(float(v) for v in box[:5]) for k, box in keys.items()
                                 if isinstance(box, list) and len(box) >= 4 and all(isinstance(v, (int, float)) for v in box[:5])}
    for slide, files in (sent.get("pictures") or {}).items():
        for file, uri in (files if isinstance(files, dict) else {}).items():
            head, _, data = str(uri).partition(",")
            if head == "data:image/png;base64" and data:
                try:
                    pictures.setdefault(str(slide), {})[os.path.basename(str(file))] = base64.b64decode(data, validate=True)
                except ValueError:
                    continue
    return boxes or None, pictures or None


def looks(sent):
    """How the measuring page saw things drawn ({"looks": {slide: {...}}}, measure.js looksOf) as read()'s `looks`:
    each slide's dict as it came, with every "data:image/png;base64,…" in it as the PNG's bytes (one that is not
    readable left out); None when there is none. deck_in takes from it only what is well formed."""
    def decoded(value):
        if isinstance(value, dict):
            return {str(k): v for k, v in ((k, decoded(v)) for k, v in value.items()) if v is not None}
        if isinstance(value, list):
            return [decoded(v) for v in value]
        if isinstance(value, str) and value.startswith("data:image/png;base64,"):
            try:
                return base64.b64decode(value.partition(",")[2], validate=True)
            except ValueError:
                return None
        return value
    sent = sent if isinstance(sent, dict) else {}
    got = {str(slide): decoded(look) for slide, look in (sent.get("looks") or {}).items() if isinstance(look, dict)}
    return got or None


def export(presentation, fmt, out, measured=None, speaker_notes=True, pictures=None, looks=None, presenter=True):
    """Writes the presentation (its id or folder name) as `fmt` to the file `out`; beside it
    <out>.txt with the report when there is something to say (an old one is removed when not).
    Returns (out, simplified). `measured`, `pictures`, `looks`: from a browser (measured() and looks() above);
    without `speaker_notes` they are left out (--no-notes), without `presenter` the parts for the presenter only
    (--no-presenter); the two apart (deck_in.read)."""
    _reader, writer, _ext = FORMATS[fmt]
    made = module("deck_in").read(presentation, measured, speaker_notes, pictures, looks, presenter)
    module(writer).write(made, out)
    said = out + ".txt"
    if made.simplified:
        with open(said, "w", encoding="utf-8") as f:
            f.write(f"What {os.path.basename(out)} shows differently from the presentation:\n\n" + "\n".join(report(made.simplified)) + "\n")
    elif os.path.isfile(said):
        os.remove(said)
    return out, made.simplified


NAMES = {"pptx": "PowerPoint", "beamer": "Beamer"}
# Files of other programs that are not read here, each with what to do instead ({shown}: the file's name).
INSTEAD = {
    ".ppt": "{shown} is an old PowerPoint file (.ppt): open it in PowerPoint or LibreOffice and save it as .pptx first",
    ".pps": "{shown} is an old PowerPoint show (.pps): open it in PowerPoint or LibreOffice and save it as .pptx first",
    ".key": "{shown} is a Keynote file: in Keynote choose File → Export To → PowerPoint, then import the .pptx it makes",
    ".odp": "{shown} is a LibreOffice Impress file: in Impress choose File → Save As… with the type PowerPoint (.pptx), then import that",
}


def reader_of(path):
    """The reader module for the file `path` by its extension (FORMATS), or a ValueError whose sentence says what to do."""
    shown = os.path.basename(path)
    if re.match(r"https?://", path):
        if "docs.google.com/presentation" in path:
            raise ValueError("that is a Google Slides address: in Google Slides choose File → Download → Microsoft PowerPoint (.pptx), then import the file")
        raise ValueError(f"{path} is an address, not a file: download it, then import the file")
    ext = os.path.splitext(shown)[1].lower()
    if ext in INSTEAD:
        raise ValueError(INSTEAD[ext].format(shown=shown))
    fmt = next((f for f, (reader, _w, e) in FORMATS.items() if e and e == ext and reader), None)
    if not fmt:
        raise ValueError(f"{shown} is not a PowerPoint file (.pptx) or a Beamer file (.tex)")
    try:
        return module(FORMATS[fmt][0])
    except ModuleNotFoundError as error:
        if error.name != f"{__name__}.{FORMATS[fmt][0]}":
            raise
        raise ValueError(f"{NAMES.get(fmt, fmt)} import is not there yet") from None


def keeps_look(path, look=None):
    """Whether an import of `path` keeps the file's own look: `look` when it is said (True: ./slide import --theme,
    False: --plain), else the default, a PowerPoint file's own look kept and a Beamer file's not (Benjamin, 2026-12-08)."""
    return look if look is not None else os.path.splitext(path)[1].lower() == ".pptx"


def grown(path, named, shared=0):
    """The import's report ends with the presentation's size on disk beside the file imported's (a .tex's with the
    files it brought, each once), when the import is more than a tenth larger (a picture copied into several slides'
    folders, said above it, is the usual reason). `shared`: the bytes of copies that are clones of another (deck_out:
    pres.meta["shared bytes"]), which take no room of their own on the disk and are counted once."""
    import deck  # noqa: PLC0415
    out = module("deck_out")
    folders = [os.path.join(deck.slides_dir(), named), os.path.join(deck.presentations_dir(), named)]
    files = [os.path.join(top, f) for folder in folders for top, _dirs, names in os.walk(folder) for f in names]
    total = sum(os.path.getsize(f) for f in files) - shared
    came, shown = os.path.getsize(path) if os.path.isfile(path) else 0, "the file imported"
    if os.path.splitext(path)[1].lower() == ".tex":  # (its pictures came beside it: what the slides hold of them, each once)
        brought = {}
        for f in files:
            if f.startswith(folders[0]) and os.path.basename(f) not in (deck.SLIDE_FILE, "comments.json"):
                with open(f, "rb") as handle:
                    data = handle.read()
                brought[hashlib.sha256(data).digest()] = len(data)
        came, shown = came + sum(brought.values()), "the .tex and the files it uses"
    if not came or total <= came * 1.1:
        return
    with open(os.path.join(folders[1], out.REPORT), "a", encoding="utf-8", newline="\n") as f:
        size = (lambda n: f"{n / 1e6:.1f} MB") if total >= 1e6 else (lambda n: f"{max(1, round(n / 1e3))} kB")  # (both in one unit)
        f.write(f"\nOn disk the imported presentation takes {size(total)}" + (" (copies that share their storage counted once)" if shared else "")
                + f", against {size(came)} for {shown}.\n")


def import_file(path, name=None, look=None):
    """The file `path` (a .pptx or a .tex: its reader by its extension) as a new presentation in the open library,
    named `name` (else the file's): read into the model, written by deck_out with its report (import-report.md)
    (keeping the file's own look, its colours, fonts and layouts as a theme and layouts of the library, where
    keeps_look() says: a PowerPoint file's unless `look` is False), the library validated, the new folders kept as one version. Returns (name, simplified, where), where =
    {"presentation": its folder, "report": the report's path, "slides": how many, "problems": the format's errors
    as lines, "kept": "" or why the version was not kept, "missing": the files it names that were not beside it, "fonts": its
    fonts not available here, with their look-alike and whether Google Fonts has them (app/backend/fonts.py unavailable)}. A refusal (no library of one's own, no such file, a file
    of another kind, the reader's) is a ValueError with one sentence, and nothing is written."""
    import deck  # noqa: PLC0415 (app/backend/: the open library)
    import libraries  # noqa: PLC0415
    shown = os.path.basename(path)
    if deck.examples_readonly():
        raise ValueError(deck.READONLY_SAID)
    if not deck.is_library() or deck.is_examples():
        raise ValueError("no library of your own is open: make one with ./slide library init, or open one with ./slide library use <folder>")
    if not re.match(r"https?://", path) and not os.path.isfile(path):
        raise ValueError(f"there is no file {path}")
    made = reader_of(path).read(path)
    named, written = module("deck_out").write(made, name, keeps_look(path, look))
    grown(path, named, made.meta.pop("shared bytes", 0))
    if os.path.join(ROOT, "format") not in sys.path:
        sys.path.insert(0, os.path.join(ROOT, "format"))
    import validate  # noqa: PLC0415 (format/validate.py)
    problems = [f"{f['file']}:{f['line']}: {f['level']}: {f['text']}" for f in validate.validate(deck.HOME).errors]
    kept = libraries.commit(deck.HOME, written, f"auto lib: import {named}", f"{len(made.slides)} slides from {shown}")
    folder = os.path.join(deck.presentations_dir(), named)
    import fonts  # noqa: PLC0415 (app/backend/fonts.py: which of its fonts are not available here, and which Google Fonts has)
    return named, made.simplified, {"presentation": folder, "report": os.path.join(folder, module("deck_out").REPORT),
                                    "slides": len(made.slides), "problems": problems, "kept": kept,
                                    "missing": list(made.meta.get("missing") or []), "fonts": fonts.unavailable(made.meta.get("fonts") or [])}
