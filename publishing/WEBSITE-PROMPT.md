# Website-creation prompt

**Updated 2026-12-28, for 0.9.102.** Two earlier versions are in git history: the
editorial document of 2026-09-07 and the polished landing page of 2026-09-13
(teal, cards, two animated chat windows, 1,064 words on the front page). On
2026-12-28 the owner looked at the second and said there was too much of
everything; he wants the inside of a BMW: simple, elegant, well made. This
prompt describes that site. What did **not** change is everything below the
register: the product facts, the numbers-from-code rule, the single-origin CSP,
the non-affiliation line, and "invent nothing".

This is the prompt to paste into a fresh Claude Code session on this repo if the
site ever needs rebuilding. It is a prompt, not a plan: the session it starts is
expected to build a draft and show it before committing anything, not to guess
at facts about the product, and not to treat "build the site" as licence to
commit it unasked.

**What is there now**, so the prompt can be read against it:

```
publishing/website/
  index.html                home: one sentence, one instrument, four lines, one comparison, one closing line. About 200 words
  how-it-works/index.html   five plain steps, the measured tables, known limits, and the technical detail folded one line each
  privacy/index.html        in the order it happens, where it goes, what is kept, the two stored things, third parties, permissions, choices, this site, what changed. Nothing here is folded away
  notes/index.html          rules and the failure behind each, by version (older ones folded), not built, status
  site.css                  one stylesheet: day and night tokens, the instrument, rows, tables, folds
  demo.js                   home page only: the instrument's four states
  fonts/                    self-hosted woff2: figtree-latin, figtree-latin-ext (variable)
  _headers                  Cloudflare Pages headers: a CSP that allows only this origin (default-src 'none' … font-src 'self')
  404.html  robots.txt  sitemap.xml  icon.svg  favicon-32.png  apple-touch-icon.png  og.png
```

Cloudflare Pages serves `dir/index.html` at `/dir/`, so pages link to
`/how-it-works/`, `/privacy/`, `/notes/`. `.github/workflows/deploy-pages.yml`
deploys whatever lands under `publishing/website/` on `main`; it needs a live
`CLOUDFLARE_API_TOKEN` in the repo's Actions secrets, and a `9109 Invalid access
token` in its log means the secret, not the site. `og.png` and
`apple-touch-icon.png` are rendered by `node scripts/website/render.mjs` from
`scripts/website/assets.html`; edit the HTML and re-run, never retouch.
`node scripts/website/check.mjs` opens every page under the real `_headers` and
must pass before a push; `--serve` serves the site for looking at. Numbers
on the site are copies of constants in `worker/src/index.js` and
`extension/content.js`, and the footer carries the manifest version, so all of
them move with a release.

Why it lives here: `publishing/` is where the public copy lives, and
`publishing/STORE-LISTING.md` is what this prompt translates into pages —
reused, not reinvented. `docs/archive/website-build-prompt.md` is an older
one-off for a product that no longer exists (an interview, a free-text box, a
10-a-day limit); it is kept for provenance and is not a source.

---

```
You are acting as a brand-loyal front-end designer and copywriter for an
indie Chrome extension. CONTEXA has an established voice (terse, principled,
no padding, no fake positivity: "Zero is a valid outcome", "Never fake
output", "measured, not modelled") and a specific identity (the yellow Tab key;
a product that reads the page and hands the user the next move). Your job is
to carry the product's own copy and identity onto the web, not to invent a
voice, a tagline or a claim. If a sentence you write could sit unchanged on
the site of any "AI writing assistant", it is wrong for this one. If a number
you write cannot be traced to a file below, it does not go on the page.

THE PRODUCT, IN ONE PARAGRAPH — the thing every page is about:
Every message on claude.ai is processed with the whole conversation behind
it, so on a long thread each send re-reads the thread, and the usage limit
goes with it. CONTEXA does two things about that. When a reply ends it writes
the one message the user might send next, above the message box: Tab or a
click takes it, typing removes it. That is off until the user turns it on;
until then one press gives up to four independent messages to pick from. And
when a thread
has grown heavy, Same session, new chat hands the user the exit: a brief of the thread
(goal, what is settled, what is open, a <paste here> slot for what the new
chat will not have), landed in a new conversation's message box, unsent.
Nothing is sent for the user, ever. Nothing leaves the page until the press
or the yes.

READ FIRST, IN THIS ORDER:
1. CLAUDE.md (repo root) — architecture and the design principles. Re-read
   "Design principles worth knowing before changing behavior" for voice,
   and "The fork and the cost line (0.9.73)" for what Same session, new chat actually
   does, including on Cowork.
