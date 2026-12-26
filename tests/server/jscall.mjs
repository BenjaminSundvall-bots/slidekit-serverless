#!/usr/bin/env node
// Call one function of the browser backend (app/server/) in Node and print its answer as JSON, to compare with
// tests/server/pycall.py (same arguments, same output shape: keys sorted, an error as {error, message}).
//   node tests/server/jscall.mjs --lib /tmp/pair/js-lib deck.load '["pitch"]'
//   node tests/server/jscall.mjs --lib /tmp/pair/js-lib --eval 'S.deck.slide_title(await S.deck.read_slide((await S.deck.all_slides())[0]))'
import path from "node:path";
import { boot } from "./harness.mjs";
const args = process.argv.slice(2), lib = path.resolve(args[args.indexOf("--lib") + 1]);
const rest = args.filter((a, i) => a !== "--lib" && args[i - 1] !== "--lib");
const S = await boot({ lib, config: path.join(path.dirname(lib), "js-config"), data: path.join(path.dirname(lib), "js-data") });
const sorted = (v) => v instanceof Set ? [...v].sort() : v instanceof Map ? sorted(Object.fromEntries(v)) : Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" && !(v instanceof Uint8Array) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v instanceof Uint8Array ? new TextDecoder().decode(v) : v === undefined ? null : v;
let out;
try {
  if (rest[0] === "--eval") out = await new (Object.getPrototypeOf(async function () {}).constructor)("S", "py", "fs", `return (${rest[1]});`)(S, S.py, S.fs);
  else { const [module, func] = [rest[0].slice(0, rest[0].lastIndexOf(".")), rest[0].slice(rest[0].lastIndexOf(".") + 1)]; out = await module.split(".").reduce((at, p) => at[p], S)[func](...JSON.parse(rest[1] || "[]")); }
} catch (e) { out = e instanceof S.PyError ? { error: e.name, message: e.message } : { error: "JS " + (e && e.name), message: String(e && e.stack || e) }; }
console.log(JSON.stringify(sorted(out), null, 1));
