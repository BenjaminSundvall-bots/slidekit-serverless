#!/usr/bin/env node
// A plain static host for the repository, as GitHub Pages is one: node tests/server/static.mjs [port] [/folder/]
// Serves the files under the given folder of the address (default "/"), index.html for a folder, and 404.html
// with status 404 for what is not there. No API: the tool's service worker (sw.js) is the server.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { REPO } from "./harness.mjs";
const port = Number(process.argv[2] || 8790), base = process.argv[3] || "/";
const KINDS = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", json: "application/json", jsonc: "application/json", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", webmanifest: "application/manifest+json", mp4: "video/mp4", toml: "text/plain", txt: "text/plain" };
http.createServer((request, response) => {
  const url = new URL(request.url, "http://x");
  let file = null;
  if (url.pathname.startsWith(base)) {
    const rel = path.normalize(decodeURIComponent(url.pathname.slice(base.length))).replace(/^(\.\.[/\\])+/, "");
    file = path.join(REPO, rel);
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
  }
  const found = file && fs.existsSync(file) && fs.statSync(file).isFile();
  const send = found ? file : path.join(REPO, "404.html");
  response.writeHead(found ? 200 : 404, { "Content-Type": KINDS[send.split(".").pop().toLowerCase()] || "application/octet-stream", "Cache-Control": "no-cache" });
  fs.createReadStream(send).pipe(response);
}).listen(port, "127.0.0.1", () => console.log(`static host on http://127.0.0.1:${port}${base}`));
