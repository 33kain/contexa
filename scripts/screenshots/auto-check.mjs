/* The automatic message (extension/next-message.js) in a real Chromium: the real extension against a mock
   claude.ai, a fake CONTEXA backend and a fake api.anthropic.com. No network, no key.
     node scripts/screenshots/auto-check.mjs <outDir>      writes screenshots there, exits 1 on any failure
   Needs Playwright (NODE_PATH) and a Chromium (CX_CHROME), see README.md here, and openssl.
   CX_TIPTAP=<bundle.js> puts a real Tiptap editor in the composer (window.makeEditor), otherwise a plain
   contenteditable stands in. CX_NEXT=<file> tests another next-message.js, CX_ONLY=<regex> picks parts by
   name, CX_PORT moves the ports so that two runs can go side by side.
   A mock cannot prove that the live site works. */
import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, mkdirSync, copyFileSync, rmSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), OUT = process.argv[2];
if (!OUT) { console.error('Usage: node auto-check.mjs <outDir>'); process.exit(1); }
mkdirSync(OUT, { recursive: true });
const pw = await import(pathToFileURL(join(process.env.NODE_PATH, 'playwright-core', 'index.js')).href);
const chromium = pw.chromium || pw.default.chromium;
let bad = 0; const t00 = Date.now();
const ok = (name, pass, extra = '') => { if (!pass) bad++; console.log((pass ? 'ok    ' : 'FAIL  ') + name + (pass ? '' : '  ' + extra)); };
const tiptap = process.env.CX_TIPTAP ? readFileSync(process.env.CX_TIPTAP, 'utf8') : '';

const PAGE = `<!doctype html><html lang="en" data-mode="dark"><meta charset="utf-8"><title>Claude</title><style nonce="m">
*,::before,::after{box-sizing:border-box;border:0 solid}body{margin:0;background:#262624;color:#f5f4ef;font:16px/1.5 system-ui,sans-serif}
/* as on claude.ai: one scrolling column, with the field stuck to its bottom edge and the text passing under it */
main{display:flex;flex-direction:column;height:100vh;overflow-y:auto}.dock{position:sticky;bottom:0;padding-bottom:24px;background:linear-gradient(#26262400,#262624 40px)}#col{flex:1 0 auto;max-width:740px;width:100%;margin:0 auto;padding:24px}
.u{background:#3a3a37;border-radius:14px;padding:10px 16px;margin:16px 0 16px auto;width:fit-content}
.box{position:relative;transition:all .2s;max-width:740px;width:calc(100% - 32px);margin:0 auto;background:#30302e;border:1px solid #3f3f3c;border-radius:20px;padding:16px 20px}
.hint{position:absolute;left:20px;top:16px;color:#8f8d85;pointer-events:none}.box:has(.is-editor-empty) .hint{display:block}.hint{display:none}
.scroll{max-height:384px;overflow-y:auto}.ProseMirror{outline:none;min-height:24px;white-space:pre-wrap}.ProseMirror p{margin:0}
.bar{display:flex;justify-content:flex-end;margin-top:12px}.bar b{width:32px;height:32px;border-radius:8px;background:#d97757}</style>
<main><div id="col"></div><div class="dock"><div class="box"><div class="hint">Reply to Claude...</div><div class="scroll" id="ed"></div><div class="bar"><b tabindex="0"></b></div></div></div></main>
<script nonce="m">${tiptap.replace(/<\/script/g, '<\\/script')}</script><script nonce="m">
const col=document.getElementById('col'),ed=document.getElementById('ed');let E=null;
function mount(){ed.innerHTML='';if(window.makeEditor){E=window.makeEditor(ed)}else{ed.innerHTML='<div class="ProseMirror tiptap" contenteditable="true" aria-label="Write your prompt to Claude"><p class="is-empty is-editor-empty" data-placeholder="Reply to Claude..."><br></p></div>'}}
mount();const pm=()=>ed.querySelector('.ProseMirror');
const M=window.M={mount,text:()=>pm().textContent,html:()=>pm().innerHTML,
 user(t){const r=document.createElement('div');r.className='group/message-row';r.innerHTML='<div class="u" data-testid="user-message"></div>';r.firstChild.textContent=t;col.append(r)},
 reply(blocks,live){const r=document.createElement('div');r.className='group/message-row';r.innerHTML='<div data-is-streaming="'+!!live+'">'+blocks.map(b=>'<div class="standard-markdown">'+b+'</div>').join('<button>Used a tool</button>')+'</div>';col.append(r);document.querySelector('main').scrollTop=1e6},
 done(){document.querySelectorAll('[data-is-streaming]').forEach(e=>e.setAttribute('data-is-streaming','false'))},
 clear(){if(E)E.commands.clearContent();else pm().innerHTML='<p class="is-empty is-editor-empty" data-placeholder="Reply to Claude..."><br></p>'},
 open(path,msgs){history.pushState({},'',path);col.innerHTML='';msgs.forEach(m=>m[0]==='u'?M.user(m[1]):M.reply([m[1]],false))},
 /* text arriving in steps. flag 'true': marked while it streams. 'false': never marked. 'late': the reply's own
    wrapper appears only when it is complete. A '|' in the text is a pause of pauseMs. */
 async stream(text,flag,pauseMs){const r=document.createElement('div');r.className='group/message-row';const w=document.createElement('div'),b=document.createElement('div');w.append(b);r.append(w);
  if(flag!=='late'){w.setAttribute('data-is-streaming',flag);b.className='standard-markdown'}col.append(r);await new Promise(f=>setTimeout(f,300));
  for(const [i,part] of text.split('|').entries()){if(i)await new Promise(f=>setTimeout(f,pauseMs));for(const word of part.match(/\\S+\\s*/g)){b.textContent+=word;await new Promise(f=>setTimeout(f,25))}}
  if(!r.isConnected)return;w.setAttribute('data-is-streaming','false');b.className='standard-markdown'},
 say(text,flag,path,pauseMs){M.sendOnly(path);M.stream(text,flag,pauseMs)},
 sendOnly(path){const t=M.text();M.clear();M.user(t);if(path)setTimeout(()=>history.pushState({},'',path),150)},
 // what claude.ai does on send: takes the text, empties the box, shows the message, starts a reply
 send(blocks,path){const t=M.text();M.clear();M.user(t);M.reply(blocks,true);if(path)setTimeout(()=>history.pushState({},'',path),150);return t}};
</script></html>`;

