#!/usr/bin/env python3
"""Validate a slide-deck library against the format (format/SPEC.md).

    python format/validate.py <library> [--quiet] [--json]
    ./slide validate [<library>]

The standard library only, no dependencies; fast enough to run after every save. It reads the
format's version (version.json), its JSON Schemas (schemas/) and its rules for slide HTML
(rules/slide-html.json) from beside this file: those are the format's single source, and SPEC.md's
reference sections are made from them. Each finding is "file:line: error|warning: message";
errors are what a reader cannot show right, warnings what a reader shows but a person or another
tool may trip over. The exit status is 1 when there is an error.

Every thing on a slide is a wrapper (check_things, from RULES["things"]). A library whose
formatVersion is not 2.x is one error: an older one (format 1) names ./slide migrate, a newer one a
newer tool; its slides are not checked.
"""
import html.parser
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bibtex  # noqa: E402  (beside this file: the format's own BibTeX reader)
import fontfile  # noqa: E402  (beside this file: the format's own reader of font files)
import events as eventlist  # noqa: E402  (beside it: a slide's events list, SPEC §3 Events)
import sanitize  # noqa: E402  (beside it: what a reader must not run, the test of an address the tool's own)


def load(name):
    with open(os.path.join(HERE, name), encoding="utf-8") as f:
        return json.load(f)


VERSION = load("version.json")["format"]
# The major versions this validator knows (version.json "reads"): another one in a library's formatVersion is an error.
KNOWN = [str(major) for major in load("version.json").get("reads") or [VERSION.split(".")[0]]]
SCHEMAS = {kind: load(f"schemas/{kind}.schema.json") for kind in ("presentation", "theme", "layout", "library", "comments")}
RULES = load("rules/slide-html.json")
ID = re.compile(SCHEMAS["presentation"]["$defs"]["id"]["pattern"])
# A presentation's size of its own ("1080x1920", px at 96 an inch): its bounds (SPEC, the schema's size; the tool's
# app/backend/deck.py CUSTOM says the same).
CUSTOM = {"least": 96, "most": 5376, "ratio": 4}
NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]*$")
SIZES = [s for part in SCHEMAS["presentation"]["properties"]["size"]["anyOf"] for s in part.get("enum", [])]


def size_wrong(value):
    """What is wrong with a size as a slide's data-size says it (a presentation's "size": a name or "<width>x<height>"), or ""."""
    if value in SIZES:
        return ""
    own = re.match(r"^([1-9][0-9]{1,3})x([1-9][0-9]{1,3})$", value)
    if not own:
        return f"a slide's size is {', '.join(SIZES)} or its width and height in px (\"1080x1350\"), as a presentation's size is written"
    w, h = int(own[1]), int(own[2])
    if not all(CUSTOM["least"] <= v <= CUSTOM["most"] for v in (w, h)) or max(w, h) > CUSTOM["ratio"] * min(w, h):
        return (f"it is beyond a slide's bounds: each side {CUSTOM['least']} to {CUSTOM['most']} px (1 to 56 inches), "
                f"the longer at most {CUSTOM['ratio']} times the shorter")
    return ""


class Findings:
    def __init__(self, root):
        self.root, self.items = root, []

    def add(self, level, path, line, text):
        self.items.append({"level": level, "file": os.path.relpath(path, self.root).replace(os.sep, "/") if path.startswith(self.root) else path, "line": line or 1, "text": text})

    def error(self, path, line, text):
        self.add("error", path, line, text)

    def warning(self, path, line, text):
        self.add("warning", path, line, text)

    @property
    def errors(self):
        return [f for f in self.items if f["level"] == "error"]


# ---------------------------------------------------------------- JSON Schema, the part the format uses
def schema_ref(ref):
    return [p for p in ref.lstrip("#/").split("/") if p]


def deref(schema, root):
    while isinstance(schema, dict) and "$ref" in schema:
        target = root
        for part in schema_ref(schema["$ref"]):
            target = target[part]
        schema = target
    return schema


def type_ok(value, want):
    kinds = want if isinstance(want, list) else [want]
    for kind in kinds:
        if kind == "object" and isinstance(value, dict) or kind == "array" and isinstance(value, list) or kind == "string" and isinstance(value, str) \
                or kind == "boolean" and isinstance(value, bool) or kind == "null" and value is None \
                or kind == "integer" and isinstance(value, int) and not isinstance(value, bool) \
                or kind == "number" and isinstance(value, (int, float)) and not isinstance(value, bool):
            return True
    return False


def check(value, schema, root, where=()):
    """[(path, message)] where `value` does not match `schema`."""
    schema = deref(schema, root)
    out = []
    if "anyOf" in schema:
        tries = [check(value, option, root, where) for option in schema["anyOf"]]
        if all(tries):
            return min(tries, key=len)
    if "type" in schema and not type_ok(value, schema["type"]):
        return [(where, f"should be {schema['type'] if isinstance(schema['type'], str) else ' or '.join(schema['type'])}, not {type(value).__name__}")]
    if "const" in schema and value != schema["const"]:
        out.append((where, f"should be {json.dumps(schema['const'])}"))
    if "enum" in schema and value not in schema["enum"]:
        out.append((where, "should be one of " + ", ".join(json.dumps(v) for v in schema["enum"])))
    if isinstance(value, str):
        if "pattern" in schema and not re.search(schema["pattern"], value):
            out.append((where, f"{json.dumps(value)} does not match {schema['pattern']}"))
        if "minLength" in schema and len(value) < schema["minLength"]:
            out.append((where, "should not be empty"))
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if "minimum" in schema and value < schema["minimum"]:
            out.append((where, f"should be at least {schema['minimum']}"))
        if "maximum" in schema and value > schema["maximum"]:
            out.append((where, f"should be at most {schema['maximum']}"))
    if isinstance(value, dict):
        for key in schema.get("required", []):
            if key not in value:
                out.append((where, f"is missing {json.dumps(key)}"))
        props = schema.get("properties", {})
        extra = schema.get("additionalProperties", True)
        for key, item in value.items():
            if key in props:
                out += check(item, props[key], root, where + (key,))
            elif extra is False:
                out.append((where + (key,), f"{json.dumps(key)} is not a key here"))
            elif isinstance(extra, dict):
                out += check(item, extra, root, where + (key,))
    if isinstance(value, list) and "minItems" in schema and len(value) < schema["minItems"]:
        out.append((where, f"should have at least {schema['minItems']} items"))
    if isinstance(value, list) and "maxItems" in schema and len(value) > schema["maxItems"]:
        out.append((where, f"should have at most {schema['maxItems']} items"))
    if isinstance(value, list) and "items" in schema:
        for k, item in enumerate(value):
            out += check(item, schema["items"], root, where + (k,))
    return out


def line_of(text, where):
    """The line a JSON path points at, found by searching the text for its last key or value (good enough to go there)."""
    for part in reversed(where):
        if isinstance(part, str):
            at = text.find(json.dumps(part) + ":")
            if at >= 0:
                return text.count("\n", 0, at) + 1
    return 1


def check_json(findings, path, kind, data=None):
    try:
        with open(path, encoding="utf-8") as f:
            text = f.read()
        data = json.loads(text) if data is None else data
    except (OSError, UnicodeDecodeError) as e:
        findings.error(path, 1, f"cannot be read: {e}")
        return None
    except ValueError as e:
        findings.error(path, getattr(e, "lineno", 1), f"is not JSON: {e}")
        return None
    for where, message in check(data, SCHEMAS[kind], SCHEMAS[kind]):
        findings.error(path, line_of(text, where), ("/".join(str(p) for p in where) + " " if where else "") + message)
    return data


