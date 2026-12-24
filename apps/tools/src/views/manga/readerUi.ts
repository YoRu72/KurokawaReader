// What the parts of the manga reader have in common: names of chapters and languages, an extension's small picture, the
// reader's own icons, rows of its settings.
import { partHead } from './partUi';
import css from '../../styles/manga-reader.css' with { type: 'text' };
import viewerCss from '../../../../../shared/comic-ts/comic.lazy.css' with { type: 'text' };
import { getLang, localDigits, t } from '../../i18n';
import { h, icon, pickSheet } from '../../ui/dom';
import { valueSlider } from '../../ui/valueSlider';
import { langTag, UNKNOWN } from '../../manga/lang';
import type { Face } from '../../manga/readTable';
import type { ChapterRow, Lang } from '../../manga/types';

export type Key = Parameters<typeof t>[0];
export const isPc = (): boolean => document.documentElement.classList.contains('pc');
export function styles(): void { if (!document.getElementById('mr-css')) document.head.append(h('style', { id: 'mr-css' }, `${viewerCss as string}\n${css as string}`)); }
export const num = (n: number | string): string => localDigits(String(n));
/** Kept in one piece inside a line that runs the other way. */
export const iso = (s: string): string => `\u2068${s}\u2069`;
export const lines = (...x: (string | false | null | undefined)[]): string => x.filter(Boolean).join(' · ');
/** The groups of a release in one line; one that is only the extension's own name again says nothing new. */
export const groupsLine = (groups: readonly string[], source?: string): string => groups.filter((g) => g.toLowerCase() !== source?.toLowerCase()).map(iso).join(' + ');
export const nPages = (n: number): string => (n === 1 ? t('mrPage1') : t('mrPages', { n: num(n) }));
export const nReleases = (n: number): string => (n === 1 ? t('mrRel1') : t('mrRels', { n: num(n) }));

const names = new Map<string, string>();
/** A language in its own words. */
export function langName(tag: Lang): string {
  const l = langTag(tag), had = names.get(l); if (had) return had; let s = '';
  if (l === UNKNOWN) s = t('mrLangNone'); else {
    const base = l.split('-')[0]; const of = (code: string): string => { try { return new Intl.DisplayNames([base], { type: 'language', languageDisplay: 'standard', fallback: 'none' } as Intl.DisplayNamesOptions).of(code) ?? ''; } catch { return ''; } };
    s = /^zh-(?:Hant|HK|TW)/.test(l) ? '繁體中文' : /^zh-(?:Hans|CN)/.test(l) ? '简体中文' : l === 'pt-BR' ? 'Português (BR)' : l === 'es-419' ? 'Español (LA)' : of(base) || of(l); s = s ? s.charAt(0).toLocaleUpperCase(base) + s.slice(1) : l.toUpperCase();
  }
  names.set(l, s); return s;
}
/** … and inside a sentence in the words of the interface: «in Spanish», «باللغة الإسبانية». */
export function langIn(tag: Lang): string {
  const l = langTag(tag); if (l === UNKNOWN) return langName(tag);
  try { const of = new Intl.DisplayNames([getLang()], { type: 'language', languageDisplay: 'standard', fallback: 'none' } as Intl.DisplayNamesOptions); return (/^zh-|^pt-BR$|^es-419$/.test(l) ? of.of(l) : '') || of.of(l.split('-')[0]) || langName(tag); } catch { return langName(tag); }
}
/** … in a line of facts; one nobody gave is not worth a word there. */
export const langFact = (l: Lang): string => (langTag(l) === UNKNOWN ? '' : iso(langName(l)));
export const bdiLang = (l: Lang): HTMLElement => h('bdi', { lang: langTag(l) }, langName(l));
export const uiLang = (): string => getLang();

/** «Chapter 12», «Volume 3», or its name when it has no number. */
export function chapterHead(r: Pick<ChapterRow, 'key' | 'number' | 'part' | 'volume' | 'title' | 'piece'>): string {
  const own = partHead(r); if (own) return own;
  if (r.key.startsWith('vol:')) return t('mrVolume', { n: num(r.volume ?? r.key.slice(4)) }); if (r.number === null) return r.title ?? t('mrExtra');
  return t('mrChapter', { n: num(r.number) }) + (r.part ? ` (${num(r.part)})` : '');
}
/** «12. Its name». */
export function chapterName(r: Pick<ChapterRow, 'key' | 'number' | 'part' | 'volume' | 'title'>): string {
  if (!r.title || r.number === null || r.key.startsWith('vol:')) return r.title && r.key.startsWith('vol:') ? `${chapterHead(r)} · ${iso(r.title)}` : chapterHead(r); return `${num(r.number)}${r.part ? ` (${num(r.part)})` : ''}. ${iso(r.title)}`;
}

const HUES = [212, 258, 292, 330, 186, 158, 232, 312];
export function face(s: Pick<Face, 'name' | 'icon'> | undefined, cls = ''): HTMLElement {
  const name = s?.name ?? '?'; let n = 0; for (const c of name) n = (n * 31 + c.codePointAt(0)!) >>> 0;
  const el = h('span', { class: `mr-face ${cls}`, 'aria-hidden': 'true', style: { '--hue': String(HUES[n % HUES.length]) } }, [...name.trim()][0]?.toLocaleUpperCase() ?? '');
  if (s?.icon) el.append(h('img', { src: s.icon, alt: '', decoding: 'async', referrerpolicy: 'no-referrer', onload: () => el.classList.add('in'), onerror: (e: Event) => (e.target as HTMLElement).remove() })); return el;
}

