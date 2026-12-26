r"""TeX ↔ Office Math (OMML, ECMA-376 part 1, 22.1), the equations Word and PowerPoint write, with the standard library.

to_omml(tex, display=False, rpr=None) -> an m:oMath (display: in an m:oMathPara) or None; to_tex(element) -> TeX, Unknown
for what it cannot read. The TeX is an equation's inside: symbols (SYMBOLS), scripts, \frac \binom, \sqrt[n], \sum \int …
with limits, brackets and \left \right, accents and bars, \mathbf \mathbb … and \text, \lim and named functions, matrices
and cases, aligned lines (& the alignment point). Anything else gives None, so a writer keeps the TeX as text. rpr(italic)
gives each m:r its run look in the host's words (PowerPoint's a:rPr). A tokenizer, a parser to tuples, two emitters.
"""
import re
import unicodedata
from xml.sax.saxutils import escape

M = "http://schemas.openxmlformats.org/officeDocument/2006/math"
_pairs = lambda s: dict(zip(s.split()[::2], s.split()[1::2]))  # noqa: E731
SYMBOLS = _pairs(
    "alpha α beta β gamma γ delta δ epsilon ϵ varepsilon ε zeta ζ eta η theta θ vartheta ϑ iota ι kappa κ lambda λ mu μ nu ν "
    "xi ξ pi π varpi ϖ rho ρ varrho ϱ sigma σ varsigma ς tau τ upsilon υ phi ϕ varphi φ chi χ psi ψ omega ω Gamma Γ Delta Δ "
    "Theta Θ Lambda Λ Xi Ξ Pi Π Sigma Σ Upsilon Υ Phi Φ Psi Ψ Omega Ω infty ∞ partial ∂ nabla ∇ times × cdot ⋅ div ÷ pm ± "
    "mp ∓ leq ≤ geq ≥ neq ≠ approx ≈ equiv ≡ sim ∼ simeq ≃ cong ≅ propto ∝ to → leftarrow ← Rightarrow ⇒ Leftarrow ⇐ "
    "Leftrightarrow ⇔ leftrightarrow ↔ mapsto ↦ implies ⟹ iff ⟺ in ∈ notin ∉ ni ∋ subset ⊂ subseteq ⊆ supset ⊃ supseteq ⊇ "
    "cup ∪ cap ∩ setminus ∖ emptyset ∅ varnothing ∅ forall ∀ exists ∃ neg ¬ land ∧ lor ∨ ldots … cdots ⋯ vdots ⋮ ddots ⋱ "
    "circ ∘ bullet ∙ star ⋆ ast ∗ oplus ⊕ otimes ⊗ perp ⊥ parallel ∥ angle ∠ hbar ℏ ell ℓ Re ℜ Im ℑ aleph ℵ prime ′ "
    "langle ⟨ rangle ⟩ mid ∣ ll ≪ gg ≫ lfloor ⌊ rfloor ⌋ lceil ⌈ rceil ⌉ uparrow ↑ downarrow ↓ degree ° dagger † "
    "triangle △ square □ checkmark ✓ dots …")
SYMBOLS.update({"le": "≤", "ge": "≥", "ne": "≠", "rightarrow": "→", "wedge": "∧", "vee": "∨", "lvert": "|", "rvert": "|",
                "vert": "|", "Vert": "‖", "|": "‖", "{": "{", "}": "}", "%": "%", "#": "#", "&": "&", "_": "_", "$": "$",
                ",": "\u2009", ";": "\u2005", ":": "\u2005", ">": "\u2005", "quad": "\u2003", "qquad": "\u2003\u2003", " ": " ", "!": ""})
TEXOF = {v: "\\" + k + " " for k, v in reversed(list(SYMBOLS.items())) if len(k) > 1 and v != "|"} | (  # (the first name wins)
    {c: "\\" + c for c in "{}%#&_$"} | {"‖": "\\| ", "\u2009": "\\,", "\u2005": "\\;", "\u2003": "\\quad ", "′": "'", "−": "-"})
