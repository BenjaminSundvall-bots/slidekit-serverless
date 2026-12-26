#!/usr/bin/env python3
"""The small pictures an exported file carries for its filmstrip (html_out.py), one per slide; a script run
apart under Playwright (as pdf_out.py), never imported.

Each is drawn by the real renderer from the exported file itself, as the audience sees it (the
section bar, the footer, maths, a video's poster) with every step of the slide shown, then made
small in the browser: WebP when this Chromium can write it, else JPEG. A slide whose picture the
tool already has (its thumbnail cache, the same talk in the same look) is only made smaller.

It reads one JSON object on standard input:
  {"html": the exported file, "width": 240, "height": 135, "quality": 0.8,
   "slides": [{"cached": a PNG to make smaller, or null}, ...]}
and writes one JSON object: {"thumbs": [data URI or null, ...], "type": "image/webp", "browser": …}.
Exit status 3: no browser could be started.

usage: html_thumbs.py [chromium executable]   (else Playwright's own Chromium)
"""
import base64
import json
import pathlib
import sys

from playwright.sync_api import sync_playwright

# What only the person at the screen sees is left out: the control bar, the file's own label, reveal's arrows.
QUIET = """.deck-controls, .deck-about, .reveal .controls, .reveal .progress, .deck-hint, .st-full-hint { display: none !important; }
.reveal .slides section, .reveal .slides section *, .reveal .backgrounds, .reveal .backgrounds * { transition: none !important; animation: none !important; }"""

SHOW = """async (i) => {
  Reveal.slide(i, 0);
  const slide = Reveal.getCurrentSlide();
  for (const step of slide.querySelectorAll('.fragment')) step.classList.add('visible');
  await Promise.all([...slide.querySelectorAll('img')].map((image) => image.decode().catch(() => {})));
  await Promise.all([...slide.querySelectorAll('video')].map((video) => video.poster || video.readyState >= 2 ? null
    : new Promise((done) => { video.addEventListener('loadeddata', done, { once: true }); setTimeout(done, 1500); })));
  await document.fonts.ready;
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  return Reveal.getIndices().h === i;
}"""

SMALL = """async ([png, w, h, quality]) => {
  const image = new Image();
  image.src = png;
  await image.decode();
  // Halved in steps, so the small picture stays sharp (one large step drops lines).
  let source = image, sw = image.naturalWidth, sh = image.naturalHeight;
  while (sw / 2 >= w * 1.5) {
    const half = document.createElement('canvas');
    half.width = Math.round(sw / 2); half.height = Math.round(sh / 2);
    const c = half.getContext('2d'); c.imageSmoothingQuality = 'high';
    c.drawImage(source, 0, 0, half.width, half.height);
    source = half; sw = half.width; sh = half.height;
  }
  const out = document.createElement('canvas');
  h = Math.round(w * image.naturalHeight / image.naturalWidth);  // (the slide's own proportions: 4:3 is 240 × 180)
  out.width = w; out.height = h;
  const c = out.getContext('2d'); c.imageSmoothingQuality = 'high';
  c.drawImage(source, 0, 0, w, h);
  const webp = out.toDataURL('image/webp', quality);
  return webp.startsWith('data:image/webp') ? webp : out.toDataURL('image/jpeg', Math.min(0.9, quality + 0.05));
}"""


def main():
    job = json.load(sys.stdin)
    executable = sys.argv[1] if len(sys.argv) > 1 else None
    w, h, quality = job.get("width", 240), job.get("height", 135), job.get("quality", 0.8)
    thumbs = []
    with sync_playwright() as p:
        try:
            browser = p.chromium.launch(**({"executable_path": executable} if executable else {}))
        except Exception as e:  # noqa: BLE001
            print(f"no browser: {str(e).splitlines()[0]}", file=sys.stderr)
            return 3
        context = browser.new_context(viewport={"width": 1280, "height": 720})
        # The file needs nothing from outside; a slide that asks for the internet gets nothing.
        context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(("file:", "data:", "blob:")) else route.abort())
        page = context.new_page()
        small = context.new_page()
        opened = False
        for i, slide in enumerate(job["slides"]):
            try:
                if slide.get("cached"):
                    with open(slide["cached"], "rb") as f:
                        png = f.read()
                else:
                    if not opened:
                        page.goto(pathlib.Path(job["html"]).as_uri() + "?single#/0")
                        page.wait_for_selector("html.deck-ready", timeout=30000)
                        page.add_style_tag(content=QUIET)
                        page.evaluate("Reveal.configure({ transition: 'none', backgroundTransition: 'none' })")
                        # (the window as the slide's proportions, the presentation's size: a 4:3 slide with no sides)
                        ratio = page.evaluate("Reveal.getConfig().width / Reveal.getConfig().height")
                        if abs(ratio - 16 / 9) > 0.001:
                            page.set_viewport_size({"width": round(720 * ratio), "height": 720})
                            page.evaluate("Reveal.layout()")
                        opened = True
                    if not page.evaluate(SHOW, i):
                        raise RuntimeError("the slide could not be shown")
                    png = page.screenshot(type="png")
                thumbs.append(small.evaluate(SMALL, ["data:image/png;base64," + base64.b64encode(png).decode("ascii"), w, h, quality]))
            except Exception as e:  # noqa: BLE001 (one slide that cannot be drawn keeps its title)
                print(f"slide {i + 1}: {str(e).splitlines()[0]}", file=sys.stderr)
                thumbs.append(None)
        browser.close()
    kind = next((t.split(";")[0][5:] for t in thumbs if t), None)
    json.dump({"thumbs": thumbs, "type": kind, "browser": executable or "Playwright's Chromium"}, sys.stdout)
    return 0


if __name__ == "__main__":
    sys.exit(main())
