/* CONTEXA — real-browser check of the questions card.
 *
 *   node scripts/screenshots/questions-check.mjs
 *
 * Loads extension/ unmodified into Chromium against mock-claude.html (served as
 * https://claude.ai/ through a host-resolver rule, the same trick capture.mjs
 * uses), streams a reply with a numbered list, a code block and a closing
 * question, and walks the card twice: desktop in English, and a phone viewport
 * with touch where the user writes Serbian without diacritics. It asserts the
 * doors, the step row, the composed message in the composer, the confirm line
 * and the selection quote, and writes screenshots to build-ready/questions-check/.
 * Two more runs cover WebPowers (docs/webpowers-spec.md): a user building a
 * site gets the "Building something?" bubble, the WebPowers tab and a task
 * message; an empty chat, at /new on load and after an in-app "New chat",
 * gets the spec chip.
 * Verification only; nothing here is a listing frame.
 *
 * Needs Playwright with Chromium (npm i playwright && npx playwright install
 * chromium, anywhere on the resolution path) and openssl. Extensions need a
 * headed browser: on Linux run it under Xvfb. CX_CHROME=<path to chrome.exe>
 * uses a Chromium that Playwright did not download for this version.
 */
import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';

const chromium = await (async () => {
  for (const root of [null, process.env.NODE_PATH]) {
    for (const name of ['playwright', 'playwright-core']) {
      const spec = root ? pathToFileURL(join(root, name, 'index.js')).href : name;
      try { const m = await import(spec); const c = m.chromium || (m.default && m.default.chromium); if (c) return c; } catch {}
    }
  }
  throw new Error('playwright not found — npm i playwright, then npx playwright install chromium');
})();

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const EXT = join(REPO, 'extension');
const MOCK = join(REPO, 'scripts/screenshots/mock-claude.html');
const OUT = join(REPO, 'build-ready', 'questions-check');
mkdirSync(OUT, { recursive: true });
const PORT = 8443;
const dir = mkdtempSync(join(tmpdir(), 'qc-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'),
  '-days', '2', '-subj', '/CN=claude.ai', '-addext', 'subjectAltName=DNS:claude.ai'], { stdio: 'pipe' });
const page0 = readFileSync(MOCK, 'utf8');
/* An empty chat: the same mock with every turn and reply taken out before
   the content script runs (it runs at document_idle, after this). */
const EMPTY = `<script>for (const e of document.querySelectorAll('[data-testid="user-message"], .font-claude-response, [data-is-streaming]')) e.remove();</script>`;
const pageNew = page0.replace('</body>', EMPTY + '</body>');
const server = createServer({ key: readFileSync(join(dir, 'k.pem')), cert: readFileSync(join(dir, 'c.pem')) }, (req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' }); res.end(/^\/new\/?(\?|$)/.test(req.url) ? pageNew : page0);
});
await new Promise(r => server.listen(PORT, r));

const REPLY = `<p>Here is how to pair the headphones:</p>
<ol><li>Open Settings and go to Bluetooth &amp; devices</li><li>Turn Bluetooth on and choose Add device from the list at the top</li><li>Hold the button on the headphones for five seconds</li></ol>
<pre><code>ms-settings:bluetooth</code></pre>
<p>Which version of Windows are you using?</p>`;

let failures = 0;
const ok = (name, cond, extra) => { console.log((cond ? '  ok   ' : '  FAIL ') + name + (extra ? '  ' + extra : '')); if (!cond) failures++; };

