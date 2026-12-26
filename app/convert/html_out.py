"""Write one presentation as a snapshot: one file that opens without a server or the internet
(./slide export, through app/convert/cli.py; this is app/convert/html_out.py).

It does not go through the neutral model (model.py): the file is the viewer itself, bundled, so it
reads app/viewer/, app/theme/ and app/core/ files to pack them (and nothing of app/editor/). Its PDF
is printed from that file by a browser (pdf_out.py); --pptx and --beamer go through the front
(export() in __init__.py) and the model.

The file is the viewer the tool serves (viewer/), compiled into one page with everything packed
inside: reveal.js, only the plugins the slides use, the theme, theme/deck.js, the viewer's Read
mode and cockpit, every slide, and every file the slides use as data: addresses, each file once
by its content's hash however many slides hold a copy of it (data["files"]). The same code and the same
look as presenting from the editor; only where the talk comes from differs. It opens in Read
mode: the slides to step through, each with its handout text and the reader's own notes, which
stay in the reader's browser and download as Markdown. Present starts the speaker view (the
filmstrip, the Teleprompter, the overview's search, the controls) and the audience's window,
both opened from the file itself and kept in step without a server. ?single shows the talk on
this screen only. Nothing in it can be edited. It is a snapshot: its name carries the day, and
the file says when and from which version it was made. The presenter view's filmstrip shows a
small picture of each slide (240×135, WebP or JPEG) drawn into the file by Chromium
(html_thumbs.py, beside this file); without Chromium, or with --no-thumbs, it shows the slides' titles.

By default the speaker notes are taken out of the file, not hidden, and so are
the slides marked data-export="presenter-only": the speaker view runs without notes. --with-notes
(Include the speaker notes) keeps them in, and the file says so on every view. Hidden slides are never in it. A YouTube player cannot work in a file opened from disk, so each video becomes
its poster picture with a link to the video at the right time: its own poster (a file of the slide), else YouTube's picture,
fetched unless --no-posters.

--pdf prints landscape pages in pairs: a slide, then its handout text, from a cover pair on;
--slides-only prints one slide per page, as reveal.js does; --notes adds the speaker notes.

--pptx writes a PowerPoint file instead (app/convert/: the text in placeholders, editable), with a
list beside it of what it shows differently. A file to share and edit hides nothing (Benjamin,
2026-12-08): it carries the speaker notes unless --no-notes, and the parts for the presenter only
(slides marked presenter-only, events for the Presenter view and what only they show) as ordinary
content unless --no-presenter; the two apart, both for a copy to hand out. The places
of what the layouts arrange are measured by drawing every slide in the browser that draws slide
pictures (app/backend/shot.py, measure); without one, or with --no-browser, they are estimated.
--beamer writes a Beamer .tex for pdflatex the same way, its pictures in <name>-files/ beside it,
the speaker notes as \\note.

usage: ./slide export <presentation> [--with-notes] [--pdf [--slides-only] [--notes] | --pptx | --beamer [--no-notes] [--no-presenter] [--no-browser]] [--out FILE] [--force] [--no-video] [--no-posters]
"""
import argparse
import base64
import datetime
import hashlib
import html
import json
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.parse
import urllib.request

sys.dont_write_bytecode = True
import deck  # noqa: E402  (app/backend/, on the path from the package's front)
import looks  # noqa: E402  (themes and layouts, the library's own first)
if os.path.join(deck.ROOT, "format") not in sys.path:
    sys.path.insert(0, os.path.join(deck.ROOT, "format"))
import sanitize  # noqa: E402  (format/sanitize.py: what a reader must not run, taken out of every slide written)

REVEAL = os.path.join(deck.vendor_dir(), "reveal.js", "dist")
KATEX = os.path.join(deck.vendor_dir(), "katex", "dist")
HIGHLIGHT = os.path.join(deck.vendor_dir(), "highlight")  # reveal.js's code highlighter, split (app/backend/fetch-vendor.py)
BIG_VIDEO = 15 * 1024 * 1024
THUMBS = "@@slide-deck-thumbs@@"  # where the filmstrip's pictures go into the file, once drawn
THUMB_SIZE = (240, 135)
HERE = os.path.dirname(os.path.abspath(__file__))  # (pdf_out.py and html_thumbs.py, run apart under uv with Playwright)
import browsers  # noqa: E402  (which browser prints the PDF and draws the filmstrip: an installed one first)


def read(path, binary=False):
    with open(path, "rb" if binary else "r", **({} if binary else {"encoding": "utf-8"})) as f:
        return f.read()


def highlighter(source):
    """The code highlighter and every language the slides' code blocks name that it does not
    have (as theme/deck.js: languages): the file colours its code offline as the tool does."""
    later = json.loads(read(os.path.join(HIGHLIGHT, "languages.json")))
    classes = re.findall(r"""(?is)<code\b[^>]*?\sclass\s*=\s*["']([^"']*)["']""", source)
    names = sorted({later[c] for c in (re.sub(r"^lang(?:uage)?-", "", c.lower()) for found in classes for c in found.split()) if c in later})
    return [read(os.path.join(HIGHLIGHT, "highlight.js"))] + [read(os.path.join(HIGHLIGHT, "languages", name + ".js")) for name in names]


