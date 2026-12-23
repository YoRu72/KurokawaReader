// What an anime's page and a film's or a series' page have in common: the one full-width button that watches the next
// episode, the row of four icon actions under it, the facts and genres as lines of text, the summary (three lines, open
// at a tap), the episodes' one line of tools with its season picker, the season strip — one small bar per episode, a tap
// jumps to it —, the sheet of the list's choices, and the two columns of a wide window.
// (Its styles come with it, as text put in the page once: CSS imported from a lazy module would land in app.css.)
import css from '../styles/titlepage.css' with { type: 'text' };
import { h, icon, iconButton, openSheet, pickButton } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { menuCards, type MenuCard } from './menuCards';
import { epSort } from './epList';

export function titleCss(): void { if (!document.getElementById('titlepage-css')) document.head.append(h('style', { id: 'titlepage-css' }, css as string)); }
/** Room for a side column: the facts, the tracking and the summary beside the episodes. */
export const wide = matchMedia('(min-width: 1200px)');

/* ---------- the head's lines ---------- */
const apart = (xs: (string | Node)[]): HTMLElement[] => xs.flatMap((x, i) => [...(i ? [h('span', { class: 'sep' }, ' · ')] : []), h('span', { class: 'lp' }, x)]);
/** The facts on one line (each kept whole where it wraps). */
export function factsLine(parts: (string | Node | null | undefined | false)[]): HTMLElement {
  const xs = parts.filter((x): x is string | Node => !!x);
  return h('p', { class: 'anime-facts th-line dots' }, ...apart(xs));
}
/** The rating as a word of that line: a star and its number. */
export const starLine = (value: string): HTMLElement => h('span', { class: 'th-star p14-rating', role: 'img', 'aria-label': t('ratingChip', { n: localDigits(value) }) }, icon('star'), localDigits(value));
/** The rating and the genres, one line of words (a genre that leads somewhere is a link in it). */
export function genresLine(rating: HTMLElement | null, genres: ({ name: string; href?: string } | HTMLElement)[]): HTMLElement | null {
  if (!rating && !genres.length) return null;
  return h('p', { class: 'th-genres th-line dots' }, ...apart([...(rating ? [rating] : []), ...genres.map((g) => (g instanceof HTMLElement ? g : g.href ? h('a', { href: g.href, class: 'th-genre' }, g.name) : g.name))]));
}

/* ---------- the actions ---------- */
export interface WatchAct { /** «Continue · Episode 4» */ label: string; hint?: string; /** How much of it was watched (0–1). */ share?: number; run: () => void }
/** One of the four: an icon over its word. `say`: said in full where the word is short. */
export function actButton(cls: string, ic: string, label: string, run: (ev: Event) => void, o: { on?: boolean; say?: string; menu?: boolean } = {}): HTMLButtonElement {
  return h('button', { type: 'button', class: `th-act ${cls}${o.on ? ' on' : ''}`, 'aria-pressed': o.on === undefined ? undefined : String(o.on), 'aria-haspopup': o.menu ? 'menu' : undefined, title: o.say, 'aria-label': o.say, onclick: run }, icon(ic), h('span', { class: 'th-act-l' }, label)) as HTMLButtonElement;
}
export function actionsBox(watch: WatchAct | null, acts: HTMLElement[], cls = ''): HTMLElement {
  const share = watch?.share && watch.share > 0.01 && watch.share < 1 ? watch.share : 0;
  return h('div', { class: `tv-actions${cls ? ` ${cls}` : ''}` },
    watch ? h('button', { type: 'button', class: 'btn primary tv-watch-main', title: watch.hint, onclick: () => watch.run() }, icon('play'), h('span', { class: 'th-go-l' }, watch.label),
      share ? h('i', { class: 'th-go-bar', 'aria-hidden': 'true', style: { inlineSize: `${Math.round(share * 100)}%` } }) : null) : null,
    h('div', { class: 'th-acts' }, ...acts));
}
/** The actions put in the head in place of the last ones, the button in use still in use. */
export function setActions(head: HTMLElement, next: HTMLElement): void {
  const old = head.querySelector(':scope > .tv-actions'); if (!old) { head.append(next); return; }
  const at = old.contains(document.activeElement) ? [...old.querySelectorAll('button')].indexOf(document.activeElement as HTMLButtonElement) : -1;
  old.replaceWith(next); if (at >= 0) next.querySelectorAll('button')[at]?.focus({ preventScroll: true });
}

