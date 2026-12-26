"""The neutral slide model every converter reads into or writes from: the contract of app/convert/.

A reader (deck_in: a presentation folder of the tool's format; pptx_in: a .pptx; beamer_in: a Beamer .tex) makes a
Presentation; a writer (deck_out: a presentation folder; pptx_out: a .pptx; beamer_out: a .tex) takes one. A writer
knows the model alone, never the format it came from, and neither side needs a browser. What the modules of two
formats both need about the model is here (colours, equations in text, geometry, a cell's lines, the report); what they share about
files is in common.py.

Units. Every place and size is in SLIDE UNITS: px of the presentation's own slide, floats, (0, 0) its top left corner,
Presentation.width × height its bottom right (1280 × 720 unless the presentation says otherwise). A text size is in the
same px (32 px on a 720 px slide is 24 pt in PowerPoint). A writer scales once, in one function.

Colours. A colour is "" (none said: the theme's default for that thing), "none" (nothing drawn), a role of the theme
(ROLES), which follows a change of theme, or "#rrggbb", a colour of one's own. colour() tells a valid one;
Theme.palette() gives every role's #rrggbb (DEFAULT_COLOURS where the theme says none).

Order. Presentation.slides in showing order; Slide.boxes in z-order, the first at the back. Sections are flat: each
starts at a slide's index and runs to the next one's start; a nested section of the tool's format is one section here,
named "Outer: Inner". Box.group names the group a box belongs to, "outer/inner" for a group inside a group (nesting()
gives a writer where each opens and closes); a group's members stand together in the z-order.

Text. A Box holds Paragraphs, a Paragraph holds Runs. A line break inside a paragraph is "\\n" in a run's text. A
paragraph's `level` is 0 outside a list, 1 for a list's top items, 2 below them. An equation is TeX in a run's text:
\\( … \\) inline, \\[ … \\] (or $$ … $$) a line of its own (EQUATION finds them, DISPLAY tells a text that is one); a
box of kind "maths" is a display equation standing alone (Box.maths, Box.display). A citation is a run with `cite` (its
keys) and `page`, its text the citation as last drawn.

Clicks. Box.step and Paragraph.step: the click a thing, or a paragraph inside a box shown before it, appears on (0: with
the slide). A video or sound may start with the slide (Box.autoplay) and play again from its start (Box.loop).
Events. A slide holds its clicks one of two ways, as the format does (format/SPEC.md, Events): the steps above, when
things only appear on clicks, or Slide.events, when it says more (hide, highlight, play, an effect, a delay, a trigger
that is not a click); never both: a slide with events has every step 0. An Event's trigger and an Action's verb are the
format's words (format/events.py), their thing the id of a Box or a Paragraph of the slide (Box.id, Paragraph.id).

Tables. Box.rows is the full grid, row by row, one Cell per column: a cell that a merged cell covers is there with
covered=True and no text; the merged cell carries its rowspan and colspan. Box.columns: the column widths as shares.
A Cell's border is its own line all round (border, border_width, border_dash), or per side (Cell.sides). A table's
look is the theme's or plain (Box.plain, Box.bands); Cell.edges, drawn_fill and drawn_colour are that look as a browser
drew it (the theme's header row, bands and rules), kept apart from the cell's own so that a writer can give it as the
table's look and not as each cell's.

Places. A box's x, y, w, h (extent() a box's or a line's, outer() the box around several); a line's ends; a line's end attached to another box
(Box.from_on, to_on: "<id>:<side>", side_of() its point); a picture's crop; a text box's padding (Box.pad).
Presentation.estimated lists the slides whose places deck_in estimated without a browser; Box.key names the elements
a box was made from, so that places measured in a browser can be given back to it.

The report. Presentation.simplified is a list of (slide number counted from 1, a plain sentence a newcomer reads), 0 for
the whole presentation. Every reader and writer adds what it simplified or left out with said() (once per sentence); a
reader calls gather() at its end, so that a sentence said of three slides or more is one line naming them. The front
(convert.export) prints the report and writes it beside the result; deck_out writes it as import-report.md.

GAPS, part 1: what the model cannot hold, so no converter carries it (the reader that meets one says so):
- Animations beyond the events' (paths, an emphasis's own look: every emphasis is a highlight, an entrance's own effect other than fade,
  slide in and grow), a media's playback beyond play, pause and a time (trimming, volume); transitions.
- SmartArt as a diagram that lays itself out (the shapes PowerPoint drew of it are a group; without that drawing its
  words are a list), a chart other than bars, lines and pies (area, scatter, radar, the newer kinds: the picture the
  file keeps; a doughnut is a pie, horizontal bars upright), a chart's own colours, number formats and axis scales, an
  embedded object (the picture the file keeps of it), ink, embedded fonts, macros, a gradient other than a shape's (its
  first colour) and one from a rectangle's or shape's path (from the middle), pattern fills on shapes, a picture
  filling a text box or a line, a shape's picture tiled or placed off its box (covering it), shadows other than one outer shadow (inner, preset), glow, reflection and 3D, the theme's effects (effectRef), text
  on a curve, WordArt, a column gap of a box's own and more than three columns (one em apart, three), Mongolian
  vertical text (lines from left to right: vertical); a preset without a kind of the tool's (a rectangle), a
  freeform's guides worked out by formula (their points left out), a curved connector (straight), a turned line
  (unturned).
- A table style's own colours (the theme's table look, or plain; the theme's as a browser drew it: Cell.edges,
  drawn_fill, drawn_colour); a shape's words in more than one size, highlighted, in capitals (as typed)
  or raised and lowered (one size; bold, italic, underline, strikethrough, colours and links are kept).
- A theme beyond its eight role colours, its fonts and five sizes: fonts for East Asian and complex scripts (the
  pictures and words a master or layout puts on every slide are each slide's Slide.frame). Right-to-left text has no direction of its own
  (deck_out marks text holding such letters dir="auto").
- Beamer's overlays beyond a range (<2-3>: events) and an alert from a slide on (shown from their first click), TikZ and environments it does not know (their
  LaTeX in a code box), \\logo; a footnote is a number in the text and a slide note.
- The tool's own: a layout's flowing stack (Fit/Fill sizes), linked areas and the theme's CSS (drawn by a browser
  only: its colours, the section bar's look, the theme's logo and a heading's underline come as a browser drew them, in
  Slide.frame and the colours, and not without one; whether the section bar is shown is Presentation.header); live
  slide links (data-embed); what is for the presenter only (a slide marked presenter-only, an event "if presenter"):
  ordinary content, or left out with --no-presenter (deck_in.read); the Teleprompter's markers ([pause]) are text in
  the speaker notes; annotations (a comment's own marks are kept).

GAPS, part 2: what the model holds and a format cannot say (the writer says so where met):
- PowerPoint (pptx_out): slide notes apart from the speaker notes (added to them under the line SLIDE_NOTES); an
  equation omml.py cannot write (its TeX as text); a line's end on a side where PowerPoint has no point to join (a
  plain end); a YouTube video plays from YouTube (PowerPoint's online video); places estimated without a browser; a
  list item's own dash below the first level (read back as the usual dash there, the theme's); a titled block is one
  text box, its title a bold first line in the block's colour on the panel (no bar; its name says the block); a
  contents list is its words as made, named "Contents" (it does not follow later changes in PowerPoint); the section
  shown at the top of the slides (PowerPoint has no place for it: as drawn where a browser drew it, Slide.frame's
  Section bar, else left out; not read back as Presentation.header); a cross reference is its words as made with its
  link to the slide (its tooltip says what it shows; it does not follow later moves in PowerPoint); a comment's marks
  (left out), its place (the top left of the thing it is about, or of its area) and its kind and resolution (words
  before its text: read back).
- Beamer (beamer_out): video and sound (links; a video's poster the picture that links to it, not read back), crops, a shape's picture fill (its colour), cells' colours, borders and padding (LaTeX's own), list marks' own colours (the theme's), a table's look (its header bold over a rule) and merged-down cells, SVG, WebP, GIF and AVIF
  pictures (a framed box with their name), a mirrored picture, a picture's rounded corners (square), a paragraph's own spacing and indents (the class's), a text box's shrinking to fit (Beamer's shrink is a whole frame's), a titled block's own fill (the theme's), a cross reference's
  number or title (its words as made, in a \\hyperlink to the frame; read back as one when they still match), characters pdflatex cannot draw (the nearest LaTeX), comments (left out: Beamer has none),
  vertical East Asian and stacked text, turned text in the layout's flow (across; turned text placed by hand is
  turned), columns inside one text box (one column), charts (their data as a table under their title).
- The tool's format (deck_out): a shape kind it lacks (a rectangle), a picture a browser does not show (left out), a
  video or sound in a form browsers do not play (a link to it), the original theme (the generic theme, generic-dark
  for a dark one), slides of proportions other than its sizes 16:9, 4:3, 16:10 and A4 (the nearest of them, centred).
"""
import math
import re
from dataclasses import dataclass, field, replace

