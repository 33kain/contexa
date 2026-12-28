# CONTEXA — Chrome Web Store listing copy

**This file is the listing. Rewritten for 0.9.95 around the motto that replaced
"Every token earned": save tokens. The name and short description changed with
it, so the package changed too (both are manifest fields), and the detailed
description now leads with the measured number.** Earlier: written for 0.9.68,
detailed description repositioned on 2026-09-01.

It used to be a tombstone pointing at a project doc outside the repo, on the
argument that a file duplicating the listing drifts from it. That argument was
right and its conclusion was wrong. Keeping the copy outside meant nobody
working in the repo could check it, and at 0.9.68 nobody could say whether the
live listing still advertised suggestion chips — a mechanism deleted at 0.9.30.
The copy now lives here, versioned with the code that has to match it, for the
same reason `publishing/PRIVACY.md` is now the URL the listing points at.

**So there is one copy, and it is this one.** If you paste from anywhere else,
you are pasting from something nothing updates. The chip-era text is in git
history, which is all it was ever being kept for.

---

## Name — 45 char limit

```
CONTEXA for Claude - Save tokens
```

*32 characters, 13 under the limit.* Byte-identical to `name` in
`extension/manifest.json`. The line after the brand is the motto;
the thesis behind it is `docs/token-savings-thesis.md`, written under the older
wording "every token earned", which stays as the test, not the name; "Claude" stays in the name because it is the
single most obvious search term, and "for Claude" is the third-party form —
the product is not first-party and the description says so.

Do not put Anthropic's wordmark or logo on any store asset, and do not let the
name read as first-party. The reasoning is in `SUBMISSION.md` § "The name, and
the one policy call worth remembering".

---

## Short description — 132 char limit

```
Writes your next message on claude.ai: take it or ignore it, you send it. Long chat? Carry it into a new one and save tokens.
```

*125 characters.* Changed for 0.9.101. **This is the `description` field in `extension/manifest.json`,
verbatim.** Keep it that way — two copies of one sentence is how the last three
surfaces drifted.

---

## Detailed description — 16,000 char limit

