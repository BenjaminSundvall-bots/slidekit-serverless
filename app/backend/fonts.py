"""Fonts: which a library holds, which are in your own fonts folder, which come with the tool, which are installed
here, which stands in for one, and fetching one from Google Fonts when asked.

A library may hold its own fonts, plain files in <library>/fonts/ (.woff2, .woff, .ttf, .otf; format/SPEC.md,
1 and 5): what family each is, its weight and style, format/fontfile.py reads. Your own fonts folder (personal():
fonts/ beside the preferences, in places.config_dir(), so SLIDE_DECK_CONFIG_DIR moves it) holds the fonts you have
fetched or put there, for every library on this computer. The tool comes with a few (SHIPPED, app/theme/fonts/:
the stand-ins below that it has, as WOFF2, with their licences). A theme names its fonts in its fonts lists, and
app/backend/looks.py loads those found with @font-face (served at /theme/looks/fonts/<file>, inside the CSS of an
exported file). Installed fonts are what fontconfig lists (`fc-list`, an outside program used when it is there).

The order a family is looked for in, the first found wins (places(): files_of, file_path, where): the library's own
fonts/, your fonts folder, the fonts that come with the tool, then the ones installed here.

Fetching (look(), keep(); `./slide fonts get "Name"`, the theme editor's Get a font…, the server's /api/fonts/look and
/api/fonts/keep in app/backend/routes/fonts.py): only when asked, never by itself. Google Fonts is the only source. The request holds the font's
name and the four faces asked for, a generic User-Agent and nothing else; https only, to Google Fonts' two hosts, no
redirect followed, a file's address taken from the answer only as a path on the files host, a size limit per file;
each file checked to be a WOFF2 font (fontfile.kind) and named by the tool, Family-Style.woff2. Of each face the Latin
part (Google Fonts cuts a font into parts by script; Latin is the Western European letters). The licence is not in
Google Fonts' answer: it is said as "open licence (Google Fonts)" with the address of the font's licence page. What
is kept goes into the open library's fonts/ (the talk travels with it) and into your fonts folder (never fetched
twice: a font already there is copied from there, with nothing fetched). carry(): when a theme or a presentation
starts using a font of your folder that the library does not hold, the library's fonts/ gets a copy then.

STAND_INS: for a font of Microsoft's that is often missing, the free one made with the same letter widths, so
that the text takes the same room (Carlito for Calibri, Caladea for Cambria, the Liberation fonts for Arial,
Times New Roman and Courier New, and so for Helvetica, Times and Courier, whose widths those have).
"""
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request

import deck
import places as dirs  # (app/backend/places.py: where the preferences are)

sys.path.insert(0, os.path.join(deck.ROOT, "format"))
import fontfile  # noqa: E402  (format/fontfile.py: the format's own reader of font files)

STAND_INS = {"Calibri": "Carlito", "Cambria": "Caladea", "Arial": "Liberation Sans", "Times New Roman": "Liberation Serif",
             "Courier New": "Liberation Mono", "Helvetica": "Liberation Sans", "Times": "Liberation Serif", "Courier": "Liberation Mono"}
SHIPPED = os.path.join(deck.APP, "theme", "fonts")  # (the fonts that come with the tool)
# The families that come with the tool, as people write them: Inter (the generic theme's font), then the stand-ins.
SHIPPED_FAMILIES = ("Inter", *dict.fromkeys(STAND_INS.values()))
# Google Fonts' families, kept with the tool so that the Fonts window's search and an import's question know offline
# which fonts it can get (made again at a release by scripts/google-fonts-list.py).
CATALOGUE = os.path.join(SHIPPED, "google-fonts.json")
_INSTALLED = {"list": None, "files": None}
# Google Fonts: its CSS API and the host of its files. SLIDE_DECK_FONTS_BASE, for the checks alone, puts a local
# stand-in in place of both (tests/fonts-get-check.py).
GOOGLE_CSS, GOOGLE_FILES = "https://fonts.googleapis.com", "https://fonts.gstatic.com"
AGENT = "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"  # (generic: a current browser's, no system named)
FACES = (("Regular", "0,400", "r"), ("Bold", "0,700", "b"), ("Italic", "1,400", "i"), ("BoldItalic", "1,700", "bi"))
MAX_FILE, MAX_CSS = 5 * 1024 * 1024, 256 * 1024
NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9 ]{0,62}")
LICENCE = "open licence (Google Fonts)"


class FontError(Exception):
    """A fetch that did not happen, in one plain sentence; nothing was kept."""