KINDS = ("title", "body", "text", "picture", "shape", "line", "table", "code", "maths", "video", "audio", "chart")
CHARTS = ("bar", "stacked", "line", "pie")  # Chart.kind
DIRECTIONS = ("", "down", "up", "vertical", "stacked")  # Box.direction: the way a text box's lines run
VEIL = "Background veil"  # the rectangle a PowerPoint file has for Slide.veil, by its name
ROLES = ("accent", "background", "text", "heading", "muted", "panel", "alert", "ok")
DEFAULT_COLOURS = {"text": "#000000", "background": "#ffffff", "heading": "#000000", "panel": "#eeeeee", "accent": "#2563eb",
                   "muted": "#5c6670", "alert": "#d92d20", "ok": "#12805c"}  # a role's colour where the theme gives none
HEX = re.compile(r"#[0-9a-fA-F]{6}")
EQUATION = re.compile(r"\\\((.+?)\\\)|\\\[(.+?)\\\]|\$\$(.+?)\$\$", re.S)  # in a run's text: inline \( \), a line of its own \[ \] or $$ $$
DISPLAY = re.compile(r"\s*(\\\[.*\\\]|\$\$.*\$\$)\s*", re.S)  # (fullmatch) a text that is one equation on a line of its own
TEX = re.compile(r"\\\(|\\\[|\$\$")  # (search) a text holding an equation
SLIDE_NOTES = "Slide notes (the text for readers):"  # the line above the slide notes where a format has speaker notes alone
SIDES = {"top": (0.5, 0), "right": (1, 0.5), "bottom": (0.5, 1), "left": (0, 0.5)}


