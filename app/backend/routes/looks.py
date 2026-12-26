"""Themes and layouts (app/backend/looks.py): the lists, one theme or layout for its editor, their CSS
(/theme/looks/…), the editors' unsaved drafts, and the changes, each one commit in the library's themes/ or layouts/."""
import os
import re
import urllib.parse
import uuid

import deck
import fonts as typefaces
import history as versions
import looks
from routes.fonts import fonts


# The theme and layout editors' unsaved drafts, by a token the preview's address names: shown, never written.
DRAFTS = {}


def look_item(kind, name):
    """(kind, id, title) of a theme or layout, for the history: its label where it has one."""
    try:
        label = (looks.resolve(kind, name)[0] or {}).get("label") or name
    except Exception:  # noqa: BLE001 (a look just deleted)
        label = name
    return (kind, name, label)


def code_samples(limit=2):
    """Slides of the library with a code block, for the theme editor's preview of its code colours."""
    texts = deck.index()["texts"]
    return [slide for slide in sorted(texts) if "<pre" in texts[slide]][:limit]


def looks_listing(_asked):
    """The library page's Themes and Layouts tabs, the editor's theme picker and layout gallery."""
    layouts = looks.listing("layout")
    talks = [t["name"] for t in deck.library()[0] if not t.get("archived")] or deck.names()
    # Real slides to preview a theme or layout on: a few that use each layout, drawn in a talk of the library.
    return {"themes": looks.listing("theme"), "layouts": layouts, "editable": looks.library_dir("theme") is not None,
            "fonts": fonts(), "version": looks.tool_version(), "default_theme": looks.DEFAULT_THEME,
            "talk": talks[0] if talks else "", "samples": {**{l["name"]: l["used"][:3] for l in layouts}, "code": code_samples()},
            "code_styles": {k: looks.complete_code(v) for k, v in looks.CODE_STYLES.items()}, "code_roles": looks.CODE_ROLES}


def users_of(kind, used):
    """What uses a look, as the delete warning lists it (core/delete.js): a theme's presentations with their titles,
    a layout's slides with their names and ids. [{"key", "title", "id"}], in `used`'s order."""
    if kind == "theme":
        titles = {name: (manifest.get("title") or name) for name, manifest in deck.manifests() if name in used}
        return [{"key": name, "title": titles.get(name, name), "id": name} for name in used]
    found, uses = deck.index(), deck.references()
    return [{"key": slide, "title": deck.slide_title(found["texts"].get(slide, ""), uses.get(slide)), "id": found["of"].get(slide, "")} for slide in used]


def look_data(asked):
    """One theme or layout, for its editor."""
    kind, name = looks.check_kind(asked.get("kind", "")), asked.get("name", "")
    data, where, source = looks.resolve(kind, name)
    own = ""
    if kind == "theme":
        # The editor shows a theme as it draws: what it extends filled in (saving writes only what differs).
        data = {**looks.effective(name), **({"based_on": data["based_on"]} if data.get("based_on") else {})}
        data["scheme"] = looks.scheme_of(data)
        data["palette"] = looks.palette_of(data)
        data["code"] = looks.code_of(data)
        data.pop("dark", None)
        if not data.get("extends"):
            data.pop("extends", None)
        try:
            with open(os.path.join(where, "theme.css"), encoding="utf-8") as f:
                own = f.read()
        except OSError:
            own = ""
    used = looks.usage(kind, data.get("name") or name)
    return {"data": data, "css": own, "source": source, "used": used, "users": users_of(kind, used),
            "fonts":[family for family, _file in looks.fonts_of(name)] if kind == "theme" else [],
            "builtin": looks.resolve(kind, name)[2] != "library"}


# (Handler.send_looks: a method of the server's handler, self.send_looks)
def send_looks(self, path, asked):
    """/theme/looks/…: the layouts and a theme as CSS, made from their files (app/backend/looks.py),
    the library's where it has its own; the files in a theme's folder (logos, fonts); the library's own fonts."""
    draft = DRAFTS.get(asked.get("draft", ""))
    try:
        m = re.fullmatch(r"/theme/looks/fonts/([^/]+)", path)
        if m:  # (a font file of the library's fonts/ folder, else of the tool's, as a theme names it: app/backend/fonts.py)
            file = urllib.parse.unquote(m.group(1))
            found = typefaces.file_path(file)
            if not found:
                return self.send_error(404)
            with open(found, "rb") as f:
                return self.send_bytes(f.read(), looks.FONT_TYPES.get(os.path.splitext(file)[1].lower(), "application/octet-stream"))
        if path == "/theme/looks/fonts.css":  # (the fonts a presentation's slides name themselves: theme/deck.js)
            names = [n for n in asked.get("names", "").split("|") if n.strip()]
            return self.send_bytes("\n".join(looks.slide_font_faces(names)).encode(), "text/css; charset=utf-8")
        if path == "/theme/looks/layouts.css":
            return self.send_bytes(looks.layouts_css(draft if draft and draft["kind"] == "layout" else None).encode(), "text/css; charset=utf-8")
        m = re.fullmatch(r"/theme/looks/theme/([a-z0-9-]+)\.css", path)
        if m:
            mine = draft if draft and draft["kind"] == "theme" and draft["name"] == looks.ALIASES.get(m.group(1), m.group(1)) else None
            return self.send_bytes(looks.theme_css(m.group(1), draft=mine).encode(), "text/css; charset=utf-8")
        m = re.fullmatch(r"/theme/looks/theme/([a-z0-9-]+)/((?:fonts/)?[A-Za-z0-9][A-Za-z0-9._-]*)", path)
        if m:
            _data, where, _src = looks.resolve("theme", m.group(1))
            file = os.path.join(where, m.group(2))
            if not os.path.isfile(file) or m.group(2).endswith((".json", ".css")):
                return self.send_error(404)
            with open(file, "rb") as f:
                return self.send_bytes(f.read(), self.guess_type(file))
    except (deck.DeckError, OSError) as e:
        return self.send_error(404, str(e))
    return self.send_error(404)


