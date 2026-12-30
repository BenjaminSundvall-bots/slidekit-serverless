// What the browser checks share (tests/browser/*-check.mjs): the static host on a free port, Chromium, a fresh
// context, a library made through the first screen, the stand-in for GitHub, counting, and what is watched.
//   node tests/browser/<name>-check.mjs [--shots <folder>] [its own words]
// A check prints one line per step and ends with "<name>: N of M passed[, K known faults][, F FAILED] in S s";
// it exits 1 when a step failed that is not in its KNOWN list. No screenshot is written without --shots.
// Working files go to a folder of their own under the system's temporary folder, removed at the end.
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, "..", "..");
export const FIXTURES = path.join(HERE, "fixtures");
const require = createRequire(import.meta.url);
export const { chromium, devices } = require("playwright");
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** The three sizes the checks use. */
export const VIEW = {
  desktop: { viewport: { width: 1300, height: 800 } },
  tablet: { viewport: { width: 820, height: 1100 } },
  phone: { ...devices["Pixel 7"] },
};

// ---- the command line: --shots <folder>, the rest are the check's own words
const argv = process.argv.slice(2), at = argv.indexOf("--shots");
export const SHOTS = at >= 0 && argv[at + 1] ? path.resolve(argv[at + 1]) : null;
export const words = argv.filter((a, i) => !a.startsWith("--") && !(at >= 0 && i === at + 1));
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
/** A screenshot named `name` in the --shots folder; nothing without --shots. `target`: a page or a locator. */
export const shot = async (target, name, options = {}) => { if (SHOTS) await target.screenshot({ path: path.join(SHOTS, name + ".png"), ...options }).catch(() => {}); };

// ---- counting
/** `KNOWN`: {"the start of a step's name": "why the app fails it"}; such a step failing is a known fault, not a failure. */
export function tally(name, KNOWN = {}) {
  const began = Date.now(), failures = [], faults = [];
  let steps = 0;
  const knownAs = (what) => Object.keys(KNOWN).find((k) => what.startsWith(k));
  const ok = (what, good, more = "") => {
    steps++;
    const k = knownAs(what), said = good ? "" : "  " + String(typeof more === "string" ? more : JSON.stringify(more)).slice(0, 900);
    if (!good && k) faults.push(what); else if (!good) failures.push(what);
    console.log(`${String(Math.round((Date.now() - began) / 1000)).padStart(3)}s ${good ? (k ? "ok (listed in KNOWN: take it out)" : "ok  ") : k ? "KNOWN (" + KNOWN[k] + ")" : "FAIL"} ${what}${said}`);
    return !!good;
  };
  /** Prints the last line and ends the process. */
  const done = () => {
    for (const s of seen) console.log("KNOWN app fault seen: " + s);
    faults.push(...seen);
    const passed = steps - failures.length - (faults.length - seen.length);
    for (const f of failures) console.log("  FAILED: " + f.slice(0, 200));
    console.log(`\n${name}: ${passed} of ${steps} passed${faults.length ? `, ${faults.length} known faults` : ""}${failures.length ? `, ${failures.length} FAILED` : ""} in ${Math.round((Date.now() - began) / 1000)} s`);
    process.exit(failures.length ? 1 : 0);
  };
  return { ok, done, failed: () => failures.length };
}

// ---- working files
const made = [];
/** A new empty folder for a check's files, removed when the process ends. */
export const workdir = (name) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), `slidekit-${name}-`)); made.push(dir); return dir; };
process.on("exit", () => { for (const dir of made) fs.rmSync(dir, { recursive: true, force: true }); });

// ---- the static host
const free = (port) => new Promise((done) => { const s = net.createServer(); s.once("error", () => done(false)); s.listen(port, "127.0.0.1", () => s.close(() => done(true))); });
/** A port nobody listens on: the first of 8960–8989, else one the system gives. */
export async function freePort() {
  for (let port = 8960; port <= 8989; port++) if (await free(port)) return port;
  return new Promise((done) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => done(port)); }); });
}
const stops = [];
process.on("exit", () => { for (const stop of stops) stop(); });
/** tests/server/static.mjs on a free port, the tool at /tool/. → {port, BASE, stop} */
export async function serve() {
  const port = await freePort(), BASE = `http://127.0.0.1:${port}/tool/`;
  const child = spawn(process.execPath, [path.join(REPO, "tests", "server", "static.mjs"), String(port), "/tool/"], { cwd: REPO, stdio: "ignore" });
  const stop = () => { try { child.kill(); } catch (e) {} };
  stops.push(stop);
  for (let i = 0; i < 100; i++) { try { if ((await fetch(BASE + "sw.js")).ok) return { port, BASE, stop }; } catch (e) {} await sleep(100); }
  stop();
  throw new Error("the static host did not start on " + port);
}

