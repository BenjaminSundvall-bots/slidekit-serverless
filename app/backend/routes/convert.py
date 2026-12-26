"""Import and export: the converters to and from other formats (app/convert/), POST /api/convert and /api/export,
the measuring page's answer, and an export handed to the browser (/api/exported)."""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.parse

import deck
import places
import prefs
from pictures import refresh_later


def converters():
    """app/convert/, the converters to and from other formats (found by putting app/ on the path, as deck.py's export does)."""
    if deck.APP not in sys.path:
        sys.path.insert(0, deck.APP)
    import convert  # noqa: PLC0415
    return convert


def convert_now(request):
    """POST /api/convert: {presentation, format, withNotes, measured, pictures, looks} written as that format into the
    presentation's exports/ (deck.presentation_exports), as ./slide export --pptx writes it: {path, file, size, said, notes}.
    A Beamer file is answered as one .zip of the .tex, its pictures and its notice (beamer_zip), the browser's one download."""
    convert = converters()
    name, fmt = deck.name_of(str(request.get("presentation") or "")), str(request.get("format") or "")
    if fmt not in convert.FORMATS or fmt == "deck":
        raise deck.DeckError(f"no export to {fmt or 'nothing'}: one of {', '.join(f for f in convert.FORMATS if f != 'deck')}")
    deck.presentation_path(name)  # (a name that is not a presentation's is refused before anything is written)
    folder = deck.presentation_exports(name)
    os.makedirs(folder, exist_ok=True)
    measured, pictures = convert.measured({"measured": request.get("measured"), "pictures": request.get("pictures")})
    # (withNotes left out: the format's own default, convert.WITH_NOTES: a PowerPoint file carries them.)
    notes = request["withNotes"] if isinstance(request.get("withNotes"), bool) else fmt in convert.WITH_NOTES
    # (noPresenter: Leave out presenter-only parts, ./slide export --no-presenter; else they are ordinary content)
    presenter = request.get("noPresenter") is not True
    out, said = convert.export(name, fmt, os.path.join(folder, name + convert.FORMATS[fmt][2]), measured, notes, pictures,
                               convert.looks({"looks": request.get("looks")}), presenter)
    if fmt == "beamer":
        out = beamer_zip(out)
    size = os.path.getsize(out)
    return {"path": out, "file": os.path.basename(out), "size": f"{size / 1048576:.1f} MB" if size >= 1048576 else f"{size / 1024:.0f} kB",
            "said": convert.report(said), "measured": bool(measured), "notes": notes, "presenter": presenter}


def beamer_zip(tex):
    """A Beamer export for the browser, one file to download: <name>-beamer.zip beside the .tex, holding what
    ./slide export --beamer writes (the .tex, its pictures in <name>-files/, and <name>.tex.txt, what is shown
    differently, when there is something to say), unpacked as a folder of its own, <name>/."""
    import zipfile  # noqa: PLC0415  (only for this)
    folder, stem = os.path.dirname(tex), os.path.splitext(os.path.basename(tex))[0]
    out = os.path.join(folder, stem + "-beamer.zip")
    parts = [tex, tex + ".txt"] if os.path.isfile(tex + ".txt") else [tex]
    pictures = os.path.join(folder, stem + "-files")
    for root, _dirs, files in os.walk(pictures):
        parts += [os.path.join(root, f) for f in sorted(files)]
    with zipfile.ZipFile(out + ".part", "w", zipfile.ZIP_DEFLATED) as z:
        for part in parts:
            z.write(part, os.path.join(stem, os.path.relpath(part, folder)).replace(os.sep, "/"))
    os.replace(out + ".part", out)
    return out


def beside(name):
    """A file's name given with the one imported, as a path inside the import's folder ("figures/a.png"), or a
    DeckError: no absolute path, drive, "..", empty part or NUL, so nothing is written outside that folder."""
    parts = str(name).replace("\\", "/").split("/")
    if not str(name).strip() or "\0" in str(name) or re.match(r"[A-Za-z]:", str(name)) or any(p in ("", ".", "..") for p in parts):
        raise deck.DeckError(f"the file name {name} would leave the folder of the file imported: nothing was imported")
    return os.path.join(*parts)


