// Themes and layouts: built into the tool, customised or added in a library. app/backend/looks.py, carried over.
//
// Built-ins live in the tool and are never copied into a library, so they get the tool's fixes:
//     app/theme/themes/<name>/theme.json   (+ theme.css, its logos, fonts/ with font files)
//     app/theme/layouts/<name>.json
// A library may customise one ("Customise" copies it into the library, recorded as based_on
// <name>@<tool version>) or add its own, in the same form:
//     <library>/themes/<name>/…   <library>/layouts/<name>.json
// Everything that draws a talk asks here, and a library's own wins by name over the tool's
// (resolve). The tutorial that comes with the tool is the tool's own repository: there nothing
// can be customised.
//
// A theme is colours (palette roles, light and optionally dark), a type scale, font roles, the
// footer's three slots and the header, logos per background, whether it frames every slide, and
// its own CSS (theme.css) for the rest. A layout is the slots a slide of that kind has (named
// regions, numbered in their order, with a position in slide pixels and what a new slide has there) and its CSS. A
// built-in layout's CSS flows (grid, flex); a layout whose slots were moved on the layout
// editor's canvas is "positioned", and its CSS is made from the slots' boxes (layout_css).
// Layouts are theme-independent; a theme styles them, and may also move things on its own
// layouts (LiU pads its title and section slides differently): that is where the split
// does not hold, and it is said in the theme's CSS.
//
// Here: `typefaces` (app/backend/fonts.py) is S.fonts, and its `fontfile` (format/fontfile.py) is S.fontfile or
// S.fonts.fontfile. The CSS made here draws every slide and is the same, byte for byte, as Python made it: every number
// written into it goes through `num` below (Python's round(), ":g", ":.4f" and str() of a float).
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const looks = S.looks = S.looks || {};
  const join = py.path.join;

  // ---------------------------------------------------------------- Python's ways, where the bytes depend on them
  const has = (object, key) => object != null && Object.prototype.hasOwnProperty.call(object, key);
  /** Python's truth of a JSON value: an empty list, object or text, 0, false and null are false. */
  const truthy = (v) => Array.isArray(v) ? v.length > 0 : py.is_dict(v) ? Object.keys(v).length > 0 : !!v;
  const get = (object, key, fallback = null) => has(object, key) ? object[key] : fallback;  // dict.get(key, fallback)
  const or = (...values) => { for (const v of values.slice(0, -1)) if (truthy(v)) return v; return values[values.length - 1]; };
  const is_number = (v) => typeof v === "number" || typeof v === "boolean";  // isinstance(v, (int, float)): a bool is one
  const words = (text) => String(text).split(/\s+/).filter(Boolean);        // str.split()
  const squeeze = (text) => words(text).join(" ");                           // " ".join(text.split())
  const cut = (text, n) => text.length <= n ? text : Array.from(text).slice(0, n).join("");  // text[:n], in characters
  const length_of = (text) => Array.from(text).length;                      // len(text), in characters
  const splitlines = (text) => { const lines = text.split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/); if (lines[lines.length - 1] === "") lines.pop(); return lines; };
  /** What a list, a text or an object gives one by one (Python's iteration); TypeError for anything else. */
  const iterate = (v) => { if (Array.isArray(v)) return v; if (typeof v === "string") return Array.from(v); if (py.is_dict(v)) return Object.keys(v); throw new TypeError("not iterable"); };
  const failed_number = (e) => e instanceof S.ValueError || e instanceof TypeError;  // except (TypeError, ValueError)

  const num = looks.num = {
    /** round(x): to the nearest whole number, a half to the even one. */
    round(x) {
      if (x !== x) throw new S.ValueError("cannot convert float NaN to integer");
      const low = Math.floor(x), part = x - low;
      return part < 0.5 ? low : part > 0.5 ? low + 1 : low % 2 === 0 ? low : low + 1;
    },
    /** f"{x:.<digits>f}": the decimal nearest the number as it is held, an exact half to the even digit. */
    fixed(x, digits) {
      if (!Number.isFinite(x)) return x !== x ? "nan" : x > 0 ? "inf" : "-inf";
      if (Object.is(x, -0)) return "-" + (0).toFixed(digits);
      const up = x.toFixed(digits), long = x.toFixed(digits + 30), tail = long.slice(-30);
      if (tail[0] !== "5" || /[1-9]/.test(tail.slice(1))) return up;  // (not an exact half: JavaScript rounds it as Python does)
      const down = long.slice(0, -30).replace(/\.$/, "");
      return "02468".includes(down[down.length - 1]) ? down : up;
    },
    /** round(x, digits), as a number. */
    round_to(x, digits) { return x === 0 || !Number.isFinite(x) ? x : Number(num.fixed(x, digits)); },
    /** f"{x:g}": six significant digits, trailing zeros dropped ("1", "0.85", "1.35", "1e-05"). */
    g(x) {
      if (!Number.isFinite(x)) return x !== x ? "nan" : x > 0 ? "inf" : "-inf";
      if (x === 0) return Object.is(x, -0) ? "-0" : "0";
      const [mantissa, power] = Math.abs(x).toExponential(40).split("e"), digits = mantissa.replace(".", "");
      let head = digits.slice(0, 6), exp = Number(power);
      const rest = digits.slice(6);
      if (rest[0] > "5" || (rest[0] === "5" && (/[1-9]/.test(rest.slice(1)) || Number(head[5]) % 2 === 1))) {
        head = String(Number(head) + 1);
        if (head.length > 6) { head = head.slice(0, 6); exp += 1; }
      }
      const sign = x < 0 ? "-" : "";
      const trimmed = (whole, part) => whole + (part.replace(/0+$/, "") ? "." + part.replace(/0+$/, "") : "");
      if (exp < -4 || exp >= 6) return sign + trimmed(head[0], head.slice(1)) + "e" + (exp < 0 ? "-" : "+") + String(Math.abs(exp)).padStart(2, "0");
      return sign + (exp >= 0 ? trimmed(head.slice(0, exp + 1), head.slice(exp + 1)) : trimmed("0", "0".repeat(-exp - 1) + head));
    },
    /** repr(x) of a float: "1.0", "0.25", "1e-05", "1e+16". */
    repr(x) {
      if (!Number.isFinite(x)) return x !== x ? "nan" : x > 0 ? "inf" : "-inf";
      if (Object.is(x, -0)) return "-0.0";
      const size = Math.abs(x);
      if (size !== 0 && (size < 1e-4 || size >= 1e16)) {
        const [mantissa, power] = x.toExponential().split("e");
        return mantissa + "e" + power[0] + power.slice(1).padStart(2, "0");
      }
      return Number.isInteger(x) ? String(x) + ".0" : String(x);
    },
    /** str() of a number read from JSON: a whole one as an integer (JavaScript cannot tell 12.0 from 12), else repr. */
    str(x) { return typeof x !== "number" ? str(x) : Number.isInteger(x) ? String(x) : num.repr(x); },
    /** float(v): a number, a bool, or text that says a number (ValueError); TypeError for anything else. */
    float(v) {
      if (typeof v === "number") return v;
      if (typeof v === "boolean") return v ? 1 : 0;
      if (typeof v !== "string") throw new TypeError("float() argument must be a string or a real number");
      const text = v.trim();
      if (/^[+-]?(?:\d+(?:_\d+)*\.?(?:\d+(?:_\d+)*)?|\.\d+(?:_\d+)*)(?:[eE][+-]?\d+(?:_\d+)*)?$/.test(text)) return Number(text.replace(/_/g, ""));
      if (/^[+-]?(?:inf|infinity)$/i.test(text)) return text[0] === "-" ? -Infinity : Infinity;
      if (/^[+-]?nan$/i.test(text)) return NaN;
      throw new S.ValueError(`could not convert string to float: '${v}'`);
    },
  };
  /** str(v) of a JSON value, as an f-string writes it. */
  const str = (v) => typeof v === "string" ? v : typeof v === "number" ? num.str(v) : v === true ? "True" : v === false ? "False" : v == null ? "None" : py.json_dumps(v);
  /** a == b, of JSON values: objects whatever their keys' order, a missing value as null. */
  const equal = (a, b) => {
    if (a === undefined) a = null;
    if (b === undefined) b = null;
    if (typeof a === "boolean") a = +a;
    if (typeof b === "boolean") b = +b;
    if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => equal(v, b[i]));
    if (py.is_dict(a) || py.is_dict(b)) {
      if (!py.is_dict(a) || !py.is_dict(b)) return false;
      const keys = Object.keys(a).filter((k) => a[k] !== undefined);
      return keys.length === Object.keys(b).filter((k) => b[k] !== undefined).length && keys.every((k) => has(b, k) && equal(a[k], b[k]));
    }
    return a === b;
  };
  const base64 = (bytes) => { let out = ""; for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(out); };
  const fontfile = () => S.fontfile || S.fonts.fontfile;

  // A file of the library says 1.0 where Python held a float, and Python wrote it back so. JavaScript's 1.0 is 1:
  // the places a file read here says a whole number as a float are remembered beside its data (FLOATS), and what is
  // written says them so again; what tidy_theme and tidy_layout make floats (a theme's steps, an area's box) is said
  // by a rule of the kind (THEME_FLOATS, LAYOUT_FLOATS).
  const FLOATS = new WeakMap();
  const float_paths = (text) => {
    const out = new Set();
    if (!/\d[.eE]/.test(text)) return out;
    let marked;
    try {
      marked = JSON.parse(text.replace(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g, (t) => t[0] !== '"' && /[.eE]/.test(t) ? `"\\u0000F${t}"` : t));
    } catch (e) { return out; }
    const walk = (v, path) => {
      if (typeof v === "string") { if (v.startsWith("\u0000F") && Number.isInteger(Number(v.slice(2)))) out.add(path); }
      else if (Array.isArray(v)) v.forEach((item, i) => walk(item, path + "\u0001" + i));
      else if (py.is_dict(v)) for (const k of Object.keys(v)) walk(v[k], path + "\u0001" + k);
    };
    walk(marked, "");
    return out;
  };
  /** `made` (another object with the same places) remembers the floats of `from`. */
  const keep_floats = (made, from) => { if (py.is_dict(made) && FLOATS.has(from)) FLOATS.set(made, FLOATS.get(from)); return made; };
  /** Whether the file `data` was read from says the number at these keys as a float ("x": 64.0). */
  looks._is_float = (data, ...keys) => { const floats = FLOATS.get(data); return !!floats && floats.has(keys.map((k) => "\u0001" + k).join("")); };
  /** A number as Python's str() had it: `float` when Python held it as one (64.0), which a whole number here cannot say itself. */
  const number = (v, float) => typeof v === "number" && float ? num.repr(v) : num.str(v);
  /** deck.areas_numbered(data), remembering the floats of the file (an area that is no object is dropped there, and
   *  the places after it move up). */
  looks._numbered = async (data) => {
    const made = await S.deck.areas_numbered(data), floats = FLOATS.get(data);
    if (floats && floats.size && py.is_dict(made)) {
      const kept = [];
      (Array.isArray(data.slots) ? data.slots : []).forEach((s, i) => { if (py.is_dict(s)) kept.push(i); });
      const moved = new Set();
      for (const path of floats) {
        const m = /^\u0001slots\u0001(\d+)(\u0001[^]*)?$/.exec(path);
        if (!m) moved.add(path);
        else if (kept.includes(Number(m[1]))) moved.add(`\u0001slots\u0001${kept.indexOf(Number(m[1]))}${m[2] || ""}`);
      }
      FLOATS.set(made, moved);
    }
    return made;
  };
  const THEME_FLOATS = (keys) => keys.length === 3 && keys[0] === "type" && keys[1] === "steps";
  const LAYOUT_FLOATS = (keys) => keys.length === 4 && keys[0] === "slots" && keys[2] === "box";
  /** json.dumps(data, indent=2, ensure_ascii=False), a number at one of `floats`' places (or that `rule` names) as a float. */
  const dumps = (data, floats, rule) => {
    const write = (v, depth, keys) => {
      if (v === null || v === undefined) return "null";
      if (typeof v === "boolean") return v ? "true" : "false";
      if (typeof v === "number") {
        if (!Number.isFinite(v)) return v !== v ? "NaN" : v > 0 ? "Infinity" : "-Infinity";
        const float = !Number.isInteger(v) || (floats && floats.has(keys.map((k) => "\u0001" + k).join(""))) || (rule && rule(keys));
        return float ? num.repr(v) : String(v);
      }
      if (typeof v === "string") return JSON.stringify(v);
      const inner = "\n" + "  ".repeat(depth + 1), outer = "\n" + "  ".repeat(depth);
      if (Array.isArray(v)) return v.length ? "[" + inner + v.map((item, i) => write(item, depth + 1, [...keys, String(i)])).join("," + inner) + outer + "]" : "[]";
      const names = Object.keys(v).filter((k) => v[k] !== undefined);
      return names.length ? "{" + inner + names.map((k) => JSON.stringify(k) + ": " + write(v[k], depth + 1, [...keys, k])).join("," + inner) + outer + "}" : "{}";
    };
    return write(data, 0, []);
  };

  // ---------------------------------------------------------------- what they are
  const NAME = looks.NAME = /^[a-z0-9][a-z0-9-]{0,40}\n?$/;  // (Python's `$` also stands before a last line end)
  looks.ALIASES = { "": "generic", neutral: "generic" };
  const alias = (name) => get(looks.ALIASES, truthy(name) ? name : "", name);  // ALIASES.get(name or "", name)
  looks.DEFAULT_THEME = "generic";
  const ROLES = looks.ROLES = ["accent", "background", "text", "heading", "muted", "panel", "alert", "ok"];
  // Code blocks: the colours of highlight.js's tokens, by role (deck.css maps its classes to these;
  // a role a theme does not give falls back as deck.css says: title, type, builtin and variable to
  // string, meta to comment, number to text). A theme gives them for light and dark ("code" in
  // theme.json); a slide may name one of the styles below for one block, or set single roles.
  const CODE_ROLES = looks.CODE_ROLES = ["background", "text", "keyword", "string", "title", "type", "builtin", "number", "variable", "attribute", "comment", "meta", "class", "code"];
  const CODE_STYLES = looks.CODE_STYLES = {
    // Monokai as reveal.js's highlight plugin ships it (and as these slides had it before themes gave the colours).
    "monokai": { background: "#272822", text: "#f8f8f2", keyword: "#f92672", string: "#a6e22e", attribute: "#bf79db", comment: "#75715e",
      class: "#ffffff", code: "#66d9ef" },
    "zenburn": { background: "#3f3f3f", text: "#dcdccc", keyword: "#e3ceab", string: "#cc9393", title: "#efef8f", type: "#efef8f", builtin: "#8cd0d3",
      number: "#8cd0d3", variable: "#efdcbc", attribute: "#efdcbc", comment: "#7f9f7f", meta: "#7f9f7f", class: "#efef8f", code: "#8cd0d3" },
    "github": { background: "#f6f8fa", text: "#24292f", keyword: "#cf222e", string: "#0a3069", title: "#8250df", type: "#953800", builtin: "#0550ae",
      number: "#0550ae", variable: "#953800", attribute: "#0550ae", comment: "#6e7781", meta: "#0550ae", class: "#8250df", code: "#0550ae" },
    "one-dark": { background: "#282c34", text: "#abb2bf", keyword: "#c678dd", string: "#98c379", title: "#61afef", type: "#e5c07b", builtin: "#e6c07b",
      number: "#d19a66", variable: "#e06c75", attribute: "#d19a66", comment: "#7f848e", meta: "#61afef", class: "#e5c07b", code: "#56b6c2" },
    "solarized-light": { background: "#fdf6e3", text: "#586e75", keyword: "#859900", string: "#2aa198", title: "#268bd2", type: "#b58900", builtin: "#dc322f",
      number: "#2aa198", variable: "#b58900", attribute: "#b58900", comment: "#93a1a1", meta: "#cb4b16", class: "#268bd2", code: "#d33682" },
  };
  const TYPE_KEYS = looks.TYPE_KEYS = ["base", "h1", "h2", "h3", "h4"];
  const STEPS = looks.STEPS = ["xs", "s", "l", "xl", "xxl"];
  const SLOTS = looks.SLOTS = ["left", "center", "right"];
  // Text styles (Benjamin, 2026-12-09; format SPEC 5): each kind of paragraph, its words, the element it is. Normal text,
  // Title, Heading, Subheading and Small heading take their size from the theme's type (base, h1 … h4); the others say it.
  const STYLES = looks.STYLES = [["normal", "Normal text"], ["title", "Title"], ["subtitle", "Subtitle"], ["heading", "Heading"], ["subheading", "Subheading"],
    ["small-heading", "Small heading"], ["quote", "Quote"], ["caption", "Caption"]];
  const STYLE_ON = looks.STYLE_ON = { "normal": ":is(p:not(.subtitle, .caption), li)", "title": "h1", "subtitle": "p.subtitle", "heading": "h2", "subheading": "h3",
    "small-heading": "h4", "quote": "blockquote", "caption": "p.caption" };
  const STYLE_SIZED = looks.STYLE_SIZED = ["subtitle", "quote", "caption"];
  const STYLE_KEYS = looks.STYLE_KEYS = ["font", "size", "colour", "bold", "italic", "caps", "before", "after", "line"];
  const STYLE_ROLES = looks.STYLE_ROLES = ["text", "heading", "accent", "muted", "alert", "ok"];
  const STYLE_FONTS = looks.STYLE_FONTS = { body: "var(--font-body, var(--font))", heading: "var(--font-heading, var(--font))", sans: "var(--font)", serif: "var(--serif, Georgia, serif)", mono: "var(--mono)" };
  // The order the built-in layouts' CSS is put together in (it was one file, deck.css, before).
  const ORDER = looks.ORDER = ["title", "plain", "section", "two-col", "statement", "blank"];
  const FONT_FILES = looks.FONT_FILES = [".woff2", ".woff", ".ttf", ".otf"];
  const LOGO_FILES = looks.LOGO_FILES = [".svg", ".png", ".jpg", ".jpeg", ".webp"];
  const W = looks.W = 1280, H = looks.H = 720;

  /** Deleting a theme or layout that presentations or slides use, without saying that is meant. */
  looks.Used = class Used extends S.DeckError {
    constructor(what, users) {
      super(`${what} is used by ${users.length} ${what.startsWith("the theme") ? "presentation" : "slide"}${users.length !== 1 ? "s" : ""}`);
      this.users = users;
    }
  };

  // ---------------------------------------------------------------- where they are

  looks.folder = (kind) => kind === "theme" ? "themes" : "layouts";

  looks.tool_dir = (kind) => join(S.deck.APP, "theme", looks.folder(kind));

  /** null in the tutorial that comes with the tool: it is the tool's repository. */
  looks.library_dir = async (kind) => {
    if (await S.deck.is_examples()) return null;
    return join(S.deck.HOME, looks.folder(kind));
  };

  looks.check_name = (name) => {
    if (!NAME.test(truthy(name) ? name : "")) throw new S.DeckError(`'${str(name)}' is not a name for a theme or layout (small letters, digits and -)`);
    return name;
  };

  looks.check_kind = (kind) => {
    if (kind !== "theme" && kind !== "layout") throw new S.DeckError("say theme or layout");
    return kind;
  };

  looks.path_in = (top, kind, name) => kind === "theme" ? join(top, name) : join(top, name + ".json");

  looks.data_path = (top, kind, name) => kind === "theme" ? join(top, name, "theme.json") : join(top, name + ".json");

  /** places.read_json(path, dict_only=True): the file's object, or null (not there, not JSON, not an object). Read
   *  here, so that the places it says a whole number as a float are remembered (FLOATS). */
  looks._read_json = async (path) => {
    let text, found;
    try { text = await fs.read_text(path); found = py.json_loads(text); }
    catch (e) { if (!S.is_error(e, [S.OSError, S.ValueError])) throw e; return null; }
    if (!py.is_dict(found)) return null;
    FLOATS.set(found, float_paths(text));
    return found;
  };

  looks._names = async (top, kind) => {
    if (!top || !(await fs.isdir(top))) return [];
    const out = [];
    for (const n of await fs.listdir(top)) {
      if (kind === "theme") { if (NAME.test(n) && await fs.isfile(join(top, n, "theme.json"))) out.push(n); }
      else if (n.endsWith(".json") && NAME.test(n.slice(0, -5))) out.push(n.slice(0, -5));
    }
    return py.sorted(out);
  };

  /** The name shown for a new theme or layout: its name in words ("my-title" → "My title"). */
  looks.label_of = (name) => {
    const said = name.replace(/-/g, " ").trim();
    return said.slice(0, 1).toUpperCase() + said.slice(1);
  };

  looks.tool_version = async () => {
    const [known, out] = await S.deck.git(S.deck.ROOT, "rev-parse", "--short", "HEAD");
    return known && out.trim() ? out.trim() : "unknown";
  };

  /** [data, where it is: a theme's folder or a layout's file, "built-in" | "library" | "customised"]. */
  looks.resolve = async (kind, name) => {
    looks.check_kind(kind);
    if (kind === "theme") name = alias(name);
    looks.check_name(name);
    const numbered = async (data) => kind === "layout" ? looks._numbered(data) : data;
    const mine = await looks.library_dir(kind);
    if (mine && await fs.isfile(looks.data_path(mine, kind, name))) {
      const data = await looks._read_json(looks.data_path(mine, kind, name));
      if (data === null) throw new S.DeckError(`${looks.folder(kind)}/${name} in the library does not parse`);
      const builtin = await fs.isfile(looks.data_path(looks.tool_dir(kind), kind, name));
      return [await numbered(data), looks.path_in(mine, kind, name), builtin ? "customised" : "library"];
    }
    if (await fs.isfile(looks.data_path(looks.tool_dir(kind), kind, name))) {
      const data = (await looks._read_json(looks.data_path(looks.tool_dir(kind), kind, name))) || {};
      return [await numbered(data), looks.path_in(looks.tool_dir(kind), kind, name), "built-in"];
    }
    throw new S.DeckError(`there is no ${kind} '${name}' (there is: ${(await looks.names(kind)).join(", ")})`);
  };

  looks.names = async (kind) => py.sorted([...new Set([...await looks._names(looks.tool_dir(kind), kind), ...await looks._names(await looks.library_dir(kind), kind)])]);

  /** A theme and the themes it extends, nearest first, as [[name, its own data, its folder]].
   *  A dark theme may extend its light twin ("extends": "generic") and give only its palette. */
  looks.chain = async (name) => {
    const out = [], seen = new Set();
    name = alias(name);
    while (truthy(name) && !seen.has(name) && out.length < 6) {
      seen.add(name);
      const [data, where] = await looks.resolve("theme", name);
      out.push([name, data, where]);
      name = typeof data.extends === "string" ? data.extends : null;
    }
    return out;
  };

  /** The data a chain of themes draws with: each top-level key from the nearest theme that has it. */
  looks.merged = (links) => {
    const data = {};
    for (const [, own] of [...links].reverse()) for (const k of Object.keys(own)) if (k !== "based_on") data[k] = own[k];
    if (links.length) {
      data.name = links[0][0];
      data.label = or(links[0][1].label, links[0][0]);
      data.extends = or(links[0][1].extends, "");
    }
    return data;
  };

  /** A theme's data as it draws, what it extends filled in. */
  looks.effective = async (name) => looks.merged(await looks.chain(name));

  /** light or dark: whether the theme's palette is a dark one ("scheme"; light when it says nothing). */
  looks.scheme_of = (data) => data.scheme === "light" || data.scheme === "dark" ? data.scheme : "light";

  looks.palette_of = (data) => ({ ...(truthy(data.palette) ? data.palette : {}) });

  /** The theme's code colours ("code": {roles}), every role filled in. */
  looks.code_of = (data) => looks.complete_code(py.is_dict(data.code) ? data.code : {});

  /** Every theme or layout there is, built-in and the library's, with how many use it. */
  looks.listing = async (kind) => {
    const out = [];
    const themes_used = kind === "theme" ? await looks._theme_users() : {};
    const layouts_used = kind === "layout" ? await looks._layout_users() : {};
    for (const name of await looks.names(kind)) {
      const [data, , source] = await looks.resolve(kind, name);
      const item = { name, label: or(data.label, name), source, based_on: or(data.based_on, ""),
        builtin: await fs.isfile(looks.data_path(looks.tool_dir(kind), kind, name)) };
      if (kind === "theme") {
        // What the pickers draw a swatch card from: the colours and fonts it draws with.
        const full = await looks.effective(name);
        const fonts = truthy(full.fonts) ? full.fonts : {};
        item.scheme = looks.scheme_of(full);
        item.extends = or(data.extends, "");
        item.palette = looks.palette_of(full);
        const role = (key) => ![null, "", "sans", "serif"].includes(get(fonts, key)) ? get(fonts, key) : or(get(fonts, get(fonts, key) === "serif" ? "serif" : "sans"), "");
        item.fonts = { heading: role("heading"), body: role("body") };
        item.used = get(themes_used, name, []);
      } else {
        const slots = truthy(data.slots) ? data.slots : [];
        item.slots = slots.filter(py.is_dict).map((s) => get(s, "name"));
        // What a new slide has in each area, where the layout says it ("heading" marks the title's area).
        item.defaults = Object.fromEntries(slots.filter((s) => truthy(s.default)).map((s) => [s.name, s.default]));
        // Linked areas: the area each one's text runs on in (theme/flow.js flow).
        item.continues = Object.fromEntries(slots.filter((s) => py.is_dict(s) && truthy(s.continues)).map((s) => [get(s, "name"), s.continues]));
        // The version a slide's data-layout names (areas.version: a hash of the areas), for choosing a layout.
        item.version = await S.areas.version(data);
        // Where each slot sits and what it starts with: the library page draws the layout's picture from these.
        item.boxes = slots.filter((s) => py.is_dict(s) && ["x", "y", "w", "h"].every((k) => is_number(s[k])))
          .map((s) => Object.fromEntries(["name", "x", "y", "w", "h", "box", "default"].filter((k) => has(s, k)).map((k) => [k, s[k]])));
        item.positioned = truthy(data.positioned);
        const frame = await looks.frame_of({ ...data, name });  // (the editor's Edit header/footer says when the layout leaves one off)
        item.header = frame.header !== false;
        item.footer = frame.footer !== false;
        item.used = get(layouts_used, name, []);
      }
      out.push(item);
    }
    // Listed as the editor's layout gallery always had them (deck.LAYOUTS), then the library's own by name.
    const first = kind === "layout" ? [...S.deck.LAYOUTS] : ["generic", "generic-dark", "liu"];
    return py.sorted(out, (i) => [first.includes(i.name) ? first.indexOf(i.name) : 99, i.name]);
  };

  looks._theme_users = async () => {
    const found = {};
    for (const [talk, manifest] of await S.deck.manifests()) {
      const theme = manifest.theme;
      const name = alias(py.is_dict(theme) ? get(theme, "name") : "");
      if (!has(found, name)) found[name] = [];
      found[name].push(talk);
    }
    return found;
  };

  // (Python walked the folders in the order the disk gave them; here they come by name)
  looks._layout_users = async () => {
    const found = {}, top = await S.deck.slides_dir();
    for (const [where, , files] of await fs.walk(top, (name) => name === "assets")) {
      for (const file of files) {
        if (!file.endsWith(".html")) continue;
        const path = join(where, file);
        let text;
        try { text = (await fs.read_text(path)).slice(0, 4096); }
        catch (e) { if (!(e instanceof S.OSError)) throw e; continue; }
        const layout = or(await S.deck.layout_of(text), "plain");
        if (!has(found, layout)) found[layout] = [];
        found[layout].push(py.path.relpath(path, top));
      }
    }
    return found;
  };

  looks.usage = async (kind, name) => get(kind === "theme" ? await looks._theme_users() : await looks._layout_users(), name, []);

  /** The Layout panel's "Apply to all slides using it…" (editor/layout-panel.js; docs/TEXT-AND-LAYOUT.md §7):
   *  the slides in layout `name` whose copy of its areas is older than the layout now (their data-layout names
   *  another version, or they have no areas yet), each given the layout's areas anew with its things in the
   *  areas of the same number (areas.relayout). `dry`: only the list, [{file, title}]. Else `files` (from the list) are rewritten:
   *  [[paths written], {file: new text}]. */
  looks.apply_layout = async (name, files = null, dry = false) => {
    looks.check_name(name);
    const layouts = await S.areas.load_layouts(S.deck.HOME);
    if (!has(layouts, name)) throw new S.DeckError(`there is no layout '${name}'`);
    const now = await S.areas.version(layouts[name]);
    const out = [];
    for (const file of await looks.usage("layout", name)) {
      const path = join(await S.deck.slides_dir(), file);
      let text;
      try { text = await fs.read_text(path); }
      catch (e) { if (!(e instanceof S.OSError)) throw e; continue; }
      const said = /<section\b[^>]*\bdata-layout\s*=\s*"([^"]*)"/.exec(text);
      if (said && words(said[1])[1] === now) continue;  // (its copy is the layout's as it is now)
      const heading = /<h[1-3][^>]*>(.*?)<\/h[1-3]>/s.exec(text);
      out.push({ file, path, text, title: heading ? heading[1].replace(/<[^>]+>|\s+/g, " ").trim() : "" });
    }
    if (dry) return out.map((o) => ({ file: o.file, title: o.title }));
    const wanted = new Set(files || []);
    const written = [], texts = {};
    for (const o of out) {
      if (!wanted.has(o.file)) continue;
      const made = await S.areas.relayout(o.text, name, layouts);
      if (made !== o.text) {
        await fs.write(o.path, made);
        written.push(o.path);
        texts[o.file] = made;
      }
    }
    return [written, texts];
  };

  // ---------------------------------------------------------------- changing them (in the library only)

  looks._need_library = async (kind) => {
    const mine = await looks.library_dir(kind);
    if (!mine) throw new S.DeckError("themes and layouts are customised in a library of your own; this is the tutorial that comes with the tool (./slide library init)");
    return mine;
  };

  /** The file written as Python's json.dumps(data, indent=2, ensure_ascii=False) had it. `rule` (THEME_FLOATS,
   *  LAYOUT_FLOATS): the numbers the tidied data holds as floats; the floats the data was read with are kept too. */
  looks._write_json = async (path, data, rule = null) => {
    await fs.write(path, dumps(data, FLOATS.get(data) || null, rule) + "\n");
  };

  looks._files_of = async (path) => {
    if (await fs.isdir(path)) return (await fs.walk(path)).flatMap(([w, , files]) => files.map((f) => join(w, f)));
    return [path];
  };

  /** "Customise": the built-in copied into the library, recorded as based_on <name>@<tool version>. Returns the files written. */
  looks.fork = async (kind, name) => {
    looks.check_kind(kind);
    looks.check_name(name);
    const mine = await looks._need_library(kind);
    const source = looks.path_in(looks.tool_dir(kind), kind, name);
    if (!(await fs.exists(source))) throw new S.DeckError(`'${name}' is not a built-in ${kind}`);
    const target = looks.path_in(mine, kind, name);
    if (await fs.exists(target)) throw new S.DeckError(`the library has its own ${kind} '${name}' already`);
    if (kind === "theme") await S.deck.copy_tree(source, target);
    else {
      await fs.makedirs(mine);
      await S.deck.copy_file(source, target);
    }
    const data = (await looks._read_json(looks.data_path(mine, kind, name))) || {};
    data.based_on = `${name}@${await looks.tool_version()}`;
    await looks._write_json(looks.data_path(mine, kind, name), data);
    return looks._files_of(target);
  };

  /** Back to the built-in: the library's copy is removed. Returns the files removed. */
  looks.reset = async (kind, name) => {
    looks.check_kind(kind);
    looks.check_name(name);
    const mine = await looks._need_library(kind);
    const target = looks.path_in(mine, kind, name);
    if (!(await fs.exists(target))) throw new S.DeckError(`the library has no ${kind} '${name}' of its own`);
    if (!(await fs.exists(looks.path_in(looks.tool_dir(kind), kind, name)))) throw new S.DeckError(`'${name}' is the library's own, not a customised built-in; it has nothing to go back to`);
    const gone = await looks._files_of(target);
    if (await fs.isdir(target)) await fs.rmtree(target); else await fs.remove(target);
    return gone;
  };

  /** A copy under another name, in the library (label: the name shown, else made from the file's).
   *  Returns the files written. */
  looks.duplicate = async (kind, name, new_name, label = "") => {
    const [read, source] = await looks.resolve(kind, name);
    looks.check_name(new_name);
    const mine = await looks._need_library(kind);
    if ((await looks.names(kind)).includes(new_name)) throw new S.DeckError(`there is a ${kind} '${new_name}' already`);
    const target = looks.path_in(mine, kind, new_name);
    if (kind === "theme") await S.deck.copy_tree(source, target);
    else {
      await fs.makedirs(mine);
      await S.deck.copy_file(source, target);
    }
    const data = { ...read, name: new_name, label: cut(str(or(label, "")).trim(), 80) || looks.label_of(new_name),
      based_on: await fs.exists(looks.path_in(looks.tool_dir(kind), kind, name)) ? `${name}@${await looks.tool_version()}` : name };
    if (kind === "layout" && !truthy(data.positioned)) {
      // The copy's own rules name its own class: the original's would never match a slide in the copy.
      data.css = looks.swap_classes(iterate(or(data.css, [])).join("\n"), { [name]: [new_name] }).split("\n");
    }
    await looks._write_json(looks.data_path(mine, kind, new_name), keep_floats(kind === "layout" ? await S.deck.areas_unnumbered(data) : data, read));
    return looks._files_of(target);
  };

  /** The name people see (its "label") changed; the file's name, which the slides or presentations hold, stays.
   *  A name another one is shown by is refused. Returns the files written. */
  looks.rename = async (kind, name, label) => {
    looks.check_kind(kind);
    looks.check_name(name);
    const mine = await looks._need_library(kind);
    const data = await looks._read_json(looks.data_path(mine, kind, name));
    if (data === null) throw new S.DeckError(`'${name}' is not the library's own ${kind}`);
    label = cut(squeeze(str(or(label, ""))), 60);
    if (!label) throw new S.DeckError("give it a name");
    for (const other of await looks.names(kind)) {
      const [its, , source] = await looks.resolve(kind, other);
      const shown = str(or(its.label, other));
      // (a built-in's label explains itself after a colon, and is shown without that)
      if (other !== name && (source !== "library" ? shown.split(":")[0] : shown).trim().toLowerCase() === label.toLowerCase()) {
        throw new S.DeckError(`there is a ${kind} called ${label} already`);
      }
    }
    await looks._write_json(looks.data_path(mine, kind, name), keep_floats({ ...data, label }, data));
    return [looks.data_path(mine, kind, name)];
  };

  /** A theme or layout of the library's own, removed (a customised built-in: see reset). `delete` in Python. */
  looks.delete = async (kind, name, force = false) => {
    looks.check_kind(kind);
    looks.check_name(name);
    const mine = await looks._need_library(kind);
    const target = looks.path_in(mine, kind, name);
    const builtin = await fs.exists(looks.path_in(looks.tool_dir(kind), kind, name));
    if (!(await fs.exists(target))) throw new S.DeckError(`'${name}' is not the library's own ${kind}` + (builtin ? " (a built-in cannot be deleted)" : ""));
    if (kind === "theme" && !builtin) {
      const heirs = [];
      for (const n of await looks.names("theme")) if (n !== name && (await looks.resolve("theme", n))[0].extends === name) heirs.push(n);
      if (heirs.length) throw new S.DeckError(`the theme ${heirs.join(", ")} extends ${name}; delete or change that first`);
    }
    const users = await looks.usage(kind, name);
    if (users.length && !force && !builtin) throw new looks.Used(`the ${kind} ${name}`, users);
    const gone = await looks._files_of(target);
    if (await fs.isdir(target)) await fs.rmtree(target); else await fs.remove(target);
    return gone;
  };

  looks._rgb = (value) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);

  looks._hex = (c) => "#" + c.map((v) => num.round(Math.max(0.0, Math.min(1.0, v)) * 255).toString(16).padStart(2, "0")).join("");

  looks._mix = (a, b, t) => a.map((x, i) => x * (1 - t) + b[i] * t);

  // WCAG contrast of two colours (#rrggbb here); prefs owns it
  looks.contrast = (fg, bg) => S.prefs.contrast(fg, bg);

  /** A dark palette made from a light one: a near-black tinted with the accent, light text, and
   *  the accent, alert and ok colours lightened until they read on it (4.5:1, WCAG AA). */
  looks.dark_palette = async (light) => {
    const pick = (role, fallback) => looks._colour(get(light, role)) ? light[role] : fallback;
    const accent = looks._rgb(pick("accent", "#2563eb"));
    const background = looks._hex(looks._mix(accent, [0.055, 0.06, 0.075], 0.9));
    const text = "#e6e8eb";

    const lift = async (colour, target = 4.5) => {
      let out = colour, t = 0.0;
      while (await looks.contrast(out, background) < target && t < 1) {
        t += 0.05;
        out = looks._hex(looks._mix(looks._rgb(colour), [1, 1, 1], t));
      }
      return out;
    };
    return { accent: await lift(looks._hex(accent)), background, text, heading: "#ffffff",
      muted: await lift(looks._hex(looks._mix(looks._rgb(text), looks._rgb(background), 0.4))), panel: looks._hex(looks._mix(looks._rgb(background), [1, 1, 1], 0.06)),
      alert: await lift(pick("alert", "#d92d20")), ok: await lift(pick("ok", "#12805c")) };
  };

  /** "Duplicate as dark": a theme of the library's own that extends this one with a dark palette
   *  made from its light one (and dark code colours); everything else comes from this one. */
  looks.duplicate_dark = async (name, new_name = null, shown = "") => {
    const full = await looks.effective(name);
    new_name = looks.check_name(or(new_name, `${name}-dark`));
    const mine = await looks._need_library("theme");
    if ((await looks.names("theme")).includes(new_name)) throw new S.DeckError(`there is a theme '${new_name}' already`);
    const label = str(or(full.label, name)).replace(/\s+light$/i, "");
    const data = looks.tidy_theme({ label: cut(str(or(shown, "")).trim(), 80) || `${label} dark`, extends: name, scheme: "dark",
      palette: await looks.dark_palette(looks.palette_of(full)), code: { ...looks.complete_code(CODE_STYLES["one-dark"]) } }, new_name);
    await looks._write_json(looks.data_path(mine, "theme", new_name), data, THEME_FLOATS);
    return [looks.data_path(mine, "theme", new_name)];
  };

  looks._colour = (value) => typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);

  looks._length = (value) => typeof value === "string" && /^\d+(\.\d+)?(px|em|rem)$/.test(value);

  /** A theme's text styles as they may be written ({} for none), or DeckError: what each says, nothing empty. */
  looks.tidy_styles = (styles) => {
    if (styles === null || styles === undefined) return {};
    const known = STYLES.map(([k]) => k);
    if (!py.is_dict(styles) || Object.keys(styles).some((k) => !known.includes(k) || !py.is_dict(styles[k]))) {
      throw new S.DeckError("styles: an object of " + known.join(", ") + ", each an object");
    }
    const out = {};
    for (const key of known) {
      const own = truthy(get(styles, key)) ? styles[key] : {}, tidy = {};
      for (const k of Object.keys(own)) {
        const v = own[k];
        const ok = (k === "font" && typeof v === "string" && v.trim() && !/[;{}<>\\]/.test(v))
          || (k === "size" && STYLE_SIZED.includes(key) && typeof v === "string" && /^\d+(\.\d+)?(px|em)$/.test(v))
          || (k === "colour" && (looks._colour(v) || STYLE_ROLES.includes(v)))
          || ((k === "bold" || k === "italic") && typeof v === "boolean")
          || (k === "caps" && ["none", "all", "small"].includes(v))
          || ((k === "before" || k === "after") && typeof v === "string" && /^\d+(\.\d+)?(px|em)$/.test(v))
          || (k === "line" && typeof v === "number" && v >= 0.5 && v <= 4);
        if (!ok) throw new S.DeckError(`styles.${key}.${k}: ${py.json_dumps(v)} is not a value it may have`);
        tidy[k] = k === "font" ? cut(squeeze(v), 300) : k === "colour" ? v.toLowerCase() : v;
      }
      if (Object.keys(tidy).length) out[key] = Object.fromEntries(STYLE_KEYS.filter((k) => has(tidy, k)).map((k) => [k, tidy[k]]));
    }
    return out;
  };

  /** The theme's text styles as CSS rules (for the cascade's `styles` layer: over the theme, under the slide's own).
   *  Normal text's font, colour, weight, slant, capitals and line spacing are the slide's, which its text inherits (a
   *  box coloured or sized by hand passes its own on); its spacing is its paragraphs' and items'. The others' are their
   *  element's own. */
  looks.styles_css = (data) => {
    let styles;
    try { styles = looks.tidy_styles(data.styles); }  // (a draft's too: nothing that is not a value of a style reaches the CSS)
    catch (e) { if (!(e instanceof S.DeckError)) throw e; styles = {}; }
    const rules = [];
    for (const [key] of STYLES) {
      const style = get(styles, key);
      if (!py.is_dict(style) || !truthy(style)) continue;
      const look = [], space = [];
      const font = style.font;
      if (typeof font === "string" && font.trim()) look.push(`font-family: ${get(STYLE_FONTS, font, font + ", var(--font)")}`);
      if (STYLE_SIZED.includes(key) && truthy(style.size)) {
        // (a quote on the Statement layout keeps that layout's larger size: the layout sets --quote-scale)
        look.push(key === "quote" ? `font-size: calc(${style.size} * var(--quote-scale, 1))` : `font-size: ${style.size}`);
      }
      const colour = style.colour;
      if (truthy(colour)) look.push(`color: ${STYLE_ROLES.includes(colour) ? "var(--" + colour + ")" : colour}`);
      if (typeof style.bold === "boolean") look.push(`font-weight: ${style.bold ? 700 : 400}`);
      if (typeof style.italic === "boolean") look.push(`font-style: ${style.italic ? "italic" : "normal"}`);
      const caps = style.caps;
      if (["none", "all", "small"].includes(caps)) {
        look.push({ none: "text-transform: none; font-variant-caps: normal", all: "text-transform: uppercase; font-variant-caps: normal",
          small: "text-transform: none; font-variant-caps: small-caps" }[caps]);
      }
      if (typeof style.line === "number") look.push(`line-height: ${num.g(style.line)}`);
      for (const [k, prop] of [["before", "margin-top"], ["after", "margin-bottom"]]) if (truthy(style[k])) space.push(`${prop}: ${style[k]}`);
      const on = `.reveal .slides section ${STYLE_ON[key]}`;
      if (key === "normal") {
        if (look.length) rules.push(`.reveal .slides section { ${look.join("; ")}; }`);
        if (space.length) rules.push(`${on} { ${space.join("; ")}; }`);
      } else if (look.length || space.length) rules.push(`${on} { ${[...look, ...space].join("; ")}; }`);
    }
    return rules.length ? "/* text styles */\n" + rules.join("\n") : "";
  };

  /** A theme's data as it may be written, or DeckError saying what is wrong. (Its steps are floats: written with
   *  THEME_FLOATS.) */
  looks.tidy_theme = (data, name) => {
    if (!py.is_dict(data)) throw new S.DeckError("a theme is an object");
    let out = { name, label: cut(squeeze(str(or(data.label, name))), 60) };
    if (truthy(data.based_on)) out.based_on = cut(str(data.based_on), 80);
    const extends_ = or(data.extends, "");
    if (truthy(extends_)) {
      if (typeof extends_ !== "string" || !NAME.test(extends_) || extends_ === name) throw new S.DeckError("extends: the name of another theme");
      out.extends = extends_;
    }
    // One palette per theme: light and dark are themes of their own.
    const palette = get(data, "palette");
    if (palette !== null || !truthy(extends_)) {
      if (!py.is_dict(palette)) throw new S.DeckError("palette: an object of colours");
      const bad = Object.keys(palette).filter((r) => !ROLES.includes(r) || !looks._colour(palette[r]));
      if (bad.length) throw new S.DeckError(`palette: ${bad.join(", ")} must be roles (${ROLES.join(", ")}) with colours as #rrggbb`);
      out.palette = Object.fromEntries(ROLES.filter((r) => has(palette, r)).map((r) => [r, palette[r].toLowerCase()]));
    }
    out.scheme = looks.scheme_of(data);
    const code = or(data.code, {});
    if (!py.is_dict(code)) throw new S.DeckError("code: the colours of code blocks, by role");
    let bad = Object.keys(code).filter((r) => !CODE_ROLES.includes(r) || !looks._colour(code[r]));
    if (bad.length) throw new S.DeckError(`code: ${bad.join(", ")} must be roles (${CODE_ROLES.join(", ")}) with colours as #rrggbb`);
    if (Object.keys(code).length) out.code = Object.fromEntries(CODE_ROLES.filter((r) => has(code, r)).map((r) => [r, code[r].toLowerCase()]));
    const kinds = or(data.type, {});
    if (!py.is_dict(kinds)) throw new S.DeckError("type: an object");
    out.type = Object.fromEntries(TYPE_KEYS.filter((k) => has(kinds, k)).map((k) => [k, kinds[k]]));
    bad = Object.keys(out.type).filter((k) => !looks._length(out.type[k]));
    const steps = or(kinds.steps, {});
    if (!py.is_dict(steps) || Object.keys(steps).some((k) => !STEPS.includes(k) || !is_number(steps[k]) || !(steps[k] >= 0.2 && steps[k] <= 5))) bad.push("steps");
    if (bad.length) throw new S.DeckError(`type: ${bad.join(", ")} must be lengths like 29px or 1.4em (steps: numbers from 0.2 to 5)`);
    out.type.steps = Object.fromEntries(STEPS.filter((k) => has(steps, k)).map((k) => [k, Number(steps[k])]));
    const fonts = or(data.fonts, {});
    if (!py.is_dict(fonts) || Object.values(fonts).some((v) => typeof v !== "string" || /[;{}<>\\]/.test(v))) throw new S.DeckError("fonts: font lists as text, without ; { } < >");
    out.fonts = Object.fromEntries(["sans", "serif", "mono"].filter((k) => has(fonts, k)).map((k) => [k, cut(squeeze(fonts[k]), 300)]));
    for (const k of ["body", "heading"]) {  // ("sans", "serif", or a font list of its own)
      if (get(fonts, k, "").trim()) out.fonts[k] = cut(squeeze(fonts[k]), 300);
    }
    const styles = looks.tidy_styles(get(data, "styles"));
    if (Object.keys(styles).length) out.styles = styles;
    const footer = or(data.footer, {});
    if (!py.is_dict(footer) || Object.values(footer).some((v) => typeof v !== "string" || length_of(v) > 200)) throw new S.DeckError("footer: three slots of text");
    out.footer = Object.fromEntries(SLOTS.map((k) => [k, get(footer, k, "")]));
    out.header = data.header === "none" ? "none" : "chapters";
    out.frame = truthy(data.frame);
    const logos = or(data.logos, {});
    if (!py.is_dict(logos) || Object.keys(logos).some((k) => (k !== "light" && k !== "dark") || typeof logos[k] !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(logos[k]))) {
      throw new S.DeckError("logos: file names for light and dark backgrounds");
    }
    out.logos = { ...logos };
    if (truthy(extends_)) {
      // A theme that extends another keeps only what it says itself; the rest comes from there.
      out = Object.fromEntries(Object.keys(out).filter((k) => has(data, k) || ["name", "label", "extends", "scheme"].includes(k)).map((k) => [k, out[k]]));
    }
    return out;
  };

  // A slot's proportional box (the layout editor's, "box": [x, y, w, h]): fractions of the room inside the theme's
  // margins, an inner edge keeping half the theme's gap (theme/deck.js proportional()). Its px box (x, y, w, h, what the
  // overlay, the library page's pictures and slides without areas read) is worked out for the default margins and gap.
  const PADS = looks.PADS = { top: 36, right: 64, bottom: 36, left: 64, gap: 48 };

  /** The px box {x, y, w, h} of a proportional box at the default margins and gap (deck.js proportional's sum), on a
   *  slide `width` px wide (1280; narrower at another size of the presentation's: deck.SIZES). */
  looks.box_px = (box, width = W) => {
    const side = (pad, size, at, length) => {
      const near = 0.001 < at && at < 0.999, far = 0.001 < at + length && at + length < 0.999;
      const start = PADS[pad] + size * at + (near ? PADS.gap / 2 : 0);
      return [start, size * length - (near ? PADS.gap / 2 : 0) - (far ? PADS.gap / 2 : 0)];
    };
    const [x, w] = side("left", width - PADS.left - PADS.right, box[0], box[2]);
    const [y, h] = side("top", H - PADS.top - PADS.bottom, box[1], box[3]);
    return { x: num.round(x), y: num.round(y), w: Math.max(8, num.round(w)), h: Math.max(8, num.round(h)) };
  };

  /** A proportional box: four numbers, each kept to four decimals; a little beyond the room is allowed (into the margins). */
  looks.tidy_box = (value, where) => {
    let box;
    try { box = iterate(value).map((v) => num.round_to(num.float(v), 4)); }
    catch (e) { if (!failed_number(e)) throw e; throw new S.DeckError(`${where}: box is four fractions, x, y, w and h`); }
    if (box.length !== 4 || !box.every((v) => v >= -0.5 && v <= 1.5) || box[2] <= 0 || box[3] <= 0) {
      throw new S.DeckError(`${where}: box is four fractions, x, y, w and h, of the room inside the margins`);
    }
    return box;
  };

  /** A layout's data as it is used, its areas numbered in the order given (written without the numbers: save). (An
   *  area's box is floats: written with LAYOUT_FLOATS.) */
  looks.tidy_layout = (data, name) => {
    if (!py.is_dict(data)) throw new S.DeckError("a layout is an object");
    const out = { name, label: cut(squeeze(str(or(data.label, name))), 60) };
    if (truthy(data.based_on)) out.based_on = cut(str(data.based_on), 80);
    const slots = [];
    let n = 0;
    for (const s of iterate(or(data.slots, []))) {
      n += 1;
      if (!py.is_dict(s)) throw new S.DeckError(`area ${n}: an object with its box`);
      const part = get(s, "box") !== null ? looks.tidy_box(s.box, `area ${n}`) : null;
      let box;
      try {
        box = truthy(part) ? looks.box_px(part) : Object.fromEntries(["x", "y", "w", "h"].map((k) => [k, num.round(num.float(get(s, k, 0)))]));
        for (const k of Object.keys(box)) box[k] = Math.max(0, Math.min(k === "x" || k === "w" ? W : H, box[k]));
      } catch (e) { if (!failed_number(e)) throw e; throw new S.DeckError(`area ${n}: x, y, w and h are numbers of slide pixels`); }
      box.w = Math.max(8, Math.min(box.w, W - box.x));
      box.h = Math.max(8, Math.min(box.h, H - box.y));
      slots.push({ name: String(n), ...box, ...(truthy(part) ? { box: part } : {}), ...([...S.deck.DEFAULTS].includes(get(s, "default")) ? { default: s.default } : {}),
        ...(truthy(s.continues) ? { continues: str(s.continues) } : {}) });
    }
    for (const s of slots) {  // (what runs over goes on in another area of the layout, or nowhere)
      if (get(s, "continues") === s.name || !slots.some((o) => o.name === get(s, "continues"))) delete s.continues;
    }
    out.slots = slots;
    out.positioned = truthy(data.positioned);
    for (const part of FRAME) {  // whether (and, positioned, where) the header and footer show: true, false or a box
      const value = get(data, part);
      if (typeof value === "boolean") out[part] = value;
      else if (py.is_dict(value)) {
        const box = looks._frame_box(value);
        if (!box) throw new S.DeckError(`${part}: true, false, or a box with x, y, w and h in slide pixels`);
        out[part] = box;
      } else if (value !== null) throw new S.DeckError(`${part}: true, false, or a box with x, y, w and h in slide pixels`);
    }
    let css = or(data.css, []);
    if (typeof css === "string") css = splitlines(css);
    if (!Array.isArray(css) || css.some((line) => typeof line !== "string" || line.includes("</"))) throw new S.DeckError("css: lines of CSS");
    out.css = css;
    return out;
  };

  /** Writes a theme's or layout's data (and a theme's own CSS); a built-in is customised first. Returns the files written. */
  looks.save = async (kind, name, data, css = null) => {
    looks.check_kind(kind);
    looks.check_name(name);
    const mine = await looks._need_library(kind);
    const written = [];
    if (!(await fs.exists(looks.path_in(mine, kind, name))) && await fs.exists(looks.path_in(looks.tool_dir(kind), kind, name))) written.push(...await looks.fork(kind, name));
    const old = (await looks._read_json(looks.data_path(mine, kind, name))) || {};
    data = { ...data, based_on: or(data.based_on, old.based_on, "") };
    if (kind === "theme" && truthy(data.extends)) {
      // The editor shows a theme as it draws, what it extends filled in; only what differs is written.
      const parent = await looks.effective(data.extends);
      data = Object.fromEntries(Object.keys(data).filter((k) => ["label", "based_on", "extends", "scheme", "palette"].includes(k) || !equal(get(parent, k), data[k])).map((k) => [k, data[k]]));
    }
    const tidy = kind === "theme" ? looks.tidy_theme(data, name) : looks.tidy_layout(data, name);
    await looks._write_json(looks.data_path(mine, kind, name), kind === "layout" ? await S.deck.areas_unnumbered(tidy) : tidy, kind === "layout" ? LAYOUT_FLOATS : THEME_FLOATS);
    written.push(looks.data_path(mine, kind, name));
    if (kind === "theme" && typeof css === "string") {
      if (css.includes("</")) throw new S.DeckError("theme.css: CSS only");
      const path = join(mine, name, "theme.css");
      await fs.write(path, css.endsWith("\n") || !css ? css : css + "\n");
      written.push(path);
    }
    if (kind === "theme") written.push(...await S.fonts.carry(await looks.named_fonts(await looks.effective(name))));  // (a font of your own folder it starts using: into the library's fonts/)
    return written;
  };

  /** A presentation's "theme" ({"name", and what it changes}) as it is set: the fonts of your own folder it names that
   *  the library does not hold, copied into the library's fonts/ (fonts.js carry). Returns the files written. */
  looks.carry_talk_fonts = async (theme) => {
    if (!py.is_dict(theme)) return [];
    let named = await looks.named_fonts(theme);
    if (typeof theme.name === "string" && theme.name) {
      try { named = [...await looks.named_fonts(await looks.effective(get(looks.ALIASES, theme.name, theme.name))), ...named]; }
      catch (e) { if (!S.is_error(e, [S.DeckError, S.OSError])) throw e; }  // (a theme not there draws as the default; its fonts are none of your folder's)
    }
    return S.fonts.carry(named);
  };

  /** What in the open library still uses a font (the Fonts window's Remove asks first): ["the theme X", "the presentation
   *  Y", "the slide topic/name"], the themes of the library that name it, the presentations whose theme does, and the
   *  slides whose own style names it (font-family). */
  looks.font_users = async (family) => {
    const key = (name) => fontfile().key(name);
    const keys = async (names) => { const out = new Set(); for (const n of names) out.add(await key(n)); return out; };
    const want = await key(family), out = [];
    const mine = await looks.library_dir("theme");
    for (const name of mine ? await looks.names("theme") : []) {
      if (!(await fs.isdir(join(mine, name)))) continue;
      try {
        const full = await looks.effective(name);
        if ((await keys(await looks.named_fonts(full))).has(want)) out.push(`the theme ${or(full.label, name)}`);
      } catch (e) { if (!S.is_error(e, [S.DeckError, S.OSError, S.ValueError])) throw e; }
    }
    for (const [talk, manifest] of await S.deck.manifests()) {
      if ((await keys(await looks.named_fonts(py.is_dict(manifest.theme) ? manifest.theme : {}))).has(want)) out.push(`the presentation ${talk}`);
    }
    const top = await S.deck.slides_dir();
    for (const [where, , files] of await fs.walk(top, (name) => name === "assets" || name === ".cache")) {
      for (const file of files) {
        if (!file.endsWith(".html")) continue;
        let text;
        try { text = await fs.read_text(join(where, file)); }
        catch (e) { if (!S.is_error(e, [S.OSError, S.UnicodeError])) throw e; continue; }
        if ((await keys(await looks.slide_fonts(text))).has(want)) out.push("the slide " + py.path.relpath(where, top));
      }
    }
    return out;
  };

  /** One slot of a theme's footer, from the editor's "Use for the theme…" (editor/footer.js): the
   *  other two kept as the theme draws them; a built-in is customised first. Returns the files written. */
  looks.set_footer = async (name, slot, text) => {
    looks.check_name(name);
    if (!SLOTS.includes(slot) || typeof text !== "string" || length_of(text) > 200) throw new S.DeckError("a footer slot is left, center or right, with at most 200 characters of text");
    const mine = await looks._need_library("theme");
    const written = [];
    if (!(await fs.exists(looks.path_in(mine, "theme", name)))) {
      if (!(await fs.exists(looks.path_in(looks.tool_dir("theme"), "theme", name)))) throw new S.DeckError(`there is no theme '${name}'`);
      written.push(...await looks.fork("theme", name));
    }
    const path = looks.data_path(mine, "theme", name);
    const own = await looks._read_json(path);
    if (own === null) throw new S.DeckError(`themes/${name} in the library does not parse`);
    const drawn = or((await looks.effective(name)).footer, {});
    const footer = Object.fromEntries(SLOTS.map((k) => [k, str(get(drawn, k, ""))]));
    footer[slot] = text;
    await looks._write_json(path, keep_floats(looks.tidy_theme({ ...own, footer }, name), own), THEME_FLOATS);
    written.push(path);
    return written;
  };

  /** A logo (role "light" or "dark") or a font file dropped into a library theme's folder. Returns the files written.
   *  `chunks`: the file's bytes (a Uint8Array, or a list of them). Python wrote a `.part` file and renamed it; here
   *  the file is written at once, and one that is too large leaves nothing behind. */
  looks.save_file = async (name, role, wanted, chunks) => {
    const mine = await looks._need_library("theme");
    const written = [];
    if (!(await fs.exists(looks.path_in(mine, "theme", name)))) {
      if (await fs.exists(looks.path_in(looks.tool_dir("theme"), "theme", name))) written.push(...await looks.fork("theme", name));
    }
    if (!(await fs.isdir(looks.path_in(mine, "theme", name)))) throw new S.DeckError(`the library has no theme '${name}'`);
    const base = py.path.basename(str(or(wanted, "")).replace(/\\/g, "/"));
    let [stem, ext] = py.path.splitext(base);
    ext = ext.toLowerCase();
    stem = stem.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "") || "file";
    let target;
    if (role === "font") {
      if (!FONT_FILES.includes(ext)) throw new S.DeckError(`a font file is one of ${FONT_FILES.join(", ")}`);
      target = join(mine, name, "fonts", stem + ext);
    } else if (role === "light" || role === "dark") {
      if (!LOGO_FILES.includes(ext)) throw new S.DeckError(`a logo is one of ${LOGO_FILES.join(", ")}`);
      target = join(mine, name, `logo-${role}-${stem}${ext}`);
    } else throw new S.DeckError("say light, dark or font");
    const body = chunks instanceof Uint8Array ? chunks : py.concat([...chunks].map(py.bytes));
    if (body.length > 5 * 1024 * 1024) throw new S.DeckError("a logo or font is at most 5 MB");
    await fs.write(target, body);
    written.push(target);
    if (role === "light" || role === "dark") {
      const path = looks.data_path(mine, "theme", name);
      const data = (await looks._read_json(path)) || {};
      if (!has(data, "logos")) data.logos = {};
      data.logos[role] = py.path.basename(target);
      await looks._write_json(path, data);
      written.push(path);
    }
    return written;
  };

  /** The font files in a theme's folder, as [family, file relative to the folder]. */
  looks.fonts_of = async (name) => (await looks._fonts_in(name)).map(([family, file]) => [family, file]);

  /** The font files of a theme and of what it extends, as [family, file, whose folder, the folder]. */
  looks._fonts_in = async (name) => {
    let links;
    try { links = await looks.chain(name); }
    catch (e) { if (!(e instanceof S.DeckError)) throw e; return []; }
    const out = [], seen = new Set();
    for (const [owner, , where] of links) {
      const top = join(where, "fonts");
      if (!(await fs.isdir(top))) continue;
      for (const f of py.sorted(await fs.listdir(top))) {
        if (FONT_FILES.some((ext) => f.toLowerCase().endsWith(ext)) && !seen.has(f)) {
          seen.add(f);
          out.push([py.path.splitext(f)[0], "fonts/" + f, owner, where]);
        }
      }
    }
    return out;
  };

  /** [whose folder, the folder] of the nearest theme in the chain that has the file, or null. */
  looks._find = async (links, file) => {
    for (const [owner, , where] of links) if (await fs.isfile(join(where, file))) return [owner, where];
    return null;
  };

  const FONT_TYPES = looks.FONT_TYPES = { ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf" };

  const font_lists = (data) => {
    const fonts = or(data.fonts, {});
    return ["sans", "serif", "mono", "heading", "body"].filter((k) => typeof get(fonts, k) === "string" && fonts[k] !== "sans" && fonts[k] !== "serif").map((k) => fonts[k]);
  };

  /** The families a theme's font lists name (fonts.sans, serif, mono, and heading and body where they are lists), in order. */
  looks.named_fonts = async (data) => {
    const out = [];
    for (const text of font_lists(data)) out.push(...await fontfile().families(text));
    return [...new Set(out)];
  };

  /** The keys (fontfile.key) of the families a theme asks for outright: named first in one of its font lists, or right
   *  after the font they stand in for ("Arial", "Liberation Sans"); a family further down a list is a fallback. A Set. */
  looks.asked_fonts = async (data) => {
    const out = new Set(), key = (name) => fontfile().key(name);
    for (const text of font_lists(data)) {
      const names = await fontfile().families(text);
      for (let i = 0; i < names.length; i++) {
        if (i === 0 || await key(await S.fonts.stand_in(names[i - 1])) === await key(names[i])) out.add(await key(names[i]));
      }
    }
    return out;
  };

  /** One file a face (weight and style) for the browser, of a family's files (fonts.files_of): where a face has a WOFF2
   *  and another file (a WOFF or TrueType kept beside it for a PowerPoint export to unpack: pptx_out.embed_fonts), the
   *  WOFF2, then WOFF, TrueType, OpenType; so a face is declared once and an exported file carries it once. */
  looks.browser_faces = (found) => {
    const order = Object.keys(FONT_TYPES);
    const rank = (f) => { const ext = py.path.splitext(f.file)[1].toLowerCase(); return order.includes(ext) ? order.indexOf(ext) : order.length; };
    const face = (f) => py.json_dumps([f.weight, f.style]), faces = new Map();
    for (const f of py.sorted(found, rank)) if (!faces.has(face(f))) faces.set(face(f), f);
    return found.filter((f) => faces.get(face(f)) === f);
  };

  /** @font-face rules for the families the theme names that the library's fonts/ folder holds, else that come with the
   *  tool where the theme asks for them (asked_fonts: not a fallback further down a list, which would put a font that is
   *  seldom drawn into every exported file), each under the name the theme spells it with (fonts.js); served
   *  from /theme/looks/fonts/<file>, or inside the CSS (`inline`). */
  looks.library_font_faces = async (data, inline = false) => {
    const out = [], asked = await looks.asked_fonts(data);
    for (const family of await looks.named_fonts(data)) {
      const found = await S.fonts.files_of(family);
      if (found.length && py.path.dirname(found[0].path) === S.fonts.SHIPPED && !asked.has(await fontfile().key(family))) continue;
      out.push(...await looks._face_rules(family, found, inline));
    }
    return out;
  };

  /** A family's @font-face rules, one a face (browser_faces), under the name it is spelt with; inside the CSS (`inline`). */
  looks._face_rules = async (family, found, inline) => {
    const out = [];
    for (const f of looks.browser_faces(found)) {
      const src = inline
        ? `url(data:${get(FONT_TYPES, py.path.splitext(f.file)[1].toLowerCase(), "application/octet-stream")};base64,${base64(await fs.read(f.path))})`
        : `url("/theme/looks/fonts/${py.quote(f.file)}")`;
      out.push(`@font-face { font-family: ${looks._string(family)}; src: ${src}; font-weight: ${str(f.weight)}; font-style: ${str(f.style)}; font-display: block; }`);
    }
    return out;
  };

  // A slide's own font (manual formatting, format/SPEC.md): font-family in a style, its value a font list ('Lato' quoted).
  looks.SAID_FONT = /font-family\s*:\s*([^;"'}>]*(?:["'][^"']*["'][^;"'}>]*)*)/gi;

  /** The families the slides' own styles name (font-family), in order, once each. */
  looks.slide_fonts = async (text) => {
    const found = [];
    for (const m of str(or(text, "")).replace(/&quot;/g, '"').matchAll(looks.SAID_FONT)) found.push(...await fontfile().families(m[1]));
    return [...new Set(found)];
  };

  /** @font-face rules for families a slide names itself that the library's fonts/, your fonts folder or the tool has
   *  (an installed one needs none): served as /theme/looks/fonts.css?names=A|B (theme/deck.js asks for the ones its
   *  slides name), or inside an exported file's CSS (`inline`: only the fonts its slides name, so a file carries no other). */
  looks.slide_font_faces = async (families, inline = false) => {
    const out = [];
    for (const family of [...new Set(families)].slice(0, 40)) {
      if (typeof family === "string" && family.trim()) out.push(...await looks._face_rules(family.trim(), await S.fonts.files_of(family.trim()), inline));
    }
    return out;
  };

  // ---------------------------------------------------------------- CSS

  looks._string = (text) => '"' + str(text).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, " ") + '"';

  looks._url = async (where, name, file, inline) => {
    if (inline) {
      const path = join(where, file);
      const kind = py.guess_type(path) || (file.endsWith(".woff2") ? "font/woff2" : "application/octet-stream");
      return `url(data:${kind};base64,${base64(await fs.read(path))})`;
    }
    return `url("/theme/looks/theme/${name}/${file}")`;
  };

  /** A picture of the theme's (a logo) small enough to go inside the CSS on the served pages too. */
  looks._small_picture = async (path) => LOGO_FILES.some((ext) => path.toLowerCase().endsWith(ext)) && await fs.getsize(path) <= 64 * 1024;

  const SPACED = looks.SPACED = { ".reveal .slides section": ["p", "li", "table"], ".reveal p": ["p"], ".reveal li": ["li"], ".reveal h2": ["heading"],
    ".reveal h1, .reveal h2, .reveal h3, .reveal h4": ["heading"], ".reveal table": ["table"],
    ".reveal th, .reveal td": ["table"] };  // (a rule's whole selector: the text it spaces; a table's cells: their line height)

  /** deck.css and the theme's own CSS (what it extends first), as spacing and mark_colour read them. */
  const theme_texts = async (name) => {
    const texts = [];
    let links;
    try {
      texts.push(await fs.read_text(join(S.deck.APP, "theme", "deck.css")));
      links = await looks.chain(name);
    } catch (e) {
      if (!S.is_error(e, [S.OSError, S.DeckError])) throw e;
      links = await looks.chain(looks.DEFAULT_THEME);
    }
    for (const [, , where] of [...links].reverse()) {
      try { texts.push(await fs.read_text(join(where, "theme.css"))); }
      catch (e) { if (!(e instanceof S.OSError)) throw e; }
    }
    return texts;
  };
  /** The plain rules of a stylesheet, its comments left out: [[selector, body]]. */
  const rules_of = (text) => [...text.replace(/\/\*.*?\*\//gs, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1], m[2]]);

  /** How a theme spaces text where a slide says nothing, as deck.css and the theme's CSS (what it extends first) say it
   *  in their plain rules (SPACED; a rule for a kind of slide, a layout's or a slide's own are not looked at): {"p" |
   *  "li" | "heading" | "table": {"line": its line height over its size, "before", "after": [a number, "em" or "px"]}}
   *  (a table's: its cells' line height). An estimate, for a converter without a browser (and for telling a measured
   *  spacing from the theme's); spaced_px() in px. */
  looks.spacing = async (name) => {
    const out = {};
    for (const k of ["p", "li", "heading", "table"]) out[k] = { line: 1.35, before: [0.0, "px"], after: [0.0, "px"] };
    // (a table's also its text's size, in em of the slide's, and its cells' padding: top, right, bottom, left)
    Object.assign(out.table, { size: 0.85, pad: [[0.25, "em"], [0.7, "em"], [0.25, "em"], [0.7, "em"]] });
    const length = (v) => /^-?[\d.]+(em|px)$/.test(v) ? [num.float(v.slice(0, -2)), v.slice(-2)] : v === "0" || v === "auto" ? [0.0, "px"] : null;
    for (const text of await theme_texts(name)) {
      for (const [selector, body] of rules_of(text)) {
        const kinds = get(SPACED, squeeze(selector));
        const said = new Map();
        for (const d of body.split(";")) {
          const cut_at = d.indexOf(":"), v = cut_at < 0 ? "" : d.slice(cut_at + 1);
          if (v.trim()) said.set((cut_at < 0 ? d : d.slice(0, cut_at)).trim().toLowerCase(), v.trim());
        }
        const say = (key, fallback) => said.has(key) ? said.get(key) : fallback;
        for (const kind of kinds || []) {
          const line = say("line-height", "");
          if (/^[\d.]+$/.test(line)) out[kind].line = num.float(line);
          const parts = words(say("margin", "")).map(length);
          if (parts.length && !parts.includes(null)) { out[kind].before = parts[0]; out[kind].after = parts[parts.length > 2 ? 2 : 0]; }
          for (const side of ["top", "bottom"]) {
            if (length(say(`margin-${side}`, "x"))) out[kind][side === "top" ? "before" : "after"] = length(said.get(`margin-${side}`));
          }
          if (kind === "table") {
            const size = say("font-size", "");
            if (selector.trim().endsWith("table") && /^[\d.]+em$/.test(size)) out.table.size = num.float(size.slice(0, -2));
            const pads = words(say("padding", "")).map(length);
            if (pads.length && !pads.includes(null) && pads.length <= 4) out.table.pad = [[0, 0, 0, 0], [0, 1, 0, 1], [0, 1, 2, 1], [0, 1, 2, 3]][pads.length - 1].map((i) => pads[i]);
            ["top", "right", "bottom", "left"].forEach((side, k) => {
              if (length(say(`padding-${side}`, "x"))) out.table.pad[k] = length(said.get(`padding-${side}`));
            });
          }
        }
      }
    }
    return out;
  };

  /** The colour a theme draws list marks in, as deck.css and the theme's CSS (what it extends first) say it: the
   *  --mark it sets on .reveal or its lists (deck.css draws marks in var(--mark, var(--accent))), or, in an older theme,
   *  its own `.reveal li::marker` colour: a role ("accent"), a #rrggbb, or "" for the item's own colour (currentColor,
   *  inherit). */
  looks.mark_colour = async (name) => {
    let found = "accent";  // (deck.css's, without --mark)
    const lists = new Set([".reveal", ".reveal ul", ".reveal ol", ".reveal li", ".reveal ul, .reveal ol", ".reveal :is(ul, ol)"]);
    for (const text of await theme_texts(name)) {
      for (const [whole, body] of rules_of(text)) {
        const selector = squeeze(whole);
        const said = lists.has(selector) ? /(?:^|;)\s*--mark\s*:\s*([^;]+)/.exec(body)
          : selector === ".reveal li::marker" ? /(?:^|;)\s*color\s*:\s*([^;]+)/.exec(body) : null;
        if (said) {
          const value = said[1].trim().toLowerCase();
          // (deck.css's own var(--mark, var(--accent)): the accent)
          const role = /^var\(--mark,\s*var\(--([a-z]+)\)\)$/.exec(value) || /^var\(--([a-z]+)(?:\s*,[^)]*)?\)+$/.exec(value);
          found = role ? role[1] : /^#[0-9a-f]{6}$/.test(value) ? value : "";
        }
      }
    }
    return found;
  };

  /** spacing()'s table rule: its cells' padding [top, right, bottom, left] in px for cells of text `size` px. */
  looks.cell_pad_px = (rule, size) => (truthy(rule.pad) ? rule.pad : [[0.25, "em"], [0.7, "em"], [0.25, "em"], [0.7, "em"]]).map((v) => num.round_to(v[1] === "em" ? v[0] * size : v[0], 2));

  /** A theme's text sizes in px: {"base", "h1", "h2", "h3", "h4"} (its type, else deck.css's: 34 px, headings in em of it). */
  looks.text_sizes = async (name) => {
    const kind = or((await looks.effective(name)).type, {});
    const px = (value, fallback) => { const m = /^\s*(-?[\d.]+)\s*(px)?\s*$/.exec(str(or(value, ""))); return m ? num.float(m[1]) : fallback; };
    const base = px(get(kind, "base"), 34);
    const sizes = { base };
    for (const [tag, fallback] of [["h1", "2.3em"], ["h2", "1.45em"], ["h3", "1.12em"], ["h4", "1em"]]) {
      const value = str(or(get(kind, tag), fallback));
      sizes[tag] = value.endsWith("em") ? num.float(value.slice(0, -2)) * base : px(value, base);
    }
    return sizes;
  };

  /** One kind of spacing(): [line, before px, after px] for text `size` px. */
  looks.spaced_px = (rule, size) => {
    const px = (v) => v[1] === "em" ? v[0] * size : v[0];
    return [rule.line, px(rule.before), px(rule.after)];
  };

  const _ORDER = [];

  /** The cascade's layers, lowest first, as deck.css names them once in its first @layer statement (the one place the
   *  order is written): vendor, app, theme, styles, manual. (Read once: the tool's own files do not change.) */
  looks.layer_order = async () => {
    if (!_ORDER.length) {
      const found = /^@layer\s+([a-z][a-z, ]*);/m.exec(await fs.read_text(join(S.deck.APP, "theme", "deck.css")));
      _ORDER.push(...found[1].split(",").map((part) => part.trim()));
    }
    return [..._ORDER];
  };

  /** CSS put in one of the cascade's layers (layer_order). Every stylesheet a slide is drawn with is in one: deck.css
   *  and references.css say theirs inside, the rest come through here (the served pages, ?layer= on a vendor file, and
   *  the one-file export alike), so a user's theme.css stays a plain file and is put in `theme` as it is read. */
  looks.layered = async (layer, css) => {
    if (!(await looks.layer_order()).includes(layer)) throw new S.ValueError("no such layer: " + layer);
    css = css.replace(/^\s*@charset\s+[^;]*;/, "");  // (allowed only first in a file)
    return css.trim() ? `@layer ${layer} {\n${css}\n} /* ${layer} */\n` : "";
  };

  /** A theme's whole CSS: its fonts, its values as custom properties, then its theme.css, in the cascade's `theme`
   *  layer; then its text styles in `styles` (styles_css). `inline` puts the files it names into the CSS (for ./slide
   *  export); `draft` is the theme editor's unsaved {"data", "css"} to show instead. */
  looks.theme_css = async (name, inline = false, draft = null) => {
    let links, missing = "";
    try { links = await looks.chain(name); }
    catch (e) {
      if (!(e instanceof S.DeckError)) throw e;
      // A theme that is gone (deleted, or never there): the talk is drawn in the generic one, and says so in its CSS.
      links = await looks.chain(looks.DEFAULT_THEME);
      missing = `/* there is no theme '${str(name)}': the ${looks.DEFAULT_THEME} theme is used */\n`;
      draft = null;
    }
    name = links[0][0];
    let data = looks.merged(links), own = null;
    if (truthy(draft)) {
      // The editor's draft is the theme as it draws (what it extends filled in).
      data = { ...data, ...(truthy(draft.data) ? draft.data : {}) };
      own = get(draft, "css");
    }
    const parts = [];
    for (const [family, file, owner, where] of await looks._fonts_in(name)) {
      parts.push(`@font-face { font-family: ${looks._string(family)}; src: ${await looks._url(where, owner, file, inline)}; font-display: block; }`);
    }
    parts.push(...await looks.library_font_faces(data, inline));
    const values = new Map();
    const fonts = or(data.fonts, {});
    for (const [key, name_] of [["sans", "--font"], ["serif", "--serif"], ["mono", "--mono"]]) if (truthy(get(fonts, key))) values.set(name_, fonts[key]);
    // Body and heading: "serif", "sans" (the default) or a font list of their own, the sans-serif list after it.
    for (const key of ["body", "heading"]) {
      const role = or(get(fonts, key), "sans");
      values.set(`--font-${key}`, role === "serif" ? "var(--serif)" : role === "sans" ? "var(--font)" : `${str(role)}, var(--font)`);
    }
    const kinds = or(data.type, {});
    for (const key of TYPE_KEYS) if (truthy(get(kinds, key))) values.set(`--type-${key}`, kinds[key]);
    const steps = or(kinds.steps, {});
    for (const key of Object.keys(steps)) values.set(`--size-${key}`, `${num.g(num.float(steps[key]))}em`);
    const footer = or(data.footer, {});
    for (const slot of SLOTS) values.set(`--deck-footer-${slot}`, looks._string(get(footer, slot, "")));
    values.set("--deck-header", looks._string(or(data.header, "chapters")));
    values.set("--deck-frame", truthy(data.frame) ? "1" : "0");
    for (const mode of ["light", "dark"]) {
      const logo = get(or(data.logos, {}), mode);
      const found = truthy(logo) ? await looks._find(links, logo) : null;
      if (found) {
        // A logo (small) is inside the CSS on the served pages too, as in an exported file: the browser
        // draws an SVG fetched by its address and one inside the page a hair apart when they are scaled,
        // and the tool and an export must draw the same pixels (viewer-check).
        values.set(`--logo-${mode}`, await looks._url(found[1], found[0], logo, inline || await looks._small_picture(join(found[1], logo))));
      }
    }
    values.set("--theme-scheme", looks.scheme_of(data));
    const palette = looks.palette_of(data), code_palette = looks.code_of(data);
    const roles = [...ROLES.filter((role) => has(palette, role)).map((role) => `--${role}: ${str(palette[role])}`),
      ...CODE_ROLES.filter((role) => has(code_palette, role)).map((role) => `--code-${role}: ${str(code_palette[role])}`)].join("; ") || "--theme: 1";
    parts.push(":root { " + [...values].map(([k, v]) => `${k}: ${str(v)}`).join("; ") + "; " + roles + "; }");
    parts.push(looks.code_styles_css());
    // Its own CSS after that of what it extends, each with the files it names from its own folder.
    // A library's copy of a built-in layout gets the theme's rules for that layout too.
    const alike = await looks.copies();
    const pieces = [];
    for (const [owner, , where] of [...links].reverse()) {
      let text;
      if (owner === name && own !== null) text = own;
      else {
        try { text = await fs.read_text(join(where, "theme.css")); }
        catch (e) { if (!(e instanceof S.OSError)) throw e; text = ""; }
      }
      // A file the theme's CSS names beside it (a picture, say) is served from the theme's folder, or put inside.
      const named = /url\(\s*["']?(?!data:|https?:|\/)([A-Za-z0-9][A-Za-z0-9._/-]*)["']?\s*\)/g;
      const urls = new Map();
      for (const m of text.matchAll(named)) {
        if (!urls.has(m[1])) urls.set(m[1], await fs.isfile(join(where, m[1])) ? await looks._url(where, owner, m[1], inline || await looks._small_picture(join(where, m[1]))) : null);
      }
      text = text.replace(named, (all, file) => urls.get(file) === null ? all : urls.get(file));
      if (text.trim()) pieces.push(`/* theme ${owner}: theme.css */\n` + looks.swap_classes(text, alike));
    }
    parts.push(pieces.join("\n") || `/* theme ${name}: theme.css */\n`);
    return missing + await looks.layered("theme", parts.join("\n")) + await looks.layered("styles", looks.styles_css(data));
  };

  const CODE_FALLBACK = looks.CODE_FALLBACK = { title: "string", type: "string", builtin: "string", variable: "string", meta: "comment", number: "text", class: "title", code: "keyword" };

  /** A code palette with every role, the missing ones as their fallbacks say (so that a style
   *  named for one block never shows a colour of the theme's for a role it does not give). */
  looks.complete_code = (palette) => {
    const out = Object.fromEntries(CODE_ROLES.filter((r) => has(palette, r)).map((r) => [r, palette[r]]));
    if (!Object.keys(out).length) return out;
    const setdefault = (role, value) => { if (!has(out, role)) out[role] = value; };
    setdefault("background", CODE_STYLES.monokai.background);
    setdefault("text", CODE_STYLES.monokai.text);
    for (const role of ["keyword", "string", "attribute", "comment"]) setdefault(role, out.text);
    for (const role of ["title", "type", "builtin", "variable", "meta", "number", "class", "code"]) setdefault(role, out[CODE_FALLBACK[role]]);
    return out;
  };

  /** The named highlight styles a slide may give one code block (class="code-style-<name>" on its <pre>). */
  looks.code_styles_css = () => Object.keys(CODE_STYLES).map((name) => `.reveal pre.code-style-${name} { ` + Object.entries(looks.complete_code(CODE_STYLES[name])).map(([r, c]) => `--code-${r}: ${c}`).join("; ") + "; }").join("\n");

  // A selector's `section` with its classes and :is() lists, as the layouts and themes write them
  // (`section.title`, `section:is(.title, .section)`); not the class .section.
  looks.SECTION_SELECTOR = /(?<![\w.-])section((?:\.[A-Za-z0-9_-]+|:is\([^()]*\))+)/g;
  looks.SECTION_PART = /\.[A-Za-z0-9_-]+|:is\([^()]*\)/g;

  /** CSS with the layout classes in its `section` selectors swapped, as {class: [classes]}:
   *  {"two-col": ["mine"]} renames, {"title": ["title", "my-title"]} makes a rule for the
   *  title layout one for a copy of it as well. */
  looks.swap_classes = (css, swap) => {
    if (!truthy(swap)) return css;

    const compound = (all, said) => {
      const out = [];
      for (const part of said.match(looks.SECTION_PART) || []) {
        if (part.startsWith(":is(")) {
          const items = [];
          for (const item of part.slice(4, -1).split(",").map((i) => i.trim())) {
            const rest = item.slice(1), at = rest.indexOf(".");  // (".statement.bg-accent" too)
            const first = at < 0 ? rest : rest.slice(0, at), dot = at < 0 ? "" : ".", more = at < 0 ? "" : rest.slice(at + 1);
            if (has(swap, first) && item.startsWith(".")) items.push(...swap[first].map((c) => `.${c}${dot}${more}`));
            else items.push(item);
          }
          out.push(":is(" + items.join(", ") + ")");
        } else if (has(swap, part.slice(1))) {
          const to = swap[part.slice(1)];
          out.push(to.length === 1 ? "." + to[0] : ":is(" + to.map((c) => "." + c).join(", ") + ")");
        } else out.push(part);
      }
      return "section" + out.join("");
    };
    return css.replace(looks.SECTION_SELECTOR, compound);
  };

  /** The built-in layout a library's layout was duplicated from ("based_on": "title@abc1234"),
   *  or null: a layout of its own, or a customised built-in (which has the built-in's name). */
  looks.base_of = async (data) => {
    const base = str(or(data.based_on, "")).split("@")[0];
    if (!base || base === get(data, "name") || !NAME.test(base) || !(await fs.isfile(looks.data_path(looks.tool_dir("layout"), "layout", base)))) return null;
    return base;
  };

  /** {built-in layout: [the library's copies of it]}: a copy looks like what it was copied from
   *  in every theme (the theme's rules for the one are made rules for the others too). */
  looks.copies = async () => {
    const out = {}, mine = await looks.library_dir("layout");
    for (const name of await looks._names(mine, "layout")) {
      if (await fs.isfile(looks.data_path(looks.tool_dir("layout"), "layout", name))) continue;
      const data = (await looks._read_json(looks.data_path(mine, "layout", name))) || {};
      const base = await looks.base_of({ ...data, name });
      if (base) {
        if (!has(out, base)) out[base] = [base];
        out[base].push(name);
      }
    }
    return out;
  };

  const FRAME = looks.FRAME = ["header", "footer"];

  /** A header's or footer's box {x, y, w, h} in slide pixels, kept on the slide, or null. */
  looks._frame_box = (value) => {
    let box;
    try {
      box = Object.fromEntries(["x", "y", "w", "h"].map((k) => {
        if (!has(value, k)) throw new TypeError(k);  // (Python's KeyError)
        const n = num.round(num.float(value[k]));
        if (!Number.isFinite(n)) throw new TypeError(k);
        return [k, n];
      }));
    } catch (e) { if (!failed_number(e)) throw e; return null; }
    box.x = Math.max(0, Math.min(W - 8, box.x));
    box.y = Math.max(0, Math.min(H - 8, box.y));
    box.w = Math.max(8, Math.min(box.w, W - box.x));
    box.h = Math.max(8, Math.min(box.h, H - box.y));
    return box;
  };

  /** Whether a layout shows the header (the section bar) and the footer, and where: {"header": …, "footer": …},
   *  each true (where the theme puts it), false (off on slides in this layout) or a box {x, y, w, h} (there).
   *  The layout's file says it with "header" and "footer"; one that says nothing (a copy made before layouts
   *  said it, or a customised built-in) takes it from the built-in layout of its name or the one it was copied
   *  from, else both are shown. The theme still decides how they look; a slide may say otherwise for itself
   *  (data-header, data-footer: "none" or "show"). */
  looks.frame_of = async (data) => {
    const out = {};
    let built_in = null;
    for (const part of FRAME) {
      let value = get(data, part);
      if (value === null) {
        if (built_in === null) {
          const base = or(await looks.base_of(data), get(data, "name"));
          const path = truthy(base) && NAME.test(str(base)) ? looks.data_path(looks.tool_dir("layout"), "layout", base) : null;
          built_in = path && await fs.isfile(path) ? (await looks._read_json(path)) || {} : {};
        }
        value = get(built_in, part, true);
      }
      out[part] = py.is_dict(value) ? looks._frame_box(value) || true : truthy(value);
    }
    return out;
  };

  /** The CSS for where a layout shows the header and footer (frame_of): off unless the slide shows it itself
   *  (.show-header, .show-footer from data-header / data-footer="show"), or placed in its box. A list of lines. */
  looks.frame_css = async (name, data) => {
    const frame = await looks.frame_of(data), section = `.reveal section.${name}`;
    const lines = [];
    if (frame.header === false) lines.push(`${section}:not(.show-header) .chrome-chapters { display: none; }`);
    if (frame.footer === false) {
      // (a theme that keeps its own footer there, a logo say, sets --keep-footer: flex on those slides; a slide's
      // own "none" is deck.css's .no-footer, left to win)
      lines.push(`${section}:not(.show-footer):not(.no-footer) .chrome-footer { display: var(--keep-footer, none); }`);
      lines.push(`${section}:not(.show-footer) .chrome-rule { display: none; }`);
    }
    for (const [part, selector] of [["header", ".chrome-chapters"], ["footer", ".chrome-footer"]]) {
      const b = frame[part];
      if (py.is_dict(b)) {
        lines.push(`${section}.${name} ${selector} { left: ${looks.across(b.x)}; top: ${b.y}px; width: ${looks.across(b.w)}; height: ${b.h}px; right: auto; bottom: auto; box-sizing: border-box; }`);
        // a theme's rule over the footer goes with it, just above
        if (part === "footer") lines.push(`${section}.${name} .chrome-rule { left: ${looks.across(b.x)}; width: ${looks.across(b.w)}; right: auto; top: ${Math.max(0, b.y - 12)}px; bottom: auto; }`);
      }
    }
    return lines;
  };

  /** A measure across a layout's 1280 px slide as CSS that follows the presentation's size: times --slide-x, the
   *  slide's width / 1280 (theme/deck.js; 1 at 16:9, so a 16:9 slide is drawn as before). The height is 720 at every size. */
  looks.across = (px, float = false) => `calc(${number(px, float)}px * var(--slide-x, 1))`;  // (float: Python held px as a float, "64.0")

  /** One layout's CSS: its own, or for a positioned layout one made from its slots' boxes.
   *  A layout of the library's own says its name (--deck-layout). (deck.js once read it to leave
   *  such a slide alone when it opened with <h1>; no slide is a title slide by its text any more.)
   *
   *  A positioned layout draws a slide that has its areas in its file by those (their own boxes); these rules are for
   *  a slide written without areas, as areas.assign has it: the first heading in the heading's area, the other things
   *  one in each of the other areas in order, the last one the room all the rest flow in. Things placed by hand are in none.
   *  Its rules are written with the layout's class twice (`section.mine.mine`) so that they win
   *  over a theme's rules for the layout a copy was made from (padding, a heading's margin). */
  looks.layout_css = async (data) => {
    const name = get(data, "name");
    const own = truthy(name) && !(await fs.isfile(looks.data_path(looks.tool_dir("layout"), "layout", name)));
    const said = own ? [`.reveal section.${name} { --deck-layout: ${looks._string(name)}; }`] : [];
    if (truthy(name) && NAME.test(str(name))) said.push(...await looks.frame_css(name, data));  // where the header and footer show
    if (!truthy(data.positioned)) {
      const css = iterate(or(data.css, [])).join("\n");
      const base = await looks.base_of(data);
      // A copy made before copies had their own rules: the original's class becomes the copy's here.
      return [base ? looks.swap_classes(css, { [base]: [name] }) : css, ...said].join("\n");
    }
    const slots = or(data.slots, []).filter(py.is_dict);
    // (a file that says a box's number as a float, "x": 64.0, is written so into the CSS, as Python's str() did)
    const float = (s, ...keys) => keys.some((k) => looks._is_float(data, "slots", or(data.slots, []).indexOf(s), k));
    const n = (s, k) => number(s[k], float(s, k));
    const section = `.reveal section.${str(name)}.${str(name)}`;
    const lines = [`/* layout ${str(name)}: positioned, made from its slots */`, ...said,
      `${section} .slide-body { padding: 0; }`];
    const free = '[style*="position:absolute"], [style*="position: absolute"]', bare = `${section}:not([data-layout]) .slide-body`;
    const title = slots.find((s) => get(s, "default") === "heading") || null;
    const onto = new Set(slots.filter((s) => truthy(s.continues)).map((s) => s.continues));
    const others = slots.filter((s) => s !== title && !onto.has(s.name));
    const heading = `:nth-child(1 of .el-text:has(> :is(h1, h2, h3):first-child):not(${free}))`;
    const flow = others.length ? others[others.length - 1] : null;
    if (flow) {
      lines.push(`${bare} { display: flex; flex-direction: column; justify-content: flex-start; align-items: flex-start; text-align: left; `
        + `padding: ${n(flow, "y")}px ${looks.across(W - flow.x - flow.w, float(flow, "x", "w"))} ${number(H - flow.y - flow.h, float(flow, "y", "h"))}px ${looks.across(flow.x, float(flow, "x"))}; }`);
    }
    // The thing is placed in the area's box; what it holds, one element (not a box of its own), fills it, as that
    // element standing alone did.
    const box = "max-width: none; max-height: none; margin: 0; box-sizing: border-box; object-fit: contain;";
    const chosen = title ? [[title, heading]] : [];
    others.slice(0, -1).forEach((s, i) => chosen.push([s, `:nth-child(${i + 1} of .el:not(${free}${title ? ", " + heading : ""}))`]));
    for (const [s, pick] of chosen) {
      lines.push(`${bare} > ${pick} { position: absolute; left: ${looks.across(s.x, float(s, "x"))}; top: ${n(s, "y")}px; width: ${looks.across(s.w, float(s, "w"))}; height: ${n(s, "h")}px; ${box} overflow: hidden; }`);
      lines.push(`${bare} > ${pick}:not(.el-group, [data-valign], [data-block], [data-direction], [data-columns]) > :only-child { width: 100%; height: 100%; ${box} }`);
    }
    return lines.join("\n");
  };

  /** deck.css's own rules for a built-in layout (a title slide's centred text, say; where the header and footer show is
   *  the layout's own, frame_css), made rules for its copies too: {layer: rules}, each in the layer its original stands
   *  in (app or manual). */
  looks._deck_css_for_copies = async (swap) => {
    let text;
    try { text = await fs.read_text(join(S.deck.APP, "theme", "deck.css")); }
    catch (e) { if (!(e instanceof S.OSError)) throw e; return {}; }
    const out = {};
    const at = text.indexOf("\n@layer manual {");
    const halves = at < 0 ? [text] : [text.slice(0, at), text.slice(at + "\n@layer manual {".length)];
    ["app", "manual"].slice(0, halves.length).forEach((layer, i) => {
      const rules = splitlines(halves[i]).filter((line) => line.trimStart().startsWith(".reveal") && line.trimEnd().endsWith("}"));
      const made = rules.map((line) => looks.swap_classes(line, swap)).filter((line) => !rules.includes(line));
      if (made.length) out[layer] = made;
    });
    return out;
  };

  /** Every layout's CSS, the library's where it has its own, in the cascade's `theme` layer, before the theme's own
   *  (deck.css's rules made for a library's copies of a built-in layout in the layer their originals are in). `draft` is
   *  the layout editor's unsaved {"name", "data"}. */
  looks.layouts_css = async (draft = null) => {
    const parts = [], names = await looks.names("layout");
    for (const name of py.sorted(names, (n) => [ORDER.includes(n) ? ORDER.indexOf(n) : 99, n])) {
      let [data] = await looks.resolve("layout", name);
      if (truthy(draft) && get(draft, "name") === name && py.is_dict(get(draft, "data"))) data = { ...draft.data, name };
      parts.push(`/* layout ${name} */\n` + await looks.layout_css(keep_floats({ ...data, name }, data)));
    }
    if (truthy(draft) && !names.includes(get(draft, "name")) && py.is_dict(get(draft, "data"))) parts.push(await looks.layout_css({ ...draft.data, name: draft.name }));
    let out = await looks.layered("theme", parts.join("\n"));
    const alike = await looks._deck_css_for_copies(await looks.copies());
    for (const layer of Object.keys(alike)) {
      out += await looks.layered(layer, "/* deck.css's rules for the built-in layouts, for the library's copies of them */\n" + alike[layer].join("\n"));
    }
    return out;
  };

  /** Changes when a theme or layout of the library changes (for the thumbnails' keys). */
  looks.stamp = async () => {
    const out = [];
    for (const kind of ["theme", "layout"]) {
      const top = await looks.library_dir(kind);
      if (top && await fs.isdir(top)) {
        for (const [where, , files] of await fs.walk(top)) for (const f of py.sorted(files)) out.push(await S.deck.stamp(join(where, f)));
      }
    }
    return out;
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: nothing of looks.py is left out. Changed in kind: `contrast` is a function that asks prefs when it
// is called (Python copied prefs.contrast while the file loaded); _read_json reads the file itself (places.read_json's
// rule, and where the file says floats); save_file takes the file's bytes at once and writes no `.part` file;
// _layout_users, font_users and _files_of walk the folders by name (Python: in the disk's order).
