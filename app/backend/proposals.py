"""Claude's suggestions: a staging copy it writes into, compared with the real files, piece by piece.

Claude never writes the library's own files. Each presentation's chat has a staging folder,
.cache/proposals/<talk>/ (git-ignored, like all of .cache/), with two copies of the library's
text files, slides/ and presentations/ as they are mirrored:

    work/   what Claude reads and writes: the library as it would be with its suggestions
    base/   the same files as they were when Claude started from them

A suggestion is a difference between base/ and work/. Slide files are one element per line,
so a line diff (difflib) is close to an element diff: each changed run of lines is one piece,
"changed", "added" or "removed". A new file, a file taken away and a change to a presentation
file (said in words: slides added, taken out, moved) are one piece each. Accepting a piece
writes exactly it into the real file, at the place where base/ had those lines, and only if
the real file still has them there; otherwise it is a conflict and nothing is written. The
piece is then also written into base/, so it is no longer a difference. Discarding a piece
writes base/'s lines back into work/.

Before every turn, prepare() brings base/ and work/ up to the real files, except files that
still hold suggestions not yet decided: those stay as they are, so a later turn builds on what
is pending. Assets (pictures, videos) are not copied; Claude names them, and the real ones are
used to draw a staged slide.
"""
import difflib
import hashlib
import json
import os
import re
import shutil
import threading

import deck
import history as versions
import places

LOCK = threading.RLock()
TEXT = (".html", ".json", ".md")


class SharedSlides(deck.DeckError):
    """Accepting would change slides that other presentations show too, which was not said to be meant."""

    def __init__(self, slides):
        super().__init__("these slides are used in other presentations too: " + ", ".join(s["slide"] for s in slides))
        self.slides = slides


def folder(talk):
    deck.presentation_path(talk)  # a plain name, or DeckError
    return os.path.join(deck.HOME, ".cache", "proposals", talk)


def work_dir(talk):
    return os.path.join(folder(talk), "work")


def base_dir(talk):
    return os.path.join(folder(talk), "base")


def _read(path):
    try:
        with open(path, encoding="utf-8") as f:
            return f.read()
    except (OSError, UnicodeDecodeError):
        return None


def _write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    places.write_atomic(path, text, suffix=".part")


def _remove(path):
    try:
        os.remove(path)
    except FileNotFoundError:
        pass


def _files(top):
    """The text files under top's slides/ and presentations/, as paths relative to top ("slides/a/b.html")."""
    out = set()
    for part in ("slides", "presentations"):
        for where, dirs, files in os.walk(os.path.join(top, part)):
            dirs[:] = [d for d in dirs if d != "assets" and not d.startswith(".")]
            for file in files:
                if file.endswith(TEXT) and not file.startswith("."):
                    out.add(os.path.relpath(os.path.join(where, file), top).replace(os.sep, "/"))
    return out


def _pending(talk, rel):
    return _read(os.path.join(work_dir(talk), rel)) != _read(os.path.join(base_dir(talk), rel))


def prepare(talk):
    """base/ and work/ as the real files are now, except files with suggestions not decided. Returns work/."""
    with LOCK:
        work, base = work_dir(talk), base_dir(talk)
        stamps_path = os.path.join(folder(talk), "stamps.json")
        stamps = places.read_json(stamps_path, {})
        real = _files(deck.HOME)
        for rel in real:
            path = os.path.join(deck.HOME, rel)
            try:
                info = os.stat(path)
            except OSError:
                continue
            stamp = [info.st_mtime_ns, info.st_size]
            there = os.path.isfile(os.path.join(work, rel)) and os.path.isfile(os.path.join(base, rel))
            if there and stamps.get(rel) == stamp:
                continue
            if (there or os.path.exists(os.path.join(work, rel)) or os.path.exists(os.path.join(base, rel))) and _pending(talk, rel):
                continue
            text = _read(path)
            if text is None:
                continue
            _write(os.path.join(base, rel), text)
            _write(os.path.join(work, rel), text)
            stamps[rel] = stamp
        for rel in (_files(work) | _files(base)) - real:
            if not _pending(talk, rel):
                _remove(os.path.join(work, rel))
                _remove(os.path.join(base, rel))
                stamps.pop(rel, None)
        os.makedirs(folder(talk), exist_ok=True)
        _write(stamps_path, json.dumps(stamps))
        return work


