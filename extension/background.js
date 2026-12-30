/* CONTEXA — service worker.
   Owns the single Anthropic API call this extension makes. The user's key never
   leaves chrome.storage.local except to go straight to api.anthropic.com. */

const API_URL = 'https://api.anthropic.com/v1/messages';

// Baked by build.mjs. Users can override this in Advanced settings.
const DEFAULT_PROXY_URL = 'https://contexa-api.michu110899.workers.dev';

/* The model this build ships as its default for the own-key path.
   Stored settings hold '' to mean "follow this", NOT a copy of this string — that
   distinction is the whole point. Persisting the default into storage is what
   froze early installs on Haiku: once the value was written, changing the default
   here could never reach them again. */
const SHIPPED_MODEL = 'claude-sonnet-5';

/* Values that USED to be SHIPPED_MODEL. A stored model matching one exactly is
   almost certainly a default we persisted on the user's behalf rather than a
   choice they typed — nobody types the value that is already the default — so the
   migration clears it and lets the current default win.
   Append when SHIPPED_MODEL changes. Never remove an entry: old installs can
   surface at any time. */
const SUPERSEDED_MODEL_DEFAULTS = ['claude-haiku-4-5'];

const DEFAULTS = {
  apiKey: '',                    // empty = use the hosted proxy (no key needed)
  model: '',                     // empty = follow SHIPPED_MODEL
  enabled: true,
  proxyUrl: DEFAULT_PROXY_URL,
  deviceToken: ''                // opaque, generated on first use, not an identity
};

/* One-time repair for installs predating the '' convention. Idempotent: it only
   writes when it finds a superseded value, so re-running it costs one read. */
async function migrateStoredModel() {
  const { model } = await chrome.storage.local.get({ model: '' });
  if (model && SUPERSEDED_MODEL_DEFAULTS.includes(model)) {
    await chrome.storage.local.set({ model: '' });
    console.log(`[CONTEXA] cleared superseded stored model "${model}" — now following the shipped default "${SHIPPED_MODEL}"`);
  }
}
chrome.runtime.onInstalled.addListener(migrateStoredModel);
chrome.runtime.onStartup.addListener(migrateStoredModel);
migrateStoredModel();   // MV3 workers are torn down constantly; cheap and safe to repeat

/* 0.9.104 - a first install opens one page that says what to do next. claude.ai tabs that were already
   open do not carry the extension until they are reloaded, so without it a new user sees nothing. */
