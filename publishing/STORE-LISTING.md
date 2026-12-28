# CONTEXA — Chrome Web Store listing copy

**Do not paste from this file.** Run `node scripts/store-text.mjs` and paste from
`store-text/1-description.txt`. On 2026-12-28 this whole file, notes included, went
into the description field, and 0.9.101 was rejected for keyword spam.

This is where the listing text is kept and edited, next to the code it has to match.
Nothing outside the repo is a copy of it. Earlier texts are in git history.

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
Claude has just answered. Now what do you say? CONTEXA writes your next message for you: take it, change it or ignore it. You always send it yourself.

YOUR NEXT MESSAGE, ALREADY WRITTEN

After each reply, and when you come back to a chat, one suggestion appears in a small bubble above the message box. It is based on the reply and on what you wrote earlier in that chat, in your language and about as long as you usually write. Press Tab or click to put it in the box. Start typing and it is gone. Where it needs something only you know, it leaves a [blank] for you instead of making it up.

This is off until you turn it on. The extension asks first and tells you what it sends.

OR ONLY WHEN YOU ASK

Prefer to choose? Press Not now, and use the yellow button above the box whenever you want ideas. You get up to four suggestions, each one a complete request in your own words. When nothing in the conversation calls for one, you get none.

WHEN A CHAT GETS LONG

Each time you send something, the whole conversation is read again, so a long chat uses up your limit faster. Past about 12,000 tokens you see how much is re-read, next to a button: Same session, new chat. Press it to get a short brief with the goal, what is settled and what is still open. A new chat opens with the brief in the box, for you to read, edit and send. A brief is a summary, so on a thread where every detail still matters, stay.

Measured on a live session of 689,000 tokens: five messages used 9% of the five-hour usage limit in the long chat, and the same five used 3% after the brief.

HOW TO USE IT

1. Install the extension and open a conversation on claude.ai.
2. When a reply finishes, press Turn on or Not now.
3. Turned on: press Tab to take the suggestion, edit it if you like, and send it.
4. On a long chat, press Same session, new chat, and read the brief before you send it.

It is free: 20 automatic messages and 20 presses of the button a day. No account, no sign-up, no API key needed.

PRIVACY

• It runs only on claude.ai.
• With automatic messages off, nothing about your conversation is sent until you press a button.
• With them on, what you wrote in the open chat and the latest reply are sent after each reply and when you open a chat. You can turn this off at any time in the settings.
• What is sent goes to our server, which passes it to Anthropic to write the suggestion and does not store it. If you add your own API key, it goes straight from your browser to Anthropic instead, and the key is stored only on your device.
• The most that is ever sent: 40 of your messages, 12,000 characters in total, and 6,000 characters of the latest reply. Earlier replies are never sent.
• To read your side of a long conversation whole, the extension asks the site's own API from your browser, with your existing login.
• It also reads the text in the message box, to know when you have sent something and to stay out of your way while you type. That text stays on your device, in memory, and is never stored or sent.
• No tracking, no analytics, no advertising, and nothing sold or shared.

Privacy policy: https://github.com/33kain/contexa/blob/main/publishing/PRIVACY.md
Source code: https://github.com/33kain/contexa

CONTEXA is an independent project. It is not affiliated with, endorsed by, or sponsored by Anthropic.
```

**The last line is mandatory and must never be softened**, whatever else in
this file changes.

**Keep names rare.** The store counts "unnatural repetition of the same keyword more
than 5 times" as keyword spam (Listing Requirements, read 2026-12-28). The text said
CONTEXA 17 times until 0.9.102. `extension/test.mjs` allows five for each name.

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
- Screenshots: `publishing/screenshots/`, rendered 2026-12-28 for 0.9.101 from
  `scripts/screenshots/slides.html` — designed illustrations rather than
  captures, each footed `Illustrative demo`. Upload in filename order: the
  automatic message leads, because this copy does.
- The live listing went to 0.9.68 on 2026-09-01. Check it against this file
  before pasting; this file is what it is supposed to say.
