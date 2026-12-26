#!/usr/bin/env python3
"""A slide's layout areas in its own file (docs/TEXT-AND-LAYOUT.md §7; format SPEC §3, Areas).

Each slide says its layout and the version it was applied from (`data-layout="two-col 5c1e"` on the
section) and holds the layout's areas, `<div data-area="…">`, each with the things the layout places
there in their order. A built-in (flow) layout's areas carry no box: the reader draws their things in
the slide body as before (theme/deck.js), so `rewrite(text, layouts)` puts each thing in the area the
layout's CSS draws it in and keeps the things in their order wherever that order is what places them
(a column of text); two columns say their column by area, and a positioned layout's areas (made in the
layout editor) carry the slot's box in slide px. Things placed by hand stay outside the areas, before
(behind) or after (in front), as the layers rule has them (app/backend/layers.py runs first). Lines of the
file are moved whole; a thing's lines are indented two more, except where that would change what it
shows (a <pre>, a <textarea>). Used for a new slide (deck.with_areas) and by looks.py.

usage: areas.py [--library DIR] SLIDE.html...   (prints what would change; nothing is written)
"""
import hashlib
import json
import os
import re
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import deck  # noqa: E402
import layers  # noqa: E402

HEADINGS = {"h1", "h2", "h3"}

# A thing is its wrapper, <div class="el el-<type>"> (format 2.0, format/SPEC.md §3): its type is read from the wrapper,
# the class names from the format's rules (format/rules/slide-html.json, "things"), where they stand once.
with open(os.path.join(deck.ROOT, "format", "rules", "slide-html.json"), encoding="utf-8") as _f:
    THINGS = json.load(_f)["things"]


def classes(node):
    return (node["attrs"].get("class") or "").split()


def thing_type(node):
    """A wrapper's type (text, picture, video…), None for an element that is no wrapper."""
    said = classes(node)
    if node["tag"] != "div" or THINGS["class"] not in said:
        return None
    prefix = THINGS["prefix"]
    return next((c[len(prefix):] for c in said if c.startswith(prefix) and c[len(prefix):] in THINGS["types"]), None)


def shown(node):
    """What a thing shows: the element its wrapper holds alone; the node itself for a wrapper of several, a group, and an
    element that is no wrapper (rewrite() hands the assigners a wrapper's first element)."""
    kind = thing_type(node)
    return node["kids"][0] if kind and kind != "group" and len(node["kids"]) == 1 else node


def heading(node, tags=HEADINGS):
    """A title's heading (h1 to h3): a text thing holding one, or the heading element itself."""
    return shown(node)["tag"] in tags if thing_type(node) in (None, "text") else False


def load_layouts(library=None):
    """Every layout by name: the tool's, then the library's own (which win, as app/backend/looks.py has it), its
    areas numbered (deck.areas_numbered)."""
    found = {}
    for folder in [os.path.join(deck.APP, "theme", "layouts")] + ([os.path.join(library, "layouts")] if library else []):
        if not os.path.isdir(folder):
            continue
        for name in sorted(os.listdir(folder)):
            if name.endswith(".json"):
                try:
                    with open(os.path.join(folder, name), encoding="utf-8") as f:
                        data = json.load(f)
                except (OSError, ValueError):
                    continue
                found[data.get("name") or name[:-5]] = deck.areas_numbered(data)
    return found


def version(data):
    """The first four hex digits of a hash of a layout's areas (their boxes, order and links)."""
    slots = [{k: s.get(k) for k in ("x", "y", "w", "h")} | ({"continues": str(s["continues"])} if s.get("continues") else {})
             for s in data.get("slots") or [] if isinstance(s, dict)]
    said = json.dumps({"slots": slots, "positioned": bool(data.get("positioned"))}, sort_keys=True)
    return hashlib.sha1(said.encode("utf-8")).hexdigest()[:4]


def title_of(data):
    """The number of the layout's area for the slide's heading (the one whose default is a heading), None without one."""
    return next((s["name"] for s in data.get("slots") or [] if s.get("default") == "heading"), None)


def layout_of(section, layouts):
    """The layout a section is drawn in: the first of its classes that names one, else plain."""
    for name in classes(section):
        if name in layouts:
            return name
    return "plain"