def size(count):
    return f"{count / 1048576:.1f} MB" if count >= 1048576 else f"{count / 1024:.0f} kB"


def data_uri(blob, mime):
    return f"data:{mime};base64," + base64.b64encode(blob).decode("ascii")


def inline_script(code):
    # "</script" inside the code would end the element early; this spelling means the same in JavaScript.
    return "<script>" + re.sub(r"(?i)</(script)", r"<\\/\1", code) + "</script>"


def katex_css():
    """KaTeX's stylesheet with its fonts inside: woff2 only, which every current browser reads."""
    css = read(os.path.join(KATEX, "katex.min.css"))
    css = re.sub(r',url\(fonts/[^)]+\.(?:woff|ttf)\) format\("[a-z0-9]+"\)', "", css)
    return re.sub(r"url\(fonts/([^)]+\.woff2)\)",
                  lambda m: "url(" + data_uri(read(os.path.join(KATEX, "fonts", m.group(1)), True), "font/woff2") + ")", css)


def ui_fonts_inside(css):
    """core/chrome.css with the interface's upright Cantarell inside and its italics left out (the browser slants the
    upright where the interface has italic), so an export carries 90 kB of font, not 130."""
    css = re.sub(r"@font-face \{ font-family: Cantarell; src: url\(\"fonts/Cantarell-(?:Bold)?Italic\.woff2\"\)[^}]*\}\n", "", css)
    return re.sub(r'url\("fonts/(Cantarell-VF\.woff2)"\)',
                  lambda m: 'url("' + data_uri(read(os.path.join(deck.APP, "core", "fonts", m.group(1)), True), "font/woff2") + '")', css)


def fetch_poster(video_id):
    """The video's still picture from YouTube, or None when offline. Only the picture is fetched."""
    for quality in ("sddefault", "hqdefault"):
        try:
            with urllib.request.urlopen(f"https://i.ytimg.com/vi/{video_id}/{quality}.jpg", timeout=10) as r:
                blob = r.read()
            if len(blob) > 2000:  # a missing size comes back as a tiny grey placeholder
                return data_uri(blob, "image/jpeg")
        except OSError:
            continue
    return None


def about(notes):
    """What the file says about itself: when it was made, from which version of the library, and whether it holds speaker notes."""
    now = datetime.datetime.now()
    when = now.strftime("%Y-%m-%d %H:%M")  # (also the key a reader's notes are kept under: unchanged)
    known, commit = deck.git(deck.HOME, "rev-parse", "--short", "HEAD")
    changed = False
    if known:
        changed = bool(deck.git(deck.HOME, "status", "--porcelain", "--", "slides", "presentations")[1].strip())
        version = f"version {commit.strip()}" + (" with changes not yet committed" if changed else "")
    else:
        version, commit = "slides not in git", ""
    # Plain words on screen (cohesion audit 19); the version (git's) is in `version`, shown on hover.
    made = f"Made {now.day} {now.strftime('%b %Y, %H:%M')}" + (", with changes not yet saved as a version" if changed else "") + ". "
    line = made + ("Holds the speaker notes: not for the audience." if notes else "Your notes stay in this browser.")
    return {"exported": when, "commit": commit.strip(), "version": version, "notes": bool(notes), "line": line}


