"""The pictures' addresses: whether pictures can be drawn here, a talk's pictures (/thumbnails/), a slide's own
(/api/slide-thumb). The drawer itself is app/backend/pictures.py."""
import os
import re
import sys
import urllib.parse

import deck
from pictures import RENDER, own_job, picture

PICTURES = (".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".svg")


# Whether pictures of slides can be drawn here: true, false, or null while the server is finding out (probe);
# and with which browser ("Google Chrome", "Playwright's Chromium"), or null.
def get_pictures(_a):
    return {"pictures": RENDER["possible"], "browser": RENDER["browser"] if RENDER["possible"] else None}


# The picture files the library's slides have, newest first (the Background panel's From the library…): each one's
# place under slides/ and its address. A slide's own picture (thumbnail.png) is not one.
def library_pictures(_a):
    out = []
    for key, folder in deck.slide_folders(deck.slides_dir()):
        topic = key.rpartition("/")[0]
        for where, _dirs, files in os.walk(folder):
            for name in files:
                if name.lower().endswith(PICTURES) and name != deck.THUMB_FILE and not name.startswith("."):
                    full = os.path.join(where, name)
                    out.append((os.path.getmtime(full), topic + "/" + os.path.relpath(full, folder).replace(os.sep, "/")))
    return {"pictures": [{"path": path, "url": "/slides/" + urllib.parse.quote(path)} for _when, path in sorted(out, reverse=True)]}


# (Handler.send_picture: a method of the server's handler, self.send_picture)
def send_picture(self, name, n, asked):
    try:
        key, path, later = picture(name, n, self.base)
        if later:
            # Being drawn: an empty answer, which the page takes as "ask again in a moment".
            return self.send_empty(202)
        if path is None:
            # Said once per presentation, not per request; 410 where none can be drawn at all, so
            # a page asks no more (the pages ask /api/pictures, but a stray one is told for good).
            if name not in RENDER["missed"]:
                RENDER["missed"].add(name)
                sys.stderr.write(f"serve: {name}: some slides have no picture{' (none can be drawn here)' if RENDER['possible'] is False else ''}; the pages show them live or by title\n")
            return self.send_error(410 if RENDER["possible"] is False else 404, "no picture; the page shows the slide live")
        with open(path, "rb") as f:
            body = f.read()
    except (deck.DeckError, OSError, UnicodeDecodeError) as e:
        return self.send_error(404, str(e))
    # Asked for by its hash: the browser may keep it for good and never ask again.
    return self.send_bytes(body, "image/png", keep=asked == key)


def get_thumbnail(self, query, m, **_):
    asked = re.search(r"(?:^|&)k=([0-9a-f]+)", query)
    return self.send_picture(m.group(1), int(m.group(2)), asked.group(1) if asked else None)


def get_slide_thumb(self, asked, query, **_):
    # A slide's own picture from its folder; a missing one is drawn now (202: ask again in a moment).
    try:
        slide = deck.key_of(asked.get("slide", ""))
        file = deck.thumbnail_path(slide)
        deck.slide_path(slide)
        if not os.path.isfile(file) and RENDER["possible"] is not False:
            own_job(slide, None, self.base).wait(0.03)
        if os.path.isfile(file):
            # With ?v= (the picture's version, deck.own_picture) the address changes when the
            # picture does: the browser keeps it and a search shows it from memory.
            with open(file, "rb") as f:
                return self.send_bytes(f.read(), "image/png", keep=re.search(r"(?:^|&)v=\d+", query) is not None)
        if RENDER["possible"] is not False:
            return self.send_empty(202)
        return self.send_error(410, "no picture; it cannot be drawn here")
    except (deck.DeckError, OSError) as e:
        return self.send_error(404, str(e))
