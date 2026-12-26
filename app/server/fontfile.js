// format/fontfile.py carried over. The format's own reader of font files: what family, weight and style a file in
// a library's fonts/ folder is.
//
//     await read(path)        -> {"family", "weight", "style", "embedding", "file"} or null when it is not a font file
//     await in_folder(folder) -> every font file of the folder, read (a file that is none left out)
//     await sfnt(path)        -> [the plain TrueType/OpenType bytes, {tag: table}] of a .ttf, .otf or .woff; [null, {}] else
//     kind(data)              -> "woff2", "woff", "sfnt" for a font file's bytes whose header is whole; null else
//     families(text)          -> the family names of a CSS font list ("Carlito, \"Open Sans\", sans-serif" -> [...])
//     key(name)               -> a family's name as names are matched: "Open Sans", "OpenSans" and "open-sans" alike
//
// A .ttf, .otf or .woff file says its family in its name table (the typographic family where it has one), its weight
// and style in its OS/2 table, and whether its licence lets it be embedded in a document (fsType). A .woff2 file's
// tables are Brotli-compressed, which Python's standard library could not read (and a browser gives a script no
// Brotli either): its name says them, as such files are usually named, Family-Style.woff2 ("Carlito-BoldItalic.woff2").
// A .woff file's tables are zlib-compressed: the platform's DecompressionStream("deflate") unpacks them.
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const fontfile = S.fontfile = S.fontfile || {};

  const FILES = fontfile.FILES = [".woff2", ".woff", ".ttf", ".otf"];
  // The words a file name ends in for its style: weight and whether it is italic.
  const WEIGHTS = fontfile.WEIGHTS = { thin: 100, hairline: 100, extralight: 200, ultralight: 200, light: 300, regular: 400, normal: 400, book: 400,
    medium: 500, semibold: 600, demibold: 600, bold: 700, extrabold: 800, ultrabold: 800, black: 900, heavy: 900 };
  const GENERIC = fontfile.GENERIC = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-serif", "ui-sans-serif", "ui-monospace", "ui-rounded",
    "math", "emoji", "fangsong", "-apple-system", "blinkmacsystemfont"]);
  const _CACHE = fontfile._CACHE = new Map();  // path → [fs.generation it was read at, what was found]

  // Python's whitespace (str.strip(), \s), which JavaScript's differs from at the edges.
  const WS = "\\t\\n\\x0b\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
  const STRIP = new RegExp(`^[${WS}]+|[${WS}]+$`, "g"), SPACES = new RegExp(`[${WS}_-]+`, "g");
  const strip = (text) => text.replace(STRIP, "");
  const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const ends_with = (text, endings) => endings.some((e) => text.endsWith(e));

  // struct.unpack_from(">H" / ">I") on a Uint8Array; struct.error when the bytes end before it.
  class StructError extends S.PyError {}
  class ZlibError extends S.PyError {}
  Object.assign(fontfile, { StructError, ZlibError });
  const view = (data) => new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u16 = (data, at) => { if (at < 0 || at + 2 > data.length) throw new StructError("unpack_from requires a buffer of at least 2 bytes"); return view(data).getUint16(at); };
  const u32 = (data, at) => { if (at < 0 || at + 4 > data.length) throw new StructError("unpack_from requires a buffer of at least 4 bytes"); return view(data).getUint32(at); };
  const tag_at = (data, at) => { if (at + 4 > data.length) throw new StructError("unpack_from requires a buffer of at least 4 bytes"); return String.fromCharCode(...data.subarray(at, at + 4)); };
  const magic = (data) => String.fromCharCode(...data.subarray(0, 4));
  const SFNT = ["\x00\x01\x00\x00", "OTTO", "true"];
  /** zlib.decompress(raw). ZlibError when it is not a whole zlib stream. (Bytes after the stream's end, which Python
   *  let pass, are refused by the platform; a WOFF file gives each table's packed length, so there are none.) */
  const decompress = async (raw) => {
    try {
      return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());
    } catch (e) { throw new ZlibError("Error -3 while decompressing data"); }
  };

  /** A family's name as names are matched: without case, spaces, dashes and underscores. */
  fontfile.key = (name) => String(name === null || name === undefined || name === false || name === 0 ? "" : name).replace(SPACES, "").toLowerCase();

  /** The named families of a CSS font list, in order, without the generic ones (sans-serif, system-ui …). */
  fontfile.families = (text) => {
    const out = [];
    for (const part of String(text === null || text === undefined || text === false || text === 0 ? "" : text).split(",")) {
      const name = strip(strip(part).replace(/^["']+|["']+$/g, ""));
      if (name && !GENERIC.has(name.toLowerCase())) out.push(name);
    }
    return out;
  };

  /** Family, weight and style from a file's name: Family-Style.ext ("OpenSans-SemiBoldItalic.woff2"). */
  fontfile._by_name = (path) => {
    const stem = py.path.splitext(py.path.basename(path))[0];
    const dash = stem.lastIndexOf("-");
    let family = dash < 0 ? "" : stem.slice(0, dash), style = dash < 0 ? stem : stem.slice(dash + 1);
    if (!family) { family = stem; style = ""; }
    let word = style.toLowerCase();
    let italic = ends_with(word, ["italic", "oblique"]);
    word = word.replace(/(italic|oblique)(?=\n?$)/, "");
    if (word && !has(WEIGHTS, word)) {  // (no style word after the last dash: the dash is the family's own)
      family = stem; word = ""; italic = false;
    }
    // ("OpenSans" stays as it is: key() matches it to "Open Sans")
    return { family: strip(family), weight: has(WEIGHTS, word) ? WEIGHTS[word] : 400, style: italic ? "italic" : "normal", embedding: "" };
  };

  /** {tag: bytes} of an sfnt (.ttf, .otf) or a WOFF file; {} for anything else. */
  fontfile._tables = async (data) => {
    const out = {};
    if (magic(data) === "wOFF") {
      const count = u16(data, 12);
      for (let k = 0; k < count; k++) {
        const at = 44 + 20 * k;
        const tag = tag_at(data, at), offset = u32(data, at + 4), packed = u32(data, at + 8), size = u32(data, at + 12);
        u32(data, at + 16);  // (the checksum: not used, but a record cut short is a struct.error)
        const raw = data.subarray(offset, offset + packed);
        out[tag] = packed < size ? await decompress(raw) : raw;
      }
      return out;
    }
    if (SFNT.includes(magic(data))) {
      const count = u16(data, 4);
      for (let k = 0; k < count; k++) {
        const at = 12 + 16 * k;
        const tag = tag_at(data, at), offset = u32(data, at + 8), size = u32(data, at + 12);
        out[tag] = data.subarray(offset, offset + size);
      }
    }
    return out;
  };

  /** What a font file's bytes are: "woff2", "woff" or "sfnt" (.ttf, .otf) when its header is one's, whole as it says
   *  (a WOFF or WOFF2 file's length field is the file's, it has tables); null for anything else. */
  fontfile.kind = (data) => {
    const start = magic(data), woff = start === "wOF2" || start === "wOFF";
    if (data.length < 48 && woff) return null;
    if (woff) {
      const length = u32(data, 8), tables = u16(data, 12);
      return length === data.length && tables ? (start === "wOF2" ? "woff2" : "woff") : null;
    }
    if (SFNT.includes(start) && data.length >= 12 && u16(data, 4)) return "sfnt";
    return null;
  };

  /** A font file as a plain TrueType or OpenType file (sfnt) and its tables: [bytes, {tag: bytes}]. A .ttf or .otf as it
   *  is, a .woff unpacked (each table zlib-compressed) and put together again; [null, {}] for a .woff2 (Brotli, which
   *  cannot be unpacked here) or what is not a font file. */
  fontfile.sfnt = async (path) => {
    let data, tables;
    try {
      data = await fs.read(path);
      if (SFNT.includes(magic(data))) return [data, await fontfile._tables(data)];
      if (magic(data) !== "wOFF") return [null, {}];
      tables = await fontfile._tables(data);
    } catch (e) {
      if (!S.is_error(e, [S.OSError, StructError, ZlibError])) throw e;
      return [null, {}];
    }
    const tags = py.sorted(Object.keys(tables)), count = tags.length;
    const bit_length = (n) => n ? 32 - Math.clz32(n) : 0;
    const power = count ? 1 << (bit_length(count) - 1) : 0;
    const bodies = [];
    let offset = 12 + 16 * count, length = 0;
    const records = new Uint8Array(16 * count), record = view(records);
    tags.forEach((tag, k) => {
      const table = tables[tag];
      const padded = new Uint8Array(table.length + ((4 - (table.length % 4)) % 4));
      padded.set(table);
      let total = 0;
      for (let i = 0, words = view(padded); i < padded.length; i += 4) total = (total + words.getUint32(i)) >>> 0;
      for (let i = 0; i < 4; i++) records[16 * k + i] = tag.charCodeAt(i) & 0xff;
      record.setUint32(16 * k + 4, total);
      record.setUint32(16 * k + 8, offset + length);
      record.setUint32(16 * k + 12, table.length);
      bodies.push(padded);
      length += padded.length;
    });
    const head = new Uint8Array(12);
    head.set(data.subarray(4, 8));
    const h = view(head);
    h.setUint16(4, count); h.setUint16(6, power * 16); h.setUint16(8, Math.max(bit_length(power) - 1, 0)); h.setUint16(10, count * 16 - power * 16);
    return [py.concat([head, records, ...bodies]), tables];
  };

  /** {name id: text} of a name table (family 1, style 2, full name 4, version 5 …), the Windows English names first,
   *  then any other. */
  fontfile.names = (table) => {
    const found = {};
    u16(table, 0);
    const count = u16(table, 2), strings = u16(table, 4);
    const ranked = [];
    for (let k = 0; k < count; k++) {
      const at = 6 + 12 * k;
      const platform = u16(table, at), language = u16(table, at + 4), name_id = u16(table, at + 6), size = u16(table, at + 8), offset = u16(table, at + 10);
      const raw = table.subarray(strings + offset, strings + offset + size);
      const text = platform === 0 || platform === 3 ? new TextDecoder("utf-16be").decode(raw) : Array.from(raw, (b) => String.fromCharCode(b)).join("");
      const rank = platform === 3 && language === 0x409 ? 0 : platform === 3 ? 1 : 2;
      ranked.push([rank, name_id, text]);
    }
    for (const [, name_id, text] of py.sorted(ranked, (r) => r[0], true)) found[name_id] = strip(text);  // (the best ranked written last)
    return found;
  };

  /** What the licence lets a document do with the font (OS/2 fsType's usage bits; the least strict one set wins). */
  fontfile._embedding = (fs_type) => fs_type & 0x0008 ? "editable" : fs_type & 0x0004 ? "print" : fs_type & 0x0002 ? "restricted" : "installable";

  /** A font file's family, weight (100-900), style ("normal", "italic") and embedding ("installable", "editable",
   *  "print", "restricted"; "" where the file does not say); null when it is not a font file the format reads.
   *  (What was read is kept until a file is written: fs.generation, where Python looked at the file's date and size.) */
  fontfile.read = async (path) => {
    if (!ends_with(path.toLowerCase(), FILES)) return null;
    const cached = _CACHE.get(path);
    if (cached && cached[0] === fs.generation) return cached[1];
    const generation = fs.generation;
    if (!(await fs.isfile(path))) return null;
    let found = null;
    try {
      const data = await fs.read(path);
      if (magic(data) === "wOF2") {
        found = fontfile._by_name(path);
      } else {
        const tables = await fontfile._tables(data);
        const named = has(tables, "name") ? fontfile.names(tables.name) : {};
        const family = named[16] || named[1];
        if (family) {
          found = { family, weight: 400, style: "normal", embedding: "" };
          const sub = (named[17] || named[2] || "").toLowerCase();
          const os2 = has(tables, "OS/2") ? tables["OS/2"] : new Uint8Array(0);
          if (os2.length >= 64) {
            const weight = u16(os2, 4), fs_type = u16(os2, 8), selection = u16(os2, 62);
            Object.assign(found, { weight: weight >= 100 && weight <= 1000 ? weight : 400, style: selection & 0x0201 ? "italic" : "normal", embedding: fontfile._embedding(fs_type) });
          }
          if (sub.includes("italic") || sub.includes("oblique")) found.style = "italic";
        }
      }
    } catch (e) {
      if (!S.is_error(e, [S.OSError, StructError, ZlibError, S.ValueError])) throw e;
      found = null;
    }
    if (found) found.file = py.path.basename(path);
    _CACHE.set(path, [generation, found]);
    return found;
  };

  /** Every font file of `folder` (not its subfolders), read, in name order; files that are not fonts left out. */
  fontfile.in_folder = async (folder) => {
    if (!(await fs.isdir(folder))) return [];
    const out = [];
    for (const name of await fs.listdir(folder)) {
      const found = await fontfile.read(py.path.join(folder, name));
      if (found) out.push(found);
    }
    return out;
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: nothing. Changed: _tables is async (unpacking a WOFF table is); struct.error and zlib.error are
// fontfile.StructError and fontfile.ZlibError; the cache is keyed on fs.generation.
