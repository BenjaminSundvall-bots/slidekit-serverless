#!/usr/bin/env python3
"""The sample presentations kept in tests/convert/ for the round trip (roundtrip-check), made again with the same bytes
each run (the zip's times fixed): PowerPoint files built by hand to look as PowerPoint and Google Slides write theirs,
and the pictures the Beamer files beside them show. The .tex files themselves are written by hand and kept as they are.
Standard library and nothing of the tool's own code (as pptx_samples.py, whose small XML helpers it uses).

    python3 -B tests/convert_samples.py [FOLDER]   writes them into tests/convert/ (or FOLDER), says what it wrote
    make(folder) -> [the paths written, relative to it]
    PPTX: {file name: (what it is, the function that makes it)}; PICTURES: {path: (width, height, colour)}
    TEX: the Beamer files kept there, each with its folder of pictures

What each PowerPoint file is like:
- "PowerPoint lecture.pptx": PowerPoint 365's Office theme at 16:9, its eight usual layouts (Title Slide, Title and
  Content, Section Header, Two Content, Comparison, Title Only, Blank, Picture with Caption), placeholders without
  places of their own, lists with levels and numbers, runs, a link, a table, a shape and an arrow, pictures in
  placeholders, speaker notes, sections; docProps, presProps and a notes master as PowerPoint writes them.
- "Company template.pptx": a firm's own template: its colours and fonts (Georgia, Verdana), a band and a logo on the
  master, layouts that put the title and text elsewhere than Office's, one layout of its own ("Title, Text and Source").
- "Google Slides export.pptx": what File → Download → Microsoft PowerPoint writes in Google Slides: 16:9 at 10 × 5.625
  inches, the Simple Light theme in Arial, layouts named TITLE, SECTION_HEADER, TITLE_AND_BODY …, every placeholder
  with its place and insets on the slide, bullets as characters, shapes named "Google Shape;…", a notes page per slide.
- "Old 4x3.pptx": an older 4:3 file of PowerPoint 2010: Office theme, title, bullets, two columns, a table, a hidden slide.
- "Generated course.pptx": a course's slides as a slide generator writes them on a template of its own: the master's
  colour map turned round (light text on a dark ground: bg1 is dk1) and its own background dark, while the one layout
  every slide uses has a light background of its own (what the slides show); one slide on a background of its own.
  The master draws a rule under the title on every slide, the layout a band down the left and a line of words at the
  bottom. A card's words are plain rectangles with nothing drawn and not marked as text boxes (one centred, wrapping in
  the middle of its box), though the file marks its other text boxes. A text box's words are pushed down by three empty
  paragraphs before them. A table's rows are taller than its frame says, its words 18 pt, the first column's centred;
  its style the plain No Style, No Grid with the first row flagged (drawn as the others), one cell a list of boxes.
  The body's spacing is inherited, none on the slide: its line spacing (150 %) from the master's text styles, its space
  before (12 pt, over the master's 18 pt) and after (6 pt) from the layout's placeholder. PowerPoint's online video
  (a YouTube video from a start) with the still picture the file keeps for it. Words in capitals (All Caps): inherited
  from the placeholder's list style, undone on one run (cap="none"), small capitals on another, a text box's own.
  Two tables with their first row flagged: one with no style at all (no header row), one on a style of the file's
  own whose header row is ruled but not bold (one word of it bold of its own).
- "Same picture.pptx": three slides, each with the same small picture of its own at the same place (on the slides,
  not on the layout or master).
- "Fitted text.pptx": text PowerPoint has shrunk to fit (normAutofit's fontScale, lnSpcReduction): a title, a body
  with its lines closer, a text box; and a text box set to shrink that was never laid out (no scale).
- "Table cells.pptx": a table whose cells set their own margins (one cell others), and one with PowerPoint's own; a
  cell of two paragraphs with space between them.
- "List marks.pptx": a numbered list and bullets whose marks are in their words' colour, one bullet's mark its own,
  a bullet inside it in its words' colour.
"""
import os
import sys
import zipfile

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
from fixture import png  # noqa: E402
from pptx_samples import NS, PML, REL, cell, fill, rels  # noqa: E402

FOLDER = os.path.join(os.path.dirname(HERE), "tests", "convert")
STAMP = (2024, 3, 14, 9, 0, 0)  # every part's time in the zip: the same bytes each run
EMU = 12700  # a point
TEX = ["beamer-lecture/lecture.tex", "beamer-talk/talk.tex", "beamer-sections/sections.tex"]
PICTURES = {  # the Beamer files' pictures: path → (width, height, colour)
    "beamer-lecture/figures/step-response.png": (64, 40, (40, 90, 160)),
    "beamer-lecture/figures/block-diagram.png": (80, 30, (90, 90, 90)),
    "beamer-talk/robot.png": (48, 48, (200, 80, 30)),
    "beamer-talk/arena.png": (64, 36, (30, 140, 70)),
    "beamer-sections/map.png": (60, 40, (120, 60, 150)),
}
CT_THEME = "application/vnd.openxmlformats-officedocument.theme+xml"


# ---------------------------------------------------------------- the parts
def zipped(path, parts):
    """The zip at `path` of parts [(name, text or bytes)], deflated, each with the same time."""
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in parts:
            info = zipfile.ZipInfo(name, STAMP)
            info.compress_type, info.external_attr = zipfile.ZIP_DEFLATED, 0o644 << 16
            z.writestr(info, data.encode("utf-8") if isinstance(data, str) else data)


def xml(text):
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' + text


def box_xml(box):
    return f'<a:xfrm><a:off x="{box[0]}" y="{box[1]}"/><a:ext cx="{box[2]}" cy="{box[3]}"/></a:xfrm>' if box else ""


def run(text, look="", lang="en-US", inner=""):
    """A run as PowerPoint writes one (dirty="0"); Google Slides writes lang="en" and no dirty."""
    dirty = ' dirty="0"' if lang == "en-US" else ""
    return f'<a:r><a:rPr lang="{lang}"{look}{dirty}>{inner}</a:rPr><a:t>{text}</a:t></a:r>' if look or inner or dirty else f'<a:r><a:rPr lang="{lang}"/><a:t>{text}</a:t></a:r>'


def para(*runs, lvl=0, lang="en-US"):
    """A paragraph as PowerPoint writes one: its level when not the first, its runs, the end's look."""
    return "<a:p>" + (f'<a:pPr lvl="{lvl}"/>' if lvl else "") + "".join(runs) + f'<a:endParaRPr lang="{lang}"/></a:p>'


def ppr(attrs="", kids=""):
    return f"<a:pPr{attrs}>{kids}</a:pPr>"


def para_with(pr, *runs, lang="en-US"):
    """A paragraph with a pPr of its own (ppr())."""
    return "<a:p>" + pr + "".join(runs) + f'<a:endParaRPr lang="{lang}"/></a:p>'


def ph(n, name, kind=None, idx=None, box=None, paras="", body="<a:bodyPr/>", lst="", sz=None, text=True):
    """A placeholder as PowerPoint writes it: spLocks noGrp, its place only when given, its text (none: `text` False)."""
    attrs = (f' type="{kind}"' if kind else "") + (f' idx="{idx}"' if idx is not None else "") + (' sz="half"' if sz == "half" else "")
    words = f"<p:txBody>{body}<a:lstStyle>{lst}</a:lstStyle>" + (paras or '<a:p><a:endParaRPr lang="en-US"/></a:p>') + "</p:txBody>" if text else ""
    return (f'<p:sp><p:nvSpPr><p:cNvPr id="{n}" name="{name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph{attrs}/></p:nvPr></p:nvSpPr>'
            f"<p:spPr>{box_xml(box)}</p:spPr>{words}</p:sp>")


def picture(n, name, rid, box=None, idx=None, kind="", descr=""):
    """A picture: placed by hand (box), or in a placeholder (idx; kind "pic" for a picture placeholder's); without `rid` a
    layout's empty picture placeholder."""
    holder = "" if idx is None else f'<p:ph type="{kind}" idx="{idx}"/>' if kind else f'<p:ph idx="{idx}"/>'
    lock = '<a:picLocks noGrp="1" noChangeAspect="1"/>' if idx is not None else '<a:picLocks noChangeAspect="1"/>'
    fill_ = f'<p:blipFill><a:blip r:embed="{rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>' if rid else "<p:blipFill/>"
    return (f'<p:pic><p:nvPicPr><p:cNvPr id="{n}" name="{name}" descr="{descr}"/><p:cNvPicPr>{lock}</p:cNvPicPr><p:nvPr>{holder}</p:nvPr></p:nvPicPr>'
            f'{fill_}<p:spPr>{box_xml(box)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>')


def shape(n, name, geom, box, paint="", paras="", txbox=False, body='<a:bodyPr rtlCol="0" anchor="ctr"/>'):
    flag = ' txBox="1"' if txbox else ""
    style = ('<p:style><a:lnRef idx="2"><a:schemeClr val="accent1"><a:shade val="50000"/></a:schemeClr></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef>'
             '<a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></p:style>') if not txbox else ""
    text = f"<p:txBody>{body}<a:lstStyle/>{paras}</p:txBody>" if paras else ""
    return (f'<p:sp><p:nvSpPr><p:cNvPr id="{n}" name="{name}"/><p:cNvSpPr{flag}/><p:nvPr/></p:nvSpPr>'
            f'<p:spPr>{box_xml(box)}<a:prstGeom prst="{geom}"><a:avLst/></a:prstGeom>{paint}</p:spPr>{style}{text}</p:sp>')