def check_comments(findings, path, slide):
    """A slide's comments.json (format/SPEC.md 3, Comments): the schema, ids unique, and a warning
    for a comment on an element the slide no longer has (shown on the whole slide)."""
    data = check_json(findings, path, "comments")
    if not isinstance(data, dict) or not isinstance(data.get("comments"), list):
        return
    try:
        with open(slide, encoding="utf-8") as f:
            there = set(re.findall(r"""\sid\s*=\s*["']([^"']+)["']""", f.read()))
    except (OSError, UnicodeDecodeError):
        there = set()
    seen = set()
    for k, comment in enumerate(data["comments"]):
        if not isinstance(comment, dict):
            continue
        if comment.get("id") in seen:
            findings.error(path, 1, f"comments/{k} has the id {comment.get('id')}, which another comment has")
        seen.add(comment.get("id"))
        if comment.get("on") and comment["on"] not in there:
            findings.warning(path, 1, f"comments/{k} is on {comment['on']}, which slide.html does not have (shown on the whole slide)")


# ---------------------------------------------------------------- slide HTML
# (Compared in lower case: an HTML parser reads viewBox as viewbox, linearGradient as lineargradient.)
ALLOWED = {tag.lower() for group in RULES["elements"].values() for tag in group}
GLOBAL_ATTRS = {a.lower() for a in RULES["attributes"]["global"]}
ELEMENT_ATTRS = {tag.lower(): {a.lower() for a in names} for tag, names in RULES["attributes"]["element"].items()}
SVG_ATTRS = {a.lower() for a in RULES["attributes"]["svg-presentation"]}
SHAPES = set(RULES["shapes"]["kinds"])
ROLES = set(RULES["shapes"]["roles"])
EDITOR_ATTRS = set(RULES["editor-only"]["attributes"])
EDITOR_CLASSES = tuple(RULES["editor-only"]["classes"])
HAND = re.compile(r"(?:^|;)\s*position\s*:\s*absolute", re.I)  # a thing placed by hand
MARKER = re.compile(r"\[(?:pause(?:\s+\d+(?:\.\d+)?\s*[sm]?)?|next|step(?:\s+auto)?)\]", re.I)
FILE_ATTRS = set(RULES["files"]["attributes"])
SVG_TAGS = {tag.lower() for tag in RULES["elements"]["shapes"]}
PAINT = r"(?:" + "|".join(sorted(ROLES)) + r"|#[0-9a-fA-F]{3,8})"
GRADIENT = re.compile(rf"\s*(?:-?\d+(?:\.\d+)?\s*(?:deg)?|radial)(?:\s*,\s*{PAINT}(?:\s+-?\d+(?:\.\d+)?%)?){{2,}}\s*", re.I)  # (data-gradient, SPEC: shapes)
_N = r"\s*,?\s*-?(?:\d+\.?\d*|\.\d+)"
PATH = re.compile(rf"\s*M{_N * 2}(?:\s*(?:[ML]{_N * 2}|C{_N * 6}|Q{_N * 4}|Z))+\s*")  # (data-path, SPEC: shapes)
SHADOW = re.compile(rf"\s*-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+\d+(?:\.\d+)?\s+{PAINT}(?:\s+\d+(?:\.\d+)?%)?\s*")  # (data-shadow)
SVG_HOLDERS = ("svg", "g", "text", "defs", "marker", "lineargradient", "radialgradient", "filter", "pattern")  # (the shape elements that hold others)
PICTURE = re.compile(r"""\s*url\(\s*(["']?)([^"')]+)\1\s*\)\s*""", re.I)  # (data-picture, SPEC: shapes; model.picture_of)

# ---------------------------------------------------------------- things and wrappers (format 2, SPEC §3)
# Every name below comes from RULES["things"]: the class names, the types, what each holds, which attributes
# belong on the wrapper and which on the element inside. Nothing of it is written here a second time.
THINGS = RULES["things"]
EL, PREFIX = THINGS["class"], THINGS["prefix"]
TYPES = THINGS["types"]
GROUP = PREFIX + "group"
WRAPPER = THINGS["wrapper"]
WRAPPER_ATTRS = set(WRAPPER["attributes"])
CONTENT_STYLE = set(THINGS["content"]["style"])
LINES = set(TYPES["line"]["data-shape"])  # (the kinds of shape that are lines)
KNOWN_ATTRS = GLOBAL_ATTRS | {a for names in ELEMENT_ATTRS.values() for a in names} | SVG_ATTRS


def kinds_said(spec, key):
    """The shape kinds a type or an old form names: its own list, or the list of the type it names ("line")."""
    if f"{key}-of" in spec:
        return set(TYPES[spec[f"{key}-of"]]["data-shape"])
    return set(spec.get(key) or ())


def matches(selector, node):
    """Whether an element is what a rule's selector says: "tag", "tag.class" or "tag[attribute]"."""
    found = re.fullmatch(r"([a-z][a-z0-9-]*)(?:\.([\w-]+)|\[([\w-]+)\])?", selector)
    tag, cls, attr = found.groups()
    return node.tag == tag and (not cls or cls in (node.attrs.get("class") or "").split()) and (not attr or attr in node.attrs)


def shape_kind_ok(spec, node):
    kind = node.attrs.get("data-shape")
    if "data-shape" in spec or "data-shape-of" in spec:
        return kind in kinds_said(spec, "data-shape")
    if "data-shape-not-of" in spec:
        return kind not in kinds_said(spec, "data-shape-not")
    return True


def is_wrapper(node):
    classes = (node.attrs.get("class") or "").split()
    return EL in classes or any(c.startswith(PREFIX) for c in classes)


def type_of(node):
    """A wrapper's type: its one el-<type> class (None when it has none or several)."""
    said = [c[len(PREFIX):] for c in (node.attrs.get("class") or "").split() if c.startswith(PREFIX)]
    return said[0] if len(said) == 1 else None


def holds(kind, node):
    """Whether the element can stand inside a wrapper of that type (RULES things.types.<type>.holds)."""
    spec = TYPES[kind]
    if spec["holds"] == "things":
        return is_wrapper(node)
    return (any(matches(s, node) for s in spec["holds"]) and not any(matches(s, node) for s in spec.get("not", ()))
            and shape_kind_ok(spec, node))


def form_of(node):
    """The entry of the rules a bare element is (the first that matches: things.format-1's two classed forms, then
    things.bare), or None. (scripts/migrate.py reads it too: what to write for each form.)"""
    for form in THINGS["format-1"]["list"] + THINGS["bare"]["list"]:
        if not matches(form["match"], node) or not shape_kind_ok(form, node):
            continue
        if form.get("if-holds") and not (node.kids and all(holds(form["if-holds"], k) for k in node.kids)):
            continue
        return form
    return None


def old_form(node):
    """(type, how) a bare element becomes as a thing (form_of), or None."""
    form = form_of(node)
    return (form["type"], form["how"]) if form else None


def named(node):
    """An element as a person reads it: <div class="text-box">, <svg class="shape">, <p>."""
    cls = (node.attrs.get("class") or "").split()
    shown = [c for c in cls if c in ("text-box", "group", "chart", "qr", "shape", "slide-link") or c == EL or c.startswith(PREFIX)]
    extra = " data-contents" if "data-contents" in node.attrs else ""
    return f"<{node.tag}" + (f' class="{" ".join(shown)}"' if shown else "") + extra + ">"


def style_props(node):
    return [part.split(":", 1)[0].strip().lower() for part in (node.attrs.get("style") or "").split(";") if ":" in part]


def wrapper_of(kind):
    return f'<div class="{EL} {PREFIX}{kind}">'


QR = RULES["qr"]
QR_COLOUR = re.compile(QR["colour"])


