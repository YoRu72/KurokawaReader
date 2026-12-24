// Words ↔ tags: what a source's own word means (wordOf, wordsOf), and the finder behind «Find a tag» (findTags), over every
// name and alias in every language. Names are here from the start; the aliases (tagAlias.ts) come with loadAliases(),
// which a screen calls when it opens. The index is built once, on the first search: after that one takes a few
// milliseconds at most with every tag there is.
import { NAMES, TAGS, mayName, ownFind, ownIds, plain, saysChild, tagById, tagName, wordKey } from './tags';
import { fuzzyScore } from '../util/fuzzy';
import { inBites } from './hands';

/** A tag's id, or 'type:manhwa', 'status:finished', 'rating:erotica' (tagNames.ts, at its end). */
export type WordId = string;

/* ---------- a word ---------- */
interface Word { text: string; plain: string; key: string; lang: number }
const asWord = (text: string, lang: number): Word => { const p = plain(text); return { text, plain: p, key: p.replace(/ /g, ''), lang }; };
let byName: Map<string, WordId[]> | null = null;
let byAlias: Map<string, WordId[]> | null = null; let aliasWords = new Map<WordId, Word[]>(); let loading: Promise<void> | null = null;
const OTHERS = 9;
/** The other sources' words, once; a failed load is tried again at the next call. */
export function loadAliases(): Promise<void> {
  return (loading ??= import('./tagAlias').then(({ TAG_ALIASES }) => {
    const map = new Map<string, WordId[]>(); const words = new Map<WordId, Word[]>();
    for (const line of TAG_ALIASES.trim().split('\n')) {
      const [id, ...rest] = line.split('|'); const ids = id === '-' ? [] : id.split('+'); const list = rest.map((w) => asWord(w, OTHERS));
      for (const w of list) if (w.key && !map.has(w.key)) map.set(w.key, ids);
      if (ids.length === 1) words.set(ids[0], [...(words.get(ids[0]) ?? []), ...list]);
    }
    byAlias = map; aliasWords = words; index = null;
  }).catch((e: unknown) => { loading = null; throw e; }));
}
const names = (): Map<string, WordId[]> => {
  if (!byName) {
    // («Long Strip (Webtoon)»: either word is it.)
    byName = new Map(); for (const [id, list] of NAMES) for (const n of list) for (const x of [n, ...n.split(/ ?[(（）)]/)]) { const k = wordKey(x); if (k && !byName.has(k)) byName.set(k, [id]); }
    // (AniList's own name, where the app says it in another way: «Male Harem».)
    for (const x of TAGS) if (x.al && !byName.has(wordKey(x.al))) byName.set(wordKey(x.al), [x.id]);
  }
  return byName;
};
/** Every word there is a meaning for: its key and what it means (tagLearn.ts looks for near misses among them). */
export const knownWords = (): ReadonlyMap<string, readonly WordId[]> => (everyWord && everyOf === byAlias ? everyWord : ((everyOf = byAlias), (everyWord = new Map([...(byAlias ?? []), ...names()]))));
let everyWord: Map<string, readonly WordId[]> | null = null; let everyOf: unknown;
const exact = (k: string): WordId[] | undefined => names().get(k) ?? byAlias?.get(k);
/** (Singular and plural in the languages that add an «s».) */
const known = (k: string): WordId[] | undefined => exact(k) ?? (/^[a-z]{4,}$/.test(k) ? (k.endsWith('s') ? exact(k.slice(0, -1)) : exact(`${k}s`)) : undefined);
const seen = new Map<string, readonly WordId[] | null>(); let seenWith: unknown;
/** What a source's word means: its tags, types, states or ratings; [] for a word that is known to be none («All»); null for
 *  one nobody has decided on. A label that joins two words («BL/百合», «SF・ファンタジー», «Fantasy แฟนตาซี») gives both. */
export const wordsOf = (label: string): readonly WordId[] | null => catalogueWords(label) ?? ownIds(label);
/** The same, without what was learned from the reader's extensions (tagLearn.ts). */
export function catalogueWords(label: string): readonly WordId[] | null {
  if (seenWith !== byAlias) { seen.clear(); seenWith = byAlias; }
  const had = seen.get(label); if (had !== undefined) return had;
  const out = read(label); if (seen.size > 4000) seen.clear(); seen.set(label, out); return out;
}
function read(label: string): WordId[] | null {
  const whole = known(wordKey(label)); if (whole) return whole;
  const bare = label.replace(/[([【（][^)\]】）]*[)\]】）]/g, ' ').trim();
  if (bare && bare !== label) { const got = known(wordKey(bare)); if (got) return got; }
  // («Genç Erkek (Shounen)»: the word that is known may be the one in the brackets.)
  const inside = /[([【（]([^)\]】）]+)[)\]】）]/.exec(label)?.[1]; if (inside) { const got = known(wordKey(inside)); if (got?.length) return got; }
  const parts = label.split(/\s*[・/|,、&+]\s*/).filter(Boolean); const all = parts.length > 1 ? parts.map((p) => known(wordKey(p))) : [];
  if (all.some(Boolean)) return [...new Set(all.flatMap((x) => x ?? []))];
  // (The same word twice, once in Latin letters: whichever half is known.)
  if (/[a-z]/i.test(label) && /[^\u0000-\u024f\s]/.test(label)) {
    const got = known(wordKey(label.replace(/[^\u0000-\u024f]+/g, ' '))) ?? known(wordKey(label.replace(/[\u0000-\u024f]+/g, ' ')));
    if (got) return got;
  }
  return null;
}
/** The one thing a word means, or null (several, none, unknown). */
export const wordOf = (label: string): WordId | null => { const w = wordsOf(label); return w?.length === 1 ? w[0] : null; };

