"""The tool's own preferences: colours of its pages, fonts, size, editor defaults and keys.

Defaults, documented key by key, are in core/settings.defaults.jsonc. One's own are in
~/.config/slide-deck/settings.json (beside config.json) and hold only what differs: a key
that is missing means its default. A value that is not valid is reported and ignored, never
fatal. Colour schemes are JSON files that give the --ui-* tokens of core/chrome.css: the
built-in ones in core/schemes/, one's own in ~/.config/slide-deck/schemes/. The server turns
the chosen schemes and the other appearance preferences into CSS (css()), served as
/core/chrome-user.css with ~/.config/slide-deck/chrome.css after it, the last word.
Only the standard library is used.
"""
import json
import os
import re
import subprocess
import sys
import threading
import zlib

import deck
import places

# One change of the settings file at a time: a change reads the file, changes it and writes it back, and the server
# answers several pages at once (a choice a page keeps by itself, posted while another write is under way, would
# otherwise rename the other's temporary file from under it, or lose its change).
WRITING = threading.RLock()

DEFAULTS_FILE = os.path.join(deck.APP, "core", "settings.defaults.jsonc")
TOOL_SCHEMES = os.path.join(deck.APP, "core", "schemes")
ROLES_FILE = os.path.join(TOOL_SCHEMES, "roles.json")
KEYSETS_FILE = os.path.join(deck.APP, "core", "settings.keysets.jsonc")


def config_dir():
    return os.path.dirname(deck.CONFIG)


def user_file():
    return os.path.join(config_dir(), "settings.json")


def user_schemes():
    return os.path.join(config_dir(), "schemes")


def user_css():
    return os.path.join(config_dir(), "chrome.css")


# ---------------------------------------------------------------- JSON with comments
def strip_jsonc(text):
    """// and /* */ comments and trailing commas out, strings left alone."""
    out, i, n = [], 0, len(text)
    while i < n:
        c = text[i]
        if c == '"':
            j = i + 1
            while j < n and text[j] != '"':
                j += 2 if text[j] == "\\" else 1
            out.append(text[i:j + 1])
            i = j + 1
        elif text.startswith("//", i):
            while i < n and text[i] != "\n":
                i += 1
        elif text.startswith("/*", i):
            end = text.find("*/", i + 2)
            i = n if end < 0 else end + 2
        else:
            out.append(c)
            i += 1
    return re.sub(r",(\s*[}\]])", r"\1", "".join(out))


def defaults():
    """The defaults, in the file's order, and the comment above each key (its meaning)."""
    with open(DEFAULTS_FILE, encoding="utf-8") as f:
        text = f.read()
    values = json.loads(strip_jsonc(text))
    # A comment applies to the keys right under it, until a blank line or the next comment.
    about, said, after_key = {}, [], False
    for line in text.splitlines():
        s = line.strip()
        if s.startswith("// ----") or not s:
            said, after_key = [], False
        elif s.startswith("//"):
            if after_key:
                said, after_key = [], False
            said.append(s[2:].strip())
        elif s.startswith('"'):
            key = s[1:s.index('"', 1)]
            if said:
                about[key] = " ".join(said)
            after_key = True
    return values, about


def key_sets():
    """The base key sets besides the tool's own: {name: {key: its keys}}, each only where it differs from Default."""
    with open(KEYSETS_FILE, encoding="utf-8") as f:
        return json.loads(strip_jsonc(f.read()))


def in_force(base, mine):
    """The defaults with the chosen base key set ("keyset") laid over them, and the keys that set gives: what a key
    that is not set by hand has, and so what Reset goes back to."""
    chosen = mine.get("keyset") if mine.get("keyset") in ENUMS["keyset"] else base["keyset"]
    given = key_sets().get(chosen, {})
    return {**base, **given}, sorted(given)


# ---------------------------------------------------------------- what is valid
ENUMS = {"mode": ("dark", "light", "system"), "keyset": ("default", "powerpoint", "slides"), "presenter.teleprompter.place": ("top", "custom"), "presenter.teleprompter.pacing": ("words", "steady"), "presenter.teleprompter.cue": ("off", "line", "word"),
         "presenter.default_mode": ("cockpit", "single", "read", "study"),
         "library.view": ("grid", "list"), "library.slides_view": ("grid", "list"), "read.contents": ("auto", "shown", "hidden")}
