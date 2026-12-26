// The tool's backend, in the browser: what app/backend/ (Python) did behind the server's addresses, done here by a
// service worker (sw.js) over files kept in the browser. This file is the namespace every other file of
// app/server/ adds to (self.SlideServer, `S`), the errors, and the small helpers that stand in for Python's
// standard library. README.md says how the files fit together and how a Python file is carried over.
(function (root) {
  "use strict";
  const S = root.SlideServer = root.SlideServer || {};

  // ---- errors: Python's, by name, so that a route's "errors" list reads as it did ----
  class PyError extends Error {
    constructor(message) { super(message === undefined ? "" : String(message)); this.name = this.constructor.name; }
  }
  class OSError extends PyError {}        // a file that is not there, cannot be read or written (code: "ENOENT" …)
  class ValueError extends PyError {}
  class UnicodeError extends ValueError {}
  class KeyError extends PyError {}
  class DeckError extends PyError {}      // deck.DeckError: said to the person as it is
  Object.assign(S, { PyError, OSError, ValueError, UnicodeError, KeyError, DeckError });
  S.not_found = (path) => Object.assign(new OSError(`No such file or directory: '${path}'`), { code: "ENOENT" });
  /** Whether an error is one of the listed classes (Python's `except (A, B)`). */
  S.is_error = (error, kinds) => [].concat(kinds || []).some((kind) => error instanceof kind);

  // ---- Python's standard library, as far as the backend used it ----
  const py = S.py = {};
  const encoder = new TextEncoder();
  py.utf8 = (text) => encoder.encode(text);
  py.text = (bytes) => {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch (e) { throw new UnicodeError("the file is not UTF-8 text"); }
  };
  py.bytes = (data) => typeof data === "string" ? py.utf8(data) : data instanceof Uint8Array ? data : new Uint8Array(data);
  py.concat = (chunks) => {
    const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
    let at = 0;
    for (const c of chunks) { out.set(c, at); at += c.length; }
    return out;
  };

  // os.path, on the "/"-separated paths of fs.js.
  py.path = {
    join(...parts) {
      let out = "";
      for (const part of parts) {
        if (part === "" || part == null) continue;
        out = part.startsWith("/") ? part : out === "" || out.endsWith("/") ? out + part : out + "/" + part;
      }
      // os.path.join(a, "") ends in a slash
      if (parts.length && parts[parts.length - 1] === "" && out && !out.endsWith("/")) out += "/";
      return out;
    },
    normpath(path) {
      const absolute = path.startsWith("/"), out = [];
      for (const part of path.split("/")) {
        if (!part || part === ".") continue;
        if (part === "..") { if (out.length && out[out.length - 1] !== "..") out.pop(); else if (!absolute) out.push(".."); }
        else out.push(part);
      }
      return (absolute ? "/" : "") + out.join("/") || (absolute ? "/" : ".");
    },
    dirname(path) { const i = path.lastIndexOf("/"); return i < 0 ? "" : i === 0 ? "/" : path.slice(0, i); },
    basename(path) { return path.slice(path.lastIndexOf("/") + 1); },
    split(path) { return [py.path.dirname(path), py.path.basename(path)]; },
    splitext(path) {
      const base = py.path.basename(path), dot = base.lastIndexOf(".");
      if (dot <= 0 || /^\.+$/.test(base.slice(0, dot + 1))) return [path, ""];
      return [path.slice(0, path.length - (base.length - dot)), base.slice(dot)];
    },
    isabs(path) { return path.startsWith("/"); },
    relpath(path, start) {
      const a = py.path.normpath(path).split("/").filter(Boolean), b = py.path.normpath(start).split("/").filter(Boolean);
      let i = 0;
      while (i < a.length && i < b.length && a[i] === b[i]) i++;
      return [...b.slice(i).map(() => ".."), ...a.slice(i)].join("/") || ".";
    },
  };

  /** Python's ordering of two values of one kind: numbers, strings (by code unit), booleans, lists item by item. */
  py.cmp = (a, b) => {
    if (Array.isArray(a) && Array.isArray(b)) {
      for (let i = 0; i < Math.min(a.length, b.length); i++) { const c = py.cmp(a[i], b[i]); if (c) return c; }
      return a.length - b.length;
    }
    if (typeof a === "boolean") a = +a;
    if (typeof b === "boolean") b = +b;
    return a < b ? -1 : a > b ? 1 : 0;
  };
  /** sorted(items, key=…, reverse=…): a new list, stable, in Python's order. */
  py.sorted = (items, key, reverse) => {
    const keyed = [...items].map((item) => [key ? key(item) : item, item]);
    keyed.sort((x, y) => reverse ? py.cmp(y[0], x[0]) : py.cmp(x[0], y[0]));
    return keyed.map((pair) => pair[1]);
  };

  // json.dumps as Python writes it: ", " and ": " on one line; with an indent, "," at line ends. ensure_ascii as
  // Python's default (true) unless it is passed false. A whole number that Python held as a float ("1.0") cannot be
  // told from an integer here: where a file must say 1.0, the caller writes it.
  const quote_json = (text, ascii) => {
    const quoted = JSON.stringify(text);
    return ascii ? quoted.replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")) : quoted;
  };
  py.json_dumps = (value, options) => {
    const { indent = null, ensure_ascii = true, sort_keys = false } = options || {};
    const pad = indent == null ? null : typeof indent === "number" ? " ".repeat(indent) : indent;
    const write = (v, depth) => {
      if (v === null || v === undefined) return "null";
      if (typeof v === "boolean") return v ? "true" : "false";
      if (typeof v === "number") return Number.isFinite(v) ? String(v) : v !== v ? "NaN" : v > 0 ? "Infinity" : "-Infinity";
      if (typeof v === "string") return quote_json(v, ensure_ascii);
      const inner = pad == null ? "" : "\n" + pad.repeat(depth + 1), outer = pad == null ? "" : "\n" + pad.repeat(depth);
      const between = pad == null ? ", " : "," + inner;
      if (Array.isArray(v)) return v.length ? "[" + inner + v.map((item) => write(item, depth + 1)).join(between) + outer + "]" : "[]";
      let keys = Object.keys(v).filter((k) => v[k] !== undefined);
      if (sort_keys) keys = keys.sort();
      return keys.length ? "{" + inner + keys.map((k) => quote_json(k, ensure_ascii) + ": " + write(v[k], depth + 1)).join(between) + outer + "}" : "{}";
    };
    return write(value, 0);
  };
  /** json.loads: ValueError when the text is not JSON. */
  py.json_loads = (text) => {
    try { return JSON.parse(typeof text === "string" ? text : py.text(text)); }
    catch (e) { throw new ValueError(e.message); }
  };
  py.is_dict = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

  // urllib.parse
  const UNRESERVED = /[A-Za-z0-9_.~-]/;
  py.quote = (text, safe = "/") => Array.from(py.utf8(String(text)), (byte) => {
    const c = String.fromCharCode(byte);
    return byte < 128 && (UNRESERVED.test(c) || safe.includes(c)) ? c : "%" + byte.toString(16).toUpperCase().padStart(2, "0");
  }).join("");
  py.unquote = (text) => {
    const bytes = [];
    for (let i = 0; i < text.length; i++) {
      if (text[i] === "%" && /^[0-9A-Fa-f]{2}$/.test(text.slice(i + 1, i + 3))) { bytes.push(parseInt(text.slice(i + 1, i + 3), 16)); i += 2; }
      else bytes.push(...py.utf8(text[i]));
    }
    return new TextDecoder("utf-8").decode(new Uint8Array(bytes));
  };
  /** parse_qs: {key: [values]}; blank values are left out unless keep_blank_values. */
  py.parse_qs = (query, keep_blank_values = false) => {
    const out = {};
    for (const pair of String(query || "").split("&")) {
      if (!pair) continue;
      const cut = pair.indexOf("="), key = py.unquote((cut < 0 ? pair : pair.slice(0, cut)).replace(/\+/g, " "));
      const value = cut < 0 ? "" : py.unquote(pair.slice(cut + 1).replace(/\+/g, " "));
      if (value === "" && !keep_blank_values) continue;
      (out[key] = out[key] || []).push(value);
    }
    return out;
  };

  /** html.escape(text, quote=True). */
  py.html_escape = (text, quote = true) => {
    let out = String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    if (quote) out = out.replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
    return out;
  };
  /** html.unescape, for the entities slides hold: the named ones below and the numeric ones. */
  const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", ndash: "–", mdash: "—", hellip: "…", rarr: "→", larr: "←", times: "×", middot: "·", copy: "©", deg: "°", laquo: "«", raquo: "»", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bull: "•", shy: "\u00ad", minus: "−", le: "≤", ge: "≥", ne: "≠", euro: "€", pound: "£", aring: "å", auml: "ä", ouml: "ö", Aring: "Å", Auml: "Ä", Ouml: "Ö", eacute: "é", uuml: "ü", Uuml: "Ü" };
  py.html_unescape = (text) => String(text).replace(/&(#[xX][0-9a-fA-F]+|#[0-9]+|[A-Za-z][A-Za-z0-9]*);?/g, (all, name) => {
    if (name[0] === "#") {
      const code = /^#[xX]/.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      try { return String.fromCodePoint(code); } catch (e) { return all; }
    }
    return Object.prototype.hasOwnProperty.call(ENTITIES, name) ? ENTITIES[name] : all;
  });
  py.re_escape = (text) => String(text).replace(/[.*+?^${}()|[\]\\\-#&~\s]/g, "\\$&");
  /** fnmatch.fnmatch(name, pattern), case kept. */
  py.fnmatch = (name, pattern) => new RegExp("^" + Array.from(pattern, (c) => c === "*" ? ".*" : c === "?" ? "." : py.re_escape(c)).join("") + "$", "s").test(name);

  // time
  py.time = () => Date.now() / 1000;
  const two = (n) => String(n).padStart(2, "0");
  /** A local date as YYYY-MM-DD (date.today().isoformat(), time.strftime("%Y-%m-%d", time.localtime(seconds))). */
  py.date = (seconds) => { const d = seconds === undefined ? new Date() : new Date(seconds * 1000); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
  py.sleep = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000));

  // hashlib (Web Crypto: there in a service worker, a page and Node)
  const hex = (buffer) => Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");
  py.sha256 = async (data) => hex(await crypto.subtle.digest("SHA-256", py.bytes(data)));
  py.sha1 = async (data) => hex(await crypto.subtle.digest("SHA-1", py.bytes(data)));
  py.random_hex = (bytes) => hex(crypto.getRandomValues(new Uint8Array(bytes)));

  /** mimetypes.guess_type(name)[0] for what the tool serves; null when unknown. */
  const KINDS = { html: "text/html", htm: "text/html", css: "text/css", js: "text/javascript", mjs: "text/javascript", json: "application/json", jsonc: "application/json", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", ico: "image/vnd.microsoft.icon", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", m4v: "video/mp4", mkv: "video/x-matroska", avi: "video/x-msvideo", mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/x-wav", ogg: "audio/ogg", oga: "audio/ogg", txt: "text/plain", md: "text/markdown", bib: "text/x-bibtex", pdf: "application/pdf", zip: "application/zip", webmanifest: "application/manifest+json", map: "application/json", xml: "text/xml", tex: "text/x-tex", csv: "text/csv" };
  py.guess_type = (name) => KINDS[String(name).slice(String(name).lastIndexOf(".") + 1).toLowerCase()] || null;
})(typeof self !== "undefined" ? self : globalThis);
