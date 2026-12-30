# store-assets

Brand, marketing, and store-listing images. Nothing here is loaded by the
extension or the worker at runtime — the shipped extension icons live in
`extension/icons/`.

- `store-icon-128.png` — Chrome Web Store listing icon.
- `promo-tile-440x280.png`, `promo-marquee-1400x560.png` — the Chrome Web Store
  promo tiles. **The small tile rebuilt 2026-12-30 against 0.9.104** as one yellow Tab key; the marquee the same day against 0.9.103 in the website's day look (both "Your next message, written."; before that 2026-12-28 against 0.9.101 in teal, "Claude has answered. Your reply is written.", 2026-09-26 against 0.9.98 for "Long session? Keep going.", 2026-09-15 against 0.9.96 for the frosted-glass **C** icon, 2026-09-05 against 0.9.95, 2026-09-02 against 0.9.68) by
  `node scripts/promo/render.mjs` from `scripts/promo/tiles.html`; the
  previous pair (in git history) still showed the interview card deleted at
  0.9.58 and the pre-mascot spark icon. Do not retouch these by hand — edit
  the HTML and re-run, then update this line. See `scripts/promo/README.md`.
- `contexa-mascot-icon-{16,32,48,128,512}.png`, `contexa-mascot-icon.svg`,
  `contexa-mascot-icon-16.svg` — the app icon's master export set. **The mark is the
  Tab key since 0.9.101** (chosen by the owner from five proposals on 2026-12-28);
  before that the frosted-glass **C** (0.9.96) and the rounded mascot, so the
  `mascot` in the filenames is legacy. Edit an `.svg` and run
  `node scripts/icon/render.mjs`: it writes these PNGs, `extension/icons/`,
  `store-icon-128.png`, the site's favicon and every inline copy. The 16 px size has
  its own drawing, fitted to the pixel grid.
- `contexa-demo.gif` — the root README's hero: the website's own instrument, stepped
  frame by frame by `node scripts/website/gif.mjs` (2026-12-28). An illustration of the
  automatic message, not a recording of the extension on claude.ai, so it is **not** a
  substitute for Chrome Web Store screenshots. See
  `publishing/screenshots/README.md` for what those actually require.
