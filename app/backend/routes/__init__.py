"""The server's addresses: one table, ROUTES (docs/DECISIONS.md, 2026-12-09). Each route is an address, its method,
the phase of a request it is answered in, and its handler, which lives in its area's file here: library, slides,
convert, looks, fonts, history, settings, pictures, chat, live. app/backend/serve.py's Handler dispatches through it
(do_GET, do_POST) and keeps what is not an area's: static files, the pages' addresses, the gates.

An address is exact; one that ends in "/" is a prefix; one that starts with "^" is a pattern (its match is m).
GET "json": the answer is made from the query, handler(asked); one of `errors` is said as {"error": …} with `status`.
GET "page": the handler answers itself: handler(self, path=, query=, asked=, m=), self the server's handler.
POST, in the order a request meets them (do_POST, its gates in between): "raw" before the caches are reset and the
read-only gates (the handler reads the body); "body" after those gates (the body is a file); "json" with the body read
as JSON, before the git-busy gate (what does not write into the library's git); "write" after it. A POST handler is
given path, query and length, and from "json" on request, given, text, name and where (as do_POST had them); it takes
what it uses and **_. Within a method and phase no two addresses overlap, so the order is only for reading.
A new address: its handler in its area's file, one line here. Never a lambda, never in serve.py (repo-check).
"""
import collections
import re

import deck
import libraries

Route = collections.namedtuple("Route", "method phase path handler errors status", defaults=((), None))

# The errors several areas' GET answers say as 404: a presentation or a slide that is not there.
NOT_THERE = (deck.DeckError, OSError, UnicodeDecodeError)


from routes import chat, convert, fonts, history, library, live, looks, pictures, settings, slides  # noqa: E402  (after NOT_THERE, which some import)

