// What the parts of a manga's page have in common: names of languages, counts, the extensions' small pictures, rows of
// a sheet, pictures that come in late.
import css from '../../styles/manga-work.css' with { type: 'text' };
import { formatDate, getLang, localDigits, t } from '../../i18n';
import { h, icon } from '../../ui/dom';
import { langTag, UNKNOWN } from '../../manga/lang';
import { pictureSrc } from '../../manga/covers';
import { nParts } from './partUi';
import type { LangSpan } from '../../manga/workRows';
import { showCover } from './coverView';
import type { Lang, Work } from '../../manga/types';
import { veil } from './veil';

export type Key = Parameters<typeof t>[0];
export const isPc = (): boolean => document.documentElement.classList.contains('pc');
export function styles(): void { if (!document.getElementById('mw-css')) document.head.append(h('style', { id: 'mw-css' }, css as string)); }

export const num = (n: number | string): string => localDigits(String(n));
/** Kept in one piece inside a line that runs the other way. */
export const iso = (s: string): string => `\u2068${s}\u2069`;
const count = (one: Key, many: Key) => (n: number): string => (n === 1 ? t(one) : t(many, { n: num(n.toLocaleString('en-US')) }));
export const nChapters = count('mwChapter1', 'mwChapters'), nPages = count('mwPage1', 'mwPageN'), nReleases = count('mwRel1', 'mwRelN'), nLangs = count('mwLang1', 'mwLangN'), nExts = count('mwExt1', 'mwExtN');

const names = new Map<string, string>();
/** A language in its own words: that is how its readers look for it. */
export function langName(tag: Lang): string {
  const l = langTag(tag); const had = names.get(l); if (had) return had; let s = '';
  if (l === UNKNOWN) s = '?'; else {
    const of = (code: string): string => { try { return new Intl.DisplayNames([code.split('-')[0]], { type: 'language', languageDisplay: 'standard', fallback: 'none' } as Intl.DisplayNamesOptions).of(code) ?? ''; } catch { return ''; } };
    const base = l.split('-')[0]; s = l === 'zh-Hant' || l === 'zh-HK' || l === 'zh-TW' ? '繁體中文' : l === 'zh-Hans' || l === 'zh-CN' ? '简体中文' : l === 'pt-BR' ? 'Português (BR)' : l === 'es-419' ? 'Español (LA)' : /-Latn$/.test(l) ? `${of(base)} (Latin)` : of(base) || of(l);
    s = s ? s.charAt(0).toLocaleUpperCase(base) + s.slice(1) : l.toUpperCase();
  }
  names.set(l, s); return s;
}
/** The same in the app's language, for a sentence. */
export function langHere(tag: Lang): string { try { return new Intl.DisplayNames([getLang()], { type: 'language' }).of(langTag(tag).split('-')[0]) ?? langName(tag); } catch { return langName(tag); } }
export const bdiLang = (tag: Lang): HTMLElement => h('bdi', { lang: langTag(tag) }, langName(tag));

export const spanText = (s: Pick<LangSpan, 'first' | 'last' | 'volumes' | 'count'>, small = false, parts = false): string => (parts && !s.volumes ? (s.first === undefined || s.last === undefined ? nParts(s.count) : t(s.first === s.last ? 'mwPartN' : 'mwPartsSpan', { n: num(s.first), a: num(s.first), b: num(s.last) })) :
  s.first === undefined || s.last === undefined ? nChapters(s.count) : s.first === s.last ? t(s.volumes ? 'mwVolumeN' : 'mwChapterN', { n: num(s.first) }) : t(s.volumes ? 'mwVolSpan' : small ? 'mwSpanShort' : 'mwSpan', { a: num(s.first), b: num(s.last) }));