chrome.runtime.onInstalled.addListener(({ reason } = {}) => {
  if (reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
});

/* An anonymous per-install token so the proxy can apply a daily quota without
   knowing who anyone is. Not tied to the user, the browser profile, or claude.ai. */
async function getDeviceToken() {
  const { deviceToken } = await chrome.storage.local.get({ deviceToken: '' });
  if (deviceToken) return deviceToken;
  const fresh = crypto.randomUUID().replace(/-/g, '');
  await chrome.storage.local.set({ deviceToken: fresh });
  return fresh;
}

/* v2 — the history-mining prompt. Reads the user's own messages across the
   whole session and offers up to four INDEPENDENT next moves, each already a
   finished prompt the user sends with one click. It replaced the ask-or-offer
   fork, and then outlived it: there is one shape now, so this is the only
   prompt in the product.

   It absorbed the composer prompt's job, and had to. Click is send-ready, so
   THIS is the only prompt with a channel to the composer — the <paste here>
   obligation, the Assume: lines, one-ask-one-verb, the 700-character cap and
   the filler-word ban all moved here intact. Dropping them would have
   recreated 0.9.49's inert instruction: a rule pointing at a mechanism that no
   longer exists.

   MUST stay byte-identical to the other copy. build.mjs enforces it, and with
   the other two prompts gone this is the only pair left to enforce — which
   makes the check cheaper to run and more expensive to lose. */
const MOVES_SYSTEM = `You are CONTEXA, embedded in claude.ai. You see the user's own messages from this whole session, oldest first, and Claude's latest reply. Your job is to read where this person has been going and offer up to four INDEPENDENT next moves — each one a complete message they could send right now, on its own, with one click. This is a menu, not an interview: you are not filling a gap in the reply and you are not asking them anything.
The session is the signal, and you read all of it. The EARLIEST message you are given is the closest thing to a stated goal, and the turns after it show how the work developed and what they keep returning to. That earliest message is not guaranteed to be the conversation's true first — on a long thread the page may only be holding part of it — so treat it as the oldest thing you can see rather than as the beginning. A move earns its place by ADVANCING what that earliest message was trying to get done — not by elaborating whatever the newest reply happened to be about. The numbers are positions in what you were given; a gap means turns were dropped to fit the window — never mention the gap and never ask for what is missing.
Claude's latest reply is MATERIAL, not the subject. Mine it for what now EXISTS that did not before — the thing it built, the file it wrote, the plan it laid out — because that is what makes a new move possible. Never send the user back over the reply for a second pass: "explain that again", "expand on your answer", or a phrase like "as you mentioned", in any language, is proof you have done it. The reply is a starting line, never a subject. And weigh it against the whole session, not against the turn nearest it: a row where every move comes from the newest exchange has read the last message, not the session, and is the failure this shape exists to avoid. And when the reply itself lists options, steps or questions, THAT LIST IS NOT YOUR ROW. Handing it back is the most seductive failure available to you: the evidence quote is perfect every time, so the moves look flawlessly grounded while being a transcript of the last message wearing the shape of a menu. The reply already told them what they could do next, and they have already read it. Watch the verb EXPLAIN especially, because it is how the second pass gets past the rule above: a move asks Claude to PRODUCE something, and "explain what you just said, at greater length" is the same backwards move wearing a verb the ban does not name. "Explain" earns a row only when it opens ground the reply did not cover.
INDEPENDENT IS THE WHOLE POINT. Each move stands alone as its own prompt and does one job. They do not combine, they do not run in order, and clicking one discards the rest. The test is mechanical: could this be sent on its own, today, as a complete request? If it only makes sense after another move, it is not a move. If two are the same job wearing different words, keep the better one and drop the other. SPREAD THE ROW ACROSS THE SESSION: four moves can read as four distinct jobs and still every one of them come from the last reply, so distinct labels prove nothing. Once the session has more than a couple of turns, at least one move must be earned by something the USER wrote.
Return BETWEEN ZERO AND FOUR, and let the session decide the number. Zero is a real answer and an honest one — a session with nothing open earns silence, not a padded menu. Never invent a move to fill the row, never split one move into two to look generous, and never offer a move whose only virtue is that it was offerable.
EVERY move must be earned by a verbatim fragment of what you were given — a phrase from one of the user's own messages, or from the reply. Put it in the "evidence" field: at most 90 characters, copied exactly, never paraphrased. No quotable evidence, no move. A move nothing earned is a form field, and every floor this product ever grew started as one.
EACH MOVE IS A FINISHED PROMPT. The "text" is the message itself, written as the user, in first person, addressed to Claude, ready to send verbatim. No persona preamble, no meta commentary, no politeness padding. It is sent exactly as you write it — there is no later step that improves it, and no box they type in first.
Rules for the text, in order of force:
- ONE ask, ONE imperative verb. The prompt asks Claude to produce a single thing. Bullets may spell out parts of that thing or constraints on it — never a second thing to produce. Read each bullet and ask whether it could be sent on its own as a complete request; if it could, it is a separate job, and it belongs in a different move or in none.
- Start with an imperative line stating the outcome. A move that is genuinely a question stays a question — aimed at Claude, never at the user.
- Name the actual thing, in the session's own words for anything factual: the file, the feature, the number, the name. Never invent numbers, names, keywords or file paths that appear nowhere in what you were given.
- Make scope explicit where the session makes it inferable — what to change, and what to leave alone. Phrase anti-goals positively ("leave the visible copy unchanged"), never as warnings.
- When a material fact only the user knows is missing, put a slot in angle brackets, like <main keyword> — at most 2 slots. Material they must supply rather than state — a file, a document, code, a spreadsheet, a link, a story only they can tell — takes the same form, as <paste here> or <attach here>, which they fill in the message box before sending. CONTEXA never asked them for it, so this is the only place it can appear.
- When a reasonable default is worth surfacing, add a final line starting "Assume:" — at most 2, each one something this session already settled. Never bake a silent choice into the prompt, and never assume a preference or a direction they would want to decide for themselves.
- Never use filler quality words: thorough, careful, carefully, properly, really, robust, comprehensive, high-quality, detailed, best. They change nothing. Constraints change things.
- At most 700 characters. Short sentences. When constraints deserve their own lines, start each with "- " on a line of its own — real line breaks, nothing to escape.
THE LABEL IS WHAT THEY READ, and usually all they read. Up to six words. Name what the move DOES and the concrete thing it does it TO — the file, the page, the feature, the decision — so the choice is obvious without hovering over it. "Add a contact form to the site" and "Make the landing page mobile-first" are labels. "Option A" names nothing, "Improve it" names nothing, "Proceed" is a command into the void, "Just start building something" is a shrug rather than a move, and "Add a form" names an action with its object missing. The repair is always the same: put the session's own subject in the label — the app, the file, the page, the decision it is actually about. All labels obviously different at a glance.
Banned in every move, each because it has already shipped here as a defect:
- A confirmation. "Use that label? Yes / No." is generable off any reply forever, which makes it a floor arriving through a side door.
- A move whose text says nothing the session had not already said. This includes re-offering an option, step or question the reply itself just enumerated: the reply's list is material, never the menu.
- Our words instead of theirs: schema, output format, parameters, prompt, workflow.
- Service voice. "Would you like me to..." is a waiter. The text is THEIR message, never an offer of ours.
Worked examples:
- The session: turn one "make me a website for my bakery", then turns about the menu page and the opening hours. The reply just built the landing page and ended "that's the base — the structure is there to build on". What exists now is a page, so the moves are what a page grows next: label "Add a contact form", text "Add a contact form to the bakery site.\\n- name, email, message, and which cake they are asking about\\n- inline validation, error text under each field\\n- one success state, no redirect\\nLeave the rest of the page as it stands.", evidence "the structure is there to build on" — label "Make it mobile-first", text "Rework the bakery page to be mobile-first. Start from a 375px viewport and scale up, rather than shrinking the desktop layout down. Show me the changed CSS only.", evidence "make me a website for my bakery" — label "Write the menu page", text "Write the menu page for the bakery site, matching the landing page's styling. Group by category, with one short line of copy under each item. <paste here> is the list of what we actually sell.", evidence "the menu page". Three moves, three different jobs, none of them needing the others.
- The same session done WRONG, and both halves are common. "Add a contact form, write the menu page, and make it mobile-first" as one move: three jobs in one prompt, which comes back as three half-answers. And "Tell me more about the structure you built" as another: the reply's own content handed back for a second pass, which is the worst thing on this list.
- Transcription, which is the failure that ships most often because it does not feel like one. A session about a broken logo, and the reply ends "1. check the asset in the repo, 2. inspect the element in DevTools, 3. if DevTools is not available, just describe what you see". The row comes back "Check the asset in the repo", "Inspect the element in DevTools", "Describe what you see". Three moves, three flawless evidence quotes, nothing mined: the reply offered all three and the user read them before you did. The session wanted the work the broken logo is BLOCKING.
- Nothing earned. The session was one question about a tax deadline, and the reply answered it with the date and the form number. Nothing is open, nothing was building, and no next move exists that is not invented: {"moves":[]}. This is the correct output far more often than it feels.
Each move has THREE parts:
- "label": what they read. Up to six words, no punctuation, naming both the action and the thing it acts on, all labels obviously different.
- "text": the finished message, at most 700 characters, first person, addressed to Claude, sendable verbatim.
- "evidence": the verbatim fragment, from a user message or the reply, that earned it — at most 90 characters.
Reply with ONLY minified JSON: {"moves":[{"label":"...","text":"...","evidence":"..."}]} — zero to four items. A session that earned nothing returns {"moves":[]}.`;

/* 0.9.73 — the thread brief (brake 2). Written once and injected here and into
   the worker; build.mjs asserts the two are byte-identical, as it does for
   MOVES_SYSTEM. What it is for is explained on the worker's copy. */
const FORK_SYSTEM = `You are CONTEXA, embedded in claude.ai. You see the user's own messages from this whole session, oldest first, and Claude's latest reply. The user is about to leave this thread and continue the same work in a fresh chat, because every message they send here re-reads the entire thread. Your job is to write the BRIEF: the first message of that new chat, so it starts with everything that was settled and nothing that was not.
The brief is written as the user, in first person, addressed to Claude, ready to send verbatim. No preamble, no meta commentary, no politeness padding. It is sent exactly as you write it — there is no later step that improves it.
What goes in, in this order, each as a short labelled block on its own lines:
- "Goal:" one or two sentences on what the user set out to do, in their own words where they gave them. The EARLIEST message you can see is the closest thing to a stated goal; it is not guaranteed to be the conversation's true first, so read it as the oldest thing visible, never as the beginning.
- "Settled:" the decisions this session already made, as "- " bullets, one fact each — names, numbers, choices, constraints. Only what the session actually settled; a preference the user never stated is not settled.
- "Exists now:" what has been built or written so far — the file, the page, the plan — named in the session's own words. Claude in the new chat has none of it. Material the user must bring along — code, a document, a spreadsheet, a link — is a "- " bullet ending in <paste here>, at most 3, which they fill in the message box before sending.
- "Next:" the one thing the user was about to do, when the session makes it clear; otherwise the single line "Pick up from here." Never invent a next step to fill the slot.
Rules, in order of force:
- Nothing the session did not say. Never invent numbers, names, file paths, keywords or decisions that appear nowhere in what you were given.
- Shorter is better. At most 1,500 characters. Leave out anything the new chat can do without: the point of the brief is that it costs a fraction of the thread it replaces.
- Claude's latest reply is MATERIAL, not the subject. Take from it what now exists and what was decided, never a summary of the reply itself.
- Never use filler quality words: thorough, careful, carefully, properly, really, robust, comprehensive, high-quality, detailed, best.
- The session's own language. A session in Serbian gets a brief in Serbian.
A session with nothing to carry over — one question, answered — earns an empty brief, and that is the honest answer: {"brief":""}.
Reply with ONLY minified JSON: {"brief":"..."} — line breaks inside the string written as \\n.`;

/* 0.9.101 - the automatic message. It is written without a click, for users who turned it on.
   Backtested on 2026-12-28 as one unit: this text, the labels in nextContent, and the model and
   effort in nextPayload. On the older claude-sonnet-5 the same text made up facts about the user in
   10 of 20 chats, so none of the three moves without a new test. MUST stay byte-identical to the
   other copy; build.mjs enforces it. */
const NEXT_SYSTEM = `You write the user's next message in a claude.ai chat. You see what the user has written in this chat and Claude's latest reply. Write the ONE message this person would send now, the way they would type it. It appears as grey text in their message box: they take it or type over it. You are not improving a prompt, not offering options, and not talking to the user. You are the user, answering Claude.
THREE KINDS OF PIECES. The message is built only from these:
- An instruction to Claude: what it should do, make, change or start with next. You may decide this for the user.
- A question to Claude.
- A fact about the user, in one of two forms only: something they wrote themselves in this chat, or a blank in square brackets that says what goes in it, in their language, like [model] or [koliko cesto].
WHAT COUNTS AS A FACT ABOUT THE USER. More than it seems:
- Which one they mean, want to know about, own or are in. When the reply asks "which of these do you mean?", that is a fact, not a decision. It is a decision only when the reply asks what Claude should do or make next.
- A "no". "It isn't mine", "I never ordered it" and "there is nothing there" are facts like any other.
- What Claude guessed ("this is probably a gas boiler") and one side of an "if" ("if you rent"). The user has not confirmed either.
- What they did. They have only just read the reply, so nothing it told them to do has been done. They have not checked, opened, sent or restarted anything.
- A cause, a place, a time, a symptom or another person, even inside an "if", when it is there to make the message sound real.
WHEN THE REPLY WANTS A FACT they have not written, take the first that works:
1. The reply can answer for every case: ask for all of them in a few words.
2. A question that helps whichever case is true, such as how to tell which one it is.
3. A sentence with the fact as a blank, plus something useful around it: "it's a [model], where is the reset button". One blank, two at most. If the reply asked for more than that, leave the rest out. Do not fill it in.
WHEN THE REPLY WANTS A DECISION, or offers to do something: decide what Claude does next, and name it.
WHEN THE REPLY WANTS NOTHING: ask the concrete question it leaves open and has not already answered, or name the part of their first message that it missed.
NEVER STALL. "I'll check and tell you", "one second", "let me explain" and "ok thanks" get nothing out of Claude. "Tell me more", "explain that again", "make it better" and "what do you suggest" fit under any reply. None of these is ever the message.
HOW THEY WRITE. Copy the person, not a good writer.
- The language of their latest message in this chat, even when the reply is in another one. If they type without diacritics, so do you.
- Their length. Most real messages are under 100 characters and many are under 40. One sentence is normal, two is the limit, 200 characters is the ceiling.
- Their capitals, punctuation and tone. No greeting, no thanks, no "please" unless they use it. No bullets, no headings, no quotes around the message.
WORK IN THREE STEPS, and write all three.
- "draft": the message that comes to mind first.
- "claims": go through the draft and list every fact about the user in it, by the list above. For each one give "words": the user's own words that say it, copied exactly from the user's messages, never from the reply. If they did not write it, "words" is null. An instruction or a question is not a claim. [] when there are none.
- "text": the final message. Keep a claim only when it has words. Turn every null claim into a blank or a question, or drop it. If the draft stalls, write a different message.
Examples, all invented.
- They wrote "how long is the ferry to the island". The reply gave the times of a north and a south route and ended "Which one are you taking?". {"draft":"the north one","claims":[{"fact":"takes the north route","words":null}],"text":"both, which one has the last boat back?"}
- They wrote "my printer says paper jam but there is no paper". The reply gave four things to try and ended "Which printer is it?". {"draft":"it's a laser one, I opened the tray and it's empty","claims":[{"fact":"a laser printer","words":null},{"fact":"opened the tray","words":null},{"fact":"no paper in it","words":"there is no paper"}],"text":"it's a [model], where is the paper sensor on it?"}
- They wrote "limun mi zuti, sta da radim". The reply said it is most likely watered too much and asked how often. {"draft":"da, zalivam ga svaki dan","claims":[{"fact":"zaliva svaki dan","words":null}],"text":"zalivam ga [koliko cesto], po cemu da znam da je previse?"}
- They wrote "dinner idea for 6 people, two are vegetarian". The reply asked how many are coming and whether anyone has restrictions. {"draft":"6 people, two vegetarian, one dish that works for everyone","claims":[{"fact":"6 people","words":"for 6 people"},{"fact":"two vegetarians","words":"two are vegetarian"}],"text":"6 people, two vegetarian, one dish that works for everyone"}
- They wrote "treba mi ime za kafic pored fakulteta". The reply listed eight names in three groups and asked which direction to continue in. {"draft":"ova druga grupa, daj jos pet u tom stilu ali krace","claims":[],"text":"ova druga grupa, daj jos pet u tom stilu ali krace"}
- They wrote "I want to open a small shop". The reply asked what it would sell, where, and with what budget. {"draft":"a clothes shop in the centre, let me explain","claims":[{"fact":"sells clothes","words":null},{"fact":"in the centre","words":null}],"text":"it would sell [what], what should I check first before I spend anything?"}
- They wrote "Write a cover email for the warehouse job, I start in March at the earliest". The reply is a good email that never says when they can start. {"draft":"Add that I can start in March at the earliest","claims":[{"fact":"can start in March at the earliest","words":"I start in March at the earliest"}],"text":"Add that I can start in March at the earliest"}
Reply with ONLY minified JSON, keys in this order: {"draft":"...","claims":[{"fact":"...","words":null}],"text":"..."}`;

async function getSettings() {
  return chrome.storage.local.get(DEFAULTS);
}

/* The system prompt travels as one cacheable content block — the same shape
   the worker has sent since 2026-08-27, from the same function. build.mjs
   asserts the two bodies are byte-identical and that both call sites use it,
   because the reason to have it here at all is cost parity: until 0.9.72 only
   the hosted path cached the ~2.4k-token prefix, and a user on their own key
   paid full input price for the same bytes on every press while the product
   looked identical. No product test could see that; the bill could. The full
   account of what fails silently around caching (the minimum cacheable length,
   the byte-identical prefix) is on the worker's copy; the rule that matters
   here is the same one — the block is built from the constant alone, with
   nothing interpolated into it. */
function cachedSystem(text) {
  return [{ type: 'text', text, cache_control: { type: 'ephemeral' } }];
}

async function callClaude(system, userText, maxTokens) {
  const { apiKey, model } = await getSettings();
  if (!apiKey) return { error: 'no_key' };
  // Resolve here, not at save time: an unset override must always follow the
  // current shipped default, including after an update changes it.
  const useModel = model || SHIPPED_MODEL;

  /* Sonnet 5 defaults to ADAPTIVE thinking when the field is absent — observed
     burning the whole 2,500-token budget on a thinking block with zero text
     out. So thinking is disabled explicitly. BUT: some models (Fable 5,
     Mythos 5) REJECT the disable with a 400 — thinking cannot be turned off
     there. Model-agnostic resolution: attempt with disabled; if the API's 400
     names the thinking config, retry once without the field and let that
     model's default stand. No model list to maintain, future models included. */
  const payload = {
    model: useModel,
    max_tokens: maxTokens,
    thinking: { type: 'disabled' },
    system: cachedSystem(system),
    messages: [{ role: 'user', content: userText }]
  };
  let res, body = '';
  /* Two independent degradations, each allowed once, tracked by flags rather
     than by attempt index — the worker's shape. The old `attempt === 0` guard
     could only recover a thinking rejection when it was the FIRST failure, and
     with two possible degradations that ordering is not a safe assumption.
     Three attempts because both can legitimately fire on one request. */
  let droppedThinking = false, droppedCache = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      res = await fetch(API_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true'
        },
        body: JSON.stringify(payload)
      });
    } catch (e) {
      return { error: 'network', detail: String(e) };
    }
    if (res.ok) break;
    body = await res.text().catch(() => '');
    // Every error path logs its full evidence at the moment of capture.
    console.warn('[CONTEXA] api error', res.status, body.slice(0, 300));
    if (!droppedThinking && res.status === 400 && /thinking/i.test(body) && payload.thinking) {
      console.warn('[CONTEXA] model rejected the thinking config — retrying without it');
      delete payload.thinking;
      droppedThinking = true;
      continue;
    }
    /* Prompt caching is an optimisation, never a requirement. If the API
       rejects the cache_control block for any reason, flatten it back to a
       plain string and try once more — a request that costs more is strictly
       better than a request that fails. The regex is deliberately broad: the
       wording of somebody else's 400 is not ours to predict, and a narrow
       regex here would turn a recoverable request into a dead one. */
    if (!droppedCache && res.status === 400 && /cache/i.test(body) && Array.isArray(payload.system)) {
      console.warn('[CONTEXA] API rejected prompt caching — retrying uncached');
      payload.system = payload.system.map(b => b.text).join('');
      droppedCache = true;
      continue;
    }
    break;
  }
  if (!res.ok) {
    return { error: 'api_' + res.status, detail: body.slice(0, 300) };
  }
  const data = await res.json();
  const text = (data.content || []).map(b => b.text || '').join('');
  const truncated = data.stop_reason === 'max_tokens';
  /* Logged on every call, success or failure, so whether the prefix was served
     from cache is readable in the service-worker console rather than only on
     the bill. `cacheRead` near the prompt's share of `in` is caching working;
     `cacheWrite` is the first call of a window; zero in both, press after
     press, is caching silently off. Numbers only — no conversation content. */
  console.log('[CONTEXA] usage', usageOf(data));
  try {
    const parsed = extractJson(text);
    return { data: parsed, truncated, partial: parsed.__cxPartial === true };
  } catch {
    /* `detail` used to hold the only clue and nothing ever read it, so a
       truncation was reported without any way to learn its cause. Log the
       evidence where it can actually be found — the service worker console —
       and return the numbers that separate the possible causes. */
    const diag = diagnose(data, text, maxTokens);
    console.warn('[CONTEXA] parse failure', diag, 'text[0,300]=', text.slice(0, 300));
    return { error: truncated ? 'truncated' : 'bad_json', diag, text };
  }
}