def connector(n, name, box, start=None, end=None, paint=""):
    joins = (f'<a:stCxn id="{start[0]}" idx="{start[1]}"/>' if start else "") + (f'<a:endCxn id="{end[0]}" idx="{end[1]}"/>' if end else "")
    return (f'<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="{n}" name="{name}"/><p:cNvCxnSpPr>{joins}</p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr>'
            f'<p:spPr>{box_xml(box)}<a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom>{paint}</p:spPr></p:cxnSp>')


def table(n, name, box, columns, rows):
    """A table as PowerPoint writes one: the Medium Style 2 – Accent 1 style, a header row, banded rows."""
    grid = "".join(f'<a:gridCol w="{w}"/>' for w in columns)
    body = "".join(f'<a:tr h="{370840}">' + "".join(cell(t) for t in row) + "</a:tr>" for row in rows)
    return (f'<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="{n}" name="{name}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>'
            f'<p:xfrm><a:off x="{box[0]}" y="{box[1]}"/><a:ext cx="{box[2]}" cy="{box[3]}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">'
            f'<a:tbl><a:tblPr firstRow="1" bandRow="1"><a:tableStyleId>{{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}}</a:tableStyleId></a:tblPr><a:tblGrid>{grid}</a:tblGrid>{body}</a:tbl>'
            "</a:graphicData></a:graphic></p:graphicFrame>")


def spread(*shapes, name="", bg=""):
    cname = f' name="{name}"' if name else ""
    return (f"<p:cSld{cname}>{bg}<p:spTree><p:nvGrpSpPr><p:cNvPr id=\"1\" name=\"\"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x=\"0\" y=\"0\"/>"
            '<a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' + "".join(shapes) + "</p:spTree></p:cSld>")


def theme(name, colours, major, minor):
    """A theme part: its twelve colours (dk1 lt1 dk2 lt2 accent1–6 hlink folHlink), its fonts, a plain format scheme."""
    keys = ("dk1", "lt1", "dk2", "lt2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink")
    scheme = "".join(f'<a:{k}><a:sysClr val="{"windowText" if k == "dk1" else "window"}" lastClr="{c}"/></a:{k}>' if k in ("dk1", "lt1") and c in ("000000", "FFFFFF")
                     else f'<a:{k}><a:srgbClr val="{c}"/></a:{k}>' for k, c in zip(keys, colours))
    fonts = "".join(f'<a:{w}Font><a:latin typeface="{f}" panose="020F0302020204030204"/><a:ea typeface=""/><a:cs typeface=""/></a:{w}Font>' for w, f in (("major", major), ("minor", minor)))
    solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
    lines = "".join(f'<a:ln w="{w}" cap="flat" cmpd="sng" algn="ctr">{solid}<a:prstDash val="solid"/><a:miter lim="800000"/></a:ln>' for w in (6350, 12700, 19050))
    return xml(f'<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="{name}"><a:themeElements><a:clrScheme name="{name}">{scheme}</a:clrScheme>'
               f'<a:fontScheme name="{name}">{fonts}</a:fontScheme><a:fmtScheme name="{name}"><a:fillStyleLst>{solid}{solid}{solid}</a:fillStyleLst>'
               f"<a:lnStyleLst>{lines}</a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle>"
               f"<a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst>{solid}{solid}{solid}</a:bgFillStyleLst></a:fmtScheme>"
               "</a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>")


CLRMAP = ('<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" '
          'accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>')


def text_styles(title_sz, body_sizes, title_font="+mj-lt", body_font="+mn-lt", bullets="•–•»•", indent=228600, title_colour="tx1", line=90000, before=(1000, 500)):
    """A master's txStyles: the title's size and font, the body's five levels (size, bullet, indent, line spacing in
    thousandths of a percent, space before in hundredths of a point: the first level's, the others')."""
    levels = "".join(f'<a:lvl{k + 1}pPr marL="{indent * (k + 1) + 0}" indent="-{indent}" algn="l" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1">'
                     f'<a:lnSpc><a:spcPct val="{line}"/></a:lnSpc><a:spcBef><a:spcPts val="{before[0] if k == 0 else before[1]}"/></a:spcBef><a:buFont typeface="Arial" panose="020B0604020202020204" pitchFamily="34" charset="0"/>'
                     f'<a:buChar char="{bullets[k]}"/><a:defRPr sz="{sz}" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="{body_font}"/></a:defRPr></a:lvl{k + 1}pPr>'
                     for k, sz in enumerate(body_sizes))
    return (f'<p:txStyles><p:titleStyle><a:lvl1pPr algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc>'
            f'<a:spcBef><a:spcPct val="0"/></a:spcBef><a:buNone/><a:defRPr sz="{title_sz}" kern="1200"><a:solidFill><a:schemeClr val="{title_colour}"/></a:solidFill>'
            f'<a:latin typeface="{title_font}"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle>{levels}</p:bodyStyle>'
            '<p:otherStyle><a:defPPr><a:defRPr lang="en-US"/></a:defPPr></p:otherStyle></p:txStyles>')


