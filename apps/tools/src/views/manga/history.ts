// What was read, by day, each manga once: its last chapter, the page it stopped on, the time, and the extension it was
// read from. A row goes on reading exactly there, or with the next chapter once that one was finished; its cover opens
// the manga. One chapter, a whole manga or everything can be taken away, and brought back. A manga read under two names
// in two extensions is one row (manga/historyRows.ts). While private reading is on, the page says that nothing is added.
import { t, localDigits } from '../../i18n';
import { allHistory, clearHistory, resumeAt } from '../../manga/history';
import { forgetLast, forgetRow, historyLines, joinRecords, type HistDay, type HistLine, type HistRecord } from '../../manga/historyRows';
import { handLinks, mangaLibrary } from '../../manga/library';
import { chapterAfter } from '../../manga/nextAfter';
import { mangaEngine } from '../../manga/engine';
import { learnSources, sourceName } from '../../manga/sourceNames';
import { getSettings, updateSettings } from '../../settings';
import { navigate } from '../../router';
import { h, icon, iconButton, onLongPress, toast } from '../../ui/dom';
import { offerUndo } from '../../ui/undo';
import { DayList } from './dayList';
import { actMenu, button, chapterName, clock, count, cover, dayTitle, flips, from, iso, isPc, monthTitle, nChapters, num, page, state, titleOpts, waiting, whenBack, type Act } from './daysUi';
import { openReader } from './reader';
import { ageActs } from './veil';
import { openWork } from './work';

export const HISTORY = '/manga/history';
const nManga = count('mgdManga1', 'mgdMangaN');
const oneShot = (x: HistLine): boolean => x.work.format === 'oneshot';
/** What its button does, as a picture: goes on, goes to the next chapter, starts again. */
const does = (x: HistLine): string => (!ended(x) ? 'play' : oneShot(x) ? 'refresh' : 'stepFwd');
const ended = (x: HistLine): boolean => 'after' in resumeAt(x.last);

