"""Fonts: the families a theme may name, the Fonts window, and Get a font… (app/backend/fonts.py; fetched from
Google Fonts only when asked)."""
import uuid

import deck
import fonts as typefaces
import history as versions
import looks


FETCHED = {}  # Get a font…: what Google Fonts sent, by a token, until Keep it (kept) or Cancel (never asked for again; the newest few only)


def fonts():
    """The font families a theme may name: the library's own (its fonts/ folder), then those installed here (read once)."""
    return typefaces.choices()


# The Fonts window (core/fonts.js): the library's, your fonts folder's, the tool's and the installed fonts; whether the
# open library is one fonts may be kept in.
def get_fonts(_a):
    return {**typefaces.listing(), "own": not deck.is_examples()}


def post_fonts_look(self, text, **_):
    # The theme editor's Get a font… (app/backend/fonts.py): fetched only now, asked for by name; nothing is kept until /api/fonts/keep.
    try:
        found = typefaces.look(text("name"))
    except typefaces.FontError as e:
        return self.send_json({"error": str(e)}, 400)
    token = uuid.uuid4().hex
    while len(FETCHED) >= 4:
        FETCHED.pop(next(iter(FETCHED)))
    FETCHED[token] = found
    return self.send_json({"token": token, **{k: found[k] for k in ("family", "styles", "size", "bytes", "licence", "link", "from")}})


def post_fonts_keep(self, text, **_):
    found = FETCHED.pop(text("token"), None)
    if found is None:
        return self.send_json({"error": "that font is no longer waiting to be kept: get it again"}, 400)
    if deck.is_examples():
        return self.send_json({"error": "there is no library of your own open to keep it in (./slide library init)"}, 400)
    written = typefaces.keep(found)
    return self.send_json({"family": found["family"], "fonts": fonts(),
                           "history": versions.commit_now(written, [("lib", "fonts", found["family"])], "new", "font from Google Fonts")})


def post_fonts_bring(self, text, **_):
    # The editor's font list: a font picked from your fonts folder or this computer's installed ones, copied into
    # the library's fonts/ (app/backend/fonts.py bring) in one version; nothing fetched. "said": why one stays here only.
    if deck.is_examples():
        return self.send_json({"written": 0, "said": "", "history": ""})
    written, said = typefaces.bring(text("family"))
    return self.send_json({"written": len(written), "said": said,
                           "history": versions.commit_now(written, [("lib", "fonts", text("family"))], "new", "font for a slide's text") if written else ""})


def post_fonts_remove(self, request, text, **_):
    # The Fonts window's Remove: first (no "really") who still uses it, then the files gone; the library's in one version.
    family, place = text("family"), text("where")
    if request.get("really") is not True:
        return self.send_json({"users": looks.font_users(family)})
    try:
        gone = typefaces.remove(family, place)
    except typefaces.FontError as e:
        return self.send_json({"error": str(e)}, 400)
    history = versions.commit_now(gone, [("lib", "fonts", family)], "delete") if place == "library" else ""
    return self.send_json({"removed": len(gone), "history": history})
