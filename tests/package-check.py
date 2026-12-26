#!/usr/bin/env python3
"""The launcher (app/cli/launcher.py) and the Linux packages (scripts/package.py), without a window and without
installing anything: the server's first line read (a library, the examples); one launcher per user (a second finds the
first and asks it to show itself, a stale file is no launcher); Open in its own window as a browser's --app, and
none without a Chrome-family browser; the remembered way; one window class for the launcher, the browser's own window
(its Wayland app_id and its X11 --class) and the menu entry, hidden entries for Brave and Edge, the same entries
written by ./install for the clone and listed in .project.toml; `slide-deck launcher --help`. The installed files written
into a temporary folder: the command, the menu entry, the icon, the tool with vendor/ and no caches; from there, read
only, `--version` and the server started as the launcher starts it: the library page and reveal.js served, stopped
with the launcher, nothing written into the tool. The .deb: an ar archive of debian-binary, control and data, the
control's fields, root's files, the command runnable, a sum per file. Arch: the PKGBUILD and its source's sum.
`package.py upload` against a local server in place of GitLab's generic registry (the path, the job's token, the
release job's links, a refusal, no CI, a missing file); .gitlab-ci.yml's package jobs at a version tag only, the Arch
one in Arch's image as a user, the release waiting for both and linking them (read with PyYAML when it is there).
Plain Python, no browser; the settings and data folders are temporary ones.

usage: package-check.py
"""
import hashlib
import importlib.util
import io
import os
import queue
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request

sys.dont_write_bytecode = True
scratch = tempfile.mkdtemp(prefix="slide-deck-package-check-")
os.environ["SLIDE_DECK_CONFIG_DIR"] = os.path.join(scratch, "config")
os.environ["SLIDE_DECK_DATA_DIR"] = os.path.join(scratch, "data")
os.environ.pop("SLIDE_DECK_HOME", None)
os.environ["SLIDE_DECK_BROWSER"] = "none"  # (no pictures drawn by the server started here)
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
import package  # noqa: E402  (scripts/package.py)
from fixture import expect  # noqa: E402

ROOT = paths.ROOT


