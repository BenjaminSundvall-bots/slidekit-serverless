// looks-forms.js: what the library page's Layouts tab (library/looks.js), the Layout panel (editor/layout-panel.js)
// and the Layout menu share about a library's own layouts: a file name made from the name one types, what a new
// layout starts with, and the Rename… and Delete… of a layout's tile.
(() => {
  const W = 1280, H = 720;
  // A file name made from the name one types ("My dark look" → my-dark-look), free among the
  // themes and layouts there are (looks: what /api/looks says).
  const fileName = (looks, label, fallback) => window.SlideCore.freeName(window.SlideCore.slug(label, fallback), [...(looks.themes || []), ...(looks.layouts || [])].map((l) => l.name));
  // What a new layout starts with: an area for the heading and one for the rest.
  const newLayoutData = (name, label) => ({ name, label, positioned: false, header: true, footer: true, css: [], slots: [{ default: "heading", box: [0, 0, 1, 0.16] }, { box: [0, 0.16, 1, 0.84] }] });

  const core = window.SlideCore;
  // A look's name as it is shown: a built-in's label explains itself after a colon ("Plain: a heading and what
  // follows") and is shortened to what comes before it; a name someone typed is shown whole.
  const shown = (look) => { const label = String(look.label || look.name); return (look.source !== "library" ? label.split(":")[0] : label).trim() || look.name; };
  // The layout already shown by this name, if any (`but`: the one being renamed).
  const taken = (layouts, label, but) => layouts.find((l) => l.name !== but && shown(l).toLowerCase() === label.trim().toLowerCase()) || null;
  const slides = (n) => `${n} slide${n === 1 ? "" : "s"}`;

  // Rename…: the name people see, never the file's (the slides in it hold that one). Resolves to the new name, or null.
  async function renameLayout(look, layouts, toast) {
    const was = shown(look), n = (look.used || []).length;
    const answer = await core.ask({ title: `Rename the layout ${was}`,
      text: `This is the name the Layout menu and the library page show. Its file keeps its name, layouts/${look.name}.json, because ${n ? `the ${slides(n)} in it ${n === 1 ? "names" : "name"}` : "slides name"} the layout by that; no slide changes.`,
      fields: [{ name: "label", label: "Name", value: was }], action: "Rename",
      check: (v) => (!v.label ? "Give it a name." : v.label.length > 60 ? "At most 60 letters." : taken(layouts, v.label, look.name) ? `There is a layout called ${v.label} already. Choose another name.` : "") });
    if (!answer || answer.label === was) return null;
    try { await core.post("/api/look/rename", { kind: "layout", name: look.name, label: answer.label }); } catch (error) { toast("Not renamed: " + error.message, true); return null; }
    toast(`${was} is called ${answer.label} now.`);
    return answer.label;
  }
  // Delete…: the one delete warning (core/delete.js), with every slide laid out in it (the server's list, asked
  // afresh). Resolves to how many slides used it, or null when it was not deleted.
  async function deleteLayout(look, toast) {
    const name = look.name, label = shown(look);
    let using = (look.used || []).map((key) => ({ key, title: key, id: "" }));
    try { using = (await core.get(`/api/look?kind=layout&name=${encodeURIComponent(name)}`)).users || using; } catch (error) { /* the list it had */ }
    const users = using.length;
    if (!(await core.deleteWarning({ title: `Delete the layout ${label}?`,
      things: [{ name: label, id: name, swatch: window.SlidePicker.layoutPicture(look) }],
      goes: "The layout goes from your library: its areas and their places.",
      users: using.map((u) => ({ name: u.title, id: u.id, href: core.urls.editor("", u.key), picture: core.urls.slideThumb(u.key) })), noun: "slide", other: false,
      // (a slide has its own copy of the areas; the header and footer are the layout's to show)
      then: users === 1 ? "It keeps everything on it where it is, in its own copy of the areas. Its layout is Plain from then on, with the header and footer as Plain shows them."
        : "They keep everything on them where it is, in their own copies of the areas. Their layout is Plain from then on, with the header and footer as Plain shows them.",
      none: "No slide is laid out in it.", keeps: "The library's history keeps a copy." }))) return null;
    try { await core.post("/api/look/delete", { kind: "layout", name, force: users > 0 }); } catch (error) { toast("Not deleted: " + error.message, true); return null; }
    toast(`Deleted ${label}. The library's history keeps it.`);
    return users;
  }

  window.SlideLookForms = { fileName, newLayoutData, shown, taken, renameLayout, deleteLayout, W, H };
})();
