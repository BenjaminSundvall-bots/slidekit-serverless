// app/convert/html_out.py carried over: one presentation written as a snapshot, one file that opens without a server
// or the internet (Export on the pages, POST /api/export; in Python also ./slide export).
//
// It does not go through the neutral model: the file is the viewer itself, bundled, so it reads app/viewer/,
// app/theme/ and app/core/ files to pack them (and nothing of app/editor/).
//
// The file is the viewer the tool serves (viewer/), compiled into one page with everything packed inside: reveal.js,
// only the plugins the slides use, the theme, theme/deck.js, the viewer's Read mode and cockpit, every slide, and
// every file the slides use as data: addresses, each file once by its content's hash however many slides hold a copy
// of it (data["files"]). The same code and the same look as presenting from the editor; only where the talk comes
// from differs. It opens in Read mode: the slides to step through, each with its handout text and the reader's own
// notes, which stay in the reader's browser and download as Markdown. Present starts the speaker view (the filmstrip,
// the Teleprompter, the overview's search, the controls) and the audience's window, both opened from the file itself
// and kept in step without a server. ?single shows the talk on this screen only. Nothing in it can be edited. It is a
// snapshot: the file says when and from which version it was made.
//
// By default the speaker notes are taken out of the file, not hidden, and so are the slides marked
// data-export="presenter-only": the speaker view runs without notes. --with-notes (Include the speaker notes) keeps
// them in, and the file says so on every view. Hidden slides are never in it. A YouTube player cannot work in a file
// opened from disk, so each video becomes its poster picture with a link to the video at the right time: its own
// poster (a file of the slide), else YouTube's picture, fetched unless --no-posters.
//
// What differs here, each said where it is (no program can be run from a service worker):
// - the filmstrip's small pictures were drawn by a headless Chromium (html_thumbs.py): there is none, so only the
//   pictures the pages have drawn already are used, when every slide has one (draw_thumbs); else the file is
//   written as Python wrote it without one, and the presenter view's filmstrip shows the slides' titles;
// - a PDF was printed from the file by a headless Chromium (pdf_out.py): refused, with what to do instead (print_pdf,
//   main), and no PDF backup is made beside the copy (pdf_backup);
// - pictures are not made smaller (shrink): they are kept as they are, as Python kept them without a browser;
// - --pptx and --beamer (converted) stay a separate command-line tool.
// main(argv) takes the options of ./slide export as a list and answers {code, stdout, stderr}: what the program's exit
// status and its two streams were, which POST /api/export reads as it read them (post_export, at the end).
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const html_out = S.html_out = S.html_out || {};

  // (Each is where it was in Python; the vendor folder is found when it is asked for, not while this file loads.)
  html_out.REVEAL = async () => py.path.join(await S.deck.vendor_dir(), "reveal.js", "dist");
  html_out.KATEX = async () => py.path.join(await S.deck.vendor_dir(), "katex", "dist");
  html_out.HIGHLIGHT = async () => py.path.join(await S.deck.vendor_dir(), "highlight");  // reveal.js's code highlighter, split
  html_out.BIG_VIDEO = 15 * 1024 * 1024;
  html_out.THUMBS = "@@slide-deck-thumbs@@";  // where the filmstrip's pictures go into the file, once drawn
  html_out.THUMB_SIZE = [240, 135];
  html_out.NO_BROWSER = "there is no browser to draw them in the browser version";
  html_out.NO_PDF = "A PDF is made with the browser's Print: open the exported file and print it to PDF.";
  html_out.SEPARATE = "PowerPoint and Beamer files are converted by the separate command-line tool, not in the browser.";

  // Python's \w and \s know every language's letters and spaces (README, Regular expressions).
  const W = "[\\p{L}\\p{N}_]", B = `(?<!${W})`, E = `(?!${W})`;
  const SP = "[\\t\\n\\x0b\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]";
  const truthy = (v) => Array.isArray(v) ? v.length > 0 : py.is_dict(v) ? Object.keys(v).length > 0 : !!v;
  /** f"{x:.{digits}f}": a half is rounded to the even neighbour, as Python's format does (toFixed takes the larger). */
  const fixed = (x, digits) => {
    const scaled = x * 10 ** digits, floor = Math.floor(scaled);
    const whole = scaled - floor === 0.5 ? (floor % 2 === 0 ? floor : floor + 1) : Math.round(scaled);
    return (whole / 10 ** digits).toFixed(digits);
  };
  /** base64.b64encode(blob).decode("ascii"). */
  const base64 = (blob) => {
    const bytes = py.bytes(blob), parts = [];
    for (let i = 0; i < bytes.length; i += 0x8000) parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)));
    return btoa(parts.join(""));
  };
  /** re.sub with a function that reads files: each match in turn, what `change(match)` answers written in its place. */
  const sub_async = async (text, pattern, change) => {
    const out = [];
    let at = 0;
    for (const match of text.matchAll(pattern)) {
      out.push(text.slice(at, match.index), await change(match));
      at = match.index + match[0].length;
    }
    out.push(text.slice(at));
    return out.join("");
  };
  /** deck.shown: a path as said to the user, relative to where they are (the open library, where Python ran the export). */
  const shown = (path) => py.path.relpath(path, S.deck.HOME);
  const now_seconds = () => (root.performance ? root.performance.now() : Date.now()) / 1000;

  html_out.read = async (path, binary = false) => binary ? fs.read(path) : fs.read_text(path);

  /** The code highlighter and every language the slides' code blocks name that it does not
   *  have (as theme/deck.js: languages): the file colours its code offline as the tool does. */
  html_out.highlighter = async (source) => {
    const HIGHLIGHT = await html_out.HIGHLIGHT();
    const later = py.json_loads(await html_out.read(py.path.join(HIGHLIGHT, "languages.json")));
    const names = new Set();
    for (const found of source.matchAll(/<code\b[^>]*?\sclass\s*=\s*["']([^"']*)["']/gis)) {
      for (const word of found[1].split(/\s+/).filter(Boolean)) {
        const c = word.toLowerCase().replace(/^lang(?:uage)?-/, "");
        if (Object.prototype.hasOwnProperty.call(later, c)) names.add(later[c]);
      }
    }
    const out = [await html_out.read(py.path.join(HIGHLIGHT, "highlight.js"))];
    for (const name of py.sorted(names)) out.push(await html_out.read(py.path.join(HIGHLIGHT, "languages", name + ".js")));
    return out;
  };

  html_out.size = (count) => count >= 1048576 ? `${fixed(count / 1048576, 1)} MB` : `${fixed(count / 1024, 0)} kB`;

  html_out.data_uri = (blob, mime) => `data:${mime};base64,` + base64(blob);

  // "</script" inside the code would end the element early; this spelling means the same in JavaScript.
  html_out.inline_script = (code) => "<script>" + code.replace(/<\/(script)/gi, "<\\/$1") + "</script>";

  /** KaTeX's stylesheet with its fonts inside: woff2 only, which every current browser reads. */
  html_out.katex_css = async () => {
    const KATEX = await html_out.KATEX();
    let css = await html_out.read(py.path.join(KATEX, "katex.min.css"));
    css = css.replace(/,url\(fonts\/[^)]+\.(?:woff|ttf)\) format\("[a-z0-9]+"\)/g, "");
    const fonts = new Map();  // (each font read once, before the text is changed: a replacement cannot wait for a file)
    for (const m of css.matchAll(/url\(fonts\/([^)]+\.woff2)\)/g)) {
      if (!fonts.has(m[1])) fonts.set(m[1], html_out.data_uri(await html_out.read(py.path.join(KATEX, "fonts", m[1]), true), "font/woff2"));
    }
    return css.replace(/url\(fonts\/([^)]+\.woff2)\)/g, (all, name) => "url(" + fonts.get(name) + ")");
  };

  /** core/chrome.css with the interface's upright Cantarell inside and its italics left out (the browser slants the
   *  upright where the interface has italic), so an export carries 90 kB of font, not 130. */
  html_out.ui_fonts_inside = async (css) => {
    css = css.replace(/@font-face \{ font-family: Cantarell; src: url\("fonts\/Cantarell-(?:Bold)?Italic\.woff2"\)[^}]*\}\n/g, "");
    const fonts = new Map();
    for (const m of css.matchAll(/url\("fonts\/(Cantarell-VF\.woff2)"\)/g)) {
      if (!fonts.has(m[1])) fonts.set(m[1], html_out.data_uri(await html_out.read(py.path.join(S.deck.APP, "core", "fonts", m[1]), true), "font/woff2"));
    }
    return css.replace(/url\("fonts\/(Cantarell-VF\.woff2)"\)/g, (all, name) => 'url("' + fonts.get(name) + '")');
  };

  /** The video's still picture from YouTube, or null when offline. Only the picture is fetched.
   *  (A browser may also refuse to hand the picture to a page of another address: that too is "could not be fetched".) */
  html_out.fetch_poster = async (video_id) => {
    if (typeof root.fetch !== "function") return null;
    for (const quality of ["sddefault", "hqdefault"]) {
      const stop = typeof AbortController === "function" ? new AbortController() : null;
      const timer = stop ? setTimeout(() => stop.abort(), 10000) : null;
      try {
        const r = await root.fetch(`https://i.ytimg.com/vi/${video_id}/${quality}.jpg`, stop ? { signal: stop.signal } : {});
        if (!r.ok) continue;  // (urllib raised an HTTPError, an OSError, for a status that is not a success)
        const blob = new Uint8Array(await r.arrayBuffer());
        if (blob.length > 2000) return html_out.data_uri(blob, "image/jpeg");  // a missing size comes back as a tiny grey placeholder
      } catch (e) {
        continue;  // (no network, refused, or too slow: whatever fetch throws is Python's OSError here)
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    return null;
  };

  /** What the file says about itself: when it was made, from which version of the library, and whether it holds speaker notes. */
  html_out.about = async (notes) => {
    const now = new Date(), two = (n) => String(n).padStart(2, "0");
    const year = String(now.getFullYear()).padStart(4, "0"), clock = `${two(now.getHours())}:${two(now.getMinutes())}`;
    const when = `${year}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${clock}`;  // (also the key a reader's notes are kept under: unchanged)
    let [known, commit] = await S.deck.git(S.deck.HOME, "rev-parse", "--short", "HEAD");
    let changed = false, version;
    if (known) {
      changed = !!(await S.deck.git(S.deck.HOME, "status", "--porcelain", "--", "slides", "presentations"))[1].trim();
      version = `version ${commit.trim()}` + (changed ? " with changes not yet committed" : "");
    } else {
      [version, commit] = ["slides not in git", ""];
    }
    // Plain words on screen (cohesion audit 19); the version (git's) is in `version`, shown on hover.
    const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][now.getMonth()];
    const made = `Made ${now.getDate()} ${month} ${year}, ${clock}` + (changed ? ", with changes not yet saved as a version" : "") + ". ";
    const line = made + (notes ? "Holds the speaker notes: not for the audience." : "Your notes stay in this browser.");
    return { exported: when, commit: commit.trim(), version, notes: !!notes, line };
  };

  /** The presentation as the browser wants it, with everything it refers to inside: [data, report]. */
  html_out.prepare = async (name, args) => {
    const deck = S.deck;
    const data = await deck.bundle(name);
    let assets = "";
    const files = {};  // every file a slide uses, once by its content's hash, however many slides hold a copy of it
    const shrinking = {};  // digest -> [path, type]: pictures to draw smaller, with --shrink
    const posters = {}, report = { youtube: 0, posters: 0, videos: [], dropped: [], missing: [], left: 0, texts: 0, cleaned: 0 };
    report.left = await deck.for_readers(data, args.with_notes);
    report.texts = data.slides.filter((s) => truthy(deck.manuscript_of(s.text))).length;
    // The tool's own picture of a slide is the audience's only when nothing on it waits for a step or plays.
    const waits = new RegExp(`${B}fragment${E}|<video${E}|<audio${E}|<youtube-video${E}|class="events"`, "u");
    report.plain = data.slides.map((s) => !waits.test(s.text));
    data.thumbs = args.pdf || args.no_thumbs ? null : html_out.THUMBS;
    data.snapshot = true;
    data.start = args.start;
    data.onlyWithText = !!args.only_with_text;
    data.about = await html_out.about(args.with_notes);

    const SRC = new RegExp(`${B}src${SP}*=${SP}*["']([^"']*)["']`, "u"), POSTER = new RegExp(`${B}poster${SP}*=${SP}*["']([^"']*)["']`, "u");
    const OWN_POSTER = new RegExp(`${B}poster${SP}*=${SP}*["'][^"']+["']`, "u"), STYLE = new RegExp(`${B}style${SP}*=${SP}*(["'])(.*?)\\1`, "u");

    const youtube = async (match) => {
      const attributes = match[1];
      const source = SRC.exec(attributes);
      const video_id = source ? deck.youtube_id(source[1]) : null;
      report.youtube += 1;
      if (OWN_POSTER.test(attributes)) return match[0];  // (its own poster, a file of the slide: bundled with them, nothing fetched)
      if (video_id && !args.no_posters && !(video_id in posters)) posters[video_id] = await html_out.fetch_poster(video_id);
      return match[0];
    };

    const drop_video = async (match) => {
      const named = deck.files_of(match[0]);
      const path = named.length && assets ? py.path.join(assets, named[0]) : "";
      let label = named.length ? named[0] : "a video";
      if (path && await fs.isfile(path)) label += ` (${html_out.size(await fs.getsize(path))})`;
      report.dropped.push([label, "video"]);
      const poster = POSTER.exec(match[0]);
      const picture = poster ? `<img src="${poster[1]}" alt="">` : "";
      return `${picture}<p class="video-missing">Video not included in this file: ${py.html_escape(label)}</p>`;
    };

    /** A sound left out as a video is (--no-video, a page to read, paper): its player's bar where it stood, with the
     *  file's name (on paper only the name: the PDF shows the player's box). */
    const drop_sound = async (match) => {
      const named = deck.files_of(match[0]);
      const path = named.length && assets ? py.path.join(assets, named[0]) : "";
      let label = named.length ? named[0] : "a sound";
      if (path && await fs.isfile(path)) label += ` (${html_out.size(await fs.getsize(path))})`;
      report.dropped.push([label, "sound"]);
      const style = STYLE.exec(match[1]);
      const placed = style ? ` style="${py.html_escape(style[2])}"` : "";
      const said = args.pdf ? (named.length ? named[0] : "Sound") : `Sound not included in this file: ${label}`;
      return `<div class="audio-box"${placed}>${py.html_escape(said)}</div>`;
    };

    const asset = async (written, relative) => {
      const path = py.path.normpath(py.path.join(assets, relative));
      if (!assets || !path.startsWith(assets + "/") || !(await fs.isfile(path))) {
        report.missing.push(relative);
        return null;
      }
      const mime = py.guess_type(path) || "application/octet-stream";
      const blob = await html_out.read(path, true);
      const digest = (await py.sha256(blob)).slice(0, 20);
      if (!(digest in files)) {
        files[digest] = html_out.data_uri(blob, mime);
        if (mime.startsWith("video/") || mime.startsWith("audio/")) report.videos.push([relative, blob.length, mime.startsWith("audio/") ? "sound" : "video"]);
        // "Shrink embedded pictures": the picture is drawn smaller after the slides are read (one browser run for all).
        if (args.shrink && ["image/jpeg", "image/png", "image/webp"].includes(mime)) shrinking[digest] = [path, mime];
      }
      return "deck-file:" + digest;  // theme/deck.js reads it from data["files"]
    };

    let code = null;  // whether the slides' own code is kept (asked once)
    for (const slide of data.slides) {
      // A slide's own files lie in its folder in the library; they are read from there.
      assets = truthy(slide.assets) ? py.path.join(await deck.slides_dir(), slide.assets) : "";
      slide.assets = "";  // in the file everything is inside it; nothing is fetched from a folder
      // Written without what a reader must not run (sanitize.js; the file's own reader cleans it again as it draws).
      // With the preference slides.scripts on (not in html_out.py), the slide's own code stays and the file says so
      // (data.scripts, as /api/deck does: theme/deck.js runs it where the slide is shown).
      // (Never from a library that was added and is not trusted: libraries.trusted.)
      if (code === null) code = (await S.prefs.load()).effective["slides.scripts"] === true && await S.libraries.trusted();
      if (code) data.scripts = true;
      let [text, cleaned] = S.sanitize.clean(slide.text, code);
      report.cleaned += cleaned ? 1 : 0;
      text = await sub_async(text, new RegExp(`<youtube-video${E}([^>]*)>`, "gu"), youtube);
      if (args.no_video) {
        text = await sub_async(text, new RegExp(`<video${E}[^>]*>.*?</video>`, "gisu"), drop_video);
        text = await sub_async(text, new RegExp(`<audio${E}([^>]*)>.*?</audio>`, "gisu"), drop_sound);
      }
      // A sound's bar says its file's name (theme/deck.js, soundBars); inside the file the sound has none, so it is said
      // as the player's title, unless it has one.
      text = text.replace(new RegExp(`<audio${E}(?![^>]*${SP}title${SP}*=)([^>]*)>`, "gisu"), (all, rest) => {
        const named = deck.files_of(all);
        return named.length ? `<audio title="${py.html_escape(py.path.basename(named[0]))}"${rest}>` : all;
      });
      // (rewrite_files cannot wait for a file: the files the text names are read first, in the order it names them, each
      // once for this slide; then the text is written with what was found.)
      const named = [], made = new Map();
      deck.rewrite_files(text, (written, relative) => { named.push([written, relative]); });
      for (const [written, relative] of named) if (!made.has(relative)) made.set(relative, await asset(written, relative));
      slide.text = deck.rewrite_files(text, (written, relative) => made.get(relative));
    }
    if (Object.keys(shrinking).length) report.shrunk = await html_out.shrink(shrinking, files, args, report);
    data.files = files;
    // Each poster is stored once, however many slides show that video.
    data.posters = Object.fromEntries(Object.entries(posters).filter(([video_id, uri]) => uri));
    report.posters = Object.keys(data.posters).length;
    data.reveal = { ...data.reveal, hash: true };
    if (args.pdf) Object.assign(data.reveal, { pdfSeparateFragments: !!args.steps, showNotes: args.slides_only && args.with_notes ? "separate-page" : false });
    return [data, report];
  };

  /** The whole file as text, and what is to be said about it: [page, report]. */
  html_out.build = async (name, args) => {
    const deck = S.deck, looks = S.looks, read = html_out.read;
    const REVEAL = await html_out.REVEAL(), KATEX = await html_out.KATEX();
    if (!(await fs.isfile(py.path.join(REVEAL, "reveal.js")))) throw new S.DeckError("reveal.js is not installed yet; run ./install first");
    const [data, report] = await html_out.prepare(name, args);
    const source = data.slides.map((s) => s.text).join("\n");
    const wants = {
      code: /<pre[\s>]/.test(source),
      maths: source.includes("\\(") || source.includes("\\[") || source.includes("$$"),
    };
    // deck.css first, as on the served pages: its first line names the cascade's layers; the rest each in its layer.
    const styles = [await read(py.path.join(deck.APP, "theme", "deck.css")),
      await looks.layered("vendor", await read(py.path.join(REVEAL, "reset.css"))), await looks.layered("vendor", await read(py.path.join(REVEAL, "reveal.css")))];
    let scripts = [await read(py.path.join(REVEAL, "reveal.js"))];
    if (wants.code) scripts.push(...await html_out.highlighter(source));
    if (wants.maths) {
      styles.push(await looks.layered("vendor", await html_out.katex_css()));
      scripts.push(await read(py.path.join(KATEX, "katex.min.js")), await read(py.path.join(KATEX, "contrib", "auto-render.min.js")));
    }
    if (truthy(data.references)) {  // citations and the References slide (theme/references.js), inside the file as everything else
      styles.push(await read(py.path.join(deck.APP, "theme", "references.css")));
      scripts.push(await read(py.path.join(deck.APP, "theme", "references.js")));
    }
    if (new RegExp(`<aside${E}[^>]*${B}class${SP}*=${SP}*["'][^"']*(?<![\\p{L}\\p{N}_-])events(?![\\p{L}\\p{N}_-])`, "iu").test(source)) {  // a slide's events list (theme/events.js plays it)
      scripts.push(await read(py.path.join(deck.APP, "theme", "events.js")));
    }
    if (source.includes("data-continues=")) scripts.push(await read(py.path.join(deck.APP, "theme", "flow.js")));  // linked areas (theme/flow.js)
    if (new RegExp(`<figure${E}[^>]*${B}data-chart=`, "u").test(source)) scripts.push(await read(py.path.join(deck.APP, "theme", "chart.js")));  // a chart drawn from its table
    // The layouts and the theme as the served pages have them, the library's own where it has
    // one (looks.js), with the files they name (logos, fonts) inside.
    styles.push(await looks.layouts_css());
    const named = data.theme && data.theme.name;
    const theme = truthy(named) ? (typeof named === "string" ? named : String(named)) : "";
    styles.push(await looks.theme_css(/^[a-z0-9-]+\n?$/.test(theme) ? theme : "", true));
    styles.push((await looks.slide_font_faces(await looks.slide_fonts(source), true)).join("\n"));  // (a slide's own fonts: the ones it names, inside)
    // The viewer (viewer/), as the tool serves it: Study mode and the cockpit, each with its styles
    // switched off until its mode is the one shown (viewer.js turns them on), since they style the
    // whole page. The tool's page colours and the exporter's preferences (keys, the Teleprompter's
    // pace) are what the tool's pages get from /core/chrome-user.css.
    const chrome = await html_out.ui_fonts_inside(await read(py.path.join(deck.APP, "core", "chrome.css"))) + "\n" + await S.prefs.css();
    const gated = [["study present", chrome], ["study present", await read(py.path.join(deck.APP, "viewer", "shell.css"))], ["study", await read(py.path.join(deck.APP, "viewer", "study.css"))],
      ["present", await read(py.path.join(deck.APP, "viewer", "present.css"))], ["study present", await read(py.path.join(deck.APP, "core", "coach.css"))]];
    const payload = py.json_dumps(data, { ensure_ascii: false }).split("</").join("<\\/").split("<!--").join("<\\!--");
    // The overview's search is the tool's one scorer (core/fuzzy.js), as on the served pages.
    scripts.push("window.SLIDE_DECK = " + payload + ";");
    for (const part of [["core", "core.js"], ["core", "sanitize.js"], ["core", "fuzzy.js"], ["core", "coach.js"], ["viewer", "viewer.js"], ["viewer", "shell.js"], ["viewer", "study.js"],
      ["core", "icons.js"], ["core", "registry.js"], ["core", "menu.js"], ["core", "bar.js"], ["theme", "markbar.js"], ["viewer", "present.js"], ["viewer", "preflight.js"], ["theme", "deck.js"]]) {
      scripts.push(await read(py.path.join(deck.APP, ...part)));
    }
    // The marking tools, held as text and run when first asked for, as the served pages fetch them then.
    const marking = args.pdf ? "" : ('<script type="text/plain" id="deck-annotate">' +
      (await read(py.path.join(deck.APP, "theme", "annotate.js"))).replace(/<\/(script)/gi, "<\\/$1") + "</script>\n");

    const title = (data.title + (args.with_notes ? " (with speaker notes)" : "")).split("&").join("&amp;").split("<").join("&lt;");
    const page = ('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      `<meta name="generator" content="${S.PRODUCT} export, ${data.about.exported}, ${data.about.version}">\n` +
      `<title>${title}</title>\n` +
      // The tab's icon, inline (core/icons/, a placeholder until 1.0); Read switches to its own (core.js).
      '<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,' +
      py.quote((await read(py.path.join(deck.APP, "core", "icons", "present.svg"))).replace(new RegExp(`^${SP}+|${SP}+$`, "g"), "")) + '">\n' +
      styles.map((s) => `<style>${s}</style>`).join("\n") +
      "\n" + gated.map(([modes, s]) => `<style data-viewer="${modes}" media="not all">${s}</style>`).join("\n") +
      "\n</head>\n<body>\n" + marking +
      scripts.map((s) => html_out.inline_script(s)).join("\n") +
      "\n</body>\n</html>\n");
    scripts = null;
    report.plugins = ["code", "maths"].filter((k) => wants[k]);
    report.slides = data.slides.length;
    return [page, report];
  };

  /** Print with a Chromium: returns what printed it, or null when nothing on this machine can.
   *  (Python needed uv and a browser it could start, and answered None without them. A service worker can start
   *  neither: always null. The person prints the exported file with the browser's own Print.) */
  html_out.print_pdf = async (html_path, pdf_path, mode = "pairs") => null;

  /** The pictures, drawn to fit in args.shrink × args.shrink pixels at args.quality, put into `files` in place of the
   *  originals; returns how many were made smaller.
   *  (Python drew them in Playwright's Chromium, and without it kept the pictures as they are and said so: that path.) */
  html_out.shrink = async (shrinking, files, args, report = null) => {
    if (report) (report.errors = report.errors || []).push("export: pictures kept as they are; shrinking them needs a browser that draws them, and there is none in the browser version");
    return 0;
  };

  /** The filmstrip's small pictures (html_thumbs.py), one per slide, drawn from the file itself in a headless
   *  Chromium. Returns [the data URIs, or null when no browser could draw them (the filmstrip then shows titles), and
   *  what drew them or why not].
   *  (No program can be started here, so nothing is drawn from the file. What html_thumbs.py did with a slide whose
   *  picture the tool already had is done: that picture (drawn by a page and kept, pictures.js) is made smaller, by
   *  this worker's own canvas. That is done only when every slide's picture is there, in this talk's look, with no
   *  slide left out before it; a slide whose picture is not the audience's (steps, a video: report.plain), which
   *  html_thumbs.py drew from the file, keeps its title, as one it could not draw. Otherwise, and where the worker
   *  has no canvas (the checks in Node), the answer is Python's without Playwright and without uv.) */
  html_out.draw_thumbs = async (name, page, report, folder) => {  // eslint-disable-line no-unused-vars
    const deck = S.deck, none = [null, html_out.NO_BROWSER];
    if (truthy(report.left) || typeof root.OffscreenCanvas !== "function" || typeof root.createImageBitmap !== "function") return none;
    let keys;
    try { keys = (await deck.describe(name)).slides.map((s) => s.thumb); }
    catch (e) { if (!(e instanceof S.DeckError)) throw e; keys = []; }
    if (keys.length !== report.slides) return none;
    const paths = keys.map((key) => py.path.join(deck.thumbnails_dir(), key + ".png"));
    for (const path of paths) if (!(await fs.isfile(path))) return none;
    const thumbs = [];
    try {
      for (let i = 0; i < paths.length; i++) thumbs.push(report.plain[i] ? await html_out.small(await fs.read(paths[i]), html_out.THUMB_SIZE[0], 0.8) : null);
    } catch (e) { return none; }  // (a picture this browser cannot read or write)
    report.thumbs_reused = thumbs.filter(Boolean).length;
    if (!report.thumbs_reused) return none;
    return [thumbs, { thumbs, type: thumbs.find(Boolean).split(";")[0].slice(5), browser: "this browser" }];
  };

  /** html_thumbs.py's SMALL: a PNG as a data URI `w` pixels wide, in its own proportions: WebP when this browser
   *  can write it, else JPEG. Halved in steps, so the small picture stays sharp (one large step drops lines). */
  html_out.small = async (png, w, quality) => {
    const image = await root.createImageBitmap(new Blob([png], { type: "image/png" }));
    const canvas = (width, height, from) => {
      const made = new root.OffscreenCanvas(width, height), c = made.getContext("2d");
      c.imageSmoothingQuality = "high";
      c.drawImage(from, 0, 0, width, height);
      return made;
    };
    let source = image, sw = image.width, sh = image.height;
    while (sw / 2 >= w * 1.5) { sw = Math.round(sw / 2); sh = Math.round(sh / 2); source = canvas(sw, sh, source); }
    const out = canvas(w, Math.round(w * image.height / image.width), source);  // (4:3 is 240 × 180)
    let blob = await out.convertToBlob({ type: "image/webp", quality });
    if (blob.type !== "image/webp") blob = await out.convertToBlob({ type: "image/jpeg", quality: Math.min(0.9, quality + 0.05) });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return `data:${blob.type};base64,${btoa(binary)}`;
  };

  /** The presentation's one automatic copy (Benjamin, 2026-12-01): <name>.html, or "<name> (with
   *  notes).html" when the speaker notes are in it; the PDF likewise. No date in the name: the file's
   *  own date says when. */
  html_out.copy_name = (name, args) => `${name}${args.with_notes ? " (with notes)" : ""}${args.pdf ? ".pdf" : ".html"}`;

  /** presentations/<name>/exports/. */
  html_out.copy_folder = async (name) => S.deck.presentation_exports(name);

  /** The automatic copy is one file per kind (HTML, PDF): the other variant (with or without the
   *  speaker notes) is removed, so a file one hands to students never has notes by surprise. */
  html_out.keep_one_copy = async (name, args, written) => {
    const other = html_out.copy_name(name, { ...args, with_notes: !args.with_notes });
    const stale = py.path.join(py.path.dirname(written), other);
    if (await fs.isfile(stale) && py.path.normpath(stale) !== py.path.normpath(written)) await fs.remove(stale);
  };

  /** Beside the HTML copy, <name>.pdf: the slides only, without notes, refreshed on every Export. A
   *  backup to present from if the tool or the browser fails (Benjamin, 2026-12-01). Without Chromium
   *  it is skipped with a notice; the HTML export is done either way.
   *  (Always skipped here; Python built the file once more to find that out, which is left out. → [stdout, stderr]) */
  html_out.pdf_backup = async (name, folder) => [[], ["  no PDF backup this time: nothing in the browser version prints a PDF by itself"]];

  /** The options of ./slide export (argparse in Python), as far as this backend takes them: {args} or {error}. */
  html_out.parse_args = (argv) => {
    const FLAGS = ["with-notes", "pdf", "pptx", "no-notes", "no-presenter", "beamer", "no-browser", "slides-only", "notes", "steps", "no-copy", "no-pdf-backup",
      "force", "no-video", "no-posters", "no-thumbs", "handout", "only-with-text"];
    const args = { presentation: null, out: null, shrink: 0, quality: 0.85, open: "read" };
    for (const flag of FLAGS) args[flag.replace(/-/g, "_")] = false;
    const rest = [...argv];
    while (rest.length) {
      const a = String(rest.shift());
      if (!a.startsWith("--")) {
        if (args.presentation !== null) return { error: `unrecognized arguments: ${a}` };
        args.presentation = a;
      } else if (FLAGS.includes(a.slice(2))) args[a.slice(2).replace(/-/g, "_")] = true;
      else if (a === "--out") { if (!rest.length) return { error: "argument --out: expected one argument" }; args.out = String(rest.shift()); }
      else if (a === "--quality") {
        const q = Number(rest.shift());
        if (Number.isNaN(q)) return { error: "argument --quality: invalid float value" };
        args.quality = q;
      } else if (a === "--shrink") {  // (PX, or 1920 when no number follows)
        if (rest.length && /^-?\d+$/.test(String(rest[0]))) args.shrink = parseInt(rest.shift(), 10);
        else args.shrink = 1920;
      } else if (a === "--open") {
        const mode = String(rest.shift());
        if (!["read", "single", "present"].includes(mode)) return { error: `argument --open: invalid choice: '${mode}' (choose from read, single, present)` };
        args.open = mode;
      } else return { error: `unrecognized arguments: ${a}` };
    }
    if (args.presentation === null) return { error: "the following arguments are required: presentation" };
    return { args };
  };

  /** ./slide export <presentation> …: the file written, the presentation's own copy refreshed, and what the program
   *  printed: {code (its exit status), stdout, stderr}. (An error that is not a DeckError is thrown, as Python's ended
   *  the program.) */
  html_out.main = async (argv) => {
    const stdout = [], stderr = [];
    const done = (code) => ({ code, stdout: stdout.join("\n") + (stdout.length ? "\n" : ""), stderr: stderr.join("\n") + (stderr.length ? "\n" : "") });
    const error = (message) => { stderr.push(`./slide export: error: ${message}`); return done(2); };  // (parser.error)
    const parsed = html_out.parse_args(argv || []);
    if (parsed.error) return error(parsed.error);
    const args = parsed.args, name = args.presentation, deck = S.deck;
    // (Read is the mode called "study" inside the viewer; present without the presenter view is single.)
    args.start = { read: "study", present: "single" }[args.open] || args.open;
    if (args.pptx || args.beamer) {
      // (converted(): app/convert/'s front and the model, which are not in the browser.)
      stderr.push(`export: ${html_out.SEPARATE}`);
      return done(1);
    }
    if (args.no_browser) return error("--no-browser goes with --pptx or --beamer");
    if (args.no_notes) return error("--no-notes goes with --pptx or --beamer; the other exports have no speaker notes unless --with-notes");
    if (args.no_presenter) return error("--no-presenter goes with --pptx or --beamer; the other exports leave the slides marked presenter-only out unless --with-notes");
    if (args.notes && !args.pdf) stderr.push("export: --notes goes with --pdf; this is the copy with speaker notes, as --with-notes makes it");
    args.with_notes = args.with_notes || args.notes;
    args.asked_no_video = args.no_video;  // (what the person chose; a PDF or a page to read leaves clips out by itself)
    if (args.handout && args.pdf) return error("--handout does not go with --pdf, which makes each slide followed by a page with its slide notes");
    else if (args.handout) {
      args.start = "page";
      args.no_video = true;  // a page to read shows a video's poster and where to find it; the clip itself is not in it
    }
    if (args.only_with_text && args.start !== "page") return error("--only-with-text goes with --handout");
    if (args.slides_only && !args.pdf) return error("--slides-only goes with --pdf");
    if (args.pdf) args.no_video = true;  // paper shows a video's poster; the clip would only make the file larger
    const started = now_seconds();
    let report;
    try {
      if (args.pdf) {
        // (Python built the page, wrote it beside the PDF and gave it to a browser to print. Nothing here can print it:
        // the presentation is looked up, so that one that is not there is said as before, and the page is not built.)
        await deck.load(name);
        const browser = await html_out.print_pdf(null, null, args.slides_only ? "slides" : "pairs");
        if (!browser) {
          stderr.push("export: nothing in the browser version can print the PDF by itself.", html_out.NO_PDF);
          return done(1);
        }
      }
      let page;
      [page, report] = await html_out.build(name, args);
      const built = now_seconds() - started;
      const copy = py.path.join(await html_out.copy_folder(name), html_out.copy_name(name, args));
      const out = args.out ? py.path.normpath(py.path.join(deck.HOME, args.out)) : copy;
      await fs.makedirs(py.path.dirname(out));
      if (page.includes(html_out.THUMBS)) {
        const [thumbs, how] = await html_out.draw_thumbs(name, page, report, py.path.dirname(out));
        // (The first one: the mark stands once, in the talk's data, before any slide's text.)
        const mark = py.json_dumps(html_out.THUMBS), at = page.indexOf(mark);
        if (at >= 0) page = page.slice(0, at) + py.json_dumps(thumbs) + page.slice(at + mark.length);
        if (!truthy(thumbs)) report.thumbs_why = how;
      }
      page = py.utf8(page);  // (the text is let go of: one copy of the file in memory, as bytes)
      await fs.write(out, page);
      const parts = report.plugins.join(", ") || "no plugins";
      stdout.push(`wrote ${shown(out)}: ${report.slides} slides, ${html_out.size(page.length)} ` +
        `(reveal.js with ${parts}) in ${fixed(now_seconds() - started, 1)} s; opens from disk in Read, with Present, no internet needed`);
      stdout.push(args.with_notes ? "  WITH SPEAKER NOTES: keep it for yourself; do not hand it out" : "  speaker notes are not in the file; --with-notes includes them");
      if (report.thumbs_why) {
        stderr.push(`  no pictures in the presenter view's filmstrip this time (it shows the slides' titles): ${report.thumbs_why}. ` +
          "Drawing them needs Chromium, as the PDF does.");
      }
      // The presentation folder's one copy: written (or refreshed from what was written elsewhere), the other variant removed.
      if (!args.out || !args.no_copy) {
        if (py.path.normpath(out) !== py.path.normpath(copy)) await fs.write(copy, page);
        await html_out.keep_one_copy(name, args, copy);
        stdout.push(`  the presentation's copy: ${shown(copy)}`);
        if (!args.pdf && !args.no_pdf_backup) {
          const [said, failed] = await html_out.pdf_backup(name, py.path.dirname(copy));
          stdout.push(...said);
          stderr.push(...failed);
        }
      }
      page = null;
      void built;
      if (report.shrunk) stdout.push(`  ${report.shrunk} picture(s) made smaller (at most ${args.shrink} px)`);
      stdout.push(`  ${report.texts} of ${report.slides} slides have slide notes` +
        (report.left ? `; ${report.left} slide(s) marked presenter-only left out` : ""));
      if (report.cleaned) stdout.push(`  ${report.cleaned} slide(s) held a script, a handler or a javascript: address, which ${S.PRODUCT} does not run: left out of the file`);
    } catch (e) {
      if (!(e instanceof S.DeckError)) throw e;
      stderr.push(`export: ${e.message}`);
      return done(1);
    }
    stderr.push(...(report.errors || []));

    if (report.youtube) {
      const pictures = report.posters ? `with ${report.posters} poster picture(s) fetched from YouTube`
        : "without poster pictures, as this ran offline or with --no-posters";
      stdout.push(`  ${report.youtube} slide(s) link out to YouTube instead of playing, ${pictures}. A presentation that ` +
        "must play offline needs the clip as a local file in the slide's folder.");
    }
    for (const [label, count, kind] of report.videos) {
      const note = count > html_out.BIG_VIDEO ? "; large, consider --no-video" : "";
      stdout.push(`  ${kind} inside the file: ${label}, ${html_out.size(count)}${note}`);
    }
    for (const [label, kind] of report.dropped) {
      if (args.asked_no_video) stdout.push(`  left out (--no-video): ${label}`);
      else {  // (not a choice: paper and a page to read cannot play a clip)
        const what = kind === "sound" ? "its player's bar with the file's name" : "its poster, if it has one, and a note";
        stdout.push(`  ${args.pdf ? "a PDF" : "a page to read"} cannot play the ${kind} ${label}: it shows ${what}`);
      }
    }
    for (const label of py.sorted(new Set(report.missing))) stdout.push(`  ! ${label} is used by a slide but is not there`);
    return done(0);
  };

  /** POST /api/export (routes/convert.py's post_export, the part routes/convert.js hands over): Export
   *  (2026-12-01): one kind of file, with or without the speaker notes; HTML or PDF; pictures
   *  shrunk if asked. It always refreshes the presentation's own copy (presentations/<name>/exports/),
   *  unless "copy" is false and it goes elsewhere: to "out" (a path the user chose), or to the browser.
   *  (Python ran `deck.py export` as a program and read what it printed; main() above is that program.
   *  Two things are this backend's own: "posters": false in the request is --no-posters, which the command line had and
   *  the request had not; and the answer says "download": true, since the file is in this browser's own storage, where
   *  no file manager shows it: the page then hands it to the person as a download, through GET /api/exported.) */
  html_out.post_export = async (h, { request, text, name }) => {
    const deck = S.deck;
    if (!name) return h.send_json({ error: "say which presentation" }, 400);
    const flags = [...(request.notes === true ? ["--with-notes"] : []), ...(request.pdf === true ? ["--pdf"] : [])];
    if (request.pdf === true && request.slides === true) flags.push("--slides-only");
    const backup = (await S.prefs.load()).effective["export.pdf_backup"];
    if (backup === false) flags.push("--no-pdf-backup");  // (Preferences, or the Export dialog's Advanced: no PDF backup beside the copy)
    if (request.posters === false) flags.push("--no-posters");
    const shrink = request.shrink;
    if (typeof shrink === "number" && shrink > 0) {
      const quality = typeof request.quality === "number" ? request.quality : 0.85;
      flags.push("--shrink", String(Math.trunc(shrink)), "--quality", String(Math.max(0.3, Math.min(1.0, quality))));
    }
    let out = text("out");
    if (out) {
      out = py.path.normpath(py.path.join(deck.HOME, out));
      if (!(await fs.isdir(py.path.dirname(out)))) return h.send_json({ error: `there is no folder ${py.path.dirname(out)}` }, 400);
    } else if (request.browser === true && request.copy === false) {
      out = py.path.join(deck.cache_dir(), "export", py.path.basename(text("as") || `${name}.html`));  // (handed to the browser, then gone)
      await fs.makedirs(py.path.dirname(out));
    }
    if (out) flags.push("--out", out, ...(request.copy === false ? ["--no-copy"] : []));
    const done = await html_out.main([name, ...flags]);
    const made = /^wrote (.+?): /m.exec(done.stdout);
    if (done.code || !made) {
      const lines = (done.stderr.trim() || done.stdout.trim() || "the export failed").split("\n");
      return h.send_json({ error: lines[lines.length - 1] }, 400);
    }
    const written = py.path.normpath(py.path.join(deck.HOME, made[1]));
    const kept = /^  the presentation's copy: (.+)$/m.exec(done.stdout);
    const size = await fs.getsize(written);
    return h.send_json({ path: written, file: py.path.basename(written), folder: py.path.dirname(written),
      copy: kept ? py.path.normpath(py.path.join(deck.HOME, kept[1])) : "",
      size: html_out.size(size), said: done.stdout.trim(), download: true });
  };
})(typeof self !== "undefined" ? self : globalThis);
// Added: with the preference slides.scripts on, the slides' own code stays in the file (prepare: sanitize.clean's
// `code`, data.scripts); off, the slides are written as html_out.py writes them.
// Not carried over: converted (--pptx, --beamer: app/convert/'s front and model, a separate command-line tool; main
// says so); argparse's help texts and usage line (parse_args takes the same options); html_thumbs.py and pdf_out.py
// (scripts for a headless Chromium, which a service worker cannot start: draw_thumbs, print_pdf and pdf_backup take
// the path Python took without one); the temporary folders and files those programs were given; printing (main
// answers what was printed).
