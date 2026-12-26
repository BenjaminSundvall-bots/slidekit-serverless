#!/usr/bin/env python3
"""./slide migrate: a library in slide-deck format 1 brought to format 2.0, every thing on a slide in its wrapper
(format/SPEC.md §3, Things and wrappers; docs/PLAN-0.5.md, step 3 and "The migration in detail").

A developer's script, and the ONE piece of code that knows format 1's form: the editor, the reader, the server and
the converters read and write 2.0 only. It is used once on the tool's examples, the checks' own slides and fixtures,
and each person's library. It stays reachable as `./slide migrate` for now (a library made with 0.4
has to be migrated; a slide brought back from History from before the migration comes back in the old form and is
migrated by hand with this command), and is removed after Slide as a Page.

What it writes, all of it read from format/rules/slide-html.json (`things`): each bare thing gets a wrapper of its
own, `<div class="el el-<type>">`, never merged with its neighbours, its type from the rules' `format-1` and `bare`; the attributes
the rules give the wrapper (its id, its step, its size in a stack, hidden, locked, its name, the box's look, its
place and size in `style`) move onto it, the rest stay on the element inside. `div.text-box`, `div.group`,
`div[data-contents]` and a plain `<div>` of paragraphs become wrappers in place (a group's members are wrapped).
A step's `<div class="fragment">` holding things placed by hand is taken apart: the step goes onto each of its
things' wrappers, one `data-fragment-index` for all of them, so they still come on one click in the same order
(docs/DECISIONS.md, 2026-12-09). Lines are kept: a thing on one line gets its wrapper on that line, a thing of
several lines gets a line before and after and its lines one step further in (a `<pre>`'s are not touched), so
the diff is the wrappers and the attributes moved. A slide already in 2.0 is left byte for byte, and a second run
changes nothing. A slide it cannot parse, or holding something it does not know where a thing stands, is left as
it is and listed with the line and why; so is one that 2.0 would draw otherwise and has no form for: a text box of
one element where a thing of one element is drawn as that element alone (placed by hand, a list in an area's box
of several, a quote, a heading with the box's look or with more after it), and a text box that starts the slide with
a heading, which 2.0 takes for its title.

For a library whole, each slide's folder moves to its id, slides/<topic>/<id>/ (format/SPEC.md §1), with
everything in it, in a commit of renames only before the migration's own (so `git log --follow` goes on through
it), and in Claude's staging copies (.cache/proposals). What the folder's words said is kept: a slide that format 1
showed by its folder (no heading, no words) gets them as its name (`data-name`); a
folder that was another's with a suffix (gripper-2, gripper-<talk>) and words as alike as Used in asked becomes
`data-copy-of` that slide's id; a presentation naming a slide by its folder names it by its id. Comments
(comments.json) and the slide's own picture (thumbnail.png) are in the folder and go with it; the pictures' cache is
by content and is drawn again. A folder that cannot move (no id, no topic, its id's folder taken) is listed.

A layout's areas are numbers in 2.0 ("1", "2", in the layout's order), with no names and no kinds. A slide's
`data-area` and `data-continues` names become their numbers, its version of the layout the layout's as it is now
(where it was up to date; else it stays, and shows as changed in the library), and an area's `data-kinds` and
`data-placeholder` go. A library's own layouts lose their areas' names, kinds and placeholders, and the area made
for a heading says so ("default": "heading"); names in their CSS and in the themes' become numbers.

For a library's own looks, its themes' theme.css and its layouts' `css` are rewritten where that is mechanical
(`X > T` that places → `X > .el:has(> T)`, that styles → `X > .el > T`, both → split in two; `X > *` → `X > .el`;
T a list `:is(h1, h2)` too; the first thing if it is T, `X > T:first-child` → `X > .el:first-child > T:first-child`,
unless a slide's first thing becomes a thing in place) and what it cannot rewrite is listed with file and line,
left as it was. The tool's own themes and layouts are
not rewritten here.

The pure function, for any slide HTML (a file's, or a string in a check, with no library around it):

    import migrate
    new_text, notes = migrate.slide(old_text)   # notes: "line N: …"; the text comes back unchanged when listed
    done = migrate.rewrite(old_text)            # .text, .notes, .listed (True: left as it was), .counts

usage: ./slide migrate [--library DIR] [SLIDE ...] [--dry-run] [--allow-listed] [--diff FILE] [--pictures]
"""
import argparse
import collections
import datetime
import difflib
import hashlib
import html.parser
import json
import os
import re
import shutil
import subprocess
import sys

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(1, os.path.join(os.path.dirname(HERE), "app", "backend"))  # (the tool's own Python)
import areas as numbers  # noqa: E402
import deck  # noqa: E402
import places  # noqa: E402
from areas import dedented, indented  # noqa: E402  (a thing's lines one step in or out, a <pre>'s left as they are)

sys.path.insert(0, os.path.join(deck.ROOT, "format"))
import validate as rules  # noqa: E402  (format/validate.py: the rules' data and how a format 1 form is told apart)

THINGS = rules.THINGS
EL, PREFIX = THINGS["class"], THINGS["prefix"]
TYPES = THINGS["types"]
WRAPPER = THINGS["wrapper"]
PLACE = set(WRAPPER["style"])  # what of a style is the wrapper's: its place and size
STEP_CLASSES = [n for n in WRAPPER["step"] if n not in rules.KNOWN_ATTRS]  # (the step's class, "fragment")
STEP_ATTRS = [n for n in WRAPPER["step"] if n in rules.KNOWN_ATTRS]  # (id, data-fragment-index)
INDEX = next(n for n in STEP_ATTRS if n != "id")  # data-fragment-index
# reveal.js's fragment effects: a step's class that goes with it (format 1 files rarely hold them).
EFFECTS = {"fade-out", "fade-up", "fade-down", "fade-left", "fade-right", "fade-in-then-out", "fade-in-then-semi-out", "current-visible",
           "semi-fade-out", "grow", "shrink", "strike", "highlight-red", "highlight-green", "highlight-blue", "highlight-current-red",
           "highlight-current-green", "highlight-current-blue"}
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}
HAND = rules.HAND
COMMIT = "The slides in format 2.0 (./slide migrate)"
MOVES = "Each slide's folder named by its id (./slide migrate)"  # (the commit before COMMIT: renames only, so history follows)
NEWEST = max(rules.KNOWN, key=int) + ".0"  # the format a run brings a library to (2.0)


def moved_on_wrapper(kind):
    """The attributes that move from a bare element of this type onto its wrapper (the rules' `wrapper`): its
    own (size, hidden, locked, name), the box's look unless the type draws its own (a shape, a line), its id and
    step index."""
    spec = TYPES[kind]
    return list(WRAPPER["only"]) + ([] if spec.get("own-look") else list(WRAPPER["look"])) + STEP_ATTRS


# ---------------------------------------------------------------- a slide's elements, where each one is in the text

class Node:
    __slots__ = ("tag", "attrs", "line", "start", "open_end", "end", "kids", "words", "deep", "parent", "in_svg")

    def __init__(self, tag, attrs, line, start, open_end, parent):
        self.tag, self.attrs, self.line, self.start, self.open_end, self.end = tag, attrs, line, start, open_end, open_end
        self.kids, self.words, self.deep, self.parent = [], "", "", parent
        self.in_svg = bool(parent and (parent.tag == "svg" or parent.in_svg))


class Tree(html.parser.HTMLParser):
    """Every element with where it starts, where its start tag ends and where it ends, its children, its own words
    and all its words (validate.Node's fields, so the rules' form_of reads it); what does not parse, in `problems`."""

    def __init__(self, text):
        super().__init__(convert_charrefs=True)
        self.text, self.stack, self.top, self.problems = text, [], [], []
        self.starts = [0]
        for line in text.split("\n"):
            self.starts.append(self.starts[-1] + len(line) + 1)

    def at(self):
        line, col = self.getpos()
        return self.starts[line - 1] + col

    def _node(self, tag, attrs):
        start, parent = self.at(), (self.stack[-1] if self.stack else None)
        node = Node(tag, dict(attrs), self.getpos()[0], start, start + len(self.get_starttag_text()), parent)
        (parent.kids if parent else self.top).append(node)
        return node

    def handle_starttag(self, tag, attrs):
        node = self._node(tag, attrs)
        if tag not in VOID:
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        self._node(tag, attrs)

    def handle_endtag(self, tag):
        if tag in VOID:
            return
        for k in range(len(self.stack) - 1, -1, -1):
            if self.stack[k].tag == tag:
                for left in self.stack[k + 1:]:
                    if not left.in_svg:
                        self.problems.append((left.line, f"<{left.tag}> is not closed before </{tag}> on line {self.getpos()[0]}"))
                node = self.stack[k]
                node.end = self.text.index(">", self.at()) + 1
                for left in self.stack[k + 1:]:
                    left.end = node.end
                del self.stack[k:]
                return
        if not (self.stack and self.stack[-1].in_svg):
            self.problems.append((self.getpos()[0], f"</{tag}> closes nothing that is open"))

    def handle_data(self, data):
        if self.stack:
            self.stack[-1].words += data
            for node in self.stack:
                node.deep += data
        elif data.strip():
            self.problems.append((self.getpos()[0], "words outside the <section>"))

    def finish(self):
        self.close()
        for left in self.stack:
            self.problems.append((left.line, f"<{left.tag}> is not closed"))
        return self


