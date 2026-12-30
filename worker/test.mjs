/* CONTEXA worker tests — no network, no Cloudflare account needed.
   Run from the worker/ directory:  node test.mjs
   Exercises the properties that protect your bill: nothing reaches Anthropic
   unless the request passed origin, token, size and quota checks. */

const w = (await import('./src/index.js')).default;
const { readFileSync } = await import('node:fs');
/* Resolve sibling files against THIS FILE, never the cwd: release-commit.ps1
   runs `node worker\\test.mjs` from the repo root while the header above says
   to run it from worker/. A bare '../extension/...' is correct in exactly one
   of those and silently wrong in the other. */
const rel = p => new URL(p, import.meta.url);

/* fake KV: enough of the interface for bumpQuota */
function makeKV(seed = {}) {
  const m = new Map(Object.entries(seed));
  return {
    store: m,
    get: async k => (m.has(k) ? m.get(k) : null),
    put: async (k, v) => { m.set(k, String(v)); },
  };
}
const DEV = 'a'.repeat(32);
/* The default session every request carries unless a test overrides it. There
   used to be three post helpers here, one per client generation, and each
   assertion had to declare which one it was testing — a single default would
   have hidden the 0.9.30 break. The pivot left one shape, so there is one
   helper; what a test declares now is the SESSION, which is the input that
   actually varies. */
const TURNS = [
  { i: 1, text: 'make me a website for my bakery' },
  { i: 2, text: 'can you add the opening hours' },
  { i: 3, text: 'now the menu page' }
];

function post(body = {}) {
  body = Object.assign({ reply: 'r'.repeat(120), turns: TURNS }, body);
  return new Request('https://x/v1/next-steps', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-cx-device': DEV, origin: 'chrome-extension://abc' },
    body: JSON.stringify(body)
  });
}

let upstream = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async () => { upstream++; throw new Error('upstream should not be reached in these tests'); };

const fails = [];
/* The system prompt travels as either a plain string or an array of cached
   content blocks (see cachedSystem in the worker). Assertions about what the
   prompt SAYS must not care which — otherwise every content test doubles as an
   accidental transport test and breaks the day the transport changes, which is
   exactly what happened on 2026-08-27. Shape is asserted separately and
   explicitly below, so removing caching still fails loudly. */
const sysText = (v) => Array.isArray(v) ? v.map(b => b && b.text || '').join('') : String(v || '');

const t = (name, cond, extra = '') => {
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (extra ? '  ' + extra : ''));
  if (!cond) fails.push(name);
};

/* 1. health */
let r = await w.fetch(new Request('https://x/v1/health'), { ANTHROPIC_API_KEY: 'k', MODEL: 'claude-sonnet-5' });
let b = await r.json();
const BUILD_SEEN = b.version;
/* The device ceiling is READ FROM THE PRODUCT, never retyped here. It used to be
   the literal 20 in three places; when PROMPTS_PER_DAY arrived and the call
   ceiling became 40, all three failed — not because behaviour broke but because
   the tests had pinned a VALUE where the requirement was a RULE. `/v1/health`
   already reports the limit, so the suite asks rather than assumes, and the
   next change to the allowance will not touch this file at all. */
const LIMIT = b.limit;
t('health reports the device limit as a positive number',
  Number.isInteger(LIMIT) && LIMIT > 0, String(LIMIT));
/* One call per reply asked about. This used to assert the ceiling was EVEN,
   because a finished prompt cost two calls and an odd ceiling would have
   stranded half a prompt. Mining removed the second call, so the property
   worth pinning is no longer parity — it is that the enforced ceiling and the
   number in public copy are the same integer, which the structural assertions
   further down check against the source. */
t('the device ceiling is the number a user experiences, not a multiple of it',
  LIMIT === 20, String(LIMIT));
t('health reports version', /^\d+\.\d+\.\d+$/.test(b.version || ''), b.version);
t('health is uncacheable', r.headers.get('cache-control') === 'no-store', String(r.headers.get('cache-control')));
t('health reports model', b.model === 'claude-sonnet-5', b.model);
t('health reports configured', b.configured === true);

/* 2. device quota exhausted -> 429, valid ISO, no spend */
const day = new Date().toISOString().slice(0, 10);
const kv = makeKV({ ['q:' + DEV + ':' + day]: String(LIMIT) });
upstream = 0;
r = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: kv, IP_SALT: 's' });
b = await r.json();
t('device quota returns 429', r.status === 429, String(r.status));
t('resetsAt parses as a date', Number.isFinite(Date.parse(b.resetsAt || '')), String(b.resetsAt));
t('resetsAt is in the future', Date.parse(b.resetsAt) > Date.now());
t('no upstream call when quota gone', upstream === 0, 'calls=' + upstream);

