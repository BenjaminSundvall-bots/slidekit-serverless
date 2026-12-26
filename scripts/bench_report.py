#!/usr/bin/env python3
"""The benchmark's words, table, JSON and comparison (`./slide bench`; the design is docs/BENCH.md).

What `bench.py` measures arrives here as one result (a dict, saved as JSON). This file gives each
number a word from fixed thresholds, keeps the result on disk, sets two results side by side, and
writes the report as plain text for a terminal or as Markdown for the release notes. Nothing here
measures or starts a browser.

usage: bench_report.py RESULT.json [--before OTHER.json] [--md]
  prints the saved result again, without measuring
"""
import argparse
import json
import math
import os
import statistics
import sys
import tempfile
import textwrap

THRESHOLDS = 1
# name: (what it is called, unit, [(highest value, word), ...], the word beyond them)
SCALES = {
    "action": ("An action", "ms", [(50, "instant"), (100, "smooth"), (300, "noticeable"), (1000, "slow")], "a wait"),
    "open": ("Opening, saving, exporting", "ms", [(200, "instant"), (500, "smooth"), (1000, "noticeable"), (3000, "slow")], "a wait"),
    "heap": ("Memory of a page", "MB", [(20, "light"), (100, "ordinary")], "heavy"),
    "process": ("The server's memory", "MB", [(50, "light"), (200, "ordinary")], "heavy"),
    "visit": ("A first visit's code", "kB", [(500, "light"), (2000, "ordinary")], "heavy"),
    "export": ("An exported file", "MB", [(10, "fits any e-mail"), (25, "fits most e-mail")], "needs a link"),
    "disk": ("On disk", "MB", [(20, "small"), (100, "ordinary")], "large"),
}
QUESTIONS = [
    ("opening", "Opening", "from asking for a page until it can be used"),
    ("working", "Working", "from a key or a click until the answer is drawn"),
    ("memory", "Memory", "what a page holds after a garbage collection"),
    ("size", "Size", "what is downloaded, exported and installed"),
]
BETTER = {"ms": ("faster", "slower"), "MB": ("lighter", "heavier"), "kB": ("lighter", "heavier"), "count": ("fewer", "more")}
WIDTH = 108


def word(scale, value):
    """The word for a value on a scale; nothing for no scale or no value."""
    if scale not in SCALES or value is None:
        return ""
    _, _, steps, beyond = SCALES[scale]
    return next((w for limit, w in steps if value <= limit), beyond)


def finish(row):
    """Fill in the median, range, slowest tenth, word and unsteady mark of a row."""
    s = row.get("samples") or []
    if row.get("error") or not s:
        row.update(median=None, low=None, high=None, p90=None, word="", unsteady=False)
        return row
    row["median"], row["low"], row["high"] = statistics.median(s), min(s), max(s)
    every = sorted(row.get("all") or [])
    row["p90"] = every[math.ceil(0.9 * len(every)) - 1] if every else None
    row["word"] = word(row.get("scale"), row["median"])
    row["unsteady"] = row["unit"] == "ms" and len(s) >= 3 and row["high"] - row["low"] > row["median"] / 2
    return row


