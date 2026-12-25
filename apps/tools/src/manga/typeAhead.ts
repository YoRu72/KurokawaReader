// What stands under the search field while one types, out of what is on the device alone: his own works (in the library, or
// read beside it), those of the search before, his last searches, tags, people, and extensions by their name. Nobody is
// asked for any of it: the search itself begins when he means it (views/manga/search.ts). The best first: a name that
// begins with what was typed, one with a word that does, one that holds it.
// A library has thousands of works with a dozen names each: they are put down once (`warm`), a few milliseconds at a
// time, and only read afterwards.
import { fold } from '../util/arNorm';
import { activeId } from '../library/profiles';
import type { EngineSource } from './engine';
import { inBites } from './hands';
import { libraryEntry } from './library';
import { namesHere } from './nameFind';
import { isNobody } from './people';
import { adultOn, mayShow, sourcesAllowed } from './policy';
import { mangaPrefs } from './prefs';
import type { MangaQuery } from './query';
import { held } from './rating';
import { findTags, tagsReady, type Found } from './tagFind';
import { tagName } from './tags';
import type { Work } from './types';
import { langAt } from './whom';
import { keysOf } from './works';

export type Ahead =
  | { kind: 'work'; work: Work; /** In his library. */ lib: boolean; /** The name it was found by. */ by: string }
  | { kind: 'search'; label: string; query: MangaQuery }
  | { kind: 'tag'; id: string; name: string; by?: string }
  | { kind: 'person'; name: string; key?: string; other?: string }
  | { kind: 'source'; name: string; /** It in each of his languages. */ ids: string[]; langs: string[] };
export interface AheadOf { lang: string; /** His last searches, as the page writes them. */ searches: readonly { label: string; query: MangaQuery }[]; /** The extensions, as far as the page knows them already. */ sources: readonly EngineSource[]; /** The works that stand on the page. */ seen: readonly Work[] }
const ORDER = ['work', 'search', 'tag', 'person', 'source'] as const, MOST: Record<Ahead['kind'], number> = { work: 6, search: 3, tag: 3, person: 3, source: 2 }, ALL = 11;

/* ---------- comparing ---------- */
/** Names as they are compared: each on a line of its own, its words apart, and once more without what is between them. */
interface Lines { words: string; tight: string }
const plain = (s: string): string => fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const linesOf = (names: readonly string[]): Lines => { const l = [...new Set(names.map(plain))].filter(Boolean); return { words: l.map((x) => `\n ${x}`).join(''), tight: l.map((x) => `\n${x.replace(/ /g, '')}`).join('') }; };
/** Scripts that write no spaces: a word of theirs begins anywhere, and a letter says more. */
const CLOSE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
interface Typed { line: string; tight: string; words: string[]; /** Written without spaces. */ close: boolean; /** It counts in the middle of a word too · over the end of one, where it is long enough not to be there by chance. */ inner: boolean; over: boolean }
function read(text: string): Typed | null { const line = plain(text), tight = line.replace(/ /g, ''); const close = CLOSE.test(tight); return tight ? { line, tight, words: line.split(' '), close, inner: close || tight.length > 2, over: close || tight.length > 4 } : null; }
/** 0: a name begins with it · 1: a word does (behind the Arabic article too, or the «and» that is written onto it) · 2: it is in it · -1: not at all. */
function rank(x: Lines, q: Typed): number {
  if (x.words.includes(`\n ${q.line}`) || x.tight.includes(`\n${q.tight}`)) return 0; if (q.words.every((w) => x.words.includes(` ${w}`) || x.words.includes(` ال${w}`) || (w.length > 2 && x.words.includes(` و${w}`)))) return 1; return (q.inner && x.words.includes(q.line)) || (q.over && x.tight.includes(q.tight)) ? 2 : -1;
}
/** A tag, by the beginning of its name or of a word in it alone: in the middle of one («one» in «Indonesian») it says nothing
 *  about it. Two letters begin a word in too many languages: only whole («BL») do they count in one that is not his. */
function tagRank(x: Found, q: Typed): number {
  const by = x.by && (q.close || q.tight.length > 2 || plain(x.by) === q.line || x.by === tagName(x.id, 'en')), at = rank(linesOf(by ? [x.name, x.by!] : [x.name]), q); return at < 2 || q.close ? at : -1;
}
/** Whether so much is typed that it is worth asking for though he did not say so. */
export const worthAsking = (text: string): boolean => { const l = plain(text).replace(/ /g, ''); return [...l].length >= (CLOSE.test(l) ? 2 : 3); };

/* ---------- his own works ---------- */
const rest = (): Promise<unknown> => new Promise((r) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(r, { timeout: 1000 }) : setTimeout(r, 0)));
interface Own { w: Work; l: Lines }
const put = new WeakMap<Work, Lines>(), linesFor = (w: Work): Lines => { let l = put.get(w); if (!l) put.set(w, (l = linesOf(w.titles.map((x) => x.text)))); return l; };
let shelf: { of: string; l: Own[] } | null = null, making: Promise<void> | null = null, stale = true, wired = false;
/** His works put down for `typeAhead`, those read last first; nothing when none has changed since. (The lists of tags and of
 *  names are put up with the first question they get: here, and not under his first letter.) */