def colour(value):
    """`value` when it is a model colour (a role, "none" or #rrggbb), else ""."""
    return value if value in ROLES or value == "none" or HEX.fullmatch(value or "") else ""


@dataclass
class Run:
    """A piece of text with one look. size in slide px (None: the box's); font "" (the box's),
    "heading", "body", "mono", or a family's name; baseline "", "sub" or "sup"; caps "", "all" (drawn in capitals, its
    letters kept as typed) or "small" (small capitals); code: inline code
    (a monospace run); link: an address, or "#<slide id>" for another slide; show: with such a link, a cross reference,
    "number" or "title" (its text that slide's number or title, as last made). cite: a citation's keys ("a, b"), its
    text the citation as last drawn (a writer that cannot cite writes the text); page: the page cited ("12", "12–14").
    The works cited are in the .bib files of Presentation.meta["bibliography"] (paths, the later winning by key) and
    how they are shown in meta["references"] (style, show, order, title: format/SPEC.md, References)."""
    text: str
    bold: bool = False
    italic: bool = False
    underline: bool = False
    strike: bool = False
    colour: str = ""
    highlight: str = ""
    size: float = None
    font: str = ""
    baseline: str = ""
    caps: str = ""
    code: bool = False
    link: str = ""
    show: str = ""
    cite: str = ""
    page: str = ""


@dataclass
class Paragraph:
    """One paragraph or list item. list "", "bullet" or "number" (start: the list's first number, the same on every item);
    align "", "left", "center", "right" or "justify" ("": the box's default). step: the click it
    appears on, counted on its slide with the boxes' (0: shown from the start), for a paragraph or
    list item that appears on a click of its own inside a box shown before it. id: for an event that names it. Spacing where it is the paragraph's own
    (else the theme's): line, the distance of its lines as a multiple of its text size (0: the theme's); before and
    after, the space above and below it in px (None: the theme's); indent, its left edge in from the box's in px (a list
    item's beyond its level's); first, its first line's own indent in px (negative: hanging). A reader may give line,
    before and after as the paragraph is drawn (deck_in: the theme's, theme_spaced()), and a writer whose format has a
    theme leaves out what it draws anyway (theme_alike()). mark, a list item's own
    mark ("": the theme's): "none", a bullet's character, or for a number "a", "A", "i" or "I" (letters, roman).
    mark_colour, a list item's mark's colour as drawn: a role or #rrggbb ("": its words' colour, as PowerPoint draws a mark
    without one of its own); a writer whose format has a theme leaves out the theme's."""
    runs: list = field(default_factory=list)
    level: int = 0
    list: str = ""
    start: int = 1
    align: str = ""
    step: int = 0
    id: str = ""
    line: float = 0.0
    before: float = None
    after: float = None
    indent: float = 0.0
    first: float = 0.0
    mark: str = ""
    mark_colour: str = ""
    style: str = ""  # its text style where it is not the box's kind's (format SPEC 5): "subtitle", "caption", "quote" or "heading"


@dataclass
class Cell:
    """One cell of a table's grid. header: of the header row; its runs bold as drawn (a header row a style draws in
    plain letters: runs not bold). fill a colour; border: the cell's own line all round, a colour ("": the theme's
    lines, "none": none), border_width in px, border_dash "", "dash", "dot" or "double". sides: where its sides differ,
    {"top" | "right" | "bottom" | "left": (colour, width, dash)} for each side with a line of its own (a side not
    there: the theme's lines), and border is then "". The table's look where a browser drew it, apart from the cell's
    own: edges, the lines on each side, side → (colour, width px, dash), width 0 for none; drawn_fill and drawn_colour,
    its fill ("" none drawn) and text colour; None and "" where not measured. pad: the space inside it, (top, right,
    bottom, left) in px, as PowerPoint's cell margins and CSS's padding; None: the reader's own (PowerPoint's 0.1 inch
    at the sides and 0.05 inch above and below, the theme's)."""
    paragraphs: list = field(default_factory=list)
    rowspan: int = 1
    colspan: int = 1
    covered: bool = False
    header: bool = False
    fill: str = ""
    valign: str = ""
    border: str = ""
    border_width: float = 0.0
    border_dash: str = ""
    sides: dict = None
    edges: dict = None
    drawn_fill: str = ""
    drawn_colour: str = ""
    pad: tuple = None


@dataclass
class Chart:
    """A chart's data (format/SPEC.md, Charts): kind one of CHARTS ("bar" side by side, "stacked", "line", "pie": the first
    series, a slice per category); title; x and y, the labels of its axes; categories, their names; series, (name,
    [value or None per category]) each."""
    kind: str = "bar"
    title: str = ""
    x: str = ""
    y: str = ""
    categories: list = field(default_factory=list)
    series: list = field(default_factory=list)


@dataclass
class Media:
    """A file a box shows or plays: its name (as it was called), bytes and content type
    ("image/png"); `url` instead of bytes for something on the web (a YouTube video: its watch page, common.watch)."""
    name: str
    data: bytes = b""
    content_type: str = ""
    url: str = ""


