# scripts/screenshots

Captures the card, with the real extension running, into
`publishing/screenshots/`.

**This is no longer what ships.** The store set is designed illustrations,
not captures, and since 0.9.98 (2026-09-26) its source is here too:
`slides.html`, rendered by `node scripts/screenshots/render-slides.mjs` — see
`publishing/screenshots/README.md`. This harness produced every set before it,
still works, and is where the next captured set starts. It writes the **same
five filenames the shipped set uses**, into `build-ready/capture/` (git-ignored).
Only `CX_SHIP=1` sends them to `publishing/screenshots/`, over the shipped
frames, so a captured set can still slot in without a rename. Until 2026-09-26
that was the default, and the check runs (`CX_FORK`, `CX_TURNS`) overwrote the
shipped illustrations as a side effect.

Two runs make the five, because the fork frames need a long thread padded in
before the reply lands and the default frames need a short one:

```bash
xvfb-run -a node scripts/screenshots/capture.mjs             # 3-moves, 4-composed, 5-trigger
CX_FORK=1 xvfb-run -a node scripts/screenshots/capture.mjs   # 1-new-chat, 2-brief
# add CX_SHIP=1 to either to write into publishing/screenshots/ instead
```

The old `4-light` and `5-settings` frames are not made any more: the shipped
set has no equivalents (it is mixed light and dark, which shows the theme
following without a frame of its own).

Needs Playwright and a Chromium (both already present in this repo's dev
image; otherwise `npm i -g playwright && npx playwright install chromium`).
Not part of `npm test` or `npm run build` — it drives a browser, and nothing
shipped depends on it.

- `capture.mjs` — the driver. Launches Chromium with the real `extension/`
  loaded, walks the product through five states, asserts the card's geometry,
  and writes the PNGs.
- `auto-check.mjs` — the browser check of the automatic message (0.9.101), with
  its own mock page and fake backend. `node scripts/screenshots/auto-check.mjs <outDir>`;
  its header lists the variables it takes. About half a minute.
- `mock-claude.html` — a mock of the DOM contract `content.js` reads. Read its
  header comment before editing: the nesting depth is load-bearing.

## Why it works without touching the extension

Two hostnames are redirected at the network layer to one local HTTPS server:

```
claude.ai                            -> mock-claude.html
contexa-api.michu110899.workers.dev  -> a canned {moves:[...]} response
```

`--host-resolver-rules` does the redirect, a self-signed cert plus
`--ignore-certificate-errors` gets past TLS, and `--no-proxy-server` keeps this
container's egress proxy out of the path. Because the page genuinely *is*
`https://claude.ai/`, the content script injects on its own real match pattern,
and `background.js` fetches its own real baked `DEFAULT_PROXY_URL`. Nothing in
`extension/` is stubbed, patched, or copied.

What is *not* real: the page is a mock of the DOM contract, not claude.ai, and
the model output is canned. Retake against a live session before submitting —
the checklist says so and should keep saying so.

## Verification passes

Three environment flags turn the rig into a check rather than a camera. Each
writes under `build-ready/` (git-ignored) and never into the listing set:

- `CX_ZERO=1` — the empty result: photographs the inert "Nothing for now."
  notice and asserts it cannot be clicked.
- `CX_TURNS=1` — pads the thread to twenty user turns and asserts the shipped
  `captureTurns()` reads all of them, `i=1..20`.
- `CX_NUDGE=1` (0.9.74) — three short turns on a mid-weight thread draw the
  fragments line; a short question with Opus in the (mock) model selector
  draws the model line; Sonnet on a plain short thread draws nothing; Opus on
  a long thread draws the cost line, not the model note. Neither nudge may
  carry a button.
- `CX_FORK=1` (0.9.73) — pads the thread past the cost line's threshold,
  asserts the "≈ Nk tokens off every message" line and the **Same session, new chat**
  control render, clicks it against a canned `/v1/fork`, asserts the brief
  card and the before/after log line, clicks the chip, follows the NEW tab to
  `https://claude.ai/new`, and asserts the brief is in that tab's composer —
  and that a reload finds nothing waiting. It is the only place the hand-off
  between two tabs is exercised by a real browser.

```bash
CX_FORK=1 CX_CHROME=/opt/pw-browsers/chromium xvfb-run -a node scripts/screenshots/capture.mjs
```

## The guard

`assertCardGeometry()` runs before every screenshot that contains a card, and
fails the whole capture rather than writing a misleading frame. It checks the
two things the layout can get wrong:

- the card is aligned with the message box (not flush against the viewport edge)
- the card sits directly above it (not adrift in dead space)

Both are the failure PR #13 shipped. To verify the guard still bites, delete
the `composer-rail` level from `mock-claude.html` and re-run: it should fail
with the card ~269px out of line.

`CX_DEBUG=1` surfaces page errors, though note that Playwright does not capture
content-script `console` output — inspect the DOM if the card never appears.
