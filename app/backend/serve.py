#!/usr/bin/env python3
"""Serve the pages on 127.0.0.1 and open the library page (or one presentation's editor).

A web server is needed because YouTube embeds refuse to play from a file:// page, and because
the page fetches its slides. Only the Python standard library is used. Besides files it answers:
  GET  /presentations/<name>/   the viewer, the one page for any presentation (viewer/index.html):
                                ?present the cockpit, ?read Read (?study, its earlier name, too), ?single, ?audience
  GET  /api/deck/<name>         a presentation's settings and the text of every slide it names, in order
  GET  /api/presentations, /api/talk/<name>   the list of talks, and one talk's slides, for the library page
  GET  /api/library, /api/search, /api/refs   every slide of the library; slides by words; who shows a slide
  GET  /api/uses, POST /api/use-instead   every place a slide shows and its likely copies; a copy's presentations
                                show the slide instead, one commit (app/backend/uses.py, editor/uses.js)
  GET  /api/history, /api/version   a slide file's versions from git log, and the text of one
  GET  /api/starter?layout=   a new slide's text with a fresh id, not written (the editor's New slide draws it at once)
  GET  /api/server   {stale}: whether the Python on disk changed since this server started (the pages say "restart it")
  GET  /api/measure?deck=   the talk with each thing keyed, for the measuring page (/presentations/<name>/?measure)
  POST /api/convert   {presentation, format, withNotes, noPresenter, measured, pictures}: a PowerPoint file written (app/convert/),
                      its place, what it shows differently and whether it has the speaker notes (without withNotes:
                      the format's default, convert.WITH_NOTES) and the presenter-only parts (noPresenter: left out, as
                      --no-presenter); fetched as the other exports are (GET /api/exported); Beamer as one .zip
  POST /api/convert?file=<name>[&with=<[[name, size], …]>][&as=<name>][&look=0|1]   the file as the body: a .pptx or
                      .tex imported as a new presentation (a PowerPoint file with its own look as a theme unless
                      look=0, ./slide import --plain; look=1 as --theme), {name, said, slides, report, missing} (./slide import's work, app/convert's
                      import_file); `with`: the files a .tex uses, before it in the body, put beside it (import_now)
  GET  /thumbnails/<name>/<n>.png   a picture of slide n of a talk, drawn once and kept
  GET  /api/chat, /api/chat/wait, /api/chat/sessions   a talk's chat with Claude Code (app/backend/chat.py)
  GET  /api/chat/suggestions   Claude's suggestions not yet decided (app/backend/proposals.py)
  POST /api/chat/send, /new, /connect, /disconnect, /rename, /forget   the same; they write only .cache/
  POST /api/chat/accept, /api/chat/discard   decide suggestions; accepted ones are written as one commit
  GET  /api/preferences, /api/preferences/version, /core/chrome-user.css   the tool's own preferences (app/backend/prefs.py)
  POST /api/preferences, /api/preferences/scheme   write ~/.config/slide-deck/ (settings.json, schemes/), never the library
  POST /api/new, /api/archive, /api/settings, /api/outline, /api/add-reference
       write a presentation file (presentations/<name>.json), each as one git commit
  POST /api/save-slide, /api/detach-slide, /api/new-slide, /api/copy-slide, /api/move-slide,
       /api/name-slide, /api/move-topic, /api/delete-slides, /api/upload-asset, /api/copy-files,
       /api/delete-presentations (with chosen slides), /api/bring-back (what a deletion removed)
       write the library (a folder per slide, slides/<topic>/<id>/), each as one commit
Slides are named here by their key ("<topic>/<id>/slide.html"); presentation files name them
by id, and deck.load/save turn the one into the other. Answers about talks and the library carry
"notices": what the id index repaired lately (deck.notices), for the pages to say once.
This is the one file API every page uses; app/backend/deck.py is the model behind it and behind
the command line. It listens on 127.0.0.1 only and takes writes only from its own pages (see
local_request), and every path it is given is kept inside slides/ and presentations/.
"""
import argparse
import functools
import http.server
import json
import os
import re
import signal
import subprocess
import sys
import threading
import urllib.parse
import uuid
import webbrowser

