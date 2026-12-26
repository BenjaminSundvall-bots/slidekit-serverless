"""The version history and syncing: a slide's versions, the History panel's commit list and actions (app/backend/
sync.py), Automatic or Manual history and its entries (app/backend/history.py)."""
import json
import os

import deck
import history as versions
import sync


def history_mode(asked):
    """The library's history mode, and in Manual what is waiting to be saved as a version."""
    left = versions.uncommitted() if versions.mode() == "manual" else []
    return {**versions.state(asked.get("entry")), "waiting": [os.path.relpath(p, deck.HOME).replace(os.sep, "/") for p in left]}


def sync_log(asked):
    """The History panel's commit list: all, manual only, one slide's, one presentation's."""
    n = int(asked["n"]) if asked.get("n", "").isdigit() else 200  # (the clock's dropdown asks for a few)
    return {"commits": sync.log(asked.get("what", "all"), asked.get("value", ""), max(1, min(n, 500)))}


def slide_history(asked):
    """The editor's History panel: a slide file's versions from git."""
    history = deck.slide_history(asked.get("file", ""))
    return {"git": history["git"], "reason": history.get("reason", ""), "uncommitted": history.get("uncommitted", False),
            "versions": [{k: v[k] for k in ("id", "date", "subject")} for v in history["versions"]]}


# The History panel: branch, upstream, ahead/behind, last fetch, uncommitted, a merge in progress, syncing.
def get_sync_status(_a):
    return sync.status()


# The editor's save status: is there an upstream, how many versions wait, the last push, what is wrong (local git only).
def get_sync_brief(_a):
    return sync.brief()


def get_version(a):
    return {"text": deck.slide_version(a.get("file", ""), a.get("id", ""))}


def post_beat(self, path, **_):
    # The editor's entry of the version history (app/backend/history.py): "still here" every few
    # seconds, and "done" when the slide is left, Ctrl+S is pressed or the page closes
    # (sent with keepalive or sendBeacon, so it may come as text/plain).
    try:
        told = json.loads(b"".join(self.body(4096)) or b"{}")
        entry = str(told.get("entry") or "")
    except (ValueError, AttributeError):
        return self.send_json({"error": "bad request"}, 400)
    if path == "/api/beat":
        return self.send_json({"open": versions.beat(entry), **versions.state(entry)})
    said = versions.close(entry, "closed by the page")
    return self.send_json({"history": said, **versions.state()})


def post_sync(self, path, request, given, text, **_):
    # The History panel's actions (app/backend/sync.py). Pushing goes only to the upstream the user set.
    interval = request.get("interval")
    act = {"upstream": lambda: sync.set_upstream(text("url")), "test": lambda: sync.test(text("url") or None),
           "push": sync.push, "pull": sync.pull, "now": sync.now, "continue": sync.go_on,
           "resolve": lambda: sync.resolve(given("choices", dict, {})),
           "settings": lambda: sync.set_settings(given("auto", bool, None),
                                                 interval if isinstance(interval, (int, float)) and not isinstance(interval, bool) else None),
           "restore": lambda: sync.restore(text("commit"), text("kind"), text("id"))}.get(path[len("/api/sync/"):])
    return self.send_json(act()) if act else self.send_json({"error": "no such action"}, 404)


def post_history_mode(self, text, **_):
    # Preferences → History: Automatic or Manual, the library's own (library.json).
    return self.send_json(versions.set_mode(text("mode")))


def post_save_version(self, text, **_):
    # Manual history's "Save version…" (and Ctrl+S there): the changed files, one commit, the user's words.
    return self.send_json(versions.save_version(text("text")))
