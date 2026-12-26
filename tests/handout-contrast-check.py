#!/usr/bin/env python3
"""Measure the contrast of every text on the handout surfaces, in every combination.

The handout is paper: a light page with dark ink, whatever the pages' mode and the talk's theme.
A fixture library is made (fixture.py) with the same slides in three talks, themed LiU, generic
light and generic dark. For the pages' dark and light mode, each talk is opened in the editor's
Handout focus and on the handout page (its side panel and its reading view, on screen and as
printed), and every element with text of its own, and the grey "No handout text" words, is
measured against the colour behind it: each must reach WCAG AA (4.5:1). Run by `./slide check --browser`.

usage: handout-contrast-check.py
"""
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import done, problems  # noqa: E402  (one copy for every check: a surface measured is a check)

# In the page: each element under `root` with text of its own (and an empty text's grey words), its colour
# and the first opaque colour behind it, both turned into sRGB by a canvas, and their contrast.
MEASURE = r"""
([root, skip]) => {
  const canvas = document.createElement("canvas"); canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const rgba = (css) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = "#000"; ctx.fillStyle = css; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const parse = (css) => { const m = css.match(/rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(",").map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; } return rgba(css); };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const behind = (el) => { for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c[3] > 0.5) return c; } return [255, 255, 255, 1]; };
  const fade = (el) => { let o = 1; for (let n = el; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity); return o; };
  const out = [];
  const top = document.querySelector(root);
  if (!top) return [{ what: "missing " + root, ratio: 0 }];
  const check = (el, color, what) => {
    const bg = behind(el), fg = parse(color), a = fg[3] * fade(el);
    const mixed = [0, 1, 2].map((k) => fg[k] * a + bg[k] * (1 - a));
    const l1 = lum(mixed), l2 = lum(bg);
    out.push({ what, ratio: (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05), color, bg: `rgb(${bg.slice(0, 3).join(",")})` });
  };
  for (const el of top.querySelectorAll("*")) {
    if (skip && el.closest(skip)) continue;
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height || getComputedStyle(el).visibility === "hidden") continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
    if (own) check(el, getComputedStyle(el).color, (el.className && typeof el.className === "string" ? "." + el.className.split(" ")[0] : el.localName) + ": " + el.textContent.trim().slice(0, 30));
    if (el.classList.contains("empty")) check(el, getComputedStyle(el, "::before").color, "placeholder: " + (el.dataset.placeholder || ""));
  }
  return out;
}
"""


LIGHTNESS = r"""
(selector) => {
  const canvas = document.createElement("canvas"); canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = getComputedStyle(document.querySelector(selector)).backgroundColor; ctx.fillRect(0, 0, 1, 1);
  const d = ctx.getImageData(0, 0, 1, 1).data;
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(d[0]) + 0.7152 * f(d[1]) + 0.0722 * f(d[2]);
}
"""


def backdrop(page, selector, mode, label):
    """The desk behind the paper follows the pages' mode: dark in dark, light in light."""
    lightness = page.evaluate(LIGHTNESS, selector)
    done[0] += 1
    if (mode == "dark" and lightness > 0.2) or (mode == "light" and lightness < 0.4):
        problems.append(f"{label}: the backdrop behind the paper is {'light' if lightness > 0.3 else 'dark'} (luminance {lightness:.2f}) in {mode} mode")


def measure(page, root, skip, label):
    found = page.evaluate(MEASURE, [root, skip])
    bad = [f"{f['what']!r} {f['ratio']:.2f}:1 ({f.get('color')} on {f.get('bg')})" for f in found if f["ratio"] < 4.5]
    done[0] += 1
    if not found:
        problems.append(f"{label}: nothing measured")
    elif bad:
        problems.append(f"{label}: {len(bad)} text(s) below AA, e.g. " + "; ".join(bad[:3]))
    return len(found)


def setup(work):
    outline = deck.load("check")["outline"]
    deck.save("light", {"title": "Generic light", "theme": {"name": "generic"}, "outline": outline})
    deck.save("dark", {"title": "Generic dark", "theme": {"name": "generic", "mode": "dark"}, "outline": outline})


def main():
    s = fixture.session(browser=False, setup=setup)
    work, base = s.work, s.base
    measured = 0
    for mode in ("dark", "light"):
        fixture.prefer(work, {"mode": mode})
        for talk in ("check", "light", "dark"):
            label = f"UI {mode}, {talk}"
            page = s.new_page(viewport=(1400, 900))
            page.goto(f"{base}/editor/?talk={talk}&slide=examples/plain/slide.html")
            page.wait_for_selector("html.deck-ready.editing")
            page.evaluate("SlideEditor.internal.setFocus('handout')")
            page.wait_for_selector(".hd-doc .hd-section")
            page.wait_for_timeout(400)
            measured += measure(page, ".hd-page", ".hd-shot, .reveal", f"{label}: the editor's Handout focus")
            backdrop(page, ".hd-doc", mode, f"{label}: the editor's Handout focus")
            page.goto(f"{base}/handout/?talk={talk}")
            page.wait_for_selector(".st-paper")
            page.wait_for_timeout(400)
            measured += measure(page, ".st-paper", ".reveal", f"{label}: Read's slide notes")
            # The printed page (Print in Read; the reading view on screen is gone, 2026-12-01), as the printer has it.
            page.evaluate("window.print = () => {}")
            page.locator(".vw-bar button[title^='Print']").click()
            page.locator(".vw-menu button", has_text="Print").first.click()
            page.wait_for_selector(".deck-reading.print-only", state="attached")
            page.emulate_media(media="print")
            measured += measure(page, ".deck-reading.print-only", ".reading-slide", f"{label}: the printed page")
            page.close()
    print(f"  handout contrast: {done[0] - len(problems)} of {done[0]} surfaces pass AA ({measured} texts measured)")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