@dataclass
class Box:
    """One thing on a slide. kind: one of KINDS. role: the placeholder it fills ("title", "body",
    "picture"), "" when placed by hand; area: the layout area it stands in ("" when by hand).
    rotation in degrees clockwise; flip "", "h", "v" or "hv". fill and outline are colours (see
    above), outline_width in px, dash "", "dash", "dot" or "double", radius the corners' (px; a
    picture's as drawn, 0 square).
    size: the text's base size in px; valign "top", "middle" or "bottom"; fit "" (the box grows
    with its text), "fixed" or "shrink"; pad: the space inside the box's edge (px).
    shape: the tool's shape kind (rect, rounded, ellipse, star, arrow …); a line's ends are
    `ends` (x1, y1, x2, y2 in slide units) with `heads` "", "start", "end" or "both" and
    `elbow`; code: the code's text and language (a code box's paragraphs, when given, are its
    lines in the colours a browser drew them); maths: TeX and whether it is a line of its own
    (display); drawn: the box as a browser drew it, as pictures at their places (Boxes of kind picture,
    PNG, one for each element it was made of), for a writer to give where a program cannot draw what the
    box holds (its equations); None when none; media: a picture's file, a video's or an audio's; step: 0 with the slide, n
    appears on the n-th click; name, hidden: the layers list's; id: for connectors. crop: the
    part of a picture cut away, (top, right, bottom, left) as fractions of it, None for none;
    alt: a picture's or video's words for those who cannot see it.
    columns: a table's column widths as shares of its width (None: even); heights: its rows' heights as shares of its
    height (None: as its words need). group: the group a thing
    belongs to, a name its members share (members stand together in the z-order; "" none); a group
    inside a group is a path, "outer/inner" (groups_of, nesting). from_on, to_on: a line's end attached to another box of the slide,
    "<that box's id>:<side>" (top, right, bottom, left: the middle of that side), "" a free end.
    poster: a video's still picture (Media), shown before it plays. autoplay: a video or sound
    starts with the slide (not on a click of its own); loop: it plays again from its start.
    key: which elements of the source it was made from (deck_in: its per-slide counters,
    space-separated), so that boxes measured elsewhere can be given back for it.
    A table's look: the theme's (its header row filled, banded rows, its lines) unless plain (lines under its rows only,
    PowerPoint's No Style); bands: its rows banded in the theme's look (False: PowerPoint's Banded Rows off).
    block: a text box that is a titled block, Beamer's, "block", "alert" or "example" ("" none): its first paragraph the
    title (drawn in a bar of the accent, alert or ok colour), the rest on the panel unless it has a fill of its own.
    contents: a text box that is the presentation's contents, "all" or "current" (the slide's own section marked), ""
    none: its paragraphs are the sections as a list, as last made (a writer that can make it again does).
    direction: the way a text box's lines run, DIRECTIONS ("" across; "down" turned a quarter right, "up" a quarter left,
    "vertical" East Asian, lines from right to left, "stacked" letters one under another, lines from left to right); a turned box keeps its w and h
    (its lines run along h). text_columns: a text box's text in that many columns side by side (1, 2 or 3).
    chart: a box of kind "chart", its data (Chart).
    gradient: a shape's fill going from colour to colour, ((position 0…1, colour), …), its fill the first colour (for a
    writer without gradients); angle: its way, in degrees as CSS's (0 up, 90 to the right, 180 down); radial: from the
    middle out instead. shadow: (x, y, blur, colour, opacity 0…1) under a shape, picture or text box, px; () none.
    soft_edge: its edges fading out over that many px (PowerPoint's Soft Edges). gradient_of, shadow_of and their
    _text read and write the format's words for them. path: a freeform shape's outline (shape "path"), ((command,
    (numbers …)), …) with M, L, C, Q and Z, its points fractions of the box; path_of and path_text read and write it.
    picture: a shape's fill that is a picture (Media), covering the shape's whole box at its own proportions (its middle
    kept, cover_crop() what is cut away) and cut to its outline; it wins over a gradient, and fill stays the colour a
    writer without picture fills draws. picture_of and picture_text read and write the format's words for it."""
    kind: str
    x: float = 0.0
    y: float = 0.0
    w: float = 0.0
    h: float = 0.0
    rotation: float = 0.0
    flip: str = ""
    role: str = ""
    area: str = ""
    fill: str = ""
    outline: str = ""
    outline_width: float = 0.0
    dash: str = ""
    radius: float = 0.0
    paragraphs: list = field(default_factory=list)
    size: float = None
    valign: str = ""
    fit: str = ""
    pad: float = 0.0
    shape: str = ""
    ends: tuple = None
    heads: str = ""
    elbow: bool = False
    rows: list = None
    code: str = ""
    language: str = ""
    maths: str = ""
    display: bool = False
    drawn: list = None
    media: Media = None
    step: int = 0
    name: str = ""
    hidden: bool = False
    id: str = ""
    crop: tuple = None
    alt: str = ""
    columns: list = None
    heights: list = None
    group: str = ""
    from_on: str = ""
    to_on: str = ""
    poster: Media = None
    autoplay: bool = False
    loop: bool = False
    key: str = ""
    plain: bool = False
    bands: bool = True
    block: str = ""
    contents: str = ""
    direction: str = ""
    text_columns: int = 1
    chart: Chart = None
    gradient: tuple = ()
    angle: float = 180.0
    radial: bool = False
    shadow: tuple = ()
    soft_edge: float = 0.0
    path: tuple = ()
    picture: Media = None