/* ---------- the summary ---------- */
let opened = '';
/** The summary, three lines of it until tapped, then all of it with the details under it (open always in a wide window). */
export function synopsis(key: string, text: string | undefined, details: [string, string][] = []): HTMLElement | null {
  if (!text && !details.length) return null;
  const rows = details.length ? h('dl', { class: 'th-details' }, ...details.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', { dir: 'auto' }, v)))) : null;
  const p = text ? h('p', { class: 'th-syn', dir: 'auto' }, text) : null;
  const more = h('button', { type: 'button', class: 'th-more', 'aria-label': t('animeSynopsis') }, icon('down'));
  const el = h('section', { class: 'card anime-synopsis' }, h('h3', null, t('animeSynopsis')), p, rows, more);
  const set = (on: boolean) => { el.classList.toggle('open', on); p?.classList.toggle('clamp', !on); more.setAttribute('aria-expanded', String(on)); };
  const flip = () => { const on = !el.classList.contains('open'); opened = on ? key : ''; set(on); };
  set(opened === key || !text); p?.addEventListener('click', () => { if (!String(getSelection())) flip(); }); more.addEventListener('click', flip);
  // (Short enough to be whole already, with nothing hidden under it: no button.)
  if (p && (!rows || wide.matches)) requestAnimationFrame(() => { if (!el.classList.contains('open') && p.scrollHeight <= p.clientHeight + 1) more.hidden = true; });
  return el;
}

/* ---------- a wide window's two columns ---------- */
export const columns = (main: HTMLElement[], side: HTMLElement[]): HTMLElement => h('div', { class: 'th-cols' }, h('div', { class: 'th-main' }, ...main), h('div', { class: 'th-side' }, ...side));
/** Children put in place, those already there left alone (a row scrolled sideways, a picture shown, stay as they are). */
export function putIn(box: Element, kids: Element[]): void {
  const keep = new Set(kids); for (const c of [...box.children]) if (!keep.has(c)) c.remove();
  kids.forEach((k, i) => { if (box.children[i] !== k) box.insertBefore(k, box.children[i] ?? null); });
}

/* ---------- the episodes' line of tools ---------- */
export interface EpTools {
  /** Its name, or its pickers (the season, the hundred of episodes shown). */
  heading: (HTMLElement | null)[];
  /** One short line under it: what is downloaded of it. */
  sub?: HTMLElement | null;
  search?: { el: HTMLElement; input: HTMLInputElement } | null;
  /** The sheet of the list's choices, and whether one of them is on now. */
  filter?: { on: boolean; open: (ev: Event) => void } | null;
}
export function epToolsLine(o: EpTools): HTMLElement {
  const s = o.search;
  const find = s ? iconButton('search', t('epSearchPh'), () => {
    const on = s.el.hidden; s.el.hidden = !on; find!.setAttribute('aria-expanded', String(on));
    if (on) s.input.focus(); else if (s.input.value) { s.input.value = ''; s.input.dispatchEvent(new Event('input')); }
  }) : null;
  if (s && find) { find.classList.add('ep-search-btn'); find.setAttribute('aria-expanded', String(!s.el.hidden)); if (!s.input.value && document.activeElement !== s.input) { s.el.hidden = true; find.setAttribute('aria-expanded', 'false'); } }
  const f = o.filter; const flt = f ? iconButton('filter', t('filters'), (ev) => f.open(ev)) : null;
  if (flt) { flt.classList.add('ep-filter-btn'); flt.classList.toggle('on', f!.on); flt.setAttribute('aria-haspopup', 'menu'); }
  return h('div', { class: 'card-head ep-tools' }, h('div', { class: 'ep-heading' }, h('div', { class: 'ep-heading-row' }, ...o.heading), o.sub ?? null), find, flt);
}
/** A picker that is the list's heading: «Season 2 ▾» (an option: its value, its name, an icon, a second line). */
export function headingPick<T extends string>(cls: string, title: string, options: [T, string, string?, string?][], value: T, pick: (v: T) => void): HTMLElement {
  const b = pickButton(title, options, value, pick, t('close')); b.classList.add('ep-head-pick', cls); return b;
}

/* ---------- the list's choices ---------- */
export type EpShow = 'all' | 'have' | 'missing';
export interface EpFilter {
  show?: { get: () => EpShow; set: (v: EpShow) => void };
  /** The hidden episodes, shown or not; no switch when there are none. */
  hidden?: { n: number; get: () => boolean; set: (v: boolean) => void };
  /** A computer's grid or list. */
  view?: { grid: () => boolean; set: (grid: boolean) => void };
  changed: () => void;
  /** What else the page offers of its episodes. */
  rows?: (c: MenuCard) => void;
}
export function epFilterSheet(ev: Event, o: EpFilter): void {
  const sh = openSheet(t('episodes'), t('close'), { at: ev }); sh.el.classList.add('ep-filter-sheet');
  const M = menuCards(sh); const c = M.card(), more = M.card();
  if (o.show) c.choice<EpShow>('filter', t('epShown'), [['all', t('epFilterAll')], ['have', t('epFilterHave')], ['missing', t('epFilterMissing')]], o.show.get, o.show.set, { act: 'show' });
  c.choice<'oldest' | 'newest'>('sort', t('tmOrder'), [['oldest', t('epSortOldest')], ['newest', t('epSortNewest')]], epSort, (v) => { if (getSettings().epSort === v) return; updateSettings({ epSort: v }); o.changed(); }, { act: 'sort' });
  if (o.view) c.toggle('grid', t('epViewGrid'), o.view.grid, o.view.set, { cls: 'ep-grid-sw', act: 'view' });
  if (o.hidden?.n) c.toggle('eyeOff', t('epHiddenN', { n: localDigits(o.hidden.n) }), o.hidden.get, o.hidden.set, { cls: 'ep-hidden-sw', act: 'hidden' });
  o.rows?.(more);
}

/* ---------- the season strip ---------- */
export interface StripEp { key: string; /** «Episode 8», «S1 E8» */ label: string; seen?: boolean; /** Watched in part (0–1). */ share?: number; have?: boolean; aired: boolean; next?: boolean }
/** One bar per episode: watched whole or in part, here on the device, not out yet, the next one taller. A tap — or a drag
 *  along it, the episode under the finger named — jumps to it. */
export function seasonStrip(eps: StripEp[], jump: (key: string) => void): HTMLElement | null {
  if (eps.length < 4) return null; const n = eps.length;
  const tip = h('span', { class: 'ep-strip-tip', 'aria-hidden': 'true', hidden: true });
  const bars = h('span', { class: 'ep-strip-bars', style: { gap: n > 120 ? '0' : n > 60 ? '1px' : n > 28 ? '2px' : '3px' } }, ...eps.map((e) => {
    const part = !e.seen && e.share && e.share > 0.01 ? Math.max(12, Math.round(e.share * 100)) : 0;
    return h('i', { class: [e.seen && 'seen', part && 'part', e.have && 'have', !e.aired && 'future', e.next && 'next'].filter(Boolean).join(' '), style: part ? { '--p': `${part}%` } : undefined });
  }));
  let at = Math.max(0, eps.findIndex((e) => e.next));
  // (A finger drawn along it picks an episode: never the swipe to the next section or tab, nor a drawer's.)
  const el = h('div', { class: 'ep-strip' + (n > 120 ? ' dense' : ''), 'data-no-page-swipe': '', 'data-no-edge': '', role: 'slider', tabindex: '0', 'aria-label': t('epStrip'), 'aria-valuemin': '1', 'aria-valuemax': String(n) }, bars, tip);
  const say = () => { el.setAttribute('aria-valuenow', String(at + 1)); el.setAttribute('aria-valuetext', eps[at].label); }; say();
  const rtl = () => getComputedStyle(el).direction === 'rtl';
  const point = (x: number) => {
    const r = bars.getBoundingClientRect(); const f = (rtl() ? r.right - x : x - r.left) / r.width; at = Math.max(0, Math.min(n - 1, Math.floor(f * n))); say();
    tip.hidden = false; tip.textContent = eps[at].label; const z = r.width / (bars.offsetWidth || r.width); const box = el.getBoundingClientRect();
    const half = tip.offsetWidth / 2; const mid = bars.children[at].getBoundingClientRect(); const c = (mid.left + mid.width / 2 - box.left) / z; tip.style.left = `${Math.max(half, Math.min(el.offsetWidth - half, c))}px`;
  };
  const hide = () => { tip.hidden = true; };
  let down = false;
  el.addEventListener('pointerdown', (e) => { if (e.button) return; down = true; el.setPointerCapture?.(e.pointerId); point(e.clientX); });
  el.addEventListener('pointermove', (e) => { if (down || e.pointerType === 'mouse') point(e.clientX); });
  el.addEventListener('pointerup', () => { if (!down) return; down = false; hide(); jump(eps[at].key); });
  el.addEventListener('pointercancel', () => { down = false; hide(); }); el.addEventListener('pointerleave', () => { if (!down) hide(); }); el.addEventListener('blur', hide);
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); hide(); jump(eps[at].key); return; }
    const d = e.key === 'ArrowRight' ? (rtl() ? -1 : 1) : e.key === 'ArrowLeft' ? (rtl() ? 1 : -1) : 0; const to = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : d ? at + d : -1;
    if (to < 0 || to >= n) return; e.preventDefault(); const r = bars.children[to].getBoundingClientRect(); point(r.left + r.width / 2);
  });
  return el;
}
/** A row brought to the middle of the page and lit for a moment. */
export function showRow(row: HTMLElement | null | undefined): void {
  if (!row) return; const still = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('reduce-motion');
  row.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' }); row.classList.remove('ep-flash'); void row.offsetWidth; row.classList.add('ep-flash');
  window.setTimeout(() => row.classList.remove('ep-flash'), 1600);
}
