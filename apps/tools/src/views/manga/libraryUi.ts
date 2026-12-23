// What the pages of the manga library share: their styles, a menu, a chip with three states, a switch's row, and the
// covers — kept ones at once, the others fetched a few at a time, those on the screen first.
import css from '../../styles/manga-library.css' with { type: 'text' };
import { coverColors, h, icon, iconButton, openSheet } from '../../ui/dom';
import { back } from '../../router';
import { getLang, localDigits, t } from '../../i18n';
import type { Strings } from '../../i18n/en';
import { keepCover, keptCover } from '../../manga/covers';
import { coverOf } from '../../manga/policy';
import { mangaPrefs } from '../../manga/prefs';
import { shownTitle } from '../../manga/titles';
import type { Tri } from '../../manga/shelf';
import type { Lang, Work } from '../../manga/types';

export const isPc = (): boolean => document.documentElement.classList.contains('pc');
export function libraryCss(): void { if (!document.getElementById('manga-library-css')) document.head.append(h('style', { id: 'manga-library-css' }, css as string)); }
export const num = (n: number | string): string => localDigits(n);
/** «1 chapter», «12 chapters»: a string for one, a string for many. */
export const counted = (n: number, one: keyof Strings, many: keyof Strings): string => (n === 1 ? t(one) : t(many, { n: num(n) }));
/** «Every 5 days»: how often something is looked at (Arabic has a word of its own for two, a few and many). */
export const everyDays = (n: number): string => (n === 1 ? t('mlDay1') : n === 2 ? t('mlDays2') : t(n > 10 ? 'mlDays' : 'mlDaysFew', { n: num(n) }));
export const everyHours = (n: number): string => (n === 24 ? t('mlDay1') : t(n > 10 ? 'mlHours' : 'mlHoursFew', { n: num(n) }));
export const nWorks = (n: number): string => counted(n, 'mlWork1', 'mlWorkN');
export const nChapters = (n: number): string => counted(n, 'stgCh1', 'stgChN');
/** A name in the middle of a sentence, whichever way it is written. */
export const iso = (s: string): string => `\u2068${s}\u2069`;

const names = new Map<string, Intl.DisplayNames | null>();
export function langName(code: Lang): string {
  const ui = getLang(); if (!names.has(ui)) { let d: Intl.DisplayNames | null = null; try { d = new Intl.DisplayNames([ui, 'en'], { type: 'language', languageDisplay: 'standard' } as Intl.DisplayNamesOptions); } catch { /* not a language it knows */ } names.set(ui, d); }
  if (code === 'all' || code === 'multi') return t('mlLangMany'); try { const n = names.get(ui)?.of(code); return n ? n[0].toLocaleUpperCase(ui) + n.slice(1) : code; } catch { return code; }
}

const PREFER = { preferred: 'lang', english: 'english', romaji: 'romaji', native: 'native' } as const;
/** How titles are to be shown, by the reader's choice. */
export const titleHow = (): { lang: Lang; prefer: 'lang' | 'english' | 'romaji' | 'native' } => ({ lang: getLang(), prefer: PREFER[mangaPrefs().titles] });
export const titleOf = (w: Work): string => shownTitle(w, { ...titleHow(), origin: w.origin });