```
Every message you send on claude.ai is processed with the whole conversation behind it. Forty messages in, each new one costs a forty-message read, and your usage limit goes with it. CONTEXA is a free Chrome extension that writes your next message so it lands the first time, and when a thread has grown heavy it hands you the exit.

YOUR NEXT MESSAGE, ALREADY WRITTEN

Claude has just answered. Now what do you say? CONTEXA reads the reply and your own messages in that chat and writes the one message you might send next, in your language and about as long as you usually write. It appears in a small bubble above your message box, after each reply and when you come back to a chat. Tab or a click puts it in the box. Start typing and it is gone. Where it needs something only you know, it leaves a [blank] for you to fill in instead of making it up.

This is off until you turn it on. CONTEXA asks you first and tells you what it sends. If you say no, you keep the button described below.

MEASURED, NOT MODELLED

Five messages sent in a 689,000-token session used 9% of the five-hour usage limit. The same five, sent after Same session, new chat in the new conversation it opened, used 3%. Three times cheaper per message, on a live session, the same model on both sides, read off the usage page before and after. On five sessions from 14,000 to 689,000 tokens, the brief that replaced the thread was between 313 and 444 tokens every time. The measurement, and everything that could bias it, is in the open-source repository.

WHEN THE THREAD GETS HEAVY: SAME SESSION, NEW CHAT

Past about 12,000 tokens, the CONTEXA card shows how much is re-read on every send and offers Same session, new chat. Press it and CONTEXA writes a brief from your side of the conversation: the goal, what is settled, what is open. It opens a new conversation (on Cowork, a new session in the same project) with the brief already in the message box. You read it, change it, and send it. The next thread starts at a few hundred tokens instead of a few hundred thousand. The brief is a summary and says so: what it does not carry stays behind, so on a thread where every detail still matters, stay.

OR ONLY WHEN YOU ASK: FOUR MESSAGES TO CHOOSE FROM

With automatic messages off, nothing is written until you want it. When Claude finishes a reply, a small mascot appears above your message box. Press it and CONTEXA reads your own messages across the whole conversation, not just the last answer, and offers up to four next messages, each one complete: one ask, in your words, ready to send. Pick one and it lands in your box, whole. You edit it and send it yourself. A message that cannot draw a clarifying question is a round trip that never happens, and on a long thread the round trip is the expensive part.

Where a prompt needs something only you have, CONTEXA marks the spot as <paste here> instead of inventing it. Where the conversation already settled something, it may add a line starting "Assume:", so you change it before sending rather than discover it in the answer.

NOTHING HAPPENS UNTIL YOU SAY SO

Until you turn automatic messages on, the mascot and that one question are all that appears on its own. Nothing about your conversation goes to our server or to Anthropic, and nothing counts against your daily allowance, until you press.

WHEN IT HAS NOTHING TO SAY, IT SAYS NOTHING

Each of the four messages has to be earned by something actually said in the conversation, by you or by Claude, and that is checked before anything reaches your screen. Nothing earned, nothing offered. On a one-question chat that is the usual result, and the correct one.

WHAT IT WILL NOT DO

It will not send anything on your behalf, ever. It will not rewrite what you typed; there is nothing to type into. It will not grade your prompts, overlay your message box, or keep a conversation going on its own. When something goes wrong, a limit reached or a network failure, it tells you what happened instead of showing canned suggestions.

HOW TO USE IT

1. Install it and open a conversation on claude.ai.
2. When a reply finishes, CONTEXA asks whether it should write your next message. Press Turn on, or Not now.
3. Turned on: the message appears above your box. Press Tab or click it, edit if you want, and send it when you are ready. Not now: press the mascot whenever you want messages to choose from.
4. On a long thread, press Same session, new chat, read the brief, click the chip. The new conversation opens with the brief in the box.

No account. No sign-up. No API key needed. Free every day: 20 automatic messages, and 20 presses of the button. With your own Anthropic API key requests go straight from your browser to Anthropic, so nothing passes through our server at all.

PRIVACY, PLAINLY

• CONTEXA runs only on claude.ai. It touches no other site.
• Automatic messages are off until you turn them on. If you do, CONTEXA sends your own messages from the open chat and Claude's latest reply after each reply and when you open a chat. You can turn them off at any time in the settings.
• With automatic messages off, nothing is sent until you press. A reply you never ask about never leaves your browser.
• When you press, CONTEXA sends your own messages from that conversation and the reply you just received. Claude's earlier replies are never sent. Same session, new chat sends the same two things and gets a brief back; the brief stays in your browser until the new conversation opens.
• To read your side of a long conversation whole, CONTEXA asks claude.ai's own API from your browser, with your existing login. That reading stays on your device.
• To know when you have sent a message, and to stay out of the way while you type, CONTEXA reads the text in your message box. That stays on your device, in memory, and is never stored or sent.
• Hard limits: at most 40 of your messages, 12,000 characters in total, and 6,000 characters of the reply. The backend enforces these itself.
• Your conversation text is never stored. It is used to write the messages and then discarded.
• No accounts, no profiles, no tracking, no analytics, no advertising, and nothing sold or shared.
• Your API key, if you provide one, stays on your device and goes only to Anthropic.

Full policy:
https://github.com/33kain/contexa/blob/main/publishing/PRIVACY.md

CONTEXA is open source: https://github.com/33kain/contexa

CONTEXA is an independent project. It is not affiliated with, endorsed by, or sponsored by Anthropic.
```

**The last line is mandatory and must never be softened**, whatever else in
this file changes.

---

## Category

**Productivity.** Secondary, if offered: Workflow & Planning.

---

## Homepage URL

```
https://contexa-website.pages.dev/
```

Store listing tab, *Homepage URL*. Empty until 0.9.99: the site existed but the
listing never linked to it. The same address is `homepage_url` in
`extension/manifest.json` since 0.9.99, the *Website* link on
`chrome://extensions`; if the site ever moves, both change together.

---

## Before you paste

- The four review-facing fields — single purpose, permission justifications,
  data usage, certifications — are **not** here. They are in `SUBMISSION.md`,
  and they are written to match this copy. If you change what the product reads
  or sends, all three files move in the same release.
- Screenshots: `publishing/screenshots/`, rendered 2026-09-26 for 0.9.98 from
  `scripts/screenshots/slides.html` — designed illustrations rather than
  captures, each footed `Illustrative demo`. Upload in filename order: the new
  chat leads, because this copy does.
- **For 0.9.101 none of the five shows the bubble.** What they show is still
  there (with automatic messages off, and on long threads), so they are not wrong,
  but the first thing a new user meets is missing. A new first slide is the one
  worth making.
- The live listing went to 0.9.68 on 2026-09-01. Check it against this file
  before pasting; this file is what it is supposed to say.
