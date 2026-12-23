// Reading in numbers: how long and how much in the time chosen, day by day, what most time went to, days in a row, and
// what the library holds. Works that may not be shown are in none of it (manga/stats.ts).
import { dateLocale, getLang, localDigits, t } from '../../i18n';
import { mayKeep } from '../../manga/gate';
import { allHistory } from '../../manga/history';
import { joinRecords, type HistRecord } from '../../manga/historyRows';
import { mangaJobs, onJobs, startJobs } from '../../manga/jobs';
import { infos as allInfos, type WorkInfo } from '../../manga/known';
import { handLinks, mangaLibrary } from '../../manga/library';
import { shelfRows, type Kind, type ShelfRow } from '../../manga/shelf';
import { mangaStats, type MangaStats, type Share } from '../../manga/stats';
import { shownTitle } from '../../manga/titles';
import { dayOf, dayStart } from '../../manga/upcoming';
import { keysOf } from '../../manga/works';
import { h, icon } from '../../ui/dom';
import { button, count, cover, dateText, isPc, langName, monthTitle, nChapters, num, page, state, titleOpts, waiting, whenBack, type Key } from './daysUi';
import { openWork } from './work';

export const STATS = '/manga/stats';
type Span = 30 | 365 | 0;
const SPANS: [Span, Key][] = [[30, 'mgdSpan30'], [365, 'mgdSpanYear'], [0, 'mgdSpanAll']];
const KIND: Record<Kind, Key> = { manga: 'mgdKManga', manhwa: 'mgdKManhwa', manhua: 'mgdKManhua', other: 'mgdKOther', longstrip: 'mgdKStrip', oneshot: 'mgdOneShot', doujinshi: 'mgdKDoujin', novel: 'mgdKNovel' };
const nDays = count('mgdDay1', 'mgdDayN');
interface Bar { at: number; to: number; seconds: number; chapters: number }

/** «42 hr 10 min»; under a minute is said as one. */
export function spent(seconds: number): string {
  const m = Math.max(seconds > 0 ? 1 : 0, Math.round(seconds / 60)), long = getLang() === 'ar'; const say = (n: number, unit: 'hour' | 'minute'): string => new Intl.NumberFormat(dateLocale(), { style: 'unit', unit, unitDisplay: long ? 'long' : 'short' }).format(n);
  const hours = Math.floor(m / 60), rest = m % 60; const l = [...(hours ? [say(hours, 'hour')] : []), ...((rest && hours < 10) || !hours ? [say(rest, 'minute')] : [])]; return new Intl.ListFormat(dateLocale(), { type: 'unit', style: long ? 'long' : 'narrow' }).format(l);
}