def tree_of(text):
    tree = Tree(text)
    tree.feed(text)
    return tree.finish()


def classes(node):
    return (node.attrs.get("class") or "").split()


def walk(node):
    yield node
    for kid in node.kids:
        yield from walk(kid)


def whole_lines(text, start, end):
    """[start, end) widened to whole lines (its indent and newline), or None when something else shares a line."""
    first = text.rfind("\n", 0, start) + 1
    last = text.find("\n", end)
    last = len(text) if last < 0 else last + 1
    if text[first:start].strip() or text[end:last].strip():
        return None
    return first, last


def apply(text, edits):
    """The text with each (start, end, new) put in, from the end backwards (the edits never overlap)."""
    for start, end, new in sorted(edits, key=lambda e: (e[0], e[1]), reverse=True):
        text = text[:start] + new + text[end:]
    return text


# ---------------------------------------------------------------- a start tag, changed with the rest of it kept as written

ATTR = re.compile(r"""(\s+)([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?""")


class Tag:
    """A start tag's attributes as written ([name, raw text, raw value or None, quote]), changed one by one."""

    def __init__(self, raw):
        head = re.match(r"<[^\s/>]+", raw)
        self.head, pos, self.attrs = head.group(0), head.end(), []
        while True:
            found = ATTR.match(raw, pos)
            if not found:
                break
            quote = '"' if found.group(3) is not None else "'" if found.group(4) is not None else ""
            value = next((g for g in found.groups()[2:] if g is not None), None)
            self.attrs.append([found.group(2).lower(), found.group(0), value, quote])
            pos = found.end()
        self.tail = raw[pos:]

    def get(self, name):
        return next((a[2] if a[2] is not None else "" for a in self.attrs if a[0] == name), None)

    def take(self, name):
        """The attribute taken out, as written without its leading space ("" when it has none)."""
        for k, a in enumerate(self.attrs):
            if a[0] == name:
                del self.attrs[k]
                return a[1].strip()
        return ""

    def set(self, name, value, first=False):
        for a in self.attrs:
            if a[0] == name:
                lead = re.match(r"\s+", a[1]).group(0)
                quote = a[3] or '"'
                a[1], a[2] = f"{lead}{name}={quote}{value}{quote}", value
                return
        made = [name, f' {name}="{value}"', value, '"']
        self.attrs.insert(0, made) if first else self.attrs.append(made)

    def text(self):
        return self.head + "".join(a[1] for a in self.attrs) + self.tail


def style_parts(value):
    """A style attribute's declarations as written, split at the semicolons outside brackets and quotes."""
    parts, depth, quote, cur = [], 0, None, ""
    for ch in value or "":
        if quote:
            quote = None if ch == quote else quote
        elif ch in "\"'":
            quote = ch
        elif ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        elif ch == ";" and depth == 0:
            parts.append(cur.strip())
            cur = ""
            continue
        cur += ch
    parts.append(cur.strip())
    return [p for p in parts if p]


def prop_of(part):
    return part.split(":", 1)[0].strip().lower()


# ---------------------------------------------------------------- one slide

Result = collections.namedtuple("Result", "text notes listed counts")


# The built-in layouts' areas when they had names, in their order, and the version their slides said.
NAMED = {"title": (["title", "body"], "6f68"), "plain": (["title", "body"], "f61e"), "section": (["title", "body"], "a310"),
         "two-col": (["title", "left", "right"], "7994"), "statement": (["statement", "line"], "3c0d")}
AREA = re.compile(r"""(<div\b(?:[^>"]|"[^"]*")*?\sdata-area\s*=\s*")([^"]*)("(?:[^>"]|"[^"]*")*>)""")
IN_CSS = re.compile(r"""(\[data-(?:in-)?area\s*=\s*\\?["']?)([a-z][a-z0-9-]*)(\\?["']?\s*\])""")


def named_version(data):
    """The version a slide said of a layout whose areas had names (areas.version before they were numbers)."""
    slots = [{k: s.get(k) for k in ("name", "kinds", "x", "y", "w", "h", "many")} | ({"continues": s["continues"]} if s.get("continues") else {})
             for s in data.get("slots") or [] if isinstance(s, dict)]
    return hashlib.sha1(json.dumps({"slots": slots, "positioned": bool(data.get("positioned"))}, sort_keys=True).encode("utf-8")).hexdigest()[:4]


def numbered_layout(data):
    """A layout's data with its areas' names, kinds and placeholders taken out; None when it has none of them."""
    slots = [s for s in data.get("slots") or [] if isinstance(s, dict)]
    if not any(k in s for s in slots for k in ("name", "kinds", "many", "placeholder")):
        return None
    order = [s.get("name") for s in slots]
    kinds = [s.get("kinds") or ["any"] for s in slots]
    title = next((i for i, k in enumerate(kinds) if k == ["heading"]), None)
    made = []
    for i, s in enumerate(slots):
        one = {k: v for k, v in s.items() if k not in ("name", "kinds", "many", "placeholder", "continues")}
        if i == title:
            one["default"] = "heading"
        if s.get("continues") in order:
            one["continues"] = order.index(s["continues"]) + 1
        made.append(one)
    css = data.get("css")
    out = {**data, "slots": made}
    if isinstance(css, list):
        out["css"] = [numbered_css(line, order) for line in css if "--deck-slots" not in str(line)]
    return out


def numbered_css(css, order):
    """CSS naming areas ([data-in-area="left"]) with their numbers; a name `order` does not have stays."""
    return IN_CSS.sub(lambda m: m.group(1) + str(order.index(m.group(2)) + 1) + m.group(3) if m.group(2) in order else m.group(0), css)


def built_in():
    """{layout: (its areas' old names, the version its slides said, its version now)} of the tool's own layouts."""
    now = numbers.load_layouts()
    return {name: (order, was, numbers.version(now[name])) for name, (order, was) in NAMED.items() if name in now}


def layouts_of(library):
    """built_in, and the library's own layouts whose areas still have names."""
    found, folder = built_in(), os.path.join(library, "layouts")
    for file in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
        data = places.read_json(os.path.join(folder, file), dict_only=True) if file.endswith(".json") else None
        made = numbered_layout(data) if data else None
        if data is not None:
            slots = [s for s in data.get("slots") or [] if isinstance(s, dict)]
            now = numbers.version(deck.areas_numbered(made or data))
            found[file[:-5]] = ([s.get("name") for s in slots] if made else [], named_version(data), now)
    return found


def number_areas(text, known):
    """A slide's text with its named areas numbered, and how many: in its layout's order (`known`, layouts_of), an area
    the layout does not have after those. A slide whose areas are numbers comes back as it is."""
    names = [m.group(2) for m in AREA.finditer(text)]
    top = deck.SECTION.match(text)
    said = re.search(r'(\sdata-layout\s*=\s*")([^"\s]*)(?:\s+([^"]*))?"', top.group(0)) if top else None
    layout = (said.group(2) if said else "") or deck.layout_of(text) or "plain"
    order, was, now = known.get(layout, ([], None, None))
    made = 0
    if any(not n.isdigit() for n in names):
        order = list(dict.fromkeys([*order, *names]))
        number = {n: str(i) for i, n in enumerate(order, 1)}

        def area(m):
            tag = m.group(1) + number[m.group(2)] + m.group(3)
            tag = re.sub(r'(\sdata-continues\s*=\s*")([^"]*)(")', lambda c: c.group(1) + number.get(c.group(2), c.group(2)) + c.group(3), tag)
            return re.sub(r'\sdata-(?:kinds|placeholder)(?:\s*=\s*"[^"]*")?(?=[\s>])', "", tag)
        text = AREA.sub(area, text)
        made = len(names)
    if said and said.group(3) and said.group(3) == was and now and was != now:
        at = top.start(0) + said.start(3)
        text = text[:at] + now + text[at + len(was):]
        made = made or 1
    return text, made


def slide(text):
    """A format 1 slide's HTML in format 2.0, and notes ("line N: …"). The text comes back as it was, with notes
    saying why, when the slide cannot be migrated; a slide in 2.0 already comes back byte for byte with none."""
    done = rewrite(text)
    return done.text, done.notes


def rewrite(text, known=None):
    """Result(text, notes, listed, counts), its areas numbered by `known` (layouts_of; the built-in layouts without it): `listed` when the slide was left as it is (the notes say why),
    `counts` how many things of each type were wrapped or renamed in place."""
    tree = tree_of(text)
    if tree.problems:
        return _listed(text, ["cannot be read as HTML: " + p for _l, p in tree.problems[:1]], [l for l, _p in tree.problems[:1]])
    sections = [n for n in tree.top if n.tag == "section"]
    if len(sections) != 1 or len(tree.top) != 1:
        return _listed(text, ["a slide is exactly one <section>: this file holds " + (", ".join(f"<{n.tag}>" for n in tree.top) or "none")], [1])
    counts, notes = collections.Counter(), []
    # 1. A step's <div class="fragment"> of things placed by hand: the step onto each of them.
    stepped, said, problems = split_steps(text, sections[0])
    if problems:
        return _listed(text, [p for _l, p in problems], [l for l, _p in problems])
    if stepped != text:
        notes += said
        counts["steps taken apart"] += len(said)
        tree = tree_of(stepped)
        if tree.problems:  # (cannot be: the step's lines were moved whole)
            return _listed(text, ["the step's <div> could not be taken apart"], [1])
    # 2. Every bare thing in its wrapper.
    edits, problems = [], []
    things(stepped, tree.top[0], tree.top[0], "at the slide's top level", edits, problems, counts)
    if problems:
        return _listed(text, [p for _l, p in problems], [l for l, _p in problems])
    out, areas = number_areas(apply(stepped, edits), built_in() if known is None else known)
    if areas:
        counts["areas numbered"] += areas
    return Result(out, notes, False, counts)


