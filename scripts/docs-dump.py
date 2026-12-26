#!/usr/bin/env python3
"""What the docs site is made from, read off the running tool: every tool (icon, name, where it
is, key, what it does) and each page's list of keys (what its help shows), as one JSON file.

The tools come from the tool registry (editor/tools.js: SlideTools.dump(), what `./slide tools
--json` writes): name, icon, what it does, key, where it shows (menu, row, floating toolbar, Format
options, right-click, each with its path), PowerPoint's and Google Slides' words. The keys come
from what every page tells its help (SlideCore.coach.guide): the editor, the library page, the
Presenter view and Read. On a throw-away copy of the library, in headless Chromium.

usage: docs-dump.py OUT.json
"""
import argparse
import json
import os
import re
import sys
import tempfile

sys.dont_write_bytecode = True
sys.path.insert(1, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tests"))
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402

from playwright.sync_api import sync_playwright  # noqa: E402

# Every page's help registers its guide on SlideCore.coach; keep them where the dump can ask.
CATCH_GUIDES = """
(() => {
  let core;
  Object.defineProperty(window, "SlideCore", { configurable: true, get: () => core, set: (value) => {
    core = value;
    const guide = value.coach.guide;
    value.coach.guide = (mode, g) => { (window.__guides = window.__guides || {})[mode] = g; return guide(mode, g); };
  } });
})();
"""

KEY_ROWS = """
(mode) => {
  const g = (window.__guides || {})[mode];
  return g && g.keys ? g.keys().filter((r) => r && r.what && r.keys).map((r) => ({ group: r.group || "", what: r.what, keys: r.keys })) : [];
}
"""

def plain(tool):
    """The registry's tip as the docs say it: "Theme: how the whole presentation looks" is "How the
    whole presentation looks" under the name Theme; a tip that only repeats the name says nothing."""
    say = (tool.get("description") or "").strip()
    name = tool["label"].rstrip("…").lower()
    words = lambda s: set(re.findall(r"[a-z']+", s.lower())) - {"the", "a", "an", "its", "this"}  # noqa: E731
    if words(say) <= words(name):
        return ""
    head, _, rest = say.partition(": ")
    if rest and head.lower().rstrip("…") == name:
        say = rest
    return say[:1].upper() + say[1:]


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("out", help="the JSON file to write")
    args = parser.parse_args()
    scratch = tempfile.mkdtemp(prefix="slide-deck-docs-dump-")
    work = fixture.make(scratch, commit=False)  # (no git needed: the CI image has none)
    server, base = fixture.serve(work, 8811)
    base = base.rstrip("/")
    pages = {
        "editor": f"{base}/editor/?talk=check&slide=examples/two-col/slide.html",
        "library": f"{base}/",
        "present": f"{base}/presentations/check/?present",
        "read": f"{base}/presentations/check/?read",
    }
    out = {"version": deck.tool_version(), "tools": [], "keys": {}}
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            for mode, address in pages.items():
                page = browser.new_page(viewport={"width": 1440, "height": 900})
                page.add_init_script(CATCH_GUIDES + fixture.LIST_VIEW)
                page.goto(address)
                page.wait_for_function("window.__guides && Object.keys(window.__guides).length > 0", timeout=20000)
                if mode == "editor":
                    page.wait_for_selector("html.deck-ready.editing")
                    page.wait_for_timeout(400)
                    out["tools"] = [{**t, "description": plain(t)} for t in page.evaluate("SlideTools.dump()")]
                page.wait_for_timeout(300)
                out["keys"][mode] = page.evaluate(KEY_ROWS, mode)
                page.close()
            browser.close()
    finally:
        server.terminate()
    if not out["tools"] or not all(out["keys"].values()):
        sys.exit("error: the dump is empty for " + ", ".join(k for k, v in out["keys"].items() if not v) + ("" if out["tools"] else " tools"))
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"{len(out['tools'])} tools, " + ", ".join(f"{len(v)} keys in {k}" for k, v in out["keys"].items()) + f" -> {args.out}")


if __name__ == "__main__":
    main()
