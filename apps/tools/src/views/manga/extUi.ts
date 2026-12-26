import css from '../../styles/manga-sources.css' with { type: 'text' };
import { h, icon } from '../../ui/dom';
import { t, getLang, localDigits } from '../../i18n';
import { EngineError, mangaEngine, type EngineRepo, type MangaEngine } from '../../manga/engine';
import type { Iconed } from '../../manga/iconKept';
import { UNKNOWN, langTag } from '../../manga/lang';
import { adultOn } from '../../manga/policy';
import { repoCounts, repoPlace } from '../../manga/repos';
import { withIcon } from './extIcon';

export type Key = Parameters<typeof t>[0];
export const isPc = (): boolean => document.documentElement.classList.contains('pc');
export function styles(): void { if (!document.getElementById('mx-css')) document.head.append(h('style', { id: 'mx-css' }, css as string)); }

export const REPOS_CHANGED = 'kt-manga-repos';
export const tellRepos = (): void => { window.dispatchEvent(new Event(REPOS_CHANGED)); };
export async function readyEngine(progress?: (part: number) => void): Promise<MangaEngine> { const e = mangaEngine(); if (!e) throw new EngineError('no-engine', 'no engine here'); await e.start(progress); return e; }

export const num = (n: number): string => localDigits(n.toLocaleString('en-US'));
export const iso = (s: string): string => `\u2068${s}\u2069`;
export const isoSite = (s: string): string => iso(s.replace(/-/g, '-\u2060'));
export const countExt = (n: number): string => (n === 1 ? t('mangaExt1') : t('mangaExtN', { n: num(n) }));
const names = new Map<string, string>();
export function langName(tag: string, own = false): string {
  const k = `${getLang()}|${tag}|${own}`; const had = names.get(k); if (had !== undefined) return had; let s = tag;
  try { s = new Intl.DisplayNames([own ? tag : getLang()], { type: 'language' }).of(tag) ?? tag; s = s.charAt(0).toLocaleUpperCase(own ? tag : getLang()) + s.slice(1); } catch { }
  names.set(k, s); return s;
}
export const langWords = (tag: string): string => `${langName(tag)} ${langName(tag, true)} ${tag}`;
const bases = (langs: readonly string[]): { list: string[]; all: boolean } => { const tags = langs.map(langTag); return { list: [...new Set(tags.filter((l) => l !== UNKNOWN).map((l) => l.split('-')[0]))], all: tags.includes(UNKNOWN) }; };
export function langsText(langs: readonly string[], o: { own?: boolean; most?: number } = {}): string {
  const { list } = bases(langs); if (list.length > 24 || !list.length) return t('mangaLangsAll');
  const most = o.most ?? 2; return list.length <= most ? list.map((l) => (o.own ? iso(langName(l, true)) : langName(l))).join(getLang() === 'ar' ? '، ' : getLang() === 'ja' || getLang() === 'zh' ? '、' : ', ') : t('mangaLangsN', { n: num(list.length) });
}
export const cap = (s: string): string => s.replace(/^\p{Ll}/u, (c) => c.toLocaleUpperCase());
export function repoLine(r: EngineRepo, most: boolean): string {
  const adult = adultOn(), c = repoCounts(r, adult); if (r.ownServer && r.builtIn) return t('mangaExtOwnFor');
  const count = c.all ? countExt(c.all).replace(/ /g, '\u00a0') : ''; if (!r.builtIn || !count) return [repoPlace(r.url), count].filter(Boolean).map(iso).join(' · ');
  const what = most || !c.only || c.only >= c.all ? (r.langs.length ? langsText(r.langs) : '') : t('mangaExtOnly', { n: num(c.only) }); return [count, what].filter(Boolean).map(iso).join(' · ');
}
const WHY: Record<string, Key> = { 'own-solver': 'mangaWhySolver', 'own-network': 'mangaWhyNetwork', 'own-loader': 'mangaWhyLoader', lib: 'mangaWhyLib', 'too-old': 'mangaWhyLib', 'phone-only': 'mangaWhyPhone', 'needs-browser': 'mangaWhyBrowser', missing: 'mangaWhyMissing', crashes: 'mangaWhyCrashes', untrusted: 'mangaWhySigned' };
export const whyText = (why: string | undefined): string => t(WHY[why ?? ''] ?? 'mangaWhyMissing');
export const whyOfFault = (x: unknown): string | undefined => { const f = x as { kind?: string; message?: string }, why = f.kind === 'unsupported' ? f.message?.split(': ').pop() : f.kind; return why && why in WHY ? why : undefined; };

export function face(name: string, of?: Iconed, cls = ''): HTMLElement {
  return withIcon(h('span', { class: `mx-face ${cls}`, 'aria-hidden': 'true' }, [...name.trim()][0]?.toLocaleUpperCase() ?? ''), of);
}
export function toggle(label: string, on: boolean, set: (on: boolean) => void | Promise<void>): HTMLInputElement {
  const i = h('input', { type: 'checkbox', role: 'switch', class: 'mx-switch', 'aria-label': label, checked: on }) as HTMLInputElement;
  i.addEventListener('change', () => { i.toggleAttribute('checked', i.checked); void set(i.checked); }); return i;
}
export const switchRow = (label: string, hint: string | null, on: boolean, set: (on: boolean) => void | Promise<void>, cls = ''): HTMLElement => { const i = toggle(label, on, set); i.removeAttribute('aria-label'); return h('label', { class: `mx-line mx-set ${cls}` }, h('span', { class: 'mx-t' }, h('b', { dir: 'auto' }, label), hint ? h('small', { dir: 'auto' }, hint) : null), i); };
export const waitBlock = (text: string): HTMLElement => h('div', { class: 'mx-busy', role: 'status' }, h('span', { class: 'spinner tiny' }), h('span', null, text));
export const faultBlock = (text: string, again: () => void, label: string = t('tryAgain')): HTMLElement => h('div', { class: 'mx-fault', role: 'alert' }, h('span', { class: 'mx-glyph' }, icon('alert')), h('p', { dir: 'auto' }, text), h('button', { type: 'button', class: 'btn tonal', onclick: again }, icon('refresh'), label));
export const fact = (ic: string, line: string | Node, sub?: string | Node | null): HTMLElement => h('div', { class: 'mx-fact' }, icon(ic), h('span', { class: 'mx-t' }, h('span', null, line), sub ? h('small', null, sub) : null));
export const some = (...xs: (HTMLElement | null)[]): HTMLElement[] => xs.filter((x): x is HTMLElement => !!x);
