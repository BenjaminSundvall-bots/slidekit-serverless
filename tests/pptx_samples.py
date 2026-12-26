#!/usr/bin/env python3
"""PowerPoint files written by hand for the checks (pptx-check, roundtrip-check, import-draw-check): a zip of XML parts
as PowerPoint writes one, with the standard library alone and nothing of the tool's own code.

    robots(path)   "Robot fights": a master, five layouts, a theme, six slides (titles, lists and runs, two columns, a picture
                   placeholder, a text box and a picture placed by hand, a table, notes, sections, a hidden slide)
    things(path)   "Things" (item B): a table with merges, shapes, a connector, a group, a filled text box, a cropped picture,
                   video and sound, backgrounds, SmartArt, charts, clicks
    copied(path)   "Copied": text boxes only, as LibreOffice and Google Slides write them (titles, a logo, footer and number on each)
    office(path)   "Office": PowerPoint's own equations, an online YouTube video, a sound that starts with the slide and loops
    lettered(path) "Lettered": a theme's fonts (Cambria, Arial), runs in the heading's font, one of their own and Courier New
    pptx(path, …)  either of the first two with other options (a 4:3 size, other sections)
"""
import zipfile

from fixture import png


NS = ('xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
      'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"')
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/"
PML = "application/vnd.openxmlformats-officedocument.presentationml."
RED, BLUE = png(4, 3, (200, 30, 30)), png(2, 2, (30, 30, 200))


# ---------------------------------------------------------------- a .pptx written by hand
def rels(*items):
    """A .rels part: (id, type, target[, external])."""
    rows = "".join(f'<Relationship Id="{i}" Type="{REL}{t}" Target="{target}"' + (' TargetMode="External"' if ext else "") + "/>"
                   for i, t, target, *ext in items)
    return f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{rows}</Relationships>'


def sp(n, ph=None, box=None, paras="", txbox=False, lst=""):
    """A p:sp: ph (type, idx) with None for the default, box in EMU."""
    kind = (f' type="{ph[0]}"' if ph[0] else "") + (f' idx="{ph[1]}"' if ph[1] else "") if ph else ""
    xfrm = f'<a:xfrm><a:off x="{box[0]}" y="{box[1]}"/><a:ext cx="{box[2]}" cy="{box[3]}"/></a:xfrm>' if box else ""
    flag = ' txBox="1"' if txbox else ""
    return (f'<p:sp><p:nvSpPr><p:cNvPr id="{n}" name="Shape {n}"/><p:cNvSpPr{flag}/><p:nvPr>' + (f"<p:ph{kind}/>" if ph else "") + "</p:nvPr></p:nvSpPr>"
            f"<p:spPr>{xfrm}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle>{lst}</a:lstStyle>{paras}</p:txBody></p:sp>")


def P(*runs, lvl=0, ppr="", kids=""):
    return f'<a:p><a:pPr lvl="{lvl}"{ppr}>{kids}</a:pPr>' + "".join(runs) + "</a:p>"


def R(text, attrs="", inner=""):
    return f'<a:r><a:rPr lang="en-GB"{attrs}>{inner}</a:rPr><a:t>{text}</a:t></a:r>'


def tree(*shapes, bg=""):
    return (f'<p:cSld>{bg}<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>'
            + "".join(shapes) + "</p:spTree></p:cSld>")


def pic(n, rid, box=None, ph=None, descr=""):
    xfrm = f'<a:xfrm><a:off x="{box[0]}" y="{box[1]}"/><a:ext cx="{box[2]}" cy="{box[3]}"/></a:xfrm>' if box else ""
    return (f'<p:pic><p:nvPicPr><p:cNvPr id="{n}" name="Picture {n}" descr="{descr}"/><p:cNvPicPr/><p:nvPr>' + (f'<p:ph type="pic" idx="{ph}"/>' if ph else "")
            + f'</p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="{rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>{xfrm}</p:spPr></p:pic>')


TABLE = ('<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="9" name="Table 9"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>'
         '<p:xfrm><a:off x="0" y="0"/><a:ext cx="100" cy="100"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">'
         '<a:tbl><a:tr h="10"><a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>cell</a:t></a:r></a:p></a:txBody></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>')
INCH = 914400
LAYOUTS = {  # name: (type, shapes)
    "title": ("title", [sp(2, ("ctrTitle", None), (1524000, 1122363, 9144000, 2387600)),
                        sp(3, ("subTitle", "1"), (1524000, 3602038, 9144000, 1655762), lst='<a:lvl1pPr algn="ctr"><a:buNone/></a:lvl1pPr>')]),
    "obj": ("obj", [sp(2, ("title", None)), sp(3, (None, "1"))]),
    "two": ("twoObj", [sp(2, ("title", None)), sp(3, (None, "1"), (838200, 1825625, 5181600, 4351338)), sp(4, (None, "2"), (6172200, 1825625, 5181600, 4351338))]),
    "pictx": ("picTx", [sp(2, ("title", None), (839788, 457200, 3932237, 1600200)), pic(3, "", (5183188, 987425, 6172200, 4873625), "1"),
                        sp(4, ("body", "2"), (839788, 2057400, 3932237, 3811588), lst="<a:lvl1pPr><a:buNone/></a:lvl1pPr>")]),
    "blank": ("blank", []),
}
MASTER = (f"<p:sldMaster {NS}>" + tree(sp(2, ("title", None), (838200, 365125, 10515600, 1325563)), sp(3, ("body", "1"), (838200, 1825625, 10515600, 4351338)),
                                       sp(4, ("ftr", "3"), (4038600, 6356350, 4114800, 365125), P(R("Footer"))))
          + '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" '
            'accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst>'
          + "".join(f'<p:sldLayoutId id="{2147483649 + i}" r:id="rId{i + 1}"/>' for i in range(len(LAYOUTS))) + "</p:sldLayoutIdLst>"
          + '<p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:defRPr sz="4400"/></a:lvl1pPr></p:titleStyle><p:bodyStyle>'
            '<a:lvl1pPr><a:buChar char="&#8226;"/><a:defRPr sz="2800"/></a:lvl1pPr><a:lvl2pPr><a:buChar char="-"/><a:defRPr sz="2400"/></a:lvl2pPr>'
            '</p:bodyStyle><p:otherStyle/></p:txStyles></p:sldMaster>')
