// The manga drive's «hour» part (mangaandroid.mjs --only hour, or hour:20 for twenty minutes; in no other drive): one
// chapter after another is read without a rest, by the phone's own touches, in a work of ours that is long enough. Every
// swipe must be exactly one page; each minute the memory, the frames and the errors are written down (hour.jsonl, a line a
// minute, there also when the phone does not live to the end). The app has no network but the way to our own site.
import fs from 'node:fs';
import path from 'node:path';
import { BACK, PKG, key, must, pidOf, sh, sleep, until } from './droid.mjs';
import { laidBare, onward, ours, plant } from './mangaload.mjs';
import { long } from './mangasite.mjs';
import { PhoneLoad, alone, frames } from './phoneload.mjs';

/** Minutes out of what `--only` says: «hour:20»; an hour when it says none, never more than two. */
export const minutesOf = (only = '') => { const n = +(/(?:^|,)hour:(\d+)/.exec(only)?.[1] ?? 60); return Math.min(120, Math.max(1, n)); };
/** Always the same numbers, one after another. */
export const dice = (seed = 7) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** What is done next, and by how many pages it goes: mostly a swipe onward, now and then one back, a tap at the side, three quick swipes. */
export function next(rnd, mode) {
  const k = rnd(), w = onward(mode), y = 0.35 + rnd() * 0.25, off = () => rnd() * 0.08 - 0.04, line = ([x0, , x1], ms) => ({ line: [x0 + off(), y, x1 + off(), y + rnd() * 0.03], ms: Math.round(ms) }), on = w.swipe, back = [on[2], on[3], on[0], on[1]];
  if (k < 0.08) return { by: -1, how: 'back', swipes: [line(back, 90 + rnd() * 140)] }; if (k < 0.18) return { by: 1, how: 'tap', tap: [w.tap[0], y] };
  if (k < 0.3) return { by: 3, how: 'three', swipes: [0, 1, 2].map(() => line(on, 70 + rnd() * 30)) }; return { by: 1, how: 'one', swipes: [line(on, 80 + rnd() * 160)], bars: k > 0.985 };
}
/** Where the reader stands, counted through all chapters and the cards between them; null on such a card, which says no number. */
export const no = (at, pages) => (at && at.kind === 'page' && at.chapter ? (at.chapter - 1) * (pages + 1) + at.page : null);

/** Holds what was done against where that led. A card between two chapters is one step too, but has no number: what was done
 *  across it is added up and held against the next page. After a wrong one it goes on from where the reader is. */
export class Tally {
  constructor(pages) { this.pages = pages; this.was = null; this.by = 0; this.swipes = 0; this.steps = 0; this.held = 0; this.wrong = []; }
  start(at) { this.was = no(at, this.pages); this.by = 0; }
  step(by, at, minute = 0, how = '') {
    this.steps++; this.swipes += Math.abs(by); this.by += by; const now = no(at, this.pages); if (now === null) return true; const went = this.was === null ? null : now - this.was, fine = went === null || went === this.by; if (went !== null) this.held++;
    if (!fine) this.wrong.push({ min: minute, how, wanted: this.by, went, chapter: at.chapter, page: at.page }); this.was = now; this.by = 0; return fine;
  }
}

const mid = (l) => [...l].sort((a, b) => a - b)[l.length >> 1];
/** Whether it grew: the middle of the last five minutes against that of the five after the warming up. Null: too short a run to say. */
export function grown(rows, f) { const l = rows.filter((r) => r.min >= 3).map(f).filter((x) => x > 0); if (l.length < 12) return null; const from = mid(l.slice(0, 5)), to = mid(l.slice(-5)); return { from, to, more: Math.round((100 * (to - from)) / from) }; }
/** Of what an hour of reading may keep: half as much again, and what is small anyway does not count. */
const LIMITS = [['page heap, MB', (r) => r.heapMB, 15], ['page process, MB', (r) => r.mem.page, 120], ['app, MB', (r) => r.mem.app, 120], ['engine, MB', (r) => r.mem.engine, 120], ['nodes', (r) => r.nodes, 1000], ['listeners', (r) => r.listeners, 500]];
export const growth = (rows) => LIMITS.map(([name, f, small]) => { const g = grown(rows, f); return { name, ...g, ok: !g || g.more <= 50 || g.to - g.from <= small }; });

