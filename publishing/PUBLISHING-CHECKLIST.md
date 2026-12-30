# CONTEXA — publishing checklist

Work top to bottom. Anything marked **⚠️** is a known rejection trigger, not
just housekeeping.

---

## Phase 1 — deploy the backend (before anything else)

The extension is useless in the store until the backend is live, because
hosted mode is the default.

- [ ] Deploy the Worker following `worker/README.md`.
- [ ] Confirm `curl https://YOUR-HOST/v1/health` returns `{"ok":true,"limit":20}` — `limit` is the device ceiling, which is also the public figure now that one call buys one reply.
- [ ] **Set a spend limit in the Anthropic console.** Quotas are the first line of
      defence; a hard spend cap is the only real backstop. Do this before the
      URL is public.
- [ ] Set `DEFAULT_PROXY_URL` in `extension/background.js` to your deployed URL.
- [ ] Leave the backend out of `host_permissions` in `manifest.json`. It answers with
      CORS headers and needs none, and Chrome names every host in the install prompt.
      `build.mjs` fails on any host but `https://claude.ai/*` (0.9.104).
- [ ] Reload the extension and confirm suggestions work with the API key field
      **empty** — that's what your users will experience.

## Phase 2 — host the privacy policy

- [x] Fill `[YOUR_CONTACT_EMAIL]` in `publishing/PRIVACY.md`. Consider a
      dedicated address; this becomes public and permanent. **Done —
      `michu110899@gmail.com` is live in the Contact section.**
- [x] Publish it at a stable public URL. **Settled 2026-08-31: the listing points
      at the repo file itself**, `https://github.com/33kain/contexa/blob/main/publishing/PRIVACY.md`.
      It must stay reachable for as long as the extension is listed.
- [ ] ⚠️ Verify the policy matches what the code actually does. If you later
      change what data is sent, the policy has to change in the same release —
      a mismatch is the fastest route to removal.

      **This line was already here, and it still got missed.** The policy was
      hosted as a Gist — a second copy — and the history-mining pivot changed
      what data is sent without it. The gist went on claiming CONTEXA "does not
      read your conversation history" for nine versions, which is the exact
      mismatch this checkbox warns about.

      So do not host a copy. Pointing the listing at the repo file makes the
      release and the policy the same push, which is the only version of this
      rule that enforces itself. GitHub Pages or your own site are fine too **as
      long as they serve `publishing/PRIVACY.md` rather than a duplicate of it.**

## Phase 3 — developer account