def get_looks_files(self, path, asked, **_):
    return self.send_looks(path, asked)


def post_look_upload(self, query, length, **_):
    # The theme editor's logo per background, or a font dropped into the theme's folder: the file is the body; one commit.
    asked = {k: v[0] for k, v in urllib.parse.parse_qs(query).items()}
    if length > 5 * 1024 * 1024:
        return self.send_json({"error": "a logo or font is at most 5 MB"}, 413)
    written = looks.save_file(looks.check_name(asked.get("name", "")), asked.get("role", ""), asked.get("file", ""), self.body(5 * 1024 * 1024))
    return self.send_json({"file": os.path.basename(written[-2] if asked.get("role") in ("light", "dark") else written[-1]),
                           "history": versions.commit_now(written, [("theme", asked.get("name"), asked.get("name"))], "edit", "font" if asked.get("role") == "font" else asked.get("role") + " logo")})


def post_look_draft(self, given, text, **_):
    # The theme or layout editor's unsaved state, to be shown in its preview: kept in memory only.
    kind, look = looks.check_kind(text("kind")), looks.check_name(text("name"))
    data = given("data", dict, {})
    tidy = looks.tidy_theme(data, look) if kind == "theme" else looks.tidy_layout(data, look)
    token = uuid.uuid4().hex[:12]
    DRAFTS[token] = {"kind": kind, "name": look, "data": tidy, "css": given("css", str, None)}
    while len(DRAFTS) > 200:
        DRAFTS.pop(next(iter(DRAFTS)))
    return self.send_json({"draft": token, "css": looks.layout_css({**tidy, "name": look}) if kind == "layout" else ""})


# --- themes and layouts (app/backend/looks.py): each change in the library's themes/ or layouts/ is one commit.
def post_look(self, path, request, given, text, **_):
    action, kind, look = path[len("/api/look/"):], looks.check_kind(text("kind")), looks.check_name(text("name"))
    if action == "save":
        written = looks.save(kind, look, given("data", dict, {}), given("css", str, None))
        return self.send_json({"history": versions.commit_now(written, [look_item(kind, look)], "edit")})
    if action == "footer" and kind == "theme":
        # The editor's "Use for the theme…": one slot of the theme's footer (editor/footer.js).
        written = looks.set_footer(look, text("slot"), text("text"))
        return self.send_json({"history": versions.commit_now(written, [look_item(kind, look)], "edit", "footer " + text("slot"))})
    if action == "reset":
        return self.send_json({"history": versions.commit_now(looks.reset(kind, look), [look_item(kind, look)], "restore", "the built-in")})
    if action == "duplicate":
        new = looks.check_name(text("to"))
        return self.send_json({"name": new, "history": versions.commit_now(looks.duplicate(kind, look, new, text("label")), [look_item(kind, new)], "new", f"from {look}")})
    if action == "duplicate-dark" and kind == "theme":
        # "Duplicate as dark": a theme of the library's own extending this one, with a dark palette made from its own.
        new = looks.check_name(text("to") or f"{look}-dark")
        return self.send_json({"name": new, "history": versions.commit_now(looks.duplicate_dark(look, new, text("label")), [look_item("theme", new)], "new", f"{look} as dark")})
    if action == "rename":
        # Only the name people see: the file's name, which the slides hold, stays.
        was = look_item(kind, look)[2]
        written = looks.rename(kind, look, text("label"))
        return self.send_json({"history": versions.commit_now(written, [look_item(kind, look)], "edit", f"renamed from {was}")})
    if action == "delete":
        return self.send_json({"history": versions.commit_now(looks.delete(kind, look, force=request.get("force") is True), [look_item(kind, look)], "delete")})
    if action == "apply" and kind == "layout":
        # The Layout panel's "Apply to all slides using it…": first the list (dry), then the slides chosen, one commit.
        if request.get("dry") is True:
            return self.send_json({"slides": looks.apply_layout(look, dry=True)})
        files = [f for f in request.get("files") or [] if isinstance(f, str)]
        written, texts = looks.apply_layout(look, files)
        said = f"applied the layout {look} to {len(written)} slide{'s' if len(written) != 1 else ''}"
        return self.send_json({"texts": texts, "history": versions.commit_now(written, [look_item(kind, look)], "edit", said) if written else ""})
    return self.send_json({"error": "no such action"}, 404)
