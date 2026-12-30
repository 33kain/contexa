# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

CONTEXA is a Chrome extension (Manifest V3) for claude.ai. When Claude finishes a reply, it offers a single trigger; clicking it reads the user's own messages from the whole session and offers up to four **independent** next moves, each already a complete, send-ready prompt. Clicking one composes it into the message box. Nothing is sent anywhere until the user clicks, and clicking a move costs no further model call. The one exception is the automatic message (0.9.101, below), and only for users who turned it on.

Three artifacts ship from this repo:

- `extension/` — the Chrome extension. The version number's single home is `extension/manifest.json`, and so are the two Chrome Web Store fields that carry the positioning: `name` (`CONTEXA for Claude: next message, save tokens`, 45 of the store's 45 characters) and `description` (123 of 132). Because those are store fields, rewording either is a version bump and a rebuild rather than a listing edit — which is what 0.9.95 and 0.9.103 were, and part of 0.9.104.
- `worker/` — a Cloudflare Worker that proxies to Anthropic for users without their own API key (enforces daily quotas, holds the real API key as a secret). It carries the same number in the `BUILD` constant in `worker/src/index.js`, which `/v1/health` reports so a deploy can be told from a no-op.
**tokenbrake** — the Claude Code hooks package (shell-output trim, Read cap, `tokenbrake report`) — lived in
`tokenbrake/` here until 2026-09-06 and is now its own repository, `33kain/tokenbrake`, split out with its history. It
shares an idea with CONTEXA (every request re-reads everything before it) and nothing else: it is hooks for Claude Code,
not a browser extension. A project-scope install (`.claude/settings.json` plus a copy of `guard.js`) gave every session
on this repository brake 1 from 2026-09-06 to 2026-09-10 and wrote the per-session reports in `ab-results/real/`; it was
removed on 2026-09-10 (`npx tokenbrake uninstall`), so sessions here now run without hooks unless the user installs them
at user scope. `.claude/settings.json` is empty on purpose.

They deploy on separate paths on purpose (a worker fix shouldn't force a Chrome Web Store resubmission), but they ship **one product per generation**: `build.mjs` fails if `BUILD` and the manifest version disagree, and they **share a byte-identical system prompt** — see Architecture below. (`CHANGELOG.md`'s header states the same rule.)

A third, unrelated deploy exists: `publishing/website/` is a static product site (four hand-written pages, one stylesheet, one script, no build step) pushed to Cloudflare Pages by `.github/workflows/deploy-pages.yml` whenever it changes on `main`. It touches neither `extension/` nor `worker/`. Its numbers are copies of the worker's constants and its footer carries the manifest version, so both move with a release; `publishing/WEBSITE-PROMPT.md` records the layout and the design stance.

## Commands

No dependencies to install anywhere in this repo (no `node_modules`, no bundler) — everything runs on plain Node.

```bash
npm test                 # both test suites (extension + worker)
npm run test:extension   # extension/test.mjs only
npm run test:worker      # worker/test.mjs only
npm run build            # node build.mjs — see below
```

Each `test.mjs` is a single flat script (no test framework, no per-test filtering) that prints `ok`/`FAIL` per assertion and exits non-zero on any failure. To run just one check while iterating, open the relevant `test.mjs` and comment out the surrounding block, or grep the console output — there's no `--filter` flag.

`npm run build` (`build.mjs`) takes `extension/` (the canonical source) and produces `build-ready/` (git-ignored) — a shippable copy with the real backend URL and version baked in, plus a `.zip` for the Chrome Web Store. It also **fails the build** (not just a lint warning) on several invariant violations that have each caused a real regression before — see Architecture. Run it after touching anything the checks below depend on.

The Cloudflare Worker has no build step; deployment is `npx wrangler deploy` from `worker/` (needs Cloudflare credentials — see `worker/README.md`). CI (`.github/workflows/ci.yml`) runs both test suites and the build on every push to `main` and every PR.

## Before a session ends

The tokenbrake report step is retired: the project-scope hooks that produced the measurement were removed on 2026-09-10, and a report from a session without them would say nothing. The files already in `ab-results/real/` stay as the record of the sessions that ran with brake 1 (its `README.md` says how to read them). Nothing else is required before a session ends beyond committing the work.

For reference, the retired rule was: after the last commit of the actual work, before the final push, leave the session's own measurement behind with