ROUTES = [
    Route("GET", "json", "/api/pictures", pictures.get_pictures),
    Route("GET", "json", "/api/library-pictures", pictures.library_pictures),
    Route("GET", "json", "/api/presentations", library.presentations),
    Route("GET", "json", "/api/deck-stamp", library.deck_stamp, (deck.DeckError, OSError), 404),
    Route("GET", "json", "/api/libraries", library.get_libraries),
    Route("GET", "json", "/api/libraries/view", library.get_libraries_view, libraries.Refused, 400),
    Route("GET", "json", "/api/library", library.library_slides),
    Route("GET", "json", "/api/refs", library.refs, deck.DeckError, 404),
    Route("GET", "json", "/api/uses", library.uses_of, deck.DeckError, 404),
    Route("GET", "json", "/api/preferences/version", settings.get_preferences_version),
    Route("GET", "json", "/api/preferences", settings.get_preferences),
    Route("GET", "json", "/api/live", live.live),
    Route("GET", "json", "/api/history-mode", history.history_mode),
    Route("GET", "json", "/api/about", settings.get_about),
    Route("GET", "json", "/api/sync/status", history.get_sync_status),
    Route("GET", "json", "/api/sync/brief", history.get_sync_brief),
    Route("GET", "json", "/api/sync/log", history.sync_log, deck.DeckError, 400),
    Route("GET", "json", "/api/undo", slides.get_undo),
    Route("GET", "json", "/api/talk-pointers", slides.get_talk_pointers, deck.DeckError, 400),
    Route("GET", "json", "/api/looks", looks.looks_listing, deck.DeckError, 404),
    Route("GET", "json", "/api/fonts", fonts.get_fonts),
    Route("GET", "json", "/api/look", looks.look_data, deck.DeckError, 404),
    Route("GET", "json", "/api/chat", chat.get_chat, (deck.DeckError, ValueError), 400),
    Route("GET", "json", "/api/chat/wait", chat.get_chat_wait, (deck.DeckError, ValueError), 400),
    Route("GET", "json", "/api/chat/sessions", chat.get_chat_sessions, (deck.DeckError, ValueError), 400),
    Route("GET", "json", "/api/chat/suggestions", chat.get_chat_suggestions, (deck.DeckError, ValueError), 400),
    Route("GET", "json", "/api/search", library.search),
    Route("GET", "json", "/api/history", history.slide_history, (deck.DeckError, OSError, UnicodeError), 400),
    Route("GET", "json", "/api/version", history.get_version, (deck.DeckError, OSError, UnicodeError), 400),
    Route("GET", "json", "/api/slide", slides.get_slide, NOT_THERE, 404),
    Route("GET", "json", "/api/comments", slides.comments_of, (deck.DeckError, OSError), 404),
    Route("GET", "json", "/api/server", live.get_server),
    Route("GET", "json", "/api/starter", slides.get_starter, deck.DeckError, 404),
    Route("GET", "json", "/api/references", slides.references_of, (deck.DeckError, OSError), 404),
    Route("GET", "json", "/api/measure", convert.get_measure, NOT_THERE, 404),
    Route("GET", "page", "/api/exported", convert.get_exported),
    Route("GET", "page", "/theme/looks/", looks.get_looks_files),
    Route("GET", "page", "/core/chrome-user.css", settings.get_chrome_user_css),
    Route("GET", "page", r"^/api/talk/([^/]+)$", library.get_talk),
    Route("GET", "page", r"^/thumbnails/([^/]+)/(\d+)\.png$", pictures.get_thumbnail),
    Route("GET", "page", "/api/slide-thumb", pictures.get_slide_thumb),
    Route("GET", "page", r"^/api/deck/([^/]+)$", slides.get_deck),
    Route("POST", "raw", "/api/undo", slides.post_undo),
    Route("POST", "raw", "/api/beat", history.post_beat),
    Route("POST", "raw", "/api/close-entry", history.post_beat),
    Route("POST", "raw", "/api/live", live.post_live),
    Route("POST", "body", "/api/upload-asset", slides.post_upload_asset),
    Route("POST", "body", "/api/look/upload", looks.post_look_upload),
    Route("POST", "body", "/api/convert", convert.post_convert),
    Route("POST", "json", "/api/chat/", chat.post_chat),
    Route("POST", "json", "/api/look/draft", looks.post_look_draft),
    Route("POST", "json", "/api/preferences", settings.post_preferences),
    Route("POST", "json", "/api/preferences/scheme", settings.post_scheme),
    Route("POST", "json", "/api/open-file", settings.post_open_file),
    Route("POST", "write", "/api/fonts/look", fonts.post_fonts_look),
    Route("POST", "write", "/api/fonts/keep", fonts.post_fonts_keep),
    Route("POST", "write", "/api/fonts/bring", fonts.post_fonts_bring),
    Route("POST", "write", "/api/fonts/remove", fonts.post_fonts_remove),
    Route("POST", "write", "/api/look/", looks.post_look),
    Route("POST", "write", "/api/new", slides.post_new),
    Route("POST", "write", "/api/export", convert.post_export),
    Route("POST", "write", "/api/choose-file", library.post_choose_file),
    Route("POST", "write", "/api/reveal", library.post_reveal),
    Route("POST", "write", "/api/libraries/", library.post_libraries),
    Route("POST", "write", "/api/library/init", library.post_library_init),
    Route("POST", "write", "/api/tutorial", library.post_tutorial),
    Route("POST", "write", "/api/retitle", slides.post_retitle),
    Route("POST", "write", "/api/rename-talk", slides.post_rename_talk),
    Route("POST", "write", "/api/archive", slides.post_archive),
    Route("POST", "write", "/api/sync/", history.post_sync),
    Route("POST", "write", "/api/history-mode", history.post_history_mode),
    Route("POST", "write", "/api/save-version", history.post_save_version),
    Route("POST", "write", "/api/settings", slides.post_settings),
    Route("POST", "write", "/api/outline", slides.post_outline),
    Route("POST", "write", "/api/add-reference", slides.post_add_reference),
    Route("POST", "write", "/api/save-slide", slides.post_save_slide),
    Route("POST", "write", "/api/detach-slide", slides.post_detach_slide),
    Route("POST", "write", "/api/use-instead", slides.post_use_instead),
    Route("POST", "write", "/api/comments", slides.post_comments),
    Route("POST", "write", "/api/fetch-picture", slides.post_fetch_picture),
    Route("POST", "write", "/api/references/add", slides.post_references),
    Route("POST", "write", "/api/references/update", slides.post_references),
    Route("POST", "write", "/api/references/lookup", slides.post_references),
    Route("POST", "write", "/api/references/delete", slides.post_references),
    Route("POST", "write", "/api/new-slide", slides.post_new_slide),
    Route("POST", "write", "/api/copy-slide", slides.post_copy_slide),
    Route("POST", "write", "/api/move-slide", slides.post_move_slide),
    Route("POST", "write", "/api/name-slide", slides.post_name_slide),
    Route("POST", "write", "/api/move-topic", slides.post_move_topic),
    Route("POST", "write", "/api/copy-files", slides.post_copy_files),
    Route("POST", "write", "/api/delete-slides", slides.post_delete_slides),
    Route("POST", "write", "/api/delete-presentations", slides.post_delete_presentations),
    Route("POST", "write", "/api/bring-back", slides.post_bring_back),
]

# GET "json", by address.
GETS = {r.path: (r.handler, r.errors, r.status) for r in ROUTES if r.method == "GET" and r.phase == "json"}


def find(method, phase, path):
    """(the route of that method and phase that answers `path`, the pattern's match), or (None, None)."""
    for route in ROUTES:
        if route.method != method or route.phase != phase:
            continue
        if route.path.startswith("^"):
            m = re.match(route.path, path)
            if m:
                return route, m
        elif path == route.path or (route.path.endswith("/") and path.startswith(route.path)):
            return route, None
    return None, None
