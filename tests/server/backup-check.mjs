#!/usr/bin/env node
// "Back up to GitHub" (app/core/backup.js; the server's part: github.repos, github.look, GET /api/github/repos,
// POST /api/github/token {"check": true}, sync.brief's repo and synced), tried without GitHub: devices (each a
// process with the browser backend over its own folders, borrow-check.mjs's) and the stand-in
// tests/server/github-mock.mjs with keys that reach no repository, one, three, and one that may not list.
//   node tests/server/backup-check.mjs [folder for its files (default: a temporary one)] [--keep]
// The first backup into an empty repository and into one that already has files are held against real git
// (`git fsck --strict`, the logs, the files). Then "Sign in with GitHub" (github.app, signin_app, the renewal, POST
// /api/github/signin) against the stand-in's sign-in pages and exchange: the access kept as kind "app", the
// repositories through the installations, an access token that ended renewed once (also for two calls at once), a
// refresh token that is dead signing the device out in plain words, a backup with the sign-in. Exit 1 when a step fails.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fork, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { seed } from "./borrow-check.mjs";
import { start } from "./github-mock.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)), DEVICE = path.join(HERE, "borrow-check.mjs");
const key = (word, end) => `github_pat_${word}_${"0".repeat(30 - word.length)}${end}`;
const NONE = key("none", "NNNN"), ONE = key("one", "ONE1"), THREE = key("three", "THR3"), NOLIST = key("nolist", "NOLI"), READER = key("reader", "READ"), WRONG = key("wrong", "WRNG");

const args = process.argv.slice(2), keep = args.includes("--keep");
const W = path.resolve(args.find((a) => !a.startsWith("--")) || fs.mkdtempSync(path.join(os.tmpdir(), "backup-check-")));
fs.rmSync(W, { recursive: true, force: true });
fs.mkdirSync(path.join(W, "remote", "acme"), { recursive: true });
const genv = { ...process.env, HOME: W, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "Real Git", GIT_AUTHOR_EMAIL: "real@example.org", GIT_COMMITTER_NAME: "Real Git", GIT_COMMITTER_EMAIL: "real@example.org" };
const git = (dir, ...a) => execFileSync("git", ["-C", dir, ...a], { env: genv, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 }).toString();
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
// The repositories, oldest first: other (no key of this check reaches it but the first), old-talks (it has files of
// its own), notes and slides (empty; slides the newest).
const bare = async (name) => { const dir = path.join(W, "remote", "acme", name + ".git"); execFileSync("git", ["init", "-q", "--bare", "-b", "main", dir], { env: genv }); await sleep(30); return dir; };
const OTHER = await bare("other"), OLD = await bare("old-talks"), NOTES = await bare("notes"), SLIDES = await bare("slides");
{
  const work = path.join(W, "work-old");
  execFileSync("git", ["init", "-q", "-b", "main", work], { env: genv });
  fs.writeFileSync(path.join(work, "README.md"), "# Old talks\n\nMade on GitHub before the library was.\n");
  git(work, "add", "-A"); git(work, "commit", "-q", "-m", "Initial commit"); git(work, "push", "-q", OLD, "main");
}
const mock = await start({ root: path.join(W, "remote"), token: key("owner", "OWNR"), users: {
  [NONE]: { login: "ada", id: 7, name: "Ada Lovelace", repos: [] },
  [ONE]: { login: "ada", id: 7, name: "Ada Lovelace", repos: ["acme/slides"] },
  [THREE]: { login: "ada", id: 7, name: "Ada Lovelace", repos: ["acme/slides", "acme/old-talks", "acme/notes"] },
  [NOLIST]: { login: "ada", id: 7, name: "Ada Lovelace", repos: ["acme/notes"], list: false },
  [READER]: { login: "bea", id: 8, name: null, repos: ["acme/old-talks"], push: false } },
  // (who can sign in with GitHub: Cy has let the app use nothing yet)
  people: { cy: { login: "cy", id: 21, name: "Cy Twombly", installs: [] } } });

