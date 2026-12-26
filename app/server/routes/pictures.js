// routes/pictures.py carried over: the pictures' addresses: whether pictures can be drawn here, a talk's pictures
// (/thumbnails/), a slide's own (/api/slide-thumb). A picture file that is there is served; a missing one is
// answered as Python did where none could be drawn (410), and the page that asked draws it and sends it here
// (/api/pictures/draw: get_draw, post_draw; app/server/pictures.js job and keep; app/core/slide-pictures.js).
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  S.routes = S.routes || {};
  const routes = S.routes.pictures = S.routes.pictures || {};

  routes.PICTURES = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".svg"];

  // Whether pictures of slides can be drawn here: true, false, or null while the server is finding out (probe);
  // and with which browser ("Google Chrome", "Playwright's Chromium"), or null.
  routes.get_pictures = async (_a) => {
    const RENDER = S.pictures.RENDER;
    // ("by": "page", not Python's: pictures are to be asked for, and the page draws the missing ones itself.)
    return { pictures: S.pictures.said(), browser: RENDER.possible ? RENDER.browser : null, ...(RENDER.possible === false && RENDER.page ? { by: "page" } : {}) };
  };

  // The picture files the library's slides have, newest first (the Background panel's From the library…): each one's
  // place under slides/ and its address. A slide's own picture (thumbnail.png) is not one.
  routes.library_pictures = async (_a) => {
    const out = [];
    for (const [key, folder] of await S.deck.slide_folders(S.deck.slides_dir())) {
      const topic = key.slice(0, Math.max(0, key.lastIndexOf("/")));
      for (const [where, , files] of await fs.walk(folder)) {
        for (const name of files) {
          if (routes.PICTURES.some((end) => name.toLowerCase().endsWith(end)) && name !== S.deck.THUMB_FILE && !name.startsWith(".")) {
            const full = py.path.join(where, name);
            out.push([await fs.getmtime(full), topic + "/" + py.path.relpath(full, folder)]);
          }
        }
      }
    }
    return { pictures: py.sorted(out, null, true).map(([, path]) => ({ path, url: "/slides/" + py.quote(path) })) };
  };

  // (Handler.send_picture in Python: a method of the server's handler; here a function given the handler)
  routes.send_picture = async (h, name, n, asked) => {
    const RENDER = S.pictures.RENDER;
    let key, body;
    try {
      let path, later;
      [key, path, later] = await S.pictures.picture(name, n, h.base);
      if (later) {
        // Being drawn: an empty answer, which the page takes as "ask again in a moment".
        return h.send_empty(202);
      }
      if (path === null) {
        // Said once per presentation, not per request; 410 where none can be drawn at all, so
        // a page asks no more (the pages ask /api/pictures, but a stray one is told for good).
        if (!RENDER.missed.has(name) && !RENDER.page) {  // (where the page draws them, a missing one is no news)
          RENDER.missed.add(name);
          if (root.console) console.warn(`serve: ${name}: some slides have no picture${RENDER.possible === false ? " (none can be drawn here)" : ""}; the pages show them live or by title`);
        }
        return h.send_error(RENDER.possible === false ? 410 : 404, "no picture; the page shows the slide live");
      }
      body = await fs.read(path);
    } catch (e) {
      if (!S.is_error(e, [S.DeckError, S.OSError, S.UnicodeError])) throw e;
      return h.send_error(404, e.message);
    }
    // Asked for by its hash: the browser may keep it for good and never ask again.
    return h.send_bytes(body, "image/png", 200, asked === key);
  };

  routes.get_thumbnail = async (h, { query, m }) => {
    const asked = /(?:^|&)k=([0-9a-f]+)/.exec(query);
    return routes.send_picture(h, m[1], parseInt(m[2], 10), asked ? asked[1] : null);
  };

  routes.get_slide_thumb = async (h, { asked, query }) => {
    // A slide's own picture from its folder; a missing one is drawn now (202: ask again in a moment).
    // (Here none is drawn: a missing one is 410, as where pictures could not be drawn.)
    try {
      const RENDER = S.pictures.RENDER;
      const slide = await S.deck.key_of(asked.slide || "");
      const file = await S.deck.thumbnail_path(slide);
      await S.deck.slide_path(slide);
      if (!(await fs.isfile(file)) && RENDER.possible !== false) await S.pictures.own_job(slide, null, h.base).wait(0.03);
      // (A picture older than its slide is none here: no drawer makes it again in the background, the page does.)
      if (await fs.isfile(file) && (!RENDER.page || await S.deck.own_picture(slide, true) !== null)) {
        // With ?v= (the picture's version, deck.own_picture) the address changes when the
        // picture does: the browser keeps it and a search shows it from memory.
        return h.send_bytes(await fs.read(file), "image/png", 200, /(?:^|&)v=\d+/.test(query));
      }
      if (RENDER.possible !== false) return h.send_empty(202);
      return h.send_error(410, "no picture; it cannot be drawn here");
    } catch (e) {
      if (!S.is_error(e, [S.DeckError, S.OSError])) throw e;
      return h.send_error(404, e.message);
    }
  };

  // Not Python's: what the page that asked for a missing picture is to draw (pictures.job): ?talk=&n= or ?slide=.
  routes.get_draw = async (asked) => {
    const { path, mark, ...job } = await S.pictures.job(asked);  // eslint-disable-line no-unused-vars
    return job;
  };

  // Not Python's: the picture a page drew, as the body (a PNG), with the job's ?talk=&n= or ?slide=, and &key=;
  // &failed=1 and no body when it could not draw it. Answered before the gates of a write: a picture is no part of
  // a library's history, and the tool's own examples keep theirs in the data folder (deck.thumbnails_dir).
  routes.post_draw = async (h, { query }) => {
    const asked = Object.fromEntries(Object.entries(py.parse_qs(query)).map(([key, values]) => [key, values[0]]));
    try {
      if (asked.talk) asked.talk = await S.deck.name_of(asked.talk);
      const MAX = S.pictures.MAX_PICTURE, body = asked.failed ? null : await h.read_body(MAX);
      if (body && body.length > MAX) return h.send_json({ error: "the picture is too large" }, 413);
      const [status, answer] = await S.pictures.keep(asked, asked.key || "", body);
      return h.send_json(answer, status);
    } catch (e) {
      if (!S.is_error(e, [S.DeckError, S.OSError, S.UnicodeError])) throw e;
      return h.send_json({ error: e.message }, 404);
    }
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: nothing. Added here: get_draw, post_draw (the page draws the pictures). (What Python wrote on the server's terminal is said on the console.)
