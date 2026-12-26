"""Where slide-deck keeps things on each platform, as pure functions (given a platform and an environment).

- config: which library to open and the preferences. Linux and other Unix, and macOS:
  $XDG_CONFIG_HOME/slide-deck or ~/.config/slide-deck (as before, so an existing setup is
  unaffected). Windows: %APPDATA%\\slide-deck.
- data: what the tool downloads for itself when it is not in its own folder (vendor/: reveal.js
  and KaTeX, when the tool runs as an installed package). $XDG_DATA_HOME/slide-deck or
  ~/.local/share/slide-deck; macOS ~/Library/Application Support/slide-deck; Windows
  %LOCALAPPDATA%\\slide-deck.
- library: the default library, ~/slides on every platform (a newcomer's); an existing setup
  names its own in the config file.

SLIDE_DECK_CONFIG_DIR and SLIDE_DECK_DATA_DIR override the first two everywhere.

Below them, the few file helpers every script shares: an atomic write, a forgiving JSON read, config.json.
"""
import json
import ntpath
import os
import posixpath
import sys


def _path(platform):
    return ntpath if platform.startswith("win") else posixpath


def _home(platform, env):
    if platform.startswith("win"):
        return env.get("USERPROFILE") or ntpath.join(env.get("HOMEDRIVE", "C:"), env.get("HOMEPATH", "\\"))
    return env.get("HOME") or os.path.expanduser("~")


def config_dir(platform=None, env=None):
    platform, env = platform or sys.platform, os.environ if env is None else env
    p = _path(platform)
    if env.get("SLIDE_DECK_CONFIG_DIR"):
        return env["SLIDE_DECK_CONFIG_DIR"]
    if platform.startswith("win"):
        return p.join(env.get("APPDATA") or p.join(_home(platform, env), "AppData", "Roaming"), "slide-deck")
    return p.join(env.get("XDG_CONFIG_HOME") or p.join(_home(platform, env), ".config"), "slide-deck")


def data_dir(platform=None, env=None):
    platform, env = platform or sys.platform, os.environ if env is None else env
    p = _path(platform)
    if env.get("SLIDE_DECK_DATA_DIR"):
        return env["SLIDE_DECK_DATA_DIR"]
    if platform.startswith("win"):
        return p.join(env.get("LOCALAPPDATA") or p.join(_home(platform, env), "AppData", "Local"), "slide-deck")
    if platform == "darwin":
        return p.join(_home(platform, env), "Library", "Application Support", "slide-deck")
    return p.join(env.get("XDG_DATA_HOME") or p.join(_home(platform, env), ".local", "share"), "slide-deck")


def default_library(platform=None, env=None):
    platform, env = platform or sys.platform, os.environ if env is None else env
    return _path(platform).join(_home(platform, env), "slides")


def write_atomic(path, data, suffix=".saving", sync=False, newline="\n"):
    """Writes text (UTF-8) or bytes to a temporary sibling, then gives it the file's name: a crash
    leaves the old file or the new, never half. sync: on disk (fsync) before the rename."""
    temporary = path + suffix
    with (open(temporary, "wb") if isinstance(data, bytes) else open(temporary, "w", encoding="utf-8", newline=newline)) as f:
        f.write(data)
        if sync:
            f.flush()
            os.fsync(f.fileno())
    os.replace(temporary, path)


def read_json(path, fallback=None, dict_only=False):
    """A JSON file's value; fallback when it is missing or not JSON (or, with dict_only, not an object)."""
    try:
        with open(path, encoding="utf-8") as f:
            found = json.load(f)
    except (OSError, ValueError):
        return fallback
    return found if isinstance(found, dict) or not dict_only else fallback


def config_file():
    return os.path.join(config_dir(), "config.json")


def config(path=None):
    """config.json ({"library", "libraries", "chromium"}); {} when there is none."""
    return read_json(path or config_file(), {}, dict_only=True)


def set_config(changes, path=None):
    """Sets keys of config.json; its other keys stay as they are."""
    path = os.path.realpath(path or config_file())  # (a config.json that is a link stays one)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    write_atomic(path, json.dumps({**config(path), **changes}, indent=2) + "\n")