NARY = _pairs("sum ∑ prod ∏ coprod ∐ int ∫ iint ∬ iiint ∭ oint ∮ bigcup ⋃ bigcap ⋂ bigoplus ⨁ bigotimes ⨂ bigvee ⋁ bigwedge ⋀")
FUNCS = set("sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth log ln lg exp lim liminf limsup max min sup inf det  gcd deg arg dim ker hom Pr".split())
LIMITS = {"lim", "liminf", "limsup", "max", "min", "sup", "inf", "det", "gcd", "Pr"}  # (their subscript goes under them)
ACCENTS = {"hat": "\u0302", "widehat": "\u0302", "tilde": "\u0303", "widetilde": "\u0303", "vec": "\u20d7", "dot": "\u0307",
           "ddot": "\u0308", "check": "\u030c", "breve": "\u0306", "acute": "\u0301", "grave": "\u0300"}
STYLES = {"mathbf": ("sty", "b"), "boldsymbol": ("sty", "bi"), "mathit": ("sty", "i"), "mathrm": ("sty", "p"), "mathbb": ("scr", "double-struck"),
          "mathcal": ("scr", "script"), "mathfrak": ("scr", "fraktur"), "mathsf": ("scr", "sans-serif"), "mathtt": ("scr", "monospace")}
TEXSTYLE = {v: k for k, v in reversed(list(STYLES.items()))}
DELIMS = {"(": "(", ")": ")", "[": "[", "]": "]", "\\{": "{", "\\}": "}", "|": "|", "\\|": "‖", "\\langle": "⟨", "\\rangle": "⟩",
          "\\lvert": "|", "\\rvert": "|", "\\lfloor": "⌊", "\\rfloor": "⌋", "\\lceil": "⌈", "\\rceil": "⌉", ".": ""}
TEXDELIM = {v: k for k, v in reversed(list(DELIMS.items()))} | {"": "."}
ENVS = {"matrix": ("", ""), "pmatrix": ("(", ")"), "bmatrix": ("[", "]"), "Bmatrix": ("{", "}"), "vmatrix": ("|", "|"), "Vmatrix": ("‖", "‖"), "cases": ("{", "")}
LINES = {"aligned", "align", "align*", "gathered", "gather", "gather*", "split", "eqnarray", "eqnarray*"}
RELS = set("=<>") | set("≤≥≠≈≡∼≃≅∝→←⇒⇐⇔↔↦⟹⟺∈∉∋⊂⊆⊃⊇")
TOKEN = re.compile(r"\\[A-Za-z]+|\\.|\s+|.", re.S)


class Unknown(ValueError):
    """What the converter does not know (its message the TeX or element)."""