```bash
mkdir -p ab-results/real
npx --yes tokenbrake@0.2.4 report --top=8 > "ab-results/real/$(date -u +%F)-<session>.txt"
```

where `<session>` was the eight-character prefix on the report's first line, committed alone as `ab-results: tokenbrake report for <session>` and collected from every `claude/…` branch. Do not run it now; without the hooks it measures nothing.

## Architecture

### The shared prompt is the load-bearing contract

`extension/background.js` and `worker/src/index.js` each define their own copy of `MOVES_SYSTEM` — the system prompt behind the row of moves — and, since 0.9.73, of `FORK_SYSTEM`, the prompt behind the thread brief. **Each pair must be byte-identical**, because a user's own-key request (extension calls Anthropic directly) and a hosted request (extension → Worker → Anthropic) must produce the same product. `build.mjs` extracts both by regex and fails the build if they differ, along with several related checks:

- the request's `SESSION SO FAR:` section labels must match on both sides, and both worker endpoints must send their prompt through `callUpstream` while the own-key fork sends `FORK_SYSTEM`;
- the injected helper block — from `function cleanTurns` through `groundMoves`, `tallySources`, `ACTION_OPENERS`, `enforceAction`, `cleanBrief` and (since 0.9.99) `extractJson`/`salvageTruncated`, up to the `/* end of the injected helper block` sentinel comment — must be byte-identical (do not delete that sentinel; it is the end anchor);
- the extension must still capture the session (`captureTurns()` inside `askNow`), without which every request is refused;
- the shipped model name must agree across `background.js`, `worker/src/index.js`, and `worker/wrangler.toml`, and the worker's `BUILD` must equal the manifest version;
- the cost-parity helpers `cachedSystem` and `usageOf` must be byte-identical in both files, and both call sites must still send the system prompt through `cachedSystem` (the own-key path did not until 0.9.72, and nothing but the bill could tell);
- `host_permissions` is `https://claude.ai/*` and nothing else (0.9.104). Chrome names every host in the install prompt; the worker and `api.anthropic.com` answer with CORS headers and need none. Adding one back can switch the extension off for existing users until they accept it;
- the model-default freeze guards: `DEFAULTS.model` in `options.js` and `background.js` must be `''` (a stored concrete model once froze installs on Haiku), the options page must not backfill an empty model field with the default, and the shipped model must not also appear in `SUPERSEDED_MODEL_DEFAULTS`.

If you edit the system prompt, edit both files identically and run `npm run build` to verify before committing. The prompt is written once in a scratch file and injected into both, which is why they are byte-identical by construction rather than by discipline. `.claude/skills/edit-prompt/prompt.mjs` does the extract and inject; the `edit-prompt` skill is the procedure.

### One shape, and what that replaced

There is one request shape, `{ reply, turns[] }`, and two endpoints that read it. `POST /v1/next-steps` returns `{ moves: [{label, text, evidence}], grounding, quota }`; `POST /v1/fork` (0.9.73) returns `{ brief, quota }`, the first message of a fresh chat. Both go through one `admit()` (origin, key, device token, body, turns, reply, IP quota, device quota) and one `callUpstream()`, and a fork spends from the same daily twenty. A request with no turns is refused before either quota is charged.

This was not always so. Until 0.9.58 the worker served three extension generations from one endpoint, negotiated by a `v` field and an `accepts: [...]` capability list, because the Chrome Web Store approves updates on its own schedule and no deploy order avoids a window where old and new clients hit the same worker. That machinery — `LEGACY_STEPS_SYSTEM`, `QUESTIONS_SYSTEM`, `EXPAND_SYSTEM`, `wantsQuestions()`, `wantsChips()`, `/v1/expand` — was deleted in the history-mining pivot, on the explicit basis that there is no installed base to protect.

**If that ever stops being true, the `accepts: [...]` opt-in is the pattern to bring back** — an explicit capability field the client announces, never a version-string comparison, which puts `"0.9.9"` above `"0.9.54"`. `CHANGELOG.md` 0.9.31 records what the alternative cost.

### Hosted vs. own-key paths must behave identically