def module(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    made = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(made)
    return made


def launcher_alone(launcher):
    said = launcher.serving("Serving the library /home/ada/slides at http://127.0.0.1:8001/editor/?talk=robots  (Ctrl+C to stop)\n")
    expect(said == {"url": "http://127.0.0.1:8001/editor/?talk=robots", "library": "/home/ada/slides"}, f"the server's line with a library is read: {said}")
    said = launcher.serving("Serving the tool's examples, read only, at http://127.0.0.1:8000/  (Ctrl+C to stop); no library is set yet: the page offers to make one")
    expect(said == {"url": "http://127.0.0.1:8000/", "library": None}, f"and the examples' line: {said}")
    expect(launcher.serving("Read only: a newer format") is None, "another line is not an address")

    folder = os.path.join(scratch, "single")
    first, asked = launcher.Single(folder), queue.Queue()
    expect(not first.other(), "no launcher runs yet")
    first.listen(lambda: asked.put(True))
    second = launcher.Single(folder)
    found = second.other()
    try:
        shown = asked.get(timeout=3)
    except queue.Empty:
        shown = False
    expect(found and shown, f"a second launcher finds the first and asks it to show its window ({found}, {shown})")
    first.close()
    expect(not os.path.exists(first.file) and not second.other(), "closed, its file is gone and nothing answers")
    with open(first.file, "w") as f:
        f.write("1\n")
    expect(not second.other(), "a file left by a launcher that was killed is no launcher")

    started = []
    opened = launcher.own_window("http://127.0.0.1:8000/", "/usr/bin/chromium", start=lambda command, **_: started.append(command))
    expect(opened and started == [["/usr/bin/chromium", "--app=http://127.0.0.1:8000/", f"--class={launcher.desktop.WINDOW_CLASS}", "--profile-directory=Default"]],
           f"its own window is the browser's app mode, with the launcher's class and a fixed profile: {started}")
    expect(launcher.own_window("http://127.0.0.1:8000/", start=lambda *a, **k: started.append("no")) is False and "no" not in started,
           "without a Chrome-family browser there is none, and nothing is started")
    expect(launcher.remembered() == "browser", "the first time, the browser")
    launcher.places.set_config({"launcher": "window"})
    expect(launcher.remembered() == "window", "the way opened last is remembered")
    launcher.places.set_config({"launcher": "browser"})

    window_class(launcher)

    p = subprocess.run([sys.executable, "-B", os.path.join(ROOT, "app", "cli", "main.py"), "launcher", "--help"], capture_output=True, text=True, timeout=30)
    expect(p.returncode == 0 and "Closing the window stops the server" in p.stdout, f"slide-deck launcher --help: {p.returncode} {p.stdout[:80]} {p.stderr[-200:]}")
    p = subprocess.run([sys.executable, "-B", os.path.join(ROOT, "app", "cli", "main.py"), "--help"], capture_output=True, text=True, timeout=30)
    expect("slide-deck launcher" in p.stdout, "slide-deck --help names it")


def app_id(executable, url, profile="Default"):
    """A Chrome-family browser's Wayland app_id for an --app window, as Chromium makes it (measured with Chromium on
    2026-12-21: host and path, never the port, illegal characters as _, the profile's folder last)."""
    import urllib.parse
    parts = urllib.parse.urlsplit(url)
    name = f"{parts.hostname}_{parts.path or '/'}"
    return f"{executable}-" + "".join(c if c.isalnum() or c in "._-" else "_" for c in name) + f"-{profile}"


def window_class(launcher):
    """Every slide-deck window has the menu entry's one class: the browser's own window on Wayland (its app_id) and X11
    (--class), the launcher's window; the menu entries say it; ./install writes the same entries for the clone."""
    desktop = launcher.desktop
    base = "http://127.0.0.1:8123/"
    expect(desktop.WINDOW_CLASS == app_id("chrome", base), f"the class is Chrome's and Chromium's app_id for the library page: {desktop.WINDOW_CLASS} {app_id('chrome', base)}")
    expect(set(desktop.OTHER_CLASSES) == {app_id("brave", base), app_id("msedge", base)}, f"and Brave's and Edge's: {desktop.OTHER_CLASSES}")
    source = fixture.read(os.path.join(ROOT, "app", "cli", "launcher.py"))
    expect("tk.Toplevel(root, class_=desktop.WINDOW_CLASS" in source, "the launcher's window has that class (a Toplevel: Tk keeps its class exactly)")
    entries = desktop.entries(["/usr/bin/slide-deck", "launcher"])
    main = entries.get("slide-deck.desktop", "")
    expect(f"StartupWMClass={desktop.WINDOW_CLASS}\n" in main and "NoDisplay" not in main, "the menu entry names that class")
    for other in desktop.OTHER_CLASSES:
        hidden = entries.get(f"{other}.desktop", "")
        expect(f"StartupWMClass={other}\n" in hidden and "NoDisplay=true" in hidden and "Icon=slide-deck\n" in hidden and "Name=slide-deck\n" in hidden,
               f"a hidden entry gives {other}'s window the icon and name")
    expect(len({text.count("StartupWMClass=") for text in entries.values()}) == 1 and len({line for text in entries.values() for line in text.splitlines() if line.startswith("StartupWMClass=")}) == len(entries),
           "each class is named by one entry only (two would leave the dock to choose)")
    expect(desktop.exec_line(["/home/ada/my tools/python3", "-B", "x.py", "launcher"]) == '"/home/ada/my tools/python3" -B x.py launcher', "a path with a space is quoted in Exec")

    data = os.path.join(scratch, "xdg-data")
    written = desktop.install(env={"XDG_DATA_HOME": data})
    entry = fixture.read(os.path.join(data, "applications", "slide-deck.desktop")) if written else ""
    expect(sorted(os.path.relpath(p, data) for p in written) == sorted([*(os.path.join("applications", n) for n in entries), "icons/hicolor/scalable/apps/slide-deck.svg", *(f"icons/hicolor/{n}x{n}/apps/slide-deck.png" for n in (16, 32, 48, 64, 128, 256, 512))]),
           f"./install writes the clone's entries and icon in the user's folders: {written}")
    expect(os.path.join(ROOT, "app", "cli", "main.py") in entry and entry.rstrip().endswith(f"StartupWMClass={desktop.WINDOW_CLASS}") and " launcher\n" in entry,
           f"the clone's entry starts this clone's launcher, with the same class: {entry}")
    listed = fixture.read(os.path.join(ROOT, ".project.toml"))
    for path in written:
        inner = "~/.local/share/" + os.path.relpath(path, data)
        expect(f'path = "{inner}"' in listed, f".project.toml lists {inner}, so ./uninstall removes it")


def uploaded():
    """`package.py upload` as the tag's CI jobs run it, against a local server standing in for GitLab's registry."""
    import http.server
    import threading
    got = []

    class Registry(http.server.BaseHTTPRequestHandler):
        def do_PUT(self):
            body = self.rfile.read(int(self.headers["Content-Length"]))
            got.append((self.path, self.headers.get("JOB-TOKEN"), body))
            self.send_response(201 if "refuse" not in self.path else 403)
            self.end_headers()
            self.wfile.write(b'{"message":"201 Created"}')

        def log_message(self, *_):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Registry)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    folder = os.path.join(scratch, "upload")
    os.makedirs(folder)
    deb, arch = os.path.join(folder, "slide-deck_9.8.7_all.deb"), os.path.join(folder, "slide-deck-9.8.7-1-any.pkg.tar.zst")
    for path in (deb, arch):
        with open(path, "wb") as f:
            f.write(os.path.basename(path).encode())
    env = {"CI_API_V4_URL": f"http://127.0.0.1:{server.server_port}/api/v4", "CI_PROJECT_ID": "42", "CI_JOB_TOKEN": "secret"}
    dotenv = os.path.join(folder, "package.env")
    try:
        package.upload([deb, arch], dotenv, env)
        base = f"/api/v4/projects/42/packages/generic/slide-deck/{package.version()}/"
        expect([(p, t) for p, t, _ in got] == [(base + "slide-deck_9.8.7_all.deb", "secret"), (base + "slide-deck-9.8.7-1-any.pkg.tar.zst", "secret")]
               and got[0][2] == b"slide-deck_9.8.7_all.deb", f"each package is put into the generic registry under the version, with the job's token: {got}")
        said = dict(line.split("=", 1) for line in fixture.read(dotenv).split())
        expect(said.get("DEB_FILE") == "slide-deck_9.8.7_all.deb" and said.get("DEB_URL", "").endswith(base + "slide-deck_9.8.7_all.deb") and said.get("DEB_LINK") == "/slide-deck.deb"
               and said.get("ARCH_LINK") == "/slide-deck.pkg.tar.zst" and said.get("ARCH_URL", "").startswith("http://127.0.0.1:"), f"and the release job is handed its links: {said}")
        refused = os.path.join(folder, "refuse-slide-deck_1_all.deb")
        shutil.copyfile(deb, refused)
        for paths, environ, why in (([refused], env, "a registry's refusal"), ([deb], {}, "no CI"), ([os.path.join(folder, "slide-deck-*.pkg.tar.zst")], env, "a package that is not there")):
            try:
                package.upload(paths, None, environ)
                failed = False
            except SystemExit:
                failed = True
            expect(failed, f"upload stops with {why}")
        # The upload lines of .gitlab-ci.yml as they are written there, run where CI runs them: the packages by their
        # pattern under out/packages, the dotenv file a bare name beside them. (v0.5.0's package-deb job put its package
        # into the registry and then stopped writing "package-deb.env": no folder in the name to make, 2026-12-23. The
        # case above hands upload() a whole path, which is why it passed.)
        import glob
        import re
        import subprocess
        lines = re.findall(r"(?m)^    - python3? -B scripts/package\.py upload (\S+) --env (\S+)$", fixture.read(os.path.join(ROOT, ".gitlab-ci.yml")))
        expect(len(lines) == 2, f"the two upload lines of .gitlab-ci.yml are read: {lines}")
        for pattern, name in lines:
            job = os.path.join(scratch, "ci-" + name)
            os.makedirs(os.path.join(job, "out", "packages"))
            shutil.copyfile(deb if pattern.endswith(".deb") else arch, os.path.join(job, "out", "packages", os.path.basename(deb if pattern.endswith(".deb") else arch)))
            found = [os.path.relpath(one, job) for one in glob.glob(os.path.join(job, pattern))]
            run = subprocess.run([sys.executable, "-B", os.path.join(ROOT, "scripts", "package.py"), "upload", *found, "--env", name], cwd=job, env={**os.environ, **env},
                                 capture_output=True, text=True)
            made = fixture.read(os.path.join(job, name)) if os.path.isfile(os.path.join(job, name)) else ""
            expect(len(found) == 1 and run.returncode == 0 and "_URL=http://127.0.0.1:" in made and "_LINK=/slide-deck." in made,
                   f"CI's own line, upload {pattern} --env {name}, writes the dotenv file where it runs: {found} {run.returncode} {run.stderr[-300:]!r} {made!r}")
    finally:
        server.shutdown()

    ci_jobs()


