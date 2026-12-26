"""Themes and layouts: built into the tool, customised or added in a library.

Built-ins live in the tool and are never copied into a library, so they get the tool's fixes:
    app/theme/themes/<name>/theme.json   (+ theme.css, its logos, fonts/ with font files)
    app/theme/layouts/<name>.json
A library may customise one ("Customise" copies it into the library, recorded as based_on
<name>@<tool version>) or add its own, in the same form:
    <library>/themes/<name>/…   <library>/layouts/<name>.json
Everything that draws a talk asks here, and a library's own wins by name over the tool's
(resolve). The tutorial that comes with the tool is the tool's own repository: there nothing
can be customised.

A theme is colours (palette roles, light and optionally dark), a type scale, font roles, the
footer's three slots and the header, logos per background, whether it frames every slide, and
its own CSS (theme.css) for the rest. A layout is the slots a slide of that kind has (named
regions, numbered in their order, with a position in slide pixels and what a new slide has there) and its CSS. A
built-in layout's CSS flows (grid, flex); a layout whose slots were moved on the layout
editor's canvas is "positioned", and its CSS is made from the slots' boxes (layout_css).
Layouts are theme-independent; a theme styles them, and may also move things on its own
layouts (LiU pads its title and section slides differently): that is where the split
does not hold, and it is said in the theme's CSS.
"""
import base64
import json
import mimetypes
import os
import re
import shutil
import urllib.parse

import deck
import fonts as typefaces  # (app/backend/fonts.py: the library's fonts; "fonts" is a theme's key here)
import places
import prefs

NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,40}$")
ALIASES = {"": "generic", "neutral": "generic"}
DEFAULT_THEME = "generic"
ROLES = ("accent", "background", "text", "heading", "muted", "panel", "alert", "ok")
# Code blocks: the colours of highlight.js's tokens, by role (deck.css maps its classes to these;
# a role a theme does not give falls back as deck.css says: title, type, builtin and variable to
# string, meta to comment, number to text). A theme gives them for light and dark ("code" in
# theme.json); a slide may name one of the styles below for one block, or set single roles.
CODE_ROLES = ("background", "text", "keyword", "string", "title", "type", "builtin", "number", "variable", "attribute", "comment", "meta", "class", "code")
CODE_STYLES = {
    # Monokai as reveal.js's highlight plugin ships it (and as these slides had it before themes gave the colours).
    "monokai": {"background": "#272822", "text": "#f8f8f2", "keyword": "#f92672", "string": "#a6e22e", "attribute": "#bf79db", "comment": "#75715e",
                "class": "#ffffff", "code": "#66d9ef"},
    "zenburn": {"background": "#3f3f3f", "text": "#dcdccc", "keyword": "#e3ceab", "string": "#cc9393", "title": "#efef8f", "type": "#efef8f", "builtin": "#8cd0d3",
                "number": "#8cd0d3", "variable": "#efdcbc", "attribute": "#efdcbc", "comment": "#7f9f7f", "meta": "#7f9f7f", "class": "#efef8f", "code": "#8cd0d3"},
    "github": {"background": "#f6f8fa", "text": "#24292f", "keyword": "#cf222e", "string": "#0a3069", "title": "#8250df", "type": "#953800", "builtin": "#0550ae",
               "number": "#0550ae", "variable": "#953800", "attribute": "#0550ae", "comment": "#6e7781", "meta": "#0550ae", "class": "#8250df", "code": "#0550ae"},
    "one-dark": {"background": "#282c34", "text": "#abb2bf", "keyword": "#c678dd", "string": "#98c379", "title": "#61afef", "type": "#e5c07b", "builtin": "#e6c07b",
                 "number": "#d19a66", "variable": "#e06c75", "attribute": "#d19a66", "comment": "#7f848e", "meta": "#61afef", "class": "#e5c07b", "code": "#56b6c2"},
    "solarized-light": {"background": "#fdf6e3", "text": "#586e75", "keyword": "#859900", "string": "#2aa198", "title": "#268bd2", "type": "#b58900", "builtin": "#dc322f",
                        "number": "#2aa198", "variable": "#b58900", "attribute": "#b58900", "comment": "#93a1a1", "meta": "#cb4b16", "class": "#268bd2", "code": "#d33682"},
}
TYPE_KEYS = ("base", "h1", "h2", "h3", "h4")
STEPS = ("xs", "s", "l", "xl", "xxl")
SLOTS = ("left", "center", "right")
# Text styles (Benjamin, 2026-12-09; format SPEC 5): each kind of paragraph, its words, the element it is. Normal text,
# Title, Heading, Subheading and Small heading take their size from the theme's type (base, h1 … h4); the others say it.
STYLES = (("normal", "Normal text"), ("title", "Title"), ("subtitle", "Subtitle"), ("heading", "Heading"), ("subheading", "Subheading"),
          ("small-heading", "Small heading"), ("quote", "Quote"), ("caption", "Caption"))
STYLE_ON = {"normal": ":is(p:not(.subtitle, .caption), li)", "title": "h1", "subtitle": "p.subtitle", "heading": "h2", "subheading": "h3",
            "small-heading": "h4", "quote": "blockquote", "caption": "p.caption"}
STYLE_SIZED = ("subtitle", "quote", "caption")
STYLE_KEYS = ("font", "size", "colour", "bold", "italic", "caps", "before", "after", "line")
STYLE_ROLES = ("text", "heading", "accent", "muted", "alert", "ok")
STYLE_FONTS = {"body": "var(--font-body, var(--font))", "heading": "var(--font-heading, var(--font))", "sans": "var(--font)", "serif": "var(--serif, Georgia, serif)", "mono": "var(--mono)"}
# The order the built-in layouts' CSS is put together in (it was one file, deck.css, before).
ORDER = ("title", "plain", "section", "two-col", "statement", "blank")
FONT_FILES = (".woff2", ".woff", ".ttf", ".otf")
LOGO_FILES = (".svg", ".png", ".jpg", ".jpeg", ".webp")
W, H = 1280, 720


class Used(deck.DeckError):
    """Deleting a theme or layout that presentations or slides use, without saying that is meant."""

    def __init__(self, what, users):
        super().__init__(f"{what} is used by {len(users)} {'presentation' if what.startswith('the theme') else 'slide'}{'s' if len(users) != 1 else ''}")
        self.users = users


# ---------------------------------------------------------------- where they are

def folder(kind):
    return "themes" if kind == "theme" else "layouts"


def tool_dir(kind):
    return os.path.join(deck.APP, "theme", folder(kind))


def library_dir(kind):
    """None in the tutorial that comes with the tool: it is the tool's repository."""
    if deck.is_examples():
        return None
    return os.path.join(deck.HOME, folder(kind))


def check_name(name):
    if not NAME.match(name or ""):
        raise deck.DeckError(f"'{name}' is not a name for a theme or layout (small letters, digits and -)")
    return name


def check_kind(kind):
    if kind not in ("theme", "layout"):
        raise deck.DeckError("say theme or layout")
    return kind


def path_in(top, kind, name):
    return os.path.join(top, name) if kind == "theme" else os.path.join(top, name + ".json")


def data_path(top, kind, name):
    return os.path.join(top, name, "theme.json") if kind == "theme" else os.path.join(top, name + ".json")


def _read_json(path):
    return places.read_json(path, dict_only=True)


def _names(top, kind):
    if not top or not os.path.isdir(top):
        return []
    if kind == "theme":
        return sorted(n for n in os.listdir(top) if NAME.match(n) and os.path.isfile(os.path.join(top, n, "theme.json")))
    return sorted(n[:-5] for n in os.listdir(top) if n.endswith(".json") and NAME.match(n[:-5]))


def label_of(name):
    """The name shown for a new theme or layout: its name in words ("my-title" → "My title")."""
    words = name.replace("-", " ").strip()
    return words[:1].upper() + words[1:]


def tool_version():
    known, out = deck.git(deck.ROOT, "rev-parse", "--short", "HEAD")
    return out.strip() if known and out.strip() else "unknown"


def resolve(kind, name):
    """(data, where it is: a theme's folder or a layout's file, "built-in" | "library" | "customised")."""
    check_kind(kind)
    if kind == "theme":
        name = ALIASES.get(name or "", name)
    check_name(name)
    mine = library_dir(kind)
    if mine and os.path.isfile(data_path(mine, kind, name)):
        data = _read_json(data_path(mine, kind, name))
        if data is None:
            raise deck.DeckError(f"{folder(kind)}/{name} in the library does not parse")
        builtin = os.path.isfile(data_path(tool_dir(kind), kind, name))
        return deck.areas_numbered(data) if kind == "layout" else data, path_in(mine, kind, name), "customised" if builtin else "library"
    if os.path.isfile(data_path(tool_dir(kind), kind, name)):
        data = _read_json(data_path(tool_dir(kind), kind, name)) or {}
        return deck.areas_numbered(data) if kind == "layout" else data, path_in(tool_dir(kind), kind, name), "built-in"
    raise deck.DeckError(f"there is no {kind} '{name}' (there is: {', '.join(names(kind))})")


def names(kind):
    return sorted(set(_names(tool_dir(kind), kind)) | set(_names(library_dir(kind), kind)))


