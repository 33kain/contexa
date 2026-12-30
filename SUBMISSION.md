# CONTEXA — Chrome Web Store: the review-facing declarations

**This is no longer a submission walkthrough.** The account exists, the item is
uploaded, 0.9.102 is approved and **Public**. Steps 1–7 of the old version
described a first-time unlisted launch and every one of them is done.

**What this file is now:** the four fields a *reviewer* reads, kept accurate, so
that an update or a rejection reply never has to be improvised. Rewritten
2026-08-26, because every word of the previous version described the chip-era
product — including the permission justifications, which is the dangerous half.

**Revised 2026-08-31 for 0.9.68, and the reason is the point.** History mining
changed *what leaves the browser* — from one exchange to the user's own messages
across the whole conversation — and every field below still described one
exchange. The direction matters: the previous drift (chip-era text) overstated
what the extension did, which invites scrutiny; this one **understated what it
reads**, which is a misrepresentation. The backend justification claimed it
received "only the user's latest message and the reply just received" while the
worker had been receiving the session for nine versions.

That is twice this file has gone stale behind a pivot, so the lesson is not "be
more careful": **a release that changes what crosses the network is not shippable
until these four fields are re-read.** Nothing in the test suite can catch this —
the suite proves the code does what it does, not that this document says so.

**What this file deliberately does NOT contain: the store description.** That
lives in `publishing/STORE-LISTING.md` and nowhere else. Public-facing copy →
that file. Review-facing declarations → here. No overlap, nothing to drift.

The two are written to agree, and that is not optional: a reviewer reads the
description and these declarations side by side. If what the product reads or
sends ever changes, both move in the same release, along with
`publishing/PRIVACY.md`.

---

## Already done — do not redo

- **Developer account**, $5 paid, publisher name set.
- **Item uploaded and approved.** 0.9.47 cleared review, then 0.9.54, then
  0.9.98 on 2026-09-27, then **0.9.99 on 2026-10-05**, the live package now.
- **0.9.97 submitted for review 2026-09-21** (the first upload since 0.9.54).
  The worker was deployed at 0.9.97 the same day (`/v1/health` reports it), so
  until review clears, installs still on 0.9.54 are talking to a worker that
  no longer reads their request shape.
- **0.9.98 submitted for review 2026-09-26**, replacing 0.9.97 in the queue
  (0.9.97 was withdrawn before it cleared). New screenshots, promo tiles and
  both descriptions went up with it.
- **Worker deployed at 0.9.99 2026-09-26** (`/v1/health` reports it), ahead of
  the 0.9.99 package: its one behaviour change, a shared `extractJson`, only
  salvages more replies, so 0.9.98 clients lose nothing. 0.9.99 (that fix plus
  the living-C mascot) is built on `main` and goes up next.
- **0.9.98 approved 2026-09-27.** Installs left 0.9.54 for a client that
  speaks the worker's current request shape, so the gap the 0.9.97 note
  describes is closed.
- **0.9.99 submitted for review 2026-09-27**, with the listing's Homepage
  URL (`https://contexa-website.pages.dev/`) and screenshots 1 and 5 replaced
  for the living-C mascot. Worker and website were already at 0.9.99.
- **0.9.99 live 2026-10-05.** The same day the worker's `ANTHROPIC_API_KEY`
  was rejected upstream (401) and was replaced; hosted moves verified after.
  Set the secret only from a real terminal: `wrangler secret put` without a
  TTY uploads an empty value.
- **0.9.100 submitted for review 2026-12-28 and live the same day**: the fix for
  the mascot that had stopped appearing. Worker and website at 0.9.100 too.
- **0.9.101 submitted and rejected 2026-12-28**, keyword spam (*Yellow Argon*). Not
  the package: the description field had received the whole of
  `publishing/STORE-LISTING.md`, notes included. 0.9.100 stays live.
