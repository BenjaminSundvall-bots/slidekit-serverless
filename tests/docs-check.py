#!/usr/bin/env python3
"""The docs site made from the code as it is now, in a throw-away folder, as CI makes it for Pages
(nothing of it is in git): the dump from the running tool (scripts/docs-dump.py) has tools and the
keys of all four pages, the site (scripts/docs-site.py) is four pages, the Tools page names every
tool, every alias has a word and PowerPoint or Google Slides (docs-site.py refuses otherwise), each
page works offline (nothing loaded from elsewhere) and carries its "Something wrong or missing?" link.

usage: docs-check.py
"""
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def main():
    scripts = os.path.join(deck.ROOT, "scripts")
    scratch = tempfile.mkdtemp(prefix="slide-deck-docs-check-")
    try:
        check(scripts, scratch)
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    return fixture.report()


def check(scripts, scratch):
    data = os.path.join(scratch, "data.json")
    dumped = subprocess.run([sys.executable, "-B", os.path.join(scripts, "docs-dump.py"), data], capture_output=True, text=True)
    if not expect(dumped.returncode == 0, "docs-dump.py failed: " + dumped.stderr.strip()[-600:]):
        return
    with open(data, encoding="utf-8") as f:
        dump = json.load(f)
    tools = dump.get("tools") or []
    expect(sum(1 for t in tools if t.get("type")) > 0, "the dump has the registry's tools")
    expect(sorted(k for k, v in (dump.get("keys") or {}).items() if v) == ["editor", "library", "present", "read"], f"the dump has each page's keys: {sorted(dump.get('keys') or {})}")

    built = os.path.join(scratch, "site")
    made = subprocess.run([sys.executable, "-B", os.path.join(scripts, "docs-site.py"), built, "--data", data], capture_output=True, text=True)
    if not expect(made.returncode == 0, "docs-site.py failed: " + made.stderr.strip()):
        return
    names = sorted(os.listdir(built))
    expect(names == ["index.html", "keys.html", "powerpoint.html", "tools.html"], f"the site is four pages: {names}")
    pages = {}
    for name in names:
        with open(os.path.join(built, name), encoding="utf-8") as f:
            pages[name] = text = f.read()
        outside = re.findall(r'(?:src|href)="(https?:[^"]+)"', text)
        loaded = [u for u in outside if not u.startswith(("https://gitlab.liu.se/", "https://docs.astral.sh/"))]
        expect(not loaded and "<link" not in text and "<script src" not in text, f"{name} loads nothing from elsewhere: {loaded}")
        expect("Something wrong or missing?" in text and "issuable_template=Bug" in text, f"{name} has its feedback link")
    shown = pages.get("tools.html", "")
    unnamed = [t["label"] for t in tools if html.escape(t["label"]) not in shown]
    expect(not unnamed, f"the Tools page names every tool: {unnamed[:5]}")


if __name__ == "__main__":
    sys.exit(main())
