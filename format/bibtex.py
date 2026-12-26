#!/usr/bin/env python3
"""Read BibTeX, as a library's references.bib holds it (format/SPEC.md, References).

    python format/bibtex.py <file.bib>     prints the entries as JSON, and any problems

The standard library only, like validate.py beside it, which uses it. A reader of the format needs
the entries as plain text (no braces, no TeX accents), so that is what this gives: per entry its
key, its type, the line it starts on, every field as plain text, and "author" and "editor" as
lists of names ({"family": …, "given": …}). It is forgiving: what it cannot read is reported as a
problem with its line, and the rest is still read.
"""
import json
import re
import sys

# TeX accents and the few named letters people write in .bib files, as Unicode.
ACCENTS = {"\"": "\u0308", "'": "\u0301", "`": "\u0300", "^": "\u0302", "~": "\u0303", "=": "\u0304", ".": "\u0307",
           "u": "\u0306", "v": "\u030c", "H": "\u030b", "c": "\u0327", "k": "\u0328", "r": "\u030a", "d": "\u0323", "b": "\u0331"}
LETTERS = {"aa": "å", "AA": "Å", "ae": "æ", "AE": "Æ", "o": "ø", "O": "Ø", "oe": "œ", "OE": "Œ", "ss": "ß", "l": "ł", "L": "Ł",
           "i": "ı", "j": "ȷ", "&": "&", "%": "%", "$": "$", "#": "#", "_": "_", "textendash": "–", "textemdash": "—", "ldots": "…", "dots": "…"}
MONTHS = {m: str(n) for n, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], start=1)}
KEY = re.compile(r"^[^\s,{}()\"'#%~=\\]+$")


def plain(text):
    """BibTeX field text as it reads: accents as letters, braces gone, dashes and spaces as typed text."""
    import unicodedata

    def accent(m):
        mark, letter = m.group(1), m.group(2) or m.group(3) or ""
        letter = {"\\i": "i", "\\j": "j"}.get(letter, letter)
        return unicodedata.normalize("NFC", letter + ACCENTS[mark]) if letter else ""
    # \"{o}, {\"o}, \"o, \'{\i}, \c c
    text = re.sub(r"\\([\"'`^~=.])\s*(?:\{\s*(\\?[A-Za-z])\s*\}|(\\?[A-Za-z]))", accent, text)
    text = re.sub(r"\\([uvHckrdb])(?:\s*\{\s*(\\?[A-Za-z])\s*\}|\s+(\\?[A-Za-z]))", accent, text)
    text = re.sub(r"\\(aa|AA|ae|AE|oe|OE|ss|o|O|l|L|i|j|textendash|textemdash|ldots|dots)(?![A-Za-z])\s?", lambda m: LETTERS[m.group(1)], text)
    text = re.sub(r"\\([&%$#_])", lambda m: m.group(1), text)
    text = re.sub(r"\\(LaTeX|TeX|BibTeX)(?![A-Za-z])(?:\{\})?", r"\1", text)
    # \emph{x}, \textit{x}, \url{x}: the argument stays; another command alone, its name.
    text = re.sub(r"\\[A-Za-z]+\s*\{", "{", text)
    text = re.sub(r"\\([A-Za-z]+)\s?", r"\1", text)
    text = text.replace("{", "").replace("}", "")
    text = text.replace("---", "—").replace("--", "–").replace("~", "\u00a0")
    return re.sub(r"\s+", " ", text).strip()


def split_top(text, word):
    """`text` split at `word` (as " and ") where it stands outside braces."""
    parts, depth, start, k = [], 0, 0, 0
    low = text.lower()
    while k < len(text):
        ch = text[k]
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth = max(0, depth - 1)
        elif depth == 0 and low.startswith(word, k):
            parts.append(text[start:k])
            k += len(word)
            start = k
            continue
        k += 1
    parts.append(text[start:])
    return [p.strip() for p in parts if p.strip()]


def words(text):
    """Words at brace depth 0 (a braced group, {van Rossum}, is one word)."""
    out, depth, current = [], 0, ""
    for ch in text:
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth = max(0, depth - 1)
        if ch.isspace() and depth == 0:
            if current:
                out.append(current)
            current = ""
        else:
            current += ch
    if current:
        out.append(current)
    return out


def names(text):
    """A BibTeX name list as [{"family", "given"}]; "others" becomes {"others": true} (et al.)."""
    out = []
    for name in split_top(text, " and "):
        if name.lower() == "others":
            out.append({"others": True})
            continue
        if name.startswith("{") and name.endswith("}") and words(name) == [name]:
            out.append({"family": plain(name), "given": "", "literal": True})  # {World Health Organization}
            continue
        if "," in name:
            family, _, given = name.partition(",")
            if "," in given:  # von Last, Jr, First
                _jr, _, given = given.partition(",")
            out.append({"family": plain(family), "given": plain(given)})
            continue
        parts = words(name)
        # First von Last: "von" parts are those in lower case before the last word.
        k = len(parts) - 1
        while k > 0 and parts[k - 1][:1].islower():
            k -= 1
        out.append({"family": plain(" ".join(parts[k:])), "given": plain(" ".join(parts[:k]))})
    return out