class _Parser:
    def __init__(self, tex):
        self.t, self.i = TOKEN.findall(tex), 0

    def peek(self):
        while self.i < len(self.t) and self.t[self.i].isspace():
            self.i += 1
        return self.t[self.i] if self.i < len(self.t) else None

    def take(self, want=None):
        t = self.peek()
        if want is not None and t != want:
            raise Unknown(f"{want} wanted, {t} found")
        self.i += 1
        return t

    def raw(self):  # a {…} group's characters as they stand (\text's)
        self.take("{")
        depth, out = 1, ""
        while self.i < len(self.t):
            t, self.i = self.t[self.i], self.i + 1
            depth += {"{": 1, "}": -1}.get(t, 0)
            if not depth:
                return out
            out += SYMBOLS.get(t[1:], t[1:]) if t[:1] == "\\" and len(t) == 2 else t
        raise Unknown("an open {")

    def braced(self, opening="{", closing="}"):
        self.take(opening)
        row = self.row({closing})
        self.take(closing)
        return row

    def group(self, stop=frozenset()):
        """A {…} group or one atom (with nothing after it), as a row."""
        return self.braced() if self.peek() == "{" else [n for n in [self.atom(stop)] if n]

    def row(self, stop):
        out = []
        while self.peek() is not None and self.peek() not in stop:
            if self.peek() == "}":
                raise Unknown("a } not opened")
            if self.peek() in ("^", "_"):
                which = self.take()
                out.append(_script(out.pop() if out else ("r", "", ()), which, self.group()))
            else:
                out += [n for n in [self.atom(stop)] if n]
        return out

    def scripts(self):
        got = {"_": None, "^": None}
        while self.peek() in got:
            which = self.take()  # (before the group: an assignment reads its right side first)
            got[which] = self.group()
        return got["_"], got["^"]

    def operand(self, stop):
        """The term an n-ary operator or a function works on: up to a relation, a + or − or the row's end."""
        return self.row(set(stop) | RELS | {"+", "-", "\\\\", "&"} | {f"\\{k}" for k, v in SYMBOLS.items() if v in RELS})

    def atom(self, stop):
        t = self.take()
        name = t[1:] if t.startswith("\\") else ""
        if t == "{":
            self.i -= 1
            return ("g", self.braced())
        if t in "([|" and t not in stop:  # plain brackets: a delimiter when they close in this row, else a character
            back, close = self.i, {"(": ")", "[": "]", "|": "|"}[t]
            try:
                inner = self.row({close, "}", "\\right", "&", "\\\\", "\\end"})
                if self.peek() == close:
                    self.take()
                    return ("d", t, close, inner)
            except Unknown:
                pass
            self.i = back
            return ("r", t, ())
        if not name:
            return ("r", {"'": "′", "-": "−"}.get(t, t), ())
        if name in ("frac", "dfrac", "tfrac", "binom"):
            num, den = self.group(), self.group()
            return ("d", "(", ")", [("f", num, den, True)]) if name == "binom" else ("f", num, den, False)
        if name == "sqrt":
            return ("rad", self.braced("[", "]") if self.peek() == "[" else [], self.group())
        if name in NARY:
            sub, sup = self.scripts()
            return ("nary", NARY[name], sub or [], sup or [], self.operand(stop))
        if name in FUNCS or name == "operatorname":
            word = self.raw() if name == "operatorname" else name
            sub, sup = self.scripts()
            head = [("r", word, (("sty", "p"),))]
            head = [("limLow" if name in LIMITS else "sSub", head, sub)] if sub is not None else head
            head = [("sSup", head, sup)] if sup is not None else head
            return ("func", head, self.operand(stop))
        if name == "left":
            opening, inner = self.take(), self.row({"\\right"})
            closing = self.take("\\right") and self.take()
            if opening not in DELIMS or closing not in DELIMS:
                raise Unknown(f"\\left{opening} … \\right{closing}")
            return ("d", DELIMS[opening], DELIMS[closing], inner)
        if name in ACCENTS:
            return ("acc", ACCENTS[name], self.group())
        if name in ("bar", "overline", "underline"):
            return ("bar", "bot" if name == "underline" else "top", self.group())
        if name in STYLES:
            return ("g", _styled(self.group(), STYLES[name]))
        if name in ("text", "textrm", "mbox", "textit", "textbf"):
            return ("r", self.raw(), (("nor", ""),))
        if name == "begin":
            return self.env(self.raw())
        if name in ("displaystyle", "textstyle", "limits", "nolimits", "big", "Big", "bigg", "Bigg", "bigl", "bigr", "Bigl", "Bigr"):
            return None
        if name in SYMBOLS:
            return ("r", SYMBOLS[name], ())
        raise Unknown(t)

    def env(self, kind):
        if kind not in ENVS and kind not in LINES:
            raise Unknown(f"\\begin{{{kind}}}")
        ends = {"&", "\\\\", "\\end"}
        rows = [[self.row(ends)]]
        while self.peek() in ("&", "\\\\"):
            if self.take() == "&":
                rows[-1].append(self.row(ends))
            else:
                rows.append([self.row(ends)])
        self.take("\\end")
        if self.raw() != kind:
            raise Unknown(f"\\begin{{{kind}}} closed otherwise")
        rows = rows[:-1] if len(rows) > 1 and rows[-1] == [[]] else rows
        if kind in LINES:  # (a line's cells joined again, each & an alignment point: m:aln on the run after it)
            aln = lambda c: [("r", c[0][1], c[0][2] + (("aln", ""),))] + c[1:] if c and c[0][0] == "r" else [("r", "", (("aln", ""),))] + c  # noqa: E731
            return ("eqArr", [sum((aln(_flat(c)) if k else c for k, c in enumerate(cells)), []) for cells in rows])
        return ("d", *ENVS[kind], [("m", rows)]) if any(ENVS[kind]) else ("m", rows)