const dir = mkdtempSync(join(tmpdir(), 'cx-auto-'));
const BACKEND = 'contexa-api.michu110899.workers.dev', KEY = 'sk-ant-fake';
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'k'), '-out', join(dir, 'c'), '-days', '2', '-subj', '/CN=claude.ai',
  '-addext', 'subjectAltName=DNS:claude.ai,DNS:api.anthropic.com,DNS:' + BACKEND], { stdio: 'pipe', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
const EXT = join(dir, 'ext');
cpSync(join(here, '../../extension'), EXT, { recursive: true });
if (process.env.CX_NEXT) copyFileSync(process.env.CX_NEXT, join(EXT, 'next-message.js'));
const LONG = 'A fairly long answer that goes on for a while, so that it passes the minimum length CONTEXA asks for before it makes any call at all. ';
const wait = ms => new Promise(r => setTimeout(r, ms));
const YES = { auto: 'on', autoConsent: 1, autoVia: 'hosted' };

/* Each part has its own server and browser, so the parts run at the same time. */
// Starting a browser is the heavy moment, so only four start at once; after that a part mostly waits.
let starting = 0; const line = [];
const turnToStart = () => starting < 4 ? (starting++, null) : new Promise(r => line.push(r));
const started = () => { const next = line.shift(); if (next) next(); else starting--; };
let nextPort = Number(process.env.CX_PORT || 8644);
async function part(name, storage, run) {
if (process.env.CX_ONLY && !new RegExp(process.env.CX_ONLY).test(name)) return;
const PORT = nextPort++; await turnToStart(); const began = Date.now(); let up = false;
// calls: what left for the backend or for Anthropic on a next message; other: every other request to either
const api = { status: 200, text: 'x', delay: 0, body: null }, calls = [], other = [];
const server = createServer({ key: readFileSync(join(dir, 'k')), cert: readFileSync(join(dir, 'c')) }, (q, s) => {
  const h = String(q.headers.host).split(':')[0], cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
  if (h === 'claude.ai') {
    if (q.url.startsWith('/api/')) { s.writeHead(404, cors); return s.end('{}'); }
    s.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "script-src 'nonce-m'; style-src 'nonce-m'" }); return s.end(PAGE);
  }
  let b = ''; q.on('data', d => { b += d; }).on('end', async () => {
    if (q.method === 'OPTIONS') { s.writeHead(204, cors); return s.end(); }
    if (h === BACKEND && q.url !== '/v1/next-message') { other.push(q.url); s.writeHead(200, cors); return s.end(JSON.stringify(q.url === '/v1/fork' ? { brief: 'Goal: the brief', quota: {} } : { moves: [{ label: 'Do it', text: 'Do it now.', evidence: 'x' }], grounding: { total: 1 } })); }
    calls.push({ to: h, body: JSON.parse(b), headers: q.headers }); const a = { ...api };
    await wait(a.delay); s.writeHead(a.status, cors);
    s.end(JSON.stringify(a.status !== 200 ? a.body || { error: 'nope' } : h === BACKEND ? { text: a.text, quota: { used: 1, limit: 20 } }
      : { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify({ draft: 'd', claims: [], text: a.text }) }], usage: {} }));
  });
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));
const map = ['claude.ai', 'api.anthropic.com', BACKEND].map(h => 'MAP ' + h + ' 127.0.0.1:' + PORT).join(',');
const launch = n => chromium.launchPersistentContext(join(dir, 'p' + PORT + '-' + n), { headless: false, viewport: { width: 1000, height: 700 }, ignoreHTTPSErrors: true, executablePath: process.env.CX_CHROME,
  colorScheme: 'dark', args: ['--disable-extensions-except=' + EXT, '--load-extension=' + EXT, '--host-resolver-rules=' + map, '--ignore-certificate-errors', '--no-proxy-server', '--no-first-run'] });
