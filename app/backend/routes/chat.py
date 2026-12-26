"""The editor's Chat panel with Claude Code (app/backend/chat.py) and Claude's suggestions (app/backend/proposals.py):
its GET answers, and POST /api/chat/<action>, which writes only the library's .cache/."""
import chat
import deck
import proposals


def chat_talk(asked):
    """The presentation the editor's Chat panel is for (app/backend/chat.py), refused when it is not a plain name."""
    talk = asked.get("deck", "")
    deck.presentation_path(talk)
    return talk


# The editor's Chat panel; nothing of it is in the presentation file. Claude's suggestions not yet decided,
# piece by piece, and per slide its text before and after (app/backend/proposals.py).
def get_chat(a):
    return chat.describe(chat_talk(a))


def get_chat_wait(a):
    return chat.wait(chat_talk(a), int(a.get("after", "0") or 0))


def get_chat_sessions(a):
    return {"sessions": chat.claude_sessions(chat_talk(a))}


def get_chat_suggestions(a):
    return proposals.view(chat_talk(a))


def post_chat(self, path, request, given, text, name, **_):
    # The Chat panel: these write only the library's .cache/; a turn's own changes are committed when it ends.
    if not name:
        raise deck.DeckError("say which presentation the chat is for")
    action, session = path[len("/api/chat/"):], text("session")
    if action == "send":
        return self.send_json(chat.send(name, text("text"), given("here", int, None), given("chosen", list, []), picture=request.get("picture") is True))
    if action in ("accept", "discard"):
        # A suggestion of Claude's, decided: accepted pieces are written into the real files as one commit.
        ids = [i for i in request.get("ids") or [] if isinstance(i, str)]
        if action == "accept":
            busy = deck.git_busy(deck.HOME)
            if busy:
                return self.send_json({"error": busy}, 409)
            done = proposals.accept(name, ids, everyone=request.get("all") is True)
        else:
            done = {"discarded": proposals.discard(name, ids)}
        chat.bump(name)
        return self.send_json(done)
    if action == "new":
        return self.send_json({"connected": chat.new_chat(name)})
    if action == "connect":
        return self.send_json(chat.connect(name, session, move=request.get("move") is True))
    if action == "disconnect":
        chat.disconnect(name)
        return self.send_json({"connected": None})
    if action == "rename":
        chat.rename(name, session, text("title"))
        return self.send_json({"ok": True})
    if action == "forget":
        chat.forget(name, session)
        return self.send_json({"ok": True})
    if action == "mode":
        chat.set_mode(name, session, text("mode"))
        return self.send_json({"mode": text("mode")})
    if action == "undo":
        # A Direct turn's commit, reverted as a commit of its own.
        return self.send_json(chat.undo(name, session, text("commit")))
    return self.send_json({"error": "no such action"}, 404)
