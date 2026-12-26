// comments.py carried over (S.comments). A slide's comments (0.2, the Library track): comments.json beside its
// slide.html, as format/SPEC.md 3 (Comments) says. Notes to self and instructions ("todo") on an element of the
// slide, named by its id, or on the whole slide; resolved with an answer; never exported (an export
// takes only the files a slide names, and nothing names this one).
//
// The editor reads and changes them through /api/comments (routes/slides.js), one commit per change;
// editor/comments.js draws the markers and the Comments panel. Claude reads and writes the same file
// when asked to "do the comments" (the chat's instructions and the skill).
//
// Python's keywords are places here: add(slide, text, on, kind, by, marks, area). A pair is a list: add and change
// give [the comment, the file's path]. Everything that reads or writes the file is async.
//
// One thing Python did by itself is done by hand: a mark's point rounded to a whole number stayed a float there and
// was written "4.0", and stayed so each time the file was written again. JavaScript has one kind of number, so which
// numbers of a comments file are floats is remembered beside them (FLOATS), from reading the file to writing it.
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const comments = S.comments = S.comments || {};

  comments.FILE = "comments.json";
  const KINDS = comments.KINDS = ["note", "todo"];

  // ---- what Python did by itself, for this file only ----
  const WS = "\\t\\n\\x0b\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
  const EDGES = new RegExp(`^[${WS}]+|[${WS}]+$`, "g");
  const strip = (text) => String(text).replace(EDGES, "");
  /** bool(value): an empty list, dict or string is false. */
  const truthy = (v) => Array.isArray(v) ? v.length > 0 : py.is_dict(v) ? Object.keys(v).length > 0 : !!v;
  /** str(value), for what a request may hold in place of text: None, True, a number (a list or dict as JSON, which
   *  is close to what Python wrote and never what a page sends). */
  const str = (v) => typeof v === "string" ? v : v == null ? "None" : v === true ? "True" : v === false ? "False" : typeof v === "number" ? String(v) : py.json_dumps(v);
  /** round(value, digits): to the nearest, a half to the even digit, by the number's exact value as Python does. */
  const round = (value, digits) => {
    const exact = value.toFixed(digits + 40), cut = exact.length - 40;
    if (!/^50*$/.test(exact.slice(cut))) return Number(value.toFixed(digits));
    const below = exact.slice(0, cut), last = Number(below[below.length - 1]);
    return last % 2 === 0 ? Number(below) : Number(value.toFixed(digits));  // (toFixed takes a half away from zero)
  };

  // Which numbers are floats: a list or dict → the places (indexes, keys) in it whose number Python held as a float.
  const FLOATS = new WeakMap();
  const float_at = (holder, place) => { if (!FLOATS.has(holder)) FLOATS.set(holder, new Set()); FLOATS.get(holder).add(String(place)); };
  /** json.loads, remembering the whole numbers written as floats ("4.0", "4e0"). ValueError when it is not JSON. */
  const loads = (text) => {
    if (text.includes("\\u0000") || text.includes("\u0000")) return py.json_loads(text);  // (the mark below could be mistaken: read plainly)
    const numbers = [];
    let out = "", at = 0;
    while (at < text.length) {
      const ch = text[at];
      if (ch === '"') {
        let end = at + 1;
        while (end < text.length && text[end] !== '"') end += text[end] === "\\" ? 2 : 1;
        out += text.slice(at, end + 1); at = end + 1;
      } else if (ch === "-" || (ch >= "0" && ch <= "9")) {
        const token = /^-?[0-9]+(\.[0-9]+)?([eE][+-]?[0-9]+)?/.exec(text.slice(at, at + 400));
        if (token && /[.eE]/.test(token[0]) && Number.isInteger(Number(token[0]))) { out += `"\\u0000${numbers.length}"`; numbers.push(Number(token[0])); }
        else out += token ? token[0] : ch;
        at += token ? token[0].length : 1;
      } else { out += ch; at += 1; }
    }
    const data = py.json_loads(out);
    const settle = (value, holder, place) => {
      if (typeof value === "string" && value[0] === "\u0000") { holder[place] = numbers[Number(value.slice(1))]; float_at(holder, place); }
      else if (Array.isArray(value)) value.forEach((item, i) => settle(item, value, i));
      else if (py.is_dict(value)) for (const key of Object.keys(value)) settle(value[key], value, key);
    };
    const top = [data];
    settle(data, top, 0);
    return top[0];
  };
  /** repr() of a float: 4.0, -0.0, 0.1, 1e+16, 1e-07 (JavaScript writes 4, 0, 10000000000000000, 1e-7). */
  const float_repr = (value) => {
    const m = /^(-?)([0-9]+)(?:\.([0-9]+))?(?:e([+-][0-9]+))?$/.exec(String(Math.abs(value)));
    const sign = value < 0 || Object.is(value, -0) ? "-" : "";
    let digits = m[2] + (m[3] || ""), point = m[2].length + Number(m[4] || 0);
    while (digits.length > 1 && digits[0] === "0") { digits = digits.slice(1); point -= 1; }
    digits = digits.replace(/0+$/, "");
    if (!digits) return sign + "0.0";
    const exp = point - 1;
    if (exp < -4 || exp >= 16) return sign + digits[0] + (digits.length > 1 ? "." + digits.slice(1) : "") + "e" + (exp < 0 ? "-" : "+") + String(Math.abs(exp)).padStart(2, "0");
    if (point <= 0) return sign + "0." + "0".repeat(-point) + digits;
    return sign + (point >= digits.length ? digits + "0".repeat(point - digits.length) + ".0" : digits.slice(0, point) + "." + digits.slice(point));
  };
  /** json.dumps(value, indent=2, ensure_ascii=False), a float written as one. */
  const dumps = (value, depth = 0, float = false) => {
    if (typeof value === "number") return (float || !Number.isInteger(value)) && Number.isFinite(value) ? float_repr(value) : py.json_dumps(value);
    if (!Array.isArray(value) && !py.is_dict(value)) return py.json_dumps(value, { ensure_ascii: false });
    const floats = FLOATS.get(value), inner = "\n" + "  ".repeat(depth + 1), outer = "\n" + "  ".repeat(depth);
    const is_float = (place) => !!floats && floats.has(String(place));
    if (Array.isArray(value)) return value.length ? "[" + inner + value.map((item, i) => dumps(item, depth + 1, is_float(i))).join("," + inner) + outer + "]" : "[]";
    const keys = Object.keys(value).filter((k) => value[k] !== undefined);
    return keys.length ? "{" + inner + keys.map((k) => py.json_dumps(k, { ensure_ascii: false }) + ": " + dumps(value[k], depth + 1, is_float(k))).join("," + inner) + outer + "}" : "{}";
  };

  /** The comments file of a slide (which may not exist yet); refuses anything that is not a slide. */
  comments.path_of = async (slide) => {
    await S.deck.slide_path(slide);
    return py.path.join(await S.deck.slide_dir(slide), comments.FILE);
  };

  /** The slide's comments, oldest first ([] without a file, or with one that cannot be read). */
  comments.read = async (slide) => {
    const path = await comments.path_of(slide);
    let data = null;
    try {
      data = loads(await fs.read_text(path));  // (places.read_json, the floats remembered)
    } catch (e) {
      if (!S.is_error(e, [S.OSError, S.ValueError])) throw e;
    }
    const found = py.is_dict(data) ? data.comments : null;
    return Array.isArray(found) ? found.filter((c) => py.is_dict(c) && typeof c.id === "string") : [];
  };

  /** Writes the comments; the file is taken away when none are left. Returns its path. */
  comments.write = async (slide, list) => {
    const path = await comments.path_of(slide);
    if (!list.length) {
      if (await fs.exists(path)) await fs.remove(path);
      return path;
    }
    await S.places.write_atomic(path, dumps({ comments: list }) + "\n");
    return path;
  };

  /** Who writes a comment: the library's git user name, else nothing. (user.name in the library's .git/config.) */
  comments.author = async () => {
    const [ok, name] = await S.deck.git(await S.deck.slides_dir(), "config", "user.name");
    return ok ? strip(name) : "";
  };

  comments.fresh_id = (list) => {
    const taken = [];
    for (const c of list) {
      const m = /^c([0-9]+)$/.exec("id" in c ? c.id : "");
      if (m) taken.push(parseInt(m[1], 10));
    }
    return `c${Math.max(0, ...taken) + 1}`;
  };

  comments.clean_text = (text) => {
    text = strip(truthy(text) ? str(text) : "");
    if (!text) throw new S.DeckError("a comment needs some text");
    return text;
  };

  const MARKS = comments.MARKS = ["pen", "arrow", "box"];

  comments.number = (value) => {
    if (typeof value !== "number") throw new S.DeckError("a mark's points are numbers");
    return Number.isInteger(value) ? value : round(value, 1);
  };
  /** [number(v) for v in values], each one Python kept as a float (it was no whole number) marked as such. */
  const numbers = (values) => {
    const out = values.map(comments.number);
    values.forEach((v, i) => { if (!Number.isInteger(v)) float_at(out, i); });
    return out;
  };

  /** Marks drawn with a comment (SPEC 3, Comments), checked and rounded; [] for none. */
  comments.clean_marks = (marks) => {
    if (!truthy(marks)) return [];
    if (!Array.isArray(marks) || marks.length > 200) throw new S.DeckError("marks: a list of at most 200");
    const out = [];
    for (const mark of marks) {
      if (!py.is_dict(mark) || !MARKS.includes(mark.kind)) throw new S.DeckError("a mark is a pen stroke, an arrow or a box");
      const points = mark.points;
      if (!Array.isArray(points) || !(points.length >= 2 && points.length <= 2000) || !points.every((p) => Array.isArray(p) && p.length === 2)) {
        throw new S.DeckError("a mark has two or more points, each [x, y]");
      }
      const made = { kind: mark.kind, points: points.map((p) => numbers(p)) };
      if (typeof mark.colour === "string" && /^#[0-9a-fA-F]{6}$/.test(mark.colour)) made.colour = mark.colour;
      out.push(made);
    }
    return out;
  };

  /** [x, y, width, height] of the place a comment is about, or null. */
  comments.clean_area = (area) => {
    if (!truthy(area)) return null;
    if (!Array.isArray(area) || area.length !== 4) throw new S.DeckError("an area is [x, y, width, height]");
    return numbers(area);
  };

  /** The local time now, to the second, with its distance from UTC: 2026-12-01T09:30:00+01:00
   *  (datetime.datetime.now().astimezone().isoformat(timespec="seconds")). */
  const now = () => {
    const d = new Date(), two = (n) => String(n).padStart(2, "0"), off = -d.getTimezoneOffset(), away = Math.abs(off);
    return `${String(d.getFullYear()).padStart(4, "0")}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}` +
      `${off < 0 ? "-" : "+"}${two(Math.floor(away / 60))}:${two(away % 60)}`;
  };

  /** A new comment on the element `on` (its id; "" for the whole slide), or on an `area`, with
   *  the `marks` drawn with it. Returns [it, path]. */
  comments.add = async (slide, text, on = "", kind = "note", by = null, marks = null, area = null) => {
    const list = await comments.read(slide);
    const comment = { id: comments.fresh_id(list) };
    if (truthy(on)) comment.on = str(on);
    if (truthy(comments.clean_area(area))) comment.area = comments.clean_area(area);
    if (truthy(comments.clean_marks(marks))) comment.marks = comments.clean_marks(marks);
    comment.text = comments.clean_text(text);
    comment.kind = KINDS.includes(kind) ? kind : "note";
    const who = by === null || by === undefined ? await comments.author() : by;
    if (truthy(who)) comment.by = who;
    comment.made = now();
    list.push(comment);
    return [comment, await comments.write(slide, list)];
  };

  /** Changes one comment: its text, kind, element, area, marks, resolved and answer. Returns [it, path]. */
  comments.change = async (slide, comment_id, fields) => {
    const list = await comments.read(slide);
    const found = list.find((c) => c.id === comment_id);
    if (found === undefined) throw new S.DeckError("that comment is not there any more");
    if ("text" in fields) found.text = comments.clean_text(fields.text);
    if (KINDS.includes(fields.kind)) found.kind = fields.kind;
    if ("on" in fields) {
      if (truthy(fields.on)) found.on = str(fields.on);
      else delete found.on;
    }
    for (const [key, clean] of [["marks", comments.clean_marks], ["area", comments.clean_area]]) {
      if (key in fields) {
        if (truthy(clean(fields[key]))) found[key] = clean(fields[key]);
        else delete found[key];
      }
    }
    if ("resolved" in fields) {
      if (truthy(fields.resolved)) found.resolved = true;
      else {
        delete found.resolved;
        delete found.answer;
      }
    }
    if (typeof fields.answer === "string") {
      if (strip(fields.answer)) found.answer = strip(fields.answer);
      else delete found.answer;
    }
    return [found, await comments.write(slide, list)];
  };

  /** Takes one comment away ("resolved" to take every resolved one). Returns the path. */
  comments.delete = async (slide, comment_id) => {
    const list = await comments.read(slide);
    const left = list.filter((c) => !(comment_id === "resolved" ? truthy(c.resolved) : c.id === comment_id));
    if (left.length === list.length) throw new S.DeckError("that comment is not there any more");
    return comments.write(slide, left);
  };

  /** {slide: the number of open comments} for those of `slides` that have any (the slide list's marks). */
  comments.open_count = async (slides) => {
    const out = {};
    for (const slide of slides) {
      let n;
      try {
        n = (await comments.read(slide)).filter((c) => !truthy(c.resolved)).length;
      } catch (e) {
        if (!(e instanceof S.DeckError)) throw e;
        continue;
      }
      if (n) out[slide] = n;
    }
    return out;
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: nothing. (write's `sync`, on disk before the file takes its name, means nothing here.)
