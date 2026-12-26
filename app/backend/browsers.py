#!/usr/bin/env python3
"""Which browser draws the slides' pictures, an export's filmstrip, `./slide shot` and the PDF.

Benjamin (2026-12-02): no browser is bundled. In this order:
1. SLIDE_DECK_BROWSER, when set: the path of a Chrome-family browser, "playwright" for Playwright's
   own Chromium only, or "none" (no pictures; for checks and for anyone who wants none).
2. A Chrome, Chromium, Edge or Brave already installed (system()): the PATH, then the usual
   places on Linux, macOS and Windows. Playwright drives it headless (executable_path).
3. Playwright's own Chromium, when it was downloaded (`./install` offers it, about 150 MB, or
   `./install --chromium`).
A Firefox alone is not used: Playwright drives only its own patched Firefox, not the one
installed, so screenshots and the PDF would not work with it; firefox() finds it to say so.
Either way Playwright's Python package drives the browser, fetched by uv (about 40 MB, once).

Run as a script it is what ./install and `slide-deck install` call:
    browsers.py status                         what draws pictures here
    browsers.py install [--chromium|--no-chromium]
        Says which installed browser will draw the pictures and fetches the Playwright package to
        drive it; without one, asks once "Download a private browser for slide pictures (about
        150 MB)? [y/N]" and remembers the answer (config.json, "chromium"). --chromium downloads
        it in any case, --no-chromium never and asks nothing.
Standard library only: the scripts that draw (in uv's Python with Playwright) import it too.
"""
import json
import os
import shutil
import subprocess
import sys

NAMES = ("google-chrome", "google-chrome-stable", "chrome", "chromium", "chromium-browser", "microsoft-edge", "microsoft-edge-stable", "msedge", "brave", "brave-browser")
LABELS = (("edge", "Microsoft Edge"), ("msedge", "Microsoft Edge"), ("brave", "Brave"), ("chromium", "Chromium"), ("chrome", "Google Chrome"))
DOWNLOAD_MB = 150