def prepare(name, args):
    """The presentation as the browser wants it, with everything it refers to inside."""
    data = deck.bundle(name)
    assets = ""
    files = {}  # every file a slide uses, once by its content's hash, however many slides hold a copy of it
    shrinking = {}  # digest -> (path, type): pictures to draw smaller, with --shrink
    posters, report = {}, {"youtube": 0, "posters": 0, "videos": [], "dropped": [], "missing": [], "left": 0, "texts": 0, "cleaned": 0}
    report["left"] = deck.for_readers(data, keep_notes=args.with_notes)
    report["texts"] = sum(1 for s in data["slides"] if deck.manuscript_of(s["text"]))
    # The tool's own picture of a slide is the audience's only when nothing on it waits for a step or plays.
    report["plain"] = [not re.search(r"\bfragment\b|<video\b|<audio\b|<youtube-video\b|class=\"events\"", s["text"]) for s in data["slides"]]
    data["thumbs"] = None if args.pdf or args.no_thumbs else THUMBS
    data["snapshot"] = True
    data["start"] = args.start
    data["onlyWithText"] = bool(args.only_with_text)
    data["about"] = about(args.with_notes)

    def youtube(match):
        attributes = match.group(1)
        source = re.search(r"""\bsrc\s*=\s*["']([^"']*)["']""", attributes)
        video_id = deck.youtube_id(source.group(1)) if source else None
        report["youtube"] += 1
        if re.search(r"""\bposter\s*=\s*["'][^"']+["']""", attributes):  # (its own poster, a file of the slide: bundled with them, nothing fetched)
            return match.group(0)
        if video_id and not args.no_posters and video_id not in posters:
            posters[video_id] = fetch_poster(video_id)
        return match.group(0)

    def drop_video(match):
        named = deck.files_of(match.group(0))
        path = os.path.join(assets, named[0]) if named and assets else ""
        label = named[0] if named else "a video"
        if os.path.isfile(path):
            label += f" ({size(os.path.getsize(path))})"
        report["dropped"].append((label, "video"))
        poster = re.search(r"""\bposter\s*=\s*["']([^"']*)["']""", match.group(0))
        picture = f'<img src="{poster.group(1)}" alt="">' if poster else ""
        return f'{picture}<p class="video-missing">Video not included in this file: {html.escape(label)}</p>'

    def drop_sound(match):
        """A sound left out as a video is (--no-video, a page to read, paper): its player's bar where it stood, with the
        file's name (on paper only the name: the PDF shows the player's box)."""
        named = deck.files_of(match.group(0))
        path = os.path.join(assets, named[0]) if named and assets else ""
        label = named[0] if named else "a sound"
        if os.path.isfile(path):
            label += f" ({size(os.path.getsize(path))})"
        report["dropped"].append((label, "sound"))
        style = re.search(r"""\bstyle\s*=\s*(["'])(.*?)\1""", match.group(1))
        placed = f' style="{html.escape(style.group(2))}"' if style else ""
        said = (named[0] if named else "Sound") if args.pdf else f"Sound not included in this file: {label}"
        return f'<div class="audio-box"{placed}>{html.escape(said)}</div>'

    def asset(written, relative):
        path = os.path.normpath(os.path.join(assets, relative))
        if not assets or not path.startswith(assets + os.sep) or not os.path.isfile(path):
            report["missing"].append(relative)
            return None
        mime = mimetypes.guess_type(path)[0] or "application/octet-stream"
        blob = read(path, True)
        digest = hashlib.sha256(blob).hexdigest()[:20]
        if digest not in files:
            files[digest] = data_uri(blob, mime)
            if mime.startswith(("video/", "audio/")):
                report["videos"].append((relative, len(blob), "sound" if mime.startswith("audio/") else "video"))
            # "Shrink embedded pictures": the picture is drawn smaller after the slides are read (one browser run for all).
            if getattr(args, "shrink", 0) and mime in ("image/jpeg", "image/png", "image/webp"):
                shrinking[digest] = (path, mime)
        return "deck-file:" + digest  # theme/deck.js reads it from data["files"]

    for slide in data["slides"]:
        # A slide's own files lie in its folder in the library; they are read from there.
        assets = os.path.join(deck.slides_dir(), slide["assets"]) if slide.get("assets") else ""
        slide["assets"] = ""  # in the file everything is inside it; nothing is fetched from a folder
        # Written without what a reader must not run (format/sanitize.py; the file's own reader cleans it again as it draws).
        text, cleaned = sanitize.clean(slide["text"])
        report["cleaned"] += 1 if cleaned else 0
        text = re.sub(r"<youtube-video\b([^>]*)>", youtube, text)
        if args.no_video:
            text = re.sub(r"(?is)<video\b[^>]*>.*?</video>", drop_video, text)
            text = re.sub(r"(?is)<audio\b([^>]*)>.*?</audio>", drop_sound, text)
        # A sound's bar says its file's name (theme/deck.js, soundBars); inside the file the sound has none, so it is said
        # as the player's title, unless it has one.
        text = re.sub(r"""(?is)<audio\b(?![^>]*\stitle\s*=)([^>]*)>""",
                      lambda m: f'<audio title="{html.escape(os.path.basename((deck.files_of(m.group(0)) or [""])[0]))}"{m.group(1)}>' if deck.files_of(m.group(0)) else m.group(0), text)
        slide["text"] = deck.rewrite_files(text, asset)
    if shrinking:
        report["shrunk"] = shrink(shrinking, files, args)
    data["files"] = files
    # Each poster is stored once, however many slides show that video.
    data["posters"] = {video_id: uri for video_id, uri in posters.items() if uri}
    report["posters"] = len(data["posters"])
    data["reveal"] = {**data["reveal"], "hash": True}
    if args.pdf:
        data["reveal"].update({"pdfSeparateFragments": bool(args.steps), "showNotes": "separate-page" if args.slides_only and args.with_notes else False})
    return data, report