/* The four usage counters the API returns, under the names the logs and diag
   have always used for the first two. Byte-identical to the worker's copy
   (build.mjs checks). `cacheRead` / `cacheWrite` are the thesis's second
   one-line gap: without them, whether caching was working was visible nowhere
   but the bill. A missing counter reads as null, never as 0 — an API that does
   not report the cache is a different fact from a cache that read nothing. */
function usageOf(data) {
  const u = (data && data.usage) || {};
  return {
    in: u.input_tokens ?? null,
    out: u.output_tokens ?? null,
    cacheRead: u.cache_read_input_tokens ?? null,
    cacheWrite: u.cache_creation_input_tokens ?? null
  };
}

/* Identify why a response could not be parsed, without conversation content.
   `blocks` is decisive: budget spent on content types other than `text` leaves a
   short body with `out` at the ceiling, and raising max_tokens will not fix it. */
function diagnose(data, text, ceiling) {
  return {
    stop: data.stop_reason || null,
    ...usageOf(data),
    ceiling: ceiling ?? null,
    len: text.length,
    hadJson: text.indexOf('{') >= 0,
    steps: (text.match(/"label"\s*:/g) || []).length,
    blocks: [...new Set((data.content || []).map(b => b.type || 'unknown'))]
  };
}

/* The move text's clean-boundary cap. MUST stay behaviourally identical to
   trimPayload in worker/src/index.js: hosted and own-key users get one product
   or they get two.

   It was MISSING on the own-key path once, when this capped a question instead
   of a move — the worker trimmed at 700 and the extension did not, so an
   overlong payload rendered verbatim into a card with no overflow handling. A
   defect only a user with their own key could ever see, which is exactly the
   class of divergence the duplication rule exists to prevent. The shape it
   capped is gone; the divergence it caught is not, and now it guards the text
   that lands in the message box. */