Every request path exists twice — once in `extension/background.js` (calls Anthropic directly when the user has set their own API key) and once in `worker/src/index.js` (hosted/proxied, quota-enforced). The functions that police model output — `cleanTurns`, `cleanMoves`, `groundMoves`, `enforceAction`, `extractJson`, plus `trimPayload` — are duplicated across both files and **must stay behaviorally identical**. All but `trimPayload` live in the injected helper block that `build.mjs` asserts byte-identical; the rule they inherit is that a gate living only in the worker is a gate half the users do not have. The rule covers cost as well as output: `cachedSystem` (the system prompt as one cacheable block) and `usageOf` (the four usage counters, cache reads included) are duplicated the same way and checked the same way, because until 0.9.72 only the worker cached the prefix and no product test could see the difference. When fixing a bug in one, check the other.

Two gates run on every row, in order:

1. **Evidence grounding** (`groundMoves`) runs over **the turns and the reply as two separate haystacks**, not one concatenated corpus, and records per move which one earned it (`sources`, tallied as `fromTurns` / `fromReply`). Ideas are mined from the session, so a move earned by the earliest turn is grounded; the turns are checked first so the session's own material is never credited to the reply. Two tiers: no evidence at all is dropped, a near-miss quote renders but is counted and logged.
2. **Action gate** (`enforceAction`) drops any move whose label does not open with a doable imperative verb from the `ACTION_OPENERS` allowlist (English and Serbian). It fails **closed** — an unknown verb is a drop — so a row of non-English labels can be emptied by the verb list rather than by the model. The content script tells these two causes of an empty row apart (see below).

### The fork and the cost line (0.9.73)