def _listed(text, reasons, lines):
    return Result(text, [f"line {line}: {reason}; left as it is" for line, reason in zip(lines, reasons)], True, collections.Counter())


def things(text, section, node, where, edits, problems, counts):
    """The edits that put each thing of a container (the section, an area, a group) in its wrapper."""
    if node.words.strip() and not rules.is_wrapper(node):
        problems.append((node.line, f"words stand {where} outside any element: put them in a <p>"))
    for kid in node.kids:
        if node is section and kid.tag == "aside":
            continue
        if node is section and kid.tag == "div" and kid.attrs.get("data-area") is not None:
            things(text, section, kid, f'in the area "{kid.attrs["data-area"]}"', edits, problems, counts)
            continue
        if rules.is_wrapper(kid):
            if rules.type_of(kid) == "group":
                things(text, section, kid, "in a group", edits, problems, counts)
            continue
        if kid.tag == "div" and kid.kids and all(HAND.search(k.attrs.get("style") or "") for k in kid.kids) and not HAND.search(kid.attrs.get("style") or "") \
                and not set(classes(kid)) & {"group", "text-box"}:
            problems.append((kid.line, f"{rules.named(kid)} holds things placed by hand and is neither a group nor a step: "
                             "make it a group, or take its things out of it, by hand"))
            continue
        form = rules.form_of(kid)
        if not form:
            problems.append((kid.line, f"{rules.named(kid)} stands {where} and is no thing the migration knows: put it in a wrapper by hand "
                             f"({rules.wrapper_of('<type>')}, format/SPEC.md §3) or take it out"))
            continue
        kind = form["type"]
        why = kind == "text" and re.match(r"div\b", form["match"]) and box_drawn_otherwise(section, kid)
        if why:
            problems.append((kid.line, why))
            continue
        if re.match(r"div\b", form["match"]):
            edits.append(in_place(text, kid, form, kind))
            counts[f"{form['match']} → {PREFIX}{kind} in place"] += 1
            if kind == "group":
                things(text, section, kid, "in a group", edits, problems, counts)
        else:
            edits.append(wrap(text, kid, kind))
            counts[f"{PREFIX}{kind}"] += 1


def in_place(text, node, form, kind):
    """div.text-box, div.group, div[data-contents], a <div> of paragraphs: the classes of its type, the old one replaced."""
    tag = Tag(text[node.start:node.open_end])
    old = re.search(r"\.([\w-]+)", form["match"])
    tokens = (tag.get("class") or "").split()
    new = [EL, PREFIX + kind]
    if old and old.group(1) in tokens:
        at = tokens.index(old.group(1))
        tokens[at:at + 1] = new
    else:
        tokens = new + tokens
    tag.set("class", " ".join(tokens), first=True)
    return node.start, node.open_end, tag.text()


HEADINGS = {"h1", "h2", "h3", "h4"}
# What makes a thing a box of its own whatever it holds (deck.css: the rules for a thing of one element leave these out).
OWN_BOX = {"data-valign", "data-block", "data-direction", "data-columns"}


def box_drawn_otherwise(section, node):
    """Why a <div> that becomes a text thing in place (a text box, a plain <div> of text) would not be drawn as it was,
    or None. From 2.0 a thing holding one element draws it as that element standing alone (docs/DECISIONS.md,
    2026-12-09), and the themes and layouts draw a slide's first heading as its title, a text thing's too (the title
    rule that made that a rule of the format is dropped, docs/PLAN-0.5.md "A slide's id is its folder", point 5, but
    what the themes do with the first heading stays); format 1's box of one element, or a box that merely started
    with a heading, has no form of its own there."""
    kids = node.kids
    body = flattened(section)
    laid = [k for k in body if not HAND.search(k.attrs.get("style") or "")]
    if kids and kids[0].tag in HEADINGS and (body[:1] == [node] or laid[:1] == [node]):
        return (f"{rules.named(node)} starts the slide with a heading ({kids[0].tag}): from 2.0 the themes and layouts draw it as the slide's "
                "title (a title slide for h1, the theme's and the layout's rules for a title), which a box was not; put something else first, "
                "or take the heading out of the box as a thing of its own, by hand")
    if len(kids) != 1 or OWN_BOX & set(node.attrs):
        return None
    tag = kids[0].tag
    parent = node.parent
    area = parent is not section and parent.attrs.get("data-area") is not None
    hand = bool(HAND.search(node.attrs.get("style") or ""))
    look = {a for a in ("data-fill", "data-pad") if a in node.attrs} | ({"data-stroke"} if node.attrs.get("data-stroke") not in (None, "none") else set())
    alone = f"{rules.named(node)} holds one <{tag}>: from 2.0 a thing of one element draws it as that element standing alone"
    # (measured, not only read: boxes of one element in each place drawn in both forms by scripts/parity.py twins; alone
    # in an area's box, a slot, one draws the same)
    if tag in HEADINGS:
        if look:
            return f"{alone}, the box's look ({', '.join(sorted(look))}) drawn on the heading, not around it as the box drew it; put it right by hand"
        if not hand and not last_on_slide(section, node):
            return f"{alone}, with the theme's space under the heading, which the box did not leave; put it right by hand"
        return None
    if hand:
        if tag == "p" and look & {"data-fill", "data-pad"}:
            return None  # (its margins were none in the box too: the first and last of a filled or padded box)
        return f"{alone} placed by hand, without its margins, so it would move by them; put it right by hand"
    if area and boxed(parent) and len(parent.kids) > 1 and tag != "p":
        return f"{alone} in an area with a box, without its margins at the sides, so it would move by them; put it right by hand"
    if tag == "blockquote":
        return f"{alone}, as wide as its column where the box was as wide as the quote; put it right by hand"
    return None


def last_on_slide(section, node):
    """Nothing comes after the thing on the slide as drawn (notes and slide notes included: they follow in its body)."""
    while node is not section:
        if node.parent.kids[-1] is not node:
            return False
        node = node.parent
    return True


def wrap(text, node, kind):
    """A bare element in a wrapper of its type, the wrapper's attributes and place moved onto it."""
    tag = Tag(text[node.start:node.open_end])
    on_wrapper = [EL, PREFIX + kind]
    tokens = (tag.get("class") or "").split()
    if set(STEP_CLASSES) & set(tokens):
        step = [c for c in tokens if c in STEP_CLASSES or c in EFFECTS]
        on_wrapper += step
        tokens = [c for c in tokens if c not in step]
        if tokens:
            tag.set("class", " ".join(tokens))
        else:
            tag.take("class")
    names = moved_on_wrapper(kind)
    moved = [tag.take(a[0]) for a in list(tag.attrs) if a[0] in names]
    placed = []
    if tag.get("style") is not None:
        parts = style_parts(tag.get("style"))
        placed = [p for p in parts if prop_of(p) in PLACE]
        kept = [p for p in parts if prop_of(p) not in PLACE]
        if kept:
            tag.set("style", "; ".join(kept))
        elif placed:
            tag.take("style")
    opening = f'<div class="{" ".join(on_wrapper)}"' + "".join(" " + m for m in moved) + (f' style="{"; ".join(placed)}"' if placed else "") + ">"
    inner = tag.text() + text[node.open_end:node.end]
    span = whole_lines(text, node.start, node.end)
    if span is None or "\n" not in text[node.start:node.end]:
        return node.start, node.end, opening + inner + "</div>"
    first, last = span
    indent = text[first:node.start]
    chunk = text[first:node.start] + inner + text[node.end:last]
    if not chunk.endswith("\n"):
        chunk += "\n"
    return first, last, indent + opening + "\n" + indented(chunk) + indent + "</div>\n"


# ---------------------------------------------------------------- a step's <div class="fragment">

def is_step(node):
    """A step's <div class="fragment"> holding only things placed by hand, saying nothing else (the step of format 1
    for several things; format 2.0 has no such element: docs/PLAN-0.5.md, step 1's findings)."""
    own = classes(node)
    return (node.tag == "div" and not rules.is_wrapper(node) and set(STEP_CLASSES) & set(own) and set(own) <= set(STEP_CLASSES) | EFFECTS
            and set(node.attrs) <= {"class", INDEX} and node.kids and not node.words.strip()
            and all(HAND.search(k.attrs.get("style") or "") for k in node.kids) and not HAND.search(node.attrs.get("style") or ""))


def reveal_order(items):
    """reveal.js's click order (theme/events.js fragmentGroups): the numbered steps by number, then the others in the
    file's order, one click each. items: [(key, index or None)] in the file's order → [frozenset of keys]."""
    numbered, plain = {}, []
    for key, index in items:
        if index is None:
            plain.append(frozenset([key]))
        else:
            numbered.setdefault(index, set()).add(key)
    return [frozenset(numbered[n]) for n in sorted(numbered)] + plain


def index_of(node):
    try:
        return int(str(node.attrs.get(INDEX)).strip())
    except ValueError:
        return None