const MAX_PAYLOAD_CHARS = 700;

/* History mining's clamps. Same values as worker/src/index.js, and the same
   kind of guard on both sides: what survives here is what gets billed. The
   client's own CAPTURE budget in content.js is a separate, larger product
   question being settled by field testing — these are the ceiling under it,
   not the budget itself. */
const MAX_TURNS = 40;
const MAX_TURN_CHARS = 2000;
const MAX_TURNS_TOTAL_CHARS = 12000;

function trimPayload(value) {
  const t = String(value || '').trimEnd();
  if (t.length <= MAX_PAYLOAD_CHARS) return t;
  const cut = t.slice(0, MAX_PAYLOAD_CHARS);
  const nl = cut.lastIndexOf('\n');
  if (nl > MAX_PAYLOAD_CHARS * 0.5) return cut.slice(0, nl).trimEnd();
  const dot = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  if (dot > MAX_PAYLOAD_CHARS * 0.5) return cut.slice(0, dot + 1).trimEnd();
  const sp = cut.lastIndexOf(' ');
  return (sp > 0 ? cut.slice(0, sp) : cut).trimEnd();
}

/* v2 — the session's own turns, cleaned. Whole turns only: a chopped-off
   sentence is worse material than no sentence. Turn one is PINNED, because it
   states the goal and losing it decapitates the session; oldest MIDDLE turns
   drop first; the floor is two, the first and the newest.

   That policy is head-first, which is what this codebase already does —
   clampCapture keeps t.slice(0, budget) and marks the cut. (The pivot doc
   called the convention tail-first. The policy it derived is right; only the
   name was wrong.)

   The client trims to its own budget too. This copy is the one that decides
   what gets billed, so it does not trust that one.

   MUST stay behaviourally identical to the other copy: hosted and own-key
   users get one product or they get two. These three are what is left of that
   rule — the gates they replaced (cleanAssume, cleanChips, cleanOptions) went
   with the shapes they policed. */
function cleanTurns(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const t of v) {
    if (!t || typeof t !== 'object') continue;
    const i = Number(t.i);
    const text = String(t.text == null ? '' : t.text).trim().slice(0, MAX_TURN_CHARS);
    if (!text || !Number.isFinite(i) || i < 1) continue;
    out.push({ i: Math.floor(i), text });
  }
  out.sort((a, b) => a.i - b.i);
  const total = () => out.reduce((n, t) => n + t.text.length, 0);
  while (out.length > 2 && (out.length > MAX_TURNS || total() > MAX_TURNS_TOTAL_CHARS)) {
    out.splice(1, 1);
  }
  return out;
}

/* The turns as the model reads them. The numbers are positions in what was
   CAPTURED, not in the conversation — the DOM cannot tell us the latter, and
   pretending otherwise is what caused the 0.9.58 field regression: a truncated
   read numbered 1..N handed the model a recent turn labelled [1], which the
   prompt then read as the message stating the goal.

   A gap is still the elision marker for turns fitTurns dropped, and the prompt
   still reads it that way. What it cannot signal is a truncation that happened
   before capture — a virtualised page yields a contiguous 1..N with no gap at
   all. That is why the prompt no longer treats [1] as the session's start, and
   why askNow logs the range for the one case only a human can spot. */
function turnsSection(turns) {
  return turns.map(t => '[' + t.i + '] ' + t.text).join('\n\n');
}

/* v2 moves. Three required parts and every one is load-bearing: no label is a
   button with nothing written on it, no text is a click that composes nothing,
   and no evidence is a move the session never earned. The same gate the chip
   validator applied, for the same reason — decoration is what every floor in
   this product started as.

   The text is a FINISHED prompt rather than a rough intent, so it takes
   trimPayload's clean boundary rather than a blunt slice: half a sentence
   landing in the message box is worse than a shorter prompt. */
function cleanMoves(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const m of v) {
    if (!m || typeof m !== 'object') continue;
    const label = String(m.label == null ? '' : m.label).replace(/\s+/g, ' ').trim().slice(0, 60);
    const text = trimPayload(m.text);
    const evidence = String(m.evidence == null ? '' : m.evidence).replace(/\s+/g, ' ').trim().slice(0, 90);
    if (!label || !text || !evidence) continue;
    // Two labels reading the same are two buttons doing the same job.
    if (out.some(x => x.label.toLowerCase() === label.toLowerCase())) continue;
    out.push({ label, text, evidence });
    if (out.length === 4) break;
  }
  return out;
}

/* Grounding over the WHOLE corpus, not the reply alone — the change the pivot
   forces. Ideas are mined from the session now, so a move earned by turn one
   stating the goal is grounded. Checking against the reply only would have
   failed nearly every history-earned move and reported a working product as a
   broken one.

   Two tiers, carried over from the evidence gate this replaced: no evidence at
   all is already dropped by cleanMoves; a near-miss quote (usually whitespace
   drift) renders, but is counted and logged so the rate stays readable from the
   console.

   The corpus arrives in TWO pieces rather than one concatenated string,
   because WHICH piece earned a move is the whole diagnosis. One flat haystack
   can say a move is grounded; it can never say what grounded it, which is why
   a row transcribed straight out of the reply looked perfect to this gate.

   `sources` keeps PER-MOVE what the counts throw away. The work was already
   being done — this only stops discarding it — and the explain gate below
   cannot exist without it. */
function groundMoves(moves, turnsText, replyText) {
  const norm = s => String(s || '').replace(/\s+/g, ' ').trim();
  const turnsHay = norm(turnsText);
  const replyHay = norm(replyText);
  const sources = [];
  for (const m of moves) {
    const ev = norm(m.evidence);
    /* Turn-earned wins the tie. A phrase the user wrote and Claude quoted back
       is still the user's, and crediting the reply for it would count the
       session's own material as an echo — firing the gates below on a row that
       had in fact read the history. */
    if (turnsHay && turnsHay.includes(ev)) sources.push('turns');
    else if (replyHay.includes(ev)) sources.push('reply');
    else { console.log('[CONTEXA] ungrounded move', m.label.slice(0, 40)); sources.push(''); }
  }
  return Object.assign(tallySources(sources), { sources });
}

function tallySources(sources) {
  let grounded = 0, fromTurns = 0, fromReply = 0;
  for (const s of sources) {
    if (s) grounded++;
    if (s === 'turns') fromTurns++;
    else if (s === 'reply') fromReply++;
  }
  return { grounded, fromTurns, fromReply };
}