class Reader:
    def __init__(self, text):
        self.text, self.at, self.strings, self.entries, self.problems = text, 0, dict(MONTHS), [], []

    def line(self, at=None):
        return self.text.count("\n", 0, self.at if at is None else at) + 1

    def skip_space(self):
        while self.at < len(self.text) and self.text[self.at].isspace():
            self.at += 1

    def balanced(self, close):
        """Text up to the matching `close` (after an opening brace or parenthesis), braces counted."""
        depth, start = 0, self.at
        while self.at < len(self.text):
            ch = self.text[self.at]
            if ch == "\\":
                self.at += 2
                continue
            if ch == "{":
                depth += 1
            elif ch == "}" and depth > 0:
                depth -= 1
            elif ch == close and depth == 0:
                self.at += 1
                return self.text[start:self.at - 1]
            self.at += 1
        raise ValueError("it never ends (a brace too few?)")

    def value(self):
        """One field's value: pieces in braces, in quotes, numbers or @string names, joined by #."""
        out = ""
        while True:
            self.skip_space()
            if self.at >= len(self.text):
                raise ValueError("a value is cut short")
            ch = self.text[self.at]
            if ch == "{":
                self.at += 1
                out += self.balanced("}")
            elif ch == '"':
                self.at += 1
                start, depth = self.at, 0
                while self.at < len(self.text) and not (self.text[self.at] == '"' and depth == 0):
                    depth += {"{": 1, "}": -1}.get(self.text[self.at], 0)
                    self.at += 1 + (self.text[self.at] == "\\")
                out += self.text[start:self.at]
                self.at += 1
            else:
                m = re.compile(r"[A-Za-z0-9_:.+/-]+").match(self.text, self.at)
                if not m:
                    raise ValueError(f"a value cannot start with {ch!r}")
                self.at = m.end()
                token = m.group(0)
                out += token if token.isdigit() else self.strings.get(token.lower(), token)
            self.skip_space()
            if self.at < len(self.text) and self.text[self.at] == "#":
                self.at += 1
                continue
            return out

    def fields(self, close):
        """name = value, … up to `close`."""
        found = {}
        while True:
            self.skip_space()
            if self.at < len(self.text) and self.text[self.at] == close:
                self.at += 1
                return found
            m = re.compile(r"([A-Za-z][A-Za-z0-9_:.+-]*)\s*=").match(self.text, self.at)
            if not m:
                raise ValueError("a field should be name = value")
            self.at = m.end()
            found[m.group(1).lower()] = self.value()
            self.skip_space()
            if self.at < len(self.text) and self.text[self.at] == ",":
                self.at += 1
            elif self.at < len(self.text) and self.text[self.at] != close:
                raise ValueError(f"a comma is missing after the field {m.group(1)}")

    def read(self):
        while True:
            start = self.text.find("@", self.at)
            if start < 0:
                return self
            self.at = start + 1
            m = re.compile(r"\s*([A-Za-z]+)\s*([{(])").match(self.text, self.at)
            if not m:
                continue  # an @ in a comment between entries
            kind, close = m.group(1).lower(), "}" if m.group(2) == "{" else ")"
            self.at = m.end()
            line = self.line(start)
            try:
                if kind in ("comment", "preamble"):
                    self.balanced(close)
                    continue
                if kind == "string":
                    self.strings.update({k: v for k, v in self.fields(close).items()})
                    continue
                key_m = re.compile(r"\s*([^,\s]*)\s*,").match(self.text, self.at)
                if not key_m or not key_m.group(1):
                    raise ValueError("an entry needs a key, then a comma")
                self.at = key_m.end()
                key = key_m.group(1)
                raw = self.fields(close)
                if not KEY.match(key):
                    self.problems.append((line, f"the key {key!r} holds a character a key cannot have"))
                self.entries.append(entry(kind, key, raw, line, self.text[start:self.at]))
            except ValueError as e:
                self.problems.append((line, f"@{kind} cannot be read: {e}"))
                nxt = self.text.find("\n@", start + 1)
                self.at = len(self.text) if nxt < 0 else nxt + 1


def entry(kind, key, raw, line, source):
    made = {"key": key, "type": kind, "line": line, "source": source.strip()}
    for name, value in raw.items():
        made[name] = names(value) if name in ("author", "editor") else plain(value)
    if made.get("doi"):
        made["doi"] = doi(made["doi"])
    return made


def doi(text):
    """A DOI as its bare name (10.…), lower case: https://doi.org/…, doi: and spaces go."""
    text = re.sub(r"^\s*(?:https?://(?:dx\.)?doi\.org/|doi:\s*)", "", str(text or ""), flags=re.I).strip()
    return text.lower()


def parse(text):
    """(entries, problems): every entry of a .bib text, and [(line, message)] for what could not be read."""
    reader = Reader(text).read()
    seen = {}
    for e in reader.entries:
        if e["key"] in seen:
            reader.problems.append((e["line"], f"the key {e['key']} is also the key of the entry on line {seen[e['key']]} (the later one is used)"))
        seen.setdefault(e["key"], e["line"])
    return reader.entries, reader.problems


def read(path):
    with open(path, encoding="utf-8") as f:
        return parse(f.read())


def cited(text):
    """The keys a slide's HTML cites, in order: <cite data-ref="a, b">, <img data-ref="c">."""
    out = []
    for m in re.finditer(r"""\sdata-ref\s*=\s*(?:"([^"]*)"|'([^']*)')""", text):
        for key in re.split(r"[,\s]+", m.group(1) if m.group(1) is not None else m.group(2)):
            if key and key not in out:
                out.append(key)
    return out


if __name__ == "__main__":
    found, problems = read(sys.argv[1])
    print(json.dumps(found, indent=1, ensure_ascii=False))
    for line, message in problems:
        print(f"{sys.argv[1]}:{line}: {message}", file=sys.stderr)