def _light(colour):
    """How light #rrggbb is, 0 to 1 (WCAG's relative luminance)."""
    parts = [int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    r, g, b = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in parts]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def check_qr(findings, path, figure):
    """A QR code (SPEC §3, QR codes; RULES["qr"]): what it says in data-qr, and its drawing kept beside it: one <svg> of
    one <rect> and one <path> with nothing a reader could run or would have to fetch; a <figcaption> may follow."""
    if not (figure.attrs.get("data-qr") or "").strip():
        findings.error(path, figure.line, "a QR code without data-qr: <figure class=\"qr\" data-qr=\"…\"> says what the code holds, and its drawing is made from that")
    tags = [k.tag for k in figure.kids]
    if tags not in (["svg"], ["svg", "figcaption"]) or figure.words.strip():
        findings.error(path, figure.line, "a QR code holds its drawing, one <svg>, and after it a <figcaption> or nothing"
                       + (f"; this one holds <{'>, <'.join(tags)}>" if tags else "; this one holds no drawing"))
    said = {}
    for name in ("data-dark", "data-light"):
        value = figure.attrs.get(name)
        if value is not None and not QR_COLOUR.fullmatch(value):
            findings.error(path, figure.line, f"{name}={json.dumps(value)}: a QR code's colour is #rrggbb")
        elif value is not None:
            said[name] = value
    for svg in [k for k in figure.kids if k.tag == "svg"][:1]:
        parts = [k.tag for k in svg.kids]
        if parts != ["rect", "path"] or svg.words.strip():
            findings.error(path, svg.line, "a QR code's drawing holds one <rect> (the light plate) and one <path> (the dark modules) and nothing else"
                           + (f"; this one holds <{'>, <'.join(parts)}>" if parts else ""))
        fills = {}
        for node in [svg] + [k for k in svg.kids if k.tag in ("rect", "path")]:
            allowed = {a.lower() for a in QR["drawing"][node.tag]}
            for name in node.attrs:
                if name not in allowed:
                    findings.error(path, node.line, f"<{node.tag} {name}> in a QR code's drawing, which has only {', '.join(QR['drawing'][node.tag])}")
            if node.tag != "svg":
                fill = node.attrs.get("fill") or ""
                if not QR_COLOUR.fullmatch(fill):
                    findings.error(path, node.line, f"<{node.tag} fill={json.dumps(fill)}> in a QR code's drawing: its colour is #rrggbb, never the theme's")
                else:
                    fills[node.tag] = fill
        if not svg.attrs.get("viewbox"):
            findings.error(path, svg.line, "a QR code's <svg> without viewBox: it is drawn at any size from it")
        dark, light = fills.get("path"), fills.get("rect")
        for name, drawn in (("data-dark", dark), ("data-light", light)):
            if drawn and (said.get(name) or ("#000000" if name == "data-dark" else "#ffffff")).lower() != drawn.lower():
                findings.error(path, svg.line, f"the QR code is drawn in {drawn} where {name} says {said.get(name) or 'nothing (the default)'}: the drawing is made again when a colour changes")
        if dark and light and _light(dark) >= _light(light):
            findings.error(path, svg.line, f"a QR code's dark modules ({dark}) are not darker than its plate ({light}): scanners need dark squares on a light plate")


def check_things(findings, path, parser):
    """Format 2 (SPEC §3, Things and wrappers): every thing in the section, an area or a group is a wrapper of a
    known type holding what that type holds, each attribute on its side. A bare thing names its fix."""
    if parser.root is None:
        return
    folder = os.path.relpath(os.path.dirname(path), findings.root).replace(os.sep, "/")
    fix = f"./slide migrate {folder} wraps this slide's things (format/SPEC.md §3)"
    names = ", ".join(TYPES)

    def container(node, where):
        if node.words.strip() and not is_wrapper(node):  # (a group's words: said as the wrapper's)
            findings.error(path, node.line, f"words stand {where} outside any thing: in format 2.0 they are in a text thing, {wrapper_of('text')}<p>…</p></div>")
        for kid in node.kids:
            if kid.tag == "aside" and node is parser.root:
                continue
            if node is parser.root and kid.tag == "div" and kid.attrs.get("data-area") is not None:
                container(kid, f'in the area "{kid.attrs["data-area"]}"')
                continue
            if is_wrapper(kid):
                if wrapper(kid) == "group":
                    container(kid, "in a group")
                continue
            was = old_form(kid)
            if was:
                findings.error(path, kid.line, f"{named(kid)} stands bare {where}: in format 2.0 every thing is in a wrapper, here {wrapper_of(was[0])}; {fix}")
            else:
                findings.error(path, kid.line, f"{named(kid)} stands {where} and is no thing: in format 2.0 only wrappers ({wrapper_of('<type>')}), areas and asides stand there; {fix}")

    def wrapper(node):
        """Checks one wrapper; its type when it is a known one."""
        classes = (node.attrs.get("class") or "").split()
        said = [c[len(PREFIX):] for c in classes if c.startswith(PREFIX)]
        if node.tag != "div":
            findings.error(path, node.line, f"{named(node)}: a wrapper is a <div>, holding the <{node.tag}> as its content ({wrapper_of(said[0] if said else '<type>')})")
            return None
        if not said:
            findings.error(path, node.line, f'a wrapper (class "{EL}") with no type: it is class="{EL} {PREFIX}<type>", the type one of {names}')
            return None
        if len(said) > 1:
            findings.error(path, node.line, f"a wrapper has one type; this one says {', '.join(PREFIX + s for s in said)}")
            return None
        kind = said[0]
        if kind in THINGS["drawn"]:
            findings.error(path, node.line, f"{PREFIX}{kind} is drawn by a reader from the theme, the layout and the presentation: a slide file never holds it")
            return None
        if kind in THINGS["later"]:
            findings.error(path, node.line, f"{PREFIX}{kind} is not yet a type of the format: the types are {names}")
            return None
        if kind not in TYPES:
            findings.error(path, node.line, f"{PREFIX}{kind} is no type of the format: the types are {names}")
            return None
        if EL not in classes:
            findings.error(path, node.line, f'class "{PREFIX}{kind}" without "{EL}": a wrapper is class="{EL} {PREFIX}{kind}"')
        spec, inner = TYPES[kind], [k for k in node.kids]
        first = f"<{inner[0].tag}>" if inner else "element"
        # The wrapper's side: the thing. A content's attribute here belongs inside.
        for name in node.attrs:
            if name in WRAPPER_ATTRS or name.startswith("aria-"):
                if spec.get("own-look") and name in WRAPPER["look"]:
                    findings.error(path, node.line, f"{name} on a {spec['label'].lower()}'s wrapper: its look is on its <svg class=\"shape\"> inside, which draws it")
                elif name == "data-contents" and kind != "contents":
                    findings.error(path, node.line, f"data-contents on a wrapper of type {kind}: a contents list is {wrapper_of('contents')} with data-contents")
            elif name in KNOWN_ATTRS:
                findings.error(path, node.line, f"{name} on the wrapper: it says what the thing shows and belongs on the {first} inside")
        for prop in style_props(node):
            if prop in CONTENT_STYLE:
                findings.error(path, node.line, f"{prop} in the wrapper's style: it belongs in the style of the {first} inside")
        if kind == "contents" and "data-contents" not in node.attrs:
            findings.error(path, node.line, f"{wrapper_of('contents')} without data-contents: a contents list says data-contents (or data-contents=\"current\")")
        # What it holds.
        if node.words.strip():
            findings.error(path, node.line, f"words directly in a wrapper of type {kind}: " + ("they stand in a <p>" if kind == "text" else f"it holds {spec['inside']}"))
        if kind == "group":
            if not inner:
                findings.error(path, node.line, "a group that holds nothing: a group holds things")
            return kind
        if not inner and not spec.get("empty"):
            findings.error(path, node.line, f"a wrapper of type {kind} that holds nothing: it holds {spec['inside']}")
        if inner and not spec.get("many") and len(inner) > 1:
            findings.error(path, inner[1].line, f"a wrapper of type {kind} holds {spec['inside']}; this one holds {len(inner)} elements, and each other thing is a wrapper of its own")
        if inner and spec.get("first") and inner[0].tag != spec["first"]:
            findings.error(path, inner[0].line, f"a wrapper of type {kind} starts with its <{spec['first']}>: it holds {spec['inside']}")
        for k in inner:
            if not holds(kind, k):
                other = ("a thing of its own, a wrapper inside a wrapper" if is_wrapper(k)
                         else f"{named(k)} is a {old_form(k)[0]} thing, {wrapper_of(old_form(k)[0])}" if old_form(k) else f"{named(k)} is none of them")
                findings.error(path, k.line, f"{named(k)} in a wrapper of type {kind}, which holds {spec['inside']}: {other}")
            # The content's side: what it shows. The thing's own settings belong on the wrapper.
            own = [n for n in WRAPPER["only"] if n in k.attrs] + ([] if spec.get("own-look") else [n for n in WRAPPER["look"] if n in k.attrs])
            if not spec.get("own-steps"):
                own += [n for n in WRAPPER["step"] if n in k.attrs or n in (k.attrs.get("class") or "").split()]
            for n in own:
                findings.error(path, k.line, f"{n} on the <{k.tag}> inside: it is the thing's and belongs on its wrapper, {wrapper_of(kind)}")
            placed = [prop for prop in style_props(k) if prop in WRAPPER["style"]]
            if placed:
                findings.error(path, k.line, f"{', '.join(placed)} in the style of the <{k.tag}> inside: a thing's place and size are in its wrapper's style")
            if kind == "qr" and holds(kind, k):
                check_qr(findings, path, k)
        return kind

    container(parser.root, "at the slide's top level")


