# WebPowers v1 — spec

**Status: approved by the owner on 2026-12-03, with all three open questions answered yes. Built on `claude/questions-card`; not released.**

One deviation from the text below came up while building it. Code in the reply does not count as "building" on its own; a build verb counts only next to code (see "Detecting building"). Without that rule, every debugging reply would open on the WebPowers tab, away from the "It didn't work" door, and the one-tap cost would be paid constantly.

## Goal

This spec brings the pitch at the top of `CLAUDE.md` into claude.ai through the extension. When the user is building something, the mascot offers the next step of a spec → plan → test-first build, and each click writes that step's message into the composer. The user sends it.

The extension calls no model, stores nothing and sends nothing. These are the questions card's rules, and WebPowers is built on the card.

## Where it lives

- **Two tabs.** The card's header gets two tabs: **Šta sad?** (today's doors, unchanged) and **WebPowers**. Doors never move within a tab. The cap of five options per screen holds on every screen.
- **Which tab opens.** When building is detected (see below), the card opens on WebPowers; otherwise it opens on Šta sad?. A wrong guess costs one tap on the other tab.
- **The bubble.** When building is detected, the mascot's bubble reads "Gradiš nešto? ✦" / "Building something? ✦" instead of "Šta sad? ✦". This bubble is the pitch's "the skills trigger automatically".

## The WebPowers tab

Four fixed doors sit in a 2×2 grid. Each door opens one follow-up screen with at most four leaves, so a path never goes deeper than the card's three levels.

| Door | Leaves |
|---|---|
| **Spec** | Ask me first · Show the spec in parts · Change the spec |
| **Plan** | Write the plan · Smaller tasks · Cut what we don't need |
| **Task** | Start task N · Here is the test result · Next task |
| **Review** | Review the last task · Check it against the spec · We're going in circles |

- **Task numbers.** On the Task door, a reply with exactly one numbered list of 2–12 items gets a "Which task?" row. The row quotes each item's first words (`qcSequence`, `qcHead`). Picking the Task door is the user's own statement that the list is the plan, so the message may say "task N of the plan („…“)".
- **Code-only leaves.** "Here is the test result" and "Review the last task" appear only when the reply contains code.
- **Going in circles.** "We're going in circles" appears after two Task inserts in the same chat. The count lives in memory per conversation path, like `qcCircles`, and nothing is stored.
- **Message rules.** Every message follows the card's rules:
  - first person and one ask;
  - numbers instead of "short";
  - at most one slot, always last;
  - nothing about who the user is;
  - gender-neutral Serbian, without diacritics for a user who writes without them;
  - never a paraphrase of Claude's text.

Draft messages for the core leaves follow, in English. The Serbian versions are written to the same rules at build time.

- **Spec → Ask me first:** "Before you write any code, find out what I really need. Ask me one question at a time, each with a few answers I can pick from: who it is for, what it must do, and what it must not do. Ask 7 questions at most, then tell me you have enough."
- **Spec → Show the spec in parts:** "Write down the spec from what we agreed. Show it in parts of at most 150 words. Show only the first part now, and wait for my OK or corrections before the next one."
- **Plan → Write the plan:** "The spec is agreed. Write an implementation plan as a numbered list of small tasks, clear enough for someone who has never seen this project. For each task, give: what to change; the test that fails before the change and passes after it; how I know it is done. Include only what the spec asks for, and repeat nothing. No code yet."
- **Task → Start task N:** "Let's do task N of the plan („…“) and only that one. Write the test first. Tell me how to run it and what failure I should see, and wait for my result before you write the code."
- **Task → Here is the test result:** "I ran it. If the result is what we expected, take the next step of this task. If not, first tell me what it means." This message ends with the slot `The output: <paste it here>`.
- **Review → Review the last task:** "Review the task you just finished as if someone else had written it. Does it do exactly what the plan says, and nothing more? Does its test fail without the change? List up to 3 problems, most important first, and fix only the ones I confirm."

## Detecting "building"