/* ---------- icons the app's table does not have ---------- */
const OWN: Record<string, string> = {
  m1: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M8.5 12h7M12.8 9.2l2.8 2.8-2.8 2.8"/>', m2: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M15.5 12h-7M11.2 9.2 8.4 12l2.8 2.8"/>',
  m3: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M12 8v8M9.2 13.2 12 16l2.8-2.8"/>', m4: '<path d="M7 2v20M17 2v20M7 8h10M7 15h10"/>', m5: '<path d="M7 2v5.5h10V2M7 22v-5.5h10V22"/><rect x="7" y="10" width="10" height="4" rx=".5"/>',
  crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>', pairs: '<rect x="2.5" y="5" width="9" height="14" rx="1.5"/><rect x="12.5" y="5" width="9" height="14" rx="1.5"/>', tune: '<path d="M3 8h9M18 8h3M3 16h3M12 16h9"/><circle cx="15" cy="8" r="2.6"/><circle cx="9" cy="16" r="2.6"/>',
  skipL: '<path d="M6 5v14"/><path d="M18 6.2v11.6L9.2 12z" fill="currentColor"/>', skipR: '<path d="M18 5v14"/><path d="M6 6.2v11.6l8.8-5.8z" fill="currentColor"/>', turn: '<rect x="7.5" y="4" width="9" height="16" rx="2"/><path d="M3.5 9.5a12 12 0 0 0 0 5M20.5 9.5a12 12 0 0 1 0 5"/>',
  cloudOff: '<path d="M3 3l18 18M8.5 6.2A6.5 6.5 0 0 1 17.6 10a4.5 4.5 0 0 1 2.7 7.6M16 19H7a5 5 0 0 1-1.5-9.8"/>',
  mark: '<path d="M6 3h12v18l-6-4.5L6 21z"/>', markOn: '<path d="M6 3h12v18l-6-4.5L6 21z" fill="currentColor"/>', mask: '<path d="M3 9c4-2 6-2 9-.6C15 7 17 7 21 9c0 6-2.5 8.5-5 8.5-2 0-2.8-1.7-4-1.7s-2 1.7-4 1.7C5.5 17.5 3 15 3 9z"/><path d="M7 12h2.500M14.5 12H17"/>',
};
export function glyph(name: string): SVGElement | HTMLElement {
  const d = OWN[name]; if (!d) return icon(name) as unknown as HTMLElement; const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'icon' })) s.setAttribute(k, v); s.innerHTML = d; return s;
}
/** (Written again, the same words would be laid out again.) */
export const setText = (e: HTMLElement, s: string): void => { if (e.textContent !== s) e.textContent = s; };
export function setGlyph(b: HTMLElement, name: string): void { if (b.dataset.g === name) return; b.dataset.g = name; b.querySelector('svg')?.replaceWith(glyph(name)); }
export function btn(name: string, label: string, run: (e: MouseEvent) => void, cls = ''): HTMLButtonElement { return h('button', { type: 'button', class: `icon-btn ${cls}`, 'aria-label': label, title: label, 'data-g': name, onclick: run }, glyph(name)) as HTMLButtonElement; }

/* ---------- rows ---------- */
export function switchRow(label: string, note: string | null, on: boolean, set: (on: boolean) => void): HTMLElement {
  return h('label', { class: 'mr-row switch-row' }, h('span', { class: 'mr-two' }, h('span', null, label), note ? h('small', null, note) : null), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
}
export function pickRow<T extends string>(label: string, options: [T, string][], value: T, set: (v: T) => void): HTMLElement {
  const now = h('span', { class: 'mr-now' }, options.find((o) => o[0] === value)?.[1] ?? '');
  return h('button', { type: 'button', class: 'mr-row', 'data-icon': 'chevronRight', onclick: (e: Event) => { pickSheet(label, options, value, (v) => { value = v; now.textContent = options.find((o) => o[0] === v)?.[1] ?? ''; set(v); }, t('close'), isPc() ? e : undefined); darkSheets(); } }, h('span', { class: 'mr-two' }, label), now, icon('chevronRight'));
}
/** (The reader is dark in the light theme too, its sheets with it.) */
export function darkSheets(): void { document.querySelectorAll('.sheet').forEach((s) => s.classList.add('mr-dark')); }
export function slideRow(o: Parameters<typeof valueSlider>[0]): HTMLElement { return h('div', { class: 'mr-row mr-slide' }, valueSlider(o).el); }
/** Every option of a kind, under its name. */
export const more = (label: string, open: boolean, ...rows: (HTMLElement | null)[]): HTMLElement => h('details', { class: 'mr-more', open }, h('summary', null, h('span', null, label), icon('chevronDown')), h('div', { class: 'mr-more-in' }, ...rows.filter((x): x is HTMLElement => !!x)));
export const headline = (s: string): HTMLElement => h('h4', { class: 'mr-h' }, s);

/** A state in the middle of the screen: what it is, what can be done. */
export const block = (ic: string | null, title: string | Node, note: string | Node | null, ...acts: (HTMLElement | null | false)[]): HTMLElement =>
  h('div', { class: 'mr-say' }, ic ? h('span', { class: 'mr-glyph' }, glyph(ic)) : null, h('p', { class: 'mr-say-main', dir: 'auto' }, title), note ? h('p', { class: 'mr-say-note', dir: 'auto' }, note) : null, acts.some(Boolean) ? h('div', { class: 'mr-acts' }, ...acts.filter((x): x is HTMLElement => !!x)) : null);
export const action = (label: string, run: () => void, cls = 'tonal', ic?: string): HTMLElement => h('button', { type: 'button', class: `btn ${cls}`, onclick: run }, ic ? glyph(ic) : null, h('span', null, label));