/* 3. reply too short -> rejected before spend */
upstream = 0;
r = await w.fetch(post({ prompt: 'p', reply: 'tiny' }), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
t('short reply rejected', r.status >= 400, String(r.status));
t('short reply costs nothing', upstream === 0, 'calls=' + upstream);

/* 4. bad device token -> 400 */
r = await w.fetch(new Request('https://x/v1/next-steps', {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-cx-device': 'short', origin: 'chrome-extension://abc' },
  body: JSON.stringify({ prompt: 'p', reply: 'r'.repeat(120) })
}), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
t('bad device token rejected', r.status === 400, String(r.status));

/* 5. missing key -> 500 server_not_configured, no spend */
upstream = 0;
r = await w.fetch(post(), { CX_KV: makeKV(), IP_SALT: 's' });
b = await r.json();
t('no server key -> server_not_configured', b.error === 'server_not_configured', String(b.error));
t('no server key costs nothing', upstream === 0);

/* 5b. no Origin header at all -> 403 (only the extension may call this) */
r = await w.fetch(new Request('https://x/v1/next-steps', {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-cx-device': DEV },
  body: JSON.stringify({ prompt: 'p', reply: 'r'.repeat(120) })
}), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
t('originless request rejected', r.status === 403, String(r.status));

/* 5c. a copy that is not from the store is refused, and can read why: the extension has no host
   permission for this server since 0.9.104, so an answer without the header looks like a dead network.
   A web page gets neither the call nor the answer. */
{
  const env = { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's', ALLOWED_EXTENSION_IDS: 'phhamigkjeeabbjncpmhkppkjccfglhb' };
  const from = (origin, method = 'POST') => w.fetch(new Request('https://x/v1/next-steps', { method, headers: { 'content-type': 'application/json', 'x-cx-device': DEV, origin }, ...(method === 'POST' ? { body: '{}' } : {}) }), env);
  const acao = x => x.headers.get('access-control-allow-origin');
  let x = await from('chrome-extension://abc'); const why = await x.json();
  t('a copy from elsewhere is refused, and can read the reason', x.status === 403 && why.error === 'forbidden_origin' && acao(x) === 'chrome-extension://abc');
  x = await from('chrome-extension://abc', 'OPTIONS'); t('its preflight passes, so the reason arrives', x.status === 204 && acao(x) === 'chrome-extension://abc');
  x = await from('https://evil.example'); t('a web page is refused and cannot read the answer', x.status === 403 && acao(x) === null);
  x = await from('https://evil.example', 'OPTIONS'); t('and its preflight fails', acao(x) === null);
  x = await from('chrome-extension://phhamigkjeeabbjncpmhkppkjccfglhb'); t('the store copy passes the gate', x.status === 400 && acao(x) === 'chrome-extension://phhamigkjeeabbjncpmhkppkjccfglhb');
}

/* 6. unknown route */
r = await w.fetch(new Request('https://x/nope'), {});
t('unknown route 404', r.status === 404, String(r.status));


/* ---- 10. parse failures now carry evidence ------------------------------- */
{
  const cases = [
    { name: 'empty text body (budget spent on non-text)',
      content: [{ type: 'thinking', thinking: 'x'.repeat(50) }], stop: 'max_tokens',
      usage: { input_tokens: 900, output_tokens: 2500 },
      expect: d => d.len === 0 && d.hadJson === false && d.out === 2500 && !d.blocks.includes('text') },
    { name: 'prose, never started JSON',
      content: [{ type: 'text', text: 'Let me think about the best next steps here.' }], stop: 'max_tokens',
      usage: { input_tokens: 900, output_tokens: 2500 },
      expect: d => d.hadJson === false && d.len > 0 && d.steps === 0 },
    { name: 'JSON opened, first move never closed',
      content: [{ type: 'text', text: '{"moves":[{"label":"Add a contact for' }], stop: 'max_tokens',
      usage: { input_tokens: 900, output_tokens: 2500 },
      expect: d => d.hadJson === true && d.steps === 1 },
    /* The cache counters ride along (0.9.72). Before this, whether the prefix
       was served from cache was visible nowhere but the bill. */
    { name: 'cache counters are carried',
      content: [{ type: 'text', text: 'Let me think about the best next steps here.' }], stop: 'max_tokens',
      usage: { input_tokens: 3000, output_tokens: 2500, cache_read_input_tokens: 2400, cache_creation_input_tokens: 0 },
      expect: d => d.cacheRead === 2400 && d.cacheWrite === 0 && d.in === 3000 && d.out === 2500 },
    /* An API that does not report the cache is a different fact from a cache
       that read nothing: absent counters are null, never 0. */
    { name: 'absent cache counters read as null, not 0',
      content: [{ type: 'text', text: 'prose' }], stop: 'max_tokens',
      usage: { input_tokens: 900, output_tokens: 2500 },
      expect: d => d.cacheRead === null && d.cacheWrite === null },
  ];
  for (const c of cases) {
    globalThis.fetch = async () => ({
      ok: true, status: 200,
      async json() { return { content: c.content, stop_reason: c.stop, usage: c.usage }; },
      async text() { return ''; }
    });
    const r = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
    const b = await r.json();
    t(`diag: ${c.name}`, b.error === 'truncated' && b.diag && c.expect(b.diag),
      JSON.stringify(b.diag));
  }
  // diag must never leak conversation text to the client
  globalThis.fetch = async () => ({
    ok: true, status: 200,
    async json() { return { content: [{ type: 'text', text: 'SECRET-CONVERSATION-TEXT' }], stop_reason: 'max_tokens', usage: { output_tokens: 9 } }; },
    async text() { return ''; }
  });
  const r2 = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  const body = JSON.stringify(await r2.json());
  t('diag carries no response text', !body.includes('SECRET-CONVERSATION-TEXT'), body);
}


/* ---- 11. partial salvage carries the same evidence as a failure ----------
   A ceiling hit mid-response is not an error: extractJson rewinds to the last
   COMPLETE move and the row ships shorter rather than not at all. It still
   carries diag, because a partial burns several times the output cost of a
   clean response and that rate has to stay measurable. */
{
  const whole = ['One', 'Two', 'Three', 'Four', 'Five']
    .map(n => `{"label":"Write the ${n} page","text":"Write the ${n} page.","evidence":"now the menu page"}`)
    .join(',');
  const cutSixth = `{"moves":[${whole},{"label":"Six`;   // ceiling hit mid-6th move
  globalThis.fetch = async () => ({
    ok: true, status: 200,
    async json() { return {
      stop_reason: 'max_tokens',
      usage: { input_tokens: 900, output_tokens: 2500 },
      content: [{ type: 'text', text: cutSixth }]
    }; },
    async text() { return ''; }
  });
  const r = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  const b = await r.json();
  t('partial salvage still returns 200', r.status === 200, String(r.status));
  /* Five came through whole; the cap keeps four. Salvage never ships a move
     that was cut mid-write — a half-written prompt in the message box is worse
     than one fewer button. */
  t('partial salvage keeps only the complete moves, capped at four',
    Array.isArray(b.moves) && b.moves.length === 4, 'kept=' + (b.moves && b.moves.length));
  t('every salvaged move is whole', b.moves.every(m => m.label && m.text && m.evidence));
  t('partial flag set', b.partial === true);
  t('partial carries diag', !!b.diag && b.diag.out === 2500 && b.diag.stop === 'max_tokens',
    JSON.stringify(b.diag));
  t('diag counts items STARTED (6), not kept (4)', b.diag && b.diag.steps === 6,
    'started=' + (b.diag && b.diag.steps));
}


/* ---- 0.9.99: a response carrying two complete objects -------------------
   The model sometimes repeats its answer. The own-key path took the first
   object; the hosted path had its own extractJson and answered bad_json. One
   copy now, in the injected helper block, and this is the case that told them
   apart. The same fixture runs against the own-key path in extension/test.mjs. */
{
  const obj = n => JSON.stringify({ moves: [{ label: `Write the ${n} page`, text: `Write the ${n} page.`, evidence: 'now the menu page' }] });
  globalThis.fetch = async () => ({
    ok: true, status: 200,
    async json() { return {
      stop_reason: 'end_turn',
      usage: { input_tokens: 900, output_tokens: 200 },
      content: [{ type: 'text', text: obj('One') + '\n' + obj('Two') }]
    }; },
    async text() { return ''; }
  });
  const r = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  const b = await r.json();
  t('two complete objects: 200, not bad_json', r.status === 200, String(r.status) + ' ' + JSON.stringify(b).slice(0, 120));
  t('two complete objects: the first one is read', Array.isArray(b.moves) && b.moves.length === 1 && b.moves[0].label === 'Write the One page',
    JSON.stringify(b.moves));
}

/* ---- v0.9.20: thinking explicitly disabled on the hosted path ------------- */
{
  let sentBody = null;
  globalThis.fetch = async (url, opts) => {
    sentBody = JSON.parse(opts.body);
    return { ok: true, status: 200, async json() { return { stop_reason: 'end_turn',
      usage: { input_tokens: 10, output_tokens: 10 },
      // Evidence quotes a TURN and the label opens on a production verb: a
      // fixture the gates drop makes these retry tests fail for the wrong reason.
      content: [{ type: 'text', text: JSON.stringify({ moves: [{ label: 'Write the menu page', text: 'Write it.', evidence: 'my bakery' }] }) }] }; },
      async text() { return ''; } };
  };
  await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  t('hosted request disables thinking', sentBody.thinking && sentBody.thinking.type === 'disabled',
    JSON.stringify(sentBody.thinking));
}


/* ---- v0.9.21: thinking-rejection retry on the hosted path ----------------- */
{
  let calls = 0;
  globalThis.fetch = async (url, opts) => {
    calls++;
    const body = JSON.parse(opts.body);
    if (body.thinking) return { ok: false, status: 400,
      async text() { return '{"error":{"message":"thinking cannot be disabled"}}'; },
      async json() { return {}; } };
    return { ok: true, status: 200, async json() { return { stop_reason: 'end_turn',
      usage: { input_tokens: 10, output_tokens: 10 },
      // Evidence quotes a TURN and the label opens on a production verb: a
      // fixture the gates drop makes these retry tests fail for the wrong reason.
      content: [{ type: 'text', text: JSON.stringify({ moves: [{ label: 'Write the menu page', text: 'Write it.', evidence: 'my bakery' }] }) }] }; },
      async text() { return ''; } };
  };
  const r = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  const b = await r.json();
  t('worker retries thinking-400 without the field', calls === 2, 'calls=' + calls);
  t('worker retry returns moves', b.moves && b.moves.length === 1, JSON.stringify(b.moves));
}

/* ---- v0.9.34: a dead service must not blame the user's network -----------
   Every client renders 'upstream_*' as "Couldn't reach the CONTEXA service.
   Check your connection and try again in a moment." When the service key is
   revoked or the balance hits zero, that sentence is false in both halves and
   false forever — a total outage wearing the mask of a transient blip, which
   is this project's most expensive recurring failure shape.

   'server_not_configured' is the honest code and every client back to 0.9.27
   already renders it as "Nothing you can fix — try again later." Choosing it
   here fixes the sentence for the entire installed base on ONE deploy, with
   no store review and nothing to couple across the client boundary. */
{
  const dead = msg => async () => ({ ok: false, status: 400,
    async text() { return JSON.stringify({ error: { message: msg } }); },
    async json() { return {}; } });

  globalThis.fetch = dead('Your credit balance is too low to access the Anthropic API.');
  let r = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  let b = await r.json();
  t('an empty balance is not reported as a network problem', b.error === 'server_not_configured', b.error);
  t('and it is 503, not 502', r.status === 503, String(r.status));
  t('the upstream body still never reaches the client',
    !/credit balance/i.test(JSON.stringify(b)), JSON.stringify(b));

  globalThis.fetch = async () => ({ ok: false, status: 401,
    async text() { return '{"error":{"message":"invalid x-api-key"}}'; },
    async json() { return {}; } });
  r = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('a revoked service key is also nothing the user can fix', b.error === 'server_not_configured', b.error);

  // The narrowing matters: a genuine bad request is still a bad request, and
  // calling it "not configured" would send the next debugger to the wrong file.
  globalThis.fetch = dead('max_tokens is too large');
  r = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('an ordinary 400 is untouched', b.error === 'upstream_400', b.error);
  t('and stays a 502', r.status === 502, String(r.status));

  // Rate limiting IS transient, so "try again in a moment" is true there.
  globalThis.fetch = async () => ({ ok: false, status: 429,
    async text() { return '{"error":{"message":"rate_limit_error"}}'; },
    async json() { return {}; } });
  r = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('a rate limit stays transient, not a misconfiguration', b.error === 'upstream_429', b.error);

  // The code is only honest if the clients actually render it that way. This
  // reaches across into the extension deliberately: the worker picking a code
  // no client maps would be a silent regression on the far side of the wire.
  const ce = readFileSync(rel('../extension/content.js'), 'utf8');
  const branch = ce.indexOf("server_not_configured");
  t('the shipped client renders this code as an honest sentence',
    branch > 0 && /nothing you can fix/i.test(ce.slice(branch, branch + 300)));
  t('and does not tell the reader to check their connection',
    branch > 0 && !/check your connection/i.test(ce.slice(branch, branch + 300)));

  /* 0.9.42 RETIRES the equality check added in 0.9.34. It asserted that the
     worker and the extension ship the same number, which was true that day and
     was never the requirement — BUILD's own comment says it is "deliberately
     independent of the extension's manifest version", because a worker fix must
     not force a store resubmission and a content.js fix must not force a deploy.
     The check blocked exactly that second case the first time it arose.

     What actually matters is that both are well-formed and that /v1/health
     reports the worker's own build, so a deploy can always be proven to have
     landed. Byte-identity of the two prompts is enforced by build.mjs, which is
     the coupling that genuinely exists. */
  const mv = JSON.parse(readFileSync(rel('../extension/manifest.json'), 'utf8')).version;
  t('both artifacts carry a well-formed version, independently',
    /^\d+\.\d+\.\d+$/.test(BUILD_SEEN) && /^\d+\.\d+\.\d+$/.test(mv),
    'worker ' + BUILD_SEEN + ' vs extension ' + mv);
}


/* ---------------- PROMPT CACHING (2026-08-27) ----------------
   RESTORED 2026-08-31. These went out with the pivot's test teardown, which
   deleted whole sections by marker and took this with the block above it. The
   code they cover is untouched — cachedSystem, droppedThinking and droppedCache
   are all still in the worker — so losing them cost real coverage rather than
   obsolete coverage, and a deletion that removes a guard while leaving its
   subject running is the exact failure this project keeps recording.

   The system prompt is a large fixed prefix on every call and was re-billed in
   full every time. These pin the three things that can go wrong without
   anything looking broken: the block never reaching the wire, the cached text
   drifting from the constant, and the fallback failing to fall back. */
{
  const cacheOf = (body) => JSON.parse(body).system;
  const okOnce = () => ({
    ok: true, status: 200,
    async json() { return {
      stop_reason: 'end_turn',
      usage: { input_tokens: 500, output_tokens: 200 },
      content: [{ type: 'text', text: JSON.stringify({
        moves: [{ label: 'Write the menu page', text: 'Write it.', evidence: 'now the menu page' }]
      }) }]
    }; },
    async text() { return ''; }
  });

  // --- the prompt travels as a cached block, not a bare string ---
  {
    let seenBody = null;
    globalThis.fetch = async (_u, o) => { seenBody = o.body; return okOnce(); };
    await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
    const sys = cacheOf(seenBody);
    t('the system prompt travels as content blocks', Array.isArray(sys), typeof sys);
    t('exactly one system block', Array.isArray(sys) && sys.length === 1, String(sys && sys.length));
    t('the block is marked cacheable',
      !!(sys && sys[0] && sys[0].cache_control && sys[0].cache_control.type === 'ephemeral'),
      JSON.stringify(sys && sys[0] && sys[0].cache_control));
    t('the block is type text', !!(sys && sys[0] && sys[0].type === 'text'));
    /* A cache HIT needs a byte-identical prefix. Anything interpolated into the
       system text — a build stamp, a date, the user's own words — would miss on
       every single call while still looking perfectly correct in the logs. */
    t('nothing is interpolated into the cached text',
      sysText(sys).length > 1000 && !/\d{4}-\d{2}-\d{2}/.test(sysText(sys)),
      String(sysText(sys).length));
  }

  // --- whether caching WORKS is readable only from usage, so every call logs it ---
  /* Pinned on the source: the worker's console is `wrangler tail`, and a
     success path that stopped logging usage would take the only live view of
     the cache with it while every product test stayed green. */
  {
    const src = readFileSync(rel('./src/index.js'), 'utf8');
    t('every upstream response logs its usage, cache counters included',
      /console\.log\('\[CONTEXA\] usage', JSON\.stringify\(usageOf\(data\)\)\)/.test(src));
    t('and usageOf reads both cache counters',
      /cache_read_input_tokens/.test(src) && /cache_creation_input_tokens/.test(src));
  }

  // --- the fallback: caching must never be why a user gets nothing ---
  {
    let calls = 0; const systems = [];
    globalThis.fetch = async (_u, o) => {
      calls++; systems.push(JSON.parse(o.body).system);
      if (calls === 1) return { ok: false, status: 400,
        async text() { return '{"error":{"message":"cache_control: unsupported"}}'; } };
      return okOnce();
    };
    const r = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
    t('a cache-rejecting 400 is retried', calls === 2, 'calls=' + calls);
    t('the retry drops the block and sends a plain string', typeof systems[1] === 'string', typeof systems[1]);
    t('the retry keeps the prompt byte-identical', systems[1] === sysText(systems[0]));
    t('and the user still gets a 200', r.status === 200, String(r.status));
  }

  // --- the two degradations are independent, and order must not matter ---
  {
    let calls = 0; const payloads = [];
    globalThis.fetch = async (_u, o) => {
      calls++; const b = JSON.parse(o.body); payloads.push(b);
      if (calls === 1) return { ok: false, status: 400,
        async text() { return 'thinking cannot be disabled'; } };
      if (calls === 2) return { ok: false, status: 400,
        async text() { return 'cache_control not supported for this model'; } };
      return okOnce();
    };
    const r = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
    t('thinking then cache: both degradations fire on one request', calls === 3, 'calls=' + calls);
    t('thinking is gone by the second attempt', !payloads[1].thinking);
    t('caching is gone by the third', typeof payloads[2].system === 'string');
    t('and the request still succeeds', r.status === 200, String(r.status));
  }

  // --- an unrelated 400 must NOT be mistaken for a cache problem ---
  {
    let calls = 0;
    globalThis.fetch = async () => { calls++; return { ok: false, status: 400,
      async text() { return 'max_tokens is too large'; } }; };
    const r = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
    t('an ordinary 400 is not retried as a cache failure', calls === 1, 'calls=' + calls);
    t('and it still surfaces as upstream_400', (await r.json()).error === 'upstream_400');
  }
}


/* ---------------- THE QUOTA DERIVATION ----------------
   RESTORED 2026-08-31, same teardown, same reason. These guard the defect that
   has bitten this project twice: a number in public copy diverging from the
   number the code enforces. The store listing once advertised "10 prompts a
   day" against 20 enforced calls, and the IP ceiling once halved its own ratio
   when the device ceiling moved, with nobody deciding it. Both were caught by
   pinning the RELATIONSHIP rather than the value. */
{
  const src = readFileSync(rel('./src/index.js'), 'utf8');
  t('DEVICE_DAILY_LIMIT is derived from the public number, never retyped',
    /const DEVICE_DAILY_LIMIT = REPLIES_PER_DAY;/.test(src));
  t('and no bare call-count literal was left beside it',
    !/const DEVICE_DAILY_LIMIT = \d+/.test(src));
  /* The multiplier is gone and must STAY gone. A `* 2` reappearing here would
     silently enforce twice what the listing promises, which is the 0.9.23
     defect exactly — and it would look entirely reasonable to anyone who
     remembers the two-call era. */
  t('and no multiplier crept back in',
    !/const DEVICE_DAILY_LIMIT = REPLIES_PER_DAY \s*\*/.test(src));
  t('IP_DAILY_LIMIT is derived from the device ceiling, not a literal',
    /const IP_DAILY_LIMIT = DEVICE_DAILY_LIMIT \* 10;/.test(src));
  t('and no bare IP literal survives', !/const IP_DAILY_LIMIT = \d+/.test(src));
  const pub = (src.match(/const REPLIES_PER_DAY = (\d+);/) || [])[1];
  t('the public number matches the enforced ceiling exactly',
    pub && Number(pub) === LIMIT, `public=${pub} LIMIT=${LIMIT}`);
  /* The rename is load-bearing, not cosmetic: "prompts per day" counts nothing
     now that one call returns up to four of them. A revival of the old name
     would reintroduce the unit confusion the rename exists to end. */
  t('and the retired unit name is gone', !/PROMPTS_PER_DAY/.test(src));
}


/* ---------------- trimPayload, which now guards the message box -------------
   RESTORED 2026-08-31. It used to cap a question's text; it now caps a MOVE's
   text, which lands in the user's composer verbatim. A blunt slice there ships
   half a sentence into the thing they are about to send. */
{
  const long = 'Rewrite the landing page copy so it reads like a person wrote it. ' +
    'Keep the pricing table exactly as it stands and leave the nav alone. '.repeat(12);
  globalThis.fetch = async () => ({
    ok: true, status: 200,
    async json() { return {
      stop_reason: 'end_turn', usage: { input_tokens: 500, output_tokens: 200 },
      content: [{ type: 'text', text: JSON.stringify({ moves: [
        { label: 'Rewrite the copy', text: long, evidence: 'now the menu page' }
      ] }) }]
    }; },
    async text() { return ''; }
  });
  const r = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  const b = await r.json();
  const text = b.moves[0].text;
  t('an overlong move is capped', text.length <= 700, 'len=' + text.length);
  t('and cut at a clean boundary, never mid-word',
    /[.!?]$/.test(text), JSON.stringify(text.slice(-24)));
  t('a move under the cap is untouched',
    (await (async () => {
      globalThis.fetch = async () => ({
        ok: true, status: 200,
        async json() { return {
          stop_reason: 'end_turn', usage: {},
          content: [{ type: 'text', text: JSON.stringify({ moves: [
            { label: 'Write the contact form', text: 'Add a contact form to the bakery site.', evidence: 'now the menu page' }
          ] }) }]
        }; },
        async text() { return ''; }
      });
      const r2 = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
      return (await r2.json()).moves[0].text;
    })()) === 'Add a contact form to the bakery site.');
}


/* ---- v2: history mining, and the generation boundary around it -------------
   The FOURTH client generation. What these guard is not the happy path — it is
   the leak. A client that did not announce 'turns' must never receive `moves`,
   because an unknown key reads to it as nothing earned and it renders a quiet
   row forever: a working product, permanently silent, nothing in the console.
   That is exactly how 0.9.30 broke, and it is why `accepts` was built as a
   list. The first assertions below are the outage-shaped ones. */
{
  const modelJson = obj => async () => ({
    ok: true, status: 200,
    async json() { return {
      stop_reason: 'end_turn',
      usage: { input_tokens: 500, output_tokens: 200 },
      content: [{ type: 'text', text: JSON.stringify(obj) }]
    }; },
    async text() { return ''; }
  });

  const MOVES = { moves: [
    { label: 'Add a contact form', text: 'Add a contact form to the bakery site.', evidence: 'make me a website for my bakery' },
    { label: 'Make it mobile-first', text: 'Rework the page to be mobile-first.', evidence: 'r'.repeat(20) }
  ] };

  /* (a) A request with nothing to mine is refused BEFORE it costs anything.
     This is what replaced the leak tests. Under the three-generation
     negotiation the danger was serving a shape a client could not read, which
     it rendered as a permanently quiet row; with one shape there is no wrong
     shape to send, and the remaining way to waste a call is to mine a session
     that is not there. Rejected at the gate, so it charges neither quota. */
  upstream = 0;
  let r = await w.fetch(post({ turns: [] }), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  let b = await r.json();
  t('a request with no turns is refused', r.status === 400 && b.error === 'no_turns',
    r.status + ' ' + b.error);
  t('and costs nothing upstream', upstream === 0, 'calls=' + upstream);

  upstream = 0;
  r = await w.fetch(post({ turns: undefined }), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('a request with no turns field at all is refused too', b.error === 'no_turns', String(b.error));
  t('and costs nothing either', upstream === 0, 'calls=' + upstream);

  /* Malformed turns are dropped by cleanTurns, and a payload of nothing BUT
     malformed turns lands in the same place as sending none — the gate reads
     what survived, never what was sent. */
  upstream = 0;
  r = await w.fetch(post({ turns: [{ i: 0, text: 'bad index' }, { text: 'no index' }, { i: 2, text: '' }] }),
    { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('turns that are all malformed are refused as none', b.error === 'no_turns', String(b.error));
  t('and cost nothing', upstream === 0, 'calls=' + upstream);

  /* Fields the worker no longer reads must be ignored, not fatal. Nothing sends
     them today, but a body is parsed before it is trusted and an unknown key is
     never a reason to fail a request that is otherwise complete. */
  globalThis.fetch = modelJson(MOVES);
  r = await w.fetch(post({ v: '0.9.54', accepts: ['chips'], prompt: 'ship it', intent: 'x' }),
    { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('retired fields on the wire are ignored, not fatal',
    r.status === 200 && Array.isArray(b.moves) && b.moves.length === 2, r.status + ' ' + JSON.stringify(Object.keys(b)));

  /* (b) The happy path. */
  globalThis.fetch = modelJson(MOVES);
  r = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('moves reach a mining client', r.status === 200 && b.moves && b.moves.length === 2, JSON.stringify(b.moves));
  t('and carry label, text and evidence',
    b.moves[0].label === 'Add a contact form' && !!b.moves[0].text && !!b.moves[0].evidence);
  t('a mining row carries no questions or chips key',
    b.questions === undefined && b.chips === undefined, JSON.stringify(Object.keys(b)));

  /* (c) Grounding over the WHOLE corpus — the regression the audit predicted.
     The first move's evidence quotes TURN ONE and appears nowhere in the reply.
     Against the old reply-only corpus it would count as ungrounded, and every
     history-earned move would have been reported as such. */
  t('evidence quoted from an early turn counts as grounded',
    b.grounding && b.grounding.grounded === 2,
    JSON.stringify(b.grounding));

  globalThis.fetch = modelJson({ moves: [
    { label: 'Write the invented page', text: 'do a thing', evidence: 'nothing anyone ever said here' }
  ] });
  r = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('and an ungrounded quote still renders, counted rather than dropped',
    b.moves.length === 1 && b.grounding.grounded === 0, JSON.stringify(b.grounding));

  /* (c2) Provenance end to end through a real request. The split corpus was
     built for the failure the mobile field test caught — a reply ending in a
     numbered list came back as the row, every move flawlessly grounded and
     every one a transcript of the last message, which one flat corpus could
     not see because "grounded" was true for all of them.

     The gate that DROPPED such a row is gone as of 0.9.66; the measurement
     that retired it is in the CHANGELOG. The counts stay, and stay tested,
     because they are the only reading of whether a row mined the session. */
  const LIST_REPLY = 'Try these: 1. check the asset in the repo, 2. inspect the element in DevTools, '
    + '3. if DevTools is not available, describe what you see.';
  const ECHO_ROW = { moves: [
    { label: 'Check the asset', text: 'Check the asset in the repo.', evidence: 'check the asset in the repo' },
    { label: 'Inspect the element', text: 'Inspect the element in DevTools.', evidence: 'inspect the element in DevTools' }
  ] };

  globalThis.fetch = modelJson(ECHO_ROW);
  r = await w.fetch(post({ reply: LIST_REPLY, turns: TURNS }),
    { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  /* This row was dropped from 0.9.59 to 0.9.65. It is served now, and that
     inversion is asserted rather than left as an absence — six live runs said
     the gate took good rows, so a change of mind about it should have to break
     a test that states the old behaviour was deliberate. */
  t('a row earned entirely from the reply is SERVED, not dropped',
    r.status === 200 && b.moves.length === 2, JSON.stringify(b.grounding));
  t('and the response still reports what it saw, so the rate stays measurable',
    b.grounding.total === 2 && b.grounding.fromReply === 2 && b.grounding.fromTurns === 0,
    JSON.stringify(b.grounding));

  /* Session length no longer changes the verdict on an identical row. The
     threshold WAS the mechanism (three turns and up), so running the same row
     either side of it is what proves the gate is actually gone and not merely
     unreferenced. */
  globalThis.fetch = modelJson(ECHO_ROW);
  r = await w.fetch(post({ reply: LIST_REPLY, turns: [TURNS[0], TURNS[1]] }),
    { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  const short = await r.json();
  t('and the same row on a two-turn session is treated identically',
    short.moves.length === 2 && short.grounding.emptiedBy === null,
    JSON.stringify(short.grounding));

  /* And one turn-earned move is enough to keep the row, however many of the
     others came from the reply. The gate is for the total case only. */
  globalThis.fetch = modelJson({ moves: [
    { label: 'Check the asset', text: 'Check the asset.', evidence: 'check the asset in the repo' },
    { label: 'Write the menu page', text: 'Write the menu page.', evidence: 'now the menu page' }
  ] });
  r = await w.fetch(post({ reply: LIST_REPLY, turns: TURNS }),
    { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('a mixed row is never dropped, however reply-heavy the rest of it is',
    b.moves.length === 2 && b.grounding.fromTurns === 1 && b.grounding.fromReply === 1,
    JSON.stringify(b.grounding));

  /* (c3) The action gate, end to end. The rule is the owner's: a move is a
     doable click — you press it and Claude makes the thing. Anything that only
     talks ABOUT the material is not a move, and should not appear at all rather
     than appear and waste the click.

     Note what changed from 0.9.62's explain gate: provenance no longer matters.
     That gate only fired on reply-earned moves, and the field then rejected
     "Detaljnije rollback korake", which was turn-earned. */
  const BLIND_REPLY = 'If you only use Standard OAuth, the agent flies blind and cannot see your schema. '
    + 'The menu page still needs writing before any of that matters.';
  globalThis.fetch = modelJson({ moves: [
    { label: 'Explain the agent flies blind risk', text: 'Explain it.', evidence: 'the agent flies blind' },
    { label: 'Write the menu page', text: 'Write the menu page.', evidence: 'now the menu page' }
  ] });
  r = await w.fetch(post({ reply: BLIND_REPLY, turns: TURNS }),
    { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('a talk-about move is dropped before the row is served',
    b.moves.length === 1 && b.moves[0].label === 'Write the menu page',
    b.moves.map(m => m.label).join(' | '));
  /* The response must report the SURVIVORS, and say how many the gate took.
     Reporting the pre-drop tally would hide the drop in the one field built to
     make it visible — and droppedByAction is what will show whether the verb
     list is too narrow once this meets a language it does not know. */
  t('and the response reports the survivors plus what the gate took',
    b.grounding.total === 2 && b.grounding.kept === 1 && b.grounding.droppedByAction === 1,
    JSON.stringify(b.grounding));

  /* Turn-earned makes no difference now: the shape is the defect, not its
     source. This is the assertion that distinguishes 0.9.63 from 0.9.62. */
  globalThis.fetch = modelJson({ moves: [
    { label: 'Objasni staging environment opcije', text: 'Objasni.', evidence: 'can you add the opening hours' }
  ] });
  r = await w.fetch(post({ reply: BLIND_REPLY, turns: TURNS }),
    { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('and a TURN-earned talk-about move is dropped too, unlike 0.9.62',
    b.moves.length === 0 && b.grounding.droppedByAction === 1, JSON.stringify(b.grounding));

  /* (c4) WHICH gate emptied the row. The two need opposite responses, so the
     response has to name one rather than leave it to be inferred. */
  globalThis.fetch = modelJson({ moves: [
    { label: 'Explain the agent flies blind risk', text: 'Explain it.', evidence: 'the agent flies blind' },
    { label: 'Pokaži cijeli YAML primjer', text: 'Pokaži.', evidence: 'now the menu page' }
  ] });
  r = await w.fetch(post({ reply: BLIND_REPLY, turns: TURNS }),
    { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('a row emptied by the action gate says so',
    b.moves.length === 0 && b.grounding.emptiedBy === 'action', JSON.stringify(b.grounding));

  /* The row the retired gate was built to kill: every move a real production
     verb, every one quoting the reply, on a 3-turn session. Precisely the shape
     the field thread kept hitting — and the measurement said these rows were
     good. It ships now, and this is the test the removal is written against. */
  globalThis.fetch = modelJson({ moves: [
    { label: 'Write the menu page', text: 'Write it.', evidence: 'the agent flies blind' },
    { label: 'Build the schema view', text: 'Build it.', evidence: 'cannot see your schema' }
  ] });
  r = await w.fetch(post({ reply: BLIND_REPLY, turns: TURNS }),
    { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('an all-reply row of doable clicks now reaches the user',
    b.moves.length === 2 && b.grounding.emptiedBy === null && b.grounding.fromReply === 2,
    JSON.stringify(b.grounding));

  /* A partial action drop on that same shape: one move taken, one kept. The
     survivor must be SERVED and the row must blame nobody — droppedByAction is
     non-zero here, so a client inferring the cause from that count alone would
     show a gate's card over a row that has a move in it. */
  globalThis.fetch = modelJson({ moves: [
    { label: 'Pokaži cijeli YAML primjer', text: 'Pokaži.', evidence: 'the agent flies blind' },
    { label: 'Write the menu page', text: 'Write it.', evidence: 'cannot see your schema' }
  ] });
  r = await w.fetch(post({ reply: BLIND_REPLY, turns: TURNS }),
    { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('and a row the action gate only dented is served, blaming no gate',
    b.moves.length === 1 && b.grounding.droppedByAction === 1 && b.grounding.emptiedBy === null,
    JSON.stringify(b.grounding));

  /* An honest zero names no gate at all. */
  globalThis.fetch = modelJson({ moves: [] });
  r = await w.fetch(post({ reply: BLIND_REPLY, turns: TURNS }),
    { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('and a genuine empty answer blames no gate',
    b.moves.length === 0 && b.grounding.emptiedBy === null, JSON.stringify(b.grounding));

  /* Serbian production verbs must survive end to end. Half the field rows are
     Serbian, and an incomplete list here does not degrade a row — it empties
     one, which is indistinguishable from an honest zero. */
  globalThis.fetch = modelJson({ moves: [
    { label: 'Napravi listu od 20-30 igrica', text: 'Napravi listu.', evidence: 'now the menu page' },
    { label: 'Definiši finalnu strukturu podataka', text: 'Definiši strukturu.', evidence: 'can you add the opening hours' }
  ] });
  r = await w.fetch(post({ reply: BLIND_REPLY, turns: TURNS }),
    { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('and Serbian production verbs survive the gate end to end',
    b.moves.length === 2 && b.grounding.droppedByAction === 0, JSON.stringify(b.grounding));

  /* The 0.9.67 harvest, end to end rather than through the lifted function.
     These four labels came back from the LIVE worker and were dropped by it;
     the function-level corpus in extension/test.mjs proves the regex knows
     them, and this proves a whole request does. Both are needed: the gate is
     only half of what stands between a good move and the user. */
  globalThis.fetch = modelJson({ moves: [
    { label: 'Osmisli filtere za katalog', text: 'Osmisli filtere.', evidence: 'now the menu page' },
    { label: 'Popiši listu od 20-30 igrica', text: 'Popiši listu.', evidence: 'can you add the opening hours' },
    { label: 'Skiciraj logotip sa mesecom', text: 'Skiciraj logotip.', evidence: 'my bakery' },
    { label: 'Estimate weekly payout breakeven', text: 'Estimate it.', evidence: 'the agent flies blind' }
  ] });
  r = await w.fetch(post({ reply: BLIND_REPLY, turns: TURNS }),
    { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('and every verb the 0.9.67 sweep caught the gate eating now survives',
    b.moves.length === 4 && b.grounding.droppedByAction === 0,
    b.moves.map(m => m.label).join(' | ') + '  ' + JSON.stringify(b.grounding));

  /* (d) The gate. Each part is required for a different visible failure: no
     label is a blank button, no text composes nothing, no evidence is a move
     the session never earned. */
  globalThis.fetch = modelJson({ moves: [
    { label: '', text: 'x', evidence: 'y' },
    { label: 'No text', text: '', evidence: 'y' },
    { label: 'No evidence', text: 'x', evidence: '' },
    { label: 'Write the good page', text: 'Write the menu page.', evidence: 'now the menu page' }
  ] });
  r = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('a move missing label, text or evidence is dropped',
    b.moves.length === 1 && b.moves[0].label === 'Write the good page', JSON.stringify(b.moves));

  globalThis.fetch = modelJson({ moves: Array.from({ length: 9 }, (_, n) =>
    ({ label: 'Move ' + n, text: 'do thing ' + n, evidence: 'now the menu page' })) });
  r = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('never more than four moves reach the client', b.moves.length === 4, String(b.moves.length));

  globalThis.fetch = modelJson({ moves: [
    { label: 'Add a form', text: 'one', evidence: 'now the menu page' },
    { label: 'add a FORM', text: 'two', evidence: 'now the menu page' }
  ] });
  r = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('two labels reading the same collapse to one', b.moves.length === 1, String(b.moves.length));

  /* (e) Zero is a product outcome and reaches the client as an empty array,
     not as an error. The client renders no row at all for this. */
  globalThis.fetch = modelJson({ moves: [] });
  r = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('a session that earned nothing returns moves: [], status 200',
    r.status === 200 && Array.isArray(b.moves) && b.moves.length === 0);

  /* (f) The clamps. These are the bill, not the product: a client can send
     anything, and only what survives here is ever paid for. Asserted on what
     actually went upstream, because a clamp that trims the response instead of
     the request has already cost the money. */
  let sent = null;
  globalThis.fetch = async (_u, init) => {
    sent = JSON.parse(init.body);
    return { ok: true, status: 200,
      async json() { return { stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: '{"moves":[]}' }] }; },
      async text() { return ''; } };
  };
  const huge = Array.from({ length: 200 }, (_, n) => ({ i: n + 1, text: 'x'.repeat(5000) }));
  r = await w.fetch(post({ turns: huge }), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  const body = sent.messages[0].content;
  t('an oversized session is clamped before it is billed',
    body.length < 20000, 'chars=' + body.length);
  /* Turn one is pinned and the newest survives: the goal and the present are
     the two the drop policy must never lose. */
  t('turn one survives the clamp', body.includes('[1] '), body.slice(0, 40));
  t('and so does the newest turn', body.includes('[200] '));
  t('the middle is what was dropped', !body.includes('[100] '));

  /* Numbers are true turn positions, so a gap IS the elision marker — nothing
     extra is invented to say "some were dropped", and the prompt reads it. */
  sent = null;
  r = await w.fetch(post({ turns: [{ i: 1, text: 'first' }, { i: 7, text: 'seventh' }] }),
    { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  t('turns are labelled with their true positions, gaps included',
    /\[1\] first[\s\S]*\[7\] seventh/.test(sent.messages[0].content), sent.messages[0].content.slice(0, 80));

  /* A malformed turn is dropped, never coerced into a plausible-looking one. */
  sent = null;
  r = await w.fetch(post({ turns: [{ i: 1, text: 'kept' }, { i: 0, text: 'bad index' }, { text: 'no index' }, { i: 2, text: '' }] }),
    { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  t('turns with a bad index or no text are dropped',
    sent.messages[0].content.includes('[1] kept') && !sent.messages[0].content.includes('bad index'));

  /* The mining call must use the mining prompt. Sending the questions prompt
     with a turns payload would produce the old shape and read as an outage. */
  t('the mining call is sent the mining prompt',
    sysText(sent.system).includes('INDEPENDENT IS THE WHOLE POINT'));
  t('and the mining prompt is still cached like the others',
    Array.isArray(sent.system) && sent.system[0].cache_control);

  /* The composer rules had to come WITH it. EXPAND_SYSTEM was the only prompt
     with a channel to the composer; now this one is, so dropping these would
     recreate 0.9.49's inert instruction — a rule pointing at a mechanism that
     no longer exists. */
  const moveSys = sysText(sent.system);
  t('the mining prompt carries the <paste here> obligation',
    moveSys.includes('<paste here>') && moveSys.includes('<attach here>'));
  t('and the Assume: mechanism', moveSys.includes('"Assume:"'));
  t('and the one-ask-one-verb rule', /ONE ask, ONE imperative verb/.test(moveSys));
  t('and the 700-character cap', /At most 700 characters/.test(moveSys));
  t('and the filler-word ban', /Never use filler quality words/.test(moveSys));
  /* Voice-spec §3 is banned-in-every-register law, not register styling, and it
     survives Register C's retirement. The floor ban matters most here: a menu
     is exactly the shape a floor creeps back into. */
  t('and the ban on a confirmation floor', /Use that label\? Yes \/ No/.test(moveSys));
  t('and the ban on service voice', /Would you like me to/.test(moveSys));
  t('and it never asks the user anything', /you are not asking them anything/.test(moveSys));

  /* FIELD TEST 2026-08-31. Two findings, both pinned here because both were
     invisible to every assertion that existed at the time. */

  /* #6 — moves reflected only the last exchange. Root cause was captureTurns
     numbering a truncated read 1..N, so a recent turn arrived labelled [1] and
     this prompt read [1] as the stated goal. The prompt half of the fix: it
     must no longer treat the first entry as the conversation's beginning, and
     it must say outright that a row drawn entirely from the newest exchange
     has failed. */
  t('the prompt does not claim the first entry is the session start',
    !/Turn one states the goal/.test(moveSys));
  t('and reads it as the oldest thing visible instead',
    /oldest thing you can see/.test(moveSys));
  t('and names a last-exchange-only row as the failure to avoid',
    /every move comes from the newest exchange/.test(moveSys));

  /* #5 — labels too thin to choose from without hovering. The cap and the rule
     have to move together: a six-word rule against a 40-character slice would
     have truncated exactly the payload the rule asks for, which is the kind of
     half-change that looks applied and is not. */
  t('labels may carry six words', /Up to six words/.test(moveSys));
  t('and must name the thing acted on, not just the action',
    /the concrete thing it does it TO/.test(moveSys));
  t('and the gate allows what the prompt asks for',
    /m\.label\)\.replace\(\/\\s\+\/g, ' '\)\.trim\(\)\.slice\(0, 60\)/.test(
      readFileSync(rel('./src/index.js'), 'utf8')));
}

/* ---------------- 0.9.73 — /v1/fork (brake 2) ----------------
   The thread brief: same gates, same counters, one string back. Everything
   that protects the bill on /v1/next-steps has to hold here, and the two
   endpoints share one admit() precisely so that a test on one is a test on
   the other's gate order too. */
{
  const fpost = (body = {}, headers = {}) => {
    body = Object.assign({ reply: 'r'.repeat(120), turns: TURNS }, body);
    return new Request('https://x/v1/fork', {
      method: 'POST',
      headers: Object.assign({ 'content-type': 'application/json', 'x-cx-device': DEV, origin: 'chrome-extension://abc' }, headers),
      body: JSON.stringify(body)
    });
  };
  const BRIEF = 'Goal: a website for my bakery.\nSettled:\n- opening hours on the front page\nExists now:\n- the landing page <paste here>\nNext: write the menu page.';
  let sent = [];
  const okBrief = (brief) => async (_u, o) => {
    sent.push(JSON.parse(o.body));
    return { ok: true, status: 200, async text() { return ''; },
      async json() { return { stop_reason: 'end_turn', usage: { input_tokens: 400, output_tokens: 100 },
        content: [{ type: 'text', text: JSON.stringify({ brief }) }] }; } };
  };

  // gates, before any spend
  upstream = 0;
  globalThis.fetch = async () => { upstream++; throw new Error('no'); };
  let r = await w.fetch(new Request('https://x/v1/fork', { method: 'POST',
    headers: { 'content-type': 'application/json', 'x-cx-device': DEV }, body: '{}' }),
    { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  t('fork: originless request rejected', r.status === 403, String(r.status));
  r = await w.fetch(fpost({ turns: [] }), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  t('fork: no turns is refused before spend', r.status === 400 && (await r.json()).error === 'no_turns' && upstream === 0);
  r = await w.fetch(fpost({ reply: 'tiny' }), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  t('fork: short reply is refused before spend', r.status === 400 && upstream === 0);
  r = await w.fetch(fpost(), { CX_KV: makeKV(), IP_SALT: 's' });
  t('fork: no server key -> server_not_configured', (await r.json()).error === 'server_not_configured' && upstream === 0);
  r = await w.fetch(new Request('https://x/v1/fork'), { ANTHROPIC_API_KEY: 'k' });
  t('fork: GET is not allowed', r.status === 405, String(r.status));

  // the same twenty: a fork spends from the device counter /v1/next-steps uses
  const day = new Date().toISOString().slice(0, 10);
  const full = makeKV({ ['q:' + DEV + ':' + day]: String(LIMIT) });
  r = await w.fetch(fpost(), { ANTHROPIC_API_KEY: 'k', CX_KV: full, IP_SALT: 's' });
  const qb = await r.json();
  t('fork: a spent device quota returns 429 with the same shape', r.status === 429 && qb.error === 'quota' && qb.limit === LIMIT && Number.isFinite(Date.parse(qb.resetsAt)));
  t('fork: and costs nothing upstream', upstream === 0, 'calls=' + upstream);

  // a good fork
  sent = [];
  globalThis.fetch = okBrief(BRIEF);
  const kv = makeKV();
  r = await w.fetch(fpost(), { ANTHROPIC_API_KEY: 'k', CX_KV: kv, IP_SALT: 's', MODEL: 'claude-sonnet-5' });
  let b = await r.json();
  t('fork: 200 with the brief', r.status === 200 && b.brief === BRIEF, JSON.stringify(b).slice(0, 120));
  t('fork: the brief counts as one reply asked about', kv.store.get('q:' + DEV + ':' + day) === '1' && b.quota && b.quota.used === 1 && b.quota.limit === LIMIT);
  t('fork: one upstream call', sent.length === 1);
  const p = sent[0];
  t('fork: FORK_SYSTEM travels as one cached block', Array.isArray(p.system) && p.system.length === 1
    && p.system[0].cache_control && p.system[0].cache_control.type === 'ephemeral' && /the BRIEF/.test(p.system[0].text));
  t('fork: it is not the mining prompt', !/INDEPENDENT next moves/.test(sysText(p.system)));
  t('fork: the prompt says nothing the session did not say', /Nothing the session did not say/.test(sysText(p.system)));
  t('fork: and names the paste slot for material the new chat lacks', /<paste here>/.test(sysText(p.system)));
  t('fork: and lets an empty brief be the honest answer', /\{"brief":""\}/.test(sysText(p.system)));
  t('fork: the body is the same session the mining call reads', /^SESSION SO FAR:\n\[1\] make me a website/.test(p.messages[0].content)
    && /\n\nCLAUDE'S LATEST REPLY:\n/.test(p.messages[0].content));
  t('fork: below the mining ceiling', p.max_tokens === 2000, String(p.max_tokens));
  t('fork: thinking disabled, like every other call', p.thinking && p.thinking.type === 'disabled');
  t('fork: the response carries no grounding or moves fields', !('moves' in b) && !('grounding' in b));

  // the honest zero
  globalThis.fetch = okBrief('');
  r = await w.fetch(fpost(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('fork: an empty brief is 200 with brief "", not an error', r.status === 200 && b.brief === '');

  // cleaning
  globalThis.fetch = okBrief('  Goal: x.\r\n\r\n\r\n\r\nSettled:\r\n- y   \r\n');
  r = await w.fetch(fpost(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('fork: line endings normalised and blank runs collapsed', b.brief === 'Goal: x.\n\nSettled:\n- y', JSON.stringify(b.brief));
  const long = Array.from({ length: 80 }, (_, i) => `- settled fact number ${i + 1} about the bakery site`).join('\n');
  globalThis.fetch = okBrief('Goal: bakery.\nSettled:\n' + long);
  r = await w.fetch(fpost(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('fork: an overlong brief is cut at a line boundary under 1,800 chars', b.brief.length <= 1800 && b.brief.length > 1500 && /about the bakery site$/.test(b.brief), String(b.brief.length));
  globalThis.fetch = okBrief({ not: 'a string' });
  r = await w.fetch(fpost(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('fork: a non-string brief is the empty brief, never "[object Object]"', b.brief === '', JSON.stringify(b.brief));

  // parse failure carries the fork's own ceiling in its diag
  globalThis.fetch = async () => ({ ok: true, status: 200, async text() { return ''; },
    async json() { return { stop_reason: 'max_tokens', usage: { input_tokens: 400, output_tokens: 2000 },
      content: [{ type: 'text', text: '{"brief":"Goal: the bakery site.\\nSettled:\\n- opening hours\\n- one slow day\\nExists now:\\n- the landing page <paste here>\\nNext: the menu pa' }] }; } });
  r = await w.fetch(fpost(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  /* 0.9.86 — a brief cut at the ceiling is salvaged, not refused: the text
     after "brief":" is the brief, unescaped and cut at a clean line. */
  t('fork: a truncated brief is salvaged at a clean boundary and flagged partial', r.status === 200 && b.partial === true && /^Goal: the bakery site\.\nSettled:/.test(b.brief) && /<paste here>$/.test(b.brief) && !/menu pa/.test(b.brief), JSON.stringify(b.brief));
  globalThis.fetch = async () => ({ ok: true, status: 200, async text() { return ''; },
    async json() { return { stop_reason: 'end_turn', usage: { input_tokens: 400, output_tokens: 300 },
      content: [{ type: 'text', text: '{"brief":"Goal: raw line breaks.\nSettled:\n- unescaped, so this is not JSON\nNext: Pick up from here."}' }] }; } });
  r = await w.fetch(fpost(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('fork: raw line breaks inside the string are salvaged too', r.status === 200 && b.brief === 'Goal: raw line breaks.\nSettled:\n- unescaped, so this is not JSON\nNext: Pick up from here.', JSON.stringify(b.brief));
  globalThis.fetch = async () => ({ ok: true, status: 200, async text() { return ''; },
    async json() { return { stop_reason: 'max_tokens', usage: { input_tokens: 400, output_tokens: 2000 },
      content: [{ type: 'text', text: 'Let me think about this brief for a' }] }; } });
  r = await w.fetch(fpost(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('fork: nothing after "brief": is still the truncated error, with the fork ceiling in diag', r.status === 502 && b.error === 'truncated' && b.diag && b.diag.ceiling === 2000, JSON.stringify(b.diag));
  t('fork: diag carries no brief text', !JSON.stringify(b).includes('think about'));

  // the refactor did not move the mining endpoint's behaviour
  sent = [];
  globalThis.fetch = async (_u, o) => { sent.push(JSON.parse(o.body)); return { ok: true, status: 200, async text() { return ''; },
    async json() { return { stop_reason: 'end_turn', usage: { input_tokens: 900, output_tokens: 200 },
      content: [{ type: 'text', text: JSON.stringify({ moves: [{ label: 'Write the menu page', text: 'Write the menu page.', evidence: 'now the menu page' }] }) }] }; } }; };
  r = await w.fetch(post(), { ANTHROPIC_API_KEY: 'k', CX_KV: makeKV(), IP_SALT: 's' });
  b = await r.json();
  t('mining still returns moves through the shared gates', r.status === 200 && b.moves.length === 1 && sent[0].max_tokens === 2500 && /INDEPENDENT next moves/.test(sysText(sent[0].system)));

  // the two prompts are the two the build compares
  const src = readFileSync(rel('./src/index.js'), 'utf8');
  t('the worker builds a payload in two places: callUpstream and nextPayload', (src.match(/system: cachedSystem\(/g) || []).length === 2 && /function nextPayload[\s\S]*?system: cachedSystem\(NEXT_SYSTEM\)/.test(src));
  t('and both endpoints go through it', /callUpstream\(env, MOVES_SYSTEM,/.test(src) && /callUpstream\(env, FORK_SYSTEM,/.test(src));
  t('cleanBrief lives inside the injected helper block', src.indexOf('function cleanBrief') > src.indexOf('function cleanTurns') && src.indexOf('function cleanBrief') < src.indexOf('/* end of the injected helper block'));
}

/* 0.9.101 - POST /v1/next-message, the automatic message */
{
  const { DayCounter } = await import('./src/index.js');
  /* A Durable Object namespace: one instance per name, each with its own storage. */
  const makeDO = () => {
    const all = new Map(), alarms = [];
    return { all, alarms, idFromName: n => n, get(n) {
      if (!all.has(n)) { const m = new Map(); all.set(n, { m, o: new DayCounter({ storage: { get: async k => m.get(k), put: async (k, v) => { m.set(k, v); }, setAlarm: async at => { alarms.push(at); }, deleteAll: async () => { m.clear(); } } }) }); }
      return { fetch: (url, init) => all.get(n).o.fetch(new Request(url, init)) };
    } };
  };
  const ask = (body = {}, headers = {}) => new Request('https://x/v1/next-message', { method: 'POST',
    headers: { 'content-type': 'application/json', 'x-cx-device': DEV, origin: 'chrome-extension://abc', ...headers }, body: JSON.stringify({ reply: 'r'.repeat(120), turns: TURNS, ...body }) });
  const envOf = extra => ({ ANTHROPIC_API_KEY: 'k', MODEL: 'claude-sonnet-5', CX_KV: makeKV(), CX_COUNT: makeDO(), IP_SALT: 's', ...extra });
  let sent = [], answer = { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"draft":"d","claims":[],"text":"  add the\\n menu page "}' }], usage: { input_tokens: 600, output_tokens: 170 } }, status = 200;
  globalThis.fetch = async (u, o) => { sent.push({ u, body: JSON.parse(o.body), headers: o.headers }); return { ok: status === 200, status, async text() { return JSON.stringify(answer); }, async json() { return answer; } }; };

  let env = envOf(), r = await w.fetch(ask(), env), b = await r.json(); const p = sent[0].body;
  t('next-message returns one line of text and the quota', r.status === 200 && b.text === 'add the menu page' && b.quota.used === 1, JSON.stringify(b));
  t('it sends the request that was backtested', p.model === 'claude-sonnet-5-6' && p.max_tokens === 4000 && p.output_config.effort === 'low' && !('thinking' in p) && p.system[0].cache_control.type === 'ephemeral' && /^You write the user's next message/.test(p.system[0].text), JSON.stringify({ ...p, system: 0 }).slice(0, 200));
  t('env.MODEL does not move it', p.model !== env.MODEL);
  t('the input has the backtested labels', p.messages[0].content === "THIS CHAT, the user's messages:\n[1] make me a website for my bakery\n[2] can you add the opening hours\n[3] now the menu page\n\nCLAUDE'S LATEST REPLY:\n" + 'r'.repeat(120));
  t('it writes nothing to KV', env.CX_KV.store.size === 0);
  t('its counter deletes itself after 48 hours', env.CX_COUNT.alarms.length === 2 && Math.abs(env.CX_COUNT.alarms[0] - Date.now() - 48 * 3600e3) < 5000);
  t('the address is stored only as a hash', ![...env.CX_COUNT.all.keys()].some(k => /\d+\.\d+\.\d+/.test(k)));

  const limit = (await (await w.fetch(new Request('https://x/v1/health'), env)).json()).autoLimit;
  for (let i = 1; i < limit; i++) r = await w.fetch(ask(), env);
  t('the whole allowance goes through', r.status === 200 && (await r.json()).quota.used === limit && limit > 0);
  const before = sent.length; r = await w.fetch(ask(), env); b = await r.json();
  t('one over is refused before anything reaches Anthropic', r.status === 429 && b.error === 'quota' && b.limit === limit && !!b.resetsAt && sent.length === before);
  answer = { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ moves: [] }) }] };
  r = await w.fetch(post(), env); t('and the replies behind a click are not touched by it', r.status === 200);
  const row = [...env.CX_COUNT.all.values()].map(x => x.m.get('row')); row.forEach(x => { x.day = '2020-01-01'; });
  r = await w.fetch(ask(), env); t('a new day starts from zero', (await r.json()).quota.used === 1);
  await env.CX_COUNT.all.get('q:' + DEV).o.alarm(); t('the alarm empties the counter', env.CX_COUNT.all.get('q:' + DEV).m.size === 0);

  env = envOf(); sent = [];
  for (const [name, req, code] of [['no turns', ask({ turns: [] }), 400], ['a short reply', ask({ reply: 'short' }), 400], ['no device token', ask({}, { 'x-cx-device': 'x' }), 400]])
    { r = await w.fetch(req, env); t(name + ' is refused uncounted', r.status === code && env.CX_COUNT.all.size === 0 && sent.length === 0); }
  r = await w.fetch(ask(), envOf({ ALLOWED_EXTENSION_IDS: 'phhamigkjeeabbjncpmhkppkjccfglhb' })); t('another origin is refused', r.status === 403 && sent.length === 0);
  r = await w.fetch(ask(), envOf({ CX_COUNT: { idFromName: n => n, get: () => ({ fetch: async () => { throw new Error('over the free limit'); } }) } }));
  t('a counter that fails stops the call', r.status === 503 && sent.length === 0);
  env = envOf(); await Promise.all(Array.from({ length: 3 }, () => w.fetch(ask(), env))); t('the counter is per device and per address', env.CX_COUNT.all.size === 2);

  for (const [name, a] of [['a refusal', { stop_reason: 'refusal', content: [] }], ['a broken answer', { stop_reason: 'end_turn', content: [{ type: 'text', text: 'sorry' }] }],
    ['an overlong text', { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ text: 'x'.repeat(401) }) }] }]])
    { answer = a; r = await w.fetch(ask(), envOf()); b = await r.json(); t(name + ' is an empty text, not an error', r.status === 200 && b.text === ''); }
  status = 401; answer = { error: { message: 'secret account detail' } }; r = await w.fetch(ask(), envOf()); b = await r.json();
  t('a rejected service key says so without the upstream text', r.status === 503 && b.error === 'server_not_configured' && !JSON.stringify(b).includes('secret'));
}

globalThis.fetch = realFetch;
console.log(fails.length ? '\nFAILED: ' + fails.join(', ') : '\nall worker checks passed');
process.exit(fails.length ? 1 : 0);