let failed = 0, steps = 0;
const ok = (what, good, more = "") => { steps++; if (!good) failed++; console.log(`${good ? "ok  " : "FAIL"} ${what}${more && !good ? "\n       " + String(more).slice(0, 1800) : ""}`); return good; };
const devices = [];
const device = async (name, who) => {
  const dir = path.join(W, name);
  for (const f of ["config", "data", "lib"]) fs.mkdirSync(path.join(dir, f), { recursive: true });
  seed(path.join(dir, "lib"));
  const child = fork(DEVICE, ["--device", dir, mock.url, who, "main"], { env: { ...process.env, TZ: "Europe/Stockholm" }, stdio: ["ignore", "inherit", "inherit", "ipc"] });
  const waiting = new Map();
  let n = 0;
  await new Promise((done) => child.once("message", done));
  child.on("message", (m) => { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w.fail(new Error(m.error)); else w.done(m.value); });
  const ask = (m) => new Promise((done, fail) => { const id = ++n; waiting.set(id, { done, fail }); child.send({ ...m, id }); });
  const d = { name, dir, child, lib: path.join(dir, "lib"), raw: (method, p, body) => ask({ method, path: p, body }),
    get: async (p) => (await ask({ method: "GET", path: p })).json, post: async (p, body) => (await ask({ method: "POST", path: p, body: body || {} })).json,
    js: (code, arg) => ask({ js: String(code), arg }) };
  await d.js(async (S) => { for (const a of [["init", "--quiet", "--initial-branch=main"], ["add", "-A"], ["commit", "--quiet", "-m", "library: created"]]) { const r = await S.git.run("/lib/main", ...a); if (!r[0]) throw new Error(a + r[1]); } });
  devices.push(d);
  return d;
};
// (2026-12-30: accounts. A pasted key is one more account; these steps were written for one access at a time, so
// `only` makes the key the device's only account, and `listed` reads the one group of GET /api/github/repos:
// {account, repos, more, …} with saved, user, login and kind of its account beside them.)
const only = async (d, token) => { for (const x of (await d.get("/api/accounts")).accounts) await d.post("/api/accounts/remove", { id: x.id }); return d.post("/api/github/token", { token, check: true }); };
const flat = (g) => ({ ...g, saved: !!(g.account && g.account.saved), user: g.account ? g.account.name : "", login: g.account ? g.account.login : "", kind: g.account ? g.account.kind : "" });
const listed = async (d, get = d.get) => { const all = (await get("/api/github/repos")).accounts; return all.length ? { ...flat(all[all.length - 1]), groups: all.length } : { saved: false, repos: null, groups: 0 }; };
const fsck = (dir) => { try { git(dir, "fsck", "--strict", "--no-dangling"); return ""; } catch (e) { return (e.stderr || e).toString(); } };
const J = JSON.stringify;

