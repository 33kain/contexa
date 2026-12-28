/* CONTEXA website: the one instrument on the home page.

   It shows what the product does: a reply ends, the line of light runs under the message box, your
   next message is there, the Tab key puts it in the box, unsent. Then it rests and starts again.
   A press on the key drives it; the real Tab key is left alone, because it belongs to the visitor.

   Loaded without defer so the first paint already knows whether there is JavaScript: without it the
   page rests on the ready message (site.css). With reduced motion nothing plays by itself. */
document.documentElement.classList.add('js');
document.addEventListener('DOMContentLoaded', () => {
  const dash = document.getElementById('dash'), key = document.getElementById('key');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let timers = [];
  const at = (ms, state) => timers.push(setTimeout(() => { dash.dataset.s = state; }, ms));
  const play = wait => { at(wait, 'read'); at(wait + 1400, 'ready'); };

  if (still) dash.dataset.s = 'ready'; else play(900);

  key.addEventListener('click', () => {
    const state = dash.dataset.s;
    if (state !== 'ready' && state !== 'done') return;
    timers.forEach(clearTimeout); timers = [];
    if (still) { dash.dataset.s = state === 'ready' ? 'done' : 'ready'; return; }
    if (state === 'done') { dash.dataset.s = 'idle'; play(300); return; }
    dash.dataset.s = 'press';
    at(260, 'done'); at(5200, 'idle'); play(5700);
  });
});
