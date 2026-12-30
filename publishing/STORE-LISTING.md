# CONTEXA — Chrome Web Store listing copy

**Do not paste from this file.** Run `node scripts/store-text.mjs` and paste from
`store-text/1-description.txt`. On 2026-12-28 this whole file, notes included, went
into the description field, and 0.9.101 was rejected for keyword spam.

This is where the listing text is kept and edited, next to the code it has to match.
Nothing outside the repo is a copy of it. Earlier texts are in git history.

---

## Name — 45 char limit

```
CONTEXA for Claude: next message, save tokens
```

*45 characters, exactly the limit.* Byte-identical to `name` in
`extension/manifest.json`. The line after the brand says
what the product does first, in the words of the site and of screenshot 1, and then
what it does on a long chat, in the words people search the store with. It was
"Save tokens" from 0.9.95 to 0.9.102, and "Your next message" in 0.9.103; "Claude" stays in the name because it is the
single most obvious search term, and "for Claude" is the third-party form —
the product is not first-party and the description says so.

Do not put Anthropic's wordmark or logo on any store asset, and do not let the
name read as first-party. The reasoning is in `SUBMISSION.md` § "The name, and
the one policy call worth remembering".

---

## Short description — 132 char limit

```
Writes your next message on claude.ai: take it or ignore it, you send it. Long chat? Continue in a new one and save tokens.
```

*123 characters.* Changed for 0.9.104. **This is the `description` field in `extension/manifest.json`,
verbatim.** Keep it that way — two copies of one sentence is how the last three
surfaces drifted.

---

## Detailed description — 16,000 char limit

```
YOUR NEXT MESSAGE, WRITTEN

After each reply, one suggested prompt appears above the message box, based on the latest reply and on what you wrote in that chat. Press Tab to take it, or start typing and it is gone. You always send it yourself.

It is off until you turn it on. Prefer to ask for ideas only when you want them? Press Not now, and use the yellow button instead.

LONG CHAT? CONTINUE IN A NEW ONE AND SAVE TOKENS

Every message re-reads the whole chat, so a long one uses up your usage limit faster. On a long chat a button appears: Same session, new chat. Press it, and a new chat opens with a short brief in the box: the goal, what is settled, what is still open. Read it, change it, send it.

Measured on one live session of 689,000 tokens: the same five messages used 9% of the five-hour limit before, and 3% after.

FREE

20 automatic messages and 20 button presses a day, both buttons together. No account, no API key needed.

PRIVACY

• CONTEXA runs only on claude.ai. Until you turn automatic messages on, nothing about your chat is sent unless you press a button.
• With them on, your messages in the open chat and the latest reply are sent after each reply and when you open a chat. You can turn this off at any time.
• They go to our server, which passes them to Anthropic to write the suggestion and does not store them. With your own API key they go straight to Anthropic.
• To read a long chat whole, the extension asks the site for it from your browser, with your existing login. Text you have not sent yet is read only on your device, and never stored or sent.
• No tracking, no analytics, no ads.

Privacy policy: https://github.com/33kain/contexa/blob/main/publishing/PRIVACY.md
Source code: https://github.com/33kain/contexa

CONTEXA is an independent project. It is not affiliated with, endorsed by, or sponsored by Anthropic.
```

**The last line is mandatory and must never be softened**, whatever else in
this file changes.

**Kept short on purpose.** Halved on 2026-12-30 at the owner's request. The store prints the
short description right above this text, so it does not open by saying the same thing again.
The exact limits (40 messages, 12,000 and 6,000 characters) are in `publishing/PRIVACY.md`.

**Keep names rare.** The store counts "unnatural repetition of the same keyword more
than 5 times" as keyword spam (Listing Requirements, read 2026-12-28). The text said
CONTEXA 17 times until 0.9.102. `extension/test.mjs` allows five for each name.

---

## Category

**Productivity, Workflow & Planning**, as the live page shows it (2026-12-30). The store has no
field for tags: words work only through the name and the two descriptions.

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
- Screenshots: `publishing/screenshots/`, five frames, rendered 2026-12-30 (1-4 for 0.9.103, 5 for 0.9.104) from
  `scripts/screenshots/slides.html` — designed illustrations rather than
  captures, footed `Illustrative demo` where they draw the product. Upload in filename order: the
  automatic message leads, because this copy does.
- The live listing went to 0.9.68 on 2026-09-01. Check it against this file
  before pasting; this file is what it is supposed to say.
