#!/usr/bin/env python3
"""The tool's examples (the pitch and the tutorial) and the library they are written in.

    ./slide examples from-library            the library's pitch and tutorial replace the tool's (a release step)
    ./slide examples to-library [--keep T]   the tool's replace the library's, as one version in its history

The examples are written in a library of one's own, the configured one, where a presentation may have
another name (slide-tool-pitch): the presentation there with an example's id, or else its name, is that
example. A slide is known by its id: one the other side has already is written over where it is, whatever
its folder is called; a new one goes into the presentation's own topic; one the presentation no longer
shows, and nothing else shows, is removed. --keep leaves the slides of a topic there as they are.
"""
import os
import shutil
import sys

import deck
import libraries

CARRIED = (deck.BRIEF_FILE, "references.bib")  # what a presentation's folder holds besides presentation.json


def carry(src_root, src_name, dst_root, dst_name, keep=()):
    """One presentation and the slides it shows, from one library into another, under its name there.
    Returns the paths written or removed there."""
    talk = libraries.presentations_of(src_root)[src_name]
    src_slides, dst_slides = libraries.slides_of(src_root), libraries.slides_of(dst_root)
    keys = list(dict.fromkeys(libraries._resolve(src_slides, item["slide"]) for item in libraries.walk(talk["data"].get("outline"))))
    if None in keys or not all(src_slides[key]["id"] for key in keys):
        raise libraries.Refused(f"{src_name} names a slide that is not there, or one without an id: ./slide check {src_name} says which")
    ids, written = {src_slides[key]["id"] for key in keys}, []
    before = libraries.presentations_of(dst_root).get(dst_name)
    for key in dict.fromkeys(libraries._resolve(dst_slides, item["slide"]) for item in libraries.walk(before["data"].get("outline"))) if before else []:
        if key and dst_slides[key]["id"] not in ids and key.split("/")[0] not in keep and not libraries._users(dst_root, key, dst_slides, but=dst_name):
            written.append(dst_slides.pop(key)["path"])
            shutil.rmtree(written[-1])
    there = {slide["id"]: slide["path"] for slide in dst_slides.values()}
    for key in keys:
        folder, slide_id = src_slides[key]["path"], src_slides[key]["id"]
        target = there.get(slide_id) or os.path.join(dst_root, "slides", dst_name, os.path.basename(folder))
        if slide_id in there and os.path.relpath(target, os.path.join(dst_root, "slides")).split(os.sep)[0] in keep:
            continue
        if slide_id not in there and os.path.exists(target):
            raise libraries.Refused(f"{os.path.relpath(target, dst_root)} is another slide there: rename one of the two")
        libraries.put_slide(folder, target)
        written.append(target)
    target = os.path.join(dst_root, "presentations", dst_name)
    libraries._write_presentation(os.path.join(target, deck.PRES_FILE), talk["data"])
    for name in CARRIED:
        if os.path.isfile(os.path.join(os.path.dirname(talk["path"]), name)):
            deck.copy_file(os.path.join(os.path.dirname(talk["path"]), name), os.path.join(target, name))
    return written + [target]


def main(argv):
    keep = [argv[i + 1] for i, a in enumerate(argv[:-1]) if a == "--keep"]
    if not argv or argv[0] not in ("from-library", "to-library") or len(argv) != 1 + 2 * len(keep) or (keep and argv[0] != "to-library"):
        print(__doc__.split("\n\n")[1], file=sys.stderr)
        return 2
    if not deck.is_library() or deck.is_examples():
        print("slide examples: no library of your own is open (./slide library use <folder>)", file=sys.stderr)
        return 1
    library, into, written = deck.HOME, argv[0] == "to-library", []
    try:
        ours, theirs = libraries.presentations_of(deck.ROOT), libraries.presentations_of(library)
        for example in deck.EXAMPLES:
            name = next((n for n, t in theirs.items() if t["id"] and t["id"] == ours[example]["id"]), example if example in theirs else None)
            if not name and not into:
                raise libraries.Refused(f"the library has no presentation with {example}'s id ({ours[example]['id']}) or its name")
            if into:
                written += carry(deck.ROOT, example, library, name or example, keep)
                print(f"{example}: {library}'s {name or example} is now as the tool's")
            else:
                carry(library, name, deck.ROOT, example)
                print(f"{example}: the tool's is now as {library}'s {name}")
    except libraries.Refused as error:
        print(f"slide examples: {error}", file=sys.stderr)
        return 1
    sys.path.insert(0, os.path.join(deck.ROOT, "format"))
    import validate  # format/validate.py
    bad = validate.main([library if into else deck.ROOT])
    if into:
        print(libraries.commit(library, written, "auto lib: examples in", "the pitch and the tutorial as the tool has them") or f"kept as one version in the history of {library}")
    else:
        print("the tool's slides/ and presentations/ are changed, not committed: look with git diff, run ./slide check --affected")
    return bad


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
