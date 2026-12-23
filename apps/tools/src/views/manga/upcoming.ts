// When the next chapters are likely to come, told from how each series has come out until now (manga/upcoming.ts): five
// weeks from this one on, each day with the covers of what is expected, and the same by day as a list. Nothing is
// expected further ahead than that, so there is no month to turn. Series on a break are named at the end.
import { getLang, localDigits, t } from '../../i18n';
import { weekdayOrder, weekStartPref } from '../../anime/monthGrid';
import { mayKeep } from '../../manga/gate';
import { infos as allInfos, type WorkInfo } from '../../manga/known';
import { mangaLibrary } from '../../manga/library';
import { shownTitle } from '../../manga/titles';
import type { Work } from '../../manga/types';
import { coming, dayOf, dayStart, ymd, type Coming, type ComingRow, type Day } from '../../manga/upcoming';
import { isOver } from '../../manga/updates';
import { navigate } from '../../router';
import { h, icon } from '../../ui/dom';
import { DayList } from './dayList';
import { button, count, cover, dateText, dayTitle, isPc, num, page, state, titleOpts, waiting, whenBack } from './daysUi';
import { partNth } from './partUi';
import { openWork } from './work';

export const UPCOMING = '/manga/upcoming';
interface Row extends ComingRow { work: Work; title: string; every?: number }
interface Item { key: string; row: Row; chapter?: number; paused?: true }
const WEEKS = 5; const nComing = count('mgdComing1', 'mgdComingN');