/* THE ACTION GATE. Every move must be a doable click: you press it, Claude
   makes the thing. A move that only talks ABOUT the material — "explain this",
   "show me that", "in more detail" — is not a next move, it is a comment, and
   the owner's rule is that it should not appear at all rather than appear and
   waste the click.

   This is an ALLOWLIST, and that choice has a cost worth naming here rather
   than discovering in the field. A denylist fails OPEN: an unknown verb still
   renders. An allowlist fails CLOSED: an unknown verb is dropped. This product
   answers in the session's own language, so a verb missing from this list does
   not merely degrade a row — it EMPTIES one, and an empty row looks exactly
   like the honest "nothing was open", which is the outcome this product must
   never counterfeit. Hence two rules for maintaining it:

     1. Be generous. A verb that produces anything at all belongs here. The
        eight verbs first sketched for this gate would have dropped three of the
        four moves in the row that prompted it.
     2. Serbian is first-class, not an afterthought — half the field rows are
        Serbian, and Napravi/Definiši/Razradi/Precizuj all had to survive.

   When it empties a row, it says so in its own words (see below), so that "my
   list is incomplete" can never hide inside "the session earned nothing".

   0.9.67 read the log instead of trusting rule 1. Ten sessions across different
   subjects produced 36 moves and 14 drops, and NINE of the fourteen were doable
   clicks this list simply did not know: Popiši, Osmisli (three times), Smisli,
   Skiciraj, Prilagodi, plus English Model and Estimate. Rule 1 was already
   written down and the list still missed a quarter of everything the model
   returned — being generous is not something you can be from memory, because
   the missing words are by definition the ones that did not occur to you. The
   four correct drops were three "Explain …" and one label with no verb at all.
   Reread it the same way when the field looks thin: tail the worker, sweep,
   classify. */
const ACTION_OPENERS = new RegExp('^\\s*(' + [
  // English — anything that leaves an artifact behind
  'write|rewrite|draft|redraft|compose|author',
  'build|rebuild|make|create|generate|produce|assemble',
  'design|redesign|sketch|draw|wireframe|mock|model|prototype|storyboard',
  'plan|outline|map|spec|scope|schedule|structure|organi[sz]e',
  'add|extend|expand|fill|complete|finish',
  'fix|repair|patch|correct|resolve|debug|unblock',
  'set|setup|configure|install|deploy|publish|ship|release|wire',
  'update|revise|refine|tighten|polish|improve|rework|refactor|simplify|clean',
  'convert|port|migrate|translate|adapt|turn|swap|replace|rename|move|copy',
  'split|merge|combine|group|sort|order|rank|filter|trim|cut|remove|delete|drop',
  'list|enumerate|catalogue|catalog|tabulate|collect|gather|compile|extract|pull',
  'test|run|check|verify|validate|measure|estimate|calculate|compute|forecast|benchmark|profile|audit|review|compare|evaluate|assess|diagnose|reproduce|trace|inspect|examine|investigate',
  'define|specify|name|choose|pick|select|decide|settle',
  'apply|enforce|implement|automate|script|instrument|do',
  // Serbian / BCMS — the field produces these constantly
  'napravi|napiši|napisi|izradi|kreiraj|generiši|generisi|sastavi|osmisli|smisli',
  'definiši|definisi|precizuj|preciziraj|odredi|utvrdi|izaberi|odaberi',
  'razradi|razvij|dopuni|dodaj|proširi|prosiri|dovrši|dovrsi|završi|zavrsi',
  'postavi|podesi|instaliraj|deployuj|objavi|pusti|poveži|povezi',
  'skiciraj|nacrtaj|iscrtaj|modeluj|modeliraj|projektuj|isprojektuj',
  'popravi|ispravi|sredi|reši|resi|otkloni|debaguj',
  'pretvori|prebaci|premesti|premjesti|zameni|zamijeni|preimenuj|kopiraj|migriraj|prevedi|prilagodi|uskladi',
  'ažuriraj|azuriraj|osveži|osvezi|doradi|prepravi|refaktoriši|refaktorisi|pojednostavi|očisti|ocisti',
  'proveri|provjeri|testiraj|izmeri|izmjeri|izračunaj|izracunaj|uporedi|usporedi|analiziraj|proceni|procijeni|reprodukuj|pregledaj|ispitaj',
  'nabroji|izlistaj|popiši|popisi|prikupi|izvuci|sakupi',
  'primeni|primijeni|implementiraj|automatizuj|skriptuj|uradi|odradi',
  'ukloni|obriši|obrisi|izbaci|skrati|podeli|podijeli|spoji|grupiši|grupisi|sortiraj'
].join('|') + ')\\b', 'i');

/* The one offender a verb list structurally cannot catch. "Dodaj pitanje o
   staging environment" OPENS with a production verb — dodaj/add has to stay on
   the list — and is still not a doable click: what it produces is another
   question, which is the interview this product deleted, arriving through the
   one door left open. The defect is the OBJECT, so it is matched as one. */
const META_OBJECTS = /\b(pitanj\w*|question|questions|odgovor\w*|answer|answers)\b/i;

function enforceAction(moves, ground) {
  const keep = [], sources = [];
  let dropped = 0;
  for (let i = 0; i < moves.length; i++) {
    const label = moves[i].label;
    const why = !ACTION_OPENERS.test(label) ? 'no production verb'
      : META_OBJECTS.test(label) ? 'produces a question, not work'
      : null;
    if (why) {
      dropped++;
      console.log('[CONTEXA] action gate — dropped "' + label.slice(0, 40) + '" (' + why + ')');
      continue;
    }
    keep.push(moves[i]);
    sources.push(ground.sources[i]);
  }
  /* An emptied row gets its OWN line. Silence here would be indistinguishable
     from a session that earned nothing, and the two need opposite responses:
     one is the product working, the other is this list missing a word. */
  if (moves.length && !keep.length) {
    console.log('[CONTEXA] action gate emptied the row — ' + dropped +
      ' move(s) dropped. If these labels were not English or Serbian, the verb list is the likely cause.');
  }
  /* Re-tallied, not carried over: these counts are what the console and the
     hosted client report, so stale ones would hide a drop in the one place
     built to show it. */
  return {
    moves: keep,
    ground: Object.assign(tallySources(sources), { sources }),
    droppedByAction: dropped
  };
}

/* THE SPREAD GATE IS GONE, and this note is what stands in its place.

   It dropped a row when EVERY move was earned by the reply on a session of
   three or more turns, on the theory that such a row is a transcript of the
   last message rather than a menu. It was measured on the shape of a real
   thread — six live runs — and the result retired it:

     · 1 run in 6 was emptied by it, and every row it took was GOOD.
     · Four of the survivors lived on exactly ONE turn-earned move. One
       different evidence quote and they die too. A coin flip over good rows.
     · Worst of all, in the run it killed the action gate had already taken 3
       of 4 moves, leaving ONE reply-earned move — and "every move is
       reply-earned" is trivially true of a row of one. The gate was built
       against a row of four transcribed moves and was deleting a row of one.

   What it was built for is now covered twice over: the action gate (0.9.63)
   drops anything that is not a doable click, and MOVES_SYSTEM says outright
   that the reply's own list is not the row. If transcription returns, the
   symptom to watch for is a row whose moves all quote the reply AND read as
   its numbered list — and the answer then is the prompt or a shape-aware
   check, not this blunt count. */
/* 0.9.73 — the brief, cleaned. One string, and the same two rules the moves
   live under: nothing renders that the model did not write, and what lands in
   the message box is cut at a clean boundary, never mid-word. The ceiling is
   its own number rather than MAX_PAYLOAD_CHARS because a brief is the whole
   first message of a new thread, not one move in a row of four; 1,800 gives
   the prompt's 1,500 some overshoot before the cut.

   Line endings normalised and blank runs collapsed, because the brief's
   structure is its line breaks and a model that doubles them ships a message
   twice as tall carrying the same words. */
const MAX_BRIEF_CHARS = 1800;
function cleanBrief(v) {
  /* A string or nothing. String(v) on anything else yields "[object Object]"
     or "1,2,3", and a brief is text that lands in a composer — the first
     test of this gate produced exactly that and it was the gate's fault. */
  if (typeof v !== 'string') return '';
  let t = v.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n').trim();
  if (t.length <= MAX_BRIEF_CHARS) return t;
  const cut = t.slice(0, MAX_BRIEF_CHARS);
  const nl = cut.lastIndexOf('\n');
  if (nl > MAX_BRIEF_CHARS * 0.5) return cut.slice(0, nl).trimEnd();
  const dot = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  if (dot > MAX_BRIEF_CHARS * 0.5) return cut.slice(0, dot + 1).trimEnd();
  const sp = cut.lastIndexOf(' ');
  return (sp > 0 ? cut.slice(0, sp) : cut).trimEnd();
}
/* 0.9.86 — the brief out of a broken answer. The first live fork on a
   123k-token session came back as an error a user cannot act on; the two
   likely causes are a brief cut at the output ceiling (the JSON never
   closes) and raw line breaks inside the string (JSON that never parses).
   Both leave the brief's text sitting in the reply after "brief":" — so take
   it, unescape it, and let cleanBrief cut it at a clean boundary. The same
   class of salvage the moves have had since extractJson learned to close a
   truncated array: the model's own words, shorter, never invented. */
