"""Several libraries (0.1, RELAY's brief for Benjamin, 2026-12-01): the libraries one knows, the
tool's own examples as a read-only built-in library, and moving or copying slides, presentations
(with their slides), themes and layouts from one library to another.

Everything here works on explicit folders, never on deck.HOME, so a second library is read and
written without disturbing the one that is open. Each library keeps its own history: a copy is
one commit in the library it went to; a move is that commit plus one in the library it left
("a delete there and an add here"), so git log --follow finds it in each.

Ids: a slide keeps its id when the library it goes to has no slide with that id; when it has one
with the very same slide.html, that slide is used (a presentation copied twice does not double its
slides); otherwise the copy gets a fresh id. A presentation likewise. A folder, theme or layout
whose name is taken gets -2, -3, ….
"""
import json
import os
import shutil
import subprocess

import deck
import ids
import places

BUILTIN = "builtin"  # how the tool's own examples are named in requests (deck.ROOT, read only)
TRAILER = "Slide-Deck: auto"


class Refused(Exception):
    """Something that cannot be done, said for the person."""


# ------------------------------------------------------------------ which libraries

def builtin_root():
    return deck.ROOT


builtin_writable = deck.tool_is_clone  # (the built-in examples can be changed where the tool is a clone one may write to)


def readonly(root, builtin):
    return builtin and not builtin_writable()


def known():
    """The libraries one knows: the open one, those named in the config file's "libraries", and
    the built-in examples last. Each {"path", "name", "open", "builtin", "there"}."""
    listed = deck.configured().get("libraries") or []
    paths = []
    for path in [deck.HOME, *(p for p in listed if isinstance(p, str))]:
        path = os.path.abspath(os.path.expanduser(path))
        if not deck.is_examples(path) and path not in paths:
            paths.append(path)
    out = [{"path": p, "name": os.path.basename(p.rstrip(os.sep)) or p, "open": os.path.realpath(p) == os.path.realpath(deck.HOME),
            "builtin": False, "there": is_library(p)} for p in paths]
    out.append({"path": BUILTIN, "name": "Examples (built in)", "open": deck.is_examples(), "builtin": True, "there": True, "readonly": not builtin_writable()})
    return out


def is_library(path):
    return os.path.isdir(os.path.join(path, "slides")) and os.path.isdir(os.path.join(path, "presentations"))


def remember(path):
    """Adds a library to the config file's list of known ones."""
    path = os.path.abspath(os.path.expanduser(path))
    if not is_library(path):
        raise Refused(f"{path} is not a library (it has no slides/ and presentations/)")
    listed = [p for p in deck.configured().get("libraries") or [] if isinstance(p, str)]
    if path not in listed:
        listed.append(path)
    places.set_config({"libraries": listed}, deck.CONFIG)
    return path


def root_of(name):
    """A library named in a request: "builtin", or a folder that is a library."""
    if name == BUILTIN:
        return builtin_root(), True
    path = os.path.abspath(os.path.expanduser(str(name or "")))
    if not name or not is_library(path):
        raise Refused(f"{name or '(nothing)'} is not a library")
    return path, deck.is_examples(path)


# ------------------------------------------------------------------ what a library holds

def _read(path):
    try:
        with open(path, encoding="utf-8") as f:
            return f.read()
    except (OSError, UnicodeDecodeError):
        return ""


def slides_of(root, builtin=False):
    """{key: {"id", "title", "path"}} for every slide folder of a library (the built-in one: only
    the examples' topics)."""
    out = {}
    for key, where in deck.slide_folders(os.path.join(root, "slides"), deck.EXAMPLES if builtin else None):
        text = _read(os.path.join(where, deck.SLIDE_FILE))
        # (its first h1 or h2 as the slide shows it: not one in a comment, nor a placeholder's words)
        title = deck.first_heading(deck._bare(text), "12")
        out[key] = {"id": deck.id_in(text) or "", "title": title or os.path.basename(where), "path": where}
    return out


