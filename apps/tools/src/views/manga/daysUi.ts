import { partNoted } from './partUi';
import css from '../../styles/manga-days.css' with { type: 'text' };
import { calendarPref, dateLocale, formatHijri, getLang, localDigits, t } from '../../i18n';
import { numberOf } from '../../manga/historyRows';
import { langTag, UNKNOWN } from '../../manga/lang';
import { onPolicyChange } from '../../manga/policy';
import { mangaPrefs } from '../../manga/prefs';
import { onRated } from '../../manga/rating';
import { sourceName } from '../../manga/sourceNames';
import type { shownTitle } from '../../manga/titles';
import type { ChapterKey, Lang, Work } from '../../manga/types';
import { dayOf, dayStart, type Day } from '../../manga/upcoming';
import { back } from '../../router';
import { pushLayer } from '../../ui/backstack';
import type { Iconed } from '../../manga/iconKept';
import { showCover } from './coverView';
import { withIcon } from './extIcon';
import { debounce, h, icon, iconButton, openSheet } from '../../ui/dom';

export type Key = Parameters<typeof t>[0];
export const isPc = (): boolean => document.documentElement.classList.contains('pc');
export function styles(): void { if (!document.getElementById('mgd-css')) document.head.append(h('style', { id: 'mgd-css' }, css as string)); }
export const num = (n: number): string => localDigits(n.toLocaleString('en-US'));
export const iso = (s: string): string => `\u2068${s}\u2069`;
export const count = (one: Key, many: Key) => (n: number): string => (n === 1 ? t(one) : t(many, { n: num(n) }));
export const nChapters = count('mgdCh1', 'mgdChN');

const PREFER = { preferred: 'lang', english: 'english', romaji: 'romaji', native: 'native' } as const;
export const titleOpts = (): NonNullable<Parameters<typeof shownTitle>[1]> => ({ lang: getLang(), prefer: PREFER[mangaPrefs().titles] });

const langs = new Map<string, string>();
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
export function dayTitle(day: Day, now = Date.now()): string {
  const today = dayOf(now); if (day === today) return t('histToday'); if (day === today - 1) return t('mgdYesterday'); if (day === today + 1) return t('mgdTomorrow');
  const at = dayStart(day), here = Math.abs(day - today) < 90 || new Date(at).getFullYear() === new Date(now).getFullYear(); return dateText(at, { weekday: 'long', day: 'numeric', month: 'long', ...(here ? {} : { year: 'numeric' }) });
}
export const monthTitle = (at: number, year = true): string => { const s = dateText(at, { month: 'long', ...(year ? { year: 'numeric' } : {}) }); return s.charAt(0).toLocaleUpperCase() + s.slice(1); };

export function chapterName(c: { k: ChapterKey; n?: number; t?: string; v?: string }, w?: Pick<Work, 'format'> & Partial<Pick<Work, 'parts' | 'sourceRefs'>>): string {
  const piece = partNoted(c.k, w, c.t); if (piece) return piece; if (w?.format === 'oneshot') return t('mgdOneShot'); const vol = /^vol:(.+)$/.exec(c.k)?.[1]; if (vol) return t('mgdVolN', { n: localDigits(vol) });
  const again = /^v([^/]+)\/n:/.exec(c.k)?.[1], n = numberOf(c); if (n === undefined) return c.t ? iso(c.t) : t('mgdExtra'); return again ? t('mgdVolCh', { v: localDigits(again), n: localDigits(n) }) : t('mgdChapter', { n: localDigits(n) });
}

const HUES = [212, 258, 292, 330, 186, 158, 232, 312];
export function face(s: { name: string } & Iconed): HTMLElement {
  let n = 0; for (const c of s.name) n = (n * 31 + c.codePointAt(0)!) >>> 0;
  const el = h('span', { class: 'mgd-face', 'aria-hidden': 'true', style: { '--hue': String(HUES[n % HUES.length]) } }, [...s.name.trim()][0]?.toLocaleUpperCase() ?? '');
  return withIcon(el, s);
}
export function from(id: string, lang?: Lang): HTMLElement | null {
  const s = sourceName(id), l = lang ?? (s && s.lang !== UNKNOWN ? s.lang : undefined), words = l ? langName(l) : ''; if (!s && !words) return null;
  return h('span', { class: 'mgd-from' }, s ? face(s) : null, h('span', { class: 'mgd-cut' }, s ? h('bdi', null, s.name) : null, s && words ? ' · ' : null, words ? h('bdi', { lang: l }, words) : null));
}

export const cover = (w: Work, title: string, keys: readonly string[] = [w.key]): HTMLElement => showCover(h('span', { class: 'mgd-cover', 'aria-hidden': 'true' }, h('i', null, [...title.trim()][0]?.toLocaleUpperCase() ?? '')), w, { keys });

