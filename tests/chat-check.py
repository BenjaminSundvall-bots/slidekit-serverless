#!/usr/bin/env python3
"""Try the editor's Chat panel and the server behind it (app/backend/chat.py) with a fake Claude Code.

tests/fake-claude answers in stream-json as `claude -p` does and keeps a transcript where Claude
Code keeps its own, so this runs offline and costs nothing. Claude Code's folder is a temporary
one (CLAUDE_CONFIG_DIR), as is the library (fixture.py), so nothing real is read or changed.
Checked: a new chat and the flags of its turns, the preamble given once, a turn that writes a
slide (one commit), the busy state with a queued message and the refusals while busy, a failed
turn, everything kept across a restart of the server, rename, a second chat, switching,
disconnecting, recent chats, connecting a session started in a terminal (its turn read from the
transcript) and one that is another presentation's (moved only when asked), a terminal at work
in the session, forgetting, and the panel when there is no claude at all. Run by
`./slide check --browser`.

usage: chat-check.py [--shots DIR]
"""
import atexit
import json
import os
import subprocess
import sys
import time

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)
STUB = os.path.join(deck.ROOT, "tests", "fake-claude")


def main():
    def setup(work):
        deck.add_reference("fights", "examples/maths/slide.html")  # a slide that two talks show
        scratch = os.path.dirname(work)
        os.environ.update({"CLAUDE_CONFIG_DIR": os.path.join(scratch, "claude-home"), "SLIDE_DECK_CLAUDE": STUB,
                           "FAKE_CLAUDE_LOG": os.path.join(scratch, "calls.jsonl"), "FAKE_CLAUDE_GATE": os.path.join(scratch, "gate")})

    s = fixture.session(browser=False, setup=setup)
    work, scratch = s.work, s.scratch
    calls, gate = os.path.join(scratch, "calls.jsonl"), os.path.join(scratch, "gate")
    git = lambda *arguments: fixture.git(work, *arguments)  # noqa: E731
    get = lambda path: fixture.get(s.base + path, timeout=40)  # noqa: E731
    post = lambda path, body: fixture.post(s.base + path, body, timeout=40)  # noqa: E731

    def chat(talk="check"):
        return get("/api/chat?deck=" + talk)

    def settled(talk="check", seconds=20):
        """The chat once no turn runs and none waits."""
        stop = time.time() + seconds
        while time.time() < stop:
            now = chat(talk)
            if not now["busy"] and not now["queued"]:
                return now
            time.sleep(0.1)
        return chat(talk)

    def logged():
        try:
            with open(calls, encoding="utf-8") as f:
                return [json.loads(line) for line in f]
        except OSError:
            return []

    # --- a new chat
    first = chat()
    expect(first["available"] and first["connected"] is None and first["chats"] == [], f"a talk starts with no chat: {first}")
    expect(post("/api/chat/send", {"deck": "check", "text": "hello", "here": 3, "chosen": [3, 5]})[0] == 200, "a message is taken")
    now = settled()
    talk = now["connected"]
    expect(talk and len(talk["history"]) == 1 and talk["history"][0]["reply"] == "You said: hello", f"the answer is in the history: {talk}")
    sid = talk and talk["id"]
    call = logged()[-1]
    expect("--session-id" in call["args"] and sid in call["args"] and "--resume" not in call["args"], f"the first turn makes the session: {call['args']}")
    expect(os.path.realpath(call["cwd"]) == os.path.realpath(work), "the session runs in the library folder")
    def flags(name, args=None):
        args = args or call["args"]
        found = args[args.index(name) + 1:] if name in args else []
        return found[:next((i for i, a in enumerate(found) if a.startswith("--")), len(found))]
    expect(all(flag in call["args"] for flag in ("-p", "stream-json")) and flags("--permission-prompts") == ["none"], "a turn is headless, streamed, and asks nobody")
    tool_rule = f"//{deck.ROOT.lstrip('/')}/**"
    expect(flags("--permission-mode") == ["auto"] and "--tools" not in call["args"] and "--allowed-tools" not in call["args"]
           and {"Bash(git push:*)", f"Edit({tool_rule})", f"Write({tool_rule})"} <= set(flags("--disallowed-tools")),
           f"a Direct chat (the default) has every tool, in auto mode, with only the hard limits refused: {call['args']}")
    staging = os.path.join(work, ".cache", "proposals", "check", "work")
    expect(os.path.isfile(os.path.join(staging, "slides", "examples", "two-col", "slide.html")) and os.path.isfile(os.path.join(staging, "presentations", "check", "presentation.json")),
           "the staging folder mirrors slides/ and presentations/")
    expect("Mode: direct" in call["message"] and "slide shot" in call["message"] and "WebFetch" in call["message"] and "themes/<name>/" in call["message"]
           and "never push" in call["message"], "the turn is told what it can do, how to check its work, and the limits")
    expect("[From the slide editor]" in call["message"] and "presentations/check/presentation.json" in call["message"]
           and "On screen: slide 4 (slides/examples/two-col/slide.html)" in call["message"]
           and "Also chosen in the outline: slide 6 (slides/examples/image-left/slide.html)" in call["message"], "the first turn is told the rules and what is on screen")
    expect(talk["title"] == "hello" and talk["terminal"].endswith(f"claude --resume {sid}"), f"the chat is named after its first message and says how to open it in a terminal: {talk['title']!r}")

    post("/api/chat/send", {"deck": "check", "text": "again"})
    settled()
    call = logged()[-1]
    expect("--resume" in call["args"] and sid in call["args"], "the next turn resumes the session")
    expect("[From the slide editor]" not in call["message"] and "[Editor] Presentation" in call["message"], "the rules are not given twice; where one is, is")

    # --- Suggest: Claude cannot write the real files; a write there is refused
    code, answer = post("/api/chat/mode", {"deck": "check", "session": sid, "mode": "suggest"})
    expect(code == 200 and chat()["connected"]["mode"] == "suggest", f"a chat can be set to Suggest: {answer}")
    commits = git("rev-list", "--count", "HEAD").strip()
    real_plain = open(os.path.join(work, "slides", "examples", "plain", "slide.html")).read()
    post("/api/chat/send", {"deck": "check", "text": f"write slides/examples/plain/slide.html <section id=\"{deck.id_of('examples/plain/slide.html')}\">\\n  <div class=\"el el-text\"><h2>Changed by Claude</h2></div>\\n</section>"})
    now = settled()
    turn = now["connected"]["history"][-1]
    expect(open(os.path.join(work, "slides", "examples", "plain", "slide.html")).read() == real_plain and turn["changed"] == []
           and "not allowed" in turn["reply"] and git("rev-list", "--count", "HEAD").strip() == commits, f"a write to the real slides is refused: {turn}")
    call = logged()[-1]
    inside = {f"{tool}(//{staging.lstrip('/')}/**)" for tool in ("Edit", "Write")}
    expect(flags("--permission-mode") == ["dontAsk"] and set(flags("--allowed-tools")) == inside | {"Read", "Glob", "Grep", "WebFetch", "WebSearch", f"Bash({os.path.join(deck.ROOT, 'slide')} shot:*)"}
           and "Mode: suggest" in call["message"], f"in Suggest, slides are written only in the staging folder; the web and ./slide shot stay: {flags('--allowed-tools')}")

    # --- busy: a message sent meanwhile waits; the chat cannot be left or switched
    open(gate, "w").close()
    post("/api/chat/send", {"deck": "check", "text": "[wait] a slow one"})
    stop = time.time() + 10
    while not chat()["busy"] and time.time() < stop:
        time.sleep(0.05)
    expect(chat()["busy"] and chat()["busy"]["user"] == "[wait] a slow one", "a running turn is shown")
    code, answer = post("/api/chat/send", {"deck": "check", "text": "next in line"})
    expect(code == 200 and answer["queued"], "a message sent during a turn is queued")
    expect(chat()["queued"] == ["next in line"], "the queue is shown")
    for action, body in (("new", {}), ("disconnect", {}), ("connect", {"session": sid})):
        code, answer = post("/api/chat/" + action, {"deck": "check", **body})
        expect(code == 409 and answer.get("busy"), f"{action} is refused while a turn runs: {code} {answer}")
    os.remove(gate)
    now = settled()
    users = [t["user"] for t in now["connected"]["history"]]
    expect(users[-2:] == ["[wait] a slow one", "next in line"], f"the queued message went next: {users}")
    expect(now["connected"]["history"][-1].get("ms") is not None and now["connected"]["history"][-1].get("cost") == 0.0123, "a turn says how long it took and what it cost")

    # --- a failed turn
    post("/api/chat/send", {"deck": "check", "text": "[fail] break"})
    turn = settled()["connected"]["history"][-1]
    expect(turn["ok"] is False and "fail" in turn["error"], f"a failed turn says so: {turn}")

    # --- everything is kept across a restart of the server
    turns_before = len(chat()["connected"]["history"])
    s.server.terminate()
    s.server.wait()
    s.server, base2 = fixture.serve(work, 8793)
    s.base = base2.rstrip("/")
    now = chat()
    expect(now["connected"] and now["connected"]["id"] == sid and len(now["connected"]["history"]) == turns_before, "the chat and its history are kept across a restart")
    post("/api/chat/send", {"deck": "check", "text": "after the restart"})
    settled()
    call = logged()[-1]
    expect("--resume" in call["args"] and sid in call["args"] and "[From the slide editor]" not in call["message"], "after a restart the session is resumed")
    # (The chat's own data is looked for: its session, what was said, its keys. The letters "chat" alone are in a slide
    # id now and then: "chatty" is one of the words an id is drawn from, app/backend/ids.py.)
    written = os.path.join(work, "presentations", "check", "presentation.json")
    text = open(written, encoding="utf-8").read() if os.path.exists(written) else "{}"
    leaked = ([said for said in (sid, "You said:", "after the restart", "next in line", "a slow one", "claude --resume") if said in text]
              + [key for key in json.loads(text) if key in ("chat", "chats", "session", "sessions", "connected", "history")])
    expect(not leaked, f"nothing of the chat is in the presentation file: {leaked}")
    expect(os.path.isfile(os.path.join(work, ".cache", "chat.json")) and os.path.isfile(os.path.join(work, ".cache", "chat", sid + ".jsonl")), "the chat's state is in the library's .cache/")

    # --- rename, a second chat, switching, disconnecting, recent chats
    post("/api/chat/rename", {"deck": "check", "session": sid, "title": "Tighten the intro"})
    expect(chat()["connected"]["title"] == "Tighten the intro", "a chat can be renamed")
    code, answer = post("/api/chat/new", {"deck": "check"})
    second = answer.get("connected")
    expect(code == 200 and second and second != sid and chat()["connected"]["id"] == second, "a new chat is connected")
    post("/api/chat/send", {"deck": "check", "text": "in the second chat"})
    settled()
    expect("--session-id" in logged()[-1]["args"] and second in logged()[-1]["args"] and "[From the slide editor]" in logged()[-1]["message"],
           "a new chat is a new session, told the rules")
    post("/api/chat/connect", {"deck": "check", "session": sid})
    now = chat()
    expect(now["connected"]["id"] == sid and len(now["chats"]) == 2 and now["chats"][0]["id"] == sid, f"switching back; the list is newest first: {[c['title'] for c in now['chats']]}")
    post("/api/chat/disconnect", {"deck": "check"})
    now = chat()
    expect(now["connected"] is None and len(now["chats"]) == 2, "disconnecting keeps the chats on the list")

    # --- a session started in a terminal, connected
    foreign = "0b5e7a1c-1111-4222-8333-944455556666"
    subprocess.run([STUB, "-p", "--session-id", foreign], input="what is in slides/?", text=True, cwd=work, capture_output=True, check=True)
    listed = get("/api/chat/sessions?deck=check")["sessions"]
    found = next((s for s in listed if s["id"] == foreign), None)
    expect(found and found["title"] == "what is in slides/?" and found["attached"] is None, f"Claude Code's own sessions in the library are listed: {listed}")
    expect(next((s for s in listed if s["id"] == sid), {}).get("attached") == "check", "a listed session says which presentation has it")
    code, answer = post("/api/chat/connect", {"deck": "check", "session": "not-a-session"})
    expect(code == 400, "a pasted id that is not one is refused")
    post("/api/chat/connect", {"deck": "check", "session": foreign})
    now = chat()["connected"]
    expect(now["id"] == foreign and len(now["history"]) == 1 and now["history"][0].get("outside") and "1 turn made outside the editor" in now["note"],
           f"a terminal's turn is read from the transcript: {now}")
    post("/api/chat/send", {"deck": "check", "text": "now from the editor"})
    settled()
    call = logged()[-1]
    expect("--resume" in call["args"] and foreign in call["args"] and "[From the slide editor]" in call["message"], "a connected session gets the rules on its next turn")
    now = chat()["connected"]
    expect(len(now["history"]) == 2 and not now["history"][1].get("outside"), "the editor's turn is not counted as one from outside")

    # --- one presentation at a time
    code, answer = post("/api/chat/connect", {"deck": "fights", "session": foreign})
    expect(answer.get("elsewhere") == "check" and chat("fights")["connected"] is None, "a session that is another talk's is not taken without asking")
    post("/api/chat/connect", {"deck": "fights", "session": foreign, "move": True})
    expect(chat("fights")["connected"]["id"] == foreign and chat()["connected"] is None and all(c["id"] != foreign for c in chat()["chats"]),
           "moved when asked: it is off the other talk's list")

    # --- the same session at work in a terminal
    open(gate, "w").close()
    terminal = subprocess.Popen([STUB, "--resume", foreign], cwd=work)
    atexit.register(terminal.kill)  # (if the check stops before the terminal is done)
    time.sleep(0.3)
    expect(chat("fights")["connected"]["terminal_busy"], "a terminal working in the session is seen")
    post("/api/chat/send", {"deck": "fights", "text": "while the terminal works"})
    time.sleep(1)
    busy = chat("fights")["busy"]
    expect(busy and busy.get("terminal") and logged()[-1]["message"].strip().splitlines()[-1] != "while the terminal works",
           f"a message waits while a terminal works in the session: {busy}")
    os.remove(gate)
    terminal.wait(timeout=10)
    now = settled("fights")
    expect(now["connected"]["history"][-1]["user"] == "while the terminal works", "and goes when the terminal is done")

    # --- forgetting
    post("/api/chat/forget", {"deck": "fights", "session": foreign})
    now = chat("fights")
    expect(now["connected"] is None and now["chats"] == [], "a forgotten chat is off the list")
    expect(os.path.exists(os.path.join(os.environ["CLAUDE_CONFIG_DIR"], "projects")), "Claude Code's own files are left as they are")

    # --- Batch E: suggestions in the staging copy, decided piece by piece
    post("/api/chat/connect", {"deck": "check", "session": sid})
    stage = ".cache/proposals/check/work/slides/examples/two-col/slide.html"
    real_two = os.path.join(work, "slides", "examples", "two-col", "slide.html")
    before_two = open(real_two).read()
    post("/api/chat/send", {"deck": "check", "here": 3, "text": "\n".join([
        f"replace {stage} <h2>Two columns</h2> => <h2>Side by side</h2>",
        f"replace {stage} <li>Text on the left</li> => <li>Words on the left</li>",
        f"replace {stage}   <div class=\"el el-picture\"> => \\n  <div class=\"el el-text\"><p>A caption</p></div>\\n  <div class=\"el el-picture\">"])})
    turn = settled()["connected"]["history"][-1]
    found = get("/api/chat/suggestions?deck=check")
    mine = [p for p in found["pieces"] if p["file"] == "slides/examples/two-col/slide.html"]
    expect(open(real_two).read() == before_two, "the real slide is untouched by the turn")
    expect([p["kind"] for p in mine] == ["changed", "changed", "added"] and all(not p["conflict"] for p in mine),
           f"the staging diff gives one suggestion per element: {[(p['kind'], p['before'], p['after']) for p in mine]}")
    expect(turn.get("suggested") == 3 and turn.get("suggested_files") == ["slides/examples/two-col/slide.html"], f"the turn says what it suggested: {turn.get('suggested')}")
    files = found["files"].get("slides/examples/two-col/slide.html", {})
    expect(files.get("places") == [3] and files["after"].count("data-suggest") == 3 and 'data-suggest="added"' in files["after"]
           and files["before"].count("data-suggest") == 2, "the slide's texts before and after have the changed elements marked")
    commits = int(git("rev-list", "--count", "HEAD"))
    code, answer = post("/api/chat/accept", {"deck": "check", "ids": [mine[0]["id"]]})
    now_two = open(real_two).read()
    expect(code == 200 and "<h2>Side by side</h2>" in now_two and "<li>Text on the left</li>" in now_two and "A caption" not in now_two,
           f"accepting one of three writes exactly that one: {answer}")
    expect(int(git("rev-list", "--count", "HEAD")) == commits + 1, "and is one commit")  # (history-check owns the commits' wording)
    left = [p for p in get("/api/chat/suggestions?deck=check")["pieces"] if p["file"] == "slides/examples/two-col/slide.html"]
    expect([p["id"] for p in left] == [p["id"] for p in mine[1:]], "the other two are still there, under the same ids")
    post("/api/chat/discard", {"deck": "check", "ids": [mine[1]["id"]]})
    left = [p for p in get("/api/chat/suggestions?deck=check")["pieces"] if p["file"] == "slides/examples/two-col/slide.html"]
    expect([p["kind"] for p in left] == ["added"] and "<li>Text on the left</li>" in open(os.path.join(work, stage)).read(), "a discarded one is gone from the staging copy")
    # One's own change at the same place: the suggestion is in conflict and is not written.
    with open(real_two, "w") as f:
        f.write(now_two.replace('  <div class="el el-picture">', '  <div class="el el-text"><p>Mine</p></div>\n  <div class="el el-picture">', 1))
    left = get("/api/chat/suggestions?deck=check")["pieces"]
    expect(any(p["conflict"] for p in left if p["file"] == "slides/examples/two-col/slide.html"), "a conflicting edit of one's own is flagged")
    code, answer = post("/api/chat/accept", {"deck": "check", "ids": [p["id"] for p in left]})
    expect(answer.get("conflicts") and "Mine" in open(real_two).read() and "A caption" not in open(real_two).read(), f"and nothing is written over: {answer}")
    with open(real_two, "w") as f:
        f.write(now_two)
    # A turn with suggestions pending builds on them; the next is told about them.
    post("/api/chat/send", {"deck": "check", "text": "replace .cache/proposals/check/work/slides/examples/maths/slide.html <h2> => <h2 class=\"tone-accent\">"})
    settled()
    expect("of your suggestions are not decided yet" in logged()[-1]["message"] and "A caption" in open(os.path.join(work, stage)).read(),
           "pending suggestions stay in the staging copy, and the turn is told")
    maths = [p for p in get("/api/chat/suggestions?deck=check")["pieces"] if p["file"] == "slides/examples/maths/slide.html"]
    code, answer = post("/api/chat/accept", {"deck": "check", "ids": [p["id"] for p in maths]})
    expect(code == 409 and answer.get("shared_slides") and answer["shared_slides"][0]["slide"] == "examples/maths/slide.html", f"a slide another talk shows is asked about: {answer}")
    code, answer = post("/api/chat/accept", {"deck": "check", "ids": [p["id"] for p in maths], "all": True})
    expect(code == 200 and 'class="tone-accent"' in open(os.path.join(work, "slides", "examples", "maths", "slide.html")).read(), "and changed for all when that is said")
    # A new slide and its place in the outline.
    talk_file = os.path.join(work, ".cache", "proposals", "check", "work", "presentations", "check", "presentation.json")
    outline = json.load(open(talk_file))
    outline["outline"].append({"slide": "in-short"})  # (a presentation file names its slides by id)
    post("/api/chat/send", {"deck": "check", "text": "\n".join([
        "write .cache/proposals/check/work/slides/examples/in-short/slide.html <section id=\"in-short\">\\n  <div class=\"el el-text\"><h2>In short</h2></div>\\n</section>",
        "write .cache/proposals/check/work/presentations/check/presentation.json " + json.dumps(outline).replace("\n", " ")])})
    settled()
    found = get("/api/chat/suggestions?deck=check")["pieces"]
    talk_piece = next((p for p in found if p["kind"] == "presentation"), None)
    expect(talk_piece and any(w.startswith("adds ") and "in-short" in w for w in talk_piece["words"]) and any(p["kind"] == "new-file" for p in found),
           f"a change to the presentation is said in words: {talk_piece and talk_piece['words']}; the pieces: {[(p['file'], p['kind']) for p in found]}")
    if talk_piece:
        post("/api/chat/accept", {"deck": "check", "ids": [talk_piece["id"]]})
    expect(deck.slide_files("check")[-1] == "examples/in-short/slide.html" and os.path.isfile(os.path.join(work, "slides", "examples", "in-short", "slide.html")),
           "accepting it adds the slide, and the new file it names comes along")
    # ./slide shot draws a staged slide.
    shots = os.path.join(scratch, "shots")
    env = {**os.environ, "SLIDE_DECK_HOME": work}
    drawn = [subprocess.run([os.path.join(deck.ROOT, "slide"), "shot", "check", "4", *flag, "--out", os.path.join(shots, name)], env=env, capture_output=True, text=True, timeout=180)
             for flag, name in (([], "real.png"), (["--staged"], "staged.png"))]
    expect(all(d.returncode == 0 for d in drawn) and all(os.path.getsize(os.path.join(shots, n)) > 5000 for n in ("real.png", "staged.png"))
           and open(os.path.join(shots, "real.png"), "rb").read() != open(os.path.join(shots, "staged.png"), "rb").read(),
           f"./slide shot draws a slide, and --staged draws Claude's version: {[d.stderr[-200:] for d in drawn]}")
    # "Show Claude this slide": a picture drawn by the server and named in the message.
    post("/api/chat/send", {"deck": "check", "text": "how does this look?", "here": 3, "picture": True})
    settled(seconds=90)
    said = logged()[-1]["message"]
    expect("attached a picture of slide 4" in said and os.path.isfile(os.path.join(work, ".cache", "shots", "check-4.png")), f"a picture of the slide goes with the message: {said[-300:]}")
    # A staged change to the presentation's theme draws the staged slides in that theme.
    staged_talk = json.load(open(talk_file))
    staged_talk["theme"] = {"name": "generic-dark"}
    post("/api/chat/send", {"deck": "check", "text": "write .cache/proposals/check/work/presentations/check/presentation.json " + json.dumps(staged_talk)})
    settled()
    drawn_as = get("/api/deck/check?thumb=4&staged=1")["theme"]
    expect(drawn_as.get("name") == "generic-dark" and get("/api/deck/check?thumb=4")["theme"].get("name") == "liu",
           f"./slide shot --staged draws in the theme the staged presentation names: {drawn_as}")
    post("/api/chat/discard", {"deck": "check", "ids": [p["id"] for p in get("/api/chat/suggestions?deck=check")["pieces"] if p["kind"] == "presentation"]})

    # --- Direct: Claude writes the real files; a turn is one commit, and Undo takes it back
    code, answer = post("/api/chat/new", {"deck": "check"})
    direct = answer.get("connected")
    expect(chat()["connected"]["mode"] == "direct", "a new chat is Direct")
    before_plain = open(os.path.join(work, "slides", "examples", "plain", "slide.html")).read()
    commits = commits_now = int(git("rev-list", "--count", "HEAD"))
    post("/api/chat/send", {"deck": "check", "text": "\n".join([
        f"write slides/examples/plain/slide.html <section id=\"{deck.id_of('examples/plain/slide.html')}\">\\n  <div class=\"el el-text\"><h2>Written by Claude</h2></div>\\n</section>",
        "write themes/claude-theme/theme.json " + json.dumps({"name": "claude-theme", "label": "Claude's theme", "palette": {"accent": "#aa3377", "background": "#ffffff",
                                                                "text": "#111111", "heading": "#111111", "muted": "#555555", "panel": "#f0f0f0"}}),
        "write themes/claude-theme/theme.css .reveal h2 { letter-spacing: 0.02em; }",
        f"write {os.path.join(deck.APP, 'theme', 'hacked.txt')} not allowed",
    ])})
    turn = settled()["connected"]["history"][-1]
    expect("Written by Claude" in open(os.path.join(work, "slides", "examples", "plain", "slide.html")).read()
           and sorted(turn["changed"]) == ["slides/examples/plain/slide.html", "themes/claude-theme/theme.css", "themes/claude-theme/theme.json"]
           and turn["commit"] and int(git("rev-list", "--count", "HEAD")) == commits + 1 and git("rev-parse", "HEAD").strip() == turn["commit"],
           f"a Direct turn writes the real files, and is one commit: {turn.get('changed')} {turn.get('commit')}")
    expect(not os.path.exists(os.path.join(deck.APP, "theme", "hacked.txt")) and "not allowed" in turn["reply"], "a write into the tool is refused")
    expect(any(t["name"] == "claude-theme" and t["source"] == "library" for t in get("/api/looks")["themes"]), "a theme Claude made is listed with the others")
    code, answer = post("/api/chat/undo", {"deck": "check", "session": direct, "commit": turn["commit"]})
    expect(code == 200 and open(os.path.join(work, "slides", "examples", "plain", "slide.html")).read() == before_plain and not os.path.exists(os.path.join(work, "themes", "claude-theme"))
           and git("log", "-1", "--format=%s").startswith("Revert") and chat()["connected"]["history"][-1].get("undone"), f"Undo takes the turn back as a commit of its own: {answer}")
    code, answer = post("/api/chat/undo", {"deck": "check", "session": direct, "commit": turn["commit"]})
    expect(code == 400, "a turn is undone once")
    del commits_now

    # --- the panel
    fixture.prefer(s.work, {"editor.chat.open": True})  # (the panel as it was left is a preference)
    page = s.new_page(viewport=(1400, 820), init_script="localStorage.setItem('slide-deck-panel', JSON.stringify({share: 0.36}))")
    post("/api/chat/connect", {"deck": "check", "session": sid})
    page.goto(s.base + "/editor/?talk=check")
    page.wait_for_selector(".ws-chat .chat-turn", timeout=15000)
    expect(page.locator(".ws-chat .chat-turn").count() >= 6, "the panel shows the chat's history")
    expect(page.locator(".chat-modes .chat-mode-suggest.on").count() == 1, "the header shows the chat's mode")
    expect(page.locator(".sp-rail [aria-label='Chat'].on").count() == 1, "the rail's Chat is on")
    page.fill(".chat-input", "One more, from the panel")
    page.press(".chat-input", "Enter")
    page.wait_for_function("[...document.querySelectorAll('.chat-claude .chat-text')].some((e) => e.textContent.includes('One more, from the panel'))", timeout=15000)
    expect(True, "a message typed in the panel is answered there")
    # Suggestions: in the panel grouped by slide, and on the slide with Before and After.
    post("/api/chat/send", {"deck": "check", "text": "\n".join([
        f"replace {stage} <li>Text on the left</li> => <li>Words on the left</li>",
        f"delete {stage} <h2>"])})
    page.wait_for_function("document.querySelectorAll('.chat-suggestions .chat-piece').length >= 3", timeout=15000)
    kinds = page.eval_on_selector_all(".chat-piece-kind", "(all) => all.map((e) => e.textContent)")
    expect(page.locator(".chat-group").count() == 1 and sorted(kinds) == ["Added", "Changed", "Removed"], f"the panel lists the suggestions grouped by slide: {kinds}")
    page.evaluate("window.SlideDeck.go(3)")
    page.wait_for_selector(".chat-onslide:not([hidden])", timeout=5000)
    page.click(".chat-onslide button:text('After')")
    page.wait_for_timeout(300)
    expect(page.evaluate("window.SlideEditor.state().viewing") == "suggestion" and page.locator(".reveal .slides [data-suggest]").count() >= 2,
           "After shows Claude's version on the slide, the changed elements outlined")
    fixture.shot(page, "suggestions")
    page.click(".chat-onslide button:text('Before')")
    page.wait_for_timeout(200)
    expect(page.locator(".reveal .slides [data-suggest='removed']").count() >= 1, "Before shows what would go, outlined")
    page.click(".chat-onslide button:text('Before')")
    # Unsaved changes of one's own on the slide come first.
    page.evaluate("window.SlideEditor.internal.setText(window.SlideEditor.internal.text().replace('Text on the left', 'Text on the left!'))")
    page.click(".chat-onslide button:text('Accept these')")
    page.wait_for_timeout(300)
    expect("Text on the left" in open(real_two).read() and "not saved" in page.locator(".edit-toast").inner_text(),
           "accepting over unsaved changes of one's own is refused")
    page.keyboard.press("Escape")
    page.evaluate("window.SlideEditor.internal.setText(window.SlideEditor.internal.text().replace('Text on the left!', 'Text on the left'))")
    page.evaluate("window.SlideEditor.save()")  # the same text as on disk: saved, and nothing is unsaved any more
    page.wait_for_function("!window.SlideEditor.state().dirty", timeout=5000)
    page.click(".chat-onslide button:text('Accept these')")
    page.wait_for_function("!document.querySelector('.chat-onslide') || document.querySelector('.chat-onslide').hidden || !document.querySelector('.chat-onslide').textContent.includes('Accept')", timeout=10000)
    expect("Words on the left" in open(real_two).read() and "<h2>" not in open(real_two).read() and "A caption" in open(real_two).read()
           and "Words on the left" in page.evaluate("window.SlideEditor.internal.text()"), "Accept on the slide writes them and the editor shows the new text")
    # Direct, in the panel: the slide on screen and the theme list follow a turn without the page being loaded again; Undo too.
    post("/api/chat/connect", {"deck": "check", "session": direct})
    page.wait_for_selector(".chat-modes .chat-mode-direct.on", timeout=10000)
    page.evaluate("window.__stayed = true")
    post("/api/chat/send", {"deck": "check", "text": "\n".join([
        "replace slides/examples/two-col/slide.html Words on the left => Live words",
        "write themes/fresh/theme.json " + json.dumps({"name": "fresh", "label": "Fresh", "palette": {"accent": "#0a7f5a", "background": "#ffffff", "text": "#111111"}})])})
    page.wait_for_function("window.SlideEditor.internal.text().includes('Live words')", timeout=15000)
    page.wait_for_function("(window.SLIDE_LOOKS.themes || []).some((t) => t.name === 'fresh')", timeout=10000)
    expect(page.evaluate("window.__stayed === true"), "a Direct turn's changes show in the editor without the page being loaded again")
    page.click(".sp-rail [data-panel='themes']")
    fresh = page.locator(".sp-panel .sp-card[data-item='theme-fresh']")
    expect(fresh.count() == 1 and fresh.locator(".theme-swatch").count() == 1 and "library" in (fresh.get_attribute("title") or ""), "a theme Claude made is in the Themes panel at once")
    page.click(".sp-panel .sp-close")
    page.evaluate("SlideChat.toggle(true)")
    expect(page.locator(".chat-changed summary", has_text="Changed 2 files").count() >= 1 and page.locator(".chat-undo").count() >= 1, "the turn says what it changed, with Undo")
    fixture.shot(page, "chat-panel")
    page.locator(".chat-undo").last.click()
    page.wait_for_function("window.SlideEditor.internal.text().includes('Words on the left')", timeout=15000)
    expect("Live words" not in open(real_two).read() and page.evaluate("window.__stayed === true"), "Undo takes it back, and the editor shows it at once")
    # A turn that adds a slide to the presentation and edits another (not the one on screen): the
    # outline shows the new slide and the other slide its new text, without the page being loaded again.
    talk_file = os.path.join(work, "presentations", "check", "presentation.json")
    talk = json.load(open(talk_file, encoding="utf-8"))
    talk["outline"].append({"slide": "fresh-arrival"})
    drawn = page.evaluate("SlideOutline.drawn()")
    post("/api/chat/send", {"deck": "check", "text": "\n".join([
        "write slides/examples/fresh-arrival/slide.html " + '<section id="fresh-arrival">\\n  <div class="el el-text"><h2>Arrived live</h2></div>\\n</section>',
        "write presentations/check/presentation.json " + deck.dumps(talk).rstrip("\n").replace("\n", "\\n"),
        "replace slides/examples/plain/slide.html One idea per slide => One idea, live"])})
    page.wait_for_function("(n) => SlideOutline.drawn() > n", arg=drawn, timeout=15000)
    page.wait_for_selector(".ws-row[data-slide='examples/fresh-arrival/slide.html']", timeout=10000)
    plain_now = page.evaluate("(SlideDeck.deck.slides.find((s) => s.file === 'examples/plain/slide.html') || {}).text || ''")
    expect("One idea, live" in plain_now and page.evaluate("window.__stayed === true")
           and page.evaluate("SlideEditor.internal.text()").count("Words on the left") >= 1,
           f"a turn that adds a slide and edits another: the other slide shows {plain_now[:80]!r}; the page stayed: {page.evaluate('window.__stayed === true')}")
    # A change from outside (a terminal, a git pull): seen within a few seconds, in place.
    with open(os.path.join(work, "slides", "examples", "plain", "slide.html"), encoding="utf-8") as f:
        outside = f.read().replace("One idea, live", "One idea, from a terminal")
    with open(os.path.join(work, "slides", "examples", "plain", "slide.html"), "w", encoding="utf-8") as f:
        f.write(outside)
    page.wait_for_function("(SlideDeck.deck.slides.find((s) => s.file === 'examples/plain/slide.html') || {}).text.includes('from a terminal')", timeout=10000)
    expect(page.evaluate("window.__stayed === true"), "a change made outside the tool shows without the page being loaded again")
    page.click(".chat-switch")
    expect(page.locator(".chat-menu button", has_text="Open in a terminal").count() == 1, "the chat's menu offers the terminal")
    page.keyboard.press("Escape")
    # Code is a panel beside the slide (2026-12-03, Code on the rail): it takes the chat's room, one thing there at a time.
    page.evaluate("SlideEditor.host.toggleCode()")
    page.wait_for_timeout(300)
    expect(page.evaluate("document.documentElement.classList.contains('coding') && !document.documentElement.classList.contains('chatting')"), "Code beside the slide does not take the chat's room")
    page.click(".ws-code-close")
    post("/api/chat/disconnect", {"deck": "check"})
    page.evaluate("SlideChat.toggle(true)")
    page.wait_for_selector(".chat-new", timeout=5000)
    expect(page.locator(".chat-recent").count() == 3, "with no chat connected, the panel lists the recent ones")
    fixture.shot(page, "chat-start")
    page.context.close()

    # --- without Claude Code
    s.server.terminate()
    s.server.wait()
    os.environ["SLIDE_DECK_CLAUDE"] = os.path.join(scratch, "no-such-claude")
    s.server, base2 = fixture.serve(work, 8793)
    s.base = base2.rstrip("/")
    now = chat()
    expect(not now["available"] and "not installed" in now["why"], f"without claude the panel says why: {now['why']}")
    code, answer = post("/api/chat/send", {"deck": "check", "text": "hello?"})
    expect(code == 400 and "not installed" in answer["error"], "and nothing is sent")
    fixture.prefer(work, {"editor.chat.open": True})
    page = s.new_page()
    page.goto(s.base + "/editor/?talk=check")
    page.wait_for_selector(".ws-chat .chat-empty", timeout=15000)
    expect("not installed" in page.locator(".ws-chat").inner_text() and page.locator(".chat-form").is_hidden(), "the panel without Claude Code says so")
    expect(page.locator(".edit-bar").count() == 1 and page.locator(".ws-list").count() == 1, "and the editor works")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