sys.dont_write_bytecode = True  # no app/backend/__pycache__: the project writes nothing but talks
import deck  # noqa: E402  (app/backend/deck.py, next to this file)
import chat  # noqa: E402  (app/backend/chat.py: the editor's chats with Claude Code, an optional add-on)
import proposals  # noqa: E402  (app/backend/proposals.py: Claude's suggestions, staged and decided piece by piece)
import looks  # noqa: E402  (app/backend/looks.py: themes and layouts, built in and the library's)
import sync  # noqa: E402  (app/backend/sync.py: the History panel's git: status, upstream, push, pull, the commit list)
import history as versions  # noqa: E402  (app/backend/history.py: entries of the version history, automatic or manual)
import places  # noqa: E402  (app/backend/places.py: the config and data folders on each platform)
import opened  # noqa: E402  (app/backend/opened.py: when each presentation was last opened, for the library page)
import routes  # noqa: E402  (app/backend/routes/: every address in one table, a file per area)
from pictures import RENDER, backfill, refresh_later, probe  # noqa: E402  (app/backend/pictures.py: the slides' pictures)
from routes.slides import undo_prune  # noqa: E402

VENDOR = [deck.vendor_dir()]  # where /vendor/ is served from (set again once main() has made sure it is there)


DEFAULT_PORT = 8770


routes.live.code_changed()  # what this server was started with (GET /api/server compares)
# What may be posted while an installed tool's own examples are the open library (deck.examples_readonly).
READONLY_OK = {"/api/library/init", "/api/preferences", "/api/preferences/scheme", "/api/look/draft", "/api/export", "/api/convert",
               "/api/choose-file", "/api/reveal"}
# What may be posted while the open library is of a format this tool does not know (deck.format_unknown, SPEC §1):
# what writes nothing into it; an import (/api/convert?file=…) writes, and is refused.
FORMAT_OK = READONLY_OK - {"/api/library/init"}


QUIET_POSTS = {"/api/undo", "/api/beat", "/api/close-entry", "/api/live", "/api/look/draft", "/api/preferences", "/api/convert"}


class Part:
    """The part of an open file that a Range asked for: reads stop at its end."""

    def __init__(self, f, length):
        self.f, self.left = f, length

    def read(self, n=-1):
        n = self.left if n is None or n < 0 else min(n, self.left)
        data = self.f.read(n) if n else b""
        self.left -= len(data)
        return data

    def close(self):
        self.f.close()


