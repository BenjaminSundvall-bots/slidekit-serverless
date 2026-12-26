"""Presentations and slides: a presentation for the viewer and the editor (/api/deck/<name>), a slide, the editor's
recent steps kept across reloads (.cache/undo/), comments, references, and every change to a presentation or a slide,
each one commit."""
import difflib
import gzip
import hashlib
import json
import os
import re
import time
import urllib.parse

import chat
import deck
import history as versions
import ids
import looks
import opened
import places
import proposals
from pictures import own_later
from routes import NOT_THERE


# ---------------------------------------------------------------- recent steps, across reloads
# Each slide's undo history, as the editor last had it: .cache/undo/<id>.json.gz in the library
# (never in git), its last 100 steps kept for good (Benjamin, 2026-12-01). The first step is kept
# whole and every other as the lines that changed from the one before (difflib), so a slide's 100
# steps are a few kB. A safety cap of UNDO_MB for the whole library: past it, at the server's
# start, the oldest steps of the slides edited least recently go first.
UNDO_MB = float(os.environ.get("SLIDE_DECK_UNDO_MB") or 256)


def undo_path(slide):
    key = str(slide or "")
    name = key if ids.valid(key) else hashlib.sha256(key.encode("utf-8")).hexdigest()[:24]
    return os.path.join(places.data_dir() if deck.examples_readonly() else os.path.join(deck.HOME, ".cache"), "undo", name + ".json.gz")


def steps_packed(steps):
    """[text, …] as {"base": the first, "diffs": [[[i1, i2, [lines]], …] per later step]}."""
    out, before = {"base": steps[0], "diffs": []}, steps[0].splitlines(keepends=True)
    for text in steps[1:]:
        after = text.splitlines(keepends=True)
        ops = [[i1, i2, after[j1:j2]] for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, before, after, autojunk=False).get_opcodes() if tag != "equal"]
        out["diffs"].append(ops)
        before = after
    return out


def steps_unpacked(packed):
    lines, steps = packed["base"].splitlines(keepends=True), [packed["base"]]
    for ops in packed["diffs"]:
        for i1, i2, new in reversed(ops):  # (from the end, so the earlier places stay where they were)
            lines[i1:i2] = new
        steps.append("".join(lines))
    return steps


def undo_read(slide):
    path = undo_path(slide)
    try:
        with gzip.open(path, "rt", encoding="utf-8") as f:
            kept = json.load(f)
        steps = steps_unpacked(kept) if "base" in kept else (kept.get("steps") or [])
        return {"steps": steps, "at": int(kept.get("at") or 0), "bytes": os.path.getsize(path)}
    except (OSError, ValueError, EOFError, KeyError, TypeError):
        return {"steps": [], "at": 0, "bytes": 0}


def undo_write(told):
    path = undo_path(told.get("slide"))
    if told.get("forget"):
        try:
            os.remove(path)
        except OSError:
            pass
        return {"ok": True, "bytes": 0}
    steps = [s for s in (told.get("steps") or []) if isinstance(s, str)][-100:]
    at = max(0, min(len(steps) - 1, int(told.get("at") or 0)))
    if not steps:
        return {"ok": False}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with gzip.open(path + ".saving", "wt", encoding="utf-8") as f:
        json.dump({**steps_packed(steps), "at": at, "when": time.time()}, f)
    os.replace(path + ".saving", path)
    return {"ok": True, "bytes": os.path.getsize(path)}