def package(path, *, title, size, theme_xml, master_shapes, styles, layouts, slides, sections=(), media=None, google=False, master_bg="", master_rels=(), clrmap=CLRMAP,
            table_styles=""):
    """A .pptx as PowerPoint (or, `google`, Google Slides) writes one (table_styles: the file's own a:tblStyle elements). layouts: [(cSld name, type, shapes[, its own p:bg])];
    slides: [{"layout": index, "shapes": [...], "rels": [(id, type, target, external?)], "notes": [lines], "hidden": bool, "bg": ""}]."""
    media = media or {}
    parts, n_lay, n_sl = [], len(layouts), len(slides)
    notes_of = [k for k, s in enumerate(slides) if s.get("notes") is not None]
    over = [("/ppt/presentation.xml", PML + "presentation.main+xml"), ("/ppt/slideMasters/slideMaster1.xml", PML + "slideMaster+xml"),
            ("/ppt/theme/theme1.xml", CT_THEME), ("/ppt/presProps.xml", PML + "presProps+xml"), ("/ppt/viewProps.xml", PML + "viewProps+xml"),
            ("/ppt/tableStyles.xml", PML + "tableStyles+xml"), ("/docProps/core.xml", "application/vnd.openxmlformats-package.core-properties+xml"),
            ("/docProps/app.xml", "application/vnd.openxmlformats-officedocument.extended-properties+xml")]
    over += [(f"/ppt/slideLayouts/slideLayout{i + 1}.xml", PML + "slideLayout+xml") for i in range(n_lay)]
    over += [(f"/ppt/slides/slide{i + 1}.xml", PML + "slide+xml") for i in range(n_sl)]
    if notes_of:
        over += [("/ppt/notesMasters/notesMaster1.xml", PML + "notesMaster+xml"), ("/ppt/theme/theme2.xml", CT_THEME)]
        over += [(f"/ppt/notesSlides/notesSlide{k + 1}.xml", PML + "notesSlide+xml") for k in range(len(notes_of))]
    kinds = sorted({os.path.splitext(m)[1][1:] for m in media})
    types = {"png": "image/png", "jpeg": "image/jpeg", "jpg": "image/jpeg"}
    parts.append(("[Content_Types].xml", xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                  + "".join(f'<Default Extension="{k}" ContentType="{types[k]}"/>' for k in kinds)
                  + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
                  + "".join(f'<Override PartName="{p}" ContentType="{t}"/>' for p, t in over) + "</Types>")))
    core = '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
    parts.append(("_rels/.rels", xml(rels(("rId3", "extended-properties", "docProps/app.xml"), ("rId1", "officeDocument", "ppt/presentation.xml"))
                                     .replace("</Relationships>", core + "</Relationships>"))))
    ids = "".join(f'<p:sldId id="{256 + i}" r:id="rId{10 + i}"/>' for i in range(n_sl))
    section_list = ("" if not sections else
                    '<p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main">'
                    + "".join(f'<p14:section name="{name}" id="{{4C2B4E6A-{k:04d}-4B0C-9C3E-0A0B0C0D0E{k:02d}}}"><p14:sldIdLst>'
                              + "".join(f'<p14:sldId id="{256 + i}"/>' for i in range(a, b)) + "</p14:sldIdLst></p14:section>" for k, (name, a, b) in enumerate(sections))
                    + "</p14:sectionLst></p:ext></p:extLst>")
    notes_master = '<p:notesMasterIdLst><p:notesMasterId r:id="rId3"/></p:notesMasterIdLst>' if notes_of else ""
    lvl = "".join(f'<a:lvl{k}pPr marL="{457200 * (k - 1)}" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="1800" kern="1200">'
                  f'<a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl{k}pPr>' for k in range(1, 4))
    parts.append(("ppt/presentation.xml", xml(f'<p:presentation {NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>'
                  f'{notes_master}<p:sldIdLst>{ids}</p:sldIdLst><p:sldSz cx="{size[0]}" cy="{size[1]}"' + ("" if google else (' type="screen4x3"' if size[0] * 3 == size[1] * 4 else ""))
                  + f'/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle><a:defPPr><a:defRPr lang="en-US"/></a:defPPr>{lvl}</p:defaultTextStyle>{section_list}</p:presentation>')))
    pres_rels = [("rId1", "slideMaster", "slideMasters/slideMaster1.xml"), ("rId2", "theme", "theme/theme1.xml"), ("rId4", "presProps", "presProps.xml"),
                 ("rId5", "viewProps", "viewProps.xml"), ("rId6", "tableStyles", "tableStyles.xml")]
    pres_rels += [("rId3", "notesMaster", "notesMasters/notesMaster1.xml")] if notes_of else []
    pres_rels += [(f"rId{10 + i}", "slide", f"slides/slide{i + 1}.xml") for i in range(n_sl)]
    parts.append(("ppt/_rels/presentation.xml.rels", xml(rels(*pres_rels))))
    parts.append(("ppt/presProps.xml", xml(f'<p:presentationPr {NS}><p:extLst><p:ext uri="{{E76CE94A-603C-4142-B9EB-6D1370010A27}}">'
                                           '<p14:discardImageEditData xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" val="0"/></p:ext></p:extLst></p:presentationPr>')))
    parts.append(("ppt/viewProps.xml", xml(f'<p:viewPr {NS}><p:normalViewPr horzBarState="maximized"><p:restoredLeft sz="15987" autoAdjust="0"/><p:restoredTop sz="94660"/>'
                                           '</p:normalViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>')))
    parts.append(("ppt/tableStyles.xml", xml('<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"'
                                             + (f">{table_styles}</a:tblStyleLst>" if table_styles else "/>"))))
    parts.append(("ppt/theme/theme1.xml", theme_xml))
    parts.append(("ppt/slideMasters/slideMaster1.xml", xml(f"<p:sldMaster {NS}>" + spread(*master_shapes, bg=master_bg or '<p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>')
                                                          + clrmap + "<p:sldLayoutIdLst>" + "".join(f'<p:sldLayoutId id="{2147483649 + i}" r:id="rId{i + 1}"/>' for i in range(n_lay))
                                                          + "</p:sldLayoutIdLst>" + styles + "</p:sldMaster>")))
    parts.append(("ppt/slideMasters/_rels/slideMaster1.xml.rels", xml(rels(*((f"rId{i + 1}", "slideLayout", f"../slideLayouts/slideLayout{i + 1}.xml") for i in range(n_lay)),
                                                                           (f"rId{n_lay + 1}", "theme", "../theme/theme1.xml"), *master_rels))))
    for i, (name, kind, shapes, *bg) in enumerate(layouts):
        kind_attr = f' type="{kind}"' if kind else ""
        parts.append((f"ppt/slideLayouts/slideLayout{i + 1}.xml", xml(f'<p:sldLayout {NS}{kind_attr} preserve="1">' + spread(*shapes, name=name, bg=bg[0] if bg else "")
                                                                       + '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>')))
        parts.append((f"ppt/slideLayouts/_rels/slideLayout{i + 1}.xml.rels", xml(rels(("rId1", "slideMaster", "../slideMasters/slideMaster1.xml")))))
    if notes_of:
        parts.append(("ppt/notesMasters/notesMaster1.xml", xml(f"<p:notesMaster {NS}>" + spread(ph(2, "Header Placeholder 1", "hdr", None, (0, 0, 2971800, 458788)),
                                                                                                  ph(3, "Notes Placeholder 2", "body", "1", (685800, 4400550, 5486400, 3600450)))
                                                               + CLRMAP + "<p:notesStyle/></p:notesMaster>")))
        parts.append(("ppt/notesMasters/_rels/notesMaster1.xml.rels", xml(rels(("rId1", "theme", "../theme/theme2.xml")))))
        parts.append(("ppt/theme/theme2.xml", theme("Office Theme", ("000000", "FFFFFF", "44546A", "E7E6E6", "4472C4", "ED7D31", "A5A5A5", "FFC000", "5B9BD5", "70AD47", "0563C1", "954F72"),
                                                    "Calibri Light", "Calibri")))
    for name, data in sorted(media.items()):
        parts.append((f"ppt/media/{name}", data))
    for i, s in enumerate(slides):
        hidden = ' show="0"' if s.get("hidden") else ""
        parts.append((f"ppt/slides/slide{i + 1}.xml", xml(f"<p:sld {NS}{hidden}>" + spread(*s["shapes"], bg=s.get("bg", "")) + '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>'
                                                          + s.get("timing", "") + "</p:sld>")))
        items = [("rId1", "slideLayout", f"../slideLayouts/slideLayout{s['layout'] + 1}.xml"), *s.get("rels", [])]
        if i in notes_of:
            items.append(("rId99", "notesSlide", f"../notesSlides/notesSlide{notes_of.index(i) + 1}.xml"))
        parts.append((f"ppt/slides/_rels/slide{i + 1}.xml.rels", xml(rels(*items))))
    for k, i in enumerate(notes_of):
        lines = slides[i]["notes"]
        lang = "en" if google else "en-US"
        text = "".join(para(run(line, lang=lang), lang=lang) for line in lines) or f'<a:p><a:endParaRPr lang="{lang}"/></a:p>'
        holder = (ph(2, f"Google Shape;{60 + 6 * i};n{i}:notes", "sldImg", None, (381300, 685800, 6096075, 3429000), text=False) if google
                  else ph(2, "Slide Image Placeholder 1", "sldImg", None, text=False))
        body = ph(3, f"Google Shape;{61 + 6 * i};n{i}:notes" if google else "Notes Placeholder 2", "body", "1", (685800, 4400550, 5486400, 3600300) if google else None, text,
                  body='<a:bodyPr spcFirstLastPara="1" wrap="square" lIns="91425" tIns="91425" rIns="91425" bIns="91425" anchor="t" anchorCtr="0"><a:noAutofit/></a:bodyPr>' if google else "<a:bodyPr/>")
        parts.append((f"ppt/notesSlides/notesSlide{k + 1}.xml", xml(f"<p:notes {NS}>" + spread(holder, body) + '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>')))
        parts.append((f"ppt/notesSlides/_rels/notesSlide{k + 1}.xml.rels", xml(rels(("rId1", "notesMaster", "../notesMasters/notesMaster1.xml"), ("rId2", "slide", f"../slides/slide{i + 1}.xml")))))
    app = "Microsoft Office PowerPoint" if not google else "Google Slides"
    parts.append(("docProps/core.xml", xml('<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" '
                                           'xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
                                           f"<dc:title>{title}</dc:title><dc:creator>A. Lecturer</dc:creator><cp:lastModifiedBy>A. Lecturer</cp:lastModifiedBy><cp:revision>7</cp:revision>"
                                           '<dcterms:created xsi:type="dcterms:W3CDTF">2024-03-01T08:00:00Z</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">2024-03-14T09:00:00Z</dcterms:modified>'
                                           "</cp:coreProperties>")))
    parts.append(("docProps/app.xml", xml('<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">'
                                          f"<TotalTime>42</TotalTime><Words>120</Words><Application>{app}</Application><PresentationFormat>On-screen Show (16:9)</PresentationFormat>"
                                          f"<Slides>{n_sl}</Slides><Notes>{len(notes_of)}</Notes><HiddenSlides>{sum(1 for s in slides if s.get('hidden'))}</HiddenSlides>"
                                          "<AppVersion>16.0000</AppVersion></Properties>")))
    zipped(path, parts)


# ---------------------------------------------------------------- PowerPoint's Office theme and layouts (16:9)
OFFICE = ("000000", "FFFFFF", "44546A", "E7E6E6", "4472C4", "ED7D31", "A5A5A5", "FFC000", "5B9BD5", "70AD47", "0563C1", "954F72")
W16, H16 = 12192000, 6858000


def footers(n, w, h, google=False):
    """A master's or layout's date, footer and number placeholders along the bottom."""
    y, fh = h - int(h * 0.0729), int(h * 0.0532)
    third = w // 3
    return [ph(n, "Date Placeholder", "dt", "10", (int(w * 0.0688), y, int(w * 0.225), fh)),
            ph(n + 1, "Footer Placeholder", "ftr", "11", (third + int(w * 0.0062), y, int(w * 0.3375), fh)),
            ph(n + 2, "Slide Number Placeholder", "sldNum", "12", (int(w * 0.7062), y, int(w * 0.225), fh),
               '<a:p><a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="en-US"/><a:t>&lt;#&gt;</a:t></a:fld><a:endParaRPr lang="en-US"/></a:p>')]


def office_master(w=W16, h=H16):
    title = (int(w * 0.0688), int(h * 0.0532), int(w * 0.8625), int(h * 0.1933))
    body = (int(w * 0.0688), int(h * 0.2662), int(w * 0.8625), int(h * 0.6345))
    return [ph(2, "Title Placeholder 1", "title", None, title, para(run("Click to edit Master title style")), body='<a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0" anchor="ctr"><a:normAutofit/></a:bodyPr>'),
            ph(3, "Text Placeholder 2", "body", "1", body, para(run("Click to edit Master text styles")) + para(run("Second level"), lvl=1),
               body='<a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0"><a:normAutofit/></a:bodyPr>'), *footers(4, w, h)]


