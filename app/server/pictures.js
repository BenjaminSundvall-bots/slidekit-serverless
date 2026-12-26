// pictures.py carried over, reduced: the slides' pictures. In Python they were drawn in the background by a
// headless browser (thumbnails.py through uv and Playwright); nothing draws slide pictures in the browser yet, so
// everything here does what Python did on a computer where pictures could not be drawn (RENDER["possible"] False):
// the pages are told so (/api/pictures) and show the slides live or by title. A picture file that is in the
// library already (thumbnail.png beside a slide, or in the thumbnails folder) is still found and served
// (routes/pictures.js).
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
  pictures.RENDER = { possible: false, failed: new Set(), keys: new Map(), missed: new Set(), browser: null };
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
   *  (Here: git is never there, the tool's folder is never a demo to write to, and no browser is offered.) */
  pictures.first_run = async () => {
    if (await S.deck.is_library() || (S.env || {}).SLIDE_DECK_HOME || (await S.deck.configured()).library || !S.deck.is_examples()) return {};
    return { first: true, offer: S.deck.DEFAULT_LIBRARY, git: false, demo: false, chromium: null };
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

  /** The drawer's job for a slide's own picture. (No drawer: see talk_job.) */
  pictures.own_job = (slide, talk, base) => never;  // eslint-disable-line no-unused-vars

  /** Every slide's missing picture, drawn in the background. (Python returned at once where pictures could not
   *  be drawn: so here.) */
  pictures.backfill = (base) => {};  // eslint-disable-line no-unused-vars

  /** After a save: the slide's picture is drawn again a moment later. (Nothing, where none can be drawn.) */
  pictures.own_later = (slide, talk, base) => {};  // eslint-disable-line no-unused-vars

  /** After a change: the backfill goes over the library again. (Nothing, where none can be drawn.) */
  pictures.refresh_later = (base) => {};  // eslint-disable-line no-unused-vars
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over (the drawer and its threads: there is no headless browser to run): _probe, stop_drawer, drawer,
// tidy, draw_pictures, in_line, own_loop, IDLE, RENDER's locks, queues and events. first_run's "chromium" offer
// and download_browser's
// browsers.download (app/backend/browsers.py is not carried over; what browsers.remember wrote is written here).