# ---------------------------------------------------------------- the pieces

def _lines(text):
    return (text or "").splitlines(keepends=True)


def _opcodes(a, b):
    return [op for op in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes() if op[0] != "equal"]


def locate(base_lines, real_lines, i1, i2):
    """Where base lines i1:i2 are in the real file now, as (r1, r2), when they are there unchanged
    and in one run (for an insertion, i1 == i2: when nothing was put in at that place); else None."""
    mapping = {}
    for tag, a1, a2, b1, _b2 in difflib.SequenceMatcher(None, base_lines, real_lines, autojunk=False).get_opcodes():
        if tag == "equal":
            for k in range(a2 - a1):
                mapping[a1 + k] = b1 + k
    if i2 > i1:
        if any(k not in mapping for k in range(i1, i2)) or any(mapping[k] != mapping[i1] + k - i1 for k in range(i1, i2)):
            return None
        return mapping[i1], mapping[i1] + (i2 - i1)
    before = mapping.get(i1 - 1, None) if i1 > 0 else -1
    after = mapping.get(i1, None) if i1 < len(base_lines) else len(real_lines)
    if before is None or after is None or before + 1 != after:
        return None
    return after, after


def _zones(lines):
    """For each line: "notes", "handout" or "slide", by the <aside> it is in."""
    out, zone = [], "slide"
    for line in lines:
        opened = re.search(r"""<aside\b[^>]*\bclass\s*=\s*["'][^"']*(?<![\w-])(notes|lecture-notes)(?![\w-])""", line)
        if opened:
            zone = "notes" if opened.group(1) == "notes" else "handout"
        out.append(zone)
        if "</aside>" in line:
            zone = "slide"
    return out


def _talk_of(rel):
    m = re.fullmatch(r"presentations/([A-Za-z0-9][A-Za-z0-9_-]*)/presentation\.json", rel)
    return m.group(1) if m else None


def _outline_words(before, after):
    """A change to a presentation file in words."""
    try:
        a, b = json.loads(before or "{}"), json.loads(after or "{}")
        old = [e["slide"] for e in deck.walk(deck.tidy_outline(a.get("outline"), file=True))]
        new = [e["slide"] for e in deck.walk(deck.tidy_outline(b.get("outline"), file=True))]
    except (ValueError, deck.DeckError, AttributeError) as e:
        return [f"the presentation file would not be valid: {e}"]
    words = []
    added = [s for s in new if s not in old]
    gone = [s for s in old if s not in new]
    if added:
        words.append("adds " + ", ".join(f"{s} (as slide {new.index(s) + 1})" for s in added))
    if gone:
        words.append("takes out " + ", ".join(gone))
    kept_old, kept_new = [s for s in old if s in new], [s for s in new if s in old]
    if kept_old != kept_new:
        words.append("changes the order of the slides")
    if [c["section"] for c in _chapters(a.get("outline"))] != [c["section"] for c in _chapters(b.get("outline"))]:
        words.append("changes the sections")
    for key in sorted(set(a) | set(b)):
        if key != "outline" and a.get(key) != b.get(key):
            words.append(f"changes its {key}")
    if not words and a.get("outline") != b.get("outline"):
        words.append("changes how slides are shown (hidden, transitions)")
    return words or ["changes the file's layout only"]


def _chapters(outline):
    out = []
    for item in outline if isinstance(outline, list) else []:
        if isinstance(item, dict) and "section" in item:
            out.append(item)
            out.extend(_chapters(item.get("items")))
    return out


