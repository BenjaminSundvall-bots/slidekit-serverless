#!/usr/bin/env python3
"""prefkeys-check: every preference and key action the code reads is in the defaults file.

The pages read preferences by name (`pref("editor.soon", …)`) and keys by action
(`keys.is(event, "editor.comment")`, `keys.label(…)`, `keys.of(…)`). A name the defaults file
(core/settings.defaults.jsonc) does not have gives the fallback silently, so a typo or a key
added in code but not in the file goes unnoticed: the Preferences popup never shows it and
app/backend/prefs.py refuses it when set. This lint reads the code's JavaScript as text and lists each
such name. Plain Python, no browser.

    python3 tests/prefkeys-check.py [root]
"""
import os
import re
import sys

ROOT = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "app", "backend"))
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import prefs  # noqa: E402

# The shapes a name is read in, directly or through a page's own small helper: pref("a.b" …),
# set("a.b" …), numberPref(…), keys.is(event, "a.b"), is("a.b"), label(…), of(…), say(…), said(…),
# k(…), and in a menu's, a switch's or a registered tool's description keys: "a.b", switchKey: "a.b", key: "a.b".
CALL = re.compile(r"""\b(?:pref|set|numberPref|is|label|of|say|said|k)\(\s*(?:[A-Za-z_$.]+\s*,\s*)?["']([a-z]+\.[A-Za-z0-9_.-]+)["']"""
                  r"""|\b(?:keys|switchKey|key):\s*["']([a-z]+\.[A-Za-z0-9_.-]+)["']""")


def names(namespaces):
    """(name, file, line) for every literal preference name or key action in the pages' code,
    in one of the defaults' own first words (editor., presenter., text. …)."""
    for folder in deck.PAGES:
        for base, _dirs, files in os.walk(os.path.join(deck.APP, folder)):
            for file in sorted(files):
                if not file.endswith(".js"):
                    continue
                path = os.path.join(base, file)
                with open(path, encoding="utf-8") as f:
                    for number, line in enumerate(f, 1):
                        for match in CALL.finditer(line):
                            name = match.group(1) or match.group(2)
                            if name.split(".")[0] in namespaces:
                                yield name, path, number


def main():
    known, _about = prefs.defaults()
    # A key action is named without its "keys." ("editor.save"); a preference with its full name.
    namespaces = {key.split(".")[1 if key.startswith("keys.") else 0] for key in known}
    seen, missing = 0, []
    for name, path, number in names(namespaces):
        seen += 1
        if name.endswith("."):
            continue  # a prefix the code completes itself
        if not any(n in known for n in (name, "keys." + name)):
            missing.append(f"{os.path.relpath(path, ROOT)}:{number}: {name}")
    for line in missing:
        print("  not in app/core/settings.defaults.jsonc:", line)
    print(f"prefkeys: {seen} names read, {len(missing)} unknown")
    return 1 if missing or key_sets(known) else 0


def key_sets(known):
    """What is wrong in the base key sets (core/settings.keysets.jsonc), printed: each set is one the setting offers,
    and gives only actions the defaults have, valid keys, and a difference from Default (the same keys say nothing)."""
    sets, wrong = prefs.key_sets(), []
    if sorted([*sets, "default"]) != sorted(prefs.ENUMS["keyset"]):
        wrong.append(f"the sets are {sorted(sets)}, the setting offers {sorted(prefs.ENUMS['keyset'])}")
    for name, given in sets.items():
        for key, value in given.items():
            why = ("not a key action in the defaults" if not key.startswith("keys.") or key not in known
                   else prefs.problem(key, value, known, {}) or ("the same as Default: leave it out" if value == known[key] else None))
            if why:
                wrong.append(f"{name}: {key} {why}")
    for line in wrong:
        print("  app/core/settings.keysets.jsonc:", line)
    print(f"prefkeys: {len(sets)} base key sets, {sum(len(g) for g in sets.values())} actions changed, {len(wrong)} wrong")
    return wrong


if __name__ == "__main__":
    sys.exit(main())
