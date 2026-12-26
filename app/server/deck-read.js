// deck.py, second part (from SECTION to place_file): the slide ids' index, a slide's words (its name, title, plain
// text), where slides are used, dates, what the pages are given (bundle, lone, for_readers, describe), the library
// index and the search, YouTube addresses, heavy media, and how a file is copied. The first part is deck-core.js,
// the last deck-write.js; all three fill S.deck. README.md says how a Python file is carried over.
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const deck = S.deck = S.deck || {};

  // ---------------------------------------------------------------- Python's ways, as far as this file needs them
  // (Local: S.py has none of these. Whitespace is Python's str.isspace, which is not JavaScript's \s: no U+FEFF,
  // and U+001C to U+001F and U+0085 are in it.)
  const WS = "\\t\\n\\x0b\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
  const SPACES = new RegExp(`[${WS}]+`), LEFT = new RegExp(`^[${WS}]+`), RIGHT = new RegExp(`[${WS}]+$`);
  /** text.split() */
  const split = (text) => String(text).split(SPACES).filter(Boolean);
  /** " ".join(text.split()) */
  const one_line = (text) => split(text).join(" ");
  const lstrip = (text) => text.replace(LEFT, ""), rstrip = (text) => text.replace(RIGHT, "");
  const strip = (text) => rstrip(lstrip(text));
  /** text.splitlines(), for what git prints. */
  const lines = (text) => { const out = text.split(/\r\n|\r|\n/); if (out.length && out[out.length - 1] === "") out.pop(); return out; };
  /** text.partition(sep) */
  const partition = (text, sep) => { const at = text.indexOf(sep); return at < 0 ? [text, "", ""] : [text.slice(0, at), sep, text.slice(at + sep.length)]; };
  /** bool(value): an empty list, dict or string is false. */
  const truthy = (v) => Array.isArray(v) ? v.length > 0 : py.is_dict(v) ? Object.keys(v).length > 0 : !!v;
  /** a or b or … */
  const either = (...values) => { for (const v of values.slice(0, -1)) if (truthy(v)) return v; return values[values.length - 1]; };
  /** str(value), for what a presentation file may hold where text is expected. */
  const str = (v) => typeof v === "string" ? v : v === null || v === undefined ? "None" : v === true ? "True" : v === false ? "False" : typeof v === "number" ? String(v) : py.json_dumps(v, { ensure_ascii: false });
  const get = (obj, key, fallback = null) => py.is_dict(obj) && Object.hasOwn(obj, key) ? obj[key] : fallback;
  /** text[a:b] by characters, as Python counts them (a pair of surrogates is one). */
  const cut = (text, a, b) => /[\ud800-\udfff]/.test(text) ? Array.from(text).slice(a, b).join("") : text.slice(a, b);
  const length = (text) => /[\ud800-\udfff]/.test(text) ? Array.from(text).length : text.length;
  /** a == b for what JSON holds: lists in order, dicts whatever their keys' order. */
  const equal = (a, b) => {
    if (a === b) return true;
    if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => equal(v, b[i]));
    if (py.is_dict(a) && py.is_dict(b)) { const keys = Object.keys(a); return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && equal(a[k], b[k])); }
    return (a === null || a === undefined) && (b === null || b === undefined);
  };
  /** Everything a list, a generator or an async generator of another file gives (walk, manifests). */
  const gather = async (given) => { const out = []; for await (const item of await given) out.push(item); return out; };
  /** fnmatch.fnmatch on a POSIX system: *, ?, [seq], [!seq]; case kept (the callers lower both). */
  const fnmatch = (name, pattern) => {
    let out = "";
    for (let i = 0; i < pattern.length; i++) {
      const c = pattern[i];
      if (c === "*") out += ".*";
      else if (c === "?") out += ".";
      else if (c === "[") {
        let j = i + 1;
        if (pattern[j] === "!") j++;
        if (pattern[j] === "]") j++;
        while (j < pattern.length && pattern[j] !== "]") j++;
        if (j >= pattern.length) out += "\\[";
        else {
          let inside = pattern.slice(i + 1, j).replace(/\\/g, "\\\\").replace(/\]/g, "\\]");
          if (inside[0] === "!") inside = "^" + inside.slice(1); else if (inside[0] === "^") inside = "\\" + inside;
          out += `[${inside}]`;
          i = j;
        }
      } else out += py.re_escape(c);
    }
    try { return new RegExp(`^(?:${out})$`, "s").test(name); } catch (e) { return false; }
  };
  /** f"{x:.1f}": Python rounds a tie to the even digit, toFixed away from zero. */
  const one_decimal = (x) => {
    if (typeof x !== "number" || !Number.isFinite(x)) return String(x);
    const tenths = x * 10, down = Math.floor(tenths);
    const n = tenths - down === 0.5 ? (down % 2 === 0 ? down : down + 1) : Math.round(tenths);
    return (n / 10).toFixed(1);
  };

  // html.unescape, as Python does it: the names of HTML 4 (and &apos;), the numeric ones with Python's repairs (a
  // Windows-1252 number is its character, an impossible one U+FFFD or nothing), and a name without its ";" only
  // where browsers take one (the Latin-1 names), also at the start of a longer word ("&ampx" is "&x").
  // (py.html_unescape knows fewer names and takes any of them without the ";". HTML 5's other two thousand names,
  // &check; and the like, stay as they are written here; Python knew them.)
  const ENTITIES = new Map("AElig:c6 AMP:26 Aacute:c1 Acirc:c2 Agrave:c0 Alpha:391 Aring:c5 Atilde:c3 Auml:c4 Beta:392 COPY:a9 Ccedil:c7 Chi:3a7 Dagger:2021 Delta:394 ETH:d0 Eacute:c9 Ecirc:ca Egrave:c8 Epsilon:395 Eta:397 Euml:cb GT:3e Gamma:393 Iacute:cd Icirc:ce Igrave:cc Iota:399 Iuml:cf Kappa:39a LT:3c Lambda:39b Mu:39c Ntilde:d1 Nu:39d OElig:152 Oacute:d3 Ocirc:d4 Ograve:d2 Omega:3a9 Omicron:39f Oslash:d8 Otilde:d5 Ouml:d6 Phi:3a6 Pi:3a0 Prime:2033 Psi:3a8 QUOT:22 REG:ae Rho:3a1 Scaron:160 Sigma:3a3 THORN:de Tau:3a4 Theta:398 Uacute:da Ucirc:db Ugrave:d9 Upsilon:3a5 Uuml:dc Xi:39e Yacute:dd Yuml:178 Zeta:396 aacute:e1 acirc:e2 acute:b4 aelig:e6 agrave:e0 alefsym:2135 alpha:3b1 amp:26 and:2227 ang:2220 apos:27 aring:e5 asymp:2248 atilde:e3 auml:e4 bdquo:201e beta:3b2 brvbar:a6 bull:2022 cap:2229 ccedil:e7 cedil:b8 cent:a2 chi:3c7 circ:2c6 clubs:2663 cong:2245 copy:a9 crarr:21b5 cup:222a curren:a4 dArr:21d3 dagger:2020 darr:2193 deg:b0 delta:3b4 diams:2666 divide:f7 eacute:e9 ecirc:ea egrave:e8 empty:2205 emsp:2003 ensp:2002 epsilon:3b5 equiv:2261 eta:3b7 eth:f0 euml:eb euro:20ac exist:2203 fnof:192 forall:2200 frac12:bd frac14:bc frac34:be frasl:2044 gamma:3b3 ge:2265 gt:3e hArr:21d4 harr:2194 hearts:2665 hellip:2026 iacute:ed icirc:ee iexcl:a1 igrave:ec image:2111 infin:221e int:222b iota:3b9 iquest:bf isin:2208 iuml:ef kappa:3ba lArr:21d0 lambda:3bb lang:27e8 laquo:ab larr:2190 lceil:2308 ldquo:201c le:2264 lfloor:230a lowast:2217 loz:25ca lrm:200e lsaquo:2039 lsquo:2018 lt:3c macr:af mdash:2014 micro:b5 middot:b7 minus:2212 mu:3bc nabla:2207 nbsp:a0 ndash:2013 ne:2260 ni:220b not:ac notin:2209 nsub:2284 ntilde:f1 nu:3bd oacute:f3 ocirc:f4 oelig:153 ograve:f2 oline:203e omega:3c9 omicron:3bf oplus:2295 or:2228 ordf:aa ordm:ba oslash:f8 otilde:f5 otimes:2297 ouml:f6 para:b6 part:2202 permil:2030 perp:22a5 phi:3c6 pi:3c0 piv:3d6 plusmn:b1 pound:a3 prime:2032 prod:220f prop:221d psi:3c8 quot:22 rArr:21d2 radic:221a rang:27e9 raquo:bb rarr:2192 rceil:2309 rdquo:201d real:211c reg:ae rfloor:230b rho:3c1 rlm:200f rsaquo:203a rsquo:2019 sbquo:201a scaron:161 sdot:22c5 sect:a7 shy:ad sigma:3c3 sigmaf:3c2 sim:223c spades:2660 sub:2282 sube:2286 sum:2211 sup:2283 sup1:b9 sup2:b2 sup3:b3 supe:2287 szlig:df tau:3c4 there4:2234 theta:3b8 thetasym:3d1 thinsp:2009 thorn:fe tilde:2dc times:d7 trade:2122 uArr:21d1 uacute:fa uarr:2191 ucirc:fb ugrave:f9 uml:a8 upsih:3d2 upsilon:3c5 uuml:fc weierp:2118 xi:3be yacute:fd yen:a5 yuml:ff zeta:3b6 zwj:200d zwnj:200c".split(" ").map((pair) => { const [name, code] = pair.split(":"); return [name, String.fromCodePoint(parseInt(code, 16))]; }));
  const bare_entity = (name) => name !== "apos" && ENTITIES.has(name) && ENTITIES.get(name).codePointAt(0) <= 0xff;  // (taken without ";")
  const CP1252 = "\u20ac\x81\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\x8d\u017d\x8f\x90\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\x9d\u017e\u0178";
  const unescape = (text) => {
    text = String(text);
    if (!text.includes("&")) return text;
    return text.replace(/&(#[0-9]+;?|#[xX][0-9a-fA-F]+;?|[^\t\n\f <&#;]{1,32};?)/g, (all, s) => {
      if (s[0] === "#") {
        const digits = s.replace(/;$/, ""), num = /^#[xX]/.test(digits) ? parseInt(digits.slice(2), 16) : parseInt(digits.slice(1), 10);
        if (num === 0) return "\ufffd";
        if (num === 0x0d) return "\r";
        if (num >= 0x80 && num <= 0x9f) return CP1252[num - 0x80];
        if ((num >= 0xd800 && num <= 0xdfff) || num > 0x10ffff) return "\ufffd";
        if ((num >= 0x1 && num <= 0x8) || (num >= 0xe && num <= 0x1f) || num === 0x7f || (num >= 0xfdd0 && num <= 0xfdef) || num === 0xb || (num & 0xfffe) === 0xfffe) return "";
        return String.fromCodePoint(num);
      }
      if (s.endsWith(";") ? ENTITIES.has(s.slice(0, -1)) : bare_entity(s)) return ENTITIES.get(s.replace(/;$/, ""));
      for (let x = s.length - 1; x > 1; x--) if (bare_entity(s.slice(0, x))) return ENTITIES.get(s.slice(0, x)) + s.slice(x);
      return all;
    });
  };

  // ---------------------------------------------------------------- slide ids: the index

  // <section … id="…"> at the top of a slide file: the slide's id (comments may stand above it).
  deck.SECTION = /^(\s*(?:<!--.*?-->\s*)*)<section\b([^>]*)>/is;
  deck.ID_ATTRIBUTE = /(\sid\s*=\s*)(["'])([^"']*)\2/i;
  // What is kept in memory is kept with fs.generation (README): "generation" is the number the answer was made at,
  // and "at" is 0 for an answer another file has said is stale (Python's `_INDEX["at"] = 0.0`), anything else after.
  deck._INDEX = { at: 0, generation: -1, stamp: null, ids: {}, of: {}, texts: {} };
  deck.NOTICES = [];  // what the index repaired, newest last: {"at": seconds since 1970, "text": "…"}; the pages show them

  /** The id a slide file gives itself, or null. */
  deck.id_in = (text) => {
    const top = deck.SECTION.exec(text || "");
    const found = top ? deck.ID_ATTRIBUTE.exec(top[2]) : null;
    return found ? strip(found[3]) : null;
  };

  /** The slide file's text with its id set: on its <section>, or, for a file that is only the
   *  inside of a slide, on a <section> made around it. The lines inside are not indented anew: a
   *  file that only gains its first and last line stays similar enough for git to see a moved file
   *  as moved, so its history follows (`git log --follow`); the editor indents it on its next save. */
  deck.with_id = (text, slide_id) => {
    const top = deck.SECTION.exec(text);
    if (top) {
      let attributes = top[2];
      if (deck.ID_ATTRIBUTE.test(attributes)) attributes = attributes.replace(deck.ID_ATTRIBUTE, (all, before, quote) => `${before}${quote}${slide_id}${quote}`);
      else attributes = ` id="${slide_id}"` + attributes;
      return `${top[1]}<section${attributes}>` + text.slice(top[0].length);
    }
    const lead = /^(\s*(?:<!--.*?-->\s*)*)/s.exec(text)[1];
    const body = text.slice(lead.length).replace(/\n+$/, "");
    return `${rstrip(lead)}${strip(lead) ? "\n" : ""}<section id="${slide_id}">\n` + body + "\n</section>\n";
  };

  deck.notice = (text) => {
    deck.NOTICES.push({ at: py.time(), text });
    if (deck.NOTICES.length > 20) deck.NOTICES.splice(0, deck.NOTICES.length - 20);
  };

  deck.notices = (since = 0.0) => deck.NOTICES.filter((n) => n.at > since);

  /** When a slide came to be, for telling which of two slides with one id is the newer: the
   *  commit that added its file (through moves), the file's time without git, and now for a file
   *  git does not know yet (a copy made by hand is the newer one). As [time, place in the history, place in the
   *  history of this very path]: two commits within one second tie on their time, and the one made first has fewer
   *  commits behind it; a copy committed as it was made is followed back (--follow) to its original's first commit,
   *  and only when its own path came is it the newer. (The paths' order would choose otherwise, which from 2.0 is a
   *  random id's.)
   *  (Here git never answers, so this is the file's time: [time, Infinity, Infinity].) */
  deck.created = async (slide) => {
    const path = py.path.join(await deck.slides_dir(), slide);
    const where = py.path.dirname(path);
    const [known, out] = await deck.git(where, "log", "--follow", "--diff-filter=A", "--format=%at %H", "--", deck.SLIDE_FILE);
    if (known && strip(out)) {
      const behind = async (commit) => {  // (the commits up to it: fewer is older)
        const [counted, n] = await deck.git(where, "rev-list", "--count", commit);
        return counted && /^\d+$/.test(strip(n)) ? parseInt(strip(n), 10) : Infinity;
      };
      const last = lines(strip(out)), [at, commit] = split(last[last.length - 1]);
      const [, came] = await deck.git(where, "log", "--no-renames", "--diff-filter=A", "--format=%H", "--", deck.SLIDE_FILE);
      const own = lines(strip(came));
      return [parseFloat(at), await behind(commit), strip(came) ? await behind(own[own.length - 1]) : Infinity];
    }
    if (known || (await deck.git(where, "rev-parse", "--git-dir"))[0]) return [py.time(), Infinity, Infinity];
    try { return [await fs.getmtime(path), Infinity, Infinity]; }
    catch (e) { if (!(e instanceof S.OSError)) throw e; return [py.time(), Infinity, Infinity]; }
  };

  /** {"ids": {id: key}, "of": {key: id}} for every slide of the library, from scanning
   *  slides/ (read again when a slide file's size or time changes, looked at once for each state of the files:
   *  fs.generation). A slide without an id gets one written into its file. Two slides with one id (a
   *  folder copied by hand, a merge) are repaired: the older keeps it, so talks keep pointing at
   *  the original, and the newer gets a fresh id, written into its file; each repair is a notice
   *  (notices()) and, for a file git knows, one commit. Nothing is written while git is busy with
   *  a merge or the like (git_busy): the duplicate is then said, and repaired afterwards.
   *  (Requests run side by side here, where Python had one at a time under a lock: a second caller waits for the
   *  scan under way, so that one duplicate is never repaired twice.) */
  let scanning = null;
  deck.index = async (repair = true) => {
    for (;;) {
      const index = deck._INDEX;
      if (index.at !== 0 && index.generation === fs.generation && index.stamp !== null && index.home === deck.HOME) return index;
      if (!scanning) break;
      try { await scanning; } catch (e) { /* (said to the caller who began it; this one looks for itself) */ }
    }
    scanning = scan(repair);
    try { return await scanning; } finally { scanning = null; }
  };
  const scan = async (repair) => {
    const _INDEX = deck._INDEX, generation = fs.generation;
    const slides_dir = await deck.slides_dir();
    const stamps = async (slides) => { const out = []; for (const slide of slides) out.push(await deck.stamp(py.path.join(slides_dir, slide))); return out; };
    const found = [...await deck.all_slides()];
    let marks = await stamps(found);
    if (!equal(marks, _INDEX.stamp) || _INDEX.home !== deck.HOME) {
      _INDEX.home = deck.HOME;
      const texts = {};
      for (const slide of found) {
        try { texts[slide] = await fs.read_text(py.path.join(slides_dir, slide)); }
        catch (e) { if (!(e instanceof S.OSError || e instanceof S.UnicodeError)) throw e; texts[slide] = ""; }
      }
      const owners = new Map();
      for (const slide of found) {
        const written = deck.id_in(texts[slide]) || "";
        if (!owners.has(written)) owners.set(written, []);
        owners.get(written).push(slide);
      }
      const wrong = new Map([...owners].filter(([k, v]) => !k || !S.ids.valid(k) || v.length > 1));
      repair = repair && !(wrong.size && truthy(await deck.format_unknown()));  // (nothing is written into a library of a format this tool does not know)
      const busy = wrong.size && repair && await fs.isdir(slides_dir) ? await deck.git_busy(slides_dir) : "";
      const changed = [];
      if (wrong.size && repair && !busy) {
        const taken = new Set([...owners.keys()].filter((k) => k && S.ids.valid(k)));
        let moved_files = [];
        for (let [written, slides] of py.sorted([...wrong], (pair) => pair[0])) {
          let keep = null;
          if (written && S.ids.valid(written)) {
            // (The one in the folder of its id keeps it, format SPEC §1: a folder copied by hand has another name.)
            const keys = new Map();
            for (const s of slides) keys.set(s, [(await deck.slug_of(s)) !== written, await deck.created(s), s]);
            const ordered = py.sorted(slides, (s) => keys.get(s));
            keep = ordered[0]; slides = ordered.slice(1);
          }
          for (let slide of slides) {
            const made = S.ids.fresh(taken);
            taken.add(made);
            texts[slide] = deck.with_id(texts[slide], made);
            await deck.write_slide(slide, texts[slide]);
            const was = await deck.folder_of(slide);
            // Its folder goes to its new id too (format SPEC §1: a slide's folder is its id), with its files, in the same commit.
            const topic = await deck.topic_of(slide);
            if ((await deck.slug_of(slide)) !== made && topic) {
              const known_to_git = (await deck.git(slides_dir, "ls-files", "--error-unmatch", "--", py.path.join(slides_dir, slide)))[0];
              let files;
              try { files = await deck.move_folder(was, `${topic}/${made}`); }
              catch (e) { if (!(e instanceof S.DeckError)) throw e; files = []; }
              if (files.length) {
                const now = `${topic}/${made}/${deck.SLIDE_FILE}`;
                found[found.indexOf(slide)] = now;
                texts[now] = texts[slide]; delete texts[slide];
                if (known_to_git) moved_files = moved_files.concat(files);  // (a folder git does not have stays out of the history, as before)
                slide = now;
              }
            }
            changed.push(slide);
            const folder = await deck.folder_of(slide);
            const where = `slides/${was}` + (folder !== was ? ` (now slides/${folder})` : "");
            if (keep) deck.notice(`Two slides had the id ${written}: slides/${await deck.folder_of(keep)} keeps it (the older one, which presentations name), and ${where}, the newer one, now has the id ${made}.`);
            else if (written) deck.notice(`${where} had the id "${written}", which is not a slide id; it now has the id ${made}.`);
            else deck.notice(`${where} had no id; it now has the id ${made}.`);
          }
        }
        const tracked = [];
        for (const s of changed) if ((await deck.git(slides_dir, "ls-files", "--error-unmatch", "--", py.path.join(slides_dir, s)))[0]) tracked.push(py.path.join(slides_dir, s));
        if (tracked.length || moved_files.length) {
          const folders = [];
          for (const s of changed) folders.push(await deck.folder_of(s));
          await deck.record(tracked.concat(moved_files), "slide: ids repaired (" + folders.join(", ") + ")");
        }
        marks = await stamps(found);
      } else if (busy && [...wrong.values()].some((v) => v.length > 1)) {
        for (const [written, slides] of wrong) {
          if (written && slides.length > 1 && !deck.NOTICES.slice(-5).some((n) => n.text.startsWith(`Two slides have the id ${written}`))) {
            const folders = [];
            for (const s of slides) folders.push("slides/" + await deck.folder_of(s));
            deck.notice(`Two slides have the id ${written} (${folders.join(", ")}); it is repaired when git has finished what it is doing.`);
          }
        }
      }
      const known = {}, of = {};
      for (const slide of found) {
        const slide_id = deck.id_in(texts[slide]);
        if (slide_id && S.ids.valid(slide_id)) {
          if (!Object.hasOwn(known, slide_id)) known[slide_id] = slide;  // (while a duplicate waits: the first by path)
          of[slide] = slide_id;
        }
      }
      Object.assign(_INDEX, { stamp: marks, ids: known, of, texts });
    }
    // (The number from before the scan: what was written meanwhile, a repair's own files too, is looked at next time.)
    _INDEX.generation = generation;
    _INDEX.at = py.time();
    return _INDEX;
  };

  /** A slide's id ('' when it has none yet). */
  deck.id_of = async (slide) => {
    const of = (await deck.index()).of, key = await deck.key_of(slide);
    return typeof key === "string" && Object.hasOwn(of, key) ? of[key] : "";
  };

  /** The visible text of a slide, on one line. */
  deck.plain = (text) => {
    text = text.replace(/<(script|style|aside)\b.*?<\/\1>/gis, " ");
    text = text.replace(/<!--.*?-->/gs, " ");
    return one_line(unescape(text.replace(/<[^>]+>/g, " ")));
  };

  // A slide's handout text: what is said on the slide, written out, in <aside class="lecture-notes">.
  // It is never shown on the slide; the handout, the reader's view and the speaker view show it.
  // Speaker notes (<aside class="notes">) are the speaker's own and go into no file for readers.
  // Classes are matched as whole tokens: "notes" must not be found inside "lecture-notes".
  deck.MANUSCRIPT = /<aside\b[^>]*\bclass\s*=\s*["'][^"']*(?<![\p{L}\p{N}_-])lecture-notes(?![\p{L}\p{N}_-])[^"']*["'][^>]*>(.*?)<\/aside>/isu;
  deck.SPEAKER_NOTES = /[ \t]*<aside\b[^>]*\bclass\s*=\s*["'][^"']*(?<![\p{L}\p{N}_-])notes(?![\p{L}\p{N}_-])[^"']*["'][^>]*>.*?<\/aside>[ \t]*\n?/isu;
  // <section data-export="presenter-only">: a slide left out of what is exported for readers.
  deck.PRESENTER_ONLY = /^\s*(?:<!--.*?-->\s*)*<section\b[^>]*\bdata-export\s*=\s*["']presenter-only["']/is;

  deck.plain_words = (fragment) => one_line(unescape(fragment.replace(/<[^>]+>/g, " ")));

  /** The slide's handout text as HTML, "" when it has none (or an empty one). */
  deck.manuscript_of = (text) => {
    const found = deck.MANUSCRIPT.exec(text);
    return found && deck.plain_words(found[1]) ? strip(found[1]) : "";
  };

  deck.humanise = (name) => {
    const words = strip(name.replace(/[-_]+/g, " "));
    return cut(words, 0, 1).toUpperCase() + cut(words, 1);
  };

  /** A slide's text without comments and placeholders ("Click to add title" is no title); with `asides`, without its notes too. */
  deck._bare = (text, asides = false) => {
    text = (text || "").replace(/<!--.*?-->/gs, " ");
    text = asides ? text.replace(/<aside\b.*?<\/aside>/gis, " ") : text;
    return text.replace(/<([\p{L}\p{N}_]+)(?![\p{L}\p{N}_])[^>]*\bdata-placeholder\b[^>]*>.*?<\/\1>/gisu, " ");
  };

  /** The first heading of `text` among h<levels> in plain words, "" without one (or when it is empty). */
  deck.first_heading = (text, levels = "1-4") => {
    const m = new RegExp(`<h([${levels}])\\b[^>]*>(.*?)</h\\1>`, "is").exec(text);
    return m ? deck.plain(m[2]) : "";
  };

  /** The layout a slide's <section> names among its classes (a built-in one or the library's), "" for none. */
  deck.layout_of = async (text) => {
    const top = deck.SECTION.exec(text || "");
    const classes = top ? /\bclass\s*=\s*["']([^"']*)/.exec(top[0]) : null;
    if (!classes) return "";
    const known = new Set(await deck.layout_names());
    return split(classes[1]).find((c) => known.has(c)) || "";
  };

  deck.UNTITLED = "Untitled";  // a slide with neither a name nor words (core.js slideTitle says the same)

  /** The slide's name, shown wherever it is listed (format SPEC §3, A slide's name): its own, data-name on its
   *  <section>; without one, what stands for it (stand_in). Never its id. */
  deck.slide_title = (text, uses = []) => deck.name_in(text) || deck.stand_in(text, uses);

  /** default_title, and for a slide without words of its own that shows its presentation's (data-meta: a title slide),
   *  the title of the first presentation that uses it (`uses`: references()'s for the slide); else "Untitled". */
  deck.stand_in = (text, uses = []) => {
    let said = deck.default_title(text);
    if (!said && uses && uses.length && /<[\p{L}\p{N}_][^>]*\sdata-meta\s*=/iu.test(deck._bare(text))) said = deck.plain(str(either(get(uses[0], "title"), "")));
    return said || deck.UNTITLED;
  };

  /** What stands for a slide without a name of its own, and the name field's grey placeholder: its first heading;
   *  without one (a statement, a picture), the first text in its layout's areas from the first area on, shortened;
   *  without that, its first text placed by hand; "" for a slide with no words. */
  deck.default_title = (text) => {
    text = deck._bare(text);
    const heading = deck.first_heading(text);
    if (heading) return heading;
    const body = text.replace(/<aside\b.*?<\/aside>|<(script|style|pre)\b.*?<\/\1>/gis, " ");
    const area = /<div\b[^>]*\sdata-area\s*=/i.exec(body);  // (what is placed by hand may stand before the areas in the file)
    for (const part of [area ? body.slice(area.index) : "", body]) {
      let first = "";
      for (const found of part.matchAll(/<(?:p|li|blockquote|figcaption|td)\b[^>]*>(.*?)<\/(?:p|li|blockquote|figcaption|td)>/gis)) {
        first = deck.plain(found[1]);
        if (first) break;
      }
      if (first) {
        if (length(first) <= 60) return first;
        const short = cut(first, 0, 57), space = short.lastIndexOf(" ");
        return (space < 0 ? short : short.slice(0, space)) + "…";
      }
    }
    return "";
  };

  // data-name="…" on a slide's <section>: its name (format SPEC §3, A slide's name).
  deck.NAME_ATTRIBUTE = /(\sdata-name\s*=\s*)(["'])([^"']*)\2/i;
  deck.MAX_NAME = 200;

  /** A slide's own name, data-name on its <section> in plain words; "" without one. */
  deck.name_in = (text) => {
    const top = deck.SECTION.exec(text || "");
    const found = top ? deck.NAME_ATTRIBUTE.exec(top[2]) : null;
    return found ? one_line(unescape(found[3])) : "";
  };

  /** The slide's text with `name` as its name (data-name beside its id), or without one for "". Only the
   *  <section>'s start tag changes. */
  deck.with_name = (text, name) => {
    const top = deck.SECTION.exec(text || "");
    if (!top) throw new S.DeckError("the slide has no <section> to name");
    name = one_line(truthy(name) ? str(name) : "");
    if (length(name) > deck.MAX_NAME) throw new S.DeckError(`a slide's name is at most ${deck.MAX_NAME} characters`);
    let attributes = top[2].replace(new RegExp(deck.NAME_ATTRIBUTE.source, "gi"), "");
    if (name) {
      const written = ` data-name="${py.html_escape(name, true)}"`;
      const at = deck.ID_ATTRIBUTE.exec(attributes);
      const end = at ? at.index + at[0].length : 0;
      attributes = at ? attributes.slice(0, end) + written + attributes.slice(end) : written + attributes;
    }
    const start = top[0].length - 1 - top[2].length;  // (where the attributes begin: top.start(2))
    return text.slice(0, start) + attributes + text.slice(start + top[2].length);
  };

  /** Gives a slide its own name (data-name on its <section>), or takes it away for "" so that what stands for
   *  it shows again (default_title). Nothing moves: its folder is its id. Returns {"slide", "name" (its own, "" for
   *  none), "title" (the name shown), "placeholder" (what shows without a name), "file" (the file written, "" when
   *  nothing changed)}. */
  deck.set_name = async (slide, name) => {
    slide = await deck.key_of(slide);
    const path = await deck.slide_path(slide);
    const text = await fs.read_text(path);
    const made = deck.with_name(text, name);
    const written = made !== text ? await deck.write_slide(slide, made) : text;
    deck._INDEX.at = 0;
    return { slide, name: deck.name_in(written), title: deck.slide_title(written, await deck.users_of(slide)), placeholder: deck.stand_in(written, await deck.users_of(slide)),
      file: made !== text ? path : "" };
  };

  /** Every place a presentation shows a slide, presentation by presentation, in order: [slide, {"talk",
   *  "title", "n" (its number in the editor, hidden ones counted), "shown" (its number when presented, 0
   *  when hidden there), "section" (the innermost section's title, or ""), "hidden"}].
   *  (A generator in Python; a list here.) */
  deck.slide_uses = async () => {
    const out = [];
    for (const [name, manifest] of await gather(deck.manifests())) {
      const meta = py.is_dict(manifest.meta) ? manifest.meta : {};
      const title = str(either(meta.title, manifest.title, name));
      let shown = 0, n = 0;
      for (const entry of await gather(deck.walk(manifest.outline))) {
        n += 1;
        const hidden = truthy(entry.item.hidden);
        shown += hidden ? 0 : 1;
        out.push([entry.slide, { talk: name, title, n, shown: hidden ? 0 : shown,
          section: entry.chapters.length ? entry.chapters[entry.chapters.length - 1] : "", hidden }]);
      }
    }
    return out;
  };

  /** Where every slide is used: {slide path: [{"talk", "title", "n", "shown"}]} (see slide_uses). */
  deck.references = async () => {
    const found = {};
    for (const [slide, use] of await deck.slide_uses()) {
      if (!Object.hasOwn(found, slide)) found[slide] = [];
      found[slide].push({ talk: use.talk, title: use.title, n: use.n, shown: use.shown });
    }
    return found;
  };

  /** The presentations that show a slide, without `but`. */
  deck.users_of = async (slide, but = null, index = null) => {
    const all = index !== null && index !== undefined ? index : await deck.references();
    return get(all, await deck.key_of(slide), []).filter((use) => use.talk !== but);
  };

  // ---------------------------------------------------------------- dates

  deck.today = () => py.date();

  /** Run git in a folder. Returns [it worked, what it printed]: on failure its error (`either`: or,
   *  with none, what it printed). `env`: the environment it runs in (None: this one).
   *  GIT_OPTIONAL_LOCKS=0: a `git status` (the History panel's, a save's) never takes the index's lock
   *  for itself, so that it cannot make a merge, checkout or commit running beside it fail.
   *  (There is no git in a browser, and no other program: this answers as Python did on a computer without git,
   *  and every caller takes the path it took there. The version history gets a browser-native home later.) */
  deck.git = async (directory, ...arguments_) => [false, "git is not available in the browser"];  // eslint-disable-line no-unused-vars

  /** The top folder of the git repository `where` is in, or null. */
  deck.top_of = async (where) => {
    const [known, out] = await deck.git(where, "rev-parse", "--show-toplevel");
    return known ? strip(out) : null;
  };

  /** The paths `git status --porcelain -z` names (from the repository's top), a rename's or copy's
   *  new name only (the old one, the field after it, is skipped). */
  deck.changed_paths = (status) => {
    const fields = status.split("\0"), found = [];
    while (fields.length) {
      const field = fields.shift();
      if (length(field) > 3) {
        found.push(cut(field, 3));
        if ("RC".includes(field[0]) && fields.length) fields.shift();
      }
    }
    return found;
  };

  deck._CHANGES = { at: 0, generation: -1, key: null, top: null, dates: {} };

  /** When each file under slides/ was last changed, from git: [the repository's top folder,
   *  {path from there: YYYY-MM-DD}]. A file with changes not yet committed, or not yet in git
   *  at all, counts as changed today. Worked out once and kept until HEAD or the set of
   *  uncommitted files changes (looked at once for each state of the files: fs.generation), so that showing a talk
   *  stays fast. Without git: [null, {}], and the files' own times are used instead.
   *  (Which is what it always answers here, deck.git being what it is.) */
  deck.change_dates = async () => {
    const _CHANGES = deck._CHANGES, generation = fs.generation;
    if (_CHANGES.at !== 0 && _CHANGES.generation === generation) return [_CHANGES.top, _CHANGES.dates];
    const where = await deck.slides_dir();
    const top = await fs.isdir(where) ? await deck.top_of(where) : null;
    let key = null;
    if (top) {
      const waiting = (await deck.git(top, "status", "--porcelain", "-z", "--untracked-files=all", "--", where))[1];
      key = [top, strip((await deck.git(top, "rev-parse", "HEAD"))[1]), waiting];
    }
    if (!equal(key, _CHANGES.key) || key === null) {
      const dates = {};
      if (top) {
        // Newest first, following moves: a file's date is the last commit that changed what it
        // holds, under any of its names. A move alone (git's R100) is not a change to the slide,
        // and neither is a Slide-Deck-Migration commit (its trailer: the move of 2026-12-01 that
        // only gave each slide its folder and its id).
        const log = (await deck.git(top, "-c", "core.quotepath=off", "log", "-M", "--format=%x1e%ad%x1f%B%x1f", "--date=short", "--name-status", "--", where))[1];
        const alias = {};
        for (const entry of log.split("\x1e").slice(1)) {
          const first = partition(entry, "\x1f"), second = partition(first[2], "\x1f");  // (entry.split("\x1f", 2), filled up to three)
          const date = first[0], body = second[0], changes = second[2];
          const skip = body.includes("Slide-Deck-Migration:");
          for (const line of lines(changes)) {
            const parts = line.split("\t");
            if (parts.length < 2 || !parts[0]) continue;
            const status = parts[0], path = parts[parts.length - 1];
            const now = Object.hasOwn(alias, path) ? alias[path] : path;
            if (!skip && !Object.hasOwn(dates, now) && status !== "R100" && status[0] !== "D") dates[now] = strip(date);
            if ("RC".includes(status[0]) && parts.length === 3) alias[parts[1]] = now;
          }
        }
        for (const path of deck.changed_paths(key[2])) dates[path] = deck.today();
      }
      Object.assign(_CHANGES, { key, top, dates });
    }
    _CHANGES.generation = generation;
    _CHANGES.at = py.time();
    return [_CHANGES.top, _CHANGES.dates];
  };

  /** The date a presentation's slides were last changed: the latest change to any slide file
   *  it names. The presentation file itself does not count: changing a talk's meta or order is
   *  not a change to its slides. */
  deck.latest_change = async (name, manifest = null) => {
    const [top, dates] = await deck.change_dates();
    const found = [], slides_dir = await deck.slides_dir();
    for (const entry of await gather(deck.walk((truthy(manifest) ? manifest : await deck.load(name)).outline))) {
      const slide = entry.slide;
      if (await deck.is_missing(slide)) continue;
      const path = py.path.join(slides_dir, slide);
      const date = top ? get(dates, py.path.relpath(py.path.normpath(path), top)) : null;
      try { found.push(date || py.date(await fs.getmtime(path))); }
      catch (e) { if (!(e instanceof S.OSError)) throw e; continue; }
    }
    return found.length ? found.reduce((a, b) => py.cmp(a, b) >= 0 ? a : b) : deck.today();
  };

  /** What a presentation says about itself: "meta" in its file (title, short_title, author,
   *  date, event, and anything else it likes to name), with defaults. Nothing of this is ever
   *  written in a slide file: the footer, the title slide and any <span data-meta="…"> in a
   *  slide are filled from here for the talk being shown, so one slide shows each talk's own
   *  values. "title" and "date" may also stand at the top of the file. A date that is given
   *  stands (the day the talk is held, say); when it is absent or "auto", the date is the day
   *  the talk's slides were last changed. */
  deck.meta_of = async (manifest, name) => {
    const given = py.is_dict(manifest.meta) ? manifest.meta : {};
    const meta = {};
    for (const [key, value] of Object.entries(given)) meta[key] = value === null || value === undefined ? "" : str(value);
    meta.title = get(meta, "title") || str(either(manifest.title, name));
    meta.short_title = get(meta, "short_title") || meta.title;
    const date = get(meta, "date") || str(either(manifest.date, ""));
    meta.date = date === "" || date === "auto" ? await deck.latest_change(name, manifest) : date;
    for (const key of ["author", "event"]) if (!Object.hasOwn(meta, key)) meta[key] = "";
    return meta;
  };

  // ---------------------------------------------------------------- what the pages are given

  /** Everything a page needs to show a presentation, in one object: the presentation file's
   *  settings and the text of every slide it names, in order. `only` (1 = first) keeps a single
   *  slide, for thumbnails. Hidden slides are left out, unless `everything` is asked for (the
   *  editor), where they are marked. Each slide: "file" (its path in slides/, its identity),
   *  "text", "assets" (the topic folder its assets/ are in), "chapter" (the id of its top-level
   *  chapter, "" outside any), "sub" (the titles of the chapters below that), "hidden",
   *  "transition", "shared" when other presentations show it too, and "times" when this
   *  presentation shows it more than once.
   *
   *  "references" holds what the slides cite (references.js), and unless `generated` is
   *  false (the editor, which changes only real slides) the References slides that end the talk
   *  follow the real ones, marked "generated".
   *  (Python's keywords are places here: bundle(name, only, everything, generated).) */
  deck.bundle = async (name, only = null, everything = false, generated = true) => {
    if (only === undefined) only = null;
    const refs_ = S.references;
    const manifest = await deck.load(name);
    const meta = await deck.meta_of(manifest, name);
    const listed = await deck.entries(name, manifest, everything);
    const texts = new Map();
    const text_of = async (slide) => { if (!texts.has(slide)) texts.set(slide, await deck.read_slide(slide)); return texts.get(slide); };
    const shown_texts = [], hidden_texts = [];
    for (const e of listed) if (!truthy(e.item.hidden)) shown_texts.push(await text_of(e.slide));
    for (const e of listed) if (truthy(e.item.hidden)) hidden_texts.push(await text_of(e.slide));
    const cites = await refs_.for_talk(name, shown_texts, manifest, hidden_texts);
    const extra = generated ? await refs_.slides(cites) : [];
    // `order` names every slide's chapter, also when only one slide is sent: the chapter bar
    // at the top of a slide shows the whole talk.
    const order = listed.map((e) => e.keys.length ? "c" + e.keys[0] : "").concat(extra.map(() => ""));
    const titles = {};
    for (const e of listed) if (e.keys.length) titles["c" + e.keys[0]] = e.chapters[0];
    const uses = await deck.references();
    const chosen = only === null ? listed : only >= 1 ? listed.slice(only - 1, only) : [];
    const extra_chosen = only === null ? extra : only > listed.length ? extra.slice(only - 1 - listed.length, only - listed.length) : [];
    const every = (await gather(deck.walk(manifest.outline))).map((e) => e.slide);
    const count = (slide) => every.filter((s) => s === slide).length;

    const known = (await deck.index()).of;

    const slide = async (e) => {
      const missing = await deck.is_missing(e.slide);
      const made = { file: e.slide, id: Object.hasOwn(known, e.slide) ? known[e.slide] : missing ? e.slide : "", chapter: e.keys.length ? "c" + e.keys[0] : "", sub: e.chapters.slice(1),
        text: await text_of(e.slide), assets: missing ? "" : await deck.folder_of(e.slide) };
      if (missing) made.missing = e.slide;  // the editor offers to link the place to a slide of the library
      if (truthy(e.item.hidden)) made.hidden = true;
      if (typeof e.item.transition === "string") made.transition = e.item.transition;
      if (count(e.slide) > 1) made.times = count(e.slide);  // this talk shows the slide at several places
      const users = await deck.users_of(e.slide, name, uses);
      return users.length ? { ...made, shared: { users } } : made;
    };

    const reveal = py.is_dict(manifest.reveal) ? { ...manifest.reveal } : {};
    if (typeof manifest.transition === "string" && !Object.hasOwn(reveal, "transition")) reveal.transition = manifest.transition;  // the talk's default; a reference may name its own
    const size = await deck.slide_size(manifest);
    if (size[0] !== "16:9") { reveal.width = size[1]; reveal.height = size[2]; }  // (16:9 adds nothing: the pages' default, so an existing presentation's bundle is as it was)
    const footer = {};
    if (py.is_dict(manifest.footer)) for (const [k, v] of Object.entries(manifest.footer)) footer[k] = str(v);
    const slides = [];
    for (const e of chosen) slides.push(await slide(e));
    return { name, id: await deck.presentation_id(name), title: meta.title, date: meta.date, meta,
      ...(size[0] !== "16:9" ? { size: size[0] } : {}),
      // "footer": {"left": …, "center": …, "right": …} replaces single slots of the theme's footer.
      footer,
      theme: deck._talk_theme(manifest.theme),
      reveal,
      chapters: [...new Set(order.filter(Boolean))].map((c) => ({ id: c, title: titles[c] })),
      order,
      subs: listed.map((e) => e.chapters.slice(1)).concat(extra.map(() => [])),
      header: manifest.header !== false,  // "header": false hides the chapter bar
      outline: everything ? manifest.outline : null,  // the editor changes it; nobody else needs it
      stamp: everything ? await deck.file_stamp(name) : null,  // and sends this back, so that a file changed meanwhile is not written over
      references: cites,
      // The colour picker's own colours for this presentation (editor/text.js).
      colours: everything && Array.isArray(manifest.colours) ? manifest.colours.filter((c) => typeof c === "string") : [],
      slides: slides.concat(extra_chosen) };
  };

  /** The talk's "theme" as the pages draw it: {} when it names none. */
  deck._talk_theme = (theme) => py.is_dict(theme) ? { ...theme } : {};

  /** One slide of the library as a presentation of its own, for the editor opened on a slide
   *  and on no talk: the look of a new talk, no outline to change, and every talk that shows the
   *  slide named as sharing it. The name is empty, which is how the pages tell. */
  deck.lone = async (slide) => {
    slide = await deck.key_of(slide);  // (an address's ?slide=: its id, or <topic>/<id>)
    await deck.slide_path(slide);
    const text = await deck.read_slide(slide);
    let theme = {};
    try { theme = either(get(py.json_loads(await fs.read_text(py.path.join(deck.TEMPLATES, "presentation.json"))), "theme"), {}); }
    catch (e) { if (!(e instanceof S.OSError || e instanceof S.ValueError)) throw e; }
    const users = await deck.users_of(slide);
    const title = deck.slide_title(text, users);
    const made = { file: slide, id: await deck.id_of(slide), chapter: "", sub: [], text, assets: await deck.folder_of(slide) };
    // Drawn as it will be seen (core 3, 2026-12-02): in the theme of the first presentation that
    // shows it; a slide no presentation shows keeps the look of a new presentation.
    let drawn_as = "", size = await deck.slide_size(null);
    for (const use of users) {
      try {
        const first = await deck.load(use.talk);
        theme = either(first.theme, theme); size = await deck.slide_size(first);  // (and at its size)
        drawn_as = use.talk;
        break;
      } catch (e) { if (!(e instanceof S.DeckError || e instanceof S.OSError)) throw e; continue; }
    }
    const sized = size[0] !== "16:9" ? { size: size[0], reveal: { width: size[1], height: size[2] } } : { reveal: {} };
    return { name: "", lone: slide, drawn_as, title, date: deck.today(), footer: {}, theme, ...sized, chapters: [], order: [""],
      meta: { title, short_title: title, author: "", event: "", date: deck.today() },
      subs: [[]], header: false, outline: [{ slide }], slides: [users.length ? { ...made, shared: { users } } : made] };
  };

  /** Makes a bundle fit to hand to the talk's audience (the handout page and the exported
   *  files for reading): slides marked <section data-export="presenter-only"> are left out, the
   *  speaker notes are taken out of every slide, and each slide has its id, which the reader's
   *  own notes are kept under: it is the same in every talk and in every export, whatever the
   *  order, and whatever folder the slide is moved to. "aliases" names what notes were kept
   *  under before (the slide's path, as files exported before 2026-12-01 had it, and its bare
   *  name, which files exported before the library used), so notes taken in an older file still
   *  find their slide. Returns how many slides were left out.
   *
   *  With `keep_notes` (the presenter's own copy, ./slide export --with-notes) the speaker notes and
   *  the slides marked presenter-only stay: that copy is the presenter's, not the audience's.
   *  `keep_presenter` says apart whether those slides stay (null: as the notes; a PowerPoint or Beamer
   *  export keeps them unless --no-presenter, app/convert/deck_in.py).
   *  (async only because slug_of, of deck-core.js, may be.) */
  deck.for_readers = async (data, keep_notes = false, keep_presenter = null) => {
    keep_presenter = keep_presenter === null || keep_presenter === undefined ? keep_notes : keep_presenter;
    const keep = data.slides.map((s, i) => i).filter((i) => keep_presenter || !deck.PRESENTER_ONLY.test(data.slides[i].text));
    const left = data.slides.length - keep.length;
    data.order = keep.map((i) => data.order[i]);
    data.subs = keep.map((i) => data.subs[i]);
    data.slides = keep.map((i) => data.slides[i]);
    data.chapters = data.chapters.filter((c) => data.order.includes(c.id));
    for (const s of data.slides) s.id = s.id || s.file;
    const names = [];
    for (const s of data.slides) names.push(await deck.slug_of(s.file));
    const aliases = {}, notes = new RegExp(deck.SPEAKER_NOTES.source, "gisu");
    data.slides.forEach((s, i) => {
      if (!keep_notes) s.text = s.text.replace(notes, "").replace(/\sdata-notes\s*=\s*("[^"]*"|'[^']*')/g, "");
      if (deck.SLIDE.test(s.file) && !Object.hasOwn(aliases, s.file)) aliases[s.file] = s.id;
      if (names.filter((n) => n === names[i]).length === 1 && !Object.hasOwn(aliases, names[i])) aliases[names[i]] = s.id;
    });
    for (const s of data.slides) delete s.shared;  // which other talks use a slide is the presenter's business
    data.aliases = aliases;
    return left;
  };

  /** A file's size and time: changes when the file does, without reading it.
   *  (The time in nanoseconds as Python's, from what the store keeps, which is milliseconds at best. A folder has no
   *  time in the browser's stores: it gives 0, and library() looks at its names too.) */
  deck.stamp = async (path) => {
    let status;
    try { status = await fs.stat(path); }
    catch (e) { if (!(e instanceof S.OSError)) throw e; return [path, null]; }
    return [py.path.relpath(path, deck.ROOT), status.size, Math.round(status.mtime * 1e9)];
  };

  /** Changes when anything that draws every slide changes: the theme files and reveal.js. */
  deck.look_stamp = async () => {
    const stamps = [await deck.stamp(py.path.join(await deck.vendor_dir(), "reveal.js", "dist", "reveal.js"))];
    for (const [base, , files] of await fs.walk(py.path.join(deck.APP, "theme"))) {
      for (const file of files) stamps.push(await deck.stamp(py.path.join(base, file)));
    }
    return stamps.concat(await S.looks.stamp());  // the library's own themes and layouts draw slides too
  };

  /** The name of a slide's picture in thumbnails/. It is a hash of everything the picture
   *  shows: the slide's path and text, its place in the talk (the frame prints the number), the
   *  talk's title, date and theme, the assets the slide uses, and the theme files. Any change
   *  gives a new name, so a stale picture is never shown. */
  deck.thumb_key = async (data, n, slide, look) => {
    const assets = [];
    if (truthy(slide.assets)) {
      const slides_dir = await deck.slides_dir();
      for (const relative of await deck.files_of(slide.text)) assets.push(await deck.stamp(py.path.join(slides_dir, slide.assets, relative)));
    }
    const shown = [deck.THUMB_VERSION, deck.THUMB_SIZE, data.name, n, slide.file, slide.text, get(slide, "transition"),
      data.title, data.date, data.theme, data.reveal, assets, look,
      data.order, data.subs, data.header,  // the chapter bar: every chapter and its number of slides
      data.meta, data.footer];  // the footer, and what a slide shows of the talk's meta
    if (truthy(data.references) && (truthy(slide.generated) || slide.text.includes("data-ref"))) shown.push(data.references);  // what its citations and footnotes say (references.js)
    return (await py.sha256(py.json_dumps(shown, { sort_keys: true }))).slice(0, 20);
  };

  /** "pic" of a slide in describe(): its own picture's version stamp where that picture can stand
   *  for this talk's (every talk showing the slide has this talk's theme, so it is drawn in it), else null and the page asks for the talk's own picture (thumbnails/). The library
   *  page then loads a file that is always there instead of one drawn when asked for. */
  deck._own_pic = async (name, s, themes) => {
    if (truthy(s.missing) || truthy(s.generated)) return null;
    const theme = async (talk) => { if (!Object.hasOwn(themes, talk)) themes[talk] = await deck.picture_theme(talk); return themes[talk]; };
    const users = new Set((get(get(s, "shared"), "users") || []).map((u) => u.talk));
    for (const talk of users) if ((await theme(talk)) !== (await theme(name))) return null;
    return deck.own_picture(await deck.key_of(s.file));
  };

  /** What the library page and ./slide show about one presentation: the slides it shows, or
   *  with `everything` also the hidden ones. "at" is a slide's place among all of them (1 =
   *  first), which is where the editor has it. */
  deck.describe = async (name, look = null, everything = false) => {
    const data = await deck.bundle(name, null, everything);
    look = look === null || look === undefined ? await deck.look_stamp() : look;
    const listed = await deck.entries(name);
    const places = [];
    listed.forEach((e, i) => { if (everything || !truthy(e.item.hidden)) places.push(i + 1); });
    for (let k = 1, more = data.slides.length - places.length; k <= more; k++) places.push(listed.length + k);  // the References slides that end it (generated)
    const titles = {};
    for (const c of data.chapters) titles[c.id] = c.title;
    const themes = {}, slides = [];
    for (let i = 1; i <= data.slides.length; i++) {
      const s = data.slides[i - 1];
      slides.push({ n: i, at: places[i - 1], hidden: truthy(s.hidden), times: get(s, "times", 1), file: s.file, id: get(s, "id", ""),
        missing: truthy(s.missing), title: deck.slide_title(s.text, [data]), ...(truthy(s.generated) ? { generated: s.generated } : {}),
        folder: s.chapter, chapter: s.chapter ? [titles[s.chapter], ...s.sub].join(" › ") : "",
        text: cut(deck.plain(s.text), 0, 300), shared: get(s, "shared"), manuscript: !!deck.manuscript_of(s.text),
        thumb: await deck.thumb_key(data, i, s, look), pic: await deck._own_pic(name, s, themes) });
    }
    return { name, title: data.title, date: data.date, slides, chapters: data.chapters.map((c) => c.title) };
  };

  /** Newest first, so the talk being worked on is at the top; undated ones last. */
  deck.describe_all = async (everything = false) => {
    const out = [];
    const look = await deck.look_stamp();
    for (const name of await deck.names()) {
      try { out.push(await deck.describe(name, look, everything)); }
      catch (e) {
        if (!(e instanceof S.DeckError || e instanceof S.OSError || e instanceof S.UnicodeError)) throw e;
        out.push({ name, title: name, date: "", slides: [], error: e.message });
      }
    }
    return py.sorted(py.sorted(out, (d) => d.name), (d) => d.date, true);
  };

  // ---------------------------------------------------------------- the library index: every talk and slide, searchable

  deck._LIBRARY = { at: 0, generation: -1, stamp: null, talks: [], slides: [] };

  /** Every presentation and every slide of the library, read once and kept in memory for the
   *  library page and the search: [talks, slides]. It is read again when a slide file or a
   *  presentation file has changed, which is looked for once for each state of the files (fs.generation) by the
   *  files' sizes and times. A talk: name, title, date, changed (the day its slides last changed),
   *  slides, chapters, archived, meta. A slide: slide (its path), topic, title, text and notes
   *  as plain words, manuscript (whether it has a handout text), uses (see references). */
  deck.library = async () => {
    const _LIBRARY = deck._LIBRARY, generation = fs.generation;
    if (_LIBRARY.at !== 0 && _LIBRARY.generation === generation) return [_LIBRARY.talks, _LIBRARY.slides];
    deck._INDEX.at = 0;  // (looked at afresh whenever the library is)
    const scanned = await deck.index();  // the same scan: every slide file read once, ids repaired first
    const found = py.sorted(Object.keys(scanned.texts));
    // (A presentation's exports/ counts too: the list shows its latest export.)
    const names = await deck.names();
    const marks = [];
    for (const name of names) marks.push(await deck.stamp(await deck.presentation_path(name)));
    for (const name of names) {
      const exports = await deck.presentation_exports(name);
      marks.push(await deck.stamp(exports));
      // (A folder's time is not kept by the browser's stores, so what is in it is looked at as well.)
      try { for (const file of await fs.listdir(exports)) marks.push(await deck.stamp(py.path.join(exports, file))); }
      catch (e) { if (!(e instanceof S.OSError)) throw e; }
    }
    marks.push(...scanned.stamp);
    if (!equal(marks, _LIBRARY.stamp)) {
      const talks = [], slides = [];
      for (const name of names) {
        let manifest, meta, listed;
        try {
          manifest = await deck.load(name);
          meta = await deck.meta_of(manifest, name);
          listed = await gather(deck.walk(manifest.outline));
        } catch (e) {
          if (!(e instanceof S.DeckError)) throw e;
          talks.push({ name, title: name, date: "", changed: "", slides: 0, chapters: [], archived: false, meta: {}, error: e.message });
          continue;
        }
        talks.push({ name, id: await deck.presentation_id(name), exports: await deck.latest_export(name), title: meta.title, date: meta.date, changed: await deck.latest_change(name, manifest), slides: listed.length,
          chapters: [...new Set(listed.filter((e) => e.chapters.length).map((e) => e.chapters[0]))],
          archived: manifest.archived === true, meta });
      }
      const uses = await deck.references();
      for (const slide of found) {
        const text = scanned.texts[slide], used = get(uses, slide);
        const aside = Array.from(text.matchAll(/<aside\b(?![^>]*\bevents\b)[^>]*>(.*?)<\/aside>/gis), (m) => deck.plain(m[1])).join(" ");  // (not the events list)
        slides.push({ slide, id: get(scanned.of, slide, ""), folder: await deck.folder_of(slide), topic: await deck.topic_of(slide),
          title: deck.slide_title(text, used), name: deck.name_in(text), placeholder: deck.stand_in(text, used), copyOf: await deck.copy_of(text), text: deck.plain(text), notes: aside,
          manuscript: !!deck.manuscript_of(text), uses: get(uses, slide, []) });
      }
      Object.assign(_LIBRARY, { stamp: marks, talks, slides });
    }
    _LIBRARY.generation = generation;
    _LIBRARY.at = py.time();
    return [_LIBRARY.talks, _LIBRARY.slides];
  };

  /** Slides of the library matching every word of `query`, best first. A word may be in the
   *  slide's text, its speaker notes or handout text, its path, or the title, chapters and meta
   *  of a talk that uses it. Each match names the talks that use the slide. Returns [matches,
   *  how many there were in all]. */
  deck.search = async (query, limit = 60) => {
    const [talks, slides] = await deck.library();
    const about = new Map(talks.map((t) => [t.name, t]));
    const words = split(query.toLowerCase());
    if (!words.length) return [[], 0];
    const found = [];
    for (const slide of slides) {
      const used = slide.uses.filter((use) => about.has(use.talk)).map((use) => about.get(use.talk));
      const around = used.map((t) => [t.title, t.name, t.chapters.join(" "), Object.values(t.meta).map(str).join(" ")].join(" ")).join(" ");
      const lowered = [[6, slide.title.toLowerCase()], [2, slide.text.toLowerCase()], [1, slide.notes.toLowerCase()], [2, slide.slide.toLowerCase()], [4, slide.id], [1, around.toLowerCase()]];
      let score = 0;
      for (const word of words) {
        const best = Math.max(0, ...lowered.filter(([, text]) => text.includes(word)).map(([weight]) => weight));
        if (!best) { score = 0; break; }
        score += best;
      }
      if (!score) continue;
      if (slide.title.toLowerCase().includes(strip(query.toLowerCase()))) score += 4;
      const low = slide.text.toLowerCase(), i = low.indexOf(words[0]);
      const at = i < 0 ? -1 : length(low.slice(0, i));  // (in characters, as Python counts them)
      const first = slide.uses.length ? slide.uses[0] : null;
      found.push({ score, slide: slide.slide, file: slide.slide, id: slide.id, topic: slide.topic, title: slide.title, uses: slide.uses,
        // Shown as part of the first talk that uses it, where there is one.
        talk: first ? first.talk : "", talkTitle: first ? first.title : "", n: first ? first.n : 0,
        shown: first ? first.shown : 0,
        archived: used.length > 0 && used.every((t) => truthy(t.archived)),
        snippet: at >= 0 ? cut(slide.text, Math.max(0, at - 40), at + 110) : cut(slide.text, 0, 150) });
    }
    const ranked = py.sorted(found, (e) => [-e.score, e.archived, e.slide]);
    return [ranked.slice(0, limit), ranked.length];
  };

  // ---------------------------------------------------------------- YouTube

  /** The video id from a YouTube address (watch?v=, youtu.be/, /embed/) or a bare id. */
  deck.youtube_id = (source) => {
    source = strip(source || "");
    const m = /(?:[?&]v=|youtu\.be\/|\/embed\/|\/shorts\/|\/live\/)([A-Za-z0-9_-]{11})/.exec(source);
    if (m) return m[1];
    return /^[A-Za-z0-9_-]{11}$/.test(source) ? source : null;
  };

  /** '4526', '75:26' or '1:15:26' -> seconds; null when it is neither.
   *  (Digits are 0 to 9 here; Python's \d and int() took any script's.) */
  deck.seconds = (value) => {
    value = strip(truthy(value) ? str(value) : "").replace(/s+$/, "");
    if (!/^\d+(:\d{1,2}){0,2}\n?$/.test(value)) return null;
    let total = 0;
    for (const part of value.split(":")) total = total * 60 + parseInt(part, 10);
    return total;
  };

  // ---------------------------------------------------------------- history: git

  deck.NO_GIT = "the slides are not in a git repository (or git is not installed), so no history is kept";

  /** Whether a file of a slide is kept out of git: its name matches the media patterns, or it is larger than max_mb. */
  deck.is_heavy = async (path, conf = null) => {
    conf = truthy(conf) ? conf : (await deck.settings()).media;
    const name = py.path.basename(path).toLowerCase();
    if ((either(conf.patterns, [])).some((pattern) => fnmatch(name, str(pattern).toLowerCase()))) return true;
    const limit = Number(either(conf.max_mb, 0)) * 1048576;
    if (Number.isNaN(limit)) throw new S.ValueError(`could not convert to float: ${py.json_dumps(conf.max_mb)}`);
    try { return !!limit && (await fs.getsize(path)) > limit; }
    catch (e) { if (!(e instanceof S.OSError)) throw e; return false; }
  };

  /** media.json as {sha256: {"size", "paths": [paths from the library's top]}}: one entry per
   *  content, however many slides hold that file. */
  deck.media_listing = async () => {
    const out = {};
    for (const [key, value] of Object.entries(await S.places.read_json(py.path.join(deck.HOME, deck.MEDIA), {}, true))) {
      if (py.is_dict(value) && Array.isArray(value.paths)) out[key] = { size: get(value, "size", 0), paths: py.sorted(value.paths.map(str)) };
    }
    return out;
  };

  /** sha256 of the heavy files by path, size and time, kept in .cache/ so that a video is hashed once, not at every save. */
  deck._hash_cache = async () => S.places.read_json(py.path.join(await deck.cache_dir(), "media-hashes.json"), {}, true);

  /** Looks through the slides' folders for heavy files (see SETTINGS["media"]) and keeps
   *  media.json and the heavy block of .gitignore in step with what is there: a heavy file is not
   *  in git, and media.json (which is) lists it by its content's sha256, with its size and every
   *  path that holds it, so that a video that has gone missing or changed is noticed, and a copy
   *  of it in another slide is known to be the same file (a copy shares the original's blocks where
   *  the disk can clone, else is a hard link, see place_file, so it is on the disk once). Without `refresh` (what ./slide check does) a
   *  file that is listed already keeps what was listed, so that a change to it is reported and
   *  not taken in. Returns the files it wrote. Only for a library of its own, of a format this tool knows. */
  deck.media_sync = async (refresh = true) => {
    if (!(await deck.is_library()) || truthy(await deck.format_unknown())) return [];
    const conf = (await deck.settings()).media;
    const patterns = (either(conf.patterns, [])).map((pattern) => str(pattern).toLowerCase());
    const listed = await deck.media_listing();
    const was_at = {};
    for (const [sha, entry] of Object.entries(listed)) for (const path of entry.paths) was_at[path] = sha;
    const cache = await deck._hash_cache(), cache_now = {};
    const found = {}, large = [];
    for (const [folder, , files] of await fs.walk(await deck.slides_dir(), (name) => name.startsWith("."))) {
      for (const name of files) {
        const path = py.path.join(folder, name);
        if (name === deck.SLIDE_FILE || name.startsWith(".") || !(await deck.is_heavy(path, conf))) continue;
        const relative = py.path.relpath(path, deck.HOME);
        const size = await fs.getsize(path), mtime = Math.trunc(await fs.getmtime(path));
        const known = py.is_dict(cache[relative]) && Object.hasOwn(cache, relative) ? cache[relative] : {};
        let sha;
        if (!refresh && Object.hasOwn(was_at, relative)) sha = was_at[relative];
        else if (known.size === size && known.mtime === mtime && truthy(known.sha256)) sha = known.sha256;
        else sha = await deck.sha256_of(path);
        cache_now[relative] = { size, mtime, sha256: sha };
        if (!Object.hasOwn(found, sha)) found[sha] = { size, paths: [] };
        found[sha].paths.push(relative);
        if (!patterns.some((pattern) => fnmatch(name.toLowerCase(), pattern))) large.push(relative);
      }
    }
    // A file that is listed but not here stays listed: that it is missing is what ./slide check reports.
    const here = new Set(Object.values(found).flatMap((entry) => entry.paths));
    for (const [sha, entry] of Object.entries(listed)) {
      for (const relative of entry.paths) {
        if (!here.has(relative) && !(await fs.exists(py.path.join(deck.HOME, relative)))) {
          if (!Object.hasOwn(found, sha)) found[sha] = { size: entry.size, paths: [] };
          found[sha].paths.push(relative);
          if (!patterns.some((pattern) => fnmatch(py.path.basename(relative).toLowerCase(), pattern))) large.push(relative);
        }
      }
    }
    for (const entry of Object.values(found)) entry.paths = py.sorted(new Set(entry.paths));
    const written = [];
    if (!equal(cache_now, cache)) await S.places.write_atomic(py.path.join(await deck.cache_dir(), "media-hashes.json"), py.json_dumps(cache_now));
    const raw = await S.places.read_json(py.path.join(deck.HOME, deck.MEDIA));
    if (!equal(found, raw) && (Object.keys(found).length || (raw !== null && raw !== undefined))) {
      const ordered = {};
      for (const sha of py.sorted(Object.keys(found))) ordered[sha] = found[sha];
      await S.places.write_atomic(py.path.join(deck.HOME, deck.MEDIA), py.json_dumps(ordered, { indent: 2, ensure_ascii: false }) + "\n");
      written.push(py.path.join(deck.HOME, deck.MEDIA));
    }
    const ignore = py.path.join(deck.HOME, ".gitignore");
    let text;
    try { text = await fs.read_text(ignore); }
    catch (e) { if (!(e instanceof S.OSError)) throw e; text = ""; }
    const [head, , rest] = partition(text, deck.IGNORE_START);
    const tail = rest ? partition(rest, deck.IGNORE_END)[2].replace(/^\n+/, "") : "";
    const block = [deck.IGNORE_START, ...patterns, ...py.sorted(new Set(large)).map((relative) => "/" + relative), deck.IGNORE_END].join("\n") + "\n";
    let wanted = head.replace(/\n+$/, "") + (strip(head) ? "\n" : "") + block + tail;
    if (!wanted.includes(deck.THUMBS_IGNORED)) wanted = deck.THUMBS_IGNORE + wanted;  // (the slides' own pictures left git on 2026-12-01)
    if (!wanted.includes(deck.EXPORTS_IGNORED)) wanted = deck.EXPORTS_IGNORE + wanted;  // (each presentation's exported copy, in its folder since 2026-12-01)
    if (wanted !== text) {
      await fs.write(ignore, wanted);
      written.push(ignore);
    }
    return written;
  };

  deck.EXPORTS_IGNORED = "presentations/*/exports/";
  deck.EXPORTS_IGNORE = "# Each presentation's exported copy: made again by Export, never in git.\n" + deck.EXPORTS_IGNORED + "\n";
  deck.THUMBS_IGNORED = "slides/**/thumbnail.png";
  deck.THUMBS_IGNORE = "# Each slide's own picture: drawn again when missing, never in git.\n" + deck.THUMBS_IGNORED + "\n";

  deck.sha256_of = async (path) => py.sha256(await fs.read(path));

  /** What is wrong with the heavy files media.json lists: missing, or not the file that was
   *  listed. They are not in git, so nothing else would notice; they need a backup of their own. */
  deck.media_problems = async (thorough = true) => {
    if (!(await deck.is_library())) return [];
    const problems = [], listing = await deck.media_listing();
    for (const sha of py.sorted(Object.keys(listing))) {
      const entry = listing[sha], present = [];
      for (const p of entry.paths) if (await fs.isfile(py.path.join(deck.HOME, p))) present.push(p);
      for (const relative of entry.paths) {
        const path = py.path.join(deck.HOME, relative);
        if (!(await fs.isfile(path))) {
          let twin = null;
          for (const p of present) if ((await fs.getsize(py.path.join(deck.HOME, p))) === entry.size) { twin = p; break; }
          problems.push(`${relative} is missing (${one_decimal(entry.size / 1048576)} MB; it is not kept in git: `
            + (twin ? `${twin} is the same file, copy it from there)` : "bring it back from your backup)"));
        } else if ((await fs.getsize(path)) !== entry.size || (thorough && (await deck.sha256_of(path)) !== sha)) {
          problems.push(`${relative} is not the file that media.json lists (another size or content); if the change is meant, any save in the editor or ./slide library lists it anew`);
        }
      }
    }
    return problems;
  };

  /** A copy-on-write clone of `source` at `target` where the disk can make one (btrfs, XFS, bcachefs on Linux): a file
   *  of its own that shares the original's blocks until one of them is changed, its times and mode kept. Returns false,
   *  and leaves no target behind, where it cannot (another disk or system; macOS's clonefile and Windows' block cloning
   *  are not in the standard library). The caller has made sure the two are not the same file.
   *  (The browser's stores cannot: always false, as on any system but Linux.) */
  deck.clone_file = async (source, target) => false;  // eslint-disable-line no-unused-vars

  /** shutil.SameFileError (an OSError), and os.path.samefile: there are no links here, so one path is one file. */
  const same_file = async (source, target) => {
    if (await fs.exists(target) && py.path.normpath(source) === py.path.normpath(target)) throw new S.OSError(`${source} and ${target} are the same file`);
  };

  /** The one way the tool copies a file (a slide's, a talk's, a theme's): a clone where the disk can make one
   *  (clone_file), so identical files share their blocks until one of them is changed, and a plain copy anywhere else;
   *  the file's times and mode kept either way (as shutil.copy2). Never a hard link: an edit to one would change both
   *  (place_file alone links, and only heavy media). Returns true when it was a clone.
   *  (Here always a plain copy, and its time is the copy's: a store sets a file's time itself.) */
  deck.copy_file = async (source, target) => {
    if (await fs.isdir(target)) target = py.path.join(target, py.path.basename(source));
    await same_file(source, target);  // (before the target is opened for writing)
    if (await deck.clone_file(source, target)) return true;
    await fs.copyfile(source, target);
    return false;
  };

  /** shutil.copytree with copy_file for each file. `how`: {dirs_exist_ok, ignore}; `ignore` is what
   *  shutil.ignore_patterns was given (a list of patterns for names left out), or a function (folder, names) giving
   *  the names to leave out. Returns the target. */
  deck.copy_tree = async (source, target, how = null) => {
    const { ignore = null, dirs_exist_ok = false } = how || {};
    if (!(await fs.isdir(source))) throw S.not_found(source);
    if (!dirs_exist_ok && await fs.exists(target)) throw new S.OSError(`File exists: '${target}'`);
    const copy = async (from, to) => {
      const entries = await fs.scandir(from), names = entries.map((e) => e.name);
      const left = new Set(!ignore ? [] : typeof ignore === "function" ? await ignore(from, names) : names.filter((name) => [].concat(ignore).some((pattern) => fnmatch(name, pattern))));
      await fs.makedirs(to);
      for (const entry of entries) {
        if (left.has(entry.name)) continue;
        if (entry.is_dir) await copy(entry.path, py.path.join(to, entry.name));
        else await deck.copy_file(entry.path, py.path.join(to, entry.name));
      }
    };
    await copy(py.path.normpath(source), target);
    return target;
  };

  /** Copies a file of a slide into another slide's folder. A clone where the disk can make one (clone_file: a file of
   *  its own sharing the original's blocks until one is changed). Where it cannot, a heavy file (not in git: a video, a
   *  file over max_mb) is a hard link, so a video shown by two slides takes its room once (DECISIONS 2026-12-01,
   *  "A folder per slide", (7); kept); any other file, a picture among them, is a plain copy, never a link, and git stores identical files once
   *  anyway. Returns the target.
   *  (There are no links here: a heavy file is a plain copy too, as where Python's os.link failed.) */
  deck.place_file = async (source, target) => {
    await fs.makedirs(py.path.dirname(target));
    await same_file(source, target);
    if (await deck.clone_file(source, target)) return target;
    await fs.copyfile(source, target);
    return target;
  };

  // Not carried over: FICLONE (Linux's ioctl number: nothing here can clone a file); git()'s keywords timeout, env
  // and either (no program is run); the half-second and one-second clocks of index(), library() and change_dates()
  // (fs.generation instead, README); copy_file's keeping of a file's times and mode (a store sets the time, and
  // there are no modes); place_file's hard link for a heavy file (no links).
})(typeof self !== "undefined" ? self : globalThis);