def _script(base, which, arg):
    if (base[0], which) in (("sSub", "^"), ("sSup", "_")):  # (a_i^2 and a^2_i alike)
        return ("sSubSup", base[1], *((base[2], arg) if which == "^" else (arg, base[2])))
    return ("sSub" if which == "_" else "sSup", [base], arg)


def _styled(row, prop):
    return [("r", n[1], n[2] + (prop,)) if n[0] == "r" else ("g", _styled(n[1], prop)) if n[0] == "g" else n for n in row]


def _emit(row, rpr):
    out = []
    for n in _flat(row):  # (a group is its row; plain runs of one look are one m:r)
        if n[0] == "r" and out and out[-1][0] == "r" and out[-1][2] == n[2] and "aln" not in dict(n[2]):
            out[-1] = ("r", out[-1][1] + n[1], n[2])
        else:
            out.append(n)
    return "".join(_node(n, rpr) for n in out)


_flat = lambda row: [m for n in row for m in (_flat(n[1]) if n[0] == "g" else [n])]  # noqa: E731


def _node(n, rpr):
    e = lambda tag, row: f"<m:{tag}>{_emit(row, rpr)}</m:{tag}>" if row else f"<m:{tag}/>"  # noqa: E731
    val = lambda tag, v: f'<m:{tag} m:val="{escape(v, {chr(34): "&quot;"})}"/>'  # noqa: E731
    kind = n[0]
    if kind == "r":
        props = dict(n[2])
        pr = "".join(f"<m:{k}/>" if k in ("nor", "aln") else val(k, v) for k, v in sorted(props.items(), key=lambda kv: ("nor", "scr", "sty", "aln").index(kv[0])))
        upright = props.get("sty") in ("p", "b") or "nor" in props or not re.search(r"[^\W\d_]", n[1])
        return f"<m:r>{f'<m:rPr>{pr}</m:rPr>' if pr else ''}{rpr(not upright) if rpr else ''}<m:t xml:space=\"preserve\">{escape(n[1])}</m:t></m:r>"
    if kind in ("sSub", "sSup", "sSubSup"):
        return f"<m:{kind}>{e('e', n[1])}" + "".join(e(t, a) for t, a in zip({"sSup": ["sup"]}.get(kind, ["sub", "sup"]), n[2:])) + f"</m:{kind}>"
    if kind == "f":
        return f"<m:f>{'<m:fPr>' + val('type', 'noBar') + '</m:fPr>' if n[3] else ''}{e('num', n[1])}{e('den', n[2])}</m:f>"
    if kind == "rad":
        return f"<m:rad>{'' if n[1] else '<m:radPr>' + val('degHide', '1') + '</m:radPr>'}{e('deg', n[1])}{e('e', n[2])}</m:rad>"
    if kind == "nary":
        hide = (val("subHide", "1") if not n[2] else "") + (val("supHide", "1") if not n[3] else "")
        where = "subSup" if n[1] in "∫∬∭∮" else "undOvr"
        return f"<m:nary><m:naryPr>{val('chr', n[1])}{val('limLoc', where)}{hide}</m:naryPr>{e('sub', n[2])}{e('sup', n[3])}{e('e', n[4])}</m:nary>"
    if kind in ("d", "acc", "bar"):
        keys = {"d": ("begChr", "endChr"), "acc": ("chr",), "bar": ("pos",)}[kind]
        return f"<m:{kind}><m:{kind}Pr>{''.join(map(val, keys, n[1:]))}</m:{kind}Pr>{e('e', n[-1])}</m:{kind}>"
    if kind in ("func", "limLow"):
        return f"<m:{kind}>{e('fName' if kind == 'func' else 'e', n[1])}{e('e' if kind == 'func' else 'lim', n[2])}</m:{kind}>"
    if kind == "m":
        return "<m:m>" + "".join("<m:mr>" + "".join(e("e", c) for c in cells) + "</m:mr>" for cells in n[1]) + "</m:m>"
    if kind == "eqArr":
        return "<m:eqArr>" + "".join(e("e", r) for r in n[1]) + "</m:eqArr>"
    raise Unknown(kind)


