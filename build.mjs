/* CONTEXA build — extension/ (canonical, placeholder-carrying) -> build-ready/ (shippable).
   Exists because every hand-rebuild is a chance to forget the URL bake, the host
   pin, or the version bump. Run: node build.mjs
   Fails loudly rather than shipping a half-baked bundle. */

import { readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { deflateRawSync, crc32 as zlibCrc32 } from 'node:zlib';

const BACKEND = 'https://contexa-api.michu110899.workers.dev';

const SRC = 'extension';

/* The version is READ from the manifest, never declared here. It used to be a
   literal on this line, and `mf.version = VERSION` below then overwrote
   whatever the manifest said — so bumping extension/manifest.json to 0.9.59
   produced a build-ready/ and a zip still stamped 0.9.58, silently, with every
   check passing. release-commit.ps1 reads the manifest, so it would have
   tagged v0.9.59 over an artifact containing 0.9.58.

   One home for the number, and the same treatment the model name already gets
   below: agreement across files is asserted, not assumed. */
const VERSION = JSON.parse(readFileSync(join(SRC, 'manifest.json'), 'utf8')).version;
if (!/^\d+\.\d+\.\d+$/.test(String(VERSION || '')))
  throw new Error('extension/manifest.json has no usable version: ' + JSON.stringify(VERSION));
const OUT = 'build-ready';

mkdirSync(join(OUT, 'icons'), { recursive: true });

/* --- background.js: bake the real backend URL ------------------------------ */
/* Must be idempotent. The git repo tracks the BUILT extension, so SRC often
   already contains the real URL — in which case the replace is a no-op and that
   is success, not failure. An earlier version of this guard compared the string
   before and after and threw whenever nothing changed, which broke the build on
   the only machine that runs it. Assert the pattern MATCHED, not that it changed. */
let bg = readFileSync(join(SRC, 'background.js'), 'utf8');
const proxyRe = /const DEFAULT_PROXY_URL = '[^']*';/;
if (!proxyRe.test(bg)) throw new Error('DEFAULT_PROXY_URL not found — did background.js change shape?');
bg = bg.replace(proxyRe, `const DEFAULT_PROXY_URL = '${BACKEND}';`);
// Drop the now-answered TODO so the shipped file does not tell a reviewer it is unfinished.
bg = bg.replace(
  /\/\/ TODO before publishing:[\s\S]*?See worker\/README\.md\.\n/,
  '// Baked by build.mjs. Users can override this in Advanced settings.\n'
);
writeFileSync(join(OUT, 'background.js'), bg);

/* --- manifest.json: version ------------------------------------------------ */
const mf = JSON.parse(readFileSync(join(SRC, 'manifest.json'), 'utf8'));
mf.version = VERSION;
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(mf, null, 2) + '\n');

/* --- everything else copies verbatim -------------------------------------- */
for (const f of ['content.js', 'next-message.js', 'options.html', 'options.js', 'welcome.html', 'README.md']) {
  copyFileSync(join(SRC, f), join(OUT, f));
}
for (const f of readdirSync(join(SRC, 'icons'))) {
  copyFileSync(join(SRC, 'icons', f), join(OUT, 'icons', f));
}

/* --- verify: the checks that have actually bitten before ------------------ */
const fails = [];
const outBg = readFileSync(join(OUT, 'background.js'), 'utf8');
const outMf = readFileSync(join(OUT, 'manifest.json'), 'utf8');
const outOpts = readFileSync(join(OUT, 'options.js'), 'utf8');

if (!outBg.includes(`'${BACKEND}'`)) fails.push('backend URL not baked into background.js');
if (/YOUR-SUBDOMAIN/.test(outBg.replace(/\/YOUR-SUBDOMAIN\/\.test/g, '')))
  fails.push('placeholder host left in background.js outside the guard regex');
