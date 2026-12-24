// What Discover, Search and the section's settings have in common: how a work is named, its picture, its card with the
// score and the mark of the library, the card of what is being read, and the menu of both.
import { partNoted } from './partUi';
import css from '../../styles/manga.css' with { type: 'text' };
import { getLang, localDigits, t } from '../../i18n';
import { h, icon, onLongPress, openSheet, toast } from '../../ui/dom';
import { offerUndo } from '../../ui/undo';
import { putPlate } from '../../ui/discover';
import { progressBar } from '../../ui/cards';
import { pictureSrc } from '../../manga/covers';
import { knownOf } from '../../manga/known';
import { addToLibrary, categories, choicesFor, hideReading, libraryEntry, removeFromLibrary, type Reading } from '../../manga/library';
import { coverOf, isAdult, wordsShown, type Place } from '../../manga/policy';
import { mangaPrefs } from '../../manga/prefs';
import { intoOnAdd, shelfPrefs } from '../../manga/shelf';
import { typeOfLang } from '../../manga/kinds';
import { wordOf } from '../../manga/tagFind';
import { tagById, tagName } from '../../manga/tags';
import { shownTitle } from '../../manga/titles';
import type { ChapterKey, Work } from '../../manga/types';
import { keysOf, tellApart } from '../../manga/works';
import { openCovers } from './covers';
import { coverAgain, coverMissing, showCover } from './coverView';
import { openPerson } from './person';
import { openReader } from './reader';
import { ageActs, veil } from './veil';
import { tagsTop } from './tagsTop';
import { openWork } from './work';

export type Key = Parameters<typeof t>[0];
export const isPc = (): boolean => document.documentElement.classList.contains('pc');
export function styles(): void { if (!document.getElementById('mgs-css')) document.head.append(h('style', { id: 'mgs-css' }, css as string)); }
export const num = (n: number | string): string => localDigits(typeof n === 'number' ? n.toLocaleString('en-US') : n);
/** A name inside a sentence keeps its own direction. */
export const iso = (s: string): string => `\u2068${s}\u2069`;

/* ---------- words ---------- */
const PREFER = { preferred: 'lang', english: 'english', romaji: 'romaji', native: 'native' } as const;
export const titleOf = (w: Pick<Work, 'titles' | 'origin'>): string => shownTitle(w, { lang: getLang(), prefer: PREFER[mangaPrefs().titles], origin: w.origin });
/** What sort of work it is; nothing for one from a country whose comics have no name of their own here. */
export function kindOf(w: Pick<Work, 'format' | 'origin' | 'longStrip' | 'doujinshi'>): string {
  const from = typeOfLang(w.origin); const id = w.doujinshi ? 'doujinshi' : w.format === 'novel' || w.format === 'oneshot' ? w.format : from && from !== 'manga' && from !== 'rest' ? `type:${from}` : w.longStrip ? 'long-strip' : from === 'rest' ? null : 'type:manga';
  return id ? tagName(id, getLang()) : '';
}
/** Its genres in the app's language, those a list may name. */
export function genresOf(w: Work, most: number): string[] {
  const out: string[] = []; for (const g of wordsShown(w.genres)) { const id = wordOf(g), tag = id ? tagById(id) : undefined; if (tag?.spoiler || id?.includes(':') || tag?.group === 'audience' || tag?.group === 'format') continue; const name = tag ? tagName(tag.id, getLang()) : g; if (!out.includes(name)) out.push(name); if (out.length >= most) break; }
  return out;
}
export const facts = (...x: (string | number | undefined | false)[]): string => x.filter(Boolean).join(' · ');
export const scoreOf = (w: Work): string => (w.score ? num((w.score / 10).toFixed(1)) : '');
/** «Chapter 12», «Volume 3 · Chapter 1», «Volume 4», or its title where it has no number. */
export function chapterName(key: ChapterKey, title?: string, w?: Work): string {
  const piece = partNoted(key, w, title); if (piece) return piece; const m = /^(?:v([^/]+)\/)?n:([\d.]+)/.exec(key); if (w?.format === 'oneshot' && (!m || Number(m[2]) <= 1)) return kindOf(w); if (m) return facts(m[1] && t('stgVolume', { n: num(m[1]) }), t('stgChapter', { n: num(m[2]) }));
  const v = /^vol:(.+)$/.exec(key)?.[1]; return v ? t('stgVolume', { n: num(v) }) : iso(title || key.replace(/^x:/, '').replace(/~.*$/, ''));
}