def ci_jobs():
    """.gitlab-ci.yml read as text (the suite has no YAML reader), and also parsed when PyYAML is here."""
    import json
    import re
    import shlex
    ci = fixture.read(os.path.join(ROOT, ".gitlab-ci.yml"))
    jobs = {m.group(1): m.group(2) for m in re.finditer(r"(?ms)^([a-z][\w-]*):\n(.*?)(?=^\S|\Z)", ci)}
    tag = "    - if: $CI_COMMIT_TAG =~ /^v\\d+\\.\\d+\\.\\d+$/\n"
    expect(set(jobs) == {"pages", "release-notes", "package-deb", "package-arch", "release"}, f"no other job: {sorted(jobs)}")
    for name in ("package-deb", "package-arch"):
        job = jobs.get(name, "")
        expect(f"  rules:\n{tag}" in job and "  needs: [release-notes]\n" in job and "  only:" not in job, f"{name} runs at a version tag only, after release-notes")
        expect(re.search(r"(?m)^    - python3? -B scripts/package.py upload \S+ --env (\S+)\n(?s:.*)      dotenv: \1$", job), f"{name} uploads its package and hands on the links")
    arch = jobs.get("package-arch", "")
    expect("image: archlinux:base-devel" in arch and '- su builder -c "python -B scripts/package.py arch' in arch, "the Arch package is made in Arch's image, as a user (makepkg refuses root)")
    release = jobs.get("release", "")
    expect(f"  rules:\n{tag}" in release and "  needs: [release-notes, package-deb, package-arch]\n" in release, "the release waits for both packages")
    folded = re.search(r"(?ms)^    - >\n((?:      .*\n?)+)", release)
    command = " ".join(line.strip() for line in folded.group(1).splitlines()) if folded else ""
    words = shlex.split(command.replace("$(cat release-name.txt)", "NAME"))
    links = [json.loads(words[i + 1]) for i, word in enumerate(words) if word == "--assets-link"]
    expect(words[:3] == ["release-cli", "create", "--name"] and [link.get("filepath") for link in links] == ["$DEB_LINK", "$ARCH_LINK"]
           and [link.get("url") for link in links] == ["$DEB_URL", "$ARCH_URL"] and all(link.get("link_type") == "package" for link in links),
           f"the release links both packages, as JSON release-cli reads: {links}")
    expect("--description release-notes.md" in command, "and keeps its notes")
    try:
        import yaml
    except ImportError:
        return
    parsed = yaml.safe_load(ci)
    expect(" ".join(parsed["release"]["script"]).split() == command.split() and parsed["package-arch"]["needs"] == ["release-notes"], "PyYAML reads the file as the text above")