def to_omml(tex, display=False, rpr=None):
    """The equation as OMML (an m:oMath, in an m:oMathPara when `display`), or None when it holds what this does not know."""
    try:
        p = _Parser(tex)
        row = p.row(set())
        if p.peek() is not None:
            raise Unknown(p.peek())
        inner = f'<m:oMath xmlns:m="{M}">{_emit(row, rpr)}</m:oMath>'
    except (Unknown, IndexError, AttributeError, TypeError):
        return None
    return inner if not display else (f'<m:oMathPara xmlns:m="{M}"><m:oMathParaPr><m:jc m:val="centerGroup"/></m:oMathParaPr>'
                                      + inner.replace(f' xmlns:m="{M}"', "", 1) + "</m:oMathPara>")


_local = lambda el: el.tag.rpartition("}")[2]  # noqa: E731


def _val(el, path, default=""):
    return default if (found := el.find(path.replace("m:", f"{{{M}}}"))) is None else found.get(f"{{{M}}}val", "")


def _kid(el, tag):
    return _tex(found) if (found := el.find(f"{{{M}}}{tag}")) is not None else ""


def _named(table, sign):
    if not (word := next((k for k, v in table.items() if v == sign), None)):
        raise Unknown(f"the sign {sign}")
    return "\\" + word


def _braced(tex):
    return tex if len(tex) == 1 or re.fullmatch(r"\\[A-Za-z]+ ?", tex) else "{" + tex + "}"


def _text(el):
    """An m:r as TeX: \\text{} for plain text, its characters by name, its look (\\mathbf …); an alignment point a &."""
    text = "".join(t.text or "" for t in el.iter(f"{{{M}}}t"))  # (PowerPoint's 𝑥, its letters in maths italic: plain x)
    text = "".join(unicodedata.normalize("NFKC", c) if "\U0001d400" <= c <= "\U0001d7ff" or c == "ℎ" else c for c in text)
    aligned = "&" if el.find(f"{{{M}}}rPr/{{{M}}}aln") is not None else ""
    if el.find(f"{{{M}}}rPr/{{{M}}}nor") is not None:
        return aligned + "\\text{" + text + "}"
    out = "".join(TEXOF.get(c, c) for c in text)
    sty, scr = _val(el, "m:rPr/m:sty"), _val(el, "m:rPr/m:scr")
    look = TEXSTYLE.get(("scr", scr)) if scr else TEXSTYLE.get(("sty", sty)) if sty not in ("", "i") else None
    return aligned + (f"\\{look}{{{out.strip()}}}" if look and out.strip() else out)


