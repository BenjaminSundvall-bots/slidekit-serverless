#!/usr/bin/env python3
"""Packages for a Linux desktop: a .deb (Debian, Ubuntu) and an Arch package, the same files in both.

    scripts/package.py deb  [--out FOLDER]     out/packages/slide-deck_<version>_all.deb
    scripts/package.py arch [--out FOLDER]     out/packages/arch/ (a PKGBUILD and its source), and with
                                               makepkg here, out/packages/slide-deck-<version>-1-any.pkg.tar.zst
    scripts/package.py tree FOLDER             only the files, as they are installed under FOLDER
    scripts/package.py upload FILE… [--env F]  in GitLab CI at a version tag (.gitlab-ci.yml): into the project's
                                               generic package registry, and the release job's links into F

Installed with `sudo apt install ./slide-deck_<version>_all.deb` or `sudo pacman -U slide-deck-….pkg.tar.zst`.
What is installed (tree()):
    /usr/share/slide-deck/                   the tool as the wheel has it (app, templates, format, the examples,
                                             LICENSE, pyproject.toml for its version, BUILD: its commit) and vendor/: reveal.js and
                                             KaTeX from this checkout's ./install, so the first start needs no internet
    /usr/bin/slide-deck                      the command (app/cli/main.py with the system's python3)
    /usr/share/applications/slide-deck.desktop   the desktop's menu entry: `/usr/bin/slide-deck launcher` (app/cli/launcher.py),
                                             by its full path: another slide-deck earlier on the PATH (uv, pipx, pip in
                                             ~/.local/bin) would else be started, and an older one has no launcher;
                                             with hidden entries for Brave's and Edge's own window on Wayland
                                             (app/cli/desktop.py: one window class, so the dock shows the icon)
    /usr/share/icons/hicolor/…/apps/slide-deck.{svg,png}   its icon (the library page's)
    /usr/share/doc/slide-deck/copyright      the licence
The package needs python3 and Tk (the launcher's window); git is recommended (the library's history), a
Chrome-family browser suggested (slide pictures, the PDF, Open in its own window).

The .deb is written here, byte by byte (an ar archive of two tars), so it is made on any system without dpkg;
the Arch package is makepkg's own, from the PKGBUILD written beside its source. The version is pyproject.toml's.
Standard library only. Its check: tests/package-check.py.
"""
import argparse
import gzip
import hashlib
import io
import os
import re
import shutil
import subprocess
import sys
import tarfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NAME = "slide-deck"
SHARE = f"usr/share/{NAME}"
TOOL = ("app", "templates", "format", "slides", "presentations", "vendor")  # the wheel's folders, and vendor/
SKIP = re.compile(r"(^|/)(__pycache__|\.DS_Store)(/|$)|(^|/)thumbnail\.png$|^presentations/[^/]+/exports(/|$)|\.pyc$")
LONG = ("A modular HTML slide system on reveal.js. A slide is a folder of plain files in a library,",
        "a presentation one JSON file that names slides by id. Editing, presenting and exporting",
        "happen in the browser, served from this computer; nothing needs the internet.")
COMMAND = f"""#!/bin/sh
# slide-deck: the tool's one command (see `slide-deck --help`); the desktop's menu entry runs `slide-deck launcher`.
# The system's own python3, which the package's needs (Tk) were installed for: never another one first on the PATH.
exec /usr/bin/python3 -B /{SHARE}/app/cli/main.py "$@"
"""
sys.path.insert(0, os.path.join(ROOT, "app", "cli"))
import desktop  # noqa: E402  (app/cli/desktop.py: the menu entries and the windows' one class, also for ./install)
ENTRIES = desktop.entries([f"/usr/bin/{NAME}", "launcher"])
SUMMARY = desktop.SUMMARY


def version():
    with open(os.path.join(ROOT, "pyproject.toml"), encoding="utf-8") as f:
        return re.search(r'(?m)^version\s*=\s*"([^"]+)"', f.read()).group(1)


