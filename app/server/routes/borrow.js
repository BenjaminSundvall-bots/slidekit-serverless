// Not carried over from Python (it has no such addresses): the borrowed slides of the open library
// (app/server/borrow.js; Shared Libraries, 2026-12-26): how each stands against its original, the comparison, and
// Update to the original, Keep mine, Stop following. Copying one in is /api/libraries/borrow (routes/library.js).
(function (root) {
  "use strict";
  const S = root.SlideServer;
  S.routes = S.routes || {};
  const routes = S.routes.borrow = S.routes.borrow || {};

  // GET /api/borrowed: every borrowed slide of the open library and how it stands; asking is also when the added
  // libraries take their turn to be fetched (borrow.kick), which the asker does not wait for.
  routes.get_borrowed = async (_a) => { S.borrow.kick(); return { ...(await S.borrow.states()), busy: !!S.borrow.STATE.thread }; };

  // GET /api/borrowed/compare?slide=: one borrowed slide against its original as it is now.
  routes.get_compare = async (a) => S.borrow.compare(a.slide || "");

  // POST /api/borrowed/update {slide, force}, /keep {slide}, /stop {slide}: one version each.
  routes.post_borrowed = async (h, { path, request, text }) => {
    const acts = { update: () => S.borrow.update(text("slide"), request.force === true), keep: () => S.borrow.keep(text("slide")), stop: () => S.borrow.stop(text("slide")) };
    const name = path.slice("/api/borrowed/".length);
    if (!Object.hasOwn(acts, name)) return h.send_json({ error: "no such action" }, 404);
    try { return h.send_json(await acts[name]()); }
    catch (e) { if (!(e instanceof S.borrow.Refused)) throw e; return h.send_json({ error: e.message, ...e.more }, e.more.mine_changed ? 409 : 400); }
  };
})(typeof self !== "undefined" ? self : globalThis);
