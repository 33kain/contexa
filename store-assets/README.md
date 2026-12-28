# store-assets

Brand, marketing, and store-listing images. Nothing here is loaded by the
extension or the worker at runtime — the shipped extension icons live in
`extension/icons/`.

- `store-icon-128.png` — Chrome Web Store listing icon.
- `promo-tile-440x280.png`, `promo-marquee-1400x560.png` — the Chrome Web Store
  promo tiles. **Rebuilt 2026-12-28 against 0.9.101** ("Claude has answered. Your reply is written.", the automatic message in its bubble; before that 2026-09-26 against 0.9.98 for "Long session? Keep going.", 2026-09-15 against 0.9.96 for the frosted-glass **C** icon, 2026-09-05 against 0.9.95, 2026-09-02 against 0.9.68) by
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
- `contexa-demo.gif` — the root README's hero. **Stale as of 2026-08-31:** it
  shows the interview card answering three questions and composing a prompt one
  click at a time, and the interview no longer exists. It was a faithful
  recreation of the UI when made (same markup, CSS and animation timings as
  `content.js`) and is no longer one. Needs remaking against the automatic message before
  it is used anywhere public; `publishing/screenshots/1-next-message.png` is the current
  shape, not a literal screen recording of the extension running on
  claude.ai — good for the README and social use, but it is **not** a
  substitute for real Chrome Web Store screenshots. See
  `publishing/screenshots/README.md` for what those actually require.
