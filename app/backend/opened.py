"""When each presentation was last opened, for the library page's "Last opened" (library audit item 6).

An opening is the editor's page or the Presenter view or Read loaded for a presentation (serve.py
calls record()); pictures, the audience's window and previews are not openings. The times are kept
in the open library's cache (deck.cache_dir()/opened.json: {"<name>": seconds since 1970}), never in
git: they belong to this computer, as a recent-files list does, and a lost file only means the list
falls back to "Last changed" until things are opened again."""

import json
import os
import threading
import time

import deck
import places

_LOCK = threading.Lock()
_FILE = "opened.json"


def _path():
    return os.path.join(deck.cache_dir(), _FILE)


def all_times():
    """{name: seconds} for every presentation opened here; {} when none was or the file is unreadable."""
    times = places.read_json(_path(), {}, dict_only=True)
    return {k: v for k, v in times.items() if isinstance(k, str) and isinstance(v, (int, float))}


def record(name, now=None):
    """Note that `name` was opened now. A reload within a minute writes nothing; a failed write is
    let go (the list is a convenience, never worth an error on the page being opened)."""
    if not name:
        return
    now = int(now if now is not None else time.time())
    with _LOCK:
        times = all_times()
        if now - times.get(name, 0) < 60:
            return
        times[name] = now
        try:
            os.makedirs(deck.cache_dir(), exist_ok=True)
            # Never in git, also in a library whose .gitignore does not name .cache/ (an older one, a check's).
            keep_out = os.path.join(deck.cache_dir(), ".gitignore")
            if not os.path.exists(keep_out):
                with open(keep_out, "w", encoding="utf-8") as f:
                    f.write("# This computer's own: when presentations were opened, pictures drawn again when missing.\n*\n")
            places.write_atomic(_path(), json.dumps(times, indent=0, sort_keys=True), suffix=".tmp", newline=None)
        except OSError:
            pass


def renamed(old, new):
    """A presentation given another name keeps its time."""
    with _LOCK:
        times = all_times()
        if old not in times:
            return
        when = times.pop(old)
        if new:
            times[new] = max(when, times.get(new, 0))
        try:
            with open(_path(), "w", encoding="utf-8") as f:
                json.dump(times, f, indent=0, sort_keys=True)
        except OSError:
            pass