try {
  const A = await device("a", "Ada Lovelace");
  // ---- before a key, and a key GitHub does not accept
  let a = await listed(A);
  ok("no account: the route says so, and asks GitHub nothing", a.groups === 0 && !(await A.get("/api/accounts")).accounts.length && !Object.keys(mock.stats()).length, J(a));
  let r = await A.raw("POST", "/api/github/token", { token: WRONG, check: true });
  ok("a wrong key says so in words, is not kept, and is no answer of 400 or more", r.status === 200 && r.json.refused === 401 && /wrong, or it has expired/.test(r.json.problem) && r.json.saved === false && (await A.get("/api/github/token")).saved === false && !J(r.json).includes(WRONG), J(r.json));
  a = await A.post("/api/github/token", { token: "short", check: true });
  ok("something that is no key at all is refused in words", /does not look like a GitHub key/.test(a.error), J(a));

  // ---- a key that reaches no repository
  a = await only(A, NONE);
  ok("a good key is saved: its end and whose it is", a.saved === true && a.ending === "NNNN" && a.user === "Ada Lovelace" && !a.problem, J(a));
  a = await listed(A);
  ok("a key reaching 0 repositories: an empty list, and who is signed in", a.saved === true && Array.isArray(a.repos) && a.repos.length === 0 && a.user === "Ada Lovelace" && a.login === "ada", J(a));
  r = await A.raw("POST", "/api/github/token", { token: WRONG, check: true });
  ok("a wrong key pasted over a good one: the good one stays", r.json.refused === 401 && (await A.get("/api/github/token")).ending === "NNNN", J(r.json));

  // ---- one, three, a refused list, a key that may only read
  await only(A, ONE);
  a = await listed(A);
  ok("a key reaching 1 repository: that one, empty, writable", a.repos.length === 1 && a.repos[0].name === "acme/slides" && a.repos[0].short === "slides" && a.repos[0].empty === true && a.repos[0].push === true && a.repos[0].private === true && a.more === false, J(a));
  a = await A.get("/api/github/repos?repo=acme/slides");
  ok("that repository looked at: empty, and the key may write", a.repo && a.repo.name === "acme/slides" && a.repo.empty === true && a.repo.push === true, J(a));
  a = await A.get("/api/github/repos?repo=acme/other");
  ok("a repository the key does not cover: said with what it needs, no answer of 400 or more", a.fatal === true && a.refused === 404 && /acme\/other/.test(a.problem) && /Contents: Read and write/.test(a.problem), J(a));
  await only(A, THREE);
  a = await listed(A);
  ok("a key reaching 3 repositories: all three, newest first, the one with files told from the empty ones", J(a.repos.map((x) => [x.name, x.empty])) === J([["acme/slides", true], ["acme/notes", true], ["acme/old-talks", false]]), J(a));
  a = await A.get("/api/github/repos?repo=acme/old-talks");
  ok("the repository that has files: not empty", a.repo.empty === false && a.repo.push === true, J(a));
  await only(A, NOLIST);
  a = await listed(A);
  ok("the list refused (403): no list and no failure, for the page to ask for an address", a.saved === true && a.repos === null && a.refused === 403 && !a.fatal && a.user === "Ada Lovelace", J(a));
  a = await A.get("/api/github/repos?repo=acme/notes");
  ok("with such a key a typed address is still looked at", a.repo && a.repo.empty === true && a.repo.push === true, J(a));
  await only(A, READER);
  a = await listed(A);
  ok("a key that may only read: its repository is listed as not writable (and a login stands in for no name)", a.repos.length === 1 && a.repos[0].push === false && a.user === "bea", J(a));
  mock.set({ fail: "401" });
  a = await listed(A);
  ok("a saved key that has expired: said, as a wrong key", a.fatal === true && a.refused === 401 && /wrong, or it has expired/.test(a.problem), J(a));
  mock.set({ fail: "" });
  await A.js(async (S) => { S.env.GITHUB_API = "http://127.0.0.1:9"; });
  a = await listed(A);
  ok("offline: said as offline", a.fatal === true && a.refused === 0 && /offline/.test(a.problem), J(a));
  await A.js(async (S, api) => { S.env.GITHUB_API = api; }, mock.url);

  // ---- the first backup, into an empty repository
  await only(A, ONE);
  a = await A.get("/api/sync/brief");
  ok("before: on this device only", a.upstream === false, J(a));
  a = await A.post("/api/sync/upstream", { url: "acme/slides" });
  ok("the first backup into the empty repository works", a.ok === true && a.status.upstream === "origin/main" && a.status.url === "https://github.com/acme/slides", J(a).slice(0, 600));
  const mine = git(A.lib, "log", "--format=%H").trim(), theirs = git(SLIDES, "log", "--format=%H", "main").trim();
  ok("the mock's repository holds the library's commits, and only them", mine === theirs && mine.split("\n").length >= 1 && !fs.existsSync(path.join(A.lib, ".slide-deck-first-sync")), `${mine}\n--\n${theirs}`);
  ok("real git finds both repositories whole (fsck --strict)", !fsck(SLIDES) && !fsck(A.lib), fsck(SLIDES) + fsck(A.lib));
  const clone = path.join(W, "clone-slides");
  execFileSync("git", ["clone", "-q", SLIDES, clone], { env: genv });
  ok("a clone made by real git has the library's files", fs.readFileSync(path.join(clone, "slides/course/amber-finch/slide.html"), "utf8") === fs.readFileSync(path.join(A.lib, "slides/course/amber-finch/slide.html"), "utf8") && fs.existsSync(path.join(clone, "presentations/course/presentation.json")));
  a = await A.get("/api/sync/brief");
  ok("afterwards the brief names the repository and when", a.upstream === true && a.repo === "acme/slides" && a.ahead === 0 && a.synced > Date.now() / 1000 - 120 && a.problem === "", J(a));
  a = await A.get("/api/github/repos?repo=acme/slides");
  ok("and the repository is no longer empty", a.repo.empty === false, J(a));

  // ---- the first backup into a repository that already has files: joined, nothing lost on either side
  const B = await device("b", "Ada Lovelace");
  await B.post("/api/github/token", { token: THREE, check: true });
  const before = git(OLD, "rev-parse", "main").trim(), had = git(B.lib, "rev-parse", "HEAD").trim();
  a = await B.post("/api/sync/upstream", { url: "https://github.com/acme/old-talks" });
  ok("a repository that already has files: the backup works", a.ok === true, J(a).slice(0, 600));
  const tip = git(OLD, "rev-parse", "main").trim();
  ok("the two are joined by a merge: GitHub's commit and the library's are both in the history, on both sides",
    git(OLD, "merge-base", "--is-ancestor", before, tip) === "" && git(OLD, "merge-base", "--is-ancestor", had, tip) === "" && git(B.lib, "rev-parse", "HEAD").trim() === tip && git(OLD, "rev-list", "--merges", "--count", tip).trim() === "1");
  ok("nothing is lost: the library has GitHub's file, GitHub has the library's", fs.existsSync(path.join(B.lib, "README.md")) && git(OLD, "ls-tree", "-r", "--name-only", tip).split("\n").includes("slides/course/amber-finch/slide.html") && git(OLD, "ls-tree", "-r", "--name-only", tip).split("\n").includes("README.md"));
  ok("real git finds both whole, and the library clean", !fsck(OLD) && !fsck(B.lib) && !git(B.lib, "status", "--porcelain").trim(), fsck(OLD) + fsck(B.lib) + git(B.lib, "status", "--porcelain"));

  // ---- a key that may not write: the first backup is refused in words, and nothing is half set
  const C = await device("c", "Bea");
  await C.post("/api/github/token", { token: READER, check: true });
  a = await C.post("/api/sync/upstream", { url: "acme/old-talks" });
  ok("no permission to write (403): said with what the key needs", a.ok === false && /did not let this key write to acme\/old-talks/.test(a.error) && /Contents: Read and write/.test(a.error), J(a).slice(0, 500));
  a = await C.post("/api/sync/upstream", { url: "acme/nothing-here" });
  ok("a repository that is not there: said", a.ok === false && /no repository acme\/nothing-here/.test(a.error), J(a).slice(0, 400));

  // ================================================================ Sign in with GitHub
  const APP1 = await bare("app-one"), APP2 = await bare("app-two"), APP3 = await bare("app-three");
  a = await A.get("/api/github/token");
  ok("where the tool is not served at the app's callback, no sign-in is offered", a.signin === undefined, J(a));
  const D = await device("d", "Someone Else");
  await D.js(async (S) => { S.env.GITHUB_SIGNIN = "1"; });
  const seen = [];  // (every answer of a route, to look for a token in)
  const dget = async (p) => { const x = await D.get(p); seen.push(J(x)); return x; }, dpost = async (p, b) => { const x = await D.post(p, b); seen.push(J(x)); return x; };
  a = await dget("/api/github/token");
  ok("with the stand-in: the sign-in is offered, with GitHub's page, the app's id and its page for choosing repositories", a.signin && a.signin.authorize === mock.url + "/login/oauth/authorize" && a.signin.client_id === "Iv23libsH496ggKpmhHL" && a.signin.install === mock.url + "/apps/slidekit-serverless/installations/new" && a.saved === false, J(a));
  r = await D.raw("POST", "/api/github/signin", { code: "code_that_was_never_given" });
  ok("a code GitHub does not take (answered 200 with an error): said, nothing kept, no answer of 400 or more", r.status === 200 && r.json.saved === false && r.json.refused === 401 && /did not finish the sign-in/.test(r.json.problem), J(r.json));
  a = await dpost("/api/github/signin", { code: mock.code("cy") });
  const file = () => JSON.parse(fs.readFileSync(path.join(D.dir, "config", "accounts.json"), "utf8")).accounts.find((x) => x.kind === "app") || {};
  ok("signing in keeps the access as kind app, with the account, and tells no ending", a.saved === true && a.kind === "app" && a.user === "Cy Twombly" && a.login === "cy" && a.ending === "" && !a.problem
    && file().kind === "app" && /^ghu_/.test(file().token) && /^ghr_/.test(file().refresh) && file().expires > Date.now() / 1000 + 28000 && file().login === "cy" && a.already === false && /^a[0-9a-f]{12}$/.test(a.id), J(a));
  a = await listed(D, dget);
  ok("signed in, nothing chosen yet: no repositories", a.saved === true && a.kind === "app" && Array.isArray(a.repos) && a.repos.length === 0 && a.user === "Cy Twombly", J(a));
  mock.people.cy.installs.push({ id: 9001, repos: ["acme/app-one"] });
  a = await listed(D, dget);
  ok("one repository the app may use: listed through the installation", a.repos.length === 1 && a.repos[0].name === "acme/app-one" && a.repos[0].empty === true && a.repos[0].push === true, J(a));
  mock.people.cy.installs.push({ id: 9002, repos: ["acme/app-two", "acme/app-three"] });
  a = await listed(D, dget);
  ok("three, over two installations", J(a.repos.map((x) => x.name).sort()) === J(["acme/app-one", "acme/app-three", "acme/app-two"]), J(a));
  r = await D.raw("POST", "/api/github/token/reveal", { reveal: true });
  ok("a sign-in is not handed to another device", r.status === 404 && /sign in with GitHub there/.test(r.json.error), J(r.json));
  // ---- the access token ends: renewed once, the call made again
  let asked = mock.exchanges(), was = file();
  mock.expire();
  a = await listed(D, dget);
  ok("an access token GitHub no longer takes: renewed once, and the call succeeds", a.repos && a.repos.length === 3 && mock.exchanges() === asked + 1 && file().token !== was.token && file().refresh !== was.refresh && file().login === "cy", J(a) + mock.exchanges());
  asked = mock.exchanges();
  mock.expire();
  const both = await Promise.all([listed(D, dget), dget("/api/github/repos?repo=acme/app-two"), dget("/api/github/repos?repo=acme/app-one")]);
  ok("three calls at once with a dead access token: one renewal, all three succeed", both[0].repos && both[0].repos.length === 3 && both[1].repo && both[2].repo && mock.exchanges() === asked + 1, J(both) + (mock.exchanges() - asked));
  // (known here to end within five minutes: renewed before the call, GitHub never sees the old one)
  mock.set({ expires_in: 120 });
  await dpost("/api/github/signin", { code: mock.code("cy") });
  mock.set({ expires_in: 28800 });
  asked = mock.exchanges();
  const before401 = (mock.stats()["GET /"] || 0);
  a = await dget("/api/github/repos?repo=acme/app-one");
  ok("an access token that ends within five minutes is renewed before the call", a.repo && a.repo.empty === true && mock.exchanges() === asked + 1 && file().expires > Date.now() / 1000 + 28000, J(a));
  // ---- a backup with the sign-in
  a = await dpost("/api/sync/upstream", { url: "acme/app-one" });
  ok("the first backup with a sign-in works", a.ok === true, J(a).slice(0, 500));
  ok("the stand-in's repository holds the library's commits (real git: fsck clean)", git(D.lib, "log", "--format=%H").trim() === git(APP1, "log", "--format=%H", "main").trim() && !fsck(APP1) && !fsck(D.lib), fsck(APP1));
  a = await D.js(async (S) => [(await S.git.exec(S.deck.HOME, "config", "user.name")).stdout.trim(), (await S.git.exec(S.deck.HOME, "config", "user.email")).stdout.trim()]);
  ok("the history is written in the account's name from now on", a[0] === "Cy Twombly" && a[1] === "21+cy@users.noreply.github.com", J(a));
  // ---- the refresh token is dead: signed out, said plainly, not tried again and again
  mock.expire(); mock.forget();
  asked = mock.exchanges();
  a = await dpost("/api/sync/now", {});
  ok("a sign-in that cannot be renewed: sync says Signed out of GitHub: sign in again", a.ok === false && /Signed out of GitHub: sign in again/.test(a.error), J(a).slice(0, 400));
  a = await dget("/api/github/token");
  const b2 = await dget("/api/sync/brief"), again = await dpost("/api/sync/now", {});
  ok("the device is signed out: no access kept, the name still known, the brief says so, and the exchange is not asked again", a.saved === false && a.signed_out === true && a.name === "Cy Twombly" && b2.signed_out === true && b2.upstream === true
    && /Signed out of GitHub/.test(again.error) && mock.exchanges() === asked + 1 && file().token === undefined && file().refresh === undefined, J([a, b2, again, mock.exchanges() - asked]));
  a = await listed(D, dget);
  ok("the repositories' route says signed out too", a.saved === false && a.signed_out === true, J(a));
  a = await dpost("/api/github/signin", { code: mock.code("cy") });
  const sent = await dpost("/api/sync/now", {});
  ok("signing in again: syncing works again", a.saved === true && a.signed_out === false && sent.ok === true && (await dget("/api/sync/brief")).signed_out === false, J([a, sent]));
  ok("no answer of a route held a token", seen.length > 15 && !seen.some((x) => /gh[ur]_mock/.test(x)), seen.find((x) => /gh[ur]_mock/.test(x)));
  // ---- a key pasted over a sign-in, and a wrong key leaving the sign-in as it was
  r = await D.raw("POST", "/api/github/token", { token: WRONG, check: true });
  ok("a wrong key pasted on a signed-in device: the sign-in stays", r.json.refused === 401 && file().kind === "app" && (await dget("/api/github/token")).kind === "app", J(r.json));
  a = await dpost("/api/github/token", { token: THREE, check: true });
  ok("a good key is one more account: the sign-in stays beside it", a.saved === true && a.kind === "key" && a.ending === "THR3" && file().kind === "app" && /^ghr_/.test(file().refresh) && (await dget("/api/accounts")).accounts.length === 2, J(a));

  // ================================================================ accounts (2026-12-30)
  let list = (await dget("/api/accounts")).accounts;
  const cy = list.find((x) => x.kind === "app"), ada = list.find((x) => x.kind === "key");
  ok("GET /api/accounts: both, with service, host, kind, login, name, a key's ending, and no token", cy && ada && cy.service === "github" && cy.host === "github.com" && cy.label === "GitHub" && cy.login === "cy" && cy.ending === "" && ada.login === "ada" && ada.name === "Ada Lovelace" && ada.ending === "THR3"
    && cy.can.manage === true && ada.can.another_device === true && !/github_pat|gh[ur]_/.test(J(list)), J(list));
  a = await dpost("/api/github/token", { token: THREE, check: true });
  ok("the same key pasted again: the same account, said as already here", a.id === ada.id && a.already === true && (await dget("/api/accounts")).accounts.length === 2, J(a));
  a = await dpost("/api/github/signin", { code: mock.code("cy") });
  ok("the same person signing in again: the same account, said as already connected", a.id === cy.id && a.already === true && (await dget("/api/accounts")).accounts.length === 2, J(a));
  a = await dget("/api/github/repos");
  ok("the repositories by account: one group each, in the accounts' order", a.accounts.length === 2 && a.accounts[0].account.id === cy.id && a.accounts[0].repos.length === 3 && a.accounts[1].account.id === ada.id && J(a.accounts[1].repos.map((x) => x.name).sort()) === J(["acme/notes", "acme/old-talks", "acme/slides"]), J(a).slice(0, 900));
  a = await dget("/api/github/repos?account=" + ada.id);
  ok("?account names one: that group alone", a.account.id === ada.id && a.repos.length === 3 && a.accounts === undefined, J(a).slice(0, 400));
  a = await dget("/api/sync/brief");
  ok("the library's brief says which account it syncs through", a.account === cy.id && a.as === "cy" && a.gone === false && a.accounts === 2, J(a));
  a = [await dget("/api/github/repos?repo=acme/slides&library=1"), await dget("/api/github/repos?repo=acme/notes&library=1&account=" + ada.id)];
  ok("whether a repository holds a library: one question each (acme/slides does, the empty acme/notes does not)", a[0].library === true && a[1].library === false, J(a));
  // (a second library on the device, backed up with no account named: only Ada's key reaches acme/notes, so it is hers)
  await dpost("/api/libraries/new", { name: "second" });
  a = await dpost("/api/sync/upstream", { url: "acme/notes" });
  let known = (await dget("/api/libraries")).libraries;
  ok("a backup with no account named: the one account that reaches the repository is found and recorded", a.ok === true && known.find((l) => l.name === "second").as === "ada" && known.find((l) => l.name === "main").as === "cy", J(a).slice(0, 300) + J(known.map((l) => [l.name, l.as])));
  ok("each library was sent as its own account", mock.writes().filter((w) => w.repo === "acme/notes").every((w) => w.login === "ada") && mock.writes().some((w) => w.repo === "acme/notes") && mock.writes().filter((w) => w.repo === "acme/app-one").every((w) => w.login === "cy"), J(mock.writes().slice(-6)));
  a = await dpost("/api/accounts/use", { account: cy.id });
  const moved = await dget("/api/sync/brief");
  await dpost("/api/accounts/use", { account: ada.id });
  ok("Use another account: the library records it", a.account.id === cy.id && moved.as === "cy" && (await dget("/api/sync/brief")).as === "ada", J([a, moved]));
  // ---- one account leaves the device: its library says so and is not synced as the other; the other's still is
  a = await dpost("/api/accounts/remove", { id: cy.id });
  ok("an account removed: gone from the list, the other stays", a.removed === true && a.accounts.length === 1 && a.accounts[0].id === ada.id, J(a));
  a = await dpost("/api/sync/now", {});
  ok("the library of the account that stayed still syncs", a.ok === true, J(a).slice(0, 300));
  await dpost("/api/libraries/open", { path: "/lib/main" });
  a = [await dpost("/api/sync/now", {}), await dget("/api/sync/brief")];
  ok("the library of the removed account says it needs connecting again, and is not sent as another", a[0].ok === false && /no longer on this device/.test(a[0].error) && a[1].gone === true && a[1].upstream === true && a[1].account === "", J(a).slice(0, 500));
  // ---- a device from before accounts: /config/github.json becomes the first account
  const E = await device("e", "Ada Lovelace");
  fs.writeFileSync(path.join(E.dir, "config", "github.json"), J({ token: ONE, user: { login: "ada", id: 7, name: "Ada Lovelace" } }));
  a = (await E.get("/api/accounts")).accounts;
  ok("the one access of before is the first account, and the old file is gone", a.length === 1 && a[0].kind === "key" && a[0].login === "ada" && a[0].ending === "ONE1" && a[0].saved === true && !fs.existsSync(path.join(E.dir, "config", "github.json")) && fs.existsSync(path.join(E.dir, "config", "accounts.json")), J(a));
  a = await E.get("/api/github/token");
  ok("GET /api/github/token still describes it, for the pages that ask that way", a.saved === true && a.ending === "ONE1" && a.kind === "key" && a.accounts === 1, J(a));
} catch (e) { ok("the check ran to its end", false, e && e.stack || e); }
for (const d of devices) d.child.kill();
await mock.close();
if (!keep && !args.find((a) => !a.startsWith("--"))) fs.rmSync(W, { recursive: true, force: true });
console.log(`\n${steps - failed} of ${steps} passed${failed ? `, ${failed} FAILED` : ""}`);
process.exit(failed ? 1 : 0);