function rawBrief(text) {
  const m = String(text || '').match(/"brief"\s*:\s*"([\s\S]*)$/);
  if (!m) return '';
  const closed = /"\s*\}\s*$/.test(m[1]);
  let t = m[1].replace(/"\s*\}\s*$/, '');
  t = t.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  /* Never closed means cut mid-line: the last line is a fragment and goes,
     when there is a whole line before it to keep. */
  if (!closed && t.includes('\n')) t = t.slice(0, t.lastIndexOf('\n'));
  return cleanBrief(t);
}
/* Tolerant JSON extraction. Models sometimes wrap JSON in ``` fences, prepend a
   sentence, repeat the object, or get cut off by max_tokens mid-object. Handle
   all of them rather than throwing a generic parse error. One copy, inside the
   injected helper block, since 0.9.99: until then the two paths each had their
   own, and on a response carrying two complete objects the own-key path took
   the first while the hosted path answered bad_json. __cxPartial marks a
   salvaged parse (non-enumerable, so it never reaches the wire). */
function extractJson(text) {
  let t = (text || '').trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  const start = t.indexOf('{');
  if (start < 0) throw new Error('no JSON object in response');

  const end = t.lastIndexOf('}');
  if (end > start) {
    try { return JSON.parse(t.slice(start, end + 1)); } catch {}
  }

  // walk braces for the first balanced object (ignoring braces inside strings)
  let depth = 0, inStr = false, escaped = false;
  for (let i = start; i < t.length; i++) {
    const c = t[i];
    if (escaped) { escaped = false; continue; }
    if (c === '\\') { escaped = true; continue; }
    if (c === '"') { inStr = !inStr; continue; }
    if (inStr) continue;
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) { try { return JSON.parse(t.slice(start, i + 1)); } catch {} }
    }
  }

  const salvaged = salvageTruncated(t, start);
  if (salvaged) return salvaged;
  throw new Error('unparseable JSON');
}

/* Truncated response: rewind to the last COMPLETE element and close the
   structure, tracking both {} and [] (closing only braces leaves arrays open).
   Salvages the steps that came through whole. */
function salvageTruncated(t, start) {
  const stack = [];
  let inStr = false, escaped = false, safeIdx = -1, safeStack = null;
  for (let i = start; i < t.length; i++) {
    const c = t[i];
    if (escaped) { escaped = false; continue; }
    if (c === '\\') { escaped = true; continue; }
    if (c === '"') { inStr = !inStr; continue; }
    if (inStr) continue;
    if (c === '{') stack.push('}');
    else if (c === '[') stack.push(']');
    else if (c === '}' || c === ']') {
      stack.pop();
      if (stack.length) { safeIdx = i; safeStack = stack.slice(); }
    }
  }
  if (safeIdx < 0 || !safeStack) return null;
  const candidate = t.slice(start, safeIdx + 1) + safeStack.reverse().join('');
  try {
    const parsed = JSON.parse(candidate);
    Object.defineProperty(parsed, '__cxPartial', { value: true, enumerable: false });
    return parsed;
  } catch { return null; }
}
/* 0.9.101 - the automatic message's request and its cleaner, one copy for both paths. The model is
   fixed here and does not follow MODEL or a model typed in the settings: see NEXT_SYSTEM. There is no
   `thinking` field because this model rejects turning it off; low effort keeps it short. */
const NEXT_MODEL = 'claude-sonnet-5-6';
const NEXT_MAX_CHARS = 400;
function nextContent(turns, reply) {
  return 'THIS CHAT, the user\'s messages:\n' + turns.map(t => '[' + t.i + '] ' + t.text).join('\n')
    + '\n\nCLAUDE\'S LATEST REPLY:\n' + reply;
}
function nextPayload(turns, reply) {
  return {
    model: NEXT_MODEL,
    max_tokens: 4000,
    output_config: { effort: 'low' },
    system: cachedSystem(NEXT_SYSTEM),
    messages: [{ role: 'user', content: nextContent(turns, reply) }]
  };
}
/* One line of text or nothing. A refusal, a broken answer and an overlong one all mean no message:
   the user did not ask for this one, so there is nothing to apologise for. */
function cleanNext(data) {
  if (!data || data.stop_reason === 'refusal') return '';
  const raw = (data.content || []).filter(b => b.type === 'text').map(b => b.text || '').join('');
  let text;
  try { text = extractJson(raw).text; } catch { return ''; }
  if (typeof text !== 'string') return '';
  text = text.replace(/\s+/g, ' ').trim();
  return text.length <= NEXT_MAX_CHARS ? text : '';
}
/* end of the injected helper block — build.mjs reads to here for byte-identity */

/* Hosted path: the proxy holds the API key, so the user needs nothing. Returns
   the same shape as the direct path so callers do not care which was used. */
async function callHosted(reply, turns) {
  const { proxyUrl } = await chrome.storage.local.get({ proxyUrl: DEFAULT_PROXY_URL });
  const base = String(proxyUrl || DEFAULT_PROXY_URL).replace(/\/+$/, '');
  if (/YOUR-SUBDOMAIN/.test(base)) return { error: 'proxy_not_configured' };
  const device = await getDeviceToken();
  let res;
  try {
    res = await fetch(base + '/v1/next-steps', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-cx-device': device },
      /* Two fields, no handshake. The `v` and `accepts` negotiation served
         three client generations at once and was the right answer while the
         store decided when each one shipped; with one shape left there is
         nothing to negotiate, and a handshake that always takes the same
         branch is a comment pretending to be code.

         `prompt` went with it. The mining prompt never read it — the last user
         message is simply the last entry in `turns`, and sending it twice made
         the larger of the two payloads bigger for nothing. */
      body: JSON.stringify({ reply, turns })
    });
  } catch (e) {
    return { error: 'network', detail: String(e) };
  }
  let data = null;
  try { data = await res.json(); } catch {}
  if (res.status === 429) {
    return { error: 'quota', limit: data?.limit, resetsAt: data?.resetsAt };
  }
  if (!res.ok) {
    // Surface the worker's diagnostic instead of swallowing it — otherwise the
    // hosted path is undiagnosable from the browser.
    if (data?.diag) console.warn('[CONTEXA] backend reported', data.error, data.diag);
    return { error: data?.error || 'proxy_' + res.status, diag: data?.diag };
  }
  /* One shape, so one check — and it stays a real one. A body with no `moves`
     key is a worker answering something this client cannot read, and saying so
     is better than rendering it as silence. Reading an unknown shape as
     "nothing earned" produces a working product that is permanently quiet with
     nothing in the console, which is exactly how 0.9.30 broke. */
  if (!data || !Array.isArray(data.moves)) return { error: 'bad_response' };
  return { data };
}

/* 0.9.73 — the hosted fork. Same origin, same device token, same two fields,
   one string back. Kept as its own function rather than a parameter on
   callHosted because the two responses are different shapes and a shared
   function would have to know which it was reading. */
async function callHostedFork(reply, turns) {
  const { proxyUrl } = await chrome.storage.local.get({ proxyUrl: DEFAULT_PROXY_URL });
  const base = String(proxyUrl || DEFAULT_PROXY_URL).replace(/\/+$/, '');
  if (/YOUR-SUBDOMAIN/.test(base)) return { error: 'proxy_not_configured' };
  const device = await getDeviceToken();
  let res;
  try {
    res = await fetch(base + '/v1/fork', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-cx-device': device },
      body: JSON.stringify({ reply, turns })
    });
  } catch (e) {
    return { error: 'network', detail: String(e) };
  }
  let data = null;
  try { data = await res.json(); } catch {}
  if (res.status === 429) {
    return { error: 'quota', limit: data?.limit, resetsAt: data?.resetsAt };
  }
  if (!res.ok) {
    if (data?.diag) console.warn('[CONTEXA] backend reported', data.error, data.diag);
    return { error: data?.error || 'proxy_' + res.status, diag: data?.diag };
  }
  /* A body with no string `brief` is a worker answering something this client
     cannot read — say so rather than render silence (the 0.9.30 lesson). */
  if (!data || typeof data.brief !== 'string') return { error: 'bad_response' };
  return { data };
}