def split_steps(text, section):
    """The slide with each step's <div class="fragment"> of things placed by hand taken apart: its lines out, its things
    one step less in, each of them the step's class and one data-fragment-index, so that they still come on one click,
    in the same order. When the order would change otherwise every step of the slide is numbered. (text, notes, problems)"""
    steps = [n for n in walk(section) if is_step(n) and n.parent is not None
             and (n.parent is section or n.parent.attrs.get("data-area") is not None or "group" in classes(n.parent) or rules.type_of(n.parent) == "group")]
    if not steps:
        return text, [], []
    problems = []
    for step in steps:
        if any(set(STEP_CLASSES) & set(classes(k)) for k in step.kids):
            problems.append((step.line, "a step inside a step (a thing with its own step in a step's <div class=\"fragment\">): give each its step by hand"))
    if problems:
        return text, [], problems
    shown = [n for n in walk(section) if set(STEP_CLASSES) & set(classes(n)) and not any(p.tag == "aside" for p in parents(n))]
    members = {id(s): s.kids for s in steps}
    before = reveal_order([(id(n), index_of(n)) for n in shown])
    # The clicks as they must stay: each step's <div> standing for its things.
    want = [frozenset(id(m) for key in g for m in members.get(key, ())) | frozenset(key for key in g if key not in members) for g in before]
    position = {key: k for k, g in enumerate(before) for key in g}
    # The least: each step's own number, or its place among the clicks; enough when the order comes out the same.
    numbers = {id(n): index_of(n) for n in shown if id(n) not in members}
    numbers.update({id(m): index_of(s) if index_of(s) is not None else position[id(s)] for s in steps for m in s.kids})
    every = after_with(shown, members, numbers) != want
    if every:  # (else every step of the slide numbered by its click)
        numbers = {}
        for k, g in enumerate(before):
            for key in g:
                for m in members.get(key) or []:
                    numbers[id(m)] = k
                if key not in members:
                    numbers[key] = k
    if after_with(shown, members, numbers) != want:
        return text, [], [(steps[0].line, "the steps' order could not be kept when taking the step's <div> apart")]
    edits, notes, numbered = [], [], []
    for n in shown:
        if id(n) in members or (not every) or index_of(n) == numbers.get(id(n)):
            continue
        tag = Tag(text[n.start:n.open_end])
        tag.set(INDEX, str(numbers[id(n)]))
        numbered.append((n.start, n.open_end, tag.text()))
    edits += [e for e in numbered if not any(s.start <= e[0] < s.end for s in steps)]
    for s in steps:
        opening, closing = whole_lines(text, s.start, s.open_end), whole_lines(text, text.rfind("</", 0, s.end), s.end)
        spans = [whole_lines(text, k.start, k.end) for k in s.kids]
        if opening is None or closing is None or any(sp is None for sp in spans) or opening == closing:
            return text, [], [(s.line, "a step's <div class=\"fragment\"> shares a line with what it holds: put each on a line of its own by hand")]
        inner_edits = []
        for k in s.kids:
            tag = Tag(text[k.start:k.open_end])
            own = (tag.get("class") or "").split()
            tag.set("class", " ".join(own + [c for c in classes(s) if c not in own]))
            tag.set(INDEX, str(numbers[id(k)]))
            inner_edits.append((k.start - opening[1], k.open_end - opening[1], tag.text()))
        inner_edits += [(a - opening[1], b - opening[1], new) for a, b, new in numbered if s.start <= a < s.end]
        inner =apply(text[opening[1]:closing[0]], inner_edits)
        by = len(re.match(r"[ \t]*", text[spans[0][0]:]).group(0)) - len(re.match(r"[ \t]*", text[opening[0]:]).group(0))
        edits.append((opening[0], closing[1], dedented(inner, " " * by) if by > 0 else inner))
        notes.append(f"line {s.line}: a step's <div class=\"fragment\"> of {len(s.kids)} thing{'s' if len(s.kids) != 1 else ''} placed by hand: "
                     f"the step on each one's wrapper ({INDEX}=\"{numbers[id(s.kids[0])]}\")" + (", every step of the slide numbered to keep the order" if every else ""))
    return apply(text, edits), notes, []


def parents(node):
    while node.parent is not None:
        node = node.parent
        yield node


def after_with(shown, members, numbers):
    """The click order once each step's <div> is taken apart, its things numbered as `numbers` says."""
    return reveal_order([(id(m), numbers.get(id(m))) for n in shown for m in (members.get(id(n)) or [n])])


# ---------------------------------------------------------------- a library's own CSS

# What a rule does to a thing: placing it (onto the wrapper) or styling what it shows (onto the element inside). A
# paragraph's margins stay inside its wrapper (docs/PLAN-0.5.md, Spacing), so a margin styles.
PLACING = re.compile(r"^(?:position|left|top|right|bottom|inset(?:-[a-z-]+)?|width|height|min-width|min-height|max-width|max-height|z-index|order|float|clear"
                     r"|flex|flex-grow|flex-shrink|flex-basis|grid-area|grid-column(?:-start|-end)?|grid-row(?:-start|-end)?|align-self|justify-self|place-self)$")
COUNTING = re.compile(r":(?:nth-child|nth-last-child|first-child|last-child|only-child|nth-of-type|nth-last-of-type|first-of-type|last-of-type|only-of-type)\b")
_forms = [f["match"] for f in THINGS["format-1"]["list"] + THINGS["bare"]["list"]]
CONTENT_TAGS = {re.match(r"[a-z][a-z0-9-]*", m).group(0) for m in _forms} - {"div"}
_cls = rules.RULES["classes"]
CONTENT_CLASSES = ({c for key in ("size", "tone", "font", "text-styles", "helpers") for c in _cls.get(key, [])}
                   | {c for m in _forms for c in re.findall(r"\.([\w-]+)", m)}) - set(STEP_CLASSES) - {"text-box", "group", "video-box"}
CONTAINER = re.compile(r"\.slide-body(?![\w-])|^section(?![\w-])|\[data-area|\.(?:el-)?group(?![\w-])")


def mask(text):
    """The CSS with its comments and the insides of its strings blanked (same length, newlines kept)."""
    out, i, n = list(text), 0, len(text)
    while i < n:
        if text.startswith("/*", i):
            end = text.find("*/", i + 2)
            end = n if end < 0 else end + 2
            for k in range(i, end):
                if out[k] != "\n":
                    out[k] = " "
            i = end
        elif text[i] in "\"'":
            end = i + 1
            while end < n and text[end] != text[i]:
                end += 2 if text[end] == "\\" else 1
            for k in range(i + 1, min(end, n)):
                if out[k] != "\n":
                    out[k] = "x"
            i = end + 1
        else:
            i += 1
    return "".join(out)


def css_rules(text):
    """Each style rule of a stylesheet as (selector start, "{", "}"), inside @media, @supports, @layer and @container
    too; @font-face, @keyframes and @page skipped."""
    m, found = mask(text), []

    def close_of(at):
        depth = 0
        for k in range(at, len(m)):
            depth += {"{": 1, "}": -1}.get(m[k], 0)
            if depth == 0:
                return k
        return len(m) - 1

    def block(i, end):
        while i < end:
            nxt = [k for k in (m.find("{", i, end), m.find(";", i, end), m.find("}", i, end)) if k >= 0]
            if not nxt:
                return
            j = min(nxt)
            if m[j] == ";":
                i = j + 1
                continue
            if m[j] == "}":
                i = j + 1
                continue
            head = m[i:j]
            close = close_of(j)
            start = i + len(head) - len(head.lstrip())
            if head.strip().startswith("@"):
                if re.match(r"@(?:media|supports|layer|container|document|scope)\b", head.strip()):
                    block(j + 1, close)
            elif head.strip():
                found.append((start, j, close))
            i = close + 1
    block(0, len(m))
    return found


def split_top(text, sep=","):
    out, depth, cur = [], 0, ""
    for ch in text:
        depth += {"(": 1, "[": 1, ")": -1, "]": -1}.get(ch, 0)
        if ch == sep and depth == 0:
            out.append(cur)
            cur = ""
            continue
        cur += ch
    out.append(cur)
    return out


def compounds(selector):
    """A complex selector as [compound, combinator, compound, …], the combinators " ", ">", "+", "~"."""
    tokens, cur, depth, pending = [], "", 0, None
    for ch in selector.strip():
        if depth == 0 and (ch.isspace() or ch in ">+~"):
            if cur:
                tokens.append(cur)
                cur, pending = "", " "
            if ch in ">+~":
                pending = ch
            continue
        if not cur and tokens and pending:
            tokens.append(pending)
            pending = None
        depth += {"(": 1, "[": 1, ")": -1, "]": -1}.get(ch, 0)
        cur += ch
    if cur:
        tokens.append(cur)
    return tokens


def joined(tokens):
    return "".join(t if k % 2 == 0 else (" " if t == " " else f" {t} ") for k, t in enumerate(tokens))


def outside_brackets(compound):
    while True:
        less = re.sub(r"\([^()]*\)", "", compound)
        if less == compound:
            return less
        compound = less


