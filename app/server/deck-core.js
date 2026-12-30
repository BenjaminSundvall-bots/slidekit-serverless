// deck.py carried over, its first part (from the top through slug_of): the places, the settings, the format's
// version, the sizes, a slide's references to its own files, the errors, presentations (reading and writing) and
// slides (the library). deck-read.js and deck-write.js hold the rest; all of them fill S.deck.
//
// Slides and presentations on disk: the one model behind every tool.
//
// A SLIDE is a folder in the library, slides/<id>/ or inside folders the person made (slides/<folder>/<id>/), always: slide.html in it is its
// content, its layout (the class of its <section>), its speaker notes and its handout text, and
// everything else in the folder is the slide's own (pictures, videos, data, code, sources), named
// in slide.html relative to the folder ("gripper.jpg"). A slide knows nothing about any talk.
// Its identity is its id, two words on its <section id="quiet-otter"> (ids.js), which
// names its folder too (format 2.0); its name for people is data-name, else its heading. In this
// program a slide is named by its path in slides/, "robots/quiet-otter/slide.html" (the "key"),
// found from the id through index().
//
// A PRESENTATION is one JSON file, presentations/<name>/presentation.json. It holds everything that belongs
// to a talk and nothing of any slide: "title" and "meta" (short_title, author, date, event),
// "theme", "size" (SIZES), "footer", "header", "transition", "reveal", "archived", and the "outline": an ordered
// list whose items are a slide reference, by id alone
//
//     {"slide": "quiet-otter"}                             (also "hidden": true, "transition": "fade")
//
// (load() turns ids into keys and save() keys into ids; an id the library does not have stays as
// it is and is shown as a missing slide)
//
// or a section, which has a title and items of its own (sections may hold sections):
//
//     {"section": "Method", "items": [ … ]}                ({"chapter": …} in memory)
//
// Every talk that names a slide shows that one folder, so "used in N talks" is a count of
// references, and a copy is another folder with an id of its own.
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const deck = S.deck = S.deck || {};

  // ---- what Python did by itself, for this file only ----
  /** str(value) for what may be put in a message: text as it is, None, True, False, a number. */
  const str = (v) => typeof v === "string" ? v : v == null ? "None" : v === true ? "True" : v === false ? "False" : typeof v === "number" ? String(v) : py.json_dumps(v);
  /** round(): half to even. */
  const round = (x) => { const low = Math.floor(x), part = x - low; return part < 0.5 ? low : part > 0.5 ? low + 1 : low % 2 === 0 ? low : low + 1; };
  /** dict.get(key) on a table another file made (an object, or a Map): undefined when it is not there. */
  const lookup = (table, key) => table instanceof Map ? table.get(key) : table && Object.hasOwn(table, key) ? table[key] : undefined;
  /** The keys of such a table. */
  const keys_of = (table) => table instanceof Map ? [...table.keys()] : Object.keys(table || {});
  /** A dict without some keys, the others in their order. */
  const without = (item, keys) => Object.fromEntries(Object.entries(item).filter(([k]) => !keys.includes(k)));
  /** 1 / 0 in Python is an error, not Infinity. */
  class ZeroDivisionError extends S.PyError {}
  const divide = (a, b) => { if (b === 0) throw new ZeroDivisionError(Number.isInteger(a) ? "division by zero" : "float division by zero"); return a / b; };

  deck.ROOT = "/tool";  // the tool's own folder: read only (fs.js)
  // The app's code: the pages' folders (served at /core/, /editor/, /library/, /viewer/ and /theme/: tool_file) and cli/.
  deck.APP = py.path.join(deck.ROOT, "app");
  deck.PAGES = ["core", "editor", "library", "viewer", "theme"];

  /** The tool's file a page's address names: /editor/editor.js is app/editor/editor.js; an address outside the
   *  pages' folders is where it says in the tool's folder. */
  deck.tool_file = (address) => {
    const parts = address.split("/").filter((part) => part && part !== "." && part !== "..");
    return py.path.join(parts.length && deck.PAGES.includes(parts[0]) ? deck.APP : deck.ROOT, ...parts);
  };

  // The library is the folder that holds slides/ and presentations/: the content, as opposed to
  // this tool. Where it is, is a setting, looked for in this order: S.env.SLIDE_DECK_HOME (what the
  // host sets, and what the checks use to work on a throw-away copy); "library" in the settings file
  // below; and otherwise the tool's folder itself, whose slides/ and presentations/ are the small demo
  // library that comes with the tool. A library of one's own lives outside the tool's folder
  // (/lib/<name>), so that the tool's files never hold the slides. Where the settings
  // file is: places.js. (Said here as text, since no file reads another while it loads.)
  deck.CONFIG = "/config/config.json";   // places.config_dir() + "/config.json"
  deck.DEFAULT_LIBRARY = "/lib/slides";  // places.default_library()

  /** Where reveal.js and KaTeX are: the tool's own vendor/, else the data folder. The first that has
   *  reveal.js; the tool's own when neither has. */
  deck.vendor_dir = async () => {
    for (const place of [py.path.join(deck.ROOT, "vendor"), py.path.join(S.places.data_dir(), "vendor")]) {
      if (await fs.isfile(py.path.join(place, "reveal.js", "dist", "reveal.js"))) return place;
    }
    return py.path.join(deck.ROOT, "vendor");
  };

  /** The tool's own settings file: {"library": "<path>"}. {} when there is none. */
  deck.configured = async () => S.places.config(deck.CONFIG);

  deck.library_home = async () => {
    const env = S.env || {};
    if (env.SLIDE_DECK_HOME) return py.path.normpath(env.SLIDE_DECK_HOME);
    const wanted = (await deck.configured()).library;
    if (typeof wanted === "string" && wanted && await fs.isdir(wanted)) return py.path.normpath(wanted);
    return deck.ROOT;
  };

  /** Whether a folder (the open library when none is given) is the tool's own: its examples, the demo library. */
  deck.is_examples = (path = null) => py.path.normpath(path || deck.HOME) === py.path.normpath(deck.ROOT);

  // The open library. Python found it while the file was read; here it is found by S.start (below), once the
  // host has mounted the stores, and until then it is the tool's own folder. Read where it is used, never copied.
  deck.HOME = deck.ROOT;
  /** What the host calls once the files are there (sw.js; tests/server/harness.mjs): the open library is found. */
  S.start = async () => {
    deck.HOME = await deck.library_home();
  };

  deck.TEMPLATES = py.path.join(deck.ROOT, "templates");
  // A library of its own says how it wants to be kept in library.json at its top. Without that
  // file (the demo library, a fixture of the checks) the defaults stand and nothing below about
  // heavy media applies.
  deck.SETTINGS = {
    // Saves of one slide (or changes to one outline) from the editor within this many minutes become one history entry; 0 turns that off.
    merge_minutes: 10,
    // Files kept out of git: by name, and anything larger than max_mb. They are listed in media.json, which is in git.
    media: { max_mb: 10, patterns: ["*.mp4", "*.mov", "*.m4v", "*.webm", "*.mkv", "*.avi"] },
  };
  deck.MEDIA = "media.json";
  deck.IGNORE_START = "# >>> heavy media (written by slide-deck; listed in media.json)";
  deck.IGNORE_END = "# <<< heavy media";
  // The server gives its process a name here; commits it makes carry it, and only those are merged.
  deck.SESSION = null;

  const _format_file = async () => {
    try {
      const found = py.json_loads(await fs.read_text(py.path.join(deck.ROOT, "format", "version.json")));
      return py.is_dict(found) ? found : {};
    } catch (e) {
      if (!S.is_error(e, [S.OSError, S.ValueError])) throw e;
      return {};
    }
  };
  deck._format_file = _format_file;

  /** The format's version (format/version.json, its one place): what this tool reads and writes. */
  deck.format_version = async () => str((await _format_file()).format || "1.0-draft");

  /** The major versions of the format this tool opens to change (format/version.json "reads"). */
  deck.format_reads = async () => {
    const reads = (await _format_file()).reads;
    // (`or`: an empty list is none)
    return (Array.isArray(reads) && reads.length ? reads : reads && !Array.isArray(reads) ? reads : [(await deck.format_version()).split(".")[0]]).map((major) => str(major));
  };

  /** Plain words when a library (the open one when none is given) is not in a format this tool changes, else "".
   *  Such a library is opened and nothing in it is written (format/SPEC.md §1): write_slide and save refuse, and so do
   *  the server's writes. An older one is not drawn as it was made, since only ./slide migrate knows the old form, and
   *  the sentence says so. Three cases: a formatVersion whose major version this tool does
   *  not know (a newer one); one older than the tool's (format 1, at 0.5's switch); and a library.json that does not
   *  say its format, which only a library older than formatVersion has. A folder without library.json (a library
   *  made by hand, the checks' own) is read as the tool's own version. */
  deck.format_unknown = async (home = null) => {
    const [kind, given] = await deck.format_age(home);
    const own = await deck.format_version();
    const migrate = `nothing in it is changed, and until it is brought to ${own} its slides are not shown as they were made and ` +
      `cannot be exported to PowerPoint or Beamer; bring it to ${own} with ` +
      "./slide migrate (in a copy of the tool made with git clone), then open it again";
    if (kind === "unsaid") return `this library's library.json does not say which slide-deck format it is in, so it is taken to be older than this tool's (${own}): ` + migrate;
    if (kind === "older") return `this library is in slide-deck format ${given}, older than this tool's (${own}): ` + migrate;
    if (kind === "newer") {
      return `this library is in slide-deck format ${given}, which this tool (format ${own}) does not know: ` +
        "it is open to read, present and export, and nothing in it is changed; open it with a newer " + S.PRODUCT + " to change it";
    }
    return "";
  };

  /** How a library's format stands to the tool's, with the formatVersion it gives: ["", given] when the tool
   *  changes it (its own major, or no library.json), "older", "unsaid" (a library.json without formatVersion) or
   *  "newer" (a major this tool does not know). format_unknown says it in words; the library page's badge in two. */
  deck.format_age = async (home = null) => {
    const path = py.path.join(home || deck.HOME, "library.json");
    const given = (await S.places.read_json(path, {}, true)).formatVersion;
    if (typeof given !== "string" || !given.trim()) return [await fs.isfile(path) ? "unsaid" : "", ""];
    const major = given.split(".")[0], mine = (await deck.format_version()).split(".")[0];
    if (/^\d+$/.test(major) && /^\d+$/.test(mine) && parseInt(major, 10) < parseInt(mine, 10)) return ["older", given];
    return [(await deck.format_reads()).includes(major) ? "" : "newer", given];
  };

  /** Why the open library is not written to, in plain words ("" when it is): the tool's own examples, or a format it does not know. */
  deck.readonly_said = async () => deck.examples_readonly() ? deck.READONLY_SAID : deck.format_unknown();

  /** The tool's version, from pyproject.toml (its one place), as semantic versioning writes it:
   *  "0.1.0.dev0" there is "0.1.0-dev" here. */
  deck.tool_version = async () => {
    let found = null;
    try {
      found = /^version\s*=\s*"([^"]+)"/m.exec(await fs.read_text(py.path.join(deck.ROOT, "pyproject.toml")));
    } catch (e) {
      if (!(e instanceof S.OSError)) throw e;
    }
    const raw = found ? found[1] : "0.0.0";
    return raw.replace(/\.dev\d*$/, "-dev");
  };

  deck.SERVING = { commit: "" };  // the commit the server was started at, in Python; nothing sets it here

  /** Which build the tool runs from, for a report of a problem. The hosted tool's folder is no git repository, so nothing of Python's
   *  "a20cc806 with changes, its server started at …": it is the id the hosted files were built with
   *  (self.SLIDE_BUILD.id, which build.js writes), else what a BUILD file in the tool's folder says; "" when nothing says. */
  deck.tool_build = async () => {
    const built = root.SLIDE_BUILD && root.SLIDE_BUILD.id;
    if (built) return str(built);
    try {
      return (await fs.read_text(py.path.join(deck.ROOT, "BUILD"))).trim().slice(0, 60);
    } catch (e) {
      if (!(e instanceof S.OSError)) throw e;
      return "";
    }
  };

  /** Whether the open library is one of its own (it has a library.json), not the demo that comes with the tool. */
  deck.is_library = async () => fs.isfile(py.path.join(deck.HOME, "library.json"));

  /** The tool is a git clone one may write to (its examples may be changed there). Never here: the tool's
   *  folder is the hosted files, which cannot be written (fs.js). */
  deck.tool_is_clone = () => false;

  /** The open library is the tool's own folder: its examples, shown and presented but never
   *  changed (2026-12-01, issue #1: a package with no library set served site-packages as the library).
   *  What the tool keeps for them (pictures, exports, recent steps) goes to the data folder. */
  deck.examples_readonly = () => deck.is_examples() && !deck.tool_is_clone();

  /** The open library's .cache/ (never in git); for the tool's examples, cache/ in the data folder. */
  deck.cache_dir = () => deck.examples_readonly() ? py.path.join(S.places.data_dir(), "cache") : py.path.join(deck.HOME, ".cache");

  deck.READONLY_SAID = "the examples that come with the installed tool are read only: make a library of your own first " +
    "(the welcome on the library page, or `slide-deck slide library init`), or copy them into one";

  deck.settings = async () => {
    const found = await S.places.read_json(py.path.join(deck.HOME, "library.json"), {}, true);
    const media = py.is_dict(found.media) ? found.media : {};
    const out = { ...deck.SETTINGS, ...found, media: { ...deck.SETTINGS.media, ...media } };
    const minutes = String((S.env || {}).SLIDE_DECK_MERGE_MINUTES || "").trim();
    if (minutes) {
      // float(): an error when it is not a number
      if (!/^[+-]?(\d+\.?\d*([eE][+-]?\d+)?|\.\d+([eE][+-]?\d+)?|inf|infinity|nan)$/i.test(minutes)) throw new S.ValueError(`could not convert string to float: '${(S.env || {}).SLIDE_DECK_MERGE_MINUTES}'`);
      out.merge_minutes = /^[+-]?inf/i.test(minutes) ? (minutes[0] === "-" ? -Infinity : Infinity) : /nan/i.test(minutes) ? NaN : Number(minutes);
    }
    return out;
  };

  /** One setting of the library's library.json (the history mode, say); the
   *  file is the library's own and its other keys stay as they are. */
  deck.set_setting = async (key, value) => {
    const path = py.path.join(deck.HOME, "library.json");
    // (A library without library.json is the tool's format: the file made here says so, or the library would be read-only.)
    const found = await fs.isfile(path) ? await S.places.read_json(path, {}, true) : { formatVersion: await deck.format_version() };
    found[key] = value;
    await S.places.write_atomic(path, py.json_dumps(found, { indent: 2, ensure_ascii: false }) + "\n");
    return path;
  };

  /** The library page's pictures of slides: a cache that pictures.js fills (see thumb_key). A library of its
   *  own keeps it in itself, where git ignores it; the demo library's is the tool's.
   *  Any other folder opened as the library (a check's copy, a folder without library.json) keeps its own too: in
   *  the tool's folder each server's tidy() removed the pictures of every other library. */
  deck.thumbnails_dir = () => {
    if (!deck.is_examples()) return py.path.join(deck.HOME, ".cache", "thumbnails");
    return deck.examples_readonly() ? py.path.join(S.places.data_dir(), "thumbnails") : py.path.join(deck.ROOT, "thumbnails");
  };

  /** The open library's own exports/ (which git ignores in a library; an export of a presentation goes to that
   *  presentation's exports/, presentation_exports), whatever folder is open: never the tool's for another folder.
   *  For the tool's examples, the data folder. */
  deck.exports_dir = () => deck.examples_readonly() ? py.path.join(S.places.data_dir(), "exports") : py.path.join(deck.HOME, "exports");

  deck.THUMB_SIZE = [480, 270];  // pixels; shown at 206x116, so it stays sharp on a dense screen
  deck.THUMB_VERSION = 2;  // raise it when the pictures are drawn differently

  deck.NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
  // One folder name of a slide's path: what a file manager may give it too (letters of any
  // language, digits, spaces, dots, dashes), but not starting with _ or . (those are skipped).
  // (Python's \w is any language's letters and digits, and _: [\p{L}\p{N}_] with the u flag here.)
  deck.SEGMENT = "[\\p{L}\\p{N}](?:[\\p{L}\\p{N}_ .-]*[\\p{L}\\p{N}_-])?";
  deck.SLIDE_FILE = "slide.html";
  // A slide's key, its path in slides/: the folders it is in (none: it stands directly in slides/), the slide's folder, slide.html.
  // (Not Python's, which wants a folder above the slide's: here a new slide is slides/<its id>/, README "Where the browser version differs".)
  deck.SLIDE = new RegExp(`^(?:${deck.SEGMENT}/)+slide\\.html$`, "u");
  // A folder in slides/: a topic, or a slide's folder.
  deck.FOLDER = new RegExp(`^(?:${deck.SEGMENT}/)*${deck.SEGMENT}$`, "u");
  // The layouts of theme/deck.css. A slide picks one as <section class="…">; plain needs none.
  deck.LAYOUTS = ["title", "plain", "section", "two-col", "statement", "blank"];  // the built-in ones

  /** Every layout there is: the tool's built-in ones and the library's own (looks.js). */
  deck.layout_names = async () => S.looks.names("layout");

  // A slide's own files are named relative to its folder in the attributes that load a file
  // (src, href, data-src, poster, reveal's data-background…) and in url(…) inside a tag (a style's, a
  // shape's picture fill, data-picture="url(photo.jpg)"). Only real
  // tags count: "&lt;img src=…&gt;" written as text in a slide is left alone. theme/deck.js reads
  // them the same way (sectionsOf), so what is found here is what is shown.
  // (These three change every match: the g flag. Use them with replace or matchAll, not with test.)
  deck.TAG = /<[A-Za-z][\p{L}\p{N}_:-]*(?:\s[^<>]*)?>/gu;
  deck.FILE_ATTRIBUTE = /(\s(?:src|href|data-src|poster|data-background|data-background-image|data-background-video)\s*=\s*)(["'])(.*?)\2/giu;
  deck.FILE_URL = /(url\(\s*)(["']?)([^"')]+)\2(\s*\))/giu;
  deck.NOT_RELATIVE = /^(?:[A-Za-z][A-Za-z0-9+.-]*:|[/#?{\\]|\s*$)/;

  /** The file a reference names in the slide's folder ("robot.svg", "data/runs.csv"), or null
   *  for an address, an anchor, an absolute path or one that leaves the folder. */
  deck.relative_file = (value) => {
    value = py.html_unescape(value || "").split("#")[0].split("?")[0].trim();
    if (!value || deck.NOT_RELATIVE.test(value)) return null;
    const parts = value.split("/").filter((part) => part !== "" && part !== ".");
    if (!parts.length || parts.includes("..") || parts[parts.length - 1] === deck.SLIDE_FILE) return null;
    return parts.map((part) => py.unquote(part)).join("/");
  };

  /** The slide's text with every reference to a file of its own given to `change(written,
   *  file)`, which returns what to write instead (or null, or nothing, to leave it). `change` cannot wait
   *  for a file: what it needs is gathered before. */
  deck.rewrite_files = (text, change) => {
    const tag = (whole) => {
      const attribute = (all, lead, quote, written) => {
        const found = deck.relative_file(written);
        const made = found ? change(written, found) : null;
        return made == null ? all : `${lead}${quote}${made}${quote}`;
      };
      const url = (all, lead, quote, written, tail) => {
        const found = deck.relative_file(written);
        const made = found ? change(written, found) : null;
        return made == null ? all : `${lead}${quote}${made}${quote}${tail}`;
      };
      return whole.replace(deck.FILE_ATTRIBUTE, attribute).replace(deck.FILE_URL, url);
    };
    return text.replace(deck.TAG, tag);
  };

  /** The files of its own folder a slide's text names, sorted. */
  deck.files_of = (text) => {
    const found = new Set();
    deck.rewrite_files(text, (written, file) => { found.add(file); });
    return py.sorted(found);
  };

  // The keys of a presentation file in the order they are written; any other key is kept, after these.
  deck.KEYS = ["id", "title", "meta", "theme", "size", "footer", "header", "transition", "reveal", "archived"];
  // A presentation's slide size ("size" in its file; format/SPEC.md): its name, then the slide's width and height in
  // px. The height is always 720, so a text size and a theme mean the same at every size; 16:9 is the default and is
  // never written. app/core/core.js's SIZES says the same for the pages (sizes-check compares them).
  deck.SIZES = { "16:9": [1280, 720], "4:3": [960, 720], "16:10": [1152, 720], "a4": [1018, 720] };
  deck.SIZE_WORDS = { "16:9": "Widescreen (16:9)", "4:3": "Standard (4:3)", "16:10": "16:10", "a4": "A4 paper, landscape" };
  // A size of one's own ("1080x1920": its width and height in px, 96 an inch as PowerPoint counts them): each side 96 to
  // 5376 px (1 to 56 inches, PowerPoint's least and most), the longer at most 4 times the shorter (32:9 fits). It is
  // drawn 720 px high like the others, as wide as its proportions make it (a text size means the same at every size);
  // its width and height are what an export to PowerPoint makes the page. core.js CUSTOM and format/validate.py say the
  // same (sizes-check compares them).
  deck.CUSTOM = { least: 96, most: 5376, ratio: 4 };
  deck.CUSTOM_NAME = /^([1-9][0-9]{1,3})x([1-9][0-9]{1,3})$/;
  deck.SIDE = 1280;  // the width a box placed in px is written for when its slide's width is not known (16:9's)

  /** A size of one's own's width and height in px ("1080x1920" → [1080, 1920]), or null: a preset, or out of bounds. */
  deck.custom_size = (name) => {
    const m = typeof name === "string" ? deck.CUSTOM_NAME.exec(name) : null;
    if (!m) return null;
    const w = parseInt(m[1], 10), h = parseInt(m[2], 10);
    const fits = [w, h].every((v) => deck.CUSTOM.least <= v && v <= deck.CUSTOM.most) && Math.max(w, h) <= deck.CUSTOM.ratio * Math.min(w, h);
    return fits ? [w, h] : null;
  };

  /** A presentation's slide size from its "size" (or a bundle's): [name, width, height] as drawn, 720 high; 16:9 for
   *  none or one unknown. */
  deck.slide_size = (value) => {
    const name = py.is_dict(value) ? value.size : value;
    if (typeof name === "string" && Object.hasOwn(deck.SIZES, name)) return [name, ...deck.SIZES[name]];
    const own = deck.custom_size(name);
    return own ? [name, round(720 * own[0] / own[1]), 720] : ["16:9", ...deck.SIZES["16:9"]];
  };

  /** A size in plain words: the preset's ("Standard (4:3)"), or "1080 × 1920" for a size of one's own. */
  deck.size_words = (name) => {
    const own = deck.custom_size(name);
    return own ? `${own[0]} × ${own[1]}` : typeof name === "string" && Object.hasOwn(deck.SIZE_WORDS, name) ? deck.SIZE_WORDS[name] : deck.SIZE_WORDS["16:9"];
  };

  /** The size of the tool's nearest to a slide of these proportions: [name, width, height, whether it is the same
   *  within 1 %]. */
  deck.nearest_size = (width, height) => {
    const shape = divide(width, height);
    let name = null, least = Infinity;
    for (const k of Object.keys(deck.SIZES)) {  // min(): the first of the nearest
      const far = Math.abs(deck.SIZES[k][0] / deck.SIZES[k][1] - shape);
      if (name === null || far < least) [name, least] = [k, far];
    }
    if (shape === 0) throw new ZeroDivisionError("float division by zero");
    const same = Math.abs(deck.SIZES[name][0] / deck.SIZES[name][1] / shape - 1) <= 0.01 || (name === "a4" && Math.abs(shape - 1.444) <= 0.01);
    return [name, ...deck.SIZES[name], same];
  };

  /** The size a slide of this width and height (px, 96 an inch) is written as: a preset of the same proportions
   *  within 1 % ("4:3"), else one of its own ("1080x1920") within CUSTOM's bounds; null beyond them. An import keeps
   *  a file's size so; the Slide size dialog says the same of what is typed. */
  deck.size_for = (width, height) => {
    const found = deck.nearest_size(width, height);
    if (found[3]) return found[0];
    const own = `${round(width)}x${round(height)}`;
    return deck.custom_size(own) ? own : null;
  };

  deck.MAX_SLIDE = 1024 * 1024;
  deck.MAX_ASSET = 100 * 1024 * 1024;
  // Sounds (<audio>): their types said here once, as not every platform's table knows them (the server, an export).
  deck.SOUNDS = { ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".wav": "audio/wav", ".ogg": "audio/ogg", ".oga": "audio/ogg",
    ".opus": "audio/ogg", ".aac": "audio/aac", ".flac": "audio/flac" };
  deck.ASSET_KINDS = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".svg", ".mp4", ".webm", ...Object.keys(deck.SOUNDS)];
  // mimetypes.add_type(type, ext) for each of them: py.guess_type answers with these from here on, as Python's
  // table did once deck.py was read (py is server.js's, which every file may read while it loads).
  {
    const guess = py.guess_type;
    py.guess_type = (name) => {
      const end = String(name).slice(String(name).lastIndexOf(".")).toLowerCase();
      return Object.hasOwn(deck.SOUNDS, end) ? deck.SOUNDS[end] : guess(name);
    };
  }

  /** A mistake the person can fix; the message is shown as is. (server.js's, so that every file has it.) */
  deck.DeckError = S.DeckError;

  /** A file was changed on disk after the page opened it (in a text editor, by git, in another
   *  window): it is not written over without being asked. `theirs` is what the file holds now. */
  deck.Changed = class Changed extends S.DeckError {
    constructor(what, theirs = null) {
      super(`${what} was changed on disk after it was opened here (in a text editor, by git, or in another window)`);
      this.theirs = theirs;
    }
  };

  /** Why nothing may be written and recorded now: a merge, rebase, cherry-pick, revert or bisect
   *  is going on in the repository at `where`, which is someone's work half done. "" when none is.
   *  (Nothing here starts one; real git may have left one in a library it was used on.) */
  deck.git_busy = async (where) => {
    const top = await deck.top_of(where);
    if (!top) return "";
    for (const [marker, what] of [["MERGE_HEAD", "a merge"], ["rebase-merge", "a rebase"], ["rebase-apply", "a rebase"], ["CHERRY_PICK_HEAD", "a cherry-pick"],
      ["REVERT_HEAD", "a revert"], ["BISECT_LOG", "a bisect"]]) {
      const [found, said] = await deck.git(top, "rev-parse", "--git-path", marker);
      const path = found && !py.path.isabs(String(said).trim()) ? py.path.join(top, String(said).trim()) : String(said).trim();
      if (found && await fs.exists(path)) return `${what} is in progress in ${top}; finish it with git (git status says how), then save again. Nothing was written.`;
    }
    return "";
  };

  /** What a presentation file holds now, in short: the editor sends back the stamp of the file it
   *  read, and a file that has changed since is not written over without asking. */
  deck.file_stamp = async (name) => (await py.sha1(await fs.read(await deck.presentation_path(name)))).slice(0, 16);

  /** A save was asked for a slide that other presentations use too, without saying that all of them are meant. */
  deck.Shared = class Shared extends S.DeckError {
    constructor(users) {
      super("this slide is used in other presentations too");
      this.users = users;
    }
  };

  deck.slides_dir = () => py.path.join(deck.HOME, "slides");

  deck.presentations_dir = () => py.path.join(deck.HOME, "presentations");

  // ---------------------------------------------------------------- presentations: reading and writing

  // A presentation is a folder since 2026-12-01: presentations/<name>/presentation.json, with its
  // brief.md and its own files beside it, and exports/ (git-ignored) for its exported copy. Its id,
  // two words as a slide's ("id": "brave-lynx" in the file), is what everything else names it by,
  // so the folder can be renamed or moved by hand without breaking anything. The earlier form, one
  // file presentations/<name>.json with <name>.brief.md, is not read.
  deck.PRES_FILE = "presentation.json";
  deck.BRIEF_FILE = "brief.md";
  // What presentation_index found, with fs.generation and the library it was found at (Python: for a second).
  const _PRES = deck._PRES = { generation: -1, home: null, ids: {}, of: {} };

  /** Whether a library's folder is a link, or reaches outside the folder that holds it: then it is not the
   *  library's, and nothing writes or deletes through it. There are no links in the browser's files (fs.js): never. */
  deck.linked = (folder) => false;  // eslint-disable-line no-unused-vars

  /** The folders of <root>/presentations that hold a presentation.json, sorted, whatever their names; a
   *  linked folder is not one of them (linked). */
  deck.presentation_folders = async (root_) => {
    const there = py.path.join(root_, "presentations"), out = [];
    for (const f of await fs.isdir(there) ? await fs.listdir(there) : []) {
      if (await fs.isfile(py.path.join(there, f, deck.PRES_FILE)) && !deck.linked(py.path.join(there, f))) out.push(f);
    }
    return py.sorted(out);
  };

  deck.names = async () => (await deck.presentation_folders(deck.HOME)).filter((f) => deck.NAME.test(f));

  /** [name, its manifest] of every presentation of the library, in order; one that does not load is passed over.
   *  (A generator in Python: a list here.) */
  deck.manifests = async () => {
    const out = [];
    for (const name of await deck.names()) {
      let manifest;
      try {
        manifest = await deck.load(name);
      } catch (e) {
        if (!(e instanceof S.DeckError)) throw e;
        continue;
      }
      out.push([name, manifest]);
    }
    return out;
  };

  /** The presentation's file, by its name (its folder) or its id. */
  deck.presentation_path = async (name) => {
    name = await deck.name_of(name);
    if (!deck.NAME.test(name || "")) throw new S.DeckError(`'${name}' is not a presentation name (letters, digits, - and _)`);
    const folder = py.path.join(deck.presentations_dir(), name);
    if (await fs.exists(folder) && deck.linked(folder)) throw new S.DeckError(`presentations/${name} is a link to another folder: the library does not read or write through it`);
    return py.path.join(folder, deck.PRES_FILE);
  };

  /** The presentation's own folder. */
  deck.presentation_dir = async (name) => py.path.dirname(await deck.presentation_path(name));

  deck.brief_path = async (name) => py.path.join(await deck.presentation_dir(name), deck.BRIEF_FILE);

  /** {ids: {id: name}, of: {name: id}} of the library's presentations, read again after any write
   *  (fs.generation; Python: each second). Two presentations with one id (a copy made by hand, a merge): the
   *  newer gets a fresh id, written into its file, with a notice; the older keeps it. */
  deck.presentation_index = async () => {
    if (_PRES.home === deck.HOME && _PRES.generation === fs.generation) return _PRES;
    const found = {}, of = {};
    const there = deck.presentations_dir();
    const listed = [];
    for (const name of await deck.names()) {
      const path = py.path.join(there, name, deck.PRES_FILE);
      listed.push([name, path, await fs.getmtime(path)]);  // (the key of the sort, read before it)
    }
    for (const [own, path] of py.sorted(listed, (item) => item[2])) {
      let given = null;
      try {
        const read = py.json_loads(await fs.read_text(path));
        given = py.is_dict(read) ? read.id : null;  // (.get on what is not an object: AttributeError, caught)
      } catch (e) {
        if (!S.is_error(e, [S.OSError, S.ValueError])) throw e;
      }
      if (typeof given === "string" && S.ids.valid(given) && !Object.hasOwn(found, given)) {
        found[given] = own; of[own] = given;
      } else if (typeof given === "string" && Object.hasOwn(found, given) && found[given] !== own && !(await deck.format_unknown())) {
        const fresh = S.ids.fresh(new Set([...Object.keys(found), ...keys_of((await deck.index(false)).ids)]));
        try {
          const manifest = py.json_loads(await fs.read_text(path));
          manifest.id = fresh;
          await S.places.write_atomic(path, deck.dumps(manifest));
          found[fresh] = own; of[own] = fresh;
          await deck.notice(`The presentations ${found[given]} and ${own} had the same id, ${given}; ${own} (the newer) is ${fresh} now.`);
        } catch (e) {
          if (!S.is_error(e, [S.OSError, S.ValueError])) throw e;
        }
      }
    }
    Object.assign(_PRES, { generation: fs.generation, home: deck.HOME, ids: found, of });
    return _PRES;
  };

  /** A presentation's name (its folder) from its name or its id; unchanged when neither. */
  deck.name_of = async (given) => {
    given = given ? str(given) : "";
    const there = deck.presentations_dir();
    if (deck.NAME.test(given) && await fs.isfile(py.path.join(there, given, deck.PRES_FILE))) return given;
    if (S.ids.valid(given)) {
      const known = (await deck.presentation_index()).ids;
      return Object.hasOwn(known, given) ? known[given] : given;
    }
    return given;
  };

  /** presentations/<name>/exports/, where Export keeps its copies; for the tool's examples,
   *  which are never written to, exports/<name>/ in the data folder. */
  deck.presentation_exports = async (name) => deck.examples_readonly() ? py.path.join(S.places.data_dir(), "exports", name) : py.path.join(await deck.presentation_dir(name), "exports");

  /** The presentation's own copies in its exports/ (one HTML, one PDF at most), newest first:
   *  [{"file", "path", "time", "notes", "pdf"}]. */
  deck.latest_export = async (name) => {
    const there = await deck.presentation_exports(name);
    const found = [];
    for (const file of there && await fs.isdir(there) ? await fs.listdir(there) : []) {
      if ((file.endsWith(".html") || file.endsWith(".pdf")) && !file.startsWith(".")) {
        const path = py.path.join(there, file);
        found.push({ file, path, time: await fs.getmtime(path), notes: file.includes("(with notes)"), pdf: file.endsWith(".pdf") });
      }
    }
    return py.sorted(found, (e) => -e.time);
  };

  /** The presentation's id (its name when it has none yet: before the migration). */
  deck.presentation_id = async (name) => {
    const own = await deck.name_of(name), of = (await deck.presentation_index()).of;
    return (Object.hasOwn(of, own) ? of[own] : "") || own;
  };

  /** The presentation file as it is written, with its outline brought to one form. */
  deck.load = async (name) => {
    const path = await deck.presentation_path(name);
    if (!(await fs.isfile(path))) throw new S.DeckError(`no presentation '${name}' (there is: ${(await deck.names()).join(", ") || "none yet"})`);
    const text = await fs.read_text(path);
    let manifest;
    try {
      manifest = py.json_loads(text);
    } catch (e) {
      if (!(e instanceof S.ValueError)) throw e;
      // (what follows the colon is the browser's sentence about the fault, not Python's)
      throw new S.DeckError(`presentations/${name}.json does not parse: ${e.message}`);
    }
    if (!py.is_dict(manifest)) throw new S.DeckError(`presentations/${name}.json must be an object`);
    manifest.outline = await deck.tidy_outline(manifest.outline, name, true);
    return manifest;
  };

  /** What an outline item may name a slide by, in the form kept in memory: a slide's key when
   *  the library has it ("robots/gripper/slide.html"), else the id as written (a missing slide).
   *  The file names slides by id; a key and a slide's folder are read too (an outline typed by
   *  hand) and written back as ids by save(). */
  deck.reference_of = async (given) => {
    given = given.trim();
    if (S.ids.valid(given)) {
      let found = lookup((await deck.index()).ids, given);
      if (found === undefined && deck._INDEX && py.time() - deck._INDEX.at > 0.01) {
        // An id the index has not seen may be a slide made a moment ago (by hand, by another
        // program): the library is looked at afresh once before the slide is called missing.
        // (deck-read.js's _INDEX: "at" 0 says it is stale, and index() sets it to the time it was made.)
        deck._INDEX.at = 0;
        found = lookup((await deck.index()).ids, given);
      }
      return found || given;
    }
    if (deck.SLIDE.test(given)) return given;
    if (deck.FOLDER.test(given) && await fs.isfile(py.path.join(deck.slides_dir(), given, deck.SLIDE_FILE))) return given + "/" + deck.SLIDE_FILE;
    return null;
  };

  /** Whether an outline's reference names no slide the library has (an unknown id, a path that is gone). */
  deck.is_missing = async (reference) => !(deck.SLIDE.test(reference) && await fs.isfile(py.path.join(deck.slides_dir(), reference)));

  /** An outline in its one form: slide references as {"slide": key or unknown id, …} (see
   *  reference_of) and sections as {"chapter": title, "items": [ … ]} in memory. The file says
   *  {"section": title, …} (PowerPoint's and Google Slides' word, 2026-12-01), and only that: with
   *  `file` (the outline as load() reads it) a "chapter" is refused. An outline sent in memory (the
   *  editor's, a copy's) may say either. A bare string is read as a slide reference. Whatever else
   *  an item holds is kept. DeckError for what is neither. */
  deck.tidy_outline = async (outline, name = "the presentation", file = false) => {
    if (outline == null) return [];
    if (!Array.isArray(outline)) throw new S.DeckError(`the outline of ${name} must be a list`);
    const keys = file ? ["section"] : ["section", "chapter"];
    const out = [];
    for (let item of outline) {
      if (typeof item === "string") item = { slide: item };
      if (py.is_dict(item) && typeof item.slide === "string") {
        const reference = await deck.reference_of(item.slide);
        if (reference === null) throw new S.DeckError(`'${item.slide}' is not a slide's id (two words, as quiet-otter)`);
        out.push({ slide: reference, ...Object.fromEntries(Object.entries(item).filter(([k, v]) => k !== "slide" && !(k === "hidden" && v !== true))) });
      } else if (py.is_dict(item) && keys.some((k) => k in item)) {
        const said = "section" in item ? item.section : item.chapter;
        // (`or ""`: nothing, 0, false and an empty list or dict are no title)
        const empty = said == null || said === false || said === 0 || said === "" || (typeof said === "object" && !Object.keys(said).length);
        const title = empty ? "" : str(said).split(/\s+/).filter(Boolean).join(" ");
        if (!title) throw new S.DeckError(`a section of ${name} has no title`);
        out.push({ chapter: title, ...without(item, ["section", "chapter", "items"]), items: await deck.tidy_outline(item.items, name, file) });
      } else if (file && py.is_dict(item) && "chapter" in item) {
        throw new S.DeckError(`the outline of ${name} has a section written {"chapter": …}, the name before 2026-12-01, which is not read: write {"section": …}`);
      } else {
        throw new S.DeckError(`the outline of ${name} holds something that is neither a slide nor a section: ${py.json_dumps(item).slice(0, 80)}`);
      }
    }
    return out;
  };

  /** A presentation file's text, written to be read and changed by hand: two spaces of
   *  indentation, the known keys in a fixed order, and in the outline one slide per line. */
  deck.dumps = (manifest) => {
    const value = (v) => py.json_dumps(v, { indent: 2, ensure_ascii: false }).replace(/\n/g, "\n  ");

    const items = (listed, depth) => {
      const lines = [], pad = "  ".repeat(depth);
      listed.forEach((item, i) => {
        const comma = i < listed.length - 1 ? "," : "";
        if (py.is_dict(item) && ("section" in item || "chapter" in item)) {
          const head = py.json_dumps(without(item, ["items"]), { ensure_ascii: false }).slice(0, -1);
          const inner = items(Array.isArray(item.items) ? item.items : [], depth + 1);
          lines.push(`${pad}${head}, "items": [` + (inner.length ? "" : "]}" + comma));
          if (inner.length) lines.push(...inner, `${pad}]}${comma}`);
        } else {
          lines.push(pad + py.json_dumps(item, { ensure_ascii: false }) + comma);
        }
      });
      return lines;
    };

    const keys = [...deck.KEYS.filter((k) => Object.hasOwn(manifest, k) && manifest[k] !== undefined),
      ...Object.keys(manifest).filter((k) => !deck.KEYS.includes(k) && k !== "outline" && manifest[k] !== undefined)];
    const lines = keys.map((k) => `  ${py.json_dumps(k)}: ${value(manifest[k])},`);
    const outline = items(Array.isArray(manifest.outline) ? manifest.outline : [], 2);
    lines.push('  "outline": [' + (outline.length ? "" : "]"));
    if (outline.length) lines.push(...outline, "  ]");
    return "{\n" + lines.join("\n") + "\n}\n";
  };

  /** The outline as the file has it: every slide named by its id (a missing one as it was
   *  written), every section as {"section": title, …}. A slide written a moment ago without an id
   *  (the index has not seen it yet) gets one first: the library is read again, which gives it one. */
  deck.by_id = async (outline) => {
    let known = (await deck.index()).of;
    let unseen = false;  // (any(…): the files are asked one by one, since a test in `some` cannot wait)
    for (const e of deck.walk(outline)) {
      if (deck.SLIDE.test(e.slide) && lookup(known, e.slide) === undefined && await fs.isfile(py.path.join(deck.slides_dir(), e.slide))) { unseen = true; break; }
    }
    if (unseen) {
      if (deck._INDEX) deck._INDEX.at = 0;
      known = (await deck.index()).of;
    }
    const out = [];
    for (const item of outline) {
      if ("chapter" in item) {
        out.push({ section: item.chapter, ...without(item, ["chapter", "items"]), items: await deck.by_id(item.items || []) });
      } else {
        const id = lookup(known, item.slide);
        out.push({ ...item, slide: id === undefined ? item.slide : id });
      }
    }
    return out;
  };

  /** Writes the presentation file, naming every slide by its id. Returns its path, for the
   *  commit that records it. */
  deck.save = async (name, manifest) => {
    const refused = await deck.format_unknown();  // (a library of a format this tool does not know is not written to: SPEC §1)
    if (refused) throw new S.DeckError(refused);
    manifest = { ...manifest, outline: await deck.by_id(await deck.tidy_outline(manifest.outline, name)) };
    const path = await deck.presentation_path(name);
    // Every presentation the tool writes has an id (the format requires one): one written before
    // without it gets a fresh one now, never another's.
    if (!(typeof manifest.id === "string" && S.ids.valid(manifest.id))) {
      const others = Object.fromEntries(Object.entries((await deck.presentation_index()).ids).filter(([, v]) => v !== name));
      const of = (await deck.presentation_index()).of;
      const made = Object.hasOwn(of, name) ? of[name] : null;
      const id = made && !Object.hasOwn(others, made) ? made : S.ids.fresh(new Set([...Object.keys(others), ...keys_of((await deck.index(false)).ids)]));
      manifest = { id, ...without(manifest, ["id"]) };
    }
    if (deck.pin_sizes) await deck.pin_sizes(name, manifest);  // (slides it newly shows at another shape keep the size they were made for: deck-write.js)
    await fs.makedirs(py.path.dirname(path));
    await S.places.write_atomic(path, deck.dumps(manifest));
    _PRES.generation = -1;
    return path;
  };

  /** Every slide reference of an outline, in order. A slide may be named more than once: each
   *  reference is an occurrence of it, with its own place and its own "hidden" and "transition",
   *  while the slide's content, notes and history are the one file's. An occurrence is told
   *  from another by its place in this order. {"slide", "item" (the reference itself),
   *  "chapters" (the titles of the chapters it is in, outermost first), "keys" (those chapters'
   *  places, as "2" or "2.0": the place among the items of each level)}. (A generator in Python: a list here.) */
  deck.walk = (outline, chapters = [], keys = []) => {
    const out = [];
    outline.forEach((item, i) => {
      if ("chapter" in item || "section" in item) {  // (a raw outline, as the file has it, says "section")
        out.push(...deck.walk(item.items || [], [...chapters, "chapter" in item ? item.chapter : item.section], [...keys, keys.length ? keys[keys.length - 1] + "." + i : String(i)]));
      } else {
        out.push({ slide: item.slide, item, chapters: [...chapters], keys: [...keys] });
      }
    });
    return out;
  };

  /** The slides a presentation shows, in order (see walk); without `everything`, not the hidden ones. */
  deck.entries = async (name, manifest = null, everything = true) => {
    manifest = manifest && Object.keys(manifest).length ? manifest : await deck.load(name);
    return deck.walk(manifest.outline).filter((e) => everything || !e.item.hidden);
  };

  deck.slide_files = async (name, everything = true) => (await deck.entries(name, null, everything)).map((e) => e.slide);

  // ---------------------------------------------------------------- slides: the library

  /** A slide's key from any way of naming it: its key, its folder ("robots/gripper") or its id.
   *  Unchanged when it names no slide. */
  deck.key_of = async (slide) => {
    if (typeof slide !== "string") return slide;
    slide = slide.trim();
    if (slide.startsWith("slides/")) slide = slide.slice("slides/".length);
    if (deck.SLIDE.test(slide)) return deck.moved_key(slide);
    const found = slide ? await deck.reference_of(slide) : null;
    return found && deck.SLIDE.test(found) ? found : slide;
  };

  /** (here) A key whose slide has moved to another folder since a page read it (the library page's Move to folder…,
   *  a folder renamed): a slide's folder is its id (SPEC §1), so the key it has now is found by that id and an open
   *  page goes on saving and showing it. Any other key comes back as it is. (Not while the index is being made:
   *  the scan names slides by the keys it has just found.) */
  deck.moved_key = async (slide) => {
    const known = deck._INDEX && deck._INDEX.of;
    if ((known && Object.hasOwn(known, slide)) || (deck._scanning && deck._scanning())) return slide;
    const parts = slide.split("/"), id = parts[parts.length - 2];
    if (!S.ids.valid(id) || await fs.isfile(py.path.join(deck.slides_dir(), slide))) return slide;
    const found = lookup((await deck.index()).ids, id);
    return found && found !== slide ? found : slide;
  };

  /** The file of a slide of the library (its slide.html); anything that is not a slide in slides/ is refused. */
  deck.slide_path = async (slide, must_exist = true) => {
    slide = await deck.key_of(slide);
    if (typeof slide !== "string" || !deck.SLIDE.test(slide)) throw new S.DeckError(`'${str(slide)}' is not a slide (its id, or its folder in slides/)`);
    const base = py.path.normpath(deck.slides_dir());
    const path = py.path.normpath(py.path.join(base, slide));
    if (!path.startsWith(base + "/") || (must_exist && !(await fs.isfile(path)))) throw new S.DeckError(`there is no slide '${slide}' in slides/`);
    return path;
  };

  /** A slide's folder in slides/: 'robots/gripper' for 'robots/gripper/slide.html'. Its own files are in it. */
  deck.folder_of = async (slide) => {
    const key = await deck.key_of(slide), end = "/" + deck.SLIDE_FILE;
    return key.endsWith(end) ? key.slice(0, -end.length) : key;
  };

  /** The topic a slide is in: 'robots' for 'robots/gripper/slide.html' (the folder its folder is in); '' for a
   *  slide that stands directly in slides/ ('quiet-otter/slide.html'), which is in no folder. */
  deck.topic_of = async (slide) => {
    const folder = await deck.folder_of(slide), cut = folder.lastIndexOf("/");
    return cut < 0 ? "" : folder.slice(0, cut);
  };

  /** The absolute folder of a slide, where its own files are. */
  deck.slide_dir = async (slide) => py.path.dirname(await deck.slide_path(slide, false));

  /** Every slide of the library, by key, in order: every folder that holds a slide.html. A
   *  slide's folder is its own, so nothing below it is looked at; folders starting with _ or . are skipped. */
  deck.all_slides = async () => py.sorted((await deck.slide_folders(deck.slides_dir())).map(([key]) => key).filter((key) => deck.SLIDE.test(key)));

  /** [key, folder] of every slide under `base` (a library's slides/), in the order of a walk:
   *  every folder that holds a slide.html, directly in slides/ or inside folders (Python: at least two deep),
   *  nothing below it looked at; folders starting with _ or . skipped. `topics`: only these topics
   *  (a list or a Set). (A generator over os.walk in Python: a list here, and the walk is its own, since
   *  whether a folder's folders are gone into is known only once its files are seen.) */
  deck.slide_folders = async (base, topics = null) => {
    const out = [];
    const only = topics == null ? null : new Set(topics);
    const visit = async (where, relative) => {
      let found;
      try {
        found = await fs.scandir(where);
      } catch (e) {
        if (!(e instanceof S.OSError)) throw e;
        return;  // (os.walk passes over what it cannot list)
      }
      if (relative !== "." && found.some((e) => e.is_file && e.name === deck.SLIDE_FILE)) {
        out.push([relative + "/" + deck.SLIDE_FILE, where]);
        return;
      }
      const dirs = py.sorted(found.filter((e) => e.is_dir && !e.name.startsWith("_") && !e.name.startsWith(".") && (only === null || relative !== "." || only.has(e.name))).map((e) => e.name));
      for (const d of dirs) await visit(py.path.join(where, d), relative === "." ? d : relative + "/" + d);
    };
    await visit(py.path.normpath(base), ".");
    return out;
  };

  // A slide's own picture, in its folder and in git, so that a fresh clone has pictures and a slide
  // no talk shows has one too (pictures.js draws it a moment after a save).
  // PNG, since that is what the headless browser writes without a converter.
  deck.THUMB_FILE = "thumbnail.png";

  deck.thumbnail_path = async (slide) => {
    if (deck.examples_readonly()) {  // (the tool's examples: their pictures in the data folder, by folder)
      return py.path.join(S.places.data_dir(), "slide-pictures", ...(await deck.folder_of(slide)).split("/"), deck.THUMB_FILE);
    }
    return py.path.join(await deck.slide_dir(slide), deck.THUMB_FILE);
  };

  /** The theme a slide's own picture is drawn in: that of the talk it was last shown or edited
   *  in (`talk`, when the editor saved it there), else of the talk naming it whose slides changed
   *  last, else the built-in generic theme, neutral, for a slide no talk shows. */
  deck.thumbnail_theme = async (slide, talk = null) => {
    slide = await deck.key_of(slide);
    const users = (await deck.users_of(slide)).map((use) => use.talk);
    if (talk && !users.includes(talk)) talk = null;
    if (!talk && users.length) {
      // max(): the first of the greatest; the keys are read before, since a comparison cannot wait
      let best = null;
      for (const name of new Set(users)) {
        const key = [await deck.latest_change(name), name];
        if (best === null || py.cmp(key, best) > 0) best = key;
      }
      talk = best[1];
    }
    return talk ? deck.picture_theme(talk) : "generic";
  };

  /** The theme a talk's slides are drawn in for their own pictures (thumbnail_theme). */
  deck.picture_theme = async (talk) => {
    try {
      const theme = await deck._talk_theme((await deck.load(talk)).theme);
      const said = (theme || {}).name;
      const name = said ? str(said) : "";
      if (/^[a-z0-9-]+$/.test(name) && name !== "neutral") return name;
    } catch (e) {
      if (!(e instanceof S.DeckError)) throw e;
    }
    return "generic";
  };

  /** A slide's own picture as a version stamp (its file's time in ms), or null when there is none.
   *  A page shows the one there is, even a moment old (it is drawn again in the background after a
   *  change, and the next listing names the new one); with `fresh`, one older than the slide's file
   *  counts as none (what the background drawer looks for). */
  deck.own_picture = async (slide, fresh = false) => {
    // (Where the page draws the pictures (pictures.RENDER.page) one older than its slide always counts as none:
    // nothing draws it again in the background, and the page that is told of none draws it.)
    if (S.pictures && S.pictures.RENDER.page && S.pictures.RENDER.possible === false) fresh = true;
    try {
      const picture = await fs.getmtime(await deck.thumbnail_path(slide));
      return fresh && picture < await fs.getmtime(await deck.slide_path(slide)) ? null : Math.trunc(picture * 1000);
    } catch (e) {
      if (!S.is_error(e, [S.OSError, S.DeckError])) throw e;
      return null;
    }
  };

  /** What stands in a talk for a slide it names and the library does not have. */
  deck.missing_text = (reference) => '<section class="missing-slide">\n  <h2>Missing slide</h2>\n' +
    `  <p>This presentation names the slide <code>${py.html_escape(str(reference))}</code>, which is not in the library.</p>\n` +
    "  <p>Open the presentation in the editor to link it to a slide of the library again.</p>\n</section>\n";

  /** A slide's text; for a reference to a slide that is not there, a slide that says so. */
  deck.read_slide = async (slide) => {
    let path;
    try {
      path = await deck.slide_path(slide);
    } catch (e) {
      if (!(e instanceof S.DeckError)) throw e;
      return deck.missing_text(slide);
    }
    // (Python read the file as text, where a line's end written \r\n or \r is read as \n.)
    return (await fs.read_text(path)).replace(/\r\n?/g, "\n");
  };

  /** A slide's name: the name of its folder ('gripper'); for a missing slide, how the talk names it. */
  deck.slug_of = async (slide) => {
    if (!deck.SLIDE.test(str(slide))) {
      const last = str(slide).slice(str(slide).lastIndexOf("/") + 1);
      return py.path.splitext(last)[0] || "slide";
    }
    const folder = await deck.folder_of(slide);
    return folder.slice(folder.lastIndexOf("/") + 1) || "slide";
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over (of this part of deck.py): the `if __name__ == "__main__"` start of the command line;
// PLAYWRIGHT (the pin the browser checks run with: only the checks use it); what tool_build said of a git clone
// (no git: it gives the build's id). linked() and tool_is_clone() are kept and always answer false.