def assign(name, data, things):
    """Each thing's area on a slide written without areas (a list of numbers, one per thing), as its layout draws it:
    the heading that opens it (in a positioned layout, its first heading) in the heading's area, the others one in
    each of the other areas in order, the last one taking all that is left. In Two columns they go left and right in
    turn. An area that takes what runs over from another starts empty."""
    slots = data.get("slots") or []
    title, onto = title_of(data), {s["continues"] for s in slots if s.get("continues")}
    first = next((i for i, n in enumerate(things) if heading(n)), None) if data.get("positioned") else 0 if things and heading(things[0]) else None
    free = [s["name"] for s in slots if s["name"] != title and s["name"] not in onto] or [s["name"] for s in slots]
    out, k = [], 0
    for i in range(len(things)):
        if title and i == first:
            out.append(title)
            continue
        out.append((free[k % len(free)] if name == "two-col" else free[min(k, len(free) - 1)]) if free else None)
        k += 1
    return out


def indented(chunk, by="  "):
    """Each line one step further in, but the text inside a <pre> or <textarea> (its line breaks and spaces are its
    content): the line a <pre> starts on is indented, the lines after it up to its end are not (as the editor writes)."""
    return _outside_pre(chunk, lambda line: by + line if line.strip() else line)


def dedented(chunk, by="  "):
    """indented's inverse: one step less in, but the text inside a <pre> or <textarea>."""
    return _outside_pre(chunk, lambda line: line[len(by):] if line.startswith(by) else line)


def _outside_pre(chunk, change):
    """The chunk with `change` made to each line that does not start inside a <pre> or <textarea>."""
    out, inside = [], None
    for line in chunk.splitlines(True):
        out.append(change(line) if inside is None else line)
        at = 0
        while True:
            if inside is None:
                m = re.compile(r"<(pre|textarea)\b", re.I).search(line, at)
                if not m:
                    break
                inside, at = m.group(1).lower(), m.end()
            else:
                m = re.compile(rf"</{inside}\s*>", re.I).search(line, at)
                if not m:
                    break
                inside, at = None, m.end()
    return "".join(out)


def has_areas(text):
    """Whether the slide already names its layout's version (data-layout on its <section>) or holds an area (a
    <div data-area> directly in the section), read as HTML: the words in a comment, in a code block or in an
    attribute's value are not an area."""
    top = deck.SECTION.match(text or "")
    if top and re.search(r"\sdata-layout\s*=", top.group(2)):
        return True
    parser = layers.Children(text)
    parser.feed(text)
    parser.close()
    return any("data-area" in kid["attrs"] for parent, kids in parser.kids.values() if parent["tag"] == "section" for kid in kids)


