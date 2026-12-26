#!/usr/bin/env python3
"""The docs site: four plain HTML pages made from the code, for GitLab Pages beside the pitch.

  index.html       Install (docs/site-src/install.html, the one page written by hand)
  tools.html       every tool, searchable, grouped as the menus are
  keys.html        Quick reference: each page's keys, and the settings
  powerpoint.html  Coming from PowerPoint or Google Slides: their word, ours, where it is

Made from a dump (scripts/docs-dump.py writes it from the running tool: the tool registry with
every place a tool shows, each page's keys), docs/site-src/install.html and core/settings.defaults.jsonc. No
browser needed here, no dependencies. Each page is one file that works offline, in light and dark.
Neither the dump nor the pages are in git: CI makes them for Pages, and to look at them here:
  uv run --with playwright==1.64.1 python -B scripts/docs-dump.py docs/site-src/data.json
  python3 -B scripts/docs-site.py docs/site

usage: docs-site.py OUT_DIR [--data FILE] [--src DIR] [--prefs FILE]
"""
import argparse
import html
import json
import os
import re
import sys
from urllib.parse import urlencode

sys.path.insert(1, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "app", "backend"))
import deck  # noqa: E402

# (The project's address, from its one place.)
with open(os.path.join(deck.ROOT, "app", "core", "feedback.js"), encoding="utf-8") as _file:
    ISSUES = re.search(r'ISSUES = "([^"]+)"', _file.read()).group(1)
MENUS = ["File", "Edit", "View", "Insert", "Format", "Slide", "Arrange", "Tools", "Help"]
PAGES = [("index.html", "Install"), ("tools.html", "Tools"), ("keys.html", "Quick reference"),
         ("powerpoint.html", "From PowerPoint")]
SURFACES = {"row": "Row of tools", "float": "Floating toolbar", "context": "Right-click", "edges": "The slide's edges", "badge": "Manual/Auto button", "rail": "Side panel", "panel": "Side panel", "keys": "Keys only"}

e = html.escape


def feedback(page, version):
    """A new issue about a docs page, at the address core/feedback.js holds."""
    q = {"issue[title]": f"Docs, {page}: ", "issuable_template": "Bug", "issue[description]": f"Version: {version}\nPage: docs, {page}"}
    return ISSUES + "?" + urlencode(q)


CSS = """
:root{--bg:#fbfaf7;--fg:#1d1d1b;--muted:#66645e;--line:#e3e0d8;--soft:#f1efe9;--accent:#1f5fae;--soon:#b42318;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#17181a;--fg:#e9e7e2;--muted:#a19e97;--line:#2e3034;--soft:#212326;--accent:#7fb0ef;--soon:#f97066}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
header,main,footer{max-width:52rem;margin:0 auto;padding:0 16px}
header{display:flex;flex-wrap:wrap;gap:.25rem 1.1rem;align-items:baseline;padding-top:1rem;padding-bottom:.6rem;border-bottom:1px solid var(--line)}
header b{margin-right:auto}
header a{color:var(--muted);text-decoration:none}
header a[aria-current]{color:var(--fg);font-weight:600}
a{color:var(--accent)}
h1{font-size:1.6rem;margin:1.4rem 0 .4rem}
h2{font-size:1.15rem;margin:1.8rem 0 .4rem}
h3{font-size:.95rem;margin:1.2rem 0 .2rem;color:var(--muted)}
pre,code,kbd{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.88em}
pre{background:var(--soft);padding:.6rem .8rem;border-radius:6px;overflow-x:auto}
code{background:var(--soft);padding:.05rem .3rem;border-radius:4px}
kbd{border:1px solid var(--line);border-bottom-width:2px;border-radius:4px;padding:0 .3rem;background:var(--soft);white-space:nowrap}
ul.rows{list-style:none;margin:0;padding:0}
ul.rows li{display:grid;grid-template-columns:1.6rem 1fr auto;gap:0 .6rem;padding:.45rem 0;border-bottom:1px solid var(--line)}
ul.rows li[hidden],section[hidden]{display:none}
ul.rows svg{width:18px;height:18px;margin-top:.2rem;color:var(--muted)}
.name{font-weight:600}
.where,.say{grid-column:2/4;color:var(--muted);font-size:.92rem}
.say{color:var(--fg)}
.k{text-align:right}
.soon{color:var(--soon);font-size:.75rem;font-weight:700;text-transform:uppercase;margin-left:.4rem}
table{border-collapse:collapse;width:100%}
th,td{text-align:left;vertical-align:top;padding:.4rem .5rem .4rem 0;border-bottom:1px solid var(--line)}
th{font-size:.85rem;color:var(--muted);font-weight:600}
input[type=search]{width:100%;font:inherit;padding:.5rem .7rem;border:1px solid var(--line);border-radius:6px;background:var(--soft);color:var(--fg);margin:.4rem 0 .2rem}
.count{color:var(--muted);font-size:.9rem;margin:0 0 .6rem}
footer{margin-top:2.5rem;padding-top:.8rem;padding-bottom:2rem;border-top:1px solid var(--line);color:var(--muted);font-size:.9rem}
@media (max-width:560px){ul.rows li{grid-template-columns:1.6rem 1fr}.k{grid-column:2;text-align:left}}
"""


