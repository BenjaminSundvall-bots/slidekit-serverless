// format/bibtex.py carried over (S.bibtex). Read BibTeX, as a library's references.bib holds it (format/SPEC.md,
// References).
//
// A reader of the format needs the entries as plain text (no braces, no TeX accents), so that is what this gives:
// per entry its key, its type, the line it starts on, every field as plain text, and "author" and "editor" as
// lists of names ({"family": …, "given": …}). It is forgiving: what it cannot read is reported as a
// problem with its line, and the rest is still read.
//
// Nothing here reads a file but read(): every other function is sync, as in Python. A problem is [line, message]
// (a tuple in Python); parse() and read() give [entries, problems].
(function (root) {
  "use strict";
  const S = root.SlideServer, fs = S.fs;
  const bibtex = S.bibtex = S.bibtex || {};

  // ---- what Python did by itself, for this file only ----
  // What str.isspace(), str.strip() and the patterns' \s call whitespace (JavaScript's \s differs by a few characters).
  const WS = "\\t\\n\\x0b\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
  const SPACE = new RegExp(`^[${WS}]$`), EDGES = new RegExp(`^[${WS}]+|[${WS}]+$`, "g"), RUNS = new RegExp(`[${WS}]+`, "g");
  const isspace = (ch) => SPACE.test(ch);
  const strip = (text) => String(text).replace(EDGES, "");
  /** str.partition(sep) */
  const partition = (text, sep) => { const i = text.indexOf(sep); return i < 0 ? [text, "", ""] : [text.slice(0, i), sep, text.slice(i + sep.length)]; };
  /** repr() of a short text, as Python writes it in a message: 'x', "it's", '\\'. */
  const repr = (text) => {
    const quote = text.includes("'") && !text.includes('"') ? '"' : "'";
    let out = "";
    for (const ch of text) {
      const code = ch.codePointAt(0);
      if (ch === "\\" || ch === quote) out += "\\" + ch;
      else if (ch === "\n") out += "\\n";
      else if (ch === "\r") out += "\\r";
      else if (ch === "\t") out += "\\t";
      else if (code < 0x20 || code === 0x7f) out += "\\x" + code.toString(16).padStart(2, "0");
      else out += ch;
    }
    return quote + out + quote;
  };
  /** How far a backslash and the character after it reach (one character in Python, which may be two units here). */
  const escaped = (text, at) => { const code = text.codePointAt(at + 1); return code !== undefined && code > 0xffff ? 3 : 2; };
  /** A field of a dict set whatever it is called (a field named __proto__ is a field like any other). */
  const put = (dict, key, value) => {
    if (key === "__proto__") Object.defineProperty(dict, key, { value, enumerable: true, writable: true, configurable: true });
    else dict[key] = value;
  };

  // TeX accents and the few named letters people write in .bib files, as Unicode.
  const ACCENTS = bibtex.ACCENTS = { "\"": "\u0308", "'": "\u0301", "`": "\u0300", "^": "\u0302", "~": "\u0303", "=": "\u0304", ".": "\u0307",
    "u": "\u0306", "v": "\u030c", "H": "\u030b", "c": "\u0327", "k": "\u0328", "r": "\u030a", "d": "\u0323", "b": "\u0331" };
  const LETTERS = bibtex.LETTERS = { "aa": "å", "AA": "Å", "ae": "æ", "AE": "Æ", "o": "ø", "O": "Ø", "oe": "œ", "OE": "Œ", "ss": "ß", "l": "ł", "L": "Ł",
    "i": "ı", "j": "ȷ", "&": "&", "%": "%", "$": "$", "#": "#", "_": "_", "textendash": "–", "textemdash": "—", "ldots": "…", "dots": "…" };
  const MONTHS = bibtex.MONTHS = Object.fromEntries(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].map((m, n) => [m, String(n + 1)]));
  const KEY = bibtex.KEY = new RegExp(`^[^${WS},{}()"'#%~=\\\\]+$`);

  /** BibTeX field text as it reads: accents as letters, braces gone, dashes and spaces as typed text. */
  bibtex.plain = (text) => {
    const accent = (all, mark, braced, bare) => {
      let letter = braced || bare || "";
      letter = letter === "\\i" ? "i" : letter === "\\j" ? "j" : letter;
      return letter ? (letter + ACCENTS[mark]).normalize("NFC") : "";
    };
    // \"{o}, {\"o}, \"o, \'{\i}, \c c
    text = text.replace(new RegExp(`\\\\(["'\`^~=.])[${WS}]*(?:\\{[${WS}]*(\\\\?[A-Za-z])[${WS}]*\\}|(\\\\?[A-Za-z]))`, "g"), accent);
    text = text.replace(new RegExp(`\\\\([uvHckrdb])(?:[${WS}]*\\{[${WS}]*(\\\\?[A-Za-z])[${WS}]*\\}|[${WS}]+(\\\\?[A-Za-z]))`, "g"), accent);
    text = text.replace(new RegExp(`\\\\(aa|AA|ae|AE|oe|OE|ss|o|O|l|L|i|j|textendash|textemdash|ldots|dots)(?![A-Za-z])[${WS}]?`, "g"), (all, name) => LETTERS[name]);
    text = text.replace(/\\([&%$#_])/g, (all, sign) => sign);
    text = text.replace(/\\(LaTeX|TeX|BibTeX)(?![A-Za-z])(?:\{\})?/g, (all, name) => name);
    // \emph{x}, \textit{x}, \url{x}: the argument stays; another command alone, its name.
    text = text.replace(new RegExp(`\\\\[A-Za-z]+[${WS}]*\\{`, "g"), "{");
    text = text.replace(new RegExp(`\\\\([A-Za-z]+)[${WS}]?`, "g"), (all, name) => name);
    text = text.split("{").join("").split("}").join("");
    text = text.split("---").join("—").split("--").join("–").split("~").join("\u00a0");
    return strip(text.replace(RUNS, " "));
  };

  /** `text` split at `word` (as " and ") where it stands outside braces. */
  bibtex.split_top = (text, word) => {
    const parts = [];
    let depth = 0, start = 0, k = 0;
    const low = text.toLowerCase();
    while (k < text.length) {
      const ch = text[k];
      if (ch === "{") depth += 1;
      else if (ch === "}") depth = Math.max(0, depth - 1);
      else if (depth === 0 && low.startsWith(word, k)) {
        parts.push(text.slice(start, k));
        k += word.length;
        start = k;
        continue;
      }
      k += 1;
    }
    parts.push(text.slice(start));
    return parts.filter((p) => strip(p)).map(strip);
  };

  /** Words at brace depth 0 (a braced group, {van Rossum}, is one word). */
  bibtex.words = (text) => {
    const out = [];
    let depth = 0, current = "";
    for (const ch of text) {
      if (ch === "{") depth += 1;
      else if (ch === "}") depth = Math.max(0, depth - 1);
      if (isspace(ch) && depth === 0) {
        if (current) out.push(current);
        current = "";
      } else current += ch;
    }
    if (current) out.push(current);
    return out;
  };

  /** A BibTeX name list as [{"family", "given"}]; "others" becomes {"others": true} (et al.). */
  bibtex.names = (text) => {
    const out = [];
    for (const name of bibtex.split_top(text, " and ")) {
      if (name.toLowerCase() === "others") {
        out.push({ others: true });
        continue;
      }
      if (name.startsWith("{") && name.endsWith("}") && bibtex.words(name).length === 1 && bibtex.words(name)[0] === name) {
        out.push({ family: bibtex.plain(name), given: "", literal: true });  // {World Health Organization}
        continue;
      }
      if (name.includes(",")) {
        const [family, , rest] = partition(name, ",");
        let given = rest;
        if (given.includes(",")) given = partition(given, ",")[2];  // von Last, Jr, First
        out.push({ family: bibtex.plain(family), given: bibtex.plain(given) });
        continue;
      }
      const parts = bibtex.words(name);
      // First von Last: "von" parts are those in lower case before the last word.
      let k = parts.length - 1;
      while (k > 0 && /^\p{Lowercase}/u.test(parts[k - 1])) k -= 1;
      out.push({ family: bibtex.plain(parts.slice(k).join(" ")), given: bibtex.plain(parts.slice(0, k).join(" ")) });
    }
    return out;
  };

  const TOKEN = /[A-Za-z0-9_:.+/-]+/y, FIELD = new RegExp(`([A-Za-z][A-Za-z0-9_:.+-]*)[${WS}]*=`, "y");
  const KIND = new RegExp(`[${WS}]*([A-Za-z]+)[${WS}]*([{(])`, "y"), ENTRY_KEY = new RegExp(`[${WS}]*([^,${WS}]*)[${WS}]*,`, "y");
  /** pattern.match(text, at): the match that begins at `at`, or null. */
  const match_at = (pattern, text, at) => { pattern.lastIndex = at; return pattern.exec(text); };

  class Reader {
    constructor(text) {
      this.text = text; this.at = 0; this.strings = new Map(Object.entries(MONTHS)); this.entries = []; this.problems = [];
    }

    line(at = null) {
      const end = at === null ? this.at : at;
      let n = 1;
      for (let i = this.text.indexOf("\n"); i >= 0 && i < end; i = this.text.indexOf("\n", i + 1)) n += 1;
      return n;
    }

    skip_space() {
      while (this.at < this.text.length && isspace(this.text[this.at])) this.at += 1;
    }

    /** Text up to the matching `close` (after an opening brace or parenthesis), braces counted. */
    balanced(close) {
      let depth = 0;
      const start = this.at;
      while (this.at < this.text.length) {
        const ch = this.text[this.at];
        if (ch === "\\") {
          this.at += escaped(this.text, this.at);
          continue;
        }
        if (ch === "{") depth += 1;
        else if (ch === "}" && depth > 0) depth -= 1;
        else if (ch === close && depth === 0) {
          this.at += 1;
          return this.text.slice(start, this.at - 1);
        }
        this.at += 1;
      }
      throw new S.ValueError("it never ends (a brace too few?)");
    }

    /** One field's value: pieces in braces, in quotes, numbers or @string names, joined by #. */
    value() {
      let out = "";
      for (;;) {
        this.skip_space();
        if (this.at >= this.text.length) throw new S.ValueError("a value is cut short");
        const ch = this.text[this.at];
        if (ch === "{") {
          this.at += 1;
          out += this.balanced("}");
        } else if (ch === '"') {
          this.at += 1;
          const start = this.at;
          let depth = 0;
          while (this.at < this.text.length && !(this.text[this.at] === '"' && depth === 0)) {
            const here = this.text[this.at];
            depth += here === "{" ? 1 : here === "}" ? -1 : 0;
            this.at += here === "\\" ? escaped(this.text, this.at) : 1;
          }
          out += this.text.slice(start, this.at);
          this.at += 1;
        } else {
          const m = match_at(TOKEN, this.text, this.at);
          if (!m) throw new S.ValueError(`a value cannot start with ${repr(String.fromCodePoint(this.text.codePointAt(this.at)))}`);
          this.at = TOKEN.lastIndex;
          const token = m[0];
          out += /^[0-9]+$/.test(token) ? token : this.strings.has(token.toLowerCase()) ? this.strings.get(token.toLowerCase()) : token;
        }
        this.skip_space();
        if (this.at < this.text.length && this.text[this.at] === "#") {
          this.at += 1;
          continue;
        }
        return out;
      }
    }

    /** name = value, … up to `close`. */
    fields(close) {
      const found = {};
      for (;;) {
        this.skip_space();
        if (this.at < this.text.length && this.text[this.at] === close) {
          this.at += 1;
          return found;
        }
        const m = match_at(FIELD, this.text, this.at);
        if (!m) throw new S.ValueError("a field should be name = value");
        this.at = FIELD.lastIndex;
        put(found, m[1].toLowerCase(), this.value());
        this.skip_space();
        if (this.at < this.text.length && this.text[this.at] === ",") this.at += 1;
        else if (this.at < this.text.length && this.text[this.at] !== close) throw new S.ValueError(`a comma is missing after the field ${m[1]}`);
      }
    }

    read() {
      for (;;) {
        const start = this.text.indexOf("@", this.at);
        if (start < 0) return this;
        this.at = start + 1;
        const m = match_at(KIND, this.text, this.at);
        if (!m) continue;  // an @ in a comment between entries
        const kind = m[1].toLowerCase(), close = m[2] === "{" ? "}" : ")";
        this.at = KIND.lastIndex;
        const line = this.line(start);
        try {
          if (kind === "comment" || kind === "preamble") {
            this.balanced(close);
            continue;
          }
          if (kind === "string") {
            for (const [k, v] of Object.entries(this.fields(close))) this.strings.set(k, v);
            continue;
          }
          const key_m = match_at(ENTRY_KEY, this.text, this.at);
          if (!key_m || !key_m[1]) throw new S.ValueError("an entry needs a key, then a comma");
          this.at = ENTRY_KEY.lastIndex;
          const key = key_m[1];
          const raw = this.fields(close);
          if (!KEY.test(key)) this.problems.push([line, `the key ${repr(key)} holds a character a key cannot have`]);
          this.entries.push(bibtex.entry(kind, key, raw, line, this.text.slice(start, this.at)));
        } catch (e) {
          if (!(e instanceof S.ValueError)) throw e;
          this.problems.push([line, `@${kind} cannot be read: ${e.message}`]);
          const nxt = this.text.indexOf("\n@", start + 1);
          this.at = nxt < 0 ? this.text.length : nxt + 1;
        }
      }
    }
  }
  bibtex.Reader = Reader;

  bibtex.entry = (kind, key, raw, line, source) => {
    const made = { key, type: kind, line, source: strip(source) };
    for (const [name, value] of Object.entries(raw)) put(made, name, name === "author" || name === "editor" ? bibtex.names(value) : bibtex.plain(value));
    if (made.doi) made.doi = bibtex.doi(made.doi);
    return made;
  };

  /** A DOI as its bare name (10.…), lower case: https://doi.org/…, doi: and spaces go. */
  bibtex.doi = (text) => strip(String(text || "").replace(new RegExp(`^[${WS}]*(?:https?://(?:dx\\.)?doi\\.org/|doi:[${WS}]*)`, "i"), "")).toLowerCase();

  /** [entries, problems]: every entry of a .bib text, and [[line, message]] for what could not be read. */
  bibtex.parse = (text) => {
    const reader = new Reader(text).read();
    const seen = new Map();
    for (const e of reader.entries) {
      if (seen.has(e.key)) reader.problems.push([e.line, `the key ${e.key} is also the key of the entry on line ${seen.get(e.key)} (the later one is used)`]);
      if (!seen.has(e.key)) seen.set(e.key, e.line);
    }
    return [reader.entries, reader.problems];
  };

  bibtex.read = async (path) => bibtex.parse(await fs.read_text(path));

  /** The keys a slide's HTML cites, in order: <cite data-ref="a, b">, <img data-ref="c">. */
  bibtex.cited = (text) => {
    const out = [];
    for (const m of text.matchAll(new RegExp(`[${WS}]data-ref[${WS}]*=[${WS}]*(?:"([^"]*)"|'([^']*)')`, "g"))) {
      for (const key of (m[1] !== undefined ? m[1] : m[2]).split(new RegExp(`[,${WS}]+`))) {
        if (key && !out.includes(key)) out.push(key);
      }
    }
    return out;
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: the command line (python format/bibtex.py <file.bib>, which printed the entries as JSON).