/* Chrome's install prompt names every host here. Until 0.9.104 it read "Read and change your data on
   api.anthropic.com, claude.ai, and contexa-api.<account>.workers.dev", for two servers that answer
   with CORS headers and need no permission. Adding a host back is not free: an update that asks for
   more can be switched off by Chrome until each user accepts it. */
if (JSON.stringify(JSON.parse(outMf).host_permissions) !== '["https://claude.ai/*"]')
  fails.push('host_permissions must be claude.ai alone: every other host is named in the install prompt');
if (JSON.parse(outMf).version !== VERSION) fails.push('manifest version wrong');

/* The prompt lives in two places (extension + worker) and MUST be byte-identical,
   or hosted and own-key users get different products. There were three of these
   under the ask-or-offer fork; the pivot left one, which makes this check
   cheaper to run and more expensive to lose — there is no second prompt to
   notice a drift in. */
const wrkForPrompts = readFileSync('worker/src/index.js', 'utf8');
const grab = (s, name) => {
  const m = s.match(new RegExp(name + ' = `([\\s\\S]*?)`;'));
  return m && m[1];
};
/* 0.9.73 added FORK_SYSTEM, the thread brief, under the same rule: two copies,
   one product, drift invisible to every product test. */
for (const name of ['MOVES_SYSTEM', 'FORK_SYSTEM', 'NEXT_SYSTEM']) {
  const pExt = grab(outBg, name);
  const pWrk = grab(wrkForPrompts, name);
  if (!pExt || !pWrk) fails.push(`could not locate ${name} in one of the two copies`);
  else if (pExt !== pWrk) fails.push(`PROMPT DRIFT: ${name} differs between extension and worker`);
}
/* The request's section labels are code, not prompt, and they are pinned the
   same way. Both paths feed one prompt, so a label that drifts on one side
   changes what the model reads there and nowhere else — the divergence class
   this whole file exists to catch. */
const turnsSectionRe = /'SESSION SO FAR:\\n' \+ turnsSection\(turns\)/;
if (!turnsSectionRe.test(outBg) || !turnsSectionRe.test(wrkForPrompts))
  fails.push('mining section labels missing or drifted between extension and worker');

/* The v2 helpers are duplicated for the same reason cleanAssume and cleanChips
   are, and drift between them is just as invisible. They are written once and
   injected, so byte-identity is the cheap check that they still are. */
/* The end anchor is an explicit sentinel, not the last statement of the last
   function. It used to be `return grounded;` — which stopped existing the
   moment groundMoves began returning a provenance object, and a check whose
   end marker can vanish reports "could not locate" rather than "drift", i.e.
   it fails LOUDLY but for the wrong reason. A comment nobody has an incentive
   to delete is the cheaper anchor. */
const grabFns = s => {
  const a = s.indexOf('function cleanTurns');
  const b = s.indexOf('/* end of the injected helper block', a);
  return a < 0 || b < 0 ? null : s.slice(a, b);
};
const fnsExt = grabFns(outBg);
const fnsWrk = grabFns(wrkForPrompts);
if (!fnsExt || !fnsWrk) fails.push('could not locate the v2 helpers in one of the two copies');
else if (fnsExt !== fnsWrk) fails.push('DRIFT: cleanTurns/cleanMoves/groundMoves differ between extension and worker');