// ---- the stand-in for GitHub (tests/server/github-mock.mjs); made-up keys only
export const key = (word, end) => `github_pat_${word}_${"0".repeat(30 - word.length)}${end}`;
export const genv = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "Old", GIT_AUTHOR_EMAIL: "old@example.org", GIT_COMMITTER_NAME: "Old", GIT_COMMITTER_EMAIL: "old@example.org" };
export const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], { env: genv, stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
/** How many versions the bare repository's main has ("0" for none). */
export const commits = (dir) => { try { return git(dir, "rev-list", "--count", "main"); } catch (e) { return "0"; } };
/** An empty bare repository <root>/<owner>/<name>.git, as github.com/<owner>/<name>. */
export const bare = async (root, owner, name) => { const dir = path.join(root, owner, name + ".git"); fs.mkdirSync(path.dirname(dir), { recursive: true }); execFileSync("git", ["init", "-q", "--bare", "-b", "main", dir], { env: genv }); await sleep(30); return dir; };
/** The stand-in on a port of its own: options as github-mock.mjs's start() (root, token, users, people). */
export async function standIn(options) { const { start } = await import("../server/github-mock.mjs"); return start({ port: await freePort(), ...options }); }
/** Tells the page's service worker to ask `api` in place of GitHub; → the address it now asks. */
export async function point(page, api, signin = false) {
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 });
  return page.evaluate(([api, signin]) => new Promise((done) => { const c = new MessageChannel(); c.port1.onmessage = (e) => done(e.data.api); navigator.serviceWorker.controller.postMessage({ type: "slide-deck:github-api", api, signin }, [c.port2]); setTimeout(() => done("no answer"), 5000); }), [api, signin]);
}

// ---- what is watched
// Faults of the app that any check can meet by chance (not of one step): seen, they are printed and counted as known
// faults in the check's last line. Take one out when the app is mended.
const APP_FAULTS = [
  { is: /^500 \/api\/presentations :: .*reading 'matchAll'/s, why: "deck.library() (app/server/deck-read.js) keeps the shared index across awaits; a scan begun by another request meanwhile replaces its texts, and a slide that moved is undefined" },
];
const seen = [], held = [];
/** Waits for what is still being read of the answers watched (call before looking at `bad`). */
export const settled = () => Promise.all(held);
const OUTSIDE = /^https:\/\/(www\.)?(github\.com|youtube\.com|youtube-nocookie\.com|i\.ytimg\.com|example\.org)\//;
/**
 * Watches a context: console errors and page errors into `errors`, answers of 400 or more into `bad`. The agreed
 * exceptions: 410 (a slide picture not drawn yet: the page draws it), requests to other sites (cut off here), and
 * what `allow(status, url)` accepts. Other sites are never reached.
 */
export async function watch(ctx, BASE, { errors = [], bad = [], allow = () => false } = {}) {
  await ctx.route(OUTSIDE, (route) => route.abort());
  const one = (page) => {
    page.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED|github\.com|youtube|ytimg|example\.org|status of 410/.test(m.text())) errors.push(`${page.url().replace(BASE, "/")} :: ${m.text().slice(0, 300)}`); });
    page.on("pageerror", (e) => errors.push(`${page.url().replace(BASE, "/")} :: pageerror: ${String(e).slice(0, 300)} ${(e.stack || "").split("\n").slice(1, 3).join(" | ")}`));
  };
  ctx.pages().forEach(one); ctx.on("page", one);
  ctx.on("response", (r) => {
    if (r.status() < 400 || r.status() === 410 || allow(r.status(), r.url())) return;
    const line = r.status() + " " + r.url().replace(BASE, "/");
    if (r.status() < 500) { bad.push(line); return; }
    // (what the tool says broke goes with a 500: the first place to look. One 500 is a fault of the app that is
    // known and comes and goes, APP_FAULTS below: it is counted apart, with its console line, and fails no check.)
    held.push(r.text().then((said) => said, () => "").then((said) => {
      const fault = APP_FAULTS.find((f) => f.is.test(line + " :: " + said));
      if (!fault) { bad.push(line + " :: " + said.slice(0, 400)); return; }
      seen.push(`${line}: ${fault.why}`);
      const at = errors.findIndex((e) => /status of 500/.test(e));
      if (at >= 0) errors.splice(at, 1);
    }));
  });
  return { errors, bad };
}

