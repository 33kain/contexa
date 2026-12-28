/* CONTEXA: the README's animation, taken from the home page's own instrument.
 *
 *   node scripts/website/gif.mjs      (needs ffmpeg on PATH; Playwright as in scripts/promo/README.md)
 *
 * Writes store-assets/contexa-demo.gif. Nothing is drawn here: it opens publishing/website/, puts
 * the instrument into each of its states and steps the page's own transitions frame by frame, so
 * the picture cannot drift from the page and every run gives the same frames.
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findChromium, launchOptions } from '../lib/render-png.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'), SITE = join(ROOT, 'publishing', 'website'), OUT = join(ROOT, 'store-assets', 'contexa-demo.gif');
const FPS = 20, W = 960;
// state, how long it moves, how long it then rests (ms)
const SCENE = [['idle', 0, 700], ['read', 1500, 0], ['ready', 700, 2300], ['press', 150, 100], ['done', 800, 2600]];

const browser = await (await findChromium()).launch(launchOptions());
const frames = [];
try {
  const page = await browser.newPage({ viewport: { width: W, height: 800 }, colorScheme: 'dark' });
  await page.route('http://site/**', r => {
    const p = new URL(r.request().url()).pathname;
    if (p === '/demo.js') return r.fulfill({ contentType: 'text/javascript', body: "document.documentElement.classList.add('js')" });
    return r.fulfill({ body: readFileSync(join(SITE, p === '/' ? 'index.html' : p)), contentType: p === '/' ? 'text/html' : p.endsWith('.css') ? 'text/css' : p.endsWith('.woff2') ? 'font/woff2' : 'image/svg+xml' });
  });
  await page.goto('http://site/'); await page.evaluate(() => document.fonts.ready.then(() => 0));
  const box = await page.locator('#dash').boundingBox(), clip = { x: 0, y: Math.round(box.y + 24), width: W, height: 2 * Math.round((box.height - 44) / 2) };
  for (const [state, moves, rests] of SCENE) {
    await page.evaluate(s => { document.getElementById('dash').dataset.s = s; document.body.offsetWidth; document.getAnimations().forEach(a => a.pause()); }, state);
    for (let t = 1000 / FPS; t <= moves; t += 1000 / FPS) {
      await page.evaluate(ms => document.getAnimations().forEach(a => { a.currentTime = ms; }), t);
      frames.push([await page.screenshot({ clip }), 1]);
    }
    await page.evaluate(() => document.getAnimations().forEach(a => a.finish()));
    if (rests) frames.push([await page.screenshot({ clip }), Math.round(rests * FPS / 1000)]);
  }
} finally { await browser.close(); }

const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
  '-vf', 'split[a][b];[a]palettegen=max_colors=96:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', '-loop', '0', OUT], { stdio: ['pipe', 'inherit', 'inherit'] });
for (const [png, times] of frames) for (let i = 0; i < times; i++) if (!ff.stdin.write(png)) await new Promise(ok => ff.stdin.once('drain', ok));
ff.stdin.end();
const code = await new Promise(ok => ff.on('close', ok));
if (code) throw new Error('ffmpeg ended with ' + code);
const gif = readFileSync(OUT);
console.log(`wrote store-assets/contexa-demo.gif (${gif.readUInt16LE(6)}×${gif.readUInt16LE(8)}, ${frames.reduce((n, f) => n + f[1], 0) / FPS} s, ${gif.length} bytes)`);