RANGES = {"font.code.size": (9, 28), "font.read.size": (14, 26), "ui.scale": (0.75, 1.6),
          "editor.split.beside": (0.2, 0.75),
          "presenter.notes.size": (14, 36), "presenter.side": (260, 2000),
          "editor.autosave.delay": (0.2, 30), "editor.autosave.idle": (0.05, 240), "editor.autosave.cap": (0, 1440), "presenter.teleprompter.wpm": (60, 300), "presenter.teleprompter.lpm": (6, 60), "presenter.teleprompter.opacity": (0.35, 1), "presenter.strip.around": (0, 6), "export.shrink": (0, 8000), "export.quality": (0.3, 1)}
MODS = ("Mod", "Ctrl", "Alt", "Shift", "Meta")
TOOL_ID = re.compile(r"^[a-z0-9][a-z0-9.-]*$")  # (as core/bar.js reads them)
NAMED_KEYS = {"Escape", "Enter", "Space", "Tab", "Backspace", "Delete", "Insert", "Home", "End", "PageUp", "PageDown",
              "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "ContextMenu"} | {f"F{k}" for k in range(1, 13)}


def valid_key(combo):
    if not isinstance(combo, str) or not combo:
        return False
    parts = combo.split("+")
    key, mods = parts[-1], parts[:-1]
    if combo.endswith("++"):  # "Mod++": the plus sign itself
        key, mods = "+", parts[:-2]
    if any(m not in MODS for m in mods) or len(set(mods)) != len(mods):
        return False
    return key in NAMED_KEYS or len(key) == 1


def problem(key, value, base, schemes_now):
    """Why `value` cannot stand for `key`, or None."""
    if key not in base:
        return "not a preference this version knows (see app/core/settings.defaults.jsonc)"
    want = base[key]
    if key.startswith("keys."):
        if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
            return 'should be a list of keys, like ["Mod+S"] (or [] for none)'
        bad = [v for v in value if not valid_key(v)]
        return f"not a key: {', '.join(map(repr, bad))}" if bad else None
    if key.startswith("bars."):  # a bar's arrangement (core/bar.js): which tools it shows, in sections, and which it hides
        def ids(v):
            return isinstance(v, list) and all(isinstance(i, str) and TOOL_ID.match(i) for i in v)
        if value is None or (isinstance(value, dict) and isinstance(value.get("sections"), list) and all(ids(s) for s in value["sections"])
                             and ids(value.get("hidden", [])) and set(value) <= {"sections", "hidden"}):
            return None
        return 'should be {"sections": [["tool-id", …], …], "hidden": ["tool-id", …]}, ids in small letters, digits, dots and dashes'
    if key in ENUMS:
        return None if value in ENUMS[key] else "should be one of " + ", ".join(f'"{v}"' for v in ENUMS[key])
    if key.startswith("scheme."):
        if not isinstance(value, str) or value not in schemes_now:
            return f'no colour scheme "{value}"'
        mode = key.split(".", 1)[1]
        return None if schemes_now[value]["mode"] == mode else f'"{value}" is a {schemes_now[value]["mode"]} scheme, not a {mode} one'
    if isinstance(want, bool):
        return None if isinstance(value, bool) else "should be true or false"
    if isinstance(want, (int, float)):
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            return "should be a number"
        low, high = RANGES.get(key, (float("-inf"), float("inf")))
        return None if low <= value <= high else f"should be from {low:g} to {high:g}"
    if key == "presenter.notes.box":
        if value == "":
            return None
        parts = value.split(",") if isinstance(value, str) else []
        try:
            numbers = [float(p) for p in parts]
        except ValueError:
            numbers = []
        return None if len(numbers) == 4 and all(0 <= n <= 1 for n in numbers) else 'should be "left,top,width,height", each 0 to 1'
    if isinstance(want, str):
        if not isinstance(value, str):
            return "should be text"
        # (Text that may end up in CSS, a font's name, keeps out what could break out of it; the
        # export's file name pattern ({name}…) and folder (C:\\Users\\… on Windows) go to no CSS.)
        if key in ("export.pattern", "export.folder"):
            return "may not contain < > or a line break" if re.search(r"[<>\n\r]", value) else None
        return "may not contain ; { } < >" if re.search(r"[;{}<>\\]", value) else None
    return None


def read_user():
    """One's own file as written, and what was wrong with the file as a whole."""
    try:
        with open(user_file(), encoding="utf-8") as f:
            text = f.read()
    except FileNotFoundError:
        return {}, None
    except OSError as e:
        return {}, f"could not be read: {e}"
    if not text.strip():
        return {}, None
    try:
        found = json.loads(strip_jsonc(text))
    except ValueError as e:
        return {}, f"is not valid JSON ({e}); every preference is at its default until it is fixed"
    if not isinstance(found, dict):
        return {}, "should be an object { … }; every preference is at its default until it is fixed"
    return found, None


def load():
    """Everything the popup and the pages need."""
    # (The version before the file is read: a file changed between the two is then newer than the version given with
    # it, and the page asks once more. Taken after, an old reading went out under the new version, and a page that got
    # it never followed the change.)
    stamp = version()
    base, about = defaults()
    mine, whole = read_user()
    known = {s["name"]: s for s in schemes()}
    base, from_set = in_force(base, mine)
    problems, effective, set_by_hand = [], dict(base), []
    if whole:
        problems.append({"key": "", "message": f"{user_file()} {whole}"})
    for key, value in mine.items():
        why = problem(key, value, base, known)
        if why:
            problems.append({"key": key, "message": why, "value": value})
        else:
            effective[key] = value
            set_by_hand.append(key)
    # ("defaults" are the keys of the base set in force; "from_set" names those it changed from the tool's own.)
    return {"defaults": base, "about": about, "mine": mine, "effective": effective, "set": set_by_hand, "from_set": from_set,
            "problems": problems, "file": user_file().replace(os.path.expanduser("~"), "~", 1), "file_path": user_file(),
            "schemes_dir": user_schemes().replace(os.path.expanduser("~"), "~", 1), "version": stamp}


def _write_user(data):
    os.makedirs(config_dir(), exist_ok=True)
    places.write_atomic(user_file(), json.dumps(data, indent=2, ensure_ascii=False) + "\n", suffix=".tmp")


def change(changes):
    """Sets keys ({key: value}) and removes them ({key: None}: back to the default). A value that is
    not valid is refused before anything is written; what the file had that is not valid is kept,
    so that a hand edit is never lost by a click."""
    with WRITING:
        return _change(changes)


def _change(changes):
    base, _about = defaults()
    known = {s["name"]: s for s in schemes()}
    mine, whole = read_user()
    if whole:
        raise deck.DeckError(f"{user_file()} {whole}; fix it by hand first")
    # (The base key set first: a key is compared with the set in force after the change.)
    force, _given = in_force(base, mine)
    for key, value in sorted(changes.items(), key=lambda change: change[0] != "keyset"):
        if value is None:
            mine.pop(key, None)
        else:
            why = problem(key, value, base, known)
            if why:
                raise deck.DeckError(f"{key} {why}")
            if value == force[key]:
                mine.pop(key, None)  # the default is not written: the file holds only what differs
            else:
                mine[key] = value
        if key == "keyset":  # a key set by hand that the new set gives anyway is no longer by hand
            force, _given = in_force(base, mine)
            mine = {k: v for k, v in mine.items() if not (k.startswith("keys.") and v == force.get(k))}
    _write_user(mine)
    return load()


def reset(prefix):
    """Every key that starts with `prefix` back to its default ("" is all of them)."""
    with WRITING:
        mine, whole = read_user()
        if whole:
            raise deck.DeckError(f"{user_file()} {whole}; fix it by hand first")
        _write_user({k: v for k, v in mine.items() if not k.startswith(prefix)})
        return load()


def open_file(path):
    """Opens `path` in the system's default program for it (xdg-open, open, or Windows' start), which goes on after
    the server: {"ok": True, "path"}, or {"failed": why, "path"} for the page to show the path instead. The path
    is always the server's own, never one a page gave. A check sets SLIDE_DECK_OPENER to a file that the path is
    written to instead, so no editor is ever opened by a check."""
    try:
        if os.environ.get("SLIDE_DECK_OPENER"):
            with open(os.environ["SLIDE_DECK_OPENER"], "a", encoding="utf-8") as f:
                f.write(path + "\n")
        elif sys.platform.startswith("win"):
            os.startfile(path)  # noqa: S606  (the shell's "start": the file's own program)
        else:
            opener = subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", path], stdin=subprocess.DEVNULL,
                                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            try:  # (an opener that finds no program says so at once; one still going after a moment has opened it)
                if opener.wait(timeout=1.5):
                    return {"failed": "no program is set to open this kind of file", "path": path}
            except subprocess.TimeoutExpired:
                pass
    except OSError as e:
        return {"failed": f"nothing here could open it ({e.strerror or e})", "path": path}
    return {"ok": True, "path": path}


def open_user_file():
    """One's own preferences file in the system's editor, made as {} first when there is none."""
    if not os.path.exists(user_file()):
        _write_user({})
    return open_file(user_file())


def version():
    """Changes when anything that makes the pages' look or keys changes."""
    stamp = []
    for path in (user_file(), user_css(), user_schemes()):
        try:
            stamp.append(f"{os.stat(path).st_mtime_ns}")
        except OSError:
            stamp.append("-")
    try:
        for entry in sorted(os.scandir(user_schemes()), key=lambda e: e.name):
            stamp.append(f"{entry.name}:{entry.stat().st_mtime_ns}")
    except OSError:
        pass
    return f"{zlib.crc32('|'.join(stamp).encode()):08x}"


# ---------------------------------------------------------------- colour schemes
NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,47}$")