def what_is(compound):
    """What a compound right of `X >` is: "all" (*), "content" (what a thing shows), "group" (a group, renamed),
    "reader" (what the reader draws or the slide's structure: left alone), or the reason it cannot be told."""
    if compound == "*":
        return "all"
    bare = outside_brackets(compound)
    tag = re.match(r"[a-zA-Z][\w-]*", bare)
    tag = tag.group(0).lower() if tag else None
    own = re.findall(r"\.([\w-]+)", bare)
    if "text-box" in own:
        return "a text box is renamed in place (el-text) like every text, so this would match every text, not only the boxes"
    if "video-box" in own:
        return "the reader's box around a video is the video's wrapper (el-video) from 2.0"
    if "group" in own or "el-group" in own:
        return "group"
    if tag in CONTENT_TAGS or any(c in CONTENT_CLASSES for c in own):
        return "content"
    # (a list, :is(h1, h2) or :where(p, .lead): content when each of its selectors is)
    listed = re.fullmatch(r":(?:is|where)\(([^()]*)\)(.*)", compound)
    if listed and not tag and all(p.strip() and what_is(p.strip()) == "content" for p in split_top(listed.group(1))):
        return "content"
    if tag in ("aside", "script", "style", "template", "section") or compound.startswith("[data-area") or (own and all(c.startswith("deck-") or c in STEP_CLASSES for c in own)):
        return "reader"
    if own:
        return f"the class{'es' if len(own) > 1 else ''} {', '.join('.' + c for c in own)} {'are' if len(own) > 1 else 'is'} not the format's: on a thing's content or not cannot be told"
    if tag == "div":
        return "a <div> here is a text box, a group, a contents list or a plain div of text: which one cannot be told"
    if tag:
        return "reader"
    return "what it matches cannot be told"


def first_only(compound):
    """True when the compound counts things only by one :first-child outside any brackets (`:is(h1, h2):first-child`):
    the first thing, if it is that. Each format 1 thing is one wrapper in the same place among its container's
    children, so its wrapper is first when it was (`.el:first-child`), and it is first in its wrapper."""
    return COUNTING.findall(compound) == [":first-child"] and COUNTING.findall(outside_brackets(compound)) == [":first-child"]


def rewrite_selector(selector, first_child=None):
    """{"all" | "place" | "style": the selector for that part of the declarations}, {} when it is not about things,
    or a string: why it cannot be rewritten. `first_child`: None when `X > T:first-child` may be rewritten as
    `X > .el:first-child > T:first-child` (the library's slides allow it: first_child_risk), else why not."""
    tokens = compounds(selector)
    if not tokens:
        return {}
    pairs = [k for k in range(2, len(tokens), 2) if tokens[k - 1] == ">" and CONTAINER.search(tokens[k - 2])]
    seen_container = next((k for k in range(0, len(tokens), 2) if CONTAINER.search(tokens[k])), None)
    if seen_container is not None and any(t in "+~" for t in tokens[seen_container + 1::2]):
        return "+ or ~ between things: a thing's neighbour is another wrapper from 2.0"
    out = list(tokens)
    subject = None
    changed = False
    for k in pairs:
        kind = what_is(tokens[k])
        if kind == "reader":
            continue
        if kind not in ("all", "content", "group"):
            return kind
        wrapper = ".el"
        if COUNTING.search(tokens[k]):
            if kind != "content" or not first_only(tokens[k]):
                return f"{COUNTING.search(tokens[k]).group(0)} counts things"
            if first_child:
                return first_child
            wrapper = ".el:first-child"
        if kind == "group":
            continue
        changed = True
        if kind == "all":
            out[k] = ".el"
        elif k == len(tokens) - 1 and "::" not in tokens[k] and not re.search(r":(?:before|after)\b", tokens[k]):
            subject = (k, wrapper)
        else:
            out[k] = f"{wrapper} > {tokens[k]}"
    renamed = [re.sub(r"\.group(?![\w-])", "." + PREFIX + "group", t) if k % 2 == 0 else t for k, t in enumerate(out)]
    changed = changed or renamed != out
    if not changed:
        return {}
    if subject is None:
        return {"all": joined(renamed)}
    k, wrapper = subject
    place = renamed[:k] + [f"{wrapper}:has(> {tokens[k]})"]
    style = renamed[:k] + [f"{wrapper} > {tokens[k]}"]
    return {"place": joined(place), "style": joined(style)}


def declarations(body):
    return [d.strip() for d in split_top(body, ";") if d.strip()]


def rewrite_css(text, where, first_line=1, first_child=None):
    """A stylesheet's rules about things rewritten for wrappers: (new text, [(line, old selector, new)], [(line, selector, why)]).
    `first_child`: why `:first-child` may not be rewritten in this library (first_child_risk), None when it may."""
    m = mask(text)
    edits, done, couldnot = [], [], []
    for start, brace, close in css_rules(text):
        selector = text[start:brace].strip()
        line = text.count("\n", 0, start) + first_line
        parts = [p.strip() for p in split_top(m[start:brace]) if p.strip()]
        raw = [text[start:brace][o:o + len(p)] for o, p in _offsets(m[start:brace], parts)]
        made = [rewrite_selector(p, first_child) for p in raw]
        reasons = [r for r in made if isinstance(r, str)]
        if reasons:
            couldnot.append((line, " ".join(selector.split()), reasons[0]))
            continue
        if not any(made):
            continue
        body = text[brace + 1:close]
        decls = declarations(body)
        place = [d for d in decls if PLACING.match(prop_of(d))]
        style = [d for d in decls if not PLACING.match(prop_of(d))]
        groups = {"all": [], "place": [], "style": []}
        for original, r in zip(raw, made):
            if not r:
                groups["all"].append(original.strip())
            elif "all" in r:
                groups["all"].append(r["all"])
            else:
                if place:
                    groups["place"].append(r["place"])
                if style:
                    groups["style"].append(r["style"])
        if not place or not style:  # one part only: one rule, as it was written but for its selectors, in their order
            new = ", ".join(original.strip() if not r else r.get("all") or r.get("place" if place else "style") for original, r in zip(raw, made))
            edits.append((start, brace, new + (" " if text[brace - 1:brace].isspace() else "")))
            done.append((line, " ".join(selector.split()), new))
            continue
        lead = text[text.rfind("\n", 0, start) + 1:start]
        lead = lead if not lead.strip() else ""
        rules_made = [(groups["all"], decls), (groups["place"], place), (groups["style"], style)]
        written = []
        for sels, ds in rules_made:
            if not sels:
                continue
            if "\n" in body:
                inside = re.match(r"\s*\n([ \t]*)", body)
                pad = inside.group(1) if inside else lead + "  "
                written.append(", ".join(sels) + " {\n" + "".join(f"{pad}{d};\n" for d in ds) + lead + "}")
            else:
                written.append(", ".join(sels) + " { " + "; ".join(ds) + "; }")
        edits.append((start, close + 1, ("\n" + lead).join(written)))
        done.append((line, " ".join(selector.split()), " and ".join(", ".join(s) for s, _d in rules_made if s) + " (split: placing and styling)"))
    return apply(text, edits), done, couldnot


def first_child_risk(slides):
    """Why `X > T:first-child` cannot be rewritten as `X > .el:first-child > T:first-child` for these slides
    ([(path, old text, Result)]), or None. It can when each container's first thing (the slide's body as it is
    drawn, an area without a box being no container of its own; a boxed area of several things; a group) was a bare
    thing or none: it is then wrapped alone, first, and first in its wrapper. Not when it is a <div> that becomes a
    thing in place (a text box, a plain <div> of text, a contents list: what it holds was never matched, and its
    first element would be) or a step's <div> that is taken apart (its first thing would become the first)."""
    for path, old, result in slides:
        if result.listed or result.text == old:
            continue
        tree = tree_of(old)
        if tree.problems or not tree.top:
            continue
        section = tree.top[0]
        containers = [flattened(section)] + [k for k in walk(section) if (k.attrs.get("data-area") is not None and boxed(k) and len(k.kids) > 1)
                                             or "group" in classes(k)]
        for container in containers:
            kids = container if isinstance(container, list) else [k for k in container.kids if k.tag not in ("aside", "script", "style", "template")]
            first = kids[0] if kids else None
            if first is None or rules.is_wrapper(first) or first.attrs.get("data-area") is not None:
                continue
            form = rules.form_of(first)
            if is_step(first) or (form and re.match(r"div\b", form["match"]) and form["type"] != "group" and first.kids):
                what = "a step's <div class=\"fragment\">" if is_step(first) else rules.named(first)
                return f"{os.path.basename(os.path.dirname(path))}/slide.html line {first.line}: {what} stands first, and :first-child would match inside it"
    return None


def boxed(area):
    """An area with a box of its own (left or top in its style: deck.js boxed)."""
    return bool(re.search(r"(^|;)\s*(left|top)\s*:", area.attrs.get("style") or ""))


def flattened(section):
    """The slide's things as its body holds them when drawn: an area without a box gives its things, a boxed area of one
    thing that thing, a boxed area of several stays one (deck.js); notes and scripts are not things."""
    out = []
    for kid in section.kids:
        if kid.tag in ("aside", "script", "style", "template"):
            continue
        if kid.attrs.get("data-area") is not None and (not boxed(kid) or len(kid.kids) == 1):
            out += kid.kids
        else:
            out.append(kid)
    return out


def _offsets(masked, parts):
    """Where each stripped part of a selector list starts in it."""
    at, out = 0, []
    for p in parts:
        k = masked.find(p, at)
        out.append((k, p))
        at = k + len(p)
    return out


