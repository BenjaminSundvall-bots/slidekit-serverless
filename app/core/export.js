// export.js: Export (2026-12-01; one dialog since 2026-12-02), one implementation for the editor, the
// library page and the Checklist's backup, loaded on first use (core.js, exportDialog). The presentation
// as one HTML page that opens anywhere (Read, Present), or a PDF; or, chosen as the format (since 2026-12-09,
// in place of a Download as PowerPoint… of its own), a PowerPoint file or a Beamer .zip, made through the
// model by core/convert.js, with Leave out presenter-only parts and its own notes default (on). "Include my
// speaker notes" is off by default, so a file one hands to students never has them by surprise. Every
// export refreshes the presentation's own copy in presentations/<name>/exports/ (<name>.html, or
// "<name> (with notes).html", one at a time), unless Advanced says otherwise. Export always opens the
// dialog, filled with the last settings (the preferences export.*) and its Export button focused, so
// Enter exports at once; where the file is saved: the browser's own save dialog where there is one
// (Chrome, Edge), else the system's, opened by the tool's server (Firefox), else a path typed in. The
// server does the work (./slide export). Print (Ctrl+P, review item 18) is the same dialog with a PDF chosen and
// a Print… button: the PDF is made, then the system's print dialog opens for it (a hidden frame's print()), or it
// opens in a tab to print from there; a "slide-deck-print" event comes first, which a check may cancel.
window.SlideExport = (() => {
  const core = window.SlideCore;
  const h = core.h;
  const pref = (key, fallback) => core.pref(key, fallback);
  // (as: "" the HTML file or a PDF, as export.pdf says; "pptx" or "beamer", a file of another program, through the model:
  // core/convert.js. Those keep their own speaker-notes choice, on by default, and Leave out presenter-only parts.)
  const settings = () => ({
    as: ["pptx", "beamer"].includes(pref("export.as", "")) ? pref("export.as", "") : "",
    fileNotes: pref("export.pptx.notes", true) !== false, noPresenter: pref("export.pptx.no_presenter", false) === true,
    notes: pref("export.notes", false) === true, pdf: pref("export.pdf", false) === true, slides: pref("export.pdf.slides", false) === true,
    shrink: Number(pref("export.shrink", 0)) || 0, quality: Number(pref("export.quality", 0.85)) || 0.85,
    copy: pref("export.copy", true) !== false, backup: pref("export.pdf_backup", true) !== false, pattern: String(pref("export.pattern", "{name}{notes}") || "{name}{notes}"), folder: String(pref("export.folder", "") || ""),
  });
  const keep = (changes) => core.keepPrefs(changes); // (the last settings: the next Export opens with them)
  const OTHER = { pptx: "PowerPoint", beamer: "Beamer" };
  const fileName = (talk, s) => {
    const today = new Date().toISOString().slice(0, 10);
    const base = s.pattern.replace(/\{name\}/g, talk.name).replace(/\{title\}/g, talk.title || talk.name).replace(/\{date\}/g, today)
      .replace(/\{notes\}/g, s.notes ? " (with notes)" : "").replace(/[\\/:*?"<>|]+/g, "-").trim() || talk.name;
    return base + (s.pdf ? ".pdf" : ".html");
  };
  const joined = (folder, name) => folder.replace(/[\\/]+$/, "") + (folder.includes("\\") && !folder.includes("/") ? "\\" : "/") + name;

  // ---------------------------------------------------------------- after an export: Open, Show in folder, Copy path
  function said(answer, toast) {
    document.querySelectorAll(".ex-done").forEach((old) => old.remove());
    const open = h("button", { type: "button", title: "Open the file here, in a new tab" }, "Open");
    open.addEventListener("click", () => window.open(`/api/exported?open=1&path=${encodeURIComponent(answer.copy || answer.path)}`, "_blank"));
    const folder = h("button", { type: "button", title: "Show the file in the system's file manager" }, "Show in folder");
    folder.addEventListener("click", () => core.post("/api/reveal", { path: answer.path }).catch((error) => toast && toast(error.message, true)));
    const copy = h("button", { type: "button", title: answer.path }, "Copy path");
    copy.addEventListener("click", async () => { try { await navigator.clipboard.writeText(answer.path); copy.textContent = "Copied"; } catch (error) { core.copyByHand("Where the file is", answer.path); } });
    const close = h("button", { type: "button", className: "ex-x", title: "Close" }, "✕");
    const note = h("div", { className: "ex-done", role: "status" },
      h("span", {}, `Exported ${answer.file} (${answer.size})` + (answer.copy && answer.copy !== answer.path ? "; the presentation's copy is up to date too." : ".")), open, folder, copy, close);
    close.addEventListener("click", () => note.remove());
    document.body.append(note);
    setTimeout(() => note.remove(), 15000);
  }

  async function run(talk, s, where, toast) {
    const say = toast || ((text) => console.log(text)); // eslint-disable-line no-console
    say(`Exporting ${talk.title || talk.name}…`);
    const body = { deck: talk.id || talk.name, notes: s.notes, pdf: s.pdf, slides: s.slides, shrink: s.shrink, quality: s.quality, copy: s.copy };
    if (where && where.path) body.out = where.path;
    if (where && where.handle) Object.assign(body, { browser: true, as: fileName(talk, s) });
    const answer = await core.post("/api/export", body);
    if (where && where.handle) {
      // The browser's own save dialog chose the place: the file is written there by the page.
      const blob = await (await fetch(`/api/exported?path=${encodeURIComponent(answer.path)}`)).blob();
      const writable = await where.handle.createWritable();
      await writable.write(blob);
      await writable.close();
      answer.path = where.handle.name;
      answer.file = where.handle.name;
    } else if (answer.download) {
      // The browser version (app/server/): the file is kept in this browser's own storage, where no file manager
      // shows it, so the browser downloads it. (Fetched first and handed over from memory: a download straight from
      // the address is one the service worker answers, and Chromium cancels it.)
      const blob = await (await fetch(`/api/exported?path=${encodeURIComponent(answer.copy || answer.path)}`)).blob();
      const link = h("a", { href: URL.createObjectURL(blob), download: answer.file, hidden: true });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    }
    said(answer, toast);
    return answer;
  }

  // ---------------------------------------------------------------- printing a PDF that was made
  function printFile(path, toast) {
    const url = `/api/exported?open=1&path=${encodeURIComponent(path)}`;
    if (!window.dispatchEvent(new CustomEvent("slide-deck-print", { detail: { url, path }, cancelable: true }))) return;
    const tab = () => { window.open(url, "_blank"); if (toast) toast("The PDF opened in a new tab: print it from there."); };
    document.querySelectorAll("iframe.ex-print").forEach((old) => old.remove());
    const frame = h("iframe", { className: "ex-print", title: "The PDF being printed", src: url });
    frame.addEventListener("load", () => setTimeout(() => { try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (error) { tab(); } }, 300));
    document.body.append(frame);
    setTimeout(() => frame.remove(), 10 * 60 * 1000);
  }

  // ---------------------------------------------------------------- the dialog
  // after(answer): called once the dialog is done, with what was exported, or null (cancelled, failed).
  // how.print: the dialog as Print (Ctrl+P): a PDF (the slides, or with slide notes: export.print), Print… focused.
  function dialog(talk, toast, after, how = {}) {
    const printing = !!how.print;
    let ended = false;
    const end = (answer) => { if (!ended) { ended = true; if (after) after(answer); } };
    document.querySelectorAll(".ex-dialog").forEach((old) => old.remove());
    const s = settings();
    if (printing) { s.pdf = true; s.slides = pref("export.print", "slides") !== "notes"; }
    const check = (on, text, tip) => { const box = h("input", { type: "checkbox", checked: on }); return [box, h("label", { className: "ex-check", title: tip || "" }, box, " ", text)]; };
    const converting = !printing && !how.backup && !!s.as; // (how.backup: the Checklist's backup opens on HTML or PDF)
    const [notes, notesRow] = check(converting ? s.fileNotes : s.notes, "Include the speaker notes", "Off: a file to hand out. On: your own copy; its name says so");
    // (PowerPoint and Beamer, files to share and edit: Leave out presenter-only parts, ./slide export --no-presenter.)
    const [only, onlyRow] = check(s.noPresenter, "Leave out presenter-only parts",
      "On: the slides marked presenter-only, the events only for the Presenter view and what only they show are left out (--no-presenter). Off: they are ordinary content in the file");
    const [shrink, shrinkRow] = check(s.shrink > 0, "Shrink embedded pictures", "Pictures larger than this are drawn smaller: a lighter file, the same on screen");
    const maxPx = h("input", { type: "number", min: 320, max: 8000, step: 10, value: s.shrink || 1920, className: "ex-num" });
    const format = h("select", {}, printing ? null : h("option", { value: "html", selected: !s.pdf && !converting }, "One HTML file: opens in any browser, offline (Read, Present)"),
      h("option", { value: "pdf", selected: s.pdf && !s.slides && !converting }, "PDF: each slide, then its slide notes"),
      h("option", { value: "slides", selected: s.pdf && s.slides && !converting }, "PDF: the slides only"),
      printing ? null : h("option", { value: "pptx", selected: converting && s.as === "pptx" }, "PowerPoint (.pptx): to share and edit, its text editable"),
      printing ? null : h("option", { value: "beamer", selected: converting && s.as === "beamer" },"Beamer (.tex for pdflatex, with its pictures, as one .zip)"));
    const [copy, copyRow] = check(s.copy, "Also keep a copy in the presentation's folder", "presentations/<name>/exports/: one copy, always the latest");
    const [backup, backupRow] = check(s.backup, "And a PDF backup beside it (the slides, no notes)", "<name>.pdf in presentations/<name>/exports/, refreshed with every HTML export: something to present from if the tool or the browser fails. Needs Chromium.");
    const quality = h("input", { type: "number", min: 0.3, max: 1, step: 0.05, value: s.quality, className: "ex-num" });
    const pattern = h("input", { type: "text", value: s.pattern, className: "ex-text", title: "{name}, {title}, {date}, {notes}" });
    const where = h("input", { type: "text", className: "ex-text ex-where", placeholder: "The presentation's folder only", value: "" });
    const other = () => (OTHER[format.value] ? format.value : "");
    const current = () => ({ notes: notes.checked, pdf: format.value !== "html", slides: format.value === "slides", shrink: shrink.checked ? Number(maxPx.value) || 1920 : 0,
      quality: Number(quality.value) || 0.85, copy: copy.checked, backup: backup.checked, pattern: pattern.value || "{name}{notes}", folder: s.folder });
    // PowerPoint or Beamer chosen: a file to share and edit hides nothing (Benjamin, 2026-12-08), so what goes in it is said,
    // the box for presenter-only parts shows, and Where, Shrink and Advanced (the HTML and PDF's own) do not: the file is
    // downloaded by the browser, its copy kept in presentations/<name>/exports/. The one notes box keeps one meaning;
    // what it was left at is remembered for each kind (export.notes for HTML and PDF, off at first; export.pptx.notes, on).
    const shared = h("p", { className: "ex-quiet ex-shared" });
    const kept = { file: s.fileNotes, page: s.notes };
    let was = converting ? "file" : "page";
    const rows = [];
    const shape = () => {
      const kind = other() ? "file" : "page";
      if (kind !== was) { kept[was] = notes.checked; notes.checked = kept[kind]; was = kind; }
      for (const row of rows) row.hidden = !!other();
      onlyRow.hidden = !other();
      shared.hidden = !other();
      if (other()) shared.textContent = `A ${OTHER[other()]} file is for sharing and editing, so nothing is hidden in it unless you say so: your speaker notes, and the parts for the presenter only as ordinary slides and content. For a copy to hand out, take the notes out and leave out the presenter-only parts.`;
      notesRow.title = other() ? "Off: the speaker notes are left out (--no-notes)" : "Off: a file to hand out. On: your own copy; its name says so";
    };
    format.addEventListener("change", shape); // (first: the notes box is that kind's before the file name is made again)
    // Where: the folder chosen last, with the name the settings make; empty, the presentation's own copy only.
    const suggest = () => { where.value = s.folder ? joined(s.folder, fileName(talk, current())) : ""; };
    let handle = null;
    const choose = h("button", { type: "button", title: "Choose where to save it, and its name" }, "Choose…");
    choose.addEventListener("click", async () => {
      const c = current(), name = fileName(talk, c);
      if (window.showSaveFilePicker) {
        try {
          handle = await window.showSaveFilePicker({ suggestedName: name, types: [c.pdf ? { description: "PDF", accept: { "application/pdf": [".pdf"] } } : { description: "Web page", accept: { "text/html": [".html"] } }] });
          where.value = handle.name;
          where.dataset.chosen = "browser";
        } catch (error) { /* cancelled */ }
        return;
      }
      const answer = await core.post("/api/choose-file", { folder: c.folder, name, title: `Export ${talk.title || talk.name} as` });
      if (answer.path) { where.value = answer.path; where.dataset.chosen = "system"; handle = null; }
      else if (answer.unavailable) { where.focus(); where.placeholder = "No save dialog here: type the full path, e.g. ~/Desktop/" + name; }
    });
    [notes, format].forEach((el) => el.addEventListener("change", () => { if (where.dataset.chosen !== "browser" && where.value) where.value = where.value.replace(/[^\\/]*$/, fileName(talk, current())); }));
    const go = h("button", { type: "submit", className: printing ? "" : "ex-main" }, printing ? "Save as PDF" : "Export");
    const print = printing ? h("button", { type: "button", className: "ex-main ex-print-go", title: "Make the PDF and open the system's print dialog for it" }, "Print…") : null;
    const cancel = h("button", { type: "button" }, "Cancel");
    const whereRow = h("div", { className: "ex-row" }, h("span", { className: "ex-label" }, "Where"), where, choose);
    const sizeRow = h("div", { className: "ex-row" }, shrinkRow, h("span", { className: "ex-quiet" }, "at most"), maxPx, h("span", { className: "ex-quiet" }, "px"));
    const advanced = h("details", { className: "ex-advanced" }, h("summary", {}, "Advanced"), copyRow, backupRow,
      h("div", { className: "ex-row" }, h("span", { className: "ex-label" }, "Picture quality"), quality, h("span", { className: "ex-quiet" }, "(JPEG and WebP, with Shrink)")),
      h("div", { className: "ex-row" }, h("span", { className: "ex-label" }, "File name"), pattern, h("span", { className: "ex-quiet" }, "{name} {title} {date} {notes}")));
    rows.push(whereRow, sizeRow, advanced);
    const box = h("form", { className: "ex-dialog", role: "dialog" },
      h("h3", {}, `${printing ? "Print" : "Export"} ${talk.title || talk.name}`),
      whereRow, shared, notesRow, onlyRow, sizeRow,
      h("div", { className: "ex-row" }, h("span", { className: "ex-label" }, "As"), format),
      advanced,
      h("div", { className: "ex-foot" }, cancel, go, print));
    shape();
    box.setAttribute("aria-label", printing ? "Print" : "Export");
    cancel.addEventListener("click", () => { box.remove(); end(null); });
    box.addEventListener("keydown", (event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); box.remove(); end(null); } });
    box.addEventListener("submit", async (event) => {
      event.preventDefault();
      const c = current();
      // PowerPoint or Beamer: through the model (core/convert.js: measured, written by the server, downloaded, what it
      // shows differently said); the two boxes kept for the next time (export.pptx.*, for both formats).
      if (other()) {
        await keep({ "export.as": other(), "export.pptx.notes": notes.checked, "export.pptx.no_presenter": only.checked });
        box.remove();
        try { end(await core.convert(talk, other(), toast, () => {}, { notes: notes.checked, presenter: !only.checked })); }
        catch (error) { if (toast) toast("Not exported: " + error.message, true); end(null); }
        return;
      }
      const typed = where.value.trim();
      const target = where.dataset.chosen === "browser" && handle ? { handle } : typed ? { path: typed } : null;
      // The settings are kept: the next Export opens with them (the folder too, when one was chosen here).
      const folder = target && target.path ? typed.replace(/[\\/][^\\/]*$/, "") : "";
      // (Print keeps its own choice of PDF, so that Export still makes what it made last.)
      await keep(printing ? { "export.notes": c.notes, "export.print": c.slides ? "slides" : "notes", "export.folder": folder }
        : { "export.as": "", "export.notes": c.notes, "export.pdf": c.pdf, "export.pdf.slides": c.slides, "export.shrink": c.shrink, "export.quality": c.quality,
          "export.copy": c.copy, "export.pdf_backup": c.backup, "export.pattern": c.pattern, "export.folder": folder });
      box.remove();
      try { end(await run(talk, c, target, toast)); } catch (error) { if (toast) toast("Not exported: " + error.message, true); end(null); }
    });
    // Print…: the PDF made into the presentation's own exports/ copy, then printed; Enter does it (the button focused).
    if (print) {
      print.addEventListener("click", async () => {
        const c = { ...current(), copy: true };
        await keep({ "export.notes": c.notes, "export.print": c.slides ? "slides" : "notes" });
        box.remove();
        try { const answer = await run(talk, c, null, toast); printFile(answer.copy || answer.path, toast); end(answer); }
        catch (error) { if (toast) toast("Not printed: " + error.message, true); end(null); }
      });
      box.addEventListener("keydown", (event) => { if (event.key === "Enter" && event.target === print) { event.preventDefault(); print.click(); } });
    }
    document.body.append(box);
    suggest();
    (print || go).focus();
    return box;
  }
  return { dialog, settings, fileName, printFile };
})();
