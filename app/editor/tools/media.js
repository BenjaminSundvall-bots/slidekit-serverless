// tools/media.js: a video's tools (a YouTube one or a file: start, end, another video, poster frame, playing by itself,
// without sound, again and again) and a sound's (its start and its loop), the row's Playback and Source groups.
(() => {
  const host = window.SlideEditor.host;
  const { openMenu, ask, attribute, tagOf } = window.SlideToolbar;
  const hasAttr = (c, name) => !!c.el && c.el.hasAttribute(name);
  const youtube = (c) => tagOf(c) === "youtube-video";
  // A file's player, its file read only when it is needed (data-src); a YouTube video by its address, from `start` on.
  const player = (tag) => (path) => { const el = document.createElement(tag); el.setAttribute("data-src", path); el.setAttribute("controls", ""); return el; };
  // (its second click, or Enter, plays it in place: for a player, using it is the edit; Esc gives it back. A video file
  // as a sound; a YouTube video is not played in the editor, which never loads YouTube's page: editor.js playInPlace.)
  window.SlideTools.type("video", { size: { w: 640, h: 360 }, make: player("video"), open: () => host.playInPlace() });
  window.SlideTools.type("audio", { size: { w: 300, h: 54 }, make: player("audio"), open: () => host.playInPlace() });
  window.SlideTools.type("youtube", { make: (address, start) => { const el = document.createElement("youtube-video"); el.setAttribute("src", address); if (start) el.setAttribute("start", start); return el; } });
  window.SlideTools.register([
    // A video: a YouTube one or a file.
    { id: "start", name: "Start at", icon: "start", state: (c) => (youtube(c) ? { value: c.el.getAttribute("start") || "the beginning", tip: `Start at ${c.el.getAttribute("start") || "the beginning"}` } : null),
      run: (c) => ask("Start at (1:15:26, or seconds; empty for the beginning):", c.el.getAttribute("start")).then((said) => { if (said !== null) attribute("start", said || null); }) },
    { id: "end", name: "End at", icon: "end", state: (c) => (youtube(c) ? { value: c.el.getAttribute("end") || "the end", tip: `End at ${c.el.getAttribute("end") || "the end"}` } : null),
      run: (c) => ask("Stop at (1:16:40, or seconds; empty for the end):", c.el.getAttribute("end")).then((said) => { if (said !== null) attribute("end", said || null); }) },
    { id: "replace-video", name: "Replace video", icon: "replace", gs: "Replace video",
      state: (c) => (youtube(c) ? { tip: "Another video (its YouTube address)" } : { enabled: tagOf(c) === "video", tip: "Another video file" }),
      run: (c) => (youtube(c) ? ask("YouTube address:", c.el.getAttribute("src")).then((said) => { if (said) attribute("src", said); })
        : host.pickFile("video/mp4,video/webm", async (blob) => { const path = await host.uploadAs(blob); if (path) attribute("data-src", path); })) },
    { id: "poster", name: "Poster frame", tip: "The picture shown before it plays (a picture of your own: nothing is fetched)", icon: "poster", ppt: "Poster Frame",
      state: (c) => ({ enabled: youtube(c) || tagOf(c) === "video" }),
      run: () => host.pickFile("image/*", async (blob) => { const path = await host.uploadAs(blob); if (path) attribute("poster", path); }) },
    { id: "autoplay", name: "Play by itself", tip: "Play by itself when the slide is shown", icon: "play", type: "toggle", ppt: "Start Automatically", gs: "Autoplay when presenting",
      state: (c) => (youtube(c) ? { on: hasAttr(c, "autoplay") } : { on: hasAttr(c, "data-autoplay"), enabled: tagOf(c) === "video" }),
      run: (c) => (youtube(c) ? attribute("autoplay", !hasAttr(c, "autoplay")) : attribute("data-autoplay", !hasAttr(c, "data-autoplay"))) },
    { id: "muted", name: "Without sound", icon: "mute", type: "toggle", ppt: "Volume: Mute", gs: "Mute audio", state: (c) => (youtube(c) ? null : { on: hasAttr(c, "muted"), enabled: tagOf(c) === "video" }), run: (c) => attribute("muted", !hasAttr(c, "muted")) },
    { id: "loop", name: "Play again and again", icon: "loop", type: "toggle", ppt: "Loop until Stopped", gs: "Loop", state: (c) => (youtube(c) ? null : { on: hasAttr(c, "loop"), enabled: tagOf(c) === "video" }), run: (c) => attribute("loop", !hasAttr(c, "loop")) },

    // A sound (<audio>): two settings and no more, each lit when set by hand, its default the way back.
    { id: "audio-start", name: "Start", icon: "play", type: "choice", text: (s) => s.value, ppt: ["Start: Automatically", "Start: On Click"], gs: "Autoplay when presenting",
      state: (c) => { const auto = hasAttr(c, "data-autoplay"); return { on: auto, value: auto ? "with the slide" : "on a click",
        tip: auto ? "Start: with the slide, stopping when the slide is left (set by hand; On a click is the default)" : "Start: on a click on its player (the default)" }; },
      options: (c) => { const auto = hasAttr(c, "data-autoplay"); return [
        { id: "on-click", label: "On a click (the default)", on: !auto, run: () => attribute("data-autoplay", null) },
        { id: "with-slide", label: "With the slide", on: auto, run: () => attribute("data-autoplay", true) }]; },
      run: (c, b) => openMenu(b, window.SlideTools.get("audio-start").options(c)) },
    { id: "audio-loop", name: "Loop", icon: "loop", type: "toggle", ppt: "Loop until Stopped", gs: "Loop",
      state: (c) => ({ on: hasAttr(c, "loop"), tip: hasAttr(c, "loop") ? "Loop: played again and again (set by hand; click to play it once, the default)" : "Loop: play it again and again (now once, the default)" }),
      run: (c) => attribute("loop", !hasAttr(c, "loop")) },
  ]);
})();
