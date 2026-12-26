"""Where a slide is used, and its likely copies (the editor's "Used in N" panel, editor/uses.js).

A slide is one file that several presentations can show. Copies drift: a slide copied for one talk
("Save a copy just for this presentation", Copy on the library page, a folder copied by hand) is
fixed in one place and stale in the other. This module lists every place that shows a slide and
the slides that look like copies of it, and can make the presentations that show a copy show the
slide itself instead (one commit), so a slide is fixed once.

A copy is told by its words, and by what it says it was copied from: a copy the tool makes carries
data-copy-of="<the original's id>" on its section (format SPEC §3; ./slide migrate writes it from a
format 1 folder's suffix). Two slides count as copies when their plain words are nearly the same (a
ratio of at least 0.75), or when one says it is a copy of the other, or both of the same slide, and
their words are still alike (0.4). Slides with fewer than 20 characters of words are never called
copies: an empty title slide looks like every other one.
"""

import difflib

import deck

ALIKE = 0.75  # words this alike are a copy, whatever the folders are called
NAMED = 0.4  # words this alike are a copy when the slide says so too (data-copy-of)
SHORT = 20  # fewer characters of words than this: never a copy


def places(slide):
    """Every place that shows `slide`, presentation by presentation, in the library's order:
    [{"talk", "title", "places": [{"n" (its number in the editor, hidden ones counted),
    "shown" (its number when presented, 0 when hidden), "section" (the innermost section's
    title, or ""), "hidden"}]}]."""
    slide, talks = deck.key_of(slide), {}
    for other, use in deck.slide_uses():
        if other == slide:
            talk = talks.setdefault(use["talk"], {"talk": use["talk"], "title": use["title"], "places": []})
            talk["places"].append({k: use[k] for k in ("n", "shown", "section", "hidden")})
    return list(talks.values())


def _named(mine, other):
    """Whether one of the two says it is a copy of the other, or both of the same slide (data-copy-of)."""
    if mine.get("copyOf") and mine["copyOf"] in (other["id"], other.get("copyOf")):
        return True
    return bool(other.get("copyOf") and other["copyOf"] == mine["id"])


def copies(slide):
    """The slides that look like copies of `slide`, most alike first:
    [{"slide", "id", "folder", "title", "alike" (0..1), "uses": [{"talk", "title", "n", "shown"}]}]."""
    slide = deck.key_of(slide)
    _, slides = deck.library()
    mine = next((s for s in slides if s["slide"] == slide), None)
    if not mine or len(mine["text"]) < SHORT:
        return []
    found = []
    for other in slides:
        if other["slide"] == slide or len(other["text"]) < SHORT:
            continue
        named = _named(mine, other)
        match = difflib.SequenceMatcher(None, mine["text"], other["text"], autojunk=False)
        # (quick_ratio is an upper bound and cheap: most slides are passed over by it alone.)
        if match.quick_ratio() < (NAMED if named else ALIKE):
            continue
        alike = match.ratio()
        if alike >= ALIKE or (named and alike >= NAMED):
            found.append({"slide": other["slide"], "id": other["id"], "folder": other["folder"], "title": other["title"], "alike": round(alike, 2),
                          "uses": [{k: u[k] for k in ("talk", "title", "n", "shown")} for u in other["uses"]]})
    return sorted(found, key=lambda c: -c["alike"])


def use_instead(copy, slide):
    """Every presentation that shows `copy` shows `slide` in its place instead, at the same places
    with the same hidden and transition settings. The copy's folder stays in the library (unused
    now; the library page can delete it). Returns (the presentations changed, files written)."""
    copy, slide = deck.key_of(copy), deck.key_of(slide)
    deck.slide_path(copy)
    deck.slide_path(slide)
    if copy == slide:
        raise deck.DeckError("that is the same slide")
    changed, written = [], []
    for name, manifest in deck.manifests():
        found =[e for e in deck.walk(manifest["outline"]) if e["slide"] == copy]
        if not found:
            continue
        for entry in found:
            entry["item"]["slide"] = slide
        written.append(deck.save(name, manifest))
        changed.append(name)
    return changed, written