def import_now(asked, chunks, limit):
    """POST /api/convert?file=<its name>[&with=<[[name, size], …]>][&as=<name>][&look=0|1] with the file as the body: a
    PowerPoint (.pptx) or Beamer (.tex) file as a new presentation in the library (app/convert's import_file, as
    ./slide import; without look its default, a PowerPoint file's own look kept as a theme of the library; look=0 as
    its --plain, look=1 as its --theme): {name, said, slides,
    report, problems, history, missing}. With `with`, the files a .tex uses (its pictures) come first in the body,
    each as long as its size says, the file imported after them; each is put by its name (sub-folders kept: beside())
    beside it, as the command line finds them beside the .tex. Everything waits in a folder of its own under the
    data folder, the file by its own name (its name is the presentation's), and is gone after. The whole body is at
    most `limit` bytes."""
    convert = converters()
    shown = os.path.basename(str(asked.get("file") or "").replace("\\", "/")).strip()
    if not shown or shown.startswith("."):
        raise deck.DeckError("the file's name is missing")
    try:
        given = json.loads(asked.get("with") or "[]")
        given = [(beside(n), s) for n, s in given if isinstance(n, str) and isinstance(s, int) and not isinstance(s, bool) and s >= 0]
    except (ValueError, TypeError):
        raise deck.DeckError("the list of the files that come with it could not be read") from None
    names = [n for n, _s in given] + [shown]
    if len(set(names)) < len(names) or any(n.split(os.sep)[0] == shown for n, _s in given):
        raise deck.DeckError("the same file name is given twice: nothing was imported")
    os.makedirs(places.data_dir(), exist_ok=True)
    folder = tempfile.mkdtemp(prefix="import-", dir=places.data_dir())
    try:
        size, chunks = 0, iter(chunks)
        held = b""
        def take(f, want):
            """`want` bytes of the body into f (want None: the rest); how many were written."""
            nonlocal size, held
            wrote = 0
            while want is None or wrote < want:
                chunk = held or next(chunks, b"")
                held = b""
                if not chunk:
                    break
                if want is not None and wrote + len(chunk) > want:
                    chunk, held = chunk[:want - wrote], chunk[want - wrote:]
                size += len(chunk)
                if size > limit:
                    raise deck.DeckError(f"the files are larger than {limit // 1048576} MB together" if given else f"the file is larger than {limit // 1048576} MB")
                f.write(chunk)
                wrote += len(chunk)
            return wrote
        for name, want in given:
            where = os.path.join(folder, name)
            if os.path.commonpath([os.path.realpath(where), os.path.realpath(folder)]) != os.path.realpath(folder):
                raise deck.DeckError(f"the file name {name} would leave the folder of the file imported: nothing was imported")
            try:
                os.makedirs(os.path.dirname(where), exist_ok=True)
                f = open(where, "wb")
            except OSError as error:  # (two names at odds, "a" and "a/b.png")
                raise deck.DeckError(f"{name} could not be put beside the file ({error.strerror or error})") from None
            with f:
                if take(f, want) < want:
                    raise deck.DeckError(f"{name} did not arrive whole")
        path = os.path.join(folder, shown)
        with open(path, "wb") as f:
            if not take(f, None):
                raise deck.DeckError("the file is empty")
        try:
            look = {"1": True, "0": False}.get(str(asked.get("look") or ""))  # (none: convert.keeps_look's default)
            name, said, where = convert.import_file(path, str(asked.get("as") or "") or None, look)
        except ValueError as error:  # (a refusal: one sentence, nothing written)
            raise deck.DeckError(str(error)) from None
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    return {"name": name, "said": convert.report(said), "slides": where["slides"], "report": os.path.relpath(where["report"], deck.HOME),
            "problems": where["problems"], "history": where["kept"], "missing": where.get("missing", []), "with": len(given),
            "fonts": where.get("fonts", [])}  # (its fonts not available here; those Google Fonts has are offered by the page, core/fonts.js)


# The measuring page (/presentations/<name>/?measure, viewer/measure.js): the talk as the viewer reads it, every
# thing a converter makes a box of keyed (data-k, app/convert/deck_in.py), hidden slides too.
def get_measure(a):
    return converters().module("deck_in").for_measuring(a.get("deck", ""))