def theme_spaced(paragraphs, drawn):
    """A box's paragraphs' spacing as a theme's CSS draws them, in the model's terms, for a reader that gives each
    paragraph the spacing it is drawn with (deck_in: a writer such as pptx_out then writes it, and PowerPoint draws the
    lines as the theme does). drawn: each paragraph's (line, before px, after px) where the theme says it. In CSS two
    paragraphs are as far apart as the larger of the one's after and the next's before; in the model (PowerPoint's way)
    the one's after plus the next's before. So: [(line, before, after)], a paragraph's own where it has one; else its
    line the theme's, its before what makes the gap the theme draws (None for the first: its box is where it is drawn),
    its after 0, but the last's the theme's."""
    out, last = [], len(paragraphs) - 1
    for k, (p, (line, before, after)) in enumerate(zip(paragraphs, drawn)):
        if p.before is not None or not k:
            gap = p.before
        else:
            prev, (_, _, prev_after) = paragraphs[k - 1], drawn[k - 1]
            shown = prev.after if prev.after is not None else prev_after  # (the margin CSS draws below the one before)
            gap = round(max(0.0, max(shown, before) - out[-1][2]), 2)
        out.append((p.line or line, gap, p.after if p.after is not None else round(after, 2) if k == last else 0.0))
    return out


def theme_alike(paragraphs, drawn):
    """Whether a box's paragraphs are spaced as a theme's CSS draws them (drawn as for theme_spaced()), so that a writer
    whose format has that theme leaves their spacing out: (their lines, each within 0.05 of the theme's; the gaps between
    them, PowerPoint's after plus before against CSS's larger of the two, and the last one's after, each within 1 px)."""
    lines = all(not p.line or abs(p.line - d[0]) <= 0.05 for p, d in zip(paragraphs, drawn))
    gaps = [((paragraphs[k - 1].after or 0) + (p.before or 0), max(drawn[k - 1][2], drawn[k][1])) for k, p in enumerate(paragraphs) if k]
    ends = [(paragraphs[-1].after, drawn[-1][2])] if paragraphs and paragraphs[-1].after is not None else []
    return lines, all(abs(a - b) <= 1 for a, b in gaps + ends)


def cell_lines(cell):
    """A cell's own line on each side, {side: (colour, width, dash)}, a side without one left out (the theme's lines)."""
    if cell.sides:
        return {s: v for s, v in cell.sides.items() if s in SIDES and v and v[0]}
    return {s: (cell.border, cell.border_width, cell.border_dash) for s in SIDES} if cell.border else {}


def cell_border(lines):
    """Cell's border fields from {side: (colour, width, dash)}: border all round where the four sides agree, else sides."""
    lines = {s: v for s, v in lines.items() if s in SIDES and v and v[0]}
    alike = set(lines.values())
    if len(lines) == 4 and len(alike) == 1:
        return dict(zip(("border", "border_width", "border_dash"), alike.pop()))
    return {"sides": lines} if lines else {}


def side_of(box, side):
    """The middle of a box's side ("top", "right", "bottom", "left") in slide units: where a line attached there
    (Box.from_on, to_on) ends. A turned box's outer box, upright, as the tool's reader takes it (theme/deck.js, connect)."""
    turn = math.radians(box.rotation)
    w, h = abs(box.w * math.cos(turn)) + abs(box.h * math.sin(turn)), abs(box.w * math.sin(turn)) + abs(box.h * math.cos(turn))
    fx, fy = SIDES[side]
    return (box.x + box.w / 2 + (fx - 0.5) * w, box.y + box.h / 2 + (fy - 0.5) * h)


def outer(rects):
    """(x, y, w, h) around the boxes (x, y, w, h) given, None for none."""
    rects = list(rects)
    if not rects:
        return None
    x0, y0 = min(r[0] for r in rects), min(r[1] for r in rects)
    return x0, y0, max(r[0] + r[2] for r in rects) - x0, max(r[1] + r[3] for r in rects) - y0


def extent(box):
    """(x, y, w, h) a box takes on its slide: a line's between its ends, any other's its own box (unturned)."""
    if box.kind == "line" and box.ends:
        x1, y1, x2, y2 = box.ends
        return min(x1, x2), min(y1, y2), abs(x2 - x1), abs(y2 - y1)
    return box.x, box.y, box.w, box.h


def groups_of(box):
    """The groups a box stands in, the outermost first (Box.group split at "/"); [] for none."""
    return [g for g in (box.group or "").split("/") if g]


