// outline.js: the left bar of the editor page: the presentation's outline, as its file has it.
//
// A presentation file (presentations/<name>/presentation.json) names its slides in an outline: slide
// references and chapters, which hold items of their own, to any depth. This bar shows that
// outline and is where it is changed: the order of the slides, the chapters and their titles,
// which slides are hidden in this talk, which slides the talk shows at all. Slides are files
// of the library (slides/<topic>/<name>.html); nothing here moves or renames a slide file.
// Every change writes the presentation file through POST /api/outline and is one commit that
// says what it was. Unsaved changes to the slide in the editor are asked about first.
//
// Several slides can be chosen at once: Ctrl+click adds or takes away one, Shift+click chooses
// a range, Ctrl+A all, Shift+arrows extend. Dragging, Alt+arrows, hiding, removing, "Move to
// chapter", "Show in another presentation" and "Duplicate" then apply to all of them, as one
// change. Ctrl+Z here takes the last change back: the outline as it was is written again.
(() => {
  let api, view, deck, el, button, stored, store, AT;
  const ui = {};
  const WIDTH = 148;
  const icon = (paths) => `<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
  const EYE = icon('<path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.8"/>');
  const EYE_OFF = icon('<path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><path d="M2.5 13.5l11-11"/>');
  // The insertion line's buttons: a new slide, slides from the library, a section.
  const GAP_NEW = icon('<rect x="2" y="3.5" width="12" height="9" rx="1.2"/><path d="M8 6v4M6 8h4"/>');
  const GAP_LIBRARY = icon('<rect x="4.5" y="2.5" width="9" height="7" rx="1"/><path d="M2.5 5.5v7h9"/>');
  const GAP_SECTION = icon('<path d="M2 4.5h12M2 8h8M2 11.5h8"/><path d="M4 2.5v4"/>');
  const CARET = icon('<path d="M4.5 6l3.5 3.5L11.5 6"/>'); // (pointing down when open; turned a quarter when folded, workspace.css)
  const CHAIN = icon('<path d="M6.6 9.4a2.6 2.6 0 0 0 3.7 0l2.4-2.4a2.6 2.6 0 0 0-3.7-3.7l-.9.9"/><path d="M9.4 6.6a2.6 2.6 0 0 0-3.7 0L3.3 9a2.6 2.6 0 0 0 3.7 3.7l.9-.9"/>');
  let chosen = new Set(); // the slides chosen, by their place in the talk (a talk may show one slide at several places)
  let anchor = null;      // where a Shift range starts
  let tip = null;         // where it ends
  let dragged = null;     // { slides: [places] } or { chapter: path of indexes }, while dragged

  // The outline as a tree (core.js): an item is found by its path, the places, level by level, of the lists it is in.
  const { clone, isChapter, walk, slidesOf, find, listAt, chapterAt } = window.SlideCore.outline;
  // Each reference of the outline is one occurrence of a slide. In this page every reference
  // carries `_k`, its place among the talk's slides when the talk was read (which is also its
  // place in deck.slides): that is how an occurrence is told from another of the same slide
  // while the outline is being changed. A reference made by a change has none yet. `_k` never
  // goes to the server.
  const number = (outline) => { let n = 0; for (const e of walk(outline)) if (!isChapter(e.item)) { e.item._k = n; n += 1; } };
  const bare = (outline) => outline.map((item) => { const { _k, ...rest } = item; return isChapter(item) ? { ...rest, items: bare(item.items) } : rest; });
  const refs = (outline) => [...walk(outline)].filter((e) => !isChapter(e.item));
  const keysOf = (outline) => refs(outline).map((e) => e.item._k);
  const findK = (outline, k) => refs(outline).find((e) => e.item._k === k);
  const pathOf = (k) => (deck.slides[k] || {}).file;
  const paths = (keys) => [...new Set(keys.map(pathOf))];
  const current = () => view.here();
  const undoKey = () => "slide-deck-undo:" + deck.name;
  const lone = () => !deck.name; // one slide of the library opened by itself: there is no outline to change

  // The slides an action is for: the chosen ones in the outline's order, or the one in the editor.
  const picked = () => { const set = chosen.size ? chosen : new Set([current()]); return keysOf(deck.outline).filter((k) => set.has(k)); };
  const named = (keys) => (keys.length > 1 ? keys.length + " slides" : pathOf(keys[0]));

  // Each change is made to a copy of the outline and answers with what to call it (nothing when there is nothing to do).
  const changes = {
    // The slides go, in their order, to place k of the list at `path`.
    move(outline, slides, path, k) {
      const order = keysOf(outline).filter((k) => slides.includes(k));
      const marker = { marker: true };
      listAt(outline, path).splice(k, 0, marker);
      const taken = new Map();
      const strip = (items) => { for (let i = items.length - 1; i >= 0; i -= 1) { if (isChapter(items[i])) strip(items[i].items); else if (order.includes(items[i]._k)) taken.set(items[i]._k, items.splice(i, 1)[0]); } };
      strip(outline);
      const home = [...walk(outline)].find((e) => e.item === marker);
      home.list.splice(home.k, 1, ...order.map((k) => taken.get(k)));
      return order.length > 1 ? `moved ${order.length} slides` : "moved a slide";
    },
    // One step up or down, as a walk through the tree: past a slide beside it, into a chapter beside it, or out of its own chapter.
    step(outline, slides, d) {
      const order = keysOf(outline).filter((key) => slides.includes(key));
      if (!order.length) return null;
      const { list, k, path } = findK(outline, d < 0 ? order[0] : order[order.length - 1]);
      let to;
      if (d < 0 && k > 0) to = isChapter(list[k - 1]) ? [[...path, k - 1], list[k - 1].items.length] : [path, k - 1];
      else if (d > 0 && k < list.length - 1) to = isChapter(list[k + 1]) ? [[...path, k + 1], 0] : [path, k + 2];
      else if (path.length) to = [path.slice(0, -1), path[path.length - 1] + (d > 0 ? 1 : 0)];
      else return null;
      return changes.move(outline, order, to[0], to[1]);
    },
    // A chapter starts at place k of the list at `path`: what follows there in that list becomes the new chapter.
    split(outline, path, k, title) {
      if (!title) return null;
      const list = listAt(outline, path);
      list.push({ chapter: title, items: list.splice(k) });
      return `new section "${title}"`;
    },
    // A section over the items k up to end (not included) of the list at `path`: a new one with that
    // title, or (was: its place in that list) an existing one taken apart and put round them again,
    // keeping its title and settings; what it no longer holds stays at that level, after it.
    section(outline, path, k, end, title, was) {
      const list = listAt(outline, path);
      let chapter = { chapter: title, items: [] };
      if (was !== null && was !== undefined) {
        chapter = list.splice(was, 1)[0];
        list.splice(was, 0, ...chapter.items);
      }
      if (!chapter.chapter || end <= k || end > list.length) return null;
      const before = was !== null && was !== undefined ? chapter.items.length : 0;
      chapter.items = list.splice(k, end - k);
      list.splice(k, 0, chapter);
      if (was === null || was === undefined) return `new section "${title}"`;
      if (chapter.items.length === before) return null;
      return `the section "${chapter.chapter}" ends after ${chapter.items.length} ${chapter.items.length === 1 ? "item" : "items"}`;
    },
    rename(outline, path, title) {
      const chapter = chapterAt(outline, path);
      if (!title || title === chapter.chapter) return null;
      chapter.chapter = title;
      return `section renamed to "${title}"`;
    },
    // The section goes with all it holds (its slides out of this presentation; the files stay in the library).
    drop(outline, path) {
      const list = listAt(outline, path.slice(0, -1)), k = path[path.length - 1];
      const [chapter] = list.splice(k, 1);
      const n = slidesOf(chapter.items).length;
      return `removed the section "${chapter.chapter}" and its ${n} slide${n === 1 ? "" : "s"}`;
    },
    // The chapter goes; what it holds stays where it is, one level up.
    dissolve(outline, path) {
      const list = listAt(outline, path.slice(0, -1)), k = path[path.length - 1];
      const [chapter] = list.splice(k, 1);
      list.splice(k, 0, ...chapter.items);
      return `removed the section "${chapter.chapter}", kept its slides`;
    },
    // What it holds joins the chapter above it.
    merge(outline, path) {
      const list = listAt(outline, path.slice(0, -1)), k = path[path.length - 1];
      if (k < 1 || !isChapter(list[k - 1])) return null;
      const [chapter] = list.splice(k, 1);
      list[k - 1].items.push(...chapter.items);
      return `merged "${chapter.chapter}" into "${list[k - 1].chapter}"`;
    },
    shift(outline, path, d) {
      const list = listAt(outline, path.slice(0, -1)), k = path[path.length - 1];
      if (!list[k + d]) return null;
      list.splice(k + d, 0, list.splice(k, 1)[0]);
      return `moved the section "${list[k + d].chapter}"`;
    },
    // A chapter, with all it holds, goes to place k of the list at `to` (not into itself).
    carry(outline, path, to, k) {
      if (to.length >= path.length && path.every((p, i) => to[i] === p)) return null;
      const chapter = chapterAt(outline, path), marker = { marker: true };
      listAt(outline, to).splice(k, 0, marker);
      const from = [...walk(outline)].find((e) => e.item === chapter);
      from.list.splice(from.k, 1);
      const home = [...walk(outline)].find((e) => e.item === marker);
      home.list.splice(home.k, 1, chapter);
      return `moved the section "${chapter.chapter}"`;
    },
    // The transition into the slide at this place of the talk (null: the talk's default).
    transition(outline, k, name) {
      const item = findK(outline, k).item;
      if ((item.transition || null) === (name || null)) return null;
      if (name) item.transition = name; else delete item.transition;
      return `${name ? "the transition " + name : "the default transition"} for ${pathOf(k)}`;
    },
    // How the slide at this place is drawn on a page of another shape than the one it was made for (format SPEC §3,
    // A slide's size): "adapt" lays it out at this presentation's size; whole, the default, is said by saying nothing.
    fit(outline, k, how) {
      const item = findK(outline, k).item;
      if ((item.fit === "adapt") === (how === "adapt")) return null;
      if (how === "adapt") item.fit = "adapt"; else delete item.fit;
      return `${how === "adapt" ? "adapted to this page" : "shown whole"}: ${pathOf(k)}`;
    },
    hide(outline, slides) {
      const items = slides.map((k) => findK(outline, k).item);
      const hide = !items.every((item) => item.hidden);
      for (const item of items) { if (hide) item.hidden = true; else delete item.hidden; }
      return `${hide ? "hid" : "showed"} ${named(slides)}`;
    },
    remove(outline, slides) {
      const strip = (items) => { for (let i = items.length - 1; i >= 0; i -= 1) { if (isChapter(items[i])) strip(items[i].items); else if (slides.includes(items[i]._k)) items.splice(i, 1); } };
      strip(outline);
      return `took out ${named(slides)}`;
    },
    // New items after a slide (or last in the outline when it has none).
    after(outline, slide, items, note) {
      const at = slide !== null && slide !== undefined && findK(outline, slide);
      if (at) at.list.splice(at.k + 1, 0, ...items); else outline.push(...items);
      return note;
    },
    // New items at place k of the list at `path` (the insertion line between two slides).
    at(outline, path, k, items, note) {
      listAt(outline, path).splice(k, 0, ...items);
      return note;
    },
    // A copy of each slide, as a file of its own, right after it.
    duplicate(outline, slides) {
      for (const slide of slides) changes.after(outline, slide, [{ copy: pathOf(slide) }]);
      return `duplicated ${named(slides)}`;
    },
    // Each slide once more, right after it: another reference to the same file.
    again(outline, slides) {
      for (const slide of slides) changes.after(outline, slide, [{ slide: pathOf(slide) }]);
      return `shows ${named(slides)} again`;
    },
    // The place k names another slide of the library: a missing slide linked again.
    relink(outline, k, slide) {
      const at = findK(outline, k);
      if (!at || at.item.slide === slide) return null;
      const was = at.item.slide;
      at.item.slide = slide;
      return `slide ${k + 1} linked to ${slide} (it named ${was}, which is not in the library)`;
    },
    // The slides go, in their order, to the end of the chapter at `path` ([] for outside every chapter).
    into(outline, slides, path) {
      const list = listAt(outline, path);
      return changes.move(outline, slides, path, list.length) && (path.length ? `moved ${slides.length > 1 ? slides.length + " slides" : "a slide"} to "${chapterAt(outline, path).chapter}"` : "moved out of the sections");
    },
  };

  // Writes a changed outline and shows the talk with it. `focus` says which slide is then on
  // screen: an occurrence (its place before the change), "made" for a slide the change made, or
  // a slide's path (its first place).
  async function apply(next, note, focus, extra) {
    if (!note || lone()) return false;
    if (!(await api.settle())) return false;
    const order = refs(next).map((e) => e.item);
    const wanted = typeof focus === "string" && focus !== "made" ? deck.slides.findIndex((slide) => slide.file === focus) : focus;
    const at = focus === "made" ? order.findIndex((item) => item._k === undefined) : order.findIndex((item) => item._k === wanted);
    const keep = order.map((item, i) => (chosen.has(item._k) ? i : -1)).filter((i) => i >= 0);
    let answer;
    try {
      answer = await send({ deck: deck.name, outline: bare(next), note, ...(extra || {}) });
    } catch (error) {
      api.toast("Not done: " + error.message, true);
      return false;
    }
    if (!answer) return false;
    // (Slide files deleted with it: Ctrl+Z brings them back from the commit before, then the outline.)
    const back = answer.before && (answer.paths || []).length ? { before: answer.before, paths: answer.paths } : undefined;
    store(undoKey(), [...stored(undoKey(), []), { note, outline: bare(deck.outline), back, at: Date.now() }].slice(-30));
    await refresh(at, answer.history ? `Done, but no version was recorded: ${answer.history}` : "", keep);
    return true;
  }
  // The talk is read again and drawn again in place, with the slide at place `at` on screen:
  // the page stays, and nothing flashes. Only when the new slides need something the page has
  // not loaded (the first slide with code or maths in a talk) is the page loaded again.
  // `given`: the presentation as this page has made it (quickNew); when it cannot be drawn here the answer is
  // false and nothing is loaded again (the page holds a slide the server has not written yet).
  async function refresh(at, said, keep, given) {
    ownAt = Date.now(); // (this page's own change: the poll for outside changes stands aside a moment)
    const was = view.here(), root = document.documentElement;
    const coding = root.classList.contains("coding");
    document.querySelectorAll(".ws-ui.edit-dialog").forEach((open) => open.remove()); // the dialog the change was made from
    closeMenu();
    api.pause();
    let drawn = false;
    try { drawn = await view.reload(given); } catch (error) { drawn = false; }
    const place = (count) => (Number.isInteger(at) && at >= 0 && at < count ? at : Math.min(was, Math.max(0, count - 1)));
    if (!drawn && given) return false;
    if (!drawn) {
      store(AT, { at: Number.isInteger(at) && at >= 0 ? at : was, said, chosen: keep && keep.length > 1 ? keep : [] });
      location.reload();
      return false;
    }
    number(deck.outline);
    const here = place(deck.slides.length);
    chosen = new Set(keep && keep.length > 1 ? keep.filter((k) => k < deck.slides.length) : deck.slides.length ? [here] : []);
    anchor = tip = deck.slides.length ? here : null;
    // A new slide (given): the list gets a row for it alone now, and is drawn again after the slide is on screen.
    const soon = !!given && !coding;
    if (soon) holdList(here);
    view.go(here);
    await window.SlideEditor.toggle();
    if (coding) await api.toggleCode();
    const rest = () => {
      draw();
      missing();
      if (window.SlideHandout) window.SlideHandout.refill(); // the handout document in the talk's new order
      redrawn += 1;
    };
    if (soon) afterPaint(() => { held = false; rest(); });
    else rest();
    store(AT + ":last", here);
    if (said) api.toast(said);
    ui.list.focus();
    return true;
  }
  let redrawn = 0; // how often the talk was drawn again in place (the checks wait on it)
  // The list for one frame while a new slide comes on (quickNew): its row put in among the rows there are, lit, the
  // others as they were; the whole list is drawn again right after that frame (a long list costs a tenth of a second).
  let held = false;
  function holdList(at) {
    held = true;
    const rows = [...ui.scroll.querySelectorAll(".ws-row")];
    rows.forEach((row) => row.classList.remove("current", "chosen"));
    const width = rows[0] ? Number(rows[0].dataset.width) : WIDTH;
    const row = el("div", { className: "ws-row current" }, el("div", { className: "ws-side" }, el("b", {}, String(at + 1))), picture(at, width));
    if (rows[at - 1]) rows[at - 1].after(row); else if (rows[0]) rows[0].before(row); else ui.scroll.append(row);
  }
  const afterPaint = (run) => requestAnimationFrame(() => setTimeout(run, 0));

  // The presentation as it is on disk now, shown here without loading the page again: after a
  // chat turn (Direct), an accepted suggestion, an Undo, or a change from outside (a git pull, a
  // terminal), seen by a stamp asked for every few seconds. Slides whose text changed take it; a
  // changed outline (order, sections, new or deleted slides, hidden) is drawn again in place. The
  // slide being edited with changes of one's own keeps them, and the person is told.
  let syncing = null, known = "", ownAt = 0;
  const stampNow = async () => { try { return (await window.SlideCore.get(`/api/deck-stamp?deck=${encodeURIComponent(deck.name)}`)).stamp || ""; } catch (error) { return ""; } };
  async function sync(who) {
    if (syncing) return syncing;
    syncing = (async () => {
      let fresh;
      // (each slide's text as this page has it before asking: one that this page saved while the answer was on its way
      // is not a change from outside, below)
      const had = new Map(deck.slides.map((s) => [s.file, s.text]));
      try { fresh = await window.SlideCore.get(`/api/deck/${encodeURIComponent(deck.name)}?edit=1&editor=1`); } catch (error) { return false; }
      known = await stampNow();
      const editing = window.SlideEditor.state();
      const by = who ? ` (${who})` : "";
      // A slide that moved meanwhile (named from its title as its visit closed, or moved on the library
      // page) is the same slide by its id: this page takes its new path, and nothing is drawn again for it.
      const moves = {};
      for (const s of deck.slides) {
        const there = s.id && (fresh.slides || []).find((o) => o.id === s.id);
        if (there && there.file !== s.file && !(fresh.slides || []).some((o) => o.file === s.file)) moves[s.file] = there.file;
      }
      if (Object.keys(moves).length) window.SlideEditor.internal.follow(moves);
      const theirs = (slide) => (fresh.slides || []).find((s) => s.file === slide);
      // A slide this page saved meanwhile (its own record of the text moved while the presentation was being read) is
      // left out and looked at again on the next round: the answer may hold the text from before that save, and taking
      // it for a change from outside put the older text back on the slide and made the next save ask about a conflict.
      const mineMeanwhile = deck.slides.some((s) => had.has(s.file) && had.get(s.file) !== s.text);
      if (mineMeanwhile) known = "";
      const textChanged = deck.slides.filter((s, i, all) => all.findIndex((o) => o.file === s.file) === i && theirs(s.file) && theirs(s.file).text !== s.text && !(had.has(s.file) && had.get(s.file) !== s.text));
      const mineTouched = editing.dirty && textChanged.some((s) => s.file === editing.file);
      // The same presentation when what it shows is the same: its slides in order (hidden, in which
      // section) and its settings. (Not its file's stamp: this page's own changes move that too.)
      const shape = (d) => JSON.stringify([(d.slides || []).map((s) => [s.file, !!s.hidden, s.chapter || "", (s.sub || []).join("/")]),
        d.title || "", d.theme || null, d.footer || null, d.meta || null]);
      const sameOutline = shape(fresh) === shape(deck);
      if (sameOutline && fresh.stamp) deck.stamp = fresh.stamp; // (so an outline change from here is not taken for one made outside)
      if (sameOutline) {
        // (The slide being typed in is left as it is: what is typed is saved in pauses, typing going on, and such a save
        // landing while the presentation was being read here made the file's text look changed from outside, which ended
        // the typing and showed the older text. It is looked at again on the next round; a change really made outside is
        // met when the typing ends, by the save's own question.)
        const typing = window.SlideEditor.host && window.SlideEditor.host.editing;
        for (const s of textChanged) {
          if ((editing.dirty || typing) && s.file === editing.file) { if (typing && !editing.dirty) known = ""; continue; }
          window.SlideEditor.internal.fromDisk(s.file, theirs(s.file).text);
        }
        if (mineTouched) api.toast(`${editing.file} was changed on disk${by} while you are editing it: your changes are kept here, unsaved. Save to keep yours, or undo them to see theirs.`, true);
        else if (textChanged.some((s) => !(typing && s.file === editing.file)) && who) api.toast(`${textChanged.length === 1 ? textChanged[0].file : textChanged.length + " slides"} changed${by}.`);
        return textChanged.length > 0;
      }
      // The outline changed: drawn again in place, after one's own unsaved changes are saved (or asked about).
      if (mineTouched) {
        api.toast(`The presentation changed${by}, and so did ${editing.file}, which you are editing: your changes are kept here, unsaved. Save or undo them, and the rest is shown.`, true);
        for (const s of textChanged) if (s.file !== editing.file) window.SlideEditor.internal.fromDisk(s.file, theirs(s.file).text);
        known = ""; // looked at again on the next round
        return false;
      }
      if (editing.dirty && !(await api.settle())) { known = ""; return false; }
      const now = deck.slides[current()] ? deck.slides[current()].file : null;
      const found = (fresh.slides || []).findIndex((s) => s.file === now);
      const at = found >= 0 ? found : Math.min(current(), Math.max(0, (fresh.slides || []).length - 1)); // (a slide renamed meanwhile: the same place)
      const drawn = await refresh(at, who ? `The presentation changed${by}.` : "");
      ownAt = 0; // (drawn again for a change from elsewhere, not one of this page's own)
      return drawn;
    })();
    try { return await syncing; } finally { syncing = null; }
  }
  // Every few seconds while the page is in view: has the presentation changed on disk?
  setInterval(async () => {
    if (document.hidden || syncing || !deck || !deck.name) return;
    if (Date.now() - ownAt < 4000) return; // this page is changing it itself: looked at again in a moment (the stamp kept, so nothing from outside is missed)
    const stamp = await stampNow();
    if (!stamp) return;
    if (!known) { known = stamp; return; }
    if (stamp !== known) await sync("changed on disk");
  }, 3000);
  // Sends an outline with the stamp of the presentation file it was made from. When the file was
  // changed outside the editor since (a text editor, git, another window), nothing is written
  // over unasked: load theirs (the page is read again), write this change over it, or cancel.
  // Resolves to the server's answer, or null when nothing was written.
  // The outline follows the slides' rule for the version history (saving by itself): the changes
  // made in one visit to this page are one entry, up to the idle gap and the cap (app/backend/history.py).
  // With autosave off, quick changes merge by merge_minutes as before.
  const OUTLINE_ENTRY = "outline-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  const outlineEntry = () => (window.SlideCore.pref("editor.autosave", true) !== false ? OUTLINE_ENTRY : "");
  // The outline's entry is closed when the page goes, and kept open by a heartbeat while it is here (app/backend/history.py).
  let outlineOpen = false;
  setInterval(() => { if (outlineOpen) window.SlideCore.post("/api/beat", { entry: OUTLINE_ENTRY }).catch(() => {}); }, 2000);
  window.addEventListener("pagehide", () => { if (outlineOpen && typeof window.SLIDE_BASE === "string") window.SlideCore.post("/api/close-entry", { entry: OUTLINE_ENTRY }).catch(() => {}); else if (outlineOpen && navigator.sendBeacon) navigator.sendBeacon("/api/close-entry", new Blob([JSON.stringify({ entry: OUTLINE_ENTRY })], { type: "text/plain" })); });
  async function send(body) {
    if (outlineEntry()) outlineOpen = true;
    try {
      return await api.post("/api/outline", { ...body, basis: deck.stamp || "", entry: outlineEntry() });
    } catch (error) {
      if (!error.changed) throw error;
      const choice = await api.ask("This presentation was changed outside the editor", [
        `presentations/${deck.name}.json was changed on disk after this page read it: in a text editor, by git (a pull, a checkout, a commit), or in another window.`,
        "Load theirs: the page reads the presentation again as it is now, and this change is not made. Overwrite: the outline as this page has it, with this change, replaces theirs.",
      ], [["cancel", "Cancel"], ["theirs", "Load theirs"], ["overwrite", "Overwrite with this change", "danger"]], "cancel");
      if (choice === "theirs") { await refresh(current(), "The presentation as it is on disk now."); return null; }
      if (choice === "overwrite") return api.post("/api/outline", { ...body, basis: "", entry: outlineEntry() });
      return null;
    }
  }
  // The change named, with its arguments after a fresh copy of the outline; then the page shows `focus`.
  // (After a new slide drawn before the server wrote it: its answer first, which gives the slide its real name.)
  const act = async (name, focus, ...rest) => { if (quick) await quick.catch(() => {}); const next = clone(deck.outline); return apply(next, changes[name](next, ...rest), focus); };
  // The same with more for the server ("delete": slide files deleted in the same commit).
  const actWith = async (extra, name, focus, ...rest) => { if (quick) await quick.catch(() => {}); const next = clone(deck.outline); return apply(next, changes[name](next, ...rest), focus, extra); };

  // Changes of the presentation that are more than its outline, taken back by the same one Undo
  // and in the same order (review item 4, as PowerPoint): Replace all, { kind: "files", files:
  // [{ file, before, after }] }, a change of theme, { kind: "theme", theme } (the one before; null for none),
  // and a saved change to a theme itself, { kind: "look", name, source, before } (theme-panel.js).
  function remember(entry) { store(undoKey(), [...stored(undoKey(), []), { ...entry, at: Date.now() }].slice(-30)); }
  async function undoMore(last, stack) {
    // A saved change of a theme (theme-panel.js, loaded first if this is a new visit): the theme put back as it was,
    // the page not reloaded.
    if (last.kind === "look") {
      await (await window.SlidePanel.later("theme-panel", "SlideThemePanel")).takeBack(last);
      store(undoKey(), stack.slice(0, -1));
      return;
    }
    if (last.kind === "files") {
      let back = 0;
      for (const f of last.files) {
        try {
          await api.post("/api/save-slide", { deck: deck.name, file: f.file, text: f.before, was: f.after, all: true });
          back += 1;
        } catch (error) { api.toast(`${f.file} was not taken back (${error.message}); git has every step.`, true); }
      }
      store(undoKey(), stack.slice(0, -1));
      await refresh(current(), back === last.files.length ? "Took back: " + last.note : `Took back ${back} of ${last.files.length} slides: ${last.note}`);
      return;
    }
    await api.post("/api/settings", { deck: deck.name, set: { theme: last.theme } });
    store(undoKey(), stack.slice(0, -1));
    // The theme it had drawn in place (workspace.js), as a change of theme is.
    const ws = window.SlidePanel && window.SlidePanel.ws();
    if (ws && ws.drawTheme) {
      await ws.drawTheme(last.theme || {});
      api.toast("Took back: " + last.note);
      return;
    }
    store(AT, { at: current(), slide: pathOf(current()), said: "Took back: " + last.note });
    location.reload();
  }

  async function undo() {
    if (quick) await quick.catch(() => {});
    const stack = stored(undoKey(), []);
    const last = stack[stack.length - 1];
    if (!last) { api.toast("There is no change of the outline to take back."); return; }
    if (!(await api.settle())) return;
    if (last.kind) {
      try { await undoMore(last, stack); } catch (error) { store(undoKey(), []); api.toast("That change can no longer be taken back here (" + error.message + "); git has every step.", true); }
      return;
    }
    try {
      // The slide on screen stays on screen, at the place it had before the change that is taken back.
      const want = pathOf(current()), was = refs(last.outline).map((e) => e.item.slide);
      if (last.back) await api.post("/api/bring-back", last.back);
      const near = was.reduce((best, slide, i) => (slide === want && (best < 0 || Math.abs(i - current()) < Math.abs(best - current())) ? i : best), -1);
      if (!(await send({ deck: deck.name, outline: bare(last.outline), note: "took back: " + last.note }))) return;
      store(undoKey(), stack.slice(0, -1));
      await refresh(near >= 0 ? near : current(), "Took back: " + last.note);
    } catch (error) {
      store(undoKey(), []);
      api.toast("That change can no longer be taken back here (" + error.message + "); git has every step.", true);
    }
  }

  // ---------------------------------------------------------------- actions that are more than a new outline
  const count = (slides) => (slides.length > 1 ? `${slides.length} slides` : slides[0]);
  // Where else a slide file is used, said per file in the remove questions below.
  const usesOf = (file) => {
    const users = ((deck.slides.find((slide) => slide.file === file) || {}).shared || {}).users || [];
    const talks = new Map();
    for (const user of users) { if (!talks.has(user.talk)) talks.set(user.talk, { title: user.title, ns: [] }); talks.get(user.talk).ns.push(user.n); }
    return [...talks.entries()].map(([talk, { title: name, ns }]) => ({ talk, title: name, ns: ns.sort((a, b) => a - b) }));
  };
  // A slide said by its name (SlideCore.slideTitle); its file only on hover (cohesion audit 8).
  const titleOf = (file) => { const slide = deck.slides.find((one) => one.file === file); return slide ? window.SlideCore.slideTitle(slide.text) :file.split("/").slice(-2)[0]; };
  // A slide that stands at more places of this presentation than those chosen: said, since Remove takes only those.
  // (Where else it is used is the delete warning's, core/delete.js.) Null when it is not.
  function usesLine(file, keys) {
    const here = deck.slides.filter((slide) => slide.file === file).length, chosenHere = keys.filter((k) => pathOf(k) === file).length;
    if (here <= chosenHere) return null;
    return el("li", {}, el("b", { title: file }, titleOf(file)), ` — also appears ${here - chosenHere} more time${here - chosenHere > 1 ? "s" : ""} in this presentation`);
  }
  // The slides a question is about, as small pictures (copies of the slides as they stand), each with
  // its file, marked when other presentations use it too.
  function pictures(keys) {
    const seen = new Set();
    return el("div", { className: "ask-pictures" }, ...keys.filter((k) => { const f = pathOf(k); if (seen.has(f)) return false; seen.add(f); return true; }).map((k) => {
      const file = pathOf(k), used = usesOf(file).length > 0;
      return el("div", { className: "ask-picture" + (used ? " used" : ""), title: file }, picture(k, 132),
        el("span", {}, used ? `Also in ${usesOf(file).length} other presentation${usesOf(file).length > 1 ? "s" : ""}` : titleOf(file)));
    }));
  }
  // Delete (or Backspace) in the list, and the menu's Remove or delete…: one question in the page, as the
  // rest of the tool asks (SlideCore.ask): the slides as pictures, Cancel, Remove from this presentation (Enter:
  // the files stay, Ctrl+Z puts them back) and Delete slide file…, which goes on to the one delete warning
  // (core/delete.js): the files' pictures, every other presentation that loses them, "Delete everywhere" never on Enter.
  async function remove(given) {
    const keys = given || picked();
    if (!keys.length) return;
    const files = [...new Set(paths(keys))];
    const many = keys.length > 1;
    const again = files.map((file) => usesLine(file, keys)).filter(Boolean);
    const choice = await window.SlideCore.ask({
      title: many ? `Remove these ${keys.length} slides?` : "Remove this slide?",
      wide: true,
      text: [pictures(keys),
        again.length ? el("ul", { className: "ws-uses" }, ...again) : null,
        el("p", { className: "hint" }, "Remove takes them out of this presentation only: the files stay in the library, and Ctrl+Z puts them back. "
          + `Delete slide file${files.length > 1 ? "s" : ""}… asks first, showing every other presentation that would lose ${files.length > 1 ? "them" : "it"}.`)].filter(Boolean),
      choices: [{ key: "remove", label: "Remove from this presentation", safe: true },
        { key: "delete", label: files.length > 1 ? `Delete ${files.length} slide files…` : "Delete slide file…" }],
    });
    if (choice === "remove") {
      const all = keysOf(deck.outline), rest = all.filter((k) => !keys.includes(k));
      const next = rest[Math.min(all.indexOf(keys[0]), rest.length - 1)];
      act("remove", next === undefined ? null : next, keys);
      return;
    }
    if (choice !== "delete") return;
    const one = files.length === 1;
    const sure = await window.SlideCore.deleteWarning({
      title: one ? `Delete the slide “${titleOf(files[0])}”?` : `Delete ${files.length} slide files?`,
      things: files.map((file) => { const s = deck.slides.find((slide) => slide.file === file) || {};
        return { name: titleOf(file), id: s.id || file.split("/").slice(-2)[0], picture: window.SlideCore.urls.slideThumb(file, s.pic), uses: usesOf(file).flatMap((u) => u.ns.map((n) => ({ talk: u.talk, title: u.title, n }))) }; }),
      goes: `${one ? "Its file goes" : "Their files go"} from the library, and ${one ? "the slide goes" : "the slides go"} from this presentation.`,
      then: `Each of them loses ${one ? "the slide" : "those slides"} too: ${one ? "it is" : "they are"} taken out of them.`,
      none: `No other presentation shows ${one ? "it" : "them"}.`,
      keeps: "The library's history keeps a copy; Ctrl+Z here does not bring it back." });
    if (!sure) return;
    if (!(await api.settle())) return;
    try {
      await api.post("/api/delete-slides", { slides: files, force: true });
      store(undoKey(), []);
      await refresh(-1, `Deleted ${count(files)}.`);
    } catch (error) { api.toast("Not done: " + error.message, true); }
  }
  // Delete on a selected section (as PowerPoint): keep its slides (one level up), or take the section and its
  // slides out of this presentation (the files stay in the library; Ctrl+Z puts it all back). The same question.
  async function removeSection(path) {
    const chapter = chapterAt(deck.outline, path);
    if (!chapter) return;
    const keys = keysOf(chapter.items), n = keys.length;
    const inside = keys.concat(current())[0];
    // The section's slide files no other presentation uses (nor this one outside the section): the tickbox may delete
    // them with it (Benjamin, 2026-12-03), unticked by itself and hidden when there are none.
    const outside = new Set(keysOf(deck.outline).filter((k) => !keys.includes(k)).map(pathOf));
    const alone = paths(keys).filter((file) => file && !outside.has(file) && !usesOf(file).length
      && !(deck.slides.find((slide) => slide.file === file) || {}).missing && !(deck.slides.find((slide) => slide.file === file) || {}).generated);
    const tick = el("input", { type: "checkbox", className: "ws-delete-lone" });
    const k = alone.length;
    const choice = await window.SlideCore.ask({
      title: `Remove the section "${chapter.chapter}"?`,
      wide: true,
      text: [n ? pictures(keys) : "It holds no slides.",
        el("p", { className: "hint" }, n ? `Keep its slides: they stay where they are, one level up. Remove it and its ${n} slide${n === 1 ? "" : "s"}: `
          + "they leave this presentation; their files stay in the library and in the other presentations that use them, and Ctrl+Z puts them back." : ""),
        k ? el("label", { className: "ws-delete-lone-line", title: "Their files are deleted from the library with the section, in the same step; Ctrl+Z or the History brings them back. Slides other presentations use are never touched." },
          tick, ` Also delete the ${k === 1 ? "slide" : k + " slides"} no other presentation uses`) : null].filter(Boolean),
      choices: [{ key: "keep", label: "Remove section, keep slides", safe: true },
        ...(n ? [{ key: "drop", label: `Remove section and its ${n} slide${n === 1 ? "" : "s"}`, danger: true }] : [])],
    });
    selectedSection = null;
    if (choice === "keep") act("dissolve", inside, path);
    else if (choice === "drop") {
      const all = keysOf(deck.outline), rest = all.filter((k) => !keys.includes(k));
      const next = rest[Math.min(all.indexOf(keys[0]), rest.length - 1)];
      if (tick.checked && k) actWith({ delete: alone }, "drop", next === undefined ? null : next, path);
      else act("drop", next === undefined ? null : next, path);
    } else mark();
    ui.list.focus();
  }
  async function ownCopy(slide) {
    if (!(await api.settle())) return;
    try {
      const answer = await api.post("/api/detach-slide", { deck: deck.name, file: slide });
      store(undoKey(), []);
      await refresh(current(), `This presentation now shows its own copy, ${answer.file}.`);
    } catch (error) { api.toast("Not done: " + error.message, true); }
  }
  // A new slide after this one, in the layout given (the ▾ beside "+ Slide" lists them), else plain.
  // A link to one slide, by its id: in Read, here (this server), and where the presentation is published
  // when its file says so ("meta": {"public_url": "https://…/"}): the exported file opens in Read there too.
  async function copyLink(id) {
    const here = `${location.origin}/presentations/${encodeURIComponent(deck.name)}/?read#${id}`;
    const published = (deck.meta || {}).public_url ? String(deck.meta.public_url).replace(/#.*$/, "") + "#" + id : "";
    try { await navigator.clipboard.writeText(here); } catch (error) { window.SlideCore.copyByHand("The link to this slide", here); return; }
    api.toast(published ? `Copied the link to this slide. Published: ${published}` : `Copied the link to this slide: ${here}`);
    if (published) {
      const also = el("button", { type: "button", className: "ws-toast-act" }, "Copy the published link");
      also.addEventListener("click", async () => { try { await navigator.clipboard.writeText(published); api.toast("Copied: " + published); } catch (error) { window.SlideCore.copyByHand("The published link", published); } });
      const shown = document.querySelector(".edit-toast");
      if (shown) shown.append(" ", also);
    }
  }
  // A new slide after this one; the cursor then waits in its title placeholder, so what is typed next is the
  // title (as PowerPoint after Ctrl+M; review item 3). From the slide list's own keys and menu (`stay`) the
  // keyboard stays in the list, as in PowerPoint's thumbnails.
  async function newSlide(layout, stay) {
    const early = stay ? null : typedAhead();
    try {
      const made = await makeNew(layout);
      if (made && early && window.SlideEditor && window.SlideEditor.typeTitle) window.SlideEditor.typeTitle(early.words());
      return made;
    } finally { if (early) early.done(); }
  }
  // What is typed before the new slide is there (the slide left is saved first, which can take a moment): a field out of
  // sight has the keyboard meanwhile, so the letters, an accent or a Backspace work as anywhere, and its words are the title's.
  function typedAhead() {
    const field = el("input", { type: "text", className: "ws-ui ws-ahead", tabIndex: -1 });
    field.setAttribute("aria-label", "The new slide's title");
    document.body.append(field);
    field.focus({ preventScroll: true });
    return { words: () => field.value, done: () => field.remove() };
  }
  async function makeNew(layout) {
    if (quick) await quick.catch(() => {}); // (one new slide at a time: the next is placed after it, by its real name)
    const here = pathOf(current());
    // A new slide stands directly in the library's slides folder, in no folder (Benjamin, 2026-12-28): a folder is
    // the person's own to make; the place line under the slide moves it.
    const topic = "";
    const note = layout ? `added a slide (${layout})` : "added a slide";
    const fast = await quickNew(layout, topic, here ? current() : null, note);
    return fast !== null ? fast : placeAt([{ new: topic, ...(layout ? { layout } : {}) }], note, here ? current() : null);
  }

  // New slide at once (Benjamin, 2026-12-04: it took half a second, most of it waiting for the server): the
  // layout's starting text with a fresh id is asked for ahead (/api/starter), so the slide is put into the
  // presentation in this page, shown and selected before anything is written; the outline goes to the server
  // at the same moment, with the id, and its answer only gives the slide its folder's name (follow). Anything
  // unusual takes the usual way (null): no starting text yet, citations (their numbers follow the order), a
  // section with no slide to take its place from, a page that must load more. If the server refuses, the
  // presentation is read again as it is on disk, and the slide drawn here goes.
  const starters = new Map(); // layout -> its starting text, ready; asked for again once used
  const asking = new Set();
  function starter(layout) {
    const key = layout || "plain";
    if (starters.has(key) || asking.has(key) || lone()) return;
    asking.add(key);
    window.SlideCore.get(`/api/starter?layout=${encodeURIComponent(key)}&talk=${encodeURIComponent(deck.name || "")}`) // (talk: a new slide is made for this presentation's page)
      .then((got) => { if (got && typeof got.text === "string" && got.id) starters.set(key, got); }, () => {})
      .finally(() => asking.delete(key));
  }
  let quick = null; // the new slide's outline on its way to the server
  const QUICK = "new-"; // a new slide's folder while the server makes it: new-<id>/slide.html
  async function quickNew(layout, topic, after, note) {
    const key = layout || "plain", got = starters.get(key);
    starter(key);
    if (!got || lone() || deck.references || !Array.isArray(deck.order) || !Array.isArray(deck.subs)) return null;
    const editing = window.SlideEditor && window.SlideEditor.state ? window.SlideEditor.state() : {};
    if (editing.dirty && !(await api.settle())) return false;
    const temp = `${QUICK}${got.id}/slide.html`, item = { slide: temp };
    const next = clone(deck.outline);
    const where = line;
    if (where) changes.at(next, where.path, where.k, [item], note); else changes.after(next, after, [item], note);
    const entry = [...walk(next)].find((e) => e.item === item);
    // Its section and the sections above it come from a slide beside it in the same list (none in an empty section).
    const sibling = entry.path.length ? entry.list.find((x) => x !== item && !isChapter(x) && x._k !== undefined) : null;
    if (entry.path.length && !sibling) return null;
    const order = refs(next).map((e) => e.item), at = order.indexOf(item);
    const made = { file: temp, id: got.id, chapter: sibling ? deck.order[sibling._k] : "", sub: sibling ? deck.subs[sibling._k] : [], text: got.text, assets: temp.replace(/\/slide\.html$/, "") };
    const given = { ...deck, outline: next, slides: order.map((x) => (x === item ? made : deck.slides[x._k])),
      order: order.map((x) => (x === item ? made.chapter : deck.order[x._k])), subs: order.map((x) => (x === item ? made.sub : deck.subs[x._k])) };
    // What the server is sent: the new slide asked for by its topic, layout and id.
    const wire = (items) => items.map((x) => (x === item ? { new: topic, ...(layout ? { layout } : {}), id: got.id }
      : isChapter(x) ? { ...Object.fromEntries(Object.entries(x).filter(([k]) => k !== "_k" && k !== "items")), items: wire(x.items) }
        : Object.fromEntries(Object.entries(x).filter(([k]) => k !== "_k"))));
    const before = bare(deck.outline), sent = send({ deck: deck.name, outline: wire(next), note });
    starters.delete(key);
    starter(key);
    line = null;
    if (!(await refresh(at, "", undefined, given))) {
      // (the page could not draw it here: the server's answer decides, and the page is drawn from disk)
      const answer = await sent.catch((error) => { api.toast("Not done: " + error.message, true); return null; });
      if (answer) store(undoKey(), [...stored(undoKey(), []), { note, outline: before, at: Date.now() }].slice(-30));
      await refresh(answer ? at : current(), "");
      return !!answer;
    }
    quick = (async () => {
      let answer = null;
      try { answer = await sent; } catch (error) { api.toast("Not done: " + error.message, true); }
      if (!answer) { await refresh(Math.max(0, at - 1), ""); return false; } // (refused, or the file changed outside: as on disk)
      if (answer.stamp) { deck.stamp = answer.stamp; known = answer.stamp; }
      ownAt = Date.now();
      store(undoKey(), [...stored(undoKey(), []), { note, outline: before, at: Date.now() }].slice(-30));
      const real = (answer.made || [])[0];
      if (!real || !answer.texts || answer.texts[real] !== got.text) { await refresh(current(), answer.history ? `Done, but no version was recorded: ${answer.history}` : ""); return true; }
      window.SlideEditor.internal.follow({ [temp]: real });
      deck.slides.forEach((s) => { if (s.file === real) s.assets = real.replace(/\/slide\.html$/, ""); });
      ui.scroll.querySelectorAll(".ws-row").forEach((row) => { if (row.dataset.slide === temp) { row.dataset.slide = real; row.title = real; } });
      if (answer.history) api.toast(`Done, but no version was recorded: ${answer.history}`);
      return true;
    })().finally(() => { quick = null; });
    return true;
  }

  // ---------------------------------------------------------------- copy and paste of slides
  // Ctrl+C in the list copies the slides chosen (by their paths; this browser keeps them, so they
  // paste into another talk too) and Ctrl+V pastes them after this one: as independent copies, as
  // PowerPoint does; "Paste as linked slides" in the menu pastes the same files instead.
  const SLIDES_CLIP = "slide-deck-slides-clip";
  const slidesClipped = () => { const got = window.SlideCore.local.get(SLIDES_CLIP, null); return got && Array.isArray(got.slides) && got.slides.length ? got : null; };
  function copySlides(event, cut) {
    const keys = picked(), files = keys.map(pathOf).filter(Boolean);
    if (!files.length) return;
    window.SlideCore.local.set(SLIDES_CLIP, { slides: files, from: deck.name });
    if (event && event.clipboardData) { event.clipboardData.setData("text/plain", files.join("\n")); event.preventDefault(); }
    if (cut) { const all = keysOf(deck.outline), rest = all.filter((k) => !keys.includes(k)); act("remove", rest[Math.min(all.indexOf(keys[0]), rest.length - 1)] ?? null, keys); }
    else api.toast(`Copied ${count(files)}. Ctrl+V pastes a copy; the menu can paste it linked.`);
  }
  function pasteSlides(linked) {
    const clip = slidesClipped();
    if (!clip) { api.toast("No slides copied yet: Ctrl+C in the slide list copies the selected ones."); return; }
    const items = clip.slides.map((slide) => (linked ? { slide } : { copy: slide }));
    placeAt(items, `pasted ${count(clip.slides)}${linked ? " (linked)" : " (copies)"}`);
  }

  // ---------------------------------------------------------------- the insertion line
  // A click in the gap between two slides (above the first, below the last) puts an insertion line
  // there, as PowerPoint and Google Slides do (Benjamin via RELAY, 2026-12-03): nothing is selected
  // then, Ctrl+M or Enter adds a slide at the line, Ctrl+V pastes slides there, Slides from the library
  // inserts there, Delete does nothing; the arrows go to the slide above or below, Esc clears it.
  let line = null; // { path, k } of the gap
  // A section selected by a click on its heading (Benjamin via RELAY): lit as a selected slide; Delete asks,
  // F2 or Enter renames, Esc lets go. Its slides are not selected by it (the ⋯ menu's Select slides in this section).
  let selectedSection = null; // its path, as "1" or "1.0"
  // Folded sections (review item 17, PowerPoint's Collapse): only the header shows, with its number of slides; the caret,
  // ← and → on a selected section, and the section's menu (Collapse all, Expand all) fold and unfold. Kept in this
  // browser per presentation by the sections' names (never in the file); a section folds open by itself when the slide
  // on show is in it, and ↑ ↓ pass a folded one as one stop.
  const foldKey = () => "slide-deck-folded:" + (deck.name || "");
  let folded = null;
  function foldedSet() {
    if (!folded) { try { folded = new Set(window.SlideCore.local.get(foldKey(), [])); } catch { folded = new Set(); } }
    return folded;
  }
  const saveFolded = () => window.SlideCore.local.set(foldKey(), [...foldedSet()]); // (a private window: for this visit only)
  const isFolded = (path) => { const c = chapterAt(deck.outline, path); return !!c && foldedSet().has(c.chapter); };
  // Folds (or opens) a section in place, without drawing the list again; one that would hide the slide on show is selected.
  function setFold(path, on) {
    const c = chapterAt(deck.outline, path);
    if (!c) return;
    if (on) foldedSet().add(c.chapter); else foldedSet().delete(c.chapter);
    saveFolded();
    const head = ui.scroll.querySelector(`.ws-chapter[data-path="${path.join(".")}"]`);
    if (head) { head.parentElement.classList.toggle("ws-folded", on); head.querySelector(".ws-caret").setAttribute("aria-expanded", String(!on)); }
    if (on && keysOf(c.items).includes(current()) && selectedSection === null) { selectSection(path); return; }
    mark();
  }
  function foldAll(on) {
    const walk = (items, path) => items.forEach((item, k) => { if (isChapter(item)) { if (on) foldedSet().add(item.chapter); else foldedSet().delete(item.chapter); walk(item.items, [...path, k]); } });
    walk(deck.outline, []);
    saveFolded();
    ui.scroll.querySelectorAll(".ws-chapter[data-path]").forEach((head) => { head.parentElement.classList.toggle("ws-folded", on); head.querySelector(".ws-caret").setAttribute("aria-expanded", String(!on)); });
    if (on && selectedSection === null && findK(deck.outline, current()) && findK(deck.outline, current()).path.length) { selectSection([findK(deck.outline, current()).path[0]]); return; }
    mark();
  }
  // What ↑ and ↓ step through: the slides, but a folded section (the outermost) as one stop.
  function stops() {
    const out = [];
    const walk = (items, path) => items.forEach((item, k) => {
      if (!isChapter(item)) { out.push({ k: item._k }); return; }
      const here = [...path, k];
      if (foldedSet().has(item.chapter)) out.push({ path: here }); else walk(item.items, here);
    });
    walk(deck.outline, []);
    return out;
  }
  const goStop = (stop) => { if (!stop) return; if (stop.path) selectSection(stop.path); else choose(stop.k, {}); };
  // Where the slide on show or a selected section is among the stops.
  function stopOf(k, path) {
    const all = stops(), key = path ? path.join(".") : null;
    const inside = path ? new Set(keysOf(chapterAt(deck.outline, path).items)) : null;
    return { all, at: all.findIndex((s) => (path ? (s.path ? s.path.join(".") === key || s.path.join(".").startsWith(key + ".") : inside.has(s.k)) : s.k === k || (s.path && keysOf(chapterAt(deck.outline, s.path).items).includes(k)))) };
  }
  function selectSection(path) {
    selectedSection = path.join(".");
    line = null;
    chosen = new Set();
    ui.list.focus();
    mark();
  }
  // The slide just above the line is shown in the main area (the first slide's for a line above the first), as
  // PowerPoint does (Benjamin via RELAY); `show` false for the gap's own buttons, which make or bring a slide at once.
  function setLine(path, k, show = true) {
    selectedSection = null;
    line = { path, k };
    chosen = new Set();
    ui.list.focus();
    mark();
    if (!show) return;
    const above = besideLine(-1), shown = above !== null ? above : besideLine(1);
    if (shown !== null && shown !== current()) view.go(shown);
  }
  function clearLine() { if (line) { line = null; mark(); } }
  // New items at the insertion line when there is one, else after `after` (the slide on show).
  function placeAt(items, note, after = current()) {
    if (line) { const at = line; line = null; return act("at", "made", at.path, at.k, items, note); }
    return act("after", "made", after, items, note);
  }
  // The slide beside the line, above (-1) or below (1).
  function besideLine(d) {
    const all = [...ui.scroll.querySelectorAll(".ws-row, .ws-gap")], at = all.findIndex((n) => n.classList.contains("ws-insert"));
    for (let i = at + d; i >= 0 && i < all.length; i += d) if (all[i].classList.contains("ws-row")) return Number(all[i].dataset.i);
    return null;
  }
  // A section with a chosen end (Benjamin via RELAY, 2026-12-03): Add section on a gap marks where it
  // starts; then the list asks where it ends: what would be in it is lit as the pointer moves over the
  // slides and gaps after the start, a click takes that end, Enter the one lit (at first: all that
  // follows at that level), ↑ ↓ move it, Esc cancels; then its name is typed in place. A section's
  // "Set where it ends…" asks the same for it (its slides and those after it, at its level). Slides
  // after a section's end are outside it, at the level above: the format's sections are lists.
  let ending = null; // { path, k (where it starts in that list), was (the section's place there, or null), m (its items), end, hint }
  const flatLength = () => { const n = listAt(deck.outline, ending.path).length; return ending.was === null ? n : n - 1 + ending.m; };
  // Where an item of the list (its full path of places) stands in the list at `ending.path` with the
  // section being changed taken apart (its items in its place); null outside that list.
  function flatAt(full) {
    const P = ending.path;
    if (full.length <= P.length || !P.every((p, i) => full[i] === p)) return null;
    const i = full[P.length], was = ending.was;
    if (was === null) return i;
    if (i === was) return full.length > P.length + 1 ? was + full[P.length + 1] : null;
    return i < was ? i : i - 1 + ending.m;
  }
  // The end a place of the list stands for: after a slide or section heading, or at a gap of the level.
  function endAt(node) {
    if (!node || !ending) return null;
    let end = null;
    const gap = node.closest(".ws-gap"), row = node.closest(".ws-row"), head = node.closest(".ws-chapter");
    if (gap) {
      const gp = gap.dataset.path ? gap.dataset.path.split(".").map(Number) : [], own = ending.was === null ? ending.path : [...ending.path, ending.was];
      const level = gp.join(".") === ending.path.join(".") || gp.join(".") === own.join(".");
      if (level) end = flatAt([...gp, Number(gap.dataset.k)]);
    } else if (row) {
      const at = findK(deck.outline, Number(row.dataset.i));
      const f = at && flatAt([...at.path, at.k]);
      if (f !== null && f !== undefined) end = f + 1;
    } else if (head && !head.classList.contains("ws-naming")) {
      const f = flatAt(head.dataset.path.split(".").map(Number));
      if (f !== null) end = f + 1;
    }
    return end !== null && end > ending.k && end <= flatLength() ? end : null;
  }
  function markEnding() {
    ui.list.classList.toggle("ws-ending", !!ending);
    ui.scroll.querySelectorAll(".ws-in-new, .ws-end").forEach((n) => n.classList.remove("ws-in-new", "ws-end"));
    if (!ending) return;
    let ended = false;
    ui.scroll.querySelectorAll(".ws-row, .ws-chapter:not(.ws-naming), .ws-gap").forEach((node) => {
      if (node.classList.contains("ws-gap")) {
        if (!ended && endAt(node) === ending.end && Number(node.dataset.k) > 0) { node.classList.add("ws-end"); ended = true; }
        return;
      }
      const at = node.classList.contains("ws-row") ? findK(deck.outline, Number(node.dataset.i)) : null;
      const f = at ? flatAt([...at.path, at.k]) : flatAt(node.dataset.path.split(".").map(Number));
      node.classList.toggle("ws-in-new", f !== null && f !== undefined && f >= ending.k && f < ending.end);
    });
    if (!ended) { const last = [...ui.scroll.querySelectorAll(".ws-gap")].find((g) => endAt(g) === ending.end); if (last) last.classList.add("ws-end"); }
  }
  function startEnding(path, k, was = null) {
    const list = listAt(deck.outline, path);
    const m = was === null ? 0 : list[was].items.length;
    ending = { path, k: was === null ? k : was, was, m, end: 0 };
    ending.end = was === null ? flatLength() : was + m;
    if (ending.end <= ending.k) { ending = null; return; }
    line = null;
    ending.hint = el("div", { className: "ws-ending-hint", role: "status" },
      was === null ? "Click where the new section ends" : `Click where "${list[was].chapter}" ends`,
      el("small", {}, "Enter: as lit · ↑ ↓ · Esc: cancel"));
    ui.list.insertBefore(ending.hint, ui.scroll);
    ui.list.focus();
    mark();
  }
  function stopEnding() {
    if (!ending) return;
    if (ending.hint) ending.hint.remove();
    if (ending.field) ending.field.remove();
    ending = null;
    mark();
  }
  // The end is chosen: an existing section takes it at once, a new one asks its name in place.
  function endChosen() {
    const { path, k, was, end } = ending;
    if (was !== null) {
      const first = keysOf(chapterAt(deck.outline, [...path, was]).items)[0];
      stopEnding();
      act("section", first === undefined ? current() : first, path, k, end, null, was);
      return;
    }
    const first = keysOf(listAt(deck.outline, path).slice(k, end))[0];
    if (ending.hint) { ending.hint.firstChild.textContent = "Name the new section"; ending.hint.lastChild.textContent = "Enter: make it · Esc: cancel"; }
    const input = el("input", { type: "text", value: "", className: "ws-rename", placeholder: "The section's title" });
    const field = el("div", { className: "ws-chapter ws-naming" }, input);
    ending.field = field;
    const lit = ui.scroll.querySelector(".ws-in-new");
    const before = lit && lit.classList.contains("ws-chapter") ? lit.parentElement : lit;
    if (before) before.before(field); else ui.scroll.prepend(field);
    let over = false;
    const done = (keep) => {
      if (over) return;
      over = true;
      const name = input.value.replace(/\s+/g, " ").trim();
      stopEnding();
      if (keep && name) act("section", first === undefined ? current() : first, path, k, end, name, null);
      ui.list.focus();
    };
    input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter") done(true); else if (event.key === "Escape") done(false);
    });
    input.addEventListener("blur", () => done(true));
    input.focus();
  }
  function endingKeys(event) {
    if (ending.field) return false;
    if (event.key === "Escape") stopEnding();
    else if (event.key === "Enter") endChosen();
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      ending.end = Math.max(ending.k + 1, Math.min(flatLength(), ending.end + (event.key === "ArrowDown" ? 1 : -1)));
      markEnding();
      const lit = ui.scroll.querySelector(".ws-end");
      if (lit) lit.scrollIntoView({ block: "nearest" });
    }
    return true;
  }
  function title(path, k) { startEnding(path, k); }

  // ---------------------------------------------------------------- menus and dialogs
  function closeMenu() { if (ui.menu) { ui.menu.close(); ui.menu = null; } }
  // The one menu (core/menu.js) at the pointer: an icon, the words, the key at the right. Entries: [label, run, tip, { icon, keys }].
  function menu(x, y, entries) {
    closeMenu();
    const icon = (name) => (name && window.SlideToolbar ? window.SlideToolbar.svg(name) : "");
    ui.menu = window.SlideMenu.open(null, entries.filter(Boolean).map((entry) => {
      if (entry === "-") return entry;
      const [label, run, tip, extra = {}] = entry;
      return { label, tip, icon: icon(extra.icon), keys: extra.keys, run: () => run() };
    }), { at: { x, y }, focus: true, label: "The slide's menu", names: { menu: "edit-ui ws-ui ws-menu tb-menu", tool: false }, closed: () => { ui.menu = null; } });
  }
  function slideMenu(x, y) {
    if (lone()) return;
    const slides = picked(), many = slides.length > 1, one = slides[0];
    const first = deck.slides[one] || {}, at = findK(deck.outline, one);
    const shared = !many && ((first.shared || {}).users || []).length;
    const say = (action) => window.SlideCore.keys.label(action);
    // Where the section ends, from a slide: inside a section, it ends after this slide (unless it is its
    // last); after a section at the same level, that section reaches down to this slide.
    let endHere = null;
    if (!many && at) {
      const own = at.path.length ? chapterAt(deck.outline, at.path) : null;
      if (own && at.k < own.items.length - 1) {
        const s = at.path[at.path.length - 1];
        endHere = [`End "${own.chapter}" here`, () => act("section", one, at.path.slice(0, -1), s, s + at.k + 1, null, s), "The slides after this one leave the section and stay where they are, one level up"];
      }
      let s = at.k - 1;
      while (s >= 0 && !isChapter(at.list[s])) s -= 1;
      if (s >= 0) {
        const above = at.list[s], m = above.items.length;
        endHere = endHere || [`Take into "${above.chapter}" up to here`, () => act("section", one, at.path, s, at.k + m, null, s), "The section above reaches down to this slide"];
      }
    }
    menu(x, y, [
      ["New slide", () => newSlide(undefined, true), "A new slide after this one (or Enter here)", { icon: "newSlide", keys: say("editor.new-slide") }],
      ["Duplicate slide", () => act("duplicate", "made", slides), "A copy of the slide as a file of its own, right after it, to change on its own", { icon: "duplicate", keys: say("outline.duplicate") }],
      ["Duplicate as linked slide", () => act("again", "made", slides), "The same slide file once more, right after this place: a change to one shows at both", { icon: "link" }],
      "-",
      ["Copy", () => copySlides(null), "Then paste copies, here or in another presentation", { icon: "duplicate", keys: window.SlideCore.keys.say("Mod+C") }],
      slidesClipped() && ["Paste", () => pasteSlides(false), "Independent copies of the copied slides, after this one", { icon: "insert", keys: window.SlideCore.keys.say("Mod+V") }],
      slidesClipped() && ["Paste as linked slides", () => pasteSlides(true), "The copied slides' own files, after this one: a change shows wherever they are used", { icon: "link" }],
      "-",
      [slides.every((k) => (deck.slides[k] || {}).hidden) ? "Show slide" : "Hide slide", () => act("hide", one, slides), "Hidden slides are skipped when presenting", { icon: "hide", keys: say("outline.hide") }],
      ["Move to section…", () => toChapter(slides), "", { icon: "layout" }],
      ["Link into another presentation…", () => toTalk(paths(slides)), "The other presentation shows the same slide file: a linked slide", { icon: "share" }],
      shared && ["Unlink: a copy just for this presentation", () => ownCopy(pathOf(one)), "This presentation gets a file of its own; the others keep the linked one", { icon: "duplicate" }],
      !many && ["New section from here…", () => title(at.path, at.k), "Then click where it ends, and type its name", { icon: "heading" }],
      endHere,
      !many && first.id && ["Copy link to this slide", () => copyLink(first.id), "A link that opens this presentation in Read at this slide, here; it follows the slide when slides move"
        + ((deck.meta || {}).public_url ? ". The link on its published copy is offered too" : ""), { icon: "link" }],
      "-",
      ["Remove or delete…", remove, "Remove these places from this presentation (the files stay in the library), or delete the slide files, with where else they are used", { icon: "remove", keys: "Delete" }],
    ]);
  }
  function chapterMenu(path, x, y) {
    const list = listAt(deck.outline, path.slice(0, -1)), k = path[path.length - 1];
    const inside = keysOf(list[k].items).concat(current())[0];
    const slides = keysOf(list[k].items);
    menu(x, y, [
      slides.length && ["Select slides in this section", () => {
        selectedSection = null;
        chosen = new Set(slides);
        anchor = slides[0];
        tip = slides[slides.length - 1];
        view.go(slides[0]);
        ui.list.focus();
        mark();
      }, `All ${slides.length} of its slides, to move, hide or remove together`, { icon: "slide" }],
      isFolded(path) ? ["Expand section", () => setFold(path, false), "When the section is selected, or its caret", { icon: "expand", keys: window.SlideCore.keys.label("outline.unfold") }] : ["Collapse section", () => setFold(path, true), "When the section is selected, or its caret: only its header shows", { icon: "collapse", keys: window.SlideCore.keys.label("outline.fold") }],
      ["Collapse all sections", () => foldAll(true), "Every section shows only its header", { icon: "collapseAll" }],
      ["Expand all sections", () => foldAll(false), "", { icon: "lines" }],
      "-",
      ["Rename", () => rename(path), "Or double-click the title", { icon: "font", keys: "F2" }],
      ["Set where it ends…", () => startEnding(path.slice(0, -1), 0, k), "Click the last slide it holds: the slides after it stay outside it", { icon: "end" }],
      k > 0 && ["Move up", () => act("shift", inside, path, -1), "", { icon: "up" }],
      k < list.length - 1 && ["Move down", () => act("shift", inside, path, 1), "", { icon: "down" }],
      k > 0 && isChapter(list[k - 1]) && ["Merge with the section above", () => act("merge", inside, path), "", { icon: "cellMerge" }],
      "-",
      ["Remove section…", () => removeSection(path), "Keep its slides, or remove them with it", { icon: "remove", keys: "Delete" }],
    ]);
  }
  function rename(path) {
    const head = ui.scroll.querySelector(`.ws-chapter[data-path="${path.join(".")}"] .ws-title`);
    if (!head) return;
    const input = el("input", { type: "text", value: chapterAt(deck.outline, path).chapter, className: "ws-rename" });
    let over = false;
    const done = (keep) => {
      if (over || !input.isConnected) return;
      over = true; // taking the field away makes it lose the focus, which would come here again
      const name = input.value.replace(/\s+/g, " ").trim();
      input.replaceWith(head);
      const old = chapterAt(deck.outline, path) && chapterAt(deck.outline, path).chapter;
      if (keep && name && old !== name && foldedSet().has(old)) { foldedSet().delete(old); foldedSet().add(name); saveFolded(); } // (still folded under its new name)
      if (keep) act("rename", current(), path, name);
    };
    input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter") done(true); else if (event.key === "Escape") done(false);
    });
    input.addEventListener("blur", () => done(true));
    head.replaceWith(input);
    input.select();
  }
  function sheet(heading, ...content) {
    const box = el("div", { className: "edit-sheet" }, el("h2", {}, heading), ...content);
    const dialog = el("div", { className: "edit-ui ws-ui edit-dialog" }, box);
    const close = () => dialog.remove();
    dialog.addEventListener("keydown", (event) => { event.stopPropagation(); if (event.key === "Escape") close(); });
    dialog.addEventListener("pointerdown", (event) => { if (event.target === dialog) close(); });
    box.append(el("div", { className: "edit-choices" }, button("Close", "", close)));
    document.body.append(dialog);
    return { dialog, close };
  }
  function toChapter(slides) {
    const rows = [button("Outside every section", "", () => { made.close(); act("into", slides[0], slides, []); })];
    for (const entry of walk(deck.outline)) {
      if (!isChapter(entry.item)) continue;
      const path = [...entry.path, entry.k];
      const row = button(entry.item.chapter, "", () => { made.close(); act("into", slides[0], slides, path); });
      row.style.marginLeft = entry.path.length * 16 + "px";
      rows.push(row);
    }
    const made = sheet(`Move ${named(slides)} to a section`, el("div", { className: "ws-pick" }, ...rows));
    rows[0].focus();
  }
  async function toTalk(slides) {
    let talks = [];
    try { talks = (await window.SlideCore.get("/api/presentations")).presentations.filter((t) => t.name !== deck.name); } catch (error) { /* shown as none */ }
    const said = el("p", {});
    const rows = talks.map((talk) => button(talk.title, talk.name, async () => {
      try {
        const answer = await api.post("/api/add-reference", { deck: talk.name, slides });
        said.textContent = `${talk.title} now shows ${answer.added.length ? count(answer.added) : "nothing new"}` + (answer.there.length ? `; it had ${count(answer.there)} already.` : ".");
        changed = changed || answer.added.length > 0;
      } catch (error) { said.textContent = "Not done: " + error.message; }
    }));
    let changed = false;
    const { dialog } = sheet(`Show ${count(slides)} in another presentation`,
      el("p", {}, "The other presentation names the same slide file: a change to the slide shows in both. For a slide that should differ there, duplicate it first."),
      talks.length ? el("div", { className: "ws-pick" }, ...rows) : el("p", {}, "There is no other presentation yet."), said);
    // The slides are then used by another talk too, which the list marks: the page is loaded again when the dialog closes.
    const gone = new MutationObserver(() => { if (dialog.isConnected) return; gone.disconnect(); if (changed) refresh(current(), ""); });
    gone.observe(document.body, { childList: true });
    if (rows[0]) rows[0].focus();
  }
  // ---------------------------------------------------------------- Reuse slides (PowerPoint's name for it)
  // "+ From library": every slide of the library as a grid of cards (its picture, title, path, how
  // many presentations use it), searched in the browser on every keystroke: the server hands a
  // compact index over once (/api/library?index=1) and a small scorer ranks it, title first, then
  // path and folder, then the slide's words, then its notes; a match at the start of the text or of
  // a word ranks higher, and letters in order ("hdbl" for "heading and bullets") still find a title
  // or a path. "folder:name" or a chip narrows to a folder. With nothing typed: recent, then most
  // used, then by topic. A card's buttons, on hover or focus: Insert linked (the same file), Insert
  // copy (a file of its own), Preview (the slide large, drawn in this talk's theme, with its notes;
  // ← → step through the results). Keys: arrows move, Enter inserts linked, Shift+Enter or C a
  // copy, Space previews; Ctrl+click or Shift+click choose several, inserted in the order chosen.
  let reuseIndex = null;
  // One slide as the search reads it. `names`: core.js topicNames, so that a topic that is a presentation's own folder
  // (its random id) is shown, searched and narrowed to by that presentation's title (`label`).
  const NO_FOLDER = "\u0000none"; // the chip "Not in a folder" (no folder is called that)
  const reuseEntry = (s, names) => ({ ...s, folder: s.folder || s.slide, id: s.id || "", label: s.topic ? names.label(s.topic) : "", lt: s.title.toLowerCase(), lp: (s.folder || s.slide).toLowerCase(), li: (s.id || "").toLowerCase(),
    lo: (s.topic ? names.label(s.topic) : "").toLowerCase(), lx: (s.text || "").toLowerCase(), ln: (s.notes || "").toLowerCase() });
  async function reuseLoad() {
    if (reuseIndex) return reuseIndex;
    const got = await window.SlideCore.get("/api/library?index=1");
    const names = await window.SlideCore.topics([...new Set(got.slides.map((s) => s.topic))]);
    reuseIndex = got.slides.map((s) => reuseEntry(s, names));
    return reuseIndex;
  }
  // The slides of another library on this device (Benjamin, 2026-12-27: borrowing from the editor), as the same
  // index: their titles and folders (libraries.summary reads no words or notes), no picture, in no presentation here.
  async function reuseOther(library) {
    const got = await window.SlideCore.get("/api/libraries/view?path=" + encodeURIComponent(library.path));
    const names = window.SlideCore.topicNames(got.presentations, [...new Set(got.slides.map((s) => s.topic))]);
    return got.slides.map((s) => reuseEntry({ slide: s.key, folder: s.key.replace(/\/[^/]*$/, ""), id: s.id, topic: s.topic, title: s.title || s.id || s.key, text: "", notes: "", uses: [], changed: "", pic: null }, names));
  }
  // The scorer is the tool's one (core/fuzzy.js): title, then id, path and folder, then words, then notes.
  const REUSE_FIELDS = [["lt", 10, true], ["li", 6, true], ["lp", 5, true], ["lo", 5, false], ["lx", 2, false], ["ln", 1, false]];
  function reuseSearch(query, topic, index = reuseIndex) {
    const words = [], topics = [];
    for (const w of window.SlideFuzzy.words(query)) { const m = /^(?:folder|topic):(.*)$/.exec(w); if (m) { if (m[1]) topics.push(m[1]); } else words.push(w); }
    const out = [];
    for (const s of index) {
      if (topic !== "" && s.topic !== (topic === NO_FOLDER ? "" : topic)) continue;
      if (topics.length && !topics.some((t) => s.lo.startsWith(t) || s.topic.toLowerCase().startsWith(t))) continue;
      const got = window.SlideFuzzy.score(s, words, REUSE_FIELDS, ["lt", "lp", "li"]);
      if (got) out.push({ s, score: got.score, marks: got.marks });
    }
    if (words.length) out.sort((a, b) => b.score - a.score || a.s.title.localeCompare(b.s.title));
    return out;
  }
  // With nothing typed: the slides changed most lately, those used most, then the rest.
  function reuseGroups(found) {
    const recent = [...found].filter((r) => r.s.changed).sort((a, b) => b.s.changed.localeCompare(a.s.changed)).slice(0, 8);
    const used = [...found].filter((r) => r.s.uses.length > 1 && !recent.includes(r)).sort((a, b) => b.s.uses.length - a.s.uses.length).slice(0, 8);
    const rest = [...found].sort((a, b) => a.s.label.localeCompare(b.s.label) || a.s.title.localeCompare(b.s.title));
    return [["Recently changed", recent], ["Used most", used], ["The rest", rest]].filter(([, list]) => list.length);
  }
  // The text with the matched letters marked (core/fuzzy.js).
  const marked = (text, places) => window.SlideFuzzy.marked(text, places);
  function library() {
    let found = [], shown = [], active = -1, chosen = [], topic = "", previewAt = -1;
    // Another library on this device, when its slides are the ones listed ({ path, name, index }); null: this library.
    // A slide picked there is copied into this library with a note of where it came from (the library page's
    // "Copy to…": POST /api/libraries/borrow), and that copy is what goes into the presentation.
    let from = null;
    const index = () => (from ? from.index : reuseIndex);
    const pickLibrary = el("select", { className: "reuse-library", title: "This library's slides, or those of another library on this device: one picked there is copied into this library" });
    const libraryRow = el("label", { className: "reuse-library-row", hidden: true }, "Library: ", pickLibrary);
    const input = el("input", { type: "search", placeholder: "Search titles, words and notes; folder:name narrows", className: "ws-search reuse-search" });
    input.setAttribute("aria-label", "Search the library");
    const chips = el("div", { className: "reuse-chips" });
    const grid = el("div", { className: "reuse-grid" });
    grid.setAttribute("role", "listbox");
    grid.setAttribute("aria-multiselectable", "true");
    const status = el("span", { className: "reuse-status" });
    const insertLinked = button("Insert linked", "The selected slides' own files, after this slide: an edit shows wherever they are used (Enter)", () => insert(false), "edit-done");
    const insertCopy = button("Insert copy", "Copies of the selected slides, files of this presentation's own (Shift+Enter or C)", () => insert(true));
    const aboutHow = el("small", {}, "linked (the same file, as Google's linked slides) or as a copy");
    const box = el("div", { className: "edit-sheet reuse-sheet" },
      el("div", { className: "reuse-head" }, el("h2", {}, "Slides from the library"), aboutHow, el("span", { className: "edit-gap" }), libraryRow),
      input, chips, grid,
      el("div", { className: "edit-choices" }, status, el("span", { className: "edit-gap" }), insertLinked, insertCopy, button("Close", "Esc", () => close())));
    const dialog = el("div", { className: "edit-ui ws-ui edit-dialog ws-reuse" }, box);
    const close = () => { observer.disconnect(); dialog.remove(); };
    const here = new Set(slidesOf(deck.outline));
    // Pictures come as cards scroll into sight: the library page's, through a talk that shows the slide.
    const observer = new IntersectionObserver((entries) => entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      observer.unobserve(entry.target);
      const pic = entry.target, src = pic.dataset.src;
      if (!src) return;
      // Not asked for until the server has said pictures can be drawn (one /api/pictures for all the cards): where
      // none can, the card's title and words stand for it, and no card asks.
      const draw = (can) => {
        if (can === false || !pic.isConnected) return;
        const image = el("img", { alt: "", decoding: "async" });
        image.addEventListener("load", () => pic.classList.add("drawn"));
        pic.prepend(image);
        window.SlideCore.pictures.load(image, src, () => image.remove()); // asked again a little later each time, bounded (core.js)
      };
      const known = window.SlideCore.pictures.known();
      if (known === null) window.SlideCore.pictures.possible().then(draw); else draw(known);
    }), { root: grid, rootMargin: "200px" });

    function card(r, i) {
      const s = r.s, use = s.uses.find((u) => u.shown);
      const pic = el("div", { className: "reuse-pic" }, el("span", { className: "reuse-pic-text" }, el("b", {}, s.title), (s.text || "").slice(0, 110)));
      if (!from) pic.dataset.src = window.SlideCore.urls.slideThumb(s.slide, s.pic); // its own picture, also for a slide no talk shows (another library's: its title stands for it)
      const users = [...new Set(s.uses.map((u) => u.title))];
      const count = el("span", { className: "reuse-used" + (users.length ? "" : " none"), title: users.length ? "Used in " + users.join(", ") : "Not used in any presentation" });
      count.innerHTML = CHAIN;
      count.append(String(users.length));
      const card = el("div", { className: "reuse-card" + (!from && here.has(s.slide) ? " here" : ""), tabIndex: -1 },
        pic,
        el("div", { className: "reuse-name", title: s.title }, marked(s.title, r.marks.lt)),
        // Titles first (cohesion audit 8): the id and the folder only on hover, or when the search found them there.
        r.marks.li && r.marks.li.size ? el("div", { className: "reuse-id", title: "The slide's id: presentations name it by this, wherever its folder is" }, marked(s.id, r.marks.li)) : null,
        el("div", { className: "reuse-meta" }, el("span", { className: "reuse-path", title: `${s.id ? s.id + " · " : ""}slides/${s.folder}` },
          r.marks.lp && r.marks.lp.size ? marked(s.folder, r.marks.lp) : s.label), from ? null : count),
        el("div", { className: "reuse-actions" },
          ...(from ? [button("Copy here", `A copy of it in this library, which remembers that it came from ${from.name}, after this slide (Enter)`, () => insert(true, [s]), "edit-done")]
            : [button("Insert linked", "This slide's own file, after this slide (Enter)", () => insert(false, [s]), "edit-done"),
              button("Insert copy", "A copy of it, this presentation's own (Shift+Enter or C)", () => insert(true, [s]))]),
          button("Preview", "The slide large, with its notes (Space)", () => preview(i))));
      card.setAttribute("role", "option");
      card.dataset.i = i;
      card.dataset.slide = s.slide;
      card.addEventListener("click", (event) => {
        if (event.target.closest("button")) return;
        if (event.ctrlKey || event.metaKey) choose(i, "toggle");
        else if (event.shiftKey && active >= 0) choose(i, "range");
        else { chosen = []; focusCard(i); }
        mark();
      });
      card.addEventListener("dblclick", (event) => { if (!event.target.closest("button")) insert(false, [s]); });
      observer.observe(pic);
      return card;
    }
    // The cards are drawn 40 at a time (more than a screenful), more as the grid is scrolled near its end: a keystroke
    // draws only what can be seen, which keeps it well under a frame on a large library.
    let waiting = [];
    function more(count) {
      const part = waiting.splice(0, count);
      const made = document.createDocumentFragment();
      for (const item of part) {
        if (typeof item === "string") made.append(el("h3", { className: "reuse-group" }, item));
        else { made.append(card(item, shown.length)); shown.push(item); }
      }
      grid.append(made);
    }
    grid.addEventListener("scroll", () => { if (waiting.length && grid.scrollTop + grid.clientHeight > grid.scrollHeight - 400) { more(40); mark(); } });
    function draw() {
      const t0 = performance.now();
      const query = input.value.trim();
      found = reuseSearch(query, topic, index());
      observer.disconnect();
      grid.replaceChildren();
      grid.scrollTop = 0;
      shown = [];
      waiting = [];
      const groups = query ? [["", found]] : reuseGroups(found);
      for (const [title, list] of groups) { if (title) waiting.push(title); waiting.push(...list); }
      more(40);
      if (!shown.length) grid.append(el("p", { className: "reuse-none" }, "No slide matches."));
      active = shown.length ? 0 : -1;
      chosen = chosen.filter((s) => shown.some((r) => r.s === s));
      mark();
      const ms = performance.now() - t0;
      dialog.dataset.ms = ms.toFixed(1);
      status.textContent = `${found.length} slide${found.length === 1 ? "" : "s"}`;
      status.title = `Searched and drawn in ${ms.toFixed(1)} ms`;
    }
    function drawChips() {
      const counts = new Map(), labels = new Map();
      // The folders as the library page's Slides tab lists them: All slides, Not in a folder, then each folder by name.
      index().forEach((s) => { if (s.topic) { counts.set(s.topic, (counts.get(s.topic) || 0) + 1); labels.set(s.topic, s.label); } });
      const none = index().filter((s) => !s.topic).length;
      const all = [["", "All slides", index().length], ...(counts.size ? [[NO_FOLDER, "Not in a folder", none]] : []),
        ...[...counts.entries()].sort((a, b) => labels.get(a[0]).localeCompare(labels.get(b[0]))).map(([t, n]) => [t, labels.get(t), n])];
      chips.replaceChildren(...all.map(([t, label, n]) => {
        const chip = button(`${label} ${n}`, t === NO_FOLDER ? "Only the slides that are in no folder" : t ? `Only the folder ${label}` : "Every slide", () => { topic = t; drawChips(); draw(); input.focus(); }, "reuse-chip" + (t === topic ? " on" : ""));
        return chip;
      }));
    }
    const cards = () => [...grid.querySelectorAll(".reuse-card")];
    function focusCard(i) {
      active = Math.max(0, Math.min(shown.length - 1, i));
      const c = cards()[active];
      if (c) { c.focus({ preventScroll: true }); c.scrollIntoView({ block: "nearest" }); }
      mark();
    }
    function choose(i, how) {
      const s = shown[i].s;
      if (how === "range") {
        const [a, b] = [Math.min(active, i), Math.max(active, i)];
        for (let k = a; k <= b; k += 1) if (!chosen.includes(shown[k].s)) chosen.push(shown[k].s);
      } else if (chosen.includes(s)) chosen = chosen.filter((x) => x !== s);
      else { if (!chosen.length && active >= 0 && active !== i) chosen.push(shown[active].s); chosen.push(s); }
      active = i;
    }
    function mark() {
      cards().forEach((c, k) => {
        const s = shown[k].s;
        c.classList.toggle("active", k === active);
        c.classList.toggle("chosen", chosen.includes(s));
        c.setAttribute("aria-selected", String(chosen.includes(s) || (k === active && !chosen.length)));
        const n = chosen.indexOf(s);
        c.dataset.order = n >= 0 && chosen.length > 1 ? String(n + 1) : "";
      });
      const n = chosen.length || (active >= 0 ? 1 : 0);
      insertLinked.disabled = insertCopy.disabled = !n;
      insertLinked.textContent = n > 1 ? `Insert ${n} linked` : "Insert linked";
      insertCopy.textContent = from ? (n > 1 ? `Copy ${n} here` : "Copy here") : n > 1 ? `Insert ${n} copies` : "Insert copy";
    }
    // From another library: each slide copied into this one (with the library page's one line when a slide holds
    // code), then the copies shown after this slide, and a passing "Copied from <library>".
    async function borrow(slides) {
      const lib = from, borrowing = (s, more) => api.post("/api/libraries/borrow", { kind: "slide", name: s.slide, from: lib.path, ...more });
      try {
        let code = 0;
        for (const s of slides) code += (await borrowing(s, { look: true })).code.length;
        if (code && !(await window.SlideCore.ask({ title: slides.length > 1 ? `Copy ${slides.length} slides from ${lib.name}?` : `Copy “${slides[0].title}” from ${lib.name}?`, action: slides.length > 1 ? "Copy them" : "Copy it",
          text: slides.length > 1 ? `${code} of them contain${code === 1 ? "s" : ""} code; it will run in this library.` : "This slide contains code; it will run in this library." }))) return;
        close();
        const items = [];
        for (const s of slides) items.push({ slide: `${(await borrowing(s, {})).name}/slide.html` }); // (borrow.js take_slide: its new id; the copy is in no folder)
        reuseIndex = null;
        await placeAt(items, slides.length > 1 ? `shows ${slides.length} slides copied from ${lib.name}` : `shows ${slides[0].title}, copied from ${lib.name}`);
        api.toast(`Copied from ${lib.name}`);
      } catch (error) { api.toast("Not copied: " + error.message, true); }
    }
    function insert(copy, list) {
      const slides = list || (chosen.length ? chosen : active >= 0 ? [shown[active].s] : []);
      if (!slides.length) return;
      if (from) { borrow(slides); return; }
      close();
      const items = slides.map((s) => (copy ? { copy: s.slide } : { slide: s.slide }));
      const what = slides.length > 1 ? `${slides.length} slides` : slides[0].slide;
      placeAt(items, copy ? `shows a copy of ${what}` : `shows ${what}`);
    }
    // ---- Preview: the slide large, drawn for a moment in this talk's place on screen and copied (as the layout gallery does), with its notes.
    const stage = el("div", { className: "reuse-preview", hidden: true });
    box.append(stage);
    async function preview(i) {
      if (i < 0 || i >= shown.length) return;
      previewAt = i;
      const s = shown[i].s;
      let picture = el("div", { className: "reuse-preview-none" }, s.title);
      const use = s.uses.find((u) => u.shown);
      // A slide some talk shows is previewed in that talk, as its audience sees it (as the speaker view's previews are);
      // one no talk shows is drawn for a moment in this talk's place on screen and copied.
      if (use) {
        picture = el("iframe", { className: "reuse-preview-frame", src: `/presentations/${encodeURIComponent(use.talk)}/?receiver#/${use.shown - 1}`, title: s.title });
        picture.setAttribute("tabindex", "-1");
      } else try {
        // (Another library's: its file as that library has it, serve.js /slides/~/<library>/…, never with its code.)
        const other = from && `~/${from.path.split("/").pop()}/`;
        const lone = other ? { slides: [{ text: await (await fetch("/slides/" + other + s.slide.split("/").map(encodeURIComponent).join("/"), { cache: "no-store" })).text(), assets: other + s.folder }] }
          : await window.SlideCore.get("/api/slide?slide=" + encodeURIComponent(s.slide));
        const one = lone.slides && lone.slides[0];
        if (other && one && !s.notes) s.notes = ((new DOMParser().parseFromString(one.text, "text/html").querySelector("aside.notes") || {}).textContent || "").trim();
        if (one && previewAt === i) {
          const at = view.here(), slide = deck.slides[at], was = slide.assets;
          slide.assets = one.assets; // its pictures from its own folder
          const made = window.SlideDeck.render(at, one.text, true);
          const width = Math.min(820, innerWidth * 0.62);
          picture = el("div", { className: "reveal" }, window.SlideDeck.copyOf(made[0], width));
          picture.querySelectorAll("[data-file]").forEach((copy) => copy.removeAttribute("data-file"));
          picture.querySelectorAll("section").forEach((copy) => copy.classList.remove("present"));
          slide.assets = was;
          if (window.SlideEditor && window.SlideEditor.internal) window.SlideEditor.internal.show(window.SlideEditor.internal.text());
        }
      } catch (error) { /* the title stands for it */ }
      if (previewAt !== i) return;
      stage.replaceChildren(
        el("div", { className: "reuse-preview-head" }, el("b", {}, s.title), el("small", { title: `${s.id ? s.id + " · " : ""}slides/${s.folder}` }, `${s.label ? s.label + " · " : ""}${i + 1} of ${shown.length}`), el("span", { className: "edit-gap" }),
          ...(from ? [button("Copy here", "Enter", () => insert(true, [s]), "edit-done")] : [button("Insert linked", "Enter", () => insert(false, [s]), "edit-done"), button("Insert copy", "Shift+Enter or C", () => insert(true, [s]))]),
          button("←", "The one before (←)", () => preview(i - 1)), button("→", "The next one (→)", () => preview(i + 1)), button("✕", "Back to the grid (Esc)", () => endPreview())),
        picture,
        el("div", { className: "reuse-preview-notes" }, el("h4", {}, "Speaker notes"), s.notes ? el("p", {}, s.notes) : el("p", { className: "reuse-none" }, "None")));
      stage.hidden = false;
      stage.dataset.i = i;
      focusCard(i);
    }
    function endPreview() { stage.hidden = true; previewAt = -1; focusCard(active); }
    dialog.addEventListener("keydown", (event) => {
      event.stopPropagation();
      const inSearch = event.target === input, columns = (() => { const all = cards(); if (all.length < 2) return 1; const top = all[0].offsetTop; return Math.max(1, all.findIndex((c) => c.offsetTop !== top) === -1 ? all.length : all.findIndex((c) => c.offsetTop !== top)); })();
      const take = () => event.preventDefault();
      if (event.key === "Escape") { take(); if (!stage.hidden) endPreview(); else close(); return; }
      if (!stage.hidden) {
        if (event.key === "ArrowRight") { take(); preview(previewAt + 1); }
        else if (event.key === "ArrowLeft") { take(); preview(previewAt - 1); }
        else if (event.key === "Enter") { take(); insert(event.shiftKey, [shown[previewAt].s]); }
        else if (event.key.toLowerCase() === "c" && !event.ctrlKey && !event.metaKey) { take(); insert(true, [shown[previewAt].s]); }
        else if (event.key === " ") { take(); endPreview(); }
        return;
      }
      if (inSearch) {
        if (event.key === "ArrowDown" && shown.length) { take(); focusCard(0); }
        else if (event.key === "Enter" && shown.length) { take(); insert(event.shiftKey); }
        return;
      }
      if (event.target.closest("button")) return;
      const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[event.key];
      if (step) {
        take();
        if (event.key === "ArrowUp" && active < columns) { input.focus(); return; }
        const to = Math.max(0, Math.min(shown.length - 1, active + step));
        if (event.shiftKey) choose(to, "range");
        focusCard(to);
      } else if (event.key === "Enter") { take(); insert(event.shiftKey); }
      else if (event.key.toLowerCase() === "c" && !event.ctrlKey && !event.metaKey) { take(); insert(true); }
      else if (event.key === " ") { take(); preview(active); }
      else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) { input.focus(); } // typing goes on in the search
    });
    dialog.addEventListener("pointerdown", (event) => { if (event.target === dialog) close(); });
    input.addEventListener("input", draw);
    document.body.append(dialog);
    input.focus();
    status.textContent = "Reading the library…";
    // Once drawn, one search runs while the page is idle, so the scorer is warm for the first letter typed
    // (cold it took twice as long, about 17 ms over 1,461 slides: a dropped frame), and the first 40 titles are
    // marked, which the empty search's drawing never does (Firefox's first keystrokes took 15-28 ms without it, 7-11 with).
    const warm = () => { try { reuseSearch("e", "").slice(0, 40).forEach((r) => marked(r.s.title, r.marks.lt)); } catch { /* only a warm-up */ } };
    reuseLoad().then(() => { drawChips(); draw(); (window.requestIdleCallback || setTimeout)(warm); }, (error) => { status.textContent = "The library could not be read: " + error.message; });
    // The other libraries on this device, offered where there are any and this one can be written to (the browser
    // version: the Python server has one library). Choosing one lists its slides in the same grid.
    window.SlideCore.get("/api/libraries").then((got) => {
      const all = (got.libraries || []).filter((l) => !l.builtin && l.there), mine = all.find((l) => l.open), others = all.filter((l) => !l.open);
      if (!mine || mine.readonly || !others.length || !dialog.isConnected) return;
      pickLibrary.replaceChildren(el("option", { value: "" }, `${mine.name} (this library)`), ...others.map((l) => el("option", { value: l.path }, l.name)));
      libraryRow.hidden = false;
      pickLibrary.addEventListener("change", async () => {
        const to = others.find((l) => l.path === pickLibrary.value) || null;
        status.textContent = to ? `Reading ${to.name}…` : "";
        try { from = to && { ...to, index: await reuseOther(to) }; }
        catch (error) { from = null; pickLibrary.value = ""; api.toast(`${to.name} could not be read: ${error.message}`, true); }
        topic = ""; chosen = []; endPreview();
        aboutHow.textContent = from ? `a slide of ${from.name} is copied into this library, which remembers where it came from` : "linked (the same file, as Google's linked slides) or as a copy";
        input.placeholder = from ? "Search titles; folder:name narrows" : "Search titles, words and notes; folder:name narrows";
        insertLinked.hidden = !!from;
        dialog.classList.toggle("reuse-other", !!from);
        drawChips(); draw(); input.focus();
      });
    }, () => {});
  }

  // ---------------------------------------------------------------- the list
  // A small picture of the slide at place k: a copy of it as it stands in the page. (The phone's strip of slides draws its
  // pictures with this too: phone.js.)
  function picture(k, width) {
    const section = view.slide(k);
    const box = el("div", { className: "reveal ws-thumb" });
    box.style.width = width + "px";
    box.style.containIntrinsicSize = `auto ${width}px auto ${Math.round(width * view.config.height / view.config.width)}px`;
    if (section) box.append(view.copyOf(section, width));
    // A copy is a picture: it must not be taken for the slide of that file (the editor looks slides up by data-file).
    box.querySelectorAll("[data-file]").forEach((copy) => copy.removeAttribute("data-file"));
    box.querySelectorAll(".edit-standin, .edit-slot").forEach((helper) => helper.remove()); // (the editor's helpers of a drag under way)
    box.querySelectorAll(".edit-cell-on").forEach((cell) => cell.classList.remove("edit-cell-on", "edit-cell-from", "edit-cell-top", "edit-cell-right", "edit-cell-bottom", "edit-cell-left")); // (a table's cells lit as selected: editor/tables.js)
    box.querySelectorAll("section").forEach((copy) => copy.classList.remove("present")); // nor for the slide on show
    box.querySelectorAll("[contenteditable]").forEach((one) => one.removeAttribute("contenteditable")); // nor typed in (a text being edited when it was copied)
    return box;
  }
  function thumb(row) {
    const old = row.querySelector(".ws-thumb");
    const box = picture(Number(row.dataset.i), Number(row.dataset.width));
    if (old) old.replaceWith(box); else row.append(box);
    const section = view.slide(Number(row.dataset.i));
    if (section) pictured.set(section, { box, width: Number(row.dataset.width) });
  }
  // The list's pictures by the section they copy: when the list is drawn again after a change of the outline
  // (theme/deck.js keeps the sections of slides whose text did not change), a slide's picture is the one it
  // had, its footer brought up to date (its number moved); only new or changed slides are copied again. The
  // slide on show is always copied again (the editor works in it).
  const pictured = new WeakMap();
  function again(row) {
    const k = Number(row.dataset.i), section = view.slide(k), had = section && pictured.get(section);
    if (!had || had.width !== Number(row.dataset.width) || k === current()) return null;
    const copy = had.box.querySelector("section"), chrome = section.querySelector(":scope > .deck-chrome");
    const old = copy && copy.querySelector(":scope > .deck-chrome");
    if (chrome && old && old.outerHTML !== chrome.outerHTML) old.replaceWith(chrome.cloneNode(true));
    const metas = section.querySelectorAll("[data-meta]"), copied = copy ? copy.querySelectorAll("[data-meta]") : [];
    metas.forEach((m, i) => { if (copied[i] && copied[i].textContent !== m.textContent) copied[i].textContent = m.textContent; });
    return had.box;
  }
  function draw() {
    // Drawn again after every change of the outline: the list stays where it was scrolled to, and
    // only if the current slide went out of sight is it scrolled, as little as shows it (mark).
    const top = ui.scroll.scrollTop;
    ui.scroll.textContent = "";
    let n = 0;
    // The gap between two items: a click puts the insertion line there; on hover (and on the line) three
    // small buttons sit on it, centred, the line clickable on both sides of them.
    const gap = (path, k) => {
      const zone = el("div", { className: "ws-gap" + (line && line.path.join(".") === path.join(".") && line.k === k ? " ws-insert" : "") });
      zone.dataset.path = path.join(".");
      zone.dataset.k = k;
      const icon = (svg, tip, run, cls) => {
        const b = button("", tip, (event) => { event.stopPropagation(); run(); }, "ws-gap-btn " + cls);
        b.innerHTML = svg;
        b.setAttribute("aria-label", tip.split(":")[0]);
        return b;
      };
      zone.append(el("span", { className: "ws-gap-btns" },
        icon(GAP_NEW, `New slide here (${window.SlideCore.keys.label("editor.new-slide")})`, () => { setLine(path, k, false); newSlide(); }, "ws-gap-new"),
        icon(GAP_LIBRARY, "Slides from the library, here", () => { setLine(path, k, false); library(); }, "ws-gap-library"),
        icon(GAP_SECTION, "Add section: a new section starts here; then click where it ends", () => title(path, k), "ws-split")));
      zone.addEventListener("click", (event) => { if (!event.target.closest("button")) setLine(path, k); });
      return zone;
    };
    const level = (items, path, into) => {
      items.forEach((item, k) => {
        into.append(gap(path, k));
        if (isChapter(item)) {
          const here = [...path, k];
          const shut = foldedSet().has(item.chapter), count = keysOf(item.items).length;
          const block = el("div", { className: "ws-group chapter depth" + Math.min(here.length, 4) + (shut ? " ws-folded" : "") });
          const caret = button("", `Collapse or expand this section (${window.SlideCore.keys.label("outline.fold")} ${window.SlideCore.keys.label("outline.unfold")} when it is selected)`, (event) => { event.stopPropagation(); setFold(here, !isFolded(here)); }, "ws-caret");
          caret.innerHTML = CARET;
          caret.setAttribute("aria-expanded", String(!shut));
          const head = el("div", { className: "ws-chapter", draggable: true }, caret,
            el("span", { className: "ws-title", title: "A section, as in PowerPoint: double-click to rename; drag to move it with all it holds" }, item.chapter),
            el("span", { className: "ws-fold-count", title: `${count} slide${count === 1 ? "" : "s"} in it, folded away` }, `(${count})`),
            button("⋯", "Rename, move, merge, remove", (event) => chapterMenu(here, event.clientX, event.clientY), "ws-more"));
          head.dataset.path = here.join(".");
          head.querySelector(".ws-title").addEventListener("dblclick", () => rename(here));
          // A click selects the section; with Ctrl its slides join (or leave) the slides chosen, with Shift the
          // slides from the last one chosen to the section's last are chosen (slides are what several are made of).
          head.addEventListener("click", (event) => {
            if (event.target.closest("button, input")) return;
            const inside = keysOf(chapterAt(deck.outline, here).items);
            if ((event.ctrlKey || event.metaKey) && inside.length) {
              selectedSection = null;
              if (!chosen.size) chosen.add(current());
              const all = inside.every((k) => chosen.has(k));
              inside.forEach((k) => (all ? chosen.delete(k) : chosen.add(k)));
              anchor = tip = inside[inside.length - 1];
              ui.list.focus();
              mark();
            } else if (event.shiftKey && anchor !== null && inside.length) choose(inside[inside.length - 1], { shiftKey: true });
            else selectSection(here);
          });
          head.addEventListener("contextmenu", (event) => { event.preventDefault(); selectSection(here); chapterMenu(here, event.clientX, event.clientY); });
          block.append(head);
          level(item.items, here, block);
          into.append(block);
          return;
        }
        const i = item._k, slide = deck.slides[i] || {};
        n += 1; // every slide has its number, a hidden one too (struck through), as in PowerPoint
        const users = (slide.shared || {}).users || [];
        // A hidden slide keeps its place's number, struck through, and a crossed eye (as in PowerPoint);
        // a linked slide (the same file in other presentations, Google's "linked slides") has a chain.
        const hideKey = window.SlideCore.keys.label("outline.hide"), hideSaid = hideKey ? ` (${hideKey})` : "";
        const eye = button("", item.hidden ? `Hidden: skipped when presenting. Click to show it${hideSaid}` : `Shown when presenting. Click to hide it${hideSaid}`, (event) => { event.stopPropagation(); act("hide", i, [i]); }, "ws-eye");
        eye.innerHTML = item.hidden ? EYE_OFF : EYE;
        eye.setAttribute("aria-label", item.hidden ? "Hidden; show it when presenting" : "Shown; hide it when presenting");
        // The chain is a button: where else the slide is, and a copy just for this presentation (Benjamin, 2026-12-28).
        const others = [...new Set(users.map((u) => u.title))];
        const linked = users.length > 0 && button("", `Linked: also in ${others.join(", ")}. Click for where it is used, or to unlink it`, (event) => {
          event.stopPropagation();
          window.SlideMenu.open(linked, [
            { heading: `Linked: also in ${others.length === 1 ? others[0] : others.length + " other presentations"}` },
            { label: "See where it is used…", tip: "Every presentation that shows this slide, each place opening there", run: () => window.SlideUses.open(linked, { deck, view, api, slide: slide.file }) },
            { label: "Unlink: a copy just for this presentation", tip: "This presentation gets a slide of its own; the others keep the linked one and no longer follow changes made here", run: () => ownCopy(slide.file) },
          ], { gap: 4, label: "Linked slide", focus: true });
        }, "ws-shared");
        if (linked) { linked.innerHTML = CHAIN; linked.setAttribute("aria-label", `Linked slide: also in ${others.join(", ")}`); linked.setAttribute("aria-haspopup", "menu"); }
        const row = el("div", { className: "ws-row" + (item.hidden ? " hidden" : ""), draggable: true, title: item.slide + (item.hidden ? " (hidden: skipped when presenting)" : "") },
          el("div", { className: "ws-side" }, el("b", { className: item.hidden ? "ws-struck" : "" }, String(n)),
            eye,
            slide.times > 1 && el("i", { className: "ws-times", title: `This presentation shows this slide at ${slide.times} places: it is one file, and a change made at one shows at all` }, "×" + slide.times),
            linked));
        row.dataset.i = i;
        row.dataset.slide = item.slide;
        row.dataset.width = Math.max(96, WIDTH - 10 * path.length);
        row.addEventListener("click", (event) => choose(i, event));
        row.addEventListener("contextmenu", (event) => {
          event.preventDefault();
          if (!chosen.has(i) || chosen.size < 2) choose(i, {});
          slideMenu(event.clientX, event.clientY);
        });
        into.append(row);
      });
      into.append(gap(path, items.length));
    };
    level(deck.outline, [], ui.scroll);
    // The pictures are copies of the slides as they stand in the page, made a few at a time. Until
    // its picture comes, a row holds a box of the picture's size, so the list has its full height
    // at once and can be put back where it was.
    const rows = [...ui.scroll.querySelectorAll(".ws-row")].filter((row) => {
      const kept = again(row);
      if (kept) row.append(kept);
      return !kept;
    });
    for (const row of rows) {
      const width = Number(row.dataset.width), held = el("div", { className: "reveal ws-thumb" });
      Object.assign(held.style, { width: width + "px", height: Math.round(width * view.config.height / view.config.width) + "px" });
      row.append(held);
    }
    ui.scroll.scrollTop = top;
    const some = () => { rows.splice(0, 6).forEach(thumb); if (rows.length) setTimeout(some, 0); };
    some();
    mark();
  }
  function mark() {
    if (held) return; // (the list is drawn again in a moment: holdList)
    const now = current();
    // The slide on show is never folded away: the sections around it open (Find, Page Down, a link to it).
    if (selectedSection === null && !line) {
      const row = ui.scroll.querySelector(`.ws-row[data-i="${now}"]`);
      for (let block = row && row.closest(".ws-folded"); block; block = block.parentElement && block.parentElement.closest(".ws-folded")) {
        const head = block.querySelector(":scope > .ws-chapter");
        const c = head && chapterAt(deck.outline, head.dataset.path.split(".").map(Number));
        if (c) foldedSet().delete(c.chapter);
        block.classList.remove("ws-folded");
        if (head) head.querySelector(".ws-caret").setAttribute("aria-expanded", "true");
        saveFolded();
      }
    }
    ui.scroll.querySelectorAll(".ws-gap").forEach((zone) => zone.classList.toggle("ws-insert", !!line && zone.dataset.path === line.path.join(".") && Number(zone.dataset.k) === line.k));
    ui.list.classList.toggle("ws-lined", !!line);
    ui.list.classList.toggle("ws-section-chosen", selectedSection !== null);
    ui.scroll.querySelectorAll(".ws-chapter[data-path]").forEach((head) => head.classList.toggle("current", head.dataset.path === selectedSection));
    ui.scroll.querySelectorAll(".ws-row").forEach((row) => {
      const is = Number(row.dataset.i) === now && !line && selectedSection === null; // (with the insertion line or a section selected, no slide is)
      row.classList.toggle("current", is);
      row.classList.toggle("chosen", chosen.size > 1 && chosen.has(Number(row.dataset.i)));
      if (is) row.scrollIntoView({ block: "nearest" });
    });
    ui.count.textContent = chosen.size > 1 ? `${chosen.size} chosen` : "";
    markEnding();
  }
  const range = (from, to) => { const all = keysOf(deck.outline), a = all.indexOf(from), b = all.indexOf(to); return a < 0 || b < 0 ? [to] : all.slice(Math.min(a, b), Math.max(a, b) + 1); };
  // A click chooses the slide; with Ctrl it adds the slide to those chosen or takes it away; with Shift it chooses everything from the last one to this.
  function choose(slide, event) {
    line = null;
    selectedSection = null;
    if (event.shiftKey && anchor !== null) { chosen = new Set(range(anchor, slide)); tip = slide; } else if (event.ctrlKey || event.metaKey) {
      if (!chosen.size) chosen.add(current());
      if (chosen.has(slide)) chosen.delete(slide); else chosen.add(slide);
      anchor = tip = slide;
    } else { chosen = new Set([slide]); anchor = tip = slide; }
    if (!(event.ctrlKey || event.metaKey)) view.go(slide);
    ui.list.focus();
    mark();
  }

  function keys(event) {
    if (event.target.closest("input, select") || lone()) return;
    if (ending) { if (endingKeys(event)) { event.preventDefault(); event.stopPropagation(); } return; }
    // Named actions with keys from the preferences (core.js, keys); Esc is the list's own.
    const is = (action, options) => window.SlideCore.keys.is(event, action, options);
    const all = keysOf(deck.outline), now = current();
    let done = true;
    if (selectedSection !== null && !is("editor.undo")) {
      // A section selected: Delete asks what to do, F2 or Enter renames, Esc lets go; ↓ its first slide, ↑ the one before it.
      const path = selectedSection.split(".").map(Number), inside = keysOf(chapterAt(deck.outline, path).items);
      if (is("outline.delete") || event.key === "Backspace") removeSection(path);
      else if (is("outline.rename") || event.key === "Enter") { selectedSection = null; mark(); rename(path); }
      else if (event.key === "Escape") { selectedSection = null; chosen = new Set([now]); mark(); }
      else if (is("outline.fold")) { if (!isFolded(path)) setFold(path, true); }
      else if (is("outline.unfold")) { if (isFolded(path)) setFold(path, false); }
      else if (is("outline.down")) {
        // Into its first slide; past it when it is folded (to what follows it).
        if (!isFolded(path) && inside.length) choose(inside[0], {});
        else { const { all: list, at } = stopOf(null, path); goStop(list.slice(at).find((s) => !(s.path ? s.path.join(".").startsWith(path.join(".")) : inside.includes(s.k)))); }
      } else if (is("outline.up")) { const { all: list, at } = stopOf(null, path); goStop(list[at - 1]); }
      else if (is("outline.menu")) { const box = ui.scroll.querySelector(".ws-chapter.current").getBoundingClientRect(); chapterMenu(path, box.right - 20, box.top + 10); }
      else done = false;
      if (done) { event.preventDefault(); event.stopPropagation(); }
      return;
    }
    if (line && !is("editor.undo")) {
      // The insertion line: a slide added there, the slide above or below it, Esc clears it; what acts on
      // selected slides does nothing (none is selected), Ctrl+V and Ctrl+M reach the list's paste and the editor.
      if (is("outline.new-slide")) newSlide(undefined, true);
      else if (is("outline.up") || is("outline.down")) { const to = besideLine(is("outline.up") ? -1 : 1); if (to !== null) choose(to, {}); }
      else if (event.key === "Escape") { closeMenu(); line = null; chosen = new Set([now]); mark(); }
      else if (is("outline.delete") || is("outline.hide") || is("outline.duplicate") || is("outline.move-up") || is("outline.move-down") || is("outline.rename") || is("outline.menu")) { /* nothing selected */ }
      else done = false;
      if (done) { event.preventDefault(); event.stopPropagation(); }
      return;
    }
    if (is("editor.undo")) { if (window.SlideWorkspace && window.SlideWorkspace.undo) window.SlideWorkspace.undo(); else undo(); }
    else if (is("outline.select-all")) { chosen = new Set(all); anchor = all[0]; tip = all[all.length - 1]; mark(); }
    else if (is("outline.move-up") || is("outline.move-down")) act("step", picked()[0], picked(), is("outline.move-up") ? -1 : 1);
    else if (is("outline.up", { shift: true }) || is("outline.down", { shift: true })) {
      const up = is("outline.up", { shift: true });
      const from = event.shiftKey && tip !== null ? tip : now;
      const to = all[Math.max(0, Math.min(all.length - 1, all.indexOf(from) + (up ? -1 : 1)))];
      if (event.shiftKey) { anchor = anchor === null ? now : anchor; tip = to; chosen = new Set(range(anchor, to)); ui.scroll.querySelector(`.ws-row[data-i="${to}"]`).scrollIntoView({ block: "nearest" }); mark(); } else {
        // (A folded section is one stop: ↑ or ↓ next to it selects it.)
        const { all: list, at } = stopOf(now);
        goStop(list[Math.max(0, Math.min(list.length - 1, at + (up ? -1 : 1)))]);
      }
    } else if (is("outline.first") || is("outline.last")) choose(all[is("outline.first") ? 0 : all.length - 1], {});
    else if (is("outline.hide")) act("hide", picked()[0], picked());
    else if (is("outline.new-slide")) newSlide(undefined, true);
    else if (is("outline.duplicate")) act("duplicate", "made", picked());
    else if (is("outline.delete")) remove();
    else if (is("outline.rename")) { const at = findK(deck.outline, now); if (at && at.path.length) rename(at.path); } else if (is("outline.menu")) {
      const box = ui.scroll.querySelector(".ws-row.current").getBoundingClientRect();
      slideMenu(box.right - 20, box.top + 20);
    } else if (event.key === "Escape" && chosen.size < 2 && window.SlideCore.shutPresented()) { /* the message after presenting, closed */ } else if (event.key === "Escape") { closeMenu(); chosen = new Set([now]); mark(); } else done = false;
    if (done) { event.preventDefault(); event.stopPropagation(); }
  }

  // Dragging: slides (all that are chosen) or a chapter, to a place between two items.
  function target(event) {
    const zone = event.target.closest(".ws-gap");
    if (zone) return zone;
    const row = event.target.closest(".ws-row, .ws-chapter");
    if (!row) return null;
    if (row.classList.contains("ws-chapter")) return row.parentElement.previousElementSibling; // before the chapter
    const box = row.getBoundingClientRect();
    return event.clientY < box.top + box.height / 2 ? row.previousElementSibling : row.nextElementSibling;
  }
  function dragOver(event) {
    if (!dragged) return;
    const zone = target(event);
    ui.scroll.querySelectorAll(".ws-drop").forEach((old) => old.classList.remove("ws-drop"));
    if (!zone) return;
    event.preventDefault();
    zone.classList.add("ws-drop");
  }
  function drop(event) {
    const zone = target(event), what = dragged;
    dragged = null;
    ui.scroll.querySelectorAll(".ws-drop").forEach((old) => old.classList.remove("ws-drop"));
    if (!zone || !what) return;
    event.preventDefault();
    const path = zone.dataset.path ? zone.dataset.path.split(".").map(Number) : [], k = Number(zone.dataset.k);
    if (what.slides) act("move", what.slides[0], what.slides, path, k);
    else act("carry", keysOf(chapterAt(deck.outline, what.chapter).items).concat(current())[0], what.chapter, path, k);
  }

  function start(given) {
    ({ api, view, el, button, stored, store, AT } = given);
    deck = view.deck;
    number(deck.outline);
    setTimeout(() => starter("plain"), 200); // (New slide's starting text, ready before it is asked for)
    const came = stored(AT, null);
    if (came && Array.isArray(came.chosen)) chosen = new Set(came.chosen.filter((k) => Number.isInteger(k)));
    ui.scroll = el("div", { className: "ws-scroll" });
    ui.count = el("span", { className: "ws-count" });
    // No New slide button of the list's own (Benjamin via RELAY, 2026-12-03): the bar's New slide ▾ is the
    // one, and the gap above the first slide offers the same through its buttons (the insertion line).
    ui.list = el("aside", { className: "edit-ui ws-ui ws-list", tabIndex: 0 },
      ui.scroll,
      el("div", { className: "ws-foot" }, ui.count));
    // A click anywhere but the list ends the insertion line (the slide, the room around it, a panel, the menus; Benjamin
    // via RELAY, as PowerPoint and Word), and the slide on show, the one above the line, is lit again. The row's New
    // slide and its ▾ menu still use it, as PowerPoint's ribbon button does.
    document.addEventListener("pointerdown", (event) => {
      const t = event.target;
      if (!line || !t || !t.closest || t.closest(".ws-list") || t.closest('[data-tool="new-slide"], [data-tool="new-slide-layout"], .tb-menu, .edit-dialog, dialog')) return;
      clearLine();
    }, true);
    ui.list.classList.toggle("lone", lone());
    ui.list.setAttribute("aria-label", "The presentation's outline: arrows choose, Shift and Ctrl choose several, Alt+arrows move, " + (window.SlideCore.keys.label("outline.hide") || "Hide slide in the right-click menu") + " hides, Delete removes, Enter adds a slide"); // (no key is bound to hide by default)
    ui.list.addEventListener("keydown", keys);
    // While a section's end is asked for, the pointer lights what it would hold and a click takes it;
    // nothing else in the list reacts to it meanwhile.
    ui.scroll.addEventListener("pointermove", (event) => {
      if (!ending || ending.field) return;
      const end = endAt(event.target);
      if (end !== null && end !== ending.end) { ending.end = end; markEnding(); }
    });
    ui.scroll.addEventListener("click", (event) => {
      if (!ending || ending.field) return;
      event.preventDefault();
      event.stopPropagation();
      const end = endAt(event.target);
      if (end !== null) { ending.end = end; endChosen(); }
    }, true);
    ui.list.addEventListener("dragstart", (event) => { if (ending) event.preventDefault(); }, true);
    ui.list.addEventListener("contextmenu", (event) => { if (ending && !ending.field) { event.preventDefault(); event.stopPropagation(); } }, true);
    // (On the document, for the list holding focus: Firefox sends copy and paste to where the page's selection
    // is, often the slide last typed in, not to the focused list as Chromium does, and they were lost.)
    const listClip = (event) => {
      const focus = document.activeElement, target = event.target && event.target.closest ? event.target : null;
      if (lone() || !focus || !ui.list.contains(focus) || focus.closest("input, textarea, [contenteditable='true']")) return false;
      return !(target && !ui.list.contains(target) && target.closest("input, textarea, [contenteditable='true']"));
    };
    document.addEventListener("copy", (event) => { if (listClip(event) && !line) copySlides(event, false); });
    document.addEventListener("cut", (event) => { if (listClip(event) && !line) copySlides(event, true); });
    document.addEventListener("paste", (event) => { if (listClip(event) && slidesClipped()) { event.preventDefault(); pasteSlides(false); } });
    ui.list.addEventListener("dragstart", (event) => {
      const row = event.target.closest(".ws-row"), head = event.target.closest(".ws-chapter");
      if (lone()) { event.preventDefault(); return; }
      const grabbed = row ? Number(row.dataset.i) : null;
      if (row && !(chosen.has(grabbed) && chosen.size > 1)) { chosen = new Set([grabbed]); mark(); }
      dragged = row ? { slides: chosen.has(grabbed) ? keysOf(deck.outline).filter((k) => chosen.has(k)) : [grabbed] }
        : head ? { chapter: head.dataset.path.split(".").map(Number) } : null;
      if (dragged) ui.list.classList.add("dragging");
      if (dragged && event.dataTransfer) { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", "slide"); }
    });
    ui.list.addEventListener("dragover", dragOver);
    ui.list.addEventListener("drop", drop);
    ui.list.addEventListener("dragend", () => { dragged = null; ui.list.classList.remove("dragging"); ui.scroll.querySelectorAll(".ws-drop").forEach((old) => old.classList.remove("ws-drop")); });
    window.Reveal.on("slidechanged", () => {
      // Another slide came on by other means (the editor's own keys, say): it is the one chosen, unless it is among several that are.
      if (!chosen.has(current())) { chosen = new Set([current()]); anchor = tip = current(); }
      mark();
      missing();
    });
    setTimeout(missing, 0);
    let timer;
    document.addEventListener("deck-rendered", (event) => {
      clearTimeout(timer);
      timer = setTimeout(() => { const row = ui.scroll.querySelector(`.ws-row[data-i="${event.detail.index}"]`); if (row) thumb(row); }, 400);
    });
    return ui.list;
  }

  // A place of the talk that names a slide the library does not have (an id from another library,
  // a slide deleted by hand) shows "Missing slide", and here a search of the library to link that
  // place to a slide again, or to take it out.
  function missing() {
    const old = document.querySelector(".ws-relink");
    const at = current(), slide = deck.slides[at];
    if (old && Number(old.dataset.at) === at && slide && slide.missing) return;
    if (old) old.remove();
    if (!slide || !slide.missing || lone()) return;
    const input = el("input", { type: "search", placeholder: "Search the library: title, id, path, words", className: "ws-search" });
    input.setAttribute("aria-label", "Search the library for the slide to show here");
    const results = el("div", { className: "ws-relink-results" });
    const box = el("div", { className: "edit-ui ws-ui ws-relink" },
      el("b", {}, "Missing slide"),
      el("p", {}, "This place names ", el("code", {}, slide.missing), ", which is not in the library. Link it to a slide of the library:"),
      input, results,
      el("div", { className: "edit-choices" }, el("span", { className: "edit-gap" }),
        button("Take it out", "Take this place out of the presentation", () => act("remove", null, [at]))));
    box.dataset.at = at;
    const pick = (s) => act("relink", at, at, s.slide);
    const show = () => {
      const found = reuseSearch(input.value, "").slice(0, 8);
      results.replaceChildren(...found.map((r, i) => {
        const b = el("button", { type: "button", className: "ws-relink-hit" + (i === 0 ? " first" : ""), title: "Show this slide here" },
          el("b", {}, r.s.title), el("small", {}, ` ${r.s.id} · ${r.s.folder}`));
        b.addEventListener("click", () => pick(r.s));
        return b;
      }));
      if (!found.length) results.append(el("small", {}, input.value ? "Nothing in the library matches." : "Type to search."));
    };
    input.addEventListener("input", show);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") { const first = reuseSearch(input.value, "")[0]; if (first) pick(first.s); event.preventDefault(); }
      event.stopPropagation();
    });
    document.body.append(box);
    // An old path names its topic and name, which are good words to start the search with; an id is two random words.
    reuseLoad().then(() => { if (String(slide.missing).includes("/")) input.value = String(slide.missing).replace(/\/slide\.html$|\.html$/, "").replace(/[-/]+/g, " ").trim(); show(); input.focus(); }).catch(() => {});
  }

  // For the menu bar and the one Undo (menubar.js, workspace.js): the list's own commands, and when its last change was.
  function run(what) {
    if (lone()) return;
    const p = picked();
    if (what === "duplicate") act("duplicate", "made", p);
    else if (what === "delete") remove();
    else if (what === "up" || what === "down") act("step", p[0], p, what === "up" ? -1 : 1);
  }
  const lastChange = () => { const stack = stored(undoKey(), []); return stack.length ? stack[stack.length - 1].at || 1 : 0; };
  window.SlideOutline = { start, draw, act, apply, refresh, sync, newSlide, picture, missing, run, lastChange, remember,reuse: { open: library, load: reuseLoad, search: (q, topic) => reuseSearch(q, topic).map((r) => r.s.slide) }, drawn: () => redrawn, changes, undo, clone, slides: () => slidesOf(deck.outline),
    // The slides chosen: their paths, and their places in the talk.
    chosen: () => [...chosen].sort((a, b) => a - b).map(pathOf), chosenAt: () => [...chosen].sort((a, b) => a - b), outline: () => bare(deck.outline),
    // A new slide drawn before the server wrote it, until the server has (its saves wait for it: quickNew).
    pending: () => quick, starter, ready: (layout) => starters.has(layout || "plain") };
})();