const cell = (s) => String(s).replace(/\|/g, '/');
export function hourTable(rows) {
  if (!rows.length) return ''; const every = Math.max(1, Math.ceil(rows.length / 13)), some = rows.filter((r, i) => i % every === 0 || i === rows.length - 1), head = ['Minute', 'Swipes', 'Wrong', 'Unheard', 'Page heap MB', 'Memory MB: app / page / engine', 'Nodes', 'Listeners', 'Frame ms: middle / 99 of 100', 'Over 100 ms', 'Late frames of the app', 'At', 'Errors'];
  return ['#### Page after page', '', `| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...some.map((r) => `| ${[r.min, r.swipes, r.wrong, r.slow, r.heapMB, `${r.mem.app ?? '–'} / ${r.mem.page ?? '–'} / ${r.mem.engine ?? '–'}`, r.nodes, r.listeners, r.frame.join(' / '), r.over100, r.late ?? '–', `chapter ${r.chapter}, page ${r.page + 1}`, r.errs].map(cell).join(' | ')} |`), ''].join('\n');
}

/** The reading itself. `act`: does one of `next`'s; `settle`: waits until the page has heard that many fingers and stands
 *  still, false when it does not come to that; `look`: where it is; `clear`: nothing over the page; `note`: a minute is over. */
export async function readFor({ act, settle, look, clear, note, now = Date.now, sleep: nap = sleep }, { ms, pages, rnd = dice() }) {
  const t = new Tally(pages), end = now() + ms, r = { tally: t, slow: 0, over: 0, lost: 0 }; let due = now() + 60000, minute = 0, at = await look(); must(at, 'no page is open'); t.start(at); await note(minute, r, at);
  while (now() < end) {
    let x = next(rnd, at.mode); /* (Before the very first page is a card with nothing behind it: not back from there.) */ if (x.by < 0 && (at.chapter ?? 1) === 1 && at.page < 2) x = next(() => 0.5, at.mode); await act(x); if (!(await settle(x.swipes?.length ?? 1))) r.slow++; at = must(await look(), 'the reader is gone'); if (at.lost) r.lost++; t.step(x.by, at, minute, x.how);
    // (A sheet or the bars, though only pages were turned: put away, and told.)
    if (at.over) { r.over++; await clear(); } else if (x.bars) { await act({ tap: [0.5, 0.5] }); await settle(1); await nap(600); await clear(); }
    await nap(120 + rnd() * 420); if (now() >= due) { due += 60000; await note(++minute, r, at); }
  }
  if (now() - due > -30000 || !minute) await note(++minute, r, at); return r;
}

export async function hour(o, minutes) {
  const { R, site, go, open, ev } = o; let net = null, L = null, W = 0, H = 0; const rows = [], file = path.join(R.out, 'hour.jsonl'); fs.writeFileSync(file, ''); const px = (l) => l.map((v, i) => Math.round(v * (i % 2 ? H : W))).join(' ');
  const look = () => ev(() => { const r = window.__ktReader, c = r?.run?.cur; if (!c) return null; return { chapter: c.row?.number ?? null, page: r.run.page, of: c.pages?.pages?.length ?? 0, kind: r.viewer?.itemKind ?? '', mode: r.mode?.(), over: !!r.zonesOff || !!r.bars || !!document.querySelector('.sheet'), lost: !!document.querySelector('.cm-current .cm-lost') }; });
  const clear = () => laidBare({ over: async () => { const x = await look(); return !!x?.over; }, sheet: () => o.page.has('.sheet'), back: () => key(BACK), middle: () => sh(`input tap ${px([0.5, 0.5])}`) });
  // (Several in one word to the phone: apart by what one of them takes to start, as a quick finger does it.)
  let wanted = 0, before = 0; const ups = () => ev(() => window.__hour.ups), act = async (x) => { wanted = await ups(); sh((x.swipes ?? []).map((s) => `input swipe ${px(s.line)} ${s.ms}`).join('; ') || `input tap ${px(x.tap)}`); }, settle = async (n) => {
    wanted += n; const ok = await until(() => ev((k) => window.__hour.ups >= k && window.__ktReader?.viewer?.idle !== false, wanted), 20000, 60); return !!ok;
  };
  const pids = () => [pidOf(PKG), pidOf(`${PKG}:manga`)]; let first = [], errs = 0;
  const note = async (min, r, at) => {
    await o.page.send('HeapProfiler.collectGarbage').catch(() => undefined); const m = Object.fromEntries((await o.page.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value])), f = frames(sh(`dumpsys gfxinfo ${PKG}`, 30000)); sh(`dumpsys gfxinfo ${PKG} reset`, 30000); errs = o.page.errors.length - before;
    const g = await ev(() => { const l = window.__hour.gaps.splice(0).sort((a, b) => a - b), q = (k) => Math.round(l[Math.min(l.length - 1, Math.floor(l.length * k))] ?? 0); return { frame: [q(0.5), q(0.99)], over100: l.filter((x) => x > 100).length, storeKB: Math.round(Object.keys(localStorage).reduce((n, k) => n + localStorage[k].length, 0) / 1024), imgs: document.images.length, slots: document.querySelectorAll('.cm-slot').length, chapters: window.__ktReader?.run?.chapters?.length ?? 0 }; });
    const row = { min, swipes: r.tally.swipes, wrong: r.tally.wrong.length, slow: r.slow, over: r.over, lost: r.lost, heapMB: Math.round(m.JSHeapUsedSize / 1e5) / 10, nodes: m.Nodes, listeners: m.JSEventListeners, mem: L.memory(L.ticks().at(-1)), late: f?.n ? `${Math.round((100 * f.late) / f.n)}%` : null, ...g, chapter: at.chapter, page: at.page, errs, pids: pids() };
    rows.push(row); fs.appendFileSync(file, JSON.stringify(row) + '\n'); R.after = [was, hourTable(rows)].filter(Boolean).join('\n'); if (min && min % 10 === 0) R.row('hour', `${min} minutes read`, null, `${row.swipes} swipes, ${row.wrong} wrong; page heap ${row.heapMB} MB, ${row.nodes} nodes`);
  };
  const was = R.after; let seen = null;
  try {
    if (!(await R.step('hour', 'a long work is opened, with no network but ours', async () => {
      net = alone(); await ours(o); const store = { 'kt.manga.updates': { every: 0 }, 'kt.manga.reader': { hinted: true } }, write = () => ev((s) => { location.hash = '#/settings'; for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); }, store);
      const kept = await plant({ stop: async () => { sh(`am force-stop ${PKG}`); await sleep(2500); }, open: () => open('for the hour'), write, rest: () => sleep(9000), count: () => ev(() => (/hinted/.test(localStorage.getItem('kt.manga.reader') ?? '') ? 1 : 0)) }, 1); must(kept, 'the reader’s settings did not last');
      [W, H] = /(\d+)x(\d+)\s*$/.exec(sh('wm size')).slice(1).map(Number); L = new PhoneLoad(R.out); L.start(); await o.openLong(long.title); await o.hand.tap('.mw-go'); let at = must(await o.reading(undefined, 60000), 'no page was shown'); if (![1, 2].includes(at.mode)) { await ev(() => window.__ktReader?.reader?.setMode?.(2)); await sleep(2000); at = await look(); must([1, 2].includes(at?.mode), `its pages do not lie side by side (way ${at?.mode})`); }
      must(at.of === long.pages, `${at.of} pages instead of ${long.pages}`); await sleep(1500); await clear(); await o.page.send('Performance.enable'); await ev(() => { const h = (window.__hour = { ups: 0, gaps: [] }); addEventListener('touchend', () => { h.ups++; }, true); let was = 0; const f = (t) => { const v = window.__ktReader?.viewer; if (was && v && v.idle === false) h.gaps.push(t - was); was = t; requestAnimationFrame(f); }; requestAnimationFrame(f); });
      before = o.page.errors.length; first = pids(); return { ok: true, note: `«${long.title}», ${long.chapters} chapters of ${long.pages} pages, pages go to the ${at.mode === 2 ? 'left' : 'right'}; the network ${net.how === 'refused' ? 'refused to the app' : 'off'}`, shot: R.shot('hour-first') };
    }))) return;
    await R.step('hour', `${minutes} minutes of page after page: every swipe is exactly one page`, async () => {
      seen = await readFor({ act, settle, look, clear, note }, { ms: minutes * 60000, pages: long.pages }); const t = seen.tally, end = rows.at(-1);
      return { ok: t.steps > minutes * 4 && !t.wrong.length && !seen.slow && !seen.over && !seen.lost, note: `${t.swipes} pages turned in ${t.steps} goes, ${t.held} of them held against the page’s number: ${t.wrong.length} wrong, ${seen.slow} not at rest within 20 s, ${seen.over} with something over the page, ${seen.lost} pages that did not come; to chapter ${end.chapter}, page ${end.page + 1}${t.wrong.length ? `; ${JSON.stringify(t.wrong.slice(0, 4))}` : ''}`, shot: R.shot('hour-last') };
    });
    await R.step('hour', 'no error in the page, and no process that ended meanwhile', async () => { const now = pids(), same = now.every((p, i) => p && p === first[i]); must(rows.length > 1, 'nothing was read'); return { ok: same && !errs, note: `${errs} error(s)${errs ? `: ${o.page.errors.slice(before, before + 2).join(' / ')}` : ''}; app and engine ${first.join(', ')} → ${now.map((p) => p || 'none').join(', ')}` }; });
    await R.step('hour', 'the memory does not grow with what is read', async () => { must(rows.length > 1, 'nothing was read'); const g = growth(rows), long = g.some((x) => x.from !== undefined); return { ok: long ? g.every((x) => x.ok) : null, note: long ? g.filter((x) => x.from !== undefined).map((x) => `${x.name} ${x.from} → ${x.to} (${x.more > 0 ? '+' : ''}${x.more}%)${x.ok ? '' : ' TOO MUCH'}`).join('; ') : `too short a run to say (${rows.length} figures)` }; });
  } finally {
    L?.stop(); net?.back(); try { await open('after the hour'); await ev(() => { for (const k of ['kt.manga.updates', 'kt.manga.reader']) localStorage.removeItem(k); }); } catch (e) { R.log(`   ${e.message}`); }
  }
}