export function render(host: HTMLElement): () => void {
  const pc = isPc(); let all = new Map<string, HistRecord>(), days: HistDay[] = [], q = '', gone = false, busy = '', asking: { key: string; stop: () => void } | null = null, months: { at: number; n: number; day: number }[] = [];
  const more = iconButton('more', t('more'), (e) => pageMenu(e)); more.setAttribute('aria-haspopup', 'menu');
  const p = page(host, t('mgdHistory'), { cls: 'mgd-history', find: { label: t('mgdFindHist'), on: (words) => { q = words; draw(); p.body.scrollTop = 0; } }, actions: [more] });
  const note = h('div', { class: 'mgd-note', hidden: true }), side = h('nav', { class: 'mgd-months', 'aria-label': t('mgdMonths'), hidden: true }), main = h('div', { class: 'mgd-main' }), said = h('p', { class: 'mgd-said', role: 'status' }), box = h('div', { class: 'mgd-box' });
  const list = new DayList<HistLine>({
    scroller: p.body, label: t('mgdHistory'), headHeight: pc ? 52 : 46, foot: pc ? 20 : 10, gap: pc ? [12, 14] : [0, 0], cols: (w) => (pc ? Math.max(1, Math.floor((w + 14) / 414)) : 1), height: () => (pc ? 124 : 98),
    head: (d) => h('h2', null, dayTitle(Number(d.key))), key: (x) => x.key, sig: (x) => [x.title, x.by, x.last.k, x.last.p, x.last.of, x.last.d, x.last.r, x.last.l, x.at, x.n, x.work.cover, JSON.stringify(sourceName(x.last.r) ?? 0), busy === x.key].join('\n'), draw: row,
    at: (i) => markMonth(i),
  });
  box.append(list.el); main.append(note, said, box); p.body.append(main, side); box.prepend(waiting(6));

  /* ---- a row ---- */
  function words(x: HistLine): (string | HTMLElement)[] {
    const c = x.last, name = chapterName(c, x.work), end = ended(x); const at = h('time', { datetime: new Date(x.at).toISOString() }, clock(x.at));
    const place = end || c.of <= 0 && !c.p ? '' : pc && c.of > 0 ? t('mgdPageOf', { n: localDigits(c.p + 1), m: localDigits(c.of) }) : t('mgdPage', { n: localDigits(c.p + 1) });
    return [end ? t('mgdDone', { c: name }) : name, ...(place ? [' · ', place] : []), ' · ', at];
  }
  // (A one-shot read to its end has nothing to go on with: its row opens its page, and reading it again is in its menu.)
  function row(x: HistLine): HTMLElement {
    const c = x.last, end = ended(x), wait = busy === x.key, over = end && oneShot(x), go = t(over ? 'mgdOpen' : end ? 'mgdGoNext' : 'mgdGoOn'), sign = over ? 'library' : does(x);
    const pic = h('button', { type: 'button', class: 'mgd-pic', 'aria-label': t('mgdOpenNamed', { name: iso(x.title) }), title: pc ? t('mgdOpen') : null, onclick: () => openWork(x.key, x.work) }, cover(x.work, x.title, x.keys));
    const el = h('article', { class: `mgd-row${end ? ' ended' : ''}`, 'aria-label': x.title }, pic,
      h('button', { type: 'button', class: 'mgd-go', 'data-main': '', title: pc ? go : null, 'aria-busy': wait ? 'true' : null, onclick: () => (over ? openWork(x.key, x.work) : void goOn(x)) },
        h('span', { class: 'mgd-text' }, h('b', { class: 'mgd-title', dir: 'auto' }, x.title, x.by ? h('small', { dir: 'auto' }, iso(x.by)) : null), h('span', { class: 'mgd-line' }, ...words(x)), from(c.r, c.l), !end && c.of > 0 ? h('span', { class: 'mgd-bar', 'aria-hidden': 'true' }, h('i', { style: { width: `${Math.min(100, Math.max(3, ((c.p + 1) / c.of) * 100))}%` } })) : null),
        h('span', { class: `mgd-play${wait ? ' wait' : ''}`, 'aria-hidden': 'true' }, wait ? h('span', { class: 'spinner' }) : flips(icon(sign), sign)), h('span', { class: 'mgd-sr' }, go)),
      iconButton('more', t('mgdRowMenu', { name: iso(x.title) }), (e) => rowMenu(x, e)));
    onLongPress(el, (e) => rowMenu(x, e)); return el;
  }

  /* ---- going on ---- */
  async function goOn(x: HistLine): Promise<void> {
    // (Tapped twice it opens once; another manga tapped meanwhile is what he wants now.)
    if (asking?.key === x.key) return; asking?.stop(); const r = resumeAt(x.last), open = (chapter: string, o: { release?: string; page?: number } = {}): void => openReader({ work: x.key, chapter, ...o });
    if ('open' in r) { open(r.open, { release: r.releaseId, page: r.page }); return; } if (oneShot(x)) { open(r.after, { release: r.releaseId }); return; }
    // (Known chapters answer at once; the extension is asked only when they do not.)
    let next: string | null | undefined, on = true; const ctl = new AbortController(), timer = setTimeout(() => { busy = x.key; list.paint(); }, 150), late = setTimeout(() => ctl.abort(), 15_000);
    const mine = (asking = { key: x.key, stop: () => { on = false; if (asking === mine) asking = null; clearTimeout(timer); clearTimeout(late); ctl.abort(); if (busy === x.key) { busy = ''; if (!gone) list.paint(); } } });
    next = await Promise.race([chapterAfter(x, { engine: mangaEngine(), signal: ctl.signal }).catch(() => undefined), new Promise<undefined>((ok) => ctl.signal.addEventListener('abort', () => ok(undefined)))]);
    if (!on) return; mine.stop(); if (gone || !p.el.isConnected) return; if (next) { open(next); return; }
    // (Not known: the reader is opened at the end of the chapter that was finished, where it finds what follows itself.)
    if (next === undefined) { open(r.after, { release: r.releaseId, page: x.last.p }); return; }
    toast(t('mgdLatest', { c: chapterName(x.last, x.work) }), 'info', 5000, { label: t('mgdOpen'), run: () => openWork(x.key, x.work) });
  }

  /* ---- menus ---- */
  function rowMenu(x: HistLine, e: Event): void {
    const others = new Set(x.work.sourceRefs.filter((r) => !r.adult || sourceName(r.sourceId)).map((r) => r.sourceId)); others.delete(x.last.r.split('|', 1)[0]); const end = ended(x);
    const top = h('div', { class: 'mgd-row still' }, h('span', { class: 'mgd-pic' }, cover(x.work, x.title, x.keys)), h('span', { class: 'mgd-text' }, h('b', { class: 'mgd-title', dir: 'auto' }, x.title), h('span', { class: 'mgd-line' }, ...words(x)), from(x.last.r, x.last.l)));
    actMenu(x.title, [
      { icon: does(x), label: t(end && !oneShot(x) ? 'mgdGoNext' : end ? 'mgdAgain' : 'mgdGoOn'), run: () => void goOn(x) },
      { icon: 'library', label: t('mgdOpen'), run: () => openWork(x.key, x.work) },
      others.size > 0 && { icon: 'copy', label: t('mgdOtherExt'), end: num(others.size), run: () => openWork(x.key, x.work) },
      x.n > 1 && { icon: 'close', label: t('mgdForgetCh'), note: chapterName(x.last, x.work), run: () => void forget(x, false) },
      ...ageActs(x.work),
      { icon: 'trash', label: t('mgdForget'), note: nChapters(x.n), danger: true, run: () => void forget(x, true) },
    ] satisfies (Act | false)[], pc ? e : undefined, top);
  }
  function pageMenu(e: Event): void {
    const on = getSettings().incognito === true;
    actMenu(t('mgdHistory'), [
      { icon: on ? 'eye' : 'eyeOff', label: t(on ? 'mgdPrivateEnd' : 'mgdPrivate'), note: on ? undefined : t('mgdPrivateNote'), run: () => { updateSettings({ incognito: !on }); drawNote(); } },
      (q ? historyLines(all).length : list.size) > 0 && { icon: 'trash', label: t('mgdClear'), note: t('mgdClearNote'), danger: true, run: () => void clear() },
    ], pc ? e : undefined);
  }

  /* ---- taken away, and back ---- */
  async function away(label: string, take: () => Promise<() => Promise<void>>, ms?: number): Promise<void> {
    let undo: (() => Promise<void>) | null = null; const act = async (): Promise<void> => { undo = await take(); await load(true); };
    try { await act(); } catch { toast(t('mgdNotRemoved'), 'error', 4000); return; } offerUndo(label, async () => { await undo?.(); await load(true); }, act, { scope: HISTORY, ...(ms ? { ms } : {}) });
  }
  const forget = (x: HistLine, whole: boolean): Promise<void> => away(whole ? t('mgdGone', { name: iso(x.title) }) : t('mgdGoneCh', { name: iso(x.title), c: chapterName(x.last, x.work) }), () => (whole ? forgetRow(x) : forgetLast(x)));
  const clear = (): Promise<void> => away(t('mgdCleared'), () => clearHistory(), 12_000);

  /* ---- the page ---- */
  function drawNote(): void { const on = getSettings().incognito === true; note.hidden = !on; note.replaceChildren(...(on ? [icon('eyeOff'), h('span', { class: 'grow' }, t('mgdPrivateOn')), button(t('mgdTurnOff'), () => { updateSettings({ incognito: false }); drawNote(); }, { cls: 'text' })] : [])); }
  function markMonth(i: number): void { if (!pc || side.hidden) return; const at = months.filter((m) => m.day <= i).length - 1; side.querySelectorAll('button').forEach((b, k) => { if (k === at) { if (b.getAttribute('aria-current') !== 'true') { b.setAttribute('aria-current', 'true'); if (side.scrollHeight > side.clientHeight) b.scrollIntoView({ block: 'nearest' }); } } else b.removeAttribute('aria-current'); }); }
  function drawMonths(): void {
    if (!pc) return; months = []; let last = ''; days.forEach((d, i) => { const x = new Date(d.at), k = `${x.getFullYear()} ${x.getMonth()}`; if (k !== last) { last = k; months.push({ at: d.at, n: 0, day: i }); } months[months.length - 1].n += d.rows.length; });
    side.hidden = months.length < 2; let year = 0; side.replaceChildren(...months.flatMap((m) => { const y = new Date(m.at).getFullYear(), head = y !== year ? [h('b', null, monthTitle(m.at).replace(monthTitle(m.at, false), '').trim() || localDigits(y))] : []; year = y; return [...head, h('button', { type: 'button', 'aria-label': `${monthTitle(m.at)}: ${nManga(m.n)}`, title: nManga(m.n), onclick: () => list.show(m.day) }, h('span', null, monthTitle(m.at, false)), h('small', null, num(m.n)))]; }));
  }
  function draw(move = false): void {
    if (gone) return; days = historyLines(all, { q, title: titleOpts(), source: (id) => sourceName(id)?.name ?? '' }); const n = days.reduce((s, d) => s + d.rows.length, 0); box.querySelector('.mgd-wait')?.remove(); box.querySelector('.mgd-state')?.remove(); p.el.classList.toggle('bare', !n);
    list.set(days.map((d) => ({ key: String(d.day), items: d.rows })), move); said.textContent = q && n ? t(n === 1 ? 'mgdFound1' : 'mgdFoundN', { n: num(n) }) : ''; said.hidden = !said.textContent; p.search?.offer(n > 0 || !!q); drawMonths(); markMonth(0);
    if (!n) box.append(q ? state('search', t('mgdNoHit', { q: iso(q) }), t('mgdNoHitNote')) : state('history', t('mgdHistEmpty'), t('mgdHistEmptyNote'), button(t('mlDiscover'), () => navigate('/manga'), { icon: 'search', cls: 'primary' })));
  }
  async function load(move = false): Promise<void> {
    let got: Map<string, HistRecord>; try { got = joinRecords(await allHistory(), { entries: mangaLibrary(), hand: handLinks() }); } catch { if (gone) return; if (!all.size) { box.querySelector('.mgd-wait')?.remove(); box.querySelector('.mgd-state')?.remove(); p.el.classList.add('bare'); box.append(state('alert', t('mgdHistFail'), t('mgdHistFailNote'), button(t('tryAgain'), () => { box.querySelector('.mgd-state')?.remove(); box.prepend(waiting(6)); void load(); }, { icon: 'refresh', cls: 'primary' }))); } return; }
    if (gone) return; all = got; draw(move); if (await learnSources([...all.values()].map((r) => r.c[0].r)) && !gone) draw();
  }
  drawNote(); void load(); const off = whenBack(p.el, HISTORY, () => { drawNote(); void load(); });
  return () => { gone = true; asking?.stop(); off(); list.dispose(); p.drop(); };
}