- **0.9.102 goes up in its place**, with a shorter description (each name five times
  at most) and every field pasted from `store-text/`, which
  `node scripts/store-text.mjs` writes. The fields below are written for the
  automatic message: it sends text without a press for users who turned that on, and
  the fields 0.9.100 was reviewed with say it never does. Worker at 0.9.102 the same day.
- **0.9.102 live 2026-12-29** (the store page shows that version and date).
- **0.9.103 goes up next**: the new name and short description, the shorter detailed
  description, four new screenshots and both promo tiles. What the extension reads
  and sends has not changed, so the fields below stay as they are.
- **Visibility: PUBLIC** as of 2026-08-26. The control was greyed out for days
  and finally unlocked.
- **`ALLOWED_EXTENSION_IDS` pinned to `phhamigkjeeabbjncpmhkppkjccfglhb`** —
  visible in the deploy bindings. The worker now refuses every other origin, so
  the "anyone with the Worker URL can spend your budget" hole is closed.
- **Privacy policy URL** — repointed 2026-09-01, see below.

### ✅ Privacy policy URL repointed at the repo file — 2026-09-01

The listing declares **Personal communications**, and Chrome requires a policy
URL when you declare data collection. Until today that URL was a **gist**
created from the pre-0.9.53 `PRIVACY.md`, wrong in both directions: it said
conversation text is sent *when a Claude reply finishes* (untrue since 0.9.53),
and it said CONTEXA *"does not read your conversation history"* (untrue since
the history-mining pivot — the direction that gets an item removed).

Privacy tab → *Privacy policy URL* now points at:

```
https://github.com/33kain/contexa/blob/main/publishing/PRIVACY.md
```

The repo is public and that URL renders the policy as formatted markdown,
already serving the corrected 0.9.68 text. This makes `publishing/PRIVACY.md`
the single source: it updates when you push, so the policy and the code cannot
describe different products again. The trade is that the published policy is
whatever is on `main` at that moment — which is the point, and the discipline
it demands is that `publishing/PRIVACY.md` is never treated as a scratch file.

---

**Do not paste from this file.** Run `node scripts/store-text.mjs` and paste from
`store-text/`. On 2026-12-28 the top of this file, cut at the field's 1,000
characters, stood in *Single purpose* of the rejected submission.

## Privacy tab — single purpose

```
CONTEXA has one purpose: to help the user write their next message inside
conversations on claude.ai. It asks the user first, above the message box, whether
it should write that message automatically, and says there what would be sent,
when and where. If the user presses "Turn on", then after each Claude reply and
when a chat is opened CONTEXA reads that reply together with the user's own
messages in the same conversation and shows one suggested next message above the
message box. Until then, or after "Not now", it shows a button instead and does
the same only when the button is pressed. Pressing Tab or clicking places a
suggestion in the page's message box for the user to read, edit and send
themselves. The extension never sends a message on the user's behalf.
```

## Permission justifications — one per permission, all required

**These were the most dangerous stale text in the repo.** The previous version
told reviewers the content script *"detects when a Claude reply has finished
rendering, reads the text … and inserts the user's chosen prompt"* — describing
an extension that acts on a reply automatically. Ours acts on a **press**. A
justification that overstates what an extension does invites exactly the
scrutiny it was written to avoid.

`storage`
```
Stores the user's own settings on their device: whether the extension is enabled,
whether the user turned automatic messages on, their optional Anthropic API key, and a randomly generated anonymous token used
solely to apply a fair-use daily limit. No browsing data is stored, and none of
this is transmitted to us.
```

`https://claude.ai/*`
```
This is the only site the extension operates on and is essential to its single
purpose. The content script detects when a Claude reply has finished rendering
and reads the text of that reply. Nothing is transmitted at that point unless the
user has turned automatic messages on. The extension uses the reply and the
user's own messages in that conversation — their messages only, never Claude's
earlier replies, and bounded to 40 messages and 12,000 characters — to write
suggested next messages, either when the user presses its button or, after the
user has pressed "Turn on" in the in-page question, after each reply and when a
chat is opened. It also reads the text in the page's message box, on the device
only, to recognise a message the user has just sent and not to cover their typing;
that text is held in memory and never stored or transmitted. Only a suggestion the
user takes, with Tab or a click, is placed in the page's message box. The extension never submits a message.
```