def pieces(talk):
    """Every suggestion not yet decided, in file order: {"id", "file", "kind", "where", "before",
    "after", "words", "conflict", and for line pieces "i1", "i2", "j1", "j2"}."""
    with LOCK:
        work, base = work_dir(talk), base_dir(talk)
        out = []
        for rel in sorted(_files(work) | _files(base)):
            wt, bt = _read(os.path.join(work, rel)), _read(os.path.join(base, rel))
            if wt == bt:
                continue
            rt = _read(os.path.join(deck.HOME, rel))
            ident = lambda *parts: hashlib.sha1("\0".join(str(p) for p in (rel, *parts)).encode()).hexdigest()[:12]  # noqa: E731
            if bt is None:
                out.append({"id": ident("new", wt), "file": rel, "kind": "new-file", "where": "file", "before": "", "after": wt,
                            "words": ["a new file"], "conflict": "" if rt in (None, wt) else "a file of that name was made meanwhile"})
            elif wt is None:
                out.append({"id": ident("gone", bt), "file": rel, "kind": "delete-file", "where": "file", "before": bt, "after": "",
                            "words": ["deletes the file"], "conflict": "" if rt == bt else "the file was changed meanwhile"})
            elif _talk_of(rel):
                out.append({"id": ident("talk", bt, wt), "file": rel, "kind": "presentation", "where": "file", "before": bt, "after": wt,
                            "words": _outline_words(bt, wt), "conflict": "" if rt == bt else "the presentation was changed meanwhile"})
            else:
                bl, wl, rl = _lines(bt), _lines(wt), _lines(rt)
                zones = _zones(bl)
                wzones = _zones(wl)
                seen = {}
                for tag, i1, i2, j1, j2 in _opcodes(bl, wl):
                    # An id by what the piece is, not where: deciding one piece moves the lines of the others.
                    what = ("".join(bl[i1:i2]), "".join(wl[j1:j2]))
                    seen[what] = seen.get(what, 0) + 1
                    kind = {"replace": "changed", "insert": "added", "delete": "removed"}[tag]
                    where = (zones[i1:i2] or wzones[j1:j2] or ["slide"])[0]
                    there = rt is not None and locate(bl, rl, i1, i2) is not None
                    out.append({"id": ident(tag, *what, seen[what]), "file": rel, "kind": kind, "where": where,
                                "before": "".join(bl[i1:i2]), "after": "".join(wl[j1:j2]), "words": [], "i1": i1, "i2": i2, "j1": j1, "j2": j2,
                                "conflict": "" if there else ("the file is gone" if rt is None else "these lines were changed meanwhile")})
        return out


# ---------------------------------------------------------------- showing them on a slide

def _elements(lines):
    """The top-level elements of a slide file as (first line, line after the last)."""
    tags = [(k, len(line) - len(line.lstrip(" "))) for k, line in enumerate(lines)
            if re.match(r"\s*<[A-Za-z]", line) and not re.match(r"\s*<section\b", line)]
    if not tags:
        return []
    indent = min(i for _k, i in tags)
    starts = [k for k, i in tags if i == indent]
    ends = [k for k, line in enumerate(lines) if re.match(r"\s*</section>", line)]
    out = []
    for n, k in enumerate(starts):
        stop = starts[n + 1] if n + 1 < len(starts) else next((e for e in ends if e > k), len(lines))
        out.append((k, stop))
    return out


def mark(text, ranges):
    """The text with data-suggest="<kind>" on each top-level element that a range (a, b, kind) touches."""
    lines = _lines(text)
    marks = {}
    for start, stop in _elements(lines):
        for a, b, kind in ranges:
            if start < max(b, a + 1) and stop > a:
                marks[start] = kind if marks.get(start) in (None, kind) else "changed"
    for k, kind in marks.items():
        lines[k] = re.sub(r"^(\s*<[A-Za-z][\w-]*)", lambda m: f'{m.group(1)} data-suggest="{kind}"', lines[k], count=1)
    return "".join(lines)