def _places():
    """The usual install places of a Chrome-family browser on this platform, most wanted first."""
    if sys.platform == "darwin":
        apps = [("Google Chrome", "Google Chrome"), ("Chromium", "Chromium"), ("Microsoft Edge", "Microsoft Edge"), ("Brave Browser", "Brave Browser")]
        return [os.path.join(top, f"{app}.app", "Contents", "MacOS", exe) for top in ("/Applications", os.path.expanduser("~/Applications")) for app, exe in apps]
    if os.name == "nt":
        tops = [os.environ.get(k) for k in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA")]
        tails = [("Google", "Chrome", "Application", "chrome.exe"), ("Chromium", "Application", "chrome.exe"),
                 ("Microsoft", "Edge", "Application", "msedge.exe"), ("BraveSoftware", "Brave-Browser", "Application", "brave.exe")]
        return [os.path.join(top, *tail) for tail in tails for top in tops if top]
    return ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/snap/bin/chromium", "/usr/bin/microsoft-edge", "/opt/google/chrome/chrome"]


def _runnable(path):
    return bool(path) and os.path.isfile(path) and (os.name == "nt" or os.access(path, os.X_OK))


def label(path):
    """A browser's name for people: "Google Chrome", "Chromium", "Microsoft Edge"…"""
    if not path:
        return "Playwright's Chromium"
    low = os.path.basename(path).lower() + " " + path.lower()
    return next((name for key, name in LABELS if key in low), os.path.basename(path))


def system():
    """The path of a Chrome, Chromium, Edge or Brave installed here, or None."""
    wanted = os.environ.get("SLIDE_DECK_BROWSER", "").strip()
    if wanted in ("none", "playwright"):
        return None
    if wanted:
        return wanted if _runnable(wanted) else None
    for name in NAMES:
        found = shutil.which(name)
        if found:
            return found
    return next((p for p in _places() if _runnable(p)), None)


def firefox():
    """A Firefox installed here (which Playwright cannot drive), or None: only to say so."""
    found = shutil.which("firefox")
    if found:
        return found
    places = ["/Applications/Firefox.app/Contents/MacOS/firefox"] if sys.platform == "darwin" else (
        [os.path.join(os.environ.get(k) or "", "Mozilla Firefox", "firefox.exe") for k in ("PROGRAMFILES", "PROGRAMFILES(X86)")] if os.name == "nt" else [])
    return next((p for p in places if _runnable(p)), None)


def choices():
    """What to try, in order: an installed browser's path, then None (Playwright's own Chromium).
    Empty when SLIDE_DECK_BROWSER says none."""
    if os.environ.get("SLIDE_DECK_BROWSER", "").strip() == "none":
        return []
    found = system()
    return [found, None] if found else [None]


def launch(p, **options):
    """A started headless browser and what it is: (browser, label). Tries choices() in order;
    raises the last error when none starts (RuntimeError when there is nothing to try)."""
    error = RuntimeError("no browser (SLIDE_DECK_BROWSER is none)")
    for path in choices():
        try:
            return p.chromium.launch(**({"executable_path": path} if path else {}), **options), label(path)
        except Exception as e:  # noqa: BLE001 (any failure to start means: try the next)
            error = e
    raise error


def playwright_chromium(p):
    """Whether Playwright's own Chromium is downloaded (inside uv's Python with Playwright)."""
    try:
        return os.path.exists(p.chromium.executable_path)
    except Exception:  # noqa: BLE001
        return False


# ---------------------------------------------------------------- the probe (pictures.py) and install

PROBE = """import json, os, sys
sys.path.insert(0, sys.argv[1])
import browsers
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    for path in browsers.choices():
        if path or browsers.playwright_chromium(p):
            print(json.dumps({"browser": browsers.label(path), "path": path or p.chromium.executable_path}))
            sys.exit(0)
print(json.dumps({"browser": None}))
sys.exit(3)
"""


def probe(playwright, offline=True, timeout=120):
    """{"browser": "Google Chrome", "path": …} when pictures can be drawn here (uv with Playwright,
    offline, and a browser), else {"browser": None, "why": …}. playwright: the pinned package."""
    if os.environ.get("SLIDE_DECK_BROWSER", "").strip() == "none":
        return {"browser": None, "why": "SLIDE_DECK_BROWSER is none"}
    if not shutil.which("uv"):
        return {"browser": None, "why": "uv is not installed"}
    command = ["uv", "run", *(["--offline"] if offline else []), "--quiet", "--no-project", "--with", playwright,
               "python", "-c", PROBE, os.path.dirname(os.path.abspath(__file__))]
    try:
        done = subprocess.run(command, capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired) as e:
        return {"browser": None, "why": str(e)}
    try:
        answer = json.loads(done.stdout.strip().splitlines()[-1])
    except (ValueError, IndexError):
        answer = {"browser": None}
    if not answer.get("browser"):
        answer["why"] = ("no Chrome, Chromium or Edge is installed and Playwright's Chromium is not downloaded" if done.returncode == 3
                         else "Playwright is not fetched yet (uv works offline here)" if offline and done.returncode
                         else (done.stderr.strip().splitlines() or ["no answer"])[-1])
    return answer


def _shared():
    """app/backend/places.py (config.json, read and changed)."""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import places  # noqa: PLC0415
    return places


def remembered():
    """The answer to the download question: True, False, or None (never asked)."""
    found = _shared().config().get("chromium")
    return found if isinstance(found, bool) else None


def remember(answer):
    _shared().set_config({"chromium": bool(answer)})


def download(playwright):
    """`playwright install chromium` through uv (Playwright's own Chromium, about 150 MB). True when it worked."""
    if not shutil.which("uv"):
        return False
    return subprocess.call(["uv", "run", "--quiet", "--no-project", "--with", playwright, "python", "-m", "playwright", "install", "chromium"]) == 0


def fetch_driver(playwright):
    """Playwright's Python package into uv's cache, to drive an installed browser (about 40 MB, once)."""
    if not shutil.which("uv"):
        return False
    return subprocess.call(["uv", "run", "--quiet", "--no-project", "--with", playwright, "python", "-c", "import playwright"]) == 0


def install(playwright, flag=None, ask=None):
    """./install's and `slide-deck install`'s step for slide pictures. flag: True (--chromium),
    False (--no-chromium) or None (ask once, in a terminal). Returns the lines it said."""
    say = lambda line: print("install: " + line, flush=True)  # noqa: E731
    if not shutil.which("uv"):
        say("slide pictures need uv (https://docs.astral.sh/uv/); without it the pages show slides live or by title")
        return 0
    if flag is False:
        remember(False)
    found = system()
    if found and flag is not True:
        say(f"slide pictures: drawn with {label(found)} ({found}); fetching Playwright to drive it (about 40 MB, once)")
        fetch_driver(playwright)
        return 0
    wanted = flag
    if wanted is None:
        wanted = remembered()
    if wanted is None:
        if ask is None and not sys.stdin.isatty():
            say("slide pictures: no Chrome, Chromium or Edge here; `./install --chromium` downloads a private browser for them (about 150 MB)")
            return 0
        fox = " (Firefox is installed, but Playwright cannot draw with it)" if firefox() else ""
        question = f"Download a private browser for slide pictures (about {DOWNLOAD_MB} MB)?{fox} [y/N] "
        reply = (ask or input)(question).strip().lower()
        wanted = reply in ("y", "yes")
        remember(wanted)
    if not wanted:
        say("slide pictures: none (the pages show slides live or by title); `./install --chromium` changes that")
        return 0
    say(f"downloading Playwright's Chromium for slide pictures (about {DOWNLOAD_MB} MB)")
    if flag is True:
        remember(True)
    if download(playwright):
        say("slide pictures: drawn with Playwright's Chromium")
        return 0
    say("the download did not work; slide pictures stay off until `./install --chromium` works")
    return 1


def main(argv):
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import deck  # noqa: PLC0415
    if argv[:1] == ["status"]:
        found = probe(deck.PLAYWRIGHT)
        print(f"slide pictures: drawn with {found['browser']} ({found['path']})" if found.get("browser") else f"slide pictures: none ({found.get('why')})")
        return 0 if found.get("browser") else 3
    if argv[:1] == ["install"]:
        flag = True if "--chromium" in argv else False if "--no-chromium" in argv else None
        return install(deck.PLAYWRIGHT, flag)
    print(__doc__.split("Run as a script")[1].strip(), file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