def office_layouts(w=W16, h=H16):
    """PowerPoint's usual layouts at its places (16:9 or, scaled across, 4:3)."""
    sx = w / W16
    X = lambda v: int(v * sx)  # noqa: E731
    return [
        ("Title Slide", "title", [ph(2, "Title 1", "ctrTitle", None, (X(1524000), 1122363, X(9144000), 2387600), body='<a:bodyPr anchor="b"/>',
                                     lst='<a:lvl1pPr algn="ctr"><a:defRPr sz="6000"/></a:lvl1pPr>'),
                                  ph(3, "Subtitle 2", "subTitle", "1", (X(1524000), 3602038, X(9144000), 1655762),
                                     lst='<a:lvl1pPr marL="0" indent="0" algn="ctr"><a:buNone/><a:defRPr sz="2400"/></a:lvl1pPr>')]),
        ("Title and Content", "obj", [ph(2, "Title 1", "title"), ph(3, "Content Placeholder 2", None, "1")]),
        ("Section Header", "secHead", [ph(2, "Title 1", "title", None, (X(831850), 1709738, X(10515600), 2852737), body='<a:bodyPr anchor="b"/>',
                                          lst='<a:lvl1pPr><a:defRPr sz="6000"/></a:lvl1pPr>'),
                                       ph(3, "Text Placeholder 2", "body", "1", (X(831850), 4589463, X(10515600), 1500187),
                                          lst='<a:lvl1pPr marL="0" indent="0"><a:buNone/><a:defRPr sz="2400"><a:solidFill><a:schemeClr val="tx1"><a:tint val="75000"/></a:schemeClr></a:solidFill></a:defRPr></a:lvl1pPr>')]),
        ("Two Content", "twoObj", [ph(2, "Title 1", "title"), ph(3, "Content Placeholder 2", None, "1", (X(838200), 1825625, X(5181600), 4351338), sz="half"),
                                   ph(4, "Content Placeholder 3", None, "2", (X(6172200), 1825625, X(5181600), 4351338), sz="half")]),
        ("Comparison", "twoTxTwoObj", [ph(2, "Title 1", "title", None, (X(839788), 365125, X(10515600), 1325563)),
                                       ph(3, "Text Placeholder 2", "body", "1", (X(839788), 1681163, X(5157787), 823912), body='<a:bodyPr anchor="b"/>',
                                          lst='<a:lvl1pPr marL="0" indent="0"><a:buNone/><a:defRPr sz="2400" b="1"/></a:lvl1pPr>'),
                                       ph(4, "Content Placeholder 3", None, "2", (X(839788), 2505075, X(5157787), 3684588), sz="half"),
                                       ph(5, "Text Placeholder 4", "body", "3", (X(6172200), 1681163, X(5183188), 823912), body='<a:bodyPr anchor="b"/>',
                                          lst='<a:lvl1pPr marL="0" indent="0"><a:buNone/><a:defRPr sz="2400" b="1"/></a:lvl1pPr>'),
                                       ph(6, "Content Placeholder 5", None, "4", (X(6172200), 2505075, X(5183188), 3684588), sz="half")]),
        ("Title Only", "titleOnly", [ph(2, "Title 1", "title")]),
        ("Blank", "blank", []),
        ("Picture with Caption", "picTx", [ph(2, "Title 1", "title", None, (X(839788), 457200, X(3932237), 1600200), body='<a:bodyPr anchor="b"/>',
                                              lst='<a:lvl1pPr><a:defRPr sz="3200"/></a:lvl1pPr>'),
                                           ph(3, "Picture Placeholder 2", "pic", "1", (X(5183188), 987425, X(6172200), 4873625),
                                              lst='<a:lvl1pPr marL="0" indent="0"><a:buNone/><a:defRPr sz="3200"/></a:lvl1pPr>'),
                                           ph(4, "Text Placeholder 3", "body", "2", (X(839788), 2057400, X(3932237), 3811588),
                                              lst='<a:lvl1pPr marL="0" indent="0"><a:buNone/><a:defRPr sz="1600"/></a:lvl1pPr>')]),
    ]


LAYOUT = {name: k for k, (name, _t, _s) in enumerate(office_layouts())}  # Office's layouts by name: their index
NUMBERED = ppr(' marL="514350" indent="-514350"', '<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod"/>')
PLAIN = ppr(' marL="0" indent="0"', "<a:buNone/>")


def lecture(path):
    """'PowerPoint lecture.pptx' (see the docstring)."""
    blue, grey = png(64, 40, (68, 114, 196)), png(40, 40, (120, 120, 120))
    slides = [
        {"layout": LAYOUT["Title Slide"], "shapes": [ph(2, "Title 1", "ctrTitle", None, None, para(run("Control of Mobile Robots"))),
                                                      ph(3, "Subtitle 2", "subTitle", "1", None, para(run("Lecture 4: Feedback")) + para(run("Spring term")))],
         "notes": ["Welcome everyone.", "Today: feedback, and why it works."]},
        {"layout": LAYOUT["Title and Content"], "shapes": [ph(2, "Title 1", "title", None, None, para(run("What we will cover"))),
                                                            ph(3, "Content Placeholder 2", None, "1", None,
                                                               para(run("Open and closed loops")) + para(run("Sensors: "), run("what", ' b="1"'), run(" they measure"))
                                                               + para(run("Encoders", ' i="1"'), lvl=1) + para(run("Cameras"), lvl=1)
                                                               + para(run("Read the notes", inner='<a:hlinkClick r:id="rId2"/>')))],
         "rels": [("rId2", "hyperlink", "https://example.org/notes", True)], "notes": ["Ask who has built a line follower."]},
        {"layout": LAYOUT["Section Header"], "shapes": [ph(2, "Title 1", "title", None, None, para(run("Part 1: Sensing"))),
                                                         ph(3, "Text Placeholder 2", "body", "1", None, para(run("What the robot knows")))]},
        {"layout": LAYOUT["Two Content"], "shapes": [ph(2, "Title 1", "title", None, None, para(run("An encoder"))),
                                                      ph(3, "Content Placeholder 2", None, "1", None, para(run("Counts ticks")) + para(run("Gives the wheel's angle")) + para(run("Drifts over time", ' b="1"'))),
                                                      picture(4, "Content Placeholder 3", "rId2", None, idx="2", descr="An encoder disc")],
         "rels": [("rId2", "image", "../media/image1.png")], "notes": ["Pass the encoder round."]},
        {"layout": LAYOUT["Comparison"], "shapes": [ph(2, "Title 1", "title", None, None, para(run("Open loop or closed loop"))),
                                                     ph(3, "Text Placeholder 2", "body", "1", None, para(run("Open loop"))),
                                                     ph(4, "Content Placeholder 3", None, "2", None, para(run("Simple")) + para(run("No sensor needed"))),
                                                     ph(5, "Text Placeholder 4", "body", "3", None, para(run("Closed loop"))),
                                                     ph(6, "Content Placeholder 5", None, "4", None, para(run("Corrects errors")) + para(run("Needs a sensor")))]},
        {"layout": LAYOUT["Title Only"], "shapes": [ph(2, "Title 1", "title", None, None, para(run("The loop"))),
                                                     shape(4, "Rectangle 3", "rect", (1524000, 2286000, 2743200, 1371600), "", para_with(ppr(' algn="ctr"'), run("Controller"))),
                                                     shape(5, "Rectangle 4", "rect", (6096000, 2286000, 2743200, 1371600), "", para_with(ppr(' algn="ctr"'), run("Robot"))),
                                                     connector(6, "Straight Arrow Connector 5", (4267200, 2971800, 1828800, 0), (4, 3), (5, 1),
                                                               '<a:ln w="28575"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:tailEnd type="triangle"/></a:ln>'),
                                                     table(7, "Table 6", (1524000, 4114800, 7315200, 1112520), (2438400, 2438400, 2438400),
                                                           [("Sensor", "Measures", "Rate"), ("Encoder", "Angle", "1 kHz"), ("Camera", "Scene", "30 Hz")])]},
        {"layout": LAYOUT["Picture with Caption"], "shapes": [ph(2, "Title 1", "title", None, None, para(run("Our test track"))),
                                                               picture(3, "Picture Placeholder 2", "rId2", None, idx="1", kind="pic", descr="The track"),
                                                               ph(4, "Text Placeholder 3", "body", "2", None, para(run("Twelve metres, two bends.")))],
         "rels": [("rId2", "image", "../media/image2.png")]},
        {"layout": LAYOUT["Title and Content"], "shapes": [ph(2, "Title 1", "title", None, None, para(run("Steps of a lab"))),
                                                            ph(3, "Content Placeholder 2", None, "1", None,
                                                               para_with(NUMBERED, run("Read the encoder")) + para_with(NUMBERED, run("Compute the error"))
                                                               + para_with(NUMBERED, run("Set the motor")) + para_with(PLAIN, run("Repeat at 100 Hz.", ' i="1"')))],
         "notes": ["Hand out the lab sheet."]},
    ]
    package(path, title="Control of Mobile Robots", size=(W16, H16), theme_xml=theme("Office Theme", OFFICE, "Calibri Light", "Calibri"),
            master_shapes=office_master(), styles=text_styles(4400, (2800, 2400, 2000, 1800, 1800)), layouts=office_layouts(), slides=slides,
            sections=(("Introduction", 0, 2), ("Sensing", 2, 8)), media={"image1.png": blue, "image2.png": grey})


