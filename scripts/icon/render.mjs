/* CONTEXA - the icon, exported everywhere it is used.
 *
 *   node scripts/icon/render.mjs      (CX_CHANNEL=msedge on Windows, see scripts/promo/README.md)
 *
 * One drawing, store-assets/contexa-mascot-icon.svg: the Tab key, the key that takes CONTEXA's
 * message. 16 px has a drawing of its own (…-16.svg), fitted to the pixel grid, because the
 * large one goes soft there and 16 px is the size people see in Chrome's toolbar.
 *
 * Writes the extension's icons, the store icon, the export set and the site's favicon, and puts the
 * same drawing into the pages and boards that carry it inline: every <svg> or <symbol> with
 * data-cx-icon, and data-cx-key for the one on the home page that can be pressed. After this, re-render the pictures: scripts/screenshots/render-slides.mjs,
 * scripts/promo/render.mjs, scripts/website/render.mjs.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findChromium, launchOptions } from '../lib/render-png.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'), at = f => join(ROOT, f);
const big = readFileSync(at('store-assets/contexa-mascot-icon.svg'), 'utf8').trim();
const small = readFileSync(at('store-assets/contexa-mascot-icon-16.svg'), 'utf8').trim();
const PNG = {
  16: ['extension/icons/icon16.png', 'store-assets/contexa-mascot-icon-16.png'],
  32: ['extension/icons/icon32.png', 'store-assets/contexa-mascot-icon-32.png', 'publishing/website/favicon-32.png'],
  48: ['extension/icons/icon48.png', 'store-assets/contexa-mascot-icon-48.png'],
  128: ['extension/icons/icon128.png', 'store-assets/contexa-mascot-icon-128.png', 'store-assets/store-icon-128.png'],
  512: ['store-assets/contexa-mascot-icon-512.png'],
};
const browser = await (await findChromium()).launch(launchOptions());
try {
  for (const [size, files] of Object.entries(PNG)) {
    const n = +size, page = await browser.newPage({ viewport: { width: n, height: n }, deviceScaleFactor: 1 });
    await page.setContent('<style>*{margin:0}svg{display:block;width:' + n + 'px;height:' + n + 'px}</style>' + (n === 16 ? small : big));
    const buf = await page.screenshot({ omitBackground: true });
    if (buf.readUInt32BE(16) !== n || buf.readUInt32BE(20) !== n) throw new Error('wrong size for ' + n);
    for (const f of files) writeFileSync(at(f), buf);
    console.log(`ok  ${n}px  ${files.length} files`);
    await page.close();
  }
} finally { await browser.close(); }

writeFileSync(at('publishing/website/icon.svg'), big + '\n');
const inner = big.replace(/^<svg[^>]*>|<\/svg>$/g, '');
// data-cx-key is the same drawing with everything above the edge in a group, so that it can be pressed.
const pressable = inner.replace(/^(<rect[^>]*>)([\s\S]*)$/, '$1<g class="cap">$2</g>');
for (const f of ['publishing/website/index.html', 'publishing/website/404.html', 'publishing/website/how-it-works/index.html', 'publishing/website/notes/index.html',
  'publishing/website/privacy/index.html', 'scripts/screenshots/slides.html', 'scripts/promo/tiles.html', 'scripts/website/assets.html']) {
  let n = 0;
  const s = readFileSync(at(f), 'utf8')
    .replace(/(<svg\b[^>]*\bdata-cx-key\b[^>]*>)[\s\S]*?(<\/svg>)/g, (_, open, close) => open + pressable + close)
    .replace(/(<(svg|symbol)\b[^>]*\bdata-cx-icon\b[^>]*>)[\s\S]*?(<\/\2>)/g, (_, open, tag, close) => { n++; return open + inner + close; });
  if (!n) throw new Error(f + ': no data-cx-icon');
  writeFileSync(at(f), s);
  console.log(`ok  ${f}  ${n} inline`);
}