def build(name, args):
    if not os.path.isfile(os.path.join(REVEAL, "reveal.js")):
        raise deck.DeckError("reveal.js is not installed yet; run ./install first")
    data, report = prepare(name, args)
    source = "\n".join(s["text"] for s in data["slides"])
    wants = {
        "code": bool(re.search(r"<pre[\s>]", source)),
        "maths": "\\(" in source or "\\[" in source or "$$" in source,
    }
    # deck.css first, as on the served pages: its first line names the cascade's layers; the rest each in its layer.
    styles = [read(os.path.join(deck.APP, "theme", "deck.css")),
              looks.layered("vendor", read(os.path.join(REVEAL, "reset.css"))), looks.layered("vendor", read(os.path.join(REVEAL, "reveal.css")))]
    scripts = [read(os.path.join(REVEAL, "reveal.js"))]
    if wants["code"]:
        scripts += highlighter(source)
    if wants["maths"]:
        styles.append(looks.layered("vendor", katex_css()))
        scripts += [read(os.path.join(KATEX, "katex.min.js")), read(os.path.join(KATEX, "contrib", "auto-render.min.js"))]
    if data.get("references"):  # citations and the References slide (theme/references.js), inside the file as everything else
        styles.append(read(os.path.join(deck.APP, "theme", "references.css")))
        scripts.append(read(os.path.join(deck.APP, "theme", "references.js")))
    if re.search(r"""<aside\b[^>]*\bclass\s*=\s*["'][^"']*(?<![\w-])events(?![\w-])""", source, re.I):  # a slide's events list (theme/events.js plays it)
        scripts.append(read(os.path.join(deck.APP, "theme", "events.js")))
    if "data-continues=" in source:  # linked areas (theme/flow.js)
        scripts.append(read(os.path.join(deck.APP, "theme", "flow.js")))
    if re.search(r"<figure\b[^>]*\bdata-chart=", source):  # a chart drawn from its table (theme/chart.js)
        scripts.append(read(os.path.join(deck.APP, "theme", "chart.js")))
    # The layouts and the theme as the served pages have them, the library's own where it has
    # one (app/backend/looks.py), with the files they name (logos, fonts) inside.
    styles.append(looks.layouts_css())
    theme = str(data["theme"].get("name") or "")
    styles.append(looks.theme_css(theme if re.match(r"^[a-z0-9-]+$", theme) else "", inline=True))
    styles.append("\n".join(looks.slide_font_faces(looks.slide_fonts(source), inline=True)))  # (a slide's own fonts: the ones it names, inside)
    # The viewer (viewer/), as the tool serves it: Study mode and the cockpit, each with its styles
    # switched off until its mode is the one shown (viewer.js turns them on), since they style the
    # whole page. The tool's page colours and the exporter's preferences (keys, the Teleprompter's
    # pace) are what the tool's pages get from /core/chrome-user.css.
    import prefs  # noqa: E402  (app/backend/prefs.py)
    chrome = ui_fonts_inside(read(os.path.join(deck.APP, "core", "chrome.css"))) + "\n" + prefs.css()
    gated = [("study present", chrome), ("study present", read(os.path.join(deck.APP, "viewer", "shell.css"))), ("study", read(os.path.join(deck.APP, "viewer", "study.css"))),
             ("present", read(os.path.join(deck.APP, "viewer", "present.css"))), ("study present", read(os.path.join(deck.APP, "core", "coach.css")))]
    payload = json.dumps(data, ensure_ascii=False).replace("</", "<\\/").replace("<!--", "<\\!--")
    # The overview's search is the tool's one scorer (core/fuzzy.js), as on the served pages.
    scripts += ["window.SLIDE_DECK = " + payload + ";"] + [read(os.path.join(deck.APP, *part)) for part in (
        ("core", "core.js"), ("core", "sanitize.js"), ("core", "fuzzy.js"), ("core", "coach.js"), ("viewer", "viewer.js"), ("viewer", "shell.js"), ("viewer", "study.js"),
        ("core", "icons.js"), ("core", "registry.js"), ("core", "menu.js"), ("core", "bar.js"), ("theme", "markbar.js"), ("viewer", "present.js"), ("viewer", "preflight.js"), ("theme", "deck.js"))]
    # The marking tools, held as text and run when first asked for, as the served pages fetch them then.
    marking = "" if args.pdf else ('<script type="text/plain" id="deck-annotate">'
                                   + re.sub(r"(?i)</(script)", r"<\\/\1", read(os.path.join(deck.APP, "theme", "annotate.js"))) + "</script>\n")

    title = (data["title"] + (" (with speaker notes)" if args.with_notes else "")).replace("&", "&amp;").replace("<", "&lt;")
    page = ('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
            '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
            f'<meta name="generator" content="slide-deck export, {data["about"]["exported"]}, {data["about"]["version"]}">\n'
            f"<title>{title}</title>\n"
            # The tab's icon, inline (core/icons/, a placeholder until 1.0); Read switches to its own (core.js).
            + '<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,'
            + urllib.parse.quote(read(os.path.join(deck.APP, "core", "icons", "present.svg")).strip()) + '">\n'
            + "\n".join(f"<style>{s}</style>" for s in styles)
            + "\n" + "\n".join(f'<style data-viewer="{modes}" media="not all">{s}</style>' for modes, s in gated)
            + "\n</head>\n<body>\n" + marking
            + "\n".join(inline_script(s) for s in scripts)
            + "\n</body>\n</html>\n")
    report["plugins"] = [k for k in ("code", "maths") if wants[k]]
    report["slides"] = len(data["slides"])
    return page, report


def print_pdf(html_path, pdf_path, mode="pairs"):
    """Print with a Chromium or Chrome on PATH, else with Playwright's own Chromium; both are
    driven by Playwright under uv (see pdf_out.py, beside this file, for why). Returns what printed it,
    or None when nothing on this machine can."""
    if not shutil.which("uv"):
        return None
    script = os.path.join(HERE, "pdf_out.py")
    base = ["uv", "run", "--quiet", "--with", deck.PLAYWRIGHT, "python", "-B", script, "--" + mode, html_path, pdf_path]
    errors = []
    for executable in browsers.choices():  # an installed Chrome, Chromium or Edge, then Playwright's own
        if os.path.exists(pdf_path):
            os.remove(pdf_path)
        result = subprocess.run(base + ([executable] if executable else []), capture_output=True, text=True, timeout=300)
        if result.returncode == 0 and os.path.isfile(pdf_path):
            return os.path.basename(executable) if executable else "Playwright's Chromium"
        errors.append(result.stderr.strip().splitlines()[-1] if result.stderr.strip() else "no output")
    print("export: " + "; ".join(errors), file=sys.stderr)
    return None


