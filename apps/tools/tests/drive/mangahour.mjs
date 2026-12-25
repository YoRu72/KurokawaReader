// The manga drive's «hour» part (mangaandroid.mjs --only hour, or hour:20 for twenty minutes, or hour:20:three for
// twenty minutes of nothing but three and five quick swipes, where a page was lost before; in no other drive): one
// chapter after another is read without a rest, by the phone's own touches, in a work of ours that is long enough. Every
// swipe must be exactly one page; each minute the memory, the frames and the errors are written down (hour.jsonl, a line a
// minute, there also when the phone does not live to the end), and each time it was not one page what the reader heard of
// the finger (wrong.jsonl). The app has no network but the way to our own site.
import fs from 'node:fs';
import path from 'node:path';
import { BACK, PKG, key, must, pidOf, sh, sleep, until } from './droid.mjs';
import { laidBare, onward, ours, plant } from './mangaload.mjs';
import { long } from './mangasite.mjs';
import { PhoneLoad, alone, frames } from './phoneload.mjs';

/** Minutes out of what `--only` says: «hour:20»; an hour when it says none, never more than two. */
export const minutesOf = (only = '') => { const n = +(/(?:^|,)hour:(\d+)/.exec(only)?.[1] ?? 60); return Math.min(120, Math.max(1, n)); };
/** What alone is done, by the word after the minutes: «hour:20:three» quick swipes in threes and fives; '' for reading as people do. */
export const kindOf = (only = '') => /(?:^|,)hour(?::\d+)?:([a-z]+)/.exec(only)?.[1] ?? ''; const KINDS = ['', 'three'];
/** Always the same numbers, one after another. */
export const dice = (seed = 7) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** What is done next, and by how many pages it goes: mostly a swipe onward, now and then one back, a tap at the side, three quick swipes.
 *  With `kind` «three» only quick ones, three or five, now and then three back (`at`: the page stood on, of `pages`). */
export function next(rnd, mode, kind = '', at = null, pages = 0) {
  const k = rnd(), w = onward(mode), y = 0.35 + rnd() * 0.25, off = () => rnd() * 0.08 - 0.04, line = ([x0, , x1], ms) => ({ line: [x0 + off(), y, x1 + off(), y + rnd() * 0.03], ms: Math.round(ms) }), on = w.swipe, back = [on[2], on[3], on[0], on[1]];
  // (Five, and three back, stay in the chapter: the one beside it is only fetched near the border, and to wait for it is no lost swipe.)
  if (kind === 'three') { const here = at?.kind === 'page' ? at.page : null, by = here === null ? 3 : k < 0.45 && here + 5 < pages ? 5 : k > 0.88 && here >= 3 ? -3 : 3; return { by, how: by === 5 ? 'five' : by < 0 ? 'three back' : 'three', swipes: Array.from({ length: Math.abs(by) }, () => line(by < 0 ? back : on, 70 + rnd() * 30)) }; }
  if (k < 0.08) return { by: -1, how: 'back', swipes: [line(back, 90 + rnd() * 140)] };
  // (Low on the page: across the middle of a card between chapters lies the button of the extension it is read from, and a tap there is the button's.)
  if (k < 0.18) return { by: 1, how: 'tap', tap: [w.tap[0], 0.7 + (y - 0.35) * 0.6] };
  if (k < 0.3) return { by: 3, how: 'three', swipes: [0, 1, 2].map(() => line(on, 70 + rnd() * 30)) }; return { by: 1, how: 'one', swipes: [line(on, 80 + rnd() * 160)], bars: k > 0.985 };
}
/** Where the reader stands, counted through all chapters and the cards between them; null on such a card, which says no number. */
export const no = (at, pages) => (at && at.kind === 'page' && at.chapter ? (at.chapter - 1) * (pages + 1) + at.page : null);

/** Holds what was done against where that led. A card between two chapters is one step too, but has no number: what was done
 *  across it is added up and held against the next page. After a wrong one it goes on from where the reader is. A swipe on the
 *  card of a chapter that is not there yet (`at.waits`: how many so far) has nothing to turn to: however many they are, the
 *  reader goes on once when it comes. */
