// embed.js: another slide or a whole presentation shown live inside a slide (format/SPEC.md,
// "A link to another slide").
//
// In the file it is the slide link smart paste makes, `<figure class="slide-link">` with a link to the
// slide's id round a picture of it, marked `data-embed="live"`; `data-presentation="<id>"` names a
// presentation instead (the link and the picture are of its first slide). A reader without this tool
// shows the picture and follows the link, so the file reads anywhere. Here, in a page the tool serves,
// the picture gives way to a window onto the slide as it is now: the viewer's own picture mode
// (`?thumb=N`) in a frame, so it is drawn exactly as a slide is drawn everywhere else, a slide in this
// presentation's look and a presentation in its own. A presentation steps through its slides with
// ‹ › under the window (or ← → while the window has the focus).
//
// Where it stays a picture: in an exported file (nothing to ask; the picture is what it carries), in
// pictures of slides (?thumb, which is also what the window shows, so a window never holds a window),
// the Presenter view's previews and a page being printed. The frame is loaded only while its slide is
// on screen (deck.js's iframe[data-deck-src], as a player), and again when the page gets the focus
// back, so a slide changed in another tab shows its change. It lies over the picture, which shows
// until the frame has drawn. In the editor the window takes no clicks: the first click selects the
// figure, as any element.
window.SlideEmbed = (() => {
  const q = encodeURIComponent;
  const SLIDE_ID = /^#([a-z][a-z0-9]*(?:-[a-z0-9]+)+)$/;
  const counts = {}; // presentation id → its number of slides, asked once

  // The frame's address for slide `n` (1 = first) of what the figure shows.
  function address(figure, talk, n) {
    const pres = figure.getAttribute("data-presentation");
    if (pres) return `/presentations/${q(pres)}/?thumb=${n}`;
    const link = figure.querySelector("a[href]");
    const id = link && SLIDE_ID.exec(link.getAttribute("href") || "");
    if (!id) return "";
    // A slide in this presentation's look; a lone slide (the editor on no presentation) in its own.
    return `/presentations/${q(talk || "_slide")}/?thumb=1&slide=${q(id[1])}`;
  }

  async function countOf(pres) {
    if (!counts[pres]) {
      counts[pres] = fetch(`/api/deck/${q(pres)}?thumb=1`, { cache: "no-store" }).then((r) => r.json())
        .then((d) => (Array.isArray(d.order) ? d.order.length : 1)).catch(() => 1);
    }
    return counts[pres];
  }

  function button(label, title) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "deck-live-step";
    b.textContent = label;
    b.title = title;
    b.setAttribute("aria-label", title);
    return b;
  }

  // Every live figure of a freshly drawn slide gets its window. `talk` is the presentation's name.
  function draw(section, talk) {
    section.querySelectorAll('figure.slide-link[data-embed="live"]').forEach((figure) => {
      if (figure.querySelector(":scope > .deck-live")) return;
      const first = address(figure, talk, 1);
      if (!first) return;
      const pres = figure.getAttribute("data-presentation");
      const box = document.createElement("div");
      box.className = "deck-live";
      const frame = document.createElement("iframe");
      frame.title = pres ? "The presentation, live" : "The slide, live";
      frame.setAttribute("loading", "lazy");
      frame.dataset.deckSrc = first; // loaded while the slide is on screen (deck.js)
      box.append(frame);
      figure.classList.add("is-live");
      figure.prepend(box);
      // The editor draws its slide anew after each change, past deck.js's settling: the window on the
      // slide being edited loads at once (the picture under it shows meanwhile, so nothing flashes).
      if (window.SLIDE_HOST && window.SLIDE_HOST.app === "editor") {
        setTimeout(() => { if (frame.isConnected && frame.closest("section.present") && !frame.hasAttribute("src")) frame.src = frame.dataset.deckSrc; }, 0);
      }
      if (!pres) return;
      // A presentation: ‹ 1 / N › under the window.
      let n = 1;
      const back = button("‹", "Previous slide of this presentation");
      const next = button("›", "Next slide of this presentation");
      const where = document.createElement("span");
      where.className = "deck-live-where";
      const steps = document.createElement("div");
      steps.className = "deck-live-steps";
      steps.append(back, where, next);
      box.append(steps);
      const go = async (to) => {
        const total = await countOf(pres);
        n = Math.max(1, Math.min(total, to));
        where.textContent = `${n} / ${total}`;
        back.disabled = n <= 1;
        next.disabled = n >= total;
        frame.dataset.deckSrc = address(figure, talk, n);
        if (frame.hasAttribute("src")) frame.src = frame.dataset.deckSrc;
      };
      // A click here is the window's own: it does not move the presentation it sits in.
      for (const [b, by] of [[back, -1], [next, 1]]) {
        b.addEventListener("click", (event) => { event.stopPropagation(); go(n + by); });
        b.addEventListener("pointerdown", (event) => event.stopPropagation());
      }
      box.tabIndex = 0;
      box.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        event.stopPropagation();
        go(n + (event.key === "ArrowRight" ? 1 : -1));
      });
      go(1);
    });
  }

  // Back to the page: what is on screen is drawn again, as the slides are now.
  window.addEventListener("focus", () => {
    document.querySelectorAll(".deck-live iframe[src]").forEach((frame) => { if (frame.dataset.deckSrc) frame.src = frame.dataset.deckSrc; });
  });

  return { draw, address };
})();