/* ---------- pictures ---------- */
/** A cover or a banner: asked for when it nears the screen; a quiet plate of its own colour until it is there, or when it
 *  never comes. `how`: policy.ts coverOf. */
export function art(url: string | undefined, seed: string, cls = '', how: 'show' | 'blur' | 'none' = 'show'): HTMLElement {
  const el = h('span', { class: `mgs-art ${cls}`, 'aria-hidden': 'true' }); putPlate(el, seed); if (!url || how === 'none') return el;
  const img = h('img', { alt: '', decoding: 'async', draggable: 'false' }) as HTMLImageElement; let release: (() => void) | null = null; const free = (): void => { release?.(); release = null; };
  img.addEventListener('load', () => { el.classList.add('in'); free(); }); img.addEventListener('error', () => { free(); img.remove(); });
  const get = (): void => { void pictureSrc(url).then((p) => { release = p.release; img.src = p.src; }, () => img.remove()); };
  if (typeof IntersectionObserver === 'function') { const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); get(); } }, { rootMargin: '400px' }); io.observe(el); } else get();
  el.append(img); return el;
}
/** One of a work's own, under its veil. */
export const workArt = (url: string | undefined, w: Work, cls: string, place: Place): HTMLElement => { const el = art(url, w.key, cls, coverOf(w, place)); veil(el, w, place); return el; };
/** (`mine`: it stands there because he reads it, whatever he leaves out of lists.) */
export const coverArt = (w: Work, cls = '', mine = false): HTMLElement => showCover(art(undefined, w.key, cls), w, { place: mine ? 'library' : 'browse' });
/** What lies behind a card: its banner, else its cover made soft. */
export const backArt = (w: Work, cls: string, mine = false): HTMLElement => (w.banner ? workArt(w.banner, w, cls, mine ? 'library' : 'browse') : coverArt(w, `${cls} soft`, mine));

/* ---------- the library ---------- */
export const inLibrary = (w: Work): boolean => !!libraryEntry(w);
/** Into the category the library's own settings name for it; the reader sorts it there afterwards. */
export function toggleLibrary(w: Work): void {
  if (inLibrary(w)) { const back = removeFromLibrary(w); offerUndo(t('mgsRemoved'), back); return; }
  addToLibrary(w, intoOnAdd(shelfPrefs.get(), categories()) ?? []); toast(t('mgsAdded')); void import('./doubles').then((m) => m.askTwin(w)).catch(() => undefined);
}
/** Marks of the cards already drawn follow the library. */
export function markCards(root: HTMLElement): void { for (const c of root.querySelectorAll<HTMLElement & { __w?: Work }>('.mgs-card')) if (c.__w) c.classList.toggle('mine', inLibrary(c.__w)); }

/** `draw` when the library changed: once for all that was written in one go (a change of many works is three stores), in a
 *  turn of its own; and never for a page that is put away — it is drawn when it comes back, after it was shown: going back
 *  does not wait for it. */
export function onLibrary(root: HTMLElement, draw: () => void, signal: AbortSignal): void {
  let due = false, late = false, wait = 0; const now = (): void => { if (!due) return; due = false; if (signal.aborted) return; late = !root.isConnected; if (!late) draw(); };
  window.addEventListener('kt-manga-lib', () => { if (due) return; due = true; wait = window.setTimeout(now, 16); }, { signal });
  window.addEventListener('kt:returned', () => { if ((!late && !due) || !root.isConnected) return; clearTimeout(wait); due = true; requestAnimationFrame(() => { wait = window.setTimeout(now, 0); }); }, { signal });
}

