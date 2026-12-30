// The server's addresses: one table (app/backend/routes/__init__.py, carried over). Each row is a method, the phase of
// a request it is answered in, an address, its handler by name ("library.presentations" is S.routes.library.presentations,
// in app/server/routes/library.js), and for a GET "json" the errors said as {"error": …} with which status.
// An address is exact; one ending in "/" is a prefix; a RegExp is a pattern (its match is m).
//   GET "json":  handler(asked) → the answer, as an object.
//   GET "page":  handler(h, {path, query, asked, m}) → what h.send_…() returned.
//   POST "raw", "body": handler(h, {path, query, length}); the handler reads the body (await h.read_body(limit)).
//   POST "json", "write": handler(h, {path, query, length, request, given, text, name, where}).
// A handler that is not carried over yet is answered 501 by serve.js.
(function (root) {
  "use strict";
  const S = root.SlideServer;
  S.routes = S.routes || {};
  // The errors several areas' GET answers say as 404: a presentation or a slide that is not there.
  const NOT_THERE = S.routes.NOT_THERE = [S.DeckError, S.OSError, S.UnicodeError];
  const ROUTES = S.routes.ROUTES = [
    ["GET", "json", "/api/pictures", "pictures.get_pictures", [], null],
    ["GET", "json", "/api/library-pictures", "pictures.library_pictures", [], null],
    ["GET", "json", "/api/pictures/draw", "pictures.get_draw", [...NOT_THERE], 404],  // (not Python's: the page draws a missing picture)
    ["GET", "json", "/api/presentations", "library.presentations", [], null],
    ["GET", "json", "/api/deck-stamp", "library.deck_stamp", [S.DeckError, S.OSError], 404],
    ["GET", "json", "/api/libraries", "library.get_libraries", [], null],
    ["GET", "json", "/api/libraries/view", "library.get_libraries_view", ["libraries.Refused"], 400],
    ["GET", "json", "/api/library", "library.library_slides", [], null],
    ["GET", "json", "/api/folders", "folders.get_folders", [], null],  // (not Python's: the folders of slides, app/server/folders.js)
    ["GET", "json", "/api/borrowed", "borrow.get_borrowed", [], null],  // (not Python's: Shared Libraries, app/server/borrow.js)
    ["GET", "json", "/api/borrowed/compare", "borrow.get_compare", [...NOT_THERE], 404],  // (not Python's)
    ["GET", "json", "/api/refs", "library.refs", [S.DeckError], 404],
    ["GET", "json", "/api/uses", "library.uses_of", [S.DeckError], 404],
    ["GET", "json", "/api/preferences/version", "settings.get_preferences_version", [], null],
    ["GET", "json", "/api/preferences", "settings.get_preferences", [], null],
    ["GET", "json", "/api/live", "live.live", [], null],
    ["GET", "json", "/api/history-mode", "history.history_mode", [], null],
    ["GET", "json", "/api/about", "settings.get_about", [], null],
    ["GET", "json", "/api/sync/status", "history.get_sync_status", [], null],
    ["GET", "json", "/api/sync/brief", "history.get_sync_brief", [], null],
    ["GET", "json", "/api/sync/log", "history.sync_log", [S.DeckError], 400],
    ["GET", "json", "/api/accounts", "history.get_accounts", [], null],  // (not Python's: the accounts connected on this device)
    ["GET", "json", "/api/github/token", "history.get_github_token", [], null],  // (not Python's: the browser's sync is GitHub's web API)
    ["GET", "json", "/api/github/repos", "history.get_github_repos", [], null],  // (not Python's: the repositories the saved key may write to; Back up to GitHub)
    ["GET", "json", "/api/undo", "slides.get_undo", [], null],
    ["GET", "json", "/api/talk-pointers", "slides.get_talk_pointers", [S.DeckError], 400],
    ["GET", "json", "/api/looks", "looks.looks_listing", [S.DeckError], 404],
    ["GET", "json", "/api/fonts", "fonts.get_fonts", [], null],
    ["GET", "json", "/api/look", "looks.look_data", [S.DeckError], 404],
    ["GET", "json", "/api/chat", "chat.get_chat", [S.DeckError, S.ValueError], 400],
    ["GET", "json", "/api/chat/wait", "chat.get_chat_wait", [S.DeckError, S.ValueError], 400],
    ["GET", "json", "/api/chat/sessions", "chat.get_chat_sessions", [S.DeckError, S.ValueError], 400],
    ["GET", "json", "/api/chat/suggestions", "chat.get_chat_suggestions", [S.DeckError, S.ValueError], 400],
    ["GET", "json", "/api/search", "library.search", [], null],
    ["GET", "json", "/api/history", "history.slide_history", [S.DeckError, S.OSError, S.UnicodeError], 400],
    ["GET", "json", "/api/version", "history.get_version", [S.DeckError, S.OSError, S.UnicodeError], 400],
    ["GET", "json", "/api/slide", "slides.get_slide", [...NOT_THERE], 404],
    ["GET", "json", "/api/comments", "slides.comments_of", [S.DeckError, S.OSError], 404],
    ["GET", "json", "/api/server", "live.get_server", [], null],
    ["GET", "json", "/api/starter", "slides.get_starter", [S.DeckError], 404],
    ["GET", "json", "/api/references", "slides.references_of", [S.DeckError, S.OSError], 404],
    ["GET", "json", "/api/measure", "convert.get_measure", [...NOT_THERE], 404],
    ["GET", "page", "/api/exported", "convert.get_exported", [], null],
    ["GET", "page", "/theme/looks/", "looks.get_looks_files", [], null],
    ["GET", "page", "/core/chrome-user.css", "settings.get_chrome_user_css", [], null],
    ["GET", "page", /^\/api\/talk\/([^\/]+)$/, "library.get_talk", [], null],
    ["GET", "page", /^\/thumbnails\/([^\/]+)\/(\d+)\.png$/, "pictures.get_thumbnail", [], null],
    ["GET", "page", "/api/slide-thumb", "pictures.get_slide_thumb", [], null],
    ["GET", "page", /^\/api\/deck\/([^\/]+)$/, "slides.get_deck", [], null],
    ["POST", "raw", "/api/undo", "slides.post_undo", [], null],
    ["POST", "raw", "/api/beat", "history.post_beat", [], null],
    ["POST", "raw", "/api/close-entry", "history.post_beat", [], null],
    ["POST", "raw", "/api/accounts/", "history.post_accounts", [], null],  // (not Python's: remove, use)
    ["POST", "raw", "/api/github/token", "history.post_github_token", [], null],  // (not Python's)
    ["POST", "raw", "/api/github/signin", "history.post_github_signin", [], null],  // (not Python's: Sign in with GitHub came back with a code)
    ["POST", "raw", "/api/github/token/reveal", "history.post_github_token_reveal", [], null],  // (not Python's: the token itself, for "Use on another device")
    ["POST", "raw", "/api/live", "live.post_live", [], null],
    ["POST", "raw", "/api/pictures/draw", "pictures.post_draw", [], null],  // (not Python's: the picture a page drew, a PNG)
    ["POST", "body", "/api/upload-asset", "slides.post_upload_asset", [], null],
    ["POST", "body", "/api/look/upload", "looks.post_look_upload", [], null],
    ["POST", "body", "/api/convert", "convert.post_convert", [], null],
    ["POST", "json", "/api/chat/", "chat.post_chat", [], null],
    ["POST", "json", "/api/look/draft", "looks.post_look_draft", [], null],
    ["POST", "json", "/api/preferences", "settings.post_preferences", [], null],
    ["POST", "json", "/api/preferences/scheme", "settings.post_scheme", [], null],
    ["POST", "json", "/api/open-file", "settings.post_open_file", [], null],
    ["POST", "write", "/api/fonts/look", "fonts.post_fonts_look", [], null],
    ["POST", "write", "/api/fonts/keep", "fonts.post_fonts_keep", [], null],
    ["POST", "write", "/api/fonts/bring", "fonts.post_fonts_bring", [], null],
    ["POST", "write", "/api/fonts/remove", "fonts.post_fonts_remove", [], null],
    ["POST", "write", "/api/look/", "looks.post_look", [], null],
    ["POST", "write", "/api/new", "slides.post_new", [], null],
    ["POST", "write", "/api/export", "convert.post_export", [], null],
    ["POST", "write", "/api/choose-file", "library.post_choose_file", [], null],
    ["POST", "write", "/api/reveal", "library.post_reveal", [], null],
    ["POST", "write", "/api/libraries/", "library.post_libraries", [], null],
    ["POST", "write", "/api/borrowed/", "borrow.post_borrowed", [], null],  // (not Python's)
    ["POST", "write", "/api/folders/", "folders.post_folders", [], null],  // (not Python's: new, rename, delete, move)
    ["POST", "write", "/api/library/init", "library.post_library_init", [], null],
    ["POST", "write", "/api/tutorial", "library.post_tutorial", [], null],
    ["POST", "write", "/api/retitle", "slides.post_retitle", [], null],
    ["POST", "write", "/api/rename-talk", "slides.post_rename_talk", [], null],
    ["POST", "write", "/api/archive", "slides.post_archive", [], null],
    ["POST", "write", "/api/sync/", "history.post_sync", [], null],
    ["POST", "write", "/api/history-mode", "history.post_history_mode", [], null],
    ["POST", "write", "/api/save-version", "history.post_save_version", [], null],
    ["POST", "write", "/api/settings", "slides.post_settings", [], null],
    ["POST", "write", "/api/slides-size", "slides.post_slides_size", [], null],
    ["POST", "write", "/api/outline", "slides.post_outline", [], null],
    ["POST", "write", "/api/add-reference", "slides.post_add_reference", [], null],
    ["POST", "write", "/api/save-slide", "slides.post_save_slide", [], null],
    ["POST", "write", "/api/detach-slide", "slides.post_detach_slide", [], null],
    ["POST", "write", "/api/use-instead", "slides.post_use_instead", [], null],
    ["POST", "write", "/api/comments", "slides.post_comments", [], null],
    ["POST", "write", "/api/fetch-picture", "slides.post_fetch_picture", [], null],
    ["POST", "write", "/api/references/add", "slides.post_references", [], null],
    ["POST", "write", "/api/references/update", "slides.post_references", [], null],
    ["POST", "write", "/api/references/lookup", "slides.post_references", [], null],
    ["POST", "write", "/api/references/delete", "slides.post_references", [], null],
    ["POST", "write", "/api/new-slide", "slides.post_new_slide", [], null],
    ["POST", "write", "/api/copy-slide", "slides.post_copy_slide", [], null],
    ["POST", "write", "/api/move-slide", "slides.post_move_slide", [], null],
    ["POST", "write", "/api/name-slide", "slides.post_name_slide", [], null],
    ["POST", "write", "/api/move-topic", "slides.post_move_topic", [], null],
    ["POST", "write", "/api/copy-files", "slides.post_copy_files", [], null],
    ["POST", "write", "/api/delete-slides", "slides.post_delete_slides", [], null],
    ["POST", "write", "/api/delete-presentations", "slides.post_delete_presentations", [], null],
    ["POST", "write", "/api/bring-back", "slides.post_bring_back", [], null],
  ].map(([method, phase, path, handler, errors, status]) => ({ method, phase, path, handler, errors, status }));

  /** The handler a row names, or undefined while its file is not there. */
  S.routes.handler_of = (route) => route.handler.split(".").reduce((at, part) => at && at[part], S.routes);
  /** GET "json", by address. */
  S.routes.GETS = Object.fromEntries(ROUTES.filter((r) => r.method === "GET" && r.phase === "json").map((r) => [r.path, r]));
  /** [the route of that method and phase that answers `path`, the pattern's match], or [null, null]. */
  S.routes.find = (method, phase, path) => {
    for (const route of ROUTES) {
      if (route.method !== method || route.phase !== phase) continue;
      if (route.path instanceof RegExp) { const m = route.path.exec(path); if (m) return [route, m]; }
      else if (path === route.path || (route.path.endsWith("/") && path.startsWith(route.path))) return [route, null];
    }
    return [null, null];
  };
})(typeof self !== "undefined" ? self : globalThis);
