// places.py carried over: where slide-deck keeps things, and the few file helpers every file shares.
//
// On a computer these were folders of the platform (~/.config/slide-deck, ~/.local/share/slide-deck, ~/slides).
// In the browser they are top folders of the one tree fs.js keeps:
// - config: which library to open and the preferences: /config
// - data: what the tool keeps for itself (pictures, exports and recent steps of the read-only examples): /data
// - library: the default library, a newcomer's: /lib/slides
//
// Below them, the helpers: a write (atomic in Python; fs.write here), a forgiving JSON read, config.json.
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const places = S.places = S.places || {};

  places.config_dir = () => "/config";

  places.data_dir = () => "/data";

  places.default_library = () => "/lib/slides";

  /** Writes text (UTF-8) or bytes. Python wrote a temporary sibling and gave it the file's name, so that a crash
   *  left the old file or the new, never half; here the store's own write is the one step there is (fs.write, which
   *  makes the folders too). `suffix`, `sync` and `newline` meant something on a disk only and are not taken. */
  places.write_atomic = async (path, data) => {
    await fs.write(path, data);
  };

  /** A JSON file's value; fallback when it is missing or not JSON (or, with dict_only, not an object). */
  places.read_json = async (path, fallback = null, dict_only = false) => {
    let found;
    try {
      found = py.json_loads(await fs.read_text(path));
    } catch (e) {
      if (!S.is_error(e, [S.OSError, S.ValueError])) throw e;  // (UnicodeError is a ValueError, as in Python)
      return fallback;
    }
    return py.is_dict(found) || !dict_only ? found : fallback;
  };

  places.config_file = () => py.path.join(places.config_dir(), "config.json");

  /** config.json ({"library", "libraries", "chromium"}); {} when there is none. */
  places.config = async (path = null) => places.read_json(path || places.config_file(), {}, true);

  /** Sets keys of config.json; its other keys stay as they are. */
  places.set_config = async (changes, path = null) => {
    path = py.path.normpath(path || places.config_file());
    await fs.makedirs(py.path.dirname(path));
    await places.write_atomic(path, py.json_dumps({ ...(await places.config(path)), ...changes }, { indent: 2 }) + "\n");
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: _path, _home (they chose between Windows', macOS's and Linux's folders: there is one tree
// here), the `platform` and `env` arguments of config_dir, data_dir and default_library and the environment
// variables SLIDE_DECK_CONFIG_DIR and SLIDE_DECK_DATA_DIR (the host mounts /config and /data where it wants them).