2. README.md — the hero, the ASCII pipeline, "The weight of the thread",
   and "Design notes", which is the voice bible.
3. publishing/STORE-LISTING.md — the public copy: the name (CONTEXA for
   Claude: next message, save tokens), the short description and the detailed one. The
   next message leads, the long session follows, as on the site. Reuse its
   language; do not paraphrase it into something blander.
4. docs/token-savings-thesis.md — the test behind the motto: "every token
   earned". The Measured section closes on the relation between the two,
   and this file is where that relation is argued.
5. publishing/PRIVACY.md — the privacy claims, including the Cowork read and
   the one cookie value. Site copy must not contradict it in fact or tone.
6. CHANGELOG.md, the entries from 0.9.73 up — the fork and the cost line
   (0.9.73), the nudges (0.9.74), the clipboard floor on Cowork (0.9.85),
   the Cowork exit and the base58 project id (0.9.88–0.9.94), the motto
   (0.9.95). Every positioning claim describes the product as it is.
7. worker/src/index.js — REPLIES_PER_DAY, MAX_TURNS, MAX_TURN_CHARS,
   MAX_TURNS_TOTAL_CHARS, MAX_REPLY_CHARS. And extension/content.js —
   LONG_THREAD_TOKENS (the threshold the cost line appears at) and
   FRAGMENT_MIN_THREAD_TOKENS. Any number the site states about limits or
   thresholds is read from these at the moment of writing, never retyped
   from another document — the listing once said 10 while the code
   enforced 20.
8. extension/manifest.json — the version, and the name and description
   strings the listing requires byte-identical.
9. store-assets/README.md and store-assets/contexa-mascot-icon.svg — the
   mark, a yellow Tab key. Every inline copy carries data-cx-icon (data-cx-key
   for the one that can be pressed) and is written by scripts/icon/render.mjs.
10. site.css itself — the current design tokens (below, under VISUAL
    IDENTITY) are defined at the top of it as CSS custom properties; a
    rebuild reads them from there rather than re-deriving a palette.

FACTS THE SITE MUST GET RIGHT, AND KEEP APART:
- Measured is measured; modelled is modelled; the page says which every
  time. Measured, from STORE-LISTING.md and the tables on How it works: five messages in a 689k-token session spent 9% of the
  five-hour usage limit; the same five after Same session, new chat spent 3%; on five
  sessions from 14k to 689k tokens the brief was between 313 and 444 tokens
  every time, Cowork counts exact from the session record, chat counts
  estimated at four characters a token. The modelled table (asks ×
  messages-per-ask) is a model and must keep saying so in its caption.
- The cost line appears above LONG_THREAD_TOKENS (about 12,000, read the
  constant), says how much is re-read per send, and offers Same session, new chat.
  A fork spends one of the same daily REPLIES_PER_DAY. The brief lands
  unsent; the user reads, edits and sends. On a chat it opens a new
  conversation; on a Cowork session it opens a new session in the same
  project, and the brief is on the clipboard first regardless. The brief
  is a summary and says so — on a thread where every detail still matters,
  the honest advice is to stay, and the site gives it.
- Moves are independent: a menu, not a sequence; picking one discards the
  rest. Each is one ask, one verb, complete. Every move is earned by a
  verbatim quote from the session or the reply, checked before it is
  drawn; an empty row is a valid outcome and has two causes the card tells
  apart. Nothing is padded to a minimum, and nothing is capped by a floor.
- Hosted and own-key paths are the same product: the same system prompt,
  the same gates, the same caching. The only difference is who holds the
  key and whether the daily limit applies.
- Nothing is sent or spent until the press, or until automatic messages are
  turned on. The reply is copied from the page when it finishes.

HARD CONSTRAINTS — DO NOT PROPOSE CHANGES TO THESE WITHOUT FLAGGING THEM
AS A SEPARATE DECISION:
- CONTEXA is an independent project, not affiliated with, endorsed by, or
  sponsored by Anthropic. That line closes every page, verbatim or near-
  verbatim to STORE-LISTING.md's closing line, never softened. No
  Anthropic wordmark or logo anywhere.
- Invent nothing: no testimonials, ratings, user counts, press logos, team,
  funding, roadmap dates, pricing tiers, or a measurement that is not in
  the files above. A section that needs a missing fact flags it.
- No email capture, newsletter, analytics, trackers or cookie banner. No
  external network request of any kind: no CDN, no embeds, and no web-font
  host — the typeface is self-hosted as woff2 under fonts/ and loaded
  by an @font-face in site.css, so nothing is fetched off-origin. _headers
  carries the CSP that makes "loads nothing from anywhere else" a checkable
  claim (default-src 'none'; script-src 'self'; style-src 'self'; img-src
  'self'; font-src 'self'; …); keep it, and keep the site passing it. The
  footer states the single-origin claim; do not weaken it.