def get_exported(self, asked, **_):
    # A file Export made, handed to the browser: to open it (?open=1) or to save it. Only an export:
    # a file in a presentation's exports/, the library's exports/, or the one made for the browser.
    target = os.path.realpath(asked.get("path", ""))
    allowed = [os.path.realpath(p) for p in (deck.presentations_dir(), deck.exports_dir(), os.path.join(deck.cache_dir(), "export"))]
    fine = re.search(r"\.(html|pdf|pptx|zip)$", target) and any(target.startswith(a + os.sep) for a in allowed) and os.path.isfile(target) \
        and (os.sep + "exports" + os.sep in target or target.startswith(allowed[2] + os.sep))
    if not fine:
        return self.send_json({"error": "no such export"}, 404)
    with open(target, "rb") as f:
        blob = f.read()
    name_ = os.path.basename(target)
    self.send_response(200)
    self.send_header("Content-Type", "application/pdf" if name_.endswith(".pdf") else "text/html; charset=utf-8" if name_.endswith(".html")
                     else "application/zip" if name_.endswith(".zip")  # (a Beamer export: beamer_zip)
                     else "application/vnd.openxmlformats-officedocument.presentationml.presentation")
    if asked.get("open") != "1":
        self.send_header("Content-Disposition", "attachment; filename*=UTF-8''" + urllib.parse.quote(name_))
    self.send_header("Content-Length", str(len(blob)))
    self.end_headers()
    self.wfile.write(blob)
    if target.startswith(allowed[2] + os.sep):
        os.remove(target)
    return None


def post_convert(self, query, length, **_):
    # Export as PowerPoint or Beamer (core/convert.js): the measuring page's places and pictures come with it, so it may be large.
    # Import (core/convert.js, SlideConvert.import): ?file=<its name> and the file itself as the body, as /api/upload-asset takes one.
    if length > 256 * 1024 * 1024:
        return self.send_json({"error": "the request is too large"}, 413)
    asked = {k: v[0] for k, v in urllib.parse.parse_qs(query).items()}
    if "file" in asked:
        answer = import_now(asked, self.body(256 * 1024 * 1024), 256 * 1024 * 1024)
        refresh_later(self.base)  # (the new slides' pictures, drawn once nothing changes for a moment)
        return self.send_json(answer)
    try:
        request = json.loads(b"".join(self.body(256 * 1024 * 1024)) or b"{}")
    except ValueError as e:
        return self.send_json({"error": f"bad request: {e}"}, 400)
    return self.send_json(convert_now(request if isinstance(request, dict) else {}))


def post_export(self, request, text, name, **_):
    # Export (2026-12-01): one kind of file, with or without the speaker notes; HTML or PDF; pictures
    # shrunk if asked. It always refreshes the presentation's own copy (presentations/<name>/exports/),
    # unless "copy" is false and it goes elsewhere: to "out" (a path the user chose), or to the browser.
    if not name:
        return self.send_json({"error": "say which presentation"}, 400)
    flags = (["--with-notes"] if request.get("notes") is True else []) + (["--pdf"] if request.get("pdf") is True else [])
    if request.get("pdf") is True and request.get("slides") is True:
        flags.append("--slides-only")
    if prefs.load()["effective"].get("export.pdf_backup", True) is False:
        flags.append("--no-pdf-backup")  # (Preferences, or the Export dialog's Advanced: no PDF backup beside the copy)
    shrink = request.get("shrink")
    if isinstance(shrink, (int, float)) and not isinstance(shrink, bool) and shrink > 0:
        quality = request.get("quality") if isinstance(request.get("quality"), (int, float)) else 0.85
        flags += ["--shrink", str(int(shrink)), "--quality", str(max(0.3, min(1.0, float(quality))))]
    out = text("out")
    if out:
        out = os.path.abspath(os.path.expanduser(out))
        if not os.path.isdir(os.path.dirname(out)):
            return self.send_json({"error": f"there is no folder {os.path.dirname(out)}"}, 400)
    elif request.get("browser") is True and request.get("copy") is False:
        out = os.path.join(deck.cache_dir(), "export", os.path.basename(text("as") or f"{name}.html"))  # (handed to the browser, then gone)
        os.makedirs(os.path.dirname(out), exist_ok=True)
    if out:
        flags += ["--out", out] + (["--no-copy"] if request.get("copy") is False else [])
    done = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", name, *flags], cwd=deck.HOME,
                          capture_output=True, text=True, timeout=900, env={**os.environ, "SLIDE_DECK_HOME": deck.HOME})
    made = re.search(r"^wrote (.+?): ", done.stdout, re.M)
    if done.returncode or not made:
        return self.send_json({"error": (done.stderr.strip() or done.stdout.strip() or "the export failed").splitlines()[-1]}, 400)
    written = os.path.abspath(os.path.join(deck.HOME, made.group(1)))
    kept = re.search(r"^  the presentation's copy: (.+)$", done.stdout, re.M)
    size = os.path.getsize(written)
    return self.send_json({"path": written, "file": os.path.basename(written), "folder": os.path.dirname(written),
                           "copy": os.path.abspath(os.path.join(deck.HOME, kept.group(1))) if kept else "",
                           "size": f"{size / 1048576:.1f} MB" if size >= 1048576 else f"{size / 1024:.0f} kB", "said": done.stdout.strip()})
