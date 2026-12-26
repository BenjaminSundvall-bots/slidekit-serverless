// routes/live.py carried over: the live slide and the server itself: which slide each presenter view shows now
// (Study's "Follow the lecture"), and whether this server runs the code on disk (/api/server).
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py;
  S.routes = S.routes || {};
  const routes = S.routes.live = S.routes.live || {};

  // which slide each presentation's presenter view shows now (Study's "Follow the lecture"), by the presentation's
  // id. (In memory only: a worker that is stopped forgets it, and the presenter view says it again at its next
  // slide or its next "still here"; until then Study follows nothing, as after 30 s of silence.)
  routes.LIVE = { talks: new Map() };

  /** int(x or 0): a whole number from a number or from digits; ValueError otherwise (Python's). */
  const int = (x) => {
    if (!x) return 0;
    if (x === true) return 1;
    if (typeof x === "number") return Math.trunc(x);
    if (typeof x === "string" && /^\s*[+-]?\d+\s*$/.test(x)) return parseInt(x, 10);
    throw new S.ValueError(`invalid literal for int() with base 10: '${typeof x === "string" ? x : py.json_dumps(x)}'`);
  };
  /** a != b for what JSON holds here (a word, a number, nothing). */
  const differs = (a, b) => (a === undefined ? null : a) !== (b === undefined ? null : b);

  /** Whether a file of the server's code is no longer as it was when the server loaded it (a pull, an edit).
   *  (Never here: the worker's code is the files the browser fetched with it, and a new version of the tool is a
   *  new worker.) */
  routes.code_changed = () => false;

  /** Study mode's "Follow the lecture": the slide the presenter view shows now, if one has spoken in the last 30 s. */
  routes.live = async (asked) => {
    const now = routes.LIVE.talks.get(await S.deck.presentation_id(asked.talk || ""));
    const fresh = now && py.time() - now.at < 30 ? { ...now } : null;
    return { live: fresh };
  };

  // Whether this server runs the code on disk (core/core.js asks on the library page and the editor: a server
  // started before a pull answers stale, an older one without this address 404; both say "restart it").
  routes.get_server = async (_a) => ({ stale: routes.code_changed() });

  routes.post_live = async (h) => {
    // The presenter view says which slide is on show (viewer/present.js); Study mode follows it
    // (GET /api/live). Nothing is written: the caches stay.
    let told, talk;
    try {
      const body = await h.read_body(4096);
      told = py.json_loads(body.length ? body : "{}");
      if (!py.is_dict(told)) throw new S.ValueError("expected an object");  // (Python: AttributeError, caught too)
      talk = await S.deck.presentation_id(told.talk ? String(told.talk) : "");  // (kept by the presentation's id)
    } catch (e) {
      if (!(e instanceof S.ValueError)) throw e;
      return h.send_json({ error: "bad request" }, 400);
    }
    const talks = routes.LIVE.talks;
    const truthy = (v) => Array.isArray(v) ? v.length > 0 : py.is_dict(v) ? Object.keys(v).length > 0 : !!v;
    if (truthy(told.gone)) {
      talks.delete(talk);
    } else {
      const was = talks.get(talk) || {};
      const moved = differs(was.file, told.file) || differs(was.n, told.n);
      talks.set(talk, { file: told.file ? String(told.file) : "", n: int(told.n), total: int(told.total),
        at: py.time(), seq: ("seq" in was ? was.seq : 0) + (moved ? 1 : 0) });
    }
    return h.send_json({ ok: true });
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: CODE_DIRS, LOADED and what code_changed() looked at (the Python files this server loaded);
// LIVE's lock.