`https://api.anthropic.com/*`
```
Used only when the user has chosen to supply their own Anthropic API key. In that
mode the extension calls the Anthropic Messages API directly from the browser, so
the user's key and conversation text never pass through any server of ours.
```

`https://contexa-api.michu110899.workers.dev/*`
```
The extension's own backend, for users who have not supplied their own API key.
It is contacted when the user presses the extension's button, and, only if the
user has turned automatic messages on, after each reply and when a chat is
opened. It receives the user's own
messages from the current conversation and the reply just received — never
Claude's earlier replies, and bounded to 40 messages and 12,000 characters —
forwards them to Anthropic's API, returns the result, and stores none of it.
```

**When the dashboard shows one *Host permission justification* field** instead of one
per address, this covers all three in its 1,000 characters:

`all hosts in one field`
```
https://claude.ai/* is the only site the extension runs on. The content script reads
Claude's finished reply and the user's own messages in that conversation (at most 40
messages and 12,000 characters, never Claude's earlier replies) to write a suggested
next message. It does so when the user presses its button or, only after the user has
pressed "Turn on" in the in-page question, after each reply and when a chat is opened.
It also reads the text in the message box, on the device only, never stored or sent. A
suggestion goes into the box only when the user takes it. The extension never submits
a message.

https://contexa-api.michu110899.workers.dev/* is our own backend, for users without an
API key. It receives only that text, passes it to Anthropic's API, returns the result
and stores none of it.

https://api.anthropic.com/* is used only if the user adds their own Anthropic API key.
Requests then go straight from the browser and never pass through our server.
```

## Data usage — declare these three, and only these three

- **Authentication information** — the user's optional API key, stored locally.
- **Personal communications** — the user's own messages from the current
  conversation, plus the reply just received, sent for processing when the user
  presses the button, or automatically **only after the user has turned that on**.
- **Website content** — the text of the current reply, read from the page, plus
  the user's own messages, read at the moment of the press, or, with automatic
  messages on, when the reply has finished or the chat is opened. The text in the
  message box is read on the device and never leaves it.

Leave unchecked: personally identifiable information, health, financial,
location, web history, user activity.

**0.9.101 adds no category, but it changes the moment.** The same two things can now
go out without a press, for users who said yes. The store's rule for that is a
disclosure inside the product and an affirmative action that agrees to it
(program policies: *Disclosure requirements* and the *User Data FAQ*, read
2026-12-28). Where that is in the code: the question in `next-message.js`
(`fill.ask`); the answer in `background.js` (`autoState`, `setAuto`), which
refuses the request without it, whatever the page script does. Tab, typing and
clicks made by the page do not count as a yes. An update turns nothing on. If what
is sent, when, or where changes, raise `AUTO_CONSENT` and everyone is asked again.