// ---- Chromium
const browsers = [];
process.on("exit", () => { for (const b of browsers) { try { b.process() && b.process().kill(); } catch (e) {} } });
export async function launch() { const browser = await chromium.launch({ args: ["--no-proxy-server"] }); browsers.push(browser); return browser; }

/** The first screen's "Start on this device only" → Create library; the library page is there afterwards. */
export async function startHere(page, BASE) {
  await page.goto(BASE); await page.waitForSelector(".first-run", { timeout: 60000 });
  await page.getByRole("button", { name: "Start on this device only" }).click();
  await page.getByRole("button", { name: "Create library" }).click();
  await page.waitForSelector(".lib-tab", { timeout: 90000 }); await page.waitForLoadState("networkidle").catch(() => {});
}

const filesOf = (dir, rel = "") => fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e) => e.name === ".git" ? [] : e.isDirectory() ? filesOf(dir, rel + e.name + "/") : [rel + e.name]);

/**
 * The usual start: the host, Chromium, one context (desktop unless `options` say otherwise), one page with a new
 * library on this device only. `source`: a folder whose files become the library's (a fixture), or "tutorial"
 * for the tool's own example, or nothing for the empty library.
 * → {BASE, page, ctx, browser, errors, bad, post, get, write, read, close}
 */
export async function setup(source, options = {}, { allow } = {}) {
  const { BASE, stop } = await serve();
  const browser = await launch();
  const ctx = await browser.newContext({ ...VIEW.desktop, deviceScaleFactor: 1, colorScheme: "light", ...options });
  const { errors, bad } = await watch(ctx, BASE, { allow });
  const page = await ctx.newPage();
  await startHere(page, BASE); await sleep(1500);
  const post = (address, body) => page.evaluate(async ([a, b]) => { const r = await fetch("/tool" + a, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) }); const t = await r.text(); try { return { status: r.status, json: JSON.parse(t) }; } catch (e) { return { status: r.status, text: t }; } }, [address, body]);
  const get = (address) => page.evaluate(async (a) => { const r = await fetch("/tool" + a, { cache: "no-store" }); const t = await r.text(); try { return JSON.parse(t); } catch (e) { return t; } }, address);
  // Files written into the library's folder in the browser's storage ({path: text or Buffer}).
  const write = async (files) => {
    const sent = Object.entries(files).map(([p, v]) => [p, Buffer.from(v).toString("base64")]);
    for (let i = 0; i < sent.length; i += 40) await page.evaluate(async (part) => {
      const top = await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle("slide-deck")).getDirectoryHandle("lib")).getDirectoryHandle("slides");
      for (const [p, b64] of part) {
        const names = p.split("/"); let dir = top;
        for (const n of names.slice(0, -1)) dir = await dir.getDirectoryHandle(n, { create: true });
        const w = await (await dir.getFileHandle(names[names.length - 1], { create: true })).createWritable();
        await w.write(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))); await w.close();
      }
    }, sent.slice(i, i + 40));
  };
  const read = (p) => page.evaluate(async (p) => { let dir = await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle("slide-deck")).getDirectoryHandle("lib")).getDirectoryHandle("slides"); const names = p.split("/"); try { for (const n of names.slice(0, -1)) dir = await dir.getDirectoryHandle(n); return await (await (await dir.getFileHandle(names[names.length - 1])).getFile()).text(); } catch (e) { return null; } }, p);
  if (source === "tutorial") await post("/api/tutorial", {});
  else if (source) {
    await write(Object.fromEntries(filesOf(source).map((f) => [f, fs.readFileSync(path.join(source, f))])));
    // (the server reads the folder again when something is made through it: one slide made so)
    await write({ "slides/zz-wake/slide.html": '<section id="zz-wake"></section>\n' });
    await post("/api/new-slide", { slide: "" });
    await page.reload(); await page.waitForSelector(".lib-tab", { timeout: 60000 });
  }
  const close = async () => { await browser.close().catch(() => {}); stop(); };
  return { BASE, page, ctx, browser, errors, bad, post, get, write, read, close };
}
