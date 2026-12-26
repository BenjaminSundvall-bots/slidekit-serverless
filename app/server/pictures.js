// pictures.py carried over, reduced: the slides' pictures. In Python they were drawn in the background by a
// headless browser (thumbnails.py through uv and Playwright). No program can be run here, so what is carried over
// does what Python did on a computer where pictures could not be drawn (RENDER["possible"] False), and the page
// that asks for a missing picture draws it itself (RENDER.page; app/core/slide-pictures.js): it asks what to draw
// (job), shows that slide as the drawer did, makes the PNG and sends it to be kept (keep) where Python kept it,
// under the same names, so the addresses that hand the pictures out (routes/pictures.js), the keys and the
// export's filmstrip find them as they found Python's.
//
// The library page's pictures of slides live in thumbnails/, one PNG per slide, named by a hash of
// what the slide shows (deck.thumb_key). A slide's own picture is thumbnail.png in its folder (deck.THUMB_FILE),
// shown wherever a slide is shown apart from a talk (Reuse slides, the library's Slides tab).
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const pictures = S.pictures = S.pictures || {};

  // "possible": whether pictures can be drawn here (Python: None until probe() had found out, then True or False).
  // False from the start here, as where uv was not installed. "keys": each talk's picture keys, kept until a file
  // changes (fs.generation; Python: for two seconds). "failed", "missed": as Python kept them. All in memory only.
  // "page" (not Python's): the page that asks for a missing picture draws it; the pages are told pictures are
  // there to ask for (said), and by whom. "tidied": when tidy() last ran (seconds).
  pictures.RENDER = { possible: false, page: true, failed: new Set(), keys: new Map(), missed: new Set(), browser: null, tidied: 0.0 };
  /** What the pages are told (/api/pictures, /api/presentations): whether pictures of slides are to be asked for. */
  pictures.said = () => pictures.RENDER.possible === false && pictures.RENDER.page ? true : pictures.RENDER.possible;
  pictures.CANNOT_DRAW = "serve: slide pictures cannot be drawn here (uv, Playwright or its Chromium is missing); the pages show the slides live or by title\n";

  /** Whether pictures can be drawn here. (Python looked for uv, Playwright and a browser; here: no.) */
  pictures.probe = () => false;

  /** The welcome's "Download a private browser for slide pictures": Playwright's Chromium, fetched in the
   *  background, then the probe again and the pictures drawn. (No program is run here: nothing is downloaded, as
   *  where uv was missing the download failed. The answer to the question is still kept in the config file,
   *  "chromium": true, as browsers.remember kept it before the download was tried.) */
  pictures.download_browser = async (base) => {  // eslint-disable-line no-unused-vars
    await S.places.set_config({ chromium: true });
  };

  pictures.PICTURE = /^[0-9a-f]{20}\.png$/;

  /** What the library page needs to welcome a newcomer: {"first": true, …} when no library of
   *  one's own is set (neither SLIDE_DECK_HOME nor the config file names one), with the
   *  folder to offer, whether git is there, and whether the tool's own folder may serve as the demo
   *  for now (a clone may; an installed package's folder must not be written to). {} otherwise.
   *  (Here: git is git.js, the tool's folder is never a demo to write to, and no browser is offered.) */
  pictures.first_run = async () => {
    if (await S.deck.is_library() || (S.env || {}).SLIDE_DECK_HOME || (await S.deck.configured()).library || !S.deck.is_examples()) return {};
    return { first: true, offer: S.deck.DEFAULT_LIBRARY, git: !!S.git, demo: false, chromium: null, browser: true };
  };

  /** The drawer's job for picture n of a talk. (No drawer: nothing is put in line; what is given back can be
   *  waited for as Python's event was, and never comes.) */
  const never = { wait: async (seconds) => false };  // eslint-disable-line no-unused-vars
  pictures.talk_job = (name, n, key, base) => never;  // eslint-disable-line no-unused-vars

  /** [key, path, later] for the picture of slide n. path is null with later false when there is no picture file:
   *  it cannot be drawn at all here (Python then put it in line to be drawn and said "not yet, ask again"). */
  pictures.picture = async (name, n, base) => {  // eslint-disable-line no-unused-vars
    const RENDER = pictures.RENDER;
    let kept = RENDER.keys.get(name);
    if (!kept || kept[0] !== fs.generation) {  // a talk's pictures are asked for in a burst: work its keys out once
      kept = [fs.generation, (await S.deck.describe(name)).slides.map((s) => s.thumb)];
      RENDER.keys.set(name, kept);
    }
    if (!(n >= 1 && n <= kept[1].length)) throw new S.DeckError(`${name} has no slide ${n}`);
    const key = kept[1][n - 1];
    const path = py.path.join(S.deck.thumbnails_dir(), key + ".png");
    if (await fs.isfile(path)) return [key, path, false];
    return [key, null, false];  // (RENDER["possible"] is False)
  };

  // A slide's own picture, thumbnail.png in its folder. SLIDE_DECK_SLIDE_THUMBS=0 turned drawing them off.
  pictures.OWN = { due: new Map(), again: false, refresh: null };
  pictures.OWN_DELAY = 3.0;  // seconds after a slide's last save before its picture is drawn

  pictures.own_on = () => ((S.env || {}).SLIDE_DECK_SLIDE_THUMBS || "1") !== "0";

  /** Remove pictures no slide uses any more. Now and then, and never one just drawn.
   *  (Python ran it when nothing had been asked for a minute; here it is run after a picture is kept.) */
  pictures.tidy = async () => {
    const RENDER = pictures.RENDER, folder = S.deck.thumbnails_dir(), now = Date.now() / 1000;
    if (now - RENDER.tidied < 600 || !(await fs.isdir(folder))) return;
    RENDER.tidied = now;
    const wanted = new Set();
    for (const d of await S.deck.describe_all()) for (const s of d.slides) wanted.add(s.thumb);
    for (const file of await fs.listdir(folder)) {
      const path = py.path.join(folder, file);
      if (pictures.PICTURE.test(file) && !wanted.has(file.slice(0, -4)) && now - await fs.getmtime(path) > 300) await fs.remove(path);
    }
  };

  /** The drawer's job for a slide's own picture. (No drawer: see talk_job.) */
  pictures.own_job = (slide, talk, base) => never;  // eslint-disable-line no-unused-vars

  /** Every slide's missing picture, drawn in the background. (Python returned at once where pictures could not
   *  be drawn: so here.) */
  pictures.backfill = (base) => {};  // eslint-disable-line no-unused-vars

  /** After a save: the slide's picture is drawn again a moment later. (Nothing is drawn here: the picture is older
   *  than its slide now, which counts as none (deck.own_picture), and the page that next asks for it draws it, in
   *  the theme of the talk it was saved in, which is all that is kept, in "due".) */
  pictures.own_later = (slide, talk, base) => {  // eslint-disable-line no-unused-vars
    if (pictures.own_on() && pictures.RENDER.page && talk) pictures.OWN.due.set(slide, talk);
  };

  /** After a change: the backfill goes over the library again. (Nothing, where none can be drawn.) */
  pictures.refresh_later = (base) => {};  // eslint-disable-line no-unused-vars

  // ---- Not Python's: the page draws (RENDER.page). What Python's drawing thread did between a picture being asked
  // for and its file being there is done by the page that asked, in two steps: job (what to draw), keep (the PNG).
  pictures.MAX_PICTURE = 2 * 1024 * 1024;  // bytes: a picture of 480 × 270 is 10 to 300 kB

  /** What to draw for a picture a page asked for and did not get: {"talk", "n"} (a talk's picture of slide n,
   *  /thumbnails/) or {"slide"} (a slide's own, /api/slide-thumb). {"show": the address that shows the slide alone
   *  (what thumbnails.py opened), "key": what the picture is of (the talk's picture's name; for a slide's own, its
   *  file's time), "width", "height"}; {"drawn": true} when the picture is there by now; {"failed": true} when
   *  drawing it failed before (not tried again, as RENDER["failed"] in Python). DeckError: no such slide. */
  pictures.job = async (asked) => {
    const RENDER = pictures.RENDER, [width, height] = S.deck.THUMB_SIZE;
    let found;
    if (asked.slide) {
      const slide = await S.deck.key_of(asked.slide);
      const key = String(Math.trunc(await fs.getmtime(await S.deck.slide_path(slide)) * 1000));
      const path = await S.deck.thumbnail_path(slide);
      if (await S.deck.own_picture(slide, true) !== null) return { drawn: true };
      const theme = await S.deck.thumbnail_theme(slide, pictures.OWN.due.get(slide) || null);
      found = { show: `/presentations/_slide/?thumb=1&slide=${py.quote(slide, "")}&theme=${py.quote(theme, "")}`, key, path, mark: "own:" + slide + ":" + key };
    } else {
      const name = String(asked.talk || ""), n = parseInt(asked.n, 10);
      await S.deck.presentation_path(name);
      const [key, there] = await pictures.picture(name, n, null);
      if (there !== null) return { drawn: true };
      found = { show: `/presentations/${py.quote(name, "")}/?thumb=${n}`, key, path: py.path.join(S.deck.thumbnails_dir(), key + ".png"), mark: key };
    }
    if (RENDER.failed.has(found.mark)) return { failed: true };
    return { ...found, width, height };
  };

  /** A PNG's [width, height], or null when the bytes are not a PNG. */
  pictures.png_size = (body) => {
    const SIGN = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52];
    if (body.length < 33 || SIGN.some((byte, i) => body[i] !== byte)) return null;
    const be = (at) => ((body[at] << 24) | (body[at + 1] << 16) | (body[at + 2] << 8) | body[at + 3]) >>> 0;
    return [be(16), be(20)];
  };

  /** Keep the picture a page drew for a job: [status, answer]. `key` is the job's: when the slide has changed
   *  since (its key is another now) the picture is of what is no longer there, and is refused (409), as a picture
   *  that is no PNG of the pictures' height (400). `body` null: the page could not draw it; that is remembered for
   *  the key (RENDER.failed), and it is not asked to again. Written without the files' generation moving
   *  (fs.write, quiet): nothing kept in memory is made from a picture, and a library is not read again for each. */
  pictures.keep = async (asked, key, body) => {
    const job = await pictures.job(asked);
    if (job.drawn || job.failed) return [200, { ok: true, kept: false }];
    if (job.key !== key) return [409, { error: "the slide has changed since this picture of it was drawn" }];
    if (body === null) { pictures.RENDER.failed.add(job.mark); return [200, { ok: true, kept: false }]; }
    const size = pictures.png_size(body), [width, height] = S.deck.THUMB_SIZE;
    if (!size || size[1] !== height || size[0] < 1 || size[0] > 4 * width) return [400, { error: `not a picture of a slide (a PNG ${height} pixels high)` }];
    // (a slide deleted since it was asked for: its folder is not put back with only the picture in it)
    if (asked.slide && !(await fs.isfile(await S.deck.slide_path(await S.deck.key_of(asked.slide))))) return [404, { error: "the slide is gone" }];
    await fs.write(job.path, body, true);
    if (asked.slide) pictures.OWN.due.delete(await S.deck.key_of(asked.slide));
    await pictures.tidy();
    return [200, { ok: true, kept: true }];
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over (the drawer and its threads: there is no headless browser to run): _probe, stop_drawer, drawer,
// draw_pictures, in_line, own_loop, IDLE, RENDER's locks, queues and events. Added here: RENDER.page, said, job,
// png_size, keep, MAX_PICTURE (the page draws: app/core/slide-pictures.js). first_run's "chromium" offer
// and download_browser's
// browsers.download (app/backend/browsers.py is not carried over; what browsers.remember wrote is written here).