THEME = ('<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Check"><a:themeElements><a:clrScheme name="Check">'
         '<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>'
         '<a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2>'
         + "".join(f'<a:accent{i}><a:srgbClr val="{c}"/></a:accent{i}>' for i, c in enumerate(("4472C4", "ED7D31", "A5A5A5", "FFC000", "5B9BD5", "70AD47"), 1))
         + '<a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme>'
           '<a:fontScheme name="Check"><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme>'
           '</a:themeElements></a:theme>')
SLIDES = [  # (layout, shapes, extra rels, notes, hidden)
    ("title", [sp(2, ("ctrTitle", None), None, P(R("Robots that fight"))), sp(3, ("subTitle", "1"), None, P(R("A short talk"))),
               sp(4, ("sldNum", "12"), None, P('<a:fld id="{1}" type="slidenum"><a:t>1</a:t></a:fld>'))], [], [], False),
    ("obj", [sp(2, ("title", None), None, P(R("Why robots fight"))),
             sp(3, (None, "1"), None, P(R("Sensing", ' sz="2800"'), '<a:fld id="{2}" type="slidenum"><a:t>2</a:t></a:fld>')
                + P(R("Cameras", ' b="1"'), lvl=1) + P(R("Deciding ", ' i="1"'), R("fast", ' sz="3200"', '<a:solidFill><a:srgbClr val="C00000"/></a:solidFill>'))
                + P(R("Accent", "", '<a:solidFill><a:schemeClr val="accent1"/></a:solidFill>')) + P(R("Act"), R("ing"), kids='<a:lnSpc><a:spcPct val="150000"/></a:lnSpc><a:spcBef><a:spcPts val="1800"/></a:spcBef>')
                + P(R("Read more", "", '<a:hlinkClick r:id="rId9"/>'), kids='<a:buFont typeface="Arial"/><a:buChar char="▸"/>') + P(R("Struck", ' strike="sngStrike" u="sng"')) + P(R(" "))
                + P(R("A plain line"), kids="<a:buNone/>"))],
     [("rId9", "hyperlink", "https://example.com/more", True)], ["Say hello [pause]", "Then on."], False),
    ("two", [sp(2, ("title", None), None, P(R("Two sides"))), sp(3, (None, "1"), None, P(R("Left"), "<a:br/>", R("point"))),
             sp(4, (None, "2"), None, P(R("See the picture", "", '<a:hlinkClick r:id="rId8" action="ppaction://hlinksldjump"/>')))],
     [("rId8", "slide", "slide2.xml")], [], False),
    ("pictx", [sp(2, ("title", None), None, P(R("A picture"))), pic(3, "rId7", None, "1", "A red square"), sp(4, ("body", "2"), None, P(R("Caption")))],
     [("rId7", "image", "../media/image1.png")], [], False),
    ("obj", [sp(2, ("title", None), None, P(R("A box"))), sp(5, None, (INCH, 2 * INCH, 4 * INCH, INCH), P(R("Placed by hand"), ppr=' algn="ctr"'), txbox=True),
             TABLE, pic(6, "rId6", (6096000, 3429000, 2 * INCH, INCH), descr="A blue square")],
     [("rId6", "image", "../media/image2.png")], [], False),
    ("blank", [sp(2, None, (INCH, INCH, 4 * INCH, INCH), P(R("Hidden words")), txbox=True).replace("<a:bodyPr/>", "<a:bodyPr><a:normAutofit/></a:bodyPr>")], [], [], True),
]
PARTS = [1, 3, 2, 4, 6, 5]  # slide n of the presentation is ppt/slides/slide<PARTS[n]>.xml: the order is the list's, not the names'


