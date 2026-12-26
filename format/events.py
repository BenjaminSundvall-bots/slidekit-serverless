"""A slide's events (format/SPEC.md, Events): the list in <aside class="events" hidden>, one <p> a line, read and
written with the standard library alone, for readers and tools written in Python (the validator, the converters).
theme/events.js reads and writes the same lines in the browser; the words are rules/slide-html.json's "events".

A line is one event: its trigger, an optional condition, a colon, its actions:

    click: show #chart fade, play #clip
    after 2s: show #why
    end #clip: hide #clip, show #chart
    click if time allows: zoom #bar
    hover #map: show #legend
    open if presenter: countdown #clock 5:00
    at 30s: go next

parse_line(text) answers {"trigger": {"kind", "ref", "time", "text"}, "condition", "actions": [{"verb", "ref",
"effect", "time", "text", "known"}]} or raises ValueError with what is wrong; line_of(event) writes it back.
"""
import html
import re

TIME = re.compile(r"^(?:(\d+(?:\.\d+)?)s|(\d+):(\d{1,2}(?:\.\d+)?)|(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?))$")
REF = re.compile(r"^#([A-Za-z0-9_-]+)$")
EFFECTS = ("fade", "none", "slide", "grow")
# The forms of a trigger and of an action: the first word, and what follows it ("ref", "time", "word", "text").
TRIGGERS = {"click": ("ref?",), "with": (), "after": ("time",), "open": (), "end": ("ref",), "at": ("ref?", "time"), "hover": ("ref",)}
ACTIONS = {"show": ("ref", "effect?"), "hide": ("ref", "effect?"), "highlight": ("ref",), "dim-rest": ("ref",),
           "play": ("ref",), "pause": ("ref",), "seek": ("ref", "time"), "zoom": ("ref|back",),
           "countdown": ("ref", "time"), "set": ("ref", "text"), "add": ("ref", "number"), "go": ("where",)}
# Those that wait for a click (numbered), and those that follow the event before them in the list. A click on a thing
# (click #id) and the pointer over it (hover #id) are not among the clicks: that thing's own sequence (on_thing).
CLICK, FOLLOW = ("click",), ("with", "after")
# The conditions a reader knows: where the event's actions happen.
CONDITIONS = ("presenter", "audience")
# Where "go" goes: one of these, a slide's number in the talk, or a slide's id.
WHERE = re.compile(r"^(?:next|prev|first|last|\d+|[a-z0-9]+(?:-[a-z0-9]+)+)$")


def seconds(word):
    """'2s', '1.5s', '1:20' or '1:02:03' as seconds; None when it is none of these."""
    m = TIME.match(word or "")
    if not m:
        return None
    if m.group(1):
        return float(m.group(1))
    if m.group(2):
        return int(m.group(2)) * 60 + float(m.group(3))
    return int(m.group(4)) * 3600 + int(m.group(5)) * 60 + float(m.group(6))


def time_said(value):
    """Seconds as a line writes them: 2s, 1.5s; a minute or more m:ss."""
    if value is None:
        return ""
    if value < 60:
        return f"{value:g}s"
    whole = int(value)
    rest = value - whole
    m, s = divmod(whole, 60)
    h, m = divmod(m, 60)
    tail = f"{s:02d}" + (f"{rest:.3g}"[1:] if rest else "")
    return f"{h}:{m:02d}:{tail}" if h else f"{m}:{tail}"


def tokens(text):
    """The words of a part of a line, a "quoted text" one word (its quotes taken off, \\" a quote inside it)."""
    out, k = [], 0
    while k < len(text):
        if text[k].isspace():
            k += 1
        elif text[k] == '"':
            j, word = k + 1, ""
            while j < len(text) and text[j] != '"':
                if text[j] == "\\" and j + 1 < len(text):
                    j += 1
                word += text[j]
                j += 1
            if j >= len(text):
                raise ValueError("a quoted text is not closed")
            out.append(("text", word))
            k = j + 1
        else:
            j = k
            while j < len(text) and not text[j].isspace():
                j += 1
            out.append(("word", text[k:j]))
            k = j
    return out


