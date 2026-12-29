// What app/backend/serve.py's Handler did: one request in, one answer out. S.serve.handle(request) takes
// {method, path (with its query, the tool's own address: "/api/deck/pitch?all=1"), headers (a Headers), body()}
// and gives {status, headers, body}; sw.js makes the one from a fetch and a Response from the other, and
// tests/server/ calls it directly. Static files, the pages' addresses and the gates of a write are here; every
// /api/ address is in routes/table.js.
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py;
  const serve = S.serve = {};

  // What may be posted while the tool's own examples are the open library (deck.examples_readonly) …
  const READONLY_OK = new Set(["/api/library/init", "/api/preferences", "/api/preferences/scheme", "/api/look/draft", "/api/export", "/api/convert", "/api/choose-file", "/api/reveal"]);
  // … and while the open library is of a format this tool does not know (deck.format_unknown, SPEC §1).
  const FORMAT_OK = new Set([...READONLY_OK].filter((p) => p !== "/api/library/init"));
  // … and while it is read only for this person (libraries.readonly_for_you), also what fetches it (a push says no in sync.js).
  const SYNC_OK = new Set(["/api/sync/pull", "/api/sync/now", "/api/sync/push", "/api/sync/test", "/api/sync/continue"]);
  const QUIET_POSTS = new Set(["/api/undo", "/api/beat", "/api/close-entry", "/api/live", "/api/look/draft", "/api/preferences", "/api/convert"]);

  /** What a handler is given as `h` (Python's `self`): the request, and the ways to answer. Each send_…() returns
   *  the answer, which the handler returns in turn. */
  class Handler {
    constructor(request) { this.request = request; this.headers = request.headers || new Headers(); this.base = request.base || "/"; }
    answer(status, headers, body) { return { status, headers: { "Cache-Control": "no-cache", ...headers }, body: body === undefined ? null : body }; }
    send_bytes(body, kind, status = 200, keep = false) {
      // keep: a picture whose address changes when it does, which the browser may keep for good.
      return this.answer(status, { "Content-Type": kind, ...(keep ? { "Cache-Control": "max-age=31536000, immutable" } : {}) }, typeof body === "string" ? py.utf8(body) : body);
    }
    send_json(payload, status = 200) { return this.send_bytes(py.json_dumps(payload, { ensure_ascii: false }), "application/json; charset=utf-8", status); }
    /** make()'s answer as JSON; one of `errors` said as {"error": …} with `status`. */
    async send_answer(make, errors, status) {
      try { return this.send_json(await make()); }
      catch (e) { if (S.is_error(e, errors)) return this.send_json({ error: e.message }, status); throw e; }
    }
    /** No body: 202 (being drawn, ask again in a moment) or a 302 to `location` (a tool address: "/editor/?talk=x"). */
    send_empty(status, location) { return this.answer(status, location ? { Location: location } : {}, null); }
    send_error(status, message) { return this.send_bytes(message || String(status), "text/plain; charset=utf-8", status); }
    /** A file of the tree (fs.js), whole or the part a Range asks for (what lets a video seek). 404 when not there. */
    async send_file(path) {
      let blob;
      try { if (!(await S.fs.isfile(path))) return this.send_error(404, "File not found"); blob = await S.fs.blob(path); }
      catch (e) { if (e instanceof S.OSError) return this.send_error(404, "File not found"); throw e; }
      const kind = py.guess_type(path) || "application/octet-stream", size = blob.size;
      const text = /^(text\/|application\/(json|manifest\+json))/.test(kind) || kind === "image/svg+xml" ? kind + "; charset=utf-8" : kind;
      const match = /^bytes=(\d*)-(\d*)$/.exec((this.headers.get("Range") || "").trim());
      if (!match || (match[1] === "" && match[2] === "")) return this.answer(200, { "Content-Type": text, "Accept-Ranges": "bytes" }, blob);
      const [start, end] = match[1] === "" ? [Math.max(0, size - Number(match[2])), size - 1] : [Number(match[1]), Math.min(size - 1, match[2] ? Number(match[2]) : size - 1)];
      if (start >= size || start > end) return this.answer(416, { "Content-Range": `bytes */${size}` }, null);
      return this.answer(206, { "Content-Type": kind, "Content-Range": `bytes ${start}-${end}/${size}`, "Accept-Ranges": "bytes" }, blob.slice(start, end + 1, kind));
    }
    /** The request's body, at most `limit` bytes of it (one more when it is longer, so the caller can tell). */
    async read_body(limit) {
      const all = this.request.body ? py.bytes(await this.request.body()) : new Uint8Array(0);
      return limit !== undefined && all.length > limit ? all.slice(0, limit + 1) : all;
    }
  }
  serve.Handler = Handler;

  /** Where a tool address's file is in the tree: the pages' folders are in /tool/app, /slides/ is the open library's,
   *  the rest is where it says in the tool's folder (serve.py translate_path, deck.tool_file). */
  serve.translate_path = async (path) => {
    const clean = py.unquote(path.split("?")[0].split("#")[0]);
    const parts = clean.split("/").filter((p) => p && p !== "." && p !== "..");
    // (here: /slides/~/<library>/… is a file of another library on this device: a borrowed slide's original, shown
    // beside the copy, app/server/borrow.js.)
    if (clean.startsWith("/slides/~/") && parts.length > 3) return py.path.join("/lib", parts[2], "slides", ...parts.slice(3));
    if (clean.startsWith("/slides/")) return py.path.join(await S.deck.slides_dir(), ...parts.slice(1));
    if (clean.startsWith("/vendor/")) return py.path.join(await S.deck.vendor_dir(), ...parts.slice(1));
    return S.deck.tool_file(clean);
  };

  const hidden = (path) => path.split("?")[0].split("#")[0].split("/").some((part) => part.startsWith("."));
  const opened = async (talk) => {
    try { const name = await S.deck.name_of(talk); if (S.opened && (await S.deck.names()).includes(name)) await S.opened.record(name); }
    catch (e) { if (!S.is_error(e, [S.DeckError, S.OSError, S.ValueError])) throw e; }
  };
  const missing = (h, route) => h.send_json({ error: `not available in the browser yet (${route.handler})` }, 501);

  async function do_GET(h, full) {
    if (hidden(full)) return h.send_error(404);
    let path = full.split("?")[0];
    const query = full.includes("?") ? full.slice(full.indexOf("?") + 1) : "";
    const asked = Object.fromEntries(Object.entries(py.parse_qs(query)).map(([key, values]) => [key, values[0]]));
    // A presentation may be named by its id or its name (its folder): from here on, every route and parameter has the name.
    for (const key of ["talk", "deck"]) if (asked[key]) asked[key] = await S.deck.name_of(asked[key]);
    const named = /^\/(api\/talk|api\/deck|presentations|thumbnails)\/([^/]+)(\/.*)?$/.exec(path);
    if (named && named[2] !== "_slide") path = `/${named[1]}/${py.quote(await S.deck.name_of(py.unquote(named[2])), "")}${named[3] || ""}`;
    let route = S.routes.GETS[path];
    if (route) {
      const make = S.routes.handler_of(route);
      if (!make) return missing(h, route);
      return h.send_answer(() => make(asked), route.errors.map((e) => typeof e === "string" ? e.split(".").reduce((at, p) => at && at[p], S) : e).filter(Boolean), route.status);
    }
    if (path === "/favicon.ico") return h.send_file(py.path.join(S.deck.APP, "core", "icons", "library.svg"));
    let m;
    [route, m] = S.routes.find("GET", "page", path);
    if (route) {
      const handler = S.routes.handler_of(route);
      return handler ? handler(h, { path, query, asked, m }) : missing(h, route);
    }
    if (path.startsWith("/vendor/") && path.endsWith(".css") && asked.layer) {
      // reveal.js's and KaTeX's stylesheets in a layer of deck.css's cascade (looks.layered): ?layer=vendor.
      try { return h.send_bytes(await S.looks.layered(asked.layer, await S.fs.read_text(await serve.translate_path(path))), "text/css; charset=utf-8"); }
      catch (e) { if (S.is_error(e, [S.OSError, S.ValueError])) return h.send_error(404, e.message); throw e; }
    }
    // The pages, each in its own folder: the library at /, /editor/, and the viewer for every talk.
    let file = path === "/" ? "/library/index.html" : path;
    const flags = py.parse_qs(query, true);
    const then = asked.slide ? "&slide=" + py.quote(asked.slide, "") : "";
    if ((path === "/presenter/" || path === "/handout/") && asked.talk) {
      const mode = path === "/presenter/" ? "present" + ("embedded" in flags ? "&embedded" : "") : "read";
      return h.send_empty(302, `/presentations/${py.quote(asked.talk, "")}/?${mode}` + then);
    }
    m = /^\/presentations\/([^/]+)\/$/.exec(path);
    if (m && "edit" in flags) return h.send_empty(302, "/editor/?talk=" + m[1] + then);
    // An opening, for the library page's Last opened (opened.js).
    if (path === "/editor/" && asked.talk) await opened(asked.talk);
    else if (m && ["present", "study", "read"].some((k) => k in flags) && !["thumb", "audience", "embedded"].some((k) => k in flags)) await opened(py.unquote(m[1]));
    if (m) file = "/viewer/index.html";  // every presentation is shown by the same page, the viewer
    if (file.endsWith("/")) file += "index.html";
    const sent = await h.send_file(await serve.translate_path(file));
    // (here: a file of a library that is not trusted, or of another library, opened as a page of its own (a slide's
    // .html or .svg behind a link) runs nothing and is no part of this site: libraries.trusted.)
    if (path.startsWith("/slides/") && (path.startsWith("/slides/~/") || !(await S.libraries.trusted()))) sent.headers["Content-Security-Policy"] = "sandbox";
    return sent;
  }

  async function do_POST(h, full) {
    const path = full.split("?")[0], query = full.includes("?") ? full.slice(full.indexOf("?") + 1) : "";
    const length = Number(h.headers.get("Content-Length") || 0) || 0;
    if (!QUIET_POSTS.has(path) && S.pictures && S.pictures.refresh_later) S.pictures.refresh_later(h.base);
    const run = (route, context) => { const handler = S.routes.handler_of(route); return handler ? handler(h, context) : missing(h, route); };
    let [route] = S.routes.find("POST", "raw", path);
    if (route) return run(route, { path, query, length });
    // Whatever is written now must show in the next answer: what is kept in memory is looked at afresh.
    S.fs.generation += 1;
    if (await S.deck.examples_readonly() && !(READONLY_OK.has(path) || path.startsWith("/api/libraries/"))) return h.send_json({ error: S.deck.READONLY_SAID }, 403);
    // (here: … and while the open library is read only for this person: one added from a GitHub repository their token
    // may not push to, libraries.readonly_for_you. Copying out of it is /api/libraries/.)
    if (await S.libraries.readonly_for_you() && (!(FORMAT_OK.has(path) || path.startsWith("/api/libraries/") || SYNC_OK.has(path)) || (path === "/api/convert" && "file" in py.parse_qs(query)))) return h.send_json({ error: S.libraries.READONLY_SAID }, 403);
    const unknown = await S.deck.format_unknown();
    if (unknown && (!(FORMAT_OK.has(path) || path.startsWith("/api/libraries/")) || (path === "/api/convert" && "file" in py.parse_qs(query)))) return h.send_json({ error: unknown }, 403);
    try {
      [route] = S.routes.find("POST", "body", path);
      if (route) return await run(route, { path, query, length });
      const MAX = 2 * S.deck.MAX_SLIDE, body = await h.read_body(MAX);
      if (body.length > MAX) return h.send_json({ error: "the request is too large" }, 413);
      let request;
      try {
        request = body.length ? py.json_loads(body) : {};
        if (!py.is_dict(request)) throw new S.ValueError("expected an object");
      } catch (e) { if (e instanceof S.ValueError) return h.send_json({ error: `bad request: ${e.message}` }, 400); throw e; }
      // The request's value for key when it is of that kind ("str", "int", "bool", "list", "dict", "number"), else the default.
      const is_kind = (v, kind) => [].concat(kind).some((k) => k === "str" ? typeof v === "string" : k === "bool" ? typeof v === "boolean" : k === "int" ? Number.isInteger(v) : k === "number" ? typeof v === "number" : k === "list" ? Array.isArray(v) : k === "dict" ? py.is_dict(v) : false);
      const given = (key, kind, fallback) => is_kind(request[key], kind) ? request[key] : fallback;
      const text = (key) => given(key, "str", "");
      const name = await S.deck.name_of(text("deck"));  // (its id, or its name)
      if (name) await S.deck.presentation_path(name);  // a name that is not a plain name is refused before anything is done with it
      const where = py.path.join(await S.deck.slides_dir(), "");
      const context = { path, query, length, request, given, text, name, where };
      [route] = S.routes.find("POST", "json", path);
      if (route) return await run(route, context);
      const busy = path !== "/api/export" ? await S.deck.git_busy(S.deck.HOME) : "";
      if (busy) return h.send_json({ error: busy }, 409);
      [route] = S.routes.find("POST", "write", path);
      if (route) return await run(route, context);
    } catch (e) {
      if (S.looks && S.looks.Used && e instanceof S.looks.Used) return h.send_json({ error: e.message, used: e.users }, 409);
      if (S.deck.Shared && e instanceof S.deck.Shared) return h.send_json({ error: e.message, shared: e.users }, 409);
      if (S.deck.Changed && e instanceof S.deck.Changed) return h.send_json({ error: e.message, changed: true, theirs: e.theirs }, 409);
      if (S.is_error(e, [S.DeckError, S.OSError, S.UnicodeError])) return h.send_json({ error: e.message }, 400);
      throw e;
    }
    return h.send_json({ error: "no such action" }, 404);
  }

  // Asked ahead (2026-12-29): a page that expects to be asked for something soon (the library under the pointer, the
  // editor's first script, Present under the pointer) asks for it with the header X-Warm: 1. That answer is kept here
  // for five seconds, and the same address asked for within them, with the files as they were (fs.generation) and
  // nothing posted since, is given it instead of being worked out again. Only what reads: /api/ answers of 200.
  const WARM = serve.WARM = new Map(), WARM_FOR = 5000;
  const warmed = (h, path) => {
    const kept = WARM.get(path);
    if (kept && (Date.now() - kept.at > WARM_FOR || kept.generation !== S.fs.generation)) { WARM.delete(path); return null; }
    if (kept) return kept.made;
    if (h.headers.get("X-Warm") !== "1" || !path.startsWith("/api/")) return null;
    for (const [key, old] of WARM) if (Date.now() - old.at > WARM_FOR) WARM.delete(key);
    const made = do_GET(h, path).then((answer) => { if (answer.status !== 200 || !(answer.body instanceof Uint8Array)) WARM.delete(path); return answer; }, (e) => { WARM.delete(path); throw e; });
    WARM.set(path, { at: Date.now(), generation: S.fs.generation, made });
    return made;
  };

  /** One request answered. An error no route names is a 500 that says what broke (and where, for the console). */
  // (X-Files: the number of the files' state, fs.generation. A page that made something from the files ahead of time, the
  // editor's presentation kept ready, asks /api/server again before it shows it: another number, and it is made afresh.)
  serve.handle = async (request) => {
    const answer = await handled(request);
    if (String(request.path).startsWith("/api/server")) answer.headers["X-Files"] = String(S.fs.generation);
    return answer;
  };
  const handled = async (request) => {
    const h = new Handler(request);
    try {
      if (request.method === "GET") { const kept = warmed(h, request.path); if (kept) { const answer = await kept; return { ...answer, headers: { ...answer.headers } }; } }
      if (request.method === "GET" || request.method === "HEAD") return await do_GET(h, request.path);
      if (request.method === "POST") WARM.clear();
      if (request.method === "POST") return await do_POST(h, request.path);
      return h.send_error(405);
    } catch (e) {
      if (root.console) console.error("serve:", request.method, request.path, e);
      return h.send_json({ error: `the tool failed: ${e && e.message || e}`, where: String(e && e.stack || "").split("\n").slice(0, 4).join(" | ") }, 500);
    }
  };
})(typeof self !== "undefined" ? self : globalThis);
