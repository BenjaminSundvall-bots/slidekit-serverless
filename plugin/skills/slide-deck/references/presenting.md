# Making a talk engaging

Read this before writing or reshaping a talk. It holds what building real talks (the slide-deck pitch
first) has taught, and it grows: add a lesson here when a new one is learned, with a line on why.
How a single slide is written (markup, tokens, notes syntax) is in writing-slides.md; this file is
about the talk as a whole and what the audience goes through.

## The story

- **One red thread, in four parts: problem → solution → how it works → get started.** The audience
  has to feel the problem before a solution means anything, and "how it works" is only interesting
  once they want the thing, so install steps and commands come last. Each slide answers the
  question the one before it raised; a slide that answers none is cut or moved to the appendix.
- **Open on one concrete annoyance, in the first person** ("I had the same slide in five files"),
  then widen ("other things I'd learned to live with"). People recognise their own files in one
  real case; a general claim about slide tools does not land.
- **One list of principles, shown once, then referred to by number.** Later slides carry a small
  numbered badge in a fixed corner, which ties each feature to a reason without a sentence of text.
- **The closing slide comes once, at the very end.** A run that stops earlier ends on the last slide
  of its part, with the closing words in that slide's speaker notes. Repeating the closing slide
  after each part made the talk feel like it kept ending.
- **Everything optional goes after the end**, in its own section that says it is optional. A how-to
  after the pitch can be slow and complete because nobody has to sit through it.