const HUES = [212, 258, 292, 330, 186, 158, 232, 312];
/** An extension's picture, or the first letter of its name on a tile of its own colour. */
export function face(s: { name: string; icon?: string }, cls = ''): HTMLElement {
  let n = 0; for (const c of s.name) n = (n * 31 + c.codePointAt(0)!) >>> 0;
  const el = h('span', { class: `mw-face ${cls}`, 'aria-hidden': 'true', style: { '--hue': String(HUES[n % HUES.length]) } }, [...s.name.trim()][0]?.toLocaleUpperCase() ?? '');
  if (s.icon) el.append(h('img', { src: s.icon, alt: '', decoding: 'async', referrerpolicy: 'no-referrer', onload: () => el.classList.add('in'), onerror: (e: Event) => (e.target as HTMLElement).remove() })); return el;
}
export const faces = (list: readonly { name: string; icon?: string }[], most = 4): HTMLElement => h('span', { class: 'mw-faces', title: list.map((s) => s.name).join(' · ') }, ...list.slice(0, most).map((s) => face(s)), list.length > most ? h('small', null, `+${num(list.length - most)}`) : null);

/** A cover or a banner: asked for when it nears the screen, faded in, its place kept if it never comes. `of`: another work's,
 *  under a veil of its own. */
export function art(url: string | undefined, cls: string, of?: Work): HTMLElement {
  const el = h('span', { class: `mw-art ${cls}` }); if (!url || (of && veil(el, of, 'browse') === 'none')) { el.classList.add('none'); return el; }
  const img = h('img', { alt: '', decoding: 'async', referrerpolicy: 'no-referrer', draggable: 'false' }) as HTMLImageElement; let release: (() => void) | null = null;
  img.addEventListener('load', () => { el.classList.add('in'); release?.(); release = null; }); img.addEventListener('error', () => { el.classList.add('none'); img.remove(); });
  const get = (): void => { void pictureSrc(url).then((p) => { release = p.release; img.src = p.src; }, () => { el.classList.add('none'); img.remove(); }); };
  if (typeof IntersectionObserver === 'function') { const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); get(); } }, { rootMargin: '300px' }); io.observe(el); } else get();
  el.append(img); return el;
}

/** The cover of a work itself, whoever has it. */
export const workArt = (w: Work, cls: string, full = false): HTMLElement => { const el = h('span', { class: `mw-art ${cls}` }); return showCover(el, w, { none: () => el.classList.add('none'), ...(full ? { full } : {}) }); };

export const when = (at: number | undefined): string => (at ? formatDate(at) : '');
/** A row of a menu or a sheet: picture, words, a quieter line, something at its end. */
export function rowButton(ic: string | HTMLElement, label: string | Node, run: () => void, o: { sub?: string | Node | null; end?: Node | null; danger?: boolean; cls?: string } = {}): HTMLElement {
  return h('button', { type: 'button', class: `dest-row ${o.danger ? 'danger' : ''} ${o.cls ?? ''}`, onclick: run }, typeof ic === 'string' ? icon(ic) : ic, h('span', { class: 'grow mw-two' }, h('span', { dir: 'auto' }, label), o.sub ? h('small', { dir: 'auto' }, o.sub) : null), o.end ?? null);
}
export function switchRow(label: string, note: string | null, on: boolean, set: (on: boolean) => void, cls = ''): HTMLElement {
  return h('label', { class: `mw-switch ${cls}` }, h('span', { class: 'grow mw-two' }, h('span', { dir: 'auto' }, label), note ? h('small', { dir: 'auto' }, note) : null), toggle(on, set));
}
/** A switch, never a check box. */
export const toggle = (on: boolean, set: (on: boolean) => void, label?: string): HTMLElement =>
  h('span', { class: 'switch' }, h('input', { type: 'checkbox', role: 'switch', checked: on, ...(label ? { 'aria-label': label } : {}), onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }), h('i'));
/** An empty state or an error, with what can be done about it. */
export const stateBlock = (ic: string, title: string, note: string | null, ...actions: (HTMLElement | null)[]): HTMLElement =>
  h('div', { class: 'mw-state' }, h('span', { class: 'mw-glyph' }, icon(ic)), h('b', null, title), note ? h('p', { dir: 'auto' }, note) : null, actions.some(Boolean) ? h('div', { class: 'mw-state-acts' }, ...actions) : null);
/** The open book of «Read». */
export function openBook(): SVGElement {
  const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'); for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) s.setAttribute(k, v);
  for (const d of ['M12 6.5C10.4 5 7.9 4.5 3 4.5v14c4.9 0 7.4.5 9 2', 'M12 6.5c1.6-1.5 4.1-2 9-2v14c-4.9 0-7.4.5-9 2z']) { const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); s.append(p); } return s;
}
