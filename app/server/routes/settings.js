// routes/settings.py carried over. The tool's own preferences: GET and POST /api/preferences, its version, the
// colour schemes, About, and the CSS of one's own look for the tool's pages (app/server/prefs.js; /config, never
// the library).
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  S.routes = S.routes || {};
  const routes = S.routes.settings = S.routes.settings || {};

  // Asked every few seconds by open pages: a hand edit of the preferences shows up live.
  routes.get_preferences_version = async (_a) => ({ version: await S.prefs.version() });

  // The Preferences popup (core/prefs.js): every key, its default, one's own, what is wrong; the schemes.
  routes.get_preferences = async (_a) => ({ ...(await S.prefs.load()), schemes: await S.prefs.schemes(), roles: await S.prefs.roles(), fonts: await S.routes.fonts.fonts() });

  // Preferences → About: the tool's version and build, the library open, where the tool is (paths in the tree here).
  routes.get_about = async (_a) => ({ version: await S.deck.tool_version(), build: await S.deck.tool_build(), format: await S.deck.format_version(), library: S.deck.HOME, tool: S.deck.ROOT, own: await S.deck.is_library() });

  routes.get_chrome_user_css = async (h) => {
    // One's own look for the tool's pages, over core/chrome.css: the chosen colour schemes, fonts,
    // size and the preferences the pages read (app/server/prefs.js), then /config/chrome.css (Python's words for it are kept).
    let made = await S.prefs.css();
    try {
      made += "\n/* ~/.config/slide-deck/chrome.css */\n" + new TextDecoder("utf-8", { ignoreBOM: true }).decode(await fs.read(S.prefs.user_css()));  // (errors="replace")
    } catch (e) {
      if (!(e instanceof S.OSError)) throw e;
      made += "/* no ~/.config/slide-deck/chrome.css */\n";
    }
    return h.send_bytes(py.utf8(made), "text/css; charset=utf-8");
  };

  routes.post_preferences = async (h, { request, given }) => {
    // {set: {key: value | null}} or {reset: "<prefix>"}: written to /config/settings.json, never the library.
    if (typeof request.reset === "string") return h.send_json(await S.prefs.reset(request.reset));
    return h.send_json(await S.prefs.change(given("set", "dict", {})));
  };

  routes.post_open_file = async (h, { text }) => {
    // One of the person's own files in the system's editor (Preferences → Open …). The page says which by name and
    // never gives a path: the worker knows where each is. {"ok", "path"} or {"failed", "path"} (prefs.open_file:
    // always "failed" here, there is no editor to open, and the page shows the path).
    if (text("which") === "settings") return h.send_json(await S.prefs.open_user_file());
    if (text("which") === "references") {  // (the library's references.bib: Manage references)
      // (references is not carried over yet: answered as serve.js answers a handler that is not there)
      if (!S.references || !S.references.file_to_open) return h.send_json({ error: "not available in the browser yet (references.file_to_open)" }, 501);
      return h.send_json(await S.prefs.open_file(await S.references.file_to_open()));
    }
    return h.send_json({ error: "no such file" }, 404);
  };

  routes.post_scheme = async (h, { given, text }) => {
    // One's own colour schemes, in /config/schemes/.
    const action = text("action"), scheme_name = text("name");
    if (action === "save") return h.send_json({ scheme: await S.prefs.save_scheme(scheme_name, given("data", "dict", {})) });
    if (action === "delete") {
      await S.prefs.delete_scheme(scheme_name);
      return h.send_json({ ok: true });
    }
    if (action === "rename") return h.send_json({ scheme: await S.prefs.rename_scheme(scheme_name, text("to")) });
    return h.send_json({ error: "no such action" }, 404);
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: nothing.