**0.9.94 adds nothing to declare.** Start fresh sends the same two categories
(the user's own messages and the reply) on a second button; the reading now
goes through claude.ai's own API from the user's browser instead of the visible
page, and on a Cowork session reads the session record and events — all still
"Website content", all still on the device until a press. The policy says so
as of 5 September 2026.

**Why "Website content" stays declared even though nothing auto-sends.** Reading
is still eager, but only part of it: at reply completion the content script reads
**the reply, and only the reply**, so it knows what the button refers to. The
user's own messages are not read until the press. Transmission was already behind
the press; since 0.9.53 the larger half of the *reading* is too. We declare the
reading and the sending separately and keep the declaration the wider of the two
— which is the right direction for a declaration to be wrong in, and the reason
not to quietly drop a category that is still accurate.

## Certifications — tick all three; all are true of this build

- I do not sell or transfer user data to third parties outside of approved use cases
- I do not use or transfer user data for purposes unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending

---

## If a reviewer pushes back

**Read the exact policy clause cited, fix only that, and resubmit noting what
changed.** Do not volunteer changes to anything they did not raise.

**Never re-paste from an old copy of this file.** Old copies described
suggestion chips, a mechanism gone since 0.9.30, and the auto-firing card, gone
since 0.9.53. If a field needs text, take it from this document (review-facing
fields) or `publishing/STORE-LISTING.md` (public-facing copy). Nothing else in
the repo is listing copy, and nothing outside it is either.

**The three questions most likely to come up, and the honest answers:**

*Why does it send text without a click?* It does only for users who pressed "Turn
on" under a question that says what is sent, when and where. The suggestion has to
be there when the user is about to type, which is right after a reply and on
coming back to a chat. Everyone else keeps the button. *Not now* is one click and
is not asked again; the switch is in the settings. If a reviewer objects to
sending when a chat is **opened**, that is the part to give up first: it is the
`entry` branch in `next-message.js`, and the rest works without it.

*Why does it need a remote server?* Because the audience is people without an
Anthropic API key. Users who supply their own key never touch our backend at all
— that path is in the product, not a promise.

*What does it do with the conversation?* Reads the reply in the page, and the
user's own messages from that conversation — their messages only,
bounded to 40 and 12,000 characters. Sends that on a press, or automatically for
users who turned that on; the backend
forwards it to Anthropic and stores nothing. There is no database. This is
checkable in the source, which is why it is safe to say plainly.

---

## The name, and the one policy call worth remembering

Shipped name: **`CONTEXA for Claude - Your next message`** (0.9.103; `CONTEXA for Claude - Save tokens` from 0.9.95, `CONTEXA for Claude - Every token earned` until 0.9.94).

An earlier version of this file argued "Claude" must be absent from the name.
**That was over-cautious.** The impersonation policy is about false endorsement —
*don't represent that your product is authorized by, endorsed by, or produced by
another company* — not about naming the service an extension works with. The name
leads with our own brand, describes a function, and the description carries an
explicit non-affiliation line, which is **mandatory and must never be softened**.

**What WOULD be real risk:** a name that reads as first-party (`Claude Prompts`,
`Claude Assistant`), Anthropic's wordmark or logo on any store asset, or copy
implying review, partnership or endorsement.

---

## Two operational notes that changed meaning

**Do not install from the store on the development profile.** The old version
said to remove the unpacked copy after going live. That advice assumed one
install. Mili deliberately keeps the unpacked build for own-key testing — so on
that profile, the store copy must NOT also be installed: two installs means two
cards and two `card mounted` lines at different versions, which is watch
criterion M and has already caused contaminated readings once.

**The cost table in the old version was Haiku-era arithmetic and understated by
half.** With Sonnet 5, a user at the 20/day cap costs roughly **$0.16/day**, not
$0.08; at 50/day roughly **$0.40**. Ten friends at the cap is nearer $48/month
than the $24 previously written.

But the cap is no longer the number that matters. **The old claim that "you hit
20/day yourself in a single day of use" was true under auto-fire, where every
reply spent one call whether or not anyone looked at it.** Since 0.9.53 nothing
is spent until a press, so typical use sits far below the cap and the worst case
is the only case the cap describes. **Do not raise the limit on the old
reasoning** — the reasoning was retired by the mechanism. If it is ever raised,
raise it on observed usage.

**And whatever number is quoted anywhere public, take it from
`DEVICE_DAILY_LIMIT` in `worker/src/index.js`** (`AUTO_PER_DAY` for automatic
messages). The store listing said 10 for
three days while the code enforced 20.

---

## What to ask real users

Not "do you like it." Ask:

1. Did you press the button, or ignore it? *(This is now the first question —
   watch criterion O. If nobody presses it, the unbidden card was the product.)*
2. Of the prompts it wrote, how many said something you wouldn't have written?
3. Are you still pressing it in week two?

Question 1 is the one the on-demand release put at risk. Question 3 decides
whether it has a future.