def files_of(top):
    return sorted(inner for inner, _full in package.listing(top))


def installed():
    top = package.tree(os.path.join(scratch, "tree"))
    share = os.path.join(top, package.SHARE)
    command = os.path.join(top, "usr", "bin", "slide-deck")
    expect(os.access(command, os.X_OK) and f"/{package.SHARE}/app/cli/main.py" in fixture.read(command), "the command is there, runnable, and starts the tool's main.py")
    entry = fixture.read(os.path.join(top, "usr", "share", "applications", "slide-deck.desktop"))
    expect("Exec=/usr/bin/slide-deck launcher\n" in entry and "Icon=slide-deck\n" in entry and "Terminal=false" in entry, "the menu entry starts the package's own launcher by its full path, with its icon, without a terminal")
    expect(os.path.isfile(os.path.join(top, "usr/share/icons/hicolor/scalable/apps/slide-deck.svg")), "the icon is where a desktop looks for it")
    for inner in ("app/cli/launcher.py", "app/backend/serve.py", "vendor/reveal.js/dist/reveal.js", "vendor/katex/dist/katex.min.js", "templates",
                  "format/SPEC.md", "presentations/tutorial/presentation.json", "LICENSE", "pyproject.toml"):
        expect(os.path.exists(os.path.join(share, inner)), f"the tool has {inner}")
    names = files_of(top)
    stray = [n for n in names if "__pycache__" in n or n.endswith((".pyc", "/thumbnail.png")) or "/exports/" in n or "/tests/" in n or n.endswith("/.git")]
    expect(not stray, f"no caches, pictures, exports or checks in it: {stray[:5]}")
    # Its commit, for Send feedback: git's here, and CI's own where git is not installed (the images of both package jobs).
    build = fixture.read(os.path.join(share, "BUILD")).strip()
    expect(len(build) >= 8 and all(c in "0123456789abcdef" for c in build[:8]), f"BUILD names the commit the package is made from: {build!r}")
    deck, before = sys.modules["deck"], os.environ.get("CI_COMMIT_SHA")
    told = deck.tool_build
    try:
        deck.tool_build = lambda: ""
        os.environ["CI_COMMIT_SHA"] = "0123456789abcdef0123"
        named = package.commit()
        del os.environ["CI_COMMIT_SHA"]
        expect(named == "01234567" and package.commit() == "", f"without git the commit is CI's, and none outside CI: {named!r}, {package.commit()!r}")
    finally:
        deck.tool_build = told
        if before is not None:
            os.environ["CI_COMMIT_SHA"] = before

    # Read only, as root's files are to a user: the version, then the server as the launcher starts it.
    for folder, _dirs, found in os.walk(top, topdown=False):
        for n in found:
            os.chmod(os.path.join(folder, n), 0o555 if os.access(os.path.join(folder, n), os.X_OK) else 0o444)
        os.chmod(folder, 0o555)
    try:
        p = subprocess.run([sys.executable, "-B", os.path.join(share, "app", "cli", "main.py"), "--version"], capture_output=True, text=True, timeout=30)
        expect(p.stdout.strip() == f"slide-deck {package.version()}", f"--version from the installed files: {p.stdout.strip()} {p.stderr[-200:]}")
        launcher = module(os.path.join(share, "app", "cli", "launcher.py"), "installed_launcher")
        server = launcher.Server(["--port", "8640"])
        try:
            kind, told = server.events.get(timeout=40)
        except queue.Empty:
            kind, told = "nothing", {}
        expect(kind == "serving" and told.get("library") is None, f"the server starts and shows the examples, no library being set: {kind} {told} {list(server.lines)[-3:]}")
        if kind == "serving":
            for what, address in (("the library page", told["url"]), ("reveal.js, with no fetch", told["url"] + "vendor/reveal.js/dist/reveal.js"),
                                  ("KaTeX", told["url"] + "vendor/katex/dist/katex.min.js")):
                try:
                    with urllib.request.urlopen(address, timeout=15) as answer:
                        ok = answer.status == 200 and len(answer.read()) > 200
                except OSError as e:
                    ok = False
                    what += f" ({e})"
                expect(ok, f"{what} is served")
        server.stop()
        expect(server.process.poll() is not None, "stopped with the launcher")
        expect(files_of(top) == names, "nothing was written into the installed tool")
    finally:
        for folder, _dirs, _found in os.walk(top):
            os.chmod(folder, 0o755)