def rewrite(text, layouts, given=None):
    """The slide's text with its layout's areas, and what was said (or why it was left). `given(name, data, things)`,
    when there, says each thing's area and the order they are written in ((areas, order), order None: the file's);
    else the layout's own rule
    (as its CSS draws it: the migration's parity)."""
    if has_areas(text):
        return text, []
    text, said = layers.rewrite(text)
    parser = layers.Children(text)
    parser.feed(text)
    parser.close()
    sections = [p for p, _kids in parser.kids.values() if p["tag"] == "section"]
    if len(re.findall(r"<section\b", re.sub(r"<!--.*?-->", "", text, flags=re.S))) > 1:
        return text, said + ["more than one <section>: left as it is"]
    if len(sections) != 1:
        return text, said  # (an empty slide: nothing to place)
    section = sections[0]
    children = parser.kids[id(section)][1]
    name = layout_of(section, layouts)
    data = layouts.get(name) or layouts.get("plain") or {"slots": [{"name": "1", "default": "heading"}, {"name": "2"}]}
    positioned = bool(data.get("positioned"))
    items = [k for k, c in enumerate(children) if c["tag"] not in layers.UNLAYERED and not layers.by_hand(c)]
    # (a wrapper by what it holds: its first element tells its area)
    things = [c["kids"][0] if "el" in classes(c) and c["kids"] else c for c in (children[k] for k in items)]
    areas, turn = given(name, data, things) if given else (assign(name, data, things), None)
    slots = [s for s in data.get("slots") or [] if isinstance(s, dict)]
    turn = list(range(len(items))) if turn is None else turn
    order = [s["name"] for s in slots]  # (the areas in their numbers' order)
    inside = [k for k, a in zip(items, areas) if a]
    spans = [layers.whole_lines(text, children[k]) for k in inside]
    if any(s is None for s in spans):
        return text, said + ["two things share a line: left as it is"]
    # The opening tag of the section gets data-layout.
    tag_end = text.index(">", section["start"]) + 1
    open_tag = text[section["start"]:tag_end]
    new_open = open_tag[:-1].rstrip() + f' data-layout="{name} {version(data)}">'
    if inside:
        first = spans[0][0]
        last = max(e for _s, e in spans)
        indent = re.match(r"[ \t]*", text[first:]).group(0)
    else:
        # No thing for the layout: its (empty) areas go where the layout's layer would stand, before the
        # things placed by hand (behind them all; nothing of theirs is drawn) or at the section's end.
        rest = [layers.whole_lines(text, c) for c in children if c["tag"] not in layers.UNLAYERED]
        rest = [r for r in rest if r]
        first = last = rest[0][0] if rest else text.rfind("\n", 0, text.rfind("</section")) + 1
        indent = re.match(r"[ \t]*", text[first:]).group(0) if rest else "  "
    chunks = {k: text[s:e] for k, (s, e) in zip(inside, spans)}
    # What lies between the things that are moved (notes, a comment) stays, after the areas.
    between = []
    if inside:
        covered = sorted(spans)
        for (s0, e0), (s1, _e1) in zip(covered, covered[1:]):
            gap = text[e0:s1]
            if gap.strip():
                between.append(gap if gap.endswith("\n") else gap + "\n")
    block = []
    for a in order:
        slot = next((s for s in slots if s["name"] == a), {})
        # A proportional box (the layout editor's) fits every theme; a positioned layout's px box is its own.
        box = (f' data-box="{" ".join(_frac(v) for v in slot["box"])}"' if isinstance(slot.get("box"), list) and len(slot["box"]) == 4
               else f' style="left:{slot["x"]}px; top:{slot["y"]}px; width:{slot["w"]}px; height:{slot["h"]}px"' if positioned and "x" in slot else "")
        # An area may continue in another (linked areas), with a box of its own or without (theme/flow.js flow()).
        if slot.get("continues"):
            box += f' data-continues="{slot["continues"]}"'
        mine = [items[j] for j in turn if areas[j] == a]
        if not mine:
            block.append(f'{indent}<div data-area="{a}"{box}></div>\n')
            continue
        block.append(f'{indent}<div data-area="{a}"{box}>\n')
        for k in mine:
            chunk = chunks[k]
            block.append(indented(chunk if chunk.endswith("\n") else chunk + "\n"))
        block.append(f"{indent}</div>\n")
    new = text[:first] + "".join(block) + "".join(between) + text[last:]
    new = new[:section["start"]] + new_open + new[tag_end:]
    moved = sum(1 for k in inside)
    said.append(f'{name}: {len(order)} areas ({", ".join(order)}), {moved} thing{"s" if moved != 1 else ""} in them')
    return new, said


def _frac(value):
    """A fraction as a slide's data-box writes it: at most four decimals, no trailing zeros (0.5, 0.1667, 1)."""
    text = f"{float(value):.4f}".rstrip("0").rstrip(".")
    return "0" if text in ("-0", "") else text


def unwrap(text):
    """The slide's text with its areas taken out (each thing back in the section, one step less in) and the
    section's data-layout taken off, with the area each of the layout's things was in, in the file's order;
    None when it has no areas, or one of them shares a line with something."""
    parser = layers.Children(text)
    parser.feed(text)
    parser.close()
    sections = [p for p, _kids in parser.kids.values() if p["tag"] == "section"]
    if len(sections) != 1:
        return None
    section = sections[0]
    edits, olds = [], []
    for child in parser.kids[id(section)][1]:
        area = child["attrs"].get("data-area")
        if area is None:
            continue
        span = layers.whole_lines(text, child)
        if span is None:
            return None
        inner = ""
        for kid in child["kids"]:
            lines = layers.whole_lines(text, kid)
            if lines is None:
                return None
            inner += dedented(text[lines[0]:lines[1]])
            olds.append(area)
        edits.append((span[0], span[1], inner))
    if not edits:
        return None
    for start, end, inner in reversed(edits):
        text = text[:start] + inner + text[end:]
    tag_end = text.index(">", section["start"]) + 1
    opening = re.sub(r'\s+data-layout\s*=\s*"[^"]*"', "", text[section["start"]:tag_end])
    return text[:section["start"]] + opening + text[tag_end:], olds