export class Tally {
  constructor(pages) { this.pages = pages; this.was = null; this.by = 0; this.waits = this.waited = 0; /** What was done since the last number. */ this.goes = []; this.swipes = 0; this.steps = 0; this.held = 0; this.wrong = []; }
  start(at) { this.was = no(at, this.pages); this.by = 0; this.waits = at?.waits ?? 0; this.goes = []; }
  step(by, at, minute = 0, how = '') {
    this.steps++; this.swipes += Math.abs(by); this.by += by; this.goes.push(how); const now = no(at, this.pages); if (now === null) return true; const all = at.waits ?? 0, idle = Math.max(0, all - this.waits - 1); this.waits = all; this.waited += idle; this.by -= idle; const went = this.was === null ? null : now - this.was, fine = went === null || went === this.by; if (went !== null) this.held++;
    if (!fine) this.wrong.push({ min: minute, how: this.goes.join(', '), goes: this.goes.length, wanted: this.by, went, chapter: at.chapter, page: at.page }); this.was = now; this.by = 0; this.goes = []; return fine;
  }
}

const mid = (l) => [...l].sort((a, b) => a - b)[l.length >> 1];
/** Whether it grew: the middle of the last five minutes against that of the five after the warming up. Null: too short a run to say. */
export function grown(rows, f) { const l = rows.filter((r) => r.min >= 3).map(f).filter((x) => x > 0); if (l.length < 12) return null; const from = mid(l.slice(0, 5)), to = mid(l.slice(-5)); return { from, to, more: Math.round((100 * (to - from)) / from) }; }
/** Of what an hour of reading may keep: half as much again, and what is small anyway does not count. */
const LIMITS = [['page heap, MB', (r) => r.heapMB, 15], ['page process, MB', (r) => r.mem.page, 120], ['app, MB', (r) => r.mem.app, 120], ['engine, MB', (r) => r.mem.engine, 120], ['nodes', (r) => r.nodes, 1000], ['listeners', (r) => r.listeners, 500]];
export const growth = (rows) => LIMITS.map(([name, f, small]) => { const g = grown(rows, f); return { name, ...g, ok: !g || g.more <= 50 || g.to - g.from <= small }; });

