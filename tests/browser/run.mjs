#!/usr/bin/env node
// Runs the checks that can run here, one after another (never two at once), and prints a table.
//   node tests/browser/run.mjs              every browser check (tests/browser/*-check.mjs)
//   node tests/browser/run.mjs bar tile     the named ones
//   node tests/browser/run.mjs --quick      a short set that touches each area once (under 4 minutes)
//   node tests/browser/run.mjs --all        everything that can run here: the browser checks, then the checks
//                                           without a browser (repo, format, flat in Python; tests/server/*-check.mjs)
//   node tests/browser/run.mjs --plain      only those without a browser
//   --shots <folder>   each browser check writes its screenshots into <folder>/<name>/
// A check's own output goes to tests/browser/out/<name>.log (git-ignored); a failing check's FAIL lines are
// printed under the table. Exit 1 when any check failed (known faults, listed in a check's KNOWN, do not fail it).
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url)), REPO = path.resolve(HERE, "..", ".."), OUT = path.join(HERE, "out");
const argv = process.argv.slice(2), has = (flag) => argv.includes(flag);
const at = argv.indexOf("--shots"), shots = at >= 0 ? path.resolve(argv[at + 1] || "shots") : null;
const named = argv.filter((a, i) => !a.startsWith("--") && !(at >= 0 && i === at + 1));

// Every browser check: [name, words for its command line]. A check that takes a size runs once for each.
const BROWSER = fs.readdirSync(HERE).filter((f) => f.endsWith("-check.mjs")).map((f) => f.slice(0, -"-check.mjs".length)).sort();
// --quick: one check for each area, the shortest that still crosses it. The library page and a library's files
// (tile), the viewer's three modes and the editor's Present (bar), the Presenter view with its audience window
// (presenter), the editor typing and saving (edit), GitHub by the stand-in from the first screen (newsync).
const QUICK = ["tile", "bar", "presenter", "edit", "newsync"];
// Without a browser: the Python checks that need none of what was removed, and the backend's own.
const PLAIN = [
  ["repo", "python3", ["-B", "tests/repo-check.py"]],
  ["format", "python3", ["-B", "tests/format-check.py"]],
  ["flat", "python3", ["-B", "tests/flat-check.py"]],
  ...fs.readdirSync(path.join(REPO, "tests", "server")).filter((f) => f.endsWith("-check.mjs")).sort().map((f) => ["server/" + f.slice(0, -"-check.mjs".length), process.execPath, ["tests/server/" + f]]),
];

const unknown = named.filter((n) => !BROWSER.includes(n));
if (unknown.length) { console.error(`no such check: ${unknown.join(", ")}\nthe checks: ${BROWSER.join(" ")}`); process.exit(2); }
const browser = has("--plain") ? [] : named.length ? named : has("--quick") ? QUICK.filter((n) => BROWSER.includes(n)) : BROWSER;
const plain = has("--all") || has("--plain") ? PLAIN : [];

fs.mkdirSync(OUT, { recursive: true });
const rows = [], began = Date.now();
const run = (name, program, args) => {
  process.stdout.write(`${name} … `);
  const t0 = Date.now();
  const done = spawnSync(program, args, { cwd: REPO, encoding: "utf8", maxBuffer: 1 << 28, timeout: 15 * 60 * 1000, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
  const text = (done.stdout || "") + (done.stderr || ""), seconds = Math.round((Date.now() - t0) / 1000);
  fs.writeFileSync(path.join(OUT, name.replace("/", "-") + ".log"), text);
  // The count: the last line that says "N of M passed" or "N passed, M failed"; else the exit code alone.
  const lines = text.trim().split("\n"), last = [...lines].reverse().find((l) => /\d+ of \d+(?: checks)? passed|\d+ passed|\d+ checks|passed|ok\b/i.test(l)) || lines[lines.length - 1] || "";
  const of = /(\d+) of (\d+)(?: checks)? passed/.exec(last), pf = /(\d+) passed, (\d+) failed/.exec(last), known = /(\d+) known faults/.exec(last);
  const count = of ? `${of[1]}/${of[2]}` : pf ? `${pf[1]}/${Number(pf[1]) + Number(pf[2])}` : done.status === 0 ? "passed" : "failed";
  const good = done.status === 0;
  rows.push({ name, count, known: known ? Number(known[1]) : 0, seconds, good, fails: good ? [] : lines.filter((l) => /FAIL|Error|Traceback|timed out/.test(l)).slice(0, 12).map((l) => l.slice(0, 300)), why: done.error ? String(done.error.message) : "" });
  console.log(`${good ? "ok" : "FAILED"} ${count}${known ? `, ${known[1]} known faults` : ""} in ${seconds} s`);
};
for (const name of browser) run(name, process.execPath, [path.join("tests", "browser", name + "-check.mjs"), ...(shots ? ["--shots", path.join(shots, name)] : [])]);
for (const [name, program, args] of plain) run(name, program, args);

const wide = Math.max(5, ...rows.map((r) => r.name.length));
console.log(`\n${"check".padEnd(wide)}  ${"passed".padStart(9)}  ${"known".padStart(5)}  ${"s".padStart(4)}`);
for (const r of rows) console.log(`${r.name.padEnd(wide)}  ${r.count.padStart(9)}  ${String(r.known || "").padStart(5)}  ${String(r.seconds).padStart(4)}${r.good ? "" : "  FAILED"}`);
const failed = rows.filter((r) => !r.good), total = Math.round((Date.now() - began) / 1000);
console.log(`\n${rows.length - failed.length} of ${rows.length} checks passed${rows.some((r) => r.known) ? `, ${rows.reduce((n, r) => n + r.known, 0)} known faults` : ""} in ${Math.floor(total / 60)} min ${total % 60} s${failed.length ? `; FAILED: ${failed.map((r) => r.name).join(", ")}` : ""}`);
for (const r of failed) { console.log(`\n${r.name} (tests/browser/out/${r.name.replace("/", "-")}.log)${r.why ? ": " + r.why : ""}`); for (const l of r.fails) console.log("  " + l); }
process.exit(failed.length ? 1 : 0);