# ---------------------------------------------------------------- a firm's own template
NAVY = ("1A1A1A", "FFFFFF", "1F3864", "EDEFF4", "E36C0A", "1F3864", "7F8FA9", "F2B134", "4F81BD", "9BBB59", "1F5FAD", "7030A0")


def company(path):
    """'Company template.pptx' (see the docstring): the title at the top left over a band, text narrower and lower than
    Office's, a logo at the top right on the master, a layout of the firm's own."""
    logo, chart = png(40, 20, (227, 108, 10)), png(60, 40, (31, 56, 100))
    band = shape(7, "Band", "rect", (0, 0, W16, 1143000), '<a:solidFill><a:schemeClr val="tx2"/></a:solidFill><a:ln><a:noFill/></a:ln>')
    master = [band, picture(8, "Logo", "rId99", (10972800, 228600, 914400, 457200), descr="Logo"),
              ph(2, "Title Placeholder 1", "title", None, (457200, 228600, 10058400, 685800), para(run("Title")), body='<a:bodyPr anchor="ctr"><a:normAutofit/></a:bodyPr>'),
              ph(3, "Text Placeholder 2", "body", "1", (457200, 1371600, 8229600, 4800600), para(run("Text"))), *footers(4, W16, H16)]
    layouts = [
        ("Title Slide", "title", [shape(7, "Title band", "rect", (0, 3200400, W16, 1828800), '<a:solidFill><a:schemeClr val="accent1"/></a:solidFill><a:ln><a:noFill/></a:ln>'),
                                  ph(2, "Title 1", "ctrTitle", None, (457200, 3291840, 9144000, 1097280), body='<a:bodyPr anchor="b"/>',
                                     lst='<a:lvl1pPr algn="l"><a:defRPr sz="4000"><a:solidFill><a:schemeClr val="bg1"/></a:solidFill></a:defRPr></a:lvl1pPr>'),
                                  ph(3, "Subtitle 2", "subTitle", "1", (457200, 4389120, 9144000, 548640),
                                     lst='<a:lvl1pPr marL="0" indent="0" algn="l"><a:buNone/><a:defRPr sz="2000"><a:solidFill><a:schemeClr val="bg1"/></a:solidFill></a:defRPr></a:lvl1pPr>')]),
        ("Title and Content", "obj", [ph(2, "Title 1", "title"), ph(3, "Content Placeholder 2", None, "1")]),
        ("Two Content", "twoObj", [ph(2, "Title 1", "title"), ph(3, "Content Placeholder 2", None, "1", (457200, 1371600, 5303520, 4800600)),
                                   ph(4, "Content Placeholder 3", None, "2", (6217920, 1371600, 5303520, 4800600))]),
        ("Section Header", "secHead", [ph(2, "Title 1", "title", None, (457200, 2743200, 8229600, 1371600), body='<a:bodyPr anchor="b"/>',
                                          lst='<a:lvl1pPr><a:defRPr sz="4400"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill></a:defRPr></a:lvl1pPr>')]),
        ("Title, Text and Source", None, [ph(2, "Title 1", "title"), ph(3, "Text Placeholder 2", "body", "1", (457200, 1371600, 7315200, 4114800)),
                                          ph(4, "Source", "body", "13", (457200, 5577840, 7315200, 457200),
                                             lst='<a:lvl1pPr marL="0" indent="0"><a:buNone/><a:defRPr sz="1200" i="1"/></a:lvl1pPr>')]),
    ]
    slides = [
        {"layout": 0, "shapes": [ph(2, "Title 1", "ctrTitle", None, None, para(run("Quarterly review"))), ph(3, "Subtitle 2", "subTitle", "1", None, para(run("Sales and service, Q3")))],
         "notes": ["Thank the regional teams first."]},
        {"layout": 1, "shapes": [ph(2, "Title 1", "title", None, None, para(run("Highlights"))),
                                 ph(3, "Content Placeholder 2", None, "1", None, para(run("Revenue up 8 %")) + para(run("Two new regions")) + para(run("Service time halved"), lvl=1))]},
        {"layout": 3, "shapes": [ph(2, "Title 1", "title", None, None, para(run("The numbers")))]},
        {"layout": 2, "shapes": [ph(2, "Title 1", "title", None, None, para(run("Regions"))),
                                 ph(3, "Content Placeholder 2", None, "1", None, para(run("North: steady")) + para(run("South: growing"))),
                                 picture(4, "Content Placeholder 3", "rId2", None, idx="2", descr="Sales by region")],
         "rels": [("rId2", "image", "../media/image2.png")], "notes": ["The chart is from the September report."]},
        {"layout": 4, "shapes": [ph(2, "Title 1", "title", None, None, para(run("What customers said"))),
                                 ph(3, "Text Placeholder 2", "body", "1", None, para(run("Faster answers")) + para(run("Clearer invoices"))),
                                 ph(4, "Source", "body", "13", None, para(run("Survey of 412 customers, August")))]},
        {"layout": 1, "shapes": [ph(2, "Title 1", "title", None, None, para(run("Next quarter"))),
                                 ph(3, "Content Placeholder 2", None, "1", None, para(run("Hire two engineers")) + para(run("Open the east office")))]},
    ]
    package(path, title="Quarterly review", size=(W16, H16), theme_xml=theme("Company", NAVY, "Georgia", "Verdana"), master_shapes=master,
            styles=text_styles(3200, (2000, 1800, 1600, 1400, 1400), title_colour="bg1"), layouts=layouts, slides=slides,
            media={"image1.png": logo, "image2.png": chart}, master_rels=(("rId99", "image", "../media/image1.png"),))


# ---------------------------------------------------------------- as Google Slides writes it
GW, GH = 9144000, 5143500
GBODY = '<a:bodyPr spcFirstLastPara="1" wrap="square" lIns="91425" tIns="91425" rIns="91425" bIns="91425" anchor="{}" anchorCtr="0"><a:noAutofit/></a:bodyPr>'
SIMPLE = ("000000", "FFFFFF", "595959", "EEEEEE", "4285F4", "212121", "78909C", "FFAB40", "0097A7", "EEFF41", "0097A7", "0097A7")


def gpara(text, bullet=None, lvl=0, look="", align="l"):
    """A paragraph as Google Slides writes it: its spacing said, a bullet as a character, lang="en"."""
    if bullet:
        pr = ppr(f' marL="{457200 * (lvl + 1)}" lvl="{lvl}" indent="-342900" algn="{align}" rtl="0"',
                 f'<a:spcBef><a:spcPts val="{0 if lvl else 1600}"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft><a:buSzPts val="1800"/><a:buChar char="{bullet}"/>')
    else:
        pr = ppr(f' marL="0" lvl="0" indent="0" algn="{align}" rtl="0"', '<a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft><a:buNone/>')
    return "<a:p>" + pr + run(text, look, lang="en") + '<a:endParaRPr lang="en"/></a:p>' if text else "<a:p>" + pr + '<a:endParaRPr lang="en"/></a:p>'


def gph(n, page, kind, idx, box, paras, anchor="t"):
    return ph(n, f"Google Shape;{n};{page}", kind, idx, box, paras, body=GBODY.format(anchor)).replace('<a:spLocks noGrp="1"/>', "")