def save(result, path):
    """Write a result as JSON, all at once, making the folders."""
    folder = os.path.dirname(os.path.abspath(path))
    os.makedirs(folder, exist_ok=True)
    fd, temp = tempfile.mkstemp(dir=folder, suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(result, f, indent=1, ensure_ascii=False)
        f.write("\n")
    os.replace(temp, path)


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def _key(row):
    return (row["id"], row.get("data"), row.get("browser"))


def _measured(row):
    if row is not None and "median" not in row:
        finish(row)
    return row is not None and row["median"] is not None


def _change(b, a):
    """Named only when the ranges do not meet and the medians differ by more than a tenth."""
    if not _measured(b):
        return "not measured before", None
    if not _measured(a):
        return "not measured now", None
    ratio = a["median"] / b["median"] if b["median"] else None
    overlap = a["low"] <= b["high"] and b["low"] <= a["high"]
    if ratio is None or overlap or abs(ratio - 1) <= 0.1:
        return "same", ratio
    better, worse = BETTER[a["unit"]]
    factor = max(ratio, 1 / ratio)
    size = f"{factor:.1f}×" if factor >= 1.5 else f"{(factor - 1) * 100:.0f} %"
    return f"{size} {better if ratio < 1 else worse}", ratio


# A first visit (bench.py): size.code.<page> (the word's), size.pictures.<page>, size.requests.<page>, and size.visit.<page>, the
# total, the only one a result from before the split (2026-12-05) has. The total is shown only beside such a result, or
# in one; the split rows beside it say they are not in it instead of "not measured before".
APART = ("size.code.", "size.pictures.")
TOTAL = "size.visit."
NOT_APART = "not apart before"


def _apart(result):
    """Whether a result has a first visit's code and pictures apart."""
    return any(r["id"].startswith(APART) for r in result["rows"])


def _page(row):
    """(page, dataset, browser) of a first-visit row; None for any other row."""
    if not row["id"].startswith(APART + (TOTAL,)):
        return None
    return row["id"].rsplit(".", 1)[1], row.get("data"), row.get("browser")


def compare(before, after):
    """Every row of `after` beside its match in `before`; then the rows only `before` has (row is None there)."""
    old = {_key(r): r for r in before["rows"]}
    together = {_page(r) for r in before["rows"] if r["id"].startswith(TOTAL)} - {_page(r) for r in before["rows"] if r["id"].startswith(APART)}
    out = []
    for r in after["rows"]:
        b = old.pop(_key(r), None)
        change, ratio = _change(b, r) if b is not None else ("not measured before", None)
        c = {"row": r, "before": b, "change": change, "ratio": ratio}
        if b is None and r["id"].startswith(APART) and _page(r) in together:
            c.update(change=NOT_APART, before_text="in the total")
        out.append(c)
    out += [{"row": None, "before": b, "change": "not measured now", "ratio": None} for b in old.values()]
    return out


def summary(before, after):
    """compare() without the samples: one small line per row, kept in the result that was compared."""
    return [{"id": r["id"], "data": r.get("data"), "browser": r.get("browser"), "what": r["what"], "unit": r["unit"],
             "before": (c["before"] or {}).get("median"), "after": r.get("median"), "change": c["change"]}
            for c in compare(before, after) for r in [c["row"]] if r]


# What a release page shows of a comparison (id, dataset), in Chromium: one line per thing a person asks about; a line with
# two is the first that both results have (the editor's code, or the total beside a result from before the split).
HEADLINES = [("open.editor", "talk"), ("open.read", "talk"), ("open.editor", "long"), ("work.present", "talk"), ("work.search", "library"),
             ("mem.editor.heap", "talk"), (("size.code.editor", "talk"), ("size.visit.editor", "talk")), ("size.export", "talk"), ("size.tool", None)]


def short(result):
    """The headline rows of a result that was compared, as a small Markdown table; "" when it was not."""
    lines = {(c["id"], c["data"]): c for c in result.get("compared", []) if c["browser"] in (None, "chromium")}
    both = lambda k: k in lines and lines[k]["before"] is not None and lines[k]["after"] is not None  # noqa: E731
    rows = [lines[k] for h in HEADLINES for k in [next((k for k in (h if isinstance(h[0], tuple) else (h,)) if both(k)), None)] if k]
    if not rows:
        return ""
    old, sizes = result["compared_with"], result.get("datasets", {})
    old = old.get("ref") or old.get("version") or "before"
    where = lambda c: f" ({sizes[c['data']]['slides']:,} slides)" if c["data"] in sizes else ""  # noqa: E731
    out = [f"| | {old} | {result['tool']['version']} | |", "|---|---:|---:|---|"]
    out += [f"| {c['what']}{where(c)} | {_text(c['before'], c['unit'])} | {_text(c['after'], c['unit'])} | {c['change']} |" for c in rows]
    return "\n".join(out)


def warnings(before, after):
    """Plain sentences for what makes two results hard to compare."""
    bm, am = before.get("machine", {}), after.get("machine", {})
    out = []
    if bm.get("processor") != am.get("processor"):
        out.append(f"The earlier result is from another processor ({bm.get('processor')}): compare with care.")
    if bm.get("cores") != am.get("cores"):
        out.append(f"The earlier result is from a computer with {bm.get('cores')} cores, this one has {am.get('cores')}: compare with care.")
    for name, v in after.get("browsers", {}).items():
        old = before.get("browsers", {}).get(name)
        if old and old != v:
            out.append(f"The earlier result used {name} {old}, this one {v}: compare with care.")
    out += _data_warnings(before, after)
    if before.get("bench") != after.get("bench"):
        out.append(f"The earlier result is from bench {before.get('bench')}, this one from bench {after.get('bench')}: what is measured may differ.")
    if _apart(after) and not _apart(before) and any(r["id"].startswith(TOTAL) for r in before["rows"]):
        out.append("The earlier result has a first visit's code and pictures together (it is from before 2026-12-05): "
                   "only the totals are set side by side, and its word was on the total.")
    if before.get("thresholds") != after.get("thresholds"):
        out.append("The earlier result used other thresholds, so its words are not comparable.")
    return out


def _form(dataset):
    """The slide format a dataset was written in for its tool; data 1 kept none: format 1 for every tool."""
    return dataset.get("form", "1")


def _data_warnings(before, after):
    """What the two results' data says. Data 2 writes one description in the form each tool reads (bench_data.py):
    format 1 the same files as data 1, format 2.0 the same slides with each thing in its wrapper."""
    bd, ad = before.get("datasets", {}), after.get("datasets", {})
    common = [n for n in ad if n in bd]
    other_files = [n for n in common if bd[n].get("hash") != ad[n].get("hash")]
    forms = {(_form(bd[n]), _form(ad[n])) for n in common}
    other_form = sorted((b, a) for b, a in forms if b != a)
    if not other_files:  # (the same files: data 1 and data 2 in format 1 are)
        return []
    if before.get("data") == after.get("data") and other_form:  # (the in-turn comparison of a format 1 and a format 2 tool)
        b, a = other_form[0]
        return [f"Each version was given the same slides in the form it reads, the earlier in format {b}, this one in format {a}: "
                "their files differ by the wrappers, and the change includes what those cost."]
    if before.get("data") == 1 and other_form:
        b, a = other_form[0]
        return [f"The earlier result used data 1, whose slides are in format 1 for every version, and this one data {after.get('data')}, "
                f"the same slides in format {a}: compare with care (a version at format 2 measured on data 1 was given slides it no "
                "longer draws as they were made)."]
    if before.get("data") != after.get("data"):
        return [f"The earlier result used data {before.get('data')}, this one data {after.get('data')}: the talks measured are not the same."]
    return [f"The data \"{name}\" is not the same files as in the earlier result: compare with care." for name in other_files]


def _number(v, unit):
    """A value as (digits, unit)."""
    if unit == "ms":
        v = round(v, 1 if v < 9.95 else 0)
        return (f"{v / 1000:.2f}", "s") if v >= 1000 else (f"{v:.1f}" if v < 10 else f"{v:.0f}", "ms")
    if unit == "MB":
        return f"{v:.1f}", "MB"
    return f"{v:,.0f}", "" if unit == "count" else unit


def _text(v, unit):
    n, u = _number(v, unit)
    return f"{n} {u}".strip()


def _median(row):
    return "not measured" if not _measured(row) else _text(row["median"], row["unit"])


def _range(row):
    if not _measured(row):
        e = row.get("error") or "no samples"
        return e if len(e) <= 40 else e[:39] + "…"
    u = row["unit"]
    text = "–"
    (a, ua), (b, ub) = _number(row["low"], u), _number(row["high"], u)
    if (a, ua) != (b, ub):
        text = f"{a}–{b} {ua}".strip() if ua == ub else f"{a} {ua}–{b} {ub}"
    if row.get("p90") is not None:
        text = (text + ", " if text != "–" else "") + f"slowest tenth {_text(row['p90'], u)}"
    return text


def _words(row):
    return "" if not _measured(row) else row["word"] + (" (unsteady)" if row["unsteady"] else "")


def _blocks(result, before):
    """The report as (headers, right-aligned columns, [(question, rows of cells)])."""
    pairs = [(c["row"], c) for c in compare(before, result)] if before else [(r, None) for r in result["rows"]]
    totals = not _apart(result) or (before is not None and not _apart(before))  # (a first visit's total: see APART)
    pairs = [(r, c) for r, c in pairs if totals or not ((c["row"] or c["before"]) if c else r)["id"].startswith(TOTAL)]
    shown = [(c["row"] or c["before"]) if c else r for r, c in pairs]
    many = len({r["browser"] for r in shown if r.get("browser")}) > 1  # (a row no browser takes part in has none)
    head = ["What"] + (["Browser"] if many else []) + ["Data"]
    head += ["Before", "After", "Change", "In words"] if before else ["Median", "Range", "In words"]
    right = {head.index(h) for h in ("Median", "Before", "After") if h in head}
    blocks = []
    for q, _, _ in QUESTIONS:
        rows = []
        for (row, c), who in zip(pairs, shown):
            if who["question"] != q:
                continue
            first = [who["what"]] + ([who.get("browser") or "–"] if many else []) + [who.get("data") or "–"]
            if before:
                rows.append(first + [_median(c["before"]) if c["before"] else c.get("before_text", "not measured"), _median(row) if row else "not measured",
                                     c["change"], _words(row) if row else ""])
            else:
                rows.append(first + [_median(row), _range(row), _words(row)])
        blocks.append((q, rows))
    return head, right, blocks


def _head(result):
    t, m = result["tool"], result["machine"]
    version = f"slide-deck {t['version']}, commit {t['commit']}" + (", with changes not committed" if t.get("dirty") else "")
    version += f" ({t['ref']})" if t.get("ref") else ""
    browsers = ", ".join(f"{k} {v}" for k, v in result["browsers"].items())
    return [f"{version}. Bench {result['bench']}, data {result['data']}, {result['when'].replace('T', ' ')}.",
            f"Browser: {browsers}. System: {m['system']}, {m['processor']}, {m['cores']} cores, {m['memory_gb']} GB memory."]


def _method(result):
    s, names = result["settings"], list(result["datasets"])
    sets = []
    for i, n in enumerate(names):
        d = result["datasets"][n]
        text = f"{d['slides']:,} slide{'s' if d['slides'] != 1 else ''}" if i == 0 else f"{d['slides']:,}"
        sets.append(f"{n} ({text}" + (f" in {d['talks']} talks" if d.get("talks", 1) > 1 else "") + ")")
    turn = " The two versions were measured in turn, step by step, each on its own server." if s.get("in_turn") else ""
    form = {_form(d) for d in result["datasets"].values()}
    form = f" in format {form.pop()}" if len(form) == 1 and result.get("data", 1) >= 2 else ""
    return (f"Method: a fresh server per dataset, a new browser context each round, one warm-up thrown away, the median of "
            f"{s['rounds']} rounds with the lowest and highest; actions {s['repeats']} times a round, window {s['viewport'][0]}×{s['viewport'][1]}.{turn} "
            f"Data {result['data']}{form}, generated: {', '.join(sets)}. Nothing leaves the machine; slide pictures are not drawn, and the "
            f"library page lists slides by their words. An action ends at the second frame after its change, so the quickest "
            f"ones show the browser's frames, not the tool. docs/BENCH.md has the whole method.")


def _scale_words(name):
    label, unit, steps, beyond = SCALES[name]
    limit = lambda v: f"{v // 1000} s" if unit == "ms" and v >= 1000 else f"{v:,} {unit}"  # noqa: E731
    return f"{label.lower()}: " + ", ".join(f"{w} ≤ {limit(lim)}" for lim, w in steps) + f", then {beyond}"


def _grid(head, right, rows):
    widths = [max(len(r[i]) for r in [head] + rows) for i in range(len(head))]
    fit = lambda r: "  ".join(c.rjust(w) if i in right else c.ljust(w) for i, (c, w) in enumerate(zip(r, widths))).rstrip()
    return [fit(head), "  ".join("-" * w for w in widths)] + [fit(r) for r in rows]


def table(result, before=None):
    """The report as plain text for a terminal."""
    head, right, blocks = _blocks(result, before)
    out = _head(result) + [""] + (warnings(before, result) + [""] if before and warnings(before, result) else [])
    for q, title, why in QUESTIONS:
        rows = dict(blocks)[q]
        if rows:
            out += [f"{title}: {why}", ""] + _grid(head, right, rows) + [""]
    out += textwrap.wrap(_method(result), WIDTH)
    out.append(f"The run took {result['seconds']:.0f} seconds.")
    used = {r.get("scale") for r in result["rows"]}
    out += textwrap.wrap("The words: " + "; ".join(_scale_words(n) for n in SCALES if n in used) + ".", WIDTH)
    return "\n".join(out) + "\n"


def markdown(result, before=None):
    """The same report as a Markdown document."""
    head, right, blocks = _blocks(result, before)
    out = [f"# How fast and how light: slide-deck {result['tool']['version']}", "", "  \n".join(_head(result)), ""]
    if before:
        out += [f"> {w}" for w in warnings(before, result)] + [""]
    for q, title, why in QUESTIONS:
        rows = dict(blocks)[q]
        if rows:
            out += [f"## {title}", "", f"{why[0].upper()}{why[1:]}.", "", "| " + " | ".join(head) + " |",
                    "|" + "|".join("---:" if i in right else "---" for i in range(len(head))) + "|"]
            out += ["| " + " | ".join(r) + " |" for r in rows] + [""]
    out += ["## Method", "", _method(result).removeprefix("Method: a").replace("", "A", 1), "", f"The run took {result['seconds']:.0f} seconds.", "",
            "## What the words mean", "", "| Measure | Unit | Words |", "|---|---|---|"]
    for n, (label, unit, steps, beyond) in SCALES.items():
        out.append(f"| {label} | {unit} | " + ", ".join(f"{w} up to {lim:,}" for lim, w in steps) + f", {beyond} beyond |")
    return "\n".join(out) + "\n"


def main():
    p = argparse.ArgumentParser(description="Show a saved benchmark result again.")
    p.add_argument("result")
    p.add_argument("--before", help="an earlier result to set beside it")
    p.add_argument("--md", action="store_true", help="Markdown instead of a plain table")
    a = p.parse_args()
    now = load(a.result)
    old = load(a.before) if a.before else None
    for r in now["rows"] + (old["rows"] if old else []):
        if "median" not in r:
            finish(r)
    sys.stdout.write((markdown if a.md else table)(now, old))


if __name__ == "__main__":
    main()