# ---------------------------------------------------------------- item B: the rest (a second file of its own)
def shp(n, geom, box, paint="", paras="", flags="", extra="", txbox=False):
    """A p:sp of a preset (or "cust": a freeform, a triangle) with its own fill and outline (`paint`, inside spPr after the geometry); txbox: a text box."""
    shape_geom = ('<a:custGeom><a:pathLst><a:path w="100" h="100"><a:moveTo><a:pt x="50" y="0"/></a:moveTo><a:lnTo><a:pt x="100" y="100"/></a:lnTo>'
                  '<a:lnTo><a:pt x="0" y="100"/></a:lnTo><a:close/></a:path></a:pathLst></a:custGeom>') if geom == "cust" else (
        # (a half disc: an arc over the top, as PowerPoint writes one, its path in the shape's own units)
        f'<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path><a:moveTo><a:pt x="0" y="{box[3] // 2}"/></a:moveTo>'
        f'<a:arcTo wR="{box[2] // 2}" hR="{box[3] // 2}" stAng="10800000" swAng="10800000"/><a:lnTo><a:pt x="{box[2] // 2}" y="{box[3] // 2}"/></a:lnTo><a:close/></a:path></a:pathLst></a:custGeom>'
    ) if geom == "cust-arc" else f'<a:prstGeom prst="{geom}"><a:avLst/></a:prstGeom>'
    return (f'<p:sp><p:nvSpPr><p:cNvPr id="{n}" name="Shape {n}"/><p:cNvSpPr{" txBox=" + chr(34) + "1" + chr(34) if txbox else ""}/><p:nvPr/></p:nvSpPr>'
            f'<p:spPr><a:xfrm{flags}><a:off x="{box[0]}" y="{box[1]}"/>'
            f'<a:ext cx="{box[2]}" cy="{box[3]}"/></a:xfrm>{shape_geom}{paint}</p:spPr>{extra}' + (f"<p:txBody><a:bodyPr anchor=\"ctr\"/><a:lstStyle/>{paras}</p:txBody>" if paras else "") + "</p:sp>")


def fill(hex_):
    return f'<a:solidFill><a:srgbClr val="{hex_}"/></a:solidFill>'


# The style PowerPoint writes on every shape it draws: its words white (lt1) unless they say otherwise.
STYLE = ('<p:style><a:lnRef idx="2"><a:schemeClr val="accent1"><a:shade val="50000"/></a:schemeClr></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef>'
         '<a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></p:style>')


def cell(text, attrs="", pr="", inner=""):
    return f'<a:tc{attrs}><a:txBody><a:bodyPr/><a:lstStyle/>' + (P(R(text)) if text else "<a:p/>") + f"</a:txBody><a:tcPr{pr}>{inner}</a:tcPr></a:tc>"


def frame(n, uri, box, inner):
    return (f'<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="{n}" name="Frame {n}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>'
            f'<p:xfrm><a:off x="{box[0]}" y="{box[1]}"/><a:ext cx="{box[2]}" cy="{box[3]}"/></p:xfrm><a:graphic><a:graphicData uri="{uri}">{inner}</a:graphicData></a:graphic></p:graphicFrame>')


def medium(n, kind, link, embed, box):
    """A video or sound as PowerPoint writes it: a:videoFile (its link) and, when it is in the file, p14:media (embedded)."""
    p14 = (f'<p:extLst><p:ext uri="{{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}}"><p14:media xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" '
           f'r:embed="{embed}"/></p:ext></p:extLst>') if embed else ""
    return (f'<p:pic><p:nvPicPr><p:cNvPr id="{n}" name="Media {n}"/><p:cNvPicPr/><p:nvPr><a:{kind}File r:link="{link}"/>{p14}</p:nvPr></p:nvPicPr>'
            f'<p:blipFill><a:blip r:embed="rId7"/></p:blipFill><p:spPr><a:xfrm><a:off x="{box[0]}" y="{box[1]}"/><a:ext cx="{box[2]}" cy="{box[3]}"/></a:xfrm></p:spPr></p:pic>')


def click(*effects):
    """One click of the main sequence: (spid, presetClass, presetID) each; a spid "43#1" the shape's paragraph 1 (a build by paragraphs)."""
    target = lambda spid: (f'<p:spTgt spid="{spid.partition("#")[0]}"><p:txEl><p:pRg st="{spid.partition("#")[2]}" end="{spid.partition("#")[2]}"/></p:txEl></p:spTgt>'  # noqa: E731
                           if "#" in spid else f'<p:spTgt spid="{spid}"/>')
    inner = "".join(f'<p:par><p:cTn id="{9 + k}" presetID="{pid}" presetClass="{cls}" presetSubtype="0" fill="hold" nodeType="clickEffect"><p:childTnLst><p:set><p:cBhvr>'
                    f'<p:cTn id="{50 + k}" dur="1"/><p:tgtEl>{target(spid)}</p:tgtEl></p:cBhvr></p:set></p:childTnLst></p:cTn></p:par>' for k, (spid, cls, pid) in enumerate(effects))
    return f'<p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="4" fill="hold"><p:childTnLst>{inner}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>'


TIMING = ('<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek">'
          '<p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>' + click(("41", "entr", "1")) + click(("40", "entr", "10"), ("42", "emph", "6"))
          + click(("43#1", "entr", "1")) + click(("43#2", "entr", "1")) + "</p:childTnLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>")
DGM = "http://schemas.openxmlformats.org/drawingml/2006/diagram"
DIAGRAM = ('<dgm:dataModel xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><dgm:ptLst>'
           '<dgm:pt modelId="0" type="doc"><dgm:t><a:p><a:r><a:t>The whole</a:t></a:r></a:p></dgm:t></dgm:pt>'
           + "".join(f'<dgm:pt modelId="{k}"><dgm:t><a:bodyPr/><a:p><a:r><a:t>{w}</a:t></a:r></a:p></dgm:t></dgm:pt>' for k, w in ((1, "First"), (2, "Second")))
           + '<dgm:pt modelId="3" type="parTrans"><dgm:t><a:p><a:r><a:t>joins</a:t></a:r></a:p></dgm:t></dgm:pt></dgm:ptLst></dgm:dataModel>')
