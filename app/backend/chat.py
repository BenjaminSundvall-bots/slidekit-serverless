"""The editor's chats with Claude Code: one Claude Code session per presentation at a time.

A chat is a Claude Code session run in the library folder, so that it sees slides/ and
presentations/. Which sessions a presentation has used, and which one is connected, is kept in
the library's git-ignored local state, .cache/chat.json, never in the presentation file:

    {"talks": {"<talk>": {"connected": "<session id>" or null,
                          "chats": [{"id", "title", "named", "created", "last_used", "turns", "last", "preamble"}]}}}

A session is on one presentation's list at a time. What the panel shows of a chat is the
editor's own small log, .cache/chat/<session id>.jsonl (one line per turn: the message, the
answer's text, the tools used, the time it took). Turns made in a terminal (`claude --resume`)
are read from Claude Code's transcript when claude_code.py understands it, and otherwise the
panel says that there are turns it cannot show.

A turn is one `claude -p` process (claude_code.turn_command), started for the message and
ended with the answer, so nothing is left running between turns and a restart of the server
loses nothing. One turn runs at a time per presentation; a message sent meanwhile, or while a
terminal works in the same session, waits in a queue and goes next. The page follows a turn
by long polling (wait()): every change bumps a counter and wakes whoever waits.

A chat has a mode, chosen in the panel's header. Direct (the default): the session is a full
Claude Code session in the library, as a terminal one would be (auto mode: the web, the shell,
any file of the library, themes and layouts too), with only the hard limits refused (never
push, never write into the tool); what a turn changed is one commit, and Undo reverts it.
Suggest: slides and presentations are written only into the presentation's staging copy
(app/backend/proposals.py), shown in the editor as suggestions to accept or discard piece by piece.

Nothing here needs Claude Code: without it the state says why, and nothing is started.
"""
import datetime
import hashlib
import json
import os
import re
import subprocess
import threading
import time
import uuid

import claude_code
import deck
import history as versions
import places
import proposals
import shot

BASE = None  # this server's address, for drawing a picture of a slide ("show Claude this slide"); serve.py sets it

LOCK = threading.RLock()        # the state file and the runtime below
CHANGED = threading.Condition(LOCK)
RUNTIME = {}                    # talk -> {"seq", "busy": {...} or None, "queue": [...], "worker": Thread, "pids": set}
WAIT = 25                       # seconds a poll is held open


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="milliseconds")


