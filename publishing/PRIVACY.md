# CONTEXA — Privacy Policy

**Last updated: 28 December 2026**

CONTEXA is a browser extension that helps you write your next prompt inside
conversations on claude.ai. When Claude finishes replying, CONTEXA offers you a
button. If you press it, it reads that reply together with your own earlier
messages in the same conversation, and offers you up to four next messages —
each one already written. Clicking one puts it in your message box. On a long
conversation the same card also offers **Same session, new chat**: pressing it reads the
same text and writes a short brief for a new conversation, which is put in the
new conversation's message box for you to read and send.

From version 0.9.101 CONTEXA can also write your next message **automatically**:
after each reply, and when you open a chat. That is **off until you turn it on**.

**Nothing about your conversation leaves your browser unless you press one of
those buttons or have turned automatic messages on.** This policy describes exactly what data the extension handles, where
it goes, and how long it is kept.

CONTEXA is an independent project. It is not affiliated with, endorsed by, or
sponsored by Anthropic.

---

## The short version

- **Automatic messages are off until you say yes.** CONTEXA asks first, above
  your message box, and says there what it would send, when and where. If you
  press *Turn on*, it sends your own messages from the open chat and Claude's
  latest reply after each reply and when you open a chat. If you press *Not now*
  or do nothing, it does not. You can change your mind in the settings.
- **With automatic messages off, nothing is sent anywhere until you click.**
  After a reply, CONTEXA shows a button and makes no request to our server or to
  Anthropic until you press it.
- When you do, it sends **your own messages from that conversation, plus the
  reply you just received**, to be processed by Anthropic's API. One click, one
  request.
- **Claude's earlier replies are never sent** — only your own messages and one
  reply: the one you pressed the button under, or, with automatic messages on,
  the latest one.
- **Same session, new chat sends the same two things** and gets back a brief of a few
  hundred words instead of next messages. The brief waits in your browser for
  at most two minutes until the new conversation opens, then goes into its
  message box. It is not sent anywhere.
- **To read your side of the conversation, CONTEXA asks claude.ai itself**, the
  same way the page does, with your existing login — because the page only
  holds the part of a long conversation that is on screen. That reading stays
  on your device.
- **There are hard limits on how much that can be**: at most 40 of your
  messages, 2,000 characters each, 12,000 characters in total, and 6,000
  characters of the reply. The backend enforces these itself, so they hold
  whatever the extension sends.
- Your conversation text is **never stored** — it is used to write the suggested
  messages in that moment and then discarded.
- There are **no accounts, no profiles, no tracking, no analytics, and no
  advertising**. Nothing is sold or shared for marketing.
- If you supply your own Anthropic API key, the text goes **directly** from your
  browser to Anthropic and never touches our server at all.

---

## What data is processed

### Conversation content

When a reply finishes, CONTEXA reads **that reply**, so that it knows what the
button it shows you would be about, and **the size of the conversation**, so
that it can tell you when it has grown large enough that a fresh one would be
cheaper. To measure that size it reads the conversation through claude.ai's own
API, from your browser, with your existing login — on an ordinary chat, the
conversation; on a Cowork session, the session record (which carries the exact
token count and the project the session belongs to) and its recent events.
**All of that reading stays on your device.** With automatic messages off,
nothing is sent to CONTEXA's backend or to Anthropic until you press a button.

When you press the button, CONTEXA then reads and sends two things:

1. **Your own messages in that conversation** — at most 40 of them, up to 2,000
   characters each and 12,000 characters in total. If the conversation is longer
   than that, your first message is always kept, because it is usually where you
   said what you were trying to do; the oldest middle ones are dropped.
2. **Claude's reply you just received** (up to 6,000 characters).

These limits are applied twice: by the extension before it sends, and again by
the backend before anything is forwarded to Anthropic. The second one is what
actually binds.

**Same session, new chat** reads and sends exactly the same two things, under the same
limits, and gets back a brief instead of next messages. The brief is held in the
extension's session storage for at most two minutes, until the new conversation
opens, then placed in its message box and removed from storage. It is never
sent anywhere; you read it and decide whether to send it.

**Automatic messages** (from version 0.9.101, only if you turned them on) read
and send the same two things, under the same limits, without a press:

- **when:** after a reply of Claude's has finished, and once when you open a chat
  that already has one, while its tab is in view. Ordinary chats only, not Cowork
  sessions. At most 20 a day on the hosted service and 150 a day with your own
  key. Nothing is sent if there is already text in your message box, or if the
  reply is shorter than 120 characters.
- **what is read on your device for this:** the text of the conversation on the
  page, and the text in your message box. The box is read so that CONTEXA can
  recognise the message you have just sent and stay out of the way while you
  type. This also happens before you have answered the question, because the
  question itself waits for a reply. The text of the box is held in memory only:
  it is never stored and never sent.
- **what comes back:** one suggested message, shown above your message box. It
  goes into the box only if you press Tab or click it, and into the chat only if
  you send it yourself.
- **your answer:** CONTEXA stores on your device whether you said yes, to which
  version of the question, and whether you were using your own key then. If you
  said yes with your own key and later remove the key, the text would go to our
  server instead, so CONTEXA stops and asks again.
- **how to stop:** the *Write my next message* switch in the extension's
  settings. It takes effect at once, in open tabs too.

**What is deliberately not included: Claude's earlier replies.** Only your own
messages travel, plus one reply. CONTEXA also
does not read your other conversations or any other page. On a Cowork session it
asks claude.ai once for the names of your projects, only to name the project on
the Same session, new chat button; that list stays on your device.
It sends nothing before a reply has finished, and nothing at all in a
conversation where you have not sent a message. With automatic messages off, it
sends nothing unless you press a button, and a reply you never press it under is
never transmitted anywhere.