/* The cost-parity helpers. cachedSystem is why an own-key press and a hosted
   press cost the same; usageOf is how anyone can tell. Until 0.9.72 the
   extension had neither, and no product test could see it — the row is the same
   whether the prefix was cached or billed in full — so the check is byte-identity
   on the source, like the pipeline above, plus proof that each copy is actually
   on the wire: a cachedSystem that exists but is not passed is the 0.9.71 gap
   wearing a fix's name. */
{
  const grabFn = (s, name) => {
    const m = s.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}\\n'));
    return m ? m[0] : null;
  };
  for (const name of ['cachedSystem', 'usageOf']) {
    const e = grabFn(outBg, name), w = grabFn(wrkForPrompts, name);
    if (!e || !w) fails.push(`could not locate ${name} in one of the two copies`);
    else if (e !== w) fails.push(`DRIFT: ${name} differs between extension and worker`);
  }
  if (!/system: cachedSystem\(system\)/.test(outBg))
    fails.push('callClaude no longer sends the system prompt as a cached block - own-key users pay full price for the prefix');
  /* callUpstream is the one place the worker builds a payload since 0.9.73,
     so the check moved from the call site to the builder — and both prompts
     must reach it, or one endpoint pays full price while the other caches. */
  if (!/system: cachedSystem\(system\)/.test(wrkForPrompts))
    fails.push('the worker no longer sends the system prompt as a cached block');
  if (!/callUpstream\(env, MOVES_SYSTEM,/.test(wrkForPrompts) || !/callUpstream\(env, FORK_SYSTEM,/.test(wrkForPrompts))
    fails.push('a worker endpoint no longer sends its prompt through callUpstream');
  /* The own-key fork must use the same prompt constant, not a retyped copy. */
  if (!/callClaude\(FORK_SYSTEM,/.test(outBg))
    fails.push('the own-key fork no longer sends FORK_SYSTEM');
}

/* 0.9.101 - the automatic message. Its request and cleaner sit in the injected helper block, so their
   identity is checked above; here is what that cannot see: that both paths use them, and that nothing
   goes out before the user has said yes. */
{
  const page = readFileSync('extension/next-message.js', 'utf8');
  for (const [name, s] of [['extension', outBg], ['worker', wrkForPrompts]])
    if (!/body: JSON\.stringify\(nextPayload\(/.test(s) || !/= ?cleanNext\(data\)|text: cleanNext\(data\)/.test(s))
      fails.push('the automatic message on the ' + name + ' path no longer goes through nextPayload and cleanNext');
  const gate = (outBg.match(/async function nextMessage\(msg\) \{[\s\S]*?\n\}/) || [''])[0];
  if (gate.indexOf("if (state !== 'on') return") < 0 || gate.indexOf("if (state !== 'on') return") > gate.indexOf('autoHosted'))
    fails.push('background.js can send the automatic message before the user has turned it on');
  if (/auto: 'on'/.test(outBg.replace(/auto: on \? 'on'/g, ''))) fails.push('the automatic message is on by default somewhere in background.js');
  if (/chrome\.storage\.(local|session)\.(set|get)/.test(page)) fails.push('next-message.js touches storage - the consent has one home, background.js');
}

/* The three-generation guards went with the negotiation they protected:
   LEGACY_STEPS_SYSTEM must-be-worker-only, and the extension must-send-its-
   version. Both were about serving old clients from one endpoint. There is one
   shape now and one prompt, so there is no old shape to leak and no version to
   negotiate with.

   CAPABILITY-AUDIT went too, and that one is worth naming. It dated the
   capability exemplars — the ones teaching artifacts, web search and project
   instructions — because nothing else in this build can see a stale exemplar.
   Those exemplars lived only in QUESTIONS_SYSTEM and LEGACY_STEPS_SYSTEM.
   MOVES_SYSTEM teaches no Claude feature, so the marker had nothing left to
   date, and a staleness check with no stale thing to find is a green light that
   means nothing. If capability exemplars ever return to the prompt, the marker
   and this check must return with them. */

/* A client that stops sending its turns gets nothing back at all — the worker
   rejects the request before it charges anyone. Cheap to assert, and it is the
   one field the whole product now depends on. */
{
  /* Pin the CALL, not its punctuation. This matched `turns: captureTurns()`
     inside the sendMessage argument and broke when the call was hoisted to log
     its result — a correct refactor failing a guard that had pinned the
     typography rather than the property. */
  const csrc = readFileSync('extension/content.js', 'utf8');
  const ask = (csrc.match(/async function askNow\([\s\S]*?\n  \}/) || [''])[0];
  if (!/captureTurns\(\)/.test(ask))
    fails.push('askNow no longer captures the session - every request would be rejected');
}

// The shipped model must agree across all three places that name one.
const workerSrc = readFileSync('worker/src/index.js', 'utf8');
const modelExt = (outBg.match(/const SHIPPED_MODEL = '([^']+)'/) || [])[1];
const modelWrk = (workerSrc.match(/const MODEL = '([^']+)'/) || [])[1];
const modelToml = (readFileSync('worker/wrangler.toml', 'utf8').match(/MODEL = "([^"]+)"/) || [])[1];
if (!modelExt) fails.push('SHIPPED_MODEL not found in background.js');
else if (new Set([modelExt, modelWrk, modelToml]).size !== 1)
  fails.push(`model mismatch: extension=${modelExt} worker=${modelWrk} wrangler.toml=${modelToml}`);

/* The worker's BUILD and the extension's manifest version must agree, for the
   same reason and by the same method as the model above. They are deliberately
   deployed on separate paths, but they ship ONE product per generation, and
   /v1/health reporting a version the extension does not carry is exactly the
   ambiguity the BUILD constant exists to remove. This one is cheap now that
   the version has a single home; while build.mjs declared its own, the two
   could not even be compared. */
const buildWrk = (workerSrc.match(/const BUILD = '([^']+)'/) || [])[1];
if (!buildWrk) fails.push('BUILD not found in worker/src/index.js');
else if (buildWrk !== VERSION)
  fails.push(`version mismatch: extension manifest=${VERSION} worker BUILD=${buildWrk}`);

/* A superseded default must never also be the current one, or the migration would
   clear the very value it is meant to install. */
const superseded = (outBg.match(/const SUPERSEDED_MODEL_DEFAULTS = \[([^\]]*)\]/) || [])[1] || '';
if (superseded.includes(`'${modelExt}'`))
  fails.push(`${modelExt} is listed in SUPERSEDED_MODEL_DEFAULTS while also being the shipped default`);

/* Storing a concrete model as the default is the bug that froze installs on Haiku.
   Guard both files against it coming back. */
if (/model: '[^']+'/.test(outOpts.match(/const DEFAULTS = \{[\s\S]*?\};/)?.[0] || ''))
  fails.push("options.js DEFAULTS seeds a concrete model — must be '' so shipped defaults can change");
if (/model: '[^']+'/.test(outBg.match(/const DEFAULTS = \{[\s\S]*?\};/)?.[0] || ''))
  fails.push("background.js DEFAULTS seeds a concrete model — must be '' so shipped defaults can change");
if (/\.value\.trim\(\)\s*\|\|\s*DEFAULTS\.model/.test(outOpts))
  fails.push('options.js backfills an empty model field with the default — that is the freeze bug');

if (fails.length) {
  console.error('BUILD FAILED');
  for (const f of fails) console.error('  ✗ ' + f);
  process.exit(1);
}

console.log(`built ${OUT}/ — v${VERSION}, model ${modelExt}, backend ${BACKEND}`);
console.log('  prompt identical across extension and worker ✓');
console.log('  cachedSystem/usageOf identical and on the wire on both paths ✓');


/* --- zip, with manifest.json at the ARCHIVE ROOT --------------------------- */
/* Chrome rejects an upload whose manifest sits inside a wrapper folder, which is
   exactly what you get from right-click-zipping the directory. Building the archive
   here makes it correct every time and keeps dev files like test.mjs out.

   Written by hand rather than shelling out to `zip`: this repo's only development
   machine is Windows, which ships neither `zip` nor `unzip`. A build step that
   works on my machine and not yours is worse than no build step. Pure Node, no
   dependencies, and a fixed timestamp so identical input yields an identical
   archive. */

const crcTable = (() => {
  const t = new Int32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c;
  }
  return t;
})();
function crc32(buf) {
  // zlib.crc32 exists on Node 22 but not on 18; fall back rather than crash.
  if (typeof zlibCrc32 === 'function') return zlibCrc32(buf) >>> 0;
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

// Fixed DOS timestamp (2026-01-01 00:00:00) keeps the archive byte-reproducible.
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

function zipEntries(entries) {
  const locals = [], central = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const deflated = deflateRawSync(data, { level: 9 });
    // Only use deflate if it actually helps; tiny PNGs can grow.
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const method = useDeflate ? 8 : 0;
    const sum = crc32(data);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(method, 8); lh.writeUInt16LE(DOS_TIME, 10); lh.writeUInt16LE(DOS_DATE, 12);
    lh.writeUInt32LE(sum, 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26); lh.writeUInt16LE(0, 28);
    locals.push(lh, nameBuf, body);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8); cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(DOS_TIME, 12); cd.writeUInt16LE(DOS_DATE, 14);
    cd.writeUInt32LE(sum, 16); cd.writeUInt32LE(body.length, 20); cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28); cd.writeUInt16LE(0, 30); cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34); cd.writeUInt16LE(0, 36); cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);

    offset += lh.length + nameBuf.length + body.length;
  }
  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4); eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12); eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, cdBuf, eocd]);
}