def moment(text):
    """A time as written by the editor or by Claude Code ("…Z"), as something to sort by; 0 when it is not one."""
    try:
        return datetime.datetime.fromisoformat(str(text).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return 0.0


def cache_dir():
    return os.path.join(deck.HOME, ".cache")


def state_path():
    return os.path.join(cache_dir(), "chat.json")


def log_path(sid):
    return os.path.join(cache_dir(), "chat", f"{sid}.jsonl")


def load_state():
    found = places.read_json(state_path(), {}, dict_only=True)
    found.setdefault("talks", {})
    # The chats of a presentation are kept by its id (2026-12-01), so a renamed or moved folder keeps
    # them; a list kept by name before is taken over under the id.
    for key in list(found["talks"]):
        made = deck.presentation_id(key)
        if made != key and made not in found["talks"]:
            found["talks"][made] = found["talks"].pop(key)
    return found


def save_state(state):
    os.makedirs(cache_dir(), exist_ok=True)
    places.write_atomic(state_path(), json.dumps(state, indent=1, ensure_ascii=False) + "\n", suffix=".tmp")


def talk_state(state, talk):
    entry = state["talks"].setdefault(deck.presentation_id(talk), {})
    entry.setdefault("connected", None)
    entry.setdefault("chats", [])
    return entry


def find_chat(entry, sid):
    return next((c for c in entry["chats"] if c["id"] == sid), None)


def attached_to(state, sid):
    """The presentation whose list holds this session, or None."""
    return next((deck.name_of(talk) for talk, entry in state["talks"].items() if find_chat(talk_state(state, talk), sid)), None)


def runtime(talk):
    return RUNTIME.setdefault(talk, {"seq": 0, "busy": None, "queue": [], "worker": None, "pids": set(), "last": None})


def bump(talk):
    """Something about this talk's chat changed: wake whoever waits for it."""
    with CHANGED:
        runtime(talk)["seq"] += 1
        CHANGED.notify_all()


def read_log(sid):
    try:
        with open(log_path(sid), encoding="utf-8") as f:
            return [json.loads(line) for line in f if line.strip()]
    except (OSError, ValueError):
        return []


def append_log(sid, turn):
    os.makedirs(os.path.dirname(log_path(sid)), exist_ok=True)
    with open(log_path(sid), "a", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(turn, ensure_ascii=False) + "\n")


def available():
    """(True, "") or (False, why): whether chats can be had here at all."""
    if not claude_code.binary():
        return False, "Claude Code is not installed here (there is no claude command), so there is no chat. Everything else in the editor works without it."
    if deck.is_examples():
        # The tutorial that comes with the tool is the tool's own repository, which a chat must never change.
        return False, "The chat works in a slide library of your own, and this is the tutorial that comes with the tool. Make or choose a library with ./slide library init or ./slide library use."
    return True, ""


# ---------------------------------------------------------------- what a turn is told

def rules():
    """What the session is told once (and again when this text changes): where things are and how slides are written."""
    return "\n".join([
        "[From the slide editor] Messages in this session come from the slide editor of slide-deck "
        f"(the tool is at {deck.ROOT}; it is not yours to change). You work in the slide library {deck.HOME}:",
        "- A slide is a folder, slides/<topic>/<id>/: slide.html in it, and its own files (pictures, data, code) beside it. Its identity is its id, "
        "two words on its <section id=\"quiet-otter\">, which is also its folder's name; any number of presentations may name it, and it may be moved "
        "to another topic without breaking them. Its name is data-name=\"…\" on its <section> (else its first heading): never rename its folder.",
        "- A presentation is a folder, presentations/<name>/: presentation.json (its id, meta, theme and its \"outline\": slide references and sections), "
        "its brief.md, its own files, and exports/ (git-ignored). Its id (\"id\": \"brave-lynx\") is what names it; the folder may be renamed. It holds nothing of a slide, "
        "and names slides by id only: {\"slide\": \"quiet-otter\"}. `./slide list --library` and `./slide search` show each slide's id.",
        "- A new slide: `" + os.path.join(deck.ROOT, "slide") + " new <topic>/<words> --title \"…\"` makes the folder of a fresh id in that topic (it prints it). "
        "Making a folder by hand works too: a slide.html without an id gets one when the library is next read. Never copy an id to another slide; "
        "a copied folder gets a fresh id with a notice (`./slide copy` does it right).",
        "Rules for slide files:",
        "- slide.html is one <section id=\"…\"> (keep its id), one element per line, two spaces of indentation inside it.",
        "- Layouts are <section class=\"…\">: " + ", ".join(layout for layout in deck.layout_names() if layout != "plain") + " (none: plain).",
        "- Use the theme's tokens, never pixel sizes or colour codes: sizes size-xs size-s size-l size-xl size-xxl; colours tone-accent tone-muted "
        "tone-alert tone-ok; fonts font-heading font-serif font-mono; backgrounds bg-accent bg-dark bg-light bg-white.",
        "- Speaker notes go in <aside class=\"notes\">, the slide notes in <aside class=\"lecture-notes\"> before them. Little text on the slide.",
        "- Nothing about a presentation in a slide (its title, date, number, section): an empty <span data-meta=\"title\"></span> is filled per presentation.",
        "- A slide that other presentations show changes for all of them: say so, or propose a copy.",
        "- Pictures and other files of a slide lie in its folder and are named by their file name in slide.html (<img src=\"robot.svg\">). "
        "You may download one there (Bash, curl). A file another slide uses is copied into this slide's folder, never named across folders.",
        "- Comments: a slide's folder may hold comments.json, {\"comments\": [{\"id\", \"on\" (an element's id in slide.html; absent: the whole slide), "
        "\"text\", \"kind\": \"note\" or \"todo\", \"resolved\", \"answer\", \"by\", \"made\"}]}. A \"todo\" is an instruction for you. Asked to do the comments, "
        "carry out each open todo on its slide (the element it is on), then set \"resolved\": true on it and write in \"answer\" one plain sentence of what you did "
        "(or why not). A \"note\" is the person's own: leave it unless asked. Never put comments in slide.html; they are never shown or exported. "
        "A comment may have \"area\" ([x, y, width, height]: the place it is about, \"put something here\") and \"marks\" (pen strokes, arrows, boxes) in the "
        "slide's 1280x720 coordinates: before carrying it out, look at them with ./slide shot <presentation> <slide id> --comments and Read the picture "
        "(each comment's marks carry its number, c3: 3).",
        "What you can do: you are a full Claude Code session in the library. You may read and fetch the web (WebFetch, WebSearch; the links "
        "in speaker notes, say), run commands (Bash), and read and write anything in the library: slides/, presentations/, and "
        "themes and layouts of its own.",
        f"- A theme is a folder themes/<name>/ with theme.json and theme.css; a layout is one file layouts/<name>.json. Copy the form of the "
        f"tool's own: {os.path.join(deck.APP, 'theme', 'themes', 'generic')}/ and {os.path.join(deck.APP, 'theme', 'layouts')}/ "
        "(theme.json: name, label, palette with the roles accent background text heading muted panel alert ok as #rrggbb, scheme light or dark, "
        "code colours, type, fonts, footer, header, frame, logos; a layout: name, label, slots with x y w h in slide pixels of 1280x720 and default (heading, text or picture: what a new slide has there), positioned). "
        "Light and dark are two themes: a dark one may say \"extends\": \"<the light one>\" and give only its palette, scheme and code colours "
        f"(as {os.path.join(deck.APP, 'theme', 'themes', 'generic-dark')}/). "
        "A library theme or layout of the same name as the tool's wins over it. A presentation uses a theme by \"theme\": {\"name\": …} in its presentation file.",
        f"- Check your own work: `{os.path.join(deck.ROOT, 'slide')} shot <talk> <n>` (n from 1 as in the editor's list, or a slide's path "
        "its id, or its folder topic/name) draws a slide to a PNG and prints where; Read it. Look for text that overflows, elements that overlap, "
        "too little contrast, before you say you are done.",
        "Each turn says its mode. Direct: write the real files; the editor makes what you changed in the turn one commit the person can undo, "
        "so do not commit yourself. Suggest: write slides and presentations only into the staging folder the turn names "
        "(.cache/proposals/<talk>/work/, mirroring slides/ and presentations/); each changed element there is a suggestion the person accepts "
        "or discards piece by piece, so change only what you mean to; `slide shot … --staged` draws a slide as you would have it.",
        f"Hard limits: never push; never change the tool ({deck.ROOT}); stay inside the library {deck.HOME} unless the person says otherwise.",
        f"Details: {os.path.join(deck.ROOT, 'docs', 'WORKFLOW.md')} and the pages of {os.path.join(deck.ROOT, 'docs', 'manual')}.",
    ])


def context(talk, here=None, chosen=(), mode="direct"):
    """The line every turn starts with: which presentation, which slides are on screen and chosen, and the mode."""
    try:
        manifest = deck.load(talk)
    except deck.DeckError:
        manifest = {}
    files = deck.slide_files(talk) if manifest else []
    title = manifest.get("title") or (manifest.get("meta") or {}).get("title") or talk
    line = f"[Editor] Presentation \"{title}\" (id {deck.presentation_id(talk)}): {os.path.relpath(deck.presentation_path(talk), deck.HOME)}"
    brief = deck.brief_path(talk)
    if os.path.isfile(brief):
        line += f" (its brief: {os.path.relpath(brief, deck.HOME)})"
    line += "."

    def named(n):
        return f"slide {n + 1} (slides/{files[n]})" if isinstance(n, int) and 0 <= n < len(files) else None
    if named(here):
        line += f" On screen: {named(here)}."
    picked = [named(n) for n in chosen if named(n) and n != here]
    if picked:
        line += " Also chosen in the outline: " + ", ".join(picked) + "."
    if mode == "suggest":
        line += f" Mode: suggest. Write slides and presentations in .cache/proposals/{talk}/work/ (slides/…, presentations/…), not the real ones."
        try:
            waiting = proposals.pieces(talk)
        except (deck.DeckError, OSError):
            waiting = []
        if waiting:
            line += (f" {len(waiting)} of your suggestions are not decided yet; they are in that folder already, "
                     "so build on them or take them back there.")
    else:
        line += " Mode: direct. Write the real files; do not commit."
    return line


def fingerprint(text):
    return hashlib.sha1(text.encode("utf-8")).hexdigest()[:12]


# ---------------------------------------------------------------- what the panel asks for

MODES = ("direct", "suggest")


def mode_of(chat):
    """Direct (Claude writes the real files; a turn is one commit that can be undone) unless the chat was set to Suggest."""
    return chat.get("mode") if chat.get("mode") in MODES else "direct"


def chat_view(state, talk, chat):
    """A chat as the panel lists it."""
    return {k: chat.get(k) for k in ("id", "title", "created", "last_used", "turns", "last")} | {"mode": mode_of(chat)} | {
        "terminal": claude_code.resume_command(deck.HOME, chat["id"]), "connected": talk_state(state, talk)["connected"] == chat["id"]}


def history(sid):
    """The turns to show: the editor's own log, with turns made outside the editor read from
    Claude Code's transcript where it is understood. (turns, note)"""
    log = read_log(sid)
    shown = [{"user": t.get("user", ""), "reply": t.get("reply", ""), "tools": t.get("tools", []), "at": t.get("at", ""),
              "ms": t.get("ms"), "cost": t.get("cost"), "ok": t.get("ok", True), "error": t.get("error", ""), "changed": t.get("changed", []),
              "commit": t.get("commit", ""), "undone": t.get("undone", ""), "mode": t.get("mode", ""),
              "suggested": t.get("suggested", 0), "suggested_files": t.get("suggested_files", []), "picture": t.get("picture", False)} for t in log]
    read = claude_code.turns(deck.HOME, sid)
    if not read["ok"]:
        # Without the transcript nothing can be said about turns made elsewhere, unless it is
        # plain that there were some: a session connected from outside with no turn of ours yet.
        return shown, "" if log else read["why"] + "; turns made in a terminal are not shown here."
    sent = {" ".join(t.get("sent", "").split()) for t in log}
    outside = [{"user": t["prompt"], "reply": t["reply"], "tools": t["tools"], "at": t["at"], "outside": True}
               for t in read["turns"] if " ".join(t["prompt"].split()) not in sent]
    merged = sorted(shown + outside, key=lambda t: moment(t.get("at")))
    note = f"{len(outside)} turn{'s' if len(outside) != 1 else ''} made outside the editor, read from Claude Code's transcript." if outside else ""
    return merged, note


def describe(talk):
    """Everything the panel needs: whether chats can be had, the connected chat and its
    history, this presentation's other chats, and whether a turn is running."""
    ok, why = available()
    with LOCK:
        state = load_state()
        entry = talk_state(state, talk)
        live = runtime(talk)
        chats = sorted(entry["chats"], key=lambda c: moment(c.get("last_used") or c.get("created")), reverse=True)
        out = {"available": ok, "why": why, "library": deck.HOME, "seq": live["seq"],
               "busy": dict(live["busy"]) if live["busy"] else None, "queued": [q["text"] for q in live["queue"]],
               "chats": [chat_view(state, talk, c) for c in chats], "connected": None}
        sid = entry["connected"]
        chat = find_chat(entry, sid) if sid else None
    if chat:
        turns, note = history(sid)
        out["connected"] = {**chat_view(state, talk, chat), "history": turns, "note": note,
                            "terminal_busy": claude_code.live(sid, live["pids"]) if not live["busy"] else False}
    return out


def wait(talk, after):
    """Waits until something about this talk's chat changed after `after`, or a while has passed."""
    deadline = time.time() + WAIT
    with CHANGED:
        while runtime(talk)["seq"] <= after and time.time() < deadline:
            CHANGED.wait(deadline - time.time())
        live = runtime(talk)
        return {"seq": live["seq"], "busy": dict(live["busy"]) if live["busy"] else None,
                "queued": [q["text"] for q in live["queue"]], "last": live["last"]}


def claude_sessions(talk):
    """Recent Claude Code sessions in the library folder, with the presentation each is on, for "Connect to another session…"."""
    state = load_state()
    return [{**s, "attached": attached_to(state, s["id"])} for s in claude_code.sessions(deck.HOME)]


class Busy(deck.DeckError):
    """A turn is running: the chat cannot be switched or left now."""


def refuse_while_busy(talk):
    if runtime(talk)["busy"] or runtime(talk)["queue"]:
        raise Busy("Claude is working on a turn in this chat; wait until it has answered.")


def new_chat(talk):
    """A new session for this presentation, connected. It is made in Claude Code on its first turn."""
    with LOCK:
        refuse_while_busy(talk)
        state = load_state()
        entry = talk_state(state, talk)
        sid = str(uuid.uuid4())
        entry["chats"].append({"id": sid, "title": "New chat", "named": False, "created": now(), "last_used": now(), "turns": 0, "last": "", "fresh": True})
        entry["connected"] = sid
        save_state(state)
    bump(talk)
    return sid


def set_mode(talk, sid, mode):
    """Direct or Suggest, for one chat; the next turn goes that way (a running one is not changed)."""
    if mode not in MODES:
        raise deck.DeckError("the mode is direct or suggest")
    with LOCK:
        state = load_state()
        chat = find_chat(talk_state(state, talk), sid)
        if not chat:
            raise deck.DeckError("this presentation has no such chat")
        chat["mode"] = mode
        save_state(state)
    bump(talk)


def connect(talk, sid, move=False):
    """Connects a session to this presentation: one of its own chats, or one from Claude Code's
    listing or pasted. A session listed on another presentation is moved only with `move`."""
    if not claude_code.is_session_id(sid):
        raise deck.DeckError("that is not a Claude Code session id (it looks like 1b2c3d4e-…, 36 characters)")
    with LOCK:
        refuse_while_busy(talk)
        state = load_state()
        entry = talk_state(state, talk)
        elsewhere = attached_to(state, sid)
        if elsewhere and elsewhere != talk:
            if not move:
                return {"elsewhere": elsewhere}
            refuse_while_busy(elsewhere)
            other = talk_state(state, elsewhere)
            other["chats"] = [c for c in other["chats"] if c["id"] != sid]
            if other["connected"] == sid:
                other["connected"] = None
        if not find_chat(entry, sid):
            read = claude_code.turns(deck.HOME, sid)
            listed = read.get("turns") or []
            entry["chats"].append({"id": sid, "title": read.get("title") or (listed[0]["prompt"].strip().splitlines()[0][:80] if listed else "Connected session"),
                                   "named": bool(read.get("title")), "created": now(), "last_used": now(), "turns": len(listed),
                                   "last": (listed[-1]["prompt"].strip().splitlines() or [""])[0][:120] if listed else ""})
        find_chat(entry, sid)["last_used"] = now()
        entry["connected"] = sid
        save_state(state)
    bump(talk)
    if elsewhere and elsewhere != talk:
        bump(elsewhere)
    return {"connected": sid}


def disconnect(talk):
    """The chat is detached from the panel; the session and the list keep it."""
    with LOCK:
        refuse_while_busy(talk)
        state = load_state()
        talk_state(state, talk)["connected"] = None
        save_state(state)
    bump(talk)


def rename(talk, sid, title):
    title = " ".join(str(title or "").split())[:80]
    if not title:
        raise deck.DeckError("a chat needs a name")
    with LOCK:
        state = load_state()
        chat = find_chat(talk_state(state, talk), sid)
        if not chat:
            raise deck.DeckError("this presentation has no such chat")
        chat["title"], chat["named"] = title, True
        save_state(state)
    bump(talk)


def rename_talk(old, new):
    """A presentation's file got another name: its chats go with it."""
    with LOCK:
        refuse_while_busy(old)
        state = load_state()
        # (Kept by id: a presentation renamed keeps its id, so this only moves a list still kept by name.)
        if old in state["talks"] and deck.presentation_id(new) not in state["talks"]:
            state["talks"][deck.presentation_id(new)] = state["talks"].pop(old)
            save_state(state)


def forget(talk, sid):
    """Takes a chat off this presentation's list. The session itself stays in Claude Code."""
    with LOCK:
        state = load_state()
        entry = talk_state(state, talk)
        if entry["connected"] == sid:
            refuse_while_busy(talk)
            entry["connected"] = None
        entry["chats"] = [c for c in entry["chats"] if c["id"] != sid]
        save_state(state)
    bump(talk)


# ---------------------------------------------------------------- a turn

def send(talk, text, here=None, chosen=(), picture=False):
    """A message for this presentation's chat: started now, or queued behind the turn that runs.
    Without a connected chat a new one is made. With `picture`, a picture of the slide on screen
    (as saved) is drawn when the turn starts, and Claude is told where it is."""
    text = str(text or "").strip()
    if not text:
        raise deck.DeckError("the message is empty")
    ok, why = available()
    if not ok:
        raise deck.DeckError(why)
    deck.load(talk)  # a talk that is not there is refused here
    with LOCK:
        state = load_state()
        if not talk_state(state, talk)["connected"]:
            new_chat(talk)
        live = runtime(talk)
        live["queue"].append({"text": text, "here": here, "chosen": [n for n in chosen if isinstance(n, int)][:50], "picture": bool(picture) and isinstance(here, int)})
        queued = bool(live["busy"]) or len(live["queue"]) > 1
        if not live["worker"] or not live["worker"].is_alive():
            live["worker"] = threading.Thread(target=work, args=(talk,), daemon=True)
            live["worker"].start()
    bump(talk)
    return {"queued": queued}


def work(talk):
    """The one thread per presentation that runs its turns, one after the other."""
    live = runtime(talk)
    while True:
        with LOCK:
            if not live["queue"]:
                live["worker"] = None
                return
            state = load_state()
            sid = talk_state(state, talk)["connected"]
        if not sid:
            with LOCK:
                live["queue"].clear()
            bump(talk)
            continue
        # A terminal working in the same session writes it now: the message waits for it.
        if claude_code.live(sid, live["pids"]):
            with LOCK:
                live["busy"] = {"user": "", "reply": "", "tools": [], "started": time.time(), "terminal": True}
            bump(talk)
            time.sleep(2)
            continue
        with LOCK:
            message = live["queue"].pop(0)
        run(talk, sid, message)


SKIPPED = (".git", ".cache", "exports", "node_modules")  # what a turn's changes are not looked for in


def files_now():
    """What the library holds, in short (time and size per file), to see what a turn changed."""
    seen = {}
    for folder, dirs, files in os.walk(deck.HOME):
        if folder == deck.HOME:
            dirs[:] = [d for d in dirs if d not in SKIPPED and not d.startswith(".")]
        for file in files:
            path = os.path.join(folder, file)
            try:
                info = os.stat(path)
            except OSError:
                continue
            seen[path] = (info.st_mtime_ns, info.st_size)
    return seen


def head():
    known, out = deck.git(deck.HOME, "rev-parse", "HEAD")
    return out.strip() if known else ""


def permissions(mode, work):
    """How far a turn may go. Direct: everything a terminal session in the library may, by
    Claude Code's own judgement (auto mode), except the hard limits: never push, never write
    into the tool. Suggest: as before, slides and presentations are written only into the
    staging copy; it may still read, fetch the web and draw slides."""
    tool = "//" + deck.ROOT.lstrip("/") + "/**"
    limits = ["Bash(git push:*)", "Bash(git push)", f"Edit({tool})", f"Write({tool})", f"NotebookEdit({tool})"]
    if mode == "direct":
        return {"mode": "auto", "disallowed": limits}
    return {"mode": "dontAsk", "tools": ["Read", "Glob", "Grep", "Edit", "Write", "Bash", "WebFetch", "WebSearch"], "disallowed": limits,
            "allowed": ["Read", "Glob", "Grep", "WebFetch", "WebSearch", f"Bash({os.path.join(deck.ROOT, 'slide')} shot:*)"]
            + [f"{t}(//{os.path.join(work, '**').lstrip('/')})" for t in ("Edit", "Write")]}


def run(talk, sid, message):
    live = runtime(talk)
    with LOCK:
        state = load_state()
        entry = talk_state(state, talk)
        chat = find_chat(entry, sid) or {"id": sid, "fresh": False}
        full = rules()
        told = chat.get("preamble") == fingerprint(full)
        new = bool(chat.get("fresh"))
        mode = mode_of(chat)
    began = now()
    with LOCK:
        live["busy"] = {"user": message["text"], "reply": "", "tools": [], "started": time.time(), "terminal": False, "picture": bool(message.get("picture")), "mode": mode}
    bump(talk)
    # In Suggest, Claude writes slides and presentations only into the staging copy, brought up to the real files first (app/backend/proposals.py).
    work = proposals.prepare(talk)
    pending_before = {p["id"] for p in proposals.pieces(talk)}
    extra = ""
    if message.get("picture"):
        try:
            path = shot.draw(BASE, talk, message["here"] + 1) if BASE else None
            extra = (f"\n\n[Editor] The person attached a picture of slide {message['here'] + 1} as it is saved: "
                     f"{os.path.relpath(path, deck.HOME)}. Look at it (Read).") if path else ""
        except deck.DeckError as e:
            extra = f"\n\n[Editor] A picture of slide {message['here'] + 1} was asked for but could not be drawn: {e}."
    sent = (("" if told else full + "\n\n") + context(talk, message.get("here"), message.get("chosen") or (), mode) + extra + "\n\n" + message["text"])
    before = files_now()
    dirty_before = set(git_dirty())
    head_before = head()
    command = claude_code.turn_command(sid, new, read_dirs=[os.path.join(deck.ROOT, "docs"), os.path.join(deck.APP, "theme")], **permissions(mode, work))
    result, error, reply, said = None, "", "", []
    started = time.time()
    try:
        process = subprocess.Popen(command, cwd=deck.HOME, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace",
                                   env={**os.environ, "SLIDE_DECK_HOME": deck.HOME})
    except OSError as e:
        process, error = None, f"Claude Code could not be started: {e}"
    if process:
        live["pids"].add(process.pid)
        errors = []
        threading.Thread(target=lambda: errors.extend(process.stderr), daemon=True).start()
        try:
            process.stdin.write(sent)
            process.stdin.close()
        except OSError:
            pass
        streamed = False
        for line in process.stdout:
            got = claude_code.event(line, deck.HOME)
            if not got:
                continue
            for one in got["events"] if got["kind"] == "many" else [got]:
                with LOCK:
                    busy = live["busy"]
                    if one["kind"] == "text":
                        streamed = True
                        reply += one["text"]
                        busy["reply"] = reply
                    elif one["kind"] == "said":
                        said.append(one["text"])
                        if not streamed:
                            reply = "\n\n".join(said)
                            busy["reply"] = reply
                        else:
                            reply += "\n\n"
                    elif one["kind"] == "tool":
                        busy["tools"].append(one["summary"])
                        streamed = False if not said else streamed
                    elif one["kind"] == "result":
                        result = one
                bump(talk)
        process.wait()
        live["pids"].discard(process.pid)
        if not result or not result["ok"]:
            told_us = [line.strip() for line in errors if line.strip()]
            error = (result or {}).get("text") or (told_us[-1] if told_us else f"Claude Code stopped without an answer (exit code {process.returncode})")
    reply = "\n\n".join(said) if said else reply
    reply = reply.strip() or ((result or {}).get("text") or "").strip()
    changed = sorted(os.path.relpath(p, deck.HOME) for p in set(before) ^ set(files_now()) | {p for p, v in files_now().items() if before.get(p) not in (None, v)})
    if changed:
        deck._LIBRARY["at"] = deck._CHANGES["at"] = 0.0  # the library page and the dates look again
    recorded, commit = record_changes(changed, dirty_before, talk, head_before) if changed else ("", "")
    now_pending = proposals.pieces(talk)
    suggested = sorted({p["file"] for p in now_pending if p["id"] not in pending_before})
    turn = {"at": began, "user": message["text"], "sent": sent, "reply": reply, "tools": list(live["busy"]["tools"]),
            "ms": (result or {}).get("ms") or int((time.time() - started) * 1000), "cost": (result or {}).get("cost"),
            "ok": bool(result and result["ok"]), "error": error, "changed": changed, "history": recorded, "commit": commit, "mode": mode,
            "looks": any(p.startswith(("themes/", "layouts/")) for p in changed),
            "suggested": len([p for p in now_pending if p["id"] not in pending_before]), "suggested_files": suggested,
            "picture": bool(message.get("picture"))}
    append_log(sid, turn)
    with LOCK:
        state = load_state()
        chat = find_chat(talk_state(state, talk), sid)
        if chat:
            chat["last_used"] = now()
            if turn["ok"]:
                chat["turns"] = chat.get("turns", 0) + 1
                chat["preamble"] = fingerprint(full)
                chat.pop("fresh", None)
            chat["last"] = message["text"].strip().splitlines()[0][:120]
            if not chat.get("named") and chat.get("title") in ("New chat", "Connected session", ""):
                chat["title"] = message["text"].strip().splitlines()[0][:60]
            save_state(state)
        live["busy"] = None
        live["last"] = {"ok": turn["ok"], "error": error, "changed": changed, "ms": turn["ms"], "cost": turn["cost"], "suggested": turn["suggested"],
                        "commit": commit, "looks": turn["looks"]}
    bump(talk)


def git_dirty():
    """Files of the library that have changes not yet committed (untracked ones too)."""
    known, out = deck.git(deck.HOME, "status", "--porcelain", "-z", "-uall")
    if not known:
        return []
    return [os.path.join(deck.HOME, name) for name in deck.changed_paths(out)]


def record_changes(changed, dirty_before, talk, head_before=""):
    """What a turn wrote is one commit, as any change made in the editor is, except files that
    already had changes of someone's own before the turn: those are left for their owner.
    (recorded: "" or why no commit was made, the commit's id or "")."""
    paths = [os.path.join(deck.HOME, p) for p in changed if not p.startswith(".cache" + os.sep)]
    mine = [p for p in paths if p not in dirty_before]
    if not mine:
        return "", ""
    why = versions.commit_now(mine, versions.items_of(mine), "edit", "by Claude")  # (in Manual history: written, not committed)
    after = head()
    return why, after if not why and after and after != head_before else ""


def undo(talk, sid, commit):
    """Takes a Direct turn's commit back with git revert, as a commit of its own. Refused when a
    file of it was changed since (by hand, a later turn, the editor), so nothing is lost."""
    if not re.fullmatch(r"[0-9a-f]{7,40}", commit or ""):
        raise deck.DeckError("say which turn")
    with LOCK:
        refuse_while_busy(talk)
        log = read_log(sid)
        turn = next((t for t in log if t.get("commit") == commit), None)
        if not turn:
            raise deck.DeckError("this chat has no turn with that change")
        if turn.get("undone"):
            raise deck.DeckError("that turn was undone already")
        _, files = deck.git(deck.HOME, "diff-tree", "--no-commit-id", "--name-only", "-r", commit)
        files = [f for f in files.splitlines() if f]
        _, later = deck.git(deck.HOME, "log", "--format=%h", f"{commit}..HEAD", "--", *files)
        if later.strip():
            raise deck.DeckError("a file this turn changed was changed again since, in a later commit; undo that first, or change it back by hand")
        dirty = [f for f in files if os.path.join(deck.HOME, f) in set(git_dirty())]
        if dirty:
            raise deck.DeckError(f"{dirty[0]} has changes not saved in git since; save or drop them first")
        busy = deck.git_busy(deck.HOME)
        if busy:
            raise deck.DeckError(busy)
        done, why = deck.git(deck.HOME, "revert", "--no-edit", commit)
        if not done:
            deck.git(deck.HOME, "revert", "--abort")
            raise deck.DeckError("git could not take the turn back: " + (why.strip().splitlines() or ["no reason given"])[-1])
        turn["undone"] = head()
        os.makedirs(os.path.dirname(log_path(sid)), exist_ok=True)
        with open(log_path(sid), "w", encoding="utf-8", newline="\n") as f:
            f.write("".join(json.dumps(t, ensure_ascii=False) + "\n" for t in log))
        deck._LIBRARY["at"] = deck._CHANGES["at"] = 0.0
        runtime(talk)["last"] = {"ok": True, "error": "", "changed": files, "undone": commit, "looks": any(f.startswith(("themes/", "layouts/")) for f in files)}
    bump(talk)
    return {"undone": commit, "changed": files}