def shrink(shrinking, files, args):
    """The pictures, drawn to fit in args.shrink × args.shrink pixels at args.quality, put into
    `files` in place of the originals; returns how many were made smaller. Needs uv and Playwright's
    Chromium, as the PDF does; without them the pictures are kept as they are, and it says so."""
    import tempfile  # noqa: PLC0415
    folder = tempfile.mkdtemp(prefix="slide-deck-shrink-")
    jobs = {digest: os.path.join(folder, digest + os.path.splitext(path)[1]) for digest, (path, _mime) in shrinking.items()}
    lines = "".join(json.dumps({"path": shrinking[d][0], "out": out, "max": args.shrink, "quality": args.quality}) + "\n" for d, out in jobs.items())
    try:
        done = subprocess.run(["uv", "run", "--offline", "--quiet", "--with", deck.PLAYWRIGHT, "python", "-B", os.path.join(deck.ROOT, "app", "backend", "shrink_pictures.py")],
                              input=lines, capture_output=True, text=True, timeout=60 + 3 * len(jobs))
    except (OSError, subprocess.TimeoutExpired) as e:
        print(f"export: pictures kept as they are; shrinking them needs uv and Playwright's Chromium ({e})", file=sys.stderr)
        return 0
    made = 0
    for digest, out in jobs.items():
        if os.path.isfile(out):
            files[digest] = data_uri(read(out, True), shrinking[digest][1])
            made += 1
    import shutil  # noqa: PLC0415
    shutil.rmtree(folder, ignore_errors=True)
    if done.returncode:
        print("export: some pictures were kept as they are: " + (done.stderr.strip().splitlines() or ["no reason given"])[-1], file=sys.stderr)
    return made


def draw_thumbs(name, page, report, folder):
    """The filmstrip's small pictures (html_thumbs.py, beside this file), one per slide, drawn from the file
    itself in a headless Chromium; the tool's cached picture of a slide is only made smaller where it
    is this talk's in this look (no slide left out before it, no steps, no video). Returns the data
    URIs, or None when no browser could draw them (the filmstrip then shows titles), and what drew them."""
    import tempfile  # noqa: PLC0415
    cached = [None] * report["slides"]
    if not report["left"]:
        try:
            keys = [s["thumb"] for s in deck.describe(name)["slides"]]
        except deck.DeckError:
            keys = []
        if len(keys) == report["slides"]:
            for i, key in enumerate(keys):
                path = os.path.join(deck.thumbnails_dir(), key + ".png")
                if report["plain"][i] and os.path.isfile(path):
                    cached[i] = path
    handle, temporary = tempfile.mkstemp(prefix=f".{name}-thumbs-", suffix=".html", dir=folder)
    with os.fdopen(handle, "w", encoding="utf-8") as f:
        f.write(page)
    job = json.dumps({"html": temporary, "width": THUMB_SIZE[0], "height": THUMB_SIZE[1], "quality": 0.8, "slides": [{"cached": c} for c in cached]})
    script = os.path.join(HERE, "html_thumbs.py")
    try:
        import importlib.util  # noqa: PLC0415
        if importlib.util.find_spec("playwright"):
            base = [sys.executable, "-B", script]
        elif shutil.which("uv"):
            base = ["uv", "run", "--quiet", "--with", deck.PLAYWRIGHT, "python", "-B", script]
        else:
            return None, "no Playwright (it needs uv, or Playwright installed for Python)"
        why = "no output"
        for executable in browsers.choices():
            try:
                done = subprocess.run(base + ([executable] if executable else []), input=job, capture_output=True, text=True, timeout=120 + 5 * len(cached))
            except (OSError, subprocess.TimeoutExpired) as e:
                why = str(e)
                continue
            if done.returncode == 0:
                got = json.loads(done.stdout)
                report["thumbs_reused"] = sum(1 for c, t in zip(cached, got["thumbs"]) if c and t)
                return got["thumbs"], got
            why = (done.stderr.strip().splitlines() or ["no output"])[-1]
        return None, why
    finally:
        os.remove(temporary)


def copy_name(name, args):
    """The presentation's one automatic copy (Benjamin, 2026-12-01): <name>.html, or "<name> (with
    notes).html" when the speaker notes are in it; the PDF likewise. No date in the name: the file's
    own date says when."""
    return f"{name}{' (with notes)' if args.with_notes else ''}{'.pdf' if args.pdf else '.html'}"


def copy_folder(name):
    """presentations/<name>/exports/."""
    return deck.presentation_exports(name)


def keep_one_copy(name, args, written):
    """The automatic copy is one file per kind (HTML, PDF): the other variant (with or without the
    speaker notes) is removed, so a file one hands to students never has notes by surprise."""
    other = copy_name(name, argparse.Namespace(**{**vars(args), "with_notes": not args.with_notes}))
    stale = os.path.join(os.path.dirname(written), other)
    if os.path.isfile(stale) and os.path.realpath(stale) != os.path.realpath(written):
        os.remove(stale)


