"""The presentation "kinds": a slide of every kind the converters meet (a title, runs and lists with a citation and
an item on a click, things placed by hand with pictures of four kinds, shapes (two with a colour gradient, a freeform of curves), shadows and soft edges on a shape, a picture and a text box, a shape filled with a picture, a group with a group
inside it and a line attached at both ends, a padded text box, a table with merged cells, column widths and a cell's border (all round, and per side), a shared column, maths with a
click (equations of many kinds, one PowerPoint's equations cannot hold), a video with its poster and a sound that plays with the slide and again, an own background, a picture under a heading, a hidden slide), with its
files and the presentation's references.bib.
Shared by convert-out-check, beamer-out-check and roundtrip-check: import it after the check has pointed the
tool at its scratch folders (it imports fixture, and so deck). A check may add slides to SLIDES and FILES
before write().
"""
import base64
import json
import os
import re

import fixture

PNG = fixture.png(40, 20, (200, 30, 30))
GIF = base64.b64decode("R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==")
WEBP = base64.b64decode("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==")
SVG = b'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#3a6"/></svg>'

SLIDES = {
    "kinds/opening": '<section id="kinds-open" class="title" data-layout="title 6f68">\n'
                     '  <div data-area="1">\n'
                     '    <div class="el el-text"><h1>Every kind</h1></div>\n'
                     '  </div>\n'
                     '  <div data-area="2">\n'
                     '    <div class="el el-text"><p>A check of the export</p></div>\n'
                     '  </div>\n'
                     '</section>\n',
    "kinds/runs": '<section id="kinds-runs" data-layout="plain 7e55">\n'
                  '  <div data-area="1">\n'
                  '    <div class="el el-text"><h2>Runs and lists</h2></div>\n'
                  '  </div>\n'
                  '  <div data-area="2">\n'
                  '    <div class="el el-text"><p><b>bold</b> <i>it</i> <u>under</u> <s>gone</s> <span class="tone-accent">accent</span> <span style="color: #ff0000">red</span> <span style="text-transform: uppercase">loud</span> <mark>marked</mark> <mark class="mark-ok">ok</mark> <span class="size-l">big</span> H<sub>2</sub>O x<sup>2</sup> <code>code()</code> <a href="https://example.org/">a link</a> <a href="#kinds-table">to the table</a> (slide <a href="#kinds-table" data-show="number">9</a>) <cite data-ref="shannon1948" data-page="379"></cite></p></div>\n'
                  '    <div class="el el-text">\n'
                  '      <ul>\n'
                  '        <li>One\n'
                  '          <ul style="list-style-type:\'■ \'">\n'
                  '            <li>One and a half</li>\n'
                  '          </ul>\n'
                  '        </li>\n'
                  '        <li class="fragment">Two</li>\n'
                  '        <li style="list-style-type:none">Aside</li>\n'
                  '      </ul>\n'
                  '    </div>\n'
                  '    <div class="el el-text">\n'
                  '      <ol start="3" type="a">\n'
                  '        <li>Third</li>\n'
                  '      </ol>\n'
                  '    </div>\n'
                  '    <div class="el el-text"><p style="text-align: center; line-height: 1.5; margin-top: 24px; margin-bottom: 6px; margin-left: 20px; text-indent: 30px">Centred</p></div>\n'
                  '  </div>\n'
                  '  <aside class="lecture-notes">\n'
                  '    <p>For readers.</p>\n'
                  '  </aside>\n'
                  '  <aside class="notes">\n'
                  '    <p>Say this.</p>\n'
                  '  </aside>\n'
                  '</section>\n',
    "kinds/hand": '<section id="kinds-hand" data-layout="plain 7e55">\n'
                  '  <div data-area="1">\n'
                  '    <div class="el el-text"><h2>By hand</h2></div>\n'
                  '  </div>\n'
                  '  <div data-area="2">\n'
                  '    <div class="el el-contents" data-contents="current"></div>\n'
                  '  </div>\n'
                  '  <div class="el el-text" id="kinds-hand--2" data-valign="middle" data-fill="panel" data-pad="l" data-fit="shrink" data-shadow="0 4 12 #000000 35%" style="position:absolute; left:100px; top:200px; width:300px; height:150px">\n'
                  '    <p>In a box</p>\n'
                  '  </div>\n'
                  '  <div class="el el-picture" data-radius="30" data-shadow="6 6 0 muted" data-soft-edge="8" style="position:absolute; left:500px; top:200px; width:200px"><img src="red.png" alt="A red bar"></div>\n'
                  '  <div class="el el-picture" style="position:absolute; left:720px; top:200px; width:20px; height:20px"><img src="dot.gif" alt=""></div>\n'
                  '  <div class="el el-picture" style="position:absolute; left:760px; top:200px; width:20px; height:20px"><img src="dot.webp" alt=""></div>\n'
                  '  <div class="el el-picture" style="position:absolute; left:800px; top:200px; width:200px"><img src="green.svg" alt=""></div>\n'
                  '  <div class="el el-picture" data-radius="0" style="position:absolute; left:1050px; top:560px; width:100px; height:100px"><img src="red.png" alt="cut" style="object-view-box: inset(10% 20% 30% 40%)"></div>\n'
                  '  <div class="el el-shape" id="kinds-hand--1" style="position:absolute; left:100px; top:400px; width:100px; height:100px; rotate: 30deg"><svg class="shape" data-shape="star" data-fill="accent" aria-hidden="true"></svg></div>\n'
                  '  <div class="el el-shape" style="position:absolute; left:220px; top:400px; width:100px; height:100px"><svg class="shape" data-shape="heart" data-fill="#ff8800" data-gradient="135deg, #ff8800 0%, accent 60%, #ffffff 100%" data-stroke="none" data-shadow="2 3 4 #000000 50%" data-text="Love" aria-hidden="true"></svg></div>\n'
                  '  <div class="el el-shape" style="position:absolute; left:340px; top:400px; width:100px; height:100px"><svg class="shape" data-shape="callout" data-weight="normal" data-size="16" data-text="Say &lt;b&gt;this&lt;/b&gt; &lt;i&gt;now&lt;/i&gt;|&lt;span class=&quot;tone-alert&quot;&gt;red&lt;/span&gt; &lt;a href=&quot;https://example.org&quot;&gt;link&lt;/a&gt;" aria-hidden="true"></svg></div>\n'
                  '  <div class="el el-shape" style="position:absolute; left:460px; top:540px; width:100px; height:80px"><svg class="shape" data-shape="path" data-path="M 0 1 C 0.2 0 0.4 0 0.5 0.5 Q 0.7 1 1 0 L 1 1 Z" data-fill="alert" aria-hidden="true"></svg></div>\n'
                  '  <div class="el el-shape" style="position:absolute; left:460px; top:400px; width:100px; height:100px"><svg class="shape" data-shape="squiggle" aria-hidden="true"></svg></div>\n'
                  '  <div class="el el-line" style="position:absolute; left:600px; top:440px; width:200px; height:24px"><svg class="shape" data-shape="arrow-line" data-stroke="alert" data-width="4" data-from="1,0.5" data-to="0,0.5" aria-hidden="true"></svg></div>\n'
                  '  <div class="el el-line" style="position:absolute; left:820px; top:400px; width:100px; height:100px"><svg class="shape" data-shape="elbow" data-from="0,0" data-to="1,1" data-from-on="kinds-hand--1:right" data-to-on="kinds-hand--2:bottom" aria-hidden="true"></svg></div>\n'
                  '  <div class="el el-group" style="position:absolute; left:950px; top:400px; width:200px; height:100px">\n'
                  '    <div class="el el-shape" style="position:absolute; left:10px; top:10px; width:50px; height:50px"><svg class="shape" data-shape="rect" data-picture="url(red.png)" aria-hidden="true"></svg></div>\n'
                  '    <div class="el el-group" style="position:absolute; left:100px; top:40px; width:90px; height:50px">\n'
                  '      <div class="el el-shape" style="position:absolute; left:0px; top:0px; width:50px; height:50px"><svg class="shape" data-shape="ellipse" data-fill="ok" data-gradient="radial, ok 0%, background 100%" data-soft-edge="6" aria-hidden="true"></svg></div>\n'
                  '      <div class="el el-shape" style="position:absolute; left:60px; top:20px; width:30px; height:30px"><svg class="shape" data-shape="triangle" aria-hidden="true"></svg></div>\n'
                  '    </div>\n'
                  '  </div>\n'
                  '</section>\n',
    "kinds/table": '<section id="kinds-table" data-layout="plain 7e55">\n'
                   '  <div data-area="1">\n'
                   '    <div class="el el-text"><h2>A table</h2></div>\n'
                   '  </div>\n'
                   '  <div data-area="2">\n'
                   '    <div class="el el-table">\n'
                   '      <table class="deck-table plain-rows">\n'
                   '        <colgroup>\n'
                   '          <col style="width:50%">\n'
                   '          <col style="width:25%">\n'
                   '          <col style="width:25%">\n'
                   '        </colgroup>\n'
                   '        <thead>\n'
                   '          <tr>\n'
                   '            <th colspan="2">Wide</th>\n'
                   '            <th>C</th>\n'
                   '          </tr>\n'
                   '        </thead>\n'
                   '        <tbody>\n'
                   '          <tr>\n'
                   '            <td rowspan="2">Tall</td>\n'
                   '            <td style="border:2px dashed var(--accent)">b2</td>\n'
                   '            <td style="border-top:3px solid #ff0000; border-bottom:1px dotted var(--muted)">c2</td>\n'
                   '          </tr>\n'
                   '          <tr>\n'
                   '            <td>b3</td>\n'
                   '            <td>c3</td>\n'
                   '          </tr>\n'
                   '        </tbody>\n'
                   '      </table>\n'
                   '    </div>\n'
                   '  </div>\n'
                   '</section>\n',
    "kinds/columns": '<section id="kinds-cols" class="two-col" data-layout="two-col c888">\n'
                     '  <div data-area="1">\n'
                     '    <div class="el el-text"><h2>Shared column</h2></div>\n'
                     '  </div>\n'
                     '  <div data-area="2">\n'
                     '    <div class="el el-text"><p>Words first</p></div>\n'
                     '    <div class="el el-picture"><img src="red.png" alt=""></div>\n'
                     '  </div>\n'
                     '  <div data-area="3">\n'
                     '    <div class="el el-code"><pre><code class="language-python">print("hi")</code></pre></div>\n'
                     '    <div class="el el-text" data-block="alert">\n'
                     '      <p>Mind</p>\n'
                     '      <p>The gap</p>\n'
                     '    </div>\n'
                     '  </div>\n'
                     '</section>\n',
    "kinds/maths": '<section id="kinds-maths" data-layout="plain 7e55">\n'
                   '  <div data-area="1">\n'
                   '    <div class="el el-text"><h2>Maths</h2></div>\n'
                   '  </div>\n'
                   '  <div data-area="2">\n'
                   '    <div class="el el-text"><p>Inline \\( a^2 \\) here.</p></div>\n'
                   '    <div class="el el-text"><p>\\[ E = mc^2 \\]</p></div>\n'
                   '    <div class="el el-text fragment"><p>Later</p></div>\n'
                   '    <div class="el el-text"><p>Half \\( \\frac{1}{2} + \\sqrt[3]{x_i} \\) and \\( \\sum_{i=1}^{n} i^2 \\le \\int_0^1 f(x)\\,dx \\)</p></div>\n'
                   '    <div class="el el-text"><p>\\[ \\lim_{x \\to 0} \\frac{\\sin x}{x} = 1 \\]</p></div>\n'
                   '    <div class="el el-text"><p>\\[ \\begin{pmatrix} \\alpha & \\hat{b} \\\\ \\mathbf{c} & \\left( d \\right) \\end{pmatrix} \\]</p></div>\n'
                   '    <div class="el el-text"><p>Not yet: \\( a \\xrightarrow{f} b \\)</p></div>\n'
                   '  </div>\n'
                   '</section>\n',
    "kinds/media": '<section id="kinds-media">\n'
                   '  <div class="el el-text"><h2>Media</h2></div>\n'
                   '  <div class="el el-video" style="position:absolute; left:166px; top:124px; width:948px; height:470px"><video data-src="clip.mp4" poster="still.png" controls></video></div>\n'
                   '  <div class="el el-audio" style="position:absolute; left:100px; top:600px; width:300px; height:60px"><audio src="sound.mp3" controls data-autoplay loop></audio></div>\n'
                   '</section>\n',
    "kinds/back": '<section id="kinds-back" data-background-color="#0b3954" data-footer="none">\n  <div class="el el-text"><h2>Own background</h2></div>\n</section>\n',
    "kinds/full": '<section id="kinds-full" class="bg-dark" data-header="none" data-background-image="red.png" data-background-opacity="0.8">\n  <div class="el el-text" style="position:absolute; left:80px; top:593px; width:1120px"><h2>Over the picture</h2></div>\n</section>\n',
    "kinds/hidden": '<section id="kinds-hidden">\n  <div class="el el-text"><h2>Kept in reserve</h2></div>\n</section>\n',
}
COMMENTS = {"comments": [  # (one on the text box, an instruction done; one on a place of the slide, with a mark)
    {"id": "c1", "on": "kinds-hand--2", "text": "Make this bigger", "kind": "todo", "resolved": True, "answer": "Done: 24 px", "by": "Ada", "made": "2026-12-01T10:00:00Z"},
    {"id": "c2", "area": [600, 100, 80, 40], "marks": [{"kind": "box", "points": [[600, 100], [680, 140]]}], "text": "Room for a logo?", "made": "2026-12-02T09:30:00Z"}]}