def chain(name):
    """A theme and the themes it extends, nearest first, as [(name, its own data, its folder)].
    A dark theme may extend its light twin ("extends": "generic") and give only its palette."""
    out, seen = [], set()
    name = ALIASES.get(name or "", name)
    while name and name not in seen and len(out) < 6:
        seen.add(name)
        data, where, _src = resolve("theme", name)
        out.append((name, data, where))
        name = data.get("extends") if isinstance(data.get("extends"), str) else None
    return out


def merged(links):
    """The data a chain of themes draws with: each top-level key from the nearest theme that has it."""
    data = {}
    for _name, own, _where in reversed(links):
        data.update({k: v for k, v in own.items() if k not in ("based_on",)})
    if links:
        data["name"], data["label"] = links[0][0], links[0][1].get("label") or links[0][0]
        data["extends"] = links[0][1].get("extends") or ""
    return data


def effective(name):
    """A theme's data as it draws, what it extends filled in."""
    return merged(chain(name))


def scheme_of(data):
    """light or dark: whether the theme's palette is a dark one ("scheme"; light when it says nothing)."""
    return data["scheme"] if data.get("scheme") in ("light", "dark") else "light"


def palette_of(data):
    return dict(data.get("palette") or {})


def code_of(data):
    """The theme's code colours ("code": {roles}), every role filled in."""
    return complete_code(data.get("code") if isinstance(data.get("code"), dict) else {})


def listing(kind):
    """Every theme or layout there is, built-in and the library's, with how many use it."""
    out = []
    themes_used = _theme_users() if kind == "theme" else {}
    layouts_used = _layout_users() if kind == "layout" else {}
    for name in names(kind):
        data, _where, source = resolve(kind, name)
        item = {"name": name, "label": data.get("label") or name, "source": source, "based_on": data.get("based_on") or "",
                "builtin": os.path.isfile(data_path(tool_dir(kind), kind, name))}
        if kind == "theme":
            # What the pickers draw a swatch card from: the colours and fonts it draws with.
            full = effective(name)
            fonts = full.get("fonts") or {}
            item["scheme"] = scheme_of(full)
            item["extends"] = data.get("extends") or ""
            item["palette"] = palette_of(full)
            role = lambda key: fonts.get(key) if fonts.get(key) not in (None, "", "sans", "serif") else fonts.get("serif" if fonts.get(key) == "serif" else "sans") or ""  # noqa: E731
            item["fonts"] = {"heading": role("heading"), "body": role("body")}
            item["used"] = themes_used.get(name, [])
        else:
            item["slots"] = [s.get("name") for s in data.get("slots") or [] if isinstance(s, dict)]
            # What a new slide has in each area, where the layout says it ("heading" marks the title's area).
            item["defaults"] = {s["name"]: s["default"] for s in data.get("slots") or [] if s.get("default")}
            # Linked areas: the area each one's text runs on in (theme/flow.js flow).
            item["continues"] = {s.get("name"): s["continues"] for s in data.get("slots") or [] if isinstance(s, dict) and s.get("continues")}
            # The version a slide's data-layout names (areas.version: a hash of the areas), for choosing a layout.
            import areas  # (late: areas imports layers, which is heavier than what most callers need)
            item["version"] = areas.version(data)
            # Where each slot sits and what it starts with: the library page draws the layout's picture from these.
            item["boxes"] = [{k: s[k] for k in ("name", "x", "y", "w", "h", "box", "default") if k in s}
                             for s in data.get("slots") or [] if isinstance(s, dict) and all(isinstance(s.get(k), (int, float)) for k in "xywh")]
            item["positioned"] = bool(data.get("positioned"))
            frame = frame_of({**data, "name": name})  # (the editor's Edit header/footer says when the layout leaves one off)
            item["header"], item["footer"] = frame["header"] is not False, frame["footer"] is not False
            item["used"] = layouts_used.get(name, [])
        out.append(item)
    # Listed as the editor's layout gallery always had them (deck.LAYOUTS), then the library's own by name.
    order = {n: i for i, n in enumerate(deck.LAYOUTS if kind == "layout" else ("generic", "generic-dark", "liu"))}
    out.sort(key=lambda i: (order.get(i["name"], 99), i["name"]))
    return out


def _theme_users():
    found = {}
    for talk, manifest in deck.manifests():
        theme = manifest.get("theme")
        name = theme.get("name") if isinstance(theme, dict) else ""
        name = ALIASES.get(name or "", name)
        found.setdefault(name, []).append(talk)
    return found


def _layout_users():
    found = {}
    for where, dirs, files in os.walk(deck.slides_dir()):
        dirs[:] = [d for d in dirs if d != "assets"]
        for file in files:
            if file.endswith(".html"):
                path = os.path.join(where, file)
                try:
                    with open(path, encoding="utf-8") as f:
                        text = f.read(4096)
                except OSError:
                    continue
                found.setdefault(deck.layout_of(text) or "plain", []).append(os.path.relpath(path, deck.slides_dir()).replace(os.sep, "/"))
    return found


def usage(kind, name):
    return (_theme_users() if kind == "theme" else _layout_users()).get(name, [])


def apply_layout(name, files=None, dry=False):
    """The Layout panel's "Apply to all slides using it…" (editor/layout-panel.js; docs/TEXT-AND-LAYOUT.md §7):
    the slides in layout `name` whose copy of its areas is older than the layout now (their data-layout names
    another version, or they have no areas yet), each given the layout's areas anew with its things in the
    areas of the same number (areas.relayout). `dry`: only the list, [{file, title}]. Else `files` (from the list) are rewritten:
    ([paths written], {file: new text})."""
    import areas  # (late, as in listing)
    check_name(name)
    layouts = areas.load_layouts(deck.HOME)
    if name not in layouts:
        raise deck.DeckError(f"there is no layout '{name}'")
    now = areas.version(layouts[name])
    out = []
    for file in usage("layout", name):
        path = os.path.join(deck.slides_dir(), file)
        try:
            with open(path, encoding="utf-8") as f:
                text = f.read()
        except OSError:
            continue
        said = re.search(r'<section\b[^>]*\bdata-layout\s*=\s*"([^"]*)"', text)
        if said and said.group(1).split()[1:2] == [now]:
            continue  # (its copy is the layout's as it is now)
        heading = re.search(r"<h[1-3][^>]*>(.*?)</h[1-3]>", text, re.S)
        out.append({"file": file, "path": path, "text": text, "title": re.sub(r"<[^>]+>|\s+", " ", heading.group(1)).strip() if heading else ""})
    if dry:
        return [{"file": o["file"], "title": o["title"]} for o in out]
    wanted = set(files or [])
    written, texts = [], {}
    for o in out:
        if o["file"] not in wanted:
            continue
        made = areas.relayout(o["text"], name, layouts)
        if made != o["text"]:
            with open(o["path"], "w", encoding="utf-8", newline="\n") as f:
                f.write(made)
            written.append(o["path"])
            texts[o["file"]] = made
    return written, texts


# ---------------------------------------------------------------- changing them (in the library only)

def _need_library(kind):
    mine = library_dir(kind)
    if not mine:
        raise deck.DeckError("themes and layouts are customised in a library of your own; this is the tutorial that comes with the tool (./slide library init)")
    return mine


def _write_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    places.write_atomic(path, json.dumps(data, indent=2, ensure_ascii=False) + "\n", suffix=".part")


def _files_of(path):
    if os.path.isdir(path):
        return [os.path.join(w, f) for w, _d, fs in os.walk(path) for f in fs]
    return [path]


def fork(kind, name):
    """"Customise": the built-in copied into the library, recorded as based_on <name>@<tool version>. Returns the files written."""
    check_kind(kind)
    check_name(name)
    mine = _need_library(kind)
    source = path_in(tool_dir(kind), kind, name)
    if not os.path.exists(source):
        raise deck.DeckError(f"'{name}' is not a built-in {kind}")
    target = path_in(mine, kind, name)
    if os.path.exists(target):
        raise deck.DeckError(f"the library has its own {kind} '{name}' already")
    if kind == "theme":
        deck.copy_tree(source, target)
    else:
        os.makedirs(mine, exist_ok=True)
        deck.copy_file(source, target)
    data = _read_json(data_path(mine, kind, name)) or {}
    data["based_on"] = f"{name}@{tool_version()}"
    _write_json(data_path(mine, kind, name), data)
    return _files_of(target)


def reset(kind, name):
    """Back to the built-in: the library's copy is removed. Returns the files removed."""
    check_kind(kind)
    check_name(name)
    mine = _need_library(kind)
    target = path_in(mine, kind, name)
    if not os.path.exists(target):
        raise deck.DeckError(f"the library has no {kind} '{name}' of its own")
    if not os.path.exists(path_in(tool_dir(kind), kind, name)):
        raise deck.DeckError(f"'{name}' is the library's own, not a customised built-in; it has nothing to go back to")
    gone = _files_of(target)
    shutil.rmtree(target) if os.path.isdir(target) else os.remove(target)
    return gone