def view(talk):
    """What the editor shows: the pieces, and per slide file its texts before and after with the changed elements marked."""
    found = pieces(talk)
    try:
        listed = deck.slide_files(talk)
    except deck.DeckError:
        listed = []
    files = {}
    for p in found:
        rel = p["file"]
        if rel in files or not rel.startswith("slides/") or not rel.endswith(".html"):
            continue
        mine = [q for q in found if q["file"] == rel]
        bt = _read(os.path.join(base_dir(talk), rel)) or ""
        wt = _read(os.path.join(work_dir(talk), rel)) or ""
        files[rel] = {"places": [n for n, s in enumerate(listed) if "slides/" + s == rel],
                      "before": mark(bt, [(q["i1"], q["i2"], q["kind"]) for q in mine if "i1" in q and q["i2"] > q["i1"]]),
                      "after": mark(wt, [(q["j1"], q["j2"], q["kind"]) for q in mine if "j1" in q and q["j2"] > q["j1"]] if mine[0]["kind"] != "new-file"
                                    else [(0, len(_lines(wt)), "added")])}
    return {"pieces": found, "files": files, "work": os.path.relpath(work_dir(talk), deck.HOME)}


# ---------------------------------------------------------------- deciding

def _apply_lines(target, chosen, into):
    """target's lines with each chosen piece's work lines put in; `into` maps a piece to its (r1, r2) in target."""
    lines = _lines(target)
    for p, (r1, r2) in sorted(((p, into(p)) for p in chosen), key=lambda x: -x[1][0]):
        lines[r1:r2] = _lines(p["after"])
    return "".join(lines)


def accept(talk, ids, everyone=False):
    """Writes the chosen pieces into the real files, as one commit. Pieces in conflict are left
    and said. A slide that other presentations show is changed only with `everyone`
    (SharedSlides otherwise). {"accepted": ids, "conflicts": [{"id", "why"}], "history", "files": {slide: text}}."""
    with LOCK:
        found = {p["id"]: p for p in pieces(talk)}
        missing = [i for i in ids if i not in found]
        if missing and len(missing) == len(ids):
            raise deck.DeckError("those suggestions are no longer there (decided already, or changed by a newer turn)")
        chosen = [found[i] for i in ids if i in found]
        # A presentation that names a slide Claude made needs that file too.
        for p in list(chosen):
            if p["kind"] == "presentation" and not p["conflict"]:
                for q in found.values():
                    if q["kind"] == "new-file" and q not in chosen and q["file"].startswith("slides/") and (q["file"][7:] in p["after"] or (deck.id_in(q.get("after") or "") or "\0") in p["after"]):
                        chosen.append(q)
        conflicts = [{"id": p["id"], "why": p["conflict"]} for p in chosen if p["conflict"]]
        chosen = [p for p in chosen if not p["conflict"]]
        shared = []
        for rel in dict.fromkeys(p["file"] for p in chosen):
            if rel.startswith("slides/") and os.path.isfile(os.path.join(deck.HOME, rel)):
                users = deck.users_of(rel[7:], talk)
                if users:
                    shared.append({"slide": rel[7:], "users": users})
        if shared and not everyone:
            raise SharedSlides(shared)
        written, texts = [], {}
        base = base_dir(talk)
        by_file = {}
        for p in chosen:
            by_file.setdefault(p["file"], []).append(p)
        order = {"new-file": 0, "presentation": 1, "delete-file": 3}
        for rel, group in sorted(by_file.items(), key=lambda item: order.get(item[1][0]["kind"], 2)):
            real = os.path.join(deck.HOME, rel)
            kind = group[0]["kind"]
            if kind == "delete-file" and rel.startswith("slides/") and deck.users_of(rel[7:]):
                # Still named by a presentation (this one's change may have been left out): not deleted.
                conflicts.append({"id": group[0]["id"], "why": "a presentation still shows this slide"})
                chosen = [p for p in chosen if p is not group[0]]
                continue
            if kind == "new-file":
                text = deck.write_slide(rel[7:], group[0]["after"]) if rel.startswith("slides/") else group[0]["after"]
                if not rel.startswith("slides/"):
                    _write(real, text)
                _write(os.path.join(base, rel), group[0]["after"])
                written.append(real)
                texts[rel[7:]] = text
            elif kind == "delete-file":
                if rel.startswith("slides/"):
                    written += deck.delete_slides([rel[7:]])
                else:
                    _remove(real)
                    written.append(real)
                _remove(os.path.join(base, rel))
            elif kind == "presentation":
                manifest = json.loads(group[0]["after"])
                if not isinstance(manifest, dict):
                    raise deck.DeckError(f"{rel} as Claude wrote it is not an object")
                written.append(deck.save(_talk_of(rel), manifest))
                _write(os.path.join(base, rel), group[0]["after"])
            else:
                bt, rt = _read(os.path.join(base, rel)), _read(real)
                bl, rl = _lines(bt), _lines(rt)
                new_real = _apply_lines(rt, group, lambda p: locate(bl, rl, p["i1"], p["i2"]))
                new_base = _apply_lines(bt, group, lambda p: (p["i1"], p["i2"]))
                if rel.startswith("slides/"):
                    texts[rel[7:]] = deck.write_slide(rel[7:], new_real)
                else:
                    _write(real, new_real)
                _write(os.path.join(base, rel), new_base)
                written.append(real)
        count = f"{len(chosen)} suggestion{'s' if len(chosen) != 1 else ''}"
        history = versions.commit_now(written, versions.items_of(written), "edit", f"{count} of Claude's") if written else ""
        if written:
            deck._LIBRARY["at"] = deck._CHANGES["at"] = 0.0
        return {"accepted": [p["id"] for p in chosen], "conflicts": conflicts, "history": history, "files": texts,
                "gone": missing}