FILES = {"kinds/hand": {"red.png": PNG, "dot.gif": GIF, "dot.webp": WEBP, "green.svg": SVG, "comments.json": json.dumps(COMMENTS, indent=2).encode()}, "kinds/columns": {"red.png": PNG},
         "kinds/full": {"red.png": PNG}, "kinds/media": {"clip.mp4": b"\x00\x00\x00\x18ftypmp42", "sound.mp3": b"ID3", "still.png": fixture.png(32, 18, (30, 90, 200))}}
BIB = "@article{shannon1948,\n  author = {Shannon, Claude E.},\n  title = {A Mathematical Theory of Communication},\n  journal = {Bell System Technical Journal},\n  year = {1948}\n}\n"
OUTLINE = [{"slide": "kinds-open"}, {"section": "Text", "items": [{"slide": "kinds-runs"}, {"section": "Inner", "items": [{"slide": "kinds-hand"}]}]},
           {"slide": "kinds-table"}, {"slide": "kinds-cols"}, {"slide": "kinds-maths"}, {"slide": "kinds-media"}, {"slide": "kinds-back"},
           {"slide": "kinds-full"}, {"slide": "kinds-hidden", "hidden": True}]


def write(work, outline=None):
    """The slides and their files into the library `work`, presentations/kinds/presentation.json and its references.bib.
    Each slide in the folder of its id, <topic>/<id> (format 2.0); SLIDES and FILES name them by <topic>/<word>."""
    for key, text in SLIDES.items():
        folder = key.rsplit("/", 1)[0] + "/" + re.search(r'<section\b[^>]*\bid="([^"]+)"', text).group(1)
        os.makedirs(os.path.join(work, "slides", folder))
        with open(os.path.join(work, "slides", folder, "slide.html"), "w", encoding="utf-8") as f:
            f.write(text)
        for name, data in FILES.get(key, {}).items():
            with open(os.path.join(work, "slides", folder, name), "wb") as f:
                f.write(data)
    os.makedirs(os.path.join(work, "presentations", "kinds"))
    with open(os.path.join(work, "presentations", "kinds", "presentation.json"), "w", encoding="utf-8") as f:
        json.dump({"id": "kinds-talk", "title": "Kinds", "theme": {"name": "generic"}, "footer": {"left": "{title}"}, "references": {"style": "numeric", "show": "none"},
                   "outline": outline or OUTLINE}, f)
    with open(os.path.join(work, "presentations", "kinds", "references.bib"), "w", encoding="utf-8") as f:
        f.write(BIB)