/* ---------- to read ---------- */
/** On from where it was left; after a finished chapter the next one the library knows, else the manga's page, which asks. */
export async function goOn(r: Pick<Reading, 'work' | 'workKey' | 'place' | 'done'>): Promise<void> {
  const { place: p } = r; if (!r.done) { openReader({ work: r.workKey, chapter: p.key, release: p.releaseId, page: p.page }); return; }
  const list = await knownOf(r.workKey).catch(() => []), next = (await import('../../manga/nextAfter')).nextIn(list, { k: p.key, l: choicesFor(r.work).lang });
  if (next) openReader({ work: r.workKey, chapter: next }); else openWork(r.workKey, r.work);
}

/* ---------- menus ---------- */
export interface Act { icon: string; label: string | Node; run: () => void; danger?: boolean }
/** On a computer a small menu where the pointer is, on a phone a sheet. */
export function actMenu(title: string, list: (Act | null | false | undefined)[], at?: Event, top?: HTMLElement): void {
  const s = openSheet(title, t('close'), at && isPc() ? { at } : {}); s.el.classList.add('lib-menu', 'p12-solid');
  s.body.append(...(top ? [top] : []), h('div', { class: 'dest-list' }, ...list.filter((x): x is Act => !!x).map((x) => h('button', { type: 'button', class: `dest-row${x.danger ? ' danger' : ''}`, onclick: () => { s.close(); x.run(); } }, icon(x.icon), h('span', { class: 'grow', dir: 'auto' }, x.label)))));
}
export const linkOf = (w: Work): string => (w.ids.al ? `https://anilist.co/manga/${w.ids.al}` : w.ids.md?.[0] ? `https://mangadex.org/title/${w.ids.md[0]}` : w.ids.mal ? `https://myanimelist.net/manga/${w.ids.mal}` : w.ids.mb ? `https://mangabaka.org/${w.ids.mb}` : '');
const libAct = (w: Work): Act => (inLibrary(w) ? { icon: 'close', label: t('mgsRemove'), run: () => toggleLibrary(w) } : { icon: 'plus', label: t('mgsAdd'), run: () => toggleLibrary(w) });
export function workMenu(w: Work, at?: Event, more: (Act | null)[] = []): void {
  const link = linkOf(w);
  actMenu(titleOf(w), [
    ...more, { icon: 'book', label: t('libOpen'), run: () => openWork(w.key, w) }, libAct(w),
    { icon: 'images', label: t('mwCovers'), run: () => openCovers(w, { title: titleOf(w) }) }, coverMissing(w) ? { icon: 'refresh', label: t('mgCoverAgain'), run: () => void coverAgain(w) } : null,
    ...w.authors.slice(0, 2).map((name): Act => ({ icon: 'user', label: h('bdi', null, name), run: () => openPerson({ name, of: w.key }) })),
    link ? { icon: 'link', label: t('apCopyLink'), run: () => void import('../cardActions').then(async (m) => { if (await m.copyText(link)) toast(t('apLinkCopied')); }) } : null, ...ageActs(w),
  ], at, tagsTop(w));
}

/* ---------- cards ---------- */
/** What it is and from when: the line under its name. */
const lineOf = (w: Work): string => facts(kindOf(w), w.year && num(String(w.year)));
/** Cards with one name and one line under it, on one screen, would look like the same work twice: what tells them apart
 *  goes first in their lines (another version, who made it). By their keys. A search asks this again with every answer that
 *  comes in: what was worked out for a card, and for the same cards of one name, is kept. */