def roles():
    with open(ROLES_FILE, encoding="utf-8") as f:
        return json.load(f)


def token_names():
    return [t for g in roles()["groups"] for t, _label in g["tokens"]]


def shape_defaults():
    """The roles that are not colours, each with slidekit's value (roles.json "shape")."""
    return {k: v[0] for k, v in roles()["shape"]["roles"].items()}


SHAPE_VALUE = re.compile(r"^[\w .,'\"-]{1,120}$")  # (a font list, a length or a number: nothing that ends a CSS declaration)


def _shape(given):
    """A scheme's shape roles, each its own or the default's."""
    given = given if isinstance(given, dict) else {}
    return {k: (given[k] if isinstance(given.get(k), str) and SHAPE_VALUE.match(given[k]) else v) for k, v in shape_defaults().items()}


def _read_scheme(path, source):
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    name = os.path.splitext(os.path.basename(path))[0]
    tokens = data.get("tokens") if isinstance(data.get("tokens"), dict) else {}
    return {"name": name, "title": data.get("title") or name, "mode": "light" if data.get("mode") == "light" else "dark",
            "source": source, "origin": data.get("source", ""), "based_on": data.get("based_on", ""),
            "nudged": data.get("nudged", {}), "tokens": {k: v for k, v in tokens.items() if isinstance(v, str) and colour(v)},
            "shape": _shape(data.get("shape"))}


