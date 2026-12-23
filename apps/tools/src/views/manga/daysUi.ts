// What the manga pages that go by days share (history, updates, what is coming, statistics): the page itself with its
// bar and its search, covers that come in late, an extension's small picture, names of languages, days and chapters,
// the menu of a row, and what is said when there is nothing to show.
import css from '../../styles/manga-days.css' with { type: 'text' };
import { calendarPref, dateLocale, formatHijri, getLang, localDigits, t } from '../../i18n';
import { keptCover, pictureSrc } from '../../manga/covers';
import { numberOf } from '../../manga/historyRows';
import { langTag, UNKNOWN } from '../../manga/lang';
import { onPolicyChange } from '../../manga/policy';
import { mangaPrefs } from '../../manga/prefs';
import { sourceName } from '../../manga/sourceNames';
import type { shownTitle } from '../../manga/titles';
import type { ChapterKey, Lang, Work } from '../../manga/types';
import { dayOf, dayStart, type Day } from '../../manga/upcoming';
import { back } from '../../router';
import { pushLayer } from '../../ui/backstack';
import { debounce, h, icon, iconButton, openSheet } from '../../ui/dom';

export type Key = Parameters<typeof t>[0];
export const isPc = (): boolean => document.documentElement.classList.contains('pc');
export function styles(): void { if (!document.getElementById('mgd-css')) document.head.append(h('style', { id: 'mgd-css' }, css as string)); }
/** A number as it stands alone: grouped by thousands, in the digits of the app. */
export const num = (n: number): string => localDigits(n.toLocaleString('en-US'));
/** Kept in one piece inside a line that runs the other way. */
export const iso = (s: string): string => `\u2068${s}\u2069`;
/** One of a thing, or many: «1 chapter», «14 chapters». */
export const count = (one: Key, many: Key) => (n: number): string => (n === 1 ? t(one) : t(many, { n: num(n) }));
export const nChapters = count('mgdCh1', 'mgdChN');

/* ---------- words ---------- */
const PREFER = { preferred: 'lang', english: 'english', romaji: 'romaji', native: 'native' } as const;
export const titleOpts = (): NonNullable<Parameters<typeof shownTitle>[1]> => ({ lang: getLang(), prefer: PREFER[mangaPrefs().titles] });

const langs = new Map<string, string>();
/** A language in its own words: that is how its readers look for it. */
export function langName(tag: Lang): string {
  const l = langTag(tag), had = langs.get(l); if (had !== undefined) return had; let s = '';
  if (l !== UNKNOWN) {
    const of = (code: string): string => { try { return new Intl.DisplayNames([code.split('-')[0]], { type: 'language', languageDisplay: 'standard', fallback: 'none' } as Intl.DisplayNamesOptions).of(code) ?? ''; } catch { return ''; } };
    const base = l.split('-')[0]; s = /^zh-(?:Hant|HK|TW)$/.test(l) ? '繁體中文' : /^zh-(?:Hans|CN)$/.test(l) ? '简体中文' : l === 'pt-BR' ? 'Português (BR)' : l === 'es-419' ? 'Español (LA)' : of(base) || l.toUpperCase(); s = s.charAt(0).toLocaleUpperCase(base) + s.slice(1);
  }
  langs.set(l, s); return s;
}

