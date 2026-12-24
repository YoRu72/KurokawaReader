// What the pages of the extensions share: their styles, the words for counts and languages, a picture with a letter
// behind it, a switch, and the engine once it is ready.
import css from '../../styles/manga-sources.css' with { type: 'text' };
import { h, icon } from '../../ui/dom';
import { t, getLang, localDigits } from '../../i18n';
import { EngineError, mangaEngine, type EngineRepo, type MangaEngine } from '../../manga/engine';
import { UNKNOWN, langTag } from '../../manga/lang';
import { adultOn } from '../../manga/policy';
import { repoCounts, repoPlace } from '../../manga/repos';

export type Key = Parameters<typeof t>[0];
export const isPc = (): boolean => document.documentElement.classList.contains('pc');
export function styles(): void { if (!document.getElementById('mx-css')) document.head.append(h('style', { id: 'mx-css' }, css as string)); }

/** The repositories or what they hold have changed (added, removed, switched): open pages read them again. */
export const REPOS_CHANGED = 'kt-manga-repos';
export const tellRepos = (): void => { window.dispatchEvent(new Event(REPOS_CHANGED)); };
export async function readyEngine(progress?: (part: number) => void): Promise<MangaEngine> { const e = mangaEngine(); if (!e) throw new EngineError('no-engine', 'no engine here'); await e.start(progress); return e; }

/* ---------- words ---------- */
export const num = (n: number): string => localDigits(n.toLocaleString('en-US'));
/** A name inside a sentence keeps its own direction. */
export const iso = (s: string): string => `\u2068${s}\u2069`;
/** A site's name in a line of text: it is not broken at its hyphens. */
export const isoSite = (s: string): string => iso(s.replace(/-/g, '-\u2060'));
export const countExt = (n: number): string => (n === 1 ? t('mangaExt1') : t('mangaExtN', { n: num(n) }));
const names = new Map<string, string>();
/** A language's name: in the app's language, or in its own (`own`), so that its readers find it whatever the app speaks. */
export function langName(tag: string, own = false): string {
  const k = `${getLang()}|${tag}|${own}`; const had = names.get(k); if (had !== undefined) return had; let s = tag;
  try { s = new Intl.DisplayNames([own ? tag : getLang()], { type: 'language' }).of(tag) ?? tag; s = s.charAt(0).toLocaleUpperCase(own ? tag : getLang()) + s.slice(1); } catch { /* the tag itself */ }
  names.set(k, s); return s;
}
/** Everything a language is found by. */
export const langWords = (tag: string): string => `${langName(tag)} ${langName(tag, true)} ${tag}`;
const bases = (langs: readonly string[]): { list: string[]; all: boolean } => { const tags = langs.map(langTag); return { list: [...new Set(tags.filter((l) => l !== UNKNOWN).map((l) => l.split('-')[0]))], all: tags.includes(UNKNOWN) }; };
/** «العربية, English», «12 languages», «every language». */
export function langsText(langs: readonly string[], o: { own?: boolean; most?: number } = {}): string {
  const { list } = bases(langs); if (list.length > 24 || !list.length) return t('mangaLangsAll');
  const most = o.most ?? 2; return list.length <= most ? list.map((l) => (o.own ? iso(langName(l, true)) : langName(l))).join(getLang() === 'ar' ? '، ' : getLang() === 'ja' || getLang() === 'zh' ? '、' : ', ') : t('mangaLangsN', { n: num(list.length) });
}
/** At the start of a line of its own. */
export const cap = (s: string): string => s.replace(/^\p{Ll}/u, (c) => c.toLocaleUpperCase());
/** A repository's second line: how many, and what is special about it. */
export function repoLine(r: EngineRepo, most: boolean): string {
  const adult = adultOn(), c = repoCounts(r, adult); if (r.ownServer && r.builtIn) return t('mangaExtOwnFor');
  // (A list that was never read has no number yet. A number stays with its word when the line breaks.)
  const count = c.all ? countExt(c.all).replace(/ /g, '\u00a0') : ''; if (!r.builtIn || !count) return [repoPlace(r.url), count].filter(Boolean).map(iso).join(' · ');
  const what = most || !c.only || c.only >= c.all ? (r.langs.length ? langsText(r.langs) : '') : t('mangaExtOnly', { n: num(c.only) }); return [count, what].filter(Boolean).map(iso).join(' · ');
}
const WHY: Record<string, Key> = { 'own-solver': 'mangaWhySolver', 'own-network': 'mangaWhyNetwork', 'own-loader': 'mangaWhyLoader', lib: 'mangaWhyLib', 'too-old': 'mangaWhyLib', 'phone-only': 'mangaWhyPhone', 'needs-browser': 'mangaWhyBrowser', missing: 'mangaWhyMissing', crashes: 'mangaWhyCrashes', untrusted: 'mangaWhySigned' };
export const whyText = (why: string | undefined): string => t(WHY[why ?? ''] ?? 'mangaWhyMissing');
/** Why an extension itself is refused, out of what the engine answered («Name: needs-browser»); none for a fault that may pass. */
export const whyOfFault = (x: unknown): string | undefined => { const f = x as { kind?: string; message?: string }, why = f.kind === 'unsupported' ? f.message?.split(': ').pop() : f.kind; return why && why in WHY ? why : undefined; };