def schemes():
    """The built-in schemes, then one's own (which may not take a built-in's name). The defaults come first, light
    then dark (Default Light and Default Dark), then the rest by name."""
    base, _about = defaults()
    first = [base["scheme.light"] + ".json", base["scheme.dark"] + ".json"]
    found = []
    for where, source in ((TOOL_SCHEMES, "built-in"), (user_schemes(), "mine")):
        try:
            names = sorted((n for n in os.listdir(where) if n.endswith(".json") and n != "roles.json"),
                           key=lambda n: (first.index(n) if n in first else len(first), n))
        except OSError:
            continue
        for n in names:
            if source == "mine" and any(s["name"] == n[:-5] for s in found):
                continue
            try:
                found.append(_read_scheme(os.path.join(where, n), source))
            except (OSError, ValueError):
                continue
    return found


def scheme(name):
    for s in schemes():
        if s["name"] == name:
            return s
    raise deck.DeckError(f'no colour scheme "{name}"')


def check_name(name):
    if not isinstance(name, str) or not NAME.match(name):
        raise deck.DeckError("a scheme's name is lower-case letters, digits and dashes")
    return name


def save_scheme(name, data):
    """Writes one's own scheme. A built-in's name is refused: duplicate it instead."""
    check_name(name)
    if os.path.isfile(os.path.join(TOOL_SCHEMES, name + ".json")):
        raise deck.DeckError(f'"{name}" is a built-in scheme; give yours another name')
    tokens = data.get("tokens") if isinstance(data.get("tokens"), dict) else {}
    bad = [k for k, v in tokens.items() if k not in token_names() or not isinstance(v, str) or not colour(v)]
    if bad:
        raise deck.DeckError("not a token or not a colour: " + ", ".join(bad))
    out = {"title": str(data.get("title") or name)[:80], "mode": "light" if data.get("mode") == "light" else "dark",
           "based_on": str(data.get("based_on") or ""), "tokens": {k: tokens[k] for k in token_names() if k in tokens},
           "shape": _shape(data.get("shape"))}
    os.makedirs(user_schemes(), exist_ok=True)
    places.write_atomic(os.path.join(user_schemes(), name + ".json"), json.dumps(out, indent=2, ensure_ascii=False) + "\n")
    return scheme(name)


