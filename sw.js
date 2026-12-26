// The tool's server, in the browser. The pages ask the addresses they always asked (/api/…, /core/…, /slides/…,
// /presentations/<name>/); this worker answers them from app/server/ (README there) over files kept in this
// browser. It is the only thing between the pages and their files: nothing is sent anywhere.
// The tool may be hosted in a folder (https://name.github.io/tool/): BASE is that folder, and an address is taken
// with or without it. Since a link a page follows must lie under BASE for this worker to answer it, the pages'
// own files are served with BASE put before the tool's addresses in them (prefixed, below).
importScripts("app/server/build.js");
importScripts(...self.SLIDE_BUILD.scripts.map((file) => "app/server/" + file));

const S = self.SlideServer, BUILD = self.SLIDE_BUILD;
const SCOPE = new URL(self.registration.scope), BASE = SCOPE.pathname;
const DEV = ["localhost", "127.0.0.1"].includes(SCOPE.hostname);
const CACHE = "slide-deck-tool-" + BUILD.id;
// The first part of every address the tool answers itself.
const ROOTS = ["api", "core", "editor", "library", "viewer", "theme", "vendor", "slides", "presentations", "thumbnails", "presenter", "handout", "format", "templates"];
// What is under BASE but not the tool's to answer: the worker's own files, the first page, the prototype.
const PASS = /^\/(sw\.js|404\.html|start\.js|app\/server\/|prototype\/|docs\/|\.)/;

// The tool's own files: from this worker's cache when they are there (the tool then works offline), else fetched
// and kept. While developing on this computer the network is asked first.
async function toolFile(url) {
  const cache = await caches.open(CACHE);
  if (!DEV) { const hit = await cache.match(url); if (hit) return hit; }
  try {
    const answer = await fetch(url, { cache: "no-cache" });
    if (answer.ok) await cache.put(url, answer.clone());
    return answer;
  } catch (e) { const hit = await cache.match(url); if (hit) return hit; throw e; }
}

// An address on this computer (http://127.0.0.1:<port> or http://localhost:<port>), or null.
const localApi = (said) => { try { const url = new URL(String(said)); return url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname) ? url.origin : null; } catch (e) { return null; } };

let ready = null;
function start() {
  if (!ready) ready = (async () => {
    S.fs.mount("/tool", new S.fs.HttpStore(SCOPE.href, BUILD.files, BUILD.stamp, toolFile));
    // The person's files: the origin's private file system where this worker can write it, else IndexedDB.
    const opfs = await S.fs.OpfsStore.usable(), idb = !opfs && !!self.indexedDB;
    S.storage = opfs ? "opfs" : idb ? "indexeddb" : "memory";
    for (const top of ["lib", "config", "data"]) S.fs.mount("/" + top, opfs ? new S.fs.OpfsStore("slide-deck/" + top) : idb ? new S.fs.IdbStore("slide-deck-" + top) : new S.fs.MemoryStore());
    S.env = S.env || {};
    // While developing on this computer, syncing may be pointed at a stand-in for GitHub's API that runs on this
    // computer too (tests/server/github-mock.mjs): see "slide-deck:github-api" below. Never on a hosted tool.
    if (DEV) { try { const api = localApi(JSON.parse(new TextDecoder().decode(await S.fs.read("/config/dev.json"))).GITHUB_API); if (api) S.env.GITHUB_API = api; } catch (e) { /* none set */ } }
    if (S.start) await S.start();
    // What the last worker left open in the version history is closed now (history.js; no thread watches here).
    if (S.history && S.history.start) await S.history.start();
    // The undo steps kept in files are held to their size, as the server did when it started.
    if (S.routes.slides && S.routes.slides.undo_prune) await S.routes.slides.undo_prune().catch(() => {});
  })();
  return ready;
}

/** The tool's address a request names ("/api/deck/pitch?x"), or null when it is not the tool's to answer. */
function addressOf(url) {
  if (url.origin !== SCOPE.origin) return null;
  let path = null;
  if (url.pathname.startsWith(BASE)) path = "/" + url.pathname.slice(BASE.length);
  else if (ROOTS.includes(url.pathname.split("/")[1])) path = url.pathname;
  if (path === null || PASS.test(path)) return null;
  if (path === "/index.html") path = "/";
  if (BASE !== "/" && url.pathname.startsWith(BASE) && !ROOTS.includes(path.split("/")[1]) && path !== "/" && path !== "/favicon.ico") return null;
  return path + url.search;
}