class Handler(http.server.SimpleHTTPRequestHandler):
    server_version = "slide-deck"

    def log_message(self, format, *args):
        # (A picture that is not there is said once per presentation, by send_picture: not per request.)
        if getattr(self, "path", "").startswith(("/thumbnails/", "/api/slide-thumb")):
            return
        if str(args[1] if len(args) > 1 else "").startswith(("4", "5")):
            sys.stderr.write("serve: " + format % args + "\n")

    def end_headers(self):
        # Slides are edited between reloads: the browser may keep a copy but must ask whether it
        # is still current, which costs a few bytes instead of the file.
        if not self.keeps:
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    keeps = False  # set while answering with a picture whose address changes when it does

    def send_head(self):
        # A video file is played from any point: the browser asks for a part of the file (a Range)
        # and gets that part, which is what lets a player seek, from its own bar or from the
        # speaker view. Without it Chromium plays from the start and cannot jump anywhere.
        match = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range", "").strip())
        path = self.translate_path(self.path)
        if not match or match.groups() == ("", "") or not os.path.isfile(path):
            return super().send_head()
        size = os.path.getsize(path)
        first, last = match.groups()
        start, end = (max(0, size - int(last)), size - 1) if first == "" else (int(first), min(size - 1, int(last) if last else size - 1))
        if start >= size or start > end:
            self.send_response(416)
            self.send_header("Content-Range", f"bytes */{size}")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return None
        f = open(path, "rb")
        f.seek(start)
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(path))
        self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Accept-Ranges", "bytes")
        self.end_headers()
        return Part(f, end - start + 1)

    @property
    def base(self):
        """This server's address, for the pictures' drawer."""
        return f"http://127.0.0.1:{self.server.server_address[1]}/"

    send_picture = routes.pictures.send_picture  # (routes/pictures.py: self.send_picture)

    def hidden(self):
        """Dot-files (.git, .claude, .project.toml) are not part of the deck."""
        path = self.path.split("?", 1)[0].split("#", 1)[0]
        return any(part.startswith(".") for part in path.split("/") if part)

    def send_json(self, payload, status=200):
        self.send_bytes(json.dumps(payload, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8", status)

    def send_answer(self, make, errors, status):
        """make()'s answer as JSON; one of `errors` said as {"error": …} with `status`."""
        try:
            return self.send_json(make())
        except errors as e:
            return self.send_json({"error": str(e)}, status)

    def send_bytes(self, body, kind, status=200, keep=False):
        """keep: a picture whose address changes when it does, which the browser may keep for good."""
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        if keep:
            self.send_header("Cache-Control", "max-age=31536000, immutable")
            self.keeps = True
        self.end_headers()
        self.keeps = False
        self.wfile.write(body)

    def send_empty(self, status, location=None):
        """No body: 202 (being drawn, ask again in a moment) or a 302 to `location`."""
        self.send_response(status)
        if location:
            self.send_header("Location", location)
        self.send_header("Content-Length", "0")
        self.end_headers()

    send_looks = routes.looks.send_looks  # (routes/looks.py: self.send_looks)

    def do_GET(self):
        if self.hidden():
            return self.send_error(404)
        path, _, query = self.path.partition("?")
        asked = {key: values[0] for key, values in urllib.parse.parse_qs(query).items()}
        # A presentation may be named by its id (as the tool links since 2026-12-01) or its name (its
        # folder): from here on, every route and parameter has the name.
        for key in ("talk", "deck"):
            if asked.get(key):
                asked[key] = deck.name_of(asked[key])
        named = re.match(r"^/(api/talk|api/deck|presentations|thumbnails)/([^/]+)(/.*)?$", path)
        if named and named.group(2) != "_slide":
            path = f"/{named.group(1)}/{urllib.parse.quote(deck.name_of(urllib.parse.unquote(named.group(2))), safe='')}{named.group(3) or ''}"
        route = routes.GETS.get(path)
        if route:
            make, errors, status = route
            return self.send_answer(lambda: make(asked), errors, status)
        if path == "/favicon.ico":
            # The library's icon (the pages set their own from core.js; scripts/icons.py writes the files).
            with open(os.path.join(deck.APP, "core", "icons", "library.svg"), "rb") as f:
                return self.send_bytes(f.read(), "image/svg+xml")
        route, m = routes.find("GET", "page", path)
        if route:
            return route.handler(self, path=path, query=query, asked=asked, m=m)
        if path.startswith("/vendor/") and path.endswith(".css") and asked.get("layer"):
            # reveal.js's and KaTeX's stylesheets in a layer of deck.css's cascade (looks.layered): ?layer=vendor.
            try:
                with open(self.translate_path(path), encoding="utf-8") as f:
                    return self.send_bytes(looks.layered(asked["layer"], f.read()).encode("utf-8"), "text/css; charset=utf-8")
            except (OSError, ValueError) as e:
                return self.send_error(404, str(e))
        # The pages, each in its own folder: the library at /, /editor/, and the viewer for every talk.
        if path == "/":
            self.path = "/library/index.html"
        flags = urllib.parse.parse_qs(query, keep_blank_values=True)
        then = "&slide=" + urllib.parse.quote(asked["slide"], safe="") if asked.get("slide") else ""
        # The speaker view and the handout page were pages of their own; they are modes of the viewer now.
        if path in ("/presenter/", "/handout/") and asked.get("talk"):
            mode = "present" + ("&embedded" if "embedded" in flags else "") if path == "/presenter/" else "read"
            return self.send_empty(302, f"/presentations/{urllib.parse.quote(asked['talk'], safe='')}/?{mode}" + then)
        m = re.match(r"^/presentations/([^/]+)/$", path)
        if m and "edit" in flags:
            # The editor's address before it was a page of its own.
            return self.send_empty(302, "/editor/?talk=" + m.group(1) + then)
        # An opening, for the library page's Last opened (app/backend/opened.py): the editor's page, or the
        # viewer as Presenter view, Study or Read. Not the pictures' drawer, the audience's window or a preview.
        if path == "/editor/" and asked.get("talk"):
            self.opened(asked["talk"])
        elif m and any(k in flags for k in ("present", "study", "read")) and not any(k in flags for k in ("thumb", "audience", "embedded")):
            self.opened(urllib.parse.unquote(m.group(1)))
        if m:
            # Every presentation is shown by the same page, the viewer, in the mode its address names.
            self.path = "/viewer/index.html"
        return super().do_GET()

    @staticmethod
    def opened(talk):
        try:
            name = deck.name_of(talk)
            if name in deck.names():
                opened.record(name)
        except (deck.DeckError, OSError, ValueError):
            pass

    def do_HEAD(self):
        if self.hidden():
            return self.send_error(404)
        return super().do_HEAD()

    def translate_path(self, path):
        """Files are served from the project folder, except that /slides/ (the library: a slide's
        pictures and videos are fetched from there) follows deck.HOME when that points somewhere else,
        and the pages' own folders (/core/, /editor/, …) are in app/ (deck.tool_file)."""
        clean = urllib.parse.unquote(path.split("?", 1)[0].split("#", 1)[0])
        if clean.startswith(("/slides/", "/vendor/")):
            # /vendor/: reveal.js and KaTeX, the tool's own vendor/ or the user's data folder for an installed package.
            parts = [part for part in clean.split("/")[2:] if part and part not in (".", "..")]
            return os.path.join(deck.slides_dir() if clean.startswith("/slides/") else VENDOR[0], *parts)
        if clean.lstrip("/").split("/")[0] in deck.PAGES:
            return deck.tool_file(clean)
        return super().translate_path(path)

    def local_request(self):
        """Only this machine's own pages may write. The request must be addressed to this
        server by its local name, must not come from another site's page (Origin), and must be
        JSON or carry the X-Slide-Deck header: a page of another site can send neither here
        without asking first, and the question (OPTIONS) is never answered."""
        port = self.server.server_address[1]
        allowed = {f"127.0.0.1:{port}", f"localhost:{port}"}
        origin = self.headers.get("Origin")
        return (self.headers.get("Host") in allowed
                and (self.headers.get("Content-Type", "").split(";")[0].strip() == "application/json"
                     or self.headers.get("X-Slide-Deck") == "1")
                and (origin is None or origin in {"http://" + host for host in allowed}))

    def body(self, limit):
        """The request's body in pieces, at most `limit` bytes of it."""
        left = min(int(self.headers.get("Content-Length") or 0), limit + 1)
        while left > 0:
            chunk = self.rfile.read(min(left, 65536))
            if not chunk:
                break
            left -= len(chunk)
            yield chunk

    def do_POST(self):
        path, _, query = self.path.partition("?")
        if not self.local_request():
            return self.send_json({"error": "refused"}, 403)
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return self.send_json({"error": "bad request"}, 400)
        if path not in QUIET_POSTS:
            # Whatever this changes (a slide, a talk's order, its theme, a pull), the pictures it
            # makes stale are drawn in the background once nothing has changed for a moment.
            refresh_later(self.base)
        route, _m = routes.find("POST", "raw", path)
        if route:
            return route.handler(self, path=path, query=query, length=length)
        # Whatever is written now must show in the next answer: what is kept in memory about
        # the talks (the list, the search, the dates) is looked at afresh after every write.
        deck._LIBRARY["at"] = deck._CHANGES["at"] = deck._INDEX["at"] = deck._PRES["at"] = 0.0
        RENDER["keys"].clear()
        # An installed tool's own examples are never written to (deck.examples_readonly): only what
        # does not change them is done (making or opening a library, copying from them, preferences, export).
        if deck.examples_readonly() and not (path in READONLY_OK or path.startswith("/api/libraries/")):
            return self.send_json({"error": deck.READONLY_SAID}, 403)
        # A library of a format this tool does not know is read, presented and exported, never written to (SPEC §1).
        unknown = deck.format_unknown()
        if unknown and (not (path in FORMAT_OK or path.startswith("/api/libraries/")) or (path == "/api/convert" and "file" in urllib.parse.parse_qs(query))):
            return self.send_json({"error": unknown}, 403)
        try:
            route, _m = routes.find("POST", "body", path)
            if route:
                return route.handler(self, path=path, query=query, length=length)
            if length > 2 * deck.MAX_SLIDE:
                return self.send_json({"error": "the request is too large"}, 413)
            try:
                request = json.loads(b"".join(self.body(2 * deck.MAX_SLIDE)) or b"{}")
                if not isinstance(request, dict):
                    raise ValueError("expected an object")
            except ValueError as e:
                return self.send_json({"error": f"bad request: {e}"}, 400)
            def given(key, kind, default):
                """The request's value for key when it is of that kind, else the default."""
                return request.get(key) if isinstance(request.get(key), kind) else default
            text = lambda key: given(key, str, "")  # noqa: E731
            name =deck.name_of(text("deck"))  # (its id, or its name)
            if name:
                deck.presentation_path(name)  # a name that is not a plain name is refused before anything is done with it
            where = os.path.join(deck.slides_dir(), "")
            # What a handler is given (routes/__init__.py): it takes what it uses.
            context = {"path": path, "query": query, "length": length, "request": request, "given": given, "text": text,
                       "name": name, "where": where}
            route, _m = routes.find("POST", "json", path)
            if route:
                return route.handler(self, **context)
            # Half-done git work in the library (a merge, a rebase…) is not written into: nothing is
            # saved until it is finished. The server never switches branches, stashes, resets or pushes.
            busy = deck.git_busy(deck.HOME) if path != "/api/export" else ""
            if busy:
                return self.send_json({"error": busy}, 409)
            route, _m = routes.find("POST", "write", path)
            if route:
                return route.handler(self, **context)
        except looks.Used as e:
            return self.send_json({"error": str(e), "used": e.users}, 409)
        except proposals.SharedSlides as e:
            return self.send_json({"error": str(e), "shared_slides": e.slides}, 409)
        except chat.Busy as e:
            return self.send_json({"error": str(e), "busy": True}, 409)
        except deck.Shared as e:
            return self.send_json({"error": str(e), "shared": e.users}, 409)
        except deck.Changed as e:
            return self.send_json({"error": str(e), "changed": True, "theirs": e.theirs}, 409)
        except (deck.DeckError, OSError, UnicodeError) as e:
            return self.send_json({"error": str(e)}, 400)
        return self.send_json({"error": "no such action"}, 404)


def main():
    parser = argparse.ArgumentParser(
        prog="./run",
        description="Serve the pages on 127.0.0.1 and open the library page, which lists every "
                    "presentation and its slides. With a name, open that presentation's editor directly: "
                    "its slides at the left, the slide to work on in the middle, Present (F5) to show it.",
        epilog="While a presentation is shown: arrows or space to move, O for the overview (typing there searches, Esc "
               "closes it), F for full screen, ? for every key. In the presenter view also P the pen, L the laser, B a black "
               "screen, T the Teleprompter, S Read; every key can be changed in Preferences. Related: ./slide new <name> [--from <old>] makes a presentation, "
               "./slide lists and manages slides, ./slide export <name> [--pdf] writes one file to share.")
    parser.add_argument("name", nargs="?", help="presentation to open (a folder under presentations/)")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT,
                        help=f"port to serve on (default {DEFAULT_PORT}; the next free one is used if it is taken)")
    parser.add_argument("--no-open", action="store_true", help="serve without opening a browser")
    parser.add_argument("--list", action="store_true", help="print the presentations and exit")
    parser.add_argument("--library", metavar="PATH", help="open this library (a folder with slides/ and presentations/) instead of the one that is set")
    args = parser.parse_args()
    if args.library:
        deck.HOME = os.path.abspath(os.path.expanduser(args.library))
        if not os.path.isdir(deck.slides_dir()) or not os.path.isdir(deck.presentations_dir()):
            print(f"run: {deck.HOME} is not a library (it has no slides/ and presentations/)", file=sys.stderr)
            return 1
        if deck.is_examples():
            print("run: note: this is the tool's own folder; what you change here changes the tool's repository (its examples)", file=sys.stderr)
    # (This server's name; the version history no longer needs it: app/backend/history.py owns the entries.)
    deck.SESSION = uuid.uuid4().hex[:12]

    if args.list:
        deck.print_listing()
        return 0
    path = "/"
    if args.name:
        try:
            deck.load(args.name)
        except deck.DeckError as e:
            print(f"run: {e}", file=sys.stderr)
            return 1
        path = f"/editor/?talk={args.name}"  # the talk's editor; /presentations/<name>/ only shows it
    if not os.path.isfile(os.path.join(deck.vendor_dir(), "reveal.js", "dist", "reveal.js")) \
            or not os.path.isfile(os.path.join(deck.vendor_dir(), "highlight", "highlight.js")):
        # (A vendor/ from before the highlight.js split gets its highlight/ made, offline.) Fetched once (the only time the tool needs the internet): into the clone's vendor/ when
        # it is a clone one may write to, else into the user's data folder (an installed package).
        clone = os.path.isdir(os.path.join(deck.ROOT, ".git")) and os.access(deck.ROOT, os.W_OK)
        target = deck.ROOT if clone else places.data_dir()
        print(f"run: reveal.js and KaTeX are not here yet; fetching them once into {os.path.join(target, 'vendor')} …", file=sys.stderr, flush=True)
        os.makedirs(target, exist_ok=True)
        fetched = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "fetch-vendor.py"), target]).returncode == 0
        if not fetched or not os.path.isfile(os.path.join(deck.vendor_dir(), "reveal.js", "dist", "reveal.js")):
            print("run: could not fetch reveal.js (is this computer offline?); try again with a connection, or run ./install", file=sys.stderr)
            return 1
    VENDOR[0] = deck.vendor_dir()

    handler = functools.partial(Handler, directory=deck.ROOT)
    server = None
    for port in range(args.port, args.port + 20):
        try:
            server = http.server.ThreadingHTTPServer(("127.0.0.1", port), handler)
            break
        except OSError:
            continue
    if server is None:
        print(f"run: no free port between {args.port} and {args.port + 19}; try --port", file=sys.stderr)
        return 1
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    url = base + path[1:]
    chat.BASE = base  # where a picture of a slide is drawn from ("show Claude this slide")
    if deck.examples_readonly():
        print(f"Serving the tool's examples, read only, at {url}  (Ctrl+C to stop); no library is set yet: the page offers to make one", flush=True)
    else:
        print(f"Serving the library {deck.HOME} at {url}  (Ctrl+C to stop)", flush=True)
    if deck.format_unknown():
        print(f"Read only: {deck.format_unknown()}", flush=True)
    if not args.no_open:
        threading.Timer(0.4, lambda: webbrowser.open(url)).start()
    # The version history's entries (app/backend/history.py): what the last run left open is committed
    # now; the watcher closes entries whose page went silent, or that passed the idle gap or the cap;
    # stopping (Ctrl+C, or a SIGTERM from a service manager or a check) commits the ones still open.
    versions.start()
    undo_prune()
    # Whether pictures can be drawn here is found out once, now; the missing ones are then drawn in the background.
    threading.Thread(target=lambda: probe() and backfill(base), daemon=True).start()
    # Syncing with the upstream the user set (app/backend/sync.py); after a pull, the new slides' pictures are drawn in the background.
    sync.STATE["after_pull"].append(lambda: (RENDER["keys"].clear(), backfill(base)))
    sync.start()  # (after the page the user opened is served first)

    def stop(_signal, _frame):
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM, stop)
    try:
        deck.SERVING["commit"] = deck.tool_build()  # (Send feedback names it when the tool's files are newer)
        server.serve_forever()
    except KeyboardInterrupt:
        print()
    finally:
        versions.close_all("the server stopped")
    return 0


if __name__ == "__main__":
    sys.exit(main())
