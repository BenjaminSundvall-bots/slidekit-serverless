"""The live slide and the server itself: which slide each presenter view shows now (Study's "Follow the
lecture"), and whether this server runs the code on disk (/api/server)."""
import json
import os
import sys
import threading
import time

import deck


LIVE = {"lock": threading.Lock(), "talks": {}}  # which slide each presentation's presenter view shows now (Study's "Follow the lecture")


# (app/backend/, its routes/ and commands/, and format/: what this server runs)
CODE_DIRS = tuple(os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", *p)) + os.sep for p in ((), ("..", "..", "format")))
LOADED = {}  # a Python file of app/backend/ or format/ this server has loaded -> (size, time) when first seen here


def code_changed():
    """Whether a Python file of app/backend/ or format/ that this server has loaded is no longer as it was (a pull, an
    edit): only what it runs counts, as it was when this first saw it (at the start, or after a later import).
    The files it never loaded are not its code: a check or a check's helper (pptx_samples.py, kinds_sample.py)
    saved while a check ran made that check's server say it was older, and the line covered the page (esc-check)."""
    changed = False
    for module in list(sys.modules.values()):
        path = getattr(module, "__file__", None)
        if not path or not path.endswith(".py"):
            continue
        path = os.path.realpath(path)
        if not path.startswith(CODE_DIRS):
            continue
        try:
            st = os.stat(path)
            now = (st.st_size, st.st_mtime_ns)
        except OSError:
            now = None
        changed = LOADED.setdefault(path, now) != now or changed
    return changed


def live(asked):
    """Study mode's "Follow the lecture": the slide the presenter view shows now, if one has spoken in the last 30 s."""
    with LIVE["lock"]:
        now = LIVE["talks"].get(deck.presentation_id(asked.get("talk", "")))
        fresh = dict(now) if now and time.time() - now["at"] < 30 else None
    return {"live": fresh}


# Whether this server runs the code on disk (core/core.js asks on the library page and the editor: a server
# started before a pull answers stale, an older one without this address 404; both say "restart it").
def get_server(_a):
    return {"stale": code_changed()}


def post_live(self, **_):
    # The presenter view says which slide is on show (viewer/present.js); Study mode follows it
    # (GET /api/live). Nothing is written: the caches stay.
    try:
        told = json.loads(b"".join(self.body(4096)) or b"{}")
        talk = deck.presentation_id(str(told.get("talk") or ""))  # (kept by the presentation's id)
    except (ValueError, AttributeError):
        return self.send_json({"error": "bad request"}, 400)
    with LIVE["lock"]:
        if told.get("gone"):
            LIVE["talks"].pop(talk, None)
        else:
            was = LIVE["talks"].get(talk) or {}
            moved = was.get("file") != told.get("file") or was.get("n") != told.get("n")
            LIVE["talks"][talk] = {"file": str(told.get("file") or ""), "n": int(told.get("n") or 0), "total": int(told.get("total") or 0),
                                   "at": time.time(), "seq": was.get("seq", 0) + (1 if moved else 0)}
    return self.send_json({"ok": True})
