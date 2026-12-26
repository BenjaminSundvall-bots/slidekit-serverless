(() => {
  // borrowed.js: a slide that was copied from another library, beside its original as it is now (Shared Libraries,
  // ROADMAP; Benjamin, 2026-12-26). The library page's Slides tab and the editor open the same comparison: the two
  // slides as they are shown (mine, the original now), whether mine was changed since it was copied, and what to do:
  // Update to the original (the slide keeps its id and its place in every presentation), Keep mine (not offered
  // again until the original changes again), Stop following (the note of where it came from goes). No text is
  // merged: it is one or the other. The server's part is app/server/borrow.js, in the browser version only.
  //   SlideBorrowed.compare(slide, { toast(text, bad), done() })   the comparison of one slide (its path or id)
  //   SlideBorrowed.notice(slide, { toast(parts), done() })        in the editor: says once that its original changed
  const core = window.SlideCore, { get, post, h, button } = core;
  core.load("/core/borrowed.css");
  const q = encodeURIComponent;
  const day = (text) => { const d = new Date(text || ""); return isNaN(d) ? "" : d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }); };

  // One side: its heading, a line under it, the slide as it is shown (the viewer's own page, small).
  function side(title, line, address, missing) {
    const shown = address ? h("iframe", { className: "borrowed-frame", src: address, title, tabIndex: -1, loading: "eager" }) : h("div", { className: "borrowed-frame borrowed-none" }, missing);
    return h("figure", { className: "borrowed-side" }, h("figcaption", {}, h("b", {}, title), h("span", {}, line)), shown);
  }

  async function compare(slide, { toast = () => {}, done = () => {} } = {}) {
    let found;
    try { found = await get("/api/borrowed/compare?slide=" + q(slide)); } catch (error) { return toast(error.message, true); }
    const from = found.origin.library, theme = found.theme ? "&theme=" + q(found.theme) : "";
    const preview = (name) => `/presentations/_slide/?thumb=1&slide=${q(name)}${theme}`;
    const dialog = h("dialog", { className: "core-ask other-ask library-ask borrowed-ask" });
    const close = () => { if (dialog.open) dialog.close(); dialog.remove(); };
    const act = async (name, body, said) => {
      for (const b of dialog.querySelectorAll("button")) b.disabled = true;
      try { await post("/api/borrowed/" + name, { slide: found.slide, ...body }); close(); toast(said); done(name); }
      catch (error) { for (const b of dialog.querySelectorAll("button")) b.disabled = false; toast(error.message, true); }
    };
    const state = found.state === "update" ? `The original has changed in ${from} since you copied it` + (found.changed ? ", and you have changed your copy too." : ". Your copy is as you copied it.")
      : found.state === "gone" ? `The original was deleted in ${from}. Your copy stays as it is.`
      : found.state === "away" ? `It was copied from ${from}` + (day(found.origin.at) ? ` on ${day(found.origin.at)}` : "") + ". That library is not on this device, so there is nothing to compare it with: add it from the library's name to follow the original again."
      : `It is the same as the original in ${from}` + (found.changed ? ", apart from what you changed here." : ".");
    const mine = side("Mine", found.changed ? "changed here since it was copied" : `as copied` + (day(found.origin.updated || found.origin.at) ? ` on ${day(found.origin.updated || found.origin.at)}` : ""), preview(found.slide));
    const theirs = side("The original now", found.theirs ? `in ${from}` + (found.theirs.code && !found.theirs.trusted ? " · shown without its code" : "") : "", found.theirs ? preview("original:" + found.slide) : "",
      found.state === "gone" ? "Deleted there" : "Not on this device");
    const update = found.state === "update" ? button("Update to the original", "Your slide becomes the original as it is now. It keeps its place in your presentations; History can bring yours back", async () => {
      // Mine was changed too: nothing is merged, so replacing it is asked for in so many words.
      if (found.changed && !(await core.ask({ title: "Replace your changes?", danger: true, action: "Replace mine with the original",
        text: "You changed this slide after copying it. Updating puts the original in its place: your changes are not merged in. They stay in History, where the slide can be brought back." }))) return;
      act("update", { force: !!found.changed }, "The slide is now the original as it is in " + from + ".");
    }, "button primary") : null;
    const keep = found.state === "update" ? button("Keep mine", "Leave your slide as it is. Nothing is said again until the original changes once more", () => act("keep", {}, "Your slide is kept. It is offered again when the original changes again."), "button") : null;
    const stop = button("Stop following", "Forget where this slide came from: it is simply your slide from now on, and no update is offered", async () => {
      if (await core.ask({ title: "Stop following the original?", action: "Stop following", text: `The slide stays as it is and no longer says it came from ${from}. Updates to the original are not offered any more.` })) act("stop", {}, "The slide no longer follows an original.");
    }, "button");
    dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(); });
    dialog.addEventListener("keydown", (event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); } else event.stopPropagation(); });
    dialog.append(h("h2", {}, found.title || "A borrowed slide"), h("p", { className: "borrowed-state" }, state),
      h("div", { className: "borrowed-sides" }, mine, theirs),
      found.state === "update" ? h("p", { className: "hint" }, "Updating takes the slide whole: its text, pictures and notes. Slides added to the original presentation later are not brought in: copy those from the library itself.") : null,
      h("div", { className: "other-ask-buttons" }, stop, button(update ? "Cancel" : "Close", "", close, "button"), keep, update));
    document.body.append(dialog);
    dialog.showModal();
    (update || dialog.querySelector(".other-ask-buttons .button:nth-child(2)")).focus();
  }

  // The editor: a slide whose original has changed says so once, with the way to the comparison.
  const said = new Set();
  async function notice(slide, { toast, done }) {
    if (said.has(slide)) return;
    said.add(slide);
    let all;
    try { all = await get("/api/borrowed"); } catch (error) { return; }
    const found = all.slides.find((s) => s.slide === slide && s.state === "update");
    if (!found) return;
    toast([`The original of this slide has changed in ${found.origin.library}. `,
      button("Compare…", "See your slide beside the original, then update it or keep yours", () => compare(slide, { toast: (text, bad) => toast([text], bad), done }), "button small")], false, 20000);
  }

  window.SlideBorrowed = { compare, notice };
})();
