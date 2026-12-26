// The browser backend (app/server/) run in Node, over real folders, for checks: no browser, no service worker.
//   const S = await boot({ lib: "/tmp/x/js-lib", config: "/tmp/x/js-config", data: "/tmp/x/js-data" });
//   const answer = await call("GET", "/api/presentations");        → {status, headers, json | text, bytes}
// /tool is this repository, read only; /lib/main is `lib`; /config and /data the other two folders.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(import.meta.url);

/** A store (app/server/fs.js) over a real folder. */
export class NodeStore {
  constructor(top, readonly) { this.top = top; this.readonly = !!readonly; }
  at(rel) { return path.join(this.top, rel); }
  refuse() { if (this.readonly) throw Object.assign(new globalThis.SlideServer.OSError("the tool's own files are read only"), { code: "EROFS" }); }
  async get(rel) { try { const s = fs.statSync(this.at(rel)); return s.isFile() ? { data: new Uint8Array(fs.readFileSync(this.at(rel))), mtime: s.mtimeMs / 1000 } : null; } catch (e) { return null; } }
  async put(rel, bytes) {
    this.refuse(); fs.mkdirSync(path.dirname(this.at(rel)), { recursive: true });
    fs.writeFileSync(this.at(rel), bytes instanceof Uint8Array ? bytes : new Uint8Array(await bytes.arrayBuffer()));
  }
  async del(rel) { this.refuse(); fs.rmSync(this.at(rel), { recursive: true, force: true }); }
  async mkdir(rel) { this.refuse(); fs.mkdirSync(this.at(rel), { recursive: true }); }
  async stat(rel) { try { const s = fs.statSync(this.at(rel)); return { dir: s.isDirectory(), size: s.size, mtime: s.mtimeMs / 1000 }; } catch (e) { return null; } }
  async list(rel) { try { return fs.readdirSync(this.at(rel), { withFileTypes: true }).map((e) => ({ name: e.name, dir: e.isDirectory() })); } catch (e) { return null; } }
}

/** Every file of app/server/, in the order they are loaded: server.js, fs.js, then the rest by name. */
export function serverFiles() {
  const top = path.join(REPO, "app", "server"), out = [];
  const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) { if (e.isDirectory()) walk(path.join(dir, e.name)); else if (e.name === "bundle.js") continue; /* (made from the others: scripts/server-build.mjs) */ else if (e.name.endsWith(".js") && e.name !== "build.js") out.push(path.relative(top, path.join(dir, e.name)).split(path.sep).join("/")); } };
  walk(top);
  const first = ["server.js", "fs.js"];
  return [...first, ...out.filter((f) => !first.includes(f))];
}

let S = null;
export async function boot({ lib, config, data, home = "/lib/main" } = {}) {
  globalThis.self = globalThis;
  for (const file of serverFiles()) require(path.join(REPO, "app", "server", file));
  S = globalThis.SlideServer;
  S.fs.mount("/tool", new NodeStore(REPO, true));
  if (lib) S.fs.mount("/lib/main", new NodeStore(lib));
  S.fs.mount("/lib", new S.fs.MemoryStore());
  S.fs.mount("/config", config ? new NodeStore(config) : new S.fs.MemoryStore());
  S.fs.mount("/data", data ? new NodeStore(data) : new S.fs.MemoryStore());
  S.env = { ...(S.env || {}), ...(lib ? { SLIDE_DECK_HOME: home } : {}) };
  if (S.start) await S.start();
  return S;
}

/** One request to the backend. `body`: an object (sent as JSON), a string, or bytes. */
export async function call(method, address, body, headers = {}) {
  const bytes = body === undefined || body === null ? null : body instanceof Uint8Array ? body : new TextEncoder().encode(typeof body === "string" ? body : JSON.stringify(body));
  const h = new Headers({ ...(bytes && typeof body === "object" && !(body instanceof Uint8Array) ? { "Content-Type": "application/json" } : {}), ...(bytes ? { "Content-Length": String(bytes.length) } : {}), ...headers });
  const answer = await S.serve.handle({ method, path: address, headers: h, base: "http://tool.test/", body: async () => bytes || new Uint8Array(0) });
  const raw = answer.body == null ? new Uint8Array(0) : answer.body instanceof Uint8Array ? answer.body : new Uint8Array(await answer.body.arrayBuffer());
  const out = { status: answer.status, headers: answer.headers, bytes: raw };
  const kind = String(answer.headers["Content-Type"] || "");
  if (/json|text|javascript|svg/.test(kind)) { out.text = new TextDecoder().decode(raw); if (kind.includes("json")) { try { out.json = JSON.parse(out.text); } catch (e) { /* said as text */ } } }
  return out;
}