async function run(label, { mobile, serbian }) {
  const profile = join(dir, 'p-' + label);
  const ctx = await chromium.launchPersistentContext(profile, {
    headless: false, executablePath: process.env.CX_CHROME || undefined,
    viewport: mobile ? { width: 390, height: 800 } : { width: 1280, height: 800 },
    hasTouch: !!mobile, isMobile: !!mobile, deviceScaleFactor: mobile ? 2 : 1,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`,
      `--host-resolver-rules=MAP claude.ai 127.0.0.1:${PORT}`, '--ignore-certificate-errors'],
  });
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', m => { if (/CONTEXA/.test(m.text())) logs.push(m.text()); });
  page.on('pageerror', e => logs.push('PAGEERROR ' + e.message));
  await page.goto('https://claude.ai/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  if (serbian) await page.evaluate(() => window.__mock.appendShort(['nesto ne radi sa slusalicama', 'sta da uradim da ih povezem', 'moze, probacu to sada']));
  await page.evaluate(h => window.__mock.streamReply(h), REPLY);
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__mock.finishStream());
  const mascot = page.locator('.ctxa-mas');
  await mascot.waitFor({ timeout: 15000 });
  await page.evaluate(() => window.__mock.bottom());
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(OUT, label + '-1-trigger.png') });
  const aria = await mascot.getAttribute('aria-label');
  ok(label + ': mascot named in the user\'s language', serbian ? aria === 'Sta sad?' : aria === 'What now?', aria);

  if (mobile) await mascot.tap(); else await mascot.click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, label + '-2-doors.png') });
  const doors = await page.locator('.qc-opt').allTextContents();
  ok(label + ': five doors, the fifth because the reply ends with a question', doors.length === 5, JSON.stringify(doors));
  const tabs = await page.locator('.qc-tab').allTextContents();
  const pressed = await page.locator('.qc-tab[aria-pressed="true"]').textContent();
  ok(label + ': two tabs, the doors first for a user who is not building',
    JSON.stringify(tabs) === (serbian ? '["Sta sad?","WebPowers"]' : '["What now?","WebPowers"]') && pressed === tabs[0], JSON.stringify(tabs) + ' pressed=' + pressed);

  const tapText = async t => { const l = page.locator('.qc-opt', { hasText: t }).first(); if (mobile) await l.tap(); else await l.click(); await page.waitForTimeout(250); };
  await tapText(serbian ? 'Ne radi mi' : 'It didn’t work');
  const nums = await page.locator('.qc-num').allTextContents();
  ok(label + ': step row offers All + 3 steps', nums.length === 4, JSON.stringify(nums));
  const n2 = page.locator('.qc-num', { hasText: '2' });
  if (mobile) await n2.tap(); else await n2.click();
  await page.waitForTimeout(200);
  const cap = await page.locator('.qc-cap').textContent();
  ok(label + ': picked step shows Claude\'s first words', /^2 — Turn Bluetooth on/.test(cap), cap);
  await page.screenshot({ path: join(OUT, label + '-3-step.png') });
  await tapText(serbian ? 'Ne mogu da nadjem' : 'I can’t find it');
  const text = await page.evaluate(() => document.getElementById('composer').innerText);
  console.log('    composer:\n      ' + text.split('\n').join('\n      '));
  ok(label + ': message landed with the step quoted', serbian
    ? /^Korak 2 iz tvog odgovora \(„Turn Bluetooth on/.test(text) && /nadjem/.test(text)
    : /^Step 2 of your answer \(“Turn Bluetooth on/.test(text));
  const done = await page.locator('.qc-done').textContent().catch(() => '');
  ok(label + ': confirm line names the slot', /<…>/.test(done), done);
  await page.screenshot({ path: join(OUT, label + '-4-done.png') });

  // Selection: a short word asks what it means.
  await page.evaluate(() => { document.getElementById('composer').innerHTML = ''; });
  await page.evaluate(() => {
    const p = document.querySelector('#reply li');
    const node = p.firstChild; const r = document.createRange();
    const s = node.textContent.indexOf('Bluetooth'); r.setStart(node, s); r.setEnd(node, s + 'Bluetooth'.length);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
  });
  await page.waitForTimeout(150);
  const m2 = page.locator('.ctxa-mas');
  if (mobile) await m2.tap(); else await m2.click();
  await page.waitForTimeout(250);
  const quote = await page.locator('.qc-quote span').textContent().catch(() => '');
  ok(label + ': the selection shows as a quote chip', /Bluetooth/.test(quote), quote);
  await tapText(serbian ? 'Ne razumem' : 'I don’t get it');
  const wordLabel = await page.locator('.qc-opt').allTextContents();
  ok(label + ': short selection becomes "what does X mean"', wordLabel.some(l => /Bluetooth/.test(l)), JSON.stringify(wordLabel));
  await page.screenshot({ path: join(OUT, label + '-5-word.png') });
  await tapText('Bluetooth');
  const t2 = await page.evaluate(() => document.getElementById('composer').innerText);
  ok(label + ': word message landed', serbian ? /^Sta znaci „Bluetooth“/.test(t2) : /^What does “Bluetooth” mean/.test(t2), t2);
  ok(label + ': no page errors', !logs.some(l => /PAGEERROR/.test(l)), logs.filter(l => /PAGEERROR/.test(l)).join(' | '));
  console.log('    logs: ' + logs.filter(l => /questions|card mounted/.test(l)).join('\n          '));
  await ctx.close();
}

const launch = (label, mobile) => chromium.launchPersistentContext(join(dir, 'p-' + label), {
  headless: false, executablePath: process.env.CX_CHROME || undefined,
  viewport: mobile ? { width: 390, height: 800 } : { width: 1280, height: 800 },
  hasTouch: !!mobile, isMobile: !!mobile, deviceScaleFactor: mobile ? 2 : 1,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`,
    `--host-resolver-rules=MAP claude.ai 127.0.0.1:${PORT}`, '--ignore-certificate-errors', '--lang=en-US'],
});
const watch = page => {
  const logs = [];
  page.on('console', m => { if (/CONTEXA/.test(m.text())) logs.push(m.text()); });
  page.on('pageerror', e => logs.push('PAGEERROR ' + e.message));
  return logs;
};