def nesting(boxes):
    """Boxes in z-order as a writer of groups goes through them: [(opens, box, closes)]. opens: for each group that
    starts at the box, the outermost first, its members (a group of one is not opened); closes: how many groups end
    after it. A group's members stand together in the z-order; one split by another thing is written as two groups."""
    paths = [tuple(groups_of(b)) for b in boxes]
    out, stack = [], []
    for k, b in enumerate(boxes):
        opens = []
        for d in range(len(stack), len(paths[k])):
            prefix, end = paths[k][:d + 1], k
            while end < len(boxes) and paths[end][:d + 1] == prefix:
                end += 1
            if end - k < 2:
                break
            opens.append(boxes[k:end])
            stack.append(prefix)
        after = paths[k + 1] if k + 1 < len(boxes) else ()
        closes = 0
        while stack and after[:len(stack[-1])] != stack[-1]:
            stack.pop()
            closes += 1
        out.append((opens, b, closes))
    return out


# ---------------------------------------------------------------- a fill's gradient, a shadow, soft edges (the format's words)

def gradient_of(text):
    """data-gradient ("<angle>deg, <colour> <n>%, …" or "radial, …"; format SPEC) as (stops ((position 0…1, colour), …),
    angle in degrees as CSS's (0 up, 90 to the right), radial); ((), 180.0, False) for none or one it cannot read."""
    parts = [p.strip() for p in (text or "").split(",")]
    head = parts[0].lower() if parts else ""
    turn = re.fullmatch(r"(-?[\d.]+)\s*(deg)?", head)
    if not (turn or head == "radial") or len(parts) < 3:
        return (), 180.0, False
    stops = []
    for k, part in enumerate(parts[1:]):
        m = re.fullmatch(r"(\S+)(?:\s+(-?[\d.]+)%)?", part)
        if not m or not colour(m[1]) or m[1] == "none":
            return (), 180.0, False
        stops.append((min(1.0, max(0.0, float(m[2]) / 100)) if m[2] else k / (len(parts) - 2), m[1]))
    return tuple(stops), (float(turn[1]) % 360 if turn else 180.0), head == "radial"


def gradient_text(stops, angle=180.0, radial=False):
    """The format's data-gradient for a gradient (gradient_of's), "" for none."""
    if len(stops) < 2:
        return ""
    return ", ".join([("radial" if radial else f"{round(angle % 360, 1):g}deg")] + [f"{c} {round(pos * 100, 1):g}%" for pos, c in stops])


def shadow_of(text):
    """data-shadow ("<x> <y> <blur> <colour> [<n>%]", px and a colour; format SPEC) as (x, y, blur, colour, opacity 0…1);
    () for none or one it cannot read."""
    m = re.fullmatch(r"\s*(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)\s+(\S+)(?:\s+([\d.]+)%)?\s*", text or "")
    if not m or not colour(m[4]) or m[4] == "none":
        return ()
    return float(m[1]), float(m[2]), float(m[3]), m[4], min(1.0, float(m[5]) / 100) if m[5] else 1.0


def shadow_text(shadow):
    """The format's data-shadow for a shadow (shadow_of's), "" for none."""
    if not shadow:
        return ""
    x, y, blur, c, opacity = shadow
    return f"{round(x, 1):g} {round(y, 1):g} {round(blur, 1):g} {c}" + (f" {round(opacity * 100):g}%" if opacity < 1 else "")


# ---------------------------------------------------------------- a shape's picture fill (the format's data-picture)

def picture_of(text):
    """data-picture ("url(<file>)", the file in the slide's folder, quoted or not; format SPEC) as the file's name, ""
    for none or one it cannot read (theme/deck.js's pictureOf)."""
    m = re.fullmatch(r"""\s*url\(\s*(["']?)([^"')]+)\1\s*\)\s*""", text or "", re.I)
    return m[2].strip() if m else ""


def picture_text(name):
    """The format's data-picture for a file of the slide's folder, "" for none (quoted when the name holds a space)."""
    return "" if not name else f"url('{name}')" if re.search(r"\s", name) else f"url({name})"


def cover_crop(size, w, h):
    """What is cut away of a picture of `size` (width, height) covering a w × h box at its own proportions, its middle
    kept: (top, right, bottom, left) as fractions of it; (0, 0, 0, 0) when its size is not known."""
    if not size or not size[0] or not size[1] or not w or not h:
        return 0.0, 0.0, 0.0, 0.0
    ratio = size[0] / size[1]
    if w / h > ratio:
        cut = (1 - h / (w / ratio)) / 2
        return cut, 0.0, cut, 0.0
    cut = (1 - w / (h * ratio)) / 2
    return 0.0, cut, 0.0, cut


# ---------------------------------------------------------------- a freeform shape's outline (the format's data-path)

PATH_ARGS = {"M": 2, "L": 2, "C": 6, "Q": 4, "Z": 0}


def path_of(text):
    """data-path (a freeform shape's outline, format SPEC: SVG path data of M, L, C, Q and Z only, absolute, its points
    fractions of the shape's box) as ((command, (numbers …)), …); () for none or one it cannot read."""
    tokens = re.findall(r"[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)", text or "")
    out, k = [], 0
    while k < len(tokens):
        cmd, n = tokens[k], PATH_ARGS.get(tokens[k])
        args = tokens[k + 1:k + 1 + (n or 0)]
        if n is None or len(args) < n or any(a.isalpha() for a in args):
            return ()
        out.append((cmd, tuple(float(a) for a in args)))
        k += 1 + n
    return tuple(out) if len(out) > 1 and out[0][0] == "M" else ()


