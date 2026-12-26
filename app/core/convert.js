// convert.js: a presentation as a file of another format (PowerPoint, Beamer), for the Export dialog when one of
// those is chosen as its format (core/export.js; core.js, convert: loaded on first use); and the other way in, a
// PowerPoint or Beamer file as a new presentation (importFile, below; choose() asks for the files first, a .tex with
// the pictures it uses or their folder, for the library page's Import presentation button).
// The places of what the layouts arrange come from the tool's own drawing: the viewer's measuring page
// (/presentations/<name>/?measure, viewer/measure.js) is loaded out of sight, draws and measures every slide,
// and what it measured goes with the request; the server writes the file (POST /api/convert, app/convert/), the
// browser downloads it as it does an export (GET /api/exported), and what the file shows differently is said.
// Nothing here knows a format: the format is a word passed through. Without a measure (a page that could not
// draw, or took too long) the server estimates the places and its report says so.
window.SlideConvert = (() => {
  const core = window.SlideCore;
  const h = core.h;
  const NAMES = { pptx: "PowerPoint", beamer: "Beamer" };

  // The measuring page's answer ({measured, pictures, slides}), or null after a failure or two minutes.
  function measure(talk) {
    return new Promise((done) => {
      const frame = h("iframe", { className: "convert-measure", title: "The slides, measured for the file", tabIndex: -1,
        src: `/presentations/${encodeURIComponent(talk)}/?measure` });
      frame.setAttribute("aria-hidden", "true");
      // In the window (a frame off it may be left undrawn) but unseen, at a slide's own size.
      frame.style.cssText = "position:fixed;left:0;top:0;width:1280px;height:720px;border:0;opacity:0;pointer-events:none;z-index:-1";
      const started = Date.now();
      const timer = setInterval(() => {
        let page = null;
        try { page = frame.contentWindow; } catch (error) { /* not there yet */ }
        const m = page && page.SlideMeasure, failed = page && page.document.documentElement.classList.contains("deck-failed");
        if ((m && m.done) || failed || Date.now() - started > 120000) {
          clearInterval(timer);
          frame.remove();
          done(m && m.done && !m.error ? m.result : null);
        }
      }, 200);
      document.body.append(frame);
    });
  }

  // talk: {name, id, title}; toast(text, bad) says how it goes; `done` runs once the file is written (a page's
  // lists read again: the export shows beside the presentation). `chosen`: what goes in the file, as the Export
  // dialog's boxes said it (core/export.js): {notes, presenter}; a file to share and edit hides nothing by default
  // (Benjamin, 2026-12-08). Resolves to the server's answer, or null.
  async function exportAs(talk, format, toast, done = () => {}, chosen = { notes: true, presenter: true }) {
    const say = toast || (() => {});
    const kind = NAMES[format] || format;
    say(`Making a ${kind} file of ${talk.title || talk.name}…`);
    const sent = await measure(talk.id || talk.name);
    let answer;
    try {
      answer = await core.post("/api/convert", { presentation: talk.id || talk.name, format, withNotes: chosen.notes, noPresenter: !chosen.presenter,
        measured: sent ? sent.measured : null, pictures: sent ? sent.pictures : null, looks: sent ? sent.looks : null });
    } catch (error) {
      say(`No ${kind} file: ${error.message}`, true);
      return null;
    }
    const link = h("a", { href: `/api/exported?path=${encodeURIComponent(answer.path)}`, download: answer.file });
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    done();
    const lines = answer.said || [];
    // (What is in it, in the dialog's words; presenter-only parts kept are said in the list when there are any.)
    const stem = talk.name;
    const what = format === "beamer" ? `One .zip, a folder ${stem}/ when unpacked: ${stem}.tex, its pictures in ${stem}-files/`
      + (lines.length ? `, and what it shows differently in ${stem}.tex.txt` : "") + "; compile the .tex with pdflatex, twice. " : "";
    const notes = what + (answer.notes ? "The file holds your speaker notes." : "The speaker notes are not in the file.")
      + (answer.presenter === false ? " Presenter-only parts are left out." : "");
    if (!lines.length) say(`Downloaded ${answer.file} (${answer.size}). ${notes}`);
    else {
      core.ask({ title: `Downloaded ${answer.file}`, wide: true, action: "OK", notice: true,
        text: [`${answer.size}. What it shows differently from the presentation:`, h("ul", { className: "convert-said" }, ...lines.map((line) => h("li", {}, line))), notes] });
    }
    return answer;
  }

  // A PowerPoint (.pptx) or Beamer (.tex) file (a File, from a picker or a drop) as a new presentation in the
  // open library (POST /api/convert?file=…, the file as the body, as a picture is uploaded); then what was
  // simplified is said, with Open it (the editor on the new presentation). Resolves to the server's answer
  // ({name, said, slides, report, problems, missing}), or null. `done` runs once something was written (a page's lists read again).
  // A PowerPoint file's own colours, fonts and layouts become a theme of the library unless `look` is false (./slide
  // import --plain); null leaves it to the server's default (a PowerPoint file's own look kept, a Beamer file's not).
  // `others`: the files a .tex uses ([{file, name}], name its path beside the .tex, "figures/a.png"): they go first
  // in the same body, their names and sizes in ?with=, and the server puts them beside it, as ./slide import finds them.
  async function importFile(file, toast, done = () => {}, look = null, others = []) {
    const say = toast || (() => {});
    say(`Importing ${file.name}…`);
    let answer = {};
    try {
      const given = others.length ? `&with=${encodeURIComponent(JSON.stringify(others.map((o) => [o.name, o.file.size])))}` : "";
      const own = look === false ? "&look=0" : look === true ? "&look=1" : "";
      const response = await fetch(`/api/convert?file=${encodeURIComponent(file.name)}${given}${own}`,
        { method: "POST", headers: { "X-Slide-Deck": "1", "Content-Type": "application/octet-stream" },
          body: others.length ? new Blob([...others.map((o) => o.file), file]) : file });
      try { answer = await response.json(); } catch (error) { answer = {}; }
      if (!response.ok || answer.error) throw new Error(answer.error || response.statusText || "the server did not answer");
    } catch (error) {
      say(`Not imported: ${error.message}`, true);
      return null;
    }
    const lines = answer.said || [], problems = answer.problems || [], missing = answer.missing || [];
    const list = (items) => h("ul", { className: "convert-said" }, ...items.map((line) => h("li", {}, line)));
    done();  // (the new presentation in the page's lists before the question, so Cancel leaves it there too)
    // Its fonts that are not here and that Google Fonts has: one question, Get or Not now (core/fonts.js); nothing fetched before.
    if ((answer.fonts || []).some((f) => f.google)) await core.fontsOffer(answer.fonts, say);
    // (A .tex whose pictures did not come: how to bring them, in the words of the Import dialog's buttons.)
    const bring = !missing.length ? [] : [(others.length ? "These files it uses were not among the files chosen: " : "These files it uses did not come with it: ")
      + missing.join(", ") + ". To bring them, import it again and choose the .tex together with them, or choose the folder that holds them all (Choose a folder…)."];
    const open = await core.ask({ title: `Imported ${file.name}`, wide: true, action: "Open it",
      text: [`${answer.slides} slide${answer.slides === 1 ? "" : "s"} as the presentation ${answer.name}.`, ...bring,
        ...(lines.length ? ["What was simplified or not carried (also in " + answer.report + "):", list(lines)] : ["Everything was carried."]),
        // (The format's own checks on what was written: the presentation is there, these parts need a look.)
        ...(problems.length ? ["Some of what was written does not follow the slide-deck format; the editor may not show these parts as meant:", list(problems)] : [])] });
    if (open) location.href = `/editor/?talk=${encodeURIComponent(answer.name)}`;
    return answer;
  }

  // The files read (the server answers any other in one sentence: app/convert's reader_of), and those a .tex may
  // use beside it (its pictures, as app/convert/beamer_in.py's EXTS; \input files; .bib files).
  const READS = ".pptx,.tex";
  const USES = [".tex", ".bib", ".png", ".jpg", ".jpeg", ".svg", ".webp", ".gif", ".pdf", ".eps"];
  // Files from the computer: the browser's own picker (several files, or a folder's files with `folder`), or [] when
  // it is closed without any.
  function pick(accept, folder = false) {
    return new Promise((done) => {
      const input = h("input", { type: "file", accept, multiple: true });
      if (folder) input.webkitdirectory = true;
      input.hidden = true;
      const end = (files) => { input.remove(); done(files); };
      input.addEventListener("change", () => end([...input.files]));
      input.addEventListener("cancel", () => end([]));
      document.body.append(input);
      input.click();
    });
  }

  const ending = (name) => (name.match(/\.[^./]*$/) || [""])[0].toLowerCase();
  // Of the files chosen, the one imported and those it uses ([{file, name}], named by their path beside it); or a
  // sentence saying why none. One file is imported as it is. Of several, the one imported is the .tex that is a
  // whole document (\begin{document}), else a PowerPoint file chosen alone among pictures.
  async function sorted(files) {
    if (files.length === 1) return { main: files[0], others: [] };
    const path = (f) => f.webkitRelativePath || f.name;
    const texs = files.filter((f) => ending(f.name) === ".tex");
    const whole = [];
    for (const f of texs) if (/\\begin\s*\{document\}/.test(await f.text())) whole.push(f);
    const decks = files.filter((f) => ending(f.name) === ".pptx");
    if (whole.length > 1) return { error: `More than one of the .tex files is a whole presentation (${whole.map(path).join(", ")}): choose one of them with the files it uses.` };
    if (!whole.length) return decks.length === 1 && !texs.length ? { main: decks[0], others: [] }
      : { error: decks.length ? "Choose one PowerPoint file (.pptx) at a time: it holds its own pictures." : "None of the files chosen is a PowerPoint file (.pptx) or a whole Beamer file (.tex)." };
    const main = whole[0], at = path(main).slice(0, path(main).length - main.name.length);
    // (In a folder chosen, only the files in the .tex's own folder and below: its pictures are named from there.)
    const others = files.filter((f) => f !== main && USES.includes(ending(f.name)) && path(f).startsWith(at))
      .map((f) => ({ file: f, name: path(f).slice(at.length) }));
    return { main, others };
  }

  // The library page's Import presentation button: what comes in and where it goes, then the
  // browser's picker (files, or a folder), then importFile above. Resolves to the server's answer, or null.
  async function choose(toast, done) {
    const say = toast || (() => {});
    // (The file's own look is the default, Benjamin 2026-12-08: the box a person ticks is the plain import.)
    const plain = h("input", { type: "checkbox", className: "import-plain" });
    let folder = false;
    const go = await core.ask({ title: "Import a presentation", action: "Choose files…", wide: true,
      aside: { label: "Choose a folder…", run: () => { folder = true; } },
      text: ["A PowerPoint file (.pptx) or a Beamer file (.tex) becomes a new presentation in this library, each slide a folder of its own, kept as one version. What could not be carried is listed after.",
        "From Google Slides: File → Download → Microsoft PowerPoint (.pptx) there first. From Keynote, LibreOffice or an old .ppt: save it as .pptx first.",
        "A Beamer file's pictures do not travel inside it: choose the .tex together with them (hold Ctrl, or Cmd on a Mac, to choose several files), or choose the folder that holds them all.",
        "A PowerPoint file keeps its own look: its colours, fonts and layouts become a new theme of this library, named after the presentation. A Beamer file takes this library's usual theme.",
        h("p", {}, h("label", { className: "import-plain-label" }, plain, " Use this library's usual theme instead of the file's own look")),
        "With the box ticked, a PowerPoint file comes in plain: this library's usual theme, with only the file's fonts."] });
    if (!go && !folder) return null;
    const files = await pick(folder ? "" : [READS, ...USES.filter((e) => e !== ".tex")].join(","), folder);
    if (!files.length) return null;
    // (Said at once: an earlier message, a refusal's that stays 9 s, must not stand while these are read.)
    if (files.length > 1) say(`Reading the ${files.length} files chosen…`);
    const chosen = await sorted(files);
    if (chosen.error) { say(`Not imported: ${chosen.error}`, true); return null; }
    return importFile(chosen.main, toast, done, plain.checked ? false : null, chosen.others);
  }
  return { export: exportAs, import: importFile, choose, measure };
})();
