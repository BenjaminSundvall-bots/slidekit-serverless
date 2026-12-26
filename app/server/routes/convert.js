// routes/convert.py carried over, reduced: import and export.
// - POST /api/export (the HTML export) is S.html_out's (html_out.js: post_export there is the rest of this file's
//   post_export, with the `deck.py export` it ran). A PDF is refused there: nothing here prints one.
// - PowerPoint and Beamer (POST /api/convert, export and import alike; app/convert/ in Python) stay a separate
//   command-line tool: the answer says so (400).
// - GET /api/measure (the measuring page, which only those converters need) is refused the same way, after a
//   presentation that is not there has been refused as Python refused it.
// - GET /api/exported (an export handed to the browser) is carried over whole: it needs no converter.
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  S.routes = S.routes || {};
  const routes = S.routes.convert = S.routes.convert || {};

  routes.NOT_YET = "Export is not in the browser version yet.";
  routes.SEPARATE = "PowerPoint and Beamer files are converted by the separate command-line tool, not in the browser.";

  // The measuring page (/presentations/<name>/?measure, viewer/measure.js): the talk as the viewer reads it, every
  // thing a converter makes a box of keyed (app/convert/deck_in.py), hidden slides too.
  // (The converters are not here. S.convert.for_measuring answers when someone carries deck_in over; until then a
  // presentation that is not there is refused as in Python (bundle), and one that is, with the reason: 404.)
  routes.get_measure = async (a) => {
    if (S.convert && S.convert.for_measuring) return S.convert.for_measuring(a.deck || "");
    await S.deck.load(a.deck || "");
    throw new S.DeckError(routes.SEPARATE);
  };

  routes.get_exported = async (h, { asked }) => {
    // A file Export made, handed to the browser: to open it (?open=1) or to save it. Only an export:
    // a file in a presentation's exports/, the library's exports/, or the one made for the browser.
    const target = py.path.normpath(asked.path || "");
    const allowed = [S.deck.presentations_dir(), S.deck.exports_dir(), py.path.join(S.deck.cache_dir(), "export")].map((p) => py.path.normpath(p));
    const fine = /\.(html|pdf|pptx|zip)$/.test(target) && allowed.some((a) => target.startsWith(a + "/")) && await fs.isfile(target) &&
      (target.includes("/exports/") || target.startsWith(allowed[2] + "/"));
    if (!fine) return h.send_json({ error: "no such export" }, 404);
    const blob = await fs.read(target);
    const name_ = py.path.basename(target);
    const headers = { "Content-Type": name_.endsWith(".pdf") ? "application/pdf" : name_.endsWith(".html") ? "text/html; charset=utf-8"
      : name_.endsWith(".zip") ? "application/zip"  // (a Beamer export: beamer_zip)
        : "application/vnd.openxmlformats-officedocument.presentationml.presentation" };
    if (asked.open !== "1") headers["Content-Disposition"] = "attachment; filename*=UTF-8''" + py.quote(name_);
    headers["Content-Length"] = String(blob.length);
    // (here: an exported page of a library that is not trusted may have come with it: it runs apart from this site,
    // where it reaches none of the tool's files: libraries.trusted.)
    if (name_.endsWith(".html") && !(await S.libraries.trusted())) headers["Content-Security-Policy"] = "sandbox allow-scripts allow-popups allow-downloads";
    const answer = h.answer(200, headers, blob);
    if (target.startsWith(allowed[2] + "/")) await fs.remove(target);
    return answer;
  };

  routes.post_convert = async (h, { length }) => {
    // Export as PowerPoint or Beamer (core/convert.js), and Import (?file=<its name>, the file as the body).
    // (Neither is done in the browser: nothing of the body is read, and the answer says where it is done.)
    if (length > 256 * 1024 * 1024) return h.send_json({ error: "the request is too large" }, 413);
    return h.send_json({ error: routes.SEPARATE }, 400);
  };

  routes.post_export = async (h, context) => {
    // Export (2026-12-01): one kind of file, with or without the speaker notes; HTML or PDF; pictures
    // shrunk if asked. (Python ran `deck.py export` as a program. Here the export is S.html_out's (html_out.js):
    // post_export(h, context) → the answer, given what this handler was given.)
    if (!context.name) return h.send_json({ error: "say which presentation" }, 400);
    const made = S.html_out && S.html_out.post_export;
    if (made) return made(h, context);
    return h.send_json({ error: routes.NOT_YET }, 501);
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: converters, convert_now, beamer_zip, beside, import_now (app/convert/, the PowerPoint and Beamer
// converters: a separate command-line tool). post_export's flags and the `deck.py export` it ran are in html_out.js.
