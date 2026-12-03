/* CONTEXA — content script for claude.ai.
   One job: when Claude finishes a reply, offer a trigger; if it is clicked,
   read the session's own prompts and offer up to four independent next moves,
   each already a finished message. Click one to load it into the composer.
   Nothing overlays the composer, and nothing is rendered unless it is real. If
   the DOM shape changes, the script goes quiet rather than breaking the page. */

(() => {
  if (window.__contexaLoaded) return;
  window.__contexaLoaded = true;

  let settings = { enabled: true, apiKey: '', model: 'claude-sonnet-5' };
  let composer = null;
  let replyObserver = null;
  let tickTimer = null;

  /* Chrome auto-updates extensions silently. When that happens, THIS script keeps
     running in the page but its link to the extension is severed — chrome.runtime.id
     goes undefined and every chrome.* call throws "Extension context invalidated".
     Detect it and tell the user to reload, rather than surfacing a raw error. */
  const contextAlive = () => {
    try { return !!(chrome.runtime && chrome.runtime.id); } catch { return false; }
  };
  /* Every phrasing Chrome uses when the extension side of a conversation dies —
     context torn down, no receiver, port closed, or (the one that slipped
     through in the field) "message CHANNEL closed", which is what an in-flight
     request reports when the extension is reloaded mid-generation. All of them
     mean the same thing to the user: the page's copy of CONTEXA is orphaned and
     a refresh reconnects it. A phrasing this regex misses renders as raw
     plumbing text, so it is pinned by a test with Chrome's exact strings. */
  const isStaleError = e =>
    /context invalidated|Receiving end does not exist|message (port|channel) (is )?closed/i.test(String(e || ''));

  // Once orphaned, stop the polling loop (it would throw every 900ms) but KEEP
  // the reply observer alive, otherwise the next reply renders nothing at all and
  // the user gets silence instead of being told to reload. Fully stand down only
  // after the notice has actually been delivered.
  let staleNotified = false;
  function standDown(keepObserver) {
    if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
    if (!keepObserver && replyObserver) { replyObserver.disconnect(); replyObserver = null; }
  }

  /* ---------------- claude.ai DOM (verified Oct 2026) --------------------- */
  // composer: div.ProseMirror.tiptap[contenteditable][aria-label="Write your prompt to Claude"]
  const SELECTORS = [
    'div[contenteditable="true"].ProseMirror',
    'div[contenteditable="true"].tiptap',
    'div[contenteditable="true"][aria-label*="prompt" i]',
    'fieldset div[contenteditable="true"]',
    'div[contenteditable="true"][aria-label]',
    'div[contenteditable="true"]'
  ];
  /* assistant reply body. Oct 2026: claude.ai dropped .font-claude-response
     for some users; the body is now .standard-markdown inside the streaming
     row. Both stay (the change rolls out gradually), and since the old body
     may hold the new one, readers that sum or list blocks keep only the
     outermost match (outerReplies). */
  const RESPONSE_SEL = '.font-claude-response, [data-is-streaming] .standard-markdown';
  const outerReplies = els => [...els].filter(el => !(el.parentElement && el.parentElement.closest(RESPONSE_SEL)));
  const STREAM_SEL = '[data-is-streaming]';      // wraps reply; "true" -> "false" when done
  const USER_MSG_SEL = '[data-testid="user-message"]';
  const ROW_SEL = '[class*="group/message-row"]'; // per-turn boundary

  const area = el => { const r = el.getBoundingClientRect(); return r.width * r.height; };
  const visible = el => {
    const r = el.getBoundingClientRect();
    return r.width > 120 && r.height > 12 && el.offsetParent !== null; // empty composer is ~20px
  };
  function findComposer() {
    for (const sel of SELECTORS) {
      const els = [...document.querySelectorAll(sel)].filter(visible);
      if (els.length) return els.sort((a, b) => area(b) - area(a))[0];
    }
    return null;
  }

  // claude.ai sets data-mode on <html>; it is authoritative (the page can be
  // light while the OS prefers dark), so only fall back when it is absent.
  const isDark = () => {
    const mode = document.documentElement.getAttribute('data-mode');
    if (mode === 'dark') return true;
    if (mode === 'light') return false;
    return document.documentElement.classList.contains('dark') ||
           window.matchMedia('(prefers-color-scheme: dark)').matches;
  };

  /* ---------------- styles (compact chips, Shadow DOM) -------------------- */
  const CSS = `
  :host{all:initial}
  *{box-sizing:border-box;margin:0;padding:0;
    font-family:ui-sans-serif,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
  /* 0.9.55 field round 1 — the accent is BRAND TEAL, not host coral. The spec
     said quiet-hat coral; the owner saw it live ("sve je narandžasto") and
     overruled: our new colour everywhere the accent goes. Coral #D97757 is
     claude.ai's send button — the design brief bans it outright. Light theme
     gets brand #15a594, dark gets the mascot's bright stop #2cc4ae.
     Field round 2 (same day) tried the FULL-BRAND card — pitch-black surface,
     teal frame, teal lettering, white on click — and the owner reverted it on
     sight: "mnogo napadno, moja greska." The quiet hat stands: surfaces and
     borders follow the host, teal stays an accent. Do not re-brand the card. */
  .wrap{--surface:#FFFFFF;--surface2:#FAF9F5;--text:#3D3929;--text2:#73726C;
    --border:#E8E6DE;--border2:#DEDCD1;--accent:#15a594;--accent-soft:#E0F2EF;
    --amber-bg:#F7F0DF;--amber-text:#8A6A1F;
    display:block;margin:8px 0 16px;max-width:680px;
    opacity:0;transform:translateY(4px);transition:opacity .28s ease,transform .28s ease}
  .wrap[data-theme="dark"]{--surface:#30302E;--surface2:#3A3A37;--text:#EDECE6;
    --text2:#A6A49B;--border:#3F3F3C;--border2:#4A4A46;--accent:#2cc4ae;--accent-soft:#274641;
    --amber-bg:#403823;--amber-text:#E0C382}
  .wrap.show{opacity:1;transform:none}
  .label{display:flex;align-items:center;gap:6px;font-size:9.5px;letter-spacing:.15em;
    text-transform:uppercase;color:var(--text2);margin-bottom:6px}
  /* 0.9.55 §2 — the ✦ rides the accent (brand teal since field round 1). The
     marker text stays quiet (label color); the marker as a whole is a
     documented structural discriminator against claude.ai's own question
     widget (Contaminant 2) and must remain. */
  .label b{color:var(--accent);font-weight:700;letter-spacing:.17em}
  .chips{display:flex;flex-wrap:wrap;gap:6px}
  .chip{display:inline-flex;align-items:center;background:var(--surface);
    border:1px solid var(--border2);border-radius:999px;padding:5px 12px;cursor:pointer;
    font-size:12px;line-height:1.35;color:var(--text);font-family:inherit;white-space:nowrap;
    max-width:100%;overflow:hidden;text-overflow:ellipsis;
    transition:border-color .14s,color .14s,transform .1s,background .14s}
  .chip:hover{border-color:var(--accent);color:var(--accent);background:var(--surface2);
    transform:translateY(-1px)}
  /* honest states — never fake output */
  .quiet{display:flex;align-items:flex-start;gap:8px;font-size:11.5px;color:var(--text2);
    max-width:520px;
    line-height:1.45;padding:7px 10px;border:1px dashed var(--border2);border-radius:8px;
    background:transparent}
  .quiet code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10.5px}
  .quiet .diag{display:inline-block;margin-top:2px;font-size:10.5px;opacity:.75}
  .quiet button{margin-left:auto;flex:none;border:1px solid var(--border2);background:transparent;
    color:var(--text2);border-radius:6px;padding:2px 8px;font-size:10px;letter-spacing:.06em;
    text-transform:uppercase;cursor:pointer;font-family:inherit}
  .quiet button:hover{color:var(--accent);border-color:var(--accent)}
  /* The zero notice. It borrows .quiet — the honest-degraded-state look shared
     by the quota and error cards: dashed, muted, nothing chip-like about it.
     What this rule adds is that it is INERT: no pointer events at all, so it
     cannot be clicked, focused by click, or given a hover state. There is no
     action here to offer, and an element that looks like it has one would be a
     floor. (No backticks in this comment, and none anywhere else in this
     literal — one would end the template early, and neither node --check nor a
     regex over the source can see that. It cost a debugging round once.) */
  .quiet.nothing{pointer-events:none;font-style:italic;display:inline-flex;
    padding:5px 10px;opacity:.85}
  /* Still used by the mascot trigger's own busy state, which is the one
     control left that can be mid-flight. */
  .chip.busy{border-style:dashed;color:var(--text2);cursor:default;
    animation:cxpulse 1.2s ease-in-out infinite}
  /* 0.9.73 — the cost line and the fork control (brakes 3 and 2). Rides the
     label row, pushed to the right, in the label's quiet colour with the
     label's tracking and casing undone: a number and a small button, not a
     second headline. The button is the one control this product added since
     the pencil chip went, and the reason is stated where it renders. */
  .ctxa-cost{margin-left:auto;display:inline-flex;align-items:center;gap:8px;
    letter-spacing:0;text-transform:none;font-size:11px;color:var(--text2)}
  .ctxa-cost button{border:1px solid var(--border2);background:transparent;color:var(--text2);
    border-radius:999px;padding:2px 9px;font-size:10px;letter-spacing:.06em;
    text-transform:uppercase;cursor:pointer;font-family:inherit;white-space:nowrap}
  .ctxa-cost button:hover{color:var(--accent);border-color:var(--accent)}
  .ctxa-cost button:disabled{cursor:default;border-style:dashed;color:var(--text2);
    animation:cxpulse 1.2s ease-in-out infinite}
  .brief{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;font-size:11.5px;
    color:var(--text2);line-height:1.45}
  /* 0.9.74 — a nudge is the same quiet line with no button, so it may run to two
     lines on a narrow card; right-aligned so it stays visually attached to the
     row's edge rather than drifting toward the wordmark. */
  .ctxa-cost.note{max-width:72%;text-align:right;line-height:1.35}
  /* 0.9.55 §1 — the mascot trigger. Everything under ctxa-mas-*; it shares no
     class with the pencil chip (criterion P's trigger half closes here) and no
     label (the comparison assertion keeps guarding the literals). */
  .ctxa-mas-slot{display:inline-flex;align-items:center;gap:8px}
  .ctxa-mas{background:none;border:none;padding:0;cursor:pointer;position:relative;
    display:inline-flex;line-height:0}
  /* field round 1 — owner: "bar 30% manja". The §1c constant stays verbatim at
     58×50; the render shrinks to 40×34.5 (−31%) here, in CSS. */
  .ctxa-mas svg{width:40px;height:34.5px;display:block}
  .ctxa-mas:disabled{cursor:default}
  .ctxa-mas:focus-visible{outline:2px solid var(--accent);outline-offset:3px;border-radius:12px}
  .ctxa-mas-bubble{position:absolute;bottom:100%;left:50%;
    transform:translateX(-50%) translateY(3px);
    margin-bottom:7px;background:var(--surface);color:var(--text);
    border:1px solid var(--border2);border-radius:999px;padding:4px 11px;
    font-size:11px;line-height:1.35;white-space:nowrap;opacity:0;transition:.2s;
    pointer-events:none;box-shadow:0 2px 8px rgba(0,0,0,.07)}
  /* round 2 — every gesture selector also answers to .ctxa-peek, the class
     the button toggles from its own mouseenter/focus (see renderTrigger):
     deterministic restart per entry, independent of :hover cascade quirks. */
  .ctxa-mas:hover .ctxa-mas-bubble,
  .ctxa-mas:focus-visible .ctxa-mas-bubble,
  .ctxa-mas.ctxa-peek .ctxa-mas-bubble{transform:translateX(-50%) translateY(0)}
  .ctxa-mas-bubble b{color:var(--accent);font-weight:700}
  .ctxa-mas:hover .ctxa-mas-bubble,
  .ctxa-mas:focus-visible .ctxa-mas-bubble,
  .ctxa-mas.ctxa-peek .ctxa-mas-bubble{opacity:1}
  /* ENTRANCE — once, when the trigger mounts after a completed reply */
  .ctxa-mas{animation:ctxa-popin .55s cubic-bezier(.3,1.2,.4,1);transform-origin:50% 100%}
  @keyframes ctxa-popin{0%{transform:scale(0)}62%{transform:scale(1.12,.86)}
                        82%{transform:scale(.95,1.06)}100%{transform:scale(1)}}
  /* IDLE — rare snappy wink + occasional glance; nothing else */
  .ctxa-mas-wink{animation:ctxa-winkIdle 6s infinite;transform-box:fill-box;transform-origin:center}
  @keyframes ctxa-winkIdle{0%,93%,100%{transform:scaleY(1)}94.5%,96.5%{transform:scaleY(.08)}}
  .ctxa-mas-pup{animation:ctxa-glance 8s ease-in-out infinite}
  @keyframes ctxa-glance{0%,72%,100%{transform:translateX(0)}80%,90%{transform:translateX(1.5px)}}
  /* HOVER / FOCUS — winks at you, hand to mouth, bubble whispers.
     Round 2 adds the .ctxa-peek route; keyframes stay §1d verbatim. */
  .ctxa-mas:hover .ctxa-mas-wink,
  .ctxa-mas:focus-visible .ctxa-mas-wink,
  .ctxa-mas.ctxa-peek .ctxa-mas-wink{animation:ctxa-winkOnce .4s ease}
  @keyframes ctxa-winkOnce{0%,100%{transform:scaleY(1)}35%,65%{transform:scaleY(.08)}}
  .ctxa-mas-whisp{opacity:0;transition:.2s}
  .ctxa-mas:hover .ctxa-mas-whisp,
  .ctxa-mas:focus-visible .ctxa-mas-whisp,
  .ctxa-mas.ctxa-peek .ctxa-mas-whisp{opacity:1}
  /* CLICK — small hop; then the existing flow runs unchanged */
  .ctxa-mas.ctxa-hop{animation:ctxa-hop .35s ease}
  @keyframes ctxa-hop{40%{transform:translateY(-8px)}}
  /* REDUCED MOTION — entrance becomes a fade, idle animations off */
  @media (prefers-reduced-motion:reduce){
    .ctxa-mas{animation:ctxa-fadein .3s ease}
    @keyframes ctxa-fadein{from{opacity:0}to{opacity:1}}
    .ctxa-mas-wink,.ctxa-mas-pup{animation:none}
  }
  /* 0.9.33 — collapse rather than fade. A transparent card still occupies its
     height, and the complaint was about reading space, not visibility.

     0.9.47 — two corrections. "visibility:hidden" because opacity and
     pointer-events do NOT remove an element from the tab order: clipped content
     stays focusable, so Tab could land on a button nobody can see — and focus
     inside the card makes busy() true, which forces the card open again. A
     hidden card that reappears when you tab past it is worse than one that
     never hid. The delay lets the fade finish before it becomes unreachable.

     And ".wrap" needs a real max-height to animate FROM: the base value was
     "none", "none -> 0" does not interpolate, so the height snapped shut while
     opacity spent .22s fading something already zero-tall. The CSS described a
     fold it never performed. 600px clears a four-option card on any screen and
     never clips, because the base rule sets no overflow. */
  .wrap.away{opacity:0;pointer-events:none;visibility:hidden;
    max-height:0;margin:0;overflow:hidden;transform:translateY(4px);
    transition:opacity .2s ease,transform .2s ease,max-height .22s ease,
      margin .22s ease,visibility 0s linear .2s}
  .wrap{max-height:600px;
    transition:opacity .22s ease,transform .22s ease,max-height .24s ease,
      margin .24s ease,visibility 0s linear 0s}
  /* 0.9.33 — touch. Confirmed working on Edge, Lemur, Mises and Quetta, where
     the desktop row heights were under the 44px minimum and the nav glyphs were
     roughly 14px of tappable area. */
  @media (pointer:coarse),(max-width:520px){
    .chip{padding:9px 14px;font-size:13px;min-height:40px}
  }
  /* The questions card. Its own classes, nothing shared with .chip (which
     truncates with an ellipsis and would cut an option mid-word), no "N of
     M", no numbered rows, no Skip — the marks of claude.ai's own question
     widget, which this card must never be mistaken for. */
  .ctxa-mas-slot:has(.qc){display:block;width:100%}
  .qc{display:block;max-width:560px;border:1px solid var(--border2);border-radius:12px;
    background:var(--surface);padding:8px 10px 10px}
  .qc-head{display:flex;align-items:center;gap:4px;margin-bottom:6px}
  .qc-q{flex:1;font-size:12.5px;font-weight:600;color:var(--text);letter-spacing:0;text-transform:none}
  .qc-ic{border:none;background:transparent;color:var(--text2);font-size:15px;line-height:1;
    padding:4px 7px;border-radius:6px;cursor:pointer;font-family:inherit}
  .qc-ic:hover{color:var(--accent)}
  .qc-lang{font-size:10px;letter-spacing:.08em;border:1px solid var(--border2);border-radius:999px;padding:3px 8px}
  .qc-tabs{display:flex;gap:4px;flex-wrap:wrap}
  .qc-tab{border:1px solid transparent;background:transparent;color:var(--text2);font:inherit;font-size:12.5px;
    font-weight:600;padding:3px 9px;border-radius:999px;cursor:pointer}
  .qc-tab[aria-pressed="true"]{border-color:var(--accent);color:var(--accent);background:var(--accent-soft)}
  .qc-tab:hover,.qc-tab:focus-visible{color:var(--accent);outline:none}
  .wp-new{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
  .qc-opts{display:flex;flex-wrap:wrap;gap:6px}
  .qc-opt{background:var(--surface2);border:1px solid var(--border2);border-radius:10px;padding:7px 11px;
    cursor:pointer;font-size:12px;line-height:1.3;color:var(--text);font-family:inherit;text-align:left;
    white-space:normal;transition:border-color .14s,color .14s}
  .qc-opt:hover,.qc-opt:focus-visible{border-color:var(--accent);color:var(--accent);outline:none}
  .qc-opt.wide{flex-basis:100%}
  .qc-hint,.qc-cap{font-size:11px;color:var(--text2);margin:0 0 6px;line-height:1.4}
  .qc-quote{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--text2);
    background:var(--accent-soft);border-radius:8px;padding:3px 4px 3px 8px;margin-bottom:6px}
  .qc-quote span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .qc-ref{display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin-bottom:6px;font-size:11px;color:var(--text2)}
  .qc-num{min-width:28px;border:1px solid var(--border2);background:transparent;color:var(--text2);
    border-radius:999px;padding:2px 8px;font-size:11px;cursor:pointer;font-family:inherit}
  .qc-num[aria-pressed="true"]{border-color:var(--accent);color:var(--accent);background:var(--accent-soft)}
  .qc-done{font-size:11.5px;color:var(--text2);line-height:1.4;max-width:420px;margin-left:4px}
  .ctxa-mas-label{display:none}
  @media (hover:none){
    .ctxa-mas-label{display:inline-block;align-self:center;margin-left:6px;line-height:1.2;
      font-size:12px;color:var(--text2)}
  }
  @media (pointer:coarse),(max-width:520px){
    .qc-opts.grid{display:grid;grid-template-columns:1fr 1fr}
    .qc-opts.grid .qc-opt.wide{grid-column:1 / -1}
    .qc-opt{min-height:44px;font-size:13px;padding:9px 12px}
    .qc-num{min-height:36px;min-width:36px;font-size:12px}
    .qc-ic{min-width:40px;min-height:40px}
    .qc-tab{min-height:40px;font-size:13px}
  }
  @keyframes cxpulse{0%,100%{opacity:.55}50%{opacity:1}}`;

  const esc = s => { const d = document.createElement('div'); d.textContent = s || ''; return d.innerHTML; };

  /* ---------------- capture ------------------------------------------------ */
  /* What we send to the suggestion model used to be raw textContent, which has
     two defects. Block elements contribute no line break, so adjacent paragraphs
     arrived glued together ("…end of one.Start of next") — degraded input on
     every conversation. And code blocks shipped whole: on a code-heavy reply the
     entire 6,000-char budget filled with raw code, which is exactly the material
     the model then echoed back into oversized steps until it hit the token
     ceiling (measured: three ceiling-hits in one code-heavy conversation, zero
     elsewhere). Walk the DOM instead: real line breaks at block boundaries, code
     collapsed to its first lines — signatures survive as anchors ("fix
     trimPayload") while the bulk stays out — and UI chrome (copy buttons,
     language labels) skipped. Suggestions operate on the shape of the
     conversation, not on every line of code in it. */
  const BLOCK_TAGS = new Set(['P', 'DIV', 'LI', 'UL', 'OL', 'PRE', 'BLOCKQUOTE',
    'TABLE', 'TR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BR', 'HR']);
  const SKIP_TAGS = new Set(['BUTTON', 'SVG', 'STYLE', 'SCRIPT', 'NOSCRIPT']);
  /* 0.9.32 — tag-based skipping cannot catch text that is VISUALLY HIDDEN but
     present in the DOM. claude.ai renders a screen-reader duplicate of the
     thinking header in a span.sr-only that sits OUTSIDE the tool-status button,
     so the visible copy was skipped correctly and the invisible one shipped on
     every reply carrying a thinking block. The principle: capture what the
     reader sees. Anything hidden from them that duplicates what they see is
     cost with no information, and worse, it is QUOTABLE — a chip grounded in
     'Thought for 8s' passes the evidence gate while meaning nothing.
     Found by DOM position, not by string matching: three separate string-based
     detectors this session mistook prose ABOUT chrome for the chrome itself. */
  const SKIP_SEL = '.sr-only, [data-testid^="tool-status"], [class*="artifact-block"]';
  const skipEl = n => SKIP_TAGS.has((n.tagName || '').toUpperCase())
    || (typeof n.matches === 'function' && n.matches(SKIP_SEL));
  const CODE_KEEP_LINES = 2;

  function textSkippingChrome(node) {
    let s = '';
    (function w(n) {
      if (n.nodeType === 3) { s += n.nodeValue; return; }
      if (n.nodeType !== 1 || skipEl(n)) return;
      for (const c of n.childNodes) w(c);
    })(node);
    return s;
  }

  function summarizeCode(text) {
    const lines = text.replace(/^\n+|\n+$/g, '').split('\n');
    // Only collapse when it actually saves something; a 3-line snippet is cheaper
    // shipped whole than replaced by two lines plus a marker.
    if (lines.length <= CODE_KEEP_LINES + 1) return lines.join('\n');
    return lines.slice(0, CODE_KEEP_LINES).join('\n')
      + '\n[+' + (lines.length - CODE_KEEP_LINES) + ' more lines of code]';
  }

  function captureText(root) {
    let out = '';
    (function walk(node) {
      if (node.nodeType === 3) { out += node.nodeValue; return; }
      if (node.nodeType !== 1) return;
      const tag = (node.tagName || '').toUpperCase();
      if (skipEl(node)) return;
      if (tag === 'PRE') { out += summarizeCode(textSkippingChrome(node)) + '\n'; return; }
      for (const child of node.childNodes) walk(child);
      if (BLOCK_TAGS.has(tag)) out += '\n';
    })(root);
    return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  /* SPEC §3.2 — the viewport marker. The suggestion model cannot distinguish
     this clamp from a truncated reply, and its correct response to perceived
     truncation is to requisition the missing text — producing confident chips
     about a defect that does not exist (observed in the field). Mark the edge
     explicitly. Trim THEN append, never append then slice: the worker
     independently slices at 6,000 chars, and a marker riding on top of a
     6,000-char payload would be eaten by that slice, leaving a bare cut again.
     Total output including the marker never exceeds CAPTURE_WINDOW. */
  const CAPTURE_WINDOW = 6000;
  const CAPTURE_MARKER = '\n[capture window ends here — the reply continues beyond this point]';
  const CONTENT_BUDGET = CAPTURE_WINDOW - CAPTURE_MARKER.length;
  function clampCapture(text) {
    const t = String(text || '');
    if (t.length <= CAPTURE_WINDOW) return t;   // no marker when nothing was cut
    let cut = t.slice(0, CONTENT_BUDGET);
    const nl = cut.lastIndexOf('\n');
    if (nl >= CONTENT_BUDGET * 0.8) cut = cut.slice(0, nl);
    else { const sp = cut.lastIndexOf(' '); if (sp > 0) cut = cut.slice(0, sp); }
    return cut.trimEnd() + CAPTURE_MARKER;
  }

  /* v2 — the session's own turns. Head-first, exactly like clampCapture above:
     keep the beginning, mark the cut. One turn's ceiling is smaller than the
     reply's because there are up to forty of them and the budget is shared. */
  const TURN_WINDOW = 2000;
  const TURN_MARKER = '\n[turn trimmed here]';
  const TURN_BUDGET = TURN_WINDOW - TURN_MARKER.length;
  function clampTurn(text) {
    const t = String(text || '');
    if (t.length <= TURN_WINDOW) return t;
    let cut = t.slice(0, TURN_BUDGET);
    const nl = cut.lastIndexOf('\n');
    if (nl >= TURN_BUDGET * 0.8) cut = cut.slice(0, nl);
    else { const sp = cut.lastIndexOf(' '); if (sp > 0) cut = cut.slice(0, sp); }
    return cut.trimEnd() + TURN_MARKER;
  }

  /* The whole session's USER messages, oldest first, each carrying its true
     turn position. This replaced lastUserMessage, which built exactly this list
     off the same selector and then threw all but one entry away; mining is that
     list, kept.

     Two things this deliberately does NOT do. It does not send Claude's earlier
     replies: the signal the pivot is after is where SHE has been going, and the
     replies are both the bulkier half and the half that mostly restates her.
     And it does not persist anything — read off the DOM at call time, sent,
     discarded, exactly as the single-turn capture always was.

     KNOWN LIMIT, and the earlier note here got its consequence backwards.
     A virtualised transcript only has its rendered rows in the DOM, so on such
     a page this sees the rendered window rather than the whole conversation.
     The old note waved that away as "the same direction the budget already
     trims in" — it is the OPPOSITE direction, and that is the whole problem.
     fitTurns drops from the MIDDLE and pins the first; virtualisation drops
     from the HEAD and takes the first with it. The head is the direction this
     entire feature depends on.

     Measured: a live claude.ai Cowork tab renders ~3-5 blocks (CHANGELOG
     0.9.55). Whether standard chat does the same is NOT measured, which is why
     `i` below stopped pretending to know, and why askNow logs the range. */
  const MAX_TURNS = 40;
  const TURNS_TOTAL_BUDGET = 12000;

  /* The drop policy, kept apart from the DOM read above it. Two jobs, and only
     this one has a wrong answer that still looks right: a window keeping the
     LAST n turns reads perfectly in testing and silently decapitates every long
     session, because turn one is where the goal was stated.

     So turn one is PINNED. Oldest MIDDLE turns go first; the newest are what
     the next move actually builds on. Floor of two, so the goal and the present
     always survive together. Whole turns only — a chopped-off sentence is worse
     material than no sentence, which is why nothing is truncated here; per-turn
     size is clampTurn's job and has already happened. */
  function fitTurns(turns) {
    const total = () => turns.reduce((n, t) => n + t.text.length, 0);
    while (turns.length > 2 && (turns.length > MAX_TURNS || total() > TURNS_TOTAL_BUDGET)) {
      turns.splice(1, 1);
    }
    return turns;
  }

  /* `i` is the position among the messages THIS PAGE IS SHOWING — not the turn's
     position in the conversation, which the DOM cannot tell us. The distinction
     was elided here once and it cost a field regression: when the page holds
     only the last few turns, numbering them 1..N hands the model a recent turn
     labelled `[1]`, and MOVES_SYSTEM reads `[1]` as the message that states the
     goal. So a truncated read did not merely lose the opening — it nominated a
     replacement, which is why the moves came back reflecting only the last
     exchange. It also erased the gap that was supposed to make the loss
     visible, because 1..N is always contiguous.

     Numbering by capture order is still right; what changed is that nothing
     downstream is allowed to treat `[1]` as proof of the session's start. The
     prompt now says "earliest message you can see", which is true whether the
     read was complete or not. */
  function captureTurns() {
    const turns = [];
    [...document.querySelectorAll(USER_MSG_SEL)].forEach((m, idx) => {
      const text = clampTurn(captureText(m));
      if (text) turns.push({ i: idx + 1, text });
    });
    return fitTurns(turns);
  }

  /* ---------------- 0.9.73 — the thread's weight (brake 3) ---------------- */
  /* Every message sent on claude.ai re-reads the whole thread, so the cost of
     the NEXT send is the size of everything on the page, and the page is the
     one place that number can be read. chars/4 is accurate enough for a
     warning (it is not a bill), and textContent is cheap enough to read on
     every render — this is not the capture walk, which is the larger read
     and still waits for a click.

     The threshold is a product number, not a measurement: a 15-turn build
     session runs to roughly this size, and below it the re-read is not worth
     a line of chrome. Below the threshold nothing renders at all — a cost
     line on every short chat would be the noise this product exists to
     refuse. Above it, the line names the number and offers the one move that
     stops paying it: the fork. */
  const CHARS_PER_TOKEN = 4;
  const LONG_THREAD_TOKENS = 12000;
  /* 0.9.75 — the field found the flaw on day one: a plainly long chat on a
     phone drew the model nudge and never the cost line, because the DOM held
     only the rendered tail of the thread (the known virtualisation limit,
     which fitTurns already lives with) and the sum below read a fraction of
     the page. So the read is now scaled: the rendered blocks span some height,
     the scroller is some height, and on a virtualised page the second is
     much larger than the first. The ratio, capped, scales the character
     count. A page that is not virtualised has the two within padding of each
     other and scales by 1. It is still an estimate and still says ≈; what
     changed is which direction it is wrong in. The read is kept on
     `lastThreadRead` so the label's tooltip and the console can say what was
     actually measured, which is the number the field test could not report. */
  const VIRTUAL_MAX_SCALE = 20;
  let lastThreadRead = null;
  function threadTokens() {
    let chars = 0;
    const blocks = [];
    for (const el of [...document.querySelectorAll(USER_MSG_SEL), ...outerReplies(document.querySelectorAll(RESPONSE_SEL))]) {
      chars += (el.textContent || '').length; blocks.push(el);
    }
    let scale = 1, rendered = 0, total = 0;
    if (blocks.length) {
      let top = Infinity, bottom = -Infinity;
      for (const b of blocks) { const r = b.getBoundingClientRect(); if (r.height) { top = Math.min(top, r.top); bottom = Math.max(bottom, r.bottom); } }
      rendered = bottom > top ? bottom - top : 0;
      const sc = findScroller(blocks[blocks.length - 1]);
      total = sc ? sc.scrollHeight : 0;
      if (rendered > 200 && total > rendered * 1.2) scale = Math.min(VIRTUAL_MAX_SCALE, total / rendered);
    }
    const tokens = Math.round(chars * scale / CHARS_PER_TOKEN);
    lastThreadRead = { tokens, chars, blocks: blocks.length, scale, rendered: Math.round(rendered), total: Math.round(total), source: 'dom' };
    console.log('[CONTEXA] thread ≈', tokens, 'tokens —', chars, 'chars in', blocks.length, 'rendered blocks'
      + (scale > 1 ? ', scaled ×' + scale.toFixed(1) + ' (rendered ' + Math.round(rendered) + 'px of ' + Math.round(total) + 'px)' : ''));
    return tokens;
  }
  /* What the tooltip on the wordmark says — a long press on a phone, a hover on
     a desktop. The field test runs where there is no console, and "why no
     Same session, new chat here" is unanswerable without this number. */
  function threadNote() {
    const r = lastThreadRead;
    if (!r) return '';
    return '≈ ' + kTokens(r.tokens) + ' tokens on the page (' + r.chars.toLocaleString() + ' chars in ' + r.blocks + ' blocks'
      + (r.scale > 1 ? ', scaled ×' + r.scale.toFixed(1) + ' for the part not rendered' : '') + '). Same session, new chat appears from ' + kTokens(LONG_THREAD_TOKENS) + '.';
  }
  const kTokens = n => (n >= 1000 ? Math.round(n / 1000) + 'k' : String(n));

  /* The fork control, appended to a card's label row when the thread is long.
     One control, one job — and this is the second control since the pencil
     chip went, so the reason it earns a place is written here: it is not a
     second path into THIS thread's message box (the row of moves stays the
     only one), it is the exit. It renders only above LONG_THREAD_TOKENS, so
     on a short chat there is nothing to keep apart from the mascot.

     Built by createElement, never innerHTML: the number is computed, and the
     rule for this file is that nothing computed or returned goes through
     innerHTML. */
  function costLine(label, anchor, ctx) {
    if (!ctx || !ctx.reply) return;
    if (ctx.thread == null) ctx.thread = threadTokens();
    if (ctx.thread < LONG_THREAD_TOKENS) return;
    const cost = document.createElement('span');
    cost.className = 'ctxa-cost';
    const words = document.createElement('span');
    words.textContent = '≈ ' + kTokens(ctx.thread) + ' tokens off every message';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Same session, new chat';
    btn.title = 'Carry this thread into a new chat as a short brief';
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      btn.disabled = true;
      btn.textContent = 'writing the brief…';
      askFork(anchor, ctx);
    });
    cost.append(words, btn);
    label.appendChild(cost);
  }

  /* ---------------- 0.9.76 — the thread from the page's own API ---------- */
  /* The second field session said the cost line still never came, on threads
     whose every reply was huge. So the rendered read is blind on that page in
     a way the scaling cannot fix — a transcript that loads its tail and no
     spacer measures as short by any DOM arithmetic. The page itself knows
     the whole thread: claude.ai fetches its conversation as JSON from its
     own API, same origin, and this script runs on that origin. So it asks
     the same API, read-only, with the page's own cookies, and counts. Nothing
     leaves the page; the number is computed here and the JSON is dropped.

     This is a dependency on a private API, exactly as the DOM selectors are a
     dependency on a private DOM, and it is held to the same rule: any failure
     — a moved endpoint, a changed shape, a 403 — is one console line and the
     rendered estimate stands. The org comes from the lastActiveOrg cookie
     when present, else from /api/organizations, trying each until one owns
     the conversation. Cached per conversation for the page's life. */
  const CONV_RE = /\/chat\/([0-9a-f-]{36})/i;
  /* 0.9.78 — a Cowork session is a different page with a different API; see
     coworkRead below and the endpoints recorded in tokenbrake/HANDOFF.md. */
  const COWORK_RE = /\/cowork\/([A-Za-z0-9_-]{8,})/;
  const apiCache = new Map();
  /* 0.9.80 — the Cowork session, from the page's own session API.
     The fourth card named it: the page fetches /v1/code/sessions/<id> and
     /v1/code/sessions/<id>/events, same origin. A Cowork session is a Claude
     Code session in Anthropic's cloud, and its record carries the one number
     the cost line exists to show — context_usage.used_tokens, the context the
     next message will re-read — exact, not chars/4. The session this was found
     on read 123,813 tokens where the DOM estimate read 6,324.

     The events are the session's transcript; the user's own messages are
     taken from them for the moves and the brief, parsed defensively (an
     array under `events` or at the top; entries whose type or role is
     "user" and whose content is text). The record's and the events' key names
     go to the diagnostic card so a shape that differs from this can be read
     off a screenshot. Same rule as everywhere: any failure is one console
     line and the rendered estimate stands. */
  function firstArray(j) {
    if (Array.isArray(j)) return j;
    if (j && typeof j === 'object') for (const k of ['events', 'data', 'items', 'results']) if (Array.isArray(j[k])) return j[k];
    return [];
  }
  function eventText(ev) {
    const p = ev && ev.payload && typeof ev.payload === 'object' ? ev.payload : ev;
    const m = p && (p.message || p);
    const c = m && (m.content != null ? m.content : m.text);
    if (typeof c === 'string') return c;
    if (Array.isArray(c)) return c.map(b => (b && b.type === 'text' && typeof b.text === 'string') ? b.text : '').join('\n');
    return '';
  }
  /* 0.9.81 — anthropic-version on the session reads, because a 400 on the
     record with the page's own cookies is what a missing API-version header
     looks like on this API. The probe's "req … [hdr: …] → status" lines say
     what the page really sends; this is the likeliest piece. */
  /* 0.9.82 — the headers the page itself sends on these calls, read off the
     probe's "req … [hdr: …]" line: an API version, a beta name and two client
     identifiers, none of them secrets, plus the organisation from the
     lastActiveOrg cookie. With only anthropic-version the record answered 200
     with a single "response_shape" key and no data; this is the full set. */
  const CODE_HEADERS_BASE = {
    'anthropic-version': '2023-06-01',
    'anthropic-beta': 'ccr-byoc-2025-07-29',
    'anthropic-client-feature': 'ccr',
    'anthropic-client-platform': 'web_claude_ai'
  };
  function codeHeaders() {
    const org = (document.cookie.match(/(?:^|;\s*)lastActiveOrg=([0-9a-f-]{36})/i) || [])[1];
    return org ? Object.assign({ 'x-organization-uuid': org }, CODE_HEADERS_BASE) : Object.assign({}, CODE_HEADERS_BASE);
  }
  function shapeOf(v, depth) {
    if (!v || typeof v !== 'object') return typeof v;
    if (Array.isArray(v)) return 'array[' + v.length + ']' + (depth > 0 && v[0] && typeof v[0] === 'object' ? ' of ' + shapeOf(v[0], depth - 1) : '');
    const keys = Object.keys(v).slice(0, 12);
    return '{' + keys.map(k => (depth > 0 && v[k] && typeof v[k] === 'object') ? k + ':' + shapeOf(v[k], depth - 1) : k).join(',') + '}';
  }
  function findUsage(o) {
    const seen = [];
    const walk = (v, d) => {
      if (!v || typeof v !== 'object' || d > 3 || seen.includes(v)) return null;
      seen.push(v);
      if (v.context_usage && typeof v.context_usage === 'object' && v.context_usage.used_tokens != null) return v.context_usage;
      for (const k of Object.keys(v)) { const r = walk(v[k], d + 1); if (r) return r; }
      return null;
    };
    return walk(o, 0);
  }
  /* A user turn among the session's events: the type names the user, or the
     payload's role does; tool results and tool uses are not turns. */
  function isUserEvent(ev) {
    if (!ev || typeof ev !== 'object') return false;
    const t = String(ev.event_type || ev.type || '');
    const p = ev.payload && typeof ev.payload === 'object' ? ev.payload : ev;
    const role = p.role || (p.message && p.message.role) || '';
    if (/tool_result|tool_use|attachment|meta/i.test(t)) return false;
    return /user/i.test(t) || role === 'user';
  }
  async function coworkRead(anchor, ctx) {
    const cw = location.pathname.match(COWORK_RE);
    if (!cw) return;
    const base = '/v1/code/sessions/' + cw[1];
    ctx.apiState = 'pending (cowork)';
    refreshDiag(ctx);
    let record = null, events = null;
    try { record = await apiJson(base, codeHeaders()); } catch (e) { ctx.apiState = 'failed (cowork record): ' + (e && e.message); refreshDiag(ctx); console.log('[CONTEXA] cowork — session record unavailable (' + ctx.apiState + ')'); return; }
    /* The count may sit one level down (the page's own client wraps things);
       find context_usage anywhere in the first two levels, and say what the
       levels hold so the next card can correct this if it is still wrong. */
    const usage = findUsage(record);
    /* 0.9.88 — the project the session belongs to. Its page,
       /cowork/project/<id>, is the new-session screen: a composer and no
       messages, which is exactly where the landing lets a parked brief in
       (the thirteenth card: it did, by itself). So the fork chip can open it. */
    ctx.coworkProject = (function find(o, d) { if (!o || typeof o !== 'object' || d > 3) return null; if (typeof o.chat_project_id === 'string' && o.chat_project_id) return o.chat_project_id; for (const k of Object.keys(o)) { const r = find(o[k], d + 1); if (r) return r; } return null; })(record, 0);
    await coworkProjectLookup(ctx);
    const used = usage && Number(usage.used_tokens);
    ctx.coworkShape = ['record: ' + shapeOf(record, 2)
      + (usage ? ' context_usage=' + JSON.stringify({ used_tokens: usage.used_tokens, max_tokens: usage.max_tokens }) : ' (no context_usage found)')];
    try { events = await apiJson(base + '/events', codeHeaders()); } catch (e) { ctx.coworkShape.push('events: ' + (e && e.message)); }
    let turns = [], evCount = 0;
    if (events) {
      const arr = firstArray(events);
      evCount = arr.length;
      const first = arr[0];
      ctx.coworkShape.push('events: ' + (Array.isArray(events) ? 'array' : '{' + Object.keys(events).slice(0, 10).join(',') + '}') + ' n=' + arr.length
        + (first && typeof first === 'object' ? ' first={' + Object.keys(first).slice(0, 12).join(',') + '}' : ''));
      /* The event stream's shape, from the sixth card: data[] of
         { event_type, payload, … }, fifty a page with next_cursor. Say which
         event types the page holds and what a user-looking payload carries. */
      const types = {};
      for (const ev of arr) { const t = ev && (ev.event_type || ev.type) || '?'; types[t] = (types[t] || 0) + 1; }
      ctx.coworkShape.push('event types: ' + Object.entries(types).sort((x, y) => y[1] - x[1]).slice(0, 8).map(([k, v]) => k + '×' + v).join(', ')
        + (events.next_cursor ? '; more pages' : '; last page'));
      const sample = arr.find(ev => isUserEvent(ev));
      if (sample) ctx.coworkShape.push('user event payload: ' + shapeOf(sample.payload, 2));
      /* 0.9.83 — the two cheap sources a Cowork brief could be built from,
         and the event stream's coordinates, so the next round can read from
         the END of a 23,000-event session instead of walking from its start. */
      const goal = arr.find(ev => ev && /active_goal/i.test(String(ev.event_type || '')));
      if (goal) ctx.coworkShape.push('active_goal payload: ' + shapeOf(goal.payload, 2));
      const pts = (function find(o, d) { if (!o || typeof o !== 'object' || d > 3) return null; if (o.post_turn_summary != null) return o.post_turn_summary; for (const k of Object.keys(o)) { const r = find(o[k], d + 1); if (r) return r; } return null; })(record, 0);
      if (pts != null) ctx.coworkShape.push('post_turn_summary: ' + (typeof pts === 'string' ? 'string(' + pts.length + ')' : shapeOf(pts, 2)));
      const seqs = arr.map(ev => ev && ev.sequence_num).filter(n => Number.isFinite(n));
      if (seqs.length) ctx.coworkShape.push('sequence_num on page 1: ' + Math.min(...seqs) + '…' + Math.max(...seqs));
      for (const ev of arr) {
        if (!isUserEvent(ev)) continue;
        const text = clampTurn(eventText(ev).trim());
        if (text) turns.push({ i: turns.length + 1, text });
      }
      ctx.coworkShape.push('user turns parsed (first page): ' + turns.length);
      ctx.coworkCursor = events.next_cursor || null;
      ctx.coworkResume = events.resume_cursor != null ? events.resume_cursor : null;
    }
    ctx.api = { cowork: true, tokens: Number.isFinite(used) ? used : 0, chars: null, messages: evCount, human: turns.length, assistant: null, turns, exact: Number.isFinite(used) };
    ctx.apiState = Number.isFinite(used) ? 'ok (cowork, exact)' : 'ok (cowork record, no token count)';
    console.log('[CONTEXA] cowork — context ' + (Number.isFinite(used) ? used + ' tokens (exact)' : 'unknown') + ', ' + evCount + ' events, ' + turns.length + ' user turn(s)');
    if (Number.isFinite(used) && used > (ctx.thread || 0)) {
      ctx.thread = used;
      if (lastThreadRead) Object.assign(lastThreadRead, { tokens: used, source: 'cowork api, exact' });
      refreshWeight(anchor, ctx);
    }
    refreshDiag(ctx);
  }

  async function apiJson(url, extra) {
    const r = await fetch(url, { credentials: 'same-origin', headers: Object.assign({ accept: 'application/json' }, extra || {}) });
    if (!r.ok) throw new Error('http_' + r.status);
    return r.json();
  }
  async function apiThread(ctx) {
    const m = location.pathname.match(CONV_RE);
    if (!m) {
      const cw = location.pathname.match(COWORK_RE);
      if (ctx) ctx.apiState = cw ? 'cowork session ' + cw[1].slice(0, 12) + '…'
        : 'no conversation id in ' + location.pathname.slice(0, 40);
      return null;
    }
    if (ctx) ctx.apiState = 'pending';
    const conv = m[1];
    const cookieOrg = (document.cookie.match(/(?:^|;\s*)lastActiveOrg=([0-9a-f-]{36})/i) || [])[1];
    let orgs = cookieOrg ? [cookieOrg] : [];
    if (!orgs.length) {
      const list = await apiJson('/api/organizations');
      orgs = (Array.isArray(list) ? list : []).map(o => o && o.uuid).filter(Boolean);
    }
    let data = null, lastErr = null;
    for (const org of orgs) {
      try {
        data = await apiJson('/api/organizations/' + org + '/chat_conversations/' + conv + '?tree=True&rendering_mode=messages&render_all_tools=true');
        break;
      } catch (e) { lastErr = e; }
    }
    if (!data) throw lastErr || new Error('no_org');
    const msgs = Array.isArray(data.chat_messages) ? data.chat_messages : [];
    let chars = 0, human = 0, assistant = 0;
    /* 0.9.77 — the user's own messages, whole, in order. The DOM on that page
       held ONE of them, so the moves and the brief were being mined from a
       single turn; this is the session the prompt was written for. Same
       clamps as the DOM read (clampTurn per turn, fitTurns over the set), so
       what is billed does not change — only how much of the session it is
       drawn from. */
    const turns = [];
    for (const msg of msgs) {
      if (!msg) continue;
      let t = typeof msg.text === 'string' ? msg.text : '';
      if (!t && Array.isArray(msg.content)) t = msg.content.map(p => (p && typeof p.text === 'string') ? p.text : '').join('\n');
      chars += t.length;
      if (msg.sender === 'human') { human++; const text = clampTurn(t.trim()); if (text) turns.push({ i: turns.length + 1, text }); }
      else assistant++;
    }
    const out = { tokens: Math.round(chars / CHARS_PER_TOKEN), chars, messages: msgs.length, human, assistant, turns };
    apiCache.set(conv + ':' + msgs.length, out);
    return out;
  }
  /* The session for a call: the page's API when it answered with more than
     the DOM holds, else the DOM. Logged either way, because which one fed the
     model is the first thing to know about any row. */
  async function sessionTurns(ctx) {
    const dom = captureTurns();
    if (ctx && ctx.api && ctx.api.cowork) {
      /* On demand, not at render: a long Cowork session is many pages of
         fifty events, and only a click needs the whole set. Follows
         next_cursor; a page that fails ends the walk and what was read
         stands. */
      try { await coworkTurns(ctx); } catch (e) { console.log('[CONTEXA] cowork — event walk stopped: ' + (e && e.message)); }
    }
    const api = ctx && ctx.api && Array.isArray(ctx.api.turns) ? ctx.api.turns : null;
    if (api && api.length > dom.length) {
      console.log('[CONTEXA] session — from the page API:', api.length, 'turn(s) (DOM held', dom.length + ')');
      return fitTurns(api.map(t => ({ i: t.i, text: t.text })));
    }
    /* 0.9.97 — the DOM branch on a virtualised page is the one truncation this
       feature depends on. The rendered rows are the tail, so the earliest turn
       captured here is not the stated goal but the oldest VISIBLE turn, and the
       row is mined from a partial session. It is not an error — the page API
       just did not stand in for the DOM this time (it failed, or held no more
       than the DOM) — but until now it drew a byte-identical console line to a
       whole read, which is exactly the invisible cause the thesis's §6 was left
       open for. lastThreadRead.scale > 1 is the same signal the cost line
       scales by: the scroller is much taller than what is rendered, so a DOM
       read on such a page is a tail read. Flag it on the ctx (the diag card
       carries it) and say so in one line. The row is unchanged — this is B1,
       "say what happened", not a suppression. */
    const read = lastThreadRead;
    if (ctx && read && read.scale > 1) {
      ctx.partialSession = { source: 'dom', scale: read.scale, blocks: read.blocks, apiState: ctx.apiState || 'not asked' };
      console.log('[CONTEXA] session — DOM read on a virtualised page (×' + read.scale.toFixed(1)
        + '): the tail, not the whole session; page API ' + (ctx.apiState || 'not asked'));
      refreshDiag(ctx);
    }
    console.log('[CONTEXA] session — from the DOM:', dom.length, 'turn(s)');
    return dom;
  }
  /* 0.9.85 — the session's user turns, head and tail, on a click. The ninth
     card's walk read 41 pages from the start and found the EARLIEST 26 turns
     of a 23,000-event session — the goal, and none of the present. The
     stream takes limit=500, and its cursor is a sequence number (the page
     itself reads its tail with ?limit=500&cursor=22857), and every answer
     carries resume_cursor, the stream's head. So: one page of 500 from the
     start for the goal, then the last TAIL_EVENTS from resume_cursor back,
     which is where the work is now. fitTurns then does what it always did —
     pins the first, drops from the middle. If resume_cursor is not a number,
     the forward walk stands, bounded as before. */
  const COWORK_PAGE = 500, COWORK_TAIL_EVENTS = 3000, COWORK_MAX_PAGES = 12;
  async function coworkTurns(ctx) {
    if (ctx.api.walked) return;
    const cw = location.pathname.match(COWORK_RE);
    if (!cw) return;
    const base = '/v1/code/sessions/' + cw[1] + '/events';
    const types = {};
    const collect = (page, into, seen) => {
      const arr = firstArray(page);
      for (const ev of arr) {
        const t = ev && (ev.event_type || ev.type) || '?'; types[t] = (types[t] || 0) + 1;
        if (!isUserEvent(ev)) continue;
        const id = ev.event_id || ev.sequence_num;
        if (id != null && seen.has(id)) continue;
        if (id != null) seen.add(id);
        const text = clampTurn(eventText(ev).trim());
        if (text) into.push({ id, seq: ev.sequence_num, text });
      }
      return arr;
    };
    const seen = new Set();
    const head = [], tail = [];
    let pages = 0, note = '';
    const first = await apiJson(base + '?limit=' + COWORK_PAGE, codeHeaders()); pages++;
    collect(first, head, seen);
    const resume = Number(ctx.coworkResume != null ? ctx.coworkResume : first.resume_cursor);
    if (Number.isFinite(resume) && resume > COWORK_PAGE) {
      let cursor = Math.max(1, resume - COWORK_TAIL_EVENTS);
      note = 'tail from ' + cursor + ' of ' + resume;
      while (cursor && pages < COWORK_MAX_PAGES) {
        const page = await apiJson(base + '?limit=' + COWORK_PAGE + '&cursor=' + encodeURIComponent(cursor), codeHeaders()); pages++;
        const arr = collect(page, tail, seen);
        if (!arr.length || !page.next_cursor) break;
        cursor = page.next_cursor;
      }
    } else {
      /* No usable head-of-stream: walk forward from page one, as 0.9.82 did. */
      note = 'forward walk';
      let cursor = first.next_cursor;
      while (cursor && pages < COWORK_MAX_PAGES) {
        const page = await apiJson(base + '?limit=' + COWORK_PAGE + '&cursor=' + encodeURIComponent(cursor), codeHeaders()); pages++;
        const arr = collect(page, tail, seen);
        if (!arr.length) break;
        cursor = page.next_cursor || null;
      }
    }
    /* The goal end and the present end; the middle is what fitTurns may drop. */
    const all = head.slice(0, 4).concat(tail).sort((x, y) => (x.seq || 0) - (y.seq || 0));
    const turns = all.map((t, k) => ({ i: k + 1, text: t.text }));
    ctx.api.turns = turns; ctx.api.human = turns.length; ctx.api.walked = true;
    console.log('[CONTEXA] cowork — ' + note + ': ' + head.length + ' head turn(s), ' + tail.length + ' tail turn(s), ' + pages + ' page(s)');
    if (ctx.coworkShape) {
      ctx.coworkShape.push('user turns: ' + head.length + ' in the first ' + COWORK_PAGE + ', ' + tail.length + ' in the ' + note + ' (' + pages + ' pages)');
      ctx.coworkShape.push('event types over the walk: ' + Object.entries(types).sort((x, y) => y[1] - x[1]).slice(0, 10).map(([k, v]) => k + '×' + v).join(', '));
    }
    refreshDiag(ctx);
  }

  /* Runs after the trigger card is drawn with the rendered estimate. If the
     page's API answers and says the thread is bigger, the label row is redrawn
     with the better number — the line appears a beat late rather than never. */
  async function refineThread(anchor, ctx) {
    if (COWORK_RE.test(location.pathname)) return coworkRead(anchor, ctx);
    let api = null;
    try { api = await apiThread(ctx); }
    catch (e) { ctx.apiError = String(e && e.message || e); ctx.apiState = 'failed: ' + ctx.apiError; console.log('[CONTEXA] thread — page API unavailable (' + ctx.apiError + '); the rendered estimate stands'); refreshDiag(ctx); return; }
    if (!api) { refreshDiag(ctx); return; }
    ctx.api = api;
    ctx.apiState = 'ok';
    refreshDiag(ctx);
    console.log('[CONTEXA] thread — page API: ≈', api.tokens, 'tokens in', api.messages, 'messages (' + api.human + ' yours); rendered estimate was ≈', ctx.thread);
    if (api.tokens > (ctx.thread || 0)) {
      ctx.thread = api.tokens;
      if (lastThreadRead) Object.assign(lastThreadRead, { tokens: api.tokens, source: 'api' });
      refreshWeight(anchor, ctx);
    }
  }
  function refreshWeight(anchor, ctx) {
    const holder = document.querySelector('[data-contexa]');
    const label = holder && holder.shadowRoot && holder.shadowRoot.querySelector('.label');
    if (!label || !anchor.isConnected || holder.getAttribute('data-cx-mode') !== 'ai') return;
    for (const old of label.querySelectorAll('.ctxa-cost')) old.remove();
    weightLine(label, anchor, ctx);
    label.title = threadNote();
  }

  /* The diagnostic card. Three taps on the CONTEXA wordmark within two
     seconds — on a phone there is no console and no tooltip, and "why is there
     no line here" was unanswerable from a screenshot. Inert text: the version,
     what the thread read measured and from where, what the page's API said or
     why it did not, the user turns and the last three lengths, the model the
     page reports, and the reply's size. Nothing here is a control. */
  const DIAG_TAPS = 3, DIAG_WINDOW_MS = 2000;
  /* 0.9.84 — the card the field taps on is whichever card is up, and the
     quiet ones (an error, an honest zero) carry no wordmark. So every card
     arms the diag on its whole surface, and a tap that lands on a button or
     a chip does not count — those have jobs of their own. The context is the
     last trigger's, which is the one the walk wrote into. */
  let lastCtx = null;
  function diagLines(ctx) {
    let v = '?'; try { v = chrome.runtime.getManifest().version; } catch {}
    const r = lastThreadRead || {};
    const turns = [...document.querySelectorAll(USER_MSG_SEL)];
    const lastThree = turns.slice(-3).map(el => (el.textContent || '').trim().length);
    return [
      'CONTEXA v' + v,
      'thread ≈ ' + (ctx.thread != null ? ctx.thread : '?') + ' tokens (' + (r.source || 'dom') + '); Same session, new chat from ' + LONG_THREAD_TOKENS,
      'rendered: ' + (r.chars || 0) + ' chars in ' + (r.blocks || 0) + ' blocks, scale ×' + (r.scale ? r.scale.toFixed(2) : '1') + ' (' + (r.rendered || 0) + 'px of ' + (r.total || 0) + 'px)',
      ctx.api ? 'page API: ' + ctx.api.chars + ' chars in ' + ctx.api.messages + ' messages, ' + ctx.api.human + ' yours ≈ ' + ctx.api.tokens + ' tokens'
        : 'page API: ' + (ctx.apiState || 'not asked yet'),
      ...(ctx.partialSession ? ['session read: DOM tail on a virtualised page (×' + ctx.partialSession.scale.toFixed(1) + '), page API ' + ctx.partialSession.apiState + ' — moves may reflect the visible tail, not the goal'] : []),
      'user turns in DOM: ' + turns.length + ', last three: ' + (lastThree.join('/') || '-') + ' chars',
      'model on page: ' + (pageModel() || 'not found') + '; reply ' + ((ctx.reply || '').length) + ' chars',
      'questions: opened ' + qcStats.opens + ', wrote ' + qcStats.inserts + (qcStats.last ? ' (last ' + qcStats.last + ')' : '')
        + (ctx.qcShape ? '; reply read as: ' + (ctx.qcShape.list ? ctx.qcShape.list.length + ' numbered' : 'no list') + ', '
          + (ctx.qcShape.code ? 'code' : 'no code') + ', ' + (ctx.qcShape.question ? 'ends with ?' : 'no closing ?') : ''),
      ...(COWORK_RE.test(location.pathname) ? ['project page to open: ' + (coworkProjectUrl(ctx) || 'none (the chip copies)') + '; record project id: ' + (ctx.coworkProject || 'none'),
        ...(ctx.coworkLookup || [])] : []),
      ...(ctx.lastError ? ['last error (' + ctx.lastError.call + '): ' + ctx.lastError.code + (ctx.lastError.diag ? ' ' + JSON.stringify(ctx.lastError.diag) : '') + (ctx.lastError.detail ? ' ' + String(ctx.lastError.detail).slice(0, 120) : '')] : []),
      ...(ctx.coworkShape ? ['cowork session API:\n  ' + ctx.coworkShape.join('\n  ')] : []),
    ];
  }
  function refreshDiag(ctx) {
    const holder = document.querySelector('[data-contexa]');
    const d = holder && holder.shadowRoot && holder.shadowRoot.querySelector('.quiet.diag');
    if (d) d.textContent = diagLines(ctx).join('\n');
  }
  function armDiag(label, wrap, ctx) {
    let taps = [];
    label.addEventListener('click', (e) => {
      if (e && e.target && e.target.closest && e.target.closest('button')) return;
      ctx = ctx || lastCtx;
      if (!ctx) return;
      const now = Date.now();
      taps = taps.filter(t => now - t < DIAG_WINDOW_MS); taps.push(now);
      if (taps.length < DIAG_TAPS) return;
      taps = [];
      const old = wrap.querySelector('.quiet.diag'); if (old) { old.remove(); return; }
      const lines = diagLines(ctx);
      const d = document.createElement('div');
      d.className = 'quiet diag';
      d.style.cssText = 'display:block;white-space:pre-wrap;margin-top:6px;font-size:10.5px';
      d.textContent = lines.join('\n');
      wrap.appendChild(d);
      console.log('[CONTEXA] diag\n' + lines.join('\n'));
    });
  }

  /* ---------------- 0.9.74 — the nudges (brake 5) ------------------------ */
  /* Two patterns that spend usage for nothing, read off the page when the card
     renders and said in one quiet line. Neither has a button, because the
     action is the next message the user writes — and the card is where the
     next message starts. Retrospective on purpose: the reply has just landed,
     which is the one moment the pattern is complete and the composer is empty,
     and nothing here overlays or watches the composer.

     FRAGMENTS. Three short messages in a row each re-read the whole thread;
     one message that asks for the whole thing reads it once. Said only when
     the thread is heavy enough for the re-read to matter (the floor below),
     because three "ok"s on a two-turn chat cost nothing worth a line.

     MODEL. A short question sent on Opus. Opus is the tier claude.ai spends
     fastest, and a question that fits in a line does not use what it is for.
     The ratio is the API list price, Opus 5 $5/$25 against Sonnet 5 $2/$10 per
     million tokens (2026-09); claude.ai's own weighting is not published, so
     the line says "about" and names where the number is from in this comment
     rather than pretending to a precision it does not have. The page's model
     is read from claude.ai's selector by a pinned selector, and an absent
     selector means no line, never a guess. The extension cannot switch the
     model; it can only say.

     The plan called this "ŠRAF classification"; nothing by that name exists in
     this repository, so a simple fragment is defined here: short, and free of
     the characters that mean code. One line at most: the long-thread cost line
     outranks both (it has an action), fragments outrank the model note. */
  const SHORT_TURN_CHARS = 120;
  const FRAGMENT_RUN = 3;
  const FRAGMENT_MIN_THREAD_TOKENS = 4000;
  const SIMPLE_TURN_CHARS = 200;
  const MODEL_SEL = '[data-testid="model-selector-dropdown"]';
  const OPUS_OVER_SONNET = '2.5×';
  function lastTurns(n) {
    return [...document.querySelectorAll(USER_MSG_SEL)].slice(-n).map(el => (el.textContent || '').trim());
  }
  function fragmentRun() {
    const t = lastTurns(FRAGMENT_RUN);
    return t.length === FRAGMENT_RUN && t.every(x => x.length > 0 && x.length < SHORT_TURN_CHARS);
  }
  function pageModel() {
    const el = document.querySelector(MODEL_SEL);
    const m = ((el && el.textContent) || '').match(/opus|sonnet|haiku/i);
    return m ? m[0].toLowerCase() : null;
  }
  function simpleLast() {
    const t = lastTurns(1)[0] || '';
    return t.length > 0 && t.length < SIMPLE_TURN_CHARS && !/[`{}()<>=;]/.test(t);
  }
  function note(label, text, why) {
    const el = document.createElement('span');
    el.className = 'ctxa-cost note';
    const words = document.createElement('span');
    words.textContent = text;
    el.appendChild(words);
    label.appendChild(el);
    console.log('[CONTEXA] nudge —', why);
  }
  /* The one line the label row may carry, chosen in order of what it saves. */
  function weightLine(label, anchor, ctx) {
    if (!ctx || !ctx.reply) return;
    if (ctx.thread == null) ctx.thread = threadTokens();
    if (ctx.thread >= LONG_THREAD_TOKENS) return costLine(label, anchor, ctx);
    if (ctx.thread >= FRAGMENT_MIN_THREAD_TOKENS && fragmentRun()) {
      return note(label, 'Three short messages in a row, each re-reading the thread (≈ '
        + kTokens(ctx.thread) + ' tokens). One message that asks for the whole thing reads it once.', 'fragments');
    }
    if (pageModel() === 'opus' && simpleLast()) {
      return note(label, 'Sent on Opus, about ' + OPUS_OVER_SONNET
        + ' Sonnet\'s usage per token. A question this short is what Sonnet is for.', 'model opus');
    }
  }

  /* 0.9.73 — brake 2: the fork. Spends one call, like the mascot, and reads
     the same session at the same moment for the same reason. What comes back
     is one string, the brief, and what happens next is two clicks apart on
     purpose: this one writes it, the next opens the new chat, so the brief
     can be read (it is the chip's title) before it goes anywhere, and the
     open happens inside a fresh user gesture rather than at the tail of a
     network wait, where a popup blocker would eat it. */
  async function askFork(anchor, ctx) {
    if (!anchor.isConnected) return;
    if (!contextAlive()) return goStale(anchor);

    let resp = null, thrown = null;
    try {
      const turns = await sessionTurns(ctx);
      console.log('[CONTEXA] fork — session', turns.length, 'turn(s), thread ≈', ctx.thread, 'tokens');
      resp = await chrome.runtime.sendMessage({ type: 'fork', reply: ctx.reply, turns });
    } catch (e) { thrown = String(e && e.message || e); }

    if (!anchor.isConnected) return;

    if (!resp || resp.error || typeof resp.brief !== 'string') {
      const err = resp && resp.error;
      ctx.lastError = { call: 'fork', code: thrown ? 'extension: ' + thrown : err || 'empty response', diag: resp && resp.diag, detail: resp && resp.detail };
      if (isStaleError(thrown) || !contextAlive()) return goStale(anchor);
      if (err === 'quota') return renderQuiet(anchor, 'quota', '', resp);
      if (err === 'proxy_not_configured') return renderQuiet(anchor, 'unconfigured');
      return renderQuiet(anchor, 'error',
        thrown ? 'extension: ' + thrown : err || 'empty response', resp);
    }

    const brief = resp.brief.trim();
    if (!brief) {
      /* The honest zero, again: a session with nothing to carry over gets no
         brief, and the card says so rather than opening a chat seeded with
         an invented summary. */
      console.log('[CONTEXA] fork — nothing to carry over');
      return renderNothing(anchor, 'fork');
    }
    const briefTokens = Math.round(brief.length / CHARS_PER_TOKEN);
    /* THE measurement the plan asked for: tokens before against tokens after,
       per send, on a real thread. HANDOFF's "a third or more of a long thread
       is re-sent history" was a guess; this line is what replaces it, one
       fork at a time. Numbers only. */
    console.log('[CONTEXA] fork — thread ≈ ' + ctx.thread + ' tokens, brief ≈ ' + briefTokens
      + ' tokens (' + Math.round(100 - 100 * briefTokens / Math.max(1, ctx.thread)) + '% less per send)');
    renderBrief(anchor, ctx, brief, briefTokens);
  }

  /* The brief card. One sentence with the two numbers, one chip. The chip's
     title is the brief itself, so a hover shows exactly what will land in the
     new chat — the same promise the move chips make. The click parks the brief
     with the service worker and opens a fresh chat; the content script that
     loads THERE collects it (see collectBrief) and puts it in that composer.
     Nothing is sent: the user reads it in the new tab and presses send. */
  const NEW_CHAT_URL = 'https://claude.ai/new';
  /* claude.ai/cowork redirects to a product page (eleventh card). Until the
     new-session screen's address is known, the Cowork fork opens nothing and
     the landing (collectBrief) catches the brief wherever that screen is. */
  const COWORK_PROJECT_URL = 'https://claude.ai/cowork/project/';
  /* 0.9.94 — the nineteenth card closed five rounds of looking for the
     project's uuid somewhere on the API (0.9.89–0.9.93: the page's links,
     the org's project list and each project's detail, the code API's project
     and session lists, the org's and each project's conversations, the
     page's resource timing, the session record itself). None carries it,
     because none needs to: the record's chat_project_id IS the uuid.
     claude_proj_01 + base58 (the Bitcoin alphabet, 22 characters, '1'
     padded) of the uuid's sixteen bytes — claude_proj_011CeAvYWZiPwTSnbTDUTRkX
     decodes to 01a016c6-92cb-713e-982d-db1fbc14c7fc, the page the field
     reached by hand, and encodes back. No request; the org's project list
     is asked once only to name the project on the chip and confirm the
     decode, and a miss there is said, not fatal. */
  const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  function projectUuidOf(codeId) {
    const m = /^claude_proj_01([1-9A-HJ-NP-Za-km-z]{22})$/.exec(String(codeId || ''));
    if (!m) return null;
    let n = 0n;
    for (const ch of m[1]) n = n * 58n + BigInt(B58.indexOf(ch));
    if (n >= (1n << 128n)) return null;
    const h = n.toString(16).padStart(32, '0');
    return h.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
  }
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function coworkProjectUrl(ctx) {
    return (ctx && ctx.coworkProjectUrl) || null;
  }
  function orgUuid() {
    return (document.cookie.match(/(?:^|;\s*)lastActiveOrg=([0-9a-f-]{36})/i) || [])[1] || '';
  }
  async function coworkProjectLookup(ctx) {
    const id = ctx.coworkProject;
    ctx.coworkProjectUrl = null;
    ctx.coworkProjectName = '';
    if (!id) { ctx.coworkLookup = ['project: no chat_project_id in the record']; return; }
    const uuid = UUID_RE.test(id) ? id.toLowerCase() : projectUuidOf(id);
    if (!uuid) { ctx.coworkLookup = ['project: ' + id.slice(0, 40) + ' is not a uuid and does not decode as one']; return; }
    ctx.coworkProjectUrl = COWORK_PROJECT_URL + uuid;
    let note;
    try {
      const list = firstArray(await apiJson('/api/organizations/' + orgUuid() + '/projects'));
      const hit = list.find(p => p && typeof p.uuid === 'string' && p.uuid.toLowerCase() === uuid);
      if (hit && typeof hit.name === 'string') ctx.coworkProjectName = hit.name.trim().slice(0, 60);
      note = hit ? ' = "' + (ctx.coworkProjectName || '?') + '"' : ' (not among the org\'s ' + list.length + ' listed projects)';
    } catch (e) { note = ' (project list unavailable: ' + (e && e.message) + ')'; }
    ctx.coworkLookup = ['project: ' + uuid + note + ', decoded from the record id'];
  }
  function renderBrief(anchor, ctx, brief, briefTokens) {
    const wrap = shell(anchor, 'brief');
    if (!wrap) return;
    wrap.innerHTML = `<div class="label"><b>✦</b> CONTEXA</div>`;
    const row = document.createElement('div');
    row.className = 'brief';
    const said = document.createElement('span');
    said.textContent = 'Brief ready: ≈ ' + kTokens(briefTokens) + ' tokens instead of ≈ '
      + kTokens(ctx.thread) + ' per send.';
    const chip = document.createElement('button');
    chip.className = 'chip move';
    /* 0.9.80 — on a Cowork page a fresh chat at /new is not the exit: the
       work lives in a Cowork session with its folders and tools, and a new
       one is started from Cowork's own screen, which this script does not
       drive. So the chip copies the brief and says so — one paste, which is
       the smallest honest step until a new session can be opened with it. */
    const onCowork = COWORK_RE.test(location.pathname);
    const projectUrl = onCowork ? coworkProjectUrl(ctx) : null;
    chip.textContent = projectUrl ? 'Open a new Cowork session' + (ctx.coworkProjectName ? ' in ' + ctx.coworkProjectName : '') + ' with it' : onCowork ? 'Copy the brief for a new session' : 'Open a new chat with it';
    chip.title = brief;
    chip.addEventListener('click', async () => {
      if (chip.disabled) return;
      chip.disabled = true;
      if (onCowork) {
        /* 0.9.85 — both: the clipboard is the floor that cannot fail, and the
           new Cowork screen is tried on top of it — the brief is parked and
           the script loading THERE lands it if it finds a composer. */
        try { await navigator.clipboard.writeText(brief); } catch { /* the landing may still work */ }
        try { await chrome.runtime.sendMessage({ type: 'stageBrief', brief }); } catch (e) { if (isStaleError(e) || !contextAlive()) return goStale(anchor); }
        if (projectUrl) { window.open(projectUrl, '_blank', 'noopener'); chip.textContent = 'Opened a new Cowork session'; }
        else chip.textContent = 'Copied — start a new Cowork session; the brief drops in';
        return;
      }
      let ok = false;
      try {
        const r = await chrome.runtime.sendMessage({ type: 'stageBrief', brief });
        ok = !!(r && r.ok);
      } catch (e) {
        if (isStaleError(e) || !contextAlive()) return goStale(anchor);
      }
      if (!ok) { chip.disabled = false; return renderQuiet(anchor, 'error', 'brief could not be staged'); }
      window.open(NEW_CHAT_URL, '_blank', 'noopener');
      chip.textContent = 'Opened a new chat';
    });
    row.append(said, chip);
    wrap.appendChild(row);
  }

  /* The landing. A tab that loads at /new asks the service worker whether a
     brief is waiting; if one is, it goes into the composer as soon as tick()
     finds one. Restricted to /new so a brief can never surface in a chat the
     user already had open, and consumed on read (takeBrief) so it lands in
     exactly one composer. insertPrompt appends below any existing draft, so
     even a /new with something typed in it loses nothing. */
  /* 0.9.87 — the landing no longer needs to know the new-session screen's
     URL. claude.ai/cowork turned out to redirect to a marketing page, and the
     screen a Cowork session starts from is not known; so any claude.ai page
     that is NOT an existing conversation, has a composer and holds no
     messages yet is a place a parked brief may land. The take is consuming,
     so it happens only once those three hold — a page that is not the one
     leaves the brief parked for the next, within the two-minute TTL. */
  let pendingBrief = '', wantBrief = false, askedBrief = false, surelyNew = false;
  /* An existing conversation: a chat, a Cowork session, a Code session. A
     project page (/cowork/project/<id>) is not one — it is where a new
     session starts, and where the field's first brief landed. */
  const EXISTING_RE = /^\/(chat\/[0-9a-f-]{36}|cowork\/cse_[A-Za-z0-9]+|code\/session_[A-Za-z0-9]+)/;
  function collectBrief() {
    if (EXISTING_RE.test(location.pathname)) return;
    surelyNew = /^\/new\/?$/.test(location.pathname);   // a chat's /new is always empty
    wantBrief = true;
    tick();
  }
  async function takeBriefIfLanding() {
    if (!wantBrief || askedBrief || !composer) return;
    if (!surelyNew && (document.querySelector(USER_MSG_SEL) || document.querySelector(RESPONSE_SEL))) { wantBrief = false; return; }
    askedBrief = true;
    let tookBrief = false;
    try {
      const r = await chrome.runtime.sendMessage({ type: 'takeBrief' });
      if (r && typeof r.brief === 'string' && r.brief) { tookBrief = true; pendingBrief = r.brief; landBrief(); }
    } catch { /* orphaned script or no worker: nothing to land */ }
    /* A staged brief always wins the page. landBrief() empties pendingBrief
       before it inserts, so the flag, not pendingBrief, says one was taken. */
    if (!tookBrief) wpOfferNew();
  }

  /* WebPowers on an empty chat (docs/webpowers-spec.md). Claude tends to
     answer a build request with code on its very first reply, so the spec
     step is offered before that reply exists: one chip above an empty /new
     composer. Only on /new, only after the landing found no staged brief,
     and gone once the composer holds text the chip did not write, the page
     leaves /new, or a reply mounts its own card. One click writes the ask
     with the idea as its slot; nothing is sent and nothing is stored. */
  let wpNew = null;                 // { holder, written }
  /* "New chat" in claude.ai is an SPA navigation, not a page load, so the
     landing above never runs for it; tick() notices the path change instead.
     A staged brief only ever lands in a freshly loaded tab, so this path has
     nothing to wait for. */
  let wpPath = location.pathname, wpArmed = false, wpVisit = 0;
  const wpOffers = new Map();       // path#visit -> chips offered (page memory only)
  function wpWatchPath() {
    if (location.pathname === wpPath) return;
    wpPath = location.pathname;
    wpVisit++;
    wpArmed = /^\/new\/?$/.test(wpPath);
  }
  function wpOfferNew() {
    if (!/^\/new\/?$/.test(location.pathname) || !composer || pendingBrief || wpNew) return;
    const tries = wpOffers.get(location.pathname + '#' + wpVisit) || 0;
    if (tries >= 3) return;          // a screen that keeps detaching it gets no fourth try this visit
    wpOffers.set(location.pathname + '#' + wpVisit, tries + 1);
    if ((composer.textContent || '').trim()) return;
    if (document.querySelector(USER_MSG_SEL) || document.querySelector(RESPONSE_SEL)) return;
    const wrap = shell(null, 'wp');
    if (!wrap) return;
    const L = (qcLangPick.get(location.pathname) || (qcNavSr() ? 'sr' : 'en')) === 'sr' ? 'sr' : 'en';
    wrap.innerHTML = `<div class="label"><b>✦</b> CONTEXA</div><div class="chips"></div>`;
    const row = document.createElement('div');
    row.className = 'wp-new';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'qc-opt';
    b.textContent = WP_UI[L].chip;
    b.addEventListener('click', () => {
      const msg = qcCompose('s.new', L, {});
      let note;
      wpNew.written = true;
      if (insertPrompt(msg)) note = WP_UI[L].done;
      else {
        note = QC_UI[L].failed;
        try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(msg); note = QC_UI[L].copied; } } catch {}
      }
      const n = document.createElement('span');
      n.className = 'qc-done';
      n.textContent = note;
      row.replaceChildren(n);
      console.log('[CONTEXA] webpowers — wrote s.new', L, msg.length, 'chars');
    });
    row.appendChild(b);
    wrap.querySelector('.chips').appendChild(row);
    wpNew = { holder: wrap.getRootNode().host, written: false };
    console.log('[CONTEXA] webpowers — offered the spec chip on an empty chat');
  }
  function wpTendNew() {
    if (!wpNew) return;
    const h = wpNew.holder;
    const gone = !h.isConnected || !/^\/new\/?$/.test(location.pathname)
      || document.querySelector(USER_MSG_SEL) || document.querySelector(RESPONSE_SEL)
      || (!wpNew.written && composer && (composer.textContent || '').trim());
    if (!gone) return;
    /* claude.ai re-rendering the new-chat screen can detach the chip with
       nothing else changed; offer it again rather than lose it. */
    const lost = !h.isConnected && !wpNew.written && /^\/new\/?$/.test(location.pathname)
      && !document.querySelector(USER_MSG_SEL) && !document.querySelector(RESPONSE_SEL);
    if (h.isConnected) h.remove();
    wpNew = null;
    if (lost) wpArmed = true;
  }
  function landBrief() {
    if (!pendingBrief || !composer) return;
    const text = pendingBrief;
    pendingBrief = '';
    insertPrompt(text);
    console.log('[CONTEXA] fork — brief landed in a new chat, ≈', Math.round(text.length / CHARS_PER_TOKEN), 'tokens');
  }

  /* ---------------- reply detection --------------------------------------- */
  const processed = new WeakSet();

  let themeSync = null;
  const themeObserver = new MutationObserver(() => { if (themeSync) themeSync(); });
  function watchReplies() {
    if (replyObserver) replyObserver.disconnect();
    const container = composer.closest('main') || document.body;
    let settleTimer = null;
    // true only inside the debounced call: "mutations have stopped for 1.2s"
    let settled = false;

    const scan = () => {
      const responses = container.querySelectorAll(RESPONSE_SEL);
      if (!responses.length) return;
      const last = responses[responses.length - 1];
      if (processed.has(last)) return;
      /* The streaming guard used to fail OPEN: `wrap && ...` meant that if the
         attribute ever moved, was renamed, or stopped being an ancestor of the
         reply, the guard silently stopped applying and we fired mid-stream on a
         half-written answer — then `processed` blocked any correction. The
         symptom would be one weak chip and no error anywhere. Fail CLOSED
         instead: without a positive "streaming has finished" signal, refuse the
         fast path and let the settle timer decide. `settled` is set only by the
         debounced call, so a claude.ai redesign costs a 1.2s delay, never a
         capture of half a reply. */
      const wrap = last.closest(STREAM_SEL);
      const streamFlag = wrap ? wrap.getAttribute('data-is-streaming') : null;
      if (streamFlag === 'true') return;                  // definitely still streaming
      if (streamFlag !== 'false' && !settled) return;      // no positive signal - wait for quiet
      if ((last.textContent || '').trim().length < 120) return;              // skip one-liners
      processed.add(last);
      onReplyComplete(last);
    };

    replyObserver = new MutationObserver(() => {
      settled = false;
      scan();                                 // fast path: streaming flag flipped false
      clearTimeout(settleTimer);
      // fallback when the flag is absent or renamed: the page going quiet for
      // 1.2s is the positive signal scan() needs.
      settleTimer = setTimeout(() => { settled = true; scan(); }, 1200);
    });
    replyObserver.observe(container, {
      childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ['data-is-streaming']
    });
    scan();
    /* 0.9.75 — a page that loaded already finished, with no streaming flag on
       its last reply, never mutates; the settle timer that stands in for the
       flag was only ever armed BY a mutation, so such a page drew nothing,
       forever, with nothing in the console. The field reported "on most
       chats it does not open". Arm the fallback once at attach as well: the
       same 1.2s of quiet, the same fail-closed scan, just not waiting for a
       change that a static page will never make. */
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => { settled = true; scan(); }, 1200);
  }

  async function onReplyComplete(replyEl) {
    /* Re-checked here, not only in tick(): the observer is asynchronous, so a
       reply already in flight when the switch flipped would otherwise still
       mount a card after shutDown() ran. */
    if (!settings.enabled) return;
    if (!replyEl.isConnected) return;
    /* 0.9.30: the card no longer lives next to the reply, so a sibling check
       cannot tell us whether this reply was handled. The `processed` WeakSet in
       scan() is now the only dedupe, and it is sufficient: one card exists at a
       time and a newer reply is meant to replace an older one. */
    const anchor = replyEl.closest(ROW_SEL) || replyEl.closest(STREAM_SEL) || replyEl;

    if (!contextAlive()) return goStale(anchor);

    const replyText = clampCapture(captureText(replyEl));

    /* 0.9.53 — CAPTURE is still eager. The CALL is not.
       Every completed reply used to spend a questions call whether or not
       anyone looked at the answer, and most replies are never asked about. The
       row now arrives with one chip and nothing behind it; `askNow` runs when
       the user asks. Two consequences beyond the bill: nothing about the
       conversation leaves the page until a deliberate click, and the offer
       stops being specific until it is opened — see CHANGELOG for that
       trade, which is real and was argued before it shipped.

       Capture stays here on purpose. It costs nothing, the DOM is settled at
       completion, and deferring it would mean walking a reply claude.ai may
       have re-rendered by the time the click lands. */
    return renderTrigger(anchor, { reply: replyText });
  }

  /* 0.9.53 — the CALL waits for a click; the capture does not. Unchanged by
     the pivot, and the reason the session read lives here rather than in
     onReplyComplete: it is the larger read, and by this point the user has
     actually asked for it. */
  async function askNow(anchor, ctx) {
    if (!anchor.isConnected) return;
    if (!contextAlive()) return goStale(anchor);

    let resp = null, thrown = null;
    try {
      /* 0.9.77 — the page's API when it answered, else captureTurns(); the
         build guard still wants the DOM read named here, and it is the
         fallback sessionTurns takes. */
      const turns = await sessionTurns(ctx);
      /* The one line that separates "the model ignored the session" from "the
         page never had the session". Without it the two produce byte-identical
         console output, which is how a capture bug survived a field test: the
         symptom was visible and its cause was not.

         The i range matters as much as the count. A contiguous 1..4 on a
         twenty-turn conversation is a positive identification of a truncated
         read; 1..20 says the capture is whole and any complaint is about how
         the model weighted it. */
      console.log('[CONTEXA] session —', turns.length, 'turn(s),',
        turns.reduce((n, t) => n + t.text.length, 0), 'chars,',
        turns.length ? 'i=' + turns[0].i + '..' + turns[turns.length - 1].i : 'i=none');
      resp = await chrome.runtime.sendMessage({
        type: 'nextSteps',
        reply: ctx.reply,
        turns
      });
    } catch (e) { thrown = String(e && e.message || e); }

    if (!anchor.isConnected) return;

    if (!resp || resp.error || !Array.isArray(resp.moves)) {
      const err = resp && resp.error;
      ctx.lastError = { call: 'moves', code: thrown ? 'extension: ' + thrown : err || 'empty response', diag: resp && resp.diag, detail: resp && resp.detail };
      if (isStaleError(thrown) || !contextAlive()) return goStale(anchor);
      if (err === 'quota') return renderQuiet(anchor, 'quota', '', resp);
      if (err === 'proxy_not_configured') return renderQuiet(anchor, 'unconfigured');
      /* resp MUST be passed through: the diagnostic lives on it. This call site
         omitted it through three rounds of instrumentation, which silently
         disabled both the grey cause-sentence and the console warn for every
         truncation ever shown — the renderer's diag logic read the fourth
         argument, and the fourth argument was never there. Tested by a source
         assertion in test.mjs so it cannot quietly regress. */
      return renderQuiet(anchor, 'error',
        thrown ? 'extension: ' + thrown : err || 'empty response', resp);
    }

    // SPEC §7.5: the grounding rate must be readable from the page console.
    // Counts only — no evidence text crosses into the page.
    if (resp.grounding) console.log('[CONTEXA] grounding', resp.grounding);
    /* A partial salvage renders identically to a full row — the owner's call
       (0.9.14), and it survives the pivot for the same reason it was made:
       salvage keeps the moves that came through WHOLE, so a partial set is a
       shorter menu rather than a damaged one, and the user cannot act on the
       distinction. The signal is not dropped, it moves to the console, because
       each partial means the model hit its ceiling and burned several times the
       output cost of a clean response. */
    if (resp.partial === true) {
      // console.log, not warn: Chrome's extension page files warn/error under an
      // alarming Errors badge, which dresses telemetry up as failure.
      console.log('[CONTEXA] partial salvage — kept', resp.moves.length, 'move(s)',
        resp.diag ? resp.diag : '(no diag from this path)');
    }

    /* A light structural guard, not a second copy of cleanMoves. Everything
       here has already passed the real gate in background.js, on both the
       hosted and own-key paths. What this catches is a shape the renderer has
       no case for — a move with no label draws a blank button, which is a
       defect the user can see and we cannot. */
    const moves = resp.moves
      .filter(m => m && String(m.label || '').trim() && String(m.text || '').trim())
      .slice(0, 4);

    if (!moves.length) {
      /* Zero stays a product outcome: nothing mined, nothing shown. Logged
         because how OFTEN this fires is the one question the field test exists
         to answer — the fifth chip that used to catch a click returning nothing
         is gone, and there is deliberately no fallback behind it.

         But there are TWO ways to arrive here and only one of them is the
         product working. The model can earn nothing, or the action gate can
         drop every move for want of a verb on its list. Until 0.9.64 they drew
         the SAME card, so a gate eating a good row wore the costume of an
         honest zero — which is the one thing this product must never do. The
         console told them apart, and the field test runs on a phone, where
         there is no console.

         So the reason travels to the card. `g.total` is what the model returned
         before any gate; if it sent moves and none survived, this row was
         FILTERED, not empty. */
      const g = resp.grounding || {};
      /* WHICH gate, not merely THAT one fired. Only one gate can fire since
         0.9.66, but the field still carries the name rather than a boolean:
         the answer to a row the action gate emptied is a verb missing from the
         allowlist, which is a bug in that list and nothing like an honest zero.
         Decided upstream and only read here. */
      const why = g.emptiedBy || null;
      console.log(why
        ? '[CONTEXA] quiet row — model returned ' + g.total 
          + ', emptied by the ' + why + ' gate'
        : '[CONTEXA] quiet row — nothing mined from this session');
      return renderNothing(anchor, why);
    }
    console.log('[CONTEXA] moves', moves.map(m => m.label));
    renderMoves(anchor, moves, ctx);
  }

  /* ---------------- the questions card (no model) ------------------------- */
  /* The mascot no longer calls a model. It opens a card that asks two or
     three click-only questions — what the user needs, then what exactly —
     and writes the next message from fixed templates, in the user's language,
     into the composer, unsent. Nothing leaves the page and nothing is spent.

     The card does not understand the reply and must never look as if it did.
     It reads four cheap facts and nothing else: the user's own selection
     (quoted verbatim), one numbered list (so "step 4" can be picked and its
     first words quoted), whether there is code, and whether the reply ends
     with a question. A fact it cannot read means fewer options, never a
     claim. The messages say only "your last answer", "step N (…)" / "point N
     (…)", "your question" when the reply really ends in "?", or the user's
     selection — never a paraphrase of Claude's text.

     Everything from here to the end sentinel is pure (no DOM, no chrome.*),
     so test.mjs extracts it and runs every path in both languages. */
  const QC_HEAD_MAX = 60;          // chars of a list item quoted beside its number
  const QC_SEL_MAX = 300;          // chars of a selection quoted in a message
  const QC_WORD_MAX = 4;           // a selection this short asks "what does X mean?"
  const QC_LIST_MIN = 2, QC_LIST_MAX = 12;
  const QC_DIACRITICS = /[čćšžđČĆŠŽĐ]/;
  /* The owner writes Serbian without diacritics ("sta mislis"), so language is
     read from function words, never from diacritics, and the script is
     mirrored: a user who writes without them gets templates without them.
     Words shared with English ("i", "me", "do", "on", "to") are on neither
     list, because they would score the wrong language. */
  const QC_SR_WORDS = new Set(('je sam si smo ste su da ne sta šta kako sto što ali ili za mi meni tebi ' +
    'ovo ovaj ova nije jos još treba moze može mogu hocu hoću zelim želim koji koja koje kad kada gde ' +
    'gdje zasto zašto bih bi li pa sa od iz kod nesto nešto mislim razumem radi hvala molim tko ko').split(' '));
  const QC_EN_WORDS = new Set(('the and is are was you your my it this that what how why can could would ' +
    'should does not with for of in have has be will please thanks').split(' '));
  function qcLang(texts, fallback) {
    let sr = 0, en = 0, words = 0;
    for (const t of texts || []) {
      for (const w of String(t || '').toLowerCase().match(/\p{L}+/gu) || []) {
        words++;
        if (QC_SR_WORDS.has(w)) sr++;
        if (QC_EN_WORDS.has(w)) en++;
      }
    }
    if (sr >= 2 && sr > en) return 'sr';
    if (en >= 2 && en >= sr) return 'en';
    if (words >= 6) return 'other';   // enough text, and it is neither
    return fallback || 'en';
  }
  function qcPlain(texts) {
    const all = (texts || []).join(' ');
    return (all.match(/\p{L}/gu) || []).length >= 20 && !QC_DIACRITICS.test(all);
  }
  function qcStrip(s) {
    return String(s).replace(/[čć]/g, 'c').replace(/[ČĆ]/g, 'C').replace(/š/g, 's').replace(/Š/g, 'S')
      .replace(/ž/g, 'z').replace(/Ž/g, 'Z').replace(/đ/g, 'dj').replace(/Đ/g, 'Dj');
  }
  /* A list item's first words, cut at a word so the quote never ends mid-word. */
  function qcHead(text) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (t.length <= QC_HEAD_MAX) return t;
    const cut = t.slice(0, QC_HEAD_MAX);
    const sp = cut.lastIndexOf(' ');
    return (sp > 20 ? cut.slice(0, sp) : cut).replace(/[\s,;:.]+$/, '') + '…';
  }
  function qcQuote(text) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    return t.length <= QC_SEL_MAX ? t : t.slice(0, QC_SEL_MAX).replace(/\s+\S*$/, '') + ' […]';
  }
  /* "Does that help?" is a closing courtesy, not a question to answer. */
  const QC_STOCK_Q = /^(does (that|this) (help|make sense)|is (that|this) (clear|helpful)|makes? sense|ima li (to )?smisla|da li (ti )?je (to )?jasno|je l'? (ti )?jasno|jasno)\?$/i;
  function qcEndsWithQuestion(lastText) {
    const t = String(lastText || '').replace(/\s+/g, ' ').trim();
    if (!/[?？]["”»'’)\s]*$/.test(t)) return false;
    const last = t.split(/(?<=[.!…])\s+/).pop().trim();
    return !QC_STOCK_Q.test(last);
  }
  /* Ordered lists as the page renders them: a list that resumes its numbering
     (start="3" after a code block broke it) joins the one before it. Exactly
     one sequence of 2-12 items earns a step row; anything else earns none. */
  function qcSequence(lists) {
    const seqs = [];
    for (const l of lists || []) {
      const prev = seqs[seqs.length - 1];
      if (prev && l.start > 1 && l.start === prev.length + 1) prev.push(...l.items);
      else seqs.push([...l.items]);
    }
    const real = seqs.filter(s => s.length);
    if (real.length !== 1) return null;
    const s = real[0];
    return s.length >= QC_LIST_MIN && s.length <= QC_LIST_MAX ? s.map(qcHead) : null;
  }

  const QC_UI = {
    en: {
      bubble: 'What now?', title: 'What do I need now?',
      hint: 'Tap what fits — you see the message before it’s sent.',
      step: 'Which step?', part: 'Which part?', task: 'Which task?', all: 'All', about: 'About:',
      back: 'Back', close: 'Close', clear: 'Remove the quote',
      done: '✓ It’s in your message box. Read it, change anything, then send.',
      doneSlot: '✓ It’s in your message box. Replace the part in <…>, then send.',
      copied: 'Couldn’t find the message box, so the message is copied. Paste it there.',
      failed: 'Couldn’t find the message box. Tap again once it’s on screen.'
    },
    sr: {
      bubble: 'Šta sad?', title: 'Šta mi sad treba?',
      hint: 'Dodirni šta ti odgovara — poruku vidiš pre slanja.',
      step: 'Koji korak?', part: 'Koji deo?', task: 'Koji zadatak?', all: 'Sve', about: 'O delu:',
      back: 'Nazad', close: 'Zatvori', clear: 'Ukloni citat',
      done: '✓ U poruci je. Pročitaj, izmeni šta hoćeš, pa pošalji.',
      doneSlot: '✓ U poruci je. Zameni deo u <…>, pa pošalji.',
      copied: 'Polje za poruku nije nađeno, pa je poruka kopirana. Nalepi je tamo.',
      failed: 'Polje za poruku nije nađeno. Dodirni ponovo kad bude na ekranu.'
    }
  };
  const QC_OTHER_LANG = 'Please reply in the language of my earlier messages.';
  /* The doors. Positions never change, so the grid can be learned; the fifth
     appears only when the reply ends with a question. `ref` says how a picked
     list item is named: "step" only where something was DONE (it didn't work,
     is it safe), "part" elsewhere, because Claude numbers reasons and options
     too, and calling a reason a step would put a false claim in the user's
     mouth. */
  const QC_DOORS = [
    { id: 'u', ref: 'part', label: { en: 'I don’t get it', sr: 'Ne razumem' },
      q: { en: 'What would help?', sr: 'Šta bi mi pomoglo?' },
      leaves: ['u.simple', 'u.example', 'u.steps', 'u.words'] },
    { id: 'w', ref: 'step', label: { en: 'It didn’t work', sr: 'Ne radi mi' },
      q: { en: 'What happens?', sr: 'Šta se dešava?' },
      leaves: ['w.error', 'w.nothing', 'w.other', 'w.find'],
      codeLeaves: ['w.error', 'w.wrong', 'w.where', 'w.run'] },
    { id: 'n', ref: null, label: { en: 'Not quite right', sr: 'Nije to to' },
      q: { en: 'What’s off?', sr: 'Šta ne valja?' },
      leaves: ['n.long', 'n.complex', 'n.notasked', 'n.wrong', 'n.form'] },
    { id: 't', ref: 'step', label: { en: 'Can I trust this?', sr: 'Mogu li ovome da verujem?' },
      q: { en: 'What do I want to know?', sr: 'Šta hoću da znam?' },
      leaves: ['t.reliable', 't.check', 't.weak', 't.safe'] },
    { id: 'q', ref: null, when: 'question', label: { en: 'Not sure what to answer', sr: 'Ne znam šta da odgovorim' },
      q: { en: 'What would help?', sr: 'Šta bi mi pomoglo?' },
      leaves: ['q.explain', 'q.find', 'q.decide', 'q.pick'] }
  ];
  /* Every message: first person, plain prose, one ask with its limits, numbers
     instead of "short", at most one slot and always last, nothing about who
     the user is. Serbian is gender-neutral for the user AND for Claude (no
     "tražio sam", no "si opisao", no "budi kritičan"); test.mjs checks it.
     `part` is the form used after a lead that names a step, a point or a
     selection; a leaf without one always speaks about the whole answer. */
  const QC_ERR_SLOT = { sr: ['Ovo je greška:', '<nalepi grešku ovde>'], en: ['This is the error:', '<paste the error here>'] };
  const QC_LEAVES = {
    'u.simple': { label: { en: 'Simpler words', sr: 'Prostije reči' },
      en: { whole: 'I don’t understand your last answer. Explain it again in plain, everyday words and short sentences, and explain any technical term in brackets. Five sentences at most.',
            part: 'I don’t understand this. Explain it again in plain, everyday words and short sentences, and explain any technical term in brackets. Five sentences at most.' },
      sr: { whole: 'Nije mi jasan tvoj poslednji odgovor. Objasni ga ponovo jednostavnim, svakodnevnim rečima i kratkim rečenicama, a svaki stručni izraz objasni u zagradi. Najviše 5 rečenica.',
            part: 'Ovo mi nije jasno. Objasni mi to ponovo jednostavnim, svakodnevnim rečima i kratkim rečenicama, a svaki stručni izraz objasni u zagradi. Najviše 5 rečenica.' } },
    'u.example': { label: { en: 'An example', sr: 'Primer' },
      en: { whole: 'I don’t fully get your last answer. Show me how it works with one concrete, everyday example.',
            part: 'I don’t fully get this. Show me how it works with one concrete, everyday example.' },
      sr: { whole: 'Nije mi skroz jasan tvoj poslednji odgovor. Pokaži mi na jednom konkretnom primeru iz svakodnevice kako to funkcioniše.',
            part: 'Ovo mi nije skroz jasno. Pokaži mi na jednom konkretnom primeru iz svakodnevice kako to funkcioniše.' } },
    'u.steps': { label: { en: 'Step by step', sr: 'Korak po korak' },
      en: { whole: 'I still don’t understand your last answer. Walk me through it step by step: give me only the first step, then wait for my “ok” before the next one.',
            part: 'I still don’t understand this. Walk me through it step by step: give me only the first step, then wait for my “ok” before the next one.' },
      sr: { whole: 'Još ne razumem tvoj poslednji odgovor. Vodi me kroz njega korak po korak: daj mi samo prvi korak, pa sačekaj moje „ok“ pre sledećeg.',
            part: 'Ovo još ne razumem. Vodi me kroz to korak po korak: daj mi samo prvi korak, pa sačekaj moje „ok“ pre sledećeg.' } },
    'u.words': { label: { en: 'Words I don’t know', sr: 'Nepoznate reči' },
      wordLabel: { en: 'What does “{w}” mean?', sr: 'Šta znači „{w}“?' },
      en: { whole: 'There are words in your last answer I don’t know. Explain each technical term in it in one plain sentence.',
            part: 'There are words here I don’t know. Explain each technical term in it in one plain sentence.',
            word: 'What does “{w}” mean in your answer? Explain it in one or two plain sentences.' },
      sr: { whole: 'U tvom poslednjem odgovoru ima izraza koje ne znam. Objasni svaki stručni izraz iz njega u po jednoj jednostavnoj rečenici.',
            part: 'Ovde ima izraza koje ne znam. Objasni svaki stručni izraz odavde u po jednoj jednostavnoj rečenici.',
            word: 'Šta znači „{w}“ u tvom odgovoru? Objasni mi to u jednoj ili dve jednostavne rečenice.' } },

    'w.error': { label: { en: 'I get an error', sr: 'Dobijam grešku' }, slot: QC_ERR_SLOT,
      en: { whole: 'When I do what your answer says, I get an error. Explain in plain words what it means, then give me only the first thing to try, and wait for my result.',
            part: 'When I do this, I get an error. Explain in plain words what it means, then give me only the first thing to try, and wait for my result.' },
      sr: { whole: 'Kad uradim ono što piše u tvom odgovoru, dobijam grešku. Objasni mi jednostavnim rečima šta znači, pa mi daj samo prvu stvar koju da probam i sačekaj moj rezultat.',
            part: 'Kad ovo uradim, dobijam grešku. Objasni mi jednostavnim rečima šta znači, pa mi daj samo prvu stvar koju da probam i sačekaj moj rezultat.' } },
    'w.nothing': { label: { en: 'Nothing happens', sr: 'Ništa se ne desi' },
      slot: { en: ['What I see:', '<describe what you see, or attach a screenshot>'], sr: ['Šta vidim:', '<opiši šta vidiš ili zakači snimak ekrana>'] },
      en: { whole: 'When I do what your answer says, nothing happens. Tell me what I should have seen and what to check, one thing at a time, and wait for my result before the next.',
            part: 'When I do this, nothing happens. Tell me what I should have seen and what to check, one thing at a time, and wait for my result before the next.' },
      sr: { whole: 'Kad uradim ono što piše u tvom odgovoru, ništa se ne desi. Reci mi šta je trebalo da vidim i šta da proverim, jedno po jedno, i sačekaj moj rezultat pre sledećeg.',
            part: 'Kad ovo uradim, ništa se ne desi. Reci mi šta je trebalo da vidim i šta da proverim, jedno po jedno, i sačekaj moj rezultat pre sledećeg.' } },
    'w.other': { label: { en: 'Something else happens', sr: 'Desi se nešto drugo' },
      slot: { en: ['What happened:', '<describe what happened, or attach a screenshot>'], sr: ['Šta se desilo:', '<opiši šta se desilo ili zakači snimak ekrana>'] },
      en: { whole: 'When I do what your answer says, something different happens. Tell me what probably happened and what to do next, one step at a time, and wait for my result.',
            part: 'When I do this, something different happens. Tell me what probably happened and what to do next, one step at a time, and wait for my result.' },
      sr: { whole: 'Kad uradim ono što piše u tvom odgovoru, desi se nešto drugo. Reci mi šta se verovatno desilo i šta da uradim sledeće, jedan po jedan korak, i sačekaj moj rezultat.',
            part: 'Kad ovo uradim, desi se nešto drugo. Reci mi šta se verovatno desilo i šta da uradim sledeće, jedan po jedan korak, i sačekaj moj rezultat.' } },
    'w.find': { label: { en: 'I can’t find it', sr: 'Ne mogu da nađem' },
      slot: { en: ['What I see on my screen:', '<describe it or attach a screenshot>'], sr: ['Šta vidim na ekranu:', '<opiši ili zakači snimak ekrana>'] },
      en: { whole: 'I can’t find what your last answer describes. My screen looks different. Tell me what I should see and where to look, go one step at a time, and wait for me to confirm before the next one.',
            part: 'I can’t find that. My screen looks different. Tell me what I should see and where to look, go one step at a time, and wait for me to confirm before the next one.' },
      sr: { whole: 'Ne mogu da nađem ono što opisuje tvoj poslednji odgovor. Ekran mi izgleda drugačije. Reci mi šta treba da vidim i gde da gledam, idi jedan po jedan korak i sačekaj da potvrdim pre sledećeg.',
            part: 'To ne mogu da nađem. Ekran mi izgleda drugačije. Reci mi šta treba da vidim i gde da gledam, idi jedan po jedan korak i sačekaj da potvrdim pre sledećeg.' } },
    'w.wrong': { label: { en: 'Wrong result', sr: 'Rezultat nije dobar' },
      slot: { en: ['What I get, and what I expected:', '<describe it here>'], sr: ['Šta dobijam, a šta očekujem:', '<opiši ovde>'] },
      en: { whole: 'The code from your answer runs, but the result isn’t right. Suggest one change and wait for my result.' },
      sr: { whole: 'Kod iz tvog odgovora radi, ali rezultat nije dobar. Predloži jednu izmenu i sačekaj moj rezultat.' } },
    'w.where': { label: { en: 'Where does it go?', sr: 'Gde ovo ide?' },
      en: { whole: 'I don’t know where to put the code from your answer or how to use it. Tell me exactly where it goes and what to do, one step at a time, and what I should see if it works.' },
      sr: { whole: 'Ne znam gde da stavim kod iz tvog odgovora ni kako da ga koristim. Reci mi tačno gde ide i šta da uradim, jedan po jedan korak, i šta treba da vidim ako radi.' } },
    'w.run': { label: { en: 'How do I run it?', sr: 'Kako da pokrenem?' },
      en: { whole: 'I don’t know how to run the code from your answer. Tell me exactly how, one step at a time, and what I should see if it works.' },
      sr: { whole: 'Ne znam kako da pokrenem kod iz tvog odgovora. Objasni mi tačno kako, jedan po jedan korak, i šta treba da vidim ako radi.' } },
    'w.circle': { label: { en: 'We’re going in circles', sr: 'Vrtimo se u krug' },
      en: { whole: 'It still doesn’t work. Let’s step back: in a few short lines, sum up what I’m trying to do and what we’ve tried so far, then suggest one different approach and wait for my OK before the details.' },
      sr: { whole: 'I dalje ne radi. Hajde da se vratimo korak unazad: u par kratkih redova sažmi šta pokušavam da uradim i šta smo do sada probali, pa predloži jedan drugačiji pristup i sačekaj moje „ok“ pre detalja.' } },

    'n.long': { label: { en: 'Too long', sr: 'Predugačko' },
      next: { q: { en: 'How short?', sr: 'Koliko kratko?' }, leaves: ['n.long.gist', 'n.long.three', 'n.long.todo', 'n.long.half'] } },
    'n.long.gist': { label: { en: 'Just the gist', sr: 'Samo suština' },
      en: { whole: 'Your last answer is too long for me. Give me just the main point, in one or two sentences.' },
      sr: { whole: 'Tvoj poslednji odgovor mi je predugačak. Daj mi samo suštinu, u jednoj ili dve rečenice.' } },
    'n.long.three': { label: { en: '3 short points', sr: '3 kratke tačke' },
      en: { whole: 'Your last answer is too long for me. Give me the same thing as 3 short bullet points, most important first.' },
      sr: { whole: 'Tvoj poslednji odgovor mi je predugačak. Daj mi isto to u 3 kratke tačke, najvažnije prvo.' } },
    'n.long.todo': { label: { en: 'Just what to do', sr: 'Samo šta da radim' },
      en: { whole: 'Your last answer is too long for me. Tell me only what to do first, in a couple of sentences, and wait for my OK before the rest.' },
      sr: { whole: 'Tvoj poslednji odgovor mi je predugačak. Reci mi samo šta prvo da uradim, u par rečenica, i sačekaj moje „ok“ pre ostalog.' } },
    'n.long.half': { label: { en: 'Half as long', sr: 'Upola kraće' },
      en: { whole: 'Your last answer is too long for me. Write it again half as long, with no repetition and no intro.' },
      sr: { whole: 'Tvoj poslednji odgovor mi je predugačak. Napiši ga ponovo upola kraće, bez ponavljanja i bez uvoda.' } },
    'n.complex': { label: { en: 'Too complicated', sr: 'Previše komplikovano' },
      en: { whole: 'Your last answer is too complicated for me. Write it again more simply: shorter sentences, no technical terms where possible, and only what I really need.',
            part: 'This is too complicated for me. Write it again more simply: shorter sentences, no technical terms where possible, and only what I really need.' },
      sr: { whole: 'Tvoj poslednji odgovor mi je previše komplikovan. Napiši ga ponovo jednostavnije: kraće rečenice, bez stručnih izraza gde god može, i samo ono što mi zaista treba.',
            part: 'Ovo mi je previše komplikovano. Napiši to ponovo jednostavnije: kraće rečenice, bez stručnih izraza gde god može, i samo ono što mi zaista treba.' } },
    'n.notasked': { label: { en: 'Not what I asked', sr: 'Nije ono što tražim' },
      en: { whole: 'That’s not what I’m after. Before you try again, ask me up to 3 short questions about what I need, one at a time, each with a few answers I can pick from.' },
      sr: { whole: 'To nije ono što tražim. Pre nego što probaš ponovo, postavi mi najviše 3 kratka pitanja o tome šta mi treba, jedno po jedno, svako sa par ponuđenih odgovora.' } },
    'n.wrong': { label: { en: 'Something is wrong', sr: 'Nešto nije tačno' },
      slot: { en: ['What seems wrong (optional):', '<write it or delete this line>'], sr: ['Šta mi deluje netačno (po želji):', '<napiši ili obriši ovaj red>'] },
      en: { whole: 'I think something in your last answer may be wrong. Check it again, correct only what is actually wrong, and tell me plainly if it was right after all.',
            part: 'I think this may be wrong. Check it again, correct only what is actually wrong, and tell me plainly if it was right after all.' },
      sr: { whole: 'Mislim da nešto u tvom poslednjem odgovoru možda nije tačno. Proveri ponovo, ispravi samo ono što zaista nije tačno i reci mi otvoreno ako je ipak bilo tačno.',
            part: 'Mislim da ovo možda nije tačno. Proveri ponovo, ispravi samo ono što zaista nije tačno i reci mi otvoreno ako je ipak bilo tačno.' } },
    'n.form': { label: { en: 'Other form or tone', sr: 'Drugi oblik ili ton' },
      next: { q: { en: 'How should it look?', sr: 'Kako da izgleda?' }, leaves: ['n.form.check', 'n.form.table', 'n.form.formal', 'n.form.warm'] } },
    'n.form.check': { label: { en: 'As a checklist', sr: 'Kao ček-lista' },
      en: { whole: 'Rewrite your last answer as a checklist: short items I can tick off, in the order I do them.' },
      sr: { whole: 'Napiši tvoj poslednji odgovor ponovo kao ček-listu: kratke stavke koje mogu da štikliram, redom kojim ih radim.' } },
    'n.form.table': { label: { en: 'As a table', sr: 'Kao tabela' },
      en: { whole: 'Show your last answer as a table, with short text in the cells.' },
      sr: { whole: 'Prikaži tvoj poslednji odgovor kao tabelu, sa kratkim tekstom u poljima.' } },
    'n.form.formal': { label: { en: 'More formal', sr: 'Zvaničnije' },
      en: { whole: 'Rewrite your last answer in a more formal, professional tone. Keep the content the same.' },
      sr: { whole: 'Napiši tvoj poslednji odgovor ponovo zvaničnijim, profesionalnim tonom. Sadržaj neka ostane isti.' } },
    'n.form.warm': { label: { en: 'Warmer', sr: 'Toplije' },
      en: { whole: 'Rewrite your last answer in a warmer, friendlier tone. Keep the content the same.' },
      sr: { whole: 'Napiši tvoj poslednji odgovor ponovo toplijim, prijatnijim tonom. Sadržaj neka ostane isti.' } },

    't.reliable': { label: { en: 'How reliable is this?', sr: 'Koliko je ovo pouzdano?' },
      en: { whole: 'How reliable is your last answer? Tell me plainly what is certain, what is likely and what is a guess, and why.',
            part: 'How reliable is this? Tell me plainly what is certain, what is likely and what is a guess, and why.' },
      sr: { whole: 'Koliko je pouzdan tvoj poslednji odgovor? Reci mi otvoreno šta je sigurno, šta je verovatno, a šta nagađanje, i zašto.',
            part: 'Koliko je ovo pouzdano? Reci mi otvoreno šta je sigurno, šta je verovatno, a šta nagađanje, i zašto.' } },
    't.check': { label: { en: 'What should I check?', sr: 'Šta da proverim?' },
      en: { whole: 'Before I rely on your last answer: what should I double-check, and how can I check it myself? Up to 3 things, most important first. If you don’t know something, say so instead of guessing.',
            part: 'Before I rely on this: what should I double-check, and how can I check it myself? Up to 3 things, most important first. If you don’t know something, say so instead of guessing.' },
      sr: { whole: 'Pre nego što se oslonim na tvoj poslednji odgovor: šta treba da proverim i kako to mogu da proverim na svoju ruku? Najviše 3 stvari, najvažnije prvo. Ako nešto ne znaš, reci to umesto da nagađaš.',
            part: 'Pre nego što se oslonim na ovo: šta treba da proverim i kako to mogu da proverim na svoju ruku? Najviše 3 stvari, najvažnije prvo. Ako nešto ne znaš, reci to umesto da nagađaš.' } },
    't.weak': { label: { en: 'The weak spots', sr: 'Slabe tačke' },
      en: { whole: 'Look at your last answer critically: what are its weak spots, and what could go wrong? Up to 3, most important first.',
            part: 'Look at this critically: what are its weak spots, and what could go wrong? Up to 3, most important first.' },
      sr: { whole: 'Kritički pogledaj svoj poslednji odgovor: koje su njegove slabe tačke i šta bi moglo da pođe naopako? Najviše 3, najvažnije prvo.',
            part: 'Kritički pogledaj ovo: koje su slabe tačke i šta bi moglo da pođe naopako? Najviše 3, najvažnije prvo.' } },
    't.safe': { label: { en: 'Is it safe to do?', sr: 'Je l’ bezbedno?' }, when: 'action',
      en: { whole: 'Before I do what your answer says: is it safe? Could I lose anything, and how do I undo it if it goes wrong? Tell me what to back up first.',
            part: 'Before I do this: is it safe? Could I lose anything, and how do I undo it if it goes wrong? Tell me what to back up first.' },
      sr: { whole: 'Pre nego što uradim ono što piše u tvom odgovoru: da li je to bezbedno? Mogu li nešto da izgubim i kako da vratim ako pođe naopako? Reci mi šta prvo da sačuvam.',
            part: 'Pre nego što ovo uradim: da li je to bezbedno? Mogu li nešto da izgubim i kako da vratim ako pođe naopako? Reci mi šta prvo da sačuvam.' } },

    'q.explain': { label: { en: 'I don’t get the question', sr: 'Ne razumem pitanje' },
      en: { whole: 'I’m not sure how to answer your question because I don’t fully get it. Explain it in plain words and give me 2–3 example answers I can pick from.' },
      sr: { whole: 'Ne znam šta da odgovorim na tvoje pitanje, jer mi nije jasno šta tačno pitaš. Objasni ga jednostavnim rečima i daj mi 2–3 primera odgovora između kojih mogu da biram.' } },
    'q.find': { label: { en: 'How do I find out?', sr: 'Kako da saznam?' },
      en: { whole: 'I don’t know the answer to your question. Tell me exactly how to find it out, step by step, and what I’ll see when I find it.' },
      sr: { whole: 'Ne znam odgovor na tvoje pitanje. Reci mi tačno kako da ga saznam, korak po korak, i šta ću videti kad ga nađem.' } },
    'q.decide': { label: { en: 'Help me decide', sr: 'Pomozi mi da odlučim' },
      en: { whole: 'I’m not sure how to answer your question. Ask me up to 3 short questions about my situation, one at a time, then recommend one answer and say why in 2–3 sentences.' },
      sr: { whole: 'Ne znam šta da odgovorim na tvoje pitanje. Postavi mi najviše 3 kratka pitanja o mojoj situaciji, jedno po jedno, pa mi preporuči jedan odgovor i u 2–3 rečenice reci zašto.' } },
    'q.pick': { label: { en: 'You pick', sr: 'Izaberi ti' },
      en: { whole: 'I’m not sure how to answer your question. Pick a sensible option yourself, say in one line what you’re assuming, and carry on.' },
      sr: { whole: 'Ne znam šta da odgovorim na tvoje pitanje. Izaberi ti razumnu opciju, u jednom redu napiši koju pretpostavku koristiš, pa nastavi.' } }
  };
  const QC_LEADS = {
    en: { step: 'Step {n} of your answer (“{h}”):', part: 'Point {n} of your answer (“{h}”):', task: 'Task {n} of the plan (“{h}”):', sel: 'This part of your answer:\n“{s}”' },
    sr: { step: 'Korak {n} iz tvog odgovora („{h}“):', part: 'Deo pod brojem {n} iz tvog odgovora („{h}“):', task: 'Zadatak {n} iz plana („{h}“):', sel: 'Ovaj deo tvog odgovora:\n„{s}“' }
  };
  /* Templates are stripped of diacritics for a user who writes without them;
     what is QUOTED (Claude's step, the user's selection) is never touched,
     because a quote that differs from the page is not a quote. Substitution
     therefore happens after stripping. */
  function qcFill(tpl, vars, plain) {
    const t = plain ? qcStrip(tpl) : tpl;
    return t.replace(/\{(\w)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  }
  function qcLabel(o, lang, plain) {
    const s = o[lang === 'sr' ? 'sr' : 'en'];
    return plain && lang === 'sr' ? qcStrip(s) : s;
  }
  /* Which leaves a door offers for this reply. */
  function qcLeaves(door, shape, circles) {
    const d = qcDoor(door);
    if (!d) return [];
    let ids = d.id === 'w' && shape && shape.code && !(shape.list && shape.list.length) ? d.codeLeaves : d.leaves;
    ids = ids.filter(id => QC_LEAVES[id].when !== 'action' || (shape && (shape.code || (shape.list && shape.list.length))));
    ids = ids.filter(id => QC_LEAVES[id].when !== 'code' || (shape && shape.code));
    if (d.id === 'w' && circles >= 2) ids = [...ids, 'w.circle'];
    if (d.id === 'review' && circles >= 2) ids = [...ids, 'r.circle'];
    return ids;
  }
  function qcDoor(id) {
    return QC_DOORS.find(x => x.id === id) || WP_DOORS.find(x => x.id === id) || null;
  }
  function qcDoors(shape) {
    return QC_DOORS.filter(d => d.when !== 'question' || (shape && shape.question));
  }
  /* The message for one leaf. `opt.ref` is {kind:'step'|'part', n, head} or
     {kind:'sel', text}; `opt.word` is a short selection for "what does X mean". */
  function qcCompose(id, lang, opt) {
    const o = opt || {};
    const L = lang === 'sr' ? 'sr' : 'en';
    const plain = L === 'sr' && !!o.plain;
    const leaf = QC_LEAVES[id];
    if (!leaf || !leaf[L]) return '';
    const t = leaf[L];
    let msg;
    if (o.word && t.word) msg = qcFill(t.word, { w: o.word }, plain);
    else if (o.ref && t.part) {
      const lead = o.ref.kind === 'sel'
        ? qcFill(QC_LEADS[L].sel, { s: qcQuote(o.ref.text) }, plain)
        : qcFill(QC_LEADS[L][o.ref.kind === 'step' || o.ref.kind === 'task' ? o.ref.kind : 'part'], { n: o.ref.n, h: o.ref.head }, plain);
      msg = lead + '\n' + qcFill(t.part, {}, plain);
    } else msg = qcFill(t.whole, {}, plain);
    if (lang === 'other') msg += ' ' + QC_OTHER_LANG;
    if (leaf.slot) {
      const s = leaf.slot[L];
      msg += '\n\n' + qcFill(s[0], {}, plain) + '\n' + qcFill(s[1], {}, plain);
    }
    return msg;
  }

  /* WebPowers (owner, 2026-12-03; docs/webpowers-spec.md). The card's second
     tab: spec → plan → test-first tasks → review, each step one click that
     writes one message, under the same rules as every leaf above. The stage
     is not tracked — it is the reply on screen plus the door the user picks —
     and nothing here calls a model. Detection is a word list on purpose: a
     wrong guess opens the other tab and costs one tap, and that bound is why
     it must never be "improved" with a model call. */
  const WP_UI = {
    en: { tabCard: 'What now?', tabWp: 'WebPowers', bubble: 'Building something?', chip: 'Building something? Spec first',
          done: '✓ It’s in your message box. Write your idea where it says <…>, then send.' },
    sr: { tabCard: 'Šta sad?', tabWp: 'WebPowers', bubble: 'Gradiš nešto?', chip: 'Gradim nešto: prvo specifikacija',
          done: '✓ U poruci je. Upiši svoju ideju umesto <…>, pa pošalji.' }
  };
  const WP_DOORS = [
    { id: 'spec', ref: null, label: { en: 'Spec', sr: 'Specifikacija' },
      q: { en: 'What about the spec?', sr: 'Šta sa specifikacijom?' },
      leaves: ['s.ask', 's.parts', 's.change'] },
    { id: 'plan', ref: null, label: { en: 'Plan', sr: 'Plan' },
      q: { en: 'What about the plan?', sr: 'Šta sa planom?' },
      leaves: ['p.write', 'p.smaller', 'p.cut'] },
    { id: 'task', ref: 'task', label: { en: 'Task', sr: 'Zadatak' },
      q: { en: 'Where are we with the task?', sr: 'Dokle smo sa zadatkom?' },
      leaves: ['k.start', 'k.result', 'k.next'] },
    { id: 'review', ref: null, label: { en: 'Review', sr: 'Pregled' },
      q: { en: 'What should be checked?', sr: 'Šta treba proveriti?' },
      leaves: ['r.last', 'r.spec'] }
  ];
  Object.assign(QC_LEAVES, {
    's.ask': { label: { en: 'Ask me first', sr: 'Prvo me pitaj' },
      en: { whole: 'Before you write any code, find out what I really need. Ask me one question at a time, each with a few answers I can pick from: who it is for, what it must do, and what it must not do. Ask 7 questions at most, then tell me you have enough.' },
      sr: { whole: 'Pre nego što napišeš bilo kakav kod, saznaj šta mi zaista treba. Postavljaj mi jedno po jedno pitanje, svako sa par ponuđenih odgovora: za koga je, šta mora da radi i šta ne sme da radi. Najviše 7 pitanja, pa mi reci da imaš dovoljno.' } },
    /* The empty-chat chip at /new: the same ask, with the idea as its slot. */
    's.new': { label: { en: 'Building something? Spec first', sr: 'Gradim nešto: prvo specifikacija' },
      slot: { en: ['My idea:', '<describe it in a sentence or two>'], sr: ['Moja ideja:', '<opiši je u jednoj ili dve rečenice>'] },
      en: { whole: 'I want to build something. Before you write any code, find out what I really need. Ask me one question at a time, each with a few answers I can pick from: who it is for, what it must do, and what it must not do. Ask 7 questions at most, then tell me you have enough.' },
      sr: { whole: 'Hoću da napravim nešto. Pre nego što napišeš bilo kakav kod, saznaj šta mi zaista treba. Postavljaj mi jedno po jedno pitanje, svako sa par ponuđenih odgovora: za koga je, šta mora da radi i šta ne sme da radi. Najviše 7 pitanja, pa mi reci da imaš dovoljno.' } },
    's.parts': { label: { en: 'Show the spec in parts', sr: 'Prikaži je u delovima' },
      en: { whole: 'Write down the spec from what we agreed. Show it in parts of at most 150 words. Show only the first part now, and wait for my OK or corrections before the next one.' },
      sr: { whole: 'Zapiši specifikaciju na osnovu onoga što je dogovoreno. Prikaži je u delovima od najviše 150 reči. Sada prikaži samo prvi deo i sačekaj moje „ok“ ili ispravke pre sledećeg.' } },
    's.change': { label: { en: 'Change the spec', sr: 'Promeni specifikaciju' },
      slot: { en: ['What to change:', '<describe the change>'], sr: ['Šta treba promeniti:', '<opiši izmenu>'] },
      en: { whole: 'I want to change the spec. Change only what I describe below, show me just the changed part, and tell me if the change affects anything else in the spec.',
            part: 'I want to change this part of the spec. Change only what I describe below, show me just the changed part, and tell me if the change affects anything else in the spec.' },
      sr: { whole: 'Hoću da promenim specifikaciju. Promeni samo ono što opišem ispod, pokaži mi samo izmenjeni deo i reci mi da li izmena utiče na nešto drugo u specifikaciji.',
            part: 'Hoću da promenim ovaj deo specifikacije. Promeni samo ono što opišem ispod, pokaži mi samo izmenjeni deo i reci mi da li izmena utiče na nešto drugo u specifikaciji.' } },

    'p.write': { label: { en: 'Write the plan', sr: 'Napiši plan' },
      en: { whole: 'The spec is agreed. Write an implementation plan as a numbered list of small tasks, clear enough for someone who has never seen this project. For each task, give: what to change; the test that fails before the change and passes after it; how I know it is done. Include only what the spec asks for, and repeat nothing. No code yet.' },
      sr: { whole: 'Specifikacija je dogovorena. Napiši plan izrade kao numerisanu listu malih zadataka, dovoljno jasnu da je prati neko ko prvi put vidi ovaj projekat. Za svaki zadatak navedi: šta se menja; test koji pada pre izmene, a prolazi posle nje; kako znam da je gotovo. Samo ono što specifikacija traži, bez ponavljanja. Još bez koda.' } },
    'p.smaller': { label: { en: 'Smaller tasks', sr: 'Manji zadaci' },
      en: { whole: 'The tasks in the plan are too big for me. Split every task that takes more than about 30 minutes into smaller ones, keep the numbering in order, and show me the whole plan again.' },
      sr: { whole: 'Zadaci u planu su mi preveliki. Svaki zadatak koji traje duže od oko 30 minuta podeli na manje, zadrži redosled brojeva i pokaži mi ceo plan ponovo.' } },
    'p.cut': { label: { en: 'Cut what we don’t need', sr: 'Izbaci višak' },
      en: { whole: 'Go through the plan and remove every task the spec doesn’t ask for: nothing added just in case. Show me the shorter plan, and list in one line what you removed.' },
      sr: { whole: 'Prođi kroz plan i izbaci svaki zadatak koji specifikacija ne traži: ništa „za svaki slučaj“. Pokaži mi kraći plan i u jednom redu navedi šta je izbačeno.' } },

    'k.start': { label: { en: 'Start the task', sr: 'Počni zadatak' },
      en: { whole: 'Let’s start with the first task of the plan, and only that one. Write the test first, tell me how to run it and what failure I should see, and wait for my result before you write the code.',
            part: 'Let’s do this task, and only this one. Write the test first, tell me how to run it and what failure I should see, and wait for my result before you write the code.' },
      sr: { whole: 'Hajde da počnemo prvi zadatak iz plana, i samo njega. Prvo napiši test, reci mi kako da ga pokrenem i koju grešku treba da vidim, pa sačekaj moj rezultat pre nego što napišeš kod.',
            part: 'Hajde da uradimo ovaj zadatak, i samo njega. Prvo napiši test, reci mi kako da ga pokrenem i koju grešku treba da vidim, pa sačekaj moj rezultat pre nego što napišeš kod.' } },
    'k.result': { label: { en: 'Here is the test result', sr: 'Evo rezultata testa' }, when: 'code',
      slot: { en: ['The output:', '<paste it here>'], sr: ['Rezultat:', '<nalepi ga ovde>'] },
      en: { whole: 'Here is what I get when I run it. If the result is what we expected, take the next step of this task. If not, first tell me what it means.' },
      sr: { whole: 'Evo šta dobijam kad pokrenem. Ako je rezultat očekivan, pređi na sledeći korak ovog zadatka. Ako nije, prvo mi reci šta znači.' } },
    'k.next': { label: { en: 'Next task', sr: 'Sledeći zadatak' },
      en: { whole: 'This task is done. Move on to the next task of the plan the same way: the test first, then wait for my result before the code.' },
      sr: { whole: 'Ovaj zadatak je gotov. Pređi na sledeći zadatak iz plana na isti način: prvo test, pa sačekaj moj rezultat pre koda.' } },

    'r.last': { label: { en: 'Review the last task', sr: 'Pregledaj poslednji zadatak' }, when: 'code',
      en: { whole: 'Review the task you just finished as if it were someone else’s work. Does it do exactly what the plan says, and nothing more? Does its test fail without the change? List up to 3 problems, most important first, and fix only the ones I confirm.' },
      sr: { whole: 'Pregledaj upravo završen zadatak kao da je tuđi rad. Da li radi tačno ono što plan kaže, i ništa više? Da li njegov test pada bez izmene? Navedi najviše 3 problema, najvažnije prvo, i ispravi samo one koje potvrdim.' } },
    'r.spec': { label: { en: 'Check it against the spec', sr: 'Uporedi sa specifikacijom' },
      en: { whole: 'Compare what we have built so far with the spec. List what is missing, what works differently from the spec, and what was added that the spec doesn’t ask for. Up to 5 items, most important first. Don’t change anything yet.' },
      sr: { whole: 'Uporedi ono što je do sada napravljeno sa specifikacijom. Navedi šta nedostaje, šta radi drugačije nego u specifikaciji i šta je dodato, a specifikacija to ne traži. Najviše 5 stavki, najvažnije prvo. Još ništa ne menjaj.' } },
    'r.circle': { label: { en: 'We’re going in circles', sr: 'Vrtimo se u krug' },
      en: { whole: 'We keep coming back to the same problem. Stop and sum up in a few short lines what this task should do, what has been tried, and why it failed. Then suggest one different approach and wait for my OK before any code.' },
      sr: { whole: 'Stalno se vraćamo na isti problem. Stani i u par kratkih redova sažmi šta ovaj zadatak treba da radi, šta je do sada probano i zašto nije uspelo. Zatim predloži jedan drugačiji pristup i sačekaj moje „ok“ pre bilo kakvog koda.' } }
  });
  /* "Building" is a thing named (an app, a site, a script) or a build verb on
     a reply that already holds code. A verb alone is not enough ("napravi mi
     tabelu" is not a project), and neither is code alone: a code reply is the
     "It didn't work" door's home ground, and opening a debugging user on the
     WebPowers tab every time would make the one-tap cost a constant tax.
     Stems match the start of a word, so Serbian with and without diacritics
     and every case ending are one entry; short words match whole. */
  const WP_NOUN_STEMS = ['aplikacij', 'website', 'webapp', 'webshop', 'sajt', 'script', 'skript', 'extension', 'ekstenzij',
    'plugin', 'backend', 'frontend', 'database', 'dashboard', 'prototyp', 'prototip', 'igric', 'chatbot', 'cetbot', 'četbot'];
  const WP_NOUN_WORDS = new Set(['app', 'apps', 'api', 'bot', 'web', 'veb', 'mvp', 'saas', 'cli', 'game']);
  const WP_VERB_STEMS = ['build', 'develop', 'implement', 'coding', 'naprav', 'pravim', 'pravimo', 'izrad', 'gradim',
    'razvij', 'razvoj', 'programir', 'isprogramir', 'kodir', 'iskodir'];
  function wpBuilding(texts, shape) {
    let noun = false, verb = false;
    for (const t of texts || []) {
      for (const w of String(t || '').toLowerCase().match(/\p{L}+/gu) || []) {
        if (WP_NOUN_WORDS.has(w) || WP_NOUN_STEMS.some(s => w.startsWith(s))) noun = true;
        if (WP_VERB_STEMS.some(s => w.startsWith(s))) verb = true;
      }
    }
    return noun || (verb && !!(shape && shape.code));
  }
  /* end of the questions-card pure block */

  /* The page side: the four facts, read when the card opens (the DOM is
     settled by then, and a reply nobody opens is never read for them). The
     row anchor holds every response block of this turn, so a list broken by
     a code block is still seen whole. */
  function qcShapeOf(anchor) {
    const blocks = anchor ? outerReplies(anchor.querySelectorAll(RESPONSE_SEL)) : [];
    if (!blocks.length && anchor && anchor.matches && anchor.matches(RESPONSE_SEL)) blocks.push(anchor);
    const lists = [];
    let code = false;
    for (const b of blocks) {
      if (b.querySelector('pre')) code = true;
      for (const ol of b.querySelectorAll('ol')) {
        if (ol.closest('pre') || (ol.parentElement && ol.parentElement.closest('ol,ul'))) continue;
        const items = [...ol.children].filter(li => li.tagName === 'LI').map(li => li.textContent || '');
        lists.push({ start: parseInt(ol.getAttribute('start') || '1', 10) || 1, items });
      }
    }
    let lastText = '';
    const last = blocks[blocks.length - 1];
    if (last) {
      const els = [...last.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, blockquote')]
        .filter(e => !e.closest('pre') && (e.textContent || '').trim());
      lastText = els.length ? els[els.length - 1].textContent : (last.textContent || '');
    }
    return { list: qcSequence(lists), code, question: qcEndsWithQuestion(lastText) };
  }

  /* The user's selection in a reply, kept for two minutes: on Android the tap
     that opens the card clears the selection first, so reading it at the tap
     would always find nothing. Only text inside a response block counts, and
     only for the card of that same turn; the quote shows on the card with an
     × so a stale one is one tap from gone. */
  const QC_SEL_TTL_MS = 120000;
  let qcSel = null;
  document.addEventListener('selectionchange', () => {
    try {
      if (!settings.enabled) return;
      const s = window.getSelection();
      if (!s || s.isCollapsed) return;
      const text = String(s).replace(/\s+/g, ' ').trim();
      const n = s.anchorNode;
      const el = n && (n.nodeType === 1 ? n : n.parentElement);
      const block = text && el && el.closest ? el.closest(RESPONSE_SEL) : null;
      if (block) qcSel = { text, block, t: Date.now() };
    } catch { /* a selection API quirk must never break the page */ }
  });
  function qcSelectionFor(anchor) {
    if (!qcSel || Date.now() - qcSel.t > QC_SEL_TTL_MS) return null;
    if (!qcSel.block.isConnected || !anchor || !(anchor === qcSel.block || anchor.contains(qcSel.block))) return null;
    return qcSel.text;
  }

  /* Page memory only — nothing here is stored. Read on the diag card. */
  const qcStats = { opens: 0, inserts: 0, last: null };
  const qcCircles = new Map();     // conversation path -> inserts from "It didn't work"; 'wp:' + path -> WebPowers task inserts
  const circleKey = door => (door === 'task' || door === 'review' ? 'wp:' : '') + location.pathname;
  const qcLangPick = new Map();    // conversation path -> language picked on the chip
  function qcNavSr() {
    try { return /^(sr|hr|bs|sh|cnr)\b/i.test(navigator.language || ''); } catch { return false; }
  }
  function qcUserLang(ctx) {
    const picked = qcLangPick.get(location.pathname);
    const api = ctx && ctx.api && ctx.api.turns ? ctx.api.turns.slice(-3).map(t => t.text) : null;
    const texts = api && api.length ? api : lastTurns(3);
    const detected = qcLang(texts, qcNavSr() ? 'sr' : 'en');
    /* The EN|SR chip shows only where Serbian is plausible; for any other
       language the card speaks English and asks for the reply in theirs. */
    return { lang: picked || detected, plain: qcPlain(texts), srPossible: detected === 'sr' || qcNavSr() || picked === 'sr', texts };
  }

  /* The card itself. Built with createElement and textContent only: every
     label is ours, but the quote and the step heads are page text. */
  function qcOpen(slot, anchor, ctx, done) {
    const L0 = qcUserLang(ctx);
    const st = {
      lang: L0.lang, plain: L0.plain, srPossible: L0.srPossible,
      shape: qcShapeOf(anchor), sel: qcSelectionFor(anchor),
      door: null, sub: null, pick: null, tab: 'qc'
    };
    /* WebPowers opens first when the user is building something; the other
       tab is one tap away either way (docs/webpowers-spec.md). */
    st.tab = wpBuilding(L0.texts, st.shape) ? 'wp' : 'qc';
    ctx.qcShape = st.shape;
    qcStats.opens++;
    console.log('[CONTEXA] questions — opened', JSON.stringify({ list: st.shape.list ? st.shape.list.length : 0,
      code: st.shape.code, question: st.shape.question, sel: !!st.sel, lang: st.lang, plain: st.plain, tab: st.tab }));
    const ui = () => QC_UI[st.lang === 'sr' ? 'sr' : 'en'];
    const tx = s => (st.plain && st.lang === 'sr' ? qcStrip(s) : s);
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const btn = (cls, text, onClick, aria) => {
      const b = el('button', cls, text); b.type = 'button';
      if (aria) b.setAttribute('aria-label', aria);
      b.addEventListener('click', onClick); return b;
    };
    const panel = el('div', 'qc');
    panel.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } });
    slot.replaceChildren(panel);
    draw();

    function draw() {
      panel.replaceChildren();
      const u = ui();
      const door = st.door ? qcDoor(st.door) : null;
      const wu = WP_UI[st.lang === 'sr' ? 'sr' : 'en'];
      const sub = st.sub ? QC_LEAVES[st.sub] : null;
      const head = el('div', 'qc-head');
      if (door) head.appendChild(btn('qc-ic', '‹', () => { if (st.sub) st.sub = null; else { st.door = null; st.pick = null; } draw(); }, tx(u.back)));
      if (door) {
        head.appendChild(el('span', 'qc-q', sub ? qcLabel(sub.next.q, st.lang, st.plain) : qcLabel(door.q, st.lang, st.plain)));
      } else {
        /* Two tabs where the title was: today's doors and WebPowers. */
        const tabs = el('span', 'qc-q qc-tabs');
        for (const [id, name] of [['qc', wu.tabCard], ['wp', wu.tabWp]]) {
          const b = btn('qc-tab', tx(name), () => { st.tab = id; draw(); });
          b.setAttribute('aria-pressed', st.tab === id ? 'true' : 'false');
          if (id === 'qc') b.title = tx(u.title);
          tabs.appendChild(b);
        }
        head.appendChild(tabs);
      }
      if (st.srPossible) {
        head.appendChild(btn('qc-ic qc-lang', st.lang === 'sr' ? 'EN' : 'SR', () => {
          st.lang = st.lang === 'sr' ? 'en' : 'sr';
          qcLangPick.set(location.pathname, st.lang);
          draw();
        }));
      }
      head.appendChild(btn('qc-ic', '×', () => done(null), tx(u.close)));
      panel.appendChild(head);

      if (st.sel) {
        const q = el('div', 'qc-quote');
        q.appendChild(el('span', null, tx(u.about) + (st.lang === 'sr' ? ' „' + st.sel + '“' : ' “' + st.sel + '”')));
        q.appendChild(btn('qc-ic', '×', () => { st.sel = null; draw(); }, tx(u.clear)));
        panel.appendChild(q);
      }
      if (!door && qcStats.opens <= 2) panel.appendChild(el('div', 'qc-hint', tx(u.hint)));

      const opts = el('div', 'qc-opts');
      if (!door) {
        opts.classList.add('grid');
        for (const d of st.tab === 'wp' ? WP_DOORS : qcDoors(st.shape)) {
          const b = btn('qc-opt' + (d.when ? ' wide' : ''), qcLabel(d.label, st.lang, st.plain), () => { st.door = d.id; draw(); });
          opts.appendChild(b);
        }
      } else {
        if (!sub && door.ref && st.shape.list && !st.sel) panel.appendChild(refRow(door, u));
        const ids = sub ? sub.next.leaves : qcLeaves(door.id, st.shape, qcCircles.get(circleKey(door.id)) || 0);
        for (const id of ids) {
          const leaf = QC_LEAVES[id];
          const word = id === 'u.words' ? shortSel() : null;
          const label = word ? qcFill(leaf.wordLabel[st.lang === 'sr' ? 'sr' : 'en'], { w: word }, st.plain && st.lang === 'sr')
            : qcLabel(leaf.label, st.lang, st.plain);
          opts.appendChild(btn('qc-opt', label, () => pickLeaf(id, door)));
        }
      }
      panel.appendChild(opts);
      const first = panel.querySelector('.qc-opt');
      if (first && panel.isConnected) try { first.focus({ preventScroll: true }); } catch {}
    }

    function refRow(door, u) {
      const wrap = el('div');
      const row = el('div', 'qc-ref');
      row.appendChild(el('span', null, tx(door.ref === 'step' ? u.step : door.ref === 'task' ? u.task : u.part)));
      const all = btn('qc-num', tx(u.all), () => { st.pick = null; draw(); });
      all.setAttribute('aria-pressed', st.pick ? 'false' : 'true');
      row.appendChild(all);
      st.shape.list.forEach((h, i) => {
        const b = btn('qc-num', String(i + 1), () => { st.pick = i + 1; draw(); });
        b.setAttribute('aria-pressed', st.pick === i + 1 ? 'true' : 'false');
        row.appendChild(b);
      });
      wrap.appendChild(row);
      if (st.pick) wrap.appendChild(el('div', 'qc-cap', st.pick + ' — ' + st.shape.list[st.pick - 1]));
      return wrap;
    }

    function shortSel() {
      if (!st.sel) return null;
      const words = st.sel.split(/\s+/).filter(Boolean);
      return words.length && words.length <= QC_WORD_MAX && st.sel.length <= 60 ? st.sel : null;
    }

    function pickLeaf(id, door) {
      const leaf = QC_LEAVES[id];
      if (leaf.next) { st.sub = id; draw(); return; }
      const opt = { plain: st.plain };
      const word = id === 'u.words' ? shortSel() : null;
      if (word) opt.word = word;
      else if (st.sel) opt.ref = { kind: 'sel', text: st.sel };
      else if (st.pick && door.ref && st.shape.list) opt.ref = { kind: door.ref, n: st.pick, head: st.shape.list[st.pick - 1] };
      const msg = qcCompose(id, st.lang, opt);
      const u = ui();
      let note;
      if (insertPrompt(msg)) {
        note = tx(/<[^>]+>/.test(msg) ? u.doneSlot : u.done);
      } else {
        note = tx(u.failed);
        try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(msg); note = tx(u.copied); } } catch {}
      }
      qcStats.inserts++; qcStats.last = id;
      if ((door.id === 'w' && id !== 'w.circle') || door.id === 'task') qcCircles.set(circleKey(door.id), (qcCircles.get(circleKey(door.id)) || 0) + 1);
      console.log('[CONTEXA] questions — wrote', id, st.lang + (st.plain ? ' (plain)' : ''), opt.ref ? opt.ref.kind : opt.word ? 'word' : 'whole', msg.length, 'chars');
      done(note);
    }
  }

  /* ---------------- rendering -------------------------------------------- */
  /* 0.9.30: one card for the page, mounted above the composer, replacing the
     row-under-every-reply model. Owner's call, and it has a second payoff — a
     virtualised transcript (Claude Code sessions) forbids injecting into rows,
     and this is the placement that scope concluded was required.
     Consequences, all deliberate: only the newest reply has a card; nothing
     accumulates when you scroll back; there is exactly ONE node, so a new reply
     replaces the previous card instead of stacking under it. */
  function mountHost() {
    if (!composer || !composer.isConnected) composer = findComposer();
    if (!composer) return null;
    let n = composer;
    for (let i = 0; i < 6 && n.parentElement; i++) {
      const p = n.parentElement;
      if (p.tagName === 'MAIN' || p === document.body) break;
      n = p;
    }
    return n;
  }

  /* 0.9.33 — the card mounts above the composer, which is sticky, so before
     this it sat in view permanently and ate ~150px of reading space while you
     scrolled back through a conversation. A regression introduced by 0.9.30's
     placement and not noticed until the owner hit it.

     Hide when the anchored reply leaves the viewport, NOT while scrolling:
     hiding during scroll would also hide the card while you scroll down toward
     it — exactly when you want it — and would flicker on every small nudge. */
  /* 0.9.42 — hidden the moment the page moves, back when it stops.

     0.9.33 hid the card once the anchored turn left the viewport, and 0.9.41
     fixed that rule to cover both directions. Both were the wrong RULE. The
     owner's requirement, twice stated and twice built around: "invisible while
     scrolling through text", "invisible as soon as she appears over the text."
     The card sits over the conversation, so ANY scroll is someone trying to
     read what is behind it — position is not the question, motion is.

     Position still decides the resting state: after scrolling stops, the card
     returns only if the turn it belongs to is actually on screen. So reading
     back through history leaves it hidden, and scrolling down to the newest
     reply brings it back. */
  /* 0.9.46 — the card hides because text is up against it, not because the page
     moved. Three rules were tried and all three were about MOTION or about the
     anchored turn's position; the owner's actual complaint was that a single
     wheel notch made it blink, and that what should hide it is having a wall of
     conversation pressed against it.

     Why it cannot collapse. Every earlier version measured something the card
     itself changes: collapse it and the conversation area grows, so the reading
     that caused the hide reverses, so it shows, so it collapses again. The
     flicker was that loop. The fix is not a timer — it is measuring how far the
     reader is from the BOTTOM of the conversation, and separating the two
     thresholds by more than the card's own height. A collapse can move the
     reading by at most the card's height, which is by construction not enough
     to cross back. No timers, no debounce, no quiet window: the hysteresis is
     the whole mechanism. */
  const SHOW_WITHIN = 140;       // this close to the bottom, nothing is in the way
  const HYSTERESIS = 60;         // margin on top of the card's height
  let scrollWatch = null;

  function findScroller(from) {
    let n = from;
    while (n && n !== document.body) {
      const st = getComputedStyle(n);
      if (/(auto|scroll|overlay)/.test(st.overflowY) && n.scrollHeight - n.clientHeight > 40) return n;
      n = n.parentElement;
    }
    return document.scrollingElement || document.documentElement;
  }

  function watchScroll(anchor, holder) {
    if (scrollWatch) { removeEventListener('scroll', scrollWatch, true); scrollWatch = null; }
    if (!anchor || !anchor.getBoundingClientRect) return;
    const wrap = holder.shadowRoot && holder.shadowRoot.querySelector('.wrap');
    if (!wrap) { console.warn('[CONTEXA] scroll watcher found no .wrap — not watching'); return; }
    let queued = false, cardH = 160, scroller = null;

    /* Never vanish under someone mid-answer. Focus inside the card, or a
       partly-typed free-text answer, outranks the geometry entirely. */
    const busy = () => {
      const root = holder.shadowRoot;
      return !!(root && (root.activeElement ||
        [...root.querySelectorAll('input')].some(el => el.value.trim())));
    };

    const setAway = (on, why) => {
      if (wrap.classList.contains('away') === on) return;
      wrap.classList.toggle('away', on);
      if (why) console.log('[CONTEXA]', on ? 'hidden —' : 'shown —', why);
    };

    const unbind = () => { removeEventListener('scroll', scrollWatch, true); scrollWatch = null; };

    const evaluate = () => {
      queued = false;
      if (!holder.isConnected || !anchor.isConnected) return unbind();
      if (busy()) { setAway(false, 'answering'); return; }
      // Remember the card's real height while it still has one.
      if (!wrap.classList.contains('away')) {
        const h = holder.getBoundingClientRect().height;
        if (h > 40) cardH = h;
      }
      if (!scroller || !scroller.isConnected) scroller = findScroller(anchor);
      const fromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      const hideAt = SHOW_WITHIN + cardH + HYSTERESIS;
      if (fromBottom > hideAt) setAway(true, 'conversation is up against the card');
      else if (fromBottom < SHOW_WITHIN) setAway(false, 'nothing in the way');
      // Between the two: leave it exactly as it is. That gap is the mechanism.
    };

    scrollWatch = () => { if (!queued) { queued = true; requestAnimationFrame(evaluate); } };
    addEventListener('scroll', scrollWatch, { capture: true, passive: true });
    /* 0.9.43 — never born hidden: an invisible card is indistinguishable from a
       dead extension. The first scroll decides its fate, not its arrival. */
    setAway(false);
  }

  function shell(anchor, mode) {
    const host = mountHost();
    if (!host) {
      console.warn('[CONTEXA] no composer found — card not mounted');
      return null;
    }
    for (const old of document.querySelectorAll('[data-contexa]')) old.remove();
    const holder = document.createElement('div');
    holder.setAttribute('data-contexa', 'steps');
    holder.setAttribute('data-cx-mode', mode);
    /* Every card — see armDiag. Done here, once, rather than in each renderer. */
    /* round 2 — modest lift. claude.ai draws sticky/gradient chrome around
       the composer, and a sibling overlay that catches pointer events would
       eat :hover on the mascot while looking like nothing (field: gesture
       fired once per load, never again; a clean Chromium re-fires every
       time). Above page text, below claude.ai overlays/modals — §1e. */
    holder.style.position = 'relative';
    holder.style.zIndex = '5';
    const root = holder.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    root.appendChild(style);
    const wrap = document.createElement('div');
    wrap.className = 'wrap';
    wrap.dataset.theme = isDark() ? 'dark' : 'light';
    /* 0.9.47 — the theme was decided once and never revisited, so switching
       claude.ai between light and dark left the open card in the old palette
       until the next reply. Follow it instead. */
    if (window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const sync = () => { if (wrap.isConnected) wrap.dataset.theme = isDark() ? 'dark' : 'light'; };
      if (mq.addEventListener) mq.addEventListener('change', sync);
      themeObserver.disconnect();
      themeObserver.observe(document.documentElement,
        { attributes: true, attributeFilter: ['class', 'style', 'data-mode', 'data-theme'] });
      themeSync = sync;
    }
    root.appendChild(wrap);
    host.before(holder);
    armDiag(wrap, wrap, null);
    /* 0.9.44 — the render path had no voice. `[CONTEXA] grounding` proved a card
       had been EARNED, and nothing said whether one was ever SEEN. Two states
       that look identical from the console are exactly what this project keeps
       paying for, so both ends of the pipe now speak. */
    /* 0.9.51 — the version, stamped where every reading starts. Two separate
       measurements were lost without it. First, a Web Store install (0.9.32)
       ran alongside the unpacked build for two sessions, double-billing every
       reply and interleaving two sets of counts in one console; it was caught
       only by noticing that `grounding` printed at two different LINE NUMBERS
       and grepping every shipped zip to date them. Second, 0.9.50 changed
       prompt text only — content.js stayed byte-identical to 0.9.49, so the
       line numbers were the same and no reading taken that evening could say
       which prompt produced it.
       Line numbers were doing this job by accident and they only work when the
       code moves. This says it outright, and a second CONTEXA in the page now
       announces itself on the first card it mounts. */
    {
      const r = anchor && anchor.getBoundingClientRect
        ? anchor.getBoundingClientRect() : null;
      let v = '?';
      try { v = chrome.runtime.getManifest().version; } catch (e) { /* orphaned script */ }
      console.log('[CONTEXA] card mounted', 'v' + v, mode,
        r ? 'anchor top=' + Math.round(r.top) + ' bottom=' + Math.round(r.bottom)
          : 'no anchor rect',
        'viewport=' + (innerHeight || 0),
        'connected=' + holder.isConnected);
    }
    requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('show')));
    watchScroll(anchor, holder);
    return wrap;
  }

  /* 0.9.70 — every dark paint here goes through a paint server, and that is
     load-bearing, not decoration. A phone running the browser's force-dark
     ("night mode") erased the mascot's face: pupils vanished, the mouth turned
     white. Chromium force-dark classifies each paint into one of two roles and
     inverts on Rec.601 brightness B = .299R + .587G + .114B — a FLAT fill or
     stroke is a foreground, inverted iff B < 150; the output of a PAINT SERVER
     (fill="url(#...)") is a background, inverted iff B > 205. So flat #000
     pupils invert to pure white and disappear into the white sclera, while the
     body has always been safe: it was already a gradient.
     0.9.69 read the same symptom as an anti-aliasing problem and made the ink
     DARKER, which is exactly backwards — lower B is further under the
     threshold, so the fix is what turned "pale" into "gone".
     A sweep of all 16,777,216 sRGB colours says no flat colour can be picked
     out of this: zero of them hold 4.5:1 against the white sclera in all four
     render modes (best is 3.13:1). The escape is the ROLE, not the colour.
     Wrapped in a two-stop gradient of one colour, #000 stays #000 under every
     inversion method, pixel for pixel, and renders flat as before.
     The asymmetry is the trap: white must stay FLAT (255 >= 150, safe as a
     foreground; as a gradient stop its 255 clears 205 and the whole eye
     inverts to near-black). extension/test.mjs guards both directions.
     gradientUnits="userSpaceOnUse" because an objectBoundingBox paint server
     paints NOTHING when a shape's box is flat in either axis — the mouth is
     1.25 units tall today, and one "straighten the smile" edit away from
     invisible in every mode, force-dark or not.
     Known ceiling, so it is not re-derived as a bug later: a remapper that
     inverts even pure white as a foreground would darken the sclera and leave
     the pupils black (1.12:1). No role assignment survives both ends — white
     is only safe flat, dark ink only as a paint server. Windows
     forced-colors mode is a separate subsystem this does not address, and
     could not be exercised on the build these measurements came from. */
  const MASCOT_SVG = `<svg width="58" height="50" viewBox="0 0 58 50" aria-hidden="true">
  <defs><linearGradient id="ctxaMg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#19c3ad"/><stop offset=".55" stop-color="#2a9fd0"/><stop offset="1" stop-color="#6a4fe0"/>
  </linearGradient>
  <linearGradient id="ctxaPg" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="58" y2="0">
    <stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#000"/>
  </linearGradient>
  <linearGradient id="ctxaOg" gradientUnits="userSpaceOnUse" x1="27.5" y1="31" x2="34.5" y2="33">
    <stop offset="0" stop-color="#19c3ad"/><stop offset="1" stop-color="#6a4fe0"/>
  </linearGradient>
  <linearGradient id="ctxaWg" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="58" y2="0">
    <stop offset="0" stop-color="#8f7cf0"/><stop offset="1" stop-color="#8f7cf0"/>
  </linearGradient></defs>
  <path d="M42.5 12.5 A17 17 0 1 0 42.5 37.5" fill="none" stroke="url(#ctxaMg)" stroke-width="11" stroke-linecap="round"/>
  <path d="M40 11 A15.5 15.5 0 0 0 14 17" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="1.6" stroke-linecap="round"/>
  <g class="ctxa-mas-pup">
    <g><ellipse cx="26" cy="22.5" rx="4.4" ry="5.2" fill="#fff"/>
       <circle cx="26.4" cy="23.4" r="2.5" fill="url(#ctxaPg)"/>
       <circle cx="25.6" cy="22.3" r=".9" fill="#fff" opacity=".95"/></g>
    <g class="ctxa-mas-wink"><ellipse cx="36" cy="22.5" rx="4.4" ry="5.2" fill="#fff"/>
       <circle cx="36.4" cy="23.4" r="2.5" fill="url(#ctxaPg)"/>
       <circle cx="35.6" cy="22.3" r=".9" fill="#fff" opacity=".95"/></g>
  </g>
  <path d="M27.5 31 Q31 33.5 34.5 31" stroke="url(#ctxaOg)" stroke-width="2.5" fill="none" stroke-linecap="round"/>
  <ellipse class="ctxa-mas-whisp" cx="39.6" cy="30.2" rx="2.4" ry="1.6" fill="url(#ctxaWg)"/>
</svg>`;

  function renderTrigger(anchor, ctx) {
    lastCtx = ctx;
    const wrap = shell(anchor, 'ai');
    if (!wrap) return;
    wrap.innerHTML = `<div class="label"><b>✦</b> CONTEXA</div>` +
      `<div class="chips"></div>`;
    weightLine(wrap.querySelector('.label'), anchor, ctx);
    wrap.querySelector('.label').title = threadNote();
    refineThread(anchor, ctx);
    const slot = document.createElement('span');
    slot.className = 'ctxa-mas-slot';
    wrap.querySelector('.chips').appendChild(slot);
    idle();

    function idle(note) {
      /* 0.9.55 §1 — the mascot IS the trigger. Since the questions card it
         opens that card instead of calling a model: nothing leaves the page,
         before the click or after it. It is a real <button>, so Enter/Space
         fire natively. The bubble whispers 'What now? ✦' (in the user's
         language) and the aria-label says the same; on a touch screen, where
         there is no hover, the words stand beside the face, because a tap
         that would reveal them already opens the card. askNow (the old row
         of model-written moves) stays in the file, unreachable, until the
         worker that serves 0.9.99 installs is retired. */
      /* WebPowers: when the user is building something the bubble asks
         "Building something?" instead — the pitch's "triggers automatically".
         The reply's shape is read here for that one bit; it is a local DOM
         read and nothing leaves the page. */
      const qcl = qcUserLang(ctx);
      const building = wpBuilding(qcl.texts, anchor ? qcShapeOf(anchor) : null);
      const name = (building ? WP_UI : QC_UI)[qcl.lang === 'sr' ? 'sr' : 'en'].bubble;
      const shown = qcl.plain && qcl.lang === 'sr' ? qcStrip(name) : name;
      const chip = document.createElement('button');
      chip.className = 'ctxa-mas';
      chip.setAttribute('aria-label', shown);
      chip.innerHTML = MASCOT_SVG +
        '<span class="ctxa-mas-bubble"></span><span class="ctxa-mas-label"></span>';
      chip.querySelector('.ctxa-mas-bubble').append(shown + ' ', Object.assign(document.createElement('b'), { textContent: '✦' }));
      chip.querySelector('.ctxa-mas-label').textContent = shown;
      chip.addEventListener('click', () => {
        if (chip.disabled) return;
        chip.classList.add('ctxa-hop');
        qcOpen(slot, anchor, ctx, (doneNote) => {
          idle(doneNote);
          if (!doneNote) { const m = slot.querySelector('.ctxa-mas'); if (m) try { m.focus({ preventScroll: true }); } catch {} }
        });
      });
      /* round 2 — the field showed the hover gesture firing once per page
         load and never again on that machine; a clean Chromium re-fires it
         on every entry (probed three hovers, normal and reduced-motion), so
         the cause is environmental. Harden anyway: the gesture is driven by
         a class the button toggles itself, with a forced reflow between
         remove and add so the one-shot wink RESTARTS deterministically on
         every entry — and keyboard focus gets the same. Appearance only: no
         call, no fetch, nothing leaves the page. */
      const peekOn = () => {
        chip.classList.remove('ctxa-peek');
        void chip.offsetWidth;
        chip.classList.add('ctxa-peek');
      };
      const peekOff = () => chip.classList.remove('ctxa-peek');
      chip.addEventListener('mouseenter', peekOn);
      chip.addEventListener('mouseleave', peekOff);
      chip.addEventListener('focus', peekOn);
      chip.addEventListener('blur', peekOff);
      slot.replaceChildren(chip);
      if (note) {
        const n = document.createElement('span');
        n.className = 'qc-done';
        n.textContent = note;
        slot.appendChild(n);
      }
    }
  }

  /* v2 — the mined row. Same flat row as the chip row above and deliberately
     so: this is the shape the pivot keeps, and it already works. What differs
     is where the items came from (the session, not the reply) and what a click
     costs (nothing).

     No pencil. The fifth chip is gone with the interview, which means this row
     is the only way anything reaches the message box — and on a session that
     mined nothing, renderNothing below leaves no row at all. That is the
     specced behaviour and the open question the field test is for. */
  function renderMoves(anchor, moves, ctx) {
    const wrap = shell(anchor, 'ai');
    if (!wrap) return;
    wrap.innerHTML = `<div class="label"><b>✦</b> CONTEXA</div>` +
      `<div class="chips"></div>`;
    /* The fork stays offered on the mined row: a long thread is long whether
       or not it earned moves, and the exit should not vanish because the
       menu arrived. */
    weightLine(wrap.querySelector('.label'), anchor, ctx);
    wrap.querySelector('.label').title = threadNote();
    const row = wrap.querySelector('.chips');
    for (const m of moves) appendIdeaChip(row, m);
  }

  /* Zero, said out loud. This used to remove the row outright, on the reasoning
     that a header over nothing reads as a broken card. True — but so does a UI
     that vanishes. The user CLICKED: they waited, they spent one of their
     twenty, and the row disappearing is indistinguishable from a crash. 0.9.53
     already recorded this shape once, about the predecessor of this exact
     state: "they ASKED, and a chip that answers a click by sitting there is a
     dead end." Silence was free while the row arrived unbidden. It stopped
     being free the moment it had to be asked for.

     It costs nothing to say. By the time we know the answer is empty the call
     is already paid for, so this is purely what gets drawn afterwards.

     What it must NOT become is an offer. No button, no chip class, no hover,
     no text that could be composed, and `pointer-events:none` so it cannot be
     clicked even by accident — every other renderQuiet mode has an action, and
     this one deliberately has none, because there is nothing here the user
     could do. A "nothing for now" element that looks pressable is a floor
     arriving through a side door, which is the shape MOVES_SYSTEM bans by name
     and the shape every floor this project has recorded started as.

     It leaves on its own. Saying its piece and then collapsing is the point:
     the row is gone either way, the difference is that the user knows why. */
  const NOTHING_LINGERS_MS = 4000;
  function renderNothing(anchor, why) {
    const wrap = shell(anchor, 'nothing');
    if (!wrap) return;
    const note = document.createElement('div');
    note.className = 'quiet nothing';
    /* Two wordings, because two different things happened. "Nothing for now."
       is the honest zero and stays exactly as it was — it is the common case
       and must not get noisier. The other says the model DID send moves and
       none survived the gate, which is a different fact and sometimes a
       defect: an incomplete verb list empties a row in a language the list does
       not know, and that failure is invisible if both cards read the same.

       Not written to explain gates to a user. Written so the difference is
       legible in a SCREENSHOT, since that is how this product is actually
       being field-tested and the console is not reachable there. */
    note.textContent = why === 'action' ? 'Nothing worth clicking here.'
      : why === 'fork' ? 'Nothing to carry over.'
      : 'Nothing for now.';
    wrap.appendChild(note);
    /* Reuses the scroll watcher's own fade rather than a second mechanism:
       `.away` already collapses height and hides from the tab order, which is
       what an element with nothing in it should do. */
    setTimeout(() => {
      if (!wrap.isConnected) return;
      wrap.classList.add('away');
      setTimeout(() => {
        for (const old of document.querySelectorAll('[data-contexa]')) {
          if (old.getAttribute('data-cx-mode') === 'nothing') old.remove();
        }
      }, 400);
    }, NOTHING_LINGERS_MS);
  }

  /* One mined idea. The whole prompt is already written, so the click composes
     and stops — no second call, no busy state, and no failure state, because
     there is nothing left that can fail. Three of the four earned move chips
     already behaved exactly this way before the pivot, inserting their text
     directly; this is that path, generalised to every item.

     `title` carries the full prompt, so hovering shows precisely what is about
     to land in the box. */
  function appendIdeaChip(row, m) {
    const chip = document.createElement('button');
    chip.className = 'chip move';
    chip.textContent = m.label;
    chip.title = m.text;
    chip.addEventListener('click', () => insertPrompt(m.text));
    row.appendChild(chip);
  }

  function renderQuiet(anchor, mode, reason, resp) {
    const wrap = shell(anchor, mode);
    if (!wrap) return;
    let body, btn = 'Settings', openUrl = null, doReload = false;
    if (mode === 'stale') {
      body = `CONTEXA was updated — reload this page to continue.`;
      btn = 'Reload';
    } else if (mode === 'quota') {
      /* This card is on the beginner surface, so it no longer pitches an API
         key — that is expert vocabulary, and the audience decision put it
         behind Advanced. Anyone who wants unlimited use finds it there. */
      /* The raw limit IS the headline number now. It was halved here because an
         interview spent two calls from the pool — one to write the questions,
         one to write the prompt — so the counter counted twice what the user
         experienced. Mining spends one call per reply and composes on the
         client, so the two numbers converged and the division became a lie in
         the user's favour's opposite direction: it would have told someone with
         20 replies left that they had 10.

         The unit changed with it. A call buys a look at one REPLY and returns
         up to four prompts the user may or may not take, so counting prompts
         would over-promise as badly as halving under-promised.

         And when the worker did not report a limit, no number is named. The
         old code fell back to a hard-coded 20, which is a second copy of a
         figure that lives in one place on purpose — the whole reason
         REPLIES_PER_DAY is derived rather than retyped. A vaguer true sentence
         beats a precise one this file cannot keep honest. */
      const limit = resp && resp.limit;
      body = limit
        ? `That’s all ${limit} free replies for today. They come back ${resetWording(resp && resp.resetsAt)}.`
        : `That’s all your free replies for today. They come back ${resetWording(resp && resp.resetsAt)}.`;
      btn = 'Settings';
    } else if (mode === 'unconfigured') {
      body = `CONTEXA isn’t connected to a backend yet. Add your own API key to use it now.`;
      btn = 'Add key';
    } else {
      /* The diagnostics stay — they have paid for themselves repeatedly — but
         they belong in the console, not in a card a beginner is reading. The
         first outside user this product ever had met the bare string
         "forbidden_origin" and had no idea he was simply running a dev copy.
         An error the reader cannot act on is worse than no error at all. */
      const d = resp && resp.diag;
      if (d) console.warn('[CONTEXA]', reason, d);
      const det = resp && resp.detail ? String(resp.detail).slice(0, 220) : '';
      if (det) console.warn('[CONTEXA] detail:', det);
      console.warn('[CONTEXA] error', reason);

      const said = humanError(reason);
      body = esc(said.text);
      btn = said.btn;
      if (said.reload) doReload = true;
      // Only this one has a fix the user can act on right now, so it gets a
      // real destination instead of the settings page.
      if (said.url) openUrl = said.url;
    }
    wrap.innerHTML = `<div class="quiet"><span><b style="color:var(--accent)">✦</b> ${body}</span>
      <button>${btn}</button></div>`;
    wrap.querySelector('button').addEventListener('click', () => {
      // no chrome.* on these two paths: they must work when the context is dead
      if (mode === 'stale' || doReload) return location.reload();
      if (openUrl) return window.open(openUrl, '_blank', 'noopener');
      try { chrome.runtime.sendMessage({ type: 'openOptions' }).catch(() => {}); } catch {}
    });
  }

  /* One plain sentence per failure, written for someone who has never seen an
     error code, plus the most useful button for that specific cause. Codes
     still go to the console for us. Anything unmapped falls back to a sentence
     that is at least honest and actionable. */
  const STORE_URL = 'https://chromewebstore.google.com/detail/phhamigkjeeabbjncpmhkppkjccfglhb';
  function humanError(code) {
    const c = String(code || '');
    if (/^forbidden_origin$/.test(c)) return {
      text: 'This copy of CONTEXA wasn’t installed from the Chrome Web Store, so it can’t use the free service. Install the store version and remove this one.',
      btn: 'Get CONTEXA', url: STORE_URL
    };
    if (/^(truncated|bad_json|no_steps|no_prompt|bad_response)$/.test(c)) return {
      text: 'Couldn’t write suggestions for this reply. Send another message and it’ll try again.',
      btn: 'Settings'
    };
    if (/^network$/.test(c) || /^proxy_5\d\d$/.test(c) || /^upstream_/.test(c)) return {
      text: 'Couldn’t reach the CONTEXA service. Check your connection and try again in a moment.',
      btn: 'Settings'
    };
    if (/^server_not_configured$/.test(c)) return {
      text: 'The CONTEXA service isn’t set up correctly right now. Nothing you can fix — try again later.',
      btn: 'Settings'
    };
    if (/^api_401$/.test(c) || /^no_key$/.test(c)) return {
      text: 'Your Anthropic API key was rejected. Check it in settings, or clear it to use the free service.',
      btn: 'Settings'
    };
    if (/^api_429$/.test(c)) return {
      text: 'Anthropic is rate-limiting your API key. Wait a moment and try again.',
      btn: 'Settings'
    };
    if (/^api_/.test(c)) return {
      text: 'Anthropic refused that request. If you set a model name in settings, check it’s spelled right.',
      btn: 'Settings'
    };
    if (/extension:/.test(c) || /^unknown_message$/.test(c)) return {
      // The sentence named the fix and the button did something else. Offer the
      // fix itself.
      text: 'CONTEXA lost its connection to this page. Reload the page to reconnect it.',
      btn: 'Reload', reload: true
    };
    return {
      text: 'Something went wrong generating suggestions. Send another message to try again.',
      btn: 'Settings'
    };
  }

  /* Turn the diagnostic into the one sentence that identifies the cause, rather
     than dumping fields and leaving the reader to infer it. The three causes of a
     truncation need different fixes, so naming which one occurred is the whole
     point of collecting this. */
  function explainDiag(d) {
    const at = d.out != null && d.ceiling != null && d.out >= d.ceiling;
    const bits = [];
    if (!d.hadJson && d.len === 0) {
      bits.push('the model returned no text at all');
      if (d.blocks && d.blocks.length && !d.blocks.includes('text')) {
        bits.push(`output was ${d.blocks.join(' + ')}, not text`);
      }
    } else if (!d.hadJson) {
      bits.push(`the model wrote ${d.len} characters of prose without starting any JSON`);
    } else if (d.steps === 0) {
      bits.push(`JSON started but no step was named in ${d.len} characters`);
    } else {
      bits.push(`${d.steps} step(s) started, none completed, in ${d.len} characters`);
    }
    if (d.out != null) bits.push(`${d.out} output tokens${at ? ` — at the ${d.ceiling} ceiling` : ''}`);
    return bits.join('; ') + '.';
  }

  // "in 3 hours" reads better than a raw UTC timestamp.
  function resetWording(iso) {
    const t = iso ? Date.parse(iso) : NaN;
    if (isNaN(t)) return 'at midnight UTC';
    const mins = Math.max(1, Math.round((t - Date.now()) / 60000));
    if (mins < 60) return `in ${mins} min`;
    const hrs = Math.round(mins / 60);
    return `in ${hrs} hour${hrs === 1 ? '' : 's'}`;
  }

  // Say it once, then go quiet for the rest of the page's life.
  function goStale(anchor) {
    if (staleNotified) return standDown();
    staleNotified = true;
    renderQuiet(anchor, 'stale');
    standDown();
  }

  /* Returns whether a composer took the text, so the questions card can fall
     back to the clipboard and say so instead of claiming it landed. */
  function insertPrompt(text) {
    if (!composer || !composer.isConnected) composer = findComposer();
    if (!composer) return false;
    composer.focus();
    const sel = window.getSelection();
    const existing = (composer.textContent || '').trim();
    /* Design-review item #4, verified real in 0.9.22: this used to select-all
       and type over whatever was in the composer — the one path where CONTEXA
       could destroy the user's own words. Never replace a non-empty draft:
       append below it instead. The user deletes what they don't want; nothing
       is ever lost. */
    if (existing) {
      const range = document.createRange();
      range.selectNodeContents(composer);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
      text = '\n\n' + text;
    } else {
      sel.selectAllChildren(composer);
    }
    // execCommand cooperates with ProseMirror; fall back to textContent
    if (!document.execCommand('insertText', false, text)) {
      composer.textContent = existing ? composer.textContent + text : text;
    }
    composer.dispatchEvent(new InputEvent('input', { bubbles: true }));
    return true;
  }

  /* ---------------- lifecycle -------------------------------------------- */
  function tick() {
    if (!contextAlive()) return standDown(true);   // keep observing to deliver the notice
    if (!settings.enabled) return;
    const el = findComposer();
    if (el && el !== composer) { composer = el; watchReplies(); }
    if (composer && !composer.isConnected) composer = null;
    if (composer && wantBrief && !askedBrief) takeBriefIfLanding();
    if (composer && pendingBrief) landBrief();
    wpWatchPath();
    if (wpArmed && composer) { wpArmed = false; wpOfferNew(); }
    wpTendNew();
  }

  /* The switch has to take effect in tabs that are ALREADY OPEN, in both
     directions, and before this it did neither.

     Only tick() consulted settings.enabled — and tick() is not what draws
     anything. watchReplies' MutationObserver is, and switching off left it
     attached, so a disabled CONTEXA went on capturing every completed reply
     and mounting a card until the tab was reloaded. The settings page says
     "Suggestions will not appear until you turn it back on"; it was not true
     of any tab already open when you flipped it.

     Switching back ON had the mirror defect: a tab that LOADED while disabled
     returned before ever starting the interval, so it stayed dead for that
     tab's life no matter what the switch said afterwards.

     Both directions now run through one pair of functions, and onReplyComplete
     re-checks the flag itself — the observer is asynchronous, so a reply that
     was already in flight when the switch flipped must not slip through. */
  function startUp() {
    if (tickTimer) return;                // already running; nothing to restart
    tickTimer = setInterval(tick, 900);   // re-finds the composer across SPA navigation
    tick();
  }

  function shutDown() {
    standDown();                 // stops the loop AND disconnects the reply observer
    composer = null;             // the next startUp re-finds it and re-attaches
    for (const old of document.querySelectorAll('[data-contexa]')) old.remove();
  }

  chrome.storage.local.get({ enabled: true, apiKey: '', model: 'claude-sonnet-5' }, s => {
    settings = s;
    if (settings.enabled) { startUp(); collectBrief(); }
  });

  chrome.storage.onChanged.addListener(ch => {
    if (ch.apiKey) settings.apiKey = ch.apiKey.newValue;
    if (ch.model) settings.model = ch.model.newValue;
    if (ch.enabled) {
      settings.enabled = ch.enabled.newValue;
      if (settings.enabled) startUp(); else shutDown();
    }
  });
})();