def presentations_of(root, builtin=False):
    """{name: {"id", "title", "path", "outline"}} (a presentation's folder name: its name)."""
    out = {}
    for name in deck.presentation_folders(root):
        if builtin and name not in deck.EXAMPLES:
            continue
        path = os.path.join(root, "presentations", name, deck.PRES_FILE)
        try:
            data = json.loads(_read(path))
        except ValueError:
            continue
        out[name] = {"id": data.get("id", ""), "title": data.get("title") or name, "path": path, "data": data}
    return out


def looks_of(root, builtin=False):
    """(themes, layouts): the library's own, by name (none for the built-in library: the tool's are everyone's)."""
    if builtin:
        return [], []
    themes_dir, layouts_dir = os.path.join(root, "themes"), os.path.join(root, "layouts")
    themes = sorted(n for n in os.listdir(themes_dir) if os.path.isfile(os.path.join(themes_dir, n, "theme.json"))) if os.path.isdir(themes_dir) else []
    layouts = sorted(n[:-5] for n in os.listdir(layouts_dir) if n.endswith(".json")) if os.path.isdir(layouts_dir) else []
    return themes, layouts


def walk(outline):
    for item in outline if isinstance(outline, list) else []:
        if isinstance(item, str):
            yield {"slide": item}
        elif isinstance(item, dict) and isinstance(item.get("slide"), str):
            yield item
        elif isinstance(item, dict):
            yield from walk(item.get("items"))


def summary(name):
    """What the library page's side panel shows of a library."""
    root, builtin = root_of(name)
    slides = slides_of(root, builtin)
    by_id = {s["id"]: k for k, s in slides.items() if s["id"]}
    talks = presentations_of(root, builtin)
    themes, layouts = looks_of(root, builtin)
    return {"path": name if builtin else root, "builtin": builtin, "readonly": readonly(root, builtin),
            "presentations": [{"name": n, "id": t["id"], "title": t["title"],
                               "slides": sum(1 for i in walk(t["data"].get("outline")) if by_id.get(i["slide"]) or i["slide"] in slides)} for n, t in talks.items()],
            "slides": [{"key": k, "id": s["id"], "title": s["title"], "topic": "/".join(k.split("/")[:-2])} for k, s in sorted(slides.items())],
            "themes": themes, "layouts": layouts}


# ------------------------------------------------------------------ copying

def _free(base, relative):
    """`relative` under `base`, or with -2, -3, … when that is taken."""
    return deck.numbered(relative, lambda n: f"{relative}-{n}", lambda c: os.path.exists(os.path.join(base, c)))


def put_slide(folder, target):
    """One slide's folder written over another, or as a new one: what was there is gone, but for its picture."""
    for entry in os.listdir(target) if os.path.isdir(target) else []:
        if entry != deck.THUMB_FILE:
            gone = os.path.join(target, entry)
            shutil.rmtree(gone) if os.path.isdir(gone) else os.remove(gone)
    deck.copy_tree(folder, target, ignore=shutil.ignore_patterns(deck.THUMB_FILE, "__pycache__"), dirs_exist_ok=True)