*This section changed on 31 August 2026 and the change is worth stating plainly:
earlier versions of CONTEXA sent only your latest message and the reply, and this
policy said so. The product now reads your side of the whole conversation,
because suggestions drawn from one exchange were mostly about that exchange. More
of your text leaves the browser than before — bounded as described above, and
still only when you press the button.*

*This section changed again on 5 September 2026: the reading now goes through
claude.ai's own API rather than the visible page, so that a long conversation is
read whole; Cowork sessions are supported; and Same session, new chat was added. What is
sent, and when, did not change: the same two things, only on a press.*

*And on 28 December 2026: automatic messages were added, in version 0.9.101. They
send the same two things, but without a press each time, which is why they are
off until you turn them on. If you do not, nothing changes for you.*

### Settings stored on your device

Stored locally in your browser (`chrome.storage.local`) and never transmitted to
us:

- Whether CONTEXA is on or off.
- Whether you turned automatic messages on, how many times the question was
  shown, and, when the day's allowance is used up, the time it comes back.
- Your Anthropic API key, if you choose to provide one.
- The backend URL (advanced setting).
- An anonymous device token (see below).

Your API key is only ever sent to `api.anthropic.com`, to authenticate your own
requests. We never receive it, and it is never sent to our server.

### Anonymous device token

If you use the hosted service (the default, no key required), the extension
generates a random identifier on first use and stores it locally. Its only
purpose is to apply a fair-use daily limit.

This token is **not an identity**. It is not derived from you, your browser
profile, your hardware, or your claude.ai account. It is not linked to any email
address or name, and it cannot be used to contact or recognise you anywhere else.
Clearing the extension's storage or reinstalling generates a new one.

### IP addresses

When you use the hosted service, our server necessarily receives your IP address,
as any web server does. It is used only to apply a second layer of rate limiting
that prevents abuse of the free service.

Your IP address is **never stored in readable form**. It is combined with a
secret salt and cryptographically hashed (SHA-256), and only the hash is kept as
a counter key. The original IP address cannot be recovered from it.

---

## Where the data goes

### If you use the hosted service (default)

When you press the button, or automatically if you turned that on, your own
messages from that conversation and the reply
you just received are sent to the CONTEXA backend, which runs on Cloudflare
Workers. The backend applies the size limits described above, forwards the text
to Anthropic's API to write the suggested messages (or, for Same session, new chat, the
brief), returns them to your browser, and discards the text. The two buttons
share one daily allowance; automatic messages have their own.
The backend does not write your conversation content to any database, log, or
file.

### If you supply your own API key

The text goes directly from your browser to `https://api.anthropic.com`. The
CONTEXA backend is not involved and receives nothing.

### Third parties

- **Anthropic PBC** — processes the text to write the suggested messages, under
  Anthropic's own API terms and privacy policy. When you use your own key, this
  usage falls under your own agreement with Anthropic.
- **Cloudflare, Inc.** — provides the hosting for the backend and handles the
  network request, under its own terms.

No other third party receives any data. There are no analytics providers, no
advertising networks, and no data brokers involved.

---

## Retention

| Data | Retention |
|---|---|
| Conversation text (your own messages, and one reply) | Not stored. Held in memory only for the duration of the request. |
| The suggested messages | Not stored server-side. Kept in your own browser's session storage, together with short pieces of your last message and of the reply that identify them, so that the same reply is not sent twice. Gone when you close the browser. |
| The Same session, new chat brief | Not stored server-side. Held in the extension's session storage for at most two minutes, until the new conversation's message box takes it, then removed. |
| Anonymous device token | Stored on your device until you clear storage or uninstall. |
| Daily usage counters (token and hashed IP) | Automatically deleted after 48 hours. |
| Your API key and settings | Stored on your device only, until you remove them. |

---

## What CONTEXA does not do

- Does not run on any website other than claude.ai.
- Does not read, collect, or transmit your browsing history, bookmarks or
  passwords, or anything you type on any other site. On claude.ai it reads the
  text in the message box, on your device only, as described above; it is never
  stored or sent. It reads one claude.ai cookie value — the id of the
  organisation you are working in — only to address claude.ai's own API from
  your browser; that value is never sent anywhere else.
- Does not use tracking pixels, fingerprinting, or cross-site identifiers.
- Does not sell, rent, or share personal information with anyone.
- Does not use your conversation content to train any model.
- Does not use or transfer what it handles for anything but writing your next
  message. CONTEXA's use of this information complies with the Chrome Web Store
  User Data Policy, including the Limited Use requirements.
- Does not require an account, an email address, or a name.

---

## Your choices

- **Turn automatic messages off**, or never turn them on; CONTEXA then sends
  something only when you press a button.
- **Turn CONTEXA off** at any time in the extension's settings; nothing is sent
  while it is off.
- **Use your own API key** to bypass our backend entirely, so no third party
  besides Anthropic is involved.
- **Delete everything** by removing the extension. All locally stored settings,
  including your key and device token, are removed with it. Usage counters expire
  on their own within 48 hours.

## Children

CONTEXA is not directed at children and is not intended for use by anyone under
the age required to hold an account on the services it works with.

## Changes to this policy

If this policy changes materially, the updated version will be published at this
URL with a new "last updated" date, and the extension's listing will reflect the
change.

## Contact

Questions or requests about this policy: **michu110899@gmail.com**
