"""Claude Code as the slide tool reaches it: the one file that knows its command line and its files.

Two parts, kept apart because they are not equally firm:

- The headless interface, which Claude Code documents: `claude -p` with `--output-format
  stream-json`, `--session-id` for a new session and `--resume` for a known one, and the
  permission flags. turn_command() builds the command, event() reads one line of its output.
- Claude Code's own files under ~/.claude (CLAUDE_CONFIG_DIR when set): the transcript of each
  session, one JSON object per line, in projects/<the working folder, escaped>/<session>.jsonl.
  That format is internal and may change, so everything that reads it (sessions(), turns(),
  live()) answers "not understood" instead of failing, and the editor then says so and points
  to the terminal. Nothing here ever writes into those files.

Nothing in the tool needs Claude Code: binary() is None when it is missing, and the editor's
chat panel says so.
"""
import json
import os
import re
import shutil

# Lines of a transcript that are a turn: what the person typed and what Claude answered.
# Every other kind of line (attachments, queue operations, costs, …) is passed over.
_SID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")


def is_session_id(text):
    return isinstance(text, str) and bool(_SID.match(text))


def binary():
    """The claude command, or None. SLIDE_DECK_CLAUDE names another one (the checks' stub)."""
    wanted = os.environ.get("SLIDE_DECK_CLAUDE")
    if wanted:
        return wanted if os.path.isfile(wanted) and os.access(wanted, os.X_OK) else None
    return shutil.which("claude")


def home():
    return os.environ.get("CLAUDE_CONFIG_DIR") or os.path.expanduser("~/.claude")


def project_dir(cwd):
    """Where Claude Code keeps the transcripts of sessions run in `cwd`."""
    return os.path.join(home(), "projects", re.sub(r"[^A-Za-z0-9]", "-", os.path.realpath(cwd)))


def resume_command(cwd, sid):
    """What to type in a terminal to open the same session."""
    return f"cd {_quote(cwd)} && claude --resume {sid}"


def _quote(path):
    return path if re.fullmatch(r"[A-Za-z0-9_./~-]+", path) else "'" + path.replace("'", "'\\''") + "'"


# ---------------------------------------------------------------- the headless interface

def turn_command(sid, new, tools=None, allowed=(), read_dirs=(), mode="dontAsk", disallowed=()):
    """The command for one turn. The message itself goes to its standard input.

    `tools` are the only built-in tools the session has in this turn (None: Claude Code's whole
    default set, as in a terminal); `allowed` are permission rules that let some act without
    asking, `disallowed` rules that are always refused. `mode` is Claude Code's permission
    mode: "auto" decides by itself what is safe, as a terminal session would; "dontAsk" refuses
    whatever is not allowed. Nobody is there to answer a question in a turn, so whatever would
    still ask is refused (--permission-prompts none) instead of waiting for ever."""
    command = [binary() or "claude", "-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
               "--session-id" if new else "--resume", sid,
               "--permission-mode", mode, "--permission-prompts", "none"]
    if tools is not None:
        command += ["--tools", ",".join(tools)]
    if allowed:
        command += ["--allowed-tools", *allowed]
    if disallowed:
        command += ["--disallowed-tools", *disallowed]
    for folder in read_dirs:
        command += ["--add-dir", folder]
    return command


def summary(name, given, cwd):
    """A tool call in a few words: "Read slides/robots/gripper.html"."""
    given = given if isinstance(given, dict) else {}

    def short(path):
        path = str(path or "")
        try:
            relative = os.path.relpath(path, cwd)
            return relative if not relative.startswith("..") else path
        except ValueError:
            return path
    if name in ("Read", "Edit", "Write", "MultiEdit", "NotebookEdit"):
        path = short(given.get('file_path') or given.get('notebook_path'))
        # The slide editor's staging copy (app/backend/proposals.py) is named by the file it stands for.
        staged = re.match(r"^\.cache/proposals/[^/]+/work/(.+)$", path)
        if staged:
            return f"{'Read' if name == 'Read' else 'Suggested a change to'} {staged.group(1)}" + (" (with the suggestions)" if name == "Read" else "")
        verb = {"Read": "Read", "Write": "Wrote"}.get(name, "Edited")
        return f"{verb} {path}"
    if name in ("Glob", "Grep"):
        return f"Searched for {given.get('pattern', '')!s}"[:120]
    if name == "Bash":
        return "Ran " + " ".join(str(given.get("command", "")).split())[:100]
    return name


