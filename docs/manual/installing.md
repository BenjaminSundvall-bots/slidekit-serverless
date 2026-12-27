# Installing

Part of [the manual](README.md).

There is nothing to install. Open <https://benjaminsundvall-bots.github.io/slidekit-serverless/> in a browser, on a computer, a tablet or a phone. The first
visit fetches the tool; after that the page opens with no internet.

The first time, the library page welcomes you and offers to make your library, with the two examples below in it.
A library is kept in the browser, on that device: clearing the site's data removes it, so a library you care about
should sync. **History → Sync address** names a GitHub repository of your own and **GitHub token** takes a token
that may write to it; from then on every version is sent there, and another device that adds the same library
(the library's name on the library page → Add a library…) gets the same slides. The token is kept on the device
and goes to another one by a QR code or a link (Use on another device…).

Every version of every slide is kept, as git commits, without git installed: the tool has its own.

Three things the page does not do yet. It makes no PDF: export the presentation and print the exported file from
the browser. It has no Chat panel. And it does not open PowerPoint or Beamer files: that is a command, on a library
that is a folder on a computer (a clone of the library's repository), with Python 3.10 or later and nothing else:

```
./convert DIR import talk.pptx | talk.tex     a presentation in the library DIR from a PowerPoint or Beamer file
./convert DIR export NAME --pptx | --beamer   a presentation of that library as a PowerPoint file or a Beamer .tex
```

The local install (`./install`, `./run`, `./uninstall`, the `slide-deck` command, the launcher window, the .deb and
Arch packages) was removed on 2026-12-26.

For developers: the same pages run from a clone with `node tests/server/static.mjs 8790 /tool/`, at
<http://127.0.0.1:8790/tool/>. The tool is developed and checked in Chromium on Linux; Firefox and Safari are
untried so far.