def commit():
    """The commit the package is made from, "with changes" when files are changed since ("" outside a git clone).
    Where git is not installed (CI's images for the two packages) it is the commit CI names, CI_COMMIT_SHA."""
    sys.path.insert(0, os.path.join(ROOT, "app", "backend"))
    import deck
    return deck.tool_build() or os.environ.get("CI_COMMIT_SHA", "")[:8]


def maintainer():
    """Who made the package: SLIDE_DECK_MAINTAINER ("Name <address>"), else this checkout's git identity."""
    if os.environ.get("SLIDE_DECK_MAINTAINER"):
        return os.environ["SLIDE_DECK_MAINTAINER"]
    def said(key):
        try:
            return subprocess.run(["git", "-C", ROOT, "config", key], capture_output=True, text=True).stdout.strip()
        except OSError:
            return ""
    name, address = said("user.name") or "slide-deck", said("user.email") or "nobody@localhost"
    return f"{name} <{address}>"


def write(path, text, mode=0o644):
    if os.path.dirname(path):  # (a bare file name, as CI's --env package-deb.env, is written where the command runs)
        os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    os.chmod(path, mode)


def tree(target):
    """Writes what the package installs under target (as /). Raises SystemExit when vendor/ is not here."""
    if not os.path.isfile(os.path.join(ROOT, "vendor", "reveal.js", "dist", "reveal.js")):
        raise SystemExit("package: vendor/ is not here (reveal.js and KaTeX): run ./install first")
    share = os.path.join(target, SHARE)
    for top in TOOL:
        for folder, _dirs, files in os.walk(os.path.join(ROOT, top)):
            for name in files:
                source = os.path.join(folder, name)
                inner = os.path.relpath(source, ROOT).replace(os.sep, "/")
                if SKIP.search(inner) or os.path.islink(source):
                    continue
                to = os.path.join(share, inner)
                os.makedirs(os.path.dirname(to), exist_ok=True)
                shutil.copyfile(source, to)
                os.chmod(to, 0o644)
    for name in ("LICENSE", "pyproject.toml"):
        shutil.copyfile(os.path.join(ROOT, name), os.path.join(share, name))
    build = commit()
    if build:
        write(os.path.join(share, "BUILD"), build + "\n")  # (deck.tool_build: Send feedback names it)
    write(os.path.join(target, "usr", "bin", NAME), COMMAND, 0o755)
    for name, text in ENTRIES.items():
        write(os.path.join(target, "usr", "share", "applications", name), text)
    for source, inner in desktop.icons():
        to = os.path.join(target, "usr", "share", "icons", "hicolor", inner)
        os.makedirs(os.path.dirname(to), exist_ok=True)
        shutil.copyfile(source, to)
    doc = os.path.join(target, "usr", "share", "doc", NAME, "copyright")
    os.makedirs(os.path.dirname(doc), exist_ok=True)
    shutil.copyfile(os.path.join(ROOT, "LICENSE"), doc)
    return target


def listing(top):
    """Every folder and file under top, folders first, sorted: (path from top with /, full path)."""
    found = []
    for folder, dirs, files in os.walk(top):
        dirs.sort()
        for name in sorted(dirs) + sorted(files):
            full = os.path.join(folder, name)
            found.append((os.path.relpath(full, top).replace(os.sep, "/"), full))
    return sorted(found)


def tar_of(top, when, extra=()):
    """A gzipped tar of top as root would have made it: root's files, 755 for folders and what runs, 644 else.
    extra: (name, bytes) members put first (the control files)."""
    data = io.BytesIO()
    with gzip.GzipFile(fileobj=data, mode="wb", mtime=when) as packed, tarfile.open(fileobj=packed, mode="w", format=tarfile.GNU_FORMAT) as tar:
        def member(name, size=0, folder=False, runs=False):
            info = tarfile.TarInfo(name)
            info.size, info.mtime, info.uid, info.gid, info.uname, info.gname = size, when, 0, 0, "root", "root"
            info.type = tarfile.DIRTYPE if folder else tarfile.REGTYPE
            info.mode = 0o755 if folder or runs else 0o644
            return info
        tar.addfile(member("./", folder=True))
        for name, content in extra:
            tar.addfile(member(f"./{name}", len(content)), io.BytesIO(content))
        for inner, full in (listing(top) if top else ()):
            if os.path.isdir(full):
                tar.addfile(member(f"./{inner}/", folder=True))
            else:
                with open(full, "rb") as f:
                    tar.addfile(member(f"./{inner}", os.path.getsize(full), runs=os.access(full, os.X_OK)), f)
    return data.getvalue()


