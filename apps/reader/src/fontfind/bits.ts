// What the parts of the font sheet share: the words for what a font is, the line its sample is written in (from the
// book being read, drawn on the device), putting a font in force for this book or for all, small buttons and states.
import { h, icon, toast, type IconName } from '../ui/dom';
import { t, localDigits, getLang, formatBytes } from '../i18n';
import { DEFAULTS, getSettings, updateForAll, updateForBook, bookScoped, setBookScoped, activeBookId, type VisualSettings } from '../settings';
import type { CustomFont, FontScript } from '../fonts';
import type { AnyKind } from '../../../../shared/font-ts/kind';
import { handsOf, keepFont } from './keep';
import { openBook } from './open';
import { sampleOfBook } from './bookfonts';

export type FontTab = 'find' | 'mine' | 'book';
export interface Ctx { go(tab: FontTab, o?: { q?: string }): void; close(): void; el: HTMLElement }
export interface Part { el: HTMLElement; draw(): void; dispose?(): void; shown?(o?: { q?: string }): void }

const KIND = { naskh: 'ffKNaskh', kufi: 'ffKKufi', ruqaa: 'ffKRuqaa', diwani: 'ffKDiwani', thuluth: 'ffKThuluth', nastaliq: 'ffKNastaliq', hand: 'ffKHand', modern: 'ffKModern', display: 'ffKTitles', sans: 'ffKClean', serif: 'ffKSerif', mono: 'ffKMono', gothic: 'ffKClean', mincho: 'ffKSerif', round: 'ffKRound', brush: 'ffKBrush' } as const;
export const kindWord = (k: AnyKind): string => t(KIND[k]);
export const handWord = (x: FontScript): string => t(x === 'arabic' ? 'fontForArabic' : x === 'latin' ? 'fontForLatin' : 'ffCjk');
export const licenceWord = (k?: string): string => (k === 'open' ? t('ffLicOpen') : k === 'free' ? t('ffLicFree') : k === 'personal' ? t('ffLicPersonal') : k === 'paid' ? t('ffLicPaid') : '');
export const weightsWord = (n: number): string => (n > 1 ? t('ffWeightsN', { n: localDigits(n) }) : '');
export const sizeWord = (n: number): string => formatBytes(n);
/** The pieces of a detail line, each kept whole: without the marks a Latin name draws the number beside it into itself in Arabic. */
export const said = (...x: (string | undefined | null | false)[]): string => x.filter(Boolean).map((s) => `\u2068${s}\u2069`).join(' · ');

/* ---------- the words a sample is written in ---------- */
const OWN: Record<FontScript, string> = { arabic: 'أهلًا بكم في عالم الكتب', latin: 'The quick brown fox', cjk: '吾輩は猫である 漢字 한글' };
const IN: Record<FontScript, RegExp> = { arabic: /[\u0600-\u06ff]/g, latin: /[A-Za-z\u00c0-\u024f\u0400-\u04ff\u0370-\u03ff]/g, cjk: /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g };
export const handsIn = (s: string): FontScript[] => (['arabic', 'latin', 'cjk'] as FontScript[]).map((x) => [x, s.match(IN[x])?.length ?? 0] as const).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([x]) => x);
let page: { at: number; text: string } | null = null;
/** The words on the page open now. */
export function pageText(): string {
  if (page && Date.now() - page.at < 4000) return page.text; const b = openBook(); let text = '';
  if (b?.kind === 'text') text = sampleOfBook(b.root); else if (b) for (const l of b.root.querySelectorAll('.textLayer')) { const r = l.getBoundingClientRect(); if (r.bottom < 60 || r.top > innerHeight) continue; const x = l.textContent?.replace(/\s+/g, ' ').trim() ?? ''; if (x.length > 12) { text = x.slice(0, 90); break; } }
  page = { at: Date.now(), text }; return text;
}
/** The open book's own line in one script (looked for once while the page's words stand: a whole book is walked through where it has none). */
let lines: { at: number; by: Map<FontScript, string> } | null = null;
function bookLine(x: FontScript): string {
  const text = pageText(); if (text && handsIn(text)[0] === x) return text; const b = openBook(); if (b?.kind !== 'text') return '';
  if (lines?.at !== page?.at) lines = { at: page?.at ?? 0, by: new Map() }; let l = lines!.by.get(x); if (l === undefined) { l = sampleOfBook(b.root, (s) => handsIn(s)[0] === x); lines!.by.set(x, l); } return l;
}
/** The line a font is shown in: the script it was made for (an Arabic font has Latin letters too, and is not judged by
 *  them), in the open book's own words where the book has some, else in the app's. */
export function lineFor(hands: FontScript[]): string {
  const made: FontScript | undefined = hands.includes('cjk') ? 'cjk' : hands.includes('arabic') ? 'arabic' : hands[0];
  return (made ? bookLine(made) : pageText()) || OWN[made ?? (getLang() === 'ar' ? 'arabic' : getLang() === 'en' ? 'latin' : 'cjk')];
}
export const sample = (css: string, hands: FontScript[], text = lineFor(hands)): HTMLElement => h('p', { class: 'ff-sample', dir: 'auto', style: { fontFamily: `"${css.replace(/["\\]/g, '\\$&')}"` } }, text);