/* ---------- parts ---------- */
/** The first letter on a quiet tile; the picture over it once it is here. It is asked for only when it comes into view. */
export function face(name: string, src?: string, cls = ''): HTMLElement {
  const el = h('span', { class: `mx-face ${cls}`, 'aria-hidden': 'true' }, [...name.trim()][0]?.toLocaleUpperCase() ?? '');
  if (src) el.append(h('img', { src, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', width: 44, height: 44, onload: (e: Event) => { (e.target as HTMLElement).classList.add('in'); }, onerror: (e: Event) => { (e.target as HTMLElement).remove(); } }));
  return el;
}
export function toggle(label: string, on: boolean, set: (on: boolean) => void | Promise<void>): HTMLInputElement {
  // (The attribute follows, so that a row drawn again with the same state is the same row and keeps the focus.)
  const i = h('input', { type: 'checkbox', role: 'switch', class: 'mx-switch', 'aria-label': label, checked: on }) as HTMLInputElement;
  i.addEventListener('change', () => { i.toggleAttribute('checked', i.checked); void set(i.checked); }); return i;
}
/** A line that is a switch from end to end. */
export const switchRow = (label: string, hint: string | null, on: boolean, set: (on: boolean) => void | Promise<void>, cls = ''): HTMLElement => { const i = toggle(label, on, set); i.removeAttribute('aria-label'); return h('label', { class: `mx-line mx-set ${cls}` }, h('span', { class: 'mx-t' }, h('b', { dir: 'auto' }, label), hint ? h('small', { dir: 'auto' }, hint) : null), i); };
export const waitBlock = (text: string): HTMLElement => h('div', { class: 'mx-busy', role: 'status' }, h('span', { class: 'spinner tiny' }), h('span', null, text));
/** What went wrong, and one way on. */
export const faultBlock = (text: string, again: () => void, label: string = t('tryAgain')): HTMLElement => h('div', { class: 'mx-fault', role: 'alert' }, h('span', { class: 'mx-glyph' }, icon('alert')), h('p', { dir: 'auto' }, text), h('button', { type: 'button', class: 'btn tonal', onclick: again }, icon('refresh'), label));
/** A fact of a repository or an extension: a small picture, a line, a quieter one under it. (In the page's direction: a
    line made of set-apart names alone has none of its own, and would be put the wrong way round in Arabic.) */
export const fact = (ic: string, line: string | Node, sub?: string | Node | null): HTMLElement => h('div', { class: 'mx-fact' }, icon(ic), h('span', { class: 'mx-t' }, h('span', null, line), sub ? h('small', null, sub) : null));
/** What is there of these, for `append`. */
export const some = (...xs: (HTMLElement | null)[]): HTMLElement[] => xs.filter((x): x is HTMLElement => !!x);