- [ ] Register at the [Chrome Web Store developer dashboard](https://chrome.google.com/webstore/devconsole).
- [ ] Pay the **one-time $5 USD** registration fee.
- [ ] Verify your email, and set a publisher display name you're happy to be
      known by publicly.

## Phase 4 — prepare the package

- [ ] Bump `version` in `manifest.json` (every upload needs a higher number).
- [ ] Zip the **contents** of `extension/`, not the folder itself —
      `manifest.json` must sit at the archive root.
- [ ] Confirm the zip has no source maps, no `.DS_Store`, no test files.
- [ ] Install the exact zip you're about to upload in a clean Chrome profile and
      use it once. Ship only what you've run.

## Phase 5 — fill the listing

Copy comes from `publishing/STORE-LISTING.md`, which since 2026-08-31 IS the listing rather than a record of one. It was moved into the repo because a copy kept outside it could not be checked against the code — see `LISTING.md` for that reversal.

- [ ] Name, short description, detailed description.
- [ ] Category: Productivity.
- [ ] Homepage URL: `https://contexa-website.pages.dev/` (the same as
      `homepage_url` in `manifest.json`; see `STORE-LISTING.md`).
- [ ] Icon: `store-assets/store-icon-128.png` (the same file as `extension/icons/icon128.png`). The dashboard keeps its own copy: replace it by hand when the icon changes.
- [ ] Screenshots: the four 1280×800 PNGs in `publishing/screenshots/`.
      Order them `1-next-message` → `2-asks-first` → `3-new-chat` →
      `4-brief`; the first is what most people judge the listing by, and it
      leads on the automatic message because the short description does.
- [ ] ⚠️ **Retake the screenshots on real claude.ai** before you submit. The set
      authored 2026-09-07 is **designed illustrations, not captures** — each
      frame says `Illustrative demo` in its footer, which is what makes it
      honest, and none of them proves the selectors still match the site.
      Reviewers compare screenshots against actual behaviour, so a live set is
      both more convincing and the only evidence the extension still mounts.
      `publishing/screenshots/README.md` says what changed and why; the capture
      harness (`CX_SHIP=1 xvfb-run -a node scripts/screenshots/capture.mjs`) is still
      there if the next set should be a capture again. Either way, do not
      retouch a captured frame by hand.
- [ ] Single purpose description (verbatim from `SUBMISSION.md` — it is a
      review-facing field, so it lives there, not in the listing copy).
- [x] Privacy policy URL. **Set 2026-09-01** to the repo file — see Phase 2.
- [ ] Permission justifications — one per permission, specific.
- [ ] Data usage disclosures and the three certifications.

## Phase 6 — the two real rejection risks

**⚠️ Trademark / implied affiliation.** Your listing necessarily mentions Claude,
because that is what the extension works with. Nominative use is allowed;
implying endorsement is not.

- [x] ~~"Claude" appears nowhere in the extension **name**.~~ **Reversed, and
      deliberately.** The shipped name is
      `CONTEXA for Claude: next message, save tokens`
      (0.9.104; `CONTEXA for Claude - Your next message` in 0.9.103; `CONTEXA for Claude - Save tokens` from 0.9.95; it read `CONTEXA - Claude prompts, without the writing` when this
      was reversed, and `CONTEXA for Claude - Every token earned` from 0.9.71).
      The word stayed through every one of those. The policy forbids implying
      endorsement, not naming the service
      an extension works with — and dropping the word cost the single most
      obvious search term against a speculative risk. Full reasoning in
      `SUBMISSION.md` § "The name, and the one policy call worth remembering".
      Do not "fix" this back.
- [ ] The disclaimer is present: *"CONTEXA is an independent project. It is not
      affiliated with, endorsed by, or sponsored by Anthropic."*
- [ ] No Anthropic logo, and no icon or promo image resembling Anthropic's marks.
      Your icon is your own Tab key — keep it that way.
- [ ] Description never says "official", "partner", or "integrated with Anthropic".

**⚠️ Data handling.** You transmit personal communications, which draws real
scrutiny.

- [ ] Disclosures declare Authentication information, Personal communications,
      and Website content (see `SUBMISSION.md` § "Data usage" for the exact
      wording and why each one is declared).
- [ ] The description states plainly that conversation text is never stored.
- [ ] No permission is requested that the code doesn't use. Your manifest asks
      for `storage` plus one host, claude.ai (three until 0.9.104) — nothing else. Keep it minimal; that
      minimalism is your best argument in review.

## Phase 7 — submit

- [ ] Choose visibility. **Unlisted** first is worth considering even though you
      chose a public launch: it exercises the entire review pipeline with no
      reputation at stake, and flipping to public later needs no new review.
- [ ] Submit for review. Expect a few days; first submissions and anything
      touching personal communications often take longer.
- [ ] If rejected, read the cited policy clause, fix precisely that, and resubmit
      with a note describing the change. Arguing without changing anything is
      the slowest path.

## Phase 8 — after it's live

- [ ] ⚠️ **Pin the extension ID on the Worker** the moment Chrome assigns it:
      `npx wrangler deploy --var ALLOWED_EXTENSION_IDS:your32charid`.
      Until you do, anyone who finds your URL can spend your inference budget.
- [ ] Watch spend for the first week against install count. Your break-even
      assumption is ~$0.02 per row of moves at the clamp ceiling — see
      `worker/README.md`, which is the one place that number is derived. The
      $0.004 that sat here was Haiku-era and survived two model changes.
- [ ] Watch for claude.ai DOM changes — if suggestions stop appearing, the
      selectors in `content.js` are the first place to look.
- [ ] Decide the quota policy for real usage. If people hit 20 replies/day
      often, that's a signal the product works, and the moment to think about a
      paid tier rather than silently raising your own bill. Note the ceiling
      halved at 0.9.58 (one call per reply, not two), so the same number of
      users now hits it sooner in *calls* while getting more prompts each.

---

## What I could not do for you

- **Deploying.** Needs your Cloudflare account and your API key. Commands are in
  `worker/README.md`; secrets stay with you.
- **Paying the $5 fee** or creating the developer account.
- **Real-site screenshots.** Requires the extension installed in your own browser
  on your own claude.ai session.
- **Choosing the contact email** that will be publicly attached to this.
