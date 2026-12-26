// tools/group.js: a group's tools (editor.js, groups: it moves and resizes as one; a second click selects one of its
// things): Ungroup, Fit text (editor/fittext.js), and Group for several things selected.
(() => {
  const host = window.SlideEditor.host;
  // (A member selected, the group entered: the group's tools act on the group it sits in, the nearest: tools.js, the one rule.)
  const toGroup = (c) => { const g = c.of("group"); if (g && g !== c.thing && !c.host.also.length) c.host.select(g); };
  window.SlideTools.register([
    { id: "ungroup", name: "Ungroup", key: "editor.ungroup", tip: "Ungroup: its things on their own again", icon: "box", text: "Ungroup", ppt: "Ungroup", gs: "Ungroup",
      state: (c) => ({ enabled: !!c.of("group") || (!!c.thing && [c.thing, ...c.host.also].some((one) => c.host.isGroup(one))) }), run: (c) => { toGroup(c); c.host.ungroup(); } },
    { id: "fit-text", name: "Fit text", tip: "Fit text: make the group's text as large as fits its size (resizing a group keeps the type size)", icon: "fit", text: "Fit text", run: (c) => { toGroup(c); if (window.SlideFitText) window.SlideFitText.fit(host); } },
    { id: "group", name: "Group", key: "editor.group", tip: "Group: one thing that moves, resizes and copies as one", icon: "box", text: "Group", ppt: "Group", gs: "Group",
      state: (c) => ({ enabled: c.host.also.length > 0 && [c.thing, ...c.host.also].every((one) => one && one.parentElement === c.thing.parentElement) }), run: (c) => c.host.group() },
  ]);
})();