def control(top):
    size = sum(os.path.getsize(full) for _inner, full in listing(top) if os.path.isfile(full))
    return "\n".join((
        f"Package: {NAME}", f"Version: {version()}", "Architecture: all", f"Maintainer: {maintainer()}",
        f"Installed-Size: {size // 1024 + 1}", "Depends: python3 (>= 3.10), python3-tk", "Recommends: git",
        "Suggests: chromium-browser | chromium", "Section: graphics", "Priority: optional",
        f"Description: {SUMMARY}", *(f" {line}" for line in LONG), ""))


def deb(out):
    """Writes the .deb into out and returns its path."""
    work = os.path.join(out, "deb-tree")
    shutil.rmtree(work, ignore_errors=True)
    tree(work)
    when = int(os.environ.get("SOURCE_DATE_EPOCH") or time.time())
    sums = "".join(f"{hashlib.md5(open(full, 'rb').read()).hexdigest()}  {inner}\n" for inner, full in listing(work) if os.path.isfile(full))
    parts = (("debian-binary", b"2.0\n"),
             ("control.tar.gz", tar_of(None, when, (("control", control(work).encode()), ("md5sums", sums.encode())))),
             ("data.tar.gz", tar_of(work, when)))
    path = os.path.join(out, f"{NAME}_{version()}_all.deb")
    with open(path, "wb") as f:
        f.write(b"!<arch>\n")
        for name, content in parts:  # (ar: a 60-byte header in text, the content, a newline to an even length)
            f.write(f"{name:<16}{when:<12}{0:<6}{0:<6}{'100644':<8}{len(content):<10}`\n".encode())
            f.write(content + (b"\n" if len(content) % 2 else b""))
    shutil.rmtree(work)
    return path


def pkgbuild(source, digest):
    return f"""# Made by scripts/package.py (slide-deck): `makepkg -f` here, then `sudo pacman -U` the package it makes.
# Maintainer: {maintainer()}
pkgname={NAME}
pkgver={version()}
pkgrel=1
pkgdesc="{SUMMARY}"
arch=('any')
license=('MIT')
depends=('python>=3.10' 'tk')
optdepends=('git: the history of your library'
            'chromium: slide pictures, the PDF, and slide-deck in a window of its own')
source=('{source}')
sha256sums=('{digest}')

package() {{
  cp -a "$srcdir/usr" "$pkgdir/"
}}
"""


def arch(out, make=True):
    """Writes out/arch/ (PKGBUILD and its source) and, where makepkg is (and make), the package into out.
    Returns (the folder, the package's path or None)."""
    folder = os.path.join(out, "arch")
    shutil.rmtree(folder, ignore_errors=True)
    work = os.path.join(folder, "tree")
    tree(work)
    source = f"{NAME}-{version()}.tar.gz"
    when = int(os.environ.get("SOURCE_DATE_EPOCH") or time.time())
    packed = tar_of(work, when)
    with open(os.path.join(folder, source), "wb") as f:
        f.write(packed)
    shutil.rmtree(work)
    write(os.path.join(folder, "PKGBUILD"), pkgbuild(source, hashlib.sha256(packed).hexdigest()))
    if not make or not shutil.which("makepkg"):
        return folder, None
    # (-d: this machine need not have the package's own needs installed to pack it.)
    env = {**os.environ, "PKGDEST": os.path.abspath(out), "PKGEXT": ".pkg.tar.zst"}
    made = subprocess.run(["makepkg", "-f", "-d", "--noconfirm"], cwd=folder, env=env, capture_output=True, text=True)
    if made.returncode:
        raise SystemExit(f"package: makepkg failed:\n{made.stdout[-1500:]}\n{made.stderr[-1500:]}")
    for leftover in ("src", "pkg"):
        shutil.rmtree(os.path.join(folder, leftover), ignore_errors=True)
    return folder, os.path.join(out, f"{NAME}-{version()}-1-any.pkg.tar.zst")


