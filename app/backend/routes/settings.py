"""The tool's own preferences: GET and POST /api/preferences, its version, the colour schemes, About, and the
CSS of one's own look for the tool's pages (app/backend/prefs.py; ~/.config/slide-deck/, never the library)."""
import deck
import prefs
from routes.fonts import fonts


# Asked every few seconds by open pages: a hand edit of the preferences shows up live.
def get_preferences_version(_a):
    return {"version": prefs.version()}


# The Preferences popup (core/prefs.js): every key, its default, one's own, what is wrong; the schemes.
def get_preferences(_a):
    return {**prefs.load(), "schemes": prefs.schemes(), "roles": prefs.roles(), "fonts": fonts()}


# Preferences → About: the tool's version (pyproject.toml) and commit, the library open, where the tool is.
def get_about(_a):
    return {"version": deck.tool_version(), "build": deck.tool_build(), "format": deck.format_version(), "library": deck.HOME, "tool": deck.ROOT, "own": deck.is_library()}


def get_chrome_user_css(self, **_):
    # One's own look for the tool's pages, over core/chrome.css: the chosen colour schemes, fonts,
    # size and the preferences the pages read (app/backend/prefs.py), then ~/.config/slide-deck/chrome.css.
    made = prefs.css()
    try:
        with open(prefs.user_css(), encoding="utf-8", errors="replace") as f:
            made += "\n/* ~/.config/slide-deck/chrome.css */\n" + f.read()
    except OSError:
        made += "/* no ~/.config/slide-deck/chrome.css */\n"
    return self.send_bytes(made.encode("utf-8"), "text/css; charset=utf-8")


def post_preferences(self, request, given, **_):
    # {set: {key: value | null}} or {reset: "<prefix>"}: written to ~/.config/slide-deck/settings.json, never the library.
    if isinstance(request.get("reset"), str):
        return self.send_json(prefs.reset(request["reset"]))
    return self.send_json(prefs.change(given("set", dict, {})))


def post_open_file(self, text, **_):
    # One of the person's own files in the system's editor (Preferences → Open …). The page says which by name and
    # never gives a path: the server knows where each is. {"ok", "path"} or {"failed", "path"} (prefs.open_file).
    if text("which") == "settings":
        return self.send_json(prefs.open_user_file())
    if text("which") == "references":  # (the library's references.bib: Manage references)
        import references  # noqa: PLC0415 (app/backend/references.py)
        return self.send_json(prefs.open_file(references.file_to_open()))
    return self.send_json({"error": "no such file"}, 404)


def post_scheme(self, given, text, **_):
    # One's own colour schemes, in ~/.config/slide-deck/schemes/.
    action, scheme_name = text("action"), text("name")
    if action == "save":
        return self.send_json({"scheme": prefs.save_scheme(scheme_name, given("data", dict, {}))})
    if action == "delete":
        prefs.delete_scheme(scheme_name)
        return self.send_json({"ok": True})
    if action == "rename":
        return self.send_json({"scheme": prefs.rename_scheme(scheme_name, text("to"))})
    return self.send_json({"error": "no such action"}, 404)
