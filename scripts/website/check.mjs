/* CONTEXA website: the check that opens every page the way Cloudflare serves it.
 *
 *   node scripts/website/check.mjs [folder for screenshots]
 *   node scripts/website/check.mjs --serve [port]      only serve it, for looking at by hand
 *
 * Serves publishing/website/ with the headers from _headers (the CSP is the point: an inline style
 * or script works from a file and dies on the live site) and fails on a console error, a request to
 * another origin, a dead link or anchor, sideways scroll, a stale version in the footer, a
 * "Add to Chrome" that goes elsewhere, or a home page instrument that does not end up in its states.
 * CX_SITE points it at another copy of the site. Playwright is found the way scripts/promo/README.md describes (NODE_PATH, CX_CHANNEL).
 */
import http from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findChromium, launchOptions } from '../lib/render-png.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'), SITE = resolve(process.env.CX_SITE || join(ROOT, 'publishing', 'website'));
const TYPE = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.xml': 'text/xml', '.txt': 'text/plain' };
const rules = {};
let path = '';
for (const l of readFileSync(join(SITE, '_headers'), 'utf8').split(/\r?\n/)) {
  if (/^\//.test(l)) rules[path = l.trim()] = {};
  else if (/^\s+\S/.test(l) && !/^\s*#/.test(l)) { const i = l.indexOf(':'); rules[path][l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
}
const file = p => { let f = join(SITE, decodeURIComponent(p)); if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html'); return existsSync(f) ? f : null; };
const server = http.createServer((q, r) => {
  const f = file(new URL(q.url, 'http://x').pathname), out = f || join(SITE, '404.html');
  r.writeHead(f ? 200 : 404, { ...rules['/*'], 'content-type': TYPE[extname(out)] || 'application/octet-stream' });
  r.end(readFileSync(out));
});
const serve = process.argv[2] === '--serve';
await new Promise(ok => server.listen(serve ? +process.argv[3] || 4173 : 0, '127.0.0.1', ok));
const BASE = 'http://127.0.0.1:' + server.address().port;

if (serve) console.log('serving publishing/website at ' + BASE);
else {
  const OUT = process.argv[2] || join(ROOT, 'build-ready', 'site-check'); mkdirSync(OUT, { recursive: true });
  const VERSION = JSON.parse(readFileSync(join(ROOT, 'extension', 'manifest.json'), 'utf8')).version;
  const STORE = 'https://chromewebstore.google.com/detail/phhamigkjeeabbjncpmhkppkjccfglhb';
  const PAGES = { home: '/', how: '/how-it-works/', privacy: '/privacy/', notes: '/notes/', lost: '/no-such-page' };
  const VIEWS = { day: ['light', 1280, 800], night: ['dark', 1280, 800], low: ['light', 1366, 650], phone: ['light', 390, 844], phonenight: ['dark', 390, 844], small: ['light', 320, 640] };
  let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL ' + m); } };
  const browser = await (await findChromium()).launch(launchOptions());
  const open = async (view, url, more = {}) => {
    const [colorScheme, width, height] = VIEWS[view], ctx = await browser.newContext({ colorScheme, viewport: { width, height }, ...more }), page = await ctx.newPage(), name = view + ' ' + url;
    page.on('console', m => { if (m.type() === 'error' && !(url === PAGES.lost && /404/.test(m.text()))) ok(false, name + ': ' + m.text()); });
    page.on('pageerror', e => ok(false, name + ': ' + e.message));
    page.on('request', r => ok(r.url().startsWith(BASE), name + ': asks for ' + r.url()));
    await page.goto(BASE + url); await page.evaluate(() => document.fonts.ready.then(() => 0));
    return page;
  };
  const state = p => p.evaluate(() => {
    const o = s => +getComputedStyle(document.querySelector(s)).opacity, y = document.querySelector('.beam').getBoundingClientRect();
    return { s: document.getElementById('dash').dataset.s, msg: o('.next p'), put: o('.put'), key: o('.key'), light: Math.round(y.width), bottom: Math.round(y.bottom) };
  });
  try {
    const pages = Object.keys(VIEWS).map(async view => {
      for (const [n, url] of Object.entries(PAGES)) {
        const p = await open(view, url), at = view + ' ' + url;
        if (n === 'home') {
          await p.waitForTimeout(3300); const a = await state(p);
          ok(a.s === 'ready' && a.msg === 1 && a.key === 1 && a.put === 0 && a.light > 200, at + ': ready ' + JSON.stringify(a));
          if (view === 'day' || view === 'low') ok(a.bottom <= VIEWS[view][2], at + ': the instrument ends below the first screen, ' + a.bottom);
        }
        await p.screenshot({ path: join(OUT, `${n}-${view}.png`) });
        const f = await p.evaluate(() => {
          const cut = [...document.querySelectorAll('main *, footer *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && !e.closest('pre,.vh') && (r.right > innerWidth + 1 || r.left < -1); });
          document.querySelectorAll('details').forEach(d => { d.open = true; });
          const cut2 = [...document.querySelectorAll('main *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && !e.closest('pre,.vh') && r.right > innerWidth + 1; });
          return { over: document.documentElement.scrollWidth - innerWidth, cut: [...new Set([...cut, ...cut2])].slice(0, 3).map(e => e.tagName + ' ' + e.textContent.slice(0, 40)), h1: document.querySelectorAll('h1').length, footer: document.querySelector('footer').innerText,
            links: [...document.links].map(a => [a.textContent.trim(), a.href]), styles: document.querySelectorAll('[style],style').length };
        });
        ok(f.over <= 0 && !f.cut.length, at + ': runs off the side ' + JSON.stringify([f.over, f.cut])); ok(f.h1 === 1, at + ': h1 × ' + f.h1); ok(!f.styles, at + ': inline style');
        ok(f.footer.includes('Version ' + VERSION), at + ': footer version'); ok(/not affiliated with, endorsed by, or sponsored by Anthropic/.test(f.footer), at + ': the independence line');
        await p.screenshot({ path: join(OUT, `${n}-${view}-full.png`), fullPage: true });
        if (view === 'day') for (const [text, href] of f.links) {
          if (text === 'Add to Chrome') ok(href === STORE, at + ': Add to Chrome goes to ' + href);
          if (!href.startsWith(BASE)) continue;
          const u = new URL(href), t = u.pathname === new URL(p.url()).pathname && n === 'lost' ? file('404.html') : file(u.pathname);
          ok(t, at + ': dead link ' + href); if (t && u.hash) ok(readFileSync(t, 'utf8').includes(`id="${u.hash.slice(1)}"`), at + ': dead anchor ' + href);
        }
        await p.context().close();
      }
    });
    // the instrument, beside them: pressed, with reduced motion, without JavaScript
    const instrument = (async () => {
    const p = await open('night', '/'); await p.waitForFunction(() => document.getElementById('dash').dataset.s === 'ready'); await p.waitForTimeout(800);
    await p.click('#key'); await p.waitForTimeout(1300); let a = await state(p); ok(a.s === 'done' && a.put === 1 && a.msg === 0, 'pressed: ' + JSON.stringify(a)); await p.screenshot({ path: join(OUT, 'home-taken.png') });
    await p.waitForTimeout(8500); a = await state(p); ok(a.s === 'ready' && a.put === 0 && a.msg === 1, 'and again: ' + JSON.stringify(a));
    const q = await open('phone', '/', { reducedMotion: 'reduce' }); a = await state(q); ok(a.s === 'ready' && a.msg === 1, 'reduced motion: ' + JSON.stringify(a));
    await q.click('#key'); a = await state(q); ok(a.s === 'done' && a.put === 1, 'reduced motion, pressed: ' + JSON.stringify(a)); await q.screenshot({ path: join(OUT, 'home-taken-phone.png') });
    const n = await open('day', '/', { javaScriptEnabled: false }); await n.screenshot({ path: join(OUT, 'home-nojs.png') });
    ok(await n.locator('.next p').isVisible() && !await n.locator('.put').isVisible(), 'without JavaScript the message shows');
    const d = await open('day', '/how-it-works/#gate-one'); await d.waitForTimeout(700); ok(await d.locator('#gate-one').isVisible(), 'a link into a folded part opens it');
    })();
    await Promise.all([...pages, instrument]);
  } finally { await browser.close(); server.close(); }
  console.log(bad ? `${bad} failed` : `ok  5 pages, ${Object.keys(VIEWS).length} views, the instrument, links, CSP; pictures in ${OUT}`);
  process.exitCode = bad ? 1 : 0;
}
