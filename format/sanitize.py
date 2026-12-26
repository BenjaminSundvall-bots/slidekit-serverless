"""What a reader must not run (format/SPEC.md, "What a reader must not run"), taken out of a slide's HTML text.

    import sanitize; sanitize.clean(text) -> (text, how many were taken out)

The standard library only. The same rules as the pages' app/core/sanitize.js, which cleans every slide before it is
drawn; this one is for what is written without a browser: ./slide export's one file (app/convert/html_out.py) holds
its slides cleaned, and the validator names what a slide must not hold with the same test of an address (unsafe_url).
tests/sandbox-check.py holds the two to the same cases.

Taken out: <script> (an SVG one too), <iframe>, <object>, <embed>, <frame>, <frameset>, <applet>, <portal>,
<fencedframe>, <base>, <link> and <meta http-equiv>, each with what it holds; every attribute whose name starts with
"on"; srcdoc; data-background-iframe; a javascript: or vbscript: address, or a data: one that is HTML or script, in an
attribute that holds an address; a style or srcset holding a javascript: address; an SVG animation setting one. A slide
without any of it comes back byte for byte; a tag that loses an attribute is written again with the rest, values
escaped.
"""
import html
import html.parser
import re

DROP = {"script", "iframe", "object", "embed", "frame", "frameset", "applet", "portal", "fencedframe", "base", "link"}
VOID = {"embed", "frame", "base", "link", "meta"}  # (no end tag: the tag alone is taken out)
ADDRESS = {"href", "xlink:href", "src", "action", "formaction", "poster", "data", "data-src", "codebase", "background",
           "lowsrc", "dynsrc", "cite", "longdesc", "ping", "data-background-image", "data-background-video", "data-preview-link"}
LISTS = {"srcset", "style"}
ATTRIBUTES = {"srcdoc", "data-background-iframe"}
ANIMATION = {"animate", "set", "animatetransform", "animatemotion"}
ANIMATED = ("to", "from", "values", "by")
FOREIGN = {"svg", "math"}
BAD_DATA = re.compile(r"data:\s*(?:text/html|application/xhtml\+xml|(?:text|application)/xml|(?:text|application)/(?:x-)?(?:java|ecma|vb)script)\b")


def unsafe_url(value):
    """Whether an address runs code: javascript: or vbscript:, or data: that is HTML or script. As the browser reads
    it: tabs and line breaks anywhere and leading control characters and spaces do not count; any case."""
    v = re.sub(r"[\t\n\r]", "", value or "").lstrip("".join(chr(c) for c in range(0x21))).lower()
    return v.startswith(("javascript:", "vbscript:")) or bool(BAD_DATA.match(v))


def holds_script(value):
    """A value holding several addresses (srcset, a style's url()): a javascript: or vbscript: one anywhere in it."""
    return bool(re.search(r"(?:java|vb)script:", re.sub(r"[\x00-\x20]", "", value or ""), re.I))


def bad_attribute(name, value):
    name = name.lower()
    return (name.startswith("on") or name in ATTRIBUTES or (name in ADDRESS and unsafe_url(value))
            or (name in LISTS and holds_script(value)))


def dropped(tag, attrs):
    """Whether the element goes, with what it holds."""
    return (tag in DROP or (tag == "meta" and any(n == "http-equiv" for n, _v in attrs))
            or (tag in ANIMATION and any(n in ANIMATED and holds_script(v) for n, v in attrs)))


class _Cleaner(html.parser.HTMLParser):
    def __init__(self, text):
        super().__init__(convert_charrefs=False)
        self.text, self.cuts, self.removed = text, [], 0
        self.starts = [0] + [m.end() for m in re.finditer("\n", text)]
        self.skip = None  # (tag, depth, start offset) while inside an element that goes
        self.foreign = 0

    def at(self):
        line, column = self.getpos()
        return self.starts[line - 1] + column

    def set_cdata_mode(self, elem, *args, **kwargs):
        # Inside <svg> or <math> a <style> is not raw text for a browser: what is in it is read as tags, and is cleaned.
        if elem == "style" and self.foreign:
            return
        super().set_cdata_mode(elem, *args, **kwargs)

    def _start(self, tag, attrs, closed):
        start = self.at()
        end = start + len(self.get_starttag_text())
        if self.skip:
            if tag == self.skip[0] and not closed:
                self.skip[1] += 1
            return
        if dropped(tag, attrs):
            self.removed += 1
            if closed or tag in VOID:
                self.cuts.append((start, end, ""))
            else:
                self.skip = [tag, 1, start]
            return
        if tag in FOREIGN and not closed:
            self.foreign += 1
        if any(bad_attribute(n, v) for n, v in attrs):
            self.removed += 1
            kept = "".join(f" {n}" if v is None else f' {n}="{html.escape(v, quote=True)}"' for n, v in attrs if not bad_attribute(n, v))
            self.cuts.append((start, end, f"<{self.get_starttag_text()[1:1 + len(tag)]}{kept}{' /' if closed else ''}>"))

    def handle_starttag(self, tag, attrs):
        self._start(tag, attrs, False)

    def handle_startendtag(self, tag, attrs):
        self._start(tag, attrs, True)

    def handle_endtag(self, tag):
        if self.skip:
            if tag == self.skip[0]:
                self.skip[1] -= 1
                if not self.skip[1]:
                    start = self.at()
                    close = self.text.find(">", start)
                    self.cuts.append((self.skip[2], len(self.text) if close < 0 else close + 1, ""))
                    self.skip = None
            return
        if tag in FOREIGN and self.foreign:
            self.foreign -= 1


def clean(text):
    """The slide's text without what a reader must not run, and how many elements were cleaned (0: the text as it was)."""
    parser = _Cleaner(text)
    parser.feed(text)
    parser.close()
    if parser.skip:  # (never closed: everything after it goes, as a browser would hold it inside)
        parser.cuts.append((parser.skip[2], len(text), ""))
    if not parser.removed:
        return text, 0
    out, at = [], 0
    for start, end, instead in sorted(parser.cuts):
        if start < at:
            continue
        out += [text[at:start], instead]
        at = end
    out.append(text[at:])
    return "".join(out), parser.removed
