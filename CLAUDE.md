# CLAUDE.md

Guidance for Claude Code in this repository.

## The point: WebPowers

**Decided by the owner on 2026-12-03:** the product is renamed **WebPowers**, and this is its point (the owner's text):

> It starts from the moment you fire up your Claude web chat.
> As soon as it sees that you're building something, it doesn't just jump into trying to write code.
> Instead, it steps back and asks you what you're really trying to do.
>
> Once it's teased a spec out of the conversation, it shows it to you in chunks short enough to actually read and digest.
> After you've signed off on the design, your agent puts together an implementation plan that's clear enough for an enthusiastic junior engineer with poor taste, no judgement, no project context, and an aversion to testing to follow.
> It emphasizes true red/green TDD, YAGNI (You Aren't Gonna Need It), and DRY.
>
> Next up, once you say "go", it launches a subagent-driven-development process, having agents work through each engineering task, inspecting and reviewing their work, and continuing forward.
> It's not uncommon for your agent to work autonomously for a couple hours at a time without deviating from the plan you put together.
>
> There's a bunch more to it, but that's the core of the system. And because the skills trigger automatically, you don't need to do anything special.
>
> Your chatting agent just has WebPowers.

In four steps: when Claude sees you are building something, it asks what you really want before writing code; it shows the spec in chunks short enough to read; once you sign off, it writes a plan a context-free junior could follow (red/green TDD, YAGNI, DRY); on "go" it works through the plan task by task and reviews each step. The skills trigger by themselves.

**Status.** The sections below describe what exists today.

- **WebPowers v1 is built on this branch** (`claude/questions-card`), as a field build that has not been released. It sits on top of the no-model questions card, which replaces the moves; see "The extension today". The store still ships CONTEXA 0.9.99 (a row of moves plus "Same session, new chat").
- **Delivery: through the extension** (owner, 2026-12-03). WebPowers is this Chrome extension on claude.ai, not a set of claude.ai Skills. Where the pitch says "the skills trigger automatically", the extension does the triggering. It still sends nothing until the user clicks.
- **The pitch promises what claude.ai web chat cannot do today:** subagents and hours of autonomous work. Until a mechanism exists, neither goes into store copy, the site or the README. "Never fake output" applies to copy as well.
- **Audience** (owner, 2026-12-03): beginners first, and the product also counts on them getting a bit better. Experienced people who need help going deeper are in the audience too. This replaces the "not senior developers" line in `CONTEXA-0.9.27-capability-moves.md`.
- **Shape** (the owner agreed to the direction on 2026-12-03): the mascot recognises that the user is building something and offers the WebPowers steps as buttons. Each click writes a ready message into the composer, and the user sends it. The extension keeps "clicking is the only input"; the user still answers Claude in claude.ai's own composer. The questions card is the base. `docs/webpowers-spec.md` holds the details; the owner approved it on 2026-12-03, with all three open questions answered yes:
  - the `/new` chip ships in v1;
  - the card opens on WebPowers when building is detected;
  - WebPowers, the questions card and the rename ship as one release.
- **Still open:** what happens to the fork and the worker under WebPowers.
- **The text is internal.** It follows the obra/superpowers README almost word for word. Public copy gets its own wording.
- **The rename ships as one release, not a search-and-replace.** Until that release, CONTEXA stays in:
  - `extension/manifest.json`: `name` (`CONTEXA for Claude - Save tokens`) and `description`. These are store fields, so changing them is a version bump (`release` skill).
  - `content.js`: the card's `✦ CONTEXA` label and the `[CONTEXA]` console prefix.
  - the listing, privacy policy, website, `README.md` and `package.json`;
  - `build.mjs`: the `contexa-v<version>.zip` name;
  - the repo name, `33kain/contexa`.

  Archived file names (`docs/archive/**/*CONTEXA*.md`) keep their names.

## What's in this repo

- **`extension/`** is the Chrome extension (Manifest V3) for claude.ai and the canonical source.
  - `extension/manifest.json` is the only home of the version number.
  - It also holds the two Chrome Web Store fields, `name` (max 45 characters) and `description` (max 132). Rewording either is a version bump and a rebuild, not a listing edit.
- **`worker/`** is a Cloudflare Worker that proxies to Anthropic for users without their own API key. It enforces daily quotas and holds the real key as a secret.
  - Its `BUILD` constant in `worker/src/index.js` equals the manifest version.
  - `/v1/health` reports `BUILD`, so a real deploy can be told from a no-op.
- **`publishing/website/`** is the static product site: hand-written pages, no build step.
  - `.github/workflows/deploy-pages.yml` deploys it to Cloudflare Pages when it changes on `main`.
  - Its numbers copy the worker's constants and its footer shows the manifest version, so both change with every release.
  - Layout and design stance: `publishing/WEBSITE-PROMPT.md`.

The extension and the worker deploy separately, so a worker fix never forces a store resubmission. They still ship as **one generation**: the same version number and byte-identical system prompts, both enforced by `build.mjs`. `CHANGELOG.md` records each generation.

**tokenbrake** (Claude Code hooks) lived in `tokenbrake/` until 2026-09-06 and is now `33kain/tokenbrake`. It is not part of this product.
- Its project-scope hooks ran here from 2026-09-06 to 2026-09-10 and wrote `ab-results/real/` (see its `README.md`).
- The hooks are removed. `.claude/settings.json` is empty on purpose.
- The session ends with committing the work; no report step remains.

## Commands

There are no dependencies anywhere: no `node_modules`, no bundler, just plain Node.

```bash
npm test                 # both suites
npm run test:extension   # extension/test.mjs
npm run test:worker      # worker/test.mjs
npm run build            # extension/ -> build-ready/ (git-ignored) + contexa-v<version>.zip at the repo root
```

- **Tests.** Each `test.mjs` is one flat script that prints `ok`/`FAIL` per assertion and exits non-zero on any failure. There is no framework and no `--filter`. To run one check, comment out the other blocks or grep the output.
- **Build.** `npm run build` bakes the real backend URL and the version into the shipped copy, then **fails** on any of the invariants below. Run it after touching anything they cover.
- **Worker.** Deploy with `npx wrangler deploy` from `worker/`. It needs Cloudflare credentials; see `worker/README.md`.
- **CI.** `.github/workflows/ci.yml` runs both suites and the build on every push to `main` and on every PR.

## Invariants `build.mjs` enforces

Each of these has caused a real regression before.

- **Prompts are byte-identical.** `MOVES_SYSTEM` (the row of moves) and `FORK_SYSTEM` (the brief) exist in both `extension/background.js` and `worker/src/index.js`, and the two copies must match byte for byte.
  - Reason: an own-key request (extension → Anthropic) and a hosted one (extension → worker → Anthropic) must be the same product.
  - Edit the prompts only through the `edit-prompt` skill. Its `.claude/skills/edit-prompt/prompt.mjs` injects one scratch copy into both files.
- **The helper block is byte-identical.** It runs from `function cleanTurns` through `groundMoves`, `tallySources`, `ACTION_OPENERS`, `enforceAction`, `cleanBrief`, `extractJson` and `salvageTruncated`, up to the `/* end of the injected helper block` sentinel comment. Never delete the sentinel: it is the end anchor.
- **Cost parity.** `cachedSystem` and `usageOf` are byte-identical, and both call sites send the system prompt through `cachedSystem`. The own-key path skipped this until 0.9.72, and only token usage showed it, which no test reads.
- **Request shape.**
  - The `SESSION SO FAR:` section labels match on both sides.
  - Both worker endpoints call `callUpstream`.
  - The own-key fork sends `FORK_SYSTEM`.
  - `askNow` still calls `captureTurns()`; without it every request is refused.
- **One generation.** The shipped model agrees across `background.js`, `worker/src/index.js` and `worker/wrangler.toml`, and the worker's `BUILD` equals the manifest version.
- **Model-default freeze guards.** A stored concrete model once froze installs on Haiku.
  - `DEFAULTS.model` is `''` in both `options.js` and `background.js`.
  - The options page does not backfill an empty model field.
  - The shipped model is not listed in `SUPERSEDED_MODEL_DEFAULTS`.
- **Backend pinning.** The real backend URL is baked in, the manifest pins the exact host, and no `*.workers.dev` wildcard is left.
- **Zip.** The build reads the zip back after writing it. Every ship file and icon must be present, `manifest.json` must be the first entry, and stray entries fail the build.

## Two paths, one behavior

Every request path exists twice:
- in `extension/background.js`, the own-key path, which calls Anthropic directly;
- in `worker/src/index.js`, the hosted path, which enforces quotas.

The output gates (`cleanTurns`, `cleanMoves`, `groundMoves`, `enforceAction`, `extractJson`) and `trimPayload` must behave identically on both paths. All of them except `trimPayload` sit in the checked helper block. A gate that lives only in the worker is a gate half the users don't have. When you fix one side, fix the other (`parity-fix` skill).

**Wire.** There is one request shape, `{ reply, turns[] }`, and two endpoints:

| Endpoint | Returns |
|---|---|
| `POST /v1/next-steps` | `{ moves: [{label, text, evidence}], grounding, quota }` |
| `POST /v1/fork` | `{ brief, quota }` |

- Both pass through one `admit()`, which checks origin, key, device token, body, turns, reply, IP quota and device quota, and through one `callUpstream()`.
- A fork spends from the same daily twenty.
- A request with no turns is refused before any quota is charged.

**Two gates run on every row, in order:**
1. **Grounding** (`groundMoves`) checks each move's evidence against two separate haystacks, the turns first and then the reply. It records which one earned the move (`fromTurns` / `fromReply`).
   - No evidence: the move is dropped.
   - A near-miss quote: the move renders, but it is counted and logged.
2. **Action gate** (`enforceAction`) drops any move whose label does not open with an imperative verb from `ACTION_OPENERS` (English and Serbian). It fails closed: an unknown verb is a drop.

**An empty row has two causes, and they must not look alike.** Either the model earned nothing, or the action gate dropped every move. Grounding carries `total` (the move count before any gate), and `renderNothing` is told which gate emptied the row.

**Versioning.** Until 0.9.58 the worker served three extension generations through a `v` field and an `accepts: [...]` list. That code was deleted because there was no installed base to protect. If old installs ever need protecting again, bring back an explicit `accepts: [...]` capability field. Never compare version strings: that puts `"0.9.9"` above `"0.9.54"` (see `CHANGELOG.md` 0.9.31).

## The extension today (`extension/content.js`)

**Trigger.** Each completed reply is detected when `[data-is-streaming]` flips to `false`, with a 1.2 s settle timer as a fallback.
- The script captures the reply from the DOM, which is cheap because the DOM is settled at that moment.
- It renders one inert trigger, the mascot.
- Nothing else is read and nothing is sent until the user clicks. Since 0.9.53, a reply nobody asks about spends no tokens and never leaves the page.

**Questions card.** This is the field build on branch `claude/questions-card`, approved by the owner on 2026-10-06. It replaces the moves row in the UI.
- The mascot calls no model. A click opens a card with two or three click-only questions, and the answers fill a fixed template that lands in the composer, unsent.
- **Doors.** There are four fixed doors:
  - Ne razumem (I don't get it)
  - Ne radi mi (It didn't work)
  - Nije to to (Not quite right)
  - Mogu li ovome da verujem? (Can I trust this?)

  A fifth door, "Ne znam šta da odgovorim", appears only when the reply ends with a real question. Each door has one follow-up question. "Too long" and "Other form or tone" add a third.
- **The card reads exactly four facts:**
  - the user's selection in the reply, quoted verbatim;
  - one numbered list of 2–12 items. It adds a "which step?" row that quotes Claude's first words of each item. The row says "step" only in the it-didn't-work and is-it-safe branches, and "point" elsewhere;
  - whether the reply has code;
  - whether the reply ends with "?".
- **Language.** The card picks the language from function words in the user's last turns, never from diacritics.
  - A user who writes without diacritics gets templates without them.
  - Quotes are never altered.
  - Nothing is stored, and nothing leaves the page.
- **Tests.** Everything between `const QC_HEAD_MAX` and `/* end of the questions-card pure block */` is pure code, and `extension/test.mjs` tests it path by path. `scripts/screenshots/questions-check.mjs` walks the real card in Chromium (desktop in English, phone in Serbian).
- **Still in the code.** `askNow`, `MOVES_SYSTEM` and `/v1/next-steps` stay, unreachable from the UI, until 0.9.99 installs are retired. The store fields, listing, privacy policy, site and shipped README still describe the moves; they change with the release that ships the card.

**WebPowers** (`docs/webpowers-spec.md`). It adds a second tab and an empty-chat chip to the questions card, with the same rules: no model call, nothing stored, nothing sent.
- **Tabs.** The card's top screen carries two tabs: "Šta sad?" (the doors above) and "WebPowers".
- **WebPowers doors.** The WebPowers tab has four doors: Spec, Plan, Task and Review.
  - Their leaves live in `QC_LEAVES` under `s.`, `p.`, `k.` and `r.`.
  - The Task door's ref row reads "Which task?" and leads the message with "Task N of the plan (“…”)".
  - The test-result and task-review leaves need code in the reply.
  - "We're going in circles" appears after two Task inserts in the same chat, counted under `'wp:' + path` in `qcCircles`.
- **Detection.** `wpBuilding` decides whether the user is building something:
  - It matches a word list against the user's last three turns.
  - A named thing (app, sajt, skripta…) counts on its own.
  - A build verb counts only when the reply holds code.
  - Code alone never counts, because the code reply is where "It didn't work" lives.
- **What detection switches.** When `wpBuilding` says yes, the bubble reads "Building something?" and the card opens on the WebPowers tab.
- **Empty chat.** `wpOfferNew` puts one chip, "Building something? Spec first", above an empty `/new` composer.
  - It runs after the landing has found no staged brief (a brief wins the page).
  - It also runs on an in-app "New chat", which is an SPA path change that `tick()` watches.
  - The chip writes `s.new`, the spec-first ask with the idea as its slot.
  - `wpTendNew` removes it once the composer holds text the chip did not write, the path leaves `/new`, or a message appears.
- **Tests.** The WebPowers templates, doors and word list sit inside the pure block. `extension/test.mjs` and `scripts/screenshots/questions-check.mjs` cover them; the browser check also runs the `wp-desktop-en` and `wp-new-en` passes.

**Session read.** `captureTurns()` runs at click time and reads every `[data-testid="user-message"]` on the page.
- `fitTurns()` holds the drop policy:
  - The first turn is pinned, since it is the closest thing to a stated goal.
  - The oldest middle turns go first.
  - At least two turns always stay.
- A window that kept only the last *n* turns would pass every test and silently cut the head off every long session.
- **Known limit.** On a virtualised transcript only the rendered rows are in the DOM, so the capture can miss the head of the conversation, the part this feature depends on.
- The turn numbers `[i]` are capture positions, not conversation positions. Nothing may treat `[1]` as the start of the session; 0.9.58 did, and the moves reflected only the last exchange.
- `askNow` logs the turn count and the `i` range, so a truncated read can be recognised.

**Fork: "Same session, new chat"** (since 0.9.73). It still calls the model; the release after the card replaces it with a local carry.
- **When it shows.** `threadTokens()` estimates the page at chars/4. Above `LONG_THREAD_TOKENS`, the label row shows that number and the fork control (`costLine`).
- **How it works.**
  1. `askFork` reads the session the way `askNow` does and asks for a brief.
  2. The brief renders as one chip (`renderBrief`).
  3. Clicking the chip stages the brief in `chrome.storage.session` (`stageBrief`; two-minute TTL, consumed on read) and opens `https://claude.ai/new`.
  4. On that page, `collectBrief` → `takeBrief` → `insertPrompt` puts the brief in the composer. No URL prefill parameter is used.
- An empty brief renders the inert "Nothing to carry over." notice through `renderNothing`.
- **One line on the label row.** `weightLine` (0.9.74) shows at most one line, in this order of preference:
  1. the cost line;
  2. the fragments nudge: three short turns on a thread over `FRAGMENT_MIN_THREAD_TOKENS`;
  3. the model nudge: a short last turn without code while `MODEL_SEL` reads Opus.

  Nudges have no button and log `[CONTEXA] nudge — <why>`.

**Cowork** (`/cowork/cse_…`).
- **Reading the session.**
  - `coworkRead` takes the exact token count and the project id from the Claude Code Remote session record (`/v1/code/sessions/<id>`, sent with the page's own headers).
  - `coworkTurns` reads the user's turns from the head and the tail of the event stream.
- **Opening the project.** The fork chip opens `/cowork/project/<uuid>`.
  - `projectUuidOf` **decodes** that uuid from `chat_project_id` with no request at all. The id is `claude_proj_01` followed by the base58 form (Bitcoin alphabet, 22 characters, `1`-padded) of the uuid's 16 bytes.
  - `coworkProjectLookup` makes one call to the org's project list, only to show the project's name on the chip. A miss there is a note on the diag card, not a block.
- **If this exit breaks again, decode first; do not add a sixth source.** Releases 0.9.89–0.9.93 spent five rounds searching the API for a uuid it never carried.
- **Clipboard.** The click writes the brief to the clipboard before opening anything, because the clipboard cannot fail. With no url, the chip copies the brief and says so.
- Endpoints and headers: `HANDOFF.md` in `33kain/tokenbrake`.

**Selectors.** claude.ai's own elements are pinned constants near the top of the file: `SELECTORS`, `RESPONSE_SEL`, `STREAM_SEL`, `USER_MSG_SEL`, `ROW_SEL`, `SKIP_SEL`.
- The script never assumes a positive match. If claude.ai's structure changes, it goes quiet rather than break the page.
- When claude.ai changes, use the `selector-check` skill.

**Rendering safety.**
- Everything from the model or the page renders through `createElement` + `.textContent`/`.title`.
- The few `innerHTML` writes carry only static markup the extension owns: the row shell, the mascot SVG and the quiet card.
- The one interpolated value, the error card's text, goes through `esc()` first.
- Never interpolate model output or page text into `innerHTML`. This is AI-generated text rendered inside a third-party page.

## Design principles

These come from the "Design notes" in `README.md` and are deliberate, not oversights. They describe CONTEXA; they have not yet been reconciled with WebPowers (see the top).

- **Zero is a valid outcome.** There is no floor, no fallback, no minimum and no maximum. When there is nothing to offer, nothing shows, and the empty card says which cause produced it.
- **Never fake output.** Degraded states (quota, parse failure, network) say what happened. There is no canned fallback.
- **Clicking is the only input.** There is no free-text box. Material the user must supply becomes a `<paste here>` slot in the written prompt.
- **Every move is evidence-grounded** by a verbatim quote, checked on the server and also on the client for the own-key path.
  - A perfect quote does not prove a good row: a row copied from the reply's own list of options grounds flawlessly.
  - So `MOVES_SYSTEM` treats the reply as material, never as the subject.
  - Once a session has more than a couple of turns, at least one move must be earned by something the user wrote.
- **Moves are independent.** Each move is one job with one imperative verb.

Three documents in `docs/archive/desktop-project/` are still live despite the folder:
- `claude_CONTEXA-pattern-file.md`: read Part Two before editing `MOVES_SYSTEM`, and Part Three before trusting a console number.
- `CONTEXA-0.9.27-capability-moves.md` holds the original audience decision. Its "not senior developers" line was replaced on 2026-12-03 (see the top).
- `CONTEXA-monetization-split.md`: any paid tier sells state, not inference. A pasted API key defeats any tier whose benefit is more calls or better prompt text.

Everything else under an `archive/` folder is finished work: history, not a to-do list.

## Repo layout

```
extension/            Chrome extension (MV3), the canonical source
worker/               Cloudflare Worker, the hosted backend
build.mjs             extension/ -> build-ready/ + store zip, plus the invariant checks
publishing/           store listing (STORE-LISTING.md), privacy policy, submission notes
publishing/website/   the static site (Cloudflare Pages)
store-assets/         listing images, promo tiles, mascot sources
scripts/              hand-run tooling (scripts/README.md)
  screenshots/        store slides (slides.html + render-slides.mjs); real-extension checks against a mock claude.ai (capture.mjs, questions-check.mjs)
  promo/, website/    promo tiles and the site's social/touch images, rendered from HTML
  gsc/                weekly Search Console report -> seo/reports/ (seo/ is local and untracked)
  archive/            one-off scripts from closed investigations
.claude/skills/       release, edit-prompt, parity-fix, selector-check, screenshots, steward
docs/                 webpowers-spec.md (proposal), history-mining-audit.md, token-savings-thesis.md; docs/archive/ is provenance
ab-results/real/      tokenbrake brake-1 session reports (2026-09-06 to 2026-09-10)
```

The root files `LISTING.md`, `SUBMISSION.md` and `SETUP-FOR-FRIENDS.md` are thin pointers or install notes. The live listing copy is `publishing/STORE-LISTING.md`.
