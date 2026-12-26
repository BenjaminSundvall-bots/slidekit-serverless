#!/usr/bin/env python3
"""Fetch the pinned reveal.js and KaTeX builds into vendor/ (called by ./install).

Each package is the npm tarball, checked against the sha512 the npm registry publishes for
that exact version, and only its dist/ folder (plus the licence) is kept. Safe to run again:
a package whose pinned version is already in place is skipped.

Then reveal.js's code highlighter (dist/plugin/highlight.js, 190 languages in 890 kB) is split
into vendor/highlight/: highlight.js, the plugin with only the languages a block without one is
guessed among (theme/deck.js: DETECT), and languages/<name>.js, each other language on its own,
fetched by a page or put into an export only when a block names it. languages.json maps each
of those languages' names and aliases to its file.

usage: fetch-vendor.py <repository root>
"""
import base64
import hashlib
import io
import json
import os
import re
import shutil
import sys
import tarfile
import urllib.request

# To upgrade: change the version and paste the new "dist.integrity" value from
# https://registry.npmjs.org/<package>/<version>, then run ./install.
PACKAGES = {
    "reveal.js": {
        "version": "6.0.2",
        "sha512": "JYIg5D9aoxoaLeb84O+OvAwsKWdIavVgEDScxtYEXFCT6t6TQrhNtSgogcjdCpdLsWglhJn3zyE3fUOwiH5KEg==",
    },
    "katex": {
        "version": "0.19.1",
        "sha512": "jG8uKntjSEcm2EpQOh0XturpPuuC9r3Sq5HLHdsFdWZT27E672SF19QEi+of0/YeOy15lDgRhKvr5614uRrEfA==",
    },
}
KEEP = ("dist/", "LICENSE")


def fetch(name, spec, vendor):
    target = os.path.join(vendor, name)
    stamp = os.path.join(target, "VERSION")
    version = spec["version"]
    if os.path.isfile(stamp) and open(stamp, encoding="utf-8").read().strip() == version:
        print(f"install: {name} {version} already in vendor/")
        return
    url = f"https://registry.npmjs.org/{name}/-/{name}-{version}.tgz"
    print(f"install: fetching {name} {version}")
    with urllib.request.urlopen(url, timeout=120) as response:
        blob = response.read()
    digest = base64.b64encode(hashlib.sha512(blob).digest()).decode()
    if digest != spec["sha512"]:
        sys.exit(f"install: {name} {version}: checksum mismatch, nothing was unpacked")

    fresh = target + ".new"
    shutil.rmtree(fresh, ignore_errors=True)
    os.makedirs(fresh)
    with tarfile.open(fileobj=io.BytesIO(blob), mode="r:gz") as archive:
        for member in archive:
            # npm tarballs put everything under "package/".
            _, _, inner = member.name.partition("/")
            if not member.isfile() or not inner.startswith(KEEP):
                continue
            destination = os.path.normpath(os.path.join(fresh, inner))
            if not destination.startswith(fresh + os.sep):
                sys.exit(f"install: {name}: unsafe path in the archive ({member.name})")
            os.makedirs(os.path.dirname(destination), exist_ok=True)
            with archive.extractfile(member) as source, open(destination, "wb") as out:
                shutil.copyfileobj(source, out)
    with open(os.path.join(fresh, "VERSION"), "w", encoding="utf-8") as f:
        f.write(version + "\n")
    shutil.rmtree(target, ignore_errors=True)
    os.rename(fresh, target)


def guessed():
    """The languages theme/deck.js guesses among (its DETECT), plus plain text."""
    import deck  # (beside this file: where the app's code is)
    with open(os.path.join(deck.APP, "theme", "deck.js"), encoding="utf-8") as f:
        found = re.search(r"const DETECT = \[([^\]]*)\]", f.read())
    return set(re.findall(r'"([\w-]+)"', found.group(1))) | {"plaintext"}