def event(line, cwd):
    """One line of `claude -p --output-format stream-json` as what the editor shows, or None.

    {"kind": "init", "session": id}, {"kind": "text", "text": a piece of the answer as it
    streams}, {"kind": "said", "text": a whole block of the answer, for when no pieces came},
    {"kind": "tool", "summary": "Read …"}, {"kind": "result", "ok", "text", "ms", "cost", "session"}."""
    try:
        data = json.loads(line)
    except ValueError:
        return None
    if not isinstance(data, dict):
        return None
    kind = data.get("type")
    if kind == "system" and data.get("subtype") == "init":
        return {"kind": "init", "session": data.get("session_id")}
    if kind == "stream_event":
        inner = data.get("event") or {}
        delta = inner.get("delta") or {}
        if inner.get("type") == "content_block_delta" and delta.get("type") == "text_delta" and not data.get("parent_tool_use_id"):
            return {"kind": "text", "text": delta.get("text", "")}
        return None
    if kind == "assistant" and not data.get("parent_tool_use_id"):
        blocks = (data.get("message") or {}).get("content") or []
        out = []
        for block in blocks if isinstance(blocks, list) else []:
            if block.get("type") == "text" and block.get("text"):
                out.append({"kind": "said", "text": block["text"]})
            elif block.get("type") == "tool_use":
                out.append({"kind": "tool", "summary": summary(block.get("name", ""), block.get("input"), cwd)})
        return {"kind": "many", "events": out} if out else None
    if kind == "result":
        return {"kind": "result", "ok": not data.get("is_error") and data.get("subtype", "success") == "success",
                "text": data.get("result") if isinstance(data.get("result"), str) else "",
                "ms": data.get("duration_ms"), "cost": data.get("total_cost_usd"), "session": data.get("session_id")}
    return None


# ---------------------------------------------------------------- Claude Code's own files (internal; read with care)

def _prompt_text(message):
    """What a person typed, from a transcript's user line; None for tool results and the like."""
    content = (message or {}).get("content")
    if isinstance(content, list):
        if any(isinstance(block, dict) and block.get("type") != "text" for block in content):
            return None
        content = "".join(block.get("text", "") for block in content if isinstance(block, dict))
    if not isinstance(content, str) or not content.strip():
        return None
    # Slash commands and their output are written as tagged text; they are not a turn of the conversation.
    if content.lstrip().startswith(("<command-", "<local-command", "Caveat:")):
        return None
    return content


def turns(cwd, sid, limit_bytes=20 * 1024 * 1024):
    """The turns of a session as its transcript has them:
    {"ok": True, "turns": [{"prompt", "at", "reply", "tools"}], "title": a name given to it or ""}
    or {"ok": False, "why": …} when there is no transcript or it is not understood."""
    path = os.path.join(project_dir(cwd), f"{sid}.jsonl")
    try:
        if os.path.getsize(path) > limit_bytes:
            return {"ok": False, "why": "the session's transcript is too large to read here"}
        with open(path, encoding="utf-8", errors="replace") as f:
            lines = f.readlines()
    except OSError:
        return {"ok": False, "why": "Claude Code's transcript of this session was not found"}
    found, title, understood = [], "", 0
    for line in lines:
        try:
            data = json.loads(line)
        except ValueError:
            continue
        if not isinstance(data, dict):
            continue
        kind = data.get("type")
        if kind in ("custom-title", "summary") and isinstance(data.get("customTitle") or data.get("summary"), str):
            title = data.get("customTitle") or data.get("summary")
            continue
        if data.get("isSidechain") or data.get("isMeta"):
            continue
        if kind == "user":
            understood += 1
            text = _prompt_text(data.get("message"))
            if text is not None:
                found.append({"prompt": text, "at": data.get("timestamp") or "", "reply": "", "tools": []})
        elif kind == "assistant" and found:
            understood += 1
            for block in (data.get("message") or {}).get("content") or []:
                if not isinstance(block, dict):
                    continue
                if block.get("type") == "text" and block.get("text"):
                    found[-1]["reply"] += ("\n\n" if found[-1]["reply"] else "") + block["text"]
                elif block.get("type") == "tool_use":
                    found[-1]["tools"].append(summary(block.get("name", ""), block.get("input"), cwd))
    if not understood and lines:
        return {"ok": False, "why": "Claude Code's transcript is in a form this editor does not know"}
    return {"ok": True, "turns": found, "title": title}


def sessions(cwd, limit=30):
    """Recent Claude Code sessions run in `cwd`, newest first: {"id", "time" (seconds since the
    epoch), "title", "turns", "last"}. [] when there are none or they cannot be read."""
    folder = project_dir(cwd)
    try:
        files = [f for f in os.listdir(folder) if f.endswith(".jsonl") and is_session_id(f[:-6])]
    except OSError:
        return []
    files.sort(key=lambda f: os.path.getmtime(os.path.join(folder, f)), reverse=True)
    out = []
    for file in files[:limit]:
        sid = file[:-6]
        read = turns(cwd, sid, limit_bytes=5 * 1024 * 1024)
        listed = read.get("turns") or []
        out.append({"id": sid, "time": os.path.getmtime(os.path.join(folder, file)),
                    "title": read.get("title") or (listed[0]["prompt"].strip().splitlines()[0][:80] if listed else ""),
                    "turns": len(listed), "last": (listed[-1]["prompt"].strip().splitlines() or [""])[0][:120] if listed else "",
                    "readable": read["ok"]})
    return out


def live(sid, ours=()):
    """Whether a claude process other than `ours` (process ids) is working in this session now,
    in a terminal say. Looked for in /proc; elsewhere, or when unsure, False."""
    try:
        pids = [p for p in os.listdir("/proc") if p.isdigit()]
    except OSError:
        return False
    mine = {str(p) for p in ours} | {str(os.getpid())}
    for pid in pids:
        if pid in mine:
            continue
        try:
            with open(f"/proc/{pid}/cmdline", "rb") as f:
                argv = [part.decode("utf-8", "replace") for part in f.read().split(b"\0") if part]
        except OSError:
            continue
        if sid in argv and any("claude" in os.path.basename(part) for part in argv[:2]):
            return True
    return False
