#!/usr/bin/env python3
"""SPEC.md's reference sections, made from the schemas and the rules (the format's single source).

    python format/docs.py            write them into SPEC.md, between their marker comments
    python format/docs.py --check    exit 1 when SPEC.md's sections are not what the schemas say
    ./slide format-docs [--check]    the same

A section stands between <!-- generated:<name> --> and <!-- /generated:<name> -->; what is between
is written over. The prose around them explains; it does not restate what is generated.
"""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SPEC = os.path.join(HERE, "SPEC.md")
sys.path.insert(0, HERE)
from validate import deref, load  # noqa: E402  (beside this file)


def kind_of(schema, root):
    if isinstance(schema, dict) and "$ref" in schema and schema["$ref"].startswith("#/$defs/") and schema["$ref"].split("/")[-1] in ("slide", "section", "items"):
        return {"slide": "a slide", "section": "a section", "items": "list of a slide or a section"}[schema["$ref"].split("/")[-1]]
    schema = deref(schema, root)
    if "const" in schema:
        return f"`{json.dumps(schema['const'])}`"
    if "enum" in schema:
        return " \\| ".join(f"`{json.dumps(v)}`" for v in schema["enum"])
    if "anyOf" in schema:
        return " or ".join(kind_of(s, root) for s in schema["anyOf"])
    kind = schema.get("type", "any")
    if kind == "array" and "items" in schema:
        return f"list of {kind_of(schema['items'], root)}"
    if kind == "string" and "pattern" in schema:
        return f"text matching `{schema['pattern']}`"
    return str(kind) if isinstance(kind, str) else " or ".join(kind)


def rows(schema, root, prefix=""):
    """A table's rows for an object's keys, nested objects flattened as parent.child."""
    schema = deref(schema, root)
    out, required = [], set(schema.get("required", []))
    for key, sub in schema.get("properties", {}).items():
        sub_d = deref(sub, root)
        name = prefix + key
        out.append(f"| `{name}` | {'MUST' if key in required else 'MAY'} | {kind_of(sub, root)} | {(sub.get('description') or sub_d.get('description') or '').replace('|', '\\|')} |")
        if sub_d.get("type") == "object" and sub_d.get("properties") and not prefix.count("."):
            out += rows(sub_d, root, name + ".")
    extra = schema.get("additionalProperties", True)
    if extra is False:
        out.append(f"| (other keys{' of ' + prefix.rstrip('.') if prefix else ''}) | MUST NOT | | |")
    return out


def table(schema, root, prefix=""):
    return ["| Key | | Value | What it is |", "| --- | --- | --- | --- |"] + rows(schema, root, prefix)