def _repoint(old, new):
    """Preferences that named scheme `old` name `new` (None: back to the default)."""
    with WRITING:
        _rename_in_user(old, new)


def _rename_in_user(old, new):
    mine, whole = read_user()
    if whole:
        return
    touched = False
    for key in ("scheme.dark", "scheme.light"):
        if mine.get(key) == old:
            touched = True
            if new is None:
                del mine[key]
            else:
                mine[key] = new
    if touched:
        _write_user(mine)


def delete_scheme(name):
    check_name(name)
    path = os.path.join(user_schemes(), name + ".json")
    if not os.path.isfile(path):
        raise deck.DeckError(f'"{name}" is not one of your schemes')
    os.remove(path)
    _repoint(name, None)


def rename_scheme(old, new):
    check_name(old)
    check_name(new)
    data = scheme(old)
    if data["source"] != "mine":
        raise deck.DeckError("only your own schemes can be renamed")
    if any(s["name"] == new for s in schemes()):
        raise deck.DeckError(f'there is a scheme "{new}" already')
    save_scheme(new, data)
    os.remove(os.path.join(user_schemes(), old + ".json"))
    _repoint(old, new)
    return scheme(new)


# ---------------------------------------------------------------- colour and contrast
def colour(text):
    """(r, g, b, a) of a #rgb, #rrggbb, #rrggbbaa or rgb()/rgba() colour, else None."""
    t = text.strip().lower()
    m = re.fullmatch(r"#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})", t)
    if m:
        h = m.group(1)
        if len(h) == 3:
            h = "".join(c * 2 for c in h)
        return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), int(h[6:8], 16) / 255 if len(h) == 8 else 1.0)
    m = re.fullmatch(r"rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)", t)
    if m and all(int(m.group(k)) <= 255 for k in (1, 2, 3)):
        return (int(m.group(1)), int(m.group(2)), int(m.group(3)), float(m.group(4)) if m.group(4) else 1.0)
    return None


def _luminance(rgb):
    def lin(c):
        c = c / 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2])


def contrast(fg, bg):
    f, b = colour(fg), colour(bg)
    if f[3] < 1:
        f = tuple(f[k] * f[3] + b[k] * (1 - f[3]) for k in range(3)) + (1.0,)
    lf, lb = _luminance(f), _luminance(b)
    return (max(lf, lb) + 0.05) / (min(lf, lb) + 0.05)


def check_contrast(tokens, mode=None):
    """Each checked pair that falls short: {fg, bg, ratio, min}. A pair of one mode only (the accent as the dark "on"
    writing) is checked for a scheme of that mode, and for any when the mode is not given."""
    short = []
    for pair in roles()["pairs"]:
        if pair.get("mode") and mode and pair["mode"] != mode:
            continue
        for fg in pair["fg"]:
            for bg in pair["bg"]:
                f = fg if fg.startswith("#") else tokens.get(fg)
                b = tokens.get(bg)
                if not f or not b:
                    continue
                ratio = contrast(f, b)
                if ratio < pair["min"]:
                    short.append({"fg": fg, "bg": bg, "ratio": round(ratio, 2), "min": pair["min"]})
    return short


