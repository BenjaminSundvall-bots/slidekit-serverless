#!/usr/bin/env python3
"""The datasets of `./slide bench`: four libraries made of plain files.

A dataset is written from a seed and its own word lists, and uses none of the tool's code, so
the same bytes come out for every version of the tool (the result keeps a hash of them). Slides
are folders (`slides/<topic>/<id>/slide.html`, a picture slide with its own PNG), a talk is
`presentations/<name>/presentation.json`; no date or time is written anywhere. See docs/BENCH.md.

Since data 2 one description is written in the form the tool under test reads (form_of): format 1's
bare elements for a tool before format 2.0, and for one at 2.x each thing in its wrapper
(`<div class="el el-text">`, as ./slide migrate wraps a format 1 slide: one per element) with a
library.json saying `"formatVersion": "2.0"`. The words, pictures and ids are the same in both.

usage: bench_data.py NAME INTO [FORM]   writes dataset NAME as a library in the folder INTO, in FORM
                                        (1 or 2.0; 2.0 without it), prints a summary
       bench_data.py --list             prints the names
"""
import hashlib
import html
import json
import os
import random
import struct
import sys
import zlib

VERSION = 2  # 1: format 1 for every tool; 2: the form each tool reads (FORMS), format 1's files the same bytes as data 1's
SEED = 1
NAMES = ("one", "talk", "long", "library")
FORMS = ("1", "2.0")

# Ids are an adjective and a noun, as the tool's own are: short, plain, harmless words, none in both lists.
ADJECTIVES = """quiet bright calm brave clever gentle golden green happy humble jolly kind lively lucky mellow merry
modest neat noble plain polite proud quick rapid round ruby silver simple smooth snowy steady sunny swift tidy warm wise
witty young amber azure cosy crisp eager fresh grand keen light loyal misty narrow""".split()
NOUNS = """otter badger beaver falcon ferret finch heron koala lemur llama panda puffin rabbit robin salmon swan tiger
turtle zebra acorn aspen birch cedar clover daisy fern maple willow anchor basket beacon bridge candle canoe castle comet
garden harbor island kettle ladder lantern meadow mirror orchard pebble pillar planet rocket river saddle summit teapot
tower valley violin wagon lagoon button compass""".split()

# The lectures are about rivers and the land they cross.
THINGS = """river valley sediment current delta erosion rainfall floodplain channel tributary basin riverbank spring
glacier lake wetland estuary mountain soil bedrock stream shoreline sandbar waterfall meander gravel""".split()
QUALITIES = "slow steady seasonal gradual shallow deep narrow wide fertile rocky muddy clear heavy gentle rapid".split()
VERBS = "shapes carries deposits reshapes feeds cuts widens slows fills drains wears supports".split()
SPANS = "years decades centuries seasons floods winters summers".split()
PLACES = "the upper valley|the coastal plain|a mountain stream|the old delta|the northern basin|a small lake".split("|")
QUOTES = ["A river cuts through rock, not because of its power, but because of its persistence.",
          "You cannot step into the same river twice.", "Water is the driving force of all nature.",
          "In every walk with nature one receives far more than he seeks.", "The river knows the way to the sea."]
AUTHORS = "an old saying|a proverb|a field guide|a teacher of geography|a traveller's notebook".split("|")

MIX = ["title", "closing"] + ["text"] * 14 + ["picture"] * 5 + ["maths"] * 3 + ["code"] * 3 + ["table", "twocol", "quote"]


class Out:
    """Writes files below one folder, counts their bytes and hashes their contents."""

    def __init__(self, root):
        self.root, self.bytes, self.seen = root, 0, {}

    def write(self, path, data, pixels=None):
        """pixels: a picture's own hash, of what it shows (its packed bytes differ from one zlib to another)."""
        if isinstance(data, str):
            data = data.encode("utf-8")
        full = os.path.join(self.root, *path.split("/"))
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "wb") as f:
            f.write(data)
        self.bytes += len(data)
        self.seen[path] = pixels or hashlib.sha256(data).digest()

    def hash(self):
        h = hashlib.sha256()
        for path in sorted(self.seen):
            h.update(path.encode("utf-8") + b"\0" + self.seen[path])
        return h.hexdigest()


