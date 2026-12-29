// smartpaste.js: a pasted address becomes what it points at (Better than PowerPoint ideas 2 and 5).
//
// Pasted on the slide (nothing being typed): a YouTube address becomes the video; a picture's address
// the picture, fetched once into the slide's own folder (so it shows offline from then on, POST
// /api/fetch-picture); a DOI a citation of that work (looked up and added to references.bib through
// editor/cite.js); "#quiet-otter", a slide's id, that slide shown small (a copy of its picture in this
// slide's folder, its title under it) as a link to it. Pasted while typing: a DOI becomes a citation and
// a slide's id a link to that slide named by its title, both where the text was pasted; a YouTube or
// a picture address in the middle of a sentence stays text. A presentation's id is shown by its first
// slide, and the link names the presentation (data-presentation); the chip offers "Make it live"
// (editor/live.js, theme/embed.js).
//
// Any other address pasted on its own (2026-12-29: linkOf, putLink) becomes a link, in one step and with no lookup:
// while typing, on the words selected, or else the address itself as the link's words, the cursor after it; on the
// slide, a new text box holding it. The speaker notes and the slide notes do the same (manuscript.js). An address
// that is a video, a picture, a DOI or a slide's id keeps what it became before.
//
// It is never a surprise one cannot take back. The paste is two steps: first the address as plain text
// (as a plain paste makes it), then what it became. Ctrl+Z takes the second back, so it leaves the
// address as it was pasted; the chip "Pasted as a video · Keep as link" does the same with a click.
// Ctrl+Shift+V (keys.editor.paste-plain) always pastes plain text, and Preferences → Editor → Smart
// paste (editor.paste.smart) turns it off. A conversion that fails (offline, not a picture) leaves the
// text and says why; one whose text was changed or typed after in the meantime is dropped quietly.
//
// Its one hook in editor.js is in paste(): SlideSmartPaste.paste(event, text, host) takes the paste
// over when it returns true. For the menus (Editor core): Edit → "Paste as plain text" runs
// SlideSmartPaste.pastePlain().
window.SlideSmartPaste = (() => {
  const core = () => window.SlideCore;
  const h = window.SlideCore.h;
  window.SlideCore.load("/editor/smartpaste.css");

  const YOUTUBE = /^https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be|youtube-nocookie\.com)\/\S*(?:[?&]v=|youtu\.be\/|\/embed\/|\/shorts\/|\/live\/)[\w-]{11}/i;
  const PICTURE = /^https?:\/\/\S+\.(?:png|jpe?g|gif|webp|avif|svg)(?:[?#]\S*)?$/i;
  const DOI = /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?10\.\d{4,9}\/\S+$/i;
  const SLIDE = /^#([a-z][a-z0-9]*(?:-[a-z0-9]+)+)$/;
  const WORDS = { video: "a video", picture: "a picture", reference: "a reference", slide: "a link to the slide" };

  // What a pasted text is, or null for plain text. Only one address alone, nothing around it.
  function kindOf(text) {
    const t = String(text || "").trim();
    if (!t || /\s/.test(t) || t.length > 2000) return null;
    if (YOUTUBE.test(t)) return "video";
    if (DOI.test(t)) return "reference";
    if (PICTURE.test(t)) return "picture";
    if (SLIDE.test(t)) return "slide";
    return null;
  }
  const smartOn = () => !core() || core().pref("editor.paste.smart", true) !== false;

  // ------------------------------------------------------------------ an address pasted becomes a link (2026-12-29)
  // The address a pasted text is, as a link's href, or null: the text, trimmed, is one address and nothing else. A web
  // address (http:// or https://, or www.… without a scheme, read as https://), or an e-mail address (mailto:…, or
  // bare, read as mailto:). Any other scheme (javascript:, data:, file:…) is never a link: it pastes as the text it is.
  // What kindOf knows (a video, a picture, a DOI, a slide's id) is asked first by paste() and wins.
  function linkOf(text) {
    const t = String(text || "").trim();
    if (!t || /\s/.test(t) || t.length > 2000 || !smartOn()) return null;
    const mail = /^(mailto:)?([^\s@:/?#]+@[^\s@:/?#]+\.[a-z]{2,})(\?\S*)?$/i.exec(t);
    if (mail) return mail[1] ? t : mail[3] ? null : "mailto:" + t;
    const href = /^https?:\/\//i.test(t) ? t : /^www\.[^\s/.]+\.[^\s/]{2,}/i.test(t) ? "https://" + t : null;
    if (!href) return null;
    try { const url = new URL(href); return /^https?:$/.test(url.protocol) && url.hostname ? href : null; } catch (error) { return null; }
  }
  // The link put into the text being typed, where the selection is: on the words chosen, or else the address itself
  // as the link's words. The markup is the Link tool's (Ctrl+K: a bare <a href>), so it is edited and removed as any
  // link. The text cursor is left after the link and outside it. False where a link has no place (code, maths).
  // `over`: what is chosen is replaced by the address (a placeholder's words), not linked.
  function putLink(href, token, over) {
    const sel = getSelection();
    if (!sel.rangeCount) return false;
    const at = sel.focusNode && (sel.focusNode.nodeType === 1 ? sel.focusNode : sel.focusNode.parentElement);
    if (!at || !at.isContentEditable || at.closest("code, pre, kbd, samp, .katex, .katex-display")) return false;
    const esc = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    if (!over && !sel.isCollapsed && sel.toString().trim()) document.execCommand("createLink", false, href);
    else document.execCommand("insertHTML", false, `<a href="${esc(href)}">${esc(token)}</a>`);
    // After it, outside: in the text that follows, or after the link where it ends its line. (A space typed just
    // before the paste is still the browser's hard space, which the next letter would have made a plain one: made
    // plain here, as the link is that next letter.)
    sel.collapseToEnd();
    const node = sel.focusNode;
    let link = node && (node.nodeType === 1 ? node : node.parentElement).closest("a[href]");
    if (!link && node && node.nodeType === 1 && sel.focusOffset > 0 && node.childNodes[sel.focusOffset - 1].nodeType === 1 && node.childNodes[sel.focusOffset - 1].matches("a[href]")) link = node.childNodes[sel.focusOffset - 1];
    if (link) {
      const lead = link.previousSibling;
      if (lead && lead.nodeType === 3 && /[^\s\u00a0]\u00a0$/.test(lead.data)) lead.data = lead.data.slice(0, -1) + " ";
      const range = document.createRange();
      range.selectNodeContents(link);
      range.collapse(false);
      if (sel.getRangeAt(0).compareBoundaryPoints(Range.END_TO_END, range) >= 0) {
        const next = link.nextSibling;
        if (next && next.nodeType === 3) sel.collapse(next, 0);
        else sel.collapse(link.parentNode, [...link.parentNode.childNodes].indexOf(link) + 1);
      }
    }
    return true;
  }

  // Ctrl+Shift+V: the paste that follows it is plain. (The browser fires the paste itself; where it
  // does not, the clipboard is read and pasted plain, as Edit → Paste as plain text does.)
  let plainAt = 0, pasteSeen = 0;
  document.addEventListener("keydown", (event) => {
    if (!core() || !core().keys.is(event, "editor.paste-plain")) return;
    if (!window.SlideEditor || !document.documentElement.classList.contains("editing")) return;
    plainAt = Date.now();
    const asked = plainAt;
    setTimeout(() => { if (pasteSeen < asked) pastePlain(); }, 250);
  }, true);
  document.addEventListener("paste", () => { pasteSeen = Date.now(); }, true);

  // Edit → Paste as plain text: the clipboard's text, pasted as Ctrl+V pastes text, never converted.
  async function pastePlain() {
    let text = "";
    try { text = await navigator.clipboard.readText(); } catch (error) {
      const host = window.SlideEditor && window.SlideEditor.host;
      if (host) host.toast("The browser did not let the page read the clipboard: press Ctrl+Shift+V instead.", true);
      return;
    }
    if (!text) return;
    const data = new DataTransfer();
    data.setData("text/plain", text);
    plainAt = Date.now();
    (document.activeElement || document.body).dispatchEvent(window.SlideCore.pasteEvent(data)); // (its data kept in Firefox too)
  }

  // ------------------------------------------------------------------ plain text with a shape (2026-12-22)
  // Plain text pasted on the slide that is more than paragraphs: lines parted by tabs (a spreadsheet's plain copy, a
  // log's columns) are a table, a cell per part; lines of which some are indented are a code block, the indentation
  // kept. shaped(text) answers { el, said } (the thing to insert and what it is called) or null for paragraphs. The same
  // two ways out as for an address: Ctrl+Shift+V pastes the lines as paragraphs, and Preferences → Editor → Smart paste
  // turns it off; the message after the paste names the key.
  function shaped(text) {
    if (Date.now() - plainAt < 1500 || !smartOn()) return null;
    const lines = String(text || "").replace(/\r\n?/g, "\n").replace(/\s+$/, "").split("\n");
    const full = lines.filter((line) => line.trim());
    if (!full.length || text.length > 20000) return null;
    // A table: a tab in every line, between two parts in at least one (code indented by tabs has lines without any).
    const tabs = full.map((line) => line.split("\t").length - 1);
    if (tabs.every((n) => n > 0) && full.some((line) => /\S\t/.test(line))) {
      const wide = Math.max(...tabs) + 1, table = h("table", { className: "deck-table" }), body = h("tbody");
      for (const line of full) { const cells = line.split("\t"); body.append(h("tr", {}, ...Array.from({ length: wide }, (_, k) => h("td", { textContent: (cells[k] || "").trim() })))); }
      table.append(body);
      return { el: table, said: "a table" };
    }
    // Code: several lines, one at least indented by two spaces or a tab.
    if (full.length > 1 && full.some((line) => /^(\t| {2,})\S/.test(line))) {
      const pre = window.SlideTools.type("code").make(), code = pre.querySelector("code");
      code.removeAttribute("class"); // (its language detected, as a block's without one is)
      code.textContent = lines.join("\n") + "\n";
      return { el: pre, said: "code" };
    }
    return null;
  }
  // After such a paste: what it became and the way to the plain lines.
  const shapedSaid = (host, said) => host.toast(`Pasted as ${said}. ${core().keys.label("editor.paste-plain")} pastes it as plain text.`);

  // ------------------------------------------------------------------ the paste, taken over
  // True when the paste is handled here (the address is pasted as text, and its conversion follows).
  function paste(event, text, host) {
    if (Date.now() - plainAt < 1500) { plainAt = 0; return false; }
    if (!smartOn()) return false;
    const kind = kindOf(text);
    if (!kind) return false;
    const token = text.trim();
    if (host.editing) {
      if (kind !== "reference" && kind !== "slide") return false;
      event.preventDefault();
      const live = host.editing.live;
      document.execCommand("insertText", false, token);
      const typed = live.textContent;
      convertTyped(host, kind, token, live, typed);
      return true;
    }
    event.preventDefault();
    if (host.insert(h("p", {}, token))) convertAlone(host, kind, token);
    return true;
  }

  // The element of the slide's file that the page's element number `k` shows.
  function sourceAt(host, k) {
    const section = host.slideShown();
    const shown = section && [...section.querySelectorAll("*")].find((el) => el.deckSrc === k);
    return shown ? host.sourceOf(shown) : null;
  }

  // Pasted on its own: the line with the address is replaced by what it points at (one step).
  async function convertAlone(host, kind, token) {
    const internal = window.SlideEditor.internal;
    // The pasted line's step read once it is whole: on a slide whose pictures have not arrived (in Firefox
    // every slide drawn anew) the line is placed by hand only when they have, written into the same step.
    let k, after;
    const read = host.paid().then(() => {
      const shown = host.selected && host.liveOf(host.selected);
      k = shown && shown.deckSrc;
      after = internal.text();
    });
    let made;
    try { [made] = await Promise.all([build(host, kind, token, false), read]); } catch (error) {
      host.toast(`Kept as text: ${WORDS[kind].replace(/^a (link to the )?/, "")} not made (${error.message}).`, true);
      return;
    }
    if (internal.text() !== after || host.editing) return; // changed in the meantime: left as it is
    const line = sourceAt(host, k);
    if (!line || line.textContent.trim() !== token) return;
    // A picture fills the layout's empty picture place, as one added by Insert → Picture does.
    const section = host.slideShown();
    const slot = kind === "picture" && section && [...section.querySelectorAll("img[data-placeholder]")].map((el) => host.sourceOf(el)).find(Boolean);
    if (slot) {
      slot.setAttribute("src", made.getAttribute("src"));
      slot.removeAttribute("data-placeholder");
      line.remove();
      host.commitSelect(slot);
    } else {
      made = host.asThing(made); // (a thing of its own, in its wrapper: slidetext.js)
      line.replaceWith(made);
      host.commitSelect(made);
    }
    chip(host, kind, internal.text(), made);
  }

  // Pasted while typing: once the lookup is back, the pasted text becomes the citation or the link
  // where it stands. Typing ends (the change is a step of its own); if more was typed meanwhile, nothing changes.
  async function convertTyped(host, kind, token, live, typed) {
    let made;
    try { made = await build(host, kind, token, true); } catch (error) {
      host.toast(`Kept as text: ${WORDS[kind].replace(/^a (link to the )?/, "")} not made (${error.message}).`, true);
      return;
    }
    if (host.editing) {
      if (host.editing.live !== live || live.textContent !== typed) return;
      host.endText();
    } else if (!live.isConnected && !window.SlideEditor.internal.text().includes(token)) return;
    const where = host.selected;
    if (!where) return;
    const found = lastText(where, token);
    if (!found) return;
    const rest = found.node.splitText(found.at);
    rest.data = rest.data.slice(token.length);
    found.node.after(made);
    host.commitSelect(where);
    chip(host, kind, window.SlideEditor.internal.text());
  }
  function lastText(root, token) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let found = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.data.lastIndexOf(token);
      if (at >= 0) found = { node, at };
    }
    return found;
  }

  // ------------------------------------------------------------------ what an address becomes
  async function build(host, kind, token, inText) {
    if (kind === "video") return window.SlideTools.type("youtube").make(token);
    if (kind === "picture") {
      const answer = await core().post("/api/fetch-picture", { slide: host.slideFile(), url: token });
      return window.SlideTools.type("picture").make(answer.path);
    }
    if (kind === "reference") {
      if (!window.SlideCite || !window.SlideCite.adopt) throw new Error("references are not loaded");
      const { entry } = await window.SlideCite.adopt(token);
      const cite = h("cite", { "data-ref": entry.key });
      return inText ? cite : h("p", { className: "small" }, cite);
    }
    // A slide of the library, by its id; or else a presentation, by its id (shown by its first slide).
    let id = SLIDE.exec(token)[1], pres = "", file = "";
    let found = await core().get("/api/slide?slide=" + encodeURIComponent(id)).catch(() => null);
    let title;
    if (found && !found.error && found.slides && found.slides[0] && found.slides[0].id === id) {
      title = found.title || id;
      file = found.lone;
    } else {
      found = await core().get(`/api/deck/${encodeURIComponent(id)}?thumb=1`).catch(() => null);
      const first = found && !found.error && found.id === id && found.slides && found.slides[0];
      if (!first || !first.id) throw new Error(`no slide or presentation has the id ${id}`);
      pres = id;
      title = found.title || id;
      id = first.id;
      file = first.file;
    }
    const link = document.createElement("a");
    link.setAttribute("href", "#" + id);
    if (inText) { link.textContent = title; return link; }
    const picture = await pictureOf(host, file, id);
    const figure = h("figure", { className: "slide-link", ...(pres ? { "data-presentation": pres } : {}) });
    if (picture) {
      link.append(h("img", { src: picture, alt: (pres ? "The presentation " : "The slide ") + title }));
      figure.append(link, h("figcaption", { textContent: title }));
    } else {
      link.textContent = title;
      figure.append(h("figcaption", {}, link));
    }
    return figure;
  }
  // A copy of the slide's own picture in this slide's folder (slide-<id>.png), so that it shows in an
  // export and offline; drawn first when it is missing (the server answers 202 until it is there).
  async function pictureOf(host, slide, id) {
    for (let tries = 0; tries < 20; tries += 1) {
      const response = await fetch("/api/slide-thumb?slide=" + encodeURIComponent(slide));
      if (response.status === 200) {
        const blob = await response.blob();
        const named = new File([blob], `slide-${id}.png`, { type: "image/png" });
        return host.uploadAs(named);
      }
      if (response.status !== 202) return null;
      await new Promise((done) => setTimeout(done, 500));
    }
    return null;
  }

  // ------------------------------------------------------------------ the chip
  // "Pasted as a video · Keep as link": takes the conversion back while it is the last step; goes by itself.
  function chip(host, kind, text, made) {
    document.querySelectorAll(".smartpaste-chip").forEach((old) => old.remove());
    const back = kind === "reference" || kind === "slide" ? "Keep as text" : "Keep as link";
    const keep = h("button", { type: "button", textContent: back, title: "Undo this: the address stays as it was pasted (Ctrl+Z does the same)" });
    // A slide shown small can be shown live instead: always as it is now (theme/embed.js).
    made = made && host.inner(made); // (what the new thing's wrapper holds: the link's <figure>)
    const linked = made && made.matches && made.matches("figure.slide-link") && window.SlideLive;
    const live = linked ? h("button", { type: "button", textContent: "Make it live", title: "Show the slide as it is now, and as it changes, instead of a picture of it" }) : null;
    const note = h("div", { className: "edit-ui smartpaste-chip", role: "status" }, h("span", { textContent: `Pasted as ${WORDS[kind]}.` }), live, keep);
    keep.addEventListener("click", () => {
      note.remove();
      if (window.SlideEditor.internal.text() === text) host.travel(-1);
    });
    if (live) live.addEventListener("click", () => { note.remove(); window.SlideLive.setLive(host, made, true); });
    document.body.append(note);
    const watch = setInterval(() => {
      if (!note.isConnected) { clearInterval(watch); return; }
      if (window.SlideEditor.internal.text() !== text) { note.remove(); clearInterval(watch); }
    }, 400);
    setTimeout(() => note.remove(), 10000);
  }

  // For editor/live.js: a slide's or a presentation's id ("quiet-otter") as a slide link to insert.
  const linkTo = (host, id) => build(host, "slide", "#" + id, false);
  // plain(): whether the paste now is a plain one (Ctrl+Shift+V or Edit → Paste as plain text); read before paste(), which clears it.
  return { paste, pastePlain, kindOf, linkOf, putLink, linkTo, shaped, shapedSaid, plain: () => Date.now() - plainAt < 1500 };
})();