KINDS = ((".deb", "DEB", "slide-deck.deb"), (".pkg.tar.zst", "ARCH", "slide-deck.pkg.tar.zst"))  # (ends with, its key, the release's link)


def upload(paths, env_file=None, environ=None):
    """Puts each package into the GitLab project's generic package registry, as slide-deck/<version>/<file name>, with
    CI's own CI_API_V4_URL, CI_PROJECT_ID and CI_JOB_TOKEN. Writes, for the release job, a dotenv file with each kind's
    file name, address and the release's own link for it (<KEY>_FILE, <KEY>_URL, <KEY>_LINK). Returns the addresses."""
    import urllib.error
    import urllib.parse
    import urllib.request
    environ = os.environ if environ is None else environ
    missing = [key for key in ("CI_API_V4_URL", "CI_PROJECT_ID", "CI_JOB_TOKEN") if not environ.get(key)]
    if missing:
        raise SystemExit(f"package: upload runs in GitLab CI: {', '.join(missing)} not set")
    base = f"{environ['CI_API_V4_URL'].rstrip('/')}/projects/{environ['CI_PROJECT_ID']}/packages/generic/{NAME}/{version()}"
    lines, addresses = [], []
    for path in paths:
        name = os.path.basename(path)
        kind = next((k for k in KINDS if name.endswith(k[0])), None)
        if not kind or not os.path.isfile(path):
            raise SystemExit(f"package: {path}: not a .deb or an Arch package here")
        address = f"{base}/{urllib.parse.quote(name)}"
        with open(path, "rb") as f:
            request = urllib.request.Request(address, data=f.read(), method="PUT",
                                             headers={"JOB-TOKEN": environ["CI_JOB_TOKEN"], "Content-Type": "application/octet-stream"})
        try:
            with urllib.request.urlopen(request, timeout=600) as answer:
                answer.read()
        except urllib.error.HTTPError as e:
            raise SystemExit(f"package: the registry refused {name}: {e.code} {e.read()[:300]!r}")
        print(f"{name} → {address}")
        lines += [f"{kind[1]}_FILE={name}", f"{kind[1]}_URL={address}", f"{kind[1]}_LINK=/{kind[2]}"]
        addresses.append(address)
    if env_file:
        write(env_file, "".join(f"{line}\n" for line in lines))
    return addresses


def main(argv=None):
    parser = argparse.ArgumentParser(prog="scripts/package.py", description="A .deb and an Arch package of slide-deck, with its launcher in the desktop's menu.")
    parser.add_argument("what", choices=("deb", "arch", "tree", "upload"))
    parser.add_argument("folder", nargs="*", help="tree: where to write the files; upload: the packages")
    parser.add_argument("--out", default=os.path.join(ROOT, "out", "packages"), help="where the packages go (default out/packages)")
    parser.add_argument("--env", help="upload: the dotenv file for the release job")
    args = parser.parse_args(argv)
    if args.what == "upload":
        if not args.folder:
            parser.error("upload needs the packages")
        upload(args.folder, args.env)
        return 0
    args.folder = args.folder[0] if args.folder else None
    if args.what == "tree":
        if not args.folder:
            parser.error("tree needs a folder")
        print(tree(os.path.abspath(args.folder)))
        return 0
    out = os.path.abspath(args.out)
    os.makedirs(out, exist_ok=True)
    if args.what == "deb":
        path = deb(out)
        print(f"{path}  ({os.path.getsize(path) // 1024} kB)\ninstall it with: sudo apt install {path}")
        return 0
    folder, path = arch(out)
    if path:
        print(f"{path}  ({os.path.getsize(path) // 1024} kB)\ninstall it with: sudo pacman -U {path}")
    else:
        print(f"{folder}: the PKGBUILD and its source; makepkg is not here: run `makepkg -f` in that folder on Arch")
    return 0


if __name__ == "__main__":
    sys.exit(main())