def library_css(library, slides=()):
    """Each of a library's own stylesheets: themes/*/theme.css and the `css` of layouts/*.json (a positioned layout's
    CSS is made by the tool from its areas). [(path, old text, new text, done, could not)], lines of the file.
    `slides`, the run's [(path, old, Result)], say whether `:first-child` may be rewritten (first_child_risk)."""
    out = []
    risk = first_child_risk(slides)
    themes = os.path.join(library, "themes")
    for name in sorted(os.listdir(themes)) if os.path.isdir(themes) else []:
        path = os.path.join(themes, name, "theme.css")
        if os.path.isfile(path):
            with open(path, encoding="utf-8") as f:
                old = f.read()
            new, done, couldnot = rewrite_css(old, path, first_child=risk)
            new, done = _numbered_rules(new, done)
            out.append((path, old, new, done, couldnot))
    layouts = os.path.join(library, "layouts")
    for name in sorted(os.listdir(layouts)) if os.path.isdir(layouts) else []:
        path = os.path.join(layouts, name)
        if not name.endswith(".json"):
            continue
        with open(path, encoding="utf-8") as f:
            old = f.read()
        try:
            data = json.loads(old)
        except ValueError:
            out.append((path, old, old, [], [(1, "", "the layout is not JSON")]))
            continue
        css = data.get("css") if isinstance(data, dict) else None
        if isinstance(css, str):
            css = css.split("\n")
        bare = numbered_layout(data) if isinstance(data, dict) else None
        if not isinstance(css, list) or not css or data.get("positioned"):
            if bare is not None:
                out.append((path, old, json.dumps(bare, indent=2, ensure_ascii=False) + "\n", [], []))
            continue
        at = re.search(r'^\s*"css"\s*:', old, re.M)
        first = old.count("\n", 0, at.start()) + 2 if at else 1  # (one line a rule's line, as the tool writes a layout)
        new_css, done, couldnot = rewrite_css("\n".join(str(line) for line in css), path, first, first_child=risk)
        made = {**data, "css": new_css.split("\n")}
        made = made if bare is None else numbered_layout(made)
        new = old if not done and bare is None else json.dumps(made, indent=2, ensure_ascii=False) + "\n"
        out.append((path, old, new, done, couldnot))
    return out


def _numbered_rules(css, done):
    """A theme's CSS with the built-in layouts' area names as numbers (each name has one number in all of them)."""
    number = {n: i for names, _was in NAMED.values() for i, n in enumerate(names, 1)}
    lines = css.split("\n")
    for k, line in enumerate(lines):
        new = IN_CSS.sub(lambda m: m.group(1) + str(number.get(m.group(2), m.group(2))) + m.group(3), line)
        if new != line:
            done = [*done, (k + 1, line.strip(), new.strip())]
            lines[k] = new
    return "\n".join(lines), done


# ---------------------------------------------------------------- a library

def slide_files(library):
    """Every slide.html of the library, as the validator walks them (a topic inside a topic too)."""
    found = []

    def under(folder):
        for name in sorted(os.listdir(folder)):
            path = os.path.join(folder, name)
            if name.startswith(("_", ".")) or not os.path.isdir(path):
                continue
            if os.path.isfile(os.path.join(path, deck.SLIDE_FILE)):
                found.append(os.path.join(path, deck.SLIDE_FILE))
            else:
                under(path)
    if os.path.isdir(os.path.join(library, "slides")):
        under(os.path.join(library, "slides"))
    return found


def find_slide(library, given):
    """A slide of the library named on the command line: a path (its folder or its slide.html, from the library first,
    then from here), its folder under slides/, or its id. Never a file outside the library."""
    inside = os.path.realpath(library) + os.sep
    for path in (os.path.join(library, given), os.path.join(library, "slides", given), given):
        path = os.path.abspath(path)
        if os.path.isdir(path):
            path = os.path.join(path, deck.SLIDE_FILE)
        if os.path.isfile(path) and path.endswith(".html") and os.path.realpath(path).startswith(inside):
            return path
    for path in slide_files(library):
        with open(path, encoding="utf-8") as f:
            if deck.id_in(f.read()) == given:
                return path
    return None


def library_json(library):
    path = os.path.join(library, "library.json")
    if not os.path.isfile(path):
        return path, None, None
    with open(path, encoding="utf-8") as f:
        text = f.read()
    try:
        data = json.loads(text)
    except ValueError:
        data = None
    return path, text, data if isinstance(data, dict) else None


# ---------------------------------------------------------------- folders by id (format SPEC §1, §3 A slide's name)

UNNAMED = re.compile(r"slide(?:-\d+)?")  # the folders format 1's + Slide gave ("slide", "slide-2"): no one's words


def folders(library, slides):
    """Where each slide's folder goes, and what its words said that the move would lose. Read only. For each slide whose
    folder is not its id: the move to slides/<topic>/<its id>/, and
    - its name (data-name): the old folder's words, humanised as the tool showed them ("kinetic-energy" → "Kinetic
      energy"), only where the name the tool shows would otherwise change: a slide with no heading and no words,
      which format 1 showed by its folder (deck.default_title says nothing); never for "slide",
      "slide-N", and never over a name it has;
    - what it was copied from (data-copy-of): where its folder is another slide's folder with a suffix (gripper-2,
      gripper-<talk> beside gripper; the longest such) and their words are as alike as Used in asked of such a pair
      (uses.NAMED, uses.SHORT), the id of that slide; never over one it has.
    Returns {"moves": [(old folder, new folder, id)], "attrs": {path: (name, copy of)}, "entries": [(path, old, new)],
    "problems": [(path, why)], "proposals": [(old dir, new dir)]}."""
    import uses  # noqa: PLC0415 (app/backend/uses.py: the copy test's thresholds)
    root = os.path.join(library, "slides")
    known = []
    for path, old, result in slides:
        key = os.path.relpath(path, root).replace(os.sep, "/")
        folder = key.rsplit("/", 1)[0]
        known.append((path, folder, deck.id_in(result.text or old) or "", result.text or old))
    by_folder = {folder.rsplit("/", 1)[1]: (folder, slide_id, text) for _p, folder, slide_id, text in known}
    out = {"moves": [], "attrs": {}, "entries": [], "problems": [], "proposals": []}
    taken = {folder for _p, folder, _i, _t in known}
    for path, folder, slide_id, text in known:
        topic, _, name = folder.rpartition("/")
        if name == slide_id:
            continue
        if not slide_id or not deck.ids.valid(slide_id):
            out["problems"].append((path, "its <section> has no slide id, so its folder cannot be named by it: open the library once "
                                          "(./run, or ./slide check), which gives it one, then run ./slide migrate again"))
            continue
        target = f"{topic}/{slide_id}" if topic else slide_id
        if not topic:
            out["problems"].append((path, "it is not in a topic (slides/<topic>/<id>/): move it into one, then run ./slide migrate again"))
            continue
        if target in taken or os.path.exists(os.path.join(root, target)):
            out["problems"].append((path, f"slides/{target} is there already, so its folder stays slides/{folder}: put it right by hand"))
            continue
        taken.add(target)
        out["moves"].append((folder, target, slide_id))
        named = ""
        if not deck.name_in(text) and not UNNAMED.fullmatch(name) and not deck.default_title(text):
            named = deck.humanise(name)  # (what format 1 showed for it, and the tool no longer does)
        copy = ""
        if not deck.copy_of(text):
            bases = [b for b in by_folder if b != name and name.startswith(b + "-")]
            if bases:
                _f, origin, theirs = by_folder[max(bases, key=len)]
                mine, theirs = deck.plain(text), deck.plain(theirs)
                if origin and len(mine) >= uses.SHORT and len(theirs) >= uses.SHORT and difflib.SequenceMatcher(None, mine, theirs, autojunk=False).ratio() >= uses.NAMED:
                    copy = origin
        if named or copy:
            out["attrs"][path] = (named, copy)
    # Presentations that name a moved slide by its folder (written by hand): by its id, as the tool writes them.
    moved = {old: slide_id for old, _new, slide_id in out["moves"]}
    for path in sorted(glob_presentations(library)):
        with open(path, encoding="utf-8") as f:
            old = f.read()
        new = by_id(old, moved)
        if new != old:
            out["entries"].append((path, old, new))
    # Claude's staging copies (.cache/proposals/<talk>/{base,work}/, git-ignored): the same folders moved there.
    for mirror in sorted(glob_mirrors(library)):
        for old_folder, new_folder, _id in out["moves"]:
            if os.path.isdir(os.path.join(mirror, "slides", old_folder)) and not os.path.exists(os.path.join(mirror, "slides", new_folder)):
                out["proposals"].append((os.path.join(mirror, "slides", old_folder), os.path.join(mirror, "slides", new_folder)))
    return out


def glob_presentations(library):
    folder = os.path.join(library, "presentations")
    return [os.path.join(folder, n, "presentation.json") for n in os.listdir(folder) if os.path.isfile(os.path.join(folder, n, "presentation.json"))]


def glob_mirrors(library):
    top = os.path.join(library, ".cache", "proposals")
    if not os.path.isdir(top):
        return []
    return [os.path.join(top, talk, side) for talk in os.listdir(top) for side in ("base", "work") if os.path.isdir(os.path.join(top, talk, side, "slides"))]


SLIDE_ENTRY = re.compile(r'("slide"\s*:\s*")([^"]+)(")')


def by_id(text, moved):
    """A presentation file's text with each slide named by a moved folder ("robots/gripper", "robots/gripper/slide.html")
    named by its id instead; nothing else changes."""
    def one(m):
        given = m.group(2).strip().removeprefix("slides/")
        given = given[:-len("/" + deck.SLIDE_FILE)] if given.endswith("/" + deck.SLIDE_FILE) else given
        return m.group(1) + moved[given] + m.group(3) if given in moved else m.group(0)
    return SLIDE_ENTRY.sub(one, text)


