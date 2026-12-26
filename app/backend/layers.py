#!/usr/bin/env python3
"""A slide's layers in the file's order (format SPEC §3, Layers; docs/TEXT-AND-LAYOUT.md §4).

Lower in the file is on top, and the layout is one layer: the things the layout places stand together,
things placed by hand before them (behind) or after them (in front), and no z-index. `rewrite(text)`
puts an older slide so, drawn as it was: a thing placed by hand keeps its depth (a z-index above 0, or
standing after the first of the layout's things: in front; a negative z-index, or before them all:
behind), its z-index is taken out, and the lines of the file are moved whole, never rewritten. Used
by areas.py.

usage: layers.py SLIDE.html...   (prints what would change; nothing is written)
"""
import html.parser
import re
import sys

VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}
HAND = re.compile(r"(?:^|;)\s*position\s*:\s*absolute", re.I)
Z = re.compile(r"(;\s*)?\bz-index\s*:\s*(-?\d+)\s*(;\s*)?", re.I)
UNLAYERED = {"aside", "script", "style", "template"}


class Children(html.parser.HTMLParser):
    """The children of the <section>, with where each starts and ends in the text."""

    def __init__(self, text):
        super().__init__(convert_charrefs=True)
        self.text, self.stack, self.kids = text, [], {}
        self.starts = [0]
        for line in text.split("\n"):
            self.starts.append(self.starts[-1] + len(line) + 1)

    def at(self):
        line, col = self.getpos()
        return self.starts[line - 1] + col

    def container(self):
        if self.stack and self.stack[-1]["tag"] == "section":
            return self.stack[-1]
        return None

    def handle_starttag(self, tag, attrs):
        start = self.at()
        node = {"tag": tag, "attrs": dict(attrs), "start": start, "end": start + len(self.get_starttag_text()), "kids": []}
        if self.stack:
            self.stack[-1]["kids"].append(node)
        parent = self.container()
        if parent is not None:
            self.kids.setdefault(id(parent), (parent, []))[1].append(node)
        if tag not in VOID and not (self.stack and self.stack[-1]["tag"] == "svg" and tag not in ("g", "text", "defs", "marker")):
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        start = self.at()
        node = {"tag": tag, "attrs": dict(attrs), "start": start, "end": start + len(self.get_starttag_text()), "kids": []}
        if self.stack:
            self.stack[-1]["kids"].append(node)
        parent = self.container()
        if parent is not None:
            self.kids.setdefault(id(parent), (parent, []))[1].append(node)

    def handle_endtag(self, tag):
        for k in range(len(self.stack) - 1, -1, -1):
            if self.stack[k]["tag"] == tag:
                node = self.stack[k]
                node["end"] = self.text.index(">", self.at()) + 1
                del self.stack[k:]
                return


def by_hand(node):
    """Placed by hand: position:absolute, or a wrapper (a click step's <div class="fragment">) holding only such things."""
    if HAND.search(node["attrs"].get("style") or ""):
        return True
    return bool(node["kids"]) and all(HAND.search(k["attrs"].get("style") or "") for k in node["kids"])


def plan(children):
    """The new order of a container's things (indexes into `children`), and those whose z-index goes."""
    things = [k for k, c in enumerate(children) if c["tag"] not in UNLAYERED]
    hand = {k: by_hand(children[k]) for k in things}
    z = {}
    for k in things:
        found = Z.search(children[k]["attrs"].get("style") or "")
        z[k] = int(found.group(2)) if found else 0
    autos = [k for k in things if not hand[k]]
    if not autos:
        # Everything placed by hand: the order it was drawn in (z-index, then the file's).
        order = sorted(things, key=lambda k: (z[k], things.index(k)))
    else:
        first = autos[0]
        behind = sorted([k for k in things if hand[k] and z[k] < 0], key=lambda k: (z[k], k)) + [k for k in things if hand[k] and z[k] == 0 and k < first]
        front = [k for k in things if hand[k] and z[k] == 0 and k > first] + sorted([k for k in things if hand[k] and z[k] > 0], key=lambda k: (z[k], k))
        order = behind + autos + front
    return order, [k for k in things if Z.search(children[k]["attrs"].get("style") or "")]


def unz(chunk):
    """The element's first tag without its z-index (the rest of the chunk as it was)."""
    end = chunk.index(">") + 1
    tag = chunk[:end]
    style = re.search(r'\bstyle\s*=\s*"([^"]*)"', tag)
    if not style:
        return chunk
    value = style.group(1)
    cleaned = Z.sub(lambda m: "; " if m.group(1) and m.group(3) else "", value).strip().rstrip(";").strip()
    tag = tag[:style.start(1)] + cleaned + tag[style.end(1):]
    if not cleaned:
        tag = re.sub(r'\s+style\s*=\s*""', "", tag)
    return tag + chunk[end:]


def whole_lines(text, node):
    """The element's span widened to whole lines (its indent and newline), or None when it shares a line."""
    start = text.rfind("\n", 0, node["start"]) + 1
    end = text.find("\n", node["end"])
    end = len(text) if end < 0 else end + 1
    if text[start:node["start"]].strip() or text[node["end"]:end].strip():
        return None
    return start, end


def once(text, skip):
    """The section put in order, or None."""
    parser = Children(text)
    parser.feed(text)
    parser.close()
    for parent, children in sorted(parser.kids.values(), key=lambda pc: -pc[0]["start"]):
        if parent["start"] in skip:
            continue
        order, zs = plan(children)
        things = [k for k, c in enumerate(children) if c["tag"] not in UNLAYERED]
        if order == things and not zs:
            continue
        name = "<section>"
        line = text.count("\n", 0, parent["start"]) + 1
        spans = [whole_lines(text, children[k]) for k in things]
        if any(s is None for s in spans):
            skip.add(parent["start"])
            return text, f"{name} (line {line}): two things share a line; left as it is"
        chunks = {k: text[s:e] for k, (s, e) in zip(things, spans)}
        for k in zs:
            chunks[k] = unz(chunks[k])
        # Each thing's lines take the thing that now stands there; what lies between (notes, blank lines) stays.
        out, at = [], 0
        for (s, e), k in zip(spans, order):
            out += [text[at:s], chunks[k]]
            at = e
        out.append(text[at:])
        moved = [children[k]["tag"] for slot, k in zip(things, order) if slot != k]
        said = f"{name} (line {line}): " + ", ".join(filter(None, [
            moved and "in the order they are drawn in (" + ", ".join("<" + t + ">" for t in moved) + ")",
            zs and f"{len(zs)} z-index taken out"]))
        return "".join(out), said
    return None


def rewrite(text):
    """The slide's text with its layers in order, and a list of what changed (or why it could not)."""
    said, skip = [], set()
    for _ in range(100):
        done = once(text, skip)
        if done is None:
            break
        text, line = done
        said.append(line)
    return text, said


if __name__ == "__main__":
    for path in sys.argv[1:]:
        with open(path, encoding="utf-8") as f:
            before = f.read()
        after, said = rewrite(before)
        if after != before or said:
            print(path)
            for line in said:
                print("  " + line)