def discard(talk, ids):
    """Takes the chosen pieces back out of work/. Returns the ids discarded."""
    with LOCK:
        found = {p["id"]: p for p in pieces(talk)}
        chosen = [found[i] for i in ids if i in found]
        work, base = work_dir(talk), base_dir(talk)
        by_file = {}
        for p in chosen:
            by_file.setdefault(p["file"], []).append(p)
        for rel, group in by_file.items():
            kind = group[0]["kind"]
            if kind == "new-file":
                _remove(os.path.join(work, rel))
            elif kind in ("delete-file", "presentation"):
                _write(os.path.join(work, rel), _read(os.path.join(base, rel)) or "")
            else:
                lines = _lines(_read(os.path.join(work, rel)))
                for p in sorted(group, key=lambda p: -p["j1"]):
                    lines[p["j1"]:p["j2"]] = _lines(p["before"])
                _write(os.path.join(work, rel), "".join(lines))
        return [p["id"] for p in chosen]


def staged_text(talk, slide):
    """A slide's text as Claude would have it, or None when it suggests nothing for it."""
    rel = "slides/" + slide
    wt = _read(os.path.join(work_dir(talk), rel))
    return wt if wt is not None and wt != _read(os.path.join(base_dir(talk), rel)) else None


def staged_bundle(talk, only=None, slide=None, staged=True):
    """deck.bundle with the slides' texts as Claude would have them (with `staged`); `slide` shows
    that one slide (a new one, say) in the talk's theme in place of slide `only`."""
    slide = deck.key_of(slide) if slide else slide
    data = deck.bundle(talk, only if only else (1 if slide else None))
    if not staged and not slide:
        return data
    if staged:
        # The presentation file as Claude would have it: its theme, footer and header draw every slide.
        rel = os.path.relpath(deck.presentation_path(talk), deck.HOME).replace(os.sep, "/")
        wt = _read(os.path.join(work_dir(talk), rel))
        if wt is not None and wt != _read(os.path.join(base_dir(talk), rel)):
            try:
                manifest = json.loads(wt)
            except ValueError:
                manifest = None
            if isinstance(manifest, dict):
                if isinstance(manifest.get("theme"), dict):
                    data["theme"] = manifest["theme"]
                if isinstance(manifest.get("footer"), dict):
                    data["footer"] = {k: str(v) for k, v in manifest["footer"].items()}
                data["header"] = manifest.get("header") is not False
    if slide:
        text = staged_text(talk, slide) if staged else None
        if text is None:
            text = deck.read_slide(slide)
        data["slides"] = [{"file": slide, "id": deck.id_of(slide), "chapter": "", "sub": [], "text": text, "assets": deck.folder_of(slide)}]
        return data
    for s in data["slides"]:
        text = staged_text(talk, s["file"])
        if text is not None:
            s["text"] = text
    return data


def forget(talk):
    """Everything staged for this talk, gone (base and work too)."""
    with LOCK:
        shutil.rmtree(folder(talk), ignore_errors=True)
