"""The format's own reader of font files: what family, weight and style a file in a library's fonts/ folder is.

    read(path)          -> {"family", "weight", "style", "embedding", "file"} or None when it is not a font file
    in_folder(folder)   -> every font file of the folder, read (a file that is none left out)
    sfnt(path)          -> (the plain TrueType/OpenType bytes, {tag: table}) of a .ttf, .otf or .woff; (None, {}) else
    kind(data)          -> "woff2", "woff", "sfnt" for a font file's bytes whose header is whole; None else
    families(text)      -> the family names of a CSS font list ("Carlito, \\"Open Sans\\", sans-serif" -> [...])
    key(name)           -> a family's name as names are matched: "Open Sans", "OpenSans" and "open-sans" alike

A .ttf, .otf or .woff file says its family in its name table (the typographic family where it has one), its weight
and style in its OS/2 table, and whether its licence lets it be embedded in a document (fsType). A .woff2 file's
tables are Brotli-compressed, which the standard library cannot read: its name says them, as such files are
usually named, Family-Style.woff2 ("Carlito-BoldItalic.woff2"). The standard library only (format/README.md).
"""
import os
import re
import struct
import zlib

FILES = (".woff2", ".woff", ".ttf", ".otf")
# The words a file name ends in for its style: weight and whether it is italic.
WEIGHTS = {"thin": 100, "hairline": 100, "extralight": 200, "ultralight": 200, "light": 300, "regular": 400, "normal": 400, "book": 400,
           "medium": 500, "semibold": 600, "demibold": 600, "bold": 700, "extrabold": 800, "ultrabold": 800, "black": 900, "heavy": 900}
GENERIC = {"serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-serif", "ui-sans-serif", "ui-monospace", "ui-rounded",
           "math", "emoji", "fangsong", "-apple-system", "blinkmacsystemfont"}
_CACHE = {}


def key(name):
    """A family's name as names are matched: without case, spaces, dashes and underscores."""
    return re.sub(r"[\s_-]+", "", str(name or "")).lower()


def families(text):
    """The named families of a CSS font list, in order, without the generic ones (sans-serif, system-ui …)."""
    out = []
    for part in str(text or "").split(","):
        name = part.strip().strip("\"'").strip()
        if name and name.lower() not in GENERIC:
            out.append(name)
    return out


def _by_name(path):
    """Family, weight and style from a file's name: Family-Style.ext ("OpenSans-SemiBoldItalic.woff2")."""
    stem = os.path.splitext(os.path.basename(path))[0]
    family, _, style = stem.rpartition("-")
    if not family:
        family, style = stem, ""
    word = style.lower()
    italic = word.endswith(("italic", "oblique"))
    word = re.sub(r"(italic|oblique)$", "", word)
    if word and word not in WEIGHTS:  # (no style word after the last dash: the dash is the family's own)
        family, word, italic = stem, "", False
    # ("OpenSans" stays as it is: key() matches it to "Open Sans")
    return {"family": family.strip(), "weight": WEIGHTS.get(word, 400), "style": "italic" if italic else "normal", "embedding": ""}


def _tables(data):
    """{tag: bytes} of an sfnt (.ttf, .otf) or a WOFF file; {} for anything else."""
    out = {}
    if data[:4] == b"wOFF":
        count = struct.unpack_from(">H", data, 12)[0]
        for k in range(count):
            tag, offset, packed, size, _sum = struct.unpack_from(">4sIIII", data, 44 + 20 * k)
            raw = data[offset:offset + packed]
            out[tag.decode("latin-1")] = zlib.decompress(raw) if packed < size else raw
        return out
    if data[:4] in (b"\x00\x01\x00\x00", b"OTTO", b"true"):
        count = struct.unpack_from(">H", data, 4)[0]
        for k in range(count):
            tag, _sum, offset, size = struct.unpack_from(">4sIII", data, 12 + 16 * k)
            out[tag.decode("latin-1")] = data[offset:offset + size]
    return out


def kind(data):
    """What a font file's bytes are: "woff2", "woff" or "sfnt" (.ttf, .otf) when its header is one's, whole as it says
    (a WOFF or WOFF2 file's length field is the file's, it has tables); None for anything else."""
    if len(data) < 48 and data[:4] in (b"wOF2", b"wOFF"):
        return None
    if data[:4] in (b"wOF2", b"wOFF"):
        length, tables = struct.unpack_from(">I", data, 8)[0], struct.unpack_from(">H", data, 12)[0]
        return ("woff2" if data[:4] == b"wOF2" else "woff") if length == len(data) and tables else None
    if data[:4] in (b"\x00\x01\x00\x00", b"OTTO", b"true") and len(data) >= 12 and struct.unpack_from(">H", data, 4)[0]:
        return "sfnt"
    return None