def google(path):
    """'Google Slides export.pptx' (see the docstring)."""
    photo = png(48, 32, (66, 133, 244))
    layouts = [
        ("TITLE", "title", [gph(9, "p2", "ctrTitle", None, (311700, 744575, 8520600, 2052600), gpara("Title"), "b"),
                            gph(10, "p2", "subTitle", "1", (311700, 2834125, 8520600, 792600), gpara("Subtitle"))]),
        ("SECTION_HEADER", "secHead", [gph(12, "p3", "title", None, (311700, 2150850, 8520600, 841800), gpara("Section"), "ctr")]),
        ("TITLE_AND_BODY", "tx", [gph(14, "p4", "title", None, (311700, 445025, 8520600, 572700), gpara("Title")),
                                  gph(15, "p4", "body", "1", (311700, 1152475, 8520600, 3416400), gpara("Body", "●"))]),
        ("TITLE_AND_TWO_COLUMNS", "twoColTx", [gph(17, "p5", "title", None, (311700, 445025, 8520600, 572700), gpara("Title")),
                                               gph(18, "p5", "body", "1", (311700, 1152475, 3999900, 3416400), gpara("Left", "●")),
                                               gph(19, "p5", "body", "2", (4832400, 1152475, 3999900, 3416400), gpara("Right", "●"))]),
        ("TITLE_ONLY", "titleOnly", [gph(21, "p6", "title", None, (311700, 445025, 8520600, 572700), gpara("Title"))]),
        ("MAIN_POINT", "tx", [gph(23, "p7", "title", None, (490250, 450150, 7688700, 4090800), gpara("Main point"), "ctr")]),
        ("BLANK", "blank", []),
    ]
    master = [gph(6, "p1", "title", None, (311700, 445025, 8520600, 572700), gpara("Title")),
              gph(7, "p1", "body", "1", (311700, 1152475, 8520600, 3416400), gpara("Body", "●")),
              gph(8, "p1", "sldNum", "12", (8472458, 4663217, 548700, 393600),
                  '<a:p><a:pPr marL="0" lvl="0" indent="0" algn="r" rtl="0"><a:buNone/></a:pPr><a:fld id="{00000000-1234-1234-1234-123412341234}" type="slidenum"><a:rPr lang="en"/><a:t>‹#›</a:t></a:fld><a:endParaRPr lang="en"/></a:p>', "ctr")]
    slides = [
        {"layout": 0, "shapes": [gph(54, "p13", "ctrTitle", None, (311700, 744575, 8520600, 2052600), gpara("Field trip to the delta"), "b"),
                                 gph(55, "p13", "subTitle", "1", (311700, 2834125, 8520600, 792600), gpara("Geography, year 9"))], "notes": ["Bring the permission slips."]},
        {"layout": 2, "shapes": [gph(60, "p14", "title", None, (311700, 445025, 8520600, 572700), gpara("Plan for the day")),
                                 gph(61, "p14", "body", "1", (311700, 1152475, 8520600, 3416400),
                                     gpara("Meet at the gate at 8:00", "●") + gpara("Bus to the river mouth", "●") + gpara("Pack a lunch", "○", 1) + gpara("Samples until noon", "●"))],
         "notes": []},
        {"layout": 3, "shapes": [gph(66, "p15", "title", None, (311700, 445025, 8520600, 572700), gpara("Bring and leave")),
                                 gph(67, "p15", "body", "1", (311700, 1152475, 3999900, 3416400), gpara("Bring", look=' b="1"') + gpara("Boots", "●") + gpara("Water", "●")),
                                 gph(68, "p15", "body", "2", (4832400, 1152475, 3999900, 3416400), gpara("Leave", look=' b="1"') + gpara("Phones on the bus", "●"))],
         "notes": ["Phones stay on the bus: insurance."]},
        {"layout": 1, "shapes": [gph(73, "p16", "title", None, (311700, 2150850, 8520600, 841800), gpara("At the river"), "ctr")], "notes": []},
        {"layout": 4, "shapes": [gph(78, "p17", "title", None, (311700, 445025, 8520600, 572700), gpara("Where the samples go")),
                                 picture(79, "Google Shape;79;p17", "rId3", (311700, 1152475, 4114800, 2743200), descr="A map of the delta"),
                                 shape(80, "Google Shape;80;p17", "roundRect", (4800600, 1371600, 3657600, 1143000),
                                       '<a:solidFill><a:schemeClr val="accent1"/></a:solidFill><a:ln w="9525" cap="flat" cmpd="sng"><a:solidFill><a:schemeClr val="dk2"/></a:solidFill>'
                                       '<a:prstDash val="solid"/><a:round/><a:headEnd type="none" w="sm" len="sm"/><a:tailEnd type="none" w="sm" len="sm"/></a:ln>',
                                       gpara("Label every jar", align="ctr"), body=GBODY.format("ctr"))],
         "rels": [("rId3", "image", "../media/image1.png")], "notes": ["Show the map before we leave."]},
        {"layout": 5, "shapes": [gph(85, "p18", "title", None, (490250, 450150, 7688700, 4090800), gpara("Safety first, always"), "ctr")], "notes": []},
    ]
    package(path, title="Field trip to the delta", size=(GW, GH), theme_xml=theme("Simple Light", SIMPLE, "Arial", "Arial"), master_shapes=master,
            styles=text_styles(2800, (1800, 1800, 1800, 1800, 1800), title_font="Arial", body_font="Arial", bullets="●○■●○", indent=342900),
            layouts=layouts, slides=slides, media={"image1.png": photo}, google=True)


# ---------------------------------------------------------------- an older 4:3 file
W43, H43 = 9144000, 6858000


def old(path):
    """'Old 4x3.pptx' (see the docstring)."""
    layouts = office_layouts(W43, H43)
    slides = [
        {"layout": LAYOUT["Title Slide"], "shapes": [ph(2, "Title 1", "ctrTitle", None, None, para(run("Safety in the workshop"))),
                                                      ph(3, "Subtitle 2", "subTitle", "1", None, para(run("Induction, 2011")))]},
        {"layout": LAYOUT["Title and Content"], "shapes": [ph(2, "Title 1", "title", None, None, para(run("Before you start"))),
                                                            ph(3, "Content Placeholder 2", None, "1", None,
                                                               para(run("Wear goggles")) + para(run("Tie back long hair")) + para(run("Know where the stop button is", ' b="1"')))]},
        {"layout": LAYOUT["Two Content"], "shapes": [ph(2, "Title 1", "title", None, None, para(run("Tools"))),
                                                      ph(3, "Content Placeholder 2", None, "1", None, para(run("Hand tools")) + para(run("Saws"), lvl=1) + para(run("Files"), lvl=1)),
                                                      ph(4, "Content Placeholder 3", None, "2", None, para(run("Machines")) + para(run("Lathe"), lvl=1) + para(run("Drill press"), lvl=1))]},
        {"layout": LAYOUT["Title Only"], "shapes": [ph(2, "Title 1", "title", None, None, para(run("Who to call"))),
                                                     table(4, "Table 3", (457200, 1600200, 8229600, 1112520), (4114800, 4114800),
                                                           [("Who", "Number"), ("Workshop lead", "2210"), ("First aid", "2299")])]},
        {"layout": LAYOUT["Title and Content"], "shapes": [ph(2, "Title 1", "title", None, None, para(run("Spare slide"))),
                                                            ph(3, "Content Placeholder 2", None, "1", None, para(run("Kept for the long version")))], "hidden": True},
    ]
    package(path, title="Safety in the workshop", size=(W43, H43), theme_xml=theme("Office Theme", ("000000", "FFFFFF", "1F497D", "EEECE1", "4F81BD", "C0504D", "9BBB59", "8064A2", "4BACC6", "F79646", "0000FF", "800080"),
                                                                                    "Calibri", "Calibri"),
            master_shapes=office_master(W43, H43), styles=text_styles(4400, (3200, 2800, 2400, 2000, 2000)), layouts=layouts, slides=slides)


# ---------------------------------------------------------------- a course's slides on a dark template made light by its layout
PAPER = "F5F2EC"  # the one layout's own background
INK = '<a:solidFill><a:srgbClr val="1F2A36"/></a:solidFill>'


def loose(n, name, box, paras, anchor="ctr"):
    """Words in a plain rectangle as a slide generator writes them: not marked a text box, nothing drawn (no fill, an
    empty a:ln), no style, no insets."""
    return (f'<p:sp><p:nvSpPr><p:cNvPr id="{n}" name="{name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>{box_xml(box)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
            f'<a:noFill/><a:ln/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="{anchor}"/><a:lstStyle/>{paras}</p:txBody></p:sp>')


def tall_table(n, box, rows, row_h):
    """A table as a generator writes one: PowerPoint's No Style, No Grid with its first row flagged (firstRow="1", which
    that style draws as any other row), each row `row_h` EMU tall (more than its frame says), its first column's words
    centred in 18 pt, the others in the file's default; a cell given as a tuple a list, a box of Wingdings (q) per item."""
    ticks = '<a:pPr marL="285750" indent="-285750"><a:buFont typeface="Wingdings" pitchFamily="2" charset="2"/><a:buChar char="q"/></a:pPr>'
    words = lambda k, t: "".join(f"<a:p>{ticks}{run(x, inner=INK)}</a:p>" for x in t) if isinstance(t, tuple) else (  # noqa: E731
        f'<a:p>{"<a:pPr algn=" + chr(34) + "ctr" + chr(34) + "/>" if k == 0 else ""}{run(t, " sz=" + chr(34) + "1800" + chr(34) + " b=" + chr(34) + "1" + chr(34) if k == 0 else "", inner=INK)}'
        '<a:endParaRPr lang="en-US"/></a:p>')
    cells = lambda row: "".join(f'<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>{words(k, t)}</a:txBody><a:tcPr anchor="ctr"/></a:tc>' for k, t in enumerate(row))  # noqa: E731
    grid = "".join(f'<a:gridCol w="{w}"/>' for w in (2286000, 6858000))
    return (f'<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="{n}" name="Table {n}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>'
            f'<p:xfrm><a:off x="{box[0]}" y="{box[1]}"/><a:ext cx="{box[2]}" cy="{box[3]}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">'
            f'<a:tbl><a:tblPr firstRow="1" bandRow="1"><a:tableStyleId>{{2D5ABB26-0587-4C30-8999-92F81FD0307C}}</a:tableStyleId></a:tblPr><a:tblGrid>{grid}</a:tblGrid>'
            + "".join(f'<a:tr h="{row_h}">{cells(row)}</a:tr>' for row in rows) + "</a:tbl></a:graphicData></a:graphic></p:graphicFrame>")


SOFT_HEAD = "{7A1C3E55-0001-4B0C-9C3E-0A0B0C0D0E01}"  # a style of the file's own: its header row ruled, not bold
SOFT_STYLE = (f'<a:tblStyle styleId="{SOFT_HEAD}" styleName="Soft header"><a:wholeTbl><a:tcTxStyle><a:fontRef idx="minor"/><a:schemeClr val="tx1"/></a:tcTxStyle>'
              '<a:tcStyle><a:tcBdr/><a:fill><a:noFill/></a:fill></a:tcStyle></a:wholeTbl><a:firstRow><a:tcTxStyle><a:schemeClr val="tx1"/></a:tcTxStyle><a:tcStyle><a:tcBdr>'
              '<a:bottom><a:ln w="12700"><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:ln></a:bottom></a:tcBdr></a:tcStyle></a:firstRow></a:tblStyle>')