def with_attrs(text, name, copy):
    """The slide's text with its name and what it was copied from on its <section> (deck.with_name, with_copy_of)."""
    if copy:
        text = deck.with_copy_of(text, copy)
    if name:
        text = deck.with_name(text, name)
    return text


def refusals(library):
    """Why the run may not write now, in plain sentences that say what to do: changes not yet in the library's history,
    git busy, slides an editor is changing (a running server's open entries). [] when it may."""
    said = []
    top = deck.top_of(library)
    if top:
        busy = deck.git_busy(top)
        if busy:
            said.append(busy.replace(" Nothing was written.", "").replace("then save again", "then run ./slide migrate again"))
        import history  # noqa: PLC0415 (app/backend/history.py: what the tool keeps that git has not taken)
        left = history.uncommitted()
        own = os.path.join(library, "library.json")
        if os.path.isfile(own) and deck.git(top, "status", "--porcelain", "--", own)[1].strip():
            left.append(own)
        if left:
            shown = ", ".join(os.path.relpath(p, library) for p in left[:3]) + (f" and {len(left) - 3} more" if len(left) > 3 else "")
            said.append(f"the library has changes that are not in its history yet ({shown}): save a version first (History → Save version…, "
                        "or git commit), then run ./slide migrate again, so that the migration is one entry of its own")
    editing = open_entries(library)
    if editing:
        said.append(f"an editor is changing {', '.join(editing[:3])} right now (./run, process {editing.pid}): leave the slide in the editor, or stop ./run, "
                    "then run ./slide migrate again")
    return said


class Entries(list):
    pid = None


def open_entries(library):
    """The slides a running server has open entries for (an editor's saves not yet committed: app/backend/history.py's
    journal, .cache/entries-<pid>.json of a process still alive). An editor that has a slide open and has changed
    nothing leaves no trace on disk, so it cannot be seen from here."""
    import history  # noqa: PLC0415
    found = Entries()
    folder = os.path.join(library, ".cache")
    for name in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
        m = re.fullmatch(r"entries-(\d+)\.json", name)
        if not m or not history.alive(int(m.group(1))):
            continue
        left = places.read_json(os.path.join(folder, name), {}, dict_only=True)
        for made in left.values():
            if isinstance(made, dict):
                for path in made.get("paths") or []:
                    found.append(os.path.relpath(path, library) if os.path.isabs(path) else path)
                found.pid = m.group(1)
    return found


def plan(library, only=None):
    """What a run would do, read only: {"slides": [(path, old, Result)], "css": library_css or [], "version": (path, old,
    new) or None, "whole": bool}."""
    whole = not only
    known = layouts_of(library)
    paths = only if only else slide_files(library)
    slides = []
    for path in paths:
        with open(path, encoding="utf-8") as f:
            old = f.read()
        slides.append((path, old, rewrite(old, known)))
    # (Folders move to their ids for a library whole only: a slide named alone keeps its folder. A slide whose folder
    # cannot move is listed, left as it is, as one the wrappers cannot be put on is.)
    moving = folders(library, slides) if whole else {"moves": [], "attrs": {}, "entries": [], "problems": [], "proposals": []}
    why = dict(moving["problems"])
    slides = [(p, old, _listed(old, [why[p]], [1]) if p in why and not r.listed else r) for p, old, r in slides]
    listed = [s for s in slides if s[2].listed]
    out = {"slides": slides, "css": library_css(library, slides) if whole else [],"version": None, "whole": whole, "listed": listed, "folders": moving}
    path, text, data = library_json(library)
    if whole and data is not None and data.get("formatVersion") != NEWEST:
        out["version"] = (path, text, json.dumps({**data, "formatVersion": NEWEST}, indent=2, ensure_ascii=False) + "\n")
    # A folder without library.json gets one that says its format (step 6, 2026-12-09): from 2.0 the tool opens a
    # library that does not say 2 read only, so a migrated library always says it.
    # Never the tool's own folder (its examples, the demo): a library.json there makes it count as a library of one's own,
    # and the newcomer's welcome is never shown (pictures.first_run); a folder without one is read as 2.0 anyway.
    if whole and text is None and not deck.is_examples(library):
        out["version"] = (path, "", json.dumps({"formatVersion": NEWEST}, indent=2) + "\n")
    out["no_library_json"] = whole and text is None and not deck.is_examples(library)
    return out


def changes(found, allow_listed=False):
    """[(path, old text, new text)] a run writes: the slides changed; and for a whole library with nothing listed (or
    allow_listed), the names and copies its folders said (folders), the presentations that named a slide by its
    folder, its CSS and its formatVersion, last. The folders themselves move after (move_folders), with their files."""
    whole = found["whole"] and (not found["listed"] or allow_listed)
    attrs = found["folders"]["attrs"] if whole else {}
    written = [(p, old, with_attrs(r.text, *attrs[p]) if p in attrs else r.text) for p, old, r in found["slides"]]
    written = [(p, old, new) for p, old, new in written if new != old]
    if whole:
        written += found["folders"]["entries"]
        written += [(p, old, new) for p, old, new, _d, _c in found["css"] if new != old]
        if found["version"]:
            written.append(found["version"])
    return written


def diff(library, written):
    out = []
    for path, old, new in written:
        rel = os.path.relpath(path, library).replace(os.sep, "/")
        out += difflib.unified_diff(old.splitlines(True), new.splitlines(True), "a/" + rel, "b/" + rel)
    return "".join(out)


def report(library, found, written, allow_listed=False, dry=False):
    lines = []
    slides, listed = found["slides"], found["listed"]
    migrated = [s for s in slides if s[2].text != s[1]]
    already = [s for s in slides if s[2].text == s[1] and not s[2].listed]
    lines.append(f"{len(slides)} slide{'s' if len(slides) != 1 else ''}: {len(migrated)} to migrate, {len(already)} already in format {NEWEST}, {len(listed)} listed")
    counts = collections.Counter()
    for _p, _o, r in slides:
        counts.update(r.counts)
    wrapped = sorted((k, v) for k, v in counts.items() if k.startswith(PREFIX))
    if wrapped:
        lines.append("  wrapped: " + ", ".join(f"{k} {v}" for k, v in wrapped))
    inplace = sorted((k, v) for k, v in counts.items() if "in place" in k)
    if inplace:
        lines.append("  in place: " + ", ".join(f"{k.replace(' in place', '')} {v}" for k, v in inplace))
    if counts["areas numbered"]:
        lines.append(f"  areas numbered: {counts['areas numbered']}")
    if counts["steps taken apart"]:
        lines.append(f"  steps taken apart: {counts['steps taken apart']}")
        for path, _o, r in slides:
            for note in r.notes:
                if not r.listed:
                    lines.append(f"    {os.path.relpath(path, library)}:{note[5:].split(':', 1)[0]}: {note.split(': ', 1)[1]}")
    if listed:
        lines.append("listed, left as they are (put them right by hand, then run ./slide migrate again):")
        for path, _o, r in listed:
            for note in r.notes:
                number, said = note[5:].split(": ", 1)
                lines.append(f"  {os.path.relpath(path, library)}:{number}: {said}")
    if found["whole"]:
        moving = found["folders"]
        named = [(p, n) for p, (n, _c) in moving["attrs"].items() if n]
        copies = [(p, c) for p, (_n, c) in moving["attrs"].items() if c]
        lines.append(f"folders: {len(moving['moves'])} to move to their ids (slides/<topic>/<id>/), {len(named)} named from their folder's words (data-name), "
                     f"{len(copies)} copies recorded (data-copy-of), {len(moving['entries'])} presentation file(s) naming slides by folder")
        for path, name in named:
            lines.append(f"  {os.path.relpath(path, library)}: named {name!r} (no heading or words: its folder named it)")
        for path, origin in copies:
            lines.append(f"  {os.path.relpath(path, library)}: a copy of {origin} (its folder's suffix said so)")
        if moving["proposals"]:
            lines.append(f"  Claude's staging copies: {len(moving['proposals'])} folder(s) moved with them (.cache/proposals)")
        done = [(p, d) for p, _o, _n, d, _c in found["css"] if d]
        could = [(p, c) for p, _o, _n, _d, c in found["css"] if c]
        if done or could or found["css"]:
            lines.append(f"the library's own CSS: {sum(len(d) for _p, d in done)} rule(s) rewritten, {sum(len(c) for _p, c in could)} could not be")
        for path, items in done:
            for line, old, new in items:
                lines.append(f"  {os.path.relpath(path, library)}:{line}: {old}  →  {new}")
        if could:
            lines.append("could not rewrite (left as it was; look at these by hand):")
            for path, items in could:
                for line, old, why in items:
                    lines.append(f"  {os.path.relpath(path, library)}:{line}: {old}  ({why})")
        _path, text, data = library_json(library)
        was = (data or {}).get("formatVersion", "none")
        if listed and not allow_listed:
            lines.append(f"formatVersion: stays {was}: {len(listed)} slide(s) listed; {'nothing would be' if dry else 'nothing was'} written. Put them right and run again, "
                         f"or run with --allow-listed to migrate the rest and set {NEWEST} anyway (the listed ones are then errors of ./slide validate)")
        elif found["no_library_json"]:
            lines.append(f"formatVersion: this folder has no library.json; one {'would be' if dry else 'is'} written that says {NEWEST}")
        elif found["version"]:
            lines.append(f"formatVersion: {was} → {NEWEST}" + (" (with slides listed: --allow-listed)" if listed else ""))
        else:
            lines.append(f"formatVersion: {was} already")
    else:
        lines.append("only the slides named: the library's CSS and its formatVersion are left as they are (./slide migrate with no slide does the library whole)")
    lines.append(f"{len(written)} file{'s' if len(written) != 1 else ''} {'would be ' if dry else ''}written")
    return "\n".join(lines)