def duplicate(kind, name, new, label=""):
    """A copy under another name, in the library (label: the name shown, else made from the file's).
    Returns the files written."""
    data, source, _src = resolve(kind, name)
    check_name(new)
    mine = _need_library(kind)
    if new in names(kind):
        raise deck.DeckError(f"there is a {kind} '{new}' already")
    target = path_in(mine, kind, new)
    if kind == "theme":
        deck.copy_tree(source, target)
    else:
        os.makedirs(mine, exist_ok=True)
        deck.copy_file(source, target)
    data = {**data, "name": new, "label": str(label or "").strip()[:80] or label_of(new),
            "based_on": f"{name}@{tool_version()}" if os.path.exists(path_in(tool_dir(kind), kind, name)) else name}
    if kind == "layout" and not data.get("positioned"):
        # The copy's own rules name its own class: the original's would never match a slide in the copy.
        data["css"] = swap_classes("\n".join(data.get("css") or []), {name: [new]}).split("\n")
    _write_json(data_path(mine, kind, new), deck.areas_unnumbered(data) if kind == "layout" else data)
    return _files_of(target)


def rename(kind, name, label):
    """The name people see (its "label") changed; the file's name, which the slides or presentations hold, stays.
    A name another one is shown by is refused. Returns the files written."""
    check_kind(kind)
    check_name(name)
    mine = _need_library(kind)
    data = _read_json(data_path(mine, kind, name))
    if data is None:
        raise deck.DeckError(f"'{name}' is not the library's own {kind}")
    label = " ".join(str(label or "").split())[:60]
    if not label:
        raise deck.DeckError("give it a name")
    for other in names(kind):
        its, _where, source = resolve(kind, other)
        shown = str(its.get("label") or other)
        # (a built-in's label explains itself after a colon, and is shown without that)
        if other != name and (shown.split(":")[0] if source != "library" else shown).strip().lower() == label.lower():
            raise deck.DeckError(f"there is a {kind} called {label} already")
    _write_json(data_path(mine, kind, name), {**data, "label": label})
    return [data_path(mine, kind, name)]


def delete(kind, name, force=False):
    """A theme or layout of the library's own, removed (a customised built-in: see reset)."""
    check_kind(kind)
    check_name(name)
    mine = _need_library(kind)
    target = path_in(mine, kind, name)
    if not os.path.exists(target):
        raise deck.DeckError(f"'{name}' is not the library's own {kind}" + (" (a built-in cannot be deleted)" if os.path.exists(path_in(tool_dir(kind), kind, name)) else ""))
    builtin = os.path.exists(path_in(tool_dir(kind), kind, name))
    if kind == "theme" and not builtin:
        heirs = [n for n in names("theme") if n != name and resolve("theme", n)[0].get("extends") == name]
        if heirs:
            raise deck.DeckError(f"the theme {', '.join(heirs)} extends {name}; delete or change that first")
    users = usage(kind, name)
    if users and not force and not builtin:
        raise Used(f"the {kind} {name}", users)
    gone = _files_of(target)
    shutil.rmtree(target) if os.path.isdir(target) else os.remove(target)
    return gone


def _rgb(value):
    return tuple(int(value[i:i + 2], 16) / 255 for i in (1, 3, 5))


def _hex(c):
    return "#" + "".join(f"{round(max(0.0, min(1.0, v)) * 255):02x}" for v in c)


def _mix(a, b, t):
    return tuple(x * (1 - t) + y * t for x, y in zip(a, b))


contrast = prefs.contrast  # WCAG contrast of two colours (#rrggbb here); prefs owns it


def dark_palette(light):
    """A dark palette made from a light one: a near-black tinted with the accent, light text, and
    the accent, alert and ok colours lightened until they read on it (4.5:1, WCAG AA)."""
    pick = lambda role, fallback: light.get(role) if _colour(light.get(role)) else fallback  # noqa: E731
    accent = _rgb(pick("accent", "#2563eb"))
    background = _hex(_mix(accent, (0.055, 0.06, 0.075), 0.9))
    text = "#e6e8eb"

    def lift(colour, target=4.5):
        out, t = colour, 0.0
        while contrast(out, background) < target and t < 1:
            t += 0.05
            out = _hex(_mix(_rgb(colour), (1, 1, 1), t))
        return out
    return {"accent": lift(_hex(accent)), "background": background, "text": text, "heading": "#ffffff",
            "muted": lift(_hex(_mix(_rgb(text), _rgb(background), 0.4))), "panel": _hex(_mix(_rgb(background), (1, 1, 1), 0.06)),
            "alert": lift(pick("alert", "#d92d20")), "ok": lift(pick("ok", "#12805c"))}


def duplicate_dark(name, new=None, shown=""):
    """"Duplicate as dark": a theme of the library's own that extends this one with a dark palette
    made from its light one (and dark code colours); everything else comes from this one."""
    full = effective(name)
    new = check_name(new or f"{name}-dark")
    mine = _need_library("theme")
    if new in names("theme"):
        raise deck.DeckError(f"there is a theme '{new}' already")
    label = re.sub(r"\s+light$", "", str(full.get("label") or name), flags=re.I)
    data = tidy_theme({"label": str(shown or "").strip()[:80] or f"{label} dark", "extends": name, "scheme": "dark",
                       "palette": dark_palette(palette_of(full)), "code": dict(complete_code(CODE_STYLES["one-dark"]))}, new)
    _write_json(data_path(mine, "theme", new), data)
    return [data_path(mine, "theme", new)]


def _colour(value):
    return isinstance(value, str) and bool(re.fullmatch(r"#[0-9a-fA-F]{6}", value))


def _length(value):
    return isinstance(value, str) and bool(re.fullmatch(r"\d+(\.\d+)?(px|em|rem)", value))


def tidy_styles(styles):
    """A theme's text styles as they may be written ({} for none), or DeckError: what each says, nothing empty."""
    if styles is None:
        return {}
    if not isinstance(styles, dict) or any(k not in dict(STYLES) or not isinstance(v, dict) for k, v in styles.items()):
        raise deck.DeckError("styles: an object of " + ", ".join(k for k, _w in STYLES) + ", each an object")
    out = {}
    for key, _words in STYLES:
        own, tidy = styles.get(key) or {}, {}
        for k, v in own.items():
            ok = (k == "font" and isinstance(v, str) and v.strip() and not re.search(r"[;{}<>\\]", v)
                  or k == "size" and key in STYLE_SIZED and isinstance(v, str) and re.fullmatch(r"\d+(\.\d+)?(px|em)", v)
                  or k == "colour" and (_colour(v) or v in STYLE_ROLES)
                  or k in ("bold", "italic") and isinstance(v, bool)
                  or k == "caps" and v in ("none", "all", "small")
                  or k in ("before", "after") and isinstance(v, str) and re.fullmatch(r"\d+(\.\d+)?(px|em)", v)
                  or k == "line" and isinstance(v, (int, float)) and not isinstance(v, bool) and 0.5 <= v <= 4)
            if not ok:
                raise deck.DeckError(f"styles.{key}.{k}: {json.dumps(v)} is not a value it may have")
            tidy[k] = " ".join(v.split())[:300] if k == "font" else v.lower() if k == "colour" else v
        if tidy:
            out[key] = {k: tidy[k] for k in STYLE_KEYS if k in tidy}
    return out


def styles_css(data):
    """The theme's text styles as CSS rules (for the cascade's `styles` layer: over the theme, under the slide's own).
    Normal text's font, colour, weight, slant, capitals and line spacing are the slide's, which its text inherits (a
    box coloured or sized by hand passes its own on); its spacing is its paragraphs' and items'. The others' are their
    element's own."""
    try:
        styles = tidy_styles(data.get("styles"))  # (a draft's too: nothing that is not a value of a style reaches the CSS)
    except deck.DeckError:
        styles = {}
    rules = []
    for key, _words in STYLES:
        style = styles.get(key)
        if not isinstance(style, dict) or not style:
            continue
        look, space = [], []
        font = style.get("font")
        if isinstance(font, str) and font.strip():
            look.append(f"font-family: {STYLE_FONTS.get(font, font + ', var(--font)')}")
        if key in STYLE_SIZED and style.get("size"):
            # (a quote on the Statement layout keeps that layout's larger size: the layout sets --quote-scale)
            look.append(f"font-size: calc({style['size']} * var(--quote-scale, 1))" if key == "quote" else f"font-size: {style['size']}")
        colour = style.get("colour")
        if colour:
            look.append(f"color: {'var(--' + colour + ')' if colour in STYLE_ROLES else colour}")
        if isinstance(style.get("bold"), bool):
            look.append(f"font-weight: {700 if style['bold'] else 400}")
        if isinstance(style.get("italic"), bool):
            look.append(f"font-style: {'italic' if style['italic'] else 'normal'}")
        caps = style.get("caps")
        if caps in ("none", "all", "small"):
            look.append({"none": "text-transform: none; font-variant-caps: normal", "all": "text-transform: uppercase; font-variant-caps: normal",
                         "small": "text-transform: none; font-variant-caps: small-caps"}[caps])
        if isinstance(style.get("line"), (int, float)) and not isinstance(style.get("line"), bool):
            look.append(f"line-height: {float(style['line']):g}")
        for k, prop in (("before", "margin-top"), ("after", "margin-bottom")):
            if style.get(k):
                space.append(f"{prop}: {style[k]}")
        on = f".reveal .slides section {STYLE_ON[key]}"
        if key == "normal":
            if look:
                rules.append(f".reveal .slides section {{ {'; '.join(look)}; }}")
            if space:
                rules.append(f"{on} {{ {'; '.join(space)}; }}")
        elif look or space:
            rules.append(f"{on} {{ {'; '.join(look + space)}; }}")
    return "/* text styles */\n" + "\n".join(rules) if rules else ""


