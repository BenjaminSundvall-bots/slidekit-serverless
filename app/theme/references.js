// references.js: citations, footnotes, picture credits and the References slide, as a slide is drawn.
//
// The format (format/SPEC.md, References): a slide cites with <cite data-ref="key" data-page="12">
// and credits a picture with data-ref (or data-credit="…") on an <img> or <figure>. The entries are
// the library's references.bib; the server sends a presentation only the entries its slides cite,
// as plain text, with its settings (app/backend/references.py, the bundle's "references"):
//   style  "author-year" (Shannon, 1948) or "numeric" [1]
//   show   "both", "footnotes" (the full reference at the foot of the citing slide), "slide" (a
//          References slide at the end, made by the server, filled here), or "none"
//   order  "appearance" or "alphabetical": the References slide's order and the numbers of [n]
// deck.js calls draw() for every slide it finishes; nothing here is ever written to a slide's file
// (the editor writes from its own model), and it is the same in the tool and in an exported file.
//
// A theme may say: --deck-footnotes-max (how many full references a slide's foot holds, 3), and
// --deck-credits: "caption" to credit a picture in a <figure> under it instead of at the slide's foot.
window.SlideReferences = (() => {
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const keysOf = (value) => String(value || "").split(/[,\s]+/).filter(Boolean);
  const people = (list) => (Array.isArray(list) ? list : []);

  // ------------------------------------------------------------ an entry, written out
  const initials = (given) => String(given || "").split(/[\s.]+/).filter(Boolean)
    .map((part) => part.split("-").map((p) => p.charAt(0).toUpperCase() + ".").join("-")).join(" ");
  const fullName = (n) => (n.literal || !n.given ? n.family : `${n.family}, ${initials(n.given)}`);
  function names(list) {
    const real = people(list).filter((n) => !n.others && n.family);
    const more = people(list).some((n) => n.others) || real.length > 6;
    const shown = real.slice(0, more ? Math.min(real.length, 6) : real.length).map(fullName);
    if (more) return shown.join(", ") + ", et al.";
    if (shown.length <= 1) return shown.join("");
    return shown.slice(0, -1).join(", ") + ", & " + shown[shown.length - 1];
  }
  const sentence = (text) => (text && !/[.?!]$/.test(text) ? text + "." : text || "");
  // (a javascript: address in a references.bib, which may be someone else's, is shown as words: core/sanitize.js)
  const link = (url, text) => (window.SlideSanitize.unsafeUrl(url) ? esc(text || url) : `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text || url)}</a>`);

  // The full reference, in the manner of APA: Authors (Year). Title. Where. Link. `short` leaves the link out (footnotes).
  function full(entry, short) {
    if (!entry) return "";
    const who = names(entry.author) || (people(entry.editor).length ? names(entry.editor) + " (Ed.)" : "");
    const year = entry.year ? `(${esc(entry.year)})` : "(n.d.)";
    const title = esc(entry.title || entry.key);
    const pages = entry.pages ? esc(entry.pages) : "";
    const parts = [];
    const type = String(entry.type || "misc").toLowerCase();
    if (type === "article") {
      parts.push(sentence(title));
      let where = entry.journal ? `<i>${esc(entry.journal)}</i>` : "";
      if (entry.volume) where += `, <i>${esc(entry.volume)}</i>` + (entry.number ? `(${esc(entry.number)})` : "");
      if (pages) where += `, ${pages}`;
      if (where) parts.push(where + ".");
    } else if (type === "inproceedings" || type === "incollection" || type === "conference") {
      parts.push(sentence(title));
      if (entry.booktitle) parts.push(`In <i>${esc(entry.booktitle)}</i>` + (pages ? ` (pp. ${pages})` : "") + ".");
      if (entry.publisher) parts.push(sentence(esc(entry.publisher)));
    } else if (type === "book" || type === "phdthesis" || type === "mastersthesis" || type === "techreport") {
      parts.push(`<i>${sentence(title)}</i>`);
      const by = { phdthesis: "Doctoral thesis", mastersthesis: "Master's thesis", techreport: "Technical report" }[type];
      const where = [by, entry.school || entry.institution, entry.publisher].filter(Boolean).map(esc).join(", ");
      if (where) parts.push(sentence(where));
    } else {
      parts.push(`<i>${sentence(title)}</i>`);
      const where = [entry.howpublished, entry.publisher, entry.organization].filter(Boolean).map(esc).join(", ");
      if (where) parts.push(sentence(where));
    }
    if (entry.note && !short) parts.push(sentence(esc(entry.note)));
    if (!short) {
      if (entry.doi) parts.push(link("https://doi.org/" + entry.doi));
      else if (entry.url) parts.push(link(entry.url));
    }
    return `${who ? esc(who) + " " : ""}${year}. ${parts.join(" ")}`.trim();
  }

  // ------------------------------------------------------------ a citation in the text
  const family = (entry) => {
    const real = people(entry.author).length ? people(entry.author) : people(entry.editor);
    const named = real.filter((n) => !n.others && n.family);
    if (!named.length) return entry.title ? entry.title.split(/\s+/).slice(0, 3).join(" ") : entry.key;
    if (named.length === 1 && !real.some((n) => n.others)) return named[0].family;
    if (named.length === 2 && !real.some((n) => n.others)) return `${named[0].family} & ${named[1].family}`;
    return `${named[0].family} et al.`;
  };
  // Labels for the author-year style: two works of one author and year get 2020a and 2020b, in the References' order.
  function labels(refs) {
    const out = {}, seen = {};
    const keys = [...(refs.order || []), ...Object.keys(refs.entries || {}).filter((k) => !(refs.order || []).includes(k))];
    for (const key of keys) {
      const entry = refs.entries[key];
      const base = `${family(entry)}, ${entry.year || "n.d."}`;
      (seen[base] = seen[base] || []).push(key);
    }
    for (const [base, group] of Object.entries(seen)) {
      group.forEach((key, k) => { out[key] = group.length > 1 ? base + String.fromCharCode(97 + k) : base; });
    }
    return out;
  }
  const page = (p) => (p ? (/[-–,]/.test(p) ? `pp. ${p.replace("-", "–")}` : `p. ${p}`) : "");
  function short(refs, keys, pageGiven) {
    const numeric = refs.settings.style === "numeric";
    const named = refs._labels || (refs._labels = labels(refs));
    const parts = keys.map((key, k) => {
      const entry = refs.entries[key];
      const p = k === keys.length - 1 ? page(pageGiven) : "";
      if (!entry) return { text: key + "?", missing: true };
      if (numeric) {
        const n = refs.order.indexOf(key);
        return { text: (n >= 0 ? String(n + 1) : "?") + (p ? ", " + p : "") };
      }
      return { text: named[key] + (p ? ", " + p : "") };
    });
    const inner = parts.map((x) => x.text).join(numeric ? ", " : "; ");
    return { text: numeric ? `[${inner}]` : `(${inner})`, missing: parts.some((x) => x.missing) };
  }

  // ------------------------------------------------------------ a slide
  const themed = (el, name) => getComputedStyle(el).getPropertyValue(name).trim().replace(/^["']|["']$/g, "");

  // Draws what a slide cites. `section` is the slide, `body` its .slide-body (deck.js wraps it), `refs` the bundle's references.
  function draw(section, body, refs) {
    if (!refs || !refs.settings) return;
    const show = refs.settings.show;
    const cited = [];
    const note = (key) => { if (!cited.includes(key)) cited.push(key); };
    // The citations in the text, also those in the slide notes.
    for (const el of section.querySelectorAll("cite[data-ref]")) {
      const keys = keysOf(el.dataset.ref);
      if (!keys.length) continue;
      const made = short(refs, keys, el.dataset.page);
      el.textContent = made.text;
      el.contentEditable = "false"; // one piece when typing around it in the editor (which writes its key, never this text)
      el.classList.add("deck-cite");
      el.classList.toggle("deck-cite-missing", made.missing);
      el.title = keys.map((k) => (refs.entries[k] ? strip(full(refs.entries[k], true)) : `${k}: no entry in references.bib`)).join("\n");
      if (!el.closest("aside")) keys.forEach(note);
    }
    // Picture credits: an entry (data-ref) or plain words (data-credit).
    const credits = [];
    const caption = themed(section, "--deck-credits") === "caption";
    for (const el of section.querySelectorAll("img[data-ref], img[data-credit], figure[data-ref], figure[data-credit]")) {
      if (el.closest("aside") || (el.tagName === "IMG" && el.closest("figure[data-ref], figure[data-credit]"))) continue;
      const keys = keysOf(el.dataset.ref);
      const text = el.dataset.credit ? esc(el.dataset.credit) : keys.map((k) => (refs.entries[k] ? credit(refs.entries[k]) : esc(k + "?"))).join("; ");
      if (!text) continue;
      if (caption && el.tagName === "FIGURE") {
        const line = document.createElement("small");
        line.className = "deck-credit";
        line.innerHTML = text;
        (el.querySelector("figcaption") || el).append(line);
      } else credits.push(text);
    }
    // The foot of the slide: the full references it cites (a few; "+N more" beyond), then the credits.
    if ((show === "footnotes" || show === "both") && cited.length || credits.length) {
      const foot = document.createElement("div");
      foot.className = "deck-footnotes";
      const most = Math.max(1, Number(themed(section, "--deck-footnotes-max")) || 3);
      if (show === "footnotes" || show === "both") {
        const numeric = refs.settings.style === "numeric";
        cited.slice(0, most).forEach((key) => {
          const line = document.createElement("p");
          const n = refs.order.indexOf(key);
          line.innerHTML = refs.entries[key] ? (numeric ? `[${n >= 0 ? n + 1 : "?"}] ` : "") + full(refs.entries[key], true) : esc(`[${key}] no entry in references.bib`);
          foot.append(line);
        });
        if (cited.length > most) {
          const more = document.createElement("p");
          more.className = "deck-footnotes-more";
          more.textContent = `+${cited.length - most} more` + (show === "both" && refs.order.length ? `, see ${refs.settings.title}` : "");
          foot.append(more);
        }
      }
      credits.forEach((text) => {
        const line = document.createElement("p");
        line.className = "deck-credit";
        line.innerHTML = text;
        foot.append(line);
      });
      if (foot.childElementCount) {
        body.append(foot);
        section.classList.add("has-footnotes");
        section.style.setProperty("--deck-footnotes-h", foot.childElementCount * 18.2 + 16 + "px"); // (14px lines; references.css)
      }
    }
    // Slide notes always show the full reference of what their slide cites (Read, the handout).
    const notes = body.querySelector(":scope > aside.lecture-notes");
    const all = [...cited];
    section.querySelectorAll("aside.lecture-notes cite[data-ref]").forEach((el) => keysOf(el.dataset.ref).forEach((k) => { if (!all.includes(k)) all.push(k); }));
    const known = all.filter((k) => refs.entries[k]);
    if (known.length) {
      const list = document.createElement("div");
      list.className = "deck-notes-references";
      list.innerHTML = "<p><b>" + esc(refs.settings.title) + "</b></p>" + known.map((k) => `<p>${full(refs.entries[k])}</p>`).join("");
      if (notes) notes.append(list);
      else {
        const made = document.createElement("aside");
        made.className = "lecture-notes deck-references-only";
        made.append(list);
        body.append(made);
      }
    }
    // The References slide (made by the server: app/backend/references.py, slides()): its entries written out.
    const listed = section.querySelector("ol.references-list[data-refs]");
    if (listed) {
      const numeric = refs.settings.style === "numeric";
      listed.classList.toggle("numeric", numeric);
      listed.innerHTML = keysOf(listed.dataset.refs).map((k) => `<li data-ref-key="${esc(k)}">${full(refs.entries[k])}</li>`).join("");
    }
  }
  const credit = (entry) => {
    const who = names(entry.author);
    return [entry.title ? `<i>${esc(entry.title)}</i>` : "", who ? esc(who) : "", esc(entry.note || entry.howpublished || "")].filter(Boolean).join(", ");
  };
  const strip = (htmlText) => { const t = document.createElement("template"); t.innerHTML = htmlText; return t.content.textContent; };

  return { draw, full, short, names, labels, keysOf };
})();
