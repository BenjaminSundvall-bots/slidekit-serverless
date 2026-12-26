"""How slide-deck's windows are named to a Linux desktop, so that the dock shows its icon and name for the
launcher and for the page opened in its own window, under one entry where the desktop allows.

A desktop (GNOME, and most others) finds a window's menu entry by its class: an X11 window's WM_CLASS
(instance, then class), a Wayland window's app_id, compared with each entry's StartupWMClass and then with
the entry files' names. The page's own window is a Chrome-family browser's app mode (--app=URL), whose class
the browser makes (measured, Chromium 14x, 2026-12-21):
  - on Wayland its app_id is `<browser>-<host>_<path>-<profile>`, illegal characters as `_`: for the library
    page `chrome-127.0.0.1__-Default` (Chrome and Chromium alike; Brave's `brave-…`, Edge's `msedge-…`). The
    port is not in it, so it is the same on every run; --class does not change it;
  - on X11 (and XWayland) its WM_CLASS is (`127.0.0.1`, the browser's own class) unless --class names one.
So every window is given that one class, WINDOW_CLASS: the browser by --class (X11) and --profile-directory
(the profile part on Wayland), the launcher's Tk window as its X11 class, and slide-deck.desktop says it as
its StartupWMClass. On Wayland a Brave or Edge window has its own app_id: a hidden entry of that name carries
the icon and the name (its own dock entry, not the launcher's). A page opened at another path than the
library page's (`slide-deck launcher <presentation>`) has another app_id on Wayland and keeps the browser's.

entries(command) are the menu entry and the hidden ones as {file name: text}: scripts/package.py writes them
under /usr/share/applications, and ./install under ~/.local/share/applications with the clone's command
(`desktop.py install`, listed in .project.toml so ./uninstall removes them). Standard library only.

    desktop.py install       the clone's menu entries and icon in the user's folders (Linux; elsewhere nothing)
"""
import os
import shutil
import sys

NAME = "slide-deck"
PROFILE = "Default"
WINDOW_CLASS = f"chrome-127.0.0.1__-{PROFILE}"  # Chrome's and Chromium's app_id for the library page's own window
OTHER_CLASSES = (f"brave-127.0.0.1__-{PROFILE}", f"msedge-127.0.0.1__-{PROFILE}")  # Brave's and Edge's, on Wayland
SUMMARY = "Slides as plain files: a library of slides, presentations that reuse them, fully offline"
CLI = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(CLI))
ICONS = os.path.join(ROOT, "app", "core", "icons")


def browser_flags(url):
    """The browser's arguments for the page in a window of its own, named as the launcher is."""
    return [f"--app={url}", f"--class={WINDOW_CLASS}", f"--profile-directory={PROFILE}"]


def exec_line(command):
    """A desktop entry's Exec value for a command given as a list (quoted as the specification asks)."""
    def quoted(word):
        if word and all(c.isalnum() or c in "/-_.+:=@" for c in word):
            return word
        return '"' + "".join("\\" + c if c in '"`$\\' else c for c in word) + '"'
    return " ".join(quoted(word) for word in command)


def entries(command):
    """{file name: text} of the menu entry and the hidden ones, each starting `command` (a list)."""
    run = exec_line(command)
    found = {f"{NAME}.desktop": "\n".join((
        "[Desktop Entry]", "Type=Application", "Name=slide-deck", "GenericName=Presentations", f"Comment={SUMMARY}",
        f"Exec={run}", f"Icon={NAME}", "Terminal=false", "Categories=Office;Presentation;",
        "Keywords=slides;presentation;talk;lecture;reveal;", f"StartupWMClass={WINDOW_CLASS}", ""))}
    for other in OTHER_CLASSES:  # (named as the app_id: found by name, and by StartupWMClass)
        found[f"{other}.desktop"] = "\n".join((
            "[Desktop Entry]", "Type=Application", "Name=slide-deck", f"Comment={SUMMARY}", f"Exec={run}",
            f"Icon={NAME}", "Terminal=false", "NoDisplay=true", f"StartupWMClass={other}", ""))
    return found


def icons():
    """(source, path under an icons folder's hicolor/) of the icon in its sizes: the mark (scripts/icons.py)."""
    return ((os.path.join(ICONS, "mark-plain.svg"), f"scalable/apps/{NAME}.svg"),
            *((os.path.join(ICONS, f"mark-{n}.png"), f"{n}x{n}/apps/{NAME}.png") for n in (16, 32, 48, 64, 128, 256, 512)))


def user_folders(env=None):
    """Where a user's menu entries and icons go: ($XDG_DATA_HOME or ~/.local/share)/applications and /icons/hicolor."""
    env = os.environ if env is None else env
    share = env.get("XDG_DATA_HOME") or os.path.join(os.path.expanduser("~"), ".local", "share")
    return os.path.join(share, "applications"), os.path.join(share, "icons", "hicolor")


def install(command=None, env=None):
    """The clone's menu entries and icon in the user's folders; the files written. Nothing off Linux."""
    if not sys.platform.startswith("linux"):
        return []
    command = command or [shutil.which("python3") or "python3", "-B", os.path.join(CLI, "main.py"), "launcher"]
    applications, hicolor = user_folders(env)
    written = []
    for name, text in entries(command).items():
        os.makedirs(applications, exist_ok=True)
        path = os.path.join(applications, name)
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        written.append(path)
    for source, inner in icons():
        path = os.path.join(hicolor, inner)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        shutil.copyfile(source, path)
        written.append(path)
    return written


def main(argv):
    if argv[:1] != ["install"]:
        print(__doc__.strip())
        return 0 if argv[:1] in ([], ["-h"], ["--help"]) else 2
    written = install()
    if written:
        print(f"install: slide-deck is in the desktop's menu (it starts the launcher): {written[0]}; ./uninstall removes it")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