`threadTokens()` in `content.js` estimates the whole page at chars/4; above `LONG_THREAD_TOKENS` the card's label row carries the number and a **Same session, new chat** control (`costLine`; labelled Start fresh until 0.9.97). Clicking it runs `askFork`, which reads the session like `askNow` and asks the background for a `fork`; the brief renders as one chip whose title is the brief (`renderBrief`). That chip's click stages the brief in `chrome.storage.session` (`stageBrief`, two-minute TTL, consumed on read) and opens `https://claude.ai/new`; the content script loading at `/new` collects it (`collectBrief` → `takeBrief`) and inserts it through `insertPrompt`. No URL prefill parameter is used. On a Cowork session (`/cowork/cse_…`), `coworkRead` takes the exact token count and the project id from the Claude Code Remote session record (`/v1/code/sessions/<id>`, with the page's own headers), `coworkTurns` reads the user's turns from the head and the tail of the event stream, and the fork chip opens the project page (`/cowork/project/<uuid>`), where the brief lands; the endpoints and headers are recorded in `HANDOFF.md` of the `33kain/tokenbrake` repository. **That address wants the project's uuid, and the record's `chat_project_id` is that uuid** — `claude_proj_01` + base58 (Bitcoin alphabet, 22 characters, `1`-padded) of its sixteen bytes, which `projectUuidOf` decodes with no request at all; `coworkProjectLookup` (0.9.94) is that decode plus one call to the org's project list, and the call only names the project on the chip ("Open a new Cowork session in <name> with it"), so a miss there is a note on the diag card rather than a block. It reads that way because 0.9.89–0.9.93 spent five rounds asking the API for a uuid none of it carried — the page's project links, each project's detail, the code API's project and session lists, the org's and each project's conversations, the page's resource timing — before the id already in hand turned out to spell it. If that exit ever breaks again, decode first; do not add a sixth source. The Cowork click also writes the brief to the clipboard before opening anything (0.9.85): the clipboard is the floor that cannot fail, and with no url the chip copies and says so rather than opening the wrong project. An empty brief renders the inert "Nothing to carry over." notice through `renderNothing`, which now has exactly two callers, both honest zeros. The fork is the second control since the pencil chip went; the reason it earns a place is that it is the exit from a thread, not a second way into this one, and it renders only when there is a thread worth leaving. `weightLine` (0.9.74) chooses at most one line for the label row: the cost line, else the fragments nudge (three short turns on a thread over `FRAGMENT_MIN_THREAD_TOKENS`), else the model nudge (a short code-free last turn while `MODEL_SEL` reads Opus). Nudges have no button and log `[CONTEXA] nudge — <why>`.

### The automatic message (0.9.101)

One message instead of a menu, written without a click after each reply and when a chat is opened, on `/new` and `/chat/` only. `extension/next-message.js` is a second content script: it watches the text of the latest reply (the streaming flag only helps), draws a bubble above the composer, and puts the message in the box on Tab or a click.

- **It is off until the user says yes, and `background.js` enforces that.** `autoState()` answers `on`, `off` or `ask`; `nextMessage()` refuses unless it is `on`. The build fails if that check goes. If *what* is sent, *when* or *where* changes, raise `AUTO_CONSENT` so that everyone is asked again, and re-read `SUBMISSION.md` and `publishing/PRIVACY.md`. The Chrome Web Store requires the disclosure and the click inside the product.
- **Prompt, labels, model and effort are one tested unit** (`NEXT_SYSTEM`, `nextContent`, `nextPayload`; all byte-identical on both sides). The model is `claude-sonnet-5-6` whatever `MODEL` or the settings say, because on `claude-sonnet-5` the same prompt invents facts about the user. Do not change one of the four without a new test.
- **Hosted path:** `POST /v1/next-message` `{ reply, turns[] }` returns `{ text, quota }`, through the same `admit()` with `auto` set, and counted in the `DayCounter` Durable Object, not in KV (1,000 KV writes a day on the free plan). An empty text is a normal answer and shows nothing.
- **While it is on, `content.js` draws no mascot** (the trigger: the Tab-key icon since 0.9.101, "the yellow button" in the copy) on those pages (`autoHere`), only the thread's weight and Same session, new chat. Off, unanswered, paused for the day (`autoPause`), or on Cowork: nothing differs from 0.9.100.
- **The browser check** is `scripts/screenshots/auto-check.mjs`: the real extension, a mock claude.ai, a fake backend. Run it after any change to this file; the two suites cannot see the page.

### Content script flow (`extension/content.js`)

Reply capture is eager; the session read and the model call are not. On every completed reply (detected via claude.ai's `[data-is-streaming]` attribute flipping to `false`, with a 1.2s settle-timer fallback if that attribute ever moves), the content script captures Claude's reply from the DOM — cheap, and the DOM is settled at that moment — but renders only a single inert trigger chip (the mascot). Nothing is sent until the user clicks it (`askNow`), and the session itself (`captureTurns()`) is read at that point rather than earlier: it is the larger read, and by then the user has asked for it. This is a deliberate cost/privacy trade (see `CHANGELOG.md`, 0.9.53): a reply nobody asks about costs nothing and never leaves the page.

`captureTurns()` enumerates every `[data-testid="user-message"]` in the page. The drop policy is in `fitTurns()`, kept separate because it is the half with a wrong answer that still looks right: the first captured turn is **pinned** (it is the closest thing to a stated goal), oldest *middle* turns go first, and the floor is two. A window that kept the last *n* turns would test perfectly and silently decapitate every long session.

**Known limit, and its direction matters.** A virtualised transcript only has its rendered rows in the DOM, so on such a page the capture sees the tail, not the whole conversation — truncation from the *head*, the opposite direction from `fitTurns`, and the one this feature depends on. The turn numbers `[i]` are capture positions, not conversation positions; nothing downstream may treat `[1]` as proof of the session's start (0.9.58 shipped that assumption and the moves came back reflecting only the last exchange). `MOVES_SYSTEM` therefore says "the earliest message you can see", and `askNow` logs the turn count and `i` range so a contiguous `1..4` on a long conversation can be recognised as a truncated read.

**An empty row has two causes and they must not look alike.** The model can honestly earn nothing, or the action gate can drop every move it returned. Until 0.9.64 both drew the same card. Now the grounding result carries `total` (moves before any gate), and `renderNothing` is told which gate emptied the row, so a gate eating a good row never wears the costume of an honest zero. The "nothing" card is inert — no pointer events — because an element that looks clickable would be a floor.

DOM selectors for claude.ai's own elements (composer, response body, streaming flag, user message, per-turn row, chrome text to skip) are pinned constants near the top of the file (`SELECTORS`, `RESPONSE_SEL`, `STREAM_SEL`, `USER_MSG_SEL`, `ROW_SEL`, `SKIP_SEL`). If claude.ai's structure changes, the extension is designed to go quiet rather than break the host page — it never assumes a positive match.

Everything the model returns (labels, texts, evidence) renders through `document.createElement` + `.textContent`/`.title`. The few `innerHTML` writes in the file carry only static markup owned by the extension (the row shell, the mascot SVG, the quiet card), and the one interpolated value there, the error card's text, goes through the `esc()` helper first. Keep it that way: never interpolate model output or page text into `innerHTML` — this is AI-generated text rendered into a third-party page.

### Repo layout

```
extension/            the product (Chrome extension, MV3)
worker/               the hosted backend (Cloudflare Worker)
.claude/              empty project settings (the tokenbrake hooks that lived here were removed 2026-09-10; the package is 33kain/tokenbrake)
.claude/skills/       project skills: release, edit-prompt (prompt.mjs), parity-fix (parity.mjs), selector-check (probe.mjs), screenshots, steward
build.mjs             extension/ -> build-ready/ + store zip, plus the invariant checks above
publishing/           Chrome Web Store listing copy, privacy policy, screenshots, submission notes
publishing/website/   the static product site (deployed to Cloudflare Pages by deploy-pages.yml)
store-assets/         store listing images, promo tiles, mascot brand source assets
scripts/              dev/release tooling (release-commit, dogfood-test, reproduce-test)
scripts/screenshots/  captures the card by driving the real extension against a mock claude.ai DOM (Playwright + Xvfb; not part of the test suite). It made every store set up to 0.9.68; what ships since 2026-09-07 is designed illustrations — since 0.9.98 rendered from `scripts/screenshots/slides.html` by `render-slides.mjs` — and the harness writes the same five filenames (default run: 3–5; `CX_FORK=1`: 1–2) into `build-ready/capture/`, over the shipped frames only with `CX_SHIP=1`
scripts/promo/        renders the store promo tiles into store-assets/ from an HTML source
scripts/icon/         exports the app icon (the Tab key) from store-assets/contexa-mascot-icon.svg everywhere it is used
scripts/website/      check.mjs opens every page of the site under its real CSP (run it after touching the site; `--serve` to look at it); render.mjs makes the social preview and touch icon; gif.mjs makes the README's animation from the home page
scripts/archive/      one-off scripts from closed investigations — not part of the workflow
docs/history-mining-audit.md   the pre-pivot audit, annotated with what was overruled afterwards
docs/token-savings-thesis.md   the token-savings thesis ("every token earned"): which rules save tokens, where each lives, and the gaps
docs/archive/         shipped planning docs and specs, kept for provenance only
```

Root-level `LISTING.md`, `SUBMISSION.md` and `SETUP-FOR-FRIENDS.md` are thin pointers or user-facing install notes; the live listing copy is `publishing/STORE-LISTING.md`.

Three documents in `docs/archive/desktop-project/` are still live despite the folder: `claude_CONTEXA-pattern-file.md` (read Part Two before editing `MOVES_SYSTEM`, Part Three before trusting a console number); the **audience decision** — beginners and intermediate users, explicitly not senior developers (`CONTEXA-0.9.27-capability-moves.md`); and, for any paid tier, **sell state, not inference** — a pasted API key defeats any tier whose benefit is more calls or better prompt text (`CONTEXA-monetization-split.md`).

Anything under an `archive/` folder describes finished work, not pending work — treat its content as history, not as a to-do list (each has its own `README.md` explaining what it holds).

## Design principles worth knowing before changing behavior

From `README.md`'s "Design notes" — these are deliberate, not oversights:

- **Zero is a valid outcome.** No floor, no fallback move, no minimum count, and no ceiling either. A session with nothing open gets no row at all, not a padded one. Note this is stronger than it used to be: the old quiet row still drew a labelled shell, and the fifth chip caught the case where a click returned nothing. Both are gone, so a click that mines nothing now shows nothing — **the open question the field test exists to answer is how often that fires**, which is why the empty card must say *which* of the two causes above produced it.
- **Never fake output.** Degraded states (quota hit, parse failure, network error) say what actually happened; there is no canned-suggestion fallback.
- **Clicking is the only input.** There is no free-text box anywhere in the product — the row of moves is the only path into the message box. Material the user must supply becomes a `<paste here>` slot inside the written prompt.
- **Every move must be evidence-grounded** — earned by a verbatim quote from the session or the reply, checked server-side (and client-side on the own-key path) before it ever reaches the UI. A perfect quote is not proof of a good row: a row transcribed from the reply's own list of options grounds flawlessly, and `MOVES_SYSTEM` names that as the most seductive failure — the reply is material, never the subject, and once a session has more than a couple of turns at least one move must be earned by something the user wrote.
- **Moves are independent by definition.** Each stands alone as a complete request; clicking one discards the rest. Within one move the opposite rule holds — one ask, one imperative verb — and the two are not in tension: the row is a menu, each item is a single job.