export interface Page { el: HTMLElement; body: HTMLElement; actions: HTMLElement; under: HTMLElement; search?: { words: () => string; open: () => void; close: () => boolean; offer: (on: boolean) => void }; drop: () => void }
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
  const inside = host.classList.contains('anime-body'); if (inside) host.classList.add('mgd-in');
  const el = h('div', { class: `view mgd ${o.cls}` }, inside ? null : h('header', { class: 'topbar' }, iconButton('back', t('back'), () => { if (!search?.close()) back(o.home ?? '/manga'); }), h('div', { class: 'title' }, h('span', { role: 'heading', 'aria-level': '1' }, title)), actions), o.tabs ?? null, inside ? h('div', { class: 'mgd-top' }, under, actions) : under, body);
  body.addEventListener('scroll', () => el.classList.toggle('down', body.scrollTop > 2), { passive: true });
  if (pc && search) el.addEventListener('keydown', (e) => { if ((e.key === '/' && !(e.target as HTMLElement).closest('input, textarea')) || (e.key === 'f' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); search!.open(); } });
  host.append(el); return { el, body, actions, under, search, drop: () => { off?.(); el.remove(); host.classList.remove('mgd-in'); } };
}

export const state = (ic: string, title: string, note: string | null, ...acts: (HTMLElement | null)[]): HTMLElement =>
  h('div', { class: 'mgd-state', role: 'status' }, h('span', { class: 'mgd-glyph' }, icon(ic)), h('b', null, title), note ? h('p', null, note) : null, acts.some(Boolean) ? h('div', { class: 'mgd-acts' }, ...acts) : null);
export const button = (label: string, run: (e: Event) => void, o: { icon?: string; cls?: string } = {}): HTMLButtonElement => h('button', { type: 'button', class: `btn ${o.cls ?? 'tonal'}`, onclick: run }, o.icon ? icon(o.icon) : null, h('span', null, label));
export const waiting = (n: number, cls = ''): HTMLElement => h('div', { class: `mgd-wait ${cls}`, 'aria-busy': 'true', 'aria-label': t('loading') }, h('i', { class: 'mgd-wh' }), ...Array.from({ length: n }, () => h('div', { class: 'mgd-wr' }, h('i'), h('span', null, h('i'), h('i'), h('i')))));

export const flips = <T extends Element>(el: T, name: string): T => { if (name === 'play' || name === 'stepFwd') el.classList.add('mgd-flip'); return el; };
export interface Act { icon: string; label: string; note?: string; end?: string; run: () => void; danger?: boolean }
export function actMenu(title: string, acts: (Act | null | false)[], at: Event | undefined, top?: HTMLElement): void {
  const sheet = openSheet(title, t('close'), { at }); const el = sheet.body.closest<HTMLElement>('.sheet'); el?.classList.add('mgd-menu'); if (top && !isPc()) { el?.classList.add('topped'); sheet.body.append(top); }
  for (const a of acts) if (a) sheet.body.append(h('button', { type: 'button', class: `dest-row ${a.danger ? 'danger' : ''}`, onclick: () => { sheet.close(); a.run(); } }, flips(icon(a.icon), a.icon), h('span', { class: 'grow' }, h('span', null, a.label), a.note ? h('small', null, a.note) : null), a.end ? h('span', { class: 'mgd-end' }, a.end) : null));
}
export function whenBack(el: HTMLElement, path: string, run: () => void): () => void {
  let here = true; const go = debounce(() => { if (el.isConnected) run(); }, 60); const see = (): void => { if (!document.hidden && here) go(); };
  const route = (): void => { const now = location.hash.replace(/^#/, '').split('?')[0] === path; if (now && !here) go(); here = now; };
  window.addEventListener('hashchange', route); document.addEventListener('visibilitychange', see); window.addEventListener('kt-manga-prefs', go); const off = onPolicyChange(go), unrated = onRated((lists) => { if (lists) go(); });
  return () => { window.removeEventListener('hashchange', route); document.removeEventListener('visibilitychange', see); window.removeEventListener('kt-manga-prefs', go); off(); unrated(); };
}
export function ago(at: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000)); const [n, u]: [number, Intl.RelativeTimeFormatUnit] = s < 60 ? [0, 'second'] : s < 3600 ? [Math.floor(s / 60), 'minute'] : s < 86400 ? [Math.floor(s / 3600), 'hour'] : s < 86400 * 30 ? [Math.floor(s / 86400), 'day'] : [Math.floor(s / 86400 / 30), 'month'];
  return new Intl.RelativeTimeFormat(dateLocale(), { numeric: 'auto' }).format(-n, u);
}