def split_actions(text):
    """The actions of a line, split at the commas outside quotes."""
    parts, now, quoted = [], "", False
    for k, c in enumerate(text):
        if c == '"' and (k == 0 or text[k - 1] != "\\"):
            quoted = not quoted
        if c == "," and not quoted:
            parts.append(now)
            now = ""
        else:
            now += c
    parts.append(now)
    return [p.strip() for p in parts]


def _ref(word, what):
    m = REF.match(word or "")
    if not m:
        raise ValueError(f"{what} names a thing as #its-id, not {word!r}")
    return m.group(1)


def form_said(word, form):
    """A form as an error says it: click [<ref>], at [<ref>] <time>."""
    return " ".join([word] + [f"[<{f[:-1]}>]" if f.endswith("?") else f"<{f}>" for f in form])


def fit(form, rest):
    """The parts of a form the words given fill: optional parts left out, the first first, when there are fewer words."""
    form, extra = list(form), len(form) - len(rest)
    for part in [p for p in form if p.endswith("?")][:max(0, extra)]:
        form.remove(part)
    return form


def parse_trigger(head):
    """The part before the colon: the trigger, and the condition after "if"."""
    words = [w for _kind, w in tokens(head)]
    if not words:
        raise ValueError("the line has no trigger before its colon")
    condition = None
    if "if" in words:
        at = words.index("if")
        condition = " ".join(words[at + 1:]) or None
        words = words[:at]
        if not condition:
            raise ValueError("\"if\" is not followed by a condition")
    kind, rest = words[0], words[1:]
    trigger = {"kind": kind, "ref": None, "time": None, "text": None}
    if kind not in TRIGGERS:
        trigger["known"] = False
        trigger["text"] = " ".join(rest) or None
        return trigger, condition
    trigger["known"] = True
    form = TRIGGERS[kind]
    need = [f for f in form if not f.endswith("?")]
    if len(rest) < len(need) or len(rest) > len(form):
        raise ValueError(f"the trigger {kind!r} is written " + form_said(kind, form))
    for part, word in zip(fit(form, rest), rest):
        if part.startswith("ref"):
            trigger["ref"] = _ref(word, f"the trigger {kind!r}")
        elif part == "time":
            trigger["time"] = seconds(word)
            if trigger["time"] is None:
                raise ValueError(f"{word!r} is not a time (2s, 1.5s, 1:20)")
        else:
            trigger["text"] = word
    return trigger, condition


def parse_action(text):
    parts = tokens(text)
    if not parts or parts[0][0] != "word":
        raise ValueError("an action is empty" if not parts else f"an action starts with a word, not {parts[0][1]!r}")
    verb, rest = parts[0][1], parts[1:]
    action = {"verb": verb, "ref": None, "effect": None, "time": None, "text": None, "known": verb in ACTIONS}
    if not action["known"]:
        action["text"] = text  # (kept as written: a writer keeps what it does not know)
        return action
    form = ACTIONS[verb]
    need = [f for f in form if not f.endswith("?")]
    if len(rest) < len(need) or len(rest) > len(form):
        raise ValueError(f"the action {verb!r} is written " + form_said(verb, form))
    for part, (kind, word) in zip(fit(form, rest), rest):
        if part == "ref|back":
            if word == "back":
                action["text"] = "back"
            else:
                action["ref"] = _ref(word, f"the action {verb!r}")
        elif part.startswith("ref"):
            action["ref"] = _ref(word, f"the action {verb!r}")
        elif part.startswith("effect"):
            if word not in EFFECTS:
                raise ValueError(f"{word!r} is not an effect ({', '.join(EFFECTS)})")
            action["effect"] = word
        elif part == "time":
            action["time"] = seconds(word)
            if action["time"] is None:
                raise ValueError(f"{word!r} is not a time (2s, 1.5s, 1:20)")
        elif part == "number":
            try:
                action["time"] = float(word)
            except ValueError:
                raise ValueError(f"{word!r} is not a number") from None
        elif part == "text":
            if kind != "text":
                raise ValueError(f"the action {verb!r} takes its text in quotes")
            action["text"] = word
        elif part == "where":
            if not WHERE.match(word):
                raise ValueError(f"go goes to next, prev, first, last, a slide's number or its id, not {word!r}")
            action["text"] = word
        else:
            action["text"] = word
    return action


