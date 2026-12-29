#!/usr/bin/env node
// Compare the browser backend with the Python server, request by request.
//   tests/server/ref.sh 8771 /tmp/pair                       (once: the two libraries and the Python server)
//   node tests/server/diff.mjs --ref 8771 --dir /tmp/pair GET /api/presentations GET "/api/talk/pitch?all=1"
//   node tests/server/diff.mjs --ref 8771 --dir /tmp/pair POST /api/retitle '{"deck":"pitch","title":"New"}'
//   … --file requests.txt    one request a line: METHOD address [JSON body]; "#" starts a comment
// Each request goes to both; the answers are compared (status, JSON deeply, other bodies byte by byte), and after
// the last one the two library folders are compared file by file. --ignore key,key leaves JSON keys out;
// --show prints the browser backend's answers. Exit 1 when anything differs.
import fs from "node:fs";
import path from "node:path";
import { boot, call } from "./harness.mjs";

const args = process.argv.slice(2), opt = { ignore: [] }, requests = [];
while (args.length) {
  const a = args.shift();
  if (a === "--ref") opt.ref = args.shift();
  else if (a === "--dir") opt.dir = args.shift();
  else if (a === "--ignore") opt.ignore.push(...args.shift().split(","));
  else if (a === "--show") opt.show = true;
  else if (a === "--file") for (const line of fs.readFileSync(args.shift(), "utf8").split("\n")) { const m = /^\s*(GET|POST)\s+(\S+)\s*(.*)$/.exec(line); if (m) requests.push([m[1], m[2], m[3] || undefined]); }
  else if (a === "GET") requests.push(["GET", args.shift()]);
  else if (a === "POST") requests.push(["POST", args.shift(), args.shift()]);
}
if (!opt.ref || !opt.dir) { console.error("usage: diff.mjs --ref <port> --dir <folder made by ref.sh> (GET address | POST address body)…"); process.exit(2); }
const refLib = path.join(opt.dir, "ref-lib"), jsLib = path.join(opt.dir, "js-lib");
await boot({ lib: jsLib, config: path.join(opt.dir, "js-config"), data: path.join(opt.dir, "js-data") });