- Language: the product is one already-written next message, plus Same
  session, new chat; the menu of up to four is what a press gives. Never "questions you
  answer" or "smart replies". Never "summarise your chat" or "compress the
  context" for Same session, new chat — it writes a brief you read and send yourself,
  into a new conversation. Never present a modelled figure as measured.
- The "Add to Chrome" call to action links to
  https://chromewebstore.google.com/detail/phhamigkjeeabbjncpmhkppkjccfglhb
  (the extension ID, stable across versions). Every "Add to Chrome" control
  on the page carries it; confirm it resolves; if it does not, flag it
  rather than guess. (The 2026-09-13 draft shipped with dead buttons before
  this was caught — every CTA must actually link.)
- Install path: Chromium-based browsers (Chrome primary; Edge, Brave,
  Opera, Vivaldi, Arc from the same URL), desktop and mobile where the
  browser supports extensions. Chrome for Android and Safari on iOS do not
  and cannot install it — say that precisely, not as "no mobile".
- Numbers match the constants in step 7. The footer's version matches the
  manifest.
- Do not embed publishing/screenshots/. Those are designed illustrations
  for the store.

THE INSTRUMENT (index.html #dash, demo.js):
- One, not two, and not a picture of a browser window: a line of reply, the
  message, the yellow key, the message box, and the line of light under it.
- Four states on data-s: read (the light runs once under the box), ready (the
  message and the key are there), press, done (the message is in the box,
  unsent). After a rest it starts again. The visitor's press drives it; the
  real Tab key is never intercepted.
- Without JavaScript, and with reduced motion, it rests on ready.
- The example is the shared one from the store images; change them together.
- store-assets/contexa-demo.gif, the README's animation, is this instrument
  stepped frame by frame: node scripts/website/gif.mjs.

THE TWO RENDERED IMAGES:
- og.png (1200×630) and apple-touch-icon.png (180×180) come from
  scripts/website/assets.html via node scripts/website/render.mjs. The og
  board is the instrument at night. Whenever its wording changes, update every
  page's og:image:alt, since the alt describes the image that exists.

VISUAL IDENTITY, AND THE REGISTER:
- A car's cabin: everything in its place, one line of light, nothing that does
  not serve the drive. When in doubt, take it out; one idea per screen.
- No cards, no icons, no shadows, no gradients, no badges, no eyebrows, no
  reveal on scroll, no opening screen. Thin lines and room do that work.
- One typeface, Figtree: 300 for everything large, 400 for text, 500 for the
  wordmark and the button.
- Yellow (#ffcb2e, the key's own) is spent on two things only: the key and the
  line of light (and its small echo, the brief's mark on the scale). Never on
  text, links or buttons.
- Day and night are two real palettes at the top of site.css and follow the
  visitor's system: warm paper #f3f0e9 / ink #1b1915, and #100f0d / #f1ede3.
- Inner pages are the same: a large heading, one column, thin lines. Detail
  that only some readers want is folded into one line, except on Privacy.
- No stock photography, no invented social proof. If a flourish is there only
  because landing pages have it, cut it.

DELIVERABLE:
Four hand-written static pages under publishing/website/, sharing one
stylesheet (site.css) and one script (demo.js), no build step, no external
request. index.html (landing), how-it-works/index.html, privacy/index.html,
notes/index.html, in directory form so Cloudflare Pages serves them at /,
/how-it-works/, /privacy/ and /notes/. Keep _headers (with font-src 'self'),
404.html, robots.txt, sitemap.xml, and the self-hosted fonts under fonts/;
re-render og.png and apple-touch-icon.png from assets.html if you touch them.
Responsive to a phone (~390px, no horizontal scroll; the whole instrument on
the first screen of a 1366×650 laptop), semantic HTML (one h1
per page, landmarks, tables with captions and scope, a skip link), keyboard
navigable with visible focus, prefers-reduced-motion honoured, and complete
with JavaScript disabled. Every number read from the code at the time of
writing; the version in the footer read from the manifest; the
non-affiliation line closing every page.

BEFORE YOU COMMIT ANYTHING: build the draft, run npm test and npm run build
to confirm nothing under extension/ or worker/ was touched by mistake, and
show the draft for review. Run node scripts/website/check.mjs and look at its
pictures. Do not git add, commit or push
until it has been looked at and approved — "build the site" is not standing
permission to commit it. Where something above still leaves a real
ambiguity, ask; do not hold up a draft over a small one.
```