def parse_line(text):
    """One line of the list as an event; ValueError says what is wrong with it."""
    text = " ".join(html.unescape(text).split())
    m = re.search(r":(?=\s|$)", text)
    if not m:
        raise ValueError("a line is <trigger>: <action>, <action>… and this one has no colon")
    trigger, condition = parse_trigger(text[:m.start()])
    actions = [parse_action(part) for part in split_actions(text[m.end():])]
    return {"trigger": trigger, "condition": condition, "actions": actions}


def action_said(action):
    if not action.get("known", True):
        return action["text"]
    verb, out = action["verb"], [action["verb"]]
    if verb == "zoom" and action.get("text") == "back":
        return "zoom back"
    if action.get("ref"):
        out.append("#" + action["ref"])
    if action.get("effect") and action["effect"] != "fade":
        out.append(action["effect"])
    if verb in ("seek", "countdown"):
        out.append(time_said(action["time"]))
    elif verb == "add":
        out.append(f"{action['time']:g}")
    elif verb == "set":
        out.append('"' + (action.get("text") or "").replace("\\", "\\\\").replace('"', '\\"') + '"')
    elif verb == "go":
        out.append(action.get("text") or "next")
    return " ".join(out)


def line_of(event):
    t = event["trigger"]
    head = [t["kind"]]
    if t.get("ref"):
        head.append("#" + t["ref"])
    if t.get("time") is not None:
        head.append(time_said(t["time"]))
    if t.get("text"):
        head.append(t["text"])
    if event.get("condition"):
        head += ["if", event["condition"]]
    return " ".join(head) + ": " + ", ".join(action_said(a) for a in event["actions"])


LIST = re.compile(r"""(?is)<aside\b[^>]*\bclass\s*=\s*["'][^"']*(?<![\w-])events(?![\w-])[^"']*["'][^>]*>(.*?)</aside>""")


def lines_in(slide_text):
    """The lines of a slide's events list, as written ([] without one)."""
    m = LIST.search(slide_text or "")
    if not m:
        return []
    return [" ".join(re.sub(r"(?s)<[^>]+>", " ", p).split()) for p in re.findall(r"(?is)<p\b[^>]*>(.*?)</p>", m.group(1))]


def read(slide_text):
    """(events, problems) of a slide's file text: each line parsed; a line that cannot be is a problem (its index, what)."""
    events, problems = [], []
    for k, line in enumerate(lines_in(slide_text)):
        if not line:
            continue
        try:
            events.append(parse_line(line))
        except ValueError as e:
            problems.append((k, str(e)))
    return events, problems


def clicks(events):
    """How many presses the events take: those that wait for a click (an unknown trigger counts as one)."""
    return sum(1 for e in events if is_click(e["trigger"]))


def is_click(trigger):
    """Whether a trigger waits for a press (a step of the slide): a click (not on a thing), or one not known."""
    return (trigger["kind"] == "click" and not trigger.get("ref")) or not trigger.get("known", True)


def on_thing(trigger):
    """Whether a trigger is a click on a thing or the pointer over it: the thing's own sequence, apart from the steps
    (as PowerPoint's triggers): each click on it (each time the pointer comes over it) does the next of its events."""
    return trigger["kind"] in ("click", "hover") and bool(trigger.get("ref"))


def aside_of(lines, indent="  "):
    """The list as a slide's file holds it, its lines given (escaped here)."""
    inner = "".join(f"\n{indent}  <p>{html.escape(line, quote=False)}</p>" for line in lines)
    return f'{indent}<aside class="events" hidden>{inner}\n{indent}</aside>'
