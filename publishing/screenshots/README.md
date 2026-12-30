# Store screenshots

**Rendered 2026-12-30, frames 1-4 for 0.9.103 and frame 5 for 0.9.104**, on the maintainer's Windows machine (`CX_CHANNEL=msedge`), from `scripts/screenshots/slides.html` by
`node scripts/screenshots/render-slides.mjs`. Five PNGs, each exactly 1280×800,
the size the Chrome Web Store takes without rescaling. The 0.9.95 set
(2026-09-07) was authored elsewhere and only its PNGs landed here, so the rename
of the Start fresh button had nothing to edit; edit the HTML and re-render, never the PNGs.

**These are designed illustrations, not captures.** Every earlier set in this
folder was a photograph of the real extension running in a real Chromium against
a mock of claude.ai (see *The captured set this replaced*, below). This one is
not: each frame is a composed slide — a headline, a claude.ai-shaped frame, the
CONTEXA card in it — and every frame that draws the product carries `Illustrative demo` in its footer,
which is the whole reason they can be honest. They show the product's behaviour
and its actual copy; they are not evidence of a session that happened.

That matters for one item on the checklist, and it makes it stronger rather than
weaker: **retaking these against a live claude.ai session before submitting still
stands.** A reviewer compares screenshots against what the extension does, and a
frame that says it is an illustration is a promise about the frame, not about the
selectors. Only a live session proves those still match the site.

| File | Headline | Shows |
|---|---|---|
| `1-next-message.png` | Your next message, written. | the automatic message in its bubble above the box |
| `2-asks-first.png` | It asks first. You decide. | the question that comes before it, in the extension's own words (`extension/test.mjs` compares them) |
| `3-new-chat.png` | Long session? Keep going. | the label row on a long thread: the cost line and the **Same session, new chat** button |
| `4-brief.png` | Same work, a lighter thread. | the measured pair and nothing else: 689k against 441, 9% against 3% of the five-hour limit |
| `5-free.png` | Free. No account. | what people ask before they install: the daily numbers, what is sent and when, the licence. Draws no product. Its lines are the listing's claims: change them together |

**Since 2026-12-30 the set is the website by day.** The owner found the green
background and the many colours at odds with the yellow key, and asked for
something simpler. So: one palette on all four, one typeface (Figtree), one idea
per frame, no drawn browser window, no motto line, and yellow only on the key and
under the one number that matters. The store shows a frame about 600 px wide, so
nothing a reader needs is set below 24 px. Paper rather than the night palette,
because on the store's dark page a near-black frame loses its edge; paper stands
clear on both. Frame 4 no longer draws the brief; its
file name is kept so the upload order stays.

The automatic message comes first because it is what a new user meets first, and
the question stands right behind it because the message sends text without a
press. The row of moves still ships, for users who leave automatic messages off,
but has had no frame since 2026-12-28, at the owner's request.

**Update the stamp above whenever this set is remade.** Its absence has cost
something before: the 0.9.58 set carried no date, so nobody noticed when commit
`3267e4c` changed the label rule from "two to four words" to "up to six words,
naming the action and the thing it acts on", and the frames went on showing
`Build the itinerary` and `Add day trips` — which that same rule names as the
defect it was written to fix. The screenshots were advertising a weakness the
product had already corrected. Illustrations go stale the same way captures do,
and faster, because no harness re-runs them.

## The captured set this replaced

`scripts/screenshots/capture.mjs` still exists and still works. It loads the
**unmodified** extension into a real Chromium and redirects two hostnames at the
network layer: `claude.ai` serves a mock page carrying the DOM contract
`content.js` reads, and the worker hostname serves canned JSON. So the code under
that camera is the shipped code, while the page is a mock and the model output is
canned (`MOVES`, at the top of the harness). It produced every set in this
folder's history, the 0.9.68 one of 2026-09-01 included; it no longer produces
what ships. It writes the filenames of the set before 0.9.101 (default run:
`3-moves`, `4-composed`, `5-trigger`; `CX_FORK=1`: `1-new-chat`, `2-brief`), so a
captured set now needs renaming. Since 2026-09-26 a run writes them
to `build-ready/capture/`, and only `CX_SHIP=1` writes them here, over the
shipped frames. Before that, every run did, the check runs included.
Keep it: it is the cheapest way to see the real card render.

Two things it does are worth knowing, because both came out of a failure. The
first attempt (PR #13) shipped two frames with the card stranded in dead space,
far from the message box it is supposed to sit against — the cause was in the
mock, not the product: `content.js` mounts the card as an ordinary sibling above
the composer's container, so it inherits the host page's layout, and the mock's
layout was wrong in two ways at once (a fixed-position composer, and a DOM too
shallow for `mountHost()`'s six-level walk-up, which let the card escape to full
width). So:

- **The harness is committed.** PR #13 committed only the PNGs, and there was
  nothing to inspect or re-run when they turned out wrong.
- **The geometry is asserted before the shutter**, on every frame with a card: it
  must be aligned with the message box and directly above it, or the capture
  fails instead of writing a misleading image. That check is mutation-verified —
  removing a nesting level from the mock reproduces PR #13's bug and the harness
  refuses to write the frame.