def split_highlight(vendor):
    """reveal.js's highlight plugin as vendor/highlight/ (see the top of this file). The plugin is
    one bundle in which each language is a module `X=o(((e,t)=>{…}))` registered by
    `n.registerLanguage(`name`,X())`: a language left out loses both, and its module, wrapped to
    register itself with the plugin's highlight.js, is its own file. Done again when reveal.js's
    version or the guessed languages change; a bundle of another shape stops the install."""
    source = os.path.join(vendor, "reveal.js", "dist", "plugin", "highlight.js")
    target = os.path.join(vendor, "highlight")
    keep = guessed()
    stamp = PACKAGES["reveal.js"]["version"] + " " + " ".join(sorted(keep))
    if os.path.isfile(os.path.join(target, "STAMP")) and open(os.path.join(target, "STAMP"), encoding="utf-8").read().strip() == stamp:
        return
    text = open(source, encoding="utf-8").read()
    registered = re.findall(r"[\w$]+\.registerLanguage\(`([\w-]+)`,([\w$]+)\(\)\)", text)
    starts = [(m.start(), m.start(1), m.end(), m.group(1)) for m in re.finditer(r",([\w$]+)=o\(\(\(e,t\)=>\{", text)]
    bounds = sorted([s[0] for s in starts] + [m.start() for m in re.finditer(r",[\w$]+=c\(o\(", text)])
    modules = {}
    for comma, _name, body, var in starts:
        end = next((b for b in bounds if b > comma), None)
        if end is None or not text[body:end].endswith("}))"):
            sys.exit("install: reveal.js's highlight plugin is not shaped as app/backend/fetch-vendor.py expects (split_highlight)")
        modules[var] = (comma, end, text[body:end - 3])
    if len(registered) < 150 or len(registered) != text.count(".registerLanguage(`") or any(var not in modules for _n, var in registered) or not keep <= {n for n, _v in registered}:
        sys.exit("install: reveal.js's highlight plugin is not shaped as app/backend/fetch-vendor.py expects (split_highlight)")

    fresh = target + ".new"
    shutil.rmtree(fresh, ignore_errors=True)
    os.makedirs(os.path.join(fresh, "languages"))
    later, cuts = {}, []
    for name, var in registered:
        if name in keep:
            continue
        comma, end, body = modules[var]
        cuts.append((comma, end, ""))
        # The plugin's highlight.js registers it: RevealHighlight() is the plugin, the same object each time.
        with open(os.path.join(fresh, "languages", name + ".js"), "w", encoding="utf-8") as f:
            f.write(f"/* highlight.js's {name}, from reveal.js {PACKAGES['reveal.js']['version']}'s plugin (app/backend/fetch-vendor.py) */\n"
                    f"RevealHighlight().hljs.registerLanguage(`{name}`,(()=>{{const m={{exports:{{}}}};((e,t)=>{{{body}}})(m.exports,m);return m.exports}})());\n")
        later[name] = name
        # Its aliases, where its definition names them once (the rest have none).
        aliases = re.findall(r"aliases:\[([^\]]*)\]", body)
        if len(aliases) == 1:
            for alias in re.findall(r"`([\w+#.-]+)`", aliases[0]):
                later.setdefault(alias.lower(), name)
    for found in re.finditer(r"[\w$]+\.registerLanguage\(`([\w-]+)`,[\w$]+\(\)\)", text):
        if found.group(1) not in keep:
            cuts.append((found.start(), found.end(), "0"))
    trimmed, at = [], 0
    for start, end, put in sorted(cuts):
        trimmed += [text[at:start], put]
        at = end
    trimmed.append(text[at:])
    with open(os.path.join(fresh, "highlight.js"), "w", encoding="utf-8") as f:
        f.write("".join(trimmed) + "\n// The languages in languages/, by name and alias (app/backend/fetch-vendor.py).\n"
                + "window.SlideHighlightLater=" + json.dumps(later, sort_keys=True, separators=(",", ":")) + ";\n")
    with open(os.path.join(fresh, "languages.json"), "w", encoding="utf-8") as f:
        json.dump(later, f, indent=0, sort_keys=True)
        f.write("\n")
    with open(os.path.join(fresh, "STAMP"), "w", encoding="utf-8") as f:
        f.write(stamp + "\n")
    shutil.rmtree(target, ignore_errors=True)
    os.rename(fresh, target)
    print(f"install: highlight.js split: {len(registered) - len(cuts) // 2} languages in the plugin, {len(cuts) // 2} in vendor/highlight/languages/")


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__.strip().splitlines()[-1])
    vendor = os.path.join(os.path.realpath(sys.argv[1]), "vendor")
    os.makedirs(vendor, exist_ok=True)
    for name, spec in PACKAGES.items():
        fetch(name, spec, vendor)
    split_highlight(vendor)
    with open(os.path.join(vendor, "versions.json"), "w", encoding="utf-8") as f:
        json.dump({name: spec["version"] for name, spec in PACKAGES.items()}, f, indent=2)
        f.write("\n")


if __name__ == "__main__":
    main()
