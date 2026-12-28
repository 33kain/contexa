/* CONTEXA - the automatic message (0.9.101), on claude.ai's ordinary chats.
   After a reply, and when a chat is entered, it asks for the ONE message the user would send next and shows
   it in a bubble above the message box. Tab or a click puts it in the box, typing removes it, and nothing is
   ever sent to the chat. It works only after the user has said yes: until then the same bubble holds the
   question, and background.js refuses the request whatever this file does.

   The page is only read. The bubble is one fixed element outside the page's own tree, the composer is never
   touched, and the rounded box around it gets one attribute whose margin keeps a free strip for the bubble.
   The chat's text and the suggestions stay in memory; nothing here is stored. */
(() => {
  if (window.__contexaNext) return;
  window.__contexaNext = true;

  // the same claude.ai elements as in content.js (verified Dec 2026); when one of them changes, both files change
  const COMPOSER = ['div[contenteditable="true"].ProseMirror', 'div[contenteditable="true"].tiptap', 'div[contenteditable="true"][aria-label*="prompt" i]'];
  const RESPONSE = '.font-claude-response, [data-is-streaming] .standard-markdown';
  const USER = '[data-testid="user-message"]', LIVE = '[data-is-streaming="true"]';
  const ROOM = 'data-contexa-room';
  const POLICY_URL = 'https://github.com/33kain/contexa/blob/main/publishing/PRIVACY.md';

  /* ---- reading the page ---- */
  const rect = e => e.getBoundingClientRect();
  const composer = () => {
    for (const sel of COMPOSER) {
      const els = [...document.querySelectorAll(sel)].filter(e => rect(e).width > 120 && rect(e).height > 12);
      if (els.length) return els.sort((a, b) => rect(b).width - rect(a).width)[0];
    }
    return null;
  };
  const typed = c => (c.textContent || '').replace(/\u200b/g, '').trim();
  const BLOCK = new Set(['P', 'DIV', 'LI', 'UL', 'OL', 'PRE', 'BLOCKQUOTE', 'TABLE', 'TR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BR', 'HR']);
  const SKIP = 'button, svg, style, script, noscript, .sr-only, [data-testid^="tool-status"], [class*="artifact-block"]';
  function read(root) {
    let out = '';
    (function walk(n) {
      if (n.nodeType === 3) { out += n.nodeValue; return; }
      if (n.nodeType !== 1 || n.matches(SKIP)) return;
      if (n.tagName === 'LI') out += n.parentElement.tagName === 'OL' ? [...n.parentElement.children].indexOf(n) + (n.parentElement.start || 1) + '. ' : '- ';
      n.childNodes.forEach(walk);
      if (BLOCK.has(n.tagName)) out += '\n';
    })(root);
    return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  const lastUser = () => { const u = document.querySelectorAll(USER); return { n: u.length, text: u.length ? read(u[u.length - 1]) : '', el: u[u.length - 1] }; };
  // the text blocks after the last user message, outermost only: a reply that used a tool has more than one
  function replyBlocks() {
    const u = lastUser().el;
    return u ? [...document.querySelectorAll(RESPONSE)].filter(e => !e.parentElement.closest(RESPONSE) && (u.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING)) : [];
  }
  const lastReply = () => replyBlocks().map(read).filter(Boolean).join('\n');
  // what is sent: the limits are the backend's, with room for the mark that says a text was cut
  const clip = (t, n) => t.length > n ? t.slice(0, n - 6) + ' [...]' : t;
  function turnsNow() {
    const turns = [...document.querySelectorAll(USER)].map((e, i) => ({ i: i + 1, text: clip(read(e), 2000) })).filter(x => x.text);
    while (turns.length > 2 && (turns.length > 40 || turns.reduce((n, x) => n + x.text.length, 0) > 12000)) turns.splice(1, 1);
    return turns;
  }

  const alive = () => { try { return !!(chrome.runtime && chrome.runtime.id); } catch { return false; } };
  const send = m => { try { return chrome.runtime.sendMessage(m).catch(() => null); } catch { return Promise.resolve(null); } };
  let lastNote = '';
  const note = why => { if (why !== lastNote) { lastNote = why; console.log('[CONTEXA] next message:', why); } };   // reasons only, never chat text

  /* ---- the bubble ---- */
  const GAP = 10, BUTTONS = 44;   // BUTTONS: the row of small buttons under a reply
  const sheet = document.createElement('style'), host = document.createElement('div'), root = host.attachShadow({ mode: 'open' });
  host.id = 'contexa-next';
  host.style.cssText = 'position:fixed;z-index:20;display:none;width:fit-content;margin:0;padding:0;border:0';   // inline: the page's own rules win over :host
  root.innerHTML = `<style>
#b{position:relative;box-sizing:border-box;border-radius:16px;border:1px solid var(--line);background:var(--bg);color:var(--fg);box-shadow:0 2px 10px #0002}
#in{max-height:min(60vh,340px);overflow-y:auto;border-radius:15px}
i{position:absolute;left:22px;bottom:-6px;width:10px;height:10px;background:var(--bg);border:solid var(--line);border-width:0 1px 1px 0;transform:rotate(45deg)}
button,a{font:inherit;color:inherit}
.take{display:block;width:100%;margin:0;padding:10px 14px;border:0;background:none;text-align:left;cursor:pointer;white-space:pre-wrap;overflow-wrap:anywhere}
kbd{display:inline-block;margin-left:8px;padding:0 6px;border:1px solid var(--line);border-radius:5px;font:11px/16px system-ui,sans-serif;opacity:.7;white-space:nowrap}
@media (hover:none){kbd{display:none}}
.card{padding:12px 16px 14px;max-width:560px}
.card b{display:block;font-weight:600}.card p{margin:4px 0 0;font-size:.87em;line-height:1.45;opacity:.85}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;margin-top:12px;font-size:.87em}
.row button{padding:6px 14px;border:1px solid var(--line);border-radius:9px;background:none;cursor:pointer}
.row button.yes{border-color:var(--fg);background:var(--fg);color:var(--bg);font-weight:600}
.row a{opacity:.8}
:focus-visible{outline:2px solid currentColor;outline-offset:2px}
</style><div id="b"><div id="in"></div><i></i></div>`;   // static markup only; everything below goes in as text
  const inside = root.getElementById('in');
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  host.addEventListener('mousedown', e => { if (shown && shown.kind === 'message') e.preventDefault(); });   // the cursor stays in the message box
  document.documentElement.append(sheet, host);

  let rowWas = 0;
  let shown = null;   // what the bubble holds: { kind: 'message' | 'ask' | 'notice', path, nodes, ... }
  const fill = {
    message: s => [el('button', { type: 'button', className: 'take', tabIndex: -1, title: 'CONTEXA: put this in the message box', onclick: () => take() }, el('span', { textContent: s.text }), el('kbd', { textContent: 'Tab' }))],
    ask: () => [el('div', { className: 'card' },
      el('b', { textContent: 'Should CONTEXA write your next message?' }),
      el('p', { textContent: 'It appears here after each reply and when you open a chat. To write it, CONTEXA sends your messages in that chat and Claude’s latest reply '
        + (own ? 'straight to Anthropic, on your own API key.' : 'to our server, which passes them to Anthropic. We don’t store them.') }),
      el('p', { textContent: 'You decide what goes into the chat: nothing is ever sent there for you.' }),
      el('div', { className: 'row' },
        el('button', { type: 'button', className: 'yes', textContent: 'Turn on', onclick: e => { if (e.isTrusted) answer(true); } }),
        el('button', { type: 'button', textContent: 'Not now', onclick: () => answer(false) }),
        el('a', { href: POLICY_URL, target: '_blank', rel: 'noopener', textContent: 'Privacy policy' })))],
    notice: s => [el('div', { className: 'card' }, el('p', { textContent: s.text }),
      el('div', { className: 'row' }, el('button', { type: 'button', textContent: 'Settings', onclick: () => { hide(); send({ type: 'openOptions' }); } }), el('button', { type: 'button', textContent: 'OK', onclick: () => hide() })))]
  };

  const solid = e => { const bg = getComputedStyle(e).backgroundColor, m = /rgba?\(([^)]+)\)/.exec(bg), p = m && m[1].split(/[ ,/]+/); return p ? p.length < 4 || parseFloat(p[3]) > 0.9 : !/transparent/.test(bg); };
  // the rounded box the user sees as "the field"; the text editor is only a part of it
  function frame(c) {
    for (let e = c.parentElement, i = 0; e && e !== document.body && i < 10; e = e.parentElement, i++)
      if (parseFloat(getComputedStyle(e).borderTopLeftRadius) >= 8 && solid(e)) return e;
    return c.closest('fieldset') || c;
  }
  const backdrop = e => { for (; e; e = e.parentElement) if (solid(e)) return getComputedStyle(e).backgroundColor; return 'Canvas'; };
  const scroller = e => { for (e = e && e.parentElement; e; e = e.parentElement) if (/auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight) return e; return document.scrollingElement; };
  function place(c) {
    const f = frame(c), cs = getComputedStyle(c), was = rect(f);
    if (!shown.nodes) inside.replaceChildren(...(shown.nodes = fill[shown.kind](shown)));
    host.style.font = cs.font; host.style.letterSpacing = cs.letterSpacing;
    host.style.setProperty('--fg', cs.color); host.style.setProperty('--bg', backdrop(f)); host.style.setProperty('--line', `color-mix(in srgb, ${cs.color} 28%, transparent)`);
    host.style.left = was.left + 'px'; host.style.maxWidth = was.width + 'px'; host.style.display = 'block';
    const h = Math.ceil(rect(host).height), css = `[${ROOM}]{margin-top:${h + 2 * GAP}px !important;transition:none !important}`;
    // content.js's own row (the thread's weight) can sit at the end of the same column, and can appear later
    const row = document.querySelector('[data-contexa]'), rowH = row ? Math.round(rect(row).height) : 0;
    if (!f.hasAttribute(ROOM) || sheet.textContent !== css || rowH !== rowWas) {
      rowWas = rowH;
      const end = replyBlocks().at(-1), edge = top => { const p = scroller(end); return Math.min(top, p === document.scrollingElement ? innerHeight : rect(p).bottom); };
      const inView = end && rect(end).bottom <= edge(was.top);
      document.querySelectorAll(`[${ROOM}]`).forEach(e => { if (e !== f) e.removeAttribute(ROOM); });
      sheet.textContent = css; f.setAttribute(ROOM, '');
      // if the end of the reply was in view, it stays in view above the bubble
      const over = inView ? Math.max(rect(end).bottom + BUTTONS, rowH ? rect(row).bottom : 0) - edge(rect(f).top - GAP - h) : 0;
      if (over > 0) scroller(end).scrollBy({ top: over, behavior: 'instant' });
    }
    host.style.left = rect(f).left + 'px'; host.style.top = rect(f).top - GAP - h + 'px';
  }
  // a new chat starts on /new (or in a project) and gets its /chat/ address while the reply is coming
  const sameChat = (from, to) => from === to || (!from.startsWith('/chat/') && to.startsWith('/chat/'));
  function paint() {
    if (!shown) return;
    if (!sameChat(shown.path, location.pathname)) return hide();
    const c = composer();
    if (c && typed(c)) { shown.typed = true; return hide(); }
    if (!c) { host.style.display = 'none'; return; }   // the page is rebuilding the composer, the next tick finds it
    place(c);
  }
  function hide() {
    if (shown) shown.nodes = null;
    shown = null; host.style.display = 'none'; sheet.textContent = ''; inside.replaceChildren();
    document.querySelectorAll(`[${ROOM}]`).forEach(e => e.removeAttribute(ROOM));
  }
  async function show(s) {
    s.path = location.pathname;
    if (shown) hide();
    shown = s; paint();
    for (let i = 0; i < 8 && shown === s && !seen(); i++) await new Promise(ok => setTimeout(ok, 200));
    if (shown === s && seen()) return true;
    if (shown === s) hide();   // it cannot be seen: no empty strip above the box
    return false;
  }
  // inside the window, with nothing of the page over it
  function seen() {
    if (!shown || host.style.display !== 'block' || !host.isConnected) return false;
    const r = rect(host);
    return r.width > 40 && r.height > 12 && r.top >= 0 && r.bottom <= innerHeight && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === host;
  }
  addEventListener('input', () => { if (shown) paint(); }, true);
  addEventListener('resize', () => { if (shown) paint(); });

  /* ---- taking the message ---- */
  function take() {
    const c = composer(), s = shown;
    if (!c || !s || s.kind !== 'message' || typed(c)) return;
    s.taken = true; hide();
    c.focus();
    getSelection().selectAllChildren(c);
    document.execCommand('insertText', false, s.text);   // the way content.js writes into the same editor
    setTimeout(() => {   // the first [blank] is selected, so typing fills it
      const box = composer(), w = box && document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      for (let n; w && (n = w.nextNode());) {
        const m = /\[[^\]]+\]/.exec(n.nodeValue);
        if (m) { getSelection().setBaseAndExtent(n, m.index, n, m.index + m[0].length); break; }
      }
    }, 60);
  }
  // Tab takes a message only from the empty message box; it never answers the question
  addEventListener('keydown', e => {
    if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.isComposing || !shown || shown.kind !== 'message') return;
    const c = composer(), a = document.activeElement;
    if (!c || host.style.display !== 'block' || typed(c) || !(a === document.body || c.contains(a))) return;
    e.preventDefault(); e.stopImmediatePropagation();
    take();
  }, true);

  /* ---- a reply has finished, or a chat was entered ----
     The text itself is watched, four times a second: data-is-streaming="true" helps when it is there, but the
     live site does not always set it. A turn starts when the last user message is what was just in the
     composer, when the flag says so, or when the reply keeps growing. A chat the user enters is asked about
     once per visit, when its text has settled and the tab is in view. */
  const QUIET = 1500, QUIET_MAX = 6000, QUIET_AFTER_FLAG = 400, MAX_CALLS = 4, MIN_REPLY = 120;
  const squash = t => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');   // letters and digits only
  const matches = (a, b) => { if (a.trim() === b.trim()) return !!a.trim(); a = squash(a); b = squash(b); return !!a && (a === b || (Math.min(a.length, b.length) >= 10 && (a.includes(b) || b.includes(a)))); };
  const made = new Map();   // suggestions of this page view, by message and reply: coming back to a chat asks nothing again
  /* entry: the chat just entered, until it has been asked about. calm: the last text that stood still, and
     where, because the address can change while the previous chat is still on the page. */
  let turn, cur, drafts, prev, entry, still, calm;
  function reset() {
    hide(); made.clear();
    turn = cur = entry = null; drafts = [];
    prev = { path: '', key: '', len: 0, grew: 0 }; calm = still = { path: '', head: '', since: 0 };
  }

  /* What the composer held, so that a sent message can be recognised. In memory only, never stored or
     sent. It runs before the user has answered too (the question waits for a reply), so the privacy
     policy says it. */
  function remember() {
    if (!clock) return;
    const c = composer(), t = c ? typed(c) : '';
    if (!t || t === drafts[0]) return;
    if (drafts[0] && (t.startsWith(drafts[0]) || drafts[0].startsWith(t))) drafts[0] = t; else drafts = [t, ...drafts].slice(0, 5);
  }
  addEventListener('keydown', e => { if (e.key === 'Enter') remember(); }, true);
  addEventListener('pointerdown', remember, true);
  addEventListener('input', remember, true);

  function start(u, visit) {
    if (visit) cur = null;
    else if (cur && (u.n !== cur.n || u.text !== cur.user)) { cur.gone = true; cur = null; }
    if (shown) hide();
    turn = { text: u.text, path: location.pathname, len: 0, at: Date.now(), quiet: QUIET, live: false, done: false, calls: 0, entry: visit || null };
  }

  function sample() {
    const path = location.pathname, now = Date.now(), u = lastUser(), key = u.n + ' ' + u.text, live = !!document.querySelector(LIVE);
    const blocks = replyBlocks(), len = blocks.reduce((n, e) => n + e.textContent.length, 0), head = u.text + '\n' + (blocks[0] ? blocks[0].textContent.slice(0, 200) : '');
    // by its text, not by the number of messages: a long chat takes old messages off the page and brings them back
    const mine = !!turn && sameChat(turn.path, path) && matches(u.text, turn.text);
    // entered: another /chat/ address, unless it is the one the user's own new chat has just been given
    if (path !== prev.path) entry = path.startsWith('/chat/') && !(mine && !turn.path.startsWith('/chat/')) ? { old: calm.path === path ? null : calm.head } : null;
    if (head !== still.head || path !== still.path) still = { path, head, since: now }; else if (now - still.since >= 1000) calm = still;
    if (mine) turn.path = path;
    const moved = key !== prev.key || path !== prev.path;
    const grew = moved || len < prev.len ? 0 : prev.grew + (len > prev.len);
    if (key !== prev.key && u.n && drafts.some(d => matches(d, u.text))) { drafts = []; entry = null; start(u); }
    else if (entry && u.n && head !== entry.old && !(mine && turn.entry === entry)) start(u, entry);
    else if (live && !mine) start(u);
    else if (grew >= 4 && !mine) start(u);
    else if (mine && turn.done && (live || len !== turn.len)) {
      // the reply goes on after a pause: wait longer each time, or every pause would be asked about.
      // One that got shorter is a retry, or the page took it away for a moment: no pause, no longer wait.
      turn.quiet = len < turn.len ? QUIET : Math.min(QUIET_MAX, turn.quiet * 2);
      turn.done = turn.live = false; turn.at = now; if (shown) hide();
    }
    prev = { path, key, len, grew };
    // a suggestion made before the chat had its /chat/ address must not follow into another chat
    if (cur && cur.path !== path) {
      if (mine) cur.path = path;
      else if (u.n && !cur.path.startsWith('/chat/')) { if (shown === cur) hide(); cur = null; }
    }
    remember();
    if (shown) paint();
    if (turn && !turn.done && !sameChat(turn.path, path)) turn = null;
    if (turn && !turn.done && matches(u.text, turn.text)) {
      turn.path = path; turn.text = u.text;
      if (live) { turn.live = true; turn.at = now; }
      if (len !== turn.len) { turn.len = len; turn.at = now; }
      if (!live && len && now - turn.at >= (turn.live && turn.quiet === QUIET ? QUIET_AFTER_FLAG : turn.quiet) && !(turn.entry && document.visibilityState !== 'visible')) {
        turn.done = true; entry = null; const c = composer(); if (!c || !typed(c)) drafts = [];   // the sent text must not match again when messages come and go
        finished(turn);
      }
    }
  }

  async function finished(t) {
    if (!/^\/(new|chat\/)/.test(location.pathname)) return;
    const u = lastUser(), c = composer(), reply = lastReply();
    if (!reply || !u.text) return note(reply ? 'no message of yours found' : 'no reply text found');
    if (reply.length < MIN_REPLY) return note('short reply');
    if (mode === 'ask') return c && !typed(c) ? offer() : undefined;
    // the page took the reply away for a moment and brought the same one back
    if (cur && cur.reply === reply && cur.shownOnce && !cur.taken && !cur.typed) { shown = cur; return paint(); }
    const key = u.text + '\n' + reply, old = made.get(key);
    if (old && sameChat(old.path, location.pathname)) {
      if (!old.text) { cur = old; return; }   // asked before the user left and came back, the answer is on its way
      if ((old.shownOnce || old.late) && !t.entry) return;
      if (c && typed(c)) return;
      cur = Object.assign(old, { gone: false, late: false, typed: false, taken: false });
      return present(old);
    }
    if (c && typed(c)) return note('the message box is not empty');
    if (t.calls++ >= MAX_CALLS) return note('asked enough about one reply');
    const s = cur = { kind: 'message', n: u.n, user: u.text, reply, path: location.pathname };
    made.set(key, s); if (made.size > 100) made.delete(made.keys().next().value);
    const r = await send({ type: 'nextMessage', chat: (/^\/chat\/([\w-]+)/.exec(location.pathname) || [])[1] || '', reply: clip(reply, 6000), turns: turnsNow() });
    if (!r || !r.text) {
      made.delete(key); const here = cur === s; if (here) cur = null;
      note(r ? r.error || 'nothing to suggest' : 'no answer from the extension');
      return here && r ? failed(r) : undefined;
    }
    s.text = r.text;
    if (cur !== s && !s.gone) return;   // the user left the chat, or a longer version of the reply was asked about; it stays in `made`
    const c2 = composer();
    if (s.gone || (c2 && typed(c2))) { s.late = true; if (cur === s) cur = null; return note('came too late'); }
    if (!turn || !turn.done || lastReply() !== reply || !sameChat(s.path, location.pathname)) { cur = null; return; }
    return present(s);
  }
  async function present(s) {
    if (await show(s)) { s.shownOnce = true; note('shown'); } else if (cur === s) cur = null;
  }

  /* ---- the question, and the two failures worth a sentence ---- */
  let mode = 'off', own = false, clock = null, asked = false;
  async function offer() {
    if (asked) return;
    asked = true;   // once per page view, whatever the user does with it
    if (await show({ kind: 'ask' })) send({ type: 'autoAsked' }); else asked = false;
  }
  function answer(on) { hide(); send({ type: 'setAuto', on }); }
  const told = new Set();
  function failed(r) {
    if (told.has(r.error)) return;
    const c = composer(); if (!c || typed(c)) return;
    let text = '';
    if (r.error === 'quota') {
      const t = new Date(r.resetsAt || NaN), at = isNaN(t) ? 'tomorrow' : 'at ' + t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      text = `That’s all ${r.limit ? r.limit + ' ' : ''}automatic messages for today. They come back ${at}. Until then, the yellow button is here when you want ideas.`;
    } else if (r.error === 'api_401') text = 'Anthropic did not accept your API key, so CONTEXA could not write your next message.';
    if (text) { told.add(r.error); show({ kind: 'notice', text }); }
  }

  function halt() { if (clock) clearInterval(clock); clock = null; }
  async function refresh() {
    const s = await send({ type: 'autoState' });
    if (!s) return;
    const change = s.state !== mode || s.own !== own;
    mode = s.state; own = s.own;
    if (!change) return;
    asked = false;   // a new question (the key was removed, so the text would go somewhere else)
    reset();   // turned on: the chat on screen counts as just entered, so its message comes right away
    if (mode === 'off') halt();
    else if (!clock) clock = setInterval(() => { if (alive()) sample(); else { hide(); halt(); } }, 250);
  }
  reset(); refresh();
  chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && (ch.auto || ch.autoConsent || ch.autoVia || ch.enabled || ch.apiKey)) refresh(); });
})();