- **Worry, then relief**: show the trade-off people fear ("plain files, so do I have to write
  HTML?", "offline, so how do I share?"), let it land, then show it is handled.
  - Raise the objection yourself, on the slide and in their words (a speech bubble: "But I still
    want to place things myself…"), and make the next slide's heading the answer. An objection left
    with the audience makes them stop listening; one named and answered makes them trust the next
    claim.
  - Give the worry its own press with a `[pause]` before it and the slide change right after: the
    relief needs the beat before it.
  - Use it only where the relief is real. Where the answer is "not yet", say so and stamp it; a
    worry answered with a promise is worse than no answer.
- **A pattern break every few minutes**: a live checklist, a behind-the-curtain moment (the plain
  file behind a slide, the tool changing it live), a question to the room. Something on screen
  should change every 20–30 seconds, as short videos are paced: a step, a new picture, a new slide.

## Staged lengths

- **Build one talk that can stop after about 1, 3 or 5 minutes** and still be whole. Each stage ends
  on a slide that works as a last slide (a result, a picture of the whole, a one-line promise), so a
  short slot means stopping early or hiding the later stages, not rewriting.
- **Write the leave time into every slide's speaker notes** ("Leave at 2:20") and count it: spoken
  words at the speaker's pace (the pitch counts 165 words a minute) plus the pauses. When a slide is
  added the count shows what has to give.
- **A new slide costs about 10 seconds, so pay for it**: shorten the spoken lines of its neighbours,
  or move a sentence into the slide notes. Adding slides without trimming is how a 3-minute version
  becomes 4.
- **Say what each hidden slide costs** in its own notes ("about 15 seconds, so every later time runs
  15 seconds late"), so the speaker can decide in the room.

## The slides

- **Pictures over text**, but every slide must explain itself to someone reading it alone, later,
  without the speaker: a heading that states the point as a sentence ("Find any old slide by typing
  a few letters"), labels on the parts of a diagram, and one short line under a screenshot saying
  what to look at. A bare screenshot under a one-word title fails this.
- **Real screenshots only**, taken from the running tool on a throwaway copy of the data and retaken
  when the tool changes. A mock-up of an interface is a claim that it exists.
- **Diagrams drawn with the tool's own shapes**: they take the theme's colours, stay editable, and
  show that the tool can do it.
- **Same picture, changed state**: the problem slide and the solution slide use the same boxes and
  labels, so the audience sees the difference without being told.
- **One number, big, with its unit and what it measures** ("8 ms to search 1,461 slides"), and in
  the notes how and when it was measured. Re-measure before each showing: last month's number is
  the easiest claim to get wrong.
- **Steps only where the order matters**: a fragment is worth a press when the second thing answers
  the first. Otherwise show the slide whole.

## Language

- **Say it as you would to a colleague**: short sentences with a subject and a verb, "it saves by
  itself", not "seamless autosave". No slogans, no filler, no marketing words; cut any sentence that
  could be on anybody's slide about anything. If a line needs the speaker to make sense, rewrite it.
- **The audience's own words** for their problem, and the names they know from their tools
  (PowerPoint's "Reuse slides", Google's "linked slides").
- **Be exact about the competition.** "PowerPoint can't do LaTeX" was wrong (its equation editor
  takes LaTeX) and had to come out; the real difference was that the maths also works offline, in
  the handout and as plain text in the file. One wrong claim about a tool the audience uses daily
  costs the trust the rest of the talk needs.
- **Say where the others are better.** A comparison with rows where this tool loses, and "if you need
  those, stay where you are", made the rows where it wins believable.

## What isn't built

- **One marker for everything unreleased, the same everywhere**: a "coming soon" stamp (the pitch's
  is a slightly rotated red rubber stamp drawn with shapes) in the top right corner when the whole
  slide is about a planned feature, on the corner of the part when only a part is. Explain it the
  first time it shows and in the title slide's notes, so no one leaves believing it exists today.
- **Stamp the picture and say it in words too** ("Not built yet. Today you type a reference by
  hand"), with what people do today instead.
- **Check every claim against the code before each showing**, not against the roadmap or memory. One
  such pass found an export time grown from 0.1 to 6 seconds, a "two tabs" page that had four, and
  alignment aids described as better than they were. Numbers come from a real run, with where they
  came from in the notes.
- **A drawing of a plan is fine if it is stamped and looks like a drawing**; a screenshot-like mock-up
  of a planned interface is not.

## The speaker's side

- **A cue at every press**: `[step]` at each press that shows a fragment, `[next]` where the slide
  changes, `[pause]` where something should land. The Teleprompter follows them, and so can someone
  rehearsing. `[step auto]` is a press the Teleprompter does itself as it scrolls past, for a step
  that should land on a word without the speaker reaching for the clicker.
- **Three kinds of line in the speaker notes, visibly different**: what to say (plain), what to do
  (italic: "press C and circle the clock") and what to answer ("If asked …"). The "If asked" lines
  are where honest limits go without costing stage time.
- **Stopping words at each stage's end**, written out, so stopping early sounds planned.
- **Room choices before the talk, in the title slide's notes**: how long, who is in the room, which
  hidden slides to show and what each costs.

## Slide notes

- **They complement the slide, never repeat it**: the slide has the picture and one line; the notes
  have the reasons, how a number was measured, the keys and menu names, what is missing and planned.
- **Written for a phone**: the point first, short paragraphs, a bold lead-in for each, no "as you can
  see" (the reader may not be looking at the slide).
- **Every limit goes in them**, under a plain label ("What doesn't work", "Not built yet").

## The room

- **A read-along QR code early**, on its own slide, big, with the address written under it for when a
  scan fails. It opens the talk in Read (or Follow the lecture) on people's phones.
- **A small copy of it in a fixed corner of every slide** (the footer, through the theme's logo), so
  latecomers can join. It must still decode: 3 slide pixels per module was the smallest size a
  decoder read from a 1280×720 picture of the slide.
- **Welcome the person who scanned**: the top of that slide's slide notes says what the page is,
  how to move around, that the notes box is theirs alone, and where to find the tool. They arrive
  mid-talk with no context.
- **The address on every slide** (the footer), so any slide can be the last one.
- **Slides for one audience are hidden by default** and shown per room (shown and hidden for one run
  in the Presenter view, or `"hidden": true` in the outline): the default is the talk for anyone.
  Such a slide states that audience's pain, not the cure; the cure comes in the solution part, for
  everybody, or the audience slide becomes a second pitch inside the first.
- **A named person only with their say-so.** A tester's story is worth a slide, hidden by default,
  told without the name and worded so it claims no more than happened.

## Before you say it is done

- Draw every changed slide with all its steps shown (`./slide shot --final`) and look at it.
- Walk the talk at each stage's end: does each still stand as a finish, and does the time count hold?
- Read every slide alone, with no notes: does it make sense?
- Read the notes on a phone-width screen: does every press have its cue, and do the slide notes add
  something the slide does not say?
- Search the talk for unreleased features: is each one stamped "coming soon"?
- Scan the QR codes from the drawn slide, not from the file.
- Run `./slide validate` and `./slide check <presentation>`.
