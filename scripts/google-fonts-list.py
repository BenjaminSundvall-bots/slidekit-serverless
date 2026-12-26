#!/usr/bin/env python3
"""Makes app/theme/fonts/google-fonts.json again: the families Google Fonts has, so that the Fonts window's search and an
import's question ("This file uses X; get it from Google Fonts?") know offline which fonts it can get. A release step
(docs/NEXT.md); the tool itself never runs it.

One request to Google Fonts' public metadata (https://fonts.google.com/metadata/fonts), with a generic User-Agent and
nothing else, no redirect followed; standard library only. Kept of each open-source family, most used first: its name
and which of the four faces the tool fetches it has ("r" regular, "b" bold, "i" italic, "bi" bold italic). The metadata
names no licence (only that a family is open source), so the tool says "open licence (Google Fonts)" with the font's
licence page; and no size of the files the tool fetches (its "size" is every file of the family), so the size is
learned when a font is fetched and shown, and asked about, before anything is kept.

usage: python3 scripts/google-fonts-list.py [--from FILE] [--save FILE]
"""
import argparse
import datetime
import json
import os
import sys
import urllib.request

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "app", "backend"))
import fonts  # noqa: E402  (app/backend/fonts.py: the generic User-Agent, the place of the list)

SOURCE = "https://fonts.google.com/metadata/fonts"
FACES = (("400", "r"), ("700", "b"), ("400i", "i"), ("700i", "bi"))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--from", dest="source", help="the metadata saved before (a JSON file), instead of the request")
    parser.add_argument("--save", help="also keep the metadata as it came, in this file")
    args = parser.parse_args(argv)
    if args.source:
        with open(args.source, encoding="utf-8") as f:
            text = f.read()
    else:
        request = urllib.request.Request(SOURCE, headers={"User-Agent": fonts.AGENT})
        with urllib.request.build_opener(fonts._Refused).open(request, timeout=30) as answer:
            text = answer.read(64 * 1024 * 1024).decode("utf-8")
        if args.save:
            with open(args.save, "w", encoding="utf-8") as f:
                f.write(text)
    data = json.loads(text[text.index("{"):])  # (Google's answers may begin with )]}' against being run as a script)
    items = [i for i in data.get("familyMetadataList") or [] if i.get("family") and i.get("isOpenSource") is not False]
    items.sort(key=lambda i: (i.get("popularity") or 10 ** 6, i["family"].lower()))
    families = [[i["family"], " ".join(face for key, face in FACES if key in (i.get("fonts") or {}))] for i in items]
    if len(families) < 100:
        sys.exit(f"google-fonts-list: only {len(families)} families in the answer: nothing written")
    out = {"source": SOURCE, "made": datetime.date.today().isoformat(), "provisional": False,
           "fields": ["family", "faces: r regular, b bold, i italic, bi bold italic"], "families": families}
    with open(fonts.CATALOGUE, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(out, ensure_ascii=False, separators=(",", ":")).replace('],["', '],\n["') + "\n")
    print(f"google-fonts-list: {len(families)} families in {os.path.relpath(fonts.CATALOGUE, os.path.dirname(HERE))} ({os.path.getsize(fonts.CATALOGUE):,} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
