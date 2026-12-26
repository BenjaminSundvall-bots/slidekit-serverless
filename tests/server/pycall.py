#!/usr/bin/env python3
"""Call one function of the Python backend and print its answer as JSON, to compare with tests/server/jscall.mjs.
  python3 -B tests/server/pycall.py --lib /tmp/pair/ref-lib deck.load '["pitch"]'
  python3 -B tests/server/pycall.py --lib /tmp/pair/ref-lib --eval 'deck.slide_title(deck.read_slide(deck.all_slides()[0]))'
--lib: the library to open (its config and data folders are made beside it, so nothing of yours is read).
Every backend module and format/ module can be named; --eval has them all imported."""
import importlib, json, os, sys
args = sys.argv[1:]
lib = os.path.abspath(args[args.index("--lib") + 1])
here = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ["SLIDE_DECK_HOME"] = lib
os.environ.setdefault("SLIDE_DECK_CONFIG_DIR", os.path.join(os.path.dirname(lib), "ref-config"))
os.environ.setdefault("SLIDE_DECK_DATA_DIR", os.path.join(os.path.dirname(lib), "ref-data"))
os.environ["PATH"] = "/nonexistent"  # no git, no fc-list: as in the browser
sys.dont_write_bytecode = True
sys.path[:0] = [os.path.join(here, "app", "backend"), os.path.join(here, "format")]
rest = [a for i, a in enumerate(args) if a != "--lib" and args[i - 1] != "--lib"]
def plain(v):
    if isinstance(v, (set, frozenset)): return sorted(v)
    if isinstance(v, bytes): return v.decode("utf-8", "replace")
    if isinstance(v, BaseException): return {"error": type(v).__name__, "message": str(v)}
    return str(v)
try:
    if rest[0] == "--eval":
        scope = {}
        for name in ("deck", "places", "ids", "looks", "areas", "layers", "prefs", "fonts", "libraries", "references", "comments", "uses", "opened", "history", "smartpaste", "events", "bibtex", "fontfile", "sanitize", "validate"):
            try: scope[name] = importlib.import_module(name)
            except Exception: pass
        out = eval(rest[1], scope)
    else:
        module, _, func = rest[0].rpartition(".")
        out = getattr(importlib.import_module(module), func)(*json.loads(rest[1] if len(rest) > 1 else "[]"))
except Exception as e:
    out = {"error": type(e).__name__, "message": str(e)}
print(json.dumps(out, ensure_ascii=False, indent=1, default=plain, sort_keys=True).replace(lib, "/lib/main"))