let ctx = await launch(1);
try {
  const findSw = async () => { for (let i = 0; i < 40; i++) { for (const w of ctx.serviceWorkers()) if (await w.evaluate(() => chrome.runtime.getManifest().name.startsWith('CONTEXA')).catch(() => false)) return w; await wait(200); } return null; };
  // now and then a browser comes up without its extension; that says nothing about CONTEXA, so it is started once more, and said so
  let sw = await findSw();
  if (!sw) { console.log(`      ${name}: the browser came up without the extension, starting it again`); await ctx.close(); ctx = await launch(2); sw = await findSw(); if (!sw) throw new Error(name + ': no service worker'); }
  const id = new URL(sw.url()).host, set = o => sw.evaluate(o => chrome.storage.local.set(o), o), store = () => sw.evaluate(() => chrome.storage.local.get());
  if (storage) await set(storage);
  const page = await ctx.newPage(), errs = []; page.on('pageerror', e => errs.push(e.message));
  // what the bubble says: the message, the question or the notice; '' when it is not on screen
  const bubble = () => page.evaluate(() => { const h = document.getElementById('contexa-next'); return h && h.checkVisibility() ? [...h.shadowRoot.querySelectorAll('.take span, .card b, .card p')].map(e => e.textContent).join(' ') : ''; });
  const button = async text => { const p = await page.evaluate(t => { const b = [...document.getElementById('contexa-next').shadowRoot.querySelectorAll('button')].find(b => b.textContent.startsWith(t)); if (!b) return null; const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, text); if (!p) throw new Error('no button ' + text); await page.mouse.click(...p); };
  // 0.9.100's own row: is the mascot there, and what does the label say
  const row = () => page.evaluate(() => { const h = document.querySelector('[data-contexa]'), w = h && h.shadowRoot.querySelector('.wrap'); return { mascot: !!w && !!w.querySelector('.ctxa-mas'), text: w && w.checkVisibility() ? w.innerText : '', top: w ? w.getBoundingClientRect().top : 0, bottom: w ? w.getBoundingClientRect().bottom : 0 }; });
  // where things are: the bubble must cover neither the field nor the end of the reply
  const geo = () => page.evaluate(() => { const r = e => e.getBoundingClientRect(), h = r(document.getElementById('contexa-next')), b = r(document.querySelector('.box')), t = [...document.querySelectorAll('.standard-markdown')].at(-1);
    return { top: h.top, bottom: h.bottom, left: h.left, right: h.right, box: b.top, boxLeft: b.left, boxRight: b.right, field: r(document.querySelector('.ProseMirror')).height, reply: r(t).bottom, room: getComputedStyle(document.querySelector('.box')).marginTop }; });
  const onField = g => g.top >= 0 && g.bottom < g.box && g.box - g.bottom < 20 && g.left >= g.boxLeft && g.right <= g.boxRight + 1, clear = g => onField(g) && g.reply < g.top;
  const until = async (f, ms = 6000) => { for (const t = Date.now(); Date.now() - t < ms;) { if (await f()) return true; await wait(100); } return false; };
  const says = (text, ms) => until(async () => (await bubble()).includes(text), ms);
  const type = async t => { await page.click('.ProseMirror'); await page.keyboard.type(t); }, text = () => page.evaluate(() => M.text());
  const send = (blocks, path) => page.evaluate(([b, p]) => M.send(b, p), [blocks, path]), done = () => page.evaluate(() => M.done());
  const round = async (t, reply, path) => { if (t) await type(t); await send([reply], path); await wait(500); await done(); };   // type, send, let the reply finish
  const say = (t, flag, path, pause) => page.evaluate(a => M.say(...a), [t, flag, path, pause || 0]);   // the same with the text arriving word by word
  const P = k => '/chat/' + k.repeat(8) + '-1111-1111-1111-111111111111';
  const open = (k, msgs) => page.evaluate(([p, m]) => M.open(p, m), [P(k), msgs || [['u', 'pitanje ' + k], ['a', LONG + 'reply ' + k]]]);
  const asked = u => { const c = calls.at(-1); return !!c && JSON.stringify(c.body).includes(u); };
  await page.goto('https://claude.ai/new'); await wait(1000); up = true; started();
  await run({ ctx, id, page, api, calls, other, set, store, bubble, button, row, geo, onField, clear, until, says, type, text, send, done, round, say, P, open, asked });
  ok(name + ': no errors on the page', !errs.length, errs.join(' | '));
} finally { if (!up) started(); await ctx.close(); server.close(); }
console.log(`      ${name}: ${Math.round((Date.now() - began) / 1000)} s`);
}

