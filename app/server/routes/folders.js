// Not carried over from Python (it has no such addresses): the folders of slides (app/server/folders.js; Benjamin,
// 2026-12-28). GET /api/folders lists them; POST /api/folders/new, /rename, /delete and /move change them, each one
// version with a plain title. A library that is read only refuses every one of them before it comes here (serve.js).
(function (root) {
  "use strict";
  const S = root.SlideServer;
  S.routes = S.routes || {};
  const routes = S.routes.folders = S.routes.folders || {};
  const commit = async (done, action) => done.touched.length && done.said ? S.routes.slides.versions.commit_now(done.touched, [["lib", "folders", done.said]], action) : "";
  const answer = async (h, done, action) => { const { touched, ...said } = done; return h.send_json({ ...said, history: await commit(done, action), folders: await S.folders.list() }); };

  // GET /api/folders: {folders: [{folder, count}], top: the slides in no folder, slides: all of them}.
  routes.get_folders = async (_a) => {
    const all = (await S.deck.library())[1];
    return { folders: await S.folders.list(), top: all.filter((s) => !s.topic).length, slides: all.length };
  };

  // POST /api/folders/new {name} · /rename {folder, to} · /delete {folder} (its slides stay, in no folder) ·
  // /move {slides: [ids or keys], to: a folder, a new one's name, or "" for no folder} ·
  // /keep-one {keep, drop: [slides the same as it]}: the presentations that show the others show `keep`, the others go.
  routes.post_folders = async (h, { path, request, text }) => {
    const act = path.slice("/api/folders/".length);
    if (act === "new") return h.send_json({ ...(await S.folders.make(text("name"))), folders: await S.folders.list() });
    if (act === "rename") return answer(h, await S.folders.rename(text("folder"), text("to")), "rename");
    if (act === "delete") return answer(h, await S.folders.remove(text("folder")), "move");
    if (act === "move") {
      const slides = Array.isArray(request.slides) ? request.slides.filter((s) => typeof s === "string" && s) : [];
      if (!slides.length) throw new S.DeckError("slides: the slides to move, by id");
      return answer(h, await S.folders.move(slides, text("to")), "move");
    }
    if (act === "keep-one") {
      const drop = Array.isArray(request.drop) ? request.drop.filter((s) => typeof s === "string" && s) : [];
      return answer(h, await S.folders.keep_one(text("keep"), drop), "delete");
    }
    return h.send_json({ error: "no such action" }, 404);
  };
})(typeof self !== "undefined" ? self : globalThis);
