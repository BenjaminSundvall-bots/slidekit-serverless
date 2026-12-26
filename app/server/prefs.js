// prefs.py carried over. The tool's own preferences: colours of its pages, fonts, size, editor defaults and keys.
//
// Defaults, documented key by key, are in core/settings.defaults.jsonc. One's own are in /config/settings.json
// (what ~/.config/slide-deck/settings.json was, beside config.json) and hold only what differs: a key that is
// missing means its default. A value that is not valid is reported and ignored, never fatal. Colour schemes are
// JSON files that give the --ui-* tokens of core/chrome.css: the built-in ones in core/schemes/, one's own in
// /config/schemes/. The worker turns the chosen schemes and the other appearance preferences into CSS (css()),
// served as /core/chrome-user.css with /config/chrome.css after it, the last word.
//
// What Python's standard library did quietly and the bytes of a file or of the CSS depend on is at the top:
// Python's JSON reader (its words for what is wrong with a file, and which numbers were written as 1.0), its JSON
// writer, repr(), "%g", round() and CRC-32.
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const prefs = S.prefs = S.prefs || {};

  // ---------------------------------------------------------------- Python, where the bytes depend on it
  // str.strip(), str.isspace() and \s in a pattern: Python's whitespace (JavaScript's differs at the edges).
  const WS = "\\t\\n\\x0b\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
  const STRIP = new RegExp(`^[${WS}]+|[${WS}]+$`, "g");
  const strip = (text) => text.replace(STRIP, "");
  /** str.splitlines(). */
  const splitlines = (text) => {
    const lines = text.split(/\r\n|[\n\r\x0b\f\x1c\x1d\x1e\x85\u2028\u2029]/);
    if (lines[lines.length - 1] === "") lines.pop();
    return lines;
  };
  const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  /** bool(value): an empty list, dict or text, 0, None and False are false. */
  const truthy = (v) => !(v === null || v === undefined || v === false || v === 0 || v === "" || (Array.isArray(v) && !v.length) || (py.is_dict(v) && !Object.keys(v).length));

  // A whole number a file wrote as a float ("1.0", "2e3") is a float in Python and is written back as "1.0";
  // JavaScript has one kind of number. FLOATS remembers, for each object or list read by json_loads below, which
  // of its keys held such a number, and json_dumps writes those as Python does.
  const FLOATS = new WeakMap();
  const is_float = (holder, key) => { const marks = FLOATS.get(holder); return !!marks && marks.has(String(key)); };
  const mark = (holder, key, float) => {
    let marks = FLOATS.get(holder);
    if (float) { if (!marks) FLOATS.set(holder, marks = new Set()); marks.add(String(key)); }
    else if (marks) marks.delete(String(key));
  };
  /** holder[key] = value, as a dict takes it (a key named "__proto__" too), with whether it is a float. */
  const put = (holder, key, value, float) => {
    if (key === "__proto__") Object.defineProperty(holder, key, { value, writable: true, enumerable: true, configurable: true });
    else holder[key] = value;
    mark(holder, key, float);
  };
  const drop = (holder, key) => { delete holder[key]; mark(holder, key, false); };
  /** {**a, **b}, and a dict comprehension over one dict (`keep(key, value)`): the floats stay floats. */
  const merged = (parts, keep) => {
    const out = {};
    for (const part of parts) for (const key of Object.keys(part)) if (!keep || keep(key, part[key])) put(out, key, part[key], is_float(part, key));
    return out;
  };

  /** repr(float). */
  const float_repr = (x) => {
    if (x !== x) return "nan";
    if (!Number.isFinite(x)) return x > 0 ? "inf" : "-inf";
    if (x === 0) return Object.is(x, -0) ? "-0.0" : "0.0";
    const [m, e] = x.toExponential().split("e"), exp = Number(e);
    const sign = m[0] === "-" ? "-" : "", digits = m.replace(/[-.]/g, "");
    if (exp < -4 || exp >= 16) return sign + digits[0] + (digits.length > 1 ? "." + digits.slice(1) : "") + "e" + (exp < 0 ? "-" : "+") + String(Math.abs(exp)).padStart(2, "0");
    if (exp < 0) return sign + "0." + "0".repeat(-exp - 1) + digits;
    if (digits.length <= exp + 1) return sign + digits + "0".repeat(exp + 1 - digits.length) + ".0";
    return sign + digits.slice(0, exp + 1) + "." + digits.slice(exp + 1);
  };
  const int_repr = (x) => Math.abs(x) >= 1e21 ? BigInt(x).toString() : String(x);
  /** "%.<decimals>f" % x and what round(x, decimals) shows: the nearest, and of two equally near the even one
   *  (toFixed takes the larger). A double is exactly halfway only when x * 2**(decimals + 1) is an odd whole number. */
  const fixed = (x, decimals) => {
    const text = Math.abs(x).toFixed(decimals), twice = Math.abs(x) * 2 ** (decimals + 1);
    const sign = x < 0 || Object.is(x, -0) ? "-" : "";
    if (!Number.isInteger(twice) || twice % 2 === 0 || Number(text[text.length - 1]) % 2 === 0) return sign + text;
    const lower = (BigInt(text.replace(".", "")) - 1n).toString().padStart(decimals + 1, "0");
    return sign + (decimals ? lower.slice(0, -decimals) + "." + lower.slice(-decimals) : lower);
  };
  /** round(x, decimals). */
  const round = (x, decimals) => Number.isFinite(x) ? Number(fixed(x, decimals)) : x;
  /** f"{x:g}": six significant digits, trailing zeros off. */
  const g = (x) => {
    if (x !== x) return "nan";
    if (!Number.isFinite(x)) return x > 0 ? "inf" : "-inf";
    if (x === 0) return Object.is(x, -0) ? "-0" : "0";
    const [m, e] = x.toExponential(5).split("e"), exp = Number(e);
    if (exp < -4 || exp >= 6) return m.replace(/\.?0+$/, "") + "e" + (exp < 0 ? "-" : "+") + String(Math.abs(exp)).padStart(2, "0");
    const text = fixed(x, 5 - exp);
    return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
  };
  // (Python's \d and int() take any script's digits, "٣" as 3; a run of ten of them is 0 to 9 in order.)
  const digit = (c) => { let code = c.codePointAt(0), n = 0; while (/^\p{Nd}$/u.test(String.fromCodePoint(code - 1))) { code -= 1; n += 1; } return n % 10; };
  const ascii_digits = (text) => text.replace(/\p{Nd}/gu, (c) => String(digit(c)));
  /** float(text): ValueError when it is not a number as Python writes one. */
  const NUMBER = new RegExp(`^[${WS}]*([+-]?)(?:(inf|infinity|nan)|((?:\\d+(?:_\\d+)*)?(?:\\.(?:\\d+(?:_\\d+)*)?)?(?:[eE][+-]?\\d+(?:_\\d+)*)?))[${WS}]*$`, "i");
  const to_float = (text) => {
    const m = NUMBER.exec(ascii_digits(text));
    if (!m || (!m[2] && !/^\.?\d/.test(m[3]))) throw new S.ValueError(`could not convert string to float: ${repr(text)}`);
    if (m[2]) return /^nan$/i.test(m[2]) ? NaN : m[1] === "-" ? -Infinity : Infinity;
    return Number(m[1] + m[3].replace(/_/g, ""));
  };
  /** repr(value), for what is said about a value that is not valid. */
  const repr = (v, holder, key) => {
    if (typeof v === "string") {
      const quote = v.includes("'") && !v.includes('"') ? '"' : "'";
      return quote + v.replace(/[\\'"\n\r\t]|[\p{C}\p{Z}]/gu, (c) => {
        if (c === " ") return c;
        if (c === "\\") return "\\\\";
        if (c === "'" || c === '"') return c === quote ? "\\" + c : c;
        if (c === "\n") return "\\n";
        if (c === "\r") return "\\r";
        if (c === "\t") return "\\t";
        const code = c.codePointAt(0);
        return code < 0x100 ? "\\x" + code.toString(16).padStart(2, "0") : code < 0x10000 ? "\\u" + code.toString(16).padStart(4, "0") : "\\U" + code.toString(16).padStart(8, "0");
      }) + quote;
    }
    if (v === null || v === undefined) return "None";
    if (typeof v === "boolean") return v ? "True" : "False";
    if (typeof v === "number") return !Number.isInteger(v) || (holder && is_float(holder, key)) ? float_repr(v) : int_repr(v);
    if (Array.isArray(v)) return "[" + v.map((item, i) => repr(item, v, i)).join(", ") + "]";
    return "{" + Object.keys(v).map((k) => repr(k) + ": " + repr(v[k], v, k)).join(", ") + "}";
  };
  /** str(value), as an f-string writes it. */
  const str = (v) => typeof v === "string" ? v : repr(v);
  /** a == b, as Python compares what JSON holds (True == 1; lists and dicts by what is in them). */
  const equal = (a, b) => {
    if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => equal(v, b[i]));
    if (py.is_dict(a) || py.is_dict(b)) {
      return py.is_dict(a) && py.is_dict(b) && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => has(b, k) && equal(a[k], b[k]));
    }
    if (typeof a === "boolean") a = +a;
    if (typeof b === "boolean") b = +b;
    return a === b || (a == null && b == null);
  };
  /** A file as text, as open(path, encoding="utf-8") read it: a byte order mark at its start stays (py.text takes
   *  it off, and Python's JSON reader says so when it meets one). OSError, UnicodeError. */
  const read_text = async (path) => {
    const bytes = await fs.read(path);
    try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); }
    catch (e) { throw new S.UnicodeError("the file is not UTF-8 text"); }
  };

  // json.loads, as Python's decoder reads (json/decoder.py, json/scanner.py and the C reader of strings, whose words
  // for a string that is wrong are the ones Python says): the same values, and for a text that
  // is not JSON a ValueError in Python's words ("Expecting ',' delimiter: line 3 column 5 (char 41)"), which the
  // Preferences popup shows the person. (py.json_loads says it in the browser's words, which differ by browser.)
  class Stop { constructor(at) { this.at = at; } }
  const json_error = (message, doc, pos) => {
    const before = doc.slice(0, pos);  // (line, column and place count characters, as Python does)
    return new S.ValueError(`${message}: line ${before.split("\n").length} column ${Array.from(before.slice(before.lastIndexOf("\n") + 1)).length + 1} (char ${Array.from(before).length})`);
  };
  const BACKSLASH = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };
  const JSON_WS = " \t\n\r";
  const skip = (s, at) => { while (at < s.length && JSON_WS.includes(s[at])) at++; return at; };
  const white = (s, at) => at < s.length && JSON_WS.includes(s[at]);
  const decode_u = (s, pos) => {
    const hex = s.slice(pos + 1, pos + 5);
    if (!/^[0-9A-Fa-f]{4}$/.test(hex)) throw json_error("Invalid \\uXXXX escape", s, pos);
    return parseInt(hex, 16);
  };
  const scanstring = (s, end) => {
    const begin = end - 1;
    let out = "";
    for (;;) {
      let i = end;
      while (i < s.length) { const c = s.charCodeAt(i); if (c === 34 || c === 92 || c < 32) break; i++; }
      if (i >= s.length) throw json_error("Unterminated string starting at", s, begin);
      out += s.slice(end, i);
      const terminator = s[i];
      end = i + 1;
      if (terminator === '"') break;
      if (terminator !== "\\") throw json_error("Invalid control character at", s, end - 1);
      if (end >= s.length) throw json_error("Unterminated string starting at", s, begin);
      const esc = String.fromCodePoint(s.codePointAt(end));
      if (esc !== "u") {
        if (!has(BACKSLASH, esc)) throw json_error("Invalid \\escape", s, end - 1);
        out += BACKSLASH[esc];
        end += 1;
      } else {
        let uni = decode_u(s, end);
        end += 5;
        if (uni >= 0xd800 && uni <= 0xdbff && s.slice(end, end + 2) === "\\u") {
          const uni2 = decode_u(s, end + 1);
          if (uni2 >= 0xdc00 && uni2 <= 0xdfff) { uni = 0x10000 + (((uni - 0xd800) << 10) | (uni2 - 0xdc00)); end += 6; }
        }
        out += uni >= 0xd800 && uni <= 0xdfff ? String.fromCharCode(uni) : String.fromCodePoint(uni);
      }
    }
    return [out, end];
  };
  const NUMBER_RE = /(-?(?:0|[1-9][0-9]*))(\.[0-9]+)?([eE][-+]?[0-9]+)?/y;
  /** [value, where it ends, whether Python holds it as a float]; Stop when no value starts there. */
  const scan_once = (s, idx) => {
    if (idx >= s.length) throw new Stop(idx);
    const next = s[idx];
    if (next === '"') return scanstring(s, idx + 1);
    if (next === "{") return json_object(s, idx + 1);
    if (next === "[") return json_array(s, idx + 1);
    if (next === "n" && s.startsWith("null", idx)) return [null, idx + 4];
    if (next === "t" && s.startsWith("true", idx)) return [true, idx + 4];
    if (next === "f" && s.startsWith("false", idx)) return [false, idx + 5];
    NUMBER_RE.lastIndex = idx;
    const m = NUMBER_RE.exec(s);
    if (m) return [Number(m[0]), idx + m[0].length, !!(m[2] || m[3])];
    if (next === "N" && s.startsWith("NaN", idx)) return [NaN, idx + 3, true];
    if (next === "I" && s.startsWith("Infinity", idx)) return [Infinity, idx + 8, true];
    if (next === "-" && s.startsWith("-Infinity", idx)) return [-Infinity, idx + 9, true];
    throw new Stop(idx);
  };
  const scan_value = (s, end) => {
    try { return scan_once(s, end); }
    catch (e) { if (e instanceof Stop) throw json_error("Expecting value", s, e.at); throw e; }
  };
  const json_object = (s, end) => {
    const pairs = {};
    let next = s.slice(end, end + 1);
    if (next !== '"') {
      if (white(s, end)) { end = skip(s, end); next = s.slice(end, end + 1); }
      if (next === "}") return [pairs, end + 1];
      if (next !== '"') throw json_error("Expecting property name enclosed in double quotes", s, end);
    }
    end += 1;
    for (;;) {
      let key, value, float;
      [key, end] = scanstring(s, end);
      if (s.slice(end, end + 1) !== ":") {
        end = skip(s, end);
        if (s.slice(end, end + 1) !== ":") throw json_error("Expecting ':' delimiter", s, end);
      }
      end += 1;
      if (white(s, end)) { end += 1; if (white(s, end)) end = skip(s, end + 1); }
      [value, end, float] = scan_value(s, end);
      put(pairs, key, value, !!float);
      next = "";
      if (end < s.length) {
        next = s[end];
        if (white(s, end)) { end = skip(s, end + 1); next = end < s.length ? s[end] : ""; }
      }
      end += 1;
      if (next === "}") break;
      if (next !== ",") throw json_error("Expecting ',' delimiter", s, end - 1);
      const comma = end - 1;
      end = skip(s, end);
      next = s.slice(end, end + 1);
      end += 1;
      if (next !== '"') {
        if (next === "}") throw json_error("Illegal trailing comma before end of object", s, comma);
        throw json_error("Expecting property name enclosed in double quotes", s, end - 1);
      }
    }
    return [pairs, end];
  };
  const json_array = (s, end) => {
    const values = [];
    let next = s.slice(end, end + 1);
    if (white(s, end)) { end = skip(s, end + 1); next = s.slice(end, end + 1); }
    if (next === "]") return [values, end + 1];
    for (;;) {
      let value, float;
      [value, end, float] = scan_value(s, end);
      values.push(value);
      mark(values, values.length - 1, !!float);
      next = s.slice(end, end + 1);
      if (white(s, end)) { end = skip(s, end + 1); next = s.slice(end, end + 1); }
      end += 1;
      if (next === "]") break;
      if (next !== ",") throw json_error("Expecting ',' delimiter", s, end - 1);
      const comma = end - 1;
      if (white(s, end)) { end += 1; if (white(s, end)) end = skip(s, end + 1); }
      if (end < s.length) next = s.slice(end, end + 1);
      if (next === "]") throw json_error("Illegal trailing comma before end of array", s, comma);
    }
    return [values, end];
  };
  /** json.loads(text). ValueError, worded as Python words it. */
  prefs.json_loads = (text) => {
    if (text.startsWith("\ufeff")) throw json_error("Unexpected UTF-8 BOM (decode using utf-8-sig)", text, 0);
    let [value, end] = scan_value(text, skip(text, 0));
    end = skip(text, end);
    if (end !== text.length) throw json_error("Extra data", text, end);
    return value;
  };
  /** json.dumps(value, indent=…, ensure_ascii=…, separators=…): as py.json_dumps, and a number read as a float
   *  from a file is written as one ("1.0"), any other as Python writes it (1e-05, not 1e-5). */
  prefs.json_dumps = (value, options) => {
    const { indent = null, ensure_ascii = true, separators = null } = options || {};
    const pad = indent == null ? null : " ".repeat(indent);
    const [item, colon] = separators || [pad == null ? ", " : ",", ": "];
    const quote = (text) => {
      const quoted = JSON.stringify(text);
      return ensure_ascii ? quoted.replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")) : quoted;
    };
    const number = (v, float) => {
      if (!Number.isFinite(v)) return v !== v ? "NaN" : v > 0 ? "Infinity" : "-Infinity";
      return float || !Number.isInteger(v) ? float_repr(v) : int_repr(v);
    };
    const write = (v, depth, float) => {
      if (v === null || v === undefined) return "null";
      if (typeof v === "boolean") return v ? "true" : "false";
      if (typeof v === "number") return number(v, float);
      if (typeof v === "string") return quote(v);
      const inner = pad == null ? "" : "\n" + pad.repeat(depth + 1), outer = pad == null ? "" : "\n" + pad.repeat(depth);
      const between = pad == null ? item : item + inner;
      if (Array.isArray(v)) return v.length ? "[" + inner + v.map((x, i) => write(x, depth + 1, is_float(v, i))).join(between) + outer + "]" : "[]";
      const keys = Object.keys(v).filter((k) => v[k] !== undefined);
      return keys.length ? "{" + inner + keys.map((k) => quote(k) + colon + write(v[k], depth + 1, is_float(v, k))).join(between) + outer + "}" : "{}";
    };
    return write(value, 0, false);
  };
  /** zlib.crc32(bytes). */
  const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc32 = (bytes) => { let c = 0xffffffff; for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

  // One change of the settings file at a time: a change reads the file, changes it and writes it back, and the
  // worker answers several pages at once (a choice a page keeps by itself, posted while another write is under way,
  // would otherwise lose its change). Python held a lock (WRITING); here the changes wait in a line, each for the
  // one before it: there are no threads, but a read and its write are apart in time all the same.
  let line = Promise.resolve();
  const WRITING = (work) => {
    const done = line.then(work);
    line = done.then(() => {}, () => {});
    return done;
  };

  // (Python made these paths as the file loaded; deck is not to be read then here, so each is made when it is asked for.)
  Object.defineProperties(prefs, {
    DEFAULTS_FILE: { get: () => py.path.join(S.deck.APP, "core", "settings.defaults.jsonc"), enumerable: true },
    TOOL_SCHEMES: { get: () => py.path.join(S.deck.APP, "core", "schemes"), enumerable: true },
    ROLES_FILE: { get: () => py.path.join(prefs.TOOL_SCHEMES, "roles.json"), enumerable: true },
    KEYSETS_FILE: { get: () => py.path.join(S.deck.APP, "core", "settings.keysets.jsonc"), enumerable: true },
  });

  prefs.config_dir = () => py.path.dirname(S.deck.CONFIG);

  prefs.user_file = () => py.path.join(prefs.config_dir(), "settings.json");

  prefs.user_schemes = () => py.path.join(prefs.config_dir(), "schemes");

  prefs.user_css = () => py.path.join(prefs.config_dir(), "chrome.css");

  // ---------------------------------------------------------------- JSON with comments
  /** // and /* *\/ comments and trailing commas out, strings left alone. */
  prefs.strip_jsonc = (text) => {
    const out = [], n = text.length;
    let i = 0;
    while (i < n) {
      const c = text[i];
      if (c === '"') {
        let j = i + 1;
        while (j < n && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
        out.push(text.slice(i, j + 1));
        i = j + 1;
      } else if (text.startsWith("//", i)) {
        while (i < n && text[i] !== "\n") i += 1;
      } else if (text.startsWith("/*", i)) {
        const end = text.indexOf("*/", i + 2);
        i = end < 0 ? n : end + 2;
      } else {
        out.push(c);
        i += 1;
      }
    }
    return out.join("").replace(new RegExp(`,([${WS}]*[}\\]])`, "g"), "$1");
  };

  /** The defaults, in the file's order, and the comment above each key (its meaning): [values, about]. */
  prefs.defaults = async () => {
    const text = await read_text(prefs.DEFAULTS_FILE);
    const values = prefs.json_loads(prefs.strip_jsonc(text));
    // A comment applies to the keys right under it, until a blank line or the next comment.
    const about = {};
    let said = [], after_key = false;
    for (const line_ of splitlines(text)) {
      const s = strip(line_);
      if (s.startsWith("// ----") || !s) {
        said = []; after_key = false;
      } else if (s.startsWith("//")) {
        if (after_key) { said = []; after_key = false; }
        said.push(strip(s.slice(2)));
      } else if (s.startsWith('"')) {
        const close = s.indexOf('"', 1);
        if (close < 0) throw new S.ValueError("substring not found");
        const key = s.slice(1, close);
        if (said.length) put(about, key, said.join(" "), false);
        after_key = true;
      }
    }
    return [values, about];
  };

  /** The base key sets besides the tool's own: {name: {key: its keys}}, each only where it differs from Default. */
  prefs.key_sets = async () => prefs.json_loads(prefs.strip_jsonc(await read_text(prefs.KEYSETS_FILE)));

  /** The defaults with the chosen base key set ("keyset") laid over them, and the keys that set gives: what a key
   *  that is not set by hand has, and so what Reset goes back to. [in force, the keys the set gives]. */
  prefs.in_force = async (base, mine) => {
    const chosen = has(mine, "keyset") && ENUMS.keyset.includes(mine.keyset) ? mine.keyset : base.keyset;
    const sets = await prefs.key_sets(), given = has(sets, chosen) ? sets[chosen] : {};
    return [merged([base, given]), py.sorted(Object.keys(given))];
  };

  // ---------------------------------------------------------------- what is valid
  const ENUMS = prefs.ENUMS = {
    "mode": ["dark", "light", "system"], "keyset": ["default", "powerpoint", "slides"], "presenter.teleprompter.place": ["top", "custom"], "presenter.teleprompter.pacing": ["words", "steady"], "presenter.teleprompter.cue": ["off", "line", "word"],
    "presenter.default_mode": ["cockpit", "single", "read", "study"],
    "library.view": ["grid", "list"], "library.slides_view": ["grid", "list"], "read.contents": ["auto", "shown", "hidden"] };
  const RANGES = prefs.RANGES = {
    "font.code.size": [9, 28], "font.read.size": [14, 26], "ui.scale": [0.75, 1.6],
    "editor.split.beside": [0.2, 0.75],
    "presenter.notes.size": [14, 36], "presenter.side": [260, 2000],
    "editor.autosave.delay": [0.2, 30], "editor.autosave.idle": [0.05, 240], "editor.autosave.cap": [0, 1440], "presenter.teleprompter.wpm": [60, 300], "presenter.teleprompter.lpm": [6, 60], "presenter.teleprompter.opacity": [0.35, 1], "presenter.strip.around": [0, 6], "export.shrink": [0, 8000], "export.quality": [0.3, 1] };
  const MODS = prefs.MODS = ["Mod", "Ctrl", "Alt", "Shift", "Meta"];
  // (Python's $ also matches before a line break that ends the text: \n? keeps that.)
  const TOOL_ID = prefs.TOOL_ID = /^[a-z0-9][a-z0-9.-]*\n?$/;  // (as core/bar.js reads them)
  const NAMED_KEYS = prefs.NAMED_KEYS = new Set(["Escape", "Enter", "Space", "Tab", "Backspace", "Delete", "Insert", "Home", "End", "PageUp", "PageDown",
    "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "ContextMenu", ...Array.from({ length: 12 }, (_, k) => `F${k + 1}`)]);

  prefs.valid_key = (combo) => {
    if (typeof combo !== "string" || !combo) return false;
    const parts = combo.split("+");
    let key = parts[parts.length - 1], mods = parts.slice(0, -1);
    if (combo.endsWith("++")) {  // "Mod++": the plus sign itself
      key = "+"; mods = parts.slice(0, -2);
    }
    if (mods.some((m) => !MODS.includes(m)) || new Set(mods).size !== mods.length) return false;
    return NAMED_KEYS.has(key) || Array.from(key).length === 1;
  };

  /** Why `value` cannot stand for `key`, or null. `schemes_now`: a Map, the schemes there are by name. */
  prefs.problem = (key, value, base, schemes_now) => {
    if (!has(base, key)) return "not a preference this version knows (see app/core/settings.defaults.jsonc)";
    const want = base[key];
    if (key.startsWith("keys.")) {
      if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) return 'should be a list of keys, like ["Mod+S"] (or [] for none)';
      const bad = value.filter((v) => !prefs.valid_key(v));
      return bad.length ? `not a key: ${bad.map((v) => repr(v)).join(", ")}` : null;
    }
    if (key.startsWith("bars.")) {  // a bar's arrangement (core/bar.js): which tools it shows, in sections, and which it hides
      const ids = (v) => Array.isArray(v) && v.every((i) => typeof i === "string" && TOOL_ID.test(i));
      if (value === null || (py.is_dict(value) && Array.isArray(value.sections) && value.sections.every(ids)
                             && ids(has(value, "hidden") ? value.hidden : []) && Object.keys(value).every((k) => k === "sections" || k === "hidden"))) {
        return null;
      }
      return 'should be {"sections": [["tool-id", …], …], "hidden": ["tool-id", …]}, ids in small letters, digits, dots and dashes';
    }
    if (has(ENUMS, key)) return ENUMS[key].includes(value) ? null : "should be one of " + ENUMS[key].map((v) => `"${v}"`).join(", ");
    if (key.startsWith("scheme.")) {
      if (typeof value !== "string" || !schemes_now.has(value)) return `no colour scheme "${str(value)}"`;
      const mode = key.slice(key.indexOf(".") + 1), theirs = schemes_now.get(value).mode;
      return theirs === mode ? null : `"${value}" is a ${theirs} scheme, not a ${mode} one`;
    }
    if (typeof want === "boolean") return typeof value === "boolean" ? null : "should be true or false";
    if (typeof want === "number") {
      if (typeof value !== "number") return "should be a number";
      const [low, high] = has(RANGES, key) ? RANGES[key] : [-Infinity, Infinity];
      return low <= value && value <= high ? null : `should be from ${g(low)} to ${g(high)}`;
    }
    if (key === "presenter.notes.box") {
      if (value === "") return null;
      const parts = typeof value === "string" ? value.split(",") : [];
      let numbers;
      try { numbers = parts.map(to_float); }
      catch (e) { if (!(e instanceof S.ValueError)) throw e; numbers = []; }
      return numbers.length === 4 && numbers.every((n) => 0 <= n && n <= 1) ? null : 'should be "left,top,width,height", each 0 to 1';
    }
    if (typeof want === "string") {
      if (typeof value !== "string") return "should be text";
      // (Text that may end up in CSS, a font's name, keeps out what could break out of it; the
      // export's file name pattern ({name}…) and folder (C:\\Users\\… on Windows) go to no CSS.)
      if (key === "export.pattern" || key === "export.folder") return /[<>\n\r]/.test(value) ? "may not contain < > or a line break" : null;
      return /[;{}<>\\]/.test(value) ? "may not contain ; { } < >" : null;
    }
    return null;
  };

  /** One's own file as written, and what was wrong with the file as a whole: [found, why or null]. */
  prefs.read_user = async () => {
    let text, found;
    try {
      text = await read_text(prefs.user_file());
    } catch (e) {
      if (!(e instanceof S.OSError)) throw e;
      return e.code === "ENOENT" ? [{}, null] : [{}, `could not be read: ${e.message}`];
    }
    if (!strip(text)) return [{}, null];
    try {
      found = prefs.json_loads(prefs.strip_jsonc(text));
    } catch (e) {
      if (!(e instanceof S.ValueError)) throw e;
      return [{}, `is not valid JSON (${e.message}); every preference is at its default until it is fixed`];
    }
    if (!py.is_dict(found)) return [{}, "should be an object { … }; every preference is at its default until it is fixed"];
    return [found, null];
  };

  /** Everything the popup and the pages need. */
  prefs.load = async () => {
    // (The version before the file is read: a file changed between the two is then newer than the version given with
    // it, and the page asks once more. Taken after, an old reading went out under the new version, and a page that got
    // it never followed the change.)
    const stamp = await prefs.version();
    let [base, about] = await prefs.defaults();
    const [mine, whole] = await prefs.read_user();
    const known = new Map((await prefs.schemes()).map((s) => [s.name, s]));
    let from_set;
    [base, from_set] = await prefs.in_force(base, mine);
    const problems = [], effective = merged([base]), set_by_hand = [];
    if (whole) problems.push({ key: "", message: `${prefs.user_file()} ${whole}` });
    for (const key of Object.keys(mine)) {
      const value = mine[key], why = prefs.problem(key, value, base, known);
      if (why) {
        problems.push({ key, message: why, value });
      } else {
        put(effective, key, value, is_float(mine, key));
        set_by_hand.push(key);
      }
    }
    // ("defaults" are the keys of the base set in force; "from_set" names those it changed from the tool's own.)
    // (Python wrote the home folder as "~" in "file" and "schemes_dir"; there is none here.)
    return { defaults: base, about, mine, effective, set: set_by_hand, from_set,
      problems, file: prefs.user_file(), file_path: prefs.user_file(),
      schemes_dir: prefs.user_schemes(), version: stamp };
  };

  prefs._write_user = async (data) => {
    await S.places.write_atomic(prefs.user_file(), prefs.json_dumps(data, { indent: 2, ensure_ascii: false }) + "\n");
  };

  /** Sets keys ({key: value}) and removes them ({key: null}: back to the default). A value that is
   *  not valid is refused before anything is written; what the file had that is not valid is kept,
   *  so that a hand edit is never lost by a click. */
  prefs.change = (changes) => WRITING(() => prefs._change(changes));

  prefs._change = async (changes) => {
    const [base] = await prefs.defaults();
    const known = new Map((await prefs.schemes()).map((s) => [s.name, s]));
    let [mine, whole] = await prefs.read_user();
    if (whole) throw new S.DeckError(`${prefs.user_file()} ${whole}; fix it by hand first`);
    // (The base key set first: a key is compared with the set in force after the change.)
    let [force] = await prefs.in_force(base, mine);
    for (const key of py.sorted(Object.keys(changes), (k) => k !== "keyset")) {
      const value = changes[key];
      if (value === null || value === undefined) {
        drop(mine, key);
      } else {
        const why = prefs.problem(key, value, base, known);
        if (why) throw new S.DeckError(`${key} ${why}`);
        if (equal(value, force[key])) drop(mine, key);  // the default is not written: the file holds only what differs
        else put(mine, key, value, is_float(changes, key));
      }
      if (key === "keyset") {  // a key set by hand that the new set gives anyway is no longer by hand
        [force] = await prefs.in_force(base, mine);
        mine = merged([mine], (k, v) => !(k.startsWith("keys.") && equal(v, has(force, k) ? force[k] : null)));
      }
    }
    await prefs._write_user(mine);
    return prefs.load();
  };

  /** Every key that starts with `prefix` back to its default ("" is all of them). */
  prefs.reset = (prefix) => WRITING(async () => {
    const [mine, whole] = await prefs.read_user();
    if (whole) throw new S.DeckError(`${prefs.user_file()} ${whole}; fix it by hand first`);
    await prefs._write_user(merged([mine], (k) => !k.startsWith(prefix)));
    return prefs.load();
  });

  /** Opened `path` in the system's default program for it (xdg-open, open, or Windows' start): {"ok": true, "path"},
   *  or {"failed": why, "path"} for the page to show the path instead. The path is always the worker's own, never one
   *  a page gave. There is no such program in a browser: this is what Python answered on a computer without one
   *  (the opener could not be started: "No such file or directory"), and the page shows the path. */
  prefs.open_file = (path) => ({ failed: "nothing here could open it (No such file or directory)", path });

  /** One's own preferences file in the system's editor, made as {} first when there is none. */
  prefs.open_user_file = async () => {
    if (!(await fs.exists(prefs.user_file()))) await prefs._write_user({});
    return prefs.open_file(prefs.user_file());
  };

  /** Changes when anything that makes the pages' look or keys changes. (Not kept in memory: made from the files'
   *  dates each time, as in Python; fs.generation would change it with every slide saved, and every open page would
   *  read the preferences again.) A date is the store's, in milliseconds, written as Python wrote nanoseconds. */
  prefs.version = async () => {
    const stamp = [];
    const date = async (path) => `${Math.round((await fs.stat(path)).mtime * 1000)}000000`;
    for (const path of [prefs.user_file(), prefs.user_css(), prefs.user_schemes()]) {
      try { stamp.push(await date(path)); }
      catch (e) { if (!(e instanceof S.OSError)) throw e; stamp.push("-"); }
    }
    try {
      for (const entry of await fs.scandir(prefs.user_schemes())) stamp.push(`${entry.name}:${await date(entry.path)}`);
    } catch (e) { if (!(e instanceof S.OSError)) throw e; }
    return crc32(py.utf8(stamp.join("|"))).toString(16).padStart(8, "0");
  };

  // ---------------------------------------------------------------- colour schemes
  const NAME = prefs.NAME = /^[a-z0-9][a-z0-9-]{0,47}\n?$/;

  prefs.roles = async () => prefs.json_loads(await read_text(prefs.ROLES_FILE));

  prefs.token_names = async () => (await prefs.roles()).groups.flatMap((group) => group.tokens.map(([token]) => token));

  /** The roles that are not colours, each with slidekit's value (roles.json "shape"). */
  prefs.shape_defaults = async () => {
    const roles = (await prefs.roles()).shape.roles;
    return Object.fromEntries(Object.keys(roles).map((k) => [k, roles[k][0]]));
  };

  const SHAPE_VALUE = prefs.SHAPE_VALUE = /^[\p{L}\p{N}_ .,'"-]{1,120}\n?$/u;  // (a font list, a length or a number: nothing that ends a CSS declaration)

  /** A scheme's shape roles, each its own or the default's. */
  prefs._shape = async (given) => {
    given = py.is_dict(given) ? given : {};
    const base = await prefs.shape_defaults();
    return Object.fromEntries(Object.keys(base).map((k) => [k, has(given, k) && typeof given[k] === "string" && SHAPE_VALUE.test(given[k]) ? given[k] : base[k]]));
  };

  /** data.get(key, fallback) of a scheme's file. A file that is not an object failed in Python (a list has no
   *  .get), and the scheme list with it: it fails here too. */
  const get = (data, key, fallback = null) => {
    if (!py.is_dict(data)) throw new TypeError("a colour scheme's file should hold an object { … }");
    return has(data, key) ? data[key] : fallback;
  };

  prefs._read_scheme = async (path, source) => {
    const data = prefs.json_loads(await read_text(path));
    const name = py.path.splitext(py.path.basename(path))[0];
    const tokens = py.is_dict(get(data, "tokens")) ? data.tokens : {};
    return { name, title: truthy(get(data, "title")) ? data.title : name, mode: get(data, "mode") === "light" ? "light" : "dark",
      source, origin: get(data, "source", ""), based_on: get(data, "based_on", ""),
      nudged: get(data, "nudged", {}), tokens: Object.fromEntries(Object.keys(tokens).filter((k) => typeof tokens[k] === "string" && prefs.colour(tokens[k])).map((k) => [k, tokens[k]])),
      shape: await prefs._shape(get(data, "shape")) };
  };

  /** The built-in schemes, then one's own (which may not take a built-in's name). The defaults come first, light
   *  then dark (Default Light and Default Dark), then the rest by name. */
  prefs.schemes = async () => {
    const [base] = await prefs.defaults();
    const first = [base["scheme.light"] + ".json", base["scheme.dark"] + ".json"];
    const found = [];
    for (const [where, source] of [[prefs.TOOL_SCHEMES, "built-in"], [prefs.user_schemes(), "mine"]]) {
      let names;
      try {
        names = py.sorted((await fs.listdir(where)).filter((n) => n.endsWith(".json") && n !== "roles.json"),
          (n) => [first.includes(n) ? first.indexOf(n) : first.length, n]);
      } catch (e) { if (!(e instanceof S.OSError)) throw e; continue; }
      for (const n of names) {
        if (source === "mine" && found.some((s) => s.name === n.slice(0, -5))) continue;
        try {
          found.push(await prefs._read_scheme(py.path.join(where, n), source));
        } catch (e) { if (!S.is_error(e, [S.OSError, S.ValueError])) throw e; continue; }
      }
    }
    return found;
  };

  prefs.scheme = async (name) => {
    for (const s of await prefs.schemes()) if (s.name === name) return s;
    throw new S.DeckError(`no colour scheme "${str(name)}"`);
  };

  prefs.check_name = (name) => {
    if (typeof name !== "string" || !NAME.test(name)) throw new S.DeckError("a scheme's name is lower-case letters, digits and dashes");
    return name;
  };

  /** Writes one's own scheme. A built-in's name is refused: duplicate it instead. */
  prefs.save_scheme = async (name, data) => {
    prefs.check_name(name);
    if (await fs.isfile(py.path.join(prefs.TOOL_SCHEMES, name + ".json"))) throw new S.DeckError(`"${name}" is a built-in scheme; give yours another name`);
    const tokens = py.is_dict(get(data, "tokens")) ? data.tokens : {};
    const token_names = await prefs.token_names();
    const bad = Object.keys(tokens).filter((k) => !token_names.includes(k) || typeof tokens[k] !== "string" || !prefs.colour(tokens[k]));
    if (bad.length) throw new S.DeckError("not a token or not a colour: " + bad.join(", "));
    const out = { title: Array.from(str(truthy(get(data, "title")) ? data.title : name)).slice(0, 80).join(""), mode: get(data, "mode") === "light" ? "light" : "dark",
      based_on: str(truthy(get(data, "based_on")) ? data.based_on : ""), tokens: Object.fromEntries(token_names.filter((k) => has(tokens, k)).map((k) => [k, tokens[k]])),
      shape: await prefs._shape(get(data, "shape")) };
    await S.places.write_atomic(py.path.join(prefs.user_schemes(), name + ".json"), prefs.json_dumps(out, { indent: 2, ensure_ascii: false }) + "\n");
    return prefs.scheme(name);
  };

  /** Preferences that named scheme `old` name `new_` (null: back to the default). */
  prefs._repoint = (old, new_) => WRITING(() => prefs._rename_in_user(old, new_));

  prefs._rename_in_user = async (old, new_) => {
    const [mine, whole] = await prefs.read_user();
    if (whole) return;
    let touched = false;
    for (const key of ["scheme.dark", "scheme.light"]) {
      if (has(mine, key) && equal(mine[key], old)) {
        touched = true;
        if (new_ === null || new_ === undefined) drop(mine, key);
        else put(mine, key, new_, false);
      }
    }
    if (touched) await prefs._write_user(mine);
  };

  prefs.delete_scheme = async (name) => {
    prefs.check_name(name);
    const path = py.path.join(prefs.user_schemes(), name + ".json");
    if (!(await fs.isfile(path))) throw new S.DeckError(`"${name}" is not one of your schemes`);
    await fs.remove(path);
    await prefs._repoint(name, null);
  };

  prefs.rename_scheme = async (old, new_) => {
    prefs.check_name(old);
    prefs.check_name(new_);
    const data = await prefs.scheme(old);
    if (data.source !== "mine") throw new S.DeckError("only your own schemes can be renamed");
    if ((await prefs.schemes()).some((s) => s.name === new_)) throw new S.DeckError(`there is a scheme "${new_}" already`);
    await prefs.save_scheme(new_, data);
    await fs.remove(py.path.join(prefs.user_schemes(), old + ".json"));
    await prefs._repoint(old, new_);
    return prefs.scheme(new_);
  };

  // ---------------------------------------------------------------- colour and contrast
  const RGB = new RegExp(`^rgba?\\([${WS}]*(\\p{Nd}+)[${WS}]*,[${WS}]*(\\p{Nd}+)[${WS}]*,[${WS}]*(\\p{Nd}+)[${WS}]*(?:,[${WS}]*([\\p{Nd}.]+)[${WS}]*)?\\)$`, "u");

  /** [r, g, b, a] of a #rgb, #rrggbb, #rrggbbaa or rgb()/rgba() colour, else null. */
  prefs.colour = (text) => {
    const t = strip(text).toLowerCase();
    let m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(t);
    if (m) {
      let h = m[1];
      if (h.length === 3) h = Array.from(h, (c) => c + c).join("");
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1.0];
    }
    m = RGB.exec(t);
    if (m) {
      const parts = [1, 2, 3].map((k) => Number(ascii_digits(m[k])));
      if (parts.every((n) => n <= 255)) return [...parts, m[4] ? to_float(m[4]) : 1.0];
    }
    return null;
  };

  prefs._luminance = (rgb) => {
    const lin = (c) => {
      c = c / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
  };

  prefs.contrast = (fg, bg) => {
    let f = prefs.colour(fg);
    const b = prefs.colour(bg);
    if (!f || !b) throw new TypeError("not a colour");  // (Python: a TypeError too, None has no parts)
    if (f[3] < 1) f = [...[0, 1, 2].map((k) => f[k] * f[3] + b[k] * (1 - f[3])), 1.0];
    const lf = prefs._luminance(f), lb = prefs._luminance(b);
    return (Math.max(lf, lb) + 0.05) / (Math.min(lf, lb) + 0.05);
  };

  /** Each checked pair that falls short: {fg, bg, ratio, min}. A pair of one mode only (the accent as the dark "on"
   *  writing) is checked for a scheme of that mode, and for any when the mode is not given. */
  prefs.check_contrast = async (tokens, mode = null) => {
    const short = [];
    for (const pair of (await prefs.roles()).pairs) {
      if (truthy(pair.mode) && truthy(mode) && pair.mode !== mode) continue;
      for (const fg of pair.fg) {
        for (const bg of pair.bg) {
          const f = fg.startsWith("#") ? fg : has(tokens, fg) ? tokens[fg] : null;
          const b = has(tokens, bg) ? tokens[bg] : null;
          if (!truthy(f) || !truthy(b)) continue;
          const ratio = prefs.contrast(f, b);
          if (ratio < pair.min) short.push({ fg, bg, ratio: round(ratio, 2), min: pair.min });
        }
      }
    }
    return short;
  };

  // ---------------------------------------------------------------- the CSS the pages load
  // "On" (a selected slide, an open menu, the tool in hand, a switch), one look everywhere (docs/DESIGN-LANGUAGE.md, On):
  // light, the accent solid behind its ink; dark, the accent's own colour writing on a 17% tint of it.
  // (`on-fill` is what a background takes: in light the accent's faint gradient, chrome.css --ui-accent-fill; a tint stays flat.)
  const ON = prefs.ON = {
    light: "--ui-on: var(--ui-accent); --ui-on-ink: var(--ui-accent-ink); --ui-on-fill: var(--ui-accent-fill);",
    dark: "--ui-on: color-mix(in srgb, var(--ui-accent) 17%, transparent); --ui-on-ink: var(--ui-accent); --ui-on-fill: var(--ui-on);" };

  /** A scheme as CSS declarations: its colours, its shape (but the font when one's own is set) and "on" for its mode. */
  prefs._block = async (s, mode, own_font = false) => {
    const all = has(s, "shape") ? s.shape : await prefs.shape_defaults();
    const shape = Object.keys(all).filter((k) => !(own_font && k === "font"));
    return (`color-scheme: ${mode}; ` + Object.keys(s.tokens).map((k) => `--ui-${k}: ${str(s.tokens[k])};`).join(" ") + " "
            + shape.map((k) => `--ui-${k}: ${str(all[k])};`).join(" ") + " " + ON[mode]);
  };

  prefs._css_string = (text) => '"' + text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\a ") + '"';

  /** The chosen schemes as --ui-* tokens per mode, the fonts and the size, and the preferences
   *  the pages read in script (as --ui-prefs: they arrive with the stylesheet, before any script
   *  runs, so a page is never drawn in the wrong mode or with the wrong keys first). */
  prefs.css = async () => {
    const state = await prefs.load();
    const eff = state.effective;
    const known = new Map((await prefs.schemes()).map((s) => [s.name, s]));
    const base = state.defaults;
    const dark = known.get(eff["scheme.dark"]) || known.get(base["scheme.dark"]);
    const light = known.get(eff["scheme.light"]) || known.get(base["scheme.light"]);
    const out = ["/* Made from your preferences (app/backend/prefs.py); ~/.config/slide-deck/chrome.css follows. */"];
    // (The bare :root is what a page has before core.js names the mode: the mode in force, so nothing is drawn dark first.)
    const first = eff.mode === "light" && light ? "light" : "dark";
    const mine = truthy(eff["font.ui"]);
    if (dark) out.push(`${first === "dark" ? ":root, " : ""}:root[data-ui="dark"] { ${await prefs._block(dark, "dark", mine)} }`);
    if (light) {
      out.push(`${first === "light" ? ":root, " : ""}:root[data-ui="light"] { ${await prefs._block(light, "light", mine)} }`);
      out.push(`@media (prefers-color-scheme: light) { :root[data-ui="system"] { ${await prefs._block(light, "light", mine)} } }`);
    }
    const fonts = [];
    if (mine) fonts.push(`--ui-font: ${prefs._css_string(eff["font.ui"])}, Cantarell, system-ui, sans-serif;`);
    if (truthy(eff["font.code"])) fonts.push(`--ui-mono: ${prefs._css_string(eff["font.code"])}, ui-monospace, monospace;`);
    fonts.push(`--ui-code-size: ${g(eff["font.code.size"])}px;`);
    fonts.push(`--ui-study-size: ${g(eff["font.read.size"])}px;`);
    fonts.push(`--ui-scale: ${g(eff["ui.scale"])};`);
    const public_ = merged([eff], (k) => !k.startsWith("scheme."));
    fonts.push(`--ui-mode: ${str(eff.mode)};`);
    fonts.push(`--ui-prefs: ${prefs._css_string(prefs.json_dumps(public_, { separators: [",", ":"] }))};`);
    fonts.push(`--ui-prefs-version: ${prefs._css_string(state.version)};`);
    out.push(":root { " + fonts.join(" ") + " }");
    return out.join("\n") + "\n";
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: WRITING as a lock of threads (it is a line the changes wait in: see above); in open_file, the
// system's programs (xdg-open, open, Windows' start: none here, so it answers what Python answered without one) and
// SLIDE_DECK_OPENER (a check's stand-in for them); "~" for the home folder in load()'s "file" and "schemes_dir".
// Added, because the bytes of what is written depend on them: prefs.json_loads and prefs.json_dumps (Python's JSON
// reader and writer, see the top).