const PLAN = `<p>Here is the plan:</p>
<ol><li>Create the page skeleton with a header and a footer</li><li>Add the opening hours section</li><li>Add the contact form</li></ol>
<pre><code>&lt;!DOCTYPE html&gt;</code></pre>
<p>Tell me when you want to start.</p>`;

/* WebPowers in a chat: a user building something. */
async function runWp() {
  const label = 'wp-desktop-en';
  const ctx = await launch(label, false);
  const page = await ctx.newPage();
  const logs = watch(page);
  await page.goto('https://claude.ai/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.__mock.appendShort(['I want to build a small website for my bakery', 'It should show opening hours and a contact form', 'ok, write the plan']));
  await page.evaluate(h => window.__mock.streamReply(h), PLAN);
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__mock.finishStream());
  const mascot = page.locator('.ctxa-mas');
  await mascot.waitFor({ timeout: 15000 });
  await page.evaluate(() => window.__mock.bottom());
  await page.waitForTimeout(700);
  ok(label + ': the bubble asks "Building something?"', (await mascot.getAttribute('aria-label')) === 'Building something?');
  await mascot.click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, label + '-1-tab.png') });
  const pressed = await page.locator('.qc-tab[aria-pressed="true"]').textContent();
  const doors = await page.locator('.qc-opt').allTextContents();
  ok(label + ': the card opens on WebPowers with Spec / Plan / Task / Review',
    pressed === 'WebPowers' && JSON.stringify(doors) === '["Spec","Plan","Task","Review"]', pressed + ' ' + JSON.stringify(doors));
  await page.locator('.qc-opt', { hasText: 'Task' }).first().click();
  await page.waitForTimeout(250);
  const ref = await page.locator('.qc-ref span').first().textContent();
  const nums = await page.locator('.qc-num').allTextContents();
  ok(label + ': "Which task?" offers All + 3 tasks', ref === 'Which task?' && nums.length === 4, ref + ' ' + JSON.stringify(nums));
  const leaves = await page.locator('.qc-opt').allTextContents();
  ok(label + ': a reply with code offers the test result', leaves.includes('Here is the test result'), JSON.stringify(leaves));
  await page.locator('.qc-num', { hasText: '2' }).click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(OUT, label + '-2-task.png') });
  await page.locator('.qc-opt', { hasText: 'Start the task' }).click();
  await page.waitForTimeout(250);
  const text = await page.evaluate(() => document.getElementById('composer').innerText);
  console.log('    composer:\n      ' + text.split('\n').join('\n      '));
  ok(label + ': the task message landed, test first', /^Task 2 of the plan \(“Add the opening hours section”\):\nLet’s do this task, and only this one\. Write the test first/.test(text), text.slice(0, 120));
  await page.screenshot({ path: join(OUT, label + '-3-done.png') });
  // The other tab is one tap away.
  await page.evaluate(() => { document.getElementById('composer').innerHTML = ''; });
  await page.locator('.ctxa-mas').click();
  await page.waitForTimeout(250);
  await page.locator('.qc-tab', { hasText: 'What now?' }).click();
  await page.waitForTimeout(200);
  const qcDoors = await page.locator('.qc-opt').allTextContents();
  ok(label + ': the doors are one tap away', qcDoors.length === 4 && qcDoors[0] === 'I don’t get it', JSON.stringify(qcDoors));
  ok(label + ': no page errors', !logs.some(l => /PAGEERROR/.test(l)), logs.filter(l => /PAGEERROR/.test(l)).join(' | '));
  await ctx.close();
}