/* ---------- small parts ---------- */
/** A page inside the section: its bar with the way back, and what scrolls under it. */
export function subPage(host: HTMLElement, title: string, cls: string, home: string, ...tools: HTMLElement[]): { bar: HTMLElement; title: HTMLElement; body: HTMLElement; end: () => void } {
  libraryCss(); host.classList.add('view', 'ml-sub', cls); const name = h('span', { dir: 'auto' }, title); const body = h('div', { class: 'body ml-body', tabindex: '-1' });
  const bar = h('header', { class: 'topbar' }, iconButton('back', t('back'), () => back(home)), h('div', { class: 'title' }, name), h('div', { class: 'topbar-actions' }, ...tools)); host.replaceChildren(bar, body);
  return { bar, title: name, body, end: () => { host.replaceChildren(); host.classList.remove('ml-sub', cls); } };
}
export const button = (label: string, run: () => void, o: { kind?: 'primary' | 'tonal' | 'text' | 'danger'; icon?: string; id?: string; small?: boolean; disabled?: boolean } = {}): HTMLButtonElement => h('button', { type: 'button', class: `btn ${o.kind ?? 'tonal'}${o.small ? ' small' : ''}`, 'data-id': o.id ?? null, disabled: o.disabled ?? null, onclick: run }, o.icon ? icon(o.icon) : null, h('span', null, label));
/** One line of text asked for: a name. Empty, or closed: nothing. */
export function askText(title: string, label: string, value: string, ok: string, done: (v: string) => string | null, most = 60): void {
  const field = h('input', { type: 'text', value, maxlength: String(most), 'aria-label': label, dir: 'auto', enterkeyhint: 'done', autocomplete: 'off' }), wrong = h('p', { class: 'ml-wrong', role: 'alert' });
  const sh = openSheet(title, t('close'), { stack: true }); const go = (): void => { const v = field.value.trim(); if (!v) { field.focus(); return; } const no = done(v); if (no) { wrong.textContent = no; field.focus(); return; } sh.close(); };
  sh.body.append(h('form', { class: 'ml-ask', onsubmit: (e: Event) => { e.preventDefault(); go(); } }, h('label', { class: 'mf-field' }, field), wrong)); sh.actions.append(button(t('cancel'), () => sh.close(), { kind: 'text' }), button(ok, go, { kind: 'primary', id: 'ok' })); requestAnimationFrame(() => { field.focus(); field.select(); });
}
const HUES = [212, 258, 292, 330, 186, 158, 232, 312];
/** An extension's picture, or the first letter of its name. */
export function face(name: string, pic?: string, cls = ''): HTMLElement {
  let n = 0; for (const c of name) n = (n * 31 + c.codePointAt(0)!) >>> 0; const el = h('span', { class: `ml-face ${cls}`, 'aria-hidden': 'true', style: { '--hue': String(HUES[n % HUES.length]) } }, [...name.trim()][0]?.toLocaleUpperCase() ?? '?');
  if (pic) el.append(h('img', { src: pic, alt: '', decoding: 'async', referrerpolicy: 'no-referrer', onerror: (e: Event) => (e.target as HTMLElement).remove() })); return el;
}
export interface MenuItem { id?: string; icon: string; label: string; /** Said smaller, after it. */ note?: string; run: () => void; on?: boolean; danger?: boolean }
export function menu(title: string, items: (MenuItem | null | false)[], at?: Event | { x: number; y: number }): void {
  const sh = openSheet(title, t('close'), at ? { at } : {}); sh.el.classList.add('ml-menu');
  sh.body.append(h('div', { class: 'ml-rows' }, ...items.filter((x): x is MenuItem => !!x).map((x) => h('button', { type: 'button', class: `ml-mi${x.danger ? ' danger' : ''}`, 'data-id': x.id ?? null, ...(x.on === undefined ? {} : { 'aria-pressed': String(x.on) }), onclick: () => { sh.close(); x.run(); } }, icon(x.icon), h('span', { class: 'grow', dir: 'auto' }, x.label), x.note ? h('small', { dir: 'auto' }, x.note) : null, x.on ? icon('check') : null))));
}
export function switchRow(label: string, on: boolean, set: (on: boolean) => void, note?: string, id?: string): HTMLElement {
  return h('label', { class: 'row switch-row ml-switch', 'data-id': id ?? null }, h('span', { class: 'grow' }, label, note ? h('small', null, note) : null), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
}
/** The switch of a row that has its own words. */
export const onOff = (label: string, on: boolean, set: (on: boolean) => void): HTMLElement => h('label', { class: 'switch-row ml-onoff' }, h('input', { type: 'checkbox', role: 'switch', checked: on, 'aria-label': label, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
/** Off, only these, not these: a tap goes round, a right click or a long press leaves out at once (`out`). */
export function triChip(id: string, label: string, state: Tri | undefined, o: { n?: number; tap: () => void; out: () => void }): HTMLButtonElement {
  const b = h('button', { type: 'button', class: `mf-chip${state === 1 ? ' yes' : state === -1 ? ' no' : ''}`, 'data-id': id, 'aria-pressed': String(state === 1), 'aria-label': state ? `${label} (${t(state === 1 ? 'tagRequired' : 'tagLeftOut')})` : label, onclick: o.tap }, state ? icon(state === 1 ? 'check' : 'minus') : null, h('span', { class: 'mf-n', dir: 'auto' }, label), o.n ? h('small', null, num(o.n)) : null);
  b.addEventListener('contextmenu', (e) => { e.preventDefault(); o.out(); }); return b;
}
export function segmented<T extends string>(label: string, all: readonly { id: T; label: string; icon?: string }[], value: T, pick: (v: T) => void): HTMLElement {
  const el = h('div', { class: 'segmented ml-seg', role: 'radiogroup', 'aria-label': label }, ...all.map((x) => h('button', { type: 'button', role: 'radio', 'data-id': x.id, 'aria-checked': String(x.id === value), 'aria-pressed': String(x.id === value), onclick: () => { for (const b of el.children) { const on = (b as HTMLElement).dataset.id === x.id; b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-checked', String(on)); } pick(x.id); } }, x.icon ? icon(x.icon) : null, h('span', null, x.label))));
  return el;
}
export const stateBlock = (glyph: string, title: string, note: string | null, ...actions: (HTMLElement | null)[]): HTMLElement => h('div', { class: 'empty ml-empty' }, h('div', { class: 'glyph', 'aria-hidden': 'true' }, icon(glyph)), h('h2', null, title), note ? h('p', null, note) : null, actions.some(Boolean) ? h('div', { class: 'actions' }, ...actions) : null);

/* ---------- covers ---------- */
// (Addresses of pictures already in hand; the ones shown longest ago are let go of when there are many.)
const MOST = 500, AT_ONCE = 6; const here = new Map<string, string>(); let line: { id: string; go: () => Promise<Blob | string | undefined> }[] = []; let busy = 0; const none = new Set<string>();
const spots = (id: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`[data-art="${CSS.escape(id)}"]`)];
const img = (src: string, seen: boolean): HTMLImageElement => h('img', { src, alt: '', draggable: 'false', decoding: 'async', class: seen ? 'in' : null });
function arrived(id: string, src: string): void {
  here.set(id, src); if (here.size > MOST) for (const [k, u] of here) { if (here.size <= MOST * 0.8) break; if (spots(k).length) continue; here.delete(k); if (u.startsWith('blob:')) URL.revokeObjectURL(u); }
  for (const s of spots(id)) { if (s.querySelector('img')) continue; const i = img(src, false); i.addEventListener('load', () => i.classList.add('in'), { once: true }); s.prepend(i); }
}
function pump(): void {
  while (busy < AT_ONCE && line.length) {
    const x = line.pop()!; if (here.has(x.id) || !spots(x.id).length) continue; busy++;   // (scrolled past before its turn: asked again when it comes back)
    void x.go().then((b) => { if (!b) { none.add(x.id); return; } arrived(x.id, typeof b === 'string' ? b : URL.createObjectURL(b)); }, () => { none.add(x.id); }).finally(() => { busy--; pump(); });
  }
  if (line.length > 200) line = line.slice(-200);
}
let soon = 0;
function want(id: string, go: () => Promise<Blob | string | undefined>): void { if (none.has(id)) return; line = line.filter((x) => x.id !== id); line.push({ id, go }); if (!soon) soon = requestAnimationFrame(() => { soon = 0; pump(); }); }
/** Asked for again: a cover that could not be had (the connection is back, another was chosen). */
export function artAgain(key?: string): void { if (!key) { none.clear(); return; } for (const m of [none, here]) for (const k of [...m.keys()]) if (k === key || k.startsWith(`${key}\n`)) m.delete(k); }

export interface Art { key: string; work: Work; title: string; /** The reader's own choice. */ own?: string }
/** A work's cover in its box: the picture, or its first letter on its own colours. */
export function cover(a: Art, cls = 'ml-cover'): HTMLElement {
  const how = coverOf({ ...a.work, mine: true }, 'library'); const [c1, c2] = coverColors(a.title || a.key); const url = a.own ?? a.work.cover; const id = a.own ? `${a.key}\n${a.own}` : a.key;
  const el = h('span', { class: `${cls}${how === 'blur' ? ' blur' : ''}`, 'data-art': how === 'none' ? null : id, style: { '--c1': c1, '--c2': c2 } }, h('span', { class: 'ml-letter', 'aria-hidden': 'true' }, [...a.title.trim()][0]?.toLocaleUpperCase() ?? ''));
  if (how === 'none') return el; const src = here.get(id); if (src) { here.delete(id); here.set(id, src); el.prepend(img(src, true)); return el; }
  want(id, async () => { if (a.own) return remote(a.own); const kept = await keptCover(a.key); if (kept?.size) return kept; if (!url) return undefined; try { await keepCover(a.key, url); return (await keptCover(a.key)) ?? url; } catch { return url; } });
  return el;
}
const remote = async (url: string): Promise<Blob | string> => { const { picture } = await import('../../manga/covers'); try { return await picture(url); } catch { return url; } };
/** A cover of a source's answer (not one of the library's). */
export function foundCover(title: string, url: string | undefined, how: 'show' | 'blur' | 'none', cls = 'ml-cover'): HTMLElement {
  const [c1, c2] = coverColors(title); const el = h('span', { class: `${cls}${how === 'blur' ? ' blur' : ''}`, 'data-art': url && how !== 'none' ? url : null, style: { '--c1': c1, '--c2': c2 } }, h('span', { class: 'ml-letter', 'aria-hidden': 'true' }, [...title.trim()][0]?.toLocaleUpperCase() ?? ''));
  if (!url || how === 'none') return el; const src = here.get(url); if (src) el.prepend(img(src, true)); else want(url, () => (/^https?:/.test(url) && !/^https?:\/\/127\.0\.0\.1[:/]/.test(url) ? remote(url) : Promise.resolve(url))); return el;
}