/* ---------- the finder ---------- */
export interface Found {
  id: WordId; name: string;
  /** The other name or word it was found by, when the name shown does not hold what was typed. */
  by?: string;
  /** Can only be left out (tags.ts young: 'never'). */
  outOnly?: boolean;
}
interface Row { id: WordId; adult: boolean; outOnly: boolean; words: Word[]; hay: string }
let index: Row[] | null = null;
const HIDDEN = new Set(['rating:erotica', 'rating:explicit']);
function rows(): Row[] { return (index ??= toLay().map((lay) => lay())); }
/** Put up a little at a time, before the first word is typed (typeAhead.ts). */
export async function tagsReady(): Promise<void> { const of = aliasWords; if (index) return; const l = await inBites(toLay(), (lay) => lay()); if (of === aliasWords) index ??= l; }
function toLay(): (() => Row)[] {
  const make = (id: WordId, adult: boolean, outOnly: boolean): Row => {
    const words = [...(NAMES.get(id) ?? []).map(asWord), ...(aliasWords.get(id) ?? [])];
    return { id, adult, outOnly, words, hay: `\n${words.map((w) => (w.key === w.plain ? w.key : `${w.plain}\n${w.key}`)).join('\n')}\n` };
  };
  const other = [...NAMES.keys()].filter((id) => id.includes(':'));
  return [...TAGS.map((x) => () => make(x.id, !mayName(x, false), x.young === 'never')), ...other.map((id) => () => make(id, HIDDEN.has(id), false))];
}
const LANGS = ['en', 'ar', 'ja', 'ko', 'zh'];
const WELL_KNOWN = new Set(['genre', 'theme', 'format', 'audience']);
/** Tags (and types, states, ratings) by any part of any of their names, the best first: the start of the name in the
 *  reader's language, then a word's start, then anywhere, then the other languages, then other sources' words; near
 *  misses only when nothing else is there (`near: false`: none); then the learned ones (tagLearn.ts). Tags for adults are found only with `adult`. */
export function findTags(text: string, o: { lang: string; adult: boolean; limit?: number; near?: false }): Found[] {
  const q = plain(text); const k = wordKey(text); if (!k) return [];
  const mine = Math.max(0, LANGS.indexOf(o.lang.slice(0, 2)));
  const hits: { f: Found; score: number }[] = [];
  let hidden = false;
  const scan = (score: (w: Word) => number, quick: boolean): void => {
    for (const r of rows()) {
      if (quick && !r.hay.includes(q) && !r.hay.includes(k)) continue;
      if (r.adult && !o.adult) { if (quick && r.words.some((w) => w.key.startsWith(k))) hidden = true; continue; }
      let best = -1; let by: Word | null = null;
      for (const w of r.words) { const s = score(w); if (s < 0) continue; const v = (quick && w.key === k ? 0 : s + (w.lang === mine ? 0 : w.lang === 0 ? 40 : w.lang < 9 ? 50 : 60)) + Math.min(9, w.key.length / 3); if (!by || v < best) { best = v; by = w; } }
      if (!by) continue;
      const tag = tagById(r.id);
      hits.push({ score: best + (tag && !WELL_KNOWN.has(tag.group) ? (tag.group === 'more' ? 6 : 3) : 0), f: { id: r.id, name: tagName(r.id, o.lang), ...(by.lang === mine ? {} : { by: by.text }), ...(r.outOnly ? { outOnly: true } : {}) } });
    }
  };
  // (In the middle of a word only in the reader's own language or in English: «time» is not the Italian «sentimentale».)
  const inner = (w: Word) => w.lang === mine || w.lang === 0 || !/[a-z]/.test(q);
  scan((w) => (w.key === k ? 0 : w.plain.startsWith(q) || w.key.startsWith(k) ? 10 : ` ${w.plain}`.includes(` ${q}`) ? 20 : inner(w) && (w.plain.includes(q) || w.key.includes(k)) ? 30 : -1), true);
  // (Scoring a near miss is slow: only words that share two letter pairs in five with what was typed are scored. And a
  // word that names a hidden tag finds nothing, not something that looks like it.)
  const learnedOf = (adult: boolean, near: boolean): Found[] => ownFind(text, { adult, near }); let learned = learnedOf(o.adult, false); if (!learned.length && !o.adult && learnedOf(true, false).length) hidden = true;
  if (o.near !== false && !hits.length && !learned.length && !hidden && k.length > 2) {
    const pairs = [...new Set(Array.from({ length: k.length - 1 }, (_, i) => k.slice(i, i + 2)))];
    const near = (w: Word) => { if (w.key.length < k.length - 3) return false; let n = 0; for (const p of pairs) if (w.key.includes(p)) n++; return n >= pairs.length * 0.4; };
    scan((w) => { const s = near(w) ? fuzzyScore(q, w.plain) : -1; return s > 0 ? (1000 - s) / 5 : -1; }, false);
    if (!hits.length) learned = learnedOf(o.adult, true);
  }
  // (What was learned from the reader's extensions comes after the catalogue's own.)
  return [...hits.sort((a, b) => a.score - b.score).map((x) => x.f), ...learned].slice(0, o.limit ?? 40);
}

/** Whether a source's own filter value or genre must be taken out of its list (policy.ts): it names characters who are
 *  children. */
export const isChildWord = (label: string): boolean => { if (saysChild(label)) return true; const w = catalogueWords(label); return !!w?.some((id) => tagById(id)?.young === 'never'); };