# A SmartArt diagram with the drawing PowerPoint keeps of it (its dsp part, named by the data's dataModelExt through the
# slide's relationships): a rounded box painted by its style with white words, an ellipse of its own colour.
DIAGRAM2 = (DIAGRAM.replace("First", "Plan").replace("Second", "Do")
            .replace("</dgm:ptLst>", '</dgm:ptLst><dgm:extLst><a:ext uri="http://schemas.microsoft.com/office/drawing/2008/diagram">'
                     '<dsp:dataModelExt xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram" relId="rId36" minVer="http://schemas.openxmlformats.org/drawingml/2006/diagram"/>'
                     "</a:ext></dgm:extLst>"))
DRAWING = ('<dsp:drawing xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
           '<dsp:spTree><dsp:nvGrpSpPr><dsp:cNvPr id="0" name=""/><dsp:cNvGrpSpPr/></dsp:nvGrpSpPr><dsp:grpSpPr/>'
           f'<dsp:sp modelId="{{A1}}"><dsp:nvSpPr><dsp:cNvPr id="0" name=""/><dsp:cNvSpPr/></dsp:nvSpPr><dsp:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{INCH}" cy="{INCH}"/></a:xfrm>'
           '<a:prstGeom prst="roundRect"><a:avLst/></a:prstGeom></dsp:spPr><dsp:style><a:lnRef idx="0"><a:scrgbClr r="0" g="0" b="0"/></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef>'
           '<a:effectRef idx="0"><a:scrgbClr r="0" g="0" b="0"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></dsp:style>'
           '<dsp:txBody><a:bodyPr anchor="ctr"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="2400"/><a:t>Plan</a:t></a:r></a:p></dsp:txBody>'
           f'<dsp:txXfrm><a:off x="0" y="0"/><a:ext cx="{INCH}" cy="{INCH}"/></dsp:txXfrm></dsp:sp>'
           f'<dsp:sp modelId="{{A2}}"><dsp:nvSpPr><dsp:cNvPr id="0" name=""/><dsp:cNvSpPr/></dsp:nvSpPr><dsp:spPr><a:xfrm><a:off x="{2 * INCH}" y="0"/><a:ext cx="{INCH}" cy="{INCH}"/></a:xfrm>'
           '<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="00B050"/></a:solidFill><a:ln><a:noFill/></a:ln></dsp:spPr>'
           '<dsp:txBody><a:bodyPr anchor="ctr"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="2400"/><a:t>Do</a:t></a:r></a:p></dsp:txBody></dsp:sp>'
           "</dsp:spTree></dsp:drawing>")
