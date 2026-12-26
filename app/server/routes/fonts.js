// routes/fonts.py carried over. Fonts: the families a theme may name, the Fonts window, and Get a font…
// (app/server/fonts.js; fetched from Google Fonts only when asked).
(function (root) {
  "use strict";
  const S = root.SlideServer;
  S.routes = S.routes || {};
  const routes = S.routes.fonts = S.routes.fonts || {};

  const FETCHED = routes.FETCHED = new Map();  // Get a font…: what Google Fonts sent, by a token, until Keep it (kept) or Cancel (never asked for again; the newest few only)

  // history.commit_now (Python's `versions`): "" or why nothing was recorded. (history is not carried over yet: "" until it is.)
  const commit_now = async (...given) => S.history && S.history.commit_now ? await S.history.commit_now(...given) : "";

  /** The font families a theme may name: the library's own (its fonts/ folder), then your folder's and the tool's. */
  routes.fonts = async () => S.fonts.choices();

  // The Fonts window (core/fonts.js): the library's, your fonts folder's, the tool's and the installed fonts (none
  // here); whether the open library is one fonts may be kept in.
  routes.get_fonts = async (_a) => ({ ...(await S.fonts.listing()), own: !(await S.deck.is_examples()) });

  routes.post_fonts_look = async (h, { text }) => {
    // The theme editor's Get a font… (app/server/fonts.js): fetched only now, asked for by name; nothing is kept until /api/fonts/keep.
    let found;
    try {
      found = await S.fonts.look(text("name"));
    } catch (e) {
      if (!(e instanceof S.fonts.FontError)) throw e;
      return h.send_json({ error: e.message }, 400);
    }
    const token = crypto.randomUUID().replace(/-/g, "");
    while (FETCHED.size >= 4) FETCHED.delete(FETCHED.keys().next().value);
    FETCHED.set(token, found);
    return h.send_json({ token, family: found.family, styles: found.styles, size: found.size, bytes: found.bytes, licence: found.licence, link: found.link, from: found.from });
  };

  routes.post_fonts_keep = async (h, { text }) => {
    const found = FETCHED.get(text("token"));
    FETCHED.delete(text("token"));
    if (found === undefined) return h.send_json({ error: "that font is no longer waiting to be kept: get it again" }, 400);
    if (await S.deck.is_examples()) return h.send_json({ error: "there is no library of your own open to keep it in (./slide library init)" }, 400);
    const written = await S.fonts.keep(found);
    return h.send_json({ family: found.family, fonts: await routes.fonts(),
      history: await commit_now(written, [["lib", "fonts", found.family]], "new", "font from Google Fonts") });
  };

  routes.post_fonts_bring = async (h, { text }) => {
    // The editor's font list: a font picked from your fonts folder, copied into the library's fonts/
    // (app/server/fonts.js bring) in one version; nothing fetched. "said": why one stays here only.
    if (await S.deck.is_examples()) return h.send_json({ written: 0, said: "", history: "" });
    const [written, said] = await S.fonts.bring(text("family"));
    return h.send_json({ written: written.length, said,
      history: written.length ? await commit_now(written, [["lib", "fonts", text("family")]], "new", "font for a slide's text") : "" });
  };

  routes.post_fonts_remove = async (h, { request, text }) => {
    // The Fonts window's Remove: first (no "really") who still uses it, then the files gone; the library's in one version.
    const family = text("family"), place = text("where");
    if (request.really !== true) return h.send_json({ users: await S.looks.font_users(family) });
    let gone;
    try {
      gone = await S.fonts.remove(family, place);
    } catch (e) {
      if (!(e instanceof S.fonts.FontError)) throw e;
      return h.send_json({ error: e.message }, 400);
    }
    const history = place === "library" ? await commit_now(gone, [["lib", "fonts", family]], "delete") : "";
    return h.send_json({ removed: gone.length, history });
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: nothing.