def small_table(n, box, rows, style=""):
    """A table with its first row flagged (firstRow="1"): on `style` (none: no tableStyleId at all, as some generators
    write it); a cell given as a tuple (words, rPr attributes) has a look of its own."""
    words = lambda t: run(t[0], t[1], inner=INK) if isinstance(t, tuple) else run(t, inner=INK)  # noqa: E731
    body = "".join("<a:tr h=\"370840\">" + "".join(f'<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p>{words(t)}</a:p></a:txBody><a:tcPr/></a:tc>' for t in row) + "</a:tr>" for row in rows)
    grid = "".join(f'<a:gridCol w="{box[2] // len(rows[0])}"/>' for _ in rows[0])
    named = f"<a:tableStyleId>{style}</a:tableStyleId>" if style else ""
    return (f'<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="{n}" name="Table {n}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>'
            f'<p:xfrm><a:off x="{box[0]}" y="{box[1]}"/><a:ext cx="{box[2]}" cy="{box[3]}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">'
            f'<a:tbl><a:tblPr firstRow="1" bandRow="1">{named}</a:tblPr><a:tblGrid>{grid}</a:tblGrid>{body}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>')


def online_video(n, box, still, video):
    """PowerPoint's online video (Insert → Online Video): its still picture (relation `still`) with videoFile linking the
    YouTube embed address outside the file (relation `video`)."""
    return (f'<p:pic><p:nvPicPr><p:cNvPr id="{n}" name="Online Media {n}"><a:hlinkClick r:id="" action="ppaction://media"/></p:cNvPr>'
            '<p:cNvPicPr><a:picLocks noRot="1" noChangeAspect="1"/></p:cNvPicPr>'
            f'<p:nvPr><a:videoFile r:link="{video}"/></p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="{still}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>'
            f'<p:spPr>{box_xml(box)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>')


def generated(path):
    """'Generated course.pptx' (see the docstring)."""
    clrmap = CLRMAP.replace('bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2"', 'bg1="dk1" tx1="lt1" bg2="dk2" tx2="lt2"')
    dark_bg = '<p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg2"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>'
    paper = f'<p:bg><p:bgPr><a:solidFill><a:srgbClr val="{PAPER}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>'
    band = shape(7, "Band", "rect", (0, 0, 146304, H16), '<a:solidFill><a:srgbClr val="EF7C67"/></a:solidFill><a:ln><a:noFill/></a:ln>')
    course = shape(8, "Course line", "rect", (438912, 6510528, 3657600, 164592), "<a:noFill/>",
                   para(run("Garden robotics, spring", ' sz="900" b="1"', inner='<a:solidFill><a:srgbClr val="6E7781"/></a:solidFill>')), txbox=True,
                   body='<a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="ctr"/>')
    rule = shape(9, "Rule", "rect", (457200, 1188720, 11277600, 9144), '<a:solidFill><a:srgbClr val="BFBFBF"/></a:solidFill><a:ln><a:noFill/></a:ln>')
    # (the body's spacing inherited: its line spacing the master's text styles' (150 %), its space before the layout's
    # placeholder's (12 pt over the master's 18 pt), its space after the layout's (6 pt); none on the slide)
    spaced = '<a:lvl1pPr><a:spcBef><a:spcPts val="1200"/></a:spcBef><a:spcAft><a:spcPts val="600"/></a:spcAft></a:lvl1pPr>'
    layouts = [("Course page", None, [band, course, ph(2, "Title 1", "title"), ph(3, "Text Placeholder 2", "body", "1", lst=spaced)], paper)]
    slides = [
        {"layout": 0, "shapes": [ph(2, "Title 1", "title", None, None, para(run("Seeds and sensors", inner='<a:solidFill><a:srgbClr val="1F2A36"/></a:solidFill>'))),
                                 ph(3, "Text Placeholder 2", "body", "1", None, "".join(para(run(t, inner=INK)) for t in ("Soil moisture", "Light", "Warmth")))]},
        {"layout": 0, "shapes": [ph(2, "Title 1", "title", None, None, para(run("Watering on time", inner='<a:solidFill><a:srgbClr val="1F2A36"/></a:solidFill>'))),
                                 shape(4, "TextBox 3", "rect", (585216, 1371600, 8668512, 4572000), "<a:noFill/>",
                                       '<a:p><a:endParaRPr lang="en-US" sz="3200"/></a:p>' * 3 + para(run("Every morning at six", ' sz="3200" b="1"', inner=INK))
                                       + para(run("Less in winter", ' sz="2000"', inner=INK)), txbox=True, body='<a:bodyPr wrap="square" rtlCol="0" anchor="t"><a:spAutoFit/></a:bodyPr>')]},
        {"layout": 0, "shapes": [ph(2, "Title 1", "title", None, None, para(run("A night slide", inner='<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>')))],
         "bg": '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="0E1A24"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>'},
        {"layout": 0, "shapes": [ph(2, "Title 1", "title", None, None, para(run("Three kinds of soil", inner=INK))),
                                 shape(4, "Card", "roundRect", (713232, 1920240, 2395728, 4204336), '<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="12700"><a:solidFill><a:srgbClr val="C8C8C8"/></a:solidFill></a:ln>'),
                                 loose(5, "Text 5", (896112, 2103120, 2029968, 274320), para(run("CLAY", ' sz="1400" b="1"', inner='<a:solidFill><a:srgbClr val="E36C0A"/></a:solidFill>'))),
                                 loose(6, "Text 6", (969264, 3200400, 1883664, 1188720),
                                       para_with(ppr(' marL="0" indent="0" algn="ctr"', "<a:buNone/>"), run("Holds water for long and drains slowly after rain", ' sz="1600"', inner=INK))),
                                 shape(7, "Source", "rect", (713232, 6217920, 4572000, 320040), "<a:noFill/>", para(run("Made-up numbers", ' sz="1000" i="1"', inner=INK)), txbox=True,
                                       body='<a:bodyPr wrap="square" rtlCol="0"><a:spAutoFit/></a:bodyPr>')]},
        {"layout": 0, "shapes": [ph(2, "Title 1", "title", None, None, para(run("Notes from the beds", inner=INK))),
                                 tall_table(4, (685800, 1600200, 9144000, 1097280), [("Beans", "Sown in May"), ("Leeks", "Thinned twice"), ("Kale", ("Netted", "Picked weekly"))], 1143000)]},
        {"layout": 0, "shapes": [ph(2, "Title 1", "title", None, None, para(run("The robot at work", inner=INK))),
                                 online_video(4, (1828800, 1600200, 7315200, 4114800), "rId2", "rId3")],
         "rels": [("rId2", "image", "../media/image1.png"), ("rId3", "video", "https://www.youtube.com/embed/dQw4w9WgXcQ?start=42", True)]},
        {"layout": 0, "shapes": [ph(2, "Title 1", "title", None, None, para(run("Tools for the beds", inner=INK))),
                                 ph(3, "Text Placeholder 2", "body", "1", None, para(run("Rake", inner=INK)) + para(run("Hoe", ' cap="none"', inner=INK))
                                    + para(run("A small ", inner=INK), run("trowel", ' cap="small"', inner=INK)), lst='<a:lvl1pPr><a:defRPr cap="all"/></a:lvl1pPr>'),
                                 shape(4, "TextBox 3", "rect", (6400800, 4572000, 4572000, 457200), "<a:noFill/>", para(run("Water ", inner=INK), run("daily", ' cap="all"', inner=INK)), txbox=True,
                                       body='<a:bodyPr wrap="square" rtlCol="0"><a:spAutoFit/></a:bodyPr>')]},
        {"layout": 0, "shapes": [ph(2, "Title 1", "title", None, None, para(run("Two plain headers", inner=INK))),
                                 small_table(4, (685800, 1600200, 4572000, 1112520), [("Bed", "Crop"), ("North", "Beans")]),
                                 small_table(5, (6096000, 1600200, 4572000, 1112520), [(("Bed", ' b="1"'), "Crop"), ("South", "Leeks")], SOFT_HEAD)]},
    ]
    package(path, title="Garden robotics", size=(W16, H16), theme_xml=theme("Course", ("000000", "FFFFFF", "101418", "EEF0F4", "4970FF", "712ED5", "00C4B6", "3633D1", "4AB1FE", "9E2FD5", "4970FF", "8E24FF"),
                                                                              "Arial", "Arial"),
            master_shapes=office_master() + [rule], styles=text_styles(2800, (2000, 2000, 2000, 2000, 2000), line=150000, before=(1800, 900)), layouts=layouts, slides=slides, master_bg=dark_bg, clrmap=clrmap,
            media={"image1.png": png(64, 36, (90, 140, 60))}, table_styles=SOFT_STYLE)