def pdf_backup(name, folder):
    """Beside the HTML copy, <name>.pdf: the slides only, without notes, refreshed on every Export. A
    backup to present from if the tool or the browser fails (Benjamin, 2026-12-01). Without Chromium
    it is skipped with a notice; the HTML export is done either way."""
    target = os.path.join(folder, f"{name}.pdf")
    done = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", name, "--pdf", "--slides-only", "--out", target, "--no-copy", "--no-pdf-backup", "--force"],
                          capture_output=True, text=True, env={**os.environ, "SLIDE_DECK_HOME": deck.HOME})
    if done.returncode == 0:
        print(f"  the PDF backup: {deck.shown(target)} (the slides, no notes)")
    else:
        print("  no PDF backup this time: " + ((done.stderr.strip().splitlines() or ["it could not be printed"])[0]), file=sys.stderr)


def converted(name, fmt, args):
    """--pptx, --beamer: the presentation in another program's format (app/convert/: deck_in, then the
    format's writer), its report beside it. The browser that draws slide pictures measures every slide
    first and draws its SVG, WebP and AVIF pictures as PNG, which every program reads (pdflatex too)."""
    from . import FORMATS, WITH_NOTES, export as write_as, looks as looks_from, measured as from_browser  # noqa: PLC0415 (the front, through the model)
    import shot  # noqa: PLC0415  (the browser that draws slide pictures, here measuring them)
    started = time.perf_counter()
    out = os.path.abspath(args.out) if args.out else os.path.join(copy_folder(name), name + FORMATS[fmt][2])
    os.makedirs(os.path.dirname(out), exist_ok=True)
    deck.load(name)  # (a presentation that is not there is said before a browser is started)
    sent, why = (None, "") if args.no_browser else shot.measure(name)
    if why:
        print(f"export: the places are estimated, as no browser measured them: {why}", file=sys.stderr)
    measured, pictures = from_browser(sent)
    out, said = write_as(name, fmt, out, measured, args.with_notes, pictures, looks_from(sent), not args.no_presenter)
    took = f"{size(os.path.getsize(out))}, in {time.perf_counter() - started:.1f} s"
    if fmt == "beamer":
        print(f"wrote {deck.shown(out)}: a Beamer .tex with its pictures in {os.path.splitext(os.path.basename(out))[0]}-files/, {took}; "
              "compile it with pdflatex, twice")
    else:
        print(f"wrote {deck.shown(out)}: a PowerPoint file, {took}; its text editable (opened in LibreOffice so far; PowerPoint and Google Slides are untried)"
              + ("; the places as the browser drew them" if measured else ""))
    if not args.with_notes:
        print("  speaker notes are not in the file" + (" (--no-notes)" if fmt in WITH_NOTES else "; --with-notes includes them"))
    elif fmt in WITH_NOTES:
        print("  with the speaker notes" + (", as PowerPoint shows them to the presenter" if fmt == "pptx" else " (\\note)") + "; --no-notes leaves them out")
    else:
        print("  WITH SPEAKER NOTES: keep it for yourself; do not hand it out")
    if fmt in WITH_NOTES:
        print("  presenter-only parts are " + ("left out (--no-presenter)" if args.no_presenter else "ordinary content in it; --no-presenter leaves them out")
              + ("" if args.no_presenter and not args.with_notes else "; a copy to hand out is --no-notes --no-presenter"))
    if said:
        print(f"  {len(said)} thing(s) shown differently from the presentation, listed in {deck.shown(out + '.txt')}")
    return 0


