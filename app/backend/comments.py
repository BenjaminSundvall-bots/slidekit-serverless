"""A slide's comments (0.2, the Library track): comments.json beside its slide.html, as
format/SPEC.md 3 (Comments) says. Notes to self and instructions ("todo") on an element of the
slide, named by its id, or on the whole slide; resolved with an answer; never exported (an export
takes only the files a slide names, and nothing names this one).

The editor reads and changes them through /api/comments (app/backend/routes/slides.py), one commit per change;
editor/comments.js draws the markers and the Comments panel. Claude reads and writes the same file
when asked to "do the comments" (the chat's instructions, app/backend/chat.py, and the skill).
"""
import datetime
import json
import os
import re

import deck
import places

FILE = "comments.json"
KINDS = ("note", "todo")


def path_of(slide):
    """The comments file of a slide (which may not exist yet); refuses anything that is not a slide."""
    deck.slide_path(slide)
    return os.path.join(deck.slide_dir(slide), FILE)


def read(slide):
    """The slide's comments, oldest first ([] without a file, or with one that cannot be read)."""
    data = places.read_json(path_of(slide))
    found = data.get("comments") if isinstance(data, dict) else None
    return [c for c in found if isinstance(c, dict) and isinstance(c.get("id"), str)] if isinstance(found, list) else []


def write(slide, comments):
    """Writes the comments (atomically); the file is taken away when none are left. Returns its path."""
    path = path_of(slide)
    if not comments:
        if os.path.exists(path):
            os.remove(path)
        return path
    places.write_atomic(path, json.dumps({"comments": comments}, indent=2, ensure_ascii=False) + "\n", sync=True)
    return path


def author():
    """Who writes a comment: the library's git user name, else nothing."""
    ok, name = deck.git(deck.slides_dir(), "config", "user.name")
    return name.strip() if ok else ""


def fresh_id(comments):
    taken = [int(m.group(1)) for c in comments for m in [re.fullmatch(r"c(\d+)", c.get("id", ""))] if m]
    return f"c{max(taken, default=0) + 1}"


def clean_text(text):
    text = str(text or "").strip()
    if not text:
        raise deck.DeckError("a comment needs some text")
    return text


MARKS = ("pen", "arrow", "box")


def number(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise deck.DeckError("a mark's points are numbers")
    return round(float(value), 1) if value != int(value) else int(value)


def clean_marks(marks):
    """Marks drawn with a comment (SPEC 3, Comments), checked and rounded; [] for none."""
    if not marks:
        return []
    if not isinstance(marks, list) or len(marks) > 200:
        raise deck.DeckError("marks: a list of at most 200")
    out = []
    for mark in marks:
        if not isinstance(mark, dict) or mark.get("kind") not in MARKS:
            raise deck.DeckError("a mark is a pen stroke, an arrow or a box")
        points = mark.get("points")
        if not isinstance(points, list) or not 2 <= len(points) <= 2000 or not all(isinstance(p, list) and len(p) == 2 for p in points):
            raise deck.DeckError("a mark has two or more points, each [x, y]")
        made = {"kind": mark["kind"], "points": [[number(x), number(y)] for x, y in points]}
        if isinstance(mark.get("colour"), str) and re.fullmatch(r"#[0-9a-fA-F]{6}", mark["colour"]):
            made["colour"] = mark["colour"]
        out.append(made)
    return out


def clean_area(area):
    """[x, y, width, height] of the place a comment is about, or None."""
    if not area:
        return None
    if not isinstance(area, list) or len(area) != 4:
        raise deck.DeckError("an area is [x, y, width, height]")
    return [number(v) for v in area]


def add(slide, text, on="", kind="note", by=None, marks=None, area=None):
    """A new comment on the element `on` (its id; "" for the whole slide), or on an `area`, with
    the `marks` drawn with it. Returns (it, path)."""
    comments = read(slide)
    comment = {"id": fresh_id(comments)}
    if on:
        comment["on"] = str(on)
    if clean_area(area):
        comment["area"] = clean_area(area)
    if clean_marks(marks):
        comment["marks"] = clean_marks(marks)
    comment["text"] = clean_text(text)
    comment["kind"] = kind if kind in KINDS else "note"
    who = author() if by is None else by
    if who:
        comment["by"] = who
    comment["made"] = datetime.datetime.now().astimezone().isoformat(timespec="seconds")
    comments.append(comment)
    return comment, write(slide, comments)


def change(slide, comment_id, fields):
    """Changes one comment: its text, kind, element, area, marks, resolved and answer. Returns (it, path)."""
    comments = read(slide)
    found = next((c for c in comments if c.get("id") == comment_id), None)
    if found is None:
        raise deck.DeckError("that comment is not there any more")
    if "text" in fields:
        found["text"] = clean_text(fields["text"])
    if fields.get("kind") in KINDS:
        found["kind"] = fields["kind"]
    if "on" in fields:
        if fields["on"]:
            found["on"] = str(fields["on"])
        else:
            found.pop("on", None)
    for key, clean in (("marks", clean_marks), ("area", clean_area)):
        if key in fields:
            if clean(fields[key]):
                found[key] = clean(fields[key])
            else:
                found.pop(key, None)
    if "resolved" in fields:
        if fields["resolved"]:
            found["resolved"] = True
        else:
            found.pop("resolved", None)
            found.pop("answer", None)
    if isinstance(fields.get("answer"), str):
        if fields["answer"].strip():
            found["answer"] = fields["answer"].strip()
        else:
            found.pop("answer", None)
    return found, write(slide, comments)


def delete(slide, comment_id):
    """Takes one comment away ("resolved" to take every resolved one). Returns the path."""
    comments = read(slide)
    left = [c for c in comments if not (c.get("resolved") if comment_id == "resolved" else c.get("id") == comment_id)]
    if len(left) == len(comments):
        raise deck.DeckError("that comment is not there any more")
    return write(slide, left)


def open_count(slides):
    """{slide: the number of open comments} for those of `slides` that have any (the slide list's marks)."""
    out = {}
    for slide in slides:
        try:
            n = sum(1 for c in read(slide) if not c.get("resolved"))
        except deck.DeckError:
            continue
        if n:
            out[slide] = n
    return out