def tidy_theme(data, name):
    """A theme's data as it may be written, or DeckError saying what is wrong."""
    if not isinstance(data, dict):
        raise deck.DeckError("a theme is an object")
    out = {"name": name, "label": " ".join(str(data.get("label") or name).split())[:60]}
    if data.get("based_on"):
        out["based_on"] = str(data["based_on"])[:80]
    extends = data.get("extends") or ""
    if extends:
        if not isinstance(extends, str) or not NAME.match(extends) or extends == name:
            raise deck.DeckError("extends: the name of another theme")
        out["extends"] = extends
    # One palette per theme: light and dark are themes of their own.
    palette = data.get("palette")
    if palette is not None or not extends:
        if not isinstance(palette, dict):
            raise deck.DeckError("palette: an object of colours")
        bad = [r for r, v in palette.items() if r not in ROLES or not _colour(v)]
        if bad:
            raise deck.DeckError(f"palette: {', '.join(bad)} must be roles ({', '.join(ROLES)}) with colours as #rrggbb")
        out["palette"] = {r: palette[r].lower() for r in ROLES if r in palette}
    out["scheme"] = scheme_of(data)
    code = data.get("code") or {}
    if not isinstance(code, dict):
        raise deck.DeckError("code: the colours of code blocks, by role")
    bad = [r for r, c in code.items() if r not in CODE_ROLES or not _colour(c)]
    if bad:
        raise deck.DeckError(f"code: {', '.join(bad)} must be roles ({', '.join(CODE_ROLES)}) with colours as #rrggbb")
    if code:
        out["code"] = {r: code[r].lower() for r in CODE_ROLES if r in code}
    kinds = data.get("type") or {}
    if not isinstance(kinds, dict):
        raise deck.DeckError("type: an object")
    out["type"] = {k: kinds[k] for k in TYPE_KEYS if k in kinds}
    bad = [k for k, v in out["type"].items() if not _length(v)]
    steps = kinds.get("steps") or {}
    if not isinstance(steps, dict) or any(k not in STEPS or not isinstance(v, (int, float)) or not 0.2 <= v <= 5 for k, v in steps.items()):
        bad.append("steps")
    if bad:
        raise deck.DeckError(f"type: {', '.join(bad)} must be lengths like 29px or 1.4em (steps: numbers from 0.2 to 5)")
    out["type"]["steps"] = {k: float(steps[k]) for k in STEPS if k in steps}
    fonts = data.get("fonts") or {}
    if not isinstance(fonts, dict) or any(not isinstance(v, str) or re.search(r"[;{}<>\\]", v) for v in fonts.values()):
        raise deck.DeckError("fonts: font lists as text, without ; { } < >")
    out["fonts"] = {k: " ".join(fonts[k].split())[:300] for k in ("sans", "serif", "mono") if k in fonts}
    for k in ("body", "heading"):  # ("sans", "serif", or a font list of its own)
        if fonts.get(k, "").strip():
            out["fonts"][k] = " ".join(fonts[k].split())[:300]
    styles = tidy_styles(data.get("styles"))
    if styles:
        out["styles"] = styles
    footer = data.get("footer") or {}
    if not isinstance(footer, dict) or any(not isinstance(v, str) or len(v) > 200 for v in footer.values()):
        raise deck.DeckError("footer: three slots of text")
    out["footer"] = {k: footer.get(k, "") for k in SLOTS}
    out["header"] = "none" if data.get("header") == "none" else "chapters"
    out["frame"] = bool(data.get("frame"))
    logos = data.get("logos") or {}
    if not isinstance(logos, dict) or any(k not in ("light", "dark") or not isinstance(v, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", v) for k, v in logos.items()):
        raise deck.DeckError("logos: file names for light and dark backgrounds")
    out["logos"] = dict(logos)
    if extends:
        # A theme that extends another keeps only what it says itself; the rest comes from there.
        out = {k: v for k, v in out.items() if k in data or k in ("name", "label", "extends", "scheme")}
    return out


# A slot's proportional box (the layout editor's, "box": [x, y, w, h]): fractions of the room inside the theme's
# margins, an inner edge keeping half the theme's gap (theme/deck.js proportional()). Its px box (x, y, w, h, what the
# overlay, the library page's pictures and slides without areas read) is worked out for the default margins and gap.
PADS = {"top": 36, "right": 64, "bottom": 36, "left": 64, "gap": 48}


def box_px(box, width=W):
    """The px box {x, y, w, h} of a proportional box at the default margins and gap (deck.js proportional's sum), on a
    slide `width` px wide (1280; narrower at another size of the presentation's: deck.SIZES)."""
    def side(pad, size, at, length):
        near, far = 0.001 < at < 0.999, 0.001 < at + length < 0.999
        start = PADS[pad] + size * at + (PADS["gap"] / 2 if near else 0)
        return start, size * length - (PADS["gap"] / 2 if near else 0) - (PADS["gap"] / 2 if far else 0)
    x, w = side("left", width - PADS["left"] - PADS["right"], box[0], box[2])
    y, h = side("top", H - PADS["top"] - PADS["bottom"], box[1], box[3])
    return {"x": round(x), "y": round(y), "w": max(8, round(w)), "h": max(8, round(h))}


def tidy_box(value, where):
    """A proportional box: four numbers, each kept to four decimals; a little beyond the room is allowed (into the margins)."""
    try:
        box = [round(float(v), 4) for v in value]
    except (TypeError, ValueError):
        raise deck.DeckError(f"{where}: box is four fractions, x, y, w and h")
    if len(box) != 4 or not all(-0.5 <= v <= 1.5 for v in box) or box[2] <= 0 or box[3] <= 0:
        raise deck.DeckError(f"{where}: box is four fractions, x, y, w and h, of the room inside the margins")
    return box


def tidy_layout(data, name):
    """A layout's data as it is used, its areas numbered in the order given (written without the numbers: save)."""
    if not isinstance(data, dict):
        raise deck.DeckError("a layout is an object")
    out = {"name": name, "label": " ".join(str(data.get("label") or name).split())[:60]}
    if data.get("based_on"):
        out["based_on"] = str(data["based_on"])[:80]
    slots = []
    for n, s in enumerate(data.get("slots") or [], 1):
        if not isinstance(s, dict):
            raise deck.DeckError(f"area {n}: an object with its box")
        part = tidy_box(s["box"], f"area {n}") if s.get("box") is not None else None
        try:
            box = box_px(part) if part else {k: round(float(s.get(k, 0))) for k in ("x", "y", "w", "h")}
            box = {k: max(0, min(W if k in ("x", "w") else H, v)) for k, v in box.items()}
        except (TypeError, ValueError):
            raise deck.DeckError(f"area {n}: x, y, w and h are numbers of slide pixels")
        box["w"], box["h"] = max(8, min(box["w"], W - box["x"])), max(8, min(box["h"], H - box["y"]))
        slots.append({"name": str(n), **box, **({"box": part} if part else {}), **({"default": s["default"]} if s.get("default") in deck.DEFAULTS else {}),
                      **({"continues": str(s["continues"])} if s.get("continues") else {})})
    for s in slots:  # (what runs over goes on in another area of the layout, or nowhere)
        if s.get("continues") == s["name"] or s.get("continues") not in {o["name"] for o in slots}:
            s.pop("continues", None)
    out["slots"] = slots
    out["positioned"] = bool(data.get("positioned"))
    for part in FRAME:  # whether (and, positioned, where) the header and footer show: true, false or a box
        value = data.get(part)
        if isinstance(value, bool):
            out[part] = value
        elif isinstance(value, dict):
            box = _frame_box(value)
            if not box:
                raise deck.DeckError(f"{part}: true, false, or a box with x, y, w and h in slide pixels")
            out[part] = box
        elif value is not None:
            raise deck.DeckError(f"{part}: true, false, or a box with x, y, w and h in slide pixels")
    css = data.get("css") or []
    css = css.splitlines() if isinstance(css, str) else css
    if not isinstance(css, list) or any(not isinstance(line, str) or "</" in line for line in css):
        raise deck.DeckError("css: lines of CSS")
    out["css"] = css
    return out


def save(kind, name, data, css=None):
    """Writes a theme's or layout's data (and a theme's own CSS); a built-in is customised first. Returns the files written."""
    check_kind(kind)
    check_name(name)
    mine = _need_library(kind)
    written = []
    if not os.path.exists(path_in(mine, kind, name)) and os.path.exists(path_in(tool_dir(kind), kind, name)):
        written += fork(kind, name)
    old = _read_json(data_path(mine, kind, name)) or {}
    data = {**data, "based_on": data.get("based_on") or old.get("based_on") or ""}
    if kind == "theme" and data.get("extends"):
        # The editor shows a theme as it draws, what it extends filled in; only what differs is written.
        parent = effective(data["extends"])
        data = {k: v for k, v in data.items() if k in ("label", "based_on", "extends", "scheme", "palette") or parent.get(k) != v}
    tidy = tidy_theme(data, name) if kind == "theme" else tidy_layout(data, name)
    _write_json(data_path(mine, kind, name), deck.areas_unnumbered(tidy) if kind == "layout" else tidy)
    written.append(data_path(mine, kind, name))
    if kind == "theme" and isinstance(css, str):
        if "</" in css:
            raise deck.DeckError("theme.css: CSS only")
        path = os.path.join(mine, name, "theme.css")
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            f.write(css if css.endswith("\n") or not css else css + "\n")
        written.append(path)
    if kind == "theme":
        written += typefaces.carry(named_fonts(effective(name)))  # (a font of your own folder it starts using: into the library's fonts/)
    return written


def carry_talk_fonts(theme):
    """A presentation's "theme" ({"name", and what it changes}) as it is set: the fonts of your own folder it names that
    the library does not hold, copied into the library's fonts/ (app/backend/fonts.py carry). Returns the files written."""
    if not isinstance(theme, dict):
        return []
    named = named_fonts(theme)
    if isinstance(theme.get("name"), str) and theme["name"]:
        try:
            named = named_fonts(effective(ALIASES.get(theme["name"], theme["name"]))) + named
        except (deck.DeckError, OSError):
            pass  # (a theme not there draws as the default; its fonts are none of your folder's)
    return typefaces.carry(named)


def font_users(family):
    """What in the open library still uses a font (the Fonts window's Remove asks first): ["the theme X", "the presentation
    Y", "the slide topic/name"], the themes of the library that name it, the presentations whose theme does, and the
    slides whose own style names it (font-family)."""
    want, out = typefaces.fontfile.key(family), []
    mine = library_dir("theme")
    for name in names("theme") if mine else []:
        if os.path.isdir(os.path.join(mine, name)):
            try:
                if want in {typefaces.fontfile.key(n) for n in named_fonts(effective(name))}:
                    out.append(f"the theme {effective(name).get('label') or name}")
            except (deck.DeckError, OSError, ValueError):
                continue
    for talk, manifest in deck.manifests():
        if want in {typefaces.fontfile.key(n) for n in named_fonts(manifest.get("theme") if isinstance(manifest.get("theme"), dict) else {})}:
            out.append(f"the presentation {talk}")
    for where, dirs, files in os.walk(deck.slides_dir()):
        dirs[:] = [d for d in dirs if d not in ("assets", ".cache")]
        for file in files:
            if file.endswith(".html"):
                try:
                    with open(os.path.join(where, file), encoding="utf-8") as f:
                        text = f.read()
                except (OSError, UnicodeDecodeError):
                    continue
                if want in {typefaces.fontfile.key(n) for n in slide_fonts(text)}:
                    out.append("the slide " + os.path.relpath(where, deck.slides_dir()).replace(os.sep, "/"))
    return out


def set_footer(name, slot, text):
    """One slot of a theme's footer, from the editor's "Use for the theme…" (editor/footer.js): the
    other two kept as the theme draws them; a built-in is customised first. Returns the files written."""
    check_name(name)
    if slot not in SLOTS or not isinstance(text, str) or len(text) > 200:
        raise deck.DeckError("a footer slot is left, center or right, with at most 200 characters of text")
    mine = _need_library("theme")
    written = []
    if not os.path.exists(path_in(mine, "theme", name)):
        if not os.path.exists(path_in(tool_dir("theme"), "theme", name)):
            raise deck.DeckError(f"there is no theme '{name}'")
        written += fork("theme", name)
    path = data_path(mine, "theme", name)
    own = _read_json(path)
    if own is None:
        raise deck.DeckError(f"themes/{name} in the library does not parse")
    drawn = effective(name).get("footer") or {}
    footer = {k: str(drawn.get(k, "")) for k in SLOTS}
    footer[slot] = text
    _write_json(path, tidy_theme({**own, "footer": footer}, name))
    written.append(path)
    return written


def save_file(name, role, wanted, chunks):
    """A logo (role "light" or "dark") or a font file dropped into a library theme's folder. Returns the files written."""
    mine = _need_library("theme")
    written = []
    if not os.path.exists(path_in(mine, "theme", name)):
        written += fork("theme", name) if os.path.exists(path_in(tool_dir("theme"), "theme", name)) else []
    if not os.path.isdir(path_in(mine, "theme", name)):
        raise deck.DeckError(f"the library has no theme '{name}'")
    base = os.path.basename(str(wanted or "").replace("\\", "/"))
    stem, ext = os.path.splitext(base)
    ext = ext.lower()
    stem = re.sub(r"[^A-Za-z0-9._-]+", "-", stem).strip("-.") or "file"
    if role == "font":
        if ext not in FONT_FILES:
            raise deck.DeckError(f"a font file is one of {', '.join(FONT_FILES)}")
        target = os.path.join(mine, name, "fonts", stem + ext)
    elif role in ("light", "dark"):
        if ext not in LOGO_FILES:
            raise deck.DeckError(f"a logo is one of {', '.join(LOGO_FILES)}")
        target = os.path.join(mine, name, f"logo-{role}-{stem}{ext}")
    else:
        raise deck.DeckError("say light, dark or font")
    os.makedirs(os.path.dirname(target), exist_ok=True)
    size = 0
    with open(target + ".part", "wb") as f:
        for chunk in chunks:
            size += len(chunk)
            if size > 5 * 1024 * 1024:
                raise deck.DeckError("a logo or font is at most 5 MB")
            f.write(chunk)
    os.replace(target + ".part", target)
    written.append(target)
    if role in ("light", "dark"):
        path = data_path(mine, "theme", name)
        data = _read_json(path) or {}
        data.setdefault("logos", {})[role] = os.path.basename(target)
        _write_json(path, data)
        written.append(path)
    return written


def fonts_of(name):
    """The font files in a theme's folder, as (family, file relative to the folder)."""
    return [(family, file) for family, file, _owner, _where in _fonts_in(name)]


def _fonts_in(name):
    """The font files of a theme and of what it extends, as (family, file, whose folder, the folder)."""
    try:
        links = chain(name)
    except deck.DeckError:
        return []
    out, seen = [], set()
    for owner, _data, where in links:
        top = os.path.join(where, "fonts")
        if os.path.isdir(top):
            for f in sorted(os.listdir(top)):
                if f.lower().endswith(FONT_FILES) and f not in seen:
                    seen.add(f)
                    out.append((os.path.splitext(f)[0], "fonts/" + f, owner, where))
    return out


def _find(links, file):
    """(whose folder, the folder) of the nearest theme in the chain that has the file, or None."""
    return next(((owner, where) for owner, _d, where in links if os.path.isfile(os.path.join(where, file))), None)


FONT_TYPES = {".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf"}


def named_fonts(data):
    """The families a theme's font lists name (fonts.sans, serif, mono, and heading and body where they are lists), in order."""
    fonts = data.get("fonts") or {}
    lists = [fonts[k] for k in ("sans", "serif", "mono", "heading", "body") if isinstance(fonts.get(k), str) and fonts[k] not in ("sans", "serif")]
    return list(dict.fromkeys(name for text in lists for name in typefaces.fontfile.families(text)))


def asked_fonts(data):
    """The keys (fontfile.key) of the families a theme asks for outright: named first in one of its font lists, or right
    after the font they stand in for ("Arial", "Liberation Sans"); a family further down a list is a fallback."""
    fonts = data.get("fonts") or {}
    out = set()
    for k in ("sans", "serif", "mono", "heading", "body"):
        if isinstance(fonts.get(k), str) and fonts[k] not in ("sans", "serif"):
            names = typefaces.fontfile.families(fonts[k])
            out |= {typefaces.fontfile.key(name) for i, name in enumerate(names)
                    if i == 0 or typefaces.fontfile.key(typefaces.stand_in(names[i - 1])) == typefaces.fontfile.key(name)}
    return out


def browser_faces(found):
    """One file a face (weight and style) for the browser, of a family's files (fonts.files_of): where a face has a WOFF2
    and another file (a WOFF or TrueType kept beside it for a PowerPoint export to unpack: pptx_out.embed_fonts), the
    WOFF2, then WOFF, TrueType, OpenType; so a face is declared once and an exported file carries it once."""
    order = list(FONT_TYPES)
    rank = lambda f: order.index(os.path.splitext(f["file"])[1].lower()) if os.path.splitext(f["file"])[1].lower() in order else len(order)  # noqa: E731
    faces = {}
    for f in sorted(found, key=rank):
        faces.setdefault((f["weight"], f["style"]), f)
    return [f for f in found if faces.get((f["weight"], f["style"])) is f]


def library_font_faces(data, inline=False):
    """@font-face rules for the families the theme names that the library's fonts/ folder holds, else that come with the
    tool where the theme asks for them (asked_fonts: not a fallback further down a list, which would put a font that is
    seldom drawn into every exported file), each under the name the theme spells it with (app/backend/fonts.py); served
    from /theme/looks/fonts/<file>, or inside the CSS (`inline`)."""
    out, asked = [], asked_fonts(data)
    for family in named_fonts(data):
        found = typefaces.files_of(family)
        if found and os.path.dirname(found[0]["path"]) == typefaces.SHIPPED and typefaces.fontfile.key(family) not in asked:
            continue
        out += _face_rules(family, found, inline)
    return out


def _face_rules(family, found, inline):
    """A family's @font-face rules, one a face (browser_faces), under the name it is spelt with; inside the CSS (`inline`)."""
    out = []
    for f in browser_faces(found):
        if inline:
            with open(f["path"], "rb") as fh:
                src = f"url(data:{FONT_TYPES.get(os.path.splitext(f['file'])[1].lower(), 'application/octet-stream')};base64,{base64.b64encode(fh.read()).decode()})"
        else:
            src = f'url("/theme/looks/fonts/{urllib.parse.quote(f["file"])}")'
        out.append(f"@font-face {{ font-family: {_string(family)}; src: {src}; font-weight: {f['weight']}; font-style: {f['style']}; font-display: block; }}")
    return out


# A slide's own font (manual formatting, format/SPEC.md): font-family in a style, its value a font list ('Lato' quoted).
SAID_FONT = re.compile(r"font-family\s*:\s*([^;\"'}>]*(?:[\"'][^\"']*[\"'][^;\"'}>]*)*)", re.I)


def slide_fonts(text):
    """The families the slides' own styles name (font-family), in order, once each."""
    found = [name for m in SAID_FONT.finditer(str(text or "").replace("&quot;", '"')) for name in typefaces.fontfile.families(m.group(1))]
    return list(dict.fromkeys(found))


def slide_font_faces(families, inline=False):
    """@font-face rules for families a slide names itself that the library's fonts/, your fonts folder or the tool has
    (an installed one needs none): served as /theme/looks/fonts.css?names=A|B (theme/deck.js asks for the ones its
    slides name), or inside an exported file's CSS (`inline`: only the fonts its slides name, so a file carries no other)."""
    out = []
    for family in list(dict.fromkeys(families))[:40]:
        if isinstance(family, str) and family.strip():
            out += _face_rules(family.strip(), typefaces.files_of(family.strip()), inline)
    return out


# ---------------------------------------------------------------- CSS

def _string(text):
    return '"' + str(text).replace("\\", "\\\\").replace('"', '\\"').replace("\n", " ") + '"'


def _url(where, name, file, inline):
    if inline:
        path = os.path.join(where, file)
        kind = mimetypes.guess_type(path)[0] or ("font/woff2" if file.endswith(".woff2") else "application/octet-stream")
        with open(path, "rb") as f:
            return f"url(data:{kind};base64,{base64.b64encode(f.read()).decode()})"
    return f'url("/theme/looks/theme/{name}/{file}")'


def _small_picture(path):
    """A picture of the theme's (a logo) small enough to go inside the CSS on the served pages too."""
    return path.lower().endswith(LOGO_FILES) and os.path.getsize(path) <= 64 * 1024


SPACED = {".reveal .slides section": ("p", "li", "table"), ".reveal p": ("p",), ".reveal li": ("li",), ".reveal h2": ("heading",),
          ".reveal h1, .reveal h2, .reveal h3, .reveal h4": ("heading",), ".reveal table": ("table",),
          ".reveal th, .reveal td": ("table",)}  # (a rule's whole selector: the text it spaces; a table's cells: their line height)


def spacing(name):
    """How a theme spaces text where a slide says nothing, as deck.css and the theme's CSS (what it extends first) say it
    in their plain rules (SPACED; a rule for a kind of slide, a layout's or a slide's own are not looked at): {"p" |
    "li" | "heading" | "table": {"line": its line height over its size, "before", "after": (a number, "em" or "px")}}
    (a table's: its cells' line height). An estimate, for a converter without a browser (and for telling a measured
    spacing from the theme's); spaced_px() in px."""
    out = {k: {"line": 1.35, "before": (0.0, "px"), "after": (0.0, "px")} for k in ("p", "li", "heading", "table")}
    # (a table's also its text's size, in em of the slide's, and its cells' padding: top, right, bottom, left)
    out["table"].update(size=0.85, pad=[(0.25, "em"), (0.7, "em"), (0.25, "em"), (0.7, "em")])
    texts = []
    try:
        with open(os.path.join(deck.APP, "theme", "deck.css"), encoding="utf-8") as f:
            texts.append(f.read())
        links = chain(name)
    except (OSError, deck.DeckError):
        links = chain(DEFAULT_THEME)
    for _owner, _data, where in reversed(links):
        try:
            with open(os.path.join(where, "theme.css"), encoding="utf-8") as f:
                texts.append(f.read())
        except OSError:
            pass
    length = lambda v: (float(v[:-2]), v[-2:]) if re.fullmatch(r"-?[\d.]+(em|px)", v) else (0.0, "px") if v in ("0", "auto") else None  # noqa: E731
    for text in texts:
        for selector, body in re.findall(r"([^{}]+)\{([^{}]*)\}", re.sub(r"/\*.*?\*/", "", text, flags=re.S)):
            kinds = SPACED.get(" ".join(selector.split()))
            said = {k.strip().lower(): v.strip() for k, _, v in (d.partition(":") for d in body.split(";")) if v.strip()}
            for kind in kinds or ():
                line = said.get("line-height", "")
                if re.fullmatch(r"[\d.]+", line):
                    out[kind]["line"] = float(line)
                parts = [length(v) for v in said.get("margin", "").split()]
                if parts and None not in parts:
                    out[kind]["before"], out[kind]["after"] = parts[0], parts[2 if len(parts) > 2 else 0]
                for side in ("top", "bottom"):
                    if length(said.get(f"margin-{side}", "x")):
                        out[kind]["before" if side == "top" else "after"] = length(said[f"margin-{side}"])
                if kind == "table":
                    size = said.get("font-size", "")
                    if selector.strip().endswith("table") and re.fullmatch(r"[\d.]+em", size):
                        out["table"]["size"] = float(size[:-2])
                    pads = [length(v) for v in said.get("padding", "").split()]
                    if pads and None not in pads and len(pads) <= 4:
                        out["table"]["pad"] = [pads[i] for i in ((0, 0, 0, 0), (0, 1, 0, 1), (0, 1, 2, 1), (0, 1, 2, 3))[len(pads) - 1]]
                    for k, side in enumerate(("top", "right", "bottom", "left")):
                        if length(said.get(f"padding-{side}", "x")):
                            out["table"]["pad"][k] = length(said[f"padding-{side}"])
    return out


def mark_colour(name):
    """The colour a theme draws list marks in, as deck.css and the theme's CSS (what it extends first) say it: the
    --mark it sets on .reveal or its lists (deck.css draws marks in var(--mark, var(--accent))), or, in an older theme,
    its own `.reveal li::marker` colour: a role ("accent"), a #rrggbb, or "" for the item's own colour (currentColor,
    inherit)."""
    found = "accent"  # (deck.css's, without --mark)
    lists = {".reveal", ".reveal ul", ".reveal ol", ".reveal li", ".reveal ul, .reveal ol", ".reveal :is(ul, ol)"}
    texts = []
    try:
        with open(os.path.join(deck.APP, "theme", "deck.css"), encoding="utf-8") as f:
            texts.append(f.read())
        links = chain(name)
    except (OSError, deck.DeckError):
        links = chain(DEFAULT_THEME)
    for _owner, _data, where in reversed(links):
        try:
            with open(os.path.join(where, "theme.css"), encoding="utf-8") as f:
                texts.append(f.read())
        except OSError:
            pass
    for text in texts:
        for selector, body in re.findall(r"([^{}]+)\{([^{}]*)\}", re.sub(r"/\*.*?\*/", "", text, flags=re.S)):
            selector = " ".join(selector.split())
            said = (re.search(r"(?:^|;)\s*--mark\s*:\s*([^;]+)", body) if selector in lists
                    else re.search(r"(?:^|;)\s*color\s*:\s*([^;]+)", body) if selector == ".reveal li::marker" else None)
            if said:
                value = said.group(1).strip().lower()
                role = re.fullmatch(r"var\(--([a-z]+)(?:\s*,[^)]*)?\)+", value)  # (deck.css's own var(--mark, var(--accent)): the accent)
                role = re.fullmatch(r"var\(--mark,\s*var\(--([a-z]+)\)\)", value) or role
                found = role.group(1) if role else value if re.fullmatch(r"#[0-9a-f]{6}", value) else ""
    return found


def cell_pad_px(rule, size):
    """spacing()'s table rule: its cells' padding (top, right, bottom, left) in px for cells of text `size` px."""
    return tuple(round(v[0] * size if v[1] == "em" else v[0], 2) for v in rule.get("pad") or [(0.25, "em"), (0.7, "em")] * 2)


def text_sizes(name):
    """A theme's text sizes in px: {"base", "h1", "h2", "h3", "h4"} (its type, else deck.css's: 34 px, headings in em of it)."""
    kind = effective(name).get("type") or {}
    px = lambda value, default: float(m.group(1)) if (m := re.match(r"\s*(-?[\d.]+)\s*(px)?\s*$", str(value or ""))) else default  # noqa: E731
    base = px(kind.get("base"), 34)
    sizes = {"base": base}
    for tag, default in (("h1", "2.3em"), ("h2", "1.45em"), ("h3", "1.12em"), ("h4", "1em")):
        value = str(kind.get(tag) or default)
        sizes[tag] = float(value[:-2]) * base if value.endswith("em") else px(value, base)
    return sizes


def spaced_px(rule, size):
    """One kind of spacing(): (line, before px, after px) for text `size` px."""
    px = lambda v: v[0] * size if v[1] == "em" else v[0]  # noqa: E731
    return rule["line"], px(rule["before"]), px(rule["after"])


_ORDER = []


def layer_order():
    """The cascade's layers, lowest first, as deck.css names them once in its first @layer statement (the one place the
    order is written): vendor, app, theme, styles, manual."""
    if not _ORDER:
        with open(os.path.join(deck.APP, "theme", "deck.css"), encoding="utf-8") as f:
            found = re.search(r"^@layer\s+([a-z][a-z, ]*);", f.read(), re.M)
        _ORDER.extend(part.strip() for part in found.group(1).split(","))
    return tuple(_ORDER)


def layered(layer, css):
    """CSS put in one of the cascade's layers (layer_order). Every stylesheet a slide is drawn with is in one: deck.css
    and references.css say theirs inside, the rest come through here (the served pages, ?layer= on a vendor file, and
    the one-file export alike), so a user's theme.css stays a plain file and is put in `theme` as it is read."""
    if layer not in layer_order():
        raise ValueError("no such layer: " + layer)
    css = re.sub(r"^\s*@charset\s+[^;]*;", "", css)  # (allowed only first in a file)
    return f"@layer {layer} {{\n{css}\n}} /* {layer} */\n" if css.strip() else ""


def theme_css(name, inline=False, draft=None):
    """A theme's whole CSS: its fonts, its values as custom properties, then its theme.css, in the cascade's `theme`
    layer; then its text styles in `styles` (styles_css). `inline` puts the files it names into the CSS (for ./slide
    export); `draft` is the theme editor's unsaved {"data", "css"} to show instead."""
    try:
        links = chain(name)
        missing = ""
    except deck.DeckError:
        # A theme that is gone (deleted, or never there): the talk is drawn in the generic one, and says so in its CSS.
        links = chain(DEFAULT_THEME)
        missing, draft = f"/* there is no theme '{name}': the {DEFAULT_THEME} theme is used */\n", None
    name = links[0][0]
    data = merged(links)
    own = None
    if draft:
        # The editor's draft is the theme as it draws (what it extends filled in).
        data, own = {**data, **(draft.get("data") or {})}, draft.get("css")
    parts = []
    for family, file, owner, where in _fonts_in(name):
        parts.append(f"@font-face {{ font-family: {_string(family)}; src: {_url(where, owner, file, inline)}; font-display: block; }}")
    parts += library_font_faces(data, inline)
    values = {}
    fonts = data.get("fonts") or {}
    for key, var in (("sans", "--font"), ("serif", "--serif"), ("mono", "--mono")):
        if fonts.get(key):
            values[var] = fonts[key]
    # Body and heading: "serif", "sans" (the default) or a font list of their own, the sans-serif list after it.
    for key in ("body", "heading"):
        role = fonts.get(key) or "sans"
        values[f"--font-{key}"] = "var(--serif)" if role == "serif" else "var(--font)" if role == "sans" else f"{role}, var(--font)"
    kinds = data.get("type") or {}
    for key in TYPE_KEYS:
        if kinds.get(key):
            values[f"--type-{key}"] = kinds[key]
    for key, value in (kinds.get("steps") or {}).items():
        values[f"--size-{key}"] = f"{float(value):g}em"
    footer = data.get("footer") or {}
    for slot in SLOTS:
        values[f"--deck-footer-{slot}"] = _string(footer.get(slot, ""))
    values["--deck-header"] = _string(data.get("header") or "chapters")
    values["--deck-frame"] = "1" if data.get("frame") else "0"
    for mode in ("light", "dark"):
        logo = (data.get("logos") or {}).get(mode)
        found = logo and _find(links, logo)
        if found:
            # A logo (small) is inside the CSS on the served pages too, as in an exported file: the browser
            # draws an SVG fetched by its address and one inside the page a hair apart when they are scaled,
            # and the tool and an export must draw the same pixels (viewer-check).
            values[f"--logo-{mode}"] = _url(found[1], found[0], logo, inline or _small_picture(os.path.join(found[1], logo)))
    scheme = scheme_of(data)
    values["--theme-scheme"] = scheme
    roles = lambda palette, code_palette: "; ".join([f"--{role}: {palette[role]}" for role in ROLES if role in palette]  # noqa: E731
                                                    + [f"--code-{role}: {code_palette[role]}" for role in CODE_ROLES if role in code_palette]) or "--theme: 1"
    parts.append(":root { " + "; ".join(f"{k}: {v}" for k, v in values.items()) + "; " + roles(palette_of(data), code_of(data)) + "; }")
    parts.append(code_styles_css())
    # Its own CSS after that of what it extends, each with the files it names from its own folder.
    # A library's copy of a built-in layout gets the theme's rules for that layout too.
    alike = copies()
    pieces = []
    for owner, _own_data, where in reversed(links):
        if owner == name and own is not None:
            text = own
        else:
            try:
                with open(os.path.join(where, "theme.css"), encoding="utf-8") as f:
                    text = f.read()
            except OSError:
                text = ""
        # A file the theme's CSS names beside it (a picture, say) is served from the theme's folder, or put inside.
        text = re.sub(r"""url\(\s*["']?(?!data:|https?:|/)([A-Za-z0-9][A-Za-z0-9._/-]*)["']?\s*\)""",
                      lambda m, where=where, owner=owner: _url(where, owner, m.group(1), inline or _small_picture(os.path.join(where, m.group(1))))
                      if os.path.isfile(os.path.join(where, m.group(1))) else m.group(0), text)
        if text.strip():
            pieces.append(f"/* theme {owner}: theme.css */\n" + swap_classes(text, alike))
    parts.append("\n".join(pieces) or f"/* theme {name}: theme.css */\n")
    return missing + layered("theme", "\n".join(parts)) + layered("styles", styles_css(data))


CODE_FALLBACK = {"title": "string", "type": "string", "builtin": "string", "variable": "string", "meta": "comment", "number": "text", "class": "title", "code": "keyword"}


def complete_code(palette):
    """A code palette with every role, the missing ones as their fallbacks say (so that a style
    named for one block never shows a colour of the theme's for a role it does not give)."""
    out = {r: palette[r] for r in CODE_ROLES if r in (palette or {})}
    if not out:
        return out
    out.setdefault("background", CODE_STYLES["monokai"]["background"])
    out.setdefault("text", CODE_STYLES["monokai"]["text"])
    for role in ("keyword", "string", "attribute", "comment"):
        out.setdefault(role, out["text"])
    for role in ("title", "type", "builtin", "variable", "meta", "number", "class", "code"):
        out.setdefault(role, out[CODE_FALLBACK[role]])
    return out


def code_styles_css():
    """The named highlight styles a slide may give one code block (class="code-style-<name>" on its <pre>)."""
    return "\n".join(f".reveal pre.code-style-{name} {{ " + "; ".join(f"--code-{r}: {c}" for r, c in complete_code(roles).items()) + "; }"
                     for name, roles in CODE_STYLES.items())


# A selector's `section` with its classes and :is() lists, as the layouts and themes write them
# (`section.title`, `section:is(.title, .section)`); not the class .section.
SECTION_SELECTOR = re.compile(r"(?<![\w.-])section((?:\.[A-Za-z0-9_-]+|:is\([^()]*\))+)")
SECTION_PART = re.compile(r"\.[A-Za-z0-9_-]+|:is\([^()]*\)")


def swap_classes(css, swap):
    """CSS with the layout classes in its `section` selectors swapped, as {class: [classes]}:
    {"two-col": ["mine"]} renames, {"title": ["title", "my-title"]} makes a rule for the
    title layout one for a copy of it as well."""
    if not swap:
        return css

    def compound(m):
        out = []
        for part in SECTION_PART.findall(m.group(1)):
            if part.startswith(":is("):
                items = []
                for item in (i.strip() for i in part[4:-1].split(",")):
                    first, dot, more = item[1:].partition(".")  # (".statement.bg-accent" too)
                    items += [f".{c}{dot}{more}" for c in swap[first]] if first in swap and item.startswith(".") else [item]
                out.append(":is(" + ", ".join(items) + ")")
            elif part[1:] in swap:
                to = swap[part[1:]]
                out.append("." + to[0] if len(to) == 1 else ":is(" + ", ".join("." + c for c in to) + ")")
            else:
                out.append(part)
        return "section" + "".join(out)
    return SECTION_SELECTOR.sub(compound, css)


def base_of(data):
    """The built-in layout a library's layout was duplicated from ("based_on": "title@abc1234"),
    or None: a layout of its own, or a customised built-in (which has the built-in's name)."""
    base = str(data.get("based_on") or "").split("@")[0]
    if not base or base == data.get("name") or not NAME.match(base) or not os.path.isfile(data_path(tool_dir("layout"), "layout", base)):
        return None
    return base


def copies():
    """{built-in layout: [the library's copies of it]}: a copy looks like what it was copied from
    in every theme (the theme's rules for the one are made rules for the others too)."""
    out = {}
    for name in _names(library_dir("layout"), "layout"):
        if os.path.isfile(data_path(tool_dir("layout"), "layout", name)):
            continue
        data = _read_json(data_path(library_dir("layout"), "layout", name)) or {}
        base = base_of({**data, "name": name})
        if base:
            out.setdefault(base, [base]).append(name)
    return out


FRAME = ("header", "footer")


def _frame_box(value):
    """A header's or footer's box {x, y, w, h} in slide pixels, kept on the slide, or None."""
    try:
        box = {k: round(float(value[k])) for k in ("x", "y", "w", "h")}
    except (KeyError, TypeError, ValueError):
        return None
    box["x"], box["y"] = max(0, min(W - 8, box["x"])), max(0, min(H - 8, box["y"]))
    box["w"], box["h"] = max(8, min(box["w"], W - box["x"])), max(8, min(box["h"], H - box["y"]))
    return box


def frame_of(data):
    """Whether a layout shows the header (the section bar) and the footer, and where: {"header": …, "footer": …},
    each True (where the theme puts it), False (off on slides in this layout) or a box {x, y, w, h} (there).
    The layout's file says it with "header" and "footer"; one that says nothing (a copy made before layouts
    said it, or a customised built-in) takes it from the built-in layout of its name or the one it was copied
    from, else both are shown. The theme still decides how they look; a slide may say otherwise for itself
    (data-header, data-footer: "none" or "show")."""
    out, built_in = {}, None
    for part in FRAME:
        value = data.get(part)
        if value is None:
            if built_in is None:
                base = base_of(data) or data.get("name")
                path = data_path(tool_dir("layout"), "layout", base) if base and NAME.match(str(base)) else None
                built_in = (_read_json(path) or {}) if path and os.path.isfile(path) else {}
            value = built_in.get(part, True)
        out[part] = (_frame_box(value) or True) if isinstance(value, dict) else bool(value)
    return out


def frame_css(name, data):
    """The CSS for where a layout shows the header and footer (frame_of): off unless the slide shows it itself
    (.show-header, .show-footer from data-header / data-footer="show"), or placed in its box."""
    frame, section = frame_of(data), f".reveal section.{name}"
    lines = []
    if frame["header"] is False:
        lines.append(f"{section}:not(.show-header) .chrome-chapters {{ display: none; }}")
    if frame["footer"] is False:
        # (a theme that keeps its own footer there, a logo say, sets --keep-footer: flex on those slides; a slide's
        # own "none" is deck.css's .no-footer, left to win)
        lines.append(f"{section}:not(.show-footer):not(.no-footer) .chrome-footer {{ display: var(--keep-footer, none); }}")
        lines.append(f"{section}:not(.show-footer) .chrome-rule {{ display: none; }}")
    for part, selector in (("header", ".chrome-chapters"), ("footer", ".chrome-footer")):
        b = frame[part]
        if isinstance(b, dict):
            lines.append(f"{section}.{name} {selector} {{ left: {across(b['x'])}; top: {b['y']}px; width: {across(b['w'])}; height: {b['h']}px; right: auto; bottom: auto; box-sizing: border-box; }}")
            if part == "footer":  # a theme's rule over the footer goes with it, just above
                lines.append(f"{section}.{name} .chrome-rule {{ left: {across(b['x'])}; width: {across(b['w'])}; right: auto; top: {max(0, b['y'] - 12)}px; bottom: auto; }}")
    return lines


def across(px):
    """A measure across a layout's 1280 px slide as CSS that follows the presentation's size: times --slide-x, the
    slide's width / 1280 (theme/deck.js; 1 at 16:9, so a 16:9 slide is drawn as before). The height is 720 at every size."""
    return f"calc({px}px * var(--slide-x, 1))"


def layout_css(data):
    """One layout's CSS: its own, or for a positioned layout one made from its slots' boxes.
    A layout of the library's own says its name (--deck-layout). (deck.js once read it to leave
    such a slide alone when it opened with <h1>; no slide is a title slide by its text any more.)

    A positioned layout draws a slide that has its areas in its file by those (their own boxes); these rules are for
    a slide written without areas, as areas.assign has it: the first heading in the heading's area, the other things
    one in each of the other areas in order, the last one the room all the rest flow in. Things placed by hand are in none.
    Its rules are written with the layout's class twice (`section.mine.mine`) so that they win
    over a theme's rules for the layout a copy was made from (padding, a heading's margin)."""
    name = data.get("name")
    own = name and not os.path.isfile(data_path(tool_dir("layout"), "layout", name))
    said = [f".reveal section.{name} {{ --deck-layout: {_string(name)}; }}"] if own else []
    said += frame_css(name, data) if name and NAME.match(str(name)) else []  # where the header and footer show
    if not data.get("positioned"):
        css = "\n".join(data.get("css") or [])
        base = base_of(data)
        # A copy made before copies had their own rules: the original's class becomes the copy's here.
        return "\n".join([swap_classes(css, {base: [name]}) if base else css] + said)
    slots = [s for s in data.get("slots") or [] if isinstance(s, dict)]
    section = f".reveal section.{name}.{name}"
    lines = [f"/* layout {name}: positioned, made from its slots */", *said,
             f"{section} .slide-body {{ padding: 0; }}"]
    free, bare = '[style*="position:absolute"], [style*="position: absolute"]', f"{section}:not([data-layout]) .slide-body"
    title = next((s for s in slots if s.get("default") == "heading"), None)
    onto = {s["continues"] for s in slots if s.get("continues")}
    others = [s for s in slots if s is not title and s["name"] not in onto]
    heading = f":nth-child(1 of .el-text:has(> :is(h1, h2, h3):first-child):not({free}))"
    flow = others[-1] if others else None
    if flow:
        lines.append(f"{bare} {{ display: flex; flex-direction: column; justify-content: flex-start; align-items: flex-start; text-align: left; "
                     f"padding: {flow['y']}px {across(W - flow['x'] - flow['w'])} {H - flow['y'] - flow['h']}px {across(flow['x'])}; }}")
    # The thing is placed in the area's box; what it holds, one element (not a box of its own), fills it, as that
    # element standing alone did.
    box = "max-width: none; max-height: none; margin: 0; box-sizing: border-box; object-fit: contain;"
    chosen = [(title, heading)] if title else []
    chosen += [(s, f":nth-child({k} of .el:not({free}{', ' + heading if title else ''}))") for k, s in enumerate(others[:-1], 1)]
    for s, pick in chosen:
        lines.append(f"{bare} > {pick} {{ position: absolute; left: {across(s['x'])}; top: {s['y']}px; width: {across(s['w'])}; height: {s['h']}px; {box} overflow: hidden; }}")
        lines.append(f"{bare} > {pick}:not(.el-group, [data-valign], [data-block], [data-direction], [data-columns]) > :only-child {{ width: 100%; height: 100%; {box} }}")
    return "\n".join(lines)


def _deck_css_for_copies(swap):
    """deck.css's own rules for a built-in layout (a title slide's centred text, say; where the header and footer show is the layout's own, frame_css), made rules for its copies too."""
    """{layer: rules}, each in the layer its original stands in (app or manual)."""
    try:
        with open(os.path.join(deck.APP, "theme", "deck.css"), encoding="utf-8") as f:
            text = f.read()
    except OSError:
        return {}
    out = {}
    for layer, part in zip(("app", "manual"), text.split("\n@layer manual {", 1)):
        rules = [line for line in part.splitlines() if line.lstrip().startswith(".reveal") and line.rstrip().endswith("}")]
        made = [new for new in (swap_classes(line, swap) for line in rules) if new not in rules]
        if made:
            out[layer] = made
    return out


def layouts_css(draft=None):
    """Every layout's CSS, the library's where it has its own, in the cascade's `theme` layer, before the theme's own
    (deck.css's rules made for a library's copies of a built-in layout in the layer their originals are in). `draft` is
    the layout editor's unsaved {"name", "data"}."""
    parts = []
    for name in sorted(names("layout"), key=lambda n: (ORDER.index(n) if n in ORDER else 99, n)):
        data, _where, _src = resolve("layout", name)
        if draft and draft.get("name") == name and isinstance(draft.get("data"), dict):
            data = {**draft["data"], "name": name}
        parts.append(f"/* layout {name} */\n" + layout_css({**data, "name": name}))
    if draft and draft.get("name") not in names("layout") and isinstance(draft.get("data"), dict):
        parts.append(layout_css({**draft["data"], "name": draft["name"]}))
    out = layered("theme", "\n".join(parts))
    for layer, alike in _deck_css_for_copies(copies()).items():
        out += layered(layer, "/* deck.css's rules for the built-in layouts, for the library's copies of them */\n" + "\n".join(alike))
    return out


def stamp():
    """Changes when a theme or layout of the library changes (for the thumbnails' keys)."""
    out = []
    for kind in ("theme", "layout"):
        top = library_dir(kind)
        if top and os.path.isdir(top):
            for where, dirs, files in os.walk(top):
                dirs.sort()
                out += [deck.stamp(os.path.join(where, f)) for f in sorted(files)]
    return out