export function warm(lang = 'en'): Promise<void> | undefined {
  if (!wired && typeof window !== 'undefined') { wired = true; window.addEventListener('kt-manga-lib', () => { stale = true; }); }
  const of = activeId(); if (!stale && shelf?.of === of) return undefined;
  return (making ??= (async () => { stale = false; const all = [...held.works()].sort((a, b) => b.at - a.at) as unknown as { work: Work }[]; shelf = { of, l: await inBites(all, (x) => ({ w: x.work, l: linesFor(x.work) })) }; await tagsReady(); for (const first of [() => namesHere('people', 'a', { adult: false }), () => typeAhead('a', { lang, searches: [], sources: [], seen: [] })]) { await rest(); first(); } })().finally(() => { making = null; }));
}

/* ---------- extensions ---------- */
const bySource = new Map<string, Lines>(); const sourceLines = (name: string): Lines => { let l = bySource.get(name); if (!l) bySource.set(name, (l = linesOf([name]))); return l; };
/** Those of one name are one row: it leads to them in his languages, else to the first. */
function sourcesFor(q: Typed, list: readonly EngineSource[]): { at: number; x: Ahead }[] {
  const off = new Set(mangaPrefs().off), by = new Map<string, { at: number; l: EngineSource[] }>(); for (const s of list) { const at = rank(sourceLines(s.name), q); if (at < 0 || !s.supported || off.has(s.id)) continue; const had = by.get(s.name); if (had) had.l.push(s); else by.set(s.name, { at, l: [s] }); }
  return [...by].map(([name, { at, l }]) => { const his = l.filter((s) => langAt(s) < Infinity), those = his.length ? his : l.slice(0, 1); return { at, x: { kind: 'source' as const, name, ids: those.map((s) => s.id), langs: [...new Set(those.map((s) => s.lang))] } }; });
}

/* ---------- the list ---------- */
/** At most eleven rows for `text`. (His works are among them once `warm` is through.) */
export function typeAhead(text: string, o: AheadOf): Ahead[] {
  const q = read(text); if (!q) return []; const adult = adultOn(), out: { at: number; kind: number; x: Ahead }[] = [];
  const take = <T extends { at: number }>(kind: Ahead['kind'], l: T[], row: (t: T) => Ahead | null): void => { let n = 0; for (const t of l.filter((x) => x.at >= 0).sort((a, b) => a.at - b.at)) { if (n >= MOST[kind]) return; const x = row(t); if (x) { n++; out.push({ at: t.at, kind: ORDER.indexOf(kind), x }); } } };
  const met = new Set<string>(), mine = shelf?.of === activeId() ? shelf.l : [];
  take('work', [...mine.map((x) => ({ at: rank(x.l, q), w: x.w, mine: true })), ...o.seen.slice(0, 200).map((w) => ({ at: rank(linesFor(w), q), w, mine: false }))], ({ at, w, mine: his }) => {
    const keys = keysOf(w); if (keys.some((k) => met.has(k)) || !(his ? mayShow({ ...w, mine: true }, 'library') : mayShow(w, 'browse'))) return null; for (const k of keys) met.add(k); return { kind: 'work', work: w, lib: !!libraryEntry(his ? w.key : w), by: w.titles.find((x) => rank(linesOf([x.text]), q) === at)?.text ?? w.titles[0].text };
  });
  take('search', o.searches.filter((x) => plain(x.label) !== q.line).map((x) => ({ at: rank(linesOf([x.label]), q), x })), ({ x }) => ({ kind: 'search', ...x }));
  // (Its state and who it is for are the panel's to choose: as a row here they would be read as a word like any other.)
  take('tag', findTags(text, { lang: o.lang, adult, near: false }).filter((x) => !x.outOnly && !/^(?:status|rating):/.test(x.id)).map((x) => ({ at: tagRank(x, q), x })), ({ x }) => ({ kind: 'tag', id: x.id, name: x.name, ...(x.by ? { by: x.by } : {}) }));
  // (The book of names knows more ways to write one than these lines do: what it found is at least somewhere in it.)
  if (q.inner || q.tight.length > 1) take('person', namesHere('people', text, { adult }).filter((x) => !isNobody(x.name)).map((x) => { const at = rank(linesOf(x.other ? [x.name, x.other] : [x.name]), q); return { at: at < 0 ? 2 : at, x }; }), ({ x }) => ({ kind: 'person', name: x.name, ...(x.key ? { key: x.key } : {}), ...(x.other ? { other: x.other } : {}) }));
  take('source', sourcesFor(q, sourcesAllowed(o.sources, 'browse')), ({ x }) => x);
  return out.sort((a, b) => a.at - b.at || a.kind - b.kind).slice(0, ALL).map((r) => r.x);
}
