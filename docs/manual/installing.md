# Installing

Part of [the manual](README.md).

There is nothing to install. Open <https://benjaminsundvall-bots.github.io/slidekit-serverless/> in a browser, on a computer, a tablet or a phone. The first
visit fetches the tool; after that the page opens with no internet.

The first time, the library page welcomes you and offers to make your library, with the two examples below in it.
A library is kept in the browser, on that device: clearing the site's data removes it, so a library you care about
should be backed up. On the library page, under the tabs, the line "On this device only · **Back up to GitHub…**"
opens a short dialog (the editor's cloud and the History panel open the same one):

1. **Sign in with GitHub.** GitHub asks you to sign in and which repositories the tool may use.
2. **Choose where to keep it.** With no repository yet: Create a repository on GitHub (the page comes filled in,
   private), then Choose it on GitHub, where you pick that one repository. With one repository it is used at once;
   with several you choose from a list.
3. The library is sent, and the line says "Backed up to you/slides · just now". From then on every version is sent
   by itself.

On another device, open the page, choose **I already have a library on GitHub**, sign in, and pick the repository.
Signing out (History → More) removes the access from that device only.

**Use a key instead** is the other way, with nothing between you and GitHub: make a repository, make a key on GitHub
that may write to it (GitHub calls it a fine-grained token; the dialog's link fills the page in), and paste it. The key
is kept on the device and goes to another one by a QR code or a link (History → More → Use on another device…). It is
the only way where the tool is hosted by someone who has not set up the sign-in (`worker/README.md`).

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