// What is known to differ: where the library is, and what the two name differently. Among it the product's name
// (2026-12-29): Python still writes "slide-deck" where the browser version writes S.PRODUCT (app/server/README.md,
// Where the browser version differs): the phrases that hold it are made the browser's before comparing.
const NAMED = [" for slide-deck.", "slide-deck export, ", "which slide-deck does not run", "a newer slide-deck to change it", "Start the repository for slide-deck", "slide-deck: the first sync"];
const named = (text) => NAMED.reduce((t, phrase) => t.split(phrase).join(phrase.replace("slide-deck", "slidekit")), text);
const same = (text) => named(text).split(refLib).join("/lib/main").split(path.join(opt.dir, "ref-config")).join("/config").split(path.join(opt.dir, "ref-data")).join("/data");
const IGNORE = new Set(["build", "tool", ...opt.ignore]);
function differ(a, b, at, out) {
  if (out.length > 30) return;
  if (Array.isArray(a) && Array.isArray(b)) { if (a.length !== b.length) out.push(`${at}: ${a.length} items in Python, ${b.length} here`); for (let i = 0; i < Math.min(a.length, b.length); i++) differ(a[i], b[i], `${at}[${i}]`, out); }
  else if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) { if (IGNORE.has(key)) continue; if (!(key in b)) out.push(`${at}.${key}: missing here (Python: ${JSON.stringify(a[key]).slice(0, 120)})`); else if (!(key in a)) out.push(`${at}.${key}: only here (${JSON.stringify(b[key]).slice(0, 120)})`); else differ(a[key], b[key], `${at}.${key}`, out); }
  } else if (JSON.stringify(a) !== JSON.stringify(b)) {
    const x = JSON.stringify(a) || "", y = JSON.stringify(b) || ""; let i = 0; while (i < x.length && x[i] === y[i]) i++;
    out.push(`${at}: Python ${x.slice(Math.max(0, i - 40), i + 100)}  ≠  here ${y.slice(Math.max(0, i - 40), i + 100)}`);
  }
}
let failed = 0;
for (const [method, address, body] of requests) {
  const theirs = await fetch(`http://127.0.0.1:${opt.ref}${address}`, { method, body, headers: body ? { "Content-Type": "application/json" } : {}, redirect: "manual" });
  const theirBytes = new Uint8Array(await theirs.arrayBuffer()), theirKind = theirs.headers.get("content-type") || "";
  const ours = await call(method, address, body, body ? { "Content-Type": "application/json" } : {});
  const out = [];
  if (theirs.status !== ours.status) out.push(`status: Python ${theirs.status}, here ${ours.status}${ours.json && ours.json.error ? " (" + ours.json.error + (ours.json.where ? " @ " + ours.json.where : "") + ")" : ""}`);
  if (theirs.headers.get("location") !== (ours.headers.Location || null)) out.push(`Location: Python ${theirs.headers.get("location")}, here ${ours.headers.Location}`);
  const theirText = new TextDecoder().decode(theirBytes);
  if (theirKind.includes("json")) { let a; try { a = JSON.parse(same(theirText)); } catch (e) { a = theirText; } differ(a, ours.json === undefined ? ours.text : ours.json, "", out); }
  else if (/text|javascript|svg/.test(theirKind)) { const a = same(theirText), b = ours.text || ""; if (a !== b) { let i = 0; while (i < a.length && a[i] === b[i]) i++; out.push(`text differs at ${i} (Python ${a.length} characters, here ${b.length}): Python …${JSON.stringify(a.slice(Math.max(0, i - 60), i + 120))}  ≠  here …${JSON.stringify(b.slice(Math.max(0, i - 60), i + 120))}`); } }
  else if (Buffer.compare(Buffer.from(theirBytes), Buffer.from(ours.bytes)) !== 0) out.push(`body differs (${theirBytes.length} bytes in Python, ${ours.bytes.length} here)`);
  console.log(`${out.length ? "DIFF" : "same"}  ${method} ${address}${out.length ? "\n      " + out.join("\n      ") : ""}`);
  if (opt.show) console.log("      here:", (ours.text || `${ours.bytes.length} bytes`).slice(0, 2000));
  failed += out.length ? 1 : 0;
}
// The two libraries, file by file (what the tool keeps for itself in .cache/ and pictures drawn aside).
const files = (top) => { const out = {}; const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (e.name === ".cache" || e.name === ".git" || e.name === "thumbnail.png") continue; const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else out[path.relative(top, p)] = p; } }; walk(top); return out; };
const a = files(refLib), b = files(jsLib), tree = [];
for (const rel of new Set([...Object.keys(a), ...Object.keys(b)])) {
  if (!(rel in b)) tree.push(`${rel}: only in Python's library`); else if (!(rel in a)) tree.push(`${rel}: only in the browser backend's library`);
  else if (!fs.readFileSync(a[rel]).equals(fs.readFileSync(b[rel]))) {
    const x = same(fs.readFileSync(a[rel], "utf8")), y = fs.readFileSync(b[rel], "utf8");
    if (x !== y) { let i = 0; while (i < x.length && x[i] === y[i]) i++; tree.push(`${rel}: differs at ${i}: Python …${JSON.stringify(x.slice(Math.max(0, i - 50), i + 90))}  ≠  here …${JSON.stringify(y.slice(Math.max(0, i - 50), i + 90))}`); }
  }
}
console.log(tree.length ? `DIFF  the libraries:\n      ${tree.slice(0, 30).join("\n      ")}` : "same  the libraries, file by file");
process.exit(failed || tree.length ? 1 : 0);
