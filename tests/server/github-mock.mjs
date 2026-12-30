#!/usr/bin/env node
// A stand-in for GitHub's REST API, for the checks of app/server/github.js: the addresses that file asks, answered
// from real bare git repositories by the real git program, so that what the browser backend sends and gets is
// held against git itself (ids, fast-forwards, an empty repository).
//   node tests/server/github-mock.mjs <port> <folder> [token]
// <folder>/<owner>/<repo>.git is the repository github.com/<owner>/<repo> (make one with `git init --bare -b main`).
// Every request needs "Authorization: Bearer <token>" (default: mock-token-0000). Addresses of the mock's own:
//   POST /_mock/set   {"fail": "" | "401" | "403" | "readonly" | "limit" | "slow", "truncate": 0, "wait": 2}
//   GET  /_mock/stats how many requests of each kind came since the last /_mock/set {"reset": true}
// In a program: const mock = await start({ port, root, token }); mock.set({...}); mock.stats; mock.close().
//
// It follows GitHub's documented shapes and statuses. Where the real API's behaviour is not documented and could
// not be tried without writing to a real repository, this file takes the plain reading, marked "UNVERIFIED" below:
// the mock is no proof of those.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const GIT = fs.existsSync("/usr/bin/git") ? "/usr/bin/git" : "git";
const HEX = /^[0-9a-f]{40}$/;