def stamped(path):
    """'Same picture.pptx': three slides on Office's Title Only layout, each with the same small picture of its own at the
    same place (on the slides, not on the layout or master), as a person places a stamp on each slide by hand."""
    stamp = png(24, 24, (200, 60, 60))
    slides = [{"layout": LAYOUT["Title Only"], "shapes": [ph(2, "Title 1", "title", None, None, para(run(title))),
                                                         picture(4, "Picture 3", "rId2", (10363200, 5486400, 914400, 914400), descr="A stamp")],
               "rels": [("rId2", "image", "../media/image1.png")]} for title in ("Morning", "Noon", "Evening")]
    package(path, title="Same picture", size=(W16, H16), theme_xml=theme("Office Theme", OFFICE, "Calibri Light", "Calibri"), master_shapes=office_master(),
            styles=text_styles(4400, (2800, 2400, 2000, 1800, 1800)), layouts=office_layouts(), slides=slides, media={"image1.png": stamp})


def fitted(path):
    """'Fitted text.pptx': text PowerPoint has shrunk to fit its box (Shrink text on overflow, as last laid out): a title at
    90 %; a body at 62.5 % with its lines 20 % closer; a text box's 24 pt words at 50 %, and one never laid out
    (normAutofit without a scale); a title too long for its place, Shrink text on overflow from the master and never laid
    out, and a title set not to shrink (noAutofit)."""
    shrunk = lambda scale, less="": f'<a:bodyPr><a:normAutofit fontScale="{scale}"{less}/></a:bodyPr>'  # noqa: E731
    slides = [
        {"layout": LAYOUT["Title and Content"], "shapes": [
            ph(2, "Title 1", "title", None, None, para(run("A long title made smaller")), body=shrunk(90000)),
            ph(3, "Content Placeholder 2", None, "1", None, "".join(para(run(t)) for t in ("Sow", "Water", "Weed", "Pick")),
               body=shrunk(62500, ' lnSpcReduction="20000"'))]},
        {"layout": LAYOUT["Title Only"], "shapes": [
            ph(2, "Title 1", "title", None, None, para(run("Two text boxes"))),
            shape(4, "TextBox 3", "rect", (838200, 1828800, 4572000, 914400), "<a:noFill/>", para(run("Halved to fit", ' sz="2400"')), txbox=True,
                  body='<a:bodyPr wrap="square" rtlCol="0"><a:normAutofit fontScale="50000"/></a:bodyPr>'),
            shape(5, "TextBox 4", "rect", (6096000, 1828800, 4572000, 914400), "<a:noFill/>", para(run("Never laid out", ' sz="2400"')), txbox=True,
                  body='<a:bodyPr wrap="square" rtlCol="0"><a:normAutofit/></a:bodyPr>')]},
        # (a title too long for its place, Shrink text on overflow from the master and never laid out; one set not to)
        {"layout": LAYOUT["Title Only"], "shapes": [
            ph(2, "Title 1", "title", None, None, para(run("A title far too long for the one line its place has, which PowerPoint would make smaller "
                                                           "until it fits there, as the tool does now with its own shrink to fit, line by line and step by step, "
                                                           "so that none of these words is cut off at the bottom of its place")))]},
        {"layout": LAYOUT["Title Only"], "shapes": [
            ph(2, "Title 1", "title", None, None, para(run("Kept at its size")), body="<a:bodyPr><a:noAutofit/></a:bodyPr>")]},
    ]
    package(path, title="Fitted text", size=(W16, H16), theme_xml=theme("Office Theme", OFFICE, "Calibri Light", "Calibri"), master_shapes=office_master(),
            styles=text_styles(4400, (2800, 2400, 2000, 1800, 1800)), layouts=office_layouts(), slides=slides)


def margined_table(n, box, rows, margins, own=None):
    """A table on PowerPoint's No Style, No Grid, each cell's tcPr with `margins` (marL … attributes), the cell at `own`
    ((row, column), attributes) with its own instead; a cell given as a tuple its paragraphs (with a pPr each, as given)."""
    def words(t):
        return "".join(para_with(pr, run(x, inner=INK)) for pr, x in t) if isinstance(t, tuple) else para(run(t, inner=INK))
    body = "".join('<a:tr h="370840">' + "".join(f'<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>{words(t)}</a:txBody><a:tcPr{own[1] if own and own[0] == (r, k) else margins}/></a:tc>'
                                                 for k, t in enumerate(row)) + "</a:tr>" for r, row in enumerate(rows))
    grid = "".join(f'<a:gridCol w="{box[2] // len(rows[0])}"/>' for _ in rows[0])
    return (f'<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="{n}" name="Table {n}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>'
            f'<p:xfrm><a:off x="{box[0]}" y="{box[1]}"/><a:ext cx="{box[2]}" cy="{box[3]}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">'
            f'<a:tbl><a:tblPr><a:tableStyleId>{{2D5ABB26-0587-4C30-8999-92F81FD0307C}}</a:tableStyleId></a:tblPr><a:tblGrid>{grid}</a:tblGrid>{body}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>')


def cells(path):
    """'Table cells.pptx': a table whose cells set margins of their own (none above and below, 0.2 inch at the sides),
    one cell other ones; a table with PowerPoint's own margins (none set); a table with a cell of two paragraphs, 6 pt
    of space before the second."""
    slides = [
        {"layout": LAYOUT["Title Only"], "shapes": [
            ph(2, "Title 1", "title", None, None, para(run("Close cells"))),
            margined_table(4, (838200, 1828800, 4572000, 741680), [("Bed", "Crop"), ("North", "Beans")], ' marL="182880" marR="182880" marT="0" marB="0"',
                           ((1, 1), ' marL="0" marR="0" marT="91440" marB="91440"')),
            margined_table(5, (6096000, 1828800, 4572000, 741680), [("Bed", "Crop"), ("South", "Leeks")], "")]},
        {"layout": LAYOUT["Title Only"], "shapes": [
            ph(2, "Title 1", "title", None, None, para(run("Cells in paragraphs"))),
            margined_table(4, (838200, 1828800, 9144000, 1112520), [("Bed", "Work"), ("North", ((ppr(), "Sown in May"), (ppr("", '<a:spcBef><a:spcPts val="600"/></a:spcBef>'), "Watered daily"))),
                                                                    ("South", "Picked")], "")]},
    ]
    package(path, title="Table cells", size=(W16, H16), theme_xml=theme("Office Theme", OFFICE, "Calibri Light", "Calibri"), master_shapes=office_master(),
            styles=text_styles(4400, (2800, 2400, 2000, 1800, 1800)), layouts=office_layouts(), slides=slides)


def marks(path):
    """'List marks.pptx': a numbered list and bullets whose marks PowerPoint draws in their words' colour (none of their
    own), one bullet whose mark has a colour of its own (buClr), and a bullet inside that one in its words' colour."""
    red = ppr("", '<a:buClr><a:srgbClr val="C00000"/></a:buClr>')
    slides = [
        {"layout": LAYOUT["Two Content"], "shapes": [
            ph(2, "Title 1", "title", None, None, para(run("Marks in their words' colour"))),
            ph(3, "Content Placeholder 2", None, "1", None, "".join(para_with(NUMBERED, run(t, inner=INK)) for t in ("Sow", "Water", "Pick"))),
            ph(4, "Content Placeholder 3", None, "2", None, para(run("Rake", inner=INK)) + para_with(red, run("Hoe", inner=INK))
               + para_with(ppr(' lvl="1"'), run("Weeds", inner=INK)))]},
    ]
    package(path, title="List marks", size=(W16, H16), theme_xml=theme("Office Theme", OFFICE, "Calibri Light", "Calibri"), master_shapes=office_master(),
            styles=text_styles(4400, (2800, 2400, 2000, 1800, 1800)), layouts=office_layouts(), slides=slides)


PPTX = {
    "PowerPoint lecture.pptx": ("PowerPoint 365's Office theme and usual layouts, lists, a table, shapes, pictures, notes, sections", lecture),
    "Company template.pptx": ("a firm's template: its own colours, fonts, layout places and a layout of its own", company),
    "Google Slides export.pptx": ("as Google Slides downloads a presentation as .pptx", google),
    "Old 4x3.pptx": ("an older 4:3 file of PowerPoint 2010", old),
    "Generated course.pptx": ("a course's slides as a generator writes them on a template: the background its layout's", generated),
    "Same picture.pptx": ("the same picture of the slides' own at the same place on every slide", stamped),
    "Fitted text.pptx": ("text PowerPoint has shrunk to fit its box", fitted),
    "Table cells.pptx": ("tables' cells with margins of their own and PowerPoint's", cells),
    "List marks.pptx": ("list marks in their words' colour, and one of its own", marks),
}


def make(folder=FOLDER):
    """Writes every PowerPoint file and every Beamer file's picture into `folder`; returns their paths, relative to it."""
    written = []
    for name, (_what, maker) in PPTX.items():
        maker(os.path.join(folder, name))
        written.append(name)
    for name, (w, h, rgb) in PICTURES.items():
        os.makedirs(os.path.dirname(os.path.join(folder, name)), exist_ok=True)
        with open(os.path.join(folder, name), "wb") as f:
            f.write(png(w, h, rgb))
        written.append(name)
    return written


if __name__ == "__main__":
    where = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else FOLDER
    os.makedirs(where, exist_ok=True)
    for made in make(where):
        print(f"wrote {os.path.join(os.path.relpath(where), made)} ({os.path.getsize(os.path.join(where, made))} bytes)")