def installed():
    """The font families installed here (fontconfig's fc-list), read once; [] without fc-list."""
    if _INSTALLED["list"] is None:
        try:
            done = subprocess.run(["fc-list", ":", "family"], capture_output=True, text=True, timeout=10)
            names = {name.strip() for line in done.stdout.splitlines() for name in line.split(",") if name.strip()}
        except (OSError, subprocess.TimeoutExpired):
            names = set()
        _INSTALLED["list"] = sorted(names)
    return _INSTALLED["list"]


def installed_files(family):
    """This computer's font files of one family (fontconfig's, read once; matched as fontfile.key does): [path, …]."""
    if _INSTALLED["files"] is None:
        _INSTALLED["files"] = {}
        try:
            done = subprocess.run(["fc-list", "-f", "%{file}\t%{family}\n"], capture_output=True, text=True, timeout=10)
            for line in done.stdout.splitlines():
                path, _, names = line.partition("\t")
                for name in names.split(","):
                    if name.strip():
                        _INSTALLED["files"].setdefault(fontfile.key(name), set()).add(path)
        except (OSError, subprocess.TimeoutExpired):
            pass
    return sorted(_INSTALLED["files"].get(fontfile.key(family), ()))


def folder(root=None):
    """The library's fonts folder (it may not be there)."""
    return os.path.join(root or deck.HOME, "fonts")


def personal():
    """Your own fonts folder, beside the preferences, for every library (it may not be there)."""
    return os.path.join(dirs.config_dir(), "fonts")


def library(root=None):
    """The library's own font files: [{"family", "weight", "style", "embedding", "file"}, …]."""
    return fontfile.in_folder(folder(root))


def shipped():
    """The font files that come with the tool (SHIPPED), as library() has them."""
    return fontfile.in_folder(SHIPPED)


def places(root=None):
    """The folders of font files, in the order a family is looked for: [(folder, its files read)]: the library's,
    your own, the tool's."""
    return [(folder(root), library(root)), (personal(), fontfile.in_folder(personal())), (SHIPPED, shipped())]


def files_of(family, root=None):
    """The font files a family is drawn from (its name matched as fontfile.key does), each with its "path": from the
    first of places() that has the family; [] for none."""
    want = fontfile.key(family)
    for place, found in places(root):
        own = [{**f, "path": os.path.join(place, f["file"])} for f in found if fontfile.key(f["family"]) == want]
        if own:
            return own
    return []


def file_path(file, root=None):
    """The path of a font file served by its name (/theme/looks/fonts/<file>): from the first of places() that has it; None."""
    for place, found in places(root):
        if any(f["file"] == file for f in found):
            return os.path.join(place, file)
    return None


def where(family, root=None):
    """"library" when the library holds the family, "personal" when your fonts folder does, "shipped" when it comes
    with the tool, "installed" when this computer has it, else ""."""
    found = files_of(family, root)
    if found:
        return {SHIPPED: "shipped", personal(): "personal"}.get(os.path.dirname(found[0]["path"]), "library")
    want = fontfile.key(family)
    return "installed" if any(fontfile.key(name) == want for name in installed()) else ""


def stand_in(family):
    """The font with the same letter widths as `family` (STAND_INS), "" for none known."""
    want = fontfile.key(family)
    return next((v for k, v in STAND_INS.items() if fontfile.key(k) == want), "")


def shown(family):
    """A family's name as people write it: a .woff2 is named for its family by its file name, without spaces
    ("OpenSans-Bold.woff2"), so it is spelt as the tool's stand-ins or Google Fonts spell it where one of them has it."""
    return next((n for n in SHIPPED_FAMILIES if fontfile.key(n) == fontfile.key(family)), "") or google(family) or family


def _families(where, found):
    """The font files of one folder by family: [{"family", "files", "regular" (the file a preview draws), "bytes"}]."""
    out = {}
    for f in found:
        item = out.setdefault(fontfile.key(f["family"]), {"family": shown(f["family"]), "files": [], "regular": "", "regular_is": False, "bytes": 0})
        item["files"].append(f["file"])
        item["bytes"] += os.path.getsize(os.path.join(where, f["file"]))
        regular = f.get("weight") == 400 and f.get("style") == "normal"
        if not item["regular"] or regular and not (item["regular_is"] and item["regular"].endswith(".woff2") and not f["file"].endswith(".woff2")):
            item["regular"], item["regular_is"] = f["file"], regular  # (the regular face, its WOFF2 where it has one beside another file)
    for item in out.values():
        item.pop("regular_is", None)
    return sorted(out.values(), key=lambda i: i["family"].lower())