def _tex(el):
    kind = _local(el)
    if kind.endswith("Pr") or el.tag.startswith("{http://schemas.openxmlformats.org/drawingml"):
        return ""
    if kind in ("oMath", "e", "num", "den", "sub", "sup", "deg", "lim", "fName"):
        return "".join(_tex(k) for k in el).strip()
    if kind == "oMathPara":
        return " \\\\ ".join(_tex(k) for k in el.iter(f"{{{M}}}oMath"))
    if kind == "r":
        return _text(el)
    if kind in ("sSub", "sSup", "sSubSup"):
        sub, sup = _kid(el, "sub"), _kid(el, "sup")
        return _braced(_kid(el, "e")) + (f"_{{{sub}}}" if kind != "sSup" else "") + (f"^{{{sup}}}" if kind != "sSub" else "")
    if kind == "f":
        return f"\\{'binom' if _val(el, 'm:fPr/m:type') == 'noBar' else 'frac'}{{{_kid(el, 'num')}}}{{{_kid(el, 'den')}}}"
    if kind == "rad":
        return f"\\sqrt{'[' + deg + ']' if (deg := _kid(el, 'deg')) else ''}{{{_kid(el, 'e')}}}"
    if kind == "nary":
        sub, sup = _kid(el, "sub"), _kid(el, "sup")
        word = _named(NARY, _val(el, "m:naryPr/m:chr") or "∫")
        return word + (f"_{{{sub}}}" if sub else "") + (f"^{{{sup}}}" if sup else "") + " " + _kid(el, "e")
    if kind == "d":
        opening, closing = _val(el, "m:dPr/m:begChr", "("), _val(el, "m:dPr/m:endChr", ")")
        parts = [k for k in el if _local(k) == "e"]
        if len(parts) != 1 or opening not in TEXDELIM or closing not in TEXDELIM:
            raise Unknown("a delimiter of several parts or of other brackets")
        only = list(parts[0])
        one = _local(only[0]) if len(only) == 1 else ""
        env = next((k for k, v in ENVS.items() if v == (opening, closing)), None)
        if one == "m" and env or one == "f" and _val(only[0], "m:fPr/m:type") == "noBar" and (opening, closing) == ("(", ")"):
            return _matrix(only[0], env) if one == "m" else _tex(only[0])  # (a matrix in its environment, \binom itself)
        inner = _tex(parts[0])
        tall = any(_local(k) in ("f", "nary", "m", "eqArr", "rad") for k in parts[0].iter())
        if tall or opening in "{}⟨⟩‖⌊⌋⌈⌉" or closing in "{}⟨⟩‖⌊⌋⌈⌉" or not opening or not closing:
            return f"\\left{TEXDELIM[opening]} {inner} \\right{TEXDELIM[closing]}"
        return f"{opening}{inner}{closing}"
    if kind == "acc":
        return f"{_named(ACCENTS, _val(el, 'm:accPr/m:chr') or chr(0x302))}{{{_kid(el, 'e')}}}"
    if kind == "bar":
        inner = _kid(el, "e")
        return f"\\underline{{{inner}}}" if _val(el, "m:barPr/m:pos") == "bot" else f"\\{'bar' if len(inner) == 1 else 'overline'}{{{inner}}}"
    if kind == "func":
        name = re.sub(r"\\mathrm\{(\w+)\}", lambda m: f"\\{m[1]} " if m[1] in FUNCS else f"\\operatorname{{{m[1]}}}", _kid(el, "fName"))
        return f"{name} {_kid(el, 'e')}"
    if kind == "limLow":
        return f"{_kid(el, 'e').strip()}_{{{_kid(el, 'lim')}}}"
    if kind == "m":
        return _matrix(el, "matrix")
    if kind == "eqArr":
        return "\\begin{aligned} " + " \\\\ ".join(_tex(k) for k in el if _local(k) == "e") + " \\end{aligned}"
    raise Unknown(f"m:{kind}")


def _matrix(el, env):
    rows = [" & ".join(_tex(c) for c in mr if _local(c) == "e") for mr in el if _local(mr) == "mr"]
    return f"\\begin{{{env}}} " + " \\\\ ".join(rows) + f" \\end{{{env}}}"


def to_tex(element):
    """An m:oMath or m:oMathPara (ElementTree) as TeX; Unknown for an element or sign this does not read."""
    return re.sub(r"\s+", " ", _tex(element)).strip()