export function render(host: HTMLElement): () => void {
  const pc = isPc(); let gone = false, got: Coming<Row> = { days: [], count: new Map(), paused: [] }, order: string[] = [], any = false; const p = page(host, t('mgdUpcoming'), { cls: 'mgd-upcoming' });
  const cal = h('section', { class: 'mgd-cal', 'aria-label': t('mgdCalendar') }), box = h('div', { class: 'mgd-box' }), main = h('div', { class: 'mgd-main' }, box);
  const list = new DayList<Item>({
    scroller: p.body, label: t('mgdUpcoming'), headHeight: pc ? 52 : 46, foot: 10, gap: pc ? [8, 0] : [0, 0], cols: () => 1, height: () => (pc ? 84 : 84),
    head: (d) => (d.key === 'paused' ? h('div', null, h('h2', null, t('mgdPaused')), h('small', null, num(d.items.length))) : h('h2', null, dayTitle(Number(d.key)))), key: (x) => x.key, sig: (x) => [x.row.title, x.chapter, x.row.guess, x.row.every, x.row.work.cover].join('\n'), draw: row, at: (i) => mark(order[i]),
  });
  box.append(list.el, waiting(5)); p.body.append(...(pc ? [cal, main] : [cal, main]));

  function row(x: Item): HTMLElement {
    const r = x.row, nth = (n: number): string => partNth(n, r.work) ?? t('mgdChapter', { n: localDigits(n) }), ch = x.chapter !== undefined ? nth(x.chapter) : '', how = x.paused ? (r.top !== undefined ? t('mgdLastWas', { c: nth(r.top) }) : '') : r.guess ? t('mgdGuess') : r.every ? (r.every === 7 ? t('mgdWeekly') : r.every === 1 ? t('mgdDaily') : r.every === 2 ? t('mgdEvery2') : t(r.every > 10 ? 'mgdEvery' : 'mgdEveryFew', { n: localDigits(r.every) })) : '';
    return h('article', { class: 'mgd-row small', 'aria-label': r.title }, h('button', { type: 'button', class: 'mgd-go', 'data-main': '', onclick: () => openWork(r.key, r.work) }, cover(r.work, r.title), h('span', { class: 'mgd-text' }, h('b', { class: 'mgd-title', dir: 'auto' }, r.title), h('span', { class: 'mgd-line' }, [ch, how].filter(Boolean).join(' · '))), h('span', { class: 'mgd-chev', 'aria-hidden': 'true' }, icon('chevronRight'))));
  }
  function mark(day: string | undefined): void { for (const el of cal.querySelectorAll<HTMLElement>('[data-day]')) el.classList.toggle('at', el.dataset.day === day); }
  const show = (day: Day): void => { const i = order.indexOf(String(day)); if (i >= 0) list.show(i); };
  function drawCal(): void {
    const today = dayOf(Date.now()), ws = weekStartPref(getLang()), names = weekdayOrder(ws); const back = names.indexOf(new Date(dayStart(today)).getDay()), first = today - back; const by = new Map(got.days.map((d) => [d.day, d.items]));
    const heads = names.map((_, i) => h('span', { class: 'mgd-wd', 'aria-hidden': 'true' }, dateText(dayStart(first + i), { weekday: 'short' })));
    const cells = Array.from({ length: WEEKS * 7 }, (_, i) => {
      const day = first + i, xs = by.get(day) ?? [], { d } = ymd(day), n = h('span', { class: 'mgd-dn' }, d === 1 || (i === 0 && pc) ? dateText(dayStart(day), pc ? { day: 'numeric', month: 'short' } : { month: 'short' }) : dateText(dayStart(day), { day: 'numeric' })), most = 1;
      const cls = `mgd-dc${day < today ? ' past' : ''}${day === today ? ' today' : ''}${xs.length ? ' has' : ''}`, label = `${dateText(dayStart(day), { weekday: 'long', day: 'numeric', month: 'long' })}${xs.length ? ` · ${nComing(xs.length)}` : ''}`; const pics = xs.slice(0, most).map((x) => cover(x.row.work, x.row.title)), rest = xs.length > most ? h('small', { class: 'mgd-plus', dir: 'ltr' }, `+${num(xs.length - most)}`) : null;
      return xs.length ? h('button', { type: 'button', class: cls, 'data-day': String(day), 'aria-label': label, title: pc ? xs.slice(0, 12).map((x) => x.row.title).join('\n') : null, ...(day === today ? { 'aria-current': 'date' } : {}), onclick: () => show(day) }, n, h('span', { class: 'mgd-dp' }, ...pics, rest)) : h('span', { class: cls, ...(day === today ? { 'aria-current': 'date', 'aria-label': label, role: 'img' } : { 'aria-hidden': 'true' }) }, n);
    });
    const total = got.days.reduce((s, d) => s + d.items.length, 0); cal.hidden = !total; cal.replaceChildren(h('div', { class: 'mgd-grid' }, ...heads, ...cells));
  }
  function draw(infos: ReadonlyMap<string, WorkInfo>): void {
    const now = Date.now(), o = titleOpts(); const entries = mangaLibrary().filter((e) => mayKeep(e.work)); any = entries.length > 0;
    const rows = entries.map((e): Row => { const i = infos.get(e.workKey) ?? {}; return { key: e.workKey, work: e.work, title: shownTitle(e.work, o), categories: e.category, next: i.next, paused: i.paused, guess: i.guess, top: i.top, every: i.every, over: isOver(e.work, i, now) }; });
    got = coming(rows, { now }); const by = new Intl.Collator(getLang(), { numeric: true, sensitivity: 'base' }); for (const d of got.days) d.items.sort((a, b) => Number(!!a.row.guess) - Number(!!b.row.guess) || by.compare(a.row.title, b.row.title)); got.paused.sort((a, b) => by.compare(a.title, b.title));
    const days = [...got.days.map((d) => ({ key: String(d.day), items: d.items.map((x): Item => ({ key: x.row.key, row: x.row, ...(x.chapter !== undefined ? { chapter: x.chapter } : {}) })) })), ...(got.paused.length ? [{ key: 'paused', items: got.paused.map((r): Item => ({ key: r.key, row: r, paused: true })) }] : [])];
    order = days.map((d) => d.key); box.querySelector('.mgd-wait')?.remove(); box.querySelector('.mgd-state')?.remove(); drawCal(); list.set(days); mark(order[0]); p.el.classList.toggle('bare', !days.length); if (!days.length) box.append(state('calendar', t('mgdUpcEmpty'), t(any ? 'mgdUpcEmptyNote' : 'mgdUpdNoLib'), any ? null : button(t('mlDiscover'), () => navigate('/manga'), { icon: 'search', cls: 'primary' })));
  }
  async function load(): Promise<void> {
    try { const i = await allInfos(); if (!gone) draw(i); } catch { if (gone || order.length) return; box.querySelector('.mgd-wait')?.remove(); box.querySelector('.mgd-state')?.remove(); cal.hidden = true; p.el.classList.add('bare'); box.append(state('alert', t('mgdUpcFail'), null, button(t('tryAgain'), () => { box.querySelector('.mgd-state')?.remove(); box.prepend(waiting(5)); void load(); }, { icon: 'refresh', cls: 'primary' }))); }
  }
  void load(); const off = whenBack(p.el, UPCOMING, () => void load()); return () => { gone = true; off(); list.dispose(); p.drop(); };
}
