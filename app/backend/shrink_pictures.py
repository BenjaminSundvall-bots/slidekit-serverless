#!/usr/bin/env python3
"""Smaller copies of pictures, for Export's "Shrink embedded pictures" (2026-12-01).

Reads JSON lines on stdin, {"path", "out", "max", "quality"}, and writes each picture, scaled to
fit in max × max pixels, to `out`, in its own format (JPEG and WebP at `quality`, PNG lossless);
a picture that fits already is not written. Answers one JSON line each, {"path", "ok", "shrunk"}.
The browser draws it (a canvas), as the editor's "Shrink picture…" does, so the tool needs no image
library. Run with Playwright under uv: uv run --with playwright==1.64.1 python -B app/backend/shrink_pictures.py
"""
import base64
import json
import mimetypes
import os
import sys

from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import browsers  # noqa: E402

SHRINK = """async ([src, type, max, quality]) => {
  const picture = new Image();
  picture.src = src;
  await picture.decode();
  const k = Math.min(1, max / picture.naturalWidth, max / picture.naturalHeight);
  if (k >= 1) return null;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(picture.naturalWidth * k);
  canvas.height = Math.round(picture.naturalHeight * k);
  canvas.getContext("2d").drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL(type, quality);
}"""


def main():
    jobs = [json.loads(line) for line in sys.stdin if line.strip()]
    with sync_playwright() as p:
        browser, _which = browsers.launch(p)  # an installed Chrome, Chromium or Edge, else Playwright's own
        page = browser.new_page()
        for job in jobs:
            try:
                kind = mimetypes.guess_type(job["path"])[0] or "image/png"
                kind = kind if kind in ("image/jpeg", "image/webp") else "image/png"
                with open(job["path"], "rb") as f:
                    src = f"data:{kind};base64," + base64.b64encode(f.read()).decode("ascii")
                made = page.evaluate(SHRINK, [src, kind, int(job.get("max") or 1920), float(job.get("quality") or 0.85)])
                if made:
                    with open(job["out"], "wb") as f:
                        f.write(base64.b64decode(made.split(",", 1)[1]))
                print(json.dumps({"path": job["path"], "ok": True, "shrunk": bool(made)}), flush=True)
            except Exception as e:  # noqa: BLE001 (one picture that cannot be read is left as it is)
                print(json.dumps({"path": job["path"], "ok": False, "error": str(e)}), flush=True)
        browser.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
