// The tool's server, in the browser. The pages ask the addresses they always asked (/api/…, /core/…, /slides/…,
// /presentations/<name>/); this worker answers them from app/server/ (README there) over files kept in this
// browser. It is the only thing between the pages and their files: nothing is sent anywhere.
// The tool may be hosted in a folder (https://name.github.io/tool/): BASE is that folder, and an address is taken
// with or without it. Since a link a page follows must lie under BASE for this worker to answer it, the pages'
// own files are served with BASE put before the tool's addresses in them (prefixed, below).
importScripts("app/server/build.js");
// (On a host the backend's files come as one, made by scripts/server-build.mjs; on this computer one by one, as written.)
if (["localhost", "127.0.0.1"].includes(self.location.hostname) && !self.location.pathname.startsWith("/as-hosted/")) importScripts(...self.SLIDE_BUILD.scripts.map((file) => "app/server/" + file));
else importScripts("app/server/bundle.js?" + self.SLIDE_BUILD.id);

const S = self.SlideServer, BUILD = self.SLIDE_BUILD;
const SCOPE = new URL(self.registration.scope), BASE = SCOPE.pathname;
// (Served on this computer under /as-hosted/, the worker keeps the tool's files as it does on the hosted site: for trying that.)
const DEV = ["localhost", "127.0.0.1"].includes(SCOPE.hostname) && !BASE.startsWith("/as-hosted/");
const CACHE = "slide-deck-tool-" + BUILD.id;
// The first part of every address the tool answers itself.
const ROOTS = ["api", "core", "editor", "library", "viewer", "theme", "vendor", "slides", "presentations", "thumbnails", "presenter", "handout", "format", "templates"];
// What is under BASE but not the tool's to answer: the worker's own files, the first page, the prototype.
const PASS = /^\/(sw\.js|404\.html|start\.js|app\/server\/|prototype\/|docs\/|\.)/;

// The tool's own files: from this worker's cache when they are there (the tool then works offline), else fetched
// and kept. While developing on this computer the network is asked first.
// The packs (scripts/server-build.mjs): the files a page opens with, end to end in two files. The first of a pack's
// files that is missed fetches the whole pack and cuts it apart into the cache, so a first visit asks for two files
// and not three hundred. A pack that cannot be had changes nothing: each file is then fetched by itself.
const PACK_OF = new Map(), packing = [];
(BUILD.packs || []).forEach((pack, i) => pack.files.forEach(([file]) => PACK_OF.set(file, i)));
const fileUrl = (file) => new URL(file.split("/").map(encodeURIComponent).join("/"), SCOPE).href;
function unpack(i) {
  const pack = BUILD.packs[i];
  return packing[i] = packing[i] || (async () => {
    const cache = await caches.open(CACHE);
    if (await cache.match(fileUrl(pack.files[pack.files.length - 1][0]))) return;  // (the last one in is the mark of a pack unpacked)
    const answer = await fetch(new URL("app/server/" + pack.file + "?" + BUILD.id, SCOPE).href, { cache: "no-cache" });
    if (!answer.ok) return;
    const all = new Uint8Array(await answer.arrayBuffer());
    if (all.length !== pack.files.reduce((sum, [, size]) => sum + size, 0)) return;
    let at = 0;
    for (const [file, size] of pack.files) { await cache.put(fileUrl(file), new Response(all.slice(at, at + size))); at += size; }
  })().catch(() => {});
}
async function toolFile(url) {
  const cache = await caches.open(CACHE);
  if (!DEV) {
    let hit = await cache.match(url); if (hit) return hit;
    let file = null; try { file = decodeURIComponent(url.slice(SCOPE.href.length)); } catch (e) {}
    if (PACK_OF.has(file)) { await unpack(PACK_OF.get(file)); hit = await cache.match(url); if (hit) return hit; }
  }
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
    if (DEV) { try { const dev = JSON.parse(new TextDecoder().decode(await S.fs.read("/config/dev.json"))), api = localApi(dev.GITHUB_API); if (api) { S.env.GITHUB_API = api; if (dev.GITHUB_SIGNIN) S.env.GITHUB_SIGNIN = "1"; } } catch (e) { /* none set */ } }
    // Where the tool is served: "Sign in with GitHub" is offered only at the address its GitHub App comes back to (app/server/github.js, app).
    S.env.TOOL_ADDRESS = SCOPE.href;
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

// (On a host the pages' files are asked for at once, while the worker is still taking its place: the first page
// then has them sooner. Not waited for: a worker without them is as good.)
self.addEventListener("install", (event) => { if (!DEV && BUILD.packs && BUILD.packs.length) unpack(0); event.waitUntil(self.skipWaiting()); });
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
    // (`signin: true`: the stand-in also plays GitHub's sign-in pages and the exchange, so "Sign in with GitHub" is offered here.)
    if (api) { S.env.GITHUB_API = api; if (data.signin) S.env.GITHUB_SIGNIN = "1"; else delete S.env.GITHUB_SIGNIN; await S.fs.write("/config/dev.json", JSON.stringify({ GITHUB_API: api, ...(data.signin ? { GITHUB_SIGNIN: true } : {}) })); }
    else { delete S.env.GITHUB_API; delete S.env.GITHUB_SIGNIN; if (await S.fs.isfile("/config/dev.json")) await S.fs.remove("/config/dev.json"); }
    if (port) port.postMessage({ api: S.github.api() });
  }));
});
// A page says it has time: both packs are fetched, so the editor's first opening waits for nothing.
self.addEventListener("message", (event) => {
  if (event.data === "slide-deck:warm" && !DEV) event.waitUntil(Promise.all((BUILD.packs || []).map((pack, i) => unpack(i))));
});
// A page asks what the worker is (the first page shows it; checks use it).
self.addEventListener("message", (event) => {
  if (event.data === "slide-deck:about" && event.ports[0]) start().then(() => event.ports[0].postMessage({ build: BUILD.id, base: BASE, storage: S.storage }), (e) => event.ports[0].postMessage({ error: String(e && e.message || e) }));
});