# ---------------------------------------------------------------- the CSS the pages load
# "On" (a selected slide, an open menu, the tool in hand, a switch), one look everywhere (docs/DESIGN-LANGUAGE.md, On):
# light, the accent solid behind its ink; dark, the accent's own colour writing on a 17% tint of it.
# (`on-fill` is what a background takes: in light the accent's faint gradient, chrome.css --ui-accent-fill; a tint stays flat.)
ON = {"light": "--ui-on: var(--ui-accent); --ui-on-ink: var(--ui-accent-ink); --ui-on-fill: var(--ui-accent-fill);",
      "dark": "--ui-on: color-mix(in srgb, var(--ui-accent) 17%, transparent); --ui-on-ink: var(--ui-accent); --ui-on-fill: var(--ui-on);"}


def _block(s, mode, own_font=False):
    """A scheme as CSS declarations: its colours, its shape (but the font when one's own is set) and "on" for its mode."""
    shape = {k: v for k, v in s.get("shape", shape_defaults()).items() if not (own_font and k == "font")}
    return (f"color-scheme: {mode}; " + " ".join(f"--ui-{k}: {v};" for k, v in s["tokens"].items()) + " "
            + " ".join(f"--ui-{k}: {v};" for k, v in shape.items()) + " " + ON[mode])


def _css_string(text):
    return '"' + text.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\a ") + '"'


def css():
    """The chosen schemes as --ui-* tokens per mode, the fonts and the size, and the preferences
    the pages read in script (as --ui-prefs: they arrive with the stylesheet, before any script
    runs, so a page is never drawn in the wrong mode or with the wrong keys first)."""
    state = load()
    eff = state["effective"]
    known = {s["name"]: s for s in schemes()}
    base = state["defaults"]
    dark = known.get(eff["scheme.dark"]) or known.get(base["scheme.dark"])
    light = known.get(eff["scheme.light"]) or known.get(base["scheme.light"])
    out = ["/* Made from your preferences (app/backend/prefs.py); ~/.config/slide-deck/chrome.css follows. */"]
    # (The bare :root is what a page has before core.js names the mode: the mode in force, so nothing is drawn dark first.)
    first = "light" if eff["mode"] == "light" and light else "dark"
    mine = bool(eff["font.ui"])
    if dark:
        out.append(f"{':root, ' if first == 'dark' else ''}:root[data-ui=\"dark\"] {{ {_block(dark, 'dark', mine)} }}")
    if light:
        out.append(f"{':root, ' if first == 'light' else ''}:root[data-ui=\"light\"] {{ {_block(light, 'light', mine)} }}")
        out.append(f"@media (prefers-color-scheme: light) {{ :root[data-ui=\"system\"] {{ {_block(light, 'light', mine)} }} }}")
    fonts = []
    if mine:
        fonts.append(f"--ui-font: {_css_string(eff['font.ui'])}, Cantarell, system-ui, sans-serif;")
    if eff["font.code"]:
        fonts.append(f"--ui-mono: {_css_string(eff['font.code'])}, ui-monospace, monospace;")
    fonts.append(f"--ui-code-size: {float(eff['font.code.size']):g}px;")
    fonts.append(f"--ui-study-size: {float(eff['font.read.size']):g}px;")
    fonts.append(f"--ui-scale: {float(eff['ui.scale']):g};")
    public = {k: v for k, v in eff.items() if not k.startswith("scheme.")}
    fonts.append(f"--ui-mode: {eff['mode']};")
    fonts.append(f"--ui-prefs: {_css_string(json.dumps(public, separators=(',', ':')))};")
    fonts.append(f"--ui-prefs-version: {_css_string(state['version'])};")
    out.append(":root { " + " ".join(fonts) + " }")
    return "\n".join(out) + "\n"
