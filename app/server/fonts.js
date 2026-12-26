// fonts.py carried over (Python's other files import it as `typefaces`). Fonts: which a library holds, which are in
// your own fonts folder, which come with the tool, which stands in for one, and fetching one from Google Fonts
// when asked.
//
// A library may hold its own fonts, plain files in <library>/fonts/ (.woff2, .woff, .ttf, .otf; format/SPEC.md,
// 1 and 5): what family each is, its weight and style, fontfile.js reads. Your own fonts folder (personal():
// fonts/ beside the preferences, in places.config_dir()) holds the fonts you have fetched or put there, for every
// library in this browser. The tool comes with a few (SHIPPED, app/theme/fonts/: the stand-ins below that it has,
// as WOFF2, with their licences). A theme names its fonts in its fonts lists, and looks.js loads those found with
// @font-face (served at /theme/looks/fonts/<file>, inside the CSS of an exported file). Installed fonts were what
// fontconfig lists (`fc-list`, an outside program): there is none in a browser, so none are listed (installed()).
//
// The order a family is looked for in, the first found wins (places(): files_of, file_path, where): the library's own
// fonts/, your fonts folder, the fonts that come with the tool, then the ones installed here (none).
//
// Fetching (look(), keep(); the theme editor's Get a font…, /api/fonts/look and /api/fonts/keep in routes/fonts.js):
// only when asked, never by itself. Google Fonts is the only source. The request holds the font's name and the four
// faces asked for and nothing else of the person's (no cookie, no referrer); https only, to Google Fonts' two hosts,
// no redirect followed, a file's address taken from the answer only as a path on the files host, a size limit per
// file; each file checked to be a WOFF2 font (fontfile.kind) and named by the tool, Family-Style.woff2. Of each face
// the Latin part (Google Fonts cuts a font into parts by script; Latin is the Western European letters). The licence
// is not in Google Fonts' answer: it is said as "open licence (Google Fonts)" with the address of the font's licence
// page. What is kept goes into the open library's fonts/ (the talk travels with it) and into your fonts folder (never
// fetched twice: a font already there is copied from there, with nothing fetched). carry(): when a theme or a
// presentation starts using a font of your folder that the library does not hold, the library's fonts/ gets a copy then.
//
// STAND_INS: for a font of Microsoft's that is often missing, the free one made with the same letter widths, so
// that the text takes the same room (Carlito for Calibri, Caladea for Cambria, the Liberation fonts for Arial,
// Times New Roman and Courier New, and so for Helvetica, Times and Courier, whose widths those have).
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const fonts = S.fonts = S.fonts || {};
  // (fontfile.js is the format's own reader of font files; it is found when a function is called, as every other file.)
  Object.defineProperty(fonts, "fontfile", { get: () => S.fontfile, enumerable: true });

  const STAND_INS = fonts.STAND_INS = { "Calibri": "Carlito", "Cambria": "Caladea", "Arial": "Liberation Sans", "Times New Roman": "Liberation Serif",
    "Courier New": "Liberation Mono", "Helvetica": "Liberation Sans", "Times": "Liberation Serif", "Courier": "Liberation Mono" };
  // (Python made these two paths as the file loaded; deck is not to be read then here: each is made when asked for.)
  Object.defineProperties(fonts, {
    SHIPPED: { get: () => py.path.join(S.deck.APP, "theme", "fonts"), enumerable: true },  // (the fonts that come with the tool)
    // Google Fonts' families, kept with the tool so that the Fonts window's search and an import's question know offline
    // which fonts it can get (made again at a release by scripts/google-fonts-list.py).
    CATALOGUE: { get: () => py.path.join(fonts.SHIPPED, "google-fonts.json"), enumerable: true },
  });
  // The families that come with the tool, as people write them: Inter (the generic theme's font), then the stand-ins.
  const SHIPPED_FAMILIES = fonts.SHIPPED_FAMILIES = ["Inter", ...new Set(Object.values(STAND_INS))];
  const _INSTALLED = fonts._INSTALLED = { list: null, files: null };
  // Google Fonts: its CSS API and the host of its files. SLIDE_DECK_FONTS_BASE (S.env), for the checks alone, puts a
  // local stand-in in place of both.
  fonts.GOOGLE_CSS = "https://fonts.googleapis.com";
  fonts.GOOGLE_FILES = "https://fonts.gstatic.com";
  const AGENT = fonts.AGENT = "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";  // (generic: a current browser's, no system named)
  const FACES = fonts.FACES = [["Regular", "0,400", "r"], ["Bold", "0,700", "b"], ["Italic", "1,400", "i"], ["BoldItalic", "1,700", "bi"]];
  const MAX_FILE = fonts.MAX_FILE = 5 * 1024 * 1024, MAX_CSS = fonts.MAX_CSS = 256 * 1024;
  const NAME = fonts.NAME = /^[A-Za-z0-9][A-Za-z0-9 ]{0,62}$/;
  const LICENCE = fonts.LICENCE = "open licence (Google Fonts)";

  /** A fetch that did not happen, in one plain sentence; nothing was kept. */
  class FontError extends S.PyError {}
  fonts.FontError = FontError;
  // urllib's errors: the host could not be reached (URLError), or answered with a status that is not a file (HTTPError).
  class URLError extends S.OSError {}
  class HTTPError extends URLError { constructor(code) { super(`HTTP Error ${code}`); this.code = code; } }

  // Python's whitespace (str.split(), \s), which JavaScript's differs from at the edges.
  const WS = "\\t\\n\\x0b\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
  const split = (text) => text.split(new RegExp(`[${WS}]+`)).filter(Boolean);
  /** "%.<decimals>f" % x: the nearest, and of two equally near the even one (toFixed takes the larger). A double is
   *  exactly halfway only when x * 2**(decimals + 1) is an odd whole number. */
  const fixed = (x, decimals) => {
    const text = x.toFixed(decimals), twice = x * 2 ** (decimals + 1);
    if (!Number.isInteger(twice) || twice % 2 === 0 || Number(text[text.length - 1]) % 2 === 0) return text;
    const lower = (BigInt(text.replace(".", "")) - 1n).toString().padStart(decimals + 1, "0");
    return decimals ? lower.slice(0, -decimals) + "." + lower.slice(-decimals) : lower;
  };

  /** The font families installed here, read once. Python asked fontconfig's fc-list and had [] without it: there is
   *  no such program in a browser (and a page may not list a computer's fonts), so this is always []. */
  fonts.installed = () => {
    if (_INSTALLED.list === null) _INSTALLED.list = [];
    return _INSTALLED.list;
  };

  /** This computer's font files of one family: [path, …]. None here, as on a computer without fc-list. */
  fonts.installed_files = (family) => {
    if (_INSTALLED.files === null) _INSTALLED.files = {};
    const key = S.fontfile.key(family);
    return py.sorted(Object.prototype.hasOwnProperty.call(_INSTALLED.files, key) ? _INSTALLED.files[key] : []);
  };

  /** The library's fonts folder (it may not be there). */
  fonts.folder = (root_ = null) => py.path.join(root_ || S.deck.HOME, "fonts");

  /** Your own fonts folder, beside the preferences, for every library (it may not be there). */
  fonts.personal = async () => py.path.join(await S.places.config_dir(), "fonts");

  /** The library's own font files: [{"family", "weight", "style", "embedding", "file"}, …]. */
  fonts.library = async (root_ = null) => S.fontfile.in_folder(fonts.folder(root_));

  /** The font files that come with the tool (SHIPPED), as library() has them. */
  fonts.shipped = async () => S.fontfile.in_folder(fonts.SHIPPED);

  /** The folders of font files, in the order a family is looked for: [[folder, its files read]]: the library's,
   *  your own, the tool's. */
  fonts.places = async (root_ = null) => {
    const mine = await fonts.personal();
    return [[fonts.folder(root_), await fonts.library(root_)], [mine, await S.fontfile.in_folder(mine)], [fonts.SHIPPED, await fonts.shipped()]];
  };

  /** The font files a family is drawn from (its name matched as fontfile.key does), each with its "path": from the
   *  first of places() that has the family; [] for none. */
  fonts.files_of = async (family, root_ = null) => {
    const want = S.fontfile.key(family);
    for (const [place, found] of await fonts.places(root_)) {
      const own = found.filter((f) => S.fontfile.key(f.family) === want).map((f) => ({ ...f, path: py.path.join(place, f.file) }));
      if (own.length) return own;
    }
    return [];
  };

  /** The path of a font file served by its name (/theme/looks/fonts/<file>): from the first of places() that has it; null. */
  fonts.file_path = async (file, root_ = null) => {
    for (const [place, found] of await fonts.places(root_)) if (found.some((f) => f.file === file)) return py.path.join(place, file);
    return null;
  };

  /** "library" when the library holds the family, "personal" when your fonts folder does, "shipped" when it comes
   *  with the tool, "installed" when this computer has it (never, here), else "". */
  fonts.where = async (family, root_ = null) => {
    const found = await fonts.files_of(family, root_);
    if (found.length) {
      const place = py.path.dirname(found[0].path);
      return place === await fonts.personal() ? "personal" : place === fonts.SHIPPED ? "shipped" : "library";
    }
    const want = S.fontfile.key(family);
    return fonts.installed().some((name) => S.fontfile.key(name) === want) ? "installed" : "";
  };

  /** The font with the same letter widths as `family` (STAND_INS), "" for none known. */
  fonts.stand_in = (family) => {
    const want = S.fontfile.key(family);
    for (const k of Object.keys(STAND_INS)) if (S.fontfile.key(k) === want) return STAND_INS[k];
    return "";
  };

  /** A family's name as people write it: a .woff2 is named for its family by its file name, without spaces
   *  ("OpenSans-Bold.woff2"), so it is spelt as the tool's stand-ins or Google Fonts spell it where one of them has it. */
  fonts.shown = async (family) => SHIPPED_FAMILIES.find((n) => S.fontfile.key(n) === S.fontfile.key(family)) || await fonts.google(family) || family;

  /** The font files of one folder by family: [{"family", "files", "regular" (the file a preview draws), "bytes"}]. */
  fonts._families = async (where, found) => {
    const out = new Map();
    for (const f of found) {
      const key = S.fontfile.key(f.family);
      if (!out.has(key)) out.set(key, { family: await fonts.shown(f.family), files: [], regular: "", regular_is: false, bytes: 0 });
      const item = out.get(key);
      item.files.push(f.file);
      item.bytes += await fs.getsize(py.path.join(where, f.file));
      const regular = f.weight === 400 && f.style === "normal";
      if (!item.regular || (regular && !(item.regular_is && item.regular.endsWith(".woff2") && !f.file.endsWith(".woff2")))) {
        item.regular = f.file; item.regular_is = regular;  // (the regular face, its WOFF2 where it has one beside another file)
      }
    }
    for (const item of out.values()) delete item.regular_is;
    return py.sorted(out.values(), (i) => i.family.toLowerCase());
  };

  /** The Fonts window's four groups: {"library", "personal", "shipped": [as _families], "installed": [family, …]}. */
  fonts.listing = async (root_ = null) => {
    const [[lib, own], [mine, theirs], [tool, shipped_]] = await fonts.places(root_);
    return { library: await fonts._families(lib, own), personal: await fonts._families(mine, theirs), shipped: await fonts._families(tool, shipped_), installed: fonts.installed() };
  };

  /** A family's files taken out of the library's fonts/ (where "library") or your fonts folder ("personal"); the tool's
   *  and the installed ones are never removed. Returns the files removed. */
  fonts.remove = async (family, where, root_ = null) => {
    const place = where === "library" ? fonts.folder(root_) : where === "personal" ? await fonts.personal() : null;
    if (!place) throw new FontError("only a font of the library or of your fonts folder can be removed");
    const gone = (await S.fontfile.in_folder(place)).filter((f) => S.fontfile.key(f.family) === S.fontfile.key(family)).map((f) => py.path.join(place, f.file));
    if (!gone.length) throw new FontError(`there is no ${family} there`);
    for (const path of gone) await fs.remove(path);
    return gone;
  };

  const _CATALOGUE = fonts._CATALOGUE = new Map();

  /** Google Fonts' families as the tool keeps them (CATALOGUE): a Map {key: [family, faces]}, faces a subset of
   *  "r b i bi"; empty when the list is not there. Read once. */
  fonts.catalogue = async () => {
    if (!_CATALOGUE.size) {
      try {
        const found = py.json_loads(await fs.read_text(fonts.CATALOGUE));
        if (!py.is_dict(found) || !("families" in found)) throw new S.KeyError("families");
        const read = found.families.map(([name, faces]) => [S.fontfile.key(name), [name, split(faces)]]);
        for (const [key, value] of read) _CATALOGUE.set(key, value);
      } catch (e) {
        // (OSError, ValueError, KeyError, TypeError in Python: no list, not JSON, or not the list's shape)
        if (!S.is_error(e, [S.OSError, S.ValueError, S.KeyError, TypeError])) throw e;
      }
    }
    return _CATALOGUE;
  };

  /** The family's name as Google Fonts writes it when Google Fonts has it under that name, else "" (offline: CATALOGUE). */
  fonts.google = async (family) => {
    const found = (await fonts.catalogue()).get(S.fontfile.key(family));
    return found ? found[0] : "";
  };

  /** Of a file's fonts, those not available here (not in the library, your folder, nor the tool's): [{"family",
   *  "stand" (its look-alike, or ""), "google" (Google Fonts' name for it, or "")}], in order. */
  fonts.unavailable = async (families, root_ = null) => {
    const out = [];
    for (const family of new Set(families)) {
      if (family && !(await fonts.where(family, root_))) out.push({ family, stand: fonts.stand_in(family), google: await fonts.google(family) });
    }
    return out;
  };

  /** The families a theme may name and see drawn: the library's own first, then your folder's, then the tool's,
   *  then the installed ones (none here). */
  fonts.choices = async (root_ = null) => {
    const shown_of = async (found) => { const out = new Set(); for (const f of found) out.add(await fonts.shown(f.family)); return [...out]; };
    let own = await shown_of(await fonts.library(root_));
    let keys = new Set(own.map((name) => S.fontfile.key(name)));
    own = own.concat((await shown_of(await S.fontfile.in_folder(await fonts.personal()))).filter((name) => !keys.has(S.fontfile.key(name))));
    keys = new Set(own.map((name) => S.fontfile.key(name)));
    for (const name of SHIPPED_FAMILIES) if (!keys.has(S.fontfile.key(name)) && (await fonts.files_of(name, root_)).length) own.push(name);
    return own.concat(fonts.installed().filter((name) => !own.includes(name)).slice(0, 600));
  };

  // ---------------------------------------------------------------- fetching, when asked

  fonts._bases = () => {
    const base = String((S.env && S.env.SLIDE_DECK_FONTS_BASE) || "").replace(/\/+$/, "");  // (the checks' stand-in, http on this machine)
    return base ? [base, base] : [fonts.GOOGLE_CSS, fonts.GOOGLE_FILES];
  };

  /** The body at `url` (a fixed host), at most `limit` bytes, and nothing that says who asks: no cookie, no referrer,
   *  no redirect followed (an answer that sends elsewhere is an error, as Python's _Refused made it). URLError when
   *  the host cannot be reached (offline, or the browser's rules refuse the request), HTTPError for another status.
   *  The User-Agent: a browser sends its own and does not let a script choose it (some ask the host's leave first
   *  when one is set, which Google Fonts does not give), so the generic one is set only outside a browser. */
  fonts._get = async (url, limit) => {
    const browser = typeof root.WorkerGlobalScope !== "undefined" || typeof root.document !== "undefined";
    const chunks = [];
    let total = 0;
    try {
      const answer = await fetch(url, { headers: browser ? {} : { "User-Agent": AGENT }, redirect: "manual", credentials: "omit", referrerPolicy: "no-referrer",
        cache: "no-store", ...(root.AbortSignal && AbortSignal.timeout ? { signal: AbortSignal.timeout(20000) } : {}) });
      // (a redirect that is not followed has no status a browser's script may see: said as 302)
      if (answer.type === "opaqueredirect" || !answer.ok) throw new HTTPError(answer.status || 302);
      const reader = answer.body ? answer.body.getReader() : null;
      while (reader && total <= limit) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        total += value.length;
      }
      if (reader && total > limit) reader.cancel().catch(() => {});
    } catch (e) {
      if (e instanceof URLError) throw e;
      throw new URLError(String(e && e.message || e));  // (fetch's TypeError, a timeout: the host was not reached)
    }
    if (total > limit) throw new FontError("Google Fonts sent a file larger than the tool takes: nothing was kept.");
    return py.concat(chunks);
  };

  /** urllib.parse.urlsplit, as far as _latin needs it: {scheme, netloc, path, query}. */
  const urlsplit = (url) => {
    const m = /^(?:([A-Za-z][A-Za-z0-9+.-]*):)?(?:\/\/([^/?#]*))?([^?#]*)(?:\?([^#]*))?(?:#([\s\S]*))?$/.exec(url) || [];
    return { scheme: (m[1] || "").toLowerCase(), netloc: m[2] || "", path: m[3] || "", query: m[4] || "" };
  };
  const BLOCKS = new RegExp(`(?:/\\*[${WS}]*([\\p{L}\\p{N}_-]+)[${WS}]*\\*/[${WS}]*)?@font-face[${WS}]*\\{([^}]*)\\}`, "gu");
  const WOFF2_URL = new RegExp(`url\\(([^)${WS}]+)\\)[${WS}]*format\\(['"]woff2['"]\\)`);

  /** The address of the WOFF2 file of the answer's Latin part (or its one part), made from the files host and the path
   *  the answer gives; "" when the answer offers none that is a WOFF2 file on that host. */
  fonts._latin = (css, files) => {
    const blocks = Array.from(css.matchAll(BLOCKS), (m) => [m[1] || "", m[2] || ""]);
    const latin = blocks.find(([part]) => part === "latin");
    const chosen = latin ? latin[1] : blocks.length === 1 ? blocks[0][1] : "";
    const found = WOFF2_URL.exec(chosen);
    if (!found) return "";
    const at = urlsplit(found[1].replace(/^['"]+|['"]+$/g, "")), host = urlsplit(files);
    if (at.scheme !== host.scheme || at.netloc !== host.netloc || at.query || !/^(\/[A-Za-z0-9_.-]+)+\.woff2$/.test(at.path)) return "";
    return files + at.path;
  };

  fonts._family = (name) => {
    const family = split(String(name === null || name === undefined || name === false || name === 0 ? "" : name)).join(" ");
    if (!NAME.test(family)) throw new FontError('A font\'s name is letters, digits and spaces, as Google Fonts writes it ("Open Sans").');
    return family;
  };

  fonts._size = (n) => {
    if (n >= 1e6) return `${fixed(n / 1e6, 1)} MB`;
    return `${Math.max(1, Number(fixed(n / 1e3, 0)))} kB`;
  };

  /** What Get a font… shows before anything is kept: {"family", "faces": {file name: bytes}, "size" (words), "bytes",
   *  "licence", "link", "from": "personal" (your folder has it: nothing fetched) or "Google Fonts"}. FontError (one
   *  sentence) when there is none, no network, or the answer is not a font. */
  fonts.look = async (name) => {
    let family = fonts._family(name);
    family = await fonts.google(family) || family;  // (as Google Fonts spells it: "open sans" is Open Sans)
    const stem = family.replace(/ /g, "");
    const link = `https://fonts.google.com/specimen/${family.replace(/ /g, "+")}/license`;
    const personal = await fonts.personal();
    const mine = (await S.fontfile.in_folder(personal)).filter((f) => S.fontfile.key(f.family) === S.fontfile.key(family));
    const faces = {};
    let source;
    if (mine.length) {
      for (const f of mine) faces[f.file] = await fs.read(py.path.join(personal, f.file));
      source = "personal";
    } else {
      const [css_base, files] = fonts._bases();
      let offered = false;
      const known = (await fonts.catalogue()).get(S.fontfile.key(family));
      for (const [style, axes, face] of FACES) {
        if (known && known[0] === family && !known[1].includes(face)) continue;  // (the list says Google Fonts has no such face: not asked for)
        let css, data;
        try {
          css = new TextDecoder("utf-8").decode(await fonts._get(`${css_base}/css2?family=${family.replace(/ /g, "+")}:ital,wght@${axes}`, MAX_CSS));
        } catch (error) {
          if (error instanceof HTTPError) {
            if (error.code === 400 || error.code === 404) continue;  // (no such face: Google Fonts answers 400 for a style a font does not have)
            throw new FontError(`Google Fonts did not answer as expected (${error.code}): nothing was fetched.`);
          }
          if (error instanceof S.OSError) throw new FontError("Google Fonts could not be reached (no network?): nothing was fetched.");
          throw error;
        }
        offered = true;
        const address = fonts._latin(css, files);
        if (!address) continue;
        try {
          data = await fonts._get(address, MAX_FILE);
        } catch (error) {
          if (error instanceof S.OSError) throw new FontError("Google Fonts could not be reached (no network?): nothing was fetched.");
          throw error;
        }
        if (S.fontfile.kind(data) !== "woff2") throw new FontError(`Google Fonts answered with something that is not a font for ${family}: nothing was kept.`);
        faces[`${stem}-${style}.woff2`] = data;
      }
      if (!Object.keys(faces).length) throw new FontError(offered ? `Google Fonts did not offer ${family} as a WOFF2 font: nothing was kept.` : `Google Fonts has no font named ${family}.`);
      source = "Google Fonts";
    }
    const total = Object.values(faces).reduce((n, d) => n + d.length, 0);
    return { family, faces, bytes: total, size: fonts._size(total), licence: LICENCE, link, from: source,
      styles: Object.keys(faces).map((f) => { const stem_ = py.path.splitext(f)[0]; return stem_.slice(stem_.lastIndexOf("-") + 1).replace(/(?<=[a-z])(?=[A-Z])/g, " ").toLowerCase(); }) };
  };

  fonts._write = async (where, file, data) => {
    if (S.fontfile.kind(data) === null || py.path.basename(file) !== file) throw new FontError("a file that is not a font is not kept");
    const path = py.path.join(where, file);
    await fs.write(path, data);  // (Python wrote <file>.part and renamed it; fs.write is the one step there is, and makes the folder)
    return path;
  };

  /** What look() found, kept: in your fonts folder (when it came from Google Fonts) and in the library's fonts/.
   *  Returns the library's files written (for its one version). */
  fonts.keep = async (found, root_ = null) => {
    const written = [];
    for (const file of Object.keys(found.faces)) {
      if (found.from !== "personal") await fonts._write(await fonts.personal(), file, found.faces[file]);
      written.push(await fonts._write(fonts.folder(root_), file, found.faces[file]));
    }
    return written;
  };

  /** The fonts of your folder among `families` that the library does not hold copied into its fonts/ (a theme or a
   *  presentation starts using them: the talk travels with them). Returns the files written. */
  fonts.carry = async (families, root_ = null) => {
    const written = [];
    for (const family of families) {
      if (await fonts.where(family, root_) === "personal") {
        for (const f of await fonts.files_of(family, root_)) {
          const target = py.path.join(fonts.folder(root_), f.file);
          if (!(await fs.exists(target))) {
            await fs.copyfile(f.path, target);
            written.push(target);
          }
        }
      }
    }
    return written;
  };

  const BRING_MAX = fonts.BRING_MAX = 30 * 1024 * 1024;  // (an installed family larger than this is not copied: a whole script's font, a CJK one)

  /** A font picked for a slide's text (the editor's font list) made the library's, so the talk draws in it on every
   *  computer and its exports carry it: from your fonts folder (carry); from this computer's installed files where its
   *  licence lets the font be installed elsewhere (OS/2 fsType: installable, as fontfile reads it), the regular, bold and
   *  italic faces of .ttf and .otf files (no font is ever "installed" here, see installed(): that part is carried over
   *  as it was and not reached). Nothing is ever fetched. Returns [files written, a sentence for a font left here
   *  only, else ""]. */
  fonts.bring = async (family, root_ = null) => {
    const place = await fonts.where(family, root_);
    if (place === "personal") return [await fonts.carry([family], root_), ""];
    if (place !== "installed") return [[], ""];
    let found = [];
    for (const path of fonts.installed_files(family)) {
      if (path.toLowerCase().endsWith(".ttf") || path.toLowerCase().endsWith(".otf")) found.push([path, await S.fontfile.read(path)]);
    }
    found = found.filter(([, f]) => f);
    const some = found.filter(([, f]) => f.weight === 400 || f.weight === 700);
    const faces = some.length ? some : found;
    if (!faces.length) return [[], `${family} is installed here in a form the library cannot keep (not a .ttf or .otf file): other computers draw another font.`];
    if (faces.some(([, f]) => f.embedding !== "installable" && f.embedding !== "")) return [[], `${family}'s licence lets it be drawn here only, not copied into the library: other computers draw another font.`];
    let size = 0;
    for (const [path] of faces) size += await fs.getsize(path);
    if (size > BRING_MAX) return [[], `${family} is too large to keep in the library (over ${fonts._size(BRING_MAX)}): other computers draw another font.`];
    const written = [];
    for (const [path] of faces) {
      const target = py.path.join(fonts.folder(root_), py.path.basename(path));
      if (!(await fs.exists(target))) {
        await fs.copyfile(path, target);
        written.push(target);
      }
    }
    return [written, ""];
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: main (the command line, ./slide fonts get), get_for_import (./slide import's lines: the command
// line's), _Refused (urllib's redirect handler: fetch's redirect: "manual" in _get), fc-list in installed() and
// installed_files() (no outside program: they answer as Python did without it).