// BASE before the tool's addresses in a page's own text, where the text names them as "/core/…", '/editor/…',
// `/presentations/…` or url(/theme/…), and before a bare "/" a link or a jump goes to.
const NAMED = new RegExp("([\"'`]|url\\()/(" + ROOTS.join("|") + ")/", "g");
const HOME = /((?:href=|location\.href\s*=\s*|location\.assign\(|location\.replace\(|window\.open\()["'`])\/(["'`?#])/g;
const prefixed = (text, html) => {
  let out = BASE === "/" ? text : text.replace(NAMED, (all, before, top) => `${before}${BASE}${top}/`).replace(HOME, (all, before, after) => `${before}${BASE}${after}`);
  if (html) out = out.replace(/<head>/i, `<head>\n<script>window.SLIDE_BASE = ${JSON.stringify(BASE)};</script>`);
  return out;
};

async function answer(request, address) {
  await start();
  const made = await S.serve.handle({
    method: request.method, path: address, headers: request.headers, base: SCOPE.href,
    body: async () => new Uint8Array(await request.arrayBuffer()),
  });
  if (made.headers.Location) return Response.redirect(new URL(made.headers.Location.replace(/^\//, ""), SCOPE.href).href, made.status);
  let body = made.body;
  const kind = String(made.headers["Content-Type"] || ""), page = /^\/($|\?|(core|editor|library|viewer|theme)\/|presentations\/[^/]+\/($|\?))/.test(address);
  if (body && made.status === 200 && page && /^text\/(html|css|javascript)/.test(kind)) {
    const bytes = body instanceof Uint8Array ? body : new Uint8Array(await body.arrayBuffer());
    body = prefixed(new TextDecoder().decode(bytes), kind.startsWith("text/html"));
  }
  return new Response([204, 304].includes(made.status) || request.method === "HEAD" ? null : body, { status: made.status, headers: made.headers });
}

self.addEventListener("install", (event) => { event.waitUntil(self.skipWaiting()); });
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith("slide-deck-tool-") && name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", (event) => {
  const address = addressOf(new URL(event.request.url));
  if (address === null) return;
  const made = answer(event.request, address);
  event.respondWith(made.catch((e) => new Response(JSON.stringify({ error: "the tool failed: " + (e && e.message || e) }), { status: 500, headers: { "Content-Type": "application/json; charset=utf-8" } })));
  // (Syncing by itself takes its turn when a page asks how it stands (app/server/sync.js, kick): the worker stays
  // awake until that turn is over.)
  if (/^\/api\/(sync\/(brief|status)|beat)\b/.test(address)) event.waitUntil(made.then(() => S.sync && S.sync.STATE.thread, () => {}));
});
// For the checks, on this computer only: GitHub's API is asked at another address on this computer. A hosted tool
// (any host but localhost) ignores the message, and so does this one for an address elsewhere: no page can send the
// token anywhere but to api.github.com.
self.addEventListener("message", (event) => {
  const data = event.data;
  if (!DEV || !data || data.type !== "slide-deck:github-api") return;
  const api = data.api ? localApi(data.api) : null, port = event.ports[0];
  event.waitUntil(start().then(async () => {
    if (api) { S.env.GITHUB_API = api; await S.fs.write("/config/dev.json", JSON.stringify({ GITHUB_API: api })); }
    else { delete S.env.GITHUB_API; if (await S.fs.isfile("/config/dev.json")) await S.fs.remove("/config/dev.json"); }
    if (port) port.postMessage({ api: S.github.api() });
  }));
});
// A page says it has time: the files the editor and the viewer open with are fetched and kept, a few at a time,
// so the first presentation opens without waiting for each of them.
const WARM = /^(app\/(editor|core|theme|viewer)\/|templates\/|format\/rules\/|vendor\/reveal\.js\/dist\/(reset\.css|reveal\.css|reveal\.js)$)/;
let warmed = null;
self.addEventListener("message", (event) => {
  if (event.data !== "slide-deck:warm") return;
  warmed = warmed || (async () => {
    const cache = await caches.open(CACHE), todo = Object.keys(BUILD.files).filter((file) => WARM.test(file) && BUILD.files[file] < 2 * 1024 * 1024);
    todo.sort((a, b) => a.startsWith("app/viewer/") - b.startsWith("app/viewer/")).reverse();  // (the editor's first, the viewer's last)
    const one = async () => { for (let file; (file = todo.pop());) { const url = new URL(file.split("/").map(encodeURIComponent).join("/"), SCOPE).href; try { if (!(await cache.match(url))) await toolFile(url); } catch (e) { return; } } };
    await Promise.all([one(), one(), one(), one(), one(), one()]);
  })();
  event.waitUntil(warmed);
});
// A page asks what the worker is (the first page shows it; checks use it).
self.addEventListener("message", (event) => {
  if (event.data === "slide-deck:about" && event.ports[0]) start().then(() => event.ports[0].postMessage({ build: BUILD.id, base: BASE, storage: S.storage }), (e) => event.ports[0].postMessage({ error: String(e && e.message || e) }));
});