// `users`: more tokens, each an account of its own: {"<token>": {login, id, name, push}}; `push: false` is an
// account that may read the repositories and not write to them (GET /repos/o/r says permissions.push false, a write
// is 403). GET /user says whose token it is (the first token's account is "mock-user", id 1, which may push).
// `repos: ["owner/name", …]`: the only repositories that token reaches, as a fine-grained token given "Only select
// repositories" (any other is 404 to it; without `repos`, every repository under <folder>). `list: false`: GET
// /user/repos is refused (403) for that token. GET /user/repos lists what the token reaches, newest first, in
// GitHub's shape (full_name, name, owner.login, private, size: 0 for an empty one, permissions, created_at).
// UNVERIFIED against the real API: that a fine-grained token limited to selected repositories is listed exactly
// those, and that each entry carries "permissions" for such a token.
//
// "Sign in with GitHub" (a GitHub App's user tokens), stood in for too. `people: {ada: {login, id, name, installs:
// [{id, repos: ["owner/name", …]}]}}` are the accounts that can sign in; mock.set({person: "ada"}) says who sits at
// the browser. The stand-ins:
//   GET  /login/oauth/authorize?client_id&state&redirect_uri   GitHub's page: answers 302 back to redirect_uri with
//        ?code=<made up, used once>&state=<as given>
//   GET  /apps/<slug>/installations/new   GitHub's page where a person chooses repositories: applies
//        mock.set({grant: ["owner/name"]}) to the person's first installation (made when there is none) and
//        answers 302 to mock.set({callback}) with ?code=…&installation_id=…&setup_action=install (no state)
//   POST /login/exchange   the sign-in Worker (worker/slidekit-login.js): {"code"} → {access_token, expires_in,
//        refresh_token, refresh_token_expires_in, token_type}; {"refresh_token"} → a NEW pair, the old refresh token
//        and the old access token dead. A code or refresh token that is unknown or used: status 200 with
//        {"error": "bad_verification_code" | "bad_refresh_token", "error_description"} (seen on the real exchange).
//        `expires_in` is mock.set({expires_in: seconds}) (default 28800).
//   GET  /user/installations, /user/installations/<id>/repositories   what the person let the app use
// mock.writes() lists every write to a repository with the login whose token made it (for "each library syncs as its
// own account"); mock.prompts() the `prompt` each sign-in page was asked with; GET /repos/o/r/contents/ lists the top folder.
// mock.expire() makes every access token handed out so far dead at once (GitHub then answers 401, as for an expired
// one); mock.forget() makes every refresh token dead. mock.exchanges() counts the questions to the exchange.
// UNVERIFIED against the real GitHub: the shapes of the two installation listings for a user token (taken from the
// documentation), the parameters GitHub adds when it comes back from the installation page, and that an access
// token is dead the moment its pair is renewed.
export async function start({ port = 0, root, token = "mock-token-0000", users = {}, people = {} } = {}) {
  const accounts = { [token]: { login: "mock-user", id: 1, name: "Mock User", push: true }, ...users };
  const state = { fail: "", truncate: 0, wait: 2, stats: {}, limited: 0, person: Object.keys(people)[0] || "", expires_in: 28800, callback: "", grant: [], prompts: [], writes: [] };
  // The sign-in: codes handed out and not used yet, refresh tokens that still work, how often the exchange was asked.
  const codes = new Map(), refreshes = new Map();
  let made = 0, exchanged = 0;
  const word = (prefix) => `${prefix}_mock${String(++made).padStart(4, "0")}${Math.random().toString(36).slice(2, 12)}${"0".repeat(20)}`.slice(0, 40);
  const code_for = (who) => { const code = word("code"); codes.set(code, who); return code; };
  /** A new pair for a person: the access token is an account like a pasted one, reaching what its installations hold. */
  const pair_for = (who) => {
    const person = people[who], access = word("ghu"), refresh = word("ghr");
    accounts[access] = { login: person.login, id: person.id, name: person.name, app: who, get repos() { return (person.installs || []).flatMap((i) => i.repos); } };
    refreshes.set(refresh, { who, access });
    return { access_token: access, expires_in: state.expires_in, refresh_token: refresh, refresh_token_expires_in: 15897600, token_type: "bearer", scope: "" };
  };
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "github-mock-"));
  let serial = 0;

  const repo_of = (owner, name) => {
    const dir = path.join(root, owner, name + ".git");
    return /^[\w.-]+$/.test(owner) && /^[\w.-]+$/.test(name) && fs.existsSync(path.join(dir, "HEAD")) ? dir : null;
  };
  const env_of = (extra) => ({ PATH: process.env.PATH, HOME: scratch, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", TZ: "UTC", ...extra });
  /** git in a repository: its output (text), or null when it failed. */
  const git = (dir, args, { input, env, raw } = {}) => {
    try {
      const out = execFileSync(GIT, ["-C", dir, ...args], { input, env: env_of(env), stdio: ["pipe", "pipe", "pipe"], maxBuffer: 1 << 30 });
      return raw ? out : out.toString("utf8");
    } catch (e) { return null; }
  };
  const empty = (dir) => !(git(dir, ["rev-list", "-n", "1", "--all"]) || "").trim();
  const default_branch = (dir) => (git(dir, ["symbolic-ref", "--short", "HEAD"]) || "main").trim();
  const type_of = (dir, sha) => HEX.test(sha) ? (git(dir, ["cat-file", "-t", sha]) || "").trim() : "";

  const api = (base, owner, name) => `${base}/repos/${owner}/${name}`;
  const ref_json = (base, ref, sha) => ({ ref, node_id: "REF_mock", url: `${base}/git/${ref}`, object: { sha, type: "commit", url: `${base}/git/commits/${sha}` } });
  const iso = (seconds) => new Date(seconds * 1000).toISOString().replace(/\.\d+Z$/, "Z");
  /** A commit as GET /git/commits/{sha} gives it. The time is given in UTC (seen on the real API: the commit's own
   *  time zone is not told), the message without its last line break (seen on the real API for commits whose
   *  message ends with one; UNVERIFIED: whether more than one is taken off), and for a signed commit the signature
   *  and the signed text (seen on the real API). */
  const commit_json = (dir, base, sha) => {
    const data = git(dir, ["cat-file", "commit", sha], { raw: true });
    if (!data) return null;
    const text = data.toString("utf8"), cut = text.indexOf("\n\n"), head = cut < 0 ? text : text.slice(0, cut), message = cut < 0 ? "" : text.slice(cut + 2);
    const lines = [];
    for (const line of head.split("\n")) { if (line.startsWith(" ") && lines.length) lines[lines.length - 1] += "\n" + line.slice(1); else lines.push(line); }
    const field = (key) => lines.filter((l) => l.startsWith(key + " ")).map((l) => l.slice(key.length + 1));
    const who = (line) => { const m = /^(.*?) ?<([^>]*)> (-?\d+) ([+-]\d{4})$/.exec(line || ""); return m ? { name: m[1], email: m[2], date: iso(Number(m[3])) } : { name: "", email: "", date: iso(0) }; };
    const signature = field("gpgsig")[0];
    const payload = signature === undefined ? null : lines.filter((l) => !l.startsWith("gpgsig ")).map((l) => l.replace(/\n/g, "\n ")).join("\n") + "\n\n" + message;
    return { sha, node_id: "C_mock", url: `${base}/git/commits/${sha}`, html_url: `https://github.com/mock/commit/${sha}`,
      author: who(field("author")[0]), committer: who(field("committer")[0]), tree: { sha: field("tree")[0], url: `${base}/git/trees/${field("tree")[0]}` },
      message: message.replace(/\n$/, ""), parents: field("parent").map((p) => ({ sha: p, url: `${base}/git/commits/${p}`, html_url: `https://github.com/mock/commit/${p}` })),
      verification: signature === undefined ? { verified: false, reason: "unsigned", signature: null, payload: null, verified_at: null }
        : { verified: false, reason: "unknown_key", signature, payload, verified_at: null } };
  };
  /** A commit as one of GET /commits gives it. */
  const listed = (dir, base, sha) => {
    const c = commit_json(dir, base, sha);
    return { sha, node_id: c.node_id, commit: { author: c.author, committer: c.committer, message: c.message, tree: c.tree, url: c.url, comment_count: 0, verification: c.verification },
      url: `${base}/commits/${sha}`, html_url: c.html_url, author: null, committer: null, parents: c.parents };
  };
  /** A tree's entries as GitHub lists them: modes of six digits ("040000" for a folder), a size for a file. */
  const tree_json = (dir, base, sha, recursive) => {
    const out = git(dir, ["ls-tree", "-z", "-l", ...(recursive ? ["-r", "-t"] : []), sha], { raw: true });
    if (out === null) return null;
    let tree = out.toString("utf8").split("\0").filter(Boolean).map((row) => {
      const m = /^(\d{6}) (\w+) ([0-9a-f]{40}) +(\S+)\t([\s\S]*)$/.exec(row);
      return { path: m[5], mode: m[1], type: m[2], sha: m[3], ...(m[2] === "blob" ? { size: Number(m[4]) } : {}), ...(m[2] === "commit" ? {} : { url: `${base}/git/${m[2]}s/${m[3]}` }) };
    });
    // (The real API cuts a recursive listing at 100,000 entries or 7 MB and says "truncated": true. state.truncate
    // makes the mock cut at fewer, to try that path.)
    const truncated = !!(recursive && state.truncate && tree.length > state.truncate);
    if (truncated) tree = tree.slice(0, state.truncate);
    return { sha, url: `${base}/git/trees/${sha}`, tree, truncated };
  };
  /** POST /git/trees: the entries laid over base_tree (or over nothing) in a scratch index, written as a tree.
   *  → {sha} or {status, message}. An entry holds "sha" (null: the path goes) or "content" (a file is made of it).
   *  UNVERIFIED against the real API: that a path with slashes makes the folders on its way (documented), that
   *  "sha": null takes a path away and a folder left empty goes with it, that "content" is stored as its UTF-8
   *  bytes unchanged, the status for an entry that names an object the repository lacks (422 here). */
  const make_tree = (dir, body) => {
    if (!Array.isArray(body.tree)) return { status: 422, message: "Invalid request.\n\n\"tree\" wasn't supplied." };
    const index = path.join(scratch, `index-${++serial}`), env = { GIT_INDEX_FILE: index };
    try {
      if (body.base_tree) {
        if (type_of(dir, body.base_tree) !== "tree") return { status: 422, message: "base_tree is not a valid tree oid" };
        if (git(dir, ["read-tree", body.base_tree], { env }) === null) return { status: 422, message: "base_tree could not be read" };
      } else if (git(dir, ["read-tree", "--empty"], { env }) === null) return { status: 500, message: "read-tree failed" };
      for (const e of body.tree) {
        if (typeof e.path !== "string" || !e.path || e.path.startsWith("/") || e.path.split("/").some((p) => !p || p === "." || p === ".." || p === ".git")) return { status: 422, message: `tree.path contains a malformed path component: ${e.path}` };
        if (!["100644", "100755", "040000", "160000", "120000"].includes(e.mode)) return { status: 422, message: `tree.mode ${e.mode} is not valid` };
        if (e.content === undefined && e.sha === null) {
          if (!body.base_tree) return { status: 422, message: "GitRPC::BadObjectState" };
          git(dir, ["rm", "-r", "-q", "--cached", "--ignore-unmatch", "--", e.path], { env });
          continue;
        }
        let sha = e.sha;
        if (e.content !== undefined) sha = git(dir, ["hash-object", "-w", "--stdin"], { input: Buffer.from(String(e.content), "utf8") }).trim();
        const want = e.mode === "040000" ? "tree" : e.mode === "160000" ? "commit" : "blob";
        if (!HEX.test(sha || "")) return { status: 422, message: "tree.sha is not a valid oid" };
        if (want !== "commit" && type_of(dir, sha) !== want) return { status: 422, message: `tree.sha ${sha} is not a valid ${want}` };
        git(dir, ["rm", "-r", "-q", "--cached", "--ignore-unmatch", "--", e.path], { env });
        if (want === "tree") { if (git(dir, ["read-tree", `--prefix=${e.path}/`, sha], { env }) === null) return { status: 422, message: `tree.path ${e.path} could not be placed` }; }
        else if (git(dir, ["update-index", "--add", "--replace", "--cacheinfo", `${e.mode},${sha},${e.path}`], { env }) === null) return { status: 422, message: `tree.path ${e.path} could not be placed` };
      }
      const sha = (git(dir, ["write-tree"], { env }) || "").trim();
      return HEX.test(sha) ? { sha } : { status: 422, message: "the tree could not be written" };
    } finally { fs.rmSync(index, { force: true }); }
  };
  /** POST /git/commits: `git commit-tree` with the names, e-mails and dates given. UNVERIFIED against the real API:
   *  that a date written with a time zone ("2026-12-01T10:00:00+01:00") is kept with that zone in the commit (the
   *  mock keeps it, as git does with such a date), and that the message is stored exactly as sent (the mock does).
   *  The documentation says only "timestamp in ISO 8601 format". */
  const make_commit = (dir, body) => {
    if (typeof body.message !== "string" || !HEX.test(body.tree || "")) return { status: 422, message: "Invalid request.\n\n\"message\", \"tree\" weren't supplied." };
    if (type_of(dir, body.tree) !== "tree") return { status: 422, message: "Tree SHA is not a tree object" };
    const parents = Array.isArray(body.parents) ? body.parents : [];
    for (const p of parents) if (type_of(dir, p) !== "commit") return { status: 422, message: "Parent SHA does not exist or is not a commit object" };
    const author = body.author || { name: "mock", email: "mock@example.com" }, committer = body.committer || author, now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    const env = { GIT_AUTHOR_NAME: String(author.name), GIT_AUTHOR_EMAIL: String(author.email), GIT_AUTHOR_DATE: String(author.date || now),
      GIT_COMMITTER_NAME: String(committer.name), GIT_COMMITTER_EMAIL: String(committer.email), GIT_COMMITTER_DATE: String(committer.date || now) };
    const sha = (git(dir, ["commit-tree", body.tree, ...parents.flatMap((p) => ["-p", p])], { env, input: Buffer.from(body.message, "utf8") }) || "").trim();
    return HEX.test(sha) ? { sha } : { status: 422, message: "the commit could not be written" };
  };

  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, "http://mock");
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, X-GitHub-Api-Version, X-Requested-With, User-Agent",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE", "Access-Control-Expose-Headers": "ETag, Link, Location, Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Used, X-RateLimit-Resource, X-RateLimit-Reset",
      "Access-Control-Max-Age": "86400" };
    const send = (status, body, headers = {}) => {
      const data = body === null ? "" : Buffer.isBuffer(body) ? body : JSON.stringify(body);
      response.writeHead(status, { ...cors, "Content-Type": Buffer.isBuffer(body) ? "application/octet-stream" : "application/json; charset=utf-8", "Cache-Control": "private, max-age=60, s-maxage=60",
        "X-RateLimit-Limit": "5000", "X-RateLimit-Remaining": "4999", "X-RateLimit-Reset": String(Math.floor(Date.now() / 1000) + 3600), ...headers });
      response.end(data);
    };
    const fail = (status, message, headers) => send(status, { message, documentation_url: "https://docs.github.com/rest", status: String(status) }, headers);
    if (request.method === "OPTIONS") return send(204, null);
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    let body = {};
    if (chunks.length) { try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch (e) { return fail(400, "Problems parsing JSON"); } }
    // ---- the mock's own addresses
    if (url.pathname === "/_mock/set" && request.method === "POST") {
      if (body.reset) state.stats = {};
      for (const key of ["fail", "truncate", "wait", "person", "expires_in", "callback", "grant"]) if (key in body) state[key] = body[key];
      state.limited = 0;
      return send(200, { fail: state.fail, truncate: state.truncate });
    }
    if (url.pathname === "/_mock/stats") return send(200, state.stats);
    // ---- Sign in with GitHub: GitHub's pages and the Worker
    if (url.pathname === "/login/oauth/authorize" && request.method === "GET") {
      const back = new URL(url.searchParams.get("redirect_uri") || "http://127.0.0.1/");
      if (!people[state.person] || !url.searchParams.get("client_id")) return fail(404, "Not Found");
      state.prompts.push(url.searchParams.get("prompt") || "");
      back.searchParams.set("code", code_for(state.person));
      if (url.searchParams.get("state")) back.searchParams.set("state", url.searchParams.get("state"));
      return send(302, null, { Location: back.href });
    }
    if (/^\/apps\/[\w.-]+\/installations\/new$/.test(url.pathname) && request.method === "GET") {
      const person = people[state.person];
      if (!person || !state.callback) return fail(404, "Not Found");
      person.installs = person.installs || [];
      if (!person.installs.length) person.installs.push({ id: 9000 + Object.keys(people).indexOf(state.person), repos: [] });
      for (const one of state.grant || []) if (!person.installs[0].repos.includes(one)) person.installs[0].repos.push(one);
      const back = new URL(state.callback);
      back.searchParams.set("code", code_for(state.person));
      back.searchParams.set("installation_id", String(person.installs[0].id));
      back.searchParams.set("setup_action", "install");
      return send(302, null, { Location: back.href });
    }
    if (url.pathname === "/login/exchange" && request.method === "POST") {
      exchanged++;
      if (body.code) {
        const who = codes.get(String(body.code));
        codes.delete(String(body.code));
        return who ? send(200, pair_for(who)) : send(200, { error: "bad_verification_code", error_description: "The code passed is incorrect or expired.", error_uri: "https://docs.github.com/" });
      }
      if (body.refresh_token) {
        const was = refreshes.get(String(body.refresh_token));
        refreshes.delete(String(body.refresh_token));
        if (!was) return send(200, { error: "bad_refresh_token", error_description: "The refresh token passed is incorrect or expired.", error_uri: "https://docs.github.com/" });
        delete accounts[was.access];
        return send(200, pair_for(was.who));
      }
      return send(400, { error: "a code or a refresh_token is needed" });
    }
    // ---- who asks
    const m = /^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/.exec(decodeURIComponent(url.pathname));
    const rest = m ? m[3] || "" : "", write = request.method !== "GET";
    const kind = `${request.method} ${rest.replace(/[0-9a-f]{40}/g, "{sha}").replace(/^(\/git\/(?:ref|refs|matching-refs)\/heads)(\/.*)?$/, "$1/{branch}").replace(/^\/contents\/.*/, "/contents/{path}") || "/"}`;
    state.stats[kind] = (state.stats[kind] || 0) + 1;
    if (state.fail === "slow") await new Promise((done) => setTimeout(done, 400));
    const account = accounts[(request.headers.authorization || "").replace(/^Bearer /, "")];
    if (!account || state.fail === "401") return fail(401, "Bad credentials");
    if (state.fail === "limit") return fail(403, "API rate limit exceeded for user ID 1.", { "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": String(Math.floor(Date.now() / 1000) + 1800) });
    if (state.fail === "secondary" && state.limited++ < 2) return fail(403, "You have exceeded a secondary rate limit. Please wait a few minutes before you try again.", { "Retry-After": String(state.wait) });
    if (state.fail === "403") return fail(403, "Resource not accessible by personal access token");
    if ((state.fail === "readonly" || account.push === false) && write) return fail(403, "Resource not accessible by personal access token");
    if (url.pathname === "/user" && !write) return send(200, { login: account.login, id: account.id, name: account.name === undefined ? null : account.name, type: "User" });
    if (m && write) state.writes.push({ login: account.login, repo: `${m[1]}/${m[2]}`, kind });
    let p;
    const reaches = (o, n) => !account.repos || account.repos.some((r) => r.toLowerCase() === `${o}/${n}`.toLowerCase());
    if (url.pathname === "/user/repos" && !write) {
      if (account.list === false) return fail(403, "Resource not accessible by personal access token");
      const all = [];
      for (const o of fs.readdirSync(root)) {
        if (!fs.statSync(path.join(root, o)).isDirectory()) continue;
        for (const d of fs.readdirSync(path.join(root, o))) {
          const n = d.replace(/\.git$/, ""), dir = repo_of(o, n);
          if (!dir || !d.endsWith(".git") || !reaches(o, n)) continue;
          const made = fs.statSync(path.join(dir, "HEAD"));
          all.push({ id: all.length + 1, name: n, full_name: `${o}/${n}`, owner: { login: o, id: 1, type: "User" }, private: !/public/.test(n), size: empty(dir) ? 0 : 1,
            default_branch: default_branch(dir), created_at: new Date(made.birthtimeMs || made.mtimeMs).toISOString().replace(/\.\d+Z$/, "Z"), made: made.birthtimeMs || made.mtimeMs,
            permissions: { admin: false, maintain: false, push: state.fail !== "readonly" && account.push !== false, triage: false, pull: true } });
        }
      }
      all.sort((a, b) => b.made - a.made || (a.full_name < b.full_name ? -1 : 1));
      const per = Math.max(1, Math.min(100, Number(url.searchParams.get("per_page") || 30)));
      return send(200, all.slice(0, per).map(({ made, ...rest }) => rest));
    }
    // ---- what a signed-in person let the app use
    const listing = (o, n) => { const dir = repo_of(o, n), born = fs.statSync(path.join(dir, "HEAD")); return { id: 1, name: n, full_name: `${o}/${n}`, owner: { login: o, id: 1, type: "User" }, private: !/public/.test(n), size: empty(dir) ? 0 : 1,
      default_branch: default_branch(dir), created_at: new Date(born.birthtimeMs || born.mtimeMs).toISOString(), permissions: { admin: false, maintain: false, push: account.push !== false, triage: false, pull: true } }; };
    if (url.pathname === "/user/installations" && !write) {
      if (!account.app) return fail(403, "You must authenticate with an access token authorized to a GitHub App in order to list installations");
      const installs = people[account.app].installs || [];
      return send(200, { total_count: installs.length, installations: installs.map((i) => ({ id: i.id, account: { login: account.login, id: account.id }, repository_selection: "selected", app_slug: "mock-app" })) });
    }
    if ((p = /^\/user\/installations\/(\d+)\/repositories$/.exec(url.pathname)) && !write) {
      const install = account.app && (people[account.app].installs || []).find((i) => String(i.id) === p[1]);
      if (!install) return fail(404, "Not Found");
      const there = install.repos.filter((r) => repo_of(...r.split("/")));
      return send(200, { total_count: there.length, repository_selection: "selected", repositories: there.map((r) => listing(...r.split("/"))) });
    }
    if (!m) return fail(404, "Not Found");
    if (!reaches(m[1], m[2])) return fail(404, "Not Found");
    const [, owner, name] = m, dir = repo_of(owner, name), base = api(`http://${request.headers.host}`, owner, name);
    if (!dir) return fail(404, "Not Found");
    const EMPTY = "Git Repository is empty.";
    // ---- the repository
    if (rest === "" && !write) return send(200, { id: 1, name, full_name: `${owner}/${name}`, private: true, default_branch: default_branch(dir), permissions: { admin: false, push: state.fail !== "readonly" && account.push !== false, pull: true } });
    // ---- refs
    if ((p = /^\/git\/ref\/(heads\/.+)$/.exec(rest)) && !write) {
      if (empty(dir)) return fail(409, EMPTY);
      const sha = (git(dir, ["rev-parse", "-q", "--verify", `refs/${p[1]}^{commit}`]) || "").trim();
      return sha ? send(200, ref_json(base, `refs/${p[1]}`, sha)) : fail(404, "Not Found");
    }
    if ((p = /^\/git\/matching-refs\/(heads(?:\/.*)?)$/.exec(rest)) && !write) {
      // UNVERIFIED: what the real API answers here for an empty repository (an empty list is assumed; github.js takes 409 and 404 too).
      const out = git(dir, ["for-each-ref", "--format=%(refname) %(objectname)", `refs/${p[1]}`]) || "";
      return send(200, out.split("\n").filter(Boolean).map((line) => ref_json(base, line.split(" ")[0], line.split(" ")[1])));
    }
    if ((p = /^\/git\/refs\/(heads\/.+)$/.exec(rest)) && request.method === "PATCH") {
      const ref = `refs/${p[1]}`, old = (git(dir, ["rev-parse", "-q", "--verify", ref]) || "").trim();
      if (!old) return fail(422, "Reference does not exist");
      if (type_of(dir, body.sha) !== "commit") return fail(422, "Object does not exist");
      if (!body.force && git(dir, ["merge-base", "--is-ancestor", old, body.sha]) === null) return fail(422, "Update is not a fast forward");
      if (git(dir, ["update-ref", ref, body.sha, old]) === null) return fail(422, "Update is not a fast forward");  // (someone moved it meanwhile)
      return send(200, ref_json(base, ref, body.sha));
    }
    if (rest === "/git/refs" && request.method === "POST") {
      if (empty(dir)) return fail(409, EMPTY);
      if (!/^refs\/heads\/[^\s~^:?*[\\]+$/.test(body.ref || "")) return fail(422, "Reference name is not valid");
      if (git(dir, ["rev-parse", "-q", "--verify", body.ref])) return fail(422, "Reference already exists");
      if (type_of(dir, body.sha) !== "commit") return fail(422, "Object does not exist");
      if (git(dir, ["update-ref", body.ref, body.sha, ""]) === null) return fail(422, "Reference already exists");
      return send(201, ref_json(base, body.ref, body.sha));
    }
    // ---- commits
    if (rest === "/commits" && !write) {
      if (empty(dir)) return fail(409, EMPTY);
      const from = url.searchParams.get("sha") || default_branch(dir), per = Math.max(1, Math.min(100, Number(url.searchParams.get("per_page") || 30))), page = Math.max(1, Number(url.searchParams.get("page") || 1));
      const out = git(dir, ["rev-list", `--max-count=${per}`, `--skip=${per * (page - 1)}`, from, "--"]);
      if (out === null) return fail(404, "Not Found");
      return send(200, out.split("\n").filter(Boolean).map((sha) => listed(dir, base, sha)));
    }
    if ((p = /^\/git\/commits\/([0-9a-f]{40})$/.exec(rest)) && !write) {
      if (empty(dir)) return fail(409, EMPTY);
      return type_of(dir, p[1]) === "commit" ? send(200, commit_json(dir, base, p[1])) : fail(404, "Not Found");
    }
    if (rest === "/git/commits" && request.method === "POST") {
      if (empty(dir)) return fail(409, EMPTY);
      const made = make_commit(dir, body);
      return made.sha ? send(201, commit_json(dir, base, made.sha)) : fail(made.status, made.message);
    }
    // ---- trees
    if ((p = /^\/git\/trees\/([0-9a-f]{40})$/.exec(rest)) && !write) {
      if (empty(dir)) return fail(409, EMPTY);
      const recursive = url.searchParams.has("recursive");
      return type_of(dir, p[1]) === "tree" ? send(200, tree_json(dir, base, p[1], recursive)) : fail(404, "Not Found");
    }
    if (rest === "/git/trees" && request.method === "POST") {
      if (empty(dir)) return fail(409, EMPTY);
      const made = make_tree(dir, body);
      return made.sha ? send(201, tree_json(dir, base, made.sha, false)) : fail(made.status, made.message);
    }
    // ---- files
    if ((p = /^\/git\/blobs\/([0-9a-f]{40})$/.exec(rest)) && !write) {
      if (empty(dir)) return fail(409, EMPTY);
      if (type_of(dir, p[1]) !== "blob") return fail(404, "Not Found");
      const data = git(dir, ["cat-file", "blob", p[1]], { raw: true });
      // (Seen on the real API: the raw media type gives the bytes; else base64 in lines of 60 characters.)
      if (/application\/vnd\.github\.(v3\.)?raw/.test(request.headers.accept || "")) return send(200, data);
      return send(200, { sha: p[1], node_id: "B_mock", size: data.length, url: `${base}/git/blobs/${p[1]}`, content: data.toString("base64").replace(/(.{60})/g, "$1\n").replace(/\n?$/, "\n"), encoding: "base64" });
    }
    if (rest === "/git/blobs" && request.method === "POST") {
      if (empty(dir)) return fail(409, EMPTY);
      if (typeof body.content !== "string") return fail(422, "Invalid request.\n\n\"content\" wasn't supplied.");
      const data = body.encoding === "base64" ? Buffer.from(body.content, "base64") : Buffer.from(body.content, "utf8");
      if (data.length > 100 * 1024 * 1024) return fail(422, "Blob is too large");
      const sha = git(dir, ["hash-object", "-w", "--stdin"], { input: data }).trim();
      return send(201, { sha, url: `${base}/git/blobs/${sha}` });
    }
    // ---- a file made the simple way: the one address that works on an empty repository.
    // UNVERIFIED against the real API: on an empty repository, which branch the commit goes to when "branch" is given
    // (that branch is assumed here).
    // (the top folder's listing: [{name, path, type: "dir" | "file"}]; an empty repository is 404, as GitHub answers)
    if (/^\/contents\/?$/.test(rest) && request.method === "GET") {
      if (empty(dir)) return fail(404, "This repository is empty.");
      const rows = (git(dir, ["ls-tree", `refs/heads/${default_branch(dir)}`]) || "").split("\n").filter(Boolean).map((line) => /^(\d+) (\w+) ([0-9a-f]{40})\t(.+)$/.exec(line)).filter(Boolean);
      return send(200, rows.map((r) => ({ name: r[4], path: r[4], sha: r[3], type: r[2] === "tree" ? "dir" : "file" })));
    }
    if ((p = /^\/contents\/(.+)$/.exec(rest)) && request.method === "PUT") {
      if (typeof body.message !== "string" || typeof body.content !== "string") return fail(422, "Invalid request.");
      const branch = body.branch || default_branch(dir), ref = `refs/heads/${branch}`, parent = (git(dir, ["rev-parse", "-q", "--verify", ref]) || "").trim();
      if (!parent && !empty(dir) && body.branch) return fail(404, `Branch ${branch} not found`);
      const blob = git(dir, ["hash-object", "-w", "--stdin"], { input: Buffer.from(body.content, "base64") }).trim();
      if (parent && git(dir, ["rev-parse", "-q", "--verify", `${parent}:${p[1]}`]) && !body.sha) return fail(422, "Invalid request.\n\n\"sha\" wasn't supplied.");
      const tree = make_tree(dir, { ...(parent ? { base_tree: (git(dir, ["rev-parse", `${parent}^{tree}`]) || "").trim() } : {}), tree: [{ path: p[1], mode: "100644", type: "blob", sha: blob }] });
      if (!tree.sha) return fail(tree.status, tree.message);
      const made = make_commit(dir, { message: body.message, tree: tree.sha, parents: parent ? [parent] : [], author: body.author || { name: "mock user", email: "mock@users.noreply.github.com" }, committer: body.committer || { name: "GitHub", email: "noreply@github.com" } });
      if (!made.sha || git(dir, ["update-ref", ref, made.sha, parent]) === null) return fail(409, "the branch moved");
      return send(201, { content: { name: path.basename(p[1]), path: p[1], sha: blob, size: Buffer.from(body.content, "base64").length, type: "file" }, commit: commit_json(dir, base, made.sha) });
    }
    return fail(404, "Not Found");
  });
  await new Promise((done) => server.listen(port, "127.0.0.1", done));
  return { server, port: server.address().port, url: `http://127.0.0.1:${server.address().port}`, token, stats: () => state.stats, people,
    code: (who) => code_for(who || state.person), exchanges: () => exchanged,
    // (every write to a repository: {login: whose token made it, repo, kind}; and what "prompt" each sign-in page was opened with)
    writes: () => state.writes, prompts: () => state.prompts,
    expire: () => { for (const [t, a] of Object.entries(accounts)) if (a.app) delete accounts[t]; }, forget: () => refreshes.clear(),
    set: (changes) => { if (changes.reset) state.stats = {}; Object.assign(state, changes); delete state.reset; state.limited = 0; },
    close: () => new Promise((done) => { fs.rmSync(scratch, { recursive: true, force: true }); server.close(done); server.closeAllConnections && server.closeAllConnections(); }) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [port, root, token] = process.argv.slice(2);
  if (!port || !root) { console.error("usage: node tests/server/github-mock.mjs <port> <folder> [token]"); process.exit(2); }
  const mock = await start({ port: Number(port), root: path.resolve(root), token: token || undefined });
  console.log(`github mock on ${mock.url}, repositories under ${path.resolve(root)}`);
}
