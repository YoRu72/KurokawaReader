// How long the app does not answer. A page that is held up shows it to nobody who only looks at figures: the load part's
// percent of a processor say that much is done, not that a finger is not heard. So a place of the bottom bar is tapped and
// the phone's back pressed, the next one a second after the one before (and not before that one has been answered: a finger
// waits too), and in the page a timer goes every tenth of a second. What counts for a press is the time from the finger to
// the first picture of the other place. Tried in phoneload.test.mjs.

/** Run in the page: `window.__ear` hears the finger, the places as the bar marks them, and the timer's gaps. All times are the page's Date.now(). */
export function listen() {
  window.__ear?.off(); const e = { began: Date.now(), gaps: [], moves: [], taps: [] }; let last = performance.now();
  const place = () => { const x = document.querySelector('.bottom-nav [data-dest][aria-current]'); return x ? x.dataset.dest : document.querySelector('.bottom-nav [data-menu][aria-current]') ? 'menu' : ''; }; let was = place();
  const tick = setInterval(() => { const n = performance.now(); if (n - last > 200) e.gaps.push({ at: Date.now() - Math.round(n - last), ms: Math.round(n - last) }); last = n; }, 100);
  const look = new MutationObserver(() => { const to = place(); if (!to || to === was) return; was = to; const m = { to, at: Date.now(), drawn: 0 }; e.moves.push(m); requestAnimationFrame(() => setTimeout(() => { m.drawn = Date.now(); }, 0)); }); look.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-current'] });
  // (An event says when the finger was there, however late the page hears of it.)
  const down = (x) => { const b = x.target.closest?.('.bottom-nav [data-dest]'); e.taps.push({ to: b ? b.dataset.dest : '', at: Math.round(Date.now() - (performance.now() - x.timeStamp)) }); }; addEventListener('pointerdown', down, true);
  e.place = place; e.off = () => { clearInterval(tick); look.disconnect(); removeEventListener('pointerdown', down, true); const n = performance.now(); if (n - last > 200) e.gaps.push({ at: Date.now() - Math.round(n - last), ms: Math.round(n - last) }); delete window.__ear; return { gaps: e.gaps, moves: e.moves, taps: e.taps }; }; window.__ear = e; return Date.now();
}

/** Presses for `ms`: from Manga by turns a place of the bar (`other`) and the phone's back, from anywhere else Manga again.
 *  `tap`, `back`: done when the phone has given them to the app. `moved(since, to)`: { to, at, drawn } of the first move to
 *  there since then (`to` null: to anywhere but Manga), waited for `most` ms, or null. `place`: where it stands, told when the page can. `back` is
 *  pressed only in Manga, never at the start, where it would close the app. */
export async function press({ tap, back, moved, place, now = Date.now, sleep }, { other, ms = 90000, every = 1000, most = 30000 }) {
  const acts = [], end = now() + ms; let at = 'manga', n = 0;
  while (now() < end) {
    const what = at !== 'manga' ? 'manga' : n++ % 2 ? 'back' : other, from = now(); await (what === 'back' ? back() : tap(what)); const given = now(), to = what === 'back' ? null : what; let m = await moved(from, to, most), late = !m;
    // (Heard after all once the page has come to itself: then it is an answer, only a late one.)
    if (late) { await place(); m = await moved(from, to, 3000); } acts.push({ what, from, given, move: m, late: late && !!m }); at = m ? m.to : (await place()) || at; await sleep(Math.max(0, from + every - now()));
  }
  return acts;
}

const r1 = (n) => Math.round(n / 100) / 10;
/** What was heard, put together. `opened`: when Manga was opened, by the page's clock, as all times here. A press nobody
 *  answered goes on until the next one that is; the way of a press through adb is not the app's (`usual`: the quickest). */
export function silence({ acts, gaps, taps = [] }, opened, ended) {
  const usual = Math.min(...acts.map((a) => a.given - a.from), 1e9), out = []; let open = null;
  for (const a of acts) {
    // (A tap has its own time, by the event; of the back only when it was sent is known, and by how much longer than usual the phone took to give it to the app.)
    const own = a.what === 'back' ? undefined : taps.find((t) => t.at >= a.from - 50 && t.at <= a.given + 250)?.at, began = own ?? Math.min(a.from + usual, a.given); open ??= { began, what: a.what }; if (!a.move) continue;
    out.push({ what: open.what, at: open.began, ms: Math.max(0, (a.move.drawn || a.move.at) - open.began) }); open = null;
  }
  if (open) out.push({ what: open.what, at: open.began, ms: Math.max(0, ended - open.began), never: true });
  const most = (l) => l.reduce((m, x) => (x.ms > m.ms ? x : m), { ms: 0, at: opened }), of = (f) => most(out.filter(f)), all = [of((x) => x.what !== 'back'), of((x) => x.what === 'back'), { ...most(gaps), what: 'timer' }], top = most(all), sorted = out.map((x) => x.ms).sort((a, b) => a - b);
  return { longest: top.ms, by: top.what === 'timer' ? 'timer' : top.what === 'back' ? 'back' : 'tap', after: r1(Math.max(0, top.at - opened)), tap: all[0].ms, back: all[1].ms, timer: all[2].ms, held: gaps.reduce((n, x) => n + x.ms, 0), presses: acts.length, lost: acts.filter((a) => !a.move).length, late: acts.filter((a) => a.late).length, middle: sorted[sorted.length >> 1] ?? 0, never: !!open, secs: r1(ended - opened) };
}
const s = (n) => `${(n / 1000).toFixed(1)} s`, BY = { tap: 'a tap on the bar', back: 'the phone’s back', timer: 'the page’s own timer' };
export const silenceWords = (x) => `the longest silence was ${s(x.longest)}${x.never ? ' and more' : ''} (${BY[x.by]}, ${x.after} s after Manga was opened); a tap on the bar was answered after ${s(x.tap)} at the most, the phone’s back after ${s(x.back)}, the page’s timer stood still for ${s(x.timer)}; ${x.presses} presses in ${Math.round(x.secs)} s, the middle one answered after ${s(x.middle)}${x.late ? `, ${x.late} only after half a minute` : ''}${x.lost ? `, ${x.lost} not at all` : ''}`;