/** Not an error of the page: a test build's bridge writes every call that was refused to the console, here a request to the network that was taken from the app. */
export const cutOff = (e) => /^error: \w+\.httpRequest \(#[\w-]+\): \{message: (?:Failed to connect to (?!\S*(?:localhost|\/127\.))|Unable to resolve host)/.test(e);
const cell = (s) => String(s).replace(/\|/g, '/');
export function hourTable(rows) {
  if (!rows.length) return ''; const every = Math.max(1, Math.ceil(rows.length / 13)), some = rows.filter((r, i) => i % every === 0 || i === rows.length - 1), head = ['Minute', 'Swipes', 'Wrong', 'Unheard', 'Page heap MB', 'Memory MB: app / page / engine', 'Nodes', 'Listeners', 'Frame ms: middle / 99 of 100', 'Over 100 ms', 'Late frames of the app', 'At', 'Errors'];
  return ['#### Page after page', '', `| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...some.map((r) => `| ${[r.min, r.swipes, r.wrong, r.slow, r.heapMB, `${r.mem.app ?? '–'} / ${r.mem.page ?? '–'} / ${r.mem.engine ?? '–'}`, r.nodes, r.listeners, r.frame.join(' / '), r.over100, r.late ?? '–', `chapter ${r.chapter}, page ${r.page + 1}`, r.errs].map(cell).join(' | ')} |`), ''].join('\n');
}

/** Who took a finger from the page (the cancel at `i`), told by its touch: the browser, for a scroll of its own, leaves that going on; the system ends it as well. */
const taker = (l, i) => { const on = l.slice(i + 1), n = on.findIndex((x) => x[0] === 'down'), of = (n < 0 ? on : on.slice(0, n)).map((x) => x[0]); return of.includes('touchcancel') ? ' by the system' : of.some((k) => k.startsWith('touch')) ? ' by the browser' : ''; };
/** What a page heard of a finger: [down | move | up | cancel, when (ms), how much later it got to it, x and y (parts of the screen), the item
 *  aimed at, how the pages were then]; the touches beside the pointers as well (touchstart | touchmove | touchend | touchcancel), and whose a
 *  touch was after the page had heard it: «ours» (taken: no scroll can come of it), «free», «gone» (the browser scrolls already). In words, the
 *  times from the first touch on; of the touches only who took a finger away. */
export const heardIn = (l) => { const t0 = l[0]?.[1] ?? 0; let was = ''; return l.map((e, i) => [e, e[0] === 'cancel' ? taker(l, i) : '']).filter(([e]) => !e[0].startsWith('touch')).map(([[k, t, late, x, y, cur, how], by]) => { const at = `${cur} ${how}`, s = `${k}${by} ${t - t0}${late > 50 ? ` (+${late})` : ''} at ${Math.round(x * 100)}/${Math.round(y * 100)}${at === was ? '' : ` [${at}]`}`; was = at; return s; }).join('; '); };
/** Every time it was not one page, and what the reader heard then. */
export function wrongTable(list, most = 60) {
  if (!list.length) return ''; const head = ['Minute', 'What', 'Done', 'Wanted', 'Went', 'At', 'What the reader heard: ms at x/y in % [item aimed at, how the pages were]'];
  return ['#### Not one page', '', `| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...list.slice(0, most).map((x) => `| ${[x.min, x.what, x.how, x.wanted ?? '', x.went ?? '', `chapter ${x.chapter}, page ${x.page + 1}`, x.heard.map(heardIn).join(' // ')].map(cell).join(' | ')} |`), ...(list.length > most ? ['', `… and ${list.length - most} more in wrong.jsonl.`] : []), ''].join('\n');
}

/** The reading itself. `act`: does one of `next`'s; `settle`: waits until the page has heard that many fingers and stands
 *  still, false when it does not come to that; `look`: where it is; `clear`: nothing over the page (true: what was asked for comes first, however late); `note`: a minute is over;
 *  `heard`: what the page heard in the last so many goes; `tell`: something was not as it should be. */
export async function readFor({ act, settle, look, clear, note, heard = async () => [], tell = () => undefined, now = Date.now, sleep: nap = sleep }, { ms, pages, kind = '', rnd = dice() }) {
  const t = new Tally(pages), end = now() + ms, r = { tally: t, slow: 0, over: 0, lost: 0 }; let due = now() + 60000, minute = 0, at = await look(); must(at, 'no page is open'); t.start(at); await note(minute, r, at);
  while (now() < end) {
    let x = next(rnd, at.mode, kind, at, pages); /* (Before the very first page is a card with nothing behind it: not back from there.) */ if (x.by < 0 && (at.chapter ?? 1) === 1 && at.page < 2) x = next(() => 0.5, at.mode); await act(x); const calm = await settle(x.swipes?.length ?? 1); if (!calm) r.slow++; at = must(await look(), 'the reader is gone'); if (at.lost) r.lost++; const fine = t.step(x.by, at, minute, x.how);
    if (!fine || !calm || at.over) { const w = fine ? { min: minute, how: x.how, goes: 1, chapter: at.chapter, page: at.page } : t.wrong.at(-1); await tell({ what: [!fine && 'wrong', !calm && 'not at rest', at.over && `over the page: ${at.over}`].filter(Boolean).join(', '), ...w, heard: await heard(w.goes) }); }
    // (A sheet or the bars, though only pages were turned: put away, and told.)
    if (at.over) { r.over++; await clear(); } else if (x.bars) { await act({ tap: [0.5, 0.5] }); await settle(1); await nap(600); await clear(true); }
    await nap(120 + rnd() * 420); if (now() >= due) { due += 60000; await note(++minute, r, at); }
  }
  if (now() - due > -30000 || !minute) await note(++minute, r, at); return r;
}

export async function hour(o, minutes, kind = '') {
  const { R, site, go, open, ev } = o; let net = null, L = null, W = 0, H = 0; const rows = [], told = [], file = path.join(R.out, 'hour.jsonl'), odd = path.join(R.out, 'wrong.jsonl'); for (const f of [file, odd]) fs.writeFileSync(f, ''); const px = (l) => l.map((v, i) => Math.round(v * (i % 2 ? H : W))).join(' ');
  const look = () => ev(() => { const r = window.__ktReader, c = r?.run?.cur; if (!c) return null; const s = document.querySelector('.sheet'), lies = s ? `a sheet «${(s.querySelector('h3') || s).textContent.trim().slice(0, 60)}»` : r.reader?.zonesOff ? 'the zones' : r.reader?.bars ? 'the bars' : ''; return { chapter: c.row?.number ?? null, page: r.run.page, of: c.pages?.pages?.length ?? 0, kind: r.viewer?.itemKind ?? '', mode: r.mode?.(), over: lies, lost: !!document.querySelector('.cm-current .cm-lost'), waits: window.__hour?.waits ?? 0 }; });
  const clear = async (comes) => { if (comes) await until(async () => (await look())?.over, 3000, 100); return laidBare({ over: async () => { const x = await look(); return !!x?.over; }, sheet: () => o.page.has('.sheet'), back: () => key(BACK), middle: () => sh(`input tap ${px([0.5, 0.5])}`) }); };
  // (Several in one word to the phone: apart by what one of them takes to start, as a quick finger does it.)
  // What the reader hears of each go is kept in the page, of the last eight, and only asked for when one went wrong.
  let wanted = 0, before = 0; const begin = () => ev(() => { const h = window.__hour; h.goes.push([]); if (h.goes.length > 8) h.goes.shift(); return h.ups; }), heard = (n) => ev((k) => window.__hour.goes.slice(-k), n), tell = (x) => { told.push(x); fs.appendFileSync(odd, JSON.stringify(x) + '\n'); };
  const act = async (x) => { wanted = await begin(); sh((x.swipes ?? []).map((s) => `input swipe ${px(s.line)} ${s.ms}`).join('; ') || `input tap ${px(x.tap)}`); }, settle = async (n) => {
    wanted += n; const ok = await until(() => ev((k) => window.__hour.ups >= k && window.__ktReader?.viewer?.idle !== false, wanted), 20000, 60); return !!ok;
  };
  const pids = () => [pidOf(PKG), pidOf(`${PKG}:manga`)]; let first = [], errs = 0;
  const note = async (min, r, at) => {
    await o.page.send('HeapProfiler.collectGarbage').catch(() => undefined); const m = Object.fromEntries((await o.page.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value])), f = frames(sh(`dumpsys gfxinfo ${PKG}`, 30000)); sh(`dumpsys gfxinfo ${PKG} reset`, 30000); errs = o.page.errors.slice(before).filter((e) => !cutOff(e)).length;
    const g = await ev(() => { const l = window.__hour.gaps.splice(0).sort((a, b) => a - b), q = (k) => Math.round(l[Math.min(l.length - 1, Math.floor(l.length * k))] ?? 0); return { frame: [q(0.5), q(0.99)], over100: l.filter((x) => x > 100).length, storeKB: Math.round(Object.keys(localStorage).reduce((n, k) => n + localStorage[k].length, 0) / 1024), imgs: document.images.length, slots: document.querySelectorAll('.cm-slot').length, taken: window.__hour.taken, chapters: window.__ktReader?.run?.chapters?.length ?? 0 }; });
    const row = { min, swipes: r.tally.swipes, wrong: r.tally.wrong.length, slow: r.slow, over: r.over, lost: r.lost, heapMB: Math.round(m.JSHeapUsedSize / 1e5) / 10, nodes: m.Nodes, listeners: m.JSEventListeners, mem: L.memory(L.ticks().at(-1)), late: f?.n ? `${Math.round((100 * f.late) / f.n)}%` : null, ...g, chapter: at.chapter, page: at.page, errs, pids: pids() };
    rows.push(row); fs.appendFileSync(file, JSON.stringify(row) + '\n'); R.after = [was, hourTable(rows), wrongTable(told)].filter(Boolean).join('\n'); if (min && min % 10 === 0) R.row('hour', `${min} minutes read`, null, `${row.swipes} swipes, ${row.wrong} wrong; page heap ${row.heapMB} MB, ${row.nodes} nodes`);
  };
  const was = R.after; let seen = null;
  try {
    if (!(await R.step('hour', 'a long work is opened, with no network but ours', async () => {
      must(KINDS.includes(kind), `there is no «hour:${minutes}:${kind}»`); net = alone(); await ours(o); const store = { 'kt.manga.updates': { every: 0 }, 'kt.manga.reader': { hinted: true } }, write = () => ev((s) => { location.hash = '#/settings'; for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); }, store);
      const kept = await plant({ stop: async () => { sh(`am force-stop ${PKG}`); await sleep(2500); }, open: () => open('for the hour'), write, rest: () => sleep(9000), count: () => ev(() => (/hinted/.test(localStorage.getItem('kt.manga.reader') ?? '') ? 1 : 0)) }, 1); must(kept, 'the reader’s settings did not last');
      [W, H] = /(\d+)x(\d+)\s*$/.exec(sh('wm size')).slice(1).map(Number); L = new PhoneLoad(R.out); L.start(); await o.openLong(long.title); await o.hand.tap('.mw-go'); let at = must(await o.reading(undefined, 60000), 'no page was shown'); if (![1, 2].includes(at.mode)) { await ev(() => window.__ktReader?.reader?.setMode?.(2)); await sleep(2000); at = await look(); must([1, 2].includes(at?.mode), `its pages do not lie side by side (way ${at?.mode})`); }
      must(at.of === long.pages, `${at.of} pages instead of ${long.pages}`); await sleep(1500); await clear(); await o.page.send('Performance.enable'); await ev(() => { const h = (window.__hour = { ups: 0, gaps: [], goes: [], taken: 0, waits: 0 }), run = window.__ktReader.run, step = run.step.bind(run); run.step = (d) => { h.waits++; step(d); }; addEventListener('touchend', () => { h.ups++; }, true); addEventListener('pointercancel', () => { h.taken++; }, true);
        const hear = (k, e, at, whose) => { const l = h.goes[h.goes.length - 1], v = window.__ktReader?.viewer, t = Math.round(e.timeStamp); if (l && v && l.length < 400) l.push([k, t, Math.round(performance.now()) - t, at.clientX / innerWidth, at.clientY / innerHeight, v.cur, v.held ? 'held' : v.glide ? 'slides' : v.idle ? 'stands' : 'comes to rest', ...(whose ? [whose] : [])]); };
        // (The touches after the reader has had them, so that it shows which it took; passive: this one takes none.)
        for (const k of ['start', 'move', 'end', 'cancel']) addEventListener(`touch${k}`, (e) => hear(`touch${k}`, e, e.changedTouches[0], e.defaultPrevented ? 'ours' : e.cancelable ? 'free' : 'gone'), { passive: true });
        for (const k of ['down', 'move', 'up', 'cancel']) addEventListener(`pointer${k}`, (e) => hear(k, e, e), true); let was = 0; const f = (t) => { const v = window.__ktReader?.viewer; if (was && v && v.idle === false) h.gaps.push(t - was); was = t; requestAnimationFrame(f); }; requestAnimationFrame(f); });
      before = o.page.errors.length; first = pids(); return { ok: true, note: `«${long.title}», ${long.chapters} chapters of ${long.pages} pages, pages go to the ${at.mode === 2 ? 'left' : 'right'}; the network ${net.how === 'refused' ? 'refused to the app' : 'off'}`, shot: R.shot('hour-first') };
    }))) return;
    await R.step('hour', `${minutes} minutes of page after page${kind === 'three' ? ', three and five quick swipes at a time' : ''}: every swipe is exactly one page`, async () => {
      seen = await readFor({ act, settle, look, clear, note, heard, tell }, { ms: minutes * 60000, pages: long.pages, kind }); const t = seen.tally, end = rows.at(-1); R.after = [was, hourTable(rows), wrongTable(told)].filter(Boolean).join('\n');
      return { ok: t.steps > minutes * 4 && !t.wrong.length && !seen.slow && !seen.over && !seen.lost, note: `${t.swipes} pages turned in ${t.steps} goes, ${t.held} of them held against the page’s number: ${t.wrong.length} wrong, ${seen.slow} not at rest within 20 s, ${seen.over} with something over the page, ${seen.lost} pages that did not come; ${t.waited} more swipe(s) on the card of a chapter still on its way; ${end.taken} finger(s) taken from the page by the browser or the system; to chapter ${end.chapter}, page ${end.page + 1}${told.length ? `; each of the ${told.length} with what the reader heard in wrong.jsonl and in the summary` : ''}`, shot: R.shot('hour-last') };
    });
    await R.step('hour', 'no error in the page, and no process that ended meanwhile', async () => { const now = pids(), same = now.every((p, i) => p && p === first[i]); must(rows.length > 1, 'nothing was read'); const all = o.page.errors.slice(before), real = all.filter((e) => !cutOff(e)); return { ok: same && !real.length, note: `${real.length} error(s)${real.length ? `: ${real.slice(0, 3).join(' / ')}` : ''}, and ${all.length - real.length} request(s) refused as the network was; app and engine ${first.join(', ')} → ${now.map((p) => p || 'none').join(', ')}` }; });
    await R.step('hour', 'the memory does not grow with what is read', async () => { must(rows.length > 1, 'nothing was read'); const g = growth(rows), long = g.some((x) => x.from !== undefined); return { ok: long ? g.every((x) => x.ok) : null, note: long ? g.filter((x) => x.from !== undefined).map((x) => `${x.name} ${x.from} → ${x.to} (${x.more > 0 ? '+' : ''}${x.more}%)${x.ok ? '' : ' TOO MUCH'}`).join('; ') : `too short a run to say (${rows.length} figures)` }; });
  } finally {
    L?.stop(); net?.back(); try { await open('after the hour'); await ev(() => { for (const k of ['kt.manga.updates', 'kt.manga.reader']) localStorage.removeItem(k); }); } catch (e) { R.log(`   ${e.message}`); }
  }
}