def path_text(path):
    """The format's data-path for a path (path_of's), "" for none."""
    return " ".join(" ".join([c] + [f"{round(v, 4) + 0.0:g}" for v in args]) for c, args in path)


@dataclass
class Area:
    """A layout's area (its slot): name, the kinds it takes ("heading", "text", "picture",
    "video", "quote", "any") and its box in slide units."""
    name: str
    kinds: list
    x: float
    y: float
    w: float
    h: float


@dataclass
class Layout:
    """A layout the presentation's slides use; header and footer: whether its slides show them;
    kind: what it is in a neutral word, "title", "section", "columns", "picture" or "plain"."""
    name: str
    label: str = ""
    areas: list = field(default_factory=list)
    header: bool = True
    footer: bool = True
    kind: str = ""


@dataclass
class Theme:
    """colours: role → "#rrggbb"; fonts: "heading", "body", "mono" → a family's name; sizes:
    "base", "h1" … "h4" → px; dark: a dark background."""
    name: str = ""
    colours: dict = field(default_factory=dict)
    fonts: dict = field(default_factory=dict)
    sizes: dict = field(default_factory=dict)
    dark: bool = False

    def palette(self):
        """Every role's #rrggbb: the theme's, DEFAULT_COLOURS for those it does not give."""
        return {**DEFAULT_COLOURS, **self.colours}


@dataclass
class Action:
    """What an event does: verb (show, hide, highlight, dim-rest, play, pause, seek, zoom, or one a reader keeps as it
    was written); thing: the id of the Box or Paragraph it acts on; effect for show and hide ("" the default, fade;
    "none", "slide", "grow"); time: seek's, in seconds; text: "back" for zoom back, an unknown action's words."""
    verb: str
    thing: str = ""
    effect: str = ""
    time: float = None
    text: str = ""


@dataclass
class Event:
    """One event of a slide: trigger (click, with, after, open, end, at, or one a reader keeps as written); thing: the
    Box id a click on a thing, a video's end or time waits for; time: after's delay or at's time, in seconds (on another
    trigger, made only by for_audience for an export: a delay after it); condition
    ("" none); actions in order; text: an unknown trigger's words."""
    trigger: str
    thing: str = ""
    time: float = None
    condition: str = ""
    actions: list = field(default_factory=list)
    text: str = ""


@dataclass
class Slide:
    """id: the slide's id; layout: a key of Presentation.layouts; background: a colour or a
    picture (Media), which then covers the slide (fit "") or shows whole in its middle ("contain"), over the colour
    `ground`; veil: how much of that colour lies over the picture, 0…1; notes: the speaker notes, slide_notes: the text for readers (both lists of
    Paragraphs); footer: {"left", "center", "right"} → the text shown there, "" none, with "{n}"
    and "{total}" left for the writer (the slide's number and the count), "{date}" the presentation's date.
    frame:what the theme and the presentation draw on the slide besides its own things, as a browser drew it (Boxes,
    named for what they are: "Footer" (role "footer", the slot its area: the footer's look and place, its words
    Slide.footer's), "Logo", "Rule", "Section bar" (one group), "Underline"); [] where not measured. From a PowerPoint
    file, what its slide master and layout draw besides their placeholders (a band, a logo, a line of words), as
    PowerPoint draws them behind the slide's own things, each by its own name. A writer may put what is the same on every
    slide of a layout on that layout; a writer of the tool's format writes it only with the file's own look (on each
    slide, behind its own things: the format's themes and layouts hold no such things).
    events: its Events, in order (see Events above). comments: its Comments, oldest first.
    name: the slide's own name (format: data-name on its section; PowerPoint: its title placeholder's words, one off the
    slide where nothing on it is a heading; Beamer: \\frametitle), "" where it has none of its own."""
    id: str
    layout: str = ""
    hidden: bool = False
    background: object = ""
    fit: str = ""
    ground: str = ""
    veil: float = 0.0
    boxes: list = field(default_factory=list)
    notes: list = field(default_factory=list)
    slide_notes: list = field(default_factory=list)
    footer: dict = field(default_factory=dict)
    frame: list = field(default_factory=list)
    events: list = field(default_factory=list)
    comments: list = field(default_factory=list)
    name: str = ""


def event_of(line):
    """An Event from one line of the format's list as format/events.py parse_line reads it (a dict)."""
    t = line["trigger"]
    return Event(t["kind"], t.get("ref") or "", t.get("time"), line.get("condition") or "", text=t.get("text") or "",
                 actions=[Action(a["verb"], a.get("ref") or "", a.get("effect") or "", a.get("time"), a.get("text") or "") for a in line["actions"]])


def line_of(event, verbs):
    """An Event as the dict format/events.py line_of writes (`verbs`: the actions it knows, events.ACTIONS)."""
    return {"trigger": {"kind": event.trigger, "ref": event.thing or None, "time": event.time, "text": event.text or None},
            "condition": event.condition or None,
            "actions": [{"verb": a.verb, "ref": a.thing or None, "effect": a.effect or None, "time": a.time, "text": a.text or None, "known": a.verb in verbs}
                        for a in event.actions]}