const zipName = `contexa-v${VERSION}.zip`;
const shipFiles = ['manifest.json', 'background.js', 'content.js', 'next-message.js', 'options.html', 'options.js', 'welcome.html', 'README.md'];
const iconFiles = readdirSync(join(OUT, 'icons')).sort().map(f => 'icons/' + f);
const entries = [...shipFiles, ...iconFiles].map(name => ({
  name, data: readFileSync(join(OUT, ...name.split('/')))
}));

if (existsSync(zipName)) rmSync(zipName);
writeFileSync(zipName, zipEntries(entries));

/* Verify by reading the archive back, not by trusting the writer. A hand-rolled
   zip that Chrome silently rejects would be a worse failure than no zip at all. */
const zipBuf = readFileSync(zipName);
const readBack = [];
{
  const eocdAt = zipBuf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocdAt < 0) { console.error('ZIP INVALID: no end-of-central-directory record'); process.exit(1); }
  const count = zipBuf.readUInt16LE(eocdAt + 10);
  let p = zipBuf.readUInt32LE(eocdAt + 16);
  for (let i = 0; i < count; i++) {
    if (zipBuf.readUInt32LE(p) !== 0x02014b50) { console.error('ZIP INVALID: bad central header'); process.exit(1); }
    const nameLen = zipBuf.readUInt16LE(p + 28);
    readBack.push(zipBuf.subarray(p + 46, p + 46 + nameLen).toString('utf8'));
    p += 46 + nameLen + zipBuf.readUInt16LE(p + 30) + zipBuf.readUInt16LE(p + 32);
  }
}
/* Every script the manifest names has to be in the archive: Chrome refuses the whole extension otherwise. */
const named = JSON.parse(outMf).content_scripts.flatMap(c => c.js);
const missing = [...shipFiles, ...named, 'icons/icon16.png', 'icons/icon48.png', 'icons/icon128.png']
  .filter(f => !readBack.includes(f));
const stray = readBack.filter(f => /test\.mjs|\.map$|^__MACOSX|\.DS_Store|^[^/]*\/$/.test(f));
if (missing.length) { console.error('ZIP INCOMPLETE — missing: ' + missing.join(', ')); process.exit(1); }
if (stray.length) { console.error('ZIP HAS STRAY ENTRIES: ' + stray.join(', ')); process.exit(1); }
if (readBack[0] !== 'manifest.json') { console.error('manifest.json is not the first root entry'); process.exit(1); }
console.log(`  ${zipName} — ${readBack.length} entries, manifest at root ✓`);