VIDEO, AUDIO = b"\x00\x00\x00\x18ftypmp42 a video the check made", b"ID3 a sound the check made"
GRID = '<a:tblGrid><a:gridCol w="2743200"/><a:gridCol w="1371600"/><a:gridCol w="1371600"/></a:tblGrid>'  # (half, a quarter, a quarter)
EDGE = "".join(f'<a:{s} w="25400"><a:solidFill><a:srgbClr val="00B050"/></a:solidFill><a:prstDash val="dash"/></a:{s}>' for s in ("lnL", "lnR", "lnT", "lnB"))  # (a cell's own border)
BSLIDES = [
    ("obj", [sp(2, ("title", None), None, P(R("A table"))), frame(9, "http://schemas.openxmlformats.org/drawingml/2006/table", (INCH, 2 * INCH, 6 * INCH, 2 * INCH),
             '<a:tbl><a:tblPr firstRow="1" bandRow="0"><a:tableStyleId>{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}</a:tableStyleId></a:tblPr>' + GRID
             + '<a:tr h="370840">' + cell("Name") + cell("Score", ' gridSpan="2"') + cell("", ' hMerge="1"') + "</a:tr>"
             + '<a:tr h="370840">' + cell("Ada", ' rowSpan="2"') + cell("3", "", ' anchor="ctr"', fill("FF0000")) + cell("4", "", "", EDGE) + "</a:tr>"
             + '<a:tr h="370840">' + cell("", ' vMerge="1"') + cell("5", "", "", f'<a:lnT w="38100">{fill("C00000")}</a:lnT>') + cell("6") + "</a:tr></a:tbl>")], [], [], False),
    ("blank", [shp(10, "star5", (INCH, INCH, 2 * INCH, 2 * INCH), fill("00B050") + f'<a:ln w="38100">{fill("000000")}<a:prstDash val="dash"/></a:ln>', P(R("Go")), extra=STYLE),
               shp(11, "cloud", (INCH, 4 * INCH, INCH, INCH), fill("4472C4")), shp(12, "cust", (3 * INCH, 4 * INCH, INCH, INCH), fill("4472C4")),
               '<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="13" name="Connector 13"/><p:cNvCxnSpPr><a:stCxn id="10" idx="3"/></p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr>'
               f'<p:spPr><a:xfrm flipV="1"><a:off x="{4 * INCH}" y="{INCH}"/><a:ext cx="{2 * INCH}" cy="{INCH}"/></a:xfrm><a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom>'
               f'<a:ln w="25400">{fill("C00000")}<a:tailEnd type="triangle"/></a:ln></p:spPr></p:cxnSp>',
               f'<p:grpSp><p:nvGrpSpPr><p:cNvPr id="14" name="Group 14"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="{6 * INCH}" y="{INCH}"/>'
               f'<a:ext cx="{2 * INCH}" cy="{2 * INCH}"/><a:chOff x="0" y="0"/><a:chExt cx="{INCH}" cy="{INCH}"/></a:xfrm></p:grpSpPr>'
               + shp(15, "ellipse", (0, 0, INCH // 2, INCH // 2), fill("FFC000")) + shp(26, "ellipse", (INCH // 2, INCH // 2, INCH // 2, INCH // 2), fill("FFC000")) + "</p:grpSp>",
               shp(16, "rect", (INCH, 5 * INCH, 3 * INCH, INCH), fill("FFFF00"), P(R("Boxed words")), txbox=True),
               shp(25, "rect", (5 * INCH, 5 * INCH, 2 * INCH, INCH), fill("4472C4"), P(R("A labelled box"))),
               # (a connector on two shapes' sides' middles: the boxed words' right, the labelled box's left)
               '<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="27" name="Connector 27"/><p:cNvCxnSpPr><a:stCxn id="16" idx="3"/><a:endCxn id="25" idx="1"/></p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr>'
               f'<p:spPr><a:xfrm><a:off x="{4 * INCH}" y="{11 * INCH // 2}"/><a:ext cx="{INCH}" cy="0"/></a:xfrm><a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom>'
               f'<a:ln w="25400">{fill("000000")}<a:tailEnd type="triangle"/></a:ln></p:spPr></p:cxnSp>',
               # (a gradient down from the theme's accent to white, a shadow down and right, soft edges: as PowerPoint writes them)
               shp(28, "rect", (8 * INCH, 4 * INCH, INCH, INCH), '<a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:schemeClr val="accent1"/></a:gs><a:gs pos="100000">'
                   '<a:srgbClr val="FFFFFF"/></a:gs></a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill><a:ln><a:noFill/></a:ln><a:effectLst><a:outerShdw blurRad="50800" '
                   'dist="38100" dir="2700000" algn="tl" rotWithShape="0"><a:srgbClr val="000000"><a:alpha val="40000"/></a:srgbClr></a:outerShdw><a:softEdge rad="63500"/></a:effectLst>'),
               shp(29, "cust-arc", (9 * INCH, 4 * INCH, INCH, INCH), fill("4472C4")),
               # (a picture filling an ellipse, tiled: drawn once, covering it)
               shp(30, "ellipse", (10 * INCH, 4 * INCH, INCH, INCH), '<a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="rId7"/><a:srcRect/>'
                   '<a:tile tx="0" ty="0" sx="100000" sy="100000" flip="none" algn="tl"/></a:blipFill><a:ln><a:noFill/></a:ln>')],
     [("rId7", "image", "../media/image1.png")], [], False),
    ("blank", [pic(17, "rId7", (INCH, INCH, 2 * INCH, INCH), descr="Cut").replace("<a:stretch>", '<a:srcRect l="10000" r="20000"/><a:stretch>')
               .replace("</a:xfrm></p:spPr>", '</a:xfrm><a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 12500"/></a:avLst></a:prstGeom></p:spPr>'),  # (rounded corners, 12 px)
               medium(18, "video", "rId20", "rId21", (4 * INCH, INCH, 4 * INCH, 2 * INCH)), medium(19, "audio", "rId22", "rId23", (INCH, 4 * INCH, INCH, INCH)),
               medium(20, "video", "rId24", "", (4 * INCH, 4 * INCH, 2 * INCH, INCH))],
     [("rId7", "image", "../media/image1.png"), ("rId20", "video", "../media/media1.mp4"), ("rId21", "media", "../media/media1.mp4"),
      ("rId22", "audio", "../media/media2.mp3"), ("rId23", "media", "../media/media2.mp3"), ("rId24", "video", "https://example.com/talk.mp4", True)], [], False,
     "", '<p:bg><p:bgPr>' + fill("112233") + '<a:effectLst/></p:bgPr></p:bg>'),
    ("blank", [frame(21, f"{DGM}", (INCH, INCH, 4 * INCH, 2 * INCH), f'<dgm:relIds xmlns:dgm="{DGM}" r:dm="rId30" r:lo="rId31" r:qs="rId32" r:cs="rId33"/>'),
               frame(22, "http://schemas.openxmlformats.org/drawingml/2006/chart", (INCH, 4 * INCH, 2 * INCH, INCH), '<c:chart xmlns:c="x" r:id="rId34"/>'),
               '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice Requires="cx1">'
               + frame(23, "http://schemas.microsoft.com/office/drawing/2014/chartex", (6 * INCH, INCH, 2 * INCH, INCH), "") + "</mc:Choice><mc:Fallback>"
               + pic(24, "rId8", (6 * INCH, INCH, 2 * INCH, INCH), descr="Chart picture") + "</mc:Fallback></mc:AlternateContent>",
               frame(25, f"{DGM}", (9 * INCH, 4 * INCH, 3 * INCH, INCH), f'<dgm:relIds xmlns:dgm="{DGM}" r:dm="rId35" r:lo="rId31" r:qs="rId32" r:cs="rId33"/>')],
     [("rId7", "image", "../media/image1.png"), ("rId8", "image", "../media/image2.png"), ("rId30", "diagramData", "../diagrams/data1.xml"),
      ("rId35", "diagramData", "../diagrams/data2.xml"), ("rId36", "diagramDrawing", "../diagrams/drawing2.xml")], [], False,
     "", '<p:bg><p:bgPr><a:blipFill><a:blip r:embed="rId7"/><a:stretch><a:fillRect/></a:stretch></a:blipFill><a:effectLst/></p:bgPr></p:bg>'),
    ("blank", [sp(40, None, (INCH, INCH, 4 * INCH, INCH), P(R("First click")), txbox=True), sp(41, None, (INCH, 2 * INCH, 4 * INCH, INCH), P(R("Second click")), txbox=True),
               sp(42, None, (INCH, 3 * INCH, 4 * INCH, INCH), P(R("With the slide")), txbox=True),
               sp(43, None, (6 * INCH, INCH, 4 * INCH, 2 * INCH), P(R("Shown first")) + P(R("Built one")) + P(R("Built two")), txbox=True)], [], [], False, TIMING),
]


def pptx(path, title="Robot fights", sections=(("Opening", 0, 2), ("Middle", 2, 6)), size=(12192000, 6858000), slides=None, extra=None, picture=RED, fonts=None):
    """The presentation above (or `slides`, with `extra` parts), as PowerPoint writes one (the parts it needs); `picture` the
    first picture's bytes; `fonts` the theme's (heading, body) for its Calibri Light and Calibri."""
    slides, parts = (slides, list(range(1, len(slides) + 1))) if slides else (SLIDES, PARTS)
    names = list(LAYOUTS)
    with zipfile.ZipFile(path, "w") as z:
        overrides = [("/ppt/presentation.xml", PML + "presentation.main+xml"), ("/ppt/slideMasters/slideMaster1.xml", PML + "slideMaster+xml"),
                     ("/ppt/theme/theme1.xml", "application/vnd.openxmlformats-officedocument.theme+xml"),
                     ("/docProps/core.xml", "application/vnd.openxmlformats-package.core-properties+xml")]
        overrides += [(f"/ppt/slideLayouts/slideLayout{i + 1}.xml", PML + "slideLayout+xml") for i in range(len(names))]
        overrides += [(f"/ppt/slides/slide{k}.xml", PML + "slide+xml") for k in parts] + [("/ppt/notesSlides/notesSlide1.xml", PML + "notesSlide+xml")]
        z.writestr("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                   '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
                   '<Default Extension="png" ContentType="image/png"/><Default Extension="mp4" ContentType="video/mp4"/><Default Extension="mp3" ContentType="audio/mpeg"/>'
                   + "".join(f'<Override PartName="{p}" ContentType="{t}"/>' for p, t in overrides) + "</Types>")
        z.writestr("_rels/.rels", rels(("rId1", "officeDocument", "ppt/presentation.xml")))
        z.writestr("docProps/core.xml", '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
                   f'xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>{title}</dc:title></cp:coreProperties>')
        listed = "".join(f'<p:sldId id="{256 + i}" r:id="rId{10 + i}"/>' for i in range(len(slides)))
        lst = "".join(f'<p14:section name="{n}" id="{{0000000{i}-0000-0000-0000-000000000000}}"><p14:sldIdLst>'
                      + "".join(f'<p14:sldId id="{256 + k}"/>' for k in range(a, b)) + "</p14:sldIdLst></p14:section>" for i, (n, a, b) in enumerate(sections))
        z.writestr("ppt/presentation.xml", f'<p:presentation {NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>'
                   f'<p:sldIdLst>{listed}</p:sldIdLst><p:sldSz cx="{size[0]}" cy="{size[1]}"/><p:notesSz cx="6858000" cy="9144000"/>'
                   '<p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main">'
                   f"{lst}</p14:sectionLst></p:ext></p:extLst></p:presentation>")
        z.writestr("ppt/_rels/presentation.xml.rels", rels(("rId1", "slideMaster", "slideMasters/slideMaster1.xml"), ("rId2", "theme", "theme/theme1.xml"),
                                                           *((f"rId{10 + i}", "slide", f"slides/slide{parts[i]}.xml") for i in range(len(slides)))))
        z.writestr("ppt/slideMasters/slideMaster1.xml", MASTER)
        z.writestr("ppt/slideMasters/_rels/slideMaster1.xml.rels", rels(*((f"rId{i + 1}", "slideLayout", f"../slideLayouts/slideLayout{i + 1}.xml") for i in range(len(names))),
                                                                        ("rId99", "theme", "../theme/theme1.xml")))
        z.writestr("ppt/theme/theme1.xml", THEME.replace('"Calibri Light"', f'"{fonts[0]}"').replace('"Calibri"', f'"{fonts[1]}"') if fonts else THEME)
        for i, name in enumerate(names):
            kind, shapes = LAYOUTS[name]
            z.writestr(f"ppt/slideLayouts/slideLayout{i + 1}.xml", f'<p:sldLayout {NS} type="{kind}">' + tree(*shapes) + "</p:sldLayout>")
            z.writestr(f"ppt/slideLayouts/_rels/slideLayout{i + 1}.xml.rels", rels(("rId1", "slideMaster", "../slideMasters/slideMaster1.xml")))
        z.writestr("ppt/media/image1.png", picture)
        z.writestr("ppt/media/image2.png", BLUE)
        for name, data in (extra or {}).items():
            z.writestr(name, data)
        for i, (layout, shapes, more, notes, hidden, *rest) in enumerate(slides):
            part, (timing, bg) = parts[i], (rest + ["", ""])[:2]
            z.writestr(f"ppt/slides/slide{part}.xml", f'<p:sld {NS}' + (' show="0"' if hidden else "") + ">" + tree(*shapes, bg=bg) + timing + "</p:sld>")
            items = [("rId1", "slideLayout", f"../slideLayouts/slideLayout{names.index(layout) + 1}.xml"), *more]
            items += [("rId4", "notesSlide", "../notesSlides/notesSlide1.xml")] if notes else []
            # (the jump in slide 3 names the picture slide's part: slide 4 of the presentation)
            items = [(a, b, f"slide{parts[3]}.xml" if b == "slide" else c, *d) for a, b, c, *d in items]
            z.writestr(f"ppt/slides/_rels/slide{part}.xml.rels", rels(*items))
            if notes:
                z.writestr("ppt/notesSlides/notesSlide1.xml", f"<p:notes {NS}>" + tree(sp(2, ("body", "1"), None, "".join(P(R(n)) for n in notes)),
                                                                                        sp(3, ("sldNum", "5"), None, P(R("2")))) + "</p:notes>")


# ---------------------------------------------------------------- as other apps write them
# "Copied" as LibreOffice and Google Slides write theirs: no placeholders, every slide's title, body, logo, footer and number
# text boxes of their own, the same at the same place on each.
COPIED = [("blank", [sp(2, None, (INCH // 2, INCH // 4, 11 * INCH, INCH), P(R(title, ' b="1" sz="4000"'))),
                     sp(3, None, (INCH // 2, 3 * INCH // 2, 11 * INCH, 4 * INCH), P(R(body, ' sz="2400"'))),
                     pic(4, "rId7", (12 * INCH, INCH // 4, INCH, INCH // 2), descr="Logo"),
                     sp(5, None, (INCH // 2, 69 * INCH // 10, 5 * INCH, 2 * INCH // 5), P(R("Signals, lecture 3", ' sz="1200"'))),
                     sp(6, None, (11 * INCH, 69 * INCH // 10, INCH, 2 * INCH // 5), P(R(str(n), ' sz="1200"')))], [("rId7", "image", "../media/image1.png")], [], False)
          for n, (title, body) in enumerate((("Sampling", "A signal in time"), ("The theorem", "Twice the highest frequency"),
                                             ("Aliasing", "Frequencies fold"), ("Summary", "Filter first")), 1)]
# "Office": what newer PowerPoint writes: its own equations (a14:m in mc:Choice, a picture of them in mc:Fallback), an online
# video (Insert → Online Video: videoFile linking YouTube's embed address), a sound that starts with the slide and loops.
OMML = 'xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"'
EMC = ('<a14:m><m:oMath><m:r><m:t>\U0001D438=\U0001D45A</m:t></m:r><m:sSup><m:e><m:r><m:t>\U0001D450</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup>'
       '</m:oMath></a14:m>')
HALF = '<a14:m><m:oMathPara><m:oMath><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath></m:oMathPara></a14:m>'
PLAYS = ('<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek">'
         '<p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst><p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/>'
         '<p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond></p:stCondLst><p:childTnLst><p:par><p:cTn id="4" fill="hold"><p:stCondLst><p:cond delay="0"/>'
         '</p:stCondLst><p:childTnLst><p:par><p:cTn id="5" presetID="1" presetClass="mediacall" presetSubtype="0" fill="hold" nodeType="afterEffect">'
         '<p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:cmd type="call" cmd="playFrom(0.0)"><p:cBhvr><p:cTn id="6" dur="2000" fill="hold"/>'
         '<p:tgtEl><p:spTgt spid="9"/></p:tgtEl></p:cBhvr></p:cmd></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>'
         '</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst>'
         '<p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq><p:audio><p:cMediaNode vol="80000"><p:cTn id="7" '
         'repeatCount="indefinite" fill="hold" display="0"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="9"/></p:tgtEl>'
         '</p:cMediaNode></p:audio></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>')
OFFICE = [("obj", [sp(2, ("title", None), None, P(R("Maths and media"))),
                   f'<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice {OMML} Requires="a14">'
                   + sp(3, (None, "1"), None, P(R("Energy "), EMC, R(" holds.")) + P(HALF)) + "</mc:Choice><mc:Fallback>"
                   + sp(3, (None, "1"), None, P(R("A picture of the equations"))) + "</mc:Fallback></mc:AlternateContent>",
                   medium(8, "video", "rId20", "", (6 * INCH, 4 * INCH, 4 * INCH, 2 * INCH)), medium(9, "audio", "rId22", "rId23", (INCH, 5 * INCH, INCH, INCH))],
           [("rId7", "image", "../media/image1.png"), ("rId20", "video", "https://www.youtube.com/embed/dQw4w9WgXcQ?start=30", True),
            ("rId22", "audio", "../media/media2.mp3"), ("rId23", "media", "../media/media2.mp3")], [], False, PLAYS)]


# "Lettered": a theme in Cambria (headings) and Arial (text); runs in the heading's font (+mj-lt), in a font of their own
# (Comic Neue, which no computer here is expected to have) and in Courier New (code).
LETTERED = [("obj", [sp(2, ("title", None), None, P(R("Fonts of a file"))),
                     sp(3, (None, "1"), None, P(R("Plain words in the text's font")) + P(R("Words in the heading's font", "", '<a:latin typeface="+mj-lt"/>'))
                        + P(R("Words in a font of their own", "", '<a:latin typeface="Comic Neue"/>')) + P(R("print(42)", "", '<a:latin typeface="Courier New"/>')))],
             [], [], False)]


def lettered(path, fonts=("Cambria", "Arial")):
    return pptx(path, title="Lettered", sections=(), slides=LETTERED, fonts=fonts)


def robots(path, **options):
    return pptx(path, **options)


def copied(path):
    return pptx(path, title="Copied", sections=(), slides=COPIED)


def office(path):
    return pptx(path, title="Office", sections=(), slides=OFFICE, extra={"ppt/media/media2.mp3": AUDIO})


def interactive(spid, *clicks):
    """PowerPoint's trigger (Animations → Trigger → On Click of): an interactive sequence of its own, started by a click
    on the shape `spid`, each of `clicks` (click()) one click on it, in order."""
    on = f'<p:cond evt="onClick" delay="0"><p:tgtEl><p:spTgt spid="{spid}"/></p:tgtEl></p:cond>'
    return (f'<p:seq concurrent="1" nextAc="seek"><p:cTn id="30" restart="whenNotActive" fill="hold" evtFilter="cancelBubble" nodeType="interactiveSeq">'
            f'<p:stCondLst>{on}</p:stCondLst><p:endSync evt="end" delay="0"><p:rtn val="all"/></p:endSync><p:childTnLst>{"".join(clicks)}</p:childTnLst></p:cTn>'
            f'<p:nextCondLst>{on}</p:nextCondLst></p:seq>')


def timing(main, *more):
    """A slide's timing: its main sequence's clicks (None: no main sequence) and other sequences beside it."""
    seq = ('<p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>' + "".join(main)
           + "</p:childTnLst></p:cTn></p:seq>") if main is not None else ""
    return ('<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>' + seq + "".join(more)
            + "</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>")


# "Triggers": PowerPoint's triggers and emphasis effects. Slide 1: two clicks (the second with a Spin, an emphasis), and a
# button whose clicks show two answers in turn (an interactive sequence), apart from the clicks. Slide 2: only a trigger
# (no main sequence), and a Teeter and a Transparency (other emphasis presets) on its own clicks.
TRIGGERS = [("blank", [sp(50, None, (INCH, INCH, 4 * INCH, INCH), P(R("Step one")), txbox=True), sp(51, None, (INCH, 2 * INCH, 4 * INCH, INCH), P(R("Step two")), txbox=True),
                       shp(52, "rect", (7 * INCH, INCH, 3 * INCH, INCH), fill("4472C4"), P(R("Press me"))),
                       sp(53, None, (7 * INCH, 3 * INCH, 4 * INCH, INCH), P(R("Answer A")), txbox=True), sp(54, None, (7 * INCH, 4 * INCH, 4 * INCH, INCH), P(R("Answer B")), txbox=True),
                       sp(55, None, (INCH, 4 * INCH, 4 * INCH, INCH), P(R("Spun")), txbox=True)], [], [], False,
             timing([click(("50", "entr", "1")), click(("51", "entr", "1"), ("55", "emph", "8"))], interactive("52", click(("53", "entr", "1")), click(("54", "entr", "1"))))),
            ("blank", [shp(60, "rect", (7 * INCH, INCH, 3 * INCH, INCH), fill("4472C4"), P(R("Press here"))),
                       sp(61, None, (INCH, INCH, 4 * INCH, INCH), P(R("Hidden then shown")), txbox=True)], [], [], False,
             timing(None, interactive("60", click(("61", "entr", "1"))))),
            ("blank", [sp(70, None, (INCH, INCH, 4 * INCH, INCH), P(R("Teetered")), txbox=True), sp(71, None, (INCH, 2 * INCH, 4 * INCH, INCH), P(R("Faded a bit")), txbox=True)],
             [], [], False, timing([click(("70", "emph", "32")), click(("71", "emph", "9"))]))]


def triggers(path):
    return pptx(path, title="Triggers", sections=(), slides=TRIGGERS)


def noise(width, height, seed=1):
    """A PNG of coloured noise (it does not compress): a picture whose size shows when it is copied."""
    import random
    import struct
    import zlib
    chunk = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)  # noqa: E731
    bits = random.Random(seed).randbytes(width * height * 3)
    rows = b"".join(b"\x00" + bits[y * width * 3:(y + 1) * width * 3] for y in range(height))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


# "Twice": one picture (the same part of the file) on two slides, as a logo or a photo used again is.
TWICE = [("blank", [sp(2, None, (INCH, INCH // 2, 8 * INCH, INCH), P(R(words)), txbox=True), pic(3, "rId7", (INCH, 2 * INCH, 4 * INCH, 3 * INCH), descr="Noise")],
          [("rId7", "image", "../media/image1.png")], [], False) for words in ("The picture", "The picture again")]


def twice(path):
    return pptx(path, title="Twice", sections=(), slides=TWICE, picture=noise(160, 120))


def things(path, picture=RED):
    return pptx(path, title="Things", sections=(), slides=BSLIDES, picture=picture, extra={"ppt/media/media1.mp4": VIDEO, "ppt/media/media2.mp3": AUDIO, "ppt/diagrams/data1.xml": DIAGRAM,
                                                                                            "ppt/diagrams/data2.xml": DIAGRAM2, "ppt/diagrams/drawing2.xml": DRAWING})