def clicks_of(events):
    """How many clicks the events take (a click on a thing and the pointer over it are not: that thing's own sequence;
    a trigger not known is)."""
    known = ("click", "with", "after", "open", "end", "at", "hover")
    return sum(1 for e in events if (e.trigger == "click" and not e.thing) or e.trigger not in known)


def for_audience(events):
    """A slide's events without those only for the Presenter view (condition "presenter"), for an export that leaves
    out presenter-only parts (--no-presenter, deck_in.presenter_left), and how many were left out. An event that followed one left out
    (with, after) takes the trigger of the one it followed, so what the audience sees comes when it came: after a left-out
    click it comes on that click, its own delay kept as the event's time (a click, the slide opening, a click on a thing or
    a video's end with a time: that long after it; a time on the slide or a video's time: that much later); after a
    left-out delay its delay adds to its own."""
    out, left, lead = [], 0, None  # (lead: the trigger the next follower takes, from the events left out before it)
    for e in events:
        follows = e.trigger in ("with", "after")
        if e.condition == "presenter":
            left += 1
            if not follows:
                lead = replace(e, condition="", actions=[])
            elif e.trigger == "after" and lead is None:  # (a delay after a kept event: the next one comes that much later)
                lead = replace(e, condition="", actions=[])
            elif e.trigger == "after":  # (a delay after one left out: the time the next one takes grows by it)
                lead = replace(lead, time=(lead.time or 0) + (e.time or 0))
            continue
        if lead is not None and follows:
            own = (e.time or 0) if e.trigger == "after" else 0
            if lead.trigger == "after":
                e = replace(e, trigger="after", time=(lead.time or 0) + own)
            else:
                time = (lead.time or 0) + own
                e = replace(e, trigger=lead.trigger, thing=lead.thing, time=time if time or lead.trigger == "at" else None, text=lead.text)
        lead = None
        out.append(e)
    return out, left


def presenter_things(events):
    """The things only the Presenter view shows: hidden before the first event (their first show or hide is a show) and
    shown only by events for the Presenter view. --no-presenter leaves them out with those events (deck_in.presenter_left)."""
    first, shown = {}, set()
    for e in events:
        for a in e.actions:
            if a.verb in ("show", "hide") and a.thing:
                first.setdefault(a.thing, a.verb)
                if a.verb == "show" and e.condition != "presenter":
                    shown.add(a.thing)
    return {t for t, verb in first.items() if verb == "show" and t not in shown}


def on_thing(event):
    """Whether an event waits for a click on a thing or the pointer over it: that thing's own sequence, apart from the
    slide's clicks (format/SPEC.md, Events; PowerPoint's triggers, an interactive sequence)."""
    return event.trigger in ("click", "hover") and bool(event.thing)


@dataclass
class Comment:
    """A comment on a slide, never shown when presenting (format/SPEC.md, Comments): text; kind "note" or "todo" (an
    instruction); resolved, with its answer; by (who wrote it) and made (when, ISO 8601); on: the Box.id of the thing it
    is about ("" the whole slide); area: (x, y, w, h) in slide px, a place it is about; marks: the tool's own marks drawn
    with it, as comments.json has them."""
    text: str
    kind: str = "note"
    resolved: bool = False
    answer: str = ""
    by: str = ""
    made: str = ""
    on: str = ""
    area: tuple = None
    marks: list = None


@dataclass
class Section:
    title: str
    start: int


@dataclass
class Presentation:
    name: str
    title: str = ""
    width: float = 1280.0
    height: float = 720.0
    theme: Theme = field(default_factory=Theme)
    layouts: dict = field(default_factory=dict)
    sections: list = field(default_factory=list)
    slides: list = field(default_factory=list)
    meta: dict = field(default_factory=dict)
    simplified: list = field(default_factory=list)
    # The slides (from 1) where several things share a layout's area and their places were estimated, not
    # measured in a browser: a writer that places them as the model says says so; one that lays out itself does not.
    estimated: list = field(default_factory=list)
    # The section shown at the top of each slide (the tool's section bar, a Beamer theme's headline): True, False, or
    # None where the source does not say (a writer keeps its own default).
    header: bool = None
    # The page's own size in px at 96 an inch, where the source says one that is not simply 720 high: a presentation's
    # size of its own ("1080x1920"), PowerPoint's sldSz. A writer makes its page that size (PowerPoint's in EMU) and
    # the importer keeps it (deck.size_for); None: as wide as width and 720 high, scaled as each writer does.
    px: tuple = None

    def said(self, number, sentence):
        """One line of the report (slide `number` from 1, 0 for the whole presentation), once."""
        if (number, sentence) not in self.simplified:
            self.simplified.append((number, sentence))

    def gather(self):
        """A sentence said of three slides or more becomes one line for the whole presentation naming them, at the first's place."""
        often = {}
        for n, sentence in self.simplified:
            often.setdefault(sentence, []).append(n)
        many = {s: ns for s, ns in often.items() if 0 not in ns and len(ns) >= 3}
        self.simplified = [(0, "Slides " + ", ".join(map(str, many[s][:-1])) + f" and {many[s][-1]}: {s}") if s in many else (n, s)
                           for n, s in self.simplified if s not in many or n == many[s][0]]