/* ---------- in force ---------- */
const KEY: Record<FontScript, 'latinFont' | 'arabicFont' | 'cjkFont'> = { latin: 'latinFont', arabic: 'arabicFont', cjk: 'cjkFont' };
export const inForce = (id: string, hand: FontScript): boolean => getSettings()[KEY[hand]] === `custom:${id}`;
export type Scope = 'book' | 'all'; let scope: Scope | null = null; let scopeOf: string | null = null;
export const scopeNow = (): Scope => { const b = activeBookId(); if (!b) return 'all'; if (scopeOf !== b) { scopeOf = b; scope = null; } return scope ?? (bookScoped() ? 'book' : 'all'); };
export const setScope = (s: Scope): void => { scopeOf = activeBookId(); scope = s; };
/** A font chosen for some scripts' text; `null` in place of an id: the app's own font again. */
export function putInForce(id: string | null, hands: FontScript[]): void {
  const patch: Partial<VisualSettings> = {};
  for (const x of hands) Object.assign(patch, { [KEY[x]]: id ? `custom:${id}` : DEFAULTS[KEY[x]] });
  if (scopeNow() === 'book') { if (!bookScoped()) setBookScoped(true); updateForBook(patch); } else updateForAll(patch);
}
export function scopeField(after: () => void): HTMLElement | null {
  if (!activeBookId()) return null; const now = scopeNow();
  return h('div', { class: 'segmented ff-scope', role: 'group' }, ...([['book', t('ffThisBook')], ['all', t('allBooks')]] as [Scope, string][]).map(([s, label]) => h('button', { type: 'button', 'data-scope': s, 'aria-pressed': String(now === s), onclick: () => { setScope(s); after(); } }, label)));
}
export const scriptsHands = (f: CustomFont): FontScript[] => { const l = handsOf(f.scripts ?? []); return l.length ? l : [f.script]; };

/* ---------- files of the reader's ---------- */
/** The files picked, each kept among the reader's fonts; one that is not a font, or is damaged, said. */
export async function takeFiles(input: HTMLInputElement): Promise<CustomFont[]> {
  const l = [...(input.files ?? [])], out: CustomFont[] = []; input.value = '';
  for (const f of l) { const r = await keepFont([{ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }]).catch(() => ({ state: 'broken' as const })); if (r.state === 'broken') toast(t('ffDamagedFile', { name: f.name }), 'error', 5000); else out.push(r.font); }
  return out;
}
export const FONT_FILES = '.ttf,.otf,.ttc,.woff,.woff2,font/*';

/* ---------- a list drawn again as things come ---------- */
/** A row made anew only when what it says (`said`) has changed: one under a finger is not taken away by news about another. */
export type Rows = Map<string, { said: string; el: HTMLElement }>;
export function rowOf(rows: Rows, key: string, says: string, make: () => HTMLElement): HTMLElement { const had = rows.get(key); if (had?.said === says) return had.el; const el = make(); rows.set(key, { said: says, el }); return el; }
/** The children of a box, those already in their place left there. */
export function place(box: HTMLElement, l: (HTMLElement | null | undefined)[]): void {
  const want = l.filter((x): x is HTMLElement => !!x); const all = new Set<Node>(want); for (const x of [...box.childNodes]) if (!all.has(x)) x.remove();
  want.forEach((x, i) => { if (box.childNodes[i] !== x) box.insertBefore(x, box.childNodes[i] ?? null); });
}
/** A download's row told how far it is. */
export const tellComing = (row: HTMLElement, word: string): void => { const at = row.querySelector('.ff-coming-word'); if (at && at.textContent !== word) at.textContent = word; };
export const coming = (word: string): HTMLElement => h('span', { class: 'ff-coming', role: 'status' }, ring(), h('span', { class: 'ff-coming-word' }, word));

/* ---------- buttons and states ---------- */
export const btn = (ic: IconName | null, label: string, act: string, run: (e: Event) => void, cls = ''): HTMLButtonElement => h('button', { type: 'button', class: `btn small ${cls}`.trim(), 'data-act': act, onclick: run }, ic ? icon(ic) : null, label) as HTMLButtonElement;
export const ring = (): HTMLElement => h('span', { class: 'ff-ring', 'aria-hidden': 'true' });
export const empty = (ic: IconName, title: string, line: string, ...acts: (HTMLElement | null)[]): HTMLElement => h('div', { class: 'ff-empty' }, icon(ic), h('b', null, title), line ? h('p', null, line) : null, acts.length ? h('div', { class: 'ff-acts' }, ...acts) : null);
export const site = (host: string): HTMLElement => h('a', { class: 'btn small', href: `https://${host}/`, target: '_blank', rel: 'noopener', 'data-act': 'ff-site' }, icon('external'), t('ffOpenSite'));