def listing(root=None):
    """The Fonts window's four groups: {"library", "personal", "shipped": [as _families], "installed": [family, …]}."""
    (lib, own), (mine, theirs), (tool, shipped_) = places(root)
    return {"library": _families(lib, own), "personal": _families(mine, theirs), "shipped": _families(tool, shipped_), "installed": installed()}


def remove(family, where, root=None):
    """A family's files taken out of the library's fonts/ (where "library") or your fonts folder ("personal"); the tool's
    and the installed ones are never removed. Returns the files removed."""
    place = {"library": folder(root), "personal": personal()}.get(where)
    if not place:
        raise FontError("only a font of the library or of your fonts folder can be removed")
    gone = [os.path.join(place, f["file"]) for f in fontfile.in_folder(place) if fontfile.key(f["family"]) == fontfile.key(family)]
    if not gone:
        raise FontError(f"there is no {family} there")
    for path in gone:
        os.remove(path)
    return gone


_CATALOGUE = {}


def catalogue():
    """Google Fonts' families as the tool keeps them (CATALOGUE): {key: (family, faces)}, faces a subset of "r b i bi"; {}
    when the list is not there."""
    if not _CATALOGUE:
        try:
            with open(CATALOGUE, encoding="utf-8") as f:
                _CATALOGUE.update({fontfile.key(name): (name, faces.split()) for name, faces in json.load(f)["families"]})
        except (OSError, ValueError, KeyError, TypeError):
            pass
    return _CATALOGUE


def google(family):
    """The family's name as Google Fonts writes it when Google Fonts has it under that name, else "" (offline: CATALOGUE)."""
    found = catalogue().get(fontfile.key(family))
    return found[0] if found else ""


def unavailable(families, root=None):
    """Of a file's fonts, those not available here (not in the library, your folder, the tool's, nor installed): [{"family",
    "stand" (its look-alike, or ""), "google" (Google Fonts' name for it, or "")}], in order."""
    out = []
    for family in dict.fromkeys(families):
        if family and not where(family, root):
            out.append({"family": family, "stand": stand_in(family), "google": google(family)})
    return out


def choices(root=None):
    """The families a theme may name and see drawn: the library's own first, then your folder's, then the tool's,
    then the installed ones."""
    own = list(dict.fromkeys(shown(f["family"]) for f in library(root)))
    keys = {fontfile.key(name) for name in own}
    own += [name for name in dict.fromkeys(shown(f["family"]) for f in fontfile.in_folder(personal())) if fontfile.key(name) not in keys]
    keys = {fontfile.key(name) for name in own}
    own += [name for name in SHIPPED_FAMILIES if fontfile.key(name) not in keys and files_of(name, root)]
    return own + [name for name in installed() if name not in own][:600]


# ---------------------------------------------------------------- fetching, when asked