def page(file, title, body, version, script=""):
    nav = "".join(f'<a href="{f}"{" aria-current=page" if f == file else ""}>{e(t)}</a>' for f, t in PAGES)
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(title)} · slide-deck</title>
<style>{CSS}</style>
</head>
<body>
<header><b>slide-deck docs</b>{nav}<a href="../">The pitch</a></header>
<main>
{body}
</main>
<footer><a href="{e(feedback(title, version))}">Something wrong or missing?</a> Tell us on GitLab. · For version {e(version)}, made from the code.</footer>
{script}</body>
</html>
"""


def keys_html(said):
    """'Ctrl+Y or Ctrl+Shift+Z' as keys."""
    return " or ".join(f"<kbd>{e(k)}</kbd>" for k in said.split(" or ") if k) if said else ""


def where_of(where, label=None, brief=False):
    """Where a tool is: 'Menu: File › Version history · Row of tools (Text, Table) · Format options
    (Text)'. A menu path stops before the tool's own name; the other surfaces name the kinds of
    thing selected when the tool shows there (the registry's first path step)."""
    menus, kinds = [], {}
    for w in where:
        path = list(w.get("path") or [])
        if w.get("surface") == "menu":
            if label and len(path) > 1 and path[-1].rstrip("…") == label.rstrip("…"):
                path = path[:-1]
            menus.append("Menu: " + " › ".join(path))
            continue
        name = SURFACES.get(w.get("surface"), w.get("surface", ""))
        if path and path[0] == "Format options":
            name, path = "Format options", path[1:]
        kinds.setdefault(name, [])
        if path and path[0] not in kinds[name]:
            kinds[name].append(path[0])
    if brief and (menus or SURFACES["row"] in kinds):  # (the menu and the row are enough to find it)
        kinds = {n: k for n, k in kinds.items() if n == SURFACES["row"]}
    out = list(dict.fromkeys(menus)) + [f"{n} ({', '.join(k)})" if k else n for n, k in kinds.items()]
    return " · ".join(out)


def group_of(t):
    """The tool's menu; a tool only in the row goes under the kind of thing it is for, one only on
    the floating toolbar, the right-click menu, the slide's edges or the Manual/Auto button under that."""
    for w in t["where"]:
        if w.get("surface") == "menu" and w.get("path") and w["path"][0] in MENUS:
            return w["path"][0]
    for w in t["where"]:
        if w.get("surface") == "row" and w.get("path"):
            return f"{w['path'][0]}, in the row"
    for w in t["where"]:
        if w.get("surface") in ("float", "context", "edges", "badge"):
            return SURFACES[w["surface"]]
    return "Other"


SEARCH = """<script>
(() => {
  const box = document.getElementById("q"), count = document.getElementById("count");
  const rows = [...document.querySelectorAll("ul.rows li")], groups = [...document.querySelectorAll("section")];
  const show = () => {
    const words = box.value.toLowerCase().split(/\\s+/).filter(Boolean);
    let n = 0;
    for (const r of rows) { const hit = words.every((w) => r.dataset.text.includes(w)); r.hidden = !hit; n += hit; }
    for (const g of groups) g.hidden = !g.querySelector("li:not([hidden])");
    count.textContent = n === rows.length ? `${n} tools` : `${n} of ${rows.length} tools`;
  };
  box.addEventListener("input", show);
  addEventListener("keydown", (ev) => { if (ev.key === "/" && document.activeElement !== box) { ev.preventDefault(); box.focus(); } else if (ev.key === "Escape" && document.activeElement === box) { box.value = ""; show(); } });
  show();
})();
</script>
"""


def tools_page(data):
    tools = data["tools"]
    icons = {}
    for t in tools:
        if t.get("icon") and t.get("iconSvg") and t["icon"] not in icons:
            inner = re.sub(r"^<svg[^>]*>|</svg>$", "", t["iconSvg"].strip())
            if inner.strip():
                icons[t["icon"]] = inner
    sprite = "".join(f'<symbol id="i-{e(n)}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">{s}</symbol>'
                     for n, s in sorted(icons.items()))
    by = {}
    for t in tools:
        by.setdefault(group_of(t), []).append(t)
    order = [g for g in MENUS if g in by] + [g for g in by if g not in MENUS]  # (the rest as the registry lists them)
    parts = ['<h1>Tools</h1>', '<p>Every tool in the editor, grouped as the menus are; those only in the row of tools come after, by what is selected. Type to search by name, place or key.</p>',
             '<input type="search" id="q" placeholder="Search the tools (press /)" aria-label="Search the tools">', '<p class="count" id="count" aria-live="polite"></p>',
             f'<svg width="0" height="0" style="position:absolute" aria-hidden="true">{sprite}</svg>']
    for g in order:
        parts.append(f'<section><h2>{e(g)}</h2><ul class="rows">')
        for t in by[g]:
            icon = f'<svg aria-hidden="true"><use href="#i-{e(t["icon"])}"/></svg>' if t.get("icon") in icons else "<span></span>"
            soon = '<span class="soon">Soon</span>' if t.get("soon") else ""
            say = t.get("description") or t.get("soon") or ""
            where = where_of(t["where"], t["label"])
            words = " ".join([t["label"], where, t.get("keysSaid") or "", say, " ".join(a["word"] for a in t.get("aliases", [])),
                             " ".join(t.get("moved") or [])]).lower()  # (the names of commands that became part of it: Download as PowerPoint)
            parts.append(f'<li data-text="{e(words)}">{icon}<span class="name">{e(t["label"])}{soon}</span><span class="k">{keys_html(t.get("keysSaid") or "")}</span>'
                         f'<span class="where">{e(where)}</span>' + (f'<span class="say">{e(say)}</span>' if say else "") + "</li>")
        parts.append("</ul></section>")
    return "\n".join(parts), SEARCH


def preferences(path):
    """The settings (not keys) of settings.defaults.jsonc: (section, key, default, first sentence of its comment)."""
    with open(path, encoding="utf-8") as f:
        lines = f.read().split("\n")
    values = json.loads(re.sub(r",(\s*[}\]])", r"\1", "\n".join(l for l in lines if not l.strip().startswith("//"))))
    out, section, comment, last = [], "", [], ""
    for line in lines:
        s = line.strip()
        header = re.match(r"//\s*-{8,}\s*(.*)", s)
        if header:
            section, comment = re.sub(r"\s*\(.*\)$", "", header.group(1)), []
            continue
        if s.startswith("//"):
            comment.append(s[2:].strip())
            continue
        found = re.match(r'"([^"]+)":', s)
        if not found:
            comment = [] if not s else comment
            continue
        key = found.group(1)
        text = " ".join(comment)
        old = not text and last.startswith("No longer used")
        last, comment = text or last, []
        if key.startswith("keys.") or not section or text.startswith("No longer used") or old:
            continue
        # (A key under another's comment shares it: said once, above.)
        out.append((section, key, values[key], first_sentence(text) if text else ""))
    return out


def first_sentence(text):
    text = re.sub(r"\s*\((?:[^()]*(?:Benjamin|20\d\d-\d\d)[^()]*)\)", "", text)
    text = re.sub(r"\s*\((?:[^()]{25,}|[^()]*:[^()]*)\)", "", text)  # long asides out; short ones say a unit or a range
    cut = re.search(r"(?<=[a-z0-9)\"'])\.(\s|$)", text)
    text = (text[:cut.start() + 1] if cut else text).strip()
    # A clause before ':' or ';' is enough when it says something by itself (four words or more).
    for sign in (": ", "; "):
        head = text.split(sign, 1)[0]
        if sign in text and len(head.split()) >= 4:
            text = head.rstrip(".") + "."
    head, _, rest = text.partition(": ")
    if rest and len(head.split()) < 4 and ": " in rest:  # "Smart paste: what it does: examples"
        text = head + ": " + rest.split(": ")[0].rstrip(".") + "."
    if len(text) > 120 and ", " in text[:120]:
        text = text[:text.rindex(", ", 0, 120)] + "."
    return text


def keys_page(data, prefs):
    names = {"editor": "Editor", "library": "Library page", "present": "Presenter view", "read": "Read"}
    parts = ["<h1>Quick reference</h1>", "<p>The keys of each page, as its help lists them (F1 or ? there). On a Mac, ⌘ stands for Ctrl.</p>"]
    for mode in ["editor", "library", "present", "read"]:
        rows = data["keys"].get(mode) or []
        parts.append(f"<h2>{e(names[mode])}</h2>")
        groups = {}
        for r in rows:
            groups.setdefault(r["group"], []).append(r)
        for g, rs in groups.items():
            if g and g != names[mode] and len(groups) > 1:
                parts.append(f"<h3>{e(g)}</h3>")
            parts.append("<table>" + "".join(f"<tr><td>{e(r['what'])}</td><td class=k>{keys_html(r['keys'].replace('  ', ' or '))}</td></tr>" for r in rs) + "</table>")
    parts.append("<h2>Settings</h2><p>In Preferences (the cog), or by hand in <code>~/.config/slide-deck/settings.json</code>.</p>")
    section = None
    for sec, key, value, say in prefs:
        if sec != section:
            if section is not None:
                parts.append("</table>")
            parts.append(f"<h3>{e(sec[:1].upper() + sec[1:])}</h3><table>")
            section = sec
        shown = json.dumps(value, ensure_ascii=False)
        if len(shown) > 30:
            shown = "[…]" if isinstance(value, list) else shown[:28] + "…"
        parts.append(f"<tr><td><code>{e(key)}</code> <small>{e(shown)}</small><br>{e(say)}</td></tr>")
    if section is not None:
        parts.append("</table>")
    return "\n".join(parts)


def powerpoint_page(data):
    """Their word for each tool (the registry's aliases), where it differs from ours."""
    rows, missing = [], []
    same = lambda a, b: a.lower().rstrip("…").strip() == b.lower().rstrip("…").strip()  # noqa: E731
    for t in data["tools"]:
        for a in t.get("aliases", []):
            if not (a.get("word") or "").strip() or a.get("app") not in ("PowerPoint", "Google Slides"):
                missing.append(f"{t.get('id', t['label'])}: {a}")
            elif not same(a["word"], t["label"]):
                rows.append({**a, "tool": t})
    parts = ["<h1>Coming from PowerPoint or Google Slides</h1>", "<p>Most commands have the name you know. These have another one here.</p>"]
    for app in ["PowerPoint", "Google Slides"]:
        mine = sorted((r for r in rows if r["app"] == app and r["tool"]), key=lambda r: r["word"].lower())
        if not mine:
            continue
        parts.append(f"<h2>{e(app)}</h2><table><tr><th>{e(app)} says</th><th>Here</th><th>Where</th></tr>")
        for r in mine:
            t = r["tool"]
            soon = '<span class="soon">Soon</span>' if t.get("soon") else ""
            parts.append(f"<tr><td>{e(r['word'])}</td><td>{e(t['label'])}{soon}</td><td>{e(where_of(t['where'], t['label'], brief=True))} {keys_html(t.get('keysSaid') or '')}</td></tr>")
        parts.append("</table>")
    return "\n".join(parts), missing


def build(out, data_file, src, prefs_file):
    with open(data_file, encoding="utf-8") as f:
        data = json.load(f)
    with open(os.path.join(src, "install.html"), encoding="utf-8") as f:
        install = f.read().strip()
    version = data["version"]
    tools_body, tools_script = tools_page(data)
    pp_body, missing = powerpoint_page(data)
    pages = {
        "index.html": page("index.html", "Install", install, version),
        "tools.html": page("tools.html", "Tools", tools_body, version, tools_script),
        "keys.html": page("keys.html", "Quick reference", keys_page(data, preferences(prefs_file)), version),
        "powerpoint.html": page("powerpoint.html", "From PowerPoint", pp_body, version),
    }
    os.makedirs(out, exist_ok=True)
    for name, text in pages.items():
        with open(os.path.join(out, name), "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
    return missing


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("out", help="the folder to write the four pages into (docs/site to look at them, git-ignored)")
    parser.add_argument("--data", default=os.path.join(deck.ROOT, "docs", "site-src", "data.json"), help="the dump (scripts/docs-dump.py)")
    parser.add_argument("--src", default=os.path.join(deck.ROOT, "docs", "site-src"), help="where install.html is")
    parser.add_argument("--prefs", default=os.path.join(deck.APP, "core", "settings.defaults.jsonc"), help="the preferences and their defaults")
    args = parser.parse_args()
    if not os.path.exists(args.data):
        sys.exit(f"error: no dump at {args.data}: make it first with scripts/docs-dump.py {args.data}")
    missing = build(args.out, args.data, args.src, args.prefs)
    if missing:
        sys.exit("error: aliases in the registry without a word or with an unknown app: " + ", ".join(missing))
    print(f"the docs site -> {args.out}")


if __name__ == "__main__":
    main()
