// references.py carried over (S.references). References: the library's references.bib, what a presentation cites,
// and adding entries.
//
// The format (format/SPEC.md, References): references.bib at the library's top, plain BibTeX, and
// optionally presentations/<name>/references.bib, whose entries win over the library's of the same
// key. A slide cites with <cite data-ref="key" data-page="…">, credits a picture with data-ref on
// an <img> or <figure>. The pages draw the citations, the footnotes and the References slide
// (theme/references.js); this file gives them what a presentation cites, as plain text
// (bibtex.js reads the .bib), with the presentation's settings, and makes the References
// slides that end it (as many as the entries need), which the bundle carries like any other slide,
// marked "generated", so the presenter's windows, pictures and exports count them as slides.
//
// Adding an entry (the editor's Insert → Reference…): BibTeX pasted, or fetched for a DOI from
// doi.org (content negotiation) or made from a web page's metadata, written to the end of the
// library's references.bib, never twice: an entry whose key or DOI is there already is that one.
//
// What changed in the carrying over: the entries of a file by key (read()[0], entries()) and cited_in() are Maps,
// since a key may look like a number ("2020") and an object would put those first; the answers for the pages
// (for_talk's "entries", listing) are plain objects and lists as before. Python's keywords are places:
// settings(name, manifest), for_talk(name, texts, manifest, more), listing(name, uses), add(text, where) …
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const references = S.references = S.references || {};

  const FILE = references.FILE = "references.bib";
  const DEFAULTS = references.DEFAULTS = { style: "author-year", show: "both", order: "appearance", title: "References" };
  const CHOICES = references.CHOICES = { style: ["author-year", "numeric"], show: ["both", "footnotes", "slide", "none"], order: ["appearance", "alphabetical"] };
  const PER_SLIDE = references.PER_SLIDE = 6;  // entries on one References slide; more go on to the next
  const _CACHE = references._CACHE = new Map();  // path → {generation, found}: read again when any file changed (fs.generation)

  // ---- what Python did by itself, for this file only ----
  const WS = "\\t\\n\\x0b\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
  const W = "\\p{L}\\p{N}_";  // \w, in any language
  const EDGES = new RegExp(`^[${WS}]+|[${WS}]+$`, "g"), SPACES = new RegExp(`[${WS}]+`);
  const strip = (text) => String(text).replace(EDGES, "");
  const split = (text) => String(text).split(SPACES).filter(Boolean);  // text.split()
  const partition = (text, sep) => { const i = text.indexOf(sep); return i < 0 ? [text, "", ""] : [text.slice(0, i), sep, text.slice(i + sep.length)]; };
  /** str.rstrip(characters) */
  const rstrip_of = (text, characters) => { let b = text.length; while (b > 0 && characters.includes(text[b - 1])) b--; return text.slice(0, b); };
  const rstrip = (text) => text.replace(new RegExp(`[${WS}]+$`), "");
  /** bool(value): an empty list, dict or string is false. */
  const truthy = (v) => Array.isArray(v) ? v.length > 0 : py.is_dict(v) ? Object.keys(v).length > 0 : !!v;
  /** a == b for what an entry holds: text, lists and dicts (a dict's order does not count). */
  const equal = (a, b) => {
    if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => equal(v, b[i]));
    if (py.is_dict(a) || py.is_dict(b)) return py.is_dict(a) && py.is_dict(b) && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => Object.hasOwn(b, k) && equal(a[k], b[k]));
    return a === b;
  };
  /** list(dict.fromkeys(items)) */
  const unique = (items) => [...new Set(items)];
  const get = (entry, key, fallback) => Object.hasOwn(entry, key) ? entry[key] : fallback;
  /** urllib.parse.urlsplit(url).hostname: the site's name, lower case, without a user or a port; null for none. */
  const hostname = (url) => {
    let rest = url.replace(/^[A-Za-z][A-Za-z0-9+.-]*:/, "");
    if (!rest.startsWith("//")) return null;
    rest = rest.slice(2).split(/[/?#]/)[0];
    rest = rest.slice(rest.lastIndexOf("@") + 1);
    const name = rest.startsWith("[") ? rest.slice(1).split("]")[0] : rest.split(":")[0];
    return name ? name.toLowerCase() : null;
  };

  references.library_file = () => py.path.join(S.deck.HOME, FILE);

  /** A presentation's own references.bib, in its folder. */
  references.own_file = async (name) => {
    try {
      return py.path.join(await S.deck.presentation_dir(name), FILE);
    } catch (e) {
      if (!(e instanceof S.DeckError)) throw e;
      return null;
    }
  };

  /** [entries by key (a Map), problems] of one .bib file, read again only when a file changed. */
  references.read = async (path) => {
    if (!path || !(await fs.isfile(path))) return [new Map(), []];
    const kept = _CACHE.get(path);
    if (kept && kept.generation === fs.generation) return kept.found;
    let found, problems;
    try {
      [found, problems] = await S.bibtex.read(path);
    } catch (e) {
      if (!S.is_error(e, [S.OSError, S.UnicodeError])) throw e;
      found = []; problems = [[1, e.message]];
    }
    const made = [new Map(found.map((e) => [e.key, e])), problems];
    _CACHE.set(path, { generation: fs.generation, found: made });
    return made;
  };

  /** Every entry a presentation can cite, by key (a Map): the library's, then its own over them. */
  references.entries = async (name = null) => {
    const found = new Map((await references.read(references.library_file()))[0]);
    if (name) for (const [key, entry] of (await references.read(await references.own_file(name)))[0]) found.set(key, entry);
    return found;
  };

  /** How a presentation shows its references: the defaults, the library's "references", its own. */
  references.settings = async (name = null, manifest = null) => {
    const out = { ...DEFAULTS };
    const own = manifest !== null && manifest !== undefined ? manifest : name ? await S.deck.load(name) : {};
    for (const given of [(await S.deck.settings()).references, own.references]) {
      if (py.is_dict(given)) {
        for (const [key, value] of Object.entries(given)) {
          if ((Object.hasOwn(CHOICES, key) && CHOICES[key].includes(value)) || (key === "title" && typeof value === "string" && strip(value))) out[key] = value;
        }
      }
    }
    return out;
  };

  /** An entry as a page gets it: its fields as plain text, without its BibTeX source and line. */
  references.shown = (entry) => Object.fromEntries(Object.entries(entry).filter(([k]) => k !== "source" && k !== "line"));

  references.sort_key = (entry) => {
    const names = truthy(entry.author) ? entry.author : truthy(entry.editor) ? entry.editor : [];
    const family = names.find((n) => !truthy(n.others));
    const first = (family ? get(family, "family", "") : "") || get(entry, "title", "") || entry.key;
    return [first.toLowerCase(), get(entry, "year", ""), get(entry, "title", "").toLowerCase(), entry.key];
  };

  /** What a presentation's pages need to draw its citations: {"settings", "cited" (the keys in
   *  the order the shown slides first cite them), "order" (the References' order, and the numbers
   *  of the numeric style), "entries" (those cited, plain), "missing" (cited keys no .bib has)}.
   *  `more` are the hidden slides' texts: their entries come along (the presenter may show one for
   *  a run) but they add nothing to the References. null when nothing is cited at all. */
  references.for_talk = async (name, texts, manifest = null, more = []) => {
    const keys_of = (group) => {
      const out = [];
      for (const text of group) for (const key of S.bibtex.cited(text)) if (!out.includes(key)) out.push(key);
      return out;
    };
    const cited = keys_of(texts), hidden = keys_of(more || []);
    if (!cited.length && !hidden.length) return null;
    const known = await references.entries(name);
    const chosen = await references.settings(name, manifest);
    const found = cited.filter((k) => known.has(k));
    const order = chosen.order === "alphabetical" ? py.sorted(found, (k) => references.sort_key(known.get(k))) : found;
    const all = unique([...cited, ...hidden]);
    return { settings: chosen, cited, order,
      entries: Object.fromEntries(all.filter((k) => known.has(k)).map((k) => [k, references.shown(known.get(k))])),
      missing: all.filter((k) => !known.has(k)) };
  };

  /** The References slides that end a presentation: [] unless it shows them ("slide" or "both")
   *  and cites something the .bib holds. Each one names the keys it lists (data-refs), in order; the
   *  page writes the entries out (theme/references.js), so each is drawn in the talk's own style. */
  references.slides = (refs) => {
    if (!refs || !["slide", "both"].includes(refs.settings.show) || !refs.order.length) return [];
    const keys = refs.order, parts = [];
    for (let k = 0; k < keys.length; k += PER_SLIDE) parts.push(keys.slice(k, k + PER_SLIDE));
    const title = refs.settings.title;
    return parts.map((part, at) => {
      const n = at + 1, id = n === 1 ? "references" : `references-${n}`;
      const heading = title + (parts.length > 1 ? ` (${n}/${parts.length})` : "");
      const text = `<section id="${id}" class="references-slide" data-generated="references">\n` +
        `  <h2>${py.html_escape(heading)}</h2>\n` +
        `  <ol class="references-list" data-refs="${py.html_escape(part.join(" "))}" start="${1 + (n - 1) * PER_SLIDE}"></ol>\n` +
        "</section>\n";
      return { file: "@" + id, id, generated: "references", chapter: "", sub: [], text, assets: "" };
    });
  };

  // ---------------------------------------------------------------- adding entries

  /** Where each reference is cited: key → [{"slide", "id", "name"}] (a Map), over every slide of the library (its
   *  text and a picture's credit), in the slides' order. */
  references.cited_in = async () => {
    // (looked at afresh: a citation saved a moment ago counts, as deck.library() does for the library page)
    S.deck._INDEX.at = 0; S.deck._INDEX.generation = -1;
    const scanned = await S.deck.index(), uses = await S.deck.references();
    const found = new Map();
    for (const slide of py.sorted(Object.keys(scanned.texts))) {
      const text = scanned.texts[slide];
      for (const key of unique(S.bibtex.cited(text))) {
        if (!found.has(key)) found.set(key, []);
        found.get(key).push({ slide, id: get(scanned.of, slide, ""), name: S.deck.slide_title(text, uses[slide]) });
      }
    }
    return found;
  };

  /** Every entry a presentation can cite, plain, for the editor's search (the page scores them with
   *  core/fuzzy.js), with the problems of the .bib files so that a broken file is said, not hidden.
   *  `uses` (Manage references): each entry also says the slides that cite it ("cited"). */
  references.listing = async (name = null, uses = false) => {
    let problems = (await references.read(references.library_file()))[1].map(([line, text]) => ({ file: FILE, line, text }));
    const own = name ? await references.own_file(name) : null;
    if (name && own) problems = problems.concat((await references.read(own))[1].map(([line, text]) => ({ file: py.path.relpath(own, S.deck.HOME), line, text })));
    const where = uses ? await references.cited_in() : new Map();
    return { entries: [...(await references.entries(name)).values()].map((e) => ({ ...references.shown(e), source: e.source, ...(uses ? { cited: where.get(e.key) || [] } : {}) })),
      problems, settings: name ? await references.settings(name) : await references.settings(), file_path: references.library_file() };
  };

  /** Takes the entry `key` out of references.bib. The slides that cite it keep their citations (drawn as key?). */
  references.delete = async (key, where = null) => {
    const path = where || references.library_file();
    const old = (await references.read(path))[0].get(key);
    let before = "";
    if (await fs.isfile(path)) before = await fs.read_text(path);
    if (!old || !before.includes(old.source)) throw new S.DeckError(`references.bib has no entry ${key}`);
    await S.places.write_atomic(path, before.replace(old.source, () => "").replace(/\n{3,}/g, "\n\n").replace(/^\n+/, ""));
    return { deleted: key };
  };

  /** The library's references.bib for the system's editor, made empty first when there is none. */
  references.file_to_open = async () => {
    if (!(await fs.exists(references.library_file()))) await S.places.write_atomic(references.library_file(), "");
    return references.library_file();
  };

  /** (taken: a Set of keys.) */
  references.free_key = (wanted, taken) => {
    wanted = wanted.replace(/[^A-Za-z0-9_:.+/-]/g, "") || "ref";
    if (!taken.has(wanted)) return wanted;
    for (const suffix of "bcdefghijklmnopqrstuvwxyz") if (!taken.has(wanted + suffix)) return wanted + suffix;
    let n = 2;
    while (taken.has(`${wanted}-${n}`)) n += 1;
    return `${wanted}-${n}`;
  };

  /** A key as reference managers make them: the first author's family name and the year, shannon1948. */
  references.made_key = (entry) => {
    const names = truthy(entry.author) ? entry.author : truthy(entry.editor) ? entry.editor : [];
    const named = names.find((n) => !truthy(n.others));
    let family = (named ? get(named, "family", "") : "") || (split(get(entry, "title", ""))[0] || "ref");
    const parts = split(family);
    family = (parts.length ? parts[parts.length - 1] : "ref").normalize("NFKD").replace(/[^\x00-\x7f]/g, "").toLowerCase();
    return family.replace(/[^a-z0-9]/g, "") + Array.from(get(entry, "year", "").replace(/\P{Nd}/gu, "")).slice(0, 4).join("");
  };

  const KEY_PLACE = new RegExp(`^(@[${WS}]*[${W}]+[${WS}]*[{(][${WS}]*)[^,${WS}]*`, "u");

  /** Adds the BibTeX `text` to the library's references.bib (or `where`): each entry whose key or
   *  DOI the file holds already is not added again (that one is used). Returns {"added": [keys],
   *  "existing": [keys], "problems": [...]}; the keys are what to cite. */
  references.add = async (text, where = null) => {
    const path = where || references.library_file();
    const [found, problems] = S.bibtex.parse(text);
    if (!found.length) throw new S.DeckError("no BibTeX entry to add" + (problems.length ? `: ${problems[0][1]}` : ""));
    const have = await fs.isfile(path) ? new Map((await references.read(path))[0]) : new Map();
    const by_doi = new Map();
    for (const [k, e] of have) if (truthy(e.doi)) by_doi.set(e.doi, k);
    const added = [], existing = [], chunks = [];
    for (const entry of found) {
      if (truthy(entry.doi) && by_doi.has(entry.doi)) {
        existing.push(by_doi.get(entry.doi));
        continue;
      }
      let key, source;
      if (have.has(entry.key)) {
        const same = equal(references.shown(have.get(entry.key)), references.shown(entry));
        if (same || (!truthy(entry.doi) && get(have.get(entry.key), "title", "").toLowerCase() === get(entry, "title", "").toLowerCase())) {
          existing.push(entry.key);
          continue;
        }
        key = references.free_key(entry.key, new Set([...have.keys(), ...added]));
        source = entry.source.replace(KEY_PLACE, (all, lead) => lead + key);
      } else {
        key = entry.key; source = entry.source;
      }
      added.push(key);
      have.set(key, entry);
      chunks.push(strip(source));
    }
    if (chunks.length) {
      let before = "";
      if (await fs.isfile(path)) before = await fs.read_text(path);
      await S.places.write_atomic(path, rstrip_of(before, "\n") + (strip(before) ? "\n\n" : "") + chunks.join("\n\n") + "\n");
    }
    return { added, existing, problems: problems.map(([, m]) => m), file: py.path.relpath(path, S.deck.HOME) };
  };

  /** Replaces the entry `key` of references.bib with the BibTeX `text` (one entry; its key may change). */
  references.update = async (key, text, where = null) => {
    const path = where || references.library_file();
    const [found, problems] = S.bibtex.parse(text);
    if (found.length !== 1) throw new S.DeckError("one BibTeX entry, please" + (problems.length ? `: ${problems[0][1]}` : ""));
    const before = await fs.read_text(path);
    const old = (await references.read(path))[0].get(key);
    if (!old || !before.includes(old.source)) throw new S.DeckError(`references.bib has no entry ${key}`);
    await S.places.write_atomic(path, before.replace(old.source, () => strip(found[0].source)));
    return { key: found[0].key };
  };

  /** An entry ({"type", "key", fields as text, "author" as names}) written as BibTeX. */
  references.bibtex_of = (entry) => {
    const value = (v) => "{" + String(v).split("{").join("").split("}").join("") + "}";
    const lines = [`@${get(entry, "type", "misc")}{${entry.key},`];
    for (let [name, v] of Object.entries(entry)) {
      if (name === "type" || name === "key" || v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) continue;
      if (name === "author" || name === "editor") v = v.filter((n) => truthy(n.family)).map((n) => truthy(n.given) ? `${n.family}, ${n.given}` : "{" + n.family + "}").join(" and ");
      lines.push(`  ${name} = ${value(v)},`);
    }
    lines[lines.length - 1] = rstrip_of(lines[lines.length - 1], ",");
    return lines.join("\n") + "\n}\n";
  };

  /** A web address's text, or a DeckError that says plainly why not (offline, not found).
   *  (urllib is fetch() here; a site whose rules do not let a page read its answer is said as offline is, since
   *  the browser does not say which it was.) */
  references.fetch = async (url, accept) => {
    const stub = (S.env || {}).SLIDE_DECK_REFERENCE_STUB;  // the checks' stand-in for the web: a folder of answers
    if (stub) {
      const name = url.replace(/[^A-Za-z0-9.-]+/g, "_").slice(0, 150);
      try {
        return await fs.read_text(py.path.join(stub, name));
      } catch (e) {
        if (!(e instanceof S.OSError)) throw e;
        throw new S.DeckError("nothing found there (the checks' stand-in has no answer for " + url + ")");
      }
    }
    const unreachable = () => new S.DeckError("cannot reach the web (offline?): paste the BibTeX instead, or write the entry by hand");
    let r, bytes;
    try { r = await fetch(url, { headers: { Accept: accept }, signal: AbortSignal.timeout(15000) }); } catch (e) { throw unreachable(); }
    if (!r.ok) throw new S.DeckError(r.status === 404 ? "nothing found there" : `the site answered ${r.status}`);
    try { bytes = new Uint8Array(await r.arrayBuffer()).slice(0, 2000000); } catch (e) { throw unreachable(); }
    const charset = /charset\s*=\s*"?([^";\s]+)/i.exec(r.headers.get("content-type") || "");
    let decoder;
    try { decoder = new TextDecoder(charset ? charset[1] : "utf-8"); } catch (e) { decoder = new TextDecoder("utf-8"); }  // (a charset the browser does not know: read as UTF-8, where Python raised LookupError)
    return decoder.decode(bytes);
  };

  /** BibTeX for a DOI (doi.org's content negotiation) or a web page (its title, authors and date
   *  from the page's metadata). Online only; the answer is BibTeX for the person to look at and add. */
  references.look_up = async (given) => {
    given = strip(given);

    const card = (text, key, where, more = 0) => {
      // With the BibTeX, what the Cite popup's card shows of it: the entry's fields as plain text, and where it was found.
      const [read_back] = S.bibtex.parse(text);
      return { bibtex: text, key, entry: read_back.length ? references.shown(read_back[0]) : null, found: where, more };
    };
    if (given.startsWith("@")) {  // BibTeX as pasted: nothing is fetched, it is only read
      const [found, problems] = S.bibtex.parse(given);
      if (!found.length) throw new S.DeckError("no entry could be read from it" + (problems.length ? `: ${problems[0][1]}` : ""));
      return card(given, found[0].key, "", found.length - 1);
    }
    const doi = S.bibtex.doi(given);
    if (new RegExp(`^10\\.\\p{Nd}{4,9}/[^${WS}]+$`, "u").test(doi)) {
      let text;
      try {
        text = await references.fetch("https://doi.org/" + py.quote(doi, "/:;()._-"), "application/x-bibtex; charset=utf-8");
      } catch (e) {
        if (e instanceof S.DeckError && e.message.startsWith("nothing found there")) throw new S.DeckError(`nothing found for the DOI ${doi}: check that all of it was pasted`);
        throw e;
      }
      const [found] = S.bibtex.parse(text);
      if (!found.length) throw new S.DeckError("doi.org gave no BibTeX for that DOI");
      const entry = found[0];
      const key = references.made_key(entry);
      const source = entry.source.replace(KEY_PLACE, (all, lead) => lead + key);
      return card(references.tidy(source), key, "doi.org");
    }
    if (!/^https?:\/\//.test(given)) throw new S.DeckError("a DOI (10.…) or a web address (https://…), please");
    const page = await references.fetch(given, "text/html");
    const meta = new Map();
    for (const m of page.matchAll(new RegExp(`<meta[${WS}]+[^>]*>`, "gi"))) {
      const tag = m[0];
      const name = new RegExp(`(?:name|property)[${WS}]*=[${WS}]*["']([^"']+)["']`, "i").exec(tag);
      const content = new RegExp(`content[${WS}]*=[${WS}]*["']([^"']*)["']`, "i").exec(tag);
      if (name && content) {
        const key = name[1].toLowerCase();
        if (!meta.has(key)) meta.set(key, []);
        meta.get(key).push(strip(py.html_unescape(content[1])));
      }
    }
    const first = (...names) => { for (const n of names) if (meta.has(n) && meta.get(n)[0]) return meta.get(n)[0]; return ""; };
    let title = first("citation_title", "dc.title", "og:title", "twitter:title");
    if (!title) {
      const t = /<title[^>]*>(.*?)<\/title>/is.exec(page);
      title = t ? strip(py.html_unescape(t[1].replace(new RegExp(`[${WS}]+`, "g"), " "))) : given;
    }
    const people = meta.get("citation_author") || meta.get("dc.creator") || meta.get("author") || [];
    const date = first("citation_publication_date", "citation_date", "dc.date", "article:published_time", "date");
    const year_m = date ? new RegExp(`(?<![${W}])(1[5-9]\\p{Nd}\\p{Nd}|20\\p{Nd}\\p{Nd})(?![${W}])`, "u").exec(date) : null;
    const year = year_m ? year_m[0] : "";
    const authors = [];
    for (const person of people) {
      const words = split(person);
      const [family, , given_names] = person.includes(",") ? partition(person, ",") : [words.length ? words[words.length - 1] : person, "", words.slice(0, -1).join(" ")];
      authors.push({ family: strip(family), given: strip(given_names) });
    }
    const entry = { type: "misc", key: "", author: authors, title, year,
      howpublished: first("og:site_name", "citation_journal_title"), url: given,
      urldate: py.date() };
    if (first("citation_doi")) entry.doi = S.bibtex.doi(first("citation_doi"));
    entry.key = references.made_key(entry) || "web";
    return card(references.bibtex_of(entry), entry.key, hostname(given) || "the page");
  };

  /** doi.org's BibTeX on one line, as an entry a field a line. */
  references.tidy = (source) => {
    const [found] = S.bibtex.parse(source);
    if (!found.length) return source;
    const m = new RegExp(`^[${WS}]*@[${WS}]*([${W}]+)[${WS}]*[{(][${WS}]*([^,${WS}]*)[${WS}]*,`, "u").exec(source);
    const body = m ? strip(rstrip_of(rstrip(source.slice(m[0].length)), "})")) : "";
    let fields = [];
    let depth = 0, start = 0, quote = false;
    Array.from(body).forEach((ch, k, all) => {
      if (ch === "{") depth += 1;
      else if (ch === "}") depth -= 1;
      else if (ch === '"' && depth === 0) quote = !quote;
      else if (ch === "," && depth === 0 && !quote) {
        fields.push(strip(all.slice(start, k).join("")));
        start = k + 1;
      }
    });
    fields.push(strip(Array.from(body).slice(start).join("")));
    fields = fields.filter(Boolean).map((f) => f.replace(new RegExp(`^([${W}]+)[${WS}]*=[${WS}]*`, "u"), (all, name) => name.toLowerCase() + " = "));
    return m ? `@${m[1]}{${m[2]},\n` + fields.map((f) => "  " + f).join(",\n") + "\n}\n" : source;
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: the User-Agent "slide-deck (references)" of a lookup (a browser sends its own, and naming one
// would make it ask the site's leave first); sys.path (bibtex.js is S.bibtex).