def by_number(olds, old_data, new_data, plan):
    """Choosing a layout (docs/TEXT-AND-LAYOUT.md §7, Benjamin's rule of 2026-12-22; editor.js relaid says the same): a
    `given` for rewrite that keeps each thing in the area of its number, counted in the layout's order. The heading of
    the old layout's heading area goes to the new one's. With fewer areas, what was in those that are gone goes last in
    the last one, in order; with more, the others are empty. `plan`: the slide's areas in its file's order (ones the
    old layout lacks count after its own)."""
    def headed(slots):
        return next((i for i, s in enumerate(slots) if s.get("default") == "heading"), None)

    def given(_name, _data, things):
        old_slots, slots = ([s for s in d.get("slots") or [] if isinstance(s, dict)] for d in (old_data, new_data))
        before = list(dict.fromkeys([s["name"] for s in old_slots] + plan))
        came = [before.index(olds[i]) if i < len(olds) else 0 for i in range(len(things))]
        if not slots:
            return [None] * len(things), None
        old_title, title = headed(old_slots), headed(slots)
        pick = next((i for i, n in enumerate(things) if heading(n, ("h1", "h2", "h3", "h4")) and came[i] == old_title), None) if title is not None else None
        to = [title if i == pick else min(c, len(slots) - 1) for i, c in enumerate(came)]
        # (a heading come from another area stands before what is there)
        turn = sorted(range(len(things)), key=lambda i: (to[i], -1 if i == pick and to[i] != came[i] else came[i], i))
        return [slots[t]["name"] for t in to], turn
    return given


def relayout(text, name, layouts):
    """The slide in layout `name` with that layout's areas, its things in them number for number (by_number).
    A slide without areas comes back with its areas made by the layout's own rule."""
    runs_on = re.search(r'<div\b[^>]*data-area="2"[^>]*data-continues="3"', text)
    flat = unwrap(text)
    old_name = None
    if flat:
        parser = layers.Children(text)
        parser.feed(text)
        parser.close()
        section = next(p for p, _kids in parser.kids.values() if p["tag"] == "section")
        old_name = layout_of(section, layouts)
        plan = [c["attrs"]["data-area"] for c in parser.kids[id(section)][1] if c["attrs"].get("data-area") is not None]
        text, olds = flat
    else:
        olds = []
    top = deck.SECTION.match(text)  # (the section's own tag: a comment above it may say "<section" too)
    tag_start = top.start(0) + len(top.group(1)) if top else text.index("<section")
    tag_end = text.index(">", tag_start) + 1
    opening = text[tag_start:tag_end]
    found = re.search(r'\sclass\s*=\s*"([^"]*)"', opening)
    kept = [c for c in (found.group(1).split() if found else []) if c not in layouts]
    wanted = ([name] if name != "plain" else []) + kept
    opening = re.sub(r'\sclass\s*=\s*"[^"]*"', "", opening)
    if wanted:
        opening = opening[:-1].rstrip() + f' class="{" ".join(wanted)}">'
    text = text[:tag_start] + opening + text[tag_end:]
    if not flat:
        return rewrite(text, layouts)[0]
    new_data = layouts.get(name) or layouts.get("plain") or {}
    made, _said = rewrite(text, layouts, by_number(olds, layouts.get(old_name) or {}, new_data, list(plan)))
    if name == old_name == "two-col" and runs_on:  # (its switch stays: the text runs on into the right column)
        made = re.sub(r'(<div data-area="2")(?![^>]*data-continues)', r'\1 data-continues="3"', made, count=1)
    return made


if __name__ == "__main__":
    args = sys.argv[1:]
    library = None
    if args[:1] == ["--library"]:
        library, args = args[1], args[2:]
    found = load_layouts(library)
    for path in args:
        with open(path, encoding="utf-8") as f:
            before = f.read()
        after, said = rewrite(before, found)
        if after != before or said:
            print(path)
            for line in said:
                print("  " + line)