def sections():
    version = load("version.json")["format"]
    out = {"version": [f"This is **slide-deck format {version}**."]}
    for kind in ("library", "presentation", "theme", "layout", "comments"):
        schema = load(f"schemas/{kind}.schema.json")
        lines = [f"From `schemas/{kind}.schema.json`. {schema.get('description', '')}", ""] + table(schema, schema)
        if kind == "presentation":
            for name in ("slide", "section"):
                lines += ["", f"An outline item, {name}:", ""] + table(schema["$defs"][name], schema)
        if kind == "theme":
            lines += ["", "A text style (`size` only in subtitle, quote and caption):", ""] + table(schema["$defs"]["sizedStyle"], schema)
        if kind == "layout":
            lines += ["", "An area (a slot):", ""] + table(schema["properties"]["slots"]["items"], schema)
        if kind == "comments":
            lines += ["", "A comment:", ""] + table(schema["properties"]["comments"]["items"], schema)
        out[kind] = lines
    rules = load("rules/slide-html.json")
    lines = ["From `rules/slide-html.json`.", "", "Elements, by kind:", ""]
    lines += [f"- {kind}: " + ", ".join(f"`<{t}>`" for t in tags) for kind, tags in rules["elements"].items()]
    lines += ["", "Elements a slide MUST NOT hold:", ""] + [f"- `<{t}>`: {why}" for t, why in rules["forbidden"].items()]
    lines += ["", "Attributes on any element: " + ", ".join(f"`{a}`" for a in rules["attributes"]["global"]) + ", and `aria-*`.", "", "Attributes by element:", ""]
    lines += [f"- `<{t}>`: " + ", ".join(f"`{a}`" for a in names) for t, names in rules["attributes"]["element"].items()]
    lines += ["", "On SVG elements also: " + ", ".join(f"`{a}`" for a in rules["attributes"]["svg-presentation"]) + "."]
    lines += ["", "What the editor adds while one works, which MUST NOT be in a saved slide: the attributes " + ", ".join(f"`{a}`" for a in rules["editor-only"]["attributes"])
              + ", and classes starting " + ", ".join(f"`{c}`" for c in rules["editor-only"]["classes"]) + "."]
    out["slide-elements"] = lines
    c = rules["classes"]
    lines = [f"- Layout: {c['layouts']}", "- On the section also: " + ", ".join(f"`{n}`" for n in c["section"]) + ".",
             "- Size: " + ", ".join(f"`{n}`" for n in c["size"]) + ".", "- Tone: " + ", ".join(f"`{n}`" for n in c["tone"]) + ".",
             "- Font: " + ", ".join(f"`{n}`" for n in c["font"]) + ".",
             "- Text styles, on a `<p>` (the theme's Subtitle and Caption; see 5): " + ", ".join(f"`{n}`" for n in c["text-styles"]) + ".", "- Helpers: " + ", ".join(f"`{n}`" for n in c["helpers"]) + ".",
             f"- Code: {c['code']}.", ""] + [f"- `<aside class=\"{k}\">`: {v}." for k, v in c["aside"].items()]
    out["slide-classes"] = lines
    t = rules["things"]
    el, prefix, code = t["class"], t["prefix"], lambda names: ", ".join(f"`{n}`" for n in names)  # noqa: E731
    lines = [f"From `rules/slide-html.json`, format {t['since']} on. {t['where']}", "",
             "| Type | Wrapper | Inside |", "| --- | --- | --- |"]
    bar = "\\|"  # (a | in a table's cell; outside the f-string, which Python 3.11 needs)
    lines += [f"| {spec['label']} | `{el} {prefix}{name}` | {spec['inside'].replace('|', bar)} |" for name, spec in t["types"].items()]
    lines += [f"| {name.capitalize()} | `{el} {prefix}{name}` | {why} |" for name, why in t["drawn"].items()]
    lines += ["", "Kept for later, not yet types: " + code(prefix + n for n in t["later"]) + ".", "",
              f"- On the wrapper (the thing): {code(t['wrapper']['attributes'])}, and `aria-*`. {t['wrapper']['about']}",
              f"- Only there, never inside: {code(t['wrapper']['only'])}; and the box's look, {code(t['wrapper']['look'])}. {t['wrapper']['look-about']}",
              f"- The thing's id and step, {code(t['wrapper']['step'])} (`fragment` a class): {t['wrapper']['step-about']}",
              f"- In the wrapper's style: {code(t['wrapper']['style'])}. {t['wrapper']['style-about']}",
              f"- In the inner element's style only: {code(t['content']['style'])}. {t['content']['style-about']}", "",
              f"A bare element, and the thing it is in {t['since']}. {t['bare']['about']} {t['format-1']['about']}", ""]
    for form in t["format-1"]["list"] + t["bare"]["list"]:
        said = (" holding only a display equation" if form.get("maths") else "") + (f" of a {form['data-shape-of']}'s kind" if form.get("data-shape-of") else "") \
            + (" holding only text" if form.get("if-holds") else "")
        lines.append(f"- `{form['match']}`{said}: `{el} {prefix}{form['type']}`, {form['how']}")
    out["things"] = lines
    m = rules["markers"]
    out["markers"] = [f"In {m['where']}. {m['rule']}", ""] + [f"- `{k}`: {v}" for k, v in m["list"].items()]
    e = rules["events"]
    out["events"] = [f"In {e['where']}. Each line: `{e['line']}`.", "", "Triggers:", ""] + [f"- `{k}`: {v}" for k, v in e["triggers"].items()]
    out["events"] += ["", "Conditions (after if):", ""] + [f"- `{k}`: {v}" for k, v in e["conditions"].items()]
    out["events"] += ["", "Actions:", ""] + [f"- `{k}`: {v}" for k, v in e["actions"].items()]
    out["events"] += ["", "Effects (of show and hide): " + "; ".join(f"`{k}` {v}" for k, v in e["effects"].items()) + ". " + e["times"], "", e["rule"]]
    s = rules["shapes"]
    out["shapes"] = [s["rule"], "", "Kinds: " + ", ".join(f"`{k}`" for k in s["kinds"]) + ".", "",
                     "Roles (a colour of the theme): " + ", ".join(f"`{r}`" for r in s["roles"]) + ".", "", rules["turning"]["rule"]]
    out["charts"] = [rules["chart"]["rule"], "", "Kinds: " + ", ".join(f"`{k}`" for k in rules["chart"]["kinds"]) + "."]
    out["qr"] = [rules["qr"]["rule"]]
    out["placeholders"] = [rules["placeholders"]["rule"]]
    r = rules["references"]
    out["references"] = [f"- Files: {r['files']}", f"- Citing: {r['cite']}", f"- Picture credits: {r['credit']}", f"- Keys: {r['keys']}", "", r["rule"]]
    out["files"] = [rules["files"]["rule"], "", "Attributes that name a file: " + ", ".join(f"`{a}`" for a in rules["files"]["attributes"]) + "."]
    b = rules["builtin"]
    out["builtin"] = [b["about"], "", "- Themes: " + ", ".join(f"`{t}`" for t in b["themes"]) + ".", "- Layouts: " + ", ".join(f"`{t}`" for t in b["layouts"]) + "."]
    return out


def render(text):
    """SPEC.md with every generated section written anew; raises when a marker is missing."""
    for name, lines in sections().items():
        pattern = re.compile(rf"(<!-- generated:{re.escape(name)} -->\n).*?(<!-- /generated:{re.escape(name)} -->)", re.S)
        if not pattern.search(text):
            raise SystemExit(f"SPEC.md has no section {name} (<!-- generated:{name} --> … <!-- /generated:{name} -->)")
        text = pattern.sub(lambda m: m.group(1) + "\n".join(lines) + "\n" + m.group(2), text)
    return text


def main(argv=None):
    args = sys.argv[1:] if argv is None else argv
    with open(SPEC, encoding="utf-8") as f:
        now = f.read()
    made = render(now)
    if "--check" in args:
        if made != now:
            print("format/SPEC.md: its generated sections are not what the schemas and rules say: run ./slide format-docs", file=sys.stderr)
            return 1
        print("format/SPEC.md: the generated sections are up to date")
        return 0
    if made != now:
        with open(SPEC, "w", encoding="utf-8", newline="\n") as f:
            f.write(made)
        print("format/SPEC.md: generated sections written")
    else:
        print("format/SPEC.md: already up to date")
    return 0


if __name__ == "__main__":
    sys.exit(main())