export function render(host: HTMLElement): () => void {
  const pc = isPc(); let gone = false, span: Span = 30, hist = new Map<string, HistRecord>(), infos: ReadonlyMap<string, WorkInfo> = new Map(), ready = false; const p = page(host, t('mgdStats'), { cls: 'mgd-stats' });
  const pick = h('div', { class: 'segmented mgd-span', role: 'group', 'aria-label': t('mgdSpan') }), box = h('div', { class: 'mgd-sbox' }, waiting(4)); if (pc) p.actions.append(pick); p.body.append(...(pc ? [box] : [pick, box])); pick.hidden = true;
  const card = (cls: string, title: string | null, ...x: (HTMLElement | null)[]): HTMLElement => h('section', { class: `mgd-card ${cls}` }, title ? h('h2', null, title) : null, ...x);
  const fact = (value: string, label: string): HTMLElement => h('div', { class: 'mgd-fact' }, h('b', null, value), h('span', null, label));

  /* ---- the chart ---- */
  /** A bar for each day of a month, for each month of longer, or for each year when the months would be too many. */
  const yearly = (s: MangaStats): boolean => span !== 30 && s.days.length > 3 * 366;
  function bars(s: MangaStats): Bar[] {
    if (span === 30) return s.days.map((d) => ({ at: d.at, to: d.at, seconds: d.seconds, chapters: d.chapters })); const out: Bar[] = []; let last = '';
    for (const d of s.days) { const x = new Date(d.at), k = yearly(s) ? `${x.getFullYear()}` : `${x.getFullYear()} ${x.getMonth()}`; if (k !== last) { last = k; out.push({ at: d.at, to: d.at, seconds: 0, chapters: 0 }); } const b = out[out.length - 1]; b.to = d.at; b.seconds += d.seconds; b.chapters += d.chapters; } return out;
  }
  function chart(s: MangaStats): HTMLElement {
    const l = bars(s), years = yearly(s), most = Math.max(...l.map((b) => b.seconds), 60); // (The line half way up says a whole number too.)
    const steps = [600, 1200, 1800, 3600, 7200, 14400, 21600, 28800, 43200, 72000, 108000, 180000, 360000, 720000, 1.8e6]; const top = steps.find((x) => x >= most) ?? Math.ceil(most / 3.6e6) * 3.6e6;
    const name = (b: Bar): string => (span === 30 ? dateText(b.at, { weekday: 'long', day: 'numeric', month: 'long' }) : years ? dateText(b.to, { year: 'numeric' }) : monthTitle(b.at)), words = (b: Bar): string => (b.seconds || b.chapters ? `${spent(b.seconds)}${b.chapters ? ` · ${nChapters(b.chapters)}` : ''}` : t('mgdNoRead'));
    const all = h('span', null, t(span === 30 ? 'mgdPerDay' : years ? 'mgdPerYear' : 'mgdPerMonth')), said = h('p', { class: 'mgd-csaid', role: 'status' }, all); let at = -1;
    // (The numbers stand beside the bars, in a column as wide as they are.)
    const wide = [top, top / 2].map((x) => [...spent(x)].reduce((n, c) => n + (c > '\u2e7f' ? 13 : 7), 10)), lab = { '--mgd-lab': `${Math.max(...wide)}px` };
    const plot = h('div', { class: 'mgd-plot', style: lab, tabindex: '0', role: 'group', 'aria-label': t('mgdReadTime'), 'aria-roledescription': t('mgdChart') }, h('span', { class: 'mgd-line-top' }, h('i', null, spent(top))), h('span', { class: 'mgd-line-mid' }, h('i', null, spent(top / 2))), ...l.map((b) => h('span', { class: 'mgd-col' }, h('i', { style: { height: b.seconds ? `max(3px, ${((b.seconds / top) * 100).toFixed(2)}%)` : '0' } }))));
    const cols = [...plot.querySelectorAll<HTMLElement>('.mgd-col')]; const choose = (i: number): void => { if (i === at) return; cols[at]?.classList.remove('on'); at = i; plot.classList.toggle('some', i >= 0); if (i < 0) { said.replaceChildren(all); return; } cols[i].classList.add('on'); said.replaceChildren(h('b', null, name(l[i])), ' ', words(l[i])); };
    const under = (e: PointerEvent): number => { const r = plot.getBoundingClientRect(), a = cols[0].getBoundingClientRect(), z = cols[cols.length - 1].getBoundingClientRect(); void r; const from = Math.min(a.left, z.left), wide = Math.max(a.right, z.right) - from; let i = Math.floor(((e.clientX - from) / wide) * l.length); if (document.documentElement.dir === 'rtl') i = l.length - 1 - i; return Math.min(l.length - 1, Math.max(0, i)); };
    plot.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' || e.buttons) choose(under(e)); }); plot.addEventListener('pointerdown', (e) => choose(under(e))); plot.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') choose(-1); }); plot.addEventListener('blur', () => choose(-1));
    plot.addEventListener('keydown', (e) => { const back = document.documentElement.dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft', on = back === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft'; if (e.key === back || e.key === on) { e.preventDefault(); choose(Math.min(l.length - 1, Math.max(0, at < 0 ? l.length - 1 : at + (e.key === on ? 1 : -1)))); } if (e.key === 'Escape' && at >= 0) { e.stopPropagation(); choose(-1); } });
    const every = span === 30 ? Math.round(l.length / (pc ? 6 : 4)) : Math.ceil(l.length / (pc ? 13 : 8)); const axis = h('div', { class: 'mgd-axis', style: lab, 'aria-hidden': 'true' }, ...l.map((b, i) => h('span', null, (l.length - 1 - i) % every === 0 ? h('i', null, span === 30 ? dateText(b.at, { day: 'numeric', month: 'short' }) : years ? dateText(b.to, { year: 'numeric' }) : dateText(b.at, { month: 'short' })) : null)));
    return card('mgd-chart', t('mgdReadTime'), said, plot, axis, h('table', { class: 'mgd-sr' }, h('caption', null, t('mgdReadTime')), h('tbody', null, ...l.filter((b) => b.seconds || b.chapters).map((b) => h('tr', null, h('th', { scope: 'row' }, name(b)), h('td', null, words(b)))))));
  }
  /** One colour, longer for more; the number stands beside its bar. */
  function shares<T extends string>(title: string, l: Share<T>[], name: (id: T) => string, of: (x: Share<T>) => number, say: (n: number) => string): HTMLElement | null {
    const rows = l.map((x) => ({ n: name(x.id), v: of(x) })).filter((x) => x.v > 0 && x.n).sort((a, b) => b.v - a.v).slice(0, 6); if (!rows.length) return null; const top = rows[0].v;
    return card('mgd-shares', title, h('dl', null, ...rows.flatMap((r) => [h('dt', null, h('bdi', null, r.n)), h('dd', null, h('span', { class: 'mgd-hbar', 'aria-hidden': 'true' }, h('i', { style: { width: `${Math.max(2, (r.v / top) * 100)}%` } })), h('span', null, say(r.v)))])));
  }

  /** How many chapters are there, by the key they were fetched under. */
  const fetched = (): Map<string, number> => { const m = new Map<string, number>(); for (const j of mangaJobs()) if (j.stage === 'ready') m.set(j.workKey, (m.get(j.workKey) ?? 0) + 1); return m; };
  const shelf = (): ShelfRow[] => { const entries = mangaLibrary(), works = new Map(entries.map((e) => [e.workKey, e.work])), have = fetched(); return shelfRows({ entries, infos, cats: [], downloaded: (k) => { const w = have.size ? works.get(k) : undefined; return w ? [...new Set(keysOf(w))].reduce((n, x) => n + (have.get(x) ?? 0), 0) : 0; }, title: titleOpts() }); };
  const inLibrary = (s: MangaStats): HTMLElement | null => { const part = s.chapters.total ? s.chapters.read / s.chapters.total : 0;
    return s.works ? card('mgd-lib', t('mgdInLibrary'), h('div', { class: 'mgd-facts' }, fact(num(s.works), t('mgdFManga')), fact(num(s.started), t('mgdFStarted')), fact(num(s.finished), t('mgdFFinished')), ...(s.chapters.downloaded ? [fact(num(s.chapters.downloaded), t('mgdFDown'))] : []), ...(s.score ? [fact(localDigits(s.score.mean.toFixed(0)), t('mgdFScore'))] : [])),
      s.chapters.total ? h('div', { class: 'mgd-part' }, h('span', null, t('mgdOfChapters', { n: num(s.chapters.read), m: num(s.chapters.total) })), h('span', { class: 'mgd-bar', 'aria-hidden': 'true' }, h('i', { style: { width: `${part * 100}%` } }))) : null) : null; };
  // (While chapters come in only this card can change, and only when one more is there: the bar he looks at stays chosen.)
  let lib: HTMLElement | null = null, had = '';
  function came(): void { if (gone || !ready || !lib) return; const now = JSON.stringify([...fetched()]); if (now === had) return; had = now; const next = inLibrary(mangaStats({ rows: shelf(), history: new Map(), now: Date.now() })); if (next) { lib.replaceWith(next); lib = next; } }

  function draw(): void {
    if (gone || !ready) return; const now = Date.now(), rows = shelf(); had = JSON.stringify([...fetched()]);
    const since = span ? dayStart(dayOf(now) - span + 1) : undefined; const s = mangaStats({ rows, history: hist, now, ...(since !== undefined ? { since } : {}) }); const any = s.works > 0 || [...hist.values()].some((r) => mayKeep(r.w)); pick.hidden = !any; p.el.classList.toggle('bare', !any);
    if (!any) { box.replaceChildren(state('chart', t('mgdStatsEmpty'), t('mgdStatsEmptyNote'))); return; }
    pick.replaceChildren(...SPANS.map(([v, k]) => h('button', { type: 'button', class: v === span ? 'on' : '', 'aria-pressed': String(v === span), onclick: () => { span = v; draw(); } }, t(k))));
    const from = since === undefined ? -Infinity : dayOf(since), o = titleOpts(); const most = [...hist.values()].filter((r) => mayKeep(r.w)).map((r) => ({ r, s: r.d.reduce((n, d) => n + (d[0] >= from ? d[2] : 0), 0), c: r.d.reduce((n, d) => n + (d[0] >= from ? d[3] : 0), 0) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, pc ? 6 : 5);
    const read = card('mgd-hero', null, h('div', { class: 'mgd-big' }, h('b', null, spent(s.read.seconds)), h('span', null, t('mgdSpentReading'))), h('div', { class: 'mgd-facts' }, fact(num(s.read.chapters), t('mgdFChapters')), fact(num(s.read.works), t('mgdFManga')), fact(num(s.read.days), t('mgdFDays'))));
    const row = card('mgd-streak', null, h('span', { class: 'mgd-flame', 'aria-hidden': 'true' }, icon('calendar')), h('div', { class: 'grow' }, h('b', null, s.streak.now ? t('mgdStreak', { d: nDays(s.streak.now), n: num(s.streak.now) }) : t('mgdNoStreak')), h('span', null, s.streak.now && !s.streak.today ? t('mgdStreakKeep') : t('mgdStreakBest', { d: nDays(s.streak.best), n: num(s.streak.best) }))));
    const top = most.length ? card('mgd-most', t('mgdMost'), h('ol', null, ...most.map((x) => { const title = shownTitle(x.r.w, o); return h('li', null, h('button', { type: 'button', onclick: () => openWork(x.r.keys[0], x.r.w) }, cover(x.r.w, title, x.r.keys), h('span', { class: 'mgd-text' }, h('b', { class: 'mgd-title', dir: 'auto' }, title), h('span', { class: 'mgd-line' }, [spent(x.s), x.c ? nChapters(x.c) : ''].filter(Boolean).join(' · '))))); }))) : null;
    lib = inLibrary(s);
    const used = s.read.seconds > 0; const val = (x: Share<string>): number => (used ? x.seconds : x.works), say = (n: number): string => (used ? spent(n) : num(n));
    const kinds = shares(t('mgdKinds'), s.kinds.filter((x) => x.id !== 'longstrip'), (k) => t(KIND[k]), val, say), langs = shares(t('mgdLangs'), s.langs, (l) => langName(l), val, say);
    // (Nothing read in the time chosen: an empty chart says less than the noughts above it.)
    const drawn = used || s.read.chapters ? chart(s) : null, line = s.streak.best ? row : null; read.classList.toggle('alone', !line);
    if (pc) box.replaceChildren(...[read, line, drawn, top, kinds, langs, lib].filter((x): x is HTMLElement => !!x)); else box.replaceChildren(...[read, drawn, line, top, kinds, langs, lib].filter((x): x is HTMLElement => !!x));
  }
  async function load(): Promise<void> {
    try { const [a, b] = await Promise.all([allHistory(), allInfos()]); hist = joinRecords(a, { entries: mangaLibrary(), hand: handLinks() }); infos = b; ready = true; void startJobs().catch(() => undefined); draw(); }
    catch { if (gone || ready) return; p.el.classList.add('bare'); box.replaceChildren(state('alert', t('mgdStatsFail'), null, button(t('tryAgain'), () => { box.replaceChildren(waiting(4)); void load(); }, { icon: 'refresh', cls: 'primary' }))); }
  }
  void load(); const offs = [onJobs(came), whenBack(p.el, STATS, () => void load())]; return () => { gone = true; for (const f of offs) f(); p.drop(); };
}