def sfnt(path):
    """A font file as a plain TrueType or OpenType file (sfnt) and its tables: (bytes, {tag: bytes}). A .ttf or .otf as it
    is, a .woff unpacked (each table zlib-compressed) and put together again; (None, {}) for a .woff2 (Brotli, which the
    standard library cannot unpack) or what is not a font file."""
    try:
        with open(path, "rb") as f:
            data = f.read()
        if data[:4] in (b"\x00\x01\x00\x00", b"OTTO", b"true"):
            return data, _tables(data)
        if data[:4] != b"wOFF":
            return None, {}
        tables = _tables(data)
    except (OSError, struct.error, zlib.error):
        return None, {}
    count = len(tables)
    power = 1 << (count.bit_length() - 1) if count else 0
    head = data[4:8] + struct.pack(">HHHH", count, power * 16, max(power.bit_length() - 1, 0), count * 16 - power * 16)
    records, body, offset = b"", b"", 12 + 16 * count
    for tag in sorted(tables):
        table = tables[tag]
        padded = table + b"\0" * (-len(table) % 4)
        total = sum(struct.unpack(f">{len(padded) // 4}I", padded)) & 0xFFFFFFFF
        records += struct.pack(">4sIII", tag.encode("latin-1"), total, offset + len(body), len(table))
        body += padded
    return head + records + body, tables


def names(table):
    """{name id: text} of a name table (family 1, style 2, full name 4, version 5 …), the Windows English names first,
    then any other."""
    found = {}
    _format, count, strings = struct.unpack_from(">HHH", table, 0)
    ranked = []
    for k in range(count):
        platform, encoding, language, name_id, size, offset = struct.unpack_from(">HHHHHH", table, 6 + 12 * k)
        raw = table[strings + offset:strings + offset + size]
        text = raw.decode("utf-16-be", "replace") if platform in (0, 3) else raw.decode("latin-1")
        rank = 0 if (platform, language) == (3, 0x409) else 1 if platform == 3 else 2
        ranked.append((rank, name_id, text))
    for _rank, name_id, text in sorted(ranked, key=lambda r: r[0], reverse=True):
        found[name_id] = text.strip()  # (the best ranked written last)
    return found


def _embedding(fs_type):
    """What the licence lets a document do with the font (OS/2 fsType's usage bits; the least strict one set wins)."""
    return "editable" if fs_type & 0x0008 else "print" if fs_type & 0x0004 else "restricted" if fs_type & 0x0002 else "installable"


def read(path):
    """A font file's family, weight (100-900), style ("normal", "italic") and embedding ("installable", "editable",
    "print", "restricted"; "" where the file does not say); None when it is not a font file the format reads."""
    if not path.lower().endswith(FILES) or not os.path.isfile(path):
        return None
    stat = os.stat(path)
    cached = _CACHE.get(path)
    if cached and cached[0] == (stat.st_mtime, stat.st_size):
        return cached[1]
    found = None
    try:
        with open(path, "rb") as f:
            data = f.read()
        if data[:4] == b"wOF2":
            found = _by_name(path)
        else:
            tables = _tables(data)
            named = names(tables["name"]) if "name" in tables else {}
            family = named.get(16) or named.get(1)
            if family:
                found = {"family": family, "weight": 400, "style": "normal", "embedding": ""}
                sub = (named.get(17) or named.get(2) or "").lower()
                os2 = tables.get("OS/2", b"")
                if len(os2) >= 64:
                    weight, fs_type = struct.unpack_from(">H", os2, 4)[0], struct.unpack_from(">H", os2, 8)[0]
                    selection = struct.unpack_from(">H", os2, 62)[0]
                    found.update(weight=weight if 100 <= weight <= 1000 else 400, style="italic" if selection & 0x0201 else "normal",
                                 embedding=_embedding(fs_type))
                if "italic" in sub or "oblique" in sub:
                    found["style"] = "italic"
    except (OSError, struct.error, zlib.error, ValueError):
        found = None
    if found:
        found["file"] = os.path.basename(path)
    _CACHE[path] = ((stat.st_mtime, stat.st_size), found)
    return found


def in_folder(folder):
    """Every font file of `folder` (not its subfolders), read, in name order; files that are not fonts left out."""
    if not os.path.isdir(folder):
        return []
    out = []
    for name in sorted(os.listdir(folder)):
        found = read(os.path.join(folder, name))
        if found:
            out.append(found)
    return out