/* WebPowers on an empty chat: at /new on load, and after an in-app "New chat". */
async function runNew() {
  const label = 'wp-new-en';
  const ctx = await launch(label, false);
  const page = await ctx.newPage();
  const logs = watch(page);
  await page.goto('https://claude.ai/new', { waitUntil: 'domcontentloaded' });
  const chip = page.locator('.wp-new .qc-opt');
  await chip.waitFor({ timeout: 15000 }).catch(() => {});
  ok(label + ': an empty /new offers the spec chip', (await chip.count()) === 1 && (await chip.textContent()) === 'Building something? Spec first');
  await page.screenshot({ path: join(OUT, label + '-1-chip.png') });
  await chip.click();
  await page.waitForTimeout(250);
  const text = await page.evaluate(() => document.getElementById('composer').innerText);
  ok(label + ': the ask landed with the idea slot last',
    /^I want to build something\. Before you write any code/.test(text) && /\n\s*My idea:\n<describe it in a sentence or two>$/.test(text.trim()), text.slice(-80));
  await page.waitForTimeout(1200);
  const note = await page.locator('.wp-new .qc-done').textContent().catch(() => '');
  ok(label + ': the confirm line stays after the chip wrote into the composer', /<…>/.test(note), note);
  await page.screenshot({ path: join(OUT, label + '-2-done.png') });
  // Typing your own words takes the chip away.
  await page.goto('https://claude.ai/new', { waitUntil: 'domcontentloaded' });
  await chip.waitFor({ timeout: 15000 }).catch(() => {});
  await page.evaluate(() => { const c = document.getElementById('composer'); c.textContent = 'my own words'; c.dispatchEvent(new InputEvent('input', { bubbles: true })); });
  await page.waitForTimeout(1500);
  ok(label + ': text the chip did not write takes the chip away', (await page.locator('.wp-new').count()) === 0);
  // An in-app "New chat" from a conversation: an SPA path change, not a load.
  await page.goto('https://claude.ai/chat/00000000-0000-4000-8000-000000000000', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  ok(label + ': no chip inside an existing conversation', (await page.locator('.wp-new').count()) === 0);
  await page.evaluate(() => {
    for (const e of document.querySelectorAll('[data-testid="user-message"], .font-claude-response, [data-is-streaming]')) e.remove();
    document.getElementById('composer').innerHTML = '';
    history.pushState({}, '', '/new');
  });
  await chip.waitFor({ timeout: 5000 }).catch(() => {});
  ok(label + ': an in-app "New chat" offers the chip too', (await chip.count()) === 1);
  await page.screenshot({ path: join(OUT, label + '-3-spa.png') });
  ok(label + ': no page errors', !logs.some(l => /PAGEERROR/.test(l)), logs.filter(l => /PAGEERROR/.test(l)).join(' | '));
  console.log('    logs: ' + logs.filter(l => /webpowers/.test(l)).join('\n          '));
  await ctx.close();
}

try {
  await run('desktop-en', { mobile: false, serbian: false });
  await run('phone-sr', { mobile: true, serbian: true });
  await runWp();
  await runNew();
} finally { server.close(); }
console.log(failures ? `\n${failures} FAILED` : '\nall browser checks passed');
process.exit(failures ? 1 : 0);