def undo_prune():
    """The safety cap: past UNDO_MB in all, the slides edited least recently lose their oldest steps
    first (halved, then gone), until the library is under it."""
    folder = os.path.dirname(undo_path("x"))
    if not os.path.isdir(folder):
        return
    files = sorted((os.path.getmtime(os.path.join(folder, n)), os.path.join(folder, n)) for n in os.listdir(folder) if n.endswith(".json.gz"))
    total = sum(os.path.getsize(p) for _when, p in files)
    for _when, path in files:
        if total <= UNDO_MB * 1048576:
            return
        size = os.path.getsize(path)
        try:
            with gzip.open(path, "rt", encoding="utf-8") as f:
                kept = json.load(f)
            steps = steps_unpacked(kept)
            keep = steps[len(steps) // 2:] if len(steps) > 2 else []
            if keep:
                with gzip.open(path, "wt", encoding="utf-8") as f:
                    json.dump({**steps_packed(keep), "at": max(0, int(kept.get("at") or 0) - (len(steps) - len(keep))), "when": kept.get("when")}, f)
                os.utime(path, (_when, _when))
            else:
                os.remove(path)
        except (OSError, ValueError, EOFError, KeyError, TypeError):
            os.remove(path)
        total -= size - (os.path.getsize(path) if os.path.exists(path) else 0)


def strings(value, said, empty=True):
    """value when it is a list of strings (not empty, unless `empty`); else DeckError(said)."""
    if not isinstance(value, list) or not (value or empty) or not all(isinstance(s, str) for s in value):
        raise deck.DeckError(said)
    return value


def comments_of(asked):
    """A slide's comments (app/backend/comments.py; editor/comments.js), or with ?slides=a,b,… how many are open on each."""
    import comments  # noqa: PLC0415
    if asked.get("slides"):
        return {"open": comments.open_count([s for s in asked["slides"].split(",") if s])}
    return {"comments": comments.read(asked.get("slide", ""))}


def references_of(asked):
    """Every reference a presentation can cite (?deck=…; the library's alone without), for the editor's search (editor/cite.js)."""
    import references  # noqa: PLC0415 (app/backend/references.py)
    return references.listing(deck.name_of(asked.get("deck", "")) or None, uses=asked.get("uses") == "1")  # (uses: Manage references)


def deck_answer(name, asked, query):
    """/api/deck/<name>: one answer holds the whole presentation, so a deck costs one request, not one per slide."""
    thumb = re.search(r"(?:^|&)thumb=(\d+)", query)
    if name == "_slide":
        # One slide alone, in the theme asked for: what a slide's own picture is drawn from.
        data = deck.lone(asked.get("slide", ""))
        if re.fullmatch(r"[a-z0-9-]+", asked.get("theme", "")):
            data["theme"] = {"name": asked["theme"]}
        # Nothing of any talk on it: no number, date or title in the footer (the theme's logo stays).
        data["footer"] = {"center": "", "right": ""}
        return data
    # The editor asks with ?edit=1 and gets the hidden slides too, marked as such. The
    # handout page asks with ?read=1 and gets the talk as its audience may have it:
    # without the speaker notes and the slides that are the presenter's only.
    if asked.get("staged") == "1" or asked.get("slide") or asked.get("theme"):
        # A picture of Claude's suggestion, or of one slide in the talk's theme (./slide shot, app/backend/shot.py),
        # or in another theme (the theme editor's preview).
        data = proposals.staged_bundle(name, int(thumb.group(1)) if thumb else None, asked.get("slide") or None, staged=asked.get("staged") == "1")
        if re.fullmatch(r"[a-z0-9-]+", asked.get("theme", "")):
            # Only the theme's own choices: the talk's colour belongs to its own theme.
            data["theme"] = {"name": asked["theme"]}
        return data
    # The editor (?editor=1) changes real slides only: it gets no References slides (generated).
    data = deck.bundle(name, int(thumb.group(1)) if thumb else None, everything=asked.get("edit") == "1", generated=asked.get("editor") != "1")
    if asked.get("read") == "1":
        deck.for_readers(data)
    data["notices"] = deck.notices()  # what the id index repaired lately (a copied folder, a merge)
    data["readonly_said"] = deck.format_unknown()  # (a library of a format this tool does not know: the editor says it once)
    return data


# A slide's recent steps, kept across reloads (editor.js, keepSteps).
def get_undo(a):
    return undo_read(a.get("slide", ""))


# What names a presentation by its file name: said before "Rename the file too".
def get_talk_pointers(a):
    return {"pointers": deck.talk_pointers(a.get("deck", ""))}


# One slide of the library as a presentation of its own: the editor opened on a slide and on no talk.
def get_slide(a):
    return deck.lone(a.get("slide", ""))


# A new slide's text in a layout with a fresh id, not written (editor/outline.js draws New slide from it at once).
def get_starter(a):
    return deck.starter_text(a.get("layout") or None)


def get_deck(self, asked, query, m, **_):
    return self.send_answer(lambda: deck_answer(urllib.parse.unquote(m.group(1)), asked, query), NOT_THERE, 404)


def post_undo(self, length, **_):
    # The editor's recent steps of a slide: {slide, steps, at} kept, or {slide, forget: true}.
    if length > 64 * 1024 * 1024:
        return self.send_json({"error": "too many steps"}, 413)
    try:
        told = json.loads(b"".join(self.body(64 * 1024 * 1024)) or b"{}")
    except ValueError:
        return self.send_json({"error": "bad request"}, 400)
    return self.send_json(undo_write(told))


def post_upload_asset(self, query, length, **_):
    # The editor's pictures and videos: the file itself is the body.
    if length > deck.MAX_ASSET:
        return self.send_json({"error": f"the file is larger than {deck.MAX_ASSET // 1048576} MB"}, 413)
    asked = urllib.parse.parse_qs(query)
    # Into the folder of the slide it is for (?slide=<key>); the answer is the name to write in the slide.
    slide, wanted = (asked.get("slide") or [""])[0], (asked.get("name") or [""])[0]
    if (asked.get("replace") or [""])[0] == "1":
        # "Shrink picture": the slide's own file, replaced in place (the name stays, so the slide's text does not change); a version of its own.
        if os.path.basename(wanted) != wanted or not os.path.isfile(os.path.join(os.path.dirname(deck.slide_path(slide)), wanted)):
            return self.send_json({"error": "only a file of this slide can be replaced"}, 400)
        file = deck.save_asset(slide, wanted, self.body(deck.MAX_ASSET), replace=True)
        where = os.path.join(os.path.dirname(deck.slide_path(slide)), file)
        return self.send_json({"path": file, "history": versions.commit_now([where], [versions.slide_item(slide)], "edit", "picture shrunk")})
    return self.send_json({"path": deck.save_asset(slide, wanted, self.body(deck.MAX_ASSET))})


# --- presentations: each change writes presentations/<name>.json and is one commit.
def post_new(self, request, text, **_):
    written = deck.new(text("name"), text("from") or None, text("title") or None, copy=request.get("copy") is True, theme=text("theme") or None)
    return self.send_json({"name": text("name"), "history": versions.commit_now(written, [versions.pres_item(text("name"))], "new")})


def post_retitle(self, text, name, **_):
    # The editor's bar: the title, changed in place; the file name stays. Quick changes merge as quick saves do.
    written = deck.retitle(name, text("title"))
    return self.send_json({"title": deck.load(name).get("title"), "history": versions.commit_now([written], [versions.pres_item(name)], "rename")})


def post_rename_talk(self, text, name, **_):
    # "Rename the file too": presentations/<name>.json through git, its brief, its chats and Claude's suggestions with it.
    new = text("to")
    deck.presentation_path(new)
    chat.rename_talk(name, new)
    touched = deck.rename_talk(name, new)
    opened.renamed(name, new)
    if text("title"):
        touched.append(deck.retitle(new, text("title")))
    return self.send_json({"name": new, "history": versions.commit_now(touched, [versions.pres_item(new)], "rename", f"was {name}")})


def post_archive(self, request, given, name, **_):
    archived = request.get("archived") is not False
    # One presentation ("deck"), or several ("decks", the library page's selection) as one commit.
    decks = strings(given("decks", list, [name]), "decks: a list of presentation names", empty=False)
    written = [deck.set_archived(d, archived) for d in decks]
    return self.send_json({"archived": archived, "history": versions.commit_now(written, [versions.pres_item(d) for d in decks], "edit", "archived" if archived else "back in the list")})


def post_settings(self, request, given, name, **_):
    # Anything of the talk but its outline: {"set": {"meta": {…}, "theme": {…}, "transition": "fade", "header": null}}; null takes a key away.
    manifest = deck.load(name)
    for key, value in given("set", dict, {}).items():
        if key == "size" and value is not None and deck.slide_size(value)[0] != value:
            raise deck.DeckError(f"{value} is not a slide size: 16:9, 4:3, 16:10, a4, or a width and height such as 1080x1920 "
                                 f"(each {deck.CUSTOM['least']} to {deck.CUSTOM['most']} px, the longer at most {deck.CUSTOM['ratio']} times the shorter)")
        if key != "outline":
            manifest.pop(key, None) if value is None else manifest.update({key: value})
    # {"meta_merge": {"preflight": "…"}}: single keys of "meta", the others kept as written (null takes one away).
    if isinstance(request.get("meta_merge"), dict):
        meta = dict(manifest["meta"]) if isinstance(manifest.get("meta"), dict) else {}
        for key, value in request["meta_merge"].items():
            meta.pop(str(key), None) if value is None else meta.update({str(key): str(value)})
        manifest["meta"] = meta
    carried = looks.carry_talk_fonts(manifest.get("theme")) if "theme" in given("set", dict, {}) else []
    return self.send_json({"history": versions.commit_now([deck.save(name, manifest)] + carried, [versions.pres_item(name)], "edit", "settings")})


def post_outline(self, request, text, name, where, **_):
    # The editor's list sends the whole outline, and says what it did. An item may ask for a
    # slide to be made on the way: {"new": "<topic>", "title": …, "layout": …} a new slide,
    # {"copy": "<slide>"} a copy of one (with "text", the copy's own text; with "fresh": true a new slide made from it,
    # which says it is no copy: Continue on a new slide).
    # Everything written is one commit.
    made, written = [], []

    def settle(items):
        out = []
        for item in items if isinstance(items, list) else []:
            if isinstance(item, dict) and isinstance(item.get("new"), str):
                # Without a title of its own, the heading is a placeholder ("Click to add title"), as in PowerPoint.
                slide = deck.new_slide(f"{item['new']}/{item.get('name') or 'slide'}", item.get("title") or None, item.get("layout") or None, placeholder=True,
                                       slide_id=item.get("id") if isinstance(item.get("id"), str) else None)
                written.append(where + slide)
                made.append(slide)
                item = {"slide": slide, **{k: v for k, v in item.items() if k not in ("new", "name", "title", "layout", "id")}}
            elif isinstance(item, dict) and isinstance(item.get("copy"), str):
                slide, files = deck.copy_slide(item["copy"], item.get("to") if isinstance(item.get("to"), str) else None,
                                               item.get("text") if isinstance(item.get("text"), str) else None, item.get("fresh") is True)
                written.extend(files)
                made.append(slide)
                item = {"slide": slide, **{k: v for k, v in item.items() if k not in ("copy", "to", "text", "fresh")}}
            elif isinstance(item, dict) and "chapter" in item:
                item = {**item, "items": settle(item.get("items"))}
            out.append(item)
        return out
    if text("basis") and text("basis") != deck.file_stamp(name):
        raise deck.Changed(f"presentations/{name}.json")  # before any slide is made on the way
    before = deck.slide_files(name)
    # Slide files deleted with the change (a section removed with its slides, its tickbox "Also delete the
    # slides no other presentation uses"): only those no presentation names once the outline is written;
    # one commit now, and `before` and `paths` for Bring back (the editor's Ctrl+Z).
    doomed = [deck.key_of(s) for s in request.get("delete") or [] if isinstance(s, str) and s]
    if doomed:
        uses = deck.references()
        still = [s for s in doomed if any(u["talk"] != name for u in deck.users_of(s, index=uses))]
        if still:
            raise deck.DeckError(f"{', '.join(still)}: another presentation uses it, so it is not deleted")
        known, head = deck.git(deck.HOME, "rev-parse", "HEAD")
        doomed_items = [versions.slide_item(s) for s in doomed]
    written.append(deck.set_outline(name, settle(request.get("outline")), text("basis") or None))
    if doomed:
        gone = deck.delete_slides(doomed, force=True)
        after = deck.slide_files(name)
        return self.send_json({"history": versions.commit_now(written + gone, [versions.pres_item(name)] + doomed_items, "delete"), "made": made, "files": after,
                               "before": head.strip() if known else "", "paths": [os.path.relpath(p, deck.HOME).replace(os.sep, "/") for p in gone]})
    after = deck.slide_files(name)
    items = [versions.pres_item(name)] + [versions.slide_item(s) for s in made]
    action = versions.outline_action(before, after) if not made else "reorder"
    detail = versions.reorder_detail(before, after) or ("sections" if action == "edit" else "")
    # An outline's changes in one visit to the editor are one entry (the editor names it); else one commit now.
    said = versions.touch(text("entry"), written, items, action, detail) and "" if text("entry") else versions.commit_now(written, items, action, detail)
    # The new slides' text as written, and the file's new stamp: the editor drew a new slide before this
    # answer came (outline.js quickNew) and only takes its name and id from it.
    return self.send_json({"history": said, "made": made, "files": after, "stamp": deck.file_stamp(name),
                           "texts": {s: deck.read_slide(s) for s in made}})


def post_add_reference(self, given, text, name, **_):
    # Another talk shows slides too: {"slides": [paths]}. Those it shows already are left as they are; one commit.
    wanted = [deck.key_of(s) for s in given("slides", list, [text("slide")]) if isinstance(s, str) and s]
    there = [s for s in wanted if s in deck.slide_files(name)]
    added = [s for s in dict.fromkeys(wanted) if s not in there]
    written = [deck.add_reference(name, slide) for slide in added]
    return self.send_json({"added": added, "there": there, "history": versions.commit_now(written, [versions.pres_item(name)], "reorder", f"{len(added)} added") if added else ""})


# --- slides: one file each, in the library.
# The editor writes a slide file, which also records a version in git. A slide that other
# presentations than the one being edited ("deck") show is written only with "all": true.
def post_save_slide(self, request, given, text, name, **_):
    was = given("was", str, None)
    # The file is written at once (atomically). The editor's saves of one visit to the slide
    # are one entry of the history, committed when it closes (app/backend/history.py); a version
    # brought back, or a save without an entry, is a commit of its own now.
    restoring = text("note").startswith("restored")
    done = deck.save_slide(text("file"), request.get("text"), was, text("note") or None,
                           everyone=request.get("all") is True, talk=name or None, commit=False)
    item = versions.slide_item(text("file"), done["text"])
    if text("entry") and not restoring:
        done["version"] = versions.touch(text("entry"), done.pop("paths"), [item], "edit")
    else:
        done["history"] = versions.commit_now(done.pop("paths"), [item], "restore" if restoring else "edit")
    done["rule"] = versions.state(text("entry"))
    done["file"] = deck.key_of(text("file"))
    # Its own picture is drawn again a moment later, in this talk's theme, never while saving.
    own_later(deck.key_of(text("file")), name or None, self.base)
    return self.send_json(done)


# "Save a copy just for this presentation": the slide is copied, with the new text, and this talk names the copy.
def post_detach_slide(self, given, text, name, **_):
    own, touched = deck.own_copy(name, text("file"), given("text", str, None))
    return self.send_json({"file": own, "history": versions.commit_now(touched, [versions.slide_item(own), versions.pres_item(name)], "new", "own copy")})


def post_use_instead(self, text, **_):
    # The "Used in N" panel's "Show this slide there instead": the presentations showing a copy show the slide itself (one commit).
    import uses  # noqa: PLC0415 (app/backend/uses.py)
    changed, written = uses.use_instead(text("copy"), text("slide"))
    return self.send_json({"changed": changed, "history": versions.commit_now(written, [versions.pres_item(n) for n in changed], "edit", f"{deck.folder_of(deck.key_of(text('slide')))} instead of {deck.folder_of(deck.key_of(text('copy')))}") if written else ""})


def post_comments(self, request, text, **_):
    # A slide's comments changed (editor/comments.js): {"slide", "do": "add" | "change" | "delete", …}; one commit each.
    import comments  # noqa: PLC0415 (app/backend/comments.py)
    slide, do = deck.key_of(text("slide")), text("do")
    if do == "add":
        made, written = comments.add(slide, text("text"), text("on"), text("kind") or "note", marks=request.get("marks"), area=request.get("area"))
        what = "comment added"
    elif do == "change":
        fields = {k: request[k] for k in ("text", "kind", "on", "resolved", "answer", "marks", "area") if k in request}
        made, written = comments.change(slide, text("id"), fields)
        what = ("comment resolved" if fields.get("resolved") else "comment reopened") if "resolved" in fields else "comment changed"
    elif do == "delete":
        made, written = None, comments.delete(slide, text("id"))
        what = "resolved comments deleted" if text("id") == "resolved" else "comment deleted"
    else:
        raise deck.DeckError("do: add, change or delete")
    return self.send_json({"comment": made, "comments": comments.read(slide),
                           "history": versions.commit_now([written], [versions.slide_item(slide)], "edit", what)})


def post_fetch_picture(self, text, **_):
    # Smart paste (editor/smartpaste.js): a picture's web address fetched once into the slide's folder.
    import smartpaste  # noqa: PLC0415 (app/backend/smartpaste.py)
    return self.send_json({"path": smartpaste.fetch_picture(text("slide"), text("url"))})


def post_references(self, path, text, **_):
    # The editor's Insert → Reference… (editor/cite.js): BibTeX added to the library's references.bib
    # (deduplicated by key and DOI), an entry changed, or a DOI or web page looked up (online only).
    import references  # noqa: PLC0415 (app/backend/references.py)
    if path.endswith("lookup"):
        return self.send_json(references.look_up(text("given")))
    if path.endswith("delete"):  # (Manage references: the entry goes, the slides that cite it are left as they are)
        done = references.delete(text("key"))
    else:
        done = references.add(text("bibtex")) if path.endswith("add") else references.update(text("key"), text("bibtex"))
    written = [references.library_file()] if done.get("added", True) else []
    return self.send_json({**done, "history": versions.commit_now(written, [("lib", "references", "references.bib")], "edit") if written else ""})


def post_new_slide(self, text, where, **_):
    slide = deck.new_slide(text("slide"), text("title") or None, text("layout") or None)
    return self.send_json({"file": slide, "history": versions.commit_now([where + slide], [versions.slide_item(slide)], "new")})


def post_copy_slide(self, text, **_):
    slide, written = deck.copy_slide(text("slide"), text("to") or None)
    return self.send_json({"file": slide, "history": versions.commit_now(written, [versions.slide_item(slide)], "new", "copy of " + (deck.id_of(deck.key_of(text("slide"))) or text("slide")))})


def post_move_slide(self, text, **_):
    # The library page's Move to topic: the slide's folder (its id) moves with git to another topic; talks name it by id, so none changes.
    was = deck.folder_of(text("slide"))
    slide, touched = deck.move_slide(text("slide"), text("to"))
    return self.send_json({"file": slide, "id": deck.id_of(slide), "history": versions.commit_now(touched, [versions.slide_item(slide)], "move", f"{was} → {deck.folder_of(slide)}")})


def post_name_slide(self, request, text, **_):
    # A slide's name (format SPEC §3): {"slide": its id or key, "name": the words, "" to clear it}. Its file
    # changes only in its <section>'s data-name; nothing moves. One commit; the answer is deck.set_name's.
    if not isinstance(request.get("name"), str):
        raise deck.DeckError("name: the slide's name, or \"\" to clear it")
    named = deck.set_name(text("slide"), request["name"])
    said = versions.commit_now([named["file"]], [versions.slide_item(named["slide"])], "rename", named["title"]) if named["file"] else ""
    return self.send_json({**named, "id": deck.id_of(named["slide"]), "history": said})


def post_move_topic(self, text, **_):
    touched = deck.rename_topic(text("topic"), text("to"))
    return self.send_json({"topic": text("to"), "history": versions.commit_now(touched, [("lib", text("topic"), text("topic") + " → " + text("to"))], "move")})


def post_copy_files(self, given, text, **_):
    # An element pasted from one slide into another brings the files it names: copied into
    # the target slide's folder, renamed where another file has that name there. The
    # answer maps each name to what the pasted element must say; the slide's save records them.
    mapping, _written = deck.copy_files(text("from"), text("to"), [f for f in given("files", list, []) if isinstance(f, str)])
    return self.send_json({"files": mapping})


def post_delete_slides(self, request, **_):
    # Several files, and every reference to them in every presentation, in one commit.
    slides = strings(request.get("slides"), "slides: a list of slide paths", empty=False)
    items = [versions.slide_item(s) for s in slides]
    touched = deck.delete_slides(slides, force=request.get("force") is True)
    return self.send_json({"history": versions.commit_now(touched, items, "delete")})


def post_delete_presentations(self, request, **_):
    # Presentations, and the slides chosen with them (the library page's Delete dialog), in
    # one commit. `before` is the library's last commit before it, which Bring back restores from.
    decks = strings(request.get("decks"), "decks: a list of presentation names", empty=False)
    slides = strings(request.get("slides") or [], "slides: a list of slide paths")
    known, before = deck.git(deck.HOME, "rev-parse", "HEAD")
    items = [versions.pres_item(d) for d in decks] + [versions.slide_item(s) for s in slides]
    touched = deck.delete_talks(decks, slides)
    return self.send_json({"history": versions.commit_now(touched, items, "delete"),
                           "before": before.strip() if known else "",
                           "paths": [os.path.relpath(p, deck.HOME).replace(os.sep, "/") for p in touched]})


def post_bring_back(self, request, text, **_):
    # What a deletion removed, written back from the commit before it, as one new commit.
    written = deck.bring_back(text("before"), strings(request.get("paths"), "paths: a list of files"))
    return self.send_json({"written": len(written), "history": versions.commit_now(written, versions.items_of(written), "restore", "brought back") if written else ""})