def png(rng):
    """A 1280x720 picture of coloured blocks with gradients and a little noise, about 150 kB: (the file, its pixels' hash)."""
    width, height, size = 1280, 720, 160
    mask = int.from_bytes(b"\x03" * (width * 3), "big")
    rows, row, noisy = [], b"", set(rng.sample(range(height), 24))  # the noise sets the size
    for y in range(height):
        if y % 90 == 0:
            row = b"".join(bytes((min(255, c + dx * (1 + k % 3) // 4) for dx in range(size) for c in col))
                           for k, col in enumerate([[rng.randrange(40, 230) for _ in range(3)] for _ in range(width // size)]))
        base = row
        if y in noisy:
            base = (int.from_bytes(base, "big") ^ (int.from_bytes(rng.randbytes(width * 3), "big") & mask)).to_bytes(width * 3, "big")
        rows.append(b"\x00" + base)
    chunk = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))  # noqa: E731
    pixels = b"".join(rows)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(pixels, 6)) + chunk(b"IEND", b"")), hashlib.sha256(pixels).digest()


class Words:
    """Plausible lecture text from the word lists, and ids and titles never used twice in a library."""

    def __init__(self, rng):
        self.rng = rng
        pairs = [f"{a}-{n}" for a in ADJECTIVES for n in NOUNS]
        rng.shuffle(pairs)
        self.ids, self.titles = iter(pairs), set()

    def id(self):
        return next(self.ids)

    def thing(self):
        return self.rng.choice(THINGS)

    def quality(self):
        return self.rng.choice(QUALITIES)

    def sentence(self):
        r, a, b = self.rng, self.thing(), self.thing()
        return r.choice([
            f"The {self.quality()} {a} {r.choice(VERBS)} the {b} over many {r.choice(SPANS)}.",
            f"In {r.choice(PLACES)}, {a} and {b} change together.",
            f"A {self.quality()} {a} {r.choice(VERBS)} the {self.quality()} {b}.",
            f"Measurements of {a} show how {b} responds to {self.quality()} {self.thing()}.",
            f"Without {a}, the {b} would not stay {self.quality()}.",
            f"Every {r.choice(SPANS)[:-1]} the {a} {r.choice(VERBS)} {r.choice(PLACES)}."])

    def phrase(self):
        r = self.rng
        return r.choice([f"{self.quality()} {self.thing()}", f"{self.thing()} and {self.thing()}",
                         f"how {self.thing()} {r.choice(VERBS)} {self.thing()}", f"{self.thing()} in {r.choice(PLACES)}",
                         f"{self.thing()}: {self.quality()}, then {self.quality()}"]).capitalize()

    def title(self):
        r = self.rng
        for _ in range(50):
            a, b = self.thing().capitalize(), self.thing()
            made = r.choice([f"How {a} {r.choice(VERBS)} the {b}", f"{self.quality().capitalize()} {a} and {b}", f"Measuring the {b}",
                             f"Why {a} matters for the {b}", f"The {self.quality()} {a}", f"{a} and the {self.quality()} {b}"])
            if made not in self.titles:
                break
        else:
            made = f"{made}, part {len(self.titles)}"
        self.titles.add(made)
        return made

    def paragraph(self, n):
        return " ".join(self.sentence() for _ in range(n))


def notes(w, kind, lecture):
    """The two kinds of notes: speaker notes for the presenter, slide notes for the reader."""
    out = ""
    if w.rng.random() < 0.85:
        out += f'  <aside class="notes">{html.escape(w.paragraph(w.rng.randint(1, 3)))}</aside>\n'
    if lecture:
        paras = "".join(f"    <p>{html.escape(w.paragraph(w.rng.randint(2, 4)))}</p>\n" for _ in range(w.rng.randint(2, 3)))
        out += f'  <aside class="lecture-notes">\n{paras}  </aside>\n'
    return out


def code(w):
    r, a, b = w.rng, w.thing(), w.thing()
    n, m = r.randint(2, 9), r.randint(10, 90)
    kind = r.randrange(3)
    if kind == 0:
        lang, text = "python", f'''def {a}_level(readings, window={n}):
    """Average the last few {a} readings."""
    recent = readings[-window:]
    if not recent:
        return 0.0
    return sum(recent) / len(recent)


readings = [{m}, {m + n}, {m - n}, {m + 2 * n}, {m + 1}]
for step in range(len(readings)):
    print(step, {a}_level(readings[: step + 1]))

limit = max(readings) * {n}
print("flood limit for the {b}:", limit)
'''
    elif kind == 1:
        lang, text = "javascript", f'''const {a}Readings = [{m}, {m + n}, {m - n}, {m + 2 * n}];

function average(values) {{
  if (values.length === 0) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}}

const level = average({a}Readings);
console.log(`mean {a} level: ${{level.toFixed(1)}}`);

for (const [i, v] of {a}Readings.entries()) {{
  const note = v > level ? "above" : "below";
  console.log(`reading ${{i}} is ${{note}} the mean`);
}}
'''
    else:
        lang, text = "bash", f'''#!/bin/sh
# Keep the last {n} days of {a} logs for the {b}.
LOGS="$HOME/{a}-logs"
mkdir -p "$LOGS"

for file in "$LOGS"/*.csv; do
    [ -e "$file" ] || continue
    lines=$(wc -l < "$file")
    echo "$file: $lines readings"
done

find "$LOGS" -name '*.csv' -mtime +{n} -print -delete
echo "done"
'''
    return "code", f'<pre><code class="language-{lang}" data-trim>\n{html.escape(text)}</code></pre>'


def maths(w):
    r, n, m = w.rng, w.rng.randint(2, 9), w.rng.randint(2, 9)
    return r.choice([
        [("text", f"<p>The flow through a channel is \\( Q = A v \\), with area \\( A = {n} w \\) and speed \\( v \\).</p>"),
         ("text", f"<p>\\[ v =\\frac{{1}}{{{n}}} R^{{2/3}} S^{{1/2}} \\]</p>")],
        [("text", f"<p>The speed grows with the slope: \\( v \\propto S^{{1/{m}}} \\).</p>"),
         ("text", f"<p>\\[ \\Delta h = \\int_0^{{{n}}} \\frac{{q}}{{{m}}} \\, dx \\]</p>")],
        [("text", f"<p>A grain of radius \\( r \\) settles at \\( v_s = {n} r^2 \\) when the water is calm.</p>"),
         ("text", f"<p>\\[ \\sum_{{i=1}}^{{{m}}} c_i = {n}\\,c_0 \\]</p>")]])


def table(w):
    head = "".join(f"<th>{html.escape(w.thing().capitalize())}</th>" for _ in range(4))
    body = "".join("    <tr>" + f"<td>{html.escape(w.quality().capitalize())}</td>" + "".join(f"<td>{w.rng.randint(1, 99)}.{w.rng.randint(0, 9)}</td>" for _ in range(3)) + "</tr>\n" for _ in range(4))
    return "table", f'<table class="deck-table">\n    <thead><tr>{head}</tr></thead>\n    <tbody>\n{body}    </tbody>\n  </table>'


def slide(w, kind, lecture, pool, files):
    """One slide's description, the same for every form: (its section's class attribute, its things as (type, HTML)
    in the file's order, its notes' HTML). A picture slide also puts its PNG into `files` (name → bytes)."""
    r, e = w.rng, html.escape
    cls, things, title = "", [], w.title()
    if kind == "title":
        cls, things = ' class="title"', [("text", f"<h1>{e(title)}</h1>"), ("text", f"<p>{e(w.sentence())}</p>")]
    elif kind == "closing":
        cls, things = ' class="statement"', [("text", f"<p>{e('Thank you: ' + w.phrase().lower())}</p>")]
    elif kind == "text":
        bullets = "".join(f"    <li>{e(w.phrase())}</li>\n" for _ in range(r.randint(2, 6)))
        things = [("text", f"<h2>{e(title)}</h2>")] + r.choice([[("text", f"<ul>\n{bullets}  </ul>")], [("text", f"<p>{e(w.paragraph(r.randint(1, 3)))}</p>")],
                                                               [("text", f"<p>{e(w.sentence())}</p>"), ("text", f"<ul>\n{bullets}  </ul>")]])
    elif kind == "picture":
        files["picture.png"] = pool[r.randrange(len(pool))]
        cls = ' class="two-col"'
        things = [("picture", f'<img src="picture.png" alt="{e("A " + w.quality() + " " + w.thing())}">'), ("text", f"<h2>{e(title)}</h2>")]
        things.insert(r.choice((1, 2)), ("text", f"<p>{e(w.sentence())}</p>"))  # (the words' column on either side)
    elif kind == "maths":
        things = [("text", f"<h2>{e(title)}</h2>")] + maths(w)
    elif kind == "code":
        things = [("text", f"<h2>{e(title)}</h2>"), code(w)]
    elif kind == "table":
        things = [("text", f"<h2>{e(title)}</h2>"), table(w)]
    elif kind == "twocol":
        cls = ' class="two-col"'
        items = "".join(f"    <li>{e(w.phrase())}</li>\n" for _ in range(3))
        things = [("text", f"<h2>{e(title)}</h2>"), ("text", f"<ul>\n{items}  </ul>"), ("text", f"<p>{e(w.paragraph(2))}</p>")]
    else:
        cls, title = ' class="statement"', ""
        things = [("text", f"<blockquote>{e(r.choice(QUOTES))}</blockquote>"), ("text", f"<p>attributed to {e(r.choice(AUTHORS))}</p>")]
    return cls, things, notes(w, kind, lecture)


def section(sid, described, form):
    """A slide's file in a form: format 1's bare elements, or from 2.0 each thing in its wrapper (one per element, as
    ./slide migrate wraps a format 1 slide). The notes stay as they are in both."""
    cls, things, notes_html = described
    if form == "1":
        body = "".join(f"  {inner}\n" for _, inner in things)
    else:
        body = "".join(f'  <div class="el el-{kind}">{inner}</div>\n' for kind, inner in things)
    return f'<section id="{sid}"{cls}>\n{body}{notes_html}</section>\n'


def form_of(tool):
    """The form of the data for the tool in the folder `tool`: "2.0" when its format/version.json says format 2 or
    later, else "1" (a tool before 0.5, whose file says 1.0-draft)."""
    try:
        with open(os.path.join(tool, "format", "version.json"), encoding="utf-8") as f:
            said = str(json.load(f).get("format", ""))
    except (OSError, ValueError, AttributeError):
        return "1"
    major = said.split(".")[0]
    return "2.0" if major.isdigit() and int(major) >= 2 else "1"


class Outs:
    """One Out per form, written together: a file the same in every form, or one made for each (a function of the form)."""

    def __init__(self, roots):
        self.by_form = {form: Out(root) for form, root in roots.items()}

    def write(self, path, data, pixels=None):
        for form, out in self.by_form.items():
            out.write(path, data(form) if callable(data) else data, pixels)


def talk(out, w, topic, pool, blocks, sectioned):
    """Writes `blocks` mixes of 30 slides into slides/<topic>/ and returns the talk's outline."""
    outline = []
    for _ in range(blocks):
        kinds = MIX[2:]
        w.rng.shuffle(kinds)
        order = ["title"] + kinds + ["closing"]
        lecture = set(w.rng.sample(range(1, 29), 8))
        ids = []
        for i, kind in enumerate(order):
            sid, files = w.id(), {}
            described = slide(w, kind, i in lecture, pool, files)
            out.write(f"slides/{topic}/{sid}/slide.html", lambda form, sid=sid, described=described: section(sid, described, form))
            for name, (data, pixels) in sorted(files.items()):
                out.write(f"slides/{topic}/{sid}/{name}", data, pixels)
            ids.append({"slide": sid})
        if sectioned:
            names = [w.title() for _ in range(4)]
            outline += [ids[0]] + [{"section": names[k], "items": ids[1 + 7 * k:8 + 7 * k]} for k in range(4)] + [ids[-1]]
        else:
            outline.append({"section": w.title(), "items": ids})
    return outline


def dumps(manifest):
    """A presentation file as the tool writes it: two spaces, one slide per line in the outline."""
    def items(listed, depth):
        lines, pad = [], "  " * depth
        for i, item in enumerate(listed):
            comma = "," if i < len(listed) - 1 else ""
            if "section" in item:
                lines += [f'{pad}{{"section": {json.dumps(item["section"])}, "items": ['] + items(item["items"], depth + 1) + [f"{pad}]}}{comma}"]
            else:
                lines.append(pad + json.dumps(item) + comma)
        return lines

    head = [f'  "{k}": {json.dumps(manifest[k], indent=2).replace(chr(10), chr(10) + "  ")},' for k in ("id", "title", "meta", "theme")]
    return "{\n" + "\n".join(head + ['  "outline": ['] + items(manifest["outline"], 2) + ["  ]"]) + "\n}\n"


def present(out, w, name, title, outline):
    manifest = {"id": w.id(), "title": title, "meta": {"short_title": name, "event": "benchmark"}, "theme": {"name": "generic"}, "outline": outline}
    out.write(f"presentations/{name}/presentation.json", dumps(manifest))


def make(name, roots):
    """Writes dataset `name` in each form asked for, `roots` {form: an empty or missing folder}, from one description;
    says what it holds, and per form its bytes and the hash of its files."""
    if name not in NAMES:
        raise SystemExit(f"no dataset {name!r}: {', '.join(NAMES)}")
    if not roots or set(roots) - set(FORMS):
        raise SystemExit(f"no form {', '.join(sorted(set(roots) - set(FORMS)))!r}: {', '.join(FORMS)}")
    rng = random.Random(f"{SEED}-{name}")
    out, w = Outs(roots), Words(rng)
    pool = [png(rng) for _ in range(12)] if name != "one" else []
    if name == "one":
        sid = w.id()
        described = slide(w, "title", False, pool, {})
        out.write(f"slides/one/{sid}/slide.html", lambda form: section(sid, described, form))
        present(out, w, "one", "One slide", [{"slide": sid}])
        talks, slides, opens = 1, 1, "one"
    elif name == "library":
        for t in range(50):
            present(out, w, f"talk-{t:02d}", f"Talk {t}: {w.title()}", talk(out, w, f"talk-{t:02d}", pool, 1, True))
        talks, slides, opens = 50, 1500, "talk-00"
    else:
        long = name == "long"
        present(out, w, name, "A whole course" if long else "A talk about rivers", talk(out, w, name, pool, 10 if long else 1, not long))
        talks, slides, opens = 1, 300 if long else 30, name
    for form, one in out.by_form.items():  # (a 2.x tool takes a library.json without formatVersion for an older one)
        if form != "1":
            one.write("library.json", json.dumps({"formatVersion": form}, indent=2) + "\n")
    return {"name": name, "slides": slides, "talks": talks, "open": opens,
            "forms": {form: {"bytes": one.bytes, "hash": one.hash()} for form, one in out.by_form.items()}}


def main():
    if sys.argv[1:] == ["--list"]:
        print("\n".join(NAMES))
    elif len(sys.argv) in (3, 4):
        form = sys.argv[3] if len(sys.argv) == 4 else FORMS[-1]
        print(json.dumps(make(sys.argv[1], {form: sys.argv[2]})))
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main()