def ar_members(data):
    """An ar archive's members in order: [(name, bytes)]."""
    found, at = [], 8
    while at < len(data):
        head = data[at:at + 60]
        size = int(head[48:58])
        found.append((head[:16].decode().strip(), data[at + 60:at + 60 + size]))
        at += 60 + size + size % 2
    return found


def packages():
    out = os.path.join(scratch, "out")
    os.makedirs(out)
    path = package.deb(out)
    with open(path, "rb") as f:
        data = f.read()
    members = ar_members(data) if data.startswith(b"!<arch>\n") else []
    expect(os.path.basename(path) == f"slide-deck_{package.version()}_all.deb" and [n for n, _ in members] == ["debian-binary", "control.tar.gz", "data.tar.gz"],
           f"the .deb is an ar archive of its three parts in order: {[n for n, _ in members]}")
    if len(members) != 3:
        return
    expect(members[0][1] == b"2.0\n", "debian-binary says 2.0")
    with tarfile.open(fileobj=io.BytesIO(members[1][1])) as tar:
        control = tar.extractfile("./control").read().decode()
        sums = tar.extractfile("./md5sums").read().decode().splitlines()
    for line in ("Package: slide-deck", f"Version: {package.version()}", "Architecture: all", "Depends: python3 (>= 3.10), python3-tk", "Recommends: git"):
        expect(line + "\n" in control, f"control has {line!r}")
    expect("Maintainer: " in control and "\nDescription: " in control and control.endswith("\n"), "and a maintainer and a description")
    with tarfile.open(fileobj=io.BytesIO(members[2][1])) as tar:
        inside = tar.getmembers()
    by = {m.name: m for m in inside}
    files = [m for m in inside if m.isfile()]
    expect(all(m.uid == 0 and m.gid == 0 and m.uname == "root" for m in inside), "every file is root's")
    expect(by.get("./usr/bin/slide-deck") is not None and by["./usr/bin/slide-deck"].mode == 0o755, "the command is runnable")
    expect(all(m.mode == 0o644 for m in files if m.name != "./usr/bin/slide-deck") and all(m.mode == 0o755 for m in inside if m.isdir()), "files 644, folders 755")
    expect("./usr/share/slide-deck/vendor/reveal.js/dist/reveal.js" in by and "./usr/share/applications/slide-deck.desktop" in by, "the tool, reveal.js and the menu entry are in it")
    expect(len(sums) == len(files) and all(len(line.split("  ", 1)[0]) == 32 for line in sums), f"a sum per file ({len(sums)} sums, {len(files)} files)")
    expect(not os.path.exists(os.path.join(out, "deb-tree")), "the working folder is gone")

    folder, made = package.arch(out, make=False)
    build = fixture.read(os.path.join(folder, "PKGBUILD"))
    source = os.path.join(folder, f"slide-deck-{package.version()}.tar.gz")
    expect(made is None and os.path.isfile(source), "Arch: the PKGBUILD's source is beside it")
    with open(source, "rb") as f:
        digest = hashlib.sha256(f.read()).hexdigest()
    expect(f"sha256sums=('{digest}')" in build and f"pkgver={package.version()}\n" in build and "depends=('python>=3.10' 'tk')" in build and "arch=('any')" in build,
           "the PKGBUILD names the version, python and tk, and its source's sum")
    with tarfile.open(source) as tar:
        expect("./usr/bin/slide-deck" in tar.getnames(), "the same files as the .deb's")


def main():
    try:
        launcher_alone(module(os.path.join(ROOT, "app", "cli", "launcher.py"), "launcher"))
        installed()
        packages()
        uploaded()
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