class _Refused(urllib.request.HTTPRedirectHandler):
    """No redirect is followed: an answer that sends elsewhere is an error."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _bases():
    base = os.environ.get("SLIDE_DECK_FONTS_BASE", "").rstrip("/")  # (the checks' stand-in, http on this machine)
    return (base, base) if base else (GOOGLE_CSS, GOOGLE_FILES)


def _get(url, limit):
    """The body at `url` (a fixed host), at most `limit` bytes, with a generic User-Agent and no other identifying header."""
    request = urllib.request.Request(url, headers={"User-Agent": AGENT})
    with urllib.request.build_opener(_Refused).open(request, timeout=20) as answer:
        data = answer.read(limit + 1)
    if len(data) > limit:
        raise FontError("Google Fonts sent a file larger than the tool takes: nothing was kept.")
    return data


def _latin(css, files):
    """The address of the WOFF2 file of the answer's Latin part (or its one part), made from the files host and the path
    the answer gives; "" when the answer offers none that is a WOFF2 file on that host."""
    blocks = re.findall(r"(?:/\*\s*([\w-]+)\s*\*/\s*)?@font-face\s*\{([^}]*)\}", css)
    chosen = next((body for part, body in blocks if part == "latin"), blocks[0][1] if len(blocks) == 1 else "")
    found = re.search(r"url\(([^)\s]+)\)\s*format\(['\"]woff2['\"]\)", chosen)
    if not found:
        return ""
    at, host = urllib.parse.urlsplit(found.group(1).strip("'\"")), urllib.parse.urlsplit(files)
    if (at.scheme, at.netloc) != (host.scheme, host.netloc) or at.query or not re.fullmatch(r"(/[A-Za-z0-9_.-]+)+\.woff2", at.path):
        return ""
    return files + at.path


def _family(name):
    family = " ".join(str(name or "").split())
    if not NAME.fullmatch(family):
        raise FontError('A font\'s name is letters, digits and spaces, as Google Fonts writes it ("Open Sans").')
    return family


def _size(n):
    return f"{n / 1e6:.1f} MB" if n >= 1e6 else f"{max(1, round(n / 1e3))} kB"


def look(name):
    """What `./slide fonts get` and Get a font… show before anything is kept: {"family", "faces": {file name: bytes},
    "size" (words), "bytes", "licence", "link", "from": "personal" (your folder has it: nothing fetched) or "Google
    Fonts"}. FontError (one sentence) when there is none, no network, or the answer is not a font."""
    family = _family(name)
    family = google(family) or family  # (as Google Fonts spells it: "open sans" is Open Sans)
    stem = family.replace(" ", "")
    link = f"https://fonts.google.com/specimen/{family.replace(' ', '+')}/license"
    mine = [f for f in fontfile.in_folder(personal()) if fontfile.key(f["family"]) == fontfile.key(family)]
    faces = {}
    if mine:
        for f in mine:
            with open(os.path.join(personal(), f["file"]), "rb") as handle:
                faces[f["file"]] = handle.read()
        source = "personal"
    else:
        css_base, files = _bases()
        offered = False
        known = catalogue().get(fontfile.key(family))
        for style, axes, face in FACES:
            if known and known[0] == family and face not in known[1]:
                continue  # (the list says Google Fonts has no such face: not asked for)
            try:
                css = _get(f"{css_base}/css2?family={family.replace(' ', '+')}:ital,wght@{axes}", MAX_CSS).decode("utf-8", "replace")
            except urllib.error.HTTPError as error:
                if error.code in (400, 404):  # (no such face: Google Fonts answers 400 for a style a font does not have)
                    continue
                raise FontError(f"Google Fonts did not answer as expected ({error.code}): nothing was fetched.") from error
            except (urllib.error.URLError, OSError) as error:
                raise FontError("Google Fonts could not be reached (no network?): nothing was fetched.") from error
            offered = True
            address = _latin(css, files)
            if not address:
                continue
            try:
                data = _get(address, MAX_FILE)
            except (urllib.error.URLError, OSError) as error:
                raise FontError("Google Fonts could not be reached (no network?): nothing was fetched.") from error
            if fontfile.kind(data) != "woff2":
                raise FontError(f"Google Fonts answered with something that is not a font for {family}: nothing was kept.")
            faces[f"{stem}-{style}.woff2"] = data
        if not faces:
            raise FontError(f"Google Fonts did not offer {family} as a WOFF2 font: nothing was kept." if offered else f"Google Fonts has no font named {family}.")
        source = "Google Fonts"
    total = sum(len(d) for d in faces.values())
    return {"family": family, "faces": faces, "bytes": total, "size": _size(total), "licence": LICENCE, "link": link, "from": source,
            "styles": [re.sub(r"(?<=[a-z])(?=[A-Z])", " ", os.path.splitext(f)[0].rpartition("-")[2]).lower() for f in faces]}


def _write(where, file, data):
    if fontfile.kind(data) is None or os.path.basename(file) != file:
        raise FontError("a file that is not a font is not kept")
    os.makedirs(where, exist_ok=True)
    path = os.path.join(where, file)
    with open(path + ".part", "wb") as f:
        f.write(data)
    os.replace(path + ".part", path)
    return path


def keep(found, root=None):
    """What look() found, kept: in your fonts folder (when it came from Google Fonts) and in the library's fonts/.
    Returns the library's files written (for its one version)."""
    written = []
    for file, data in found["faces"].items():
        if found["from"] != "personal":
            _write(personal(), file, data)
        written.append(_write(folder(root), file, data))
    return written


def carry(families, root=None):
    """The fonts of your folder among `families` that the library does not hold copied into its fonts/ (a theme or a
    presentation starts using them: the talk travels with them). Returns the files written."""
    written = []
    for family in families:
        if where(family, root) == "personal":
            for f in files_of(family, root):
                target = os.path.join(folder(root), f["file"])
                if not os.path.exists(target):
                    os.makedirs(folder(root), exist_ok=True)
                    shutil.copyfile(f["path"], target)
                    written.append(target)
    return written


BRING_MAX = 30 * 1024 * 1024  # (an installed family larger than this is not copied: a whole script's font, a CJK one)


def bring(family, root=None):
    """A font picked for a slide's text (the editor's font list) made the library's, so the talk draws in it on every
    computer and its exports carry it: from your fonts folder (carry); from this computer's installed files where its
    licence lets the font be installed elsewhere (OS/2 fsType: installable, as fontfile reads it), the regular, bold and
    italic faces of .ttf and .otf files. Nothing is ever fetched. Returns (files written, a sentence for a font left
    here only, else "")."""
    place = where(family, root)
    if place == "personal":
        return carry([family], root), ""
    if place != "installed":
        return [], ""
    found = [(path, fontfile.read(path)) for path in installed_files(family) if path.lower().endswith((".ttf", ".otf"))]
    found = [(path, f) for path, f in found if f]
    faces = [(path, f) for path, f in found if f["weight"] in (400, 700)] or found
    if not faces:
        return [], f"{family} is installed here in a form the library cannot keep (not a .ttf or .otf file): other computers draw another font."
    if any(f["embedding"] not in ("installable", "") for _p, f in faces):
        return [], f"{family}'s licence lets it be drawn here only, not copied into the library: other computers draw another font."
    if sum(os.path.getsize(path) for path, _f in faces) > BRING_MAX:
        return [], f"{family} is too large to keep in the library (over {_size(BRING_MAX)}): other computers draw another font."
    written = []
    for path, _f in faces:
        target = os.path.join(folder(root), os.path.basename(path))
        if not os.path.exists(target):
            os.makedirs(folder(root), exist_ok=True)
            shutil.copyfile(path, target)
            written.append(target)
    return written, ""


def main(argv):
    """./slide fonts get "Name" [--yes]: a font from Google Fonts into the library's fonts/ and your fonts folder, after
    its name, licence and size are shown and you say yes."""
    import argparse  # noqa: PLC0415
    parser = argparse.ArgumentParser(prog="./slide fonts", description="Fonts: get one from Google Fonts, only when asked. It is kept in the open "
                                     "library's fonts/ folder and in your own fonts folder beside the preferences; the request holds the font's name only.")
    sub = parser.add_subparsers(dest="command", required=True)
    get = sub.add_parser("get", help="fetch a font by its name (\"Open Sans\"); its name, licence and size are shown first")
    get.add_argument("name", nargs="+")
    get.add_argument("--yes", action="store_true", help="keep it without asking (after showing what it is)")
    args = parser.parse_args(argv)
    try:
        if deck.is_examples():
            print("There is no library of your own open: ./slide library init makes one.", file=sys.stderr)
            return 1
        found = look(" ".join(args.name))
        print(f"{found['family']}: {', '.join(found['styles'])}; {found['size']}; {found['licence']}, {found['link']}"
              + ("; already in your fonts folder, so nothing is fetched" if found["from"] == "personal" else ""))
        if not args.yes:
            try:
                answer = input("Keep it? [y/N] ")
            except EOFError:
                answer = ""
            if answer.strip().lower() not in ("y", "yes"):
                print("Nothing was kept.")
                return 1
        written = keep(found)
        deck.record(written, f"fonts: {found['family']} from Google Fonts", by_hand=True)
        print(f"Kept {found['family']} in the library's fonts folder" + (f" (from your fonts folder, {personal()})." if found["from"] == "personal"
                                                                         else f" and in your fonts folder ({personal()})."))
        return 0
    except FontError as error:
        print(str(error), file=sys.stderr)
        return 1


def get_for_import(missing, fetch):
    """./slide import's fonts: the unavailable fonts Google Fonts has (unavailable()), said as lines; with `fetch`
    (--get-fonts) each fetched and kept (the user asked by the flag), one version. Returns the lines to print."""
    offered = [m for m in missing if m["google"]]
    absent = [f"{m['family']} ({m['stand'] or 'the theme font'} stands in)" for m in missing if not m["google"]]
    line = "fonts not available here: " + ", ".join(f"{m['family']} ({m['stand'] or 'the theme font'} stands in)" for m in missing) + "."
    if absent:
        line += f" Google Fonts does not have {', '.join(m['family'] for m in missing if not m['google'])}."
    if offered and not fetch:
        names = " and ".join(m["google"] for m in offered)
        line += (f" Google Fonts has {names} ({LICENCE}); nothing was fetched: import with --get-fonts, or run"
                 f" ./slide fonts get \"{offered[0]['google']}\", to get {'it' if len(offered) == 1 else 'them'}.")
    lines = [line]
    written = []
    for m in offered if fetch else []:
        try:
            found = look(m["google"])
            written += keep(found)
            lines.append(f"font: got {found['family']} from Google Fonts ({', '.join(found['styles'])}; {found['size']}; {found['licence']}, {found['link']}): "
                         "kept in the library's fonts folder and in your fonts folder.")
        except FontError as error:
            lines.append(f"font: {m['google']}: {error}")
    if written:
        deck.record(written, "fonts: " + ", ".join(m["google"] for m in offered) + " from Google Fonts, for an import", by_hand=True)
    return lines