class Node:
    """An element of a slide as the things' rules (format 2) see it: its children and its words."""
    __slots__ = ("tag", "attrs", "line", "kids", "words")

    def __init__(self, tag, attrs, line):
        self.tag, self.attrs, self.line, self.kids, self.words = tag, attrs, line, [], ""


class Slide(html.parser.HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack, self.found, self.top, self.texts = [], [], [], []
        self.layers = {}  # the section and each group: [(tag, attrs, line) of its children]
        self.under = {}  # any element (by its attributes' id): the attributes of its children
        self.nodes = {}  # any element (by its attributes' id): its Node
        self.root = None  # the section's Node

    def by_hand(self, attrs):
        """Placed by hand: position:absolute, or a wrapper (a click step's <div class="fragment">) holding only such things."""
        kids = self.under.get(id(attrs)) or []
        return bool(HAND.search(attrs.get("style") or "")) or (bool(kids) and all(HAND.search(k.get("style") or "") for k in kids))

    def child(self, tag, attrs, line):
        """A child of the section or of a group, for the layers' rule (SPEC §3, Layers)."""
        if self.stack:
            self.under.setdefault(id(self.stack[-1][1]), []).append(attrs)
        if self.stack and (self.stack[-1][0] == "section" or (self.stack[-1][0] == "div" and {"group", GROUP} & set((self.stack[-1][1].get("class") or "").split()))):
            self.layers.setdefault(id(self.stack[-1][1]), []).append((tag, attrs, line))
        node = self.nodes[id(attrs)] = Node(tag, attrs, line)
        if self.stack:
            self.nodes[id(self.stack[-1][1])].kids.append(node)
        elif tag == "section" and self.root is None:
            self.root = node

    def handle_starttag(self, tag, attrs):
        line = self.getpos()[0]
        self.found.append((tag, dict(attrs), line, tuple(t for t, _a in self.stack)))
        self.child(tag, self.found[-1][1], line)
        if not self.stack:
            self.top.append((tag, dict(attrs), line))
        if tag not in ("br", "hr", "img", "source", "track", "wbr", "col") and not (tag in SVG_TAGS and tag not in SVG_HOLDERS):
            self.stack.append((tag, self.found[-1][1]))

    def handle_startendtag(self, tag, attrs):
        line = self.getpos()[0]
        self.found.append((tag, dict(attrs), line, tuple(t for t, _a in self.stack)))
        self.child(tag, self.found[-1][1], line)
        if not self.stack:
            self.top.append((tag, dict(attrs), line))

    def handle_endtag(self, tag):
        for k in range(len(self.stack) - 1, -1, -1):
            if self.stack[k][0] == tag:
                del self.stack[k:]
                break

    def handle_data(self, data):
        if self.stack:
            self.nodes[id(self.stack[-1][1])].words += data
        if data.strip():
            inside = [a.get("class", "") for t, a in self.stack if t == "aside"]
            self.texts.append((data, self.getpos()[0], inside, bool(self.stack)))


def check_bib(findings, path):
    """The keys of a references.bib (format/SPEC.md, References), its problems found."""
    try:
        entries, problems = bibtex.read(path)
    except (OSError, UnicodeDecodeError) as e:
        findings.error(path, 1, f"cannot be read: {e}")
        return set()
    for line, message in problems:
        (findings.warning if "is also the key" in message else findings.error)(path, line, message)
    return {e["key"] for e in entries}


def check_file(findings, path, line, folder, name, target):
    """A file a slide's attribute `name` names (RULES["files"]): in the slide's folder, named relative to it, there."""
    if not target or re.match(r"^(?:[a-z][a-z0-9+.-]*:|#|//)", target, re.I) or target.startswith("deck-file:"):
        return
    clean = target.split("#")[0].split("?")[0]
    if clean.startswith("/") or re.match(r"^[A-Za-z]:[\\/]", clean):
        findings.error(path, line, f"{name}={json.dumps(target)}: a file on the disk is named relative to the slide's folder, never by an absolute path")
        return
    full = os.path.normpath(os.path.join(folder, clean))
    if not full.startswith(folder + os.sep):
        findings.error(path, line, f"{name}={json.dumps(target)} leaves the slide's folder: its files must be in it")
    elif not os.path.isfile(full):
        findings.error(path, line, f"{name}={json.dumps(target)}: there is no such file in the slide's folder")


def check_slide(findings, path, layouts, ids, cites=None):
    """One slide.html, with the things' rules (check_things)."""
    try:
        with open(path, encoding="utf-8") as f:
            text = f.read()
    except (OSError, UnicodeDecodeError) as e:
        findings.error(path, 1, f"cannot be read: {e}")
        return
    parser = Slide()
    parser.feed(text)
    parser.close()
    sections = [t for t in parser.top if t[0] == "section"]
    if len(parser.top) != 1 or not sections:
        findings.error(path, parser.top[1][2] if len(parser.top) > 1 else 1,
                       "a slide.html must be exactly one <section>" + (f" (it has {len(parser.top)} top-level elements)" if parser.top else " (it has none)"))
    if any(not inside for _d, _line, _a, inside in parser.texts):
        line = next(line for _d, line, _a, inside in parser.texts if not inside)
        findings.error(path, line, "text outside the <section>")
    if sections:
        _tag, attrs, line = sections[0]
        slide_id = attrs.get("id", "")
        if not slide_id:
            findings.error(path, line, "the <section> has no id (the slide's id)")
        elif not ID.match(slide_id):
            findings.error(path, line, f"the id {json.dumps(slide_id)} is not an id ({ID.pattern})")
        else:
            ids.setdefault(slide_id, []).append((path, line))
            # From 2.0 a slide's folder is its id and never moves (SPEC §2): another name is the old form.
            folder_name = os.path.basename(os.path.dirname(path))
            if folder_name != slide_id:
                findings.error(path, line, f"the slide's folder is {json.dumps(folder_name)}, not its id {json.dumps(slide_id)}: from 2.0 "
                               f"a slide lives in slides/<its id>/ or slides/<topic>/<its id>/; ./slide migrate moves the folders")
        # The size the slide was made for (SPEC §3, A slide's size): a presentation's "size", said the same way.
        if attrs.get("data-size") is not None:
            said = size_wrong(attrs["data-size"])
            if said:
                findings.error(path, line, f"data-size={json.dumps(attrs['data-size'])}: {said}")
        classes = attrs.get("class", "").split()
        known = layouts | set(RULES["classes"]["section"])
        for name in classes:
            if name not in known and not name.startswith(EDITOR_CLASSES):
                findings.warning(path, line, f"the <section>'s class {json.dumps(name)} is no layout this library knows")
    folder = os.path.dirname(path)
    element_ids, attached = set(), []  # a connector's attachments are checked once every id of the slide is known
    in_area = {id(kid) for _t, a, _l, p in parser.found if p == ("section",) and a.get("data-area") is not None for kid in parser.under.get(id(a), [])}
    lists, stepped = [], []  # the events lists' lines, and the things with class fragment (SPEC §3, Events)
    for tag, attrs, line, parents in parser.found:
        if "fragment" in (attrs.get("class") or "").split() and "aside" not in parents:
            stepped.append(line)
        if attrs.get("id"):
            element_ids.add(attrs["id"])
        for end in ("data-from-on", "data-to-on"):
            if attrs.get(end) is not None:
                attached.append((line, end, attrs[end]))
        if tag in RULES["forbidden"]:
            findings.error(path, line, f"<{tag}>: {RULES['forbidden'][tag]}")
            continue
        if sanitize.dropped(tag, list(attrs.items())):
            findings.error(path, line, f"<{tag}>: a slide holds no script, no page inside it and no javascript: address; a reader leaves it out")
            continue
        if tag not in ALLOWED:
            findings.warning(path, line, f"<{tag}> is not an element of the format; a reader may not show it")
        classes = attrs.get("class", "") or ""
        for name in attrs:
            if name in EDITOR_ATTRS:
                findings.error(path, line, f"{name}=\"…\" is the editor's own and must not be in a saved slide")
            elif name.startswith("on"):
                findings.error(path, line, f"{name}: a slide holds no script; a reader never runs it")
            elif sanitize.bad_attribute(name, attrs[name] or ""):
                findings.error(path, line, f"<{tag} {name}>: a slide holds no script, and this {'is a page inside the slide' if name in sanitize.ATTRIBUTES else 'is a javascript: address'}; a reader never runs it")
            elif not (name in GLOBAL_ATTRS or name in ELEMENT_ATTRS.get(tag, ()) or (tag in SVG_TAGS and (name in SVG_ATTRS or name in ELEMENT_ATTRS.get("svg", ())))
                      or name.startswith(("aria-", "data-background"))):
                findings.warning(path, line, f"<{tag} {name}>: an attribute the format does not name")
        for name in classes.split():
            if name.startswith(EDITOR_CLASSES):
                findings.error(path, line, f"class {json.dumps(name)} is the editor's own and must not be in a saved slide")
        if tag == "aside":
            kinds = set(classes.split())
            if "manuscript" in kinds:
                findings.error(path, line, "<aside class=\"manuscript\"> is the name lecture-notes had before 2026-12-01, which is not read: write <aside class=\"lecture-notes\">")
            elif "events" in kinds:
                lists.append(line)
                if "hidden" not in attrs:
                    findings.warning(path, line, "<aside class=\"events\"> without hidden: a reader that does not know the events list shows its lines on the slide")
                if parents != ("section",):
                    findings.error(path, line, "<aside class=\"events\"> stands directly in the section")
            elif not kinds & {"notes", "lecture-notes"}:
                findings.warning(path, line, "an <aside> that is neither notes, lecture-notes nor events")
        if attrs.get("data-ref") is not None:
            keys = [k for k in re.split(r"[,\s]+", attrs["data-ref"] or "") if k]
            if not keys:
                findings.warning(path, line, f"<{tag} data-ref=\"\">: it names no reference")
            for key in keys:
                if not bibtex.KEY.match(key):
                    findings.error(path, line, f"data-ref names {json.dumps(key)}, which cannot be a BibTeX key")
                elif cites is not None:
                    cites.append((path, line, key))
            if attrs.get("data-page") and len(keys) > 1:
                findings.warning(path, line, "data-page names the page of a single reference; this <cite> names several")
        elif tag == "cite" and attrs.get("data-page") is not None:
            findings.warning(path, line, "<cite data-page> without data-ref: the page of no reference")
        for part in ("data-footer", "data-header"):
            if tag == "section" and attrs.get(part) is not None and attrs[part] not in ("none", "show"):
                findings.error(path, line, f"{part}={json.dumps(attrs[part])}: a slide can only leave its {part[5:]} off (\"none\") or show it though its layout leaves it off (\"show\"); its slots are data-footer-left, -center and -right")
        if tag == "figure" and (attrs.get("data-embed") is not None or attrs.get("data-presentation") is not None):
            # A slide link shown live, or naming a presentation (SPEC: "A link to another slide").
            if "slide-link" not in classes.split():
                findings.warning(path, line, "data-embed and data-presentation belong on a <figure class=\"slide-link\">")
            if attrs.get("data-embed") is not None and attrs["data-embed"] != "live":
                findings.error(path, line, f"data-embed={json.dumps(attrs['data-embed'])}: a slide link is shown \"live\", or as its picture without the attribute")
            if attrs.get("data-presentation") is not None and not ID.match(attrs["data-presentation"] or ""):
                findings.error(path, line, f"data-presentation={json.dumps(attrs['data-presentation'])} is not a presentation's id ({ID.pattern})")
        # Hidden and locked (SPEC: Layers) are flags: present without a value (or empty), or absent.
        for flag in ("data-hidden", "data-locked"):
            if attrs.get(flag) not in (None, ""):
                findings.error(path, line, f"{flag}={json.dumps(attrs[flag])}: it is a flag without a value, written {flag} (absent when not {flag[5:]})")
        if attrs.get("data-fit") is not None and attrs["data-fit"] not in RULES["sizing"]["values"]:
            findings.error(path, line, f"data-fit={json.dumps(attrs['data-fit'])}: a text box's size is fixed or shrink (without it, it fits its text)")
        # A text box's own settings (SPEC: text boxes; docs/TEXT-AND-LAYOUT.md): the box's look (fill, border, corners,
        # padding) is a wrapper's, and where it stands is said by check_things.
        is_box = tag == "div" and EL in classes.split()
        if tag == "img" and attrs.get("data-radius") is not None and not re.fullmatch(r"\d+(\.\d+)?", attrs["data-radius"] or ""):
            findings.error(path, line, f"data-radius={json.dumps(attrs['data-radius'])}: a picture's corner radius is px, a number (0 square)")
        if is_box:
            for setting in ("data-width", "data-radius"):
                value = attrs.get(setting)
                if value is not None and not re.fullmatch(r"\d+(\.\d+)?", value or ""):
                    findings.error(path, line, f"{setting}={json.dumps(value)}: a box's border width and corner radius are px, a number")
            if attrs.get("data-dash") is not None and attrs["data-dash"] not in RULES["box"]["dash"]:
                findings.error(path, line, f"data-dash={json.dumps(attrs['data-dash'])}: a box's border is {', '.join(RULES['box']['dash'])} (solid without it)")
            if attrs.get("data-stroke") is not None:
                value = attrs["data-stroke"]
                if value not in ROLES and value != "none" and not re.fullmatch(r"#[0-9a-fA-F]{3,8}", value):
                    findings.error(path, line, f"data-stroke={json.dumps(value)} is neither a role ({', '.join(sorted(ROLES))}), none, nor #rrggbb")
        if tag == "svg" and attrs.get("data-valign") is not None and attrs["data-valign"] not in ("top", "bottom"):
            findings.error(path, line, f"data-valign={json.dumps(attrs['data-valign'])}: a shape's words sit top or bottom (the middle without it)")
        elif tag != "svg" and attrs.get("data-valign") is not None and attrs["data-valign"] not in RULES["box"]["valign"]:
            findings.error(path, line, f"data-valign={json.dumps(attrs['data-valign'])}: a text box's text sits middle or bottom (top without it)")
        if "data-contents" in attrs and (tag != "div" or (attrs["data-contents"] or "") not in RULES["contents"]["values"]):  # (a contents list: SPEC, meta)
            findings.error(path, line, f"data-contents={json.dumps(attrs['data-contents'])}: a contents list is a <div data-contents>, its value none or \"current\"")
        if "data-show" in attrs and (tag != "a" or attrs["data-show"] not in RULES["crossref"]["values"] or not (attrs.get("href") or "").startswith("#")):  # (a cross reference: SPEC)
            findings.error(path, line, f"data-show={json.dumps(attrs['data-show'])}: a cross reference is an <a href=\"#<slide id>\"> showing its slide's number or title")
        if attrs.get("data-block") is not None and attrs["data-block"] not in RULES["box"]["block"]:  # (a titled block: SPEC, text boxes)
            findings.error(path, line, f"data-block={json.dumps(attrs['data-block'])}: a titled block is one of {', '.join(RULES['box']['block'])}")
        if attrs.get("data-pad") is not None and attrs["data-pad"] not in RULES["box"]["pad"]:
            findings.error(path, line, f"data-pad={json.dumps(attrs['data-pad'])}: a text box's padding is one of {', '.join(RULES['box']['pad'])}")
        # A chart (SPEC: Charts): a figure of class chart, one of the kinds.
        if attrs.get("data-chart") is not None:
            if attrs["data-chart"] not in RULES["chart"]["kinds"]:
                findings.error(path, line, f"data-chart={json.dumps(attrs['data-chart'])}: a chart is one of {', '.join(RULES['chart']['kinds'])}")
            elif tag != "figure" or "chart" not in classes.split():
                findings.warning(path, line, "data-chart belongs on a <figure class=\"chart\"> holding the chart's table")
        # The way a text box's lines run and its columns (SPEC: text boxes).
        for setting, said in (("data-direction", "the way a text box's lines run is"), ("data-columns", "a text box's columns are")):
            if attrs.get(setting) is not None and attrs[setting] not in RULES["box"][setting[5:]]:
                findings.error(path, line, f"{setting}={json.dumps(attrs[setting])}: {said} {', '.join(RULES['box'][setting[5:]])} (without it, one column across)")
        if (is_box or tag == "div") and attrs.get("data-fill") is not None:
            value = attrs["data-fill"]
            if value not in ROLES and value != "none" and not re.fullmatch(r"#[0-9a-fA-F]{3,8}", value):
                findings.error(path, line, f"data-fill={json.dumps(value)} is neither a role ({', '.join(sorted(ROLES))}), none, nor #rrggbb")
        # Layout areas (SPEC §3, Areas): data-layout on the section, <div data-area> directly in it.
        if tag == "section" and attrs.get("data-layout") is not None:
            if not re.fullmatch(RULES["areas"]["layout"], attrs["data-layout"] or ""):
                findings.error(path, line, f"data-layout={json.dumps(attrs['data-layout'])} should be the layout's name and its version, four hex digits (\"two-col 3fa2\")")
            elif attrs["data-layout"].split()[0] not in (attrs.get("class") or "plain").split() + ["plain"]:
                findings.warning(path, line, f"data-layout names {json.dumps(attrs['data-layout'].split()[0])}, but the section's class names another layout")
        if attrs.get("data-area") is not None:
            if tag != "div" or parents != ("section",):
                findings.error(path, line, f"<{tag} data-area>: an area is a <div> directly in the section")
            if not re.fullmatch(RULES["areas"]["area"], attrs["data-area"] or ""):
                findings.error(path, line, f"data-area={json.dumps(attrs['data-area'])}: an area is a number, 1 the first in its layout's order (./slide migrate numbers named ones)")
            elif sum(1 for _t, a, _l, pp in parser.found if pp == ("section",) and a.get("data-area") == attrs["data-area"]) > 1:
                findings.error(path, line, f"data-area={json.dumps(attrs['data-area'])}: another area of this slide has that number")
            if HAND.search(attrs.get("style") or ""):
                findings.error(path, line, "an area is not placed by hand: its box is left, top, width and height without position")
            if parser.found and not parser.found[0][1].get("data-layout"):
                findings.warning(path, line, "the slide has areas but no data-layout on its section naming the layout they came from")
            # Linked areas (SPEC §3): data-continues names the area of the same slide that what runs over goes on in.
            onto = attrs.get("data-continues")
            if onto is not None:
                names = [a.get("data-area") for _t, a, _l, pp in parser.found if pp == ("section",) and a.get("data-area") is not None]
                if onto not in names or onto == attrs.get("data-area"):
                    findings.error(path, line, f"data-continues={json.dumps(onto)}: it names another area of this slide, the one what runs over goes on in")
        # An area's own proportional box (the layout editor's: the slide's copy of its layout).
        if attrs.get("data-box") is not None and attrs.get("data-area") is None:
            findings.warning(path, line, "data-box belongs on a layout area (<div data-area>)")
        if attrs.get("data-box") is not None:
            parts = (attrs["data-box"] or "").split()
            try:
                box = [float(v) for v in parts]
            except ValueError:
                box = []
            if len(box) != 4 or not all(-0.5 <= v <= 1.5 for v in box) or box[2] <= 0 or box[3] <= 0:
                findings.error(path, line, f"data-box={json.dumps(attrs['data-box'])} should be four fractions, x y w h, of the room inside the theme's margins (\"0 0.2 0.5 0.8\")")
            elif re.search(r"(^|;)\s*(left|top|width|height)\s*:", attrs.get("style") or ""):
                findings.warning(path, line, "an area with data-box has a px box in its style too: data-box is drawn")
        if id(attrs) in in_area and HAND.search(attrs.get("style") or ""):
            findings.warning(path, line, f"<{tag}> is placed by hand inside an area: things placed by hand stand outside the areas")
        for axis in ("data-w", "data-h"):
            if attrs.get(axis) is not None and attrs[axis] not in RULES["stack"]["sizes"]:
                findings.error(path, line, f"{axis}={json.dumps(attrs[axis])}: a thing in a stack fills (\"fill\"), or has a width or height in its style, or fits what it holds without it")
        if tag == "svg" and "shape" in classes.split():
            kind = attrs.get("data-shape")
            if kind not in SHAPES:
                findings.error(path, line, f"a shape's data-shape is {json.dumps(kind)}; it should be one of {', '.join(sorted(SHAPES))}")
            for setting in ("data-fill", "data-stroke", "data-color"):
                value = attrs.get(setting)
                if value is not None and value not in ROLES and value != "none" and not re.fullmatch(r"#[0-9a-fA-F]{3,8}", value):
                    findings.error(path, line, f"{setting}={json.dumps(value)} is neither a role ({', '.join(sorted(ROLES))}), none, nor #rrggbb")
            if attrs.get("data-weight") is not None and attrs["data-weight"] != "normal":
                findings.error(path, line, f"data-weight={json.dumps(attrs['data-weight'])}: a shape's words are bold, or normal with data-weight=\"normal\"")
            # Words that look different in part (SPEC, shapes): only the inline elements a paragraph holds for it.
            others = sorted({t.lower() for t in re.findall(r"<\s*/?\s*([A-Za-z][\w-]*)", attrs.get("data-text") or "")} - {"b", "strong", "i", "em", "u", "s", "a", "span"})
            if others and re.search(r"(?i)<(b|strong|i|em|u|s|a|span)(\s[^<>]*)?>", attrs.get("data-text") or ""):
                findings.error(path, line, f"data-text holds <{'>, <'.join(others)}>: a shape's words may hold b, i, u, s, a and span only")
            if any(sanitize.unsafe_url(html.unescape(m)) for m in re.findall(r"""(?i)<a\s[^<>]*?href\s*=\s*["']([^"']*)""", attrs.get("data-text") or "")):
                findings.error(path, line, "data-text links to a javascript: address: a slide holds no script; a reader leaves the link out")
            if kind == "path" and not PATH.fullmatch(attrs.get("data-path") or ""):
                findings.error(path, line, f"data-path={json.dumps(attrs.get('data-path'))}: a freeform shape's outline, SVG path data of M, L, C, Q and Z with points as fractions of its box (\"M 0.5 0 L 1 1 L 0 1 Z\")")
            if attrs.get("data-gradient") is not None and not GRADIENT.fullmatch(attrs["data-gradient"] or ""):
                findings.error(path, line, f"data-gradient={json.dumps(attrs['data-gradient'])}: \"<angle>deg, <colour> <n>%, <colour> <n>%\" or \"radial, …\", two colours or more, each a role or #rrggbb")
            if attrs.get("data-picture") is not None:  # (a picture fill: a file of the slide's folder in url(…))
                picture = PICTURE.fullmatch(attrs["data-picture"] or "")
                if not picture:
                    findings.error(path, line, f"data-picture={json.dumps(attrs['data-picture'])}: a shape's picture is url(<a file in the slide's folder>), as data-picture=\"url(photo.jpg)\"")
                else:
                    check_file(findings, path, line, folder, "data-picture", picture.group(2).strip())
                if kind in LINES:
                    findings.warning(path, line, "data-picture fills a shape: a line has no fill")
        # A shadow and soft edges (SPEC: text boxes): on a shape, a picture or a text box.
        if attrs.get("data-shadow") is not None and not SHADOW.fullmatch(attrs["data-shadow"] or ""):
            findings.error(path, line, f"data-shadow={json.dumps(attrs['data-shadow'])}: \"<x> <y> <blur> <colour> [<n>%]\", px and a role or #rrggbb (\"0 4 12 #000000 35%\")")
        if attrs.get("data-soft-edge") is not None and not re.fullmatch(r"\d+(\.\d+)?", attrs["data-soft-edge"] or ""):
            findings.error(path, line, f"data-soft-edge={json.dumps(attrs['data-soft-edge'])}: how many px the edges fade over, a number")
        for name in FILE_ATTRS & set(attrs):
            check_file(findings, path, line, folder, name, attrs[name] or "")
    for line, end, value in attached:
        found = re.fullmatch(r"([^\s:]+):(top|right|bottom|left)", value or "")
        if not found:
            findings.error(path, line, f"{end}={json.dumps(value)} should be <an element's id>:<top, right, bottom or left>")
        elif found.group(1) not in element_ids:
            findings.warning(path, line, f"{end}={json.dumps(value)}: the slide has no element with the id {json.dumps(found.group(1))}; the end stays where the line has it")
    # Layers (SPEC §3): lower in the file is on top; the layout's things together, hand-placed things before
    # them (behind) or after them (in front); no z-index.
    for kids in parser.layers.values():
        things = [(tag, attrs, line) for tag, attrs, line in kids if tag not in ("aside", "script", "style", "template")]
        placed = [parser.by_hand(attrs) for _t, attrs, _l in things]
        autos = [k for k, hand in enumerate(placed) if not hand]
        for k, (tag, attrs, line) in enumerate(things):
            if re.search(r"(?:^|;)\s*z-index\s*:", attrs.get("style") or ""):
                findings.warning(path, line, f"<{tag}> has a z-index: lower in the file is on top, so the order of the file decides")
            if placed[k] and autos and autos[0] < k < autos[-1]:
                findings.warning(path, line, f"<{tag}> is placed by hand between things the layout places: it is drawn in front of the layout, so it belongs after them in the file")
    for data, line, asides, _inside in parser.texts:
        if MARKER.search(data) and not any("notes" in c.split() for c in asides):
            findings.warning(path, line, f"{MARKER.search(data).group(0)} stands outside the speaker notes; it is a marker for them")
    # Events (SPEC §3): one list, each <p> a line that reads, naming things of this slide; no fragment beside it.
    if len(lists) > 1:
        findings.error(path, lists[1], "a slide has one events list; this is a second")
    if lists and stepped:
        findings.warning(path, stepped[0], "class=\"fragment\" beside an events list: the list says every event of the slide, and the fragment is ignored")
    for data, line, asides, _inside in parser.texts:
        if not any("events" in c.split() for c in asides):
            continue
        try:
            event = eventlist.parse_line(data)
        except ValueError as e:
            findings.error(path, line, f"the event {json.dumps(' '.join(data.split()))} does not read: {e}")
            continue
        refs = [event["trigger"].get("ref")] + [a.get("ref") for a in event["actions"]]
        for ref in [r for r in refs if r and r not in element_ids]:
            findings.error(path, line, f"the event {json.dumps(' '.join(data.split()))} names #{ref}, and the slide has no element with that id")
        if not event["trigger"].get("known", True):
            findings.warning(path, line, f"the trigger {json.dumps(event['trigger']['kind'])} is not one this format knows: a reader takes it for a click")
        for action in event["actions"]:
            if not action["known"]:
                findings.warning(path, line, f"the action {json.dumps(action['verb'])} is not one this format knows: a reader leaves it out")
    check_things(findings, path, parser)


# ---------------------------------------------------------------- a library
def presentations(root):
    """(name, path) of every presentation: presentations/<name>/presentation.json."""
    there = os.path.join(root, "presentations")
    names = sorted(os.listdir(there)) if os.path.isdir(there) else []
    return [(name, os.path.join(there, name, "presentation.json")) for name in names if os.path.isfile(os.path.join(there, name, "presentation.json"))]


def walk_outline(items, out):
    for item in items if isinstance(items, list) else []:
        if isinstance(item, dict) and isinstance(item.get("slide"), str):
            out.append(item["slide"])
        elif isinstance(item, dict):
            walk_outline(item.get("items"), out)
    return out


def check_fonts(findings, folder):
    """The library's fonts/ folder: font files only (.woff2, .woff, .ttf, .otf) that say their family, one file for each
    family, weight and style (fontfile.py reads them; see SPEC.md, 5)."""
    seen = {}
    for name in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
        path = os.path.join(folder, name)
        if name.startswith(".") or not os.path.isfile(path):
            continue
        if not name.lower().endswith(fontfile.FILES):
            findings.warning(path, 1, f"is not a font file ({', '.join(fontfile.FILES)}): fonts/ holds the library's fonts, and this file is not used")
            continue
        found = fontfile.read(path)
        if not found:
            findings.warning(path, 1, "is not a font file that can be read (its family is not found in it): it is not used")
            continue
        same = (fontfile.key(found["family"]), found["weight"], found["style"])
        if same in seen:
            findings.warning(path, 1, f"is {found['family']} {found['weight']} {found['style']}, as {seen[same]} is: one of the two is used")
        seen.setdefault(same, name)


def validate(root):
    """Every finding in the library at `root`."""
    root = os.path.abspath(root)
    findings = Findings(root)
    if not os.path.isdir(os.path.join(root, "slides")) or not os.path.isdir(os.path.join(root, "presentations")):
        findings.error(root, 1, "not a library: it has no slides/ and presentations/")
        return findings
    library = os.path.join(root, "library.json")
    # The library's format: its formatVersion's major version; without one, the validator's own (format/version.json).
    # Another major version is one error, and its slides are not checked.
    if os.path.isfile(library):
        settings = check_json(findings, library, "library")
        given = (settings or {}).get("formatVersion") if isinstance(settings, dict) else None
        major = given.split(".")[0] if isinstance(given, str) else ""
        if isinstance(given, str) and major not in KNOWN:
            if major.isdigit() and int(major) < int(min(KNOWN, key=int)):
                findings.error(library, 1, f"formatVersion {given} is an older format, which this validator does not check: ./slide migrate makes it "
                               f"{max(KNOWN, key=int)}.0, every thing on a slide in a wrapper (format/SPEC.md §3)")
            else:
                findings.error(library, 1, f"formatVersion {given} is not a format this validator knows ({', '.join(k + '.x' for k in KNOWN)}): a newer tool reads it")
            return findings
    layouts = set(RULES["builtin"]["layouts"])
    layout_dir = os.path.join(root, "layouts")
    for file in sorted(os.listdir(layout_dir)) if os.path.isdir(layout_dir) else []:
        if file.endswith(".json"):
            data = check_json(findings, os.path.join(layout_dir, file), "layout")
            layouts.add(file[:-5])
            if isinstance(data, dict) and data.get("name") not in (None, file[:-5]):
                findings.warning(os.path.join(layout_dir, file), 1, f"its name is {json.dumps(data.get('name'))}, its file {file}: the file's name is the one used")
    themes = set(RULES["builtin"]["themes"])
    theme_dir = os.path.join(root, "themes")
    found_themes = {}
    for name in sorted(os.listdir(theme_dir)) if os.path.isdir(theme_dir) else []:
        path = os.path.join(theme_dir, name, "theme.json")
        if os.path.isfile(path):
            themes.add(name)
            found_themes[name] = (path, check_json(findings, path, "theme"))
    for name, (path, data) in found_themes.items():
        if isinstance(data, dict) and data.get("extends") and data["extends"] not in themes:
            findings.error(path, 1, f"extends {json.dumps(data['extends'])}, which is neither a theme of the library nor a built-in one")
    check_fonts(findings, os.path.join(root, "fonts"))
    keys = check_bib(findings, os.path.join(root, "references.bib")) if os.path.isfile(os.path.join(root, "references.bib")) else set()
    for _name, path in presentations(root):
        own = os.path.join(os.path.dirname(path), "references.bib")
        if os.path.isfile(own):
            keys |= check_bib(findings, own)
    cites = []
    ids = {}
    slides_dir = os.path.join(root, "slides")

    # A slide's folder stands directly in slides/ or inside folders (topics, a person's own), at any depth (SPEC §1).
    def slides_in(topic_dir, top=False):
        for name in sorted(os.listdir(topic_dir)):
            folder = os.path.join(topic_dir, name)
            if top and (name.startswith(".") or not os.path.isdir(folder)):
                continue
            if name.endswith(".html") and os.path.isfile(folder):
                findings.error(folder, 1, "a slide in the one-file form of before 2026-12-01 (slides/<topic>/<name>.html), which is not read: a slide is a folder, slides/<topic>/<name>/slide.html")
            elif os.path.isfile(os.path.join(folder, "slide.html")):
                check_slide(findings, os.path.join(folder, "slide.html"), layouts, ids, cites)
                if os.path.isfile(os.path.join(folder, "comments.json")):
                    check_comments(findings, os.path.join(folder, "comments.json"), os.path.join(folder, "slide.html"))
            elif os.path.isdir(folder) and (top or not name.startswith(("_", "."))):
                slides_in(folder)  # a topic inside a topic, as the tool reads them (slides/<topic>/<topic>/<name>/slide.html)
    slides_in(slides_dir, top=True)
    for path, line, key in cites:
        if key not in keys:
            findings.warning(path, line, f"cites {key}, which no references.bib of the library holds (shown as [{key}])")
    for slide_id, places in ids.items():
        if len(places) > 1:
            for path, line in places:
                findings.error(path, line, f"the id {slide_id} is also the id of " + ", ".join(os.path.relpath(p, root) for p, _l in places if p != path) + " (an id is unique)")
    pres_ids = {}
    there = os.path.join(root, "presentations")
    for name in sorted(os.listdir(there)):
        if name.endswith((".json", ".brief.md")) and os.path.isfile(os.path.join(there, name)):
            findings.error(os.path.join(there, name), 1, "a presentation in the one-file form of before 2026-12-01 (presentations/<name>.json, <name>.brief.md), which is not read: "
                             "a presentation is a folder, presentations/<name>/presentation.json with its brief.md")
    for _name, path in presentations(root):
        try:
            with open(path, encoding="utf-8") as f:
                text = f.read()
            data = json.loads(text)
        except (OSError, ValueError, UnicodeDecodeError) as e:
            findings.error(path, getattr(e, "lineno", 1), f"is not JSON: {e}")
            continue
        if isinstance(data, dict) and isinstance(data.get("outline"), list):
            # "chapter" is the key a section had before 2026-12-01: not read.
            def earlier(items):
                for item in items:
                    if isinstance(item, dict) and "chapter" in item and "section" not in item:
                        findings.error(path, line_of(text, ("chapter",)), "\"chapter\" is the key a section had before 2026-12-01, which is not read: a section is {\"section\": title, \"items\": […]}")
                    if isinstance(item, dict) and isinstance(item.get("items"), list):
                        earlier(item["items"])
            earlier(data["outline"])
        check_json(findings, path, "presentation", data)
        if isinstance(data, dict):
            if isinstance(data.get("id"), str):
                pres_ids.setdefault(data["id"], []).append(path)
            own = re.match(r"^(\d+)x(\d+)$", data["size"]) if isinstance(data.get("size"), str) else None
            if own:
                w, h = int(own[1]), int(own[2])
                if not all(CUSTOM["least"] <= v <= CUSTOM["most"] for v in (w, h)) or max(w, h) > CUSTOM["ratio"] * min(w, h):
                    findings.error(path, line_of(text, ("size",)), f"its size {data['size']} is beyond a slide's bounds: each side {CUSTOM['least']} to "
                                   f"{CUSTOM['most']} px (1 to 56 inches), the longer at most {CUSTOM['ratio']} times the shorter")
            theme = data.get("theme") if isinstance(data.get("theme"), dict) else {}
            if theme.get("name") and theme["name"] not in themes:
                findings.error(path, line_of(text, ("theme",)), f"its theme {json.dumps(theme['name'])} is neither the library's nor a built-in one")
            for ref in walk_outline(data.get("outline"), []):
                if ref not in ids and ID.match(ref):
                    findings.warning(path, text.count("\n", 0, max(0, text.find(json.dumps(ref)))) + 1, f"names the slide {ref}, which the library does not have (shown as a missing slide)")
                elif not ID.match(ref):
                    findings.warning(path, text.count("\n", 0, max(0, text.find(json.dumps(ref)))) + 1, f"names a slide by {json.dumps(ref)}, not by its id")
    for pres_id, paths in pres_ids.items():
        if len(paths) > 1:
            for path in paths:
                findings.error(path, 1, f"the id {pres_id} is also the id of " + ", ".join(os.path.relpath(p, root) for p in paths if p != path) + " (an id is unique among presentations)")
    media = os.path.join(root, "media.json")
    if os.path.isfile(media):
        try:
            with open(media, encoding="utf-8") as f:
                listed = json.load(f)
            if not isinstance(listed, dict):
                findings.error(media, 1, "media.json should be an object, by content hash")
        except (OSError, ValueError) as e:
            findings.error(media, 1, f"is not JSON: {e}")
    return findings


def main(argv=None):
    args = list(sys.argv[1:] if argv is None else argv)
    quiet, as_json = "--quiet" in args, "--json" in args
    places = [a for a in args if not a.startswith("--")] or ["."]
    failed = False
    for place in places:
        found = validate(place)
        failed = failed or bool(found.errors)
        shown = found.errors if quiet else found.items
        if as_json:
            print(json.dumps({"library": os.path.abspath(place), "format": VERSION, "findings": shown}, indent=1))
            continue
        for f in shown:
            print(f"{f['file']}:{f['line']}: {f['level']}: {f['text']}")
        warnings = len(found.items) - len(found.errors)
        print(f"{os.path.abspath(place)}: format {VERSION}: {len(found.errors)} error(s), {warnings} warning(s)", file=sys.stderr)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
