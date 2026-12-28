# CONTEXA API — deploy guide

A thin Cloudflare Worker that proxies suggestion requests to Anthropic using
**your** API key, so users of the extension never need one of their own. Two
POST endpoints share every gate and the same daily quota: `/v1/next-steps`
(the row of moves) and, since 0.9.73, `/v1/fork` (the brief that seeds a
fresh chat). A third, `/v1/next-message` (0.9.101, the automatic message), passes
the same gates and has a quota of its own.

You run these commands — I never see or handle your key.

## 1. Prerequisites

- A Cloudflare account (the free plan is enough: 100,000 requests/day).
- Node 18+ installed locally.
- An Anthropic API key.

## 2. Create the quota store

```bash
cd worker
npx wrangler login
npx wrangler kv namespace create CX_KV
```

Copy the printed `id` into `wrangler.toml`, under the `CX_KV` binding. **This
repo's `wrangler.toml` already carries a real id** — these two steps are for
someone standing up their own copy, not for redeploying this one. Deleting or
renaming that binding is the one misconfiguration `/v1/health` cannot see: it
still answers `200 configured:true`, and only a real `/v1/next-steps` call
fails, because health never touches KV.

## 3. Set your secrets

```bash
npx wrangler secret put ANTHROPIC_API_KEY   # paste your key at the prompt
npx wrangler secret put IP_SALT             # any random string, e.g. `openssl rand -hex 16`
```

`IP_SALT` means IP addresses are only ever stored as salted hashes, never in the
clear — worth stating in your privacy policy.

## 4. Deploy

```bash
npx wrangler deploy
```

Wrangler prints your URL, e.g. `https://contexa-api.your-subdomain.workers.dev`.

Verify it:

```bash
curl https://contexa-api.your-subdomain.workers.dev/v1/health
# {"ok":true,"version":"0.9.58","model":"claude-sonnet-5","limit":20,"configured":true}
```

Read that response as four separate checks:

| Field | Means |
|---|---|
| `version` | which build is live — bump `BUILD` in `src/index.js` each deploy, and this is how you prove the deploy landed rather than no-opped |
| `model` | the tier that will actually serve requests (`env.MODEL` from `wrangler.toml`, falling back to the constant) |
| `configured` | `false` means `ANTHROPIC_API_KEY` is missing and every suggestion request will fail with `server_not_configured` |
| `limit` | the per-device daily quota the client will be held to |
| `autoLimit`, `autoModel` | the same for the automatic message, and the model it always uses (missing: a build older than 0.9.101) |

## 5. Point the extension at it

In `extension/background.js`, set:

```js
const DEFAULT_PROXY_URL = 'https://contexa-api.your-subdomain.workers.dev';
```

And in `extension/manifest.json`, replace the placeholder host permission with
your exact host (pinning the exact domain reads far better in review than a
wildcard):

```json
"host_permissions": [
  "https://claude.ai/*",
  "https://api.anthropic.com/*",
  "https://contexa-api.your-subdomain.workers.dev/*"
]
```

## 6. Lock it to your extension before launch

Until you do this, anyone who finds the URL can spend your quota. After you
publish and Chrome assigns your extension its permanent ID, set
`ALLOWED_EXTENSION_IDS` in `wrangler.toml` and deploy. **In this repo that is
already done** — the published ID is pinned there, so an ordinary
`npx wrangler deploy` keeps the lock. (`--var` also works, but it is a one-shot
override: the next plain deploy silently reverts to whatever the file says,
which is why the file is where the ID belongs.)

The Worker then rejects every other origin with `403 forbidden_origin` — and
that includes **your own unpacked development build**, which Chrome gives a
different ID. Dogfooding against the deployed worker therefore has to run
either the store build or `scripts/dogfood-test.ps1`, which sends the published
ID as its origin.

## What it costs you

Each row of moves is roughly **$0.02** at the clamp ceiling (up to ~4,500 input
tokens — a session of turns plus the reply — and ≈600 output tokens at Sonnet 5
pricing of $2/$10 per MTok). A typical short session costs well under that,
since the input scales with how much history there is to read.

Two things moved in opposite directions with history mining. Cost **per reply
asked about** went up roughly 2.5x, because a session is a much bigger read than
one exchange. Calls **per finished prompt** went down from two to one, and a
single call now returns up to four usable prompts instead of one — so cost per
*prompt the user actually sends* fell, even as cost per row rose. The device
ceiling halved from 40 calls to 20 to keep the worst case per user bounded:
20 × $0.02 = $0.40/day, against the old 40 × $0.008 = $0.32.

The table below is priced per row of moves, at the ceiling. Treat it as an upper
bound rather than an estimate — a short session costs a fraction of it, and this
is the number that has been wrong in the optimistic direction before.

| Active users | Replies/user/day | Rough monthly cost |
|---|---|---|
| 50 | 10 | ~$300 |
| 100 | 20 | ~$1,200 |
| 500 | 20 | ~$6,000 |

**Why Sonnet 5 rather than Haiku 4.5**, which is half the price: in a controlled
three-model comparison on identical inputs, Haiku ignored the label-length limit
(4 of 11 labels over cap), largely ignored the bullet-formatting instruction
(1 of 11), and twice produced steps that asked the *user* a question the model
could not answer — a step that cannot be sent. Sonnet 5 scored 0 of 13 over cap,
10 of 13 bulleted, and no voice inversion. Three rounds of prompt engineering had
failed to fix those defects on Haiku. Opus 5 gave the single best suggestion of any
run but failed a request outright by exceeding `max_tokens`, at 5x the cost.

Set `MODEL` in `wrangler.toml` to change tier. `claude-haiku-4-5` halves the bill
if you are cost-constrained and can tolerate the formatting defects.

The Worker itself is free at these volumes; essentially all cost is inference.

## Cost protections already in place

- **20 requests/day per device** and **200/day per IP** (the second axis blunts
  reinstall-for-a-fresh-token abuse; keep it at roughly 10× the device limit so
  co-located users — an office, a campus, a household behind one NAT — don't
  block each other).
- **Server-side input clamping**: at most 40 turns, ≤2,000 chars each and
  ≤12,000 in total, reply ≤6,000 chars, `max_tokens` fixed at 2,500. A modified
  client cannot make a request cost more. These are the bill's ceiling and are
  deliberately separate from the client's own capture budget, which is a product
  question rather than a cost one.
- **Replies under 50 chars are rejected** before any upstream call.
- Upstream error bodies are never forwarded to clients.

Raise or lower the limits at the top of `src/index.js`.

## Known limitation

KV counters are eventually consistent, so a user firing several requests in the
same instant might slip a couple past the limit. That is fine for a soft quota.

KV also has a hard edge on the free plan: 1,000 writes a day, two per admitted
request, and a write over that throws. The automatic message is counted in a
Durable Object for that reason (`DayCounter`, binding `CX_COUNT`; the migration in
`wrangler.toml` creates it on deploy). `bumpQuota()` still uses KV. If the button
ever gets near 500 presses a day in total, move it to `bumpAuto()` too.

## Monitoring

```bash
npx wrangler tail          # live logs
```

Cloudflare's dashboard shows request counts; your Anthropic console shows spend.
Set a spend limit there too — it is the only hard backstop.
