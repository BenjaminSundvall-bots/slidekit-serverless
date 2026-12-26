# How fast and how light: slide-deck 0.5.0

slide-deck 0.5.0, commit 7579b4b. Bench 1, data 2, 2026-12-11 14:55:42+01:00.  
Browser: chromium 156.0.8078.4. System: Linux 7.3.6-3-cachyos, Intel(R) Core(TM) Ultra 7 356H, 16 cores, 16.3 GB memory.

> Each version was given the same slides in the form it reads, the earlier in format 1, this one in format 2.0: their files differ by the wrappers, and the change includes what those cost.

## Opening

From asking for a page until it can be used.

| What | Data | Before | After | Change | In words |
|---|---|---:|---:|---|---|
| Library page ready | one | 47 ms | 48 ms | same | instant |
| Editor ready | one | 156 ms | 154 ms | same | instant |
| Read ready (live) | one | 85 ms | 85 ms | same | instant |
| Editor ready | talk | 221 ms | 243 ms | same | smooth |
| Read ready (live) | talk | 136 ms | 146 ms | same | instant |
| Read ready, the exported file from disk | talk | 148 ms | 153 ms | same | instant |
| Making the export (./slide export, no browser) | talk | 158 ms | 169 ms | same | instant |
| Editor ready | long | 554 ms | 614 ms | same | noticeable |
| Read ready (live) | long | 440 ms | 443 ms | same | smooth |
| Read ready, the exported file from disk | long | 442 ms | 448 ms | same | smooth |
| Making the export (./slide export, no browser) | long | 212 ms | 232 ms | same | smooth |
| Library page ready | library | 84 ms | 86 ms | same | instant |

## Working

From a key or a click until the answer is drawn.

| What | Data | Before | After | Change | In words |
|---|---|---:|---:|---|---|
| Presenting: next slide | talk | 30 ms | 30 ms | same | instant |
| Editor: another slide, click to drawn | talk | 26 ms | 27 ms | same | instant |
| Editor: a letter typed to drawn | talk | 30 ms | 30 ms | same | instant |
| Saving a slide: sent to the server's answer | talk | 23 ms | 22 ms | same | instant |
| Presenting: next slide | long | 31 ms | 31 ms | same | instant |
| Editor: another slide, click to drawn | long | 86 ms | 97 ms | 12 % slower | smooth |
| Editor: a letter typed to drawn | long | 30 ms | 30 ms | same | instant |
| Saving a slide: sent to the server's answer | long | 29 ms | 28 ms | same | instant |
| Library page: a letter in the search to the list drawn | library | 130 ms | 130 ms | same | noticeable |
| Reuse slides: a letter to the list drawn | library | 30 ms | 30 ms | same | instant |

## Memory

What a page holds after a garbage collection.

| What | Data | Before | After | Change | In words |
|---|---|---:|---:|---|---|
| Library page: memory | talk | 1.5 MB | 1.5 MB | same | light |
| Library page: DOM nodes | talk | 261 | 259 | same |  |
| Editor: memory | talk | 5.3 MB | 5.5 MB | same | light |
| Editor: DOM nodes | talk | 7,985 | 8,286 | same |  |
| Read: memory | talk | 4.1 MB | 4.2 MB | same | light |
| Read: DOM nodes | talk | 3,484 | 3,664 | same |  |
| Read: memory after every slide | talk | 4.4 MB | 4.4 MB | same | light |
| The server's memory after its pages were served | talk | 49.2 MB | 41.4 MB | 19 % lighter | light |
| Editor: memory | long | 6.6 MB | 6.9 MB | same | light |
| Editor: DOM nodes | long | 75,735 | 78,525 | same |  |
| Read: memory | long | 5.3 MB | 5.4 MB | same | light |
| Read: DOM nodes | long | 34,350 | 36,155 | same |  |
| Read: memory after every slide | long | 5.6 MB | 5.8 MB | same | light |
| Library page: memory | library | 1.6 MB | 1.6 MB | same | light |
| Library page: DOM nodes | library | 947 | 945 | same |  |
| The server's memory after its pages were served | library | 60.3 MB | 53.4 MB | 13 % lighter | ordinary |

## Size

What is downloaded, exported and installed.

| What | Data | Before | After | Change | In words |
|---|---|---:|---:|---|---|
| On disk: the tool's own files | – | 10.7 MB | 10.6 MB | same | small |
| On disk: reveal.js with KaTeX (vendor/) | – | 9.1 MB | 9.1 MB | same | small |
| On disk: the fonts that come with the tool (app/theme/fonts/) | – | 2.6 MB | 2.6 MB | same | small |
| The exported file | one | 1.2 MB | 1.2 MB | same | fits any e-mail |
| Library page: code downloaded on a first visit | talk | 223 kB | 230 kB | same | light |
| Library page: pictures downloaded on a first visit | talk | 1 kB | 1 kB | same |  |
| Library page: requests on a first visit | talk | 12 | 12 | same |  |
| Editor: code downloaded on a first visit | talk | 2,891 kB | 3,046 kB | same | heavy |
| Editor: pictures downloaded on a first visit | talk | 471 kB | 471 kB | same |  |
| Editor: requests on a first visit | talk | 102 | 122 | 20 % more |  |
| Read: code downloaded on a first visit | talk | 1,273 kB | 1,300 kB | same | ordinary |
| Read: pictures downloaded on a first visit | talk | 118 kB | 118 kB | same |  |
| Read: requests on a first visit | talk | 26 | 27 | same |  |
| The exported file | talk | 2.4 MB | 2.5 MB | same | fits any e-mail |
| The exported file | long | 4.0 MB | 4.1 MB | same | fits any e-mail |

## Method

A fresh server per dataset, a new browser context each round, one warm-up thrown away, the median of 5 rounds with the lowest and highest; actions 10 times a round, window 1366×768. The two versions were measured in turn, step by step, each on its own server. Data 2 in format 2.0, generated: one (1 slide), talk (30), long (300), library (1,500 in 50 talks). Nothing leaves the machine; slide pictures are not drawn, and the library page lists slides by their words. An action ends at the second frame after its change, so the quickest ones show the browser's frames, not the tool. docs/BENCH.md has the whole method.

The run took 227 seconds.

## What the words mean

| Measure | Unit | Words |
|---|---|---|
| An action | ms | instant up to 50, smooth up to 100, noticeable up to 300, slow up to 1,000, a wait beyond |
| Opening, saving, exporting | ms | instant up to 200, smooth up to 500, noticeable up to 1,000, slow up to 3,000, a wait beyond |
| Memory of a page | MB | light up to 20, ordinary up to 100, heavy beyond |
| The server's memory | MB | light up to 50, ordinary up to 200, heavy beyond |
| A first visit's code | kB | light up to 500, ordinary up to 2,000, heavy beyond |
| An exported file | MB | fits any e-mail up to 10, fits most e-mail up to 25, needs a link beyond |
| On disk | MB | small up to 20, ordinary up to 100, large beyond |