- **Signals, all read locally:**
  - a fixed English/Serbian word list matched against the user's last three turns. The list covers Serbian written with and without diacritics, using stems such as *napravi*, *pravim*, *aplikacij*, *sajt*, *skript*, *build*, *app*, *website*, *script*;
  - code in the reply, but only together with a build verb. A named thing (an app, a site, a script) counts on its own. A build verb alone does not count ("napravi mi tabelu" is not a project), and neither does code alone.
- **Never a model call.** The cost of a wrong guess is fixed and small:
  - false positive: the card opens on WebPowers, and the user taps back;
  - false negative: the card opens as today, with WebPowers one tap away.

## An empty chat (`/new`)

Claude jumps into code on its first reply, so the spec step matters most before that reply. Today the mascot appears only after a reply, so an empty chat has no card.

- **Proposal.** On an empty `/new` composer, one chip appears: "Gradim nešto: prvo spec" / "Building something? Spec first".
- **What it inserts.** The Ask-me-first message, ending with the slot `My idea: <describe it in a sentence or two>`.
- **When it shows.** Only after `collectBrief` has found no staged brief, so a fork brief always wins that page. The chip goes away once the composer has text.

## No stored state

The current stage is not tracked. It comes from two things: the shape of the reply on screen and the door the user picks.

It is deliberately not read from the transcript, for two reasons:
- A virtualised page can drop the head of the conversation, which is where the spec message sits.
- The user is told to edit each message before sending, so a fixed phrase may not survive.

## What this does not do

Store copy, the site and the README may promise only what survives this list.

- **No subagents.** It is one Claude in one chat. "Review" asks the same Claude to re-check its own work, which is weaker than a separate reviewer.
- **No autonomy.** Every task takes a click and a send, and usually a test the user runs. Nothing works for hours unattended.
- **No test runs.** The extension cannot run tests. The user runs them and pastes the output.
- **No certainty.** Detection is a word list, so it will sometimes be wrong. That is why a wrong guess costs exactly one tap.

## Audience

Every user gets the same messages; there is no skill-level setting.
- Beginners are served by the spec questions, which come with answers to pick.
- Experienced users get the depth from the plan, the test-first tasks and the review.

## Tests

- **Unit tests.** The templates and the detection word list go inside the questions card's pure block (`const QC_HEAD_MAX` … sentinel). `extension/test.mjs` then checks:
  - both languages;
  - the no-diacritics mirror;
  - gender-neutral Serbian;
  - one slot, last;
  - nothing about who the user is;
  - detection against building and non-building samples in English, Serbian, and Serbian without diacritics.
- **Browser check.** `scripts/screenshots/questions-check.mjs` walks the WebPowers tab and the `/new` chip.

## Out of scope

- The fork and the worker; `CLAUDE.md` lists them as open.
- The rename strings; they ship in a release.

## Open questions

1. **Should v1 include the `/new` chip?** Recommended: yes. It is the pitch's first sentence, and without it Claude's first reply can already be code.
2. **Should the card open on WebPowers when building is detected?** Recommended: yes. That is the automatic trigger, and a wrong guess costs one tap.
3. **What ships together?** Recommended: WebPowers v1, the questions card and the rename ship as one release. None of them has shipped yet, and the new name only makes sense with the feature.

## Store fields for the release (approved by the owner, 2026-12-04)

These go into `extension/manifest.json` in the release that renames the product. Store fields are a version bump (`release` skill).

| Field | Text | Length |
|---|---|---|
| `name` | `WebPowers for Claude - Spec, plan, build` | 40 of 45 |
| `description` | `Building with Claude? Spec first, then a plan, then test-first tasks, one click each. Stuck on a reply? Tap the C. You send it.` | 127 of 132 |

- **Scope.** Both fields promise only what "What this does not do" leaves standing. There are no subagents and no unattended work, and every step takes a click and a send.
- **The fork.** It is not mentioned, because its future under WebPowers is open. If it stays in the release, the listing body can carry it.