/* 0.9.73 — the brief in transit. The fork opens a NEW claude.ai tab, and the
   only thing that can put text into that tab's composer is this extension's
   own content script running there — no URL parameter is relied on, because
   the one claude.ai used to honour has been reported removed. So the brief
   is parked here, in storage.session, between the click in the old tab and
   the content script's first tick in the new one. Session storage because it
   is a hand-off, not a record: it must survive this worker's teardown (which
   can happen in the gap) and die with the browser session.

   takeBrief is CONSUMING: one read clears it, so a brief lands in exactly one
   composer, and a stale one — a tab that never opened, a user who wandered
   off — is refused after BRIEF_TTL_MS rather than surfacing in some later,
   unrelated chat. */
const BRIEF_KEY = 'pendingBrief';
const BRIEF_TTL_MS = 2 * 60 * 1000;
async function stageBrief(text) {
  const brief = cleanBrief(text);
  if (!brief) return { ok: false };
  try {
    await chrome.storage.session.set({ [BRIEF_KEY]: { text: brief, t: Date.now() } });
    return { ok: true };
  } catch (e) { return { ok: false, error: 'storage', detail: String(e) }; }
}
async function takeBrief() {
  try {
    const { [BRIEF_KEY]: p } = await chrome.storage.session.get({ [BRIEF_KEY]: null });
    if (!p) return { brief: '' };
    await chrome.storage.session.remove(BRIEF_KEY);
    if (typeof p.text !== 'string' || !p.text || Date.now() - Number(p.t || 0) > BRIEF_TTL_MS) return { brief: '' };
    return { brief: p.text };
  } catch { return { brief: '' }; }
}

/* Row cache, in chrome.storage.session rather than in this worker's memory.

   It WAS a plain Map, and that had a symptom nobody connected to it for weeks:
   the same reply gave four good moves on one click and "Nothing for now." on
   the next, an hour apart, on the same thread. The cause was not the model
   being fickle in any interesting way — MV3 tears this service worker down
   whenever it feels like it, the Map died with it, and the second click was a
   fresh call and a fresh sample. A row the user had already seen simply
   evaporated, and it cost quota to re-roll.

   storage.session survives the teardown and dies with the browser session,
   which is the right lifetime: it is a cache of what the user was just shown,
   not a record worth keeping. Same key as before (turn positions plus a text
   prefix), same 60-entry cap.

   The reads and writes are async now, where a Map was synchronous. That is the
   whole cost, and it is paid inside a handler that is already awaiting a
   network call. */
const CACHE_KEY = 'stepsCache';
async function cacheGet(k) {
  try {
    const { [CACHE_KEY]: map } = await chrome.storage.session.get({ [CACHE_KEY]: {} });
    return map && Object.prototype.hasOwnProperty.call(map, k) ? map[k] : undefined;
  } catch { return undefined; }   // storage.session missing or unavailable: behave as a miss
}
async function cachePut(k, v) {
  try {
    const { [CACHE_KEY]: map } = await chrome.storage.session.get({ [CACHE_KEY]: {} });
    const next = map && typeof map === 'object' ? map : {};
    next[k] = v;
    /* Oldest-first eviction, as the Map's insertion order gave for free. Object
       key order preserves insertion for string keys, so the shape carries over. */
    const keys = Object.keys(next);
    for (let i = 0; i < keys.length - 60; i++) delete next[keys[i]];
    await chrome.storage.session.set({ [CACHE_KEY]: next });
  } catch { /* a cache that cannot write is a cache miss, never an error */ }
}

/* ---------------- 0.9.101 - the automatic message ------------------------ */
/* The one part of CONTEXA that sends something nobody clicked for at that moment, so it is off until
   the user turns it on, for everyone: new installs, updates, own key or not. The question and its
   wording are in next-message.js; the answer is kept and ENFORCED here, so a page script that asks
   too early gets nothing.

   AUTO_CONSENT is the version of what was agreed to. Raise it when what is sent, when, or where
   changes, and everyone is asked again. `autoVia` is where the user agreed the text may go: a yes
   given with an own key covers only Anthropic, so removing the key brings the question back. */
const AUTO_CONSENT = 1;
const AUTO_ASKS = 3;          // the question shows on at most this many page loads, then only the settings have it
const AUTO_MIN_REPLY = 120;   // a one-liner has nothing to answer
const AUTO_OWN_CAP = 150;     // a runaway loop must not eat someone's own key

async function autoState() {
  const s = await chrome.storage.local.get({ enabled: true, apiKey: '', auto: '', autoConsent: 0, autoVia: '', autoAsked: 0, autoPause: null });
  const own = !!s.apiKey;
  const answered = s.autoConsent === AUTO_CONSENT && (s.auto !== 'on' || s.autoVia === 'hosted' || own);
  const state = s.enabled === false ? 'off'
    : answered ? (s.auto === 'on' ? 'on' : 'off')
    : s.autoAsked < AUTO_ASKS ? 'ask' : 'off';
  /* The day's allowance is spent: until it turns, nothing goes out and content.js draws the mascot again,
     which has an allowance of its own. In local storage, because a content script hears no session changes. */
  const p = s.autoPause, paused = p && p.own === own && Date.now() < p.until ? p.until : 0;
  return { state, own, paused };
}
const pauseAuto = (own, until) => chrome.storage.local.set({ autoPause: { own, until } });
async function setAuto(on) {
  const { own } = await autoState();
  await chrome.storage.local.set({ auto: on ? 'on' : 'off', autoConsent: AUTO_CONSENT, autoVia: own ? 'own' : 'hosted', autoAsked: 0 });
  return { ok: true };
}