const formats = new Map<string, Intl.DateTimeFormat>();
const fmt = (o: Intl.DateTimeFormatOptions): Intl.DateTimeFormat => { const k = `${dateLocale()}|${JSON.stringify(o)}`; let f = formats.get(k); if (!f) formats.set(k, (f = new Intl.DateTimeFormat(dateLocale(), o))); return f; };
export const clock = (at: number): string => fmt({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(at));
export const dateText = (at: number, o: Intl.DateTimeFormatOptions): string => (calendarPref() === 'hijri' ? formatHijri(new Date(at), o) : fmt(o).format(new Date(at)));
/** «Today», «Yesterday», «Monday, 21 December», and the year where it is another one and not close by. */
export function dayTitle(day: Day, now = Date.now()): string {
  const today = dayOf(now); if (day === today) return t('histToday'); if (day === today - 1) return t('mgdYesterday'); if (day === today + 1) return t('mgdTomorrow');
  const at = dayStart(day), here = Math.abs(day - today) < 90 || new Date(at).getFullYear() === new Date(now).getFullYear(); return dateText(at, { weekday: 'long', day: 'numeric', month: 'long', ...(here ? {} : { year: 'numeric' }) });
}
export const monthTitle = (at: number, year = true): string => { const s = dateText(at, { month: 'long', ...(year ? { year: 'numeric' } : {}) }); return s.charAt(0).toLocaleUpperCase() + s.slice(1); };

/** A chapter by the name it goes by: its number (a part's too), its volume, or what it is called. */
export function chapterName(c: { k: ChapterKey; n?: number; t?: string; v?: string }, w?: Pick<Work, 'format'>): string {
  if (w?.format === 'oneshot') return t('mgdOneShot'); const vol = /^vol:(.+)$/.exec(c.k)?.[1]; if (vol) return t('mgdVolN', { n: localDigits(vol) });
  const again = /^v([^/]+)\/n:/.exec(c.k)?.[1], n = numberOf(c); if (n === undefined) return c.t ? iso(c.t) : t('mgdExtra'); return again ? t('mgdVolCh', { v: localDigits(again), n: localDigits(n) }) : t('mgdChapter', { n: localDigits(n) });
}

/* ---------- pictures ---------- */
const HUES = [212, 258, 292, 330, 186, 158, 232, 312];
/** An extension's picture, or the first letter of its name on a tile of its own colour. */
export function face(s: { name: string; icon?: string }): HTMLElement {
  let n = 0; for (const c of s.name) n = (n * 31 + c.codePointAt(0)!) >>> 0;
  const el = h('span', { class: 'mgd-face', 'aria-hidden': 'true', style: { '--hue': String(HUES[n % HUES.length]) } }, [...s.name.trim()][0]?.toLocaleUpperCase() ?? '');
  if (s.icon) el.append(h('img', { src: s.icon, alt: '', decoding: 'async', referrerpolicy: 'no-referrer', onload: () => el.classList.add('in'), onerror: (e: Event) => (e.target as HTMLElement).remove() })); return el;
}
/** Which extension, in which language: its name, and the language in its own words. Null when neither can be said. */
export function from(id: string, lang?: Lang): HTMLElement | null {
  const s = sourceName(id), l = lang ?? (s && s.lang !== UNKNOWN ? s.lang : undefined), words = l ? langName(l) : ''; if (!s && !words) return null;
  return h('span', { class: 'mgd-from' }, s ? face(s) : null, h('span', { class: 'mgd-cut' }, s ? h('bdi', null, s.name) : null, s && words ? ' · ' : null, words ? h('bdi', { lang: l }, words) : null));
}

/** A work's cover: the library's own copy, else asked for once the row has stood still a moment; the first letter of
 *  its name until then, and for good when there is no picture. */
export function cover(w: Pick<Work, 'key' | 'cover'>, title: string, keys: readonly string[] = [w.key]): HTMLElement {
  const el = h('span', { class: 'mgd-cover', 'aria-hidden': 'true' }, h('i', null, [...title.trim()][0]?.toLocaleUpperCase() ?? '')); const img = h('img', { alt: '', decoding: 'async', draggable: 'false' }) as HTMLImageElement; let done: (() => void) | null = null;
  img.addEventListener('load', () => { el.classList.add('in'); done?.(); }); img.addEventListener('error', () => { img.remove(); done?.(); });
  const get = async (): Promise<void> => {
    if (!el.isConnected) return; for (const k of keys) { const b = await keptCover(k); if (b) { const src = URL.createObjectURL(b); done = () => URL.revokeObjectURL(src); el.append(img); img.src = src; return; } }
    if (!w.cover) return; const p = await pictureSrc(w.cover); done = p.release; if (!el.isConnected) { p.release(); return; } el.append(img); img.src = p.src;
  };
  setTimeout(() => void get().catch(() => undefined), 60); return el;
}

/* ---------- the page ---------- */
export interface Page { el: HTMLElement; body: HTMLElement; actions: HTMLElement; /** Under the bar, above what scrolls. */ under: HTMLElement; search?: { words: () => string; open: () => void; close: () => boolean; /** Whether there is anything to search at all. */ offer: (on: boolean) => void }; /** The page is left. */ drop: () => void }
/** A page with its bar. `find`: a search — a field in the bar on a computer, a button that opens one under it on a phone. */
export function page(host: HTMLElement, title: string, o: { cls: string; home?: string; find?: { label: string; on: (q: string) => void }; actions?: HTMLElement[]; tabs?: HTMLElement | null }): Page {
  styles(); const pc = isPc(); const actions = h('div', { class: 'topbar-actions' }), under = h('div', { class: 'mgd-under' }), body = h('div', { class: 'body', tabindex: '-1' }); let search: Page['search'], field: HTMLElement | null = null, off: (() => void) | null = null;
  if (o.find) {
    const { label, on } = o.find; const tell = debounce(() => on(input.value.trim()), 120); const clear = h('button', { type: 'button', class: 'mgd-x', 'aria-label': t('mgdClearWords'), title: t('mgdClearWords'), hidden: true, onclick: () => { input.value = ''; clear.hidden = true; on(''); input.focus(); } }, icon('close'));
    const input = h('input', { type: 'search', class: 'mgd-q', placeholder: label, 'aria-label': label, enterkeyhint: 'search', autocomplete: 'off', dir: 'auto', oninput: () => { clear.hidden = !input.value; tell(); }, onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') input.blur(); if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (input.value) clear.click(); else search!.close(); } } }) as HTMLInputElement;
    field = h('div', { class: 'mgd-find' }, icon('search'), input, clear);
    const open = (): void => { if (!pc) { field!.hidden = false; glass!.hidden = true; } input.focus(); }, close = (): boolean => { if (pc || field!.hidden) { input.blur(); return false; } field!.hidden = true; glass!.hidden = false; if (input.value) { input.value = ''; clear.hidden = true; on(''); } return true; };
    const glass = pc ? null : iconButton('search', label, open); if (pc) actions.append(field); else { field.hidden = true; under.append(field); actions.append(glass!); } search = { words: () => input.value.trim(), open, close, offer: (on) => { if (pc) field!.hidden = !on; else { if (!on) close(); glass!.hidden = !on || !field!.hidden; } } };
    off = pushLayer({ kind: 'search', name: 'manga-days', on: () => el.isConnected && (pc ? !!input.value : !field!.hidden), back: () => { if (!pc) return close(); input.value = ''; clear.hidden = true; on(''); return true; } });
  }
  actions.append(...(o.actions ?? []));
  const el = h('div', { class: `view mgd ${o.cls}` }, h('header', { class: 'topbar' }, iconButton('back', t('back'), () => { if (!search?.close()) back(o.home ?? '/manga'); }), h('div', { class: 'title' }, h('span', { role: 'heading', 'aria-level': '1' }, title)), actions), o.tabs ?? null, under, body);
  body.addEventListener('scroll', () => el.classList.toggle('down', body.scrollTop > 2), { passive: true });
  // («/» or Ctrl+F: the search, as on the app's other pages.)
  if (pc && search) el.addEventListener('keydown', (e) => { if ((e.key === '/' && !(e.target as HTMLElement).closest('input, textarea')) || (e.key === 'f' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); search!.open(); } });
  host.append(el); return { el, body, actions, under, search, drop: () => { off?.(); el.remove(); } };
}

/** Nothing here yet, or something went wrong, and what can be done about it. */
export const state = (ic: string, title: string, note: string | null, ...acts: (HTMLElement | null)[]): HTMLElement =>
  h('div', { class: 'mgd-state', role: 'status' }, h('span', { class: 'mgd-glyph' }, icon(ic)), h('b', null, title), note ? h('p', null, note) : null, acts.some(Boolean) ? h('div', { class: 'mgd-acts' }, ...acts) : null);
export const button = (label: string, run: (e: Event) => void, o: { icon?: string; cls?: string } = {}): HTMLButtonElement => h('button', { type: 'button', class: `btn ${o.cls ?? 'tonal'}`, onclick: run }, o.icon ? icon(o.icon) : null, h('span', null, label));
/** Rows to come, in the shape of rows. */
export const waiting = (n: number, cls = ''): HTMLElement => h('div', { class: `mgd-wait ${cls}`, 'aria-busy': 'true', 'aria-label': t('loading') }, h('i', { class: 'mgd-wh' }), ...Array.from({ length: n }, () => h('div', { class: 'mgd-wr' }, h('i'), h('span', null, h('i'), h('i'), h('i')))));

/** An arrow that points the way of reading turns with the language. */
export const flips = <T extends Element>(el: T, name: string): T => { if (name === 'play' || name === 'stepFwd') el.classList.add('mgd-flip'); return el; };
export interface Act { icon: string; label: string; note?: string; end?: string; run: () => void; danger?: boolean }
/** What can be done with a row: a sheet with the row itself on top (a phone), a menu where the click was (a computer). */
export function actMenu(title: string, acts: (Act | null | false)[], at: Event | undefined, top?: HTMLElement): void {
  const sheet = openSheet(title, t('close'), { at }); const el = sheet.body.closest<HTMLElement>('.sheet'); el?.classList.add('mgd-menu'); if (top && !isPc()) { el?.classList.add('topped'); sheet.body.append(top); }
  for (const a of acts) if (a) sheet.body.append(h('button', { type: 'button', class: `dest-row ${a.danger ? 'danger' : ''}`, onclick: () => { sheet.close(); a.run(); } }, flips(icon(a.icon), a.icon), h('span', { class: 'grow' }, h('span', null, a.label), a.note ? h('small', null, a.note) : null), a.end ? h('span', { class: 'mgd-end' }, a.end) : null));
}
/** Called again when the page is come back to, or when what may be shown changes. `path`: its address. */
export function whenBack(el: HTMLElement, path: string, run: () => void): () => void {
  let here = true; const go = debounce(() => { if (el.isConnected) run(); }, 60); const see = (): void => { if (!document.hidden && here) go(); };
  const route = (): void => { const now = location.hash.replace(/^#/, '').split('?')[0] === path; if (now && !here) go(); here = now; };
  window.addEventListener('hashchange', route); document.addEventListener('visibilitychange', see); window.addEventListener('kt-manga-prefs', go); const off = onPolicyChange(go);
  return () => { window.removeEventListener('hashchange', route); document.removeEventListener('visibilitychange', see); window.removeEventListener('kt-manga-prefs', go); off(); };
}
/** «5 minutes ago», in the app's language. */
export function ago(at: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000)); const [n, u]: [number, Intl.RelativeTimeFormatUnit] = s < 60 ? [0, 'second'] : s < 3600 ? [Math.floor(s / 60), 'minute'] : s < 86400 ? [Math.floor(s / 3600), 'hour'] : s < 86400 * 30 ? [Math.floor(s / 86400), 'day'] : [Math.floor(s / 86400 / 30), 'month'];
  return new Intl.RelativeTimeFormat(dateLocale(), { numeric: 'auto' }).format(-n, u);
}