def main(argv=None):
    parser = argparse.ArgumentParser(
        prog="./slide export",
        description="Write a presentation as one snapshot file into exports/: the presentation with two modes, Present and Read, that "
                    "needs no server and no internet. With --pdf, landscape pages in pairs: each slide, then its slide notes.")
    parser.add_argument("presentation")
    parser.add_argument("--with-notes", action="store_true", help="include the speaker notes: with the speaker notes, which the speaker "
                        "view shows, and the slides marked presenter-only; the file says so on every view. Without it "
                        "the notes are taken out of the file, not hidden")
    parser.add_argument("--pdf", action="store_true", help="a PDF instead: a cover pair, then each slide followed by a page with its slide notes")
    parser.add_argument("--pptx", action="store_true", help="a PowerPoint file instead (presentations/<name>/exports/<name>.pptx), its text editable, "
                        "with the speaker notes and the presenter-only parts as ordinary content; what it shows differently is listed beside it in <name>.pptx.txt")
    parser.add_argument("--no-notes", action="store_true", help="with --pptx or --beamer: leave the speaker notes out")
    parser.add_argument("--no-presenter", action="store_true", help="with --pptx or --beamer: leave out presenter-only parts (slides marked presenter-only, "
                        "events for the Presenter view and what only they show); a copy to hand out is --no-notes --no-presenter")
    parser.add_argument("--beamer", action="store_true", help="a Beamer .tex for pdflatex instead (presentations/<name>/exports/<name>.tex, "
                        "its pictures in <name>-files/ beside it), with the speaker notes as \\note and the presenter-only parts as ordinary content; "
                        "what it shows differently is listed in <name>.tex.txt")
    parser.add_argument("--no-browser", action="store_true", help="with --pptx or --beamer: place what the layouts arrange by an estimate, "
                        "without the browser that otherwise draws every slide to measure it (and draws SVG and WebP pictures as PNG)")
    parser.add_argument("--slides-only", action="store_true", help="with --pdf: one slide per page and nothing else")
    parser.add_argument("--notes", action="store_true", help="with --pdf: the speaker notes too (on the text pages, or with --slides-only each on a page after its slide)")
    parser.add_argument("--steps", action="store_true", help="with --pdf --slides-only: one page per step of a slide that reveals in steps")
    parser.add_argument("--out", metavar="FILE", help="where to write (default: the presentation's own copy, presentations/<name>/exports/<name>.html or .pdf); "
                        "the presentation's copy is refreshed too, unless --no-copy")
    parser.add_argument("--no-copy", action="store_true", help="with --out: leave the presentation's own copy as it is")
    parser.add_argument("--no-pdf-backup", action="store_true", help="do not refresh the PDF backup (<name>.pdf, the slides only, no notes) beside the HTML copy")
    parser.add_argument("--shrink", type=int, nargs="?", const=1920, default=0, metavar="PX", help="draw embedded pictures smaller, to fit in PX × PX (1920 when no number)")
    parser.add_argument("--quality", type=float, default=0.85, help="with --shrink: JPEG and WebP quality, 0.3 to 1 (0.85)")
    parser.add_argument("--force", action="store_true", help="write over a file of today's name instead of adding the time to the new one")
    parser.add_argument("--no-video", action="store_true", help="leave local videos and sounds out; show a video's poster and a note, a sound's name")
    parser.add_argument("--no-posters", action="store_true", help="do not fetch YouTube poster pictures (stay offline)")
    parser.add_argument("--no-thumbs", action="store_true", help="no small pictures of the slides for the presenter view's filmstrip (it shows their titles); "
                        "drawing them needs Chromium, as the PDF does")
    parser.add_argument("--open", choices=("read", "single", "present"), default="read",
                        help="the mode the file opens in: read (default: the slides with their text and the reader's own notes) or single "
                             "(the presentation on this screen); its Present button starts the presenter view either way")
    # The handout's flags: a file that opens as one page to read (?page), only the slides with slide
    # notes on it. Hidden, and still here because reading-check opens the file they make.
    parser.add_argument("--handout", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--only-with-text", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args(argv)
    name = args.presentation
    # (Read is the mode called "study" inside the viewer; present without the presenter view is single.)
    args.start = {"read": "study", "present": "single"}.get(args.open, args.open)
    if args.pptx or args.beamer:
        from . import WITH_NOTES  # noqa: PLC0415 (the front: which formats carry the notes by default)
        fmt, flag = ("pptx", "--pptx") if args.pptx else ("beamer", "--beamer")
        clash = [other for other, on in (("--beamer", args.pptx and args.beamer), ("--pdf", args.pdf), ("--slides-only", args.slides_only), ("--notes", args.notes),
                                       ("--steps", args.steps), ("--handout", args.handout), ("--only-with-text", args.only_with_text), ("--shrink", args.shrink),
                                       ("--no-copy", args.no_copy), ("--open", args.open != "read")) if on]
        if clash:
            parser.error(f"{flag} does not go with {', '.join(clash)}: "
                         + ("a PowerPoint file is one file of slides" if fmt == "pptx" else "a Beamer .tex is one file of slides")
                         + " (--no-notes, --no-presenter, --out, --force and --no-browser go with it)")
        if args.no_notes and (fmt not in WITH_NOTES or args.with_notes):
            parser.error(f"--no-notes does not go with {'--with-notes' if args.with_notes else flag}: "
                         + ("choose one" if args.with_notes else "its file has no speaker notes unless --with-notes"))
        args.with_notes = args.with_notes or (fmt in WITH_NOTES and not args.no_notes)
        try:
            return converted(name, fmt, args)
        except deck.DeckError as e:
            print(f"export: {e}", file=sys.stderr)
            return 1
    if args.no_browser:
        parser.error("--no-browser goes with --pptx or --beamer")
    if args.no_notes:
        parser.error("--no-notes goes with --pptx or --beamer; the other exports have no speaker notes unless --with-notes")
    if args.no_presenter:
        parser.error("--no-presenter goes with --pptx or --beamer; the other exports leave the slides marked presenter-only out unless --with-notes")
    if args.notes and not args.pdf:
        print("export: --notes goes with --pdf; this is the copy with speaker notes, as --with-notes makes it", file=sys.stderr)
    args.with_notes = args.with_notes or args.notes
    args.asked_no_video = args.no_video  # (what the person chose; a PDF or a page to read leaves clips out by itself)
    if args.handout and args.pdf:
        parser.error("--handout does not go with --pdf, which makes each slide followed by a page with its slide notes")
    elif args.handout:
        args.start = "page"
        args.no_video = True  # a page to read shows a video's poster and where to find it; the clip itself is not in it
    if args.only_with_text and args.start != "page":
        parser.error("--only-with-text goes with --handout")
    if args.slides_only and not args.pdf:
        parser.error("--slides-only goes with --pdf")
    if args.pdf:
        args.no_video = True  # paper shows a video's poster; the clip would only make the file larger
    started = time.perf_counter()
    try:
        page, report = build(name, args)
        built = time.perf_counter() - started
        copy = os.path.join(copy_folder(name), copy_name(name, args))
        out = os.path.abspath(args.out) if args.out else copy
        os.makedirs(os.path.dirname(out), exist_ok=True)
        if args.pdf:
            temporary = os.path.join(os.path.dirname(out), f".{name}-print.html")
            with open(temporary, "w", encoding="utf-8") as f:
                f.write(page)
            try:
                browser = print_pdf(temporary, out, "slides" if args.slides_only else "pairs")
            finally:
                os.remove(temporary)
            if not browser:
                print("export: nothing on this machine could print the PDF. It needs uv and either Chromium or "
                      "Chrome on the PATH or Playwright's Chromium (Firefox cannot print from a script).\n"
                      "By hand: export the file, open it with ?pairs (or ?print-pdf) after its name, then Ctrl+P and save as PDF "
                      "with background graphics on.", file=sys.stderr)
                return 1
            pages = len(re.findall(rb"/Type\s*/Page\b(?!s)", read(out, True)))
            print(f"wrote {deck.shown(out)}: {pages} pages, {size(os.path.getsize(out))} "
                  f"({report['slides']} slides{', with speaker notes' if args.with_notes else ''}, printed with {browser}) "
                  f"in {time.perf_counter() - started:.1f} s ({built:.1f} s to build the file)")
        else:
            if THUMBS in page:
                thumbs, how = draw_thumbs(name, page, report, os.path.dirname(out))
                bare = len(page.encode("utf-8"))
                page = page.replace(json.dumps(THUMBS), json.dumps(thumbs), 1)
                if thumbs:
                    added = len(page.encode("utf-8")) - bare + len(json.dumps(THUMBS)) - len("null")
                    report["thumbs"] = (sum(1 for x in thumbs if x), added, added / len(page.encode("utf-8")), how.get("type") or "")
                else:
                    report["thumbs_why"] = how
            with open(out, "w", encoding="utf-8") as f:
                f.write(page)
            parts = ", ".join(report["plugins"]) or "no plugins"
            print(f"wrote {deck.shown(out)}: {report['slides']} slides, {size(os.path.getsize(out))} "
                  f"(reveal.js with {parts}) in {time.perf_counter() - started:.1f} s; opens from disk in Read, with Present, no internet needed")
            print("  WITH SPEAKER NOTES: keep it for yourself; do not hand it out" if args.with_notes
                  else "  speaker notes are not in the file; --with-notes includes them")
            if report.get("thumbs"):
                count, added, share, kind = report["thumbs"]
                reused = report.get("thumbs_reused", 0)
                print(f"  the filmstrip's pictures: {count} of {report['slides']} slides, {kind.split('/')[-1].upper()} {THUMB_SIZE[0]}×{THUMB_SIZE[1]}, "
                      f"{size(added)} ({share:.1%} of the file)" + (f"; {reused} made from the tool's own pictures" if reused else ""))
            elif report.get("thumbs_why"):
                print(f"  no pictures in the presenter view's filmstrip this time (it shows the slides' titles): {report['thumbs_why']}. "
                      "Drawing them needs Chromium, as the PDF does.", file=sys.stderr)
        # The presentation folder's one copy: written (or refreshed from what was written elsewhere), the other variant removed.
        if not args.out or not args.no_copy:
            if os.path.realpath(out) != os.path.realpath(copy):
                os.makedirs(os.path.dirname(copy), exist_ok=True)
                shutil.copyfile(out, copy)
            keep_one_copy(name, args, copy)
            print(f"  the presentation's copy: {deck.shown(copy)}")
            if not args.pdf and not args.no_pdf_backup:
                pdf_backup(name, os.path.dirname(copy))
        if report.get("shrunk"):
            print(f"  {report['shrunk']} picture(s) made smaller (at most {args.shrink} px)")
        print(f"  {report['texts']} of {report['slides']} slides have slide notes"
              + (f"; {report['left']} slide(s) marked presenter-only left out" if report["left"] else ""))
        if report["cleaned"]:
            print(f"  {report['cleaned']} slide(s) held a script, a handler or a javascript: address, which slide-deck does not run: left out of the file")
    except deck.DeckError as e:
        print(f"export: {e}", file=sys.stderr)
        return 1

    if report["youtube"]:
        pictures = (f"with {report['posters']} poster picture(s) fetched from YouTube" if report["posters"]
                    else "without poster pictures, as this ran offline or with --no-posters")
        print(f"  {report['youtube']} slide(s) link out to YouTube instead of playing, {pictures}. A presentation that "
              "must play offline needs the clip as a local file in the slide's folder.")
    for label, count, kind in report["videos"]:
        note = "; large, consider --no-video" if count > BIG_VIDEO else ""
        print(f"  {kind} inside the file: {label}, {size(count)}{note}")
    for label, kind in report["dropped"]:
        if args.asked_no_video:
            print(f"  left out (--no-video): {label}")
        else:  # (not a choice: paper and a page to read cannot play a clip)
            shown = "its player's bar with the file's name" if kind == "sound" else "its poster, if it has one, and a note"
            print(f"  {'a PDF' if args.pdf else 'a page to read'} cannot play the {kind} {label}: it shows {shown}")
    for label in sorted(set(report["missing"])):
        print(f"  ! {label} is used by a slide but is not there")
    return 0