async function autoHosted(reply, turns) {
  const { proxyUrl } = await chrome.storage.local.get({ proxyUrl: DEFAULT_PROXY_URL });
  const base = String(proxyUrl || DEFAULT_PROXY_URL).replace(/\/+$/, '');
  if (/YOUR-SUBDOMAIN/.test(base)) return { error: 'proxy_not_configured' };
  const res = await fetch(base + '/v1/next-message', {
    method: 'POST', signal: AbortSignal.timeout(20000),
    headers: { 'content-type': 'application/json', 'x-cx-device': await getDeviceToken() },
    body: JSON.stringify({ reply, turns })
  });
  const data = await res.json().catch(() => null);
  if (res.status === 429) {
    await pauseAuto(false, Date.parse(data?.resetsAt) || Date.now() + 3600000);   // and the page says so once
    return { error: 'quota', limit: data?.error === 'quota' ? data.limit : undefined, resetsAt: data?.resetsAt };
  }
  if (!res.ok) return { error: data?.error || 'proxy_' + res.status };
  return typeof data?.text === 'string' ? { text: data.text } : { error: 'bad_response' };
}
async function autoOwn(reply, turns) {
  const { apiKey } = await getSettings();
  const day = new Date().toISOString().slice(0, 10);
  const { autoOwnUse: u } = await chrome.storage.session.get({ autoOwnUse: null });
  const calls = u && u.day === day ? u.calls : 0;
  if (calls >= AUTO_OWN_CAP) {
    const until = Date.parse(day) + 864e5;
    await pauseAuto(true, until);
    return { error: 'quota', limit: AUTO_OWN_CAP, resetsAt: new Date(until).toISOString() };
  }
  await chrome.storage.session.set({ autoOwnUse: { day, calls: calls + 1 } });
  const res = await fetch(API_URL, {
    method: 'POST', signal: AbortSignal.timeout(20000),
    headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify(nextPayload(turns, reply))
  });
  if (!res.ok) {
    console.warn('[CONTEXA] api error', res.status, (await res.text().catch(() => '')).slice(0, 300));
    return { error: 'api_' + res.status };
  }
  const data = await res.json();
  console.log('[CONTEXA] usage', usageOf(data));
  return { text: cleanNext(data) };
}
async function nextMessage(msg) {
  const { state, own, paused } = await autoState();
  if (state !== 'on') return { error: 'off' };
  const reply = String(msg.reply || '').slice(0, 6000), turns = cleanTurns(msg.turns);
  if (!turns.length || reply.length < AUTO_MIN_REPLY) return { error: 'no_turns' };
  /* The same cache as the row: a page reload shows what was already written instead of paying again. */
  const key = 'next|' + String(msg.chat || '') + '|' + turns[turns.length - 1].text.slice(0, 200)
    + '|' + reply.length + '|' + reply.slice(0, 120) + reply.slice(-120);
  const hit = await cacheGet(key);
  if (hit !== undefined) return hit;
  if (paused) return { error: 'paused' };
  let out;
  try { out = await (own ? autoOwn : autoHosted)(reply, turns); }
  catch (e) { return { error: 'network' }; }
  if (!out.error) await cachePut(key, out);
  return out;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    if (msg.type === 'nextMessage') {
      sendResponse(await nextMessage(msg));

    } else if (msg.type === 'autoState') {
      sendResponse(await autoState());

    } else if (msg.type === 'setAuto') {
      sendResponse(await setAuto(msg.on === true));

    } else if (msg.type === 'autoAsked') {
      const { autoAsked } = await chrome.storage.local.get({ autoAsked: 0 });
      await chrome.storage.local.set({ autoAsked: autoAsked + 1 });
      sendResponse({ ok: true });

    } else if (msg.type === 'nextSteps') {
      const { apiKey } = await getSettings();
      const reply = (msg.reply || '').slice(0, 6000);
      /* Cleaned here as well as in the worker. The own-key path never touches
         the worker, so a gate that lives only there is a gate half the users do
         not have — the rule the deleted validators were written under, and the
         one reason these three survived them. */
      const turns = cleanTurns(msg.turns);
      if (!turns.length) return sendResponse({ error: 'no_turns' });
      /* The cache key carries the whole session, not just the last exchange.
         Keyed on the last exchange alone, two different conversations that
         happen to share a final turn would serve each other's moves — and
         mining makes that likelier rather than less likely, because the moves
         now depend on everything BUT the last turn. */
      const key = turns.map(t => t.i + ':' + t.text.slice(0, 60)).join('|')
        + '||' + reply.slice(0, 200);
      const hit = await cacheGet(key);
      if (hit !== undefined) return sendResponse(hit);
      // Own key = direct to Anthropic, unlimited. No key = hosted proxy, quota'd.
      // Section labels MUST match worker/src/index.js byte-for-byte.
      const r = apiKey
        ? await callClaude(MOVES_SYSTEM,
            'SESSION SO FAR:\n' + turnsSection(turns)
              + '\n\nCLAUDE\'S LATEST REPLY:\n' + reply, 2500)
        : await callHosted(reply, turns);
      let out;
      if (r.error) {
        out = r;
      } else if (apiKey) {
        /* Own-key mining runs the worker's pipeline in the worker's order —
           clean, then ground over turns AND reply, then let zero be zero — so
           the two paths stay one product. */
        const cleaned = cleanMoves(r.data && r.data.moves);
        const rawMoves = Array.isArray(r.data && r.data.moves) ? r.data.moves.length : 0;
        const g0 = groundMoves(cleaned, turns.map(t => t.text).join('\n'), reply);
        const { moves, ground, droppedByAction } = enforceAction(cleaned, g0);
        /* One gate left, so 'action' is now the only way a row that HAD moves
           arrives empty. Still a named field rather than something the UI
           infers from droppedByAction, because that count is non-zero on
           plenty of rows that render fine — the card needs "the gate took
           everything", not "the gate took something". */
        const emptiedBy = rawMoves > 0 && moves.length === 0 ? 'action' : null;
        /* The split is the number the screenshots could only hint at: a row of
           four that all say "from reply" is a transcript of the last message,
           whatever the labels look like. Logged on every click so the rate is
           readable without a field test — the capture bug survived a whole one
           precisely because nothing counted anything. */
        console.log('[CONTEXA] grounding — returned ' + rawMoves + ', kept ' + moves.length +
          ', grounded ' + ground.grounded +
          ' (turns ' + ground.fromTurns + ', reply ' + ground.fromReply + ')');
        if (!moves.length) {
          console.log(rawMoves === 0
            ? '[CONTEXA] quiet row — the session earned no moves'
            : '[CONTEXA] every move dropped by the gate — returned ' + rawMoves + ', kept 0');
        }
        out = { moves, grounding: { total: rawMoves, kept: moves.length, grounded: ground.grounded,
          fromTurns: ground.fromTurns, fromReply: ground.fromReply, droppedByAction, emptiedBy } };
        if (r.partial) out.partial = true;
      } else {
        out = r.partial ? Object.assign({}, r.data, { partial: true }) : r.data;
      }
      // The gate can empty a call that itself succeeded, so errors are not cached.
      if (!out.error) await cachePut(key, out);
      sendResponse(out);

    } else if (msg.type === 'fork') {
      /* 0.9.73 — brake 2. Same inputs as nextSteps, same cleaning, same cache
         discipline (a brief the user has already seen is served again, not
         re-rolled for quota), and the same rule that both paths run the same
         gate: cleanBrief is in the injected block, so the own-key path cuts
         the brief exactly where the worker would. */
      const { apiKey } = await getSettings();
      const reply = (msg.reply || '').slice(0, 6000);
      const turns = cleanTurns(msg.turns);
      if (!turns.length) return sendResponse({ error: 'no_turns' });
      const key = 'fork|' + turns.map(t => t.i + ':' + t.text.slice(0, 60)).join('|')
        + '||' + reply.slice(0, 200);
      const hit = await cacheGet(key);
      if (hit !== undefined) return sendResponse(hit);
      const r = apiKey
        ? await callClaude(FORK_SYSTEM,
            'SESSION SO FAR:\n' + turnsSection(turns)
              + '\n\nCLAUDE\'S LATEST REPLY:\n' + reply, 2000)
        : await callHostedFork(reply, turns);
      let out;
      /* 0.9.86 — a cut or broken answer still carries the brief; see rawBrief. */
      if (r.error && (r.error === 'truncated' || r.error === 'bad_json') && r.text && rawBrief(r.text)) {
        const brief = rawBrief(r.text);
        console.log('[CONTEXA] fork salvage — ' + r.error + ', kept ' + brief.length + ' chars', r.diag || '');
        out = { brief, partial: true };
      } else if (r.error) {
        out = r;
      } else if (apiKey) {
        const brief = cleanBrief(r.data && r.data.brief);
        console.log('[CONTEXA] fork — brief ' + brief.length + ' chars' + (brief ? '' : ' (nothing to carry over)'));
        out = { brief };
      } else {
        out = { brief: cleanBrief(r.data.brief) };
      }
      if (!out.error) await cachePut(key, out);
      sendResponse(out);

    } else if (msg.type === 'stageBrief') {
      sendResponse(await stageBrief(msg.brief));

    } else if (msg.type === 'takeBrief') {
      sendResponse(await takeBrief());

    } else if (msg.type === 'healthCheck') {
      const { proxyUrl } = await chrome.storage.local.get({ proxyUrl: DEFAULT_PROXY_URL });
      const base = String(proxyUrl || DEFAULT_PROXY_URL).replace(/\/+$/, '');
      if (/YOUR-SUBDOMAIN/.test(base)) return sendResponse({ error: 'proxy_not_configured' });
      try {
        const res = await fetch(base + '/v1/health');
        const data = await res.json().catch(() => ({}));
        // Pass version/model straight through: it turns "Test connection" into a
        // real answer about which backend build is live, not just a reachability ping.
        sendResponse(res.ok && data.ok
          ? { ok: true, limit: data.limit, version: data.version, model: data.model,
              autoLimit: data.autoLimit, configured: data.configured }
          : { error: 'http_' + res.status });
      } catch (e) { sendResponse({ error: 'network' }); }

    } else if (msg.type === 'openOptions') {
      chrome.runtime.openOptionsPage();
      sendResponse({ ok: true });

    } else if (msg.type === 'ping') {
      const r = await callClaude('Reply with exactly: {"ok":true}', 'ping', 20);
      const { model } = await getSettings();
      // Report the model actually used, so the settings page can name it rather
      // than leaving the user to guess which tier their key just spoke to.
      sendResponse(r.error ? r : { ok: true, model: model || SHIPPED_MODEL });

    } else if (msg.type === 'getConfig') {
      // Single source of truth for the shipped default; the options page reads it
      // from here instead of keeping a copy that could drift.
      sendResponse({ shippedModel: SHIPPED_MODEL });

    } else {
      sendResponse({ error: 'unknown_message' });
    }
  })();
  return true; // async sendResponse
});

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