def write(written):
    for path, _old, new in written:
        places.write_atomic(path, new, sync=True)


def move_folders(library, found):
    """Each slide's folder to its id, with everything in it (deck.move_folder: renames that the one commit records, so
    `git log --follow` goes on through them, as `git mv` would), and the same in Claude's staging copies. Returns the
    files touched, old paths and new."""
    touched = []
    for old, new, _id in found["folders"]["moves"]:
        touched += deck.move_folder(old, new)
    for old, new in found["folders"]["proposals"]:
        os.makedirs(os.path.dirname(new), exist_ok=True)
        os.rename(old, new)
    return touched


def renames(found):
    """The folders' moves as a diff says them, for --dry-run's file."""
    return "".join(f"rename from slides/{old}/\nrename to slides/{new}/\n" for old, new, _id in found["folders"]["moves"])


def compare_pictures(before, after, out, modes=("thumb", "present")):
    """The hook to the pixel comparison of step 2: `parity.py twins`, every slide of the two libraries, `before` and
    `after`, drawn by this tool into <out>/a and <out>/b (a thumbnail and the presenting page by default) and compared
    exactly, holding the machine's one check slot once; its report names each picture that differs. The one place
    that knows how parity.py is called: when step 2's script changes its commands, change them here.
    Since step 6 this tool draws only format 2.0, so `before` (format 1) is not drawn as 0.4 drew it and its pictures
    differ from `after`'s: a faithful `before` is drawn with 0.4 (`parity.py shoot --tool`; --pictures' help says how).
    Returns its exit code (0: no picture differs)."""
    parity = os.path.join(deck.ROOT, "scripts", "parity.py")
    run = ["uv", "run", "--quiet", "--with", deck.PLAYWRIGHT, "python", "-B", parity]
    return subprocess.run(run + ["twins", before, after, out, "--modes", ",".join(modes)]).returncode


def pictures(library, found, allow_listed, out):
    """--dry-run --pictures: a copy of the library migrated under out/, and both drawn and compared (compare_pictures)."""
    after = os.path.join(out, "after-library")
    shutil.rmtree(after, ignore_errors=True)
    shutil.copytree(library, after, ignore=shutil.ignore_patterns(".git", ".cache", "exports", deck.THUMB_FILE))
    # (The folders stay where they are in the copy, so the two libraries' slides pair by path: a name, a copy's origin
    # and the folders' places do not change a picture. The presentations keep naming them as they did.)
    entries = {p for p, _o, _n in found["folders"]["entries"]}
    for path, _old, new in changes(found, allow_listed=True if allow_listed else False):
        if path in entries:
            continue
        target = os.path.join(after, os.path.relpath(path, library))
        with open(target, "w", encoding="utf-8", newline="") as f:
            f.write(new)
    return compare_pictures(library, after, os.path.join(out, "pictures"))


HELP = __doc__.split("\n\n", 2)[1]


def main(argv):
    parser = argparse.ArgumentParser(prog="./slide migrate", formatter_class=argparse.RawDescriptionHelpFormatter,
                                     description="A library in slide-deck format 1 brought to format 2.0: every thing on a slide in its wrapper "
                                                 "(format/SPEC.md §3), each slide's folder named by its id (§1), and its own themes' and layouts' CSS rewritten "
                                                 "where that is mechanical.\n\n" + HELP,
                                     epilog="From a checkout of the tool (git clone): an installed package cannot migrate. Run it once per library, with nothing open in an editor, on a library whose history holds every change. "
                                            "--dry-run first: it writes nothing into the library, prints the report and writes the whole diff to a file.")
    parser.add_argument("slides", nargs="*", metavar="SLIDE", help="only these slides (a path, a folder under slides/, or an id); the library's CSS and formatVersion are then left alone")
    parser.add_argument("--library", metavar="DIR", help="the library (default: the open one)")
    parser.add_argument("--dry-run", action="store_true", help="write nothing into the library: the report, and the whole diff in out/ (or --diff)")
    parser.add_argument("--allow-listed", action="store_true", help="migrate a library whole even when slides are listed, and set formatVersion anyway")
    parser.add_argument("--diff", metavar="FILE", help="with --dry-run: where the diff goes (default out/migrate-<library>-<time>.diff in the tool's folder)")
    parser.add_argument("--pictures", action="store_true", help="with --dry-run: every slide drawn before and after on a migrated copy, and the pictures compared (scripts/parity.py; a browser). "
                        "Both are drawn by this tool, which no longer draws format 1's bare elements as 0.4 did, so the 'before' pictures are not "
                        "what 0.4 showed and most slides differ. For a faithful comparison draw the library with 0.4 (git archive v0.4.0, with "
                        "its vendor/; scripts/parity.py shoot LIBRARY A --tool <it>), the migrated copy with this tool (shoot COPY B) and run "
                        "scripts/parity.py compare A B")
    args = parser.parse_args(argv)
    library = os.path.abspath(os.path.expanduser(args.library)) if args.library else deck.HOME
    if not os.path.isdir(os.path.join(library, "slides")) or not os.path.isdir(os.path.join(library, "presentations")):
        print(f"migrate: {library} is not a library (it has no slides/ and presentations/)", file=sys.stderr)
        return 2
    deck.HOME = library
    # (A library of an older format, or one whose library.json does not say it, is what this command is for: only a
    # newer one is refused.)
    unknown = deck.format_unknown(library) if deck.format_age(library)[0] == "newer" else ""
    if unknown:
        print(f"migrate: {unknown}", file=sys.stderr)
        return 1
    only = []
    for given in args.slides:
        found = find_slide(library, given)
        if not found:
            print(f"migrate: no slide {given} in {library}", file=sys.stderr)
            return 2
        only.append(found)
    found = plan(library, only)
    if found["whole"] and found["listed"] and not args.allow_listed:
        written_if = []
    else:
        written_if = changes(found, args.allow_listed)
    print(f"./slide migrate: {library}" + (" (dry run: nothing is written into it)" if args.dry_run else ""))
    print(report(library, found, written_if, args.allow_listed, args.dry_run))
    if args.dry_run:
        all_changes = changes(found, True)
        target = args.diff or os.path.join(deck.ROOT, "out", f"migrate-{os.path.basename(library.rstrip(os.sep)) or 'library'}-{datetime.datetime.now():%Y%m%d-%H%M%S}.diff")
        os.makedirs(os.path.dirname(os.path.abspath(target)), exist_ok=True)
        with open(target, "w", encoding="utf-8", newline="") as f:
            f.write(diff(library, all_changes) + renames(found))
        print(f"the whole diff (as if nothing were listed): {target}")
        said = refusals(library)
        for reason in said:
            print(f"a run now would refuse: {reason}")
        if args.pictures:
            out = os.path.join(os.path.dirname(os.path.abspath(target)), os.path.basename(target)[:-5] + "-pictures")
            code = pictures(library, found, args.allow_listed, out)
            print(f"pictures before and after: {out} ({'the same' if code == 0 else 'slides differ: see above'}; this tool no longer draws format 1 as 0.4 did: --help says how to draw a faithful before)")
            return 1 if code or found["listed"] else 0
        return 1 if found["listed"] else 0
    said = refusals(library)
    if said:
        for reason in said:
            print(f"migrate: nothing was written: {reason}", file=sys.stderr)
        return 1
    if found["whole"] and found["listed"] and not args.allow_listed:
        return 1
    if not written_if and not found["folders"]["moves"]:
        print("nothing was written: " + ("there is nothing left that the migration can do" if found["listed"] else "every slide is in format " + NEWEST))
        return 1 if found["listed"] else 0
    # The folders first, as a commit of renames only: git tells a rename by the file's likeness, and a small slide
    # rewritten into wrappers in the same commit is too unlike its old self, so its history would stop at the
    # migration (`git log --follow`). Then the texts, at their new paths, as the migration's commit.
    touched = move_folders(library, found)
    gitted = bool(deck.top_of(library))
    moved_why = deck.record(touched, MOVES, by_hand=True) if touched and gitted else ""
    there = {os.path.join(library, "slides", old): os.path.join(library, "slides", new) for old, new, _id in found["folders"]["moves"]}
    written_if = [(os.path.join(there[os.path.dirname(p)], os.path.basename(p)) if os.path.dirname(p) in there else p, old, new) for p, old, new in written_if]
    write(written_if)
    why = moved_why or (deck.record([p for p, _o, _n in written_if], COMMIT, by_hand=True) if gitted else deck.NO_GIT)
    entries = ([f'"{MOVES}"'] if touched else []) + ([f'"{COMMIT}"'] if written_if else [])
    print((f"history: {'two entries' if len(entries) == 2 else 'one entry'}, " + " then ".join(entries)) if not why else f"history: {why}")
    return 1 if found["listed"] and not args.allow_listed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
