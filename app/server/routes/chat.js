// routes/chat.py carried over, reduced: the editor's Chat panel with Claude Code. Claude Code is a program on a
// computer and cannot be reached from a browser, so every chat address answers what the Python server answered
// on a computer where Claude Code is not installed (chat.available(): no `claude` command), with no chat kept:
// the panel says why there is no chat, and everything else in the editor works without it.
// app/backend/chat.py, proposals.py and claude_code.py are not carried over; what they answered in that case is
// written out here, address by address.
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py;
  S.routes = S.routes || {};
  const routes = S.routes.chat = S.routes.chat || {};

  // chat.available()'s reason, word for word.
  routes.WHY = "Claude Code is not installed here (there is no claude command), so there is no chat. Everything else in the editor works without it.";
  routes.WAIT = 25;  // seconds a poll is held open (chat.WAIT)
  // talk -> how many times something about its chat changed (chat.RUNTIME[talk]["seq"]; in memory only: a worker
  // that is stopped starts again at 0, as a server started again did)
  routes.SEQ = new Map();
  const waiting = new Set();  // those held open in get_chat_wait (chat.CHANGED)

  /** chat.bump: something about this talk's chat changed: wake whoever waits for it. */
  routes.bump = (talk) => {
    routes.SEQ.set(talk, (routes.SEQ.get(talk) || 0) + 1);
    for (const wake of [...waiting]) wake();
  };

  /** The presentation the editor's Chat panel is for, refused when it is not a plain name. */
  routes.chat_talk = async (asked) => {
    const talk = asked.deck || "";
    await S.deck.presentation_path(talk);
    return talk;
  };

  // The editor's Chat panel; nothing of it is in the presentation file.
  // (chat.describe where chats cannot be had and none was ever made: no chats, none connected, no turn running.)
  routes.get_chat = async (a) => {
    const talk = await routes.chat_talk(a);
    return { available: false, why: routes.WHY, library: S.deck.HOME, seq: routes.SEQ.get(talk) || 0, busy: null, queued: [], chats: [], connected: null };
  };

  // (chat.wait: waits until something about this talk's chat changed after `after`, or WAIT seconds have passed.)
  routes.get_chat_wait = async (a) => {
    const talk = await routes.chat_talk(a);
    const said = a.after || "0";
    if (!/^\s*[+-]?\d+\s*$/.test(said)) throw new S.ValueError(`invalid literal for int() with base 10: '${said}'`);
    const after = parseInt(said, 10);
    if ((routes.SEQ.get(talk) || 0) <= after) {
      const deadline = py.time() + routes.WAIT;
      while ((routes.SEQ.get(talk) || 0) <= after && py.time() < deadline) {
        let wake;
        const woken = new Promise((done) => { wake = done; });
        waiting.add(wake);
        await Promise.race([woken, py.sleep(Math.max(0, deadline - py.time()))]);
        waiting.delete(wake);
      }
    }
    return { seq: routes.SEQ.get(talk) || 0, busy: null, queued: [], last: null };
  };

  // (claude_code.sessions: Claude Code's sessions in the library folder; none where it keeps no folder.)
  routes.get_chat_sessions = async (a) => {
    await routes.chat_talk(a);
    return { sessions: [] };
  };

  // Claude's suggestions not yet decided (proposals.view): none, and where they would be worked on.
  routes.get_chat_suggestions = async (a) => {
    const talk = await routes.chat_talk(a);
    return { pieces: [], files: {}, work: py.path.join(".cache", "proposals", talk, "work") };
  };

  routes.post_chat = async (h, { path, request, text, name }) => {
    // The Chat panel. (In Python these wrote only the library's .cache/; here nothing is written.)
    if (!name) throw new S.DeckError("say which presentation the chat is for");
    const action = path.slice("/api/chat/".length), session = text("session");
    if (action === "send") {
      if (!text("text").trim()) throw new S.DeckError("the message is empty");
      throw new S.DeckError(routes.WHY);
    }
    if (action === "accept" || action === "discard") {
      // A suggestion of Claude's, decided. There are none: ids that name any are "no longer there".
      const ids = (Array.isArray(request.ids) ? request.ids : []).filter((i) => typeof i === "string");
      let done;
      if (action === "accept") {
        const busy = await S.deck.git_busy(S.deck.HOME);
        if (busy) return h.send_json({ error: busy }, 409);
        if (ids.length) throw new S.DeckError("those suggestions are no longer there (decided already, or changed by a newer turn)");
        done = { accepted: [], conflicts: [], history: "", files: {}, gone: [] };
      } else {
        done = { discarded: [] };
      }
      routes.bump(name);
      return h.send_json(done);
    }
    if (action === "new") {
      // (Python made a chat in .cache/chat.json all the same, to be used once Claude Code is installed. It never
      // can be here, so none is made, and the reason is said.)
      throw new S.DeckError(routes.WHY);
    }
    if (action === "connect") {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(session)) {
        throw new S.DeckError("that is not a Claude Code session id (it looks like 1b2c3d4e-…, 36 characters)");
      }
      throw new S.DeckError(routes.WHY);  // (Python listed the session under the presentation; see "new")
    }
    if (action === "disconnect") {
      routes.bump(name);
      return h.send_json({ connected: null });
    }
    if (action === "rename") {
      if (!text("title").split(/\s+/).filter(Boolean).length) throw new S.DeckError("a chat needs a name");
      throw new S.DeckError("this presentation has no such chat");
    }
    if (action === "forget") {
      routes.bump(name);
      return h.send_json({ ok: true });
    }
    if (action === "mode") {
      if (!["direct", "suggest"].includes(text("mode"))) throw new S.DeckError("the mode is direct or suggest");
      throw new S.DeckError("this presentation has no such chat");
    }
    if (action === "undo") {
      // A Direct turn's commit, reverted as a commit of its own: no chat has a turn.
      if (!/^[0-9a-f]{7,40}$/.test(text("commit"))) throw new S.DeckError("say which turn");
      throw new S.DeckError("this chat has no turn with that change");
    }
    return h.send_json({ error: "no such action" }, 404);
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: app/backend/chat.py, proposals.py and claude_code.py (the chats' list in .cache/chat.json, the
// turns, Claude's suggestions): "new" and "connect" with a real session id, which in Python added a chat to that
// list even without Claude Code, are refused with the reason there is no chat.
