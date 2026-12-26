"""The command `slide-deck`, the same tools as a clone's ./run, ./slide, ./install and ./uninstall,
on Linux, macOS and Windows:

    slide-deck [run] [<presentation>] [--port N] [--library PATH] …   serve the library and open it
    slide-deck launcher [<presentation>] [--port N] [--library PATH]  the same in a small window: closing it stops the server (a desktop's menu entry)
    slide-deck new <name> [--from <old> [--copy]]                     a new presentation (<topic>/<name>: a slide)
    slide-deck slide [<command> …]                                    the slides and presentations (./slide)
    slide-deck export <name> [--pdf|--pptx|--beamer] …                one file to share (./slide export)
    slide-deck import <file.pptx|file.tex> [--as <name>]              a PowerPoint (.pptx) or Beamer (.tex) file as a new presentation (./slide import)
    slide-deck validate [<library>]                                   check the files against the format
    slide-deck install [--chromium|--no-chromium]                     fetch reveal.js and KaTeX, offer a library, a browser for slide pictures
    slide-deck uninstall                                              what it made, and how to remove it
    slide-deck --version

Each runs the tool's script in a Python of its own, in UTF-8 mode (Windows' default encoding is not).
"""
import os
import subprocess
import sys

# The tool's folder is the one above app/: in a clone, the repository; in the wheel, slide_deck/.
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BACKEND = os.path.join(ROOT, "app", "backend")  # the tool's own Python

COMMANDS = {
    "run": ("serve.py", []),
    "new": ("deck.py", ["new"]),
    "export": ("deck.py", ["export"]),
    "import": ("deck.py", ["import"]),
    "validate": ("deck.py", ["validate"]),
}


def script(name, arguments):
    env = {**os.environ, "PYTHONUTF8": "1", "PYTHONDONTWRITEBYTECODE": "1"}
    return subprocess.call([sys.executable, "-B", os.path.join(BACKEND, name), *arguments], env=env)


def version():
    try:
        from importlib.metadata import version as found
        return found("slide-deck")
    except Exception:  # a clone that was never installed
        sys.path.insert(0, BACKEND)
        import deck
        return deck.tool_version()


def install(flags=()):
    sys.path.insert(0, BACKEND)
    import deck
    import places
    clone = os.path.isdir(os.path.join(ROOT, ".git")) and os.access(ROOT, os.W_OK)
    target = ROOT if clone else places.data_dir()
    os.makedirs(target, exist_ok=True)
    code = script("fetch-vendor.py", [target])
    if code:
        return code
    if deck.configured().get("library"):
        print(f"install: the library is {deck.configured()['library']} (set in {deck.CONFIG})")
    else:
        code = script("deck.py", ["library", "init", "--ask"])
        if code:
            return code
    # Pictures of slides: an installed Chrome, Chromium or Edge, else a private Chromium offered once
    # (--chromium downloads it, --no-chromium never asks): app/backend/browsers.py.
    return script("browsers.py", ["install", *[f for f in flags if f in ("--chromium", "--no-chromium")]])


def uninstall():
    sys.path.insert(0, BACKEND)
    import deck
    import places
    data = places.data_dir()
    print("slide-deck made these, outside the package:")
    print(f"  {places.config_dir()}   which library to open, your preferences and colour schemes")
    print(f"  {data}   reveal.js and KaTeX, fetched on first run (fetched again when needed)")
    library = deck.configured().get("library")
    if library:
        print(f"  {library}   YOUR LIBRARY: your slides and presentations, never removed by the tool")
    if os.path.isdir(data) and sys.stdin.isatty():
        if input(f"Remove {data} now? [y/N] ").strip().lower() in ("y", "yes"):
            import shutil
            shutil.rmtree(data, ignore_errors=True)
            print(f"removed {data}")
    print("The package itself: `uv tool uninstall slide-deck` or `pipx uninstall slide-deck`; installed from a .deb,")
    print("`sudo apt remove slide-deck`; on Arch, `sudo pacman -R slide-deck`.")
    print("The config folder and your library are yours to remove by hand if you want them gone.")
    return 0


def main(argv=None):
    args = list(sys.argv[1:] if argv is None else argv)
    if args and args[0] in ("-h", "--help", "help"):
        print(__doc__.strip())
        return 0
    if args and args[0] in ("-V", "--version"):
        print(f"slide-deck {version()}")
        return 0
    if args and args[0] == "install":
        return install(args[1:])
    if args and args[0] == "uninstall":
        return uninstall()
    if args and args[0] == "launcher":  # app/cli/launcher.py, a process of its own as the rest
        env = {**os.environ, "PYTHONUTF8": "1", "PYTHONDONTWRITEBYTECODE": "1"}
        command = [sys.executable, "-B", os.path.join(ROOT, "app", "cli", "launcher.py"), *args[1:]]
        if os.name == "posix":  # (the launcher is this process: a signal to the menu's command reaches its window, never an orphan)
            os.execve(sys.executable, command, env)
        return subprocess.call(command, env=env)
    if args and args[0] == "slide":  # as ./slide: bare is list
        return script("deck.py", args[1:] or ["list"])
    if args and args[0] in COMMANDS:
        name, prefix = COMMANDS[args[0]]
        return script(name, prefix + args[1:])
    return script("serve.py", args)  # slide-deck [<presentation>] [options]: run


if __name__ == "__main__":
    sys.exit(main())