def _copy_slide(src_root, key, dst_root, dst_slides, written, replace=False):
    """Copies one slide folder into the other library; returns the id it has there. With
    `replace`, a slide there with the same id is written over in place (its folder kept)."""
    folder = os.path.dirname(os.path.join(src_root, "slides", key))
    text = _read(os.path.join(folder, deck.SLIDE_FILE))
    slide_id = deck.id_in(text) or ""
    there = {s["id"]: k for k, s in dst_slides.items() if s["id"]}
    if slide_id and slide_id in there and _read(os.path.join(dst_root, "slides", there[slide_id])) == text:
        return slide_id  # the very same slide is there already
    if replace and slide_id and slide_id in there:
        target = os.path.dirname(os.path.join(dst_root, "slides", there[slide_id]))
        put_slide(folder, target)
        written.append(target)
        return slide_id
    if not slide_id or slide_id in there:
        slide_id = ids.fresh(set(there))
        text = deck.with_id(text, slide_id)
    # (A slide's folder is its id, format SPEC §1: a copy with a fresh id is in the folder of it.)
    wanted = os.path.dirname(os.path.dirname(key)) + "/" + slide_id
    relative = _free(os.path.join(dst_root, "slides"), wanted)
    target = os.path.join(dst_root, "slides", relative)
    deck.copy_tree(folder, target, ignore=shutil.ignore_patterns(deck.THUMB_FILE, "__pycache__"))
    with open(os.path.join(target, deck.SLIDE_FILE), "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    dst_slides[relative + "/" + deck.SLIDE_FILE] = {"id": slide_id, "title": "", "path": target}
    written.append(target)
    return slide_id


def _resolve(src_slides, reference):
    """A slide named in an outline (by id, its key or its folder) -> its key in that library, or None."""
    by_id = {s["id"]: k for k, s in src_slides.items() if s["id"]}
    if reference in by_id:
        return by_id[reference]
    for key in (reference, reference + "/" + deck.SLIDE_FILE):
        if key in src_slides:
            return key
    return None


def _remap(outline, mapping):
    out = []
    for item in outline if isinstance(outline, list) else []:
        if isinstance(item, str):
            item = {"slide": item}
        if isinstance(item, dict) and isinstance(item.get("slide"), str):
            out.append({**item, "slide": mapping.get(item["slide"], item["slide"])})
        elif isinstance(item, dict):
            out.append({**item, "items": _remap(item.get("items"), mapping)})
    return out


# What a presentation's folder holds that is not the presentation: made again (exports, pictures, caches).
NOT_CARRIED = ("exports", ".cache", deck.THUMB_FILE, "__pycache__")


def _copy_beside(folder, target):
    """The files of a presentation's folder besides presentation.json (its brief, its references.bib, …)
    into its copy, never what is made again (NOT_CARRIED) nor a folder that is a link (deck.linked:
    nothing is carried or deleted through one)."""
    def left_out(where, names):
        return {n for n in names if n in NOT_CARRIED or (where == folder and n == deck.PRES_FILE)
                or (os.path.isdir(os.path.join(where, n)) and deck.linked(os.path.join(where, n)))}
    deck.copy_tree(folder, target, ignore=left_out, dirs_exist_ok=True)


def _write_presentation(path, data):
    """As deck.py writes it: one outline item per line."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(deck.dumps(data))


def clashes(kind, name, src, dst):
    """What a copy would meet in `dst` that has the same id (or, for a theme or layout, the same
    name) but is not the same: {"presentation": its folder there or "", "slides": [keys there], "look": name or ""}.
    Empty lists and strings when nothing clashes: then Replace and Keep both come to the same."""
    src_root, src_builtin = root_of(src)
    dst_root, _ = root_of(dst)
    out = {"presentation": "", "slides": [], "look": ""}
    if kind in ("theme", "layout"):
        themes, layouts = looks_of(dst_root)
        out["look"] = name if name in (themes if kind == "theme" else layouts) else ""
        return out
    src_slides, dst_slides = slides_of(src_root, src_builtin), slides_of(dst_root)
    there = {s["id"]: k for k, s in dst_slides.items() if s["id"]}
    if kind == "slide":
        keys = [name] if name in src_slides else []
    else:
        talk = presentations_of(src_root, src_builtin).get(name)
        if not talk:
            return out
        same = [n for n, t in presentations_of(dst_root).items() if talk["id"] and t["id"] == talk["id"]]
        out["presentation"] = same[0] if same else ""
        keys = [k for k in (_resolve(src_slides, i["slide"]) for i in walk(talk["data"].get("outline"))) if k]
    for key in dict.fromkeys(keys):
        slide_id = src_slides[key]["id"]
        if slide_id in there and _read(os.path.join(dst_root, "slides", there[slide_id])) != _read(os.path.join(src_root, "slides", key)):
            out["slides"].append(there[slide_id])
    return out


def copy(kind, name, src, dst, replace=False):
    """Copies a slide (its key), a presentation with its slides (its folder name), a theme or a
    layout from library `src` into library `dst`. Returns (what it is called there, the files and
    folders written there). With `replace` what has the same id there (a theme or layout: the same
    name) is written over in place, and a replaced presentation's slides it no longer shows, that
    nothing else there shows, are removed; otherwise both are kept, the copy with fresh ids."""
    src_root, src_builtin = root_of(src)
    dst_root, dst_builtin = root_of(dst)
    if readonly(dst_root, dst_builtin or deck.is_examples(dst_root)):
        raise Refused("the built-in examples cannot be changed in an installed tool; copy into a library of your own")
    if deck.format_unknown(dst_root):  # (a library of a format this tool does not know takes nothing in: SPEC §1)
        raise Refused(deck.format_unknown(dst_root))
    if os.path.realpath(src_root) == os.path.realpath(dst_root):
        raise Refused("that is the same library")
    written = []
    dst_slides = slides_of(dst_root)
    if kind == "slide":
        src_slides = slides_of(src_root, src_builtin)
        if name not in src_slides:
            raise Refused(f"{name} is not a slide of that library")
        new_id = _copy_slide(src_root, name, dst_root, dst_slides, written, replace)
        there = next(k for k, s in dst_slides.items() if s["id"] == new_id)
        return there, written
    if kind == "presentation":
        talks = presentations_of(src_root, src_builtin)
        if name not in talks:
            raise Refused(f"{name} is not a presentation of that library")
        src_slides = slides_of(src_root, src_builtin)
        data = json.loads(json.dumps(talks[name]["data"]))
        dst_talks = presentations_of(dst_root)
        replaced = next((n for n, t in dst_talks.items() if data.get("id") and t["id"] == data["id"]), "") if replace else ""
        before = [_resolve(dst_slides, i["slide"]) for i in walk(dst_talks[replaced]["data"].get("outline"))] if replaced else []
        mapping = {}
        for item in walk(data.get("outline")):
            key = _resolve(src_slides, item["slide"])
            if key and item["slide"] not in mapping:
                mapping[item["slide"]] = _copy_slide(src_root, key, dst_root, dst_slides, written, replace)
        data["outline"] = _remap(data.get("outline"), mapping)
        taken = {t["id"] for n, t in dst_talks.items() if n != replaced}
        if not data.get("id") or data["id"] in taken:
            data["id"] = ids.fresh(taken)
        folder = replaced or _free(os.path.join(dst_root, "presentations"), name)
        target = os.path.join(dst_root, "presentations", folder)
        if replaced:
            # The slides the replaced presentation showed and this one does not, that nothing else there shows: gone.
            now = set(mapping.values())
            for key in dict.fromkeys(k for k in before if k):
                if dst_slides.get(key, {}).get("id") not in now and not _users(dst_root, key, dst_slides, but=replaced):
                    shutil.rmtree(os.path.dirname(os.path.join(dst_root, "slides", key)), ignore_errors=True)
                    written.append(os.path.dirname(os.path.join(dst_root, "slides", key)))
        _write_presentation(os.path.join(target, deck.PRES_FILE), data)
        _copy_beside(os.path.dirname(talks[name]["path"]), target)
        written.append(target)
        return folder, written
    if kind in ("theme", "layout"):
        themes, layouts = looks_of(src_root, src_builtin)
        if name not in (themes if kind == "theme" else layouts):
            raise Refused(f"{name} is not a {kind} of that library")
        if kind == "theme":
            there = name if replace else _free(os.path.join(dst_root, "themes"), name)
            if replace:
                shutil.rmtree(os.path.join(dst_root, "themes", there), ignore_errors=True)
            deck.copy_tree(os.path.join(src_root, "themes", name), os.path.join(dst_root, "themes", there))
            written.append(os.path.join(dst_root, "themes", there))
        else:
            there = name if replace else deck.numbered(name, lambda n: f"{name}-{n}", lambda c: os.path.exists(os.path.join(dst_root, "layouts", c + ".json")))
            os.makedirs(os.path.join(dst_root, "layouts"), exist_ok=True)
            deck.copy_file(os.path.join(src_root, "layouts", name + ".json"), os.path.join(dst_root, "layouts", there + ".json"))
            written.append(os.path.join(dst_root, "layouts", there + ".json"))
        return there, written
    raise Refused(f"cannot copy a {kind}")


# ------------------------------------------------------------------ moving

def _users(root, key, slides, but=None):
    """The presentations of a library that show a slide (its key)."""
    slide_id = slides.get(key, {}).get("id")
    return [n for n, t in presentations_of(root).items() if n != but
            and any(_resolve(slides, i["slide"]) == key or i["slide"] == slide_id for i in walk(t["data"].get("outline")))]


def removable(kind, name, src):
    """What a move would take out of the library it leaves: [paths]. Refused when that would leave
    a presentation there without its slide."""
    root, builtin = root_of(src)
    if readonly(root, builtin or deck.is_examples(root)):
        raise Refused("the built-in examples cannot be moved out of an installed tool, only copied")
    if deck.format_unknown(root):  # (nor gives anything up: a move out of it is refused, a copy is not)
        raise Refused(deck.format_unknown(root))
    slides = slides_of(root, builtin)
    if kind == "slide":
        users = _users(root, name, slides)
        if users:
            raise Refused(f"{name} is shown by {', '.join(users)} in that library; copy it, or take it out of them first")
        return [slides[name]["path"]]
    if kind == "presentation":
        talk = presentations_of(root)[name]
        gone = [os.path.dirname(talk["path"])]
        for item in walk(talk["data"].get("outline")):
            key = _resolve(slides, item["slide"])
            if key and not _users(root, key, slides, but=name) and slides[key]["path"] not in gone:
                gone.append(slides[key]["path"])
        return gone
    if kind == "theme":
        return [os.path.join(root, "themes", name)]
    if kind == "layout":
        return [os.path.join(root, "layouts", name + ".json")]
    raise Refused(f"cannot move a {kind}")


def commit(root, paths, subject, body):
    """One commit in that library of exactly these paths (added, changed or gone). "" when done or
    when the library keeps no history (no git), else why not."""
    if not shutil.which("git") or subprocess.run(["git", "-C", root, "rev-parse", "--git-dir"], capture_output=True).returncode:
        return ""
    relative = [os.path.relpath(p, root).replace(os.sep, "/") for p in paths]
    subprocess.run(["git", "-C", root, "add", "-A", "--", *relative], capture_output=True)
    done = subprocess.run(["git", "-C", root, "commit", "-q", "-m", f"{subject}\n\n{body}\n\n{TRAILER}", "--", *relative],
                          capture_output=True, text=True, encoding="utf-8", errors="replace")
    return "" if done.returncode == 0 or "nothing" in (done.stdout + done.stderr) else (done.stderr.strip().splitlines() or ["git said no"])[-1]


def transfer(kind, name, src, dst, move=False, replace=False):
    """Copies (or moves) a thing from one library to another, with a commit in each library that
    changed. Returns {"name": what it is called there, "said": a sentence}."""
    gone = removable(kind, name, src) if move else []
    there, written = copy(kind, name, src, dst, replace)
    dst_root, _ = root_of(dst)
    src_root, src_builtin = root_of(src)
    where_from = "the built-in examples" if src_builtin else src_root
    commit(dst_root, written, f"auto lib: {'move' if move else 'copy'} in", f"{kind} {name} from {where_from}" + (f" (here {there})" if there != name else "") + (", replacing the one here" if replace else ""))
    if move:
        for path in gone:
            if os.path.isdir(path):
                shutil.rmtree(path)
            elif os.path.exists(path):
                os.remove(path)
        commit(src_root, gone, "auto lib: move out", f"{kind} {name} to {dst_root}")
    return {"name": there, "said": f"{'Moved' if move else 'Copied'} {kind} {name}" + (f" (it is {there} there)" if there != name else "") + "."}