export function linesApart(works: readonly Work[]): Map<string, string> {
  const say = `${getLang()} ${mangaPrefs().titles}`; const by = new Map<string, Work[]>(), out = new Map<string, string>();
  for (const w of works) { let m = names.get(w); if (m?.say !== say) names.set(w, (m = { say, k: `${titleOf(w).toLowerCase()}\n${lineOf(w)}` })); const l = by.get(m.k); if (l) l.push(w); else by.set(m.k, [w]); }
  for (const l of by.values()) if (l.length > 1) {
    let t = told.get(l[0]); if (!t || t.say !== say || t.l.length !== l.length || t.l.some((w, i) => w !== l[i])) told.set(l[0], (t = { say, l, lines: [...tellApart(l, { name: titleOf, say: { coloured: tagName('full-color', getLang()) } })].map(([k, s]) => [k, facts(iso(s), lineOf(l[0]))]) }));
    for (const [k, s] of t.lines) out.set(k, s);
  }
  return out;
}
const names = new WeakMap<Work, { say: string; k: string }>(), told = new WeakMap<Work, { say: string; l: Work[]; lines: [string, string][] }>();
/** A work as a poster: cover, score, what it is and from when. `rank`: its place, large over the cover's foot. */
export function workCard(w: Work, o: { rank?: number; sub?: string } = {}): HTMLElement {
  const title = titleOf(w), score = scoreOf(w), sub = o.sub ?? lineOf(w);
  const el = h('button', { type: 'button', class: `dc-poster kc kc-poster kc-text mgs-card${inLibrary(w) ? ' mine' : ''}`, 'data-key': w.key, title: isPc() ? title : null, onclick: () => openWork(w.key, w) },
    h('span', { class: 'dc-poster-pic kc-pic' }, coverArt(w),
      score ? h('span', { class: 'mgs-score', 'aria-hidden': 'true' }, '★\u00a0', score) : null, isAdult(w) ? h('span', { class: 'mgs-18' }, '18+') : null,
      h('span', { class: 'mgs-mine', role: 'img', 'aria-label': t('mfInLibrary') }, icon('bookmark')), o.rank ? h('span', { class: 'mgs-rank', 'aria-hidden': 'true' }, num(o.rank)) : null),
    h('span', { class: 'dc-poster-title kc-title', dir: 'auto' }, title), h('span', { class: 'dc-poster-sub kc-sub' }, sub || '\u00a0')) as HTMLElement & { __w?: Work };
  el.__w = w; onLongPress(el, (e) => workMenu(w, e)); return el;
}
/** What is being read: its banner behind, the cover, the chapter and the page, how far. It goes on reading; its cover, like
 *  every cover, opens the work's page. */
export function continueCard(r: Reading): HTMLElement {
  const w = r.work, p = r.place, title = titleOf(w), line = facts(chapterName(p.key, p.title, w), !r.done && p.pages > 1 && t('mwPageOf', { n: num(p.page + 1), all: num(p.pages) }));
  const el = h('button', { type: 'button', class: 'kc mgs-cont', 'data-key': r.workKey, 'aria-label': `${title}, ${line}`, onclick: (e: Event) => { if ((e.target as Element).closest('.mgs-cont-cover')) openWork(r.workKey, w); else void goOn(r); } },
    backArt(w, 'mgs-cont-back', true), coverArt(w, 'mgs-cont-cover', true),
    h('span', { class: 'mgs-cont-text' }, h('small', null, r.done ? icon('check') : null, h('span', null, line)), h('b', { dir: 'auto' }, title)), progressBar(r.done ? 1 : p.pages > 0 ? (p.page + 1) / p.pages : 0));
  onLongPress(el, (e) => workMenu(w, e, [
    { icon: 'play', label: t('mgsContinue'), run: () => void goOn(r) },
    { icon: 'eyeOff', label: t('mgsHide'), run: () => { hideReading(r.workKey); offerUndo(t('mgsHidden'), () => hideReading(r.workKey, false)); } },
  ]));
  return el;
}
/** Whether two lists name the same works in the same order (then nothing is drawn again). */
export const sameWorks = (a: readonly Work[], b: readonly Work[]): boolean => a.length === b.length && a.every((w, i) => w.key === b[i].key || keysOf(w).includes(b[i].key));