// allSettled: a part that breaks must not cut the others short or leave the folder behind
const results = await Promise.allSettled([
part('consent', null, async ({ page, api, calls, other, store, bubble, button, row, geo, clear, until, says, type, text, round, open }) => {
  api.text = 'after the yes'; await round('which machine should I buy', LONG, '/chat/22222222-2222-2222-2222-222222222222');
  ok('a new install is asked first', await says('Should CONTEXA write your next message?') && calls.length === 0, calls.length + ' ' + await bubble());
  const q = await bubble(); ok('the question says what is sent, when and where', /your messages in that chat and Claude’s latest reply/.test(q) && /after each reply and when you open a chat/.test(q) && /our server, which passes them to Anthropic/.test(q), q);
  const g = await geo(); ok('it covers neither the field nor the reply', clear(g), JSON.stringify(g)); ok('the mascot is still there', (await row()).mascot); await page.screenshot({ path: join(OUT, '1-question.png') });
  await page.click('.ProseMirror'); await page.keyboard.press('Tab'); await wait(300); ok('Tab is not a yes', calls.length === 0 && !(await store()).auto && await text() === '');
  await page.evaluate(() => [...document.getElementById('contexa-next').shadowRoot.querySelectorAll('button')].forEach(b => b.textContent === 'Turn on' && b.click())); await wait(300);
  ok('nor is a click made by the page itself', !(await store()).auto);
  await type('a'); ok('typing puts the question away', await until(async () => await bubble() === '', 800)); await page.keyboard.press('Backspace');
  await open('a'); await wait(2600); ok('that was no answer, and it does not come back on this page', calls.length === 0 && await bubble() === '' && !(await store()).auto && (await store()).autoAsked === 1, JSON.stringify(await store()));
  await page.reload(); await wait(900); await open('b'); ok('it does on the next one, on entering a chat', await says('Should CONTEXA') && calls.length === 0);
  await button('Turn on'); ok('after "Turn on" the message for this chat comes by itself', await says('after the yes') && calls.length === 1 && (await store()).auto === 'on', calls.length + ' ' + await bubble());
  ok('and the mascot makes room for it', await until(async () => !(await row()).mascot && (await row()).text === '', 2000), JSON.stringify(await row())); ok('nothing else was sent', other.length === 0, other.join());
}),
part('not now', null, async ({ page, calls, other, store, bubble, button, row, geo, until, says, round, open }) => {
  await round('first question', LONG, '/chat/22222222-2222-2222-2222-222222222222'); await says('Should CONTEXA'); await button('Not now');
  ok('"Not now" puts it away and the strip with it', await until(async () => await bubble() === '' && (await geo()).room === '0px', 1500));
  await round('second question', LONG + 'two'); await open('c'); await wait(2600); await page.reload(); await wait(900); await open('d'); await wait(2600);
  ok('no question and no call after that', calls.length === 0 && await bubble() === '' && (await store()).auto === 'off', calls.length + ' ' + await bubble());
  ok('0.9.100 goes on as it was: the mascot', await until(async () => (await row()).mascot, 3000)); await page.click('[data-contexa] .ctxa-mas'); ok('and its row of moves', await until(async () => (await row()).text.includes('Do it'), 3000) && other.join() === '/v1/next-steps', other.join());
}),
part('own key', { apiKey: KEY }, async ({ api, calls, set, bubble, button, says, until, round, open, asked }) => {
  api.text = 'on my own key'; await round('which machine', LONG, '/chat/22222222-2222-2222-2222-222222222222');
  ok('own key: asked too, and told it goes straight to Anthropic', await says('straight to Anthropic, on your own API key') && !(await bubble()).includes('our server') && calls.length === 0);
  await button('Turn on'); ok('own key: one call, to Anthropic only', await says('on my own key') && calls.length === 1 && calls[0].to === 'api.anthropic.com' && calls[0].headers['x-api-key'] === KEY && !JSON.stringify(calls[0].body).includes(KEY), calls.length);
  const b = calls[0].body; ok('own key: the backtested request', b.model === 'claude-sonnet-5-6' && b.output_config.effort === 'low' && !('thinking' in b) && b.messages[0].content === "THIS CHAT, the user's messages:\n[1] which machine\n\nCLAUDE'S LATEST REPLY:\n" + LONG.trim(), JSON.stringify(b.messages));
  Object.assign(api, { status: 401 }); await open('b'); ok('a refused key is said, once', await says('did not accept your API key')); await button('OK'); await open('c'); await wait(2600); ok('and not again on this page', await bubble() === '');
  Object.assign(api, { status: 200 }); await set({ apiKey: '' }); await open('d'); ok('without the key the question comes back, now about our server', await says('our server') && calls.every(c => c.to === 'api.anthropic.com'));
}),
part('message', YES, async ({ page, api, calls, bubble, button, row, geo, clear, until, says, type, text, round, done, send }) => {
  Object.assign(api, { text: 'aparat je [marka i model], kako tačno da ispustim vazduh "na" njemu?', delay: 300 });
  await round('koji aparat da kupim', '<p>' + LONG + '</p><ul><li>prvi</li></ul>', '/chat/22222222-2222-2222-2222-222222222222');
  ok('the first reply of a new chat: the bubble, one call', await says('aparat je [marka i model], kako tačno') && calls.length === 1, calls.length + ' ' + await bubble());
  const b = calls[0].body; ok('hosted: the reply and your messages, nothing else', Object.keys(b).sort().join() === 'reply,turns' && b.turns.length === 1 && b.turns[0].text === 'koji aparat da kupim' && b.reply.startsWith('A fairly long') && b.reply.endsWith('- prvi'), JSON.stringify(b));
  let g = await geo(); ok('above the field, below the reply', clear(g), JSON.stringify(g)); ok('the field keeps its size and stays empty', Math.round(g.field) === 24 && await text() === ''); ok('no mascot beside it', !(await row()).mascot && (await row()).text === '');
  await page.screenshot({ path: join(OUT, '2-message.png') });
  await page.click('.ProseMirror'); await page.keyboard.press('Tab'); await wait(200);
  ok('Tab writes the text and selects the blank', await text() === api.text && await page.evaluate(() => getSelection().toString()) === '[marka i model]', await text());
  await page.keyboard.type('Gaggia'); ok('typing fills it', (await text()).startsWith('aparat je Gaggia, kako')); ok('nothing was sent to the chat', await page.evaluate(() => document.querySelectorAll('.u').length) === 1);
  api.text = 'both, which one has the last boat back?'; await round('', LONG + 'two'); await says('last boat');
  await button('both'); await wait(200); ok('a click takes it too', await text() === api.text, await text());
  api.text = 'third one'; await round('', LONG + 'three'); await says('third one'); await type('m');
  ok('one letter puts it away, with the strip', await until(async () => await bubble() === '' && (await geo()).room === '0px', 1500)); await page.keyboard.press('Tab'); ok('and Tab is the page\'s own again', await text() === 'm');
  Object.assign(api, { text: 'came late', delay: 1500 }); await round('oje pitanje', LONG + 'four'); await wait(700); await type('pisem'); await wait(1800); ok('an answer that comes late does not show over your typing', await bubble() === ''); await page.evaluate(() => M.clear());
  const n = calls.length; api.delay = 0; await round('kratko', 'Da.'); await wait(1300); ok('a one-line reply: no call', calls.length === n);
  await type('pitanje'); await send([LONG + 'ten'], null); await type('vec pisem'); await wait(300); await done(); await wait(1300); ok('text already in the box: no call', calls.length === n); await page.evaluate(() => M.clear());
  api.text = ''; await round('nista', LONG + 'eleven'); await wait(1500); ok('nothing to suggest: nothing shows', calls.length === n + 1 && await bubble() === '');
}),
part('place', YES, async ({ page, api, bubble, geo, onField, clear, until, says, type, text, send, done }) => {
  await page.evaluate(() => M.open('/chat/55555555-5555-5555-5555-555555555555', [['u', 'drugi razgovor'], ['a', 'ok']]));
  api.text = 'A '.repeat(95) + 'end?'; await type('drugo pitanje'); await send([LONG + 'BLOCK ONE', 'BLOCK TWO'], null); await wait(400); await done(); await says('end');
  let g = await geo(); ok('a long message: a taller bubble, still clear of the field and the reply', g.bottom - g.top > 90 && Math.round(g.field) === 24 && clear(g), JSON.stringify(g)); await page.screenshot({ path: join(OUT, '3-long-message.png') });
  // a chat that just fits the window and starts to scroll only when the bubble takes its strip
  api.text = 'after a full window'; await type('taman'); await send([LONG + 'FULL'], null); await wait(300);
  await page.evaluate(() => { const m = document.querySelector('main'), t = [...document.querySelectorAll('.standard-markdown')].at(-1), r = document.querySelector('#col'); r.style.paddingBottom = '0'; [...r.children].slice(0, -2).forEach(e => e.remove());
    while (m.scrollHeight <= m.clientHeight) t.append(document.createElement('br'), 'one more line'); t.lastChild.remove(); t.lastChild.remove(); });
  const fits = await page.evaluate(() => { const m = document.querySelector('main'); return m.scrollHeight <= m.clientHeight; }); await done(); await says('full window');
  g = await geo(); ok('a chat that just fits: its last line stays in view', fits && clear(g), fits + ' ' + JSON.stringify(g)); await page.evaluate(() => { document.querySelector('#col').style.paddingBottom = ''; });
  api.text = 'after a long reply'; await type('dugacko'); await send([('<p>' + LONG + '</p>').repeat(10) + 'LAST LINE'], null); await wait(300);
  await page.evaluate(() => { document.querySelector('main').scrollTop = 1e6; }); await done(); await says('after a long');
  g = await geo(); ok('a long reply read to its end: the same', clear(g) && g.reply > 100, JSON.stringify(g));
  api.text = 'reading higher up'; await type('jos duze'); await send([('<p>' + LONG + '</p>').repeat(10)], null); await wait(300); await page.evaluate(() => { document.querySelector('main').scrollTop -= 400; });
  const at = await page.evaluate(() => document.querySelector('main').scrollTop); await done(); await says('higher'); ok('a user reading higher up is not scrolled', at > 0 && await page.evaluate(() => document.querySelector('main').scrollTop) === at, at);
  await page.setViewportSize({ width: 420, height: 700 }); await wait(500); g = await geo(); ok('a narrow window: the bubble follows the field', onField(g), JSON.stringify(g)); await page.setViewportSize({ width: 1000, height: 700 }); await wait(300);
  await page.evaluate(() => M.mount()); ok('it comes back if the page rebuilds the composer', await says('higher', 1500));
  await page.evaluate(() => { document.querySelector('.bar b').focus(); }); await page.keyboard.press('Tab'); ok('Tab elsewhere on the page is left alone', await text() === '');
  await page.evaluate(() => { document.querySelector('.ProseMirror').remove(); }); await wait(700); ok('no field, no bubble', await bubble() === ''); await page.evaluate(() => M.mount()); ok('and back with it', await says('higher', 1500));
  await page.evaluate(() => { const d = document.createElement('div'); d.id = 'cover'; d.style.cssText = 'position:fixed;inset:0;z-index:50;background:#000a'; document.body.append(d); M.clear(); M.user('ispod prozora'); M.stream('x '.repeat(90), 'false', 0); });
  await wait(6500); g = await geo(); ok('behind a window of the page\'s own it does not stay, nor its strip', await bubble() === '' && g.room === '0px', await bubble() + ' ' + g.room);
}),
part('no flag', YES, async ({ page, api, calls, bubble, until, says, type, say, asked }) => {
  api.text = 'first without a flag'; await type('koji aparat da kupim'); await say(LONG + 'END ONE', 'false', '/chat/a1111111-1111-1111-1111-111111111111');
  ok('no flag: the bubble, one call with the whole reply', await says('first without') && calls.length === 1 && calls[0].body.reply.endsWith('END ONE'), calls.length);
  await type('nastavi'); api.text = 'second without a flag'; await say(LONG + 'END TWO', 'false'); await says('second'); await type('nastavi'); api.text = 'third without a flag'; await say(LONG + 'END THREE', 'false');
  ok('no flag: the same message twice is two turns', await says('third') && calls.length === 3, calls.length);
  api.text = 'after a late wrapper'; await type('jos jedno pitanje'); await say(LONG + 'END', 'late'); ok('a reply whose wrapper comes last', await says('late wrapper') && calls.length === 4, calls.length);
  await page.evaluate(() => { const r = document.querySelector('#col').lastChild; r.remove(); setTimeout(() => document.querySelector('#col').append(r), 700); }); await wait(500);
  ok('it hides while the reply is off the page', await bubble() === ''); ok('and comes back without a call', await says('late wrapper') && calls.length === 4, calls.length);
  api.text = 'after the retry'; await page.evaluate(l => { document.querySelector('#col').lastChild.remove(); M.stream(l + 'AGAIN', 'false', 0); }, LONG); ok('a retry is a new reply', await says('after the retry') && calls.length === 5, calls.length);
  api.text = 'after an edit'; await page.evaluate(l => { M.user('izmenjena poruka'); M.stream(l + l + 'EDITED', 'false', 0); }, LONG); ok('so is the answer to an edited message', await says('after an edit', 8000) && calls.length === 6, calls.length);
}),
part('pause', YES, async ({ api, calls, bubble, until, says, type, say }) => {
  let all = ''; Object.assign(api, { text: 'about half', delay: 1300 }); await type('duga prica'); await say(LONG + '|' + LONG + 'WHOLE', 'false', '/chat/c1111111-1111-1111-1111-111111111111', 2300);
  await until(async () => { all += await bubble(); return calls.length === 1; }); Object.assign(api, { text: 'about the whole', delay: 0 }); await until(async () => { const b = await bubble(); all += b; return b.includes('whole'); }, 8000);
  ok('a pause in the reply: the stale message never shows', !all.includes('about half') && all.includes('about the whole'), all); ok('and the last call has the whole reply', calls.length === 2 && calls[1].body.reply.endsWith('WHOLE'), calls.length);
  const n = calls.length; await type('treca prica'); await say([1, 2, 3, 4].map(k => LONG + k).join('|') + ' ALL', 'false', null, 2200); await until(() => calls.length > n && calls.at(-1).body.reply.endsWith('ALL'), 20000);
  ok('three pauses cost fewer calls than pauses', calls.length - n <= 2 && calls.at(-1).body.reply.endsWith('ALL'), calls.length - n);
}),
part('entering', YES, async ({ page, api, calls, bubble, until, says, type, say, P, open, asked }) => {
  api.text = 'about chat a'; await open('a'); ok('entering an old chat: one call, about that chat', await says('chat a') && calls.length === 1 && asked('pitanje a'), calls.length); await wait(1300);
  api.text = 'about chat b'; await page.evaluate(([p, a]) => { history.pushState({}, '', p); setTimeout(() => M.open(p, [['u', 'pitanje b'], ['a', a]]), 2600); }, [P('b'), LONG + 'reply b']); await wait(2300);
  ok('the previous chat still on the page: nothing is asked', calls.length === 1 && await bubble() === '', calls.length + ' ' + await bubble()); ok('then the entered chat, once', await says('chat b') && calls.length === 2 && asked('pitanje b') && !asked('pitanje a'), calls.length); await wait(1300);
  api.text = 'about chat c'; await page.evaluate(([p, a]) => { document.querySelector('#col').innerHTML = ''; M.user('pitanje c'); M.reply([a], false); setTimeout(() => history.pushState({}, '', p), 350); }, [P('c'), LONG + 'reply c']); ok('messages first, address later: one call', await says('chat c') && calls.length === 3 && asked('pitanje c'), calls.length);
  api.text = 'a new call'; await open('a'); ok('back in an earlier chat: its bubble, no call', await says('chat a') && calls.length === 3, calls.length + ' ' + await bubble());
  Object.assign(api, { delay: 1200, text: 'about chat d' }); await open('d'); await until(() => calls.length === 4); Object.assign(api, { delay: 0, text: 'a new call' }); await open('b'); ok('left before the answer: it does not show in the other chat', await says('chat b') && calls.length === 4, await bubble());
  await open('d'); ok('and it is there on the way back', await says('chat d') && calls.length === 4, calls.length + ' ' + await bubble());
  await page.reload(); await wait(900); await open('d'); ok('a reload does not pay again', await says('chat d') && calls.length === 4, calls.length + ' ' + await bubble());
  // Playwright reports every tab as visible, so the extension's own view of the page is told otherwise
  const cdp = await page.context().newCDPSession(page), worlds = []; cdp.on('Runtime.executionContextCreated', e => worlds.push(e.context)); await cdp.send('Runtime.enable');
  const view = async v => { const w = worlds.filter(c => c.name.startsWith('CONTEXA')); for (const c of w) await cdp.send('Runtime.evaluate', { contextId: c.id, expression: `Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'${v}'})` }); return w.length; };
  const told = await view('hidden'); api.text = 'about chat e'; await open('e'); await wait(3000); ok('a tab out of view asks nothing', told === 1 && calls.length === 4, told + ' ' + calls.length); await view('visible'); ok('and asks when it comes into view', await says('chat e') && calls.length === 5, calls.length + ' ' + await bubble());
}),
part('long old chat', YES, async ({ page, api, calls, other, bubble, row, geo, onField, until, says, type, say, open }) => {
  const big = 'word '.repeat(2200);   // six of these pass the 12,000 tokens from which the thread's weight is shown
  api.text = 'on entering'; await open('e', [1, 2, 3, 4, 5, 6].flatMap(k => [['u', 'staro pitanje broj ' + k], ['a', big + LONG + k]]));
  ok('a long old chat: one call, about its last reply', await says('on entering') && calls.length === 1 && calls[0].body.reply.length <= 6000 && calls[0].body.turns.length === 6, calls.length);
  ok('its weight and the way out are still there, without the mascot', await until(async () => /tokens off every message/i.test((await row()).text) && !(await row()).mascot, 4000), JSON.stringify(await row()));
  let r = await row(), g = await geo(); ok('the two do not overlap', onField(g) && r.bottom <= g.top + 1, JSON.stringify({ r, g })); await page.screenshot({ path: join(OUT, '4-long-chat.png') });
  await page.setViewportSize({ width: 420, height: 700 }); await wait(600); r = await row(); g = await geo(); ok('nor in a narrow window', onField(g) && (r.text === '' || r.bottom <= g.top + 1), JSON.stringify({ r, g })); await page.screenshot({ path: join(OUT, '5-long-chat-narrow.png') }); await page.setViewportSize({ width: 1000, height: 700 }); await wait(500);
  await page.evaluate(() => { const c = document.querySelector('#col'); window.tail = [...c.children].slice(-4); tail.forEach(e => e.remove()); }); await wait(2300); ok('scrolled far up: nothing is asked', calls.length === 1, calls.length);
  await page.evaluate(() => document.querySelector('#col').append(...tail)); await wait(1800); ok('and back: the bubble, no call', calls.length === 1 && (await bubble()).includes('on entering'), calls.length + ' ' + await bubble());
  api.text = 'from the old chat'; await type('novo pitanje u starom razgovoru'); await say(LONG + 'OLD ONE', 'false'); await page.evaluate(() => setTimeout(() => { [...document.querySelector('#col').children].slice(0, 6).forEach(e => e.remove()); }, 500));
  ok('a message in a long old chat gets its suggestion', await says('from the old') && calls.length === 2, calls.length);
  if (await until(async () => /same session/i.test((await row()).text), 3000)) { await page.click('[data-contexa] .ctxa-cost button'); ok('"Same session, new chat" still works', await until(() => other.join() === '/v1/fork', 3000), other.join()); }
}),
part('limits and off', YES, async ({ ctx, id, page, api, calls, other, set, bubble, row, geo, button, until, says, open, round }) => {
  api.text = 'a message'; await open('a'); await says('a message'); await set({ enabled: false });
  ok('switched off in an open tab: the bubble and the strip go', await until(async () => await bubble() === '' && (await geo()).room === '0px', 2000)); await open('b'); await wait(2600); ok('and nothing is asked', calls.length === 1, calls.length);
  await set({ enabled: true }); ok('switched on again: back to work', await says('a message') && calls.length === 2, calls.length + ' ' + await bubble());
  await set({ auto: 'off' }); ok('only the automatic message off: the mascot is back', await until(async () => await bubble() === '' && (await row()).mascot, 3000), JSON.stringify(await row())); await set({ auto: 'on' }); await says('a message');
  Object.assign(api, { status: 429, body: { error: 'quota', limit: 20, resetsAt: new Date(Date.now() + 3600e3).toISOString() } }); const n = calls.length; await open('c');
  ok('the day is spent: said once', await says('That’s all 20 automatic messages for today. They come back at') && calls.length === n + 1, await bubble()); await page.screenshot({ path: join(OUT, '6-limit.png') }); await button('OK');
  ok('and the mascot is back, with its own allowance', await until(async () => (await row()).mascot, 3000)); await page.click('[data-contexa] .ctxa-mas'); ok('a press on it works', await until(async () => (await row()).text.includes('Do it'), 3000) && other.join() === '/v1/next-steps', other.join());
  await open('d'); await wait(2600); await page.reload(); await wait(900); await open('e'); await wait(2600); ok('then silence, without calls, and the mascot stays', calls.length === n + 1 && await bubble() === '' && (await row()).mascot, calls.length - n);
  const opt = await ctx.newPage(); await opt.setViewportSize({ width: 760, height: 900 }); await opt.goto('chrome-extension://' + id + '/options.html'); await wait(500);
  ok('the settings show it on, and say what is sent', await opt.isChecked('#auto') && /your messages in that chat and Claude’s latest reply to our server/.test(await opt.innerText('#autoNote'))); await opt.screenshot({ path: join(OUT, '7-settings.png') });
  await opt.click('#autoCard .slider'); await wait(300); ok('and turn it off', !(await opt.isChecked('#auto')) && (await opt.evaluate(() => chrome.storage.local.get())).auto === 'off');
})
]);
for (const r of results) if (r.status === 'rejected') { bad++; console.log('FAIL  a part broke off: ' + r.reason.message.split('\n')[0]); }
console.log((bad ? `\n${bad} FAILED` : '\nall ok') + `, ${Math.round((Date.now() - t00) / 1000)} s`);
try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { console.log('could not remove ' + dir); }
process.exit(bad ? 1 : 0);
