// opened.py carried over: when each presentation was last opened, for the library page's "Last opened"
// (library audit item 6).
//
// An opening is the editor's page or the Presenter view or Read loaded for a presentation (serve.js
// calls record()); pictures, the audience's window and previews are not openings. The times are kept
// in the open library's cache (deck.cache_dir()/opened.json: {"<name>": seconds since 1970}), never in
// git: they belong to this computer (here: this browser), as a recent-files list does, and a lost file only
// means the list falls back to "Last changed" until things are opened again.
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const opened = S.opened = S.opened || {};

  const _FILE = "opened.json";
  // (_LOCK: locks go away. Two openings at the same moment may each read the file before the other wrote it;
  // the later write stands, and the one lost is a convenience.)

  const _path = () => py.path.join(S.deck.cache_dir(), _FILE);

  /** {name: seconds} for every presentation opened here; {} when none was or the file is unreadable. */
  opened.all_times = async () => {
    const times = await S.places.read_json(_path(), {}, true);
    return Object.fromEntries(Object.entries(times).filter(([, v]) => typeof v === "number"));
  };

  /** Note that `name` was opened now. A reload within a minute writes nothing; a failed write is
   *  let go (the list is a convenience, never worth an error on the page being opened). */
  opened.record = async (name, now = null) => {
    if (!name) return;
    now = Math.trunc(now !== null && now !== undefined ? now : py.time());
    const times = await opened.all_times();
    if (now - (Object.hasOwn(times, name) ? times[name] : 0) < 60) return;
    times[name] = now;
    try {
      if (!(await fs.exists(S.deck.cache_dir()))) await fs.makedirs(S.deck.cache_dir());
      // Never in git, also in a library whose .gitignore does not name .cache/ (an older one, a check's).
      const keep_out = py.path.join(S.deck.cache_dir(), ".gitignore");
      if (!(await fs.exists(keep_out))) {
        await fs.write(keep_out, "# This computer's own: when presentations were opened, pictures drawn again when missing.\n*\n");
      }
      // (Quiet: nothing kept in memory is made from this file (all_times reads it each time), so an opening does not
      // make the next answers, the presentation the editor is about to ask for among them, be worked out afresh.)
      await fs.write(_path(), py.json_dumps(times, { indent: 0, sort_keys: true }), true);
    } catch (e) {
      if (!(e instanceof S.OSError)) throw e;
    }
  };

  /** A presentation given another name keeps its time. */
  opened.renamed = async (old, new_) => {
    const times = await opened.all_times();
    if (!Object.hasOwn(times, old)) return;
    const when = times[old];
    delete times[old];
    if (new_) times[new_] = Math.max(when, Object.hasOwn(times, new_) ? times[new_] : 0);
    try {
      await fs.write(_path(), py.json_dumps(times, { indent: 0, sort_keys: true }));
    } catch (e) {
      if (!(e instanceof S.OSError)) throw e;
    }
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: _LOCK (no threads). A name that looks like a number ("2024") is kept in the file as any
// other; the file's keys are sorted, so the order an object gives such names changes nothing.
