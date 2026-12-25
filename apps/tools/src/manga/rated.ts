// What the words on a work say of who it is for: its age rating, its tags by their ids, and whether it names characters who
// are children. facts.ts reads it off every answer, works.ts puts the answers
// together, policy.ts decides with it. (Pure, but for one thing: the addresses of what is never shown are remembered.)
import { fold } from '../util/arNorm';
import { CAMPUS, LATER, SCHOOL, STUDENT, UNIFORM, decide, readName, tasteIn } from './childWords';
import { ownAt, ownIds, tagById } from './tags';
import { catalogueWords, wordsOf } from './tagFind';
import type { Rating, SourceRef, Work, Young } from './types';

const ORDER: readonly Rating[] = ['safe', 'suggestive', 'erotica', 'explicit'];
export const higher = (a: Rating | undefined, b: Rating | undefined): Rating | undefined => (!a ? b : !b ? a : ORDER.indexOf(a) >= ORDER.indexOf(b) ? a : b);
export const forAdults = (r: Rating | undefined): boolean => r === 'erotica' || r === 'explicit';

const ADULT_GENRE = /^(?:hentai|adults?|adult only|18\s?\+|\+\s?18|r-?18g?|nsfw|erotica|erotic|porn(?:o|ographic)?|smut|pwp|للكبار(?: فقط)?|(?:لل)?بالغين(?: فقط)?|بالغ|ايروتيكي?|ايروتيكيه|هنتاي|اباحي|اباحيه|\+?18|成人(?:向け?|指定|漫画|漫畫|コミック)?|成年(?:向け?|漫画|漫畫|コミック)|エロ(?:漫画|マンガ)?|성인(?:용|물|만화|웹툰)?|19금|dewasa|(?:truyen )?nguoi lon|18 ?tuoi\+?)$/;
/** («Content rating: Erotica», as one source writes it among its genres.) */
const LABEL = /^\s*(?:content |age )?rating\s*[:：]\s*/i;
/** («Manhwa 18+», «R18 Manga»: the mark, whatever else the label says.) */
const MARKED = /(?<!\d)(?:18|19)\s?\+|\+\s?1[89](?!\d)|(?<![a-z])r-?18g?(?![a-z\d])|(?:18|19)\s?[禁금]/;
/** Whether a word plainly says it is for adults. («Ecchi» and «Mature» do not.) */
export function adultWord(w: string): boolean { let v = plain.get(w); if (v === undefined) { const f = fold(w); v = ADULT_GENRE.test(f) || MARKED.test(f); if (plain.size > 20_000) plain.clear(); plain.set(w, v); } return v; }
const plain = new Map<string, boolean>(); // (Asked for every genre of every work, whenever a list is drawn.)
const SAID = /(?<![a-z\d])r-?18g?(?![a-z\d])|(?<![\p{L}\d+.~–-])(?:1[89]\+|\+18)(?!\d)|1[89][禁금]|成人(?:向け|指定|漫画)|للكبار فقط/u, marks = new Map<string, boolean>();
/** Whether a title carries such a mark («[Hentai] …», «… (R18)», «… 18+»). («Vol. 1-18 + extras» does not.) */
export function titleMarked(t: string): boolean {
  let v = marks.get(t); if (v === undefined) { v = SAID.test(fold(t)) || [...t.matchAll(/[[(（【<]\s*([^\])）】>]{2,24}?)\s*[\])）】>]/g)].some((m) => adultWord(m[1])); if (marks.size > 20_000) marks.clear(); marks.set(t, v); } return v;
}
/** The highest rating a list of genres or tags speaks of; unset when it speaks of none. */
export function ratingOfWords(words: readonly string[] | undefined): Rating | undefined {
  let out: Rating | undefined;
  for (const raw of words ?? []) {
    const w = raw.replace(LABEL, ''); if (adultWord(w)) out = higher(out, 'erotica');
    for (const id of tagById(w) ? [w] : wordsOf(w) ?? []) out = higher(out, id.startsWith('rating:') ? ORDER.find((r) => r === id.slice(7)) : tagById(id)?.rating);
  }
  return out;
}
/** What a source says of the work's age itself, in a field for it or in a label («Content rating: Safe»), not by the tags it
 *  carries. («Mature» is said of what is for 16 and of what is for adults alike: a source that has both has not told.) */
export function ratingSaid(m: { rating?: string; genres?: readonly string[] }, warning?: string): Rating | undefined {
  const field = ({ everyone: 'safe', teen: 'suggestive', mature: warning === 'mixed' ? undefined : 'suggestive', adults: 'erotica' } as Record<string, Rating | undefined>)[m.rating ?? ''];
  let label: Rating | undefined; for (const raw of m.genres ?? []) for (const id of wordsOf(raw.replace(LABEL, '')) ?? []) if (id.startsWith('rating:')) label = higher(label, ORDER.find((r) => r === id.slice(7))); return higher(field, label);
}
/** All that a source's own answer says of it. Tags that are only not for adults say nothing where works for them may be too. */
export function sourceRating(m: { rating?: string; genres?: readonly string[] }, warning?: string): Rating | undefined {
  const told = ratingSaid(m, warning), all = higher(told, ratingOfWords(m.genres)); return warning === 'mixed' && !told && !forAdults(all) ? undefined : all;
}
export const adultGenres = (genres: readonly string[] | undefined): boolean => (genres ?? []).some((g) => adultWord(g.replace(LABEL, ''))) || forAdults(ratingOfWords(genres));
/** The ids of tags.ts these words stand for. */
export const tagIds = (words: readonly string[] | undefined): string[] => [...new Set((words ?? []).flatMap((w) => (tagById(w) ? [w] : [...(wordsOf(w) ?? [])])).filter((id) => tagById(id)))];

/* ---------- characters who are children ---------- */
const memo = new Map<string, Young | ''>();
/** (Once more words are known: tagFind.ts loadAliases.) */
export const readAgain = (): void => { memo.clear(); turn++; };
let turn = 0;
const strongest = (ids: readonly string[], v: Young | ''): Young | '' => { for (const id of ids) { const y = tagById(id)?.young; if (y === 'never') return y; if (y) v = y; } return v; };
function levelOf(word: string): Young | '' {
  let v = memo.get(word); if (v === undefined) { const says = decide(readName(word)); v = says === 'never' ? says : strongest([word, ...(catalogueWords(word) ?? [])], says); if (memo.size > 20_000) memo.clear(); memo.set(word, v); }
  return v || strongest(ownIds(word) ?? [], ''); // (What was learned from the reader's extensions may change at any time.)
}
export const olderOf = (a: Young | undefined, b: Young | undefined): Young | undefined => (a === 'never' || b === 'never' ? 'never' : a ?? b);
/** The strongest thing these words (tags, genres), each by itself, say of it. */
export function youngOf(words: Iterable<string>): Young | undefined { let out: Young | undefined; for (const w of words) { const y = levelOf(w); if (y === 'never') return y; if (y) out = y; } return out; }
/** What its names say of it, all of them together: every title, the names of the series and the characters it is about. What
 *  can also mean grown-ups («My Classmate») is decided by what stands beside it, a tag too: «School Life», or «College». */
export function youngNamed(names: Iterable<string>, tags: readonly string[] = []): Young | undefined {
  let b = 0; for (const n of names) b |= readName(n); if (!b) return undefined; let v = decide(b); if (v === 'never') return v;
  if (tags.length) { const ids = tagIds(tags); if (b & (STUDENT | LATER | UNIFORM) && ids.includes('school-life')) b |= SCHOOL; if (ids.includes('college')) b |= CAMPUS; v = decide(b); } return v || undefined;
}
// (An age below 18, told in a synopsis. «10歳年上», «10살 연상» are ten years older, «17세기» is a century.)
const AGE = /(?<!\d)(?:1[0-7]|[1-9])(?:[\s-]?(?:years?|yrs?)[\s-]old\b|[\s-]?y\/?o\b|\s?歳(?!\s*(?:年上|年下|上|下|差|若|離))|\s?[岁歲](?!\s*(?:以上|差))|\s?살(?!\s*(?:연상|연하|차이|많|어린|위|아래))|\s?세(?!기|대|\s*(?:연상|연하|차이|이상)))|(?:عمره|عمرها|بعمر|تبلغ|يبلغ|سنها|سنه)[^\d]{0,14}(?:1[0-7]|[1-9])(?!\d)\s*(?:عام|سنه|سنوات|اعوام)|\bunder-?age\b|\bpre-?teens?\b|未成年|미성년|小学生|小學生|초등학생/u;
/** What a synopsis says of it. (Ordinary words — «her child» — say nothing there, so only plain ones are looked for.) */
export const youngInText = (text: string): Young | undefined => (tasteIn(text) || AGE.test(fold(text)) ? 'cast' : undefined);

/** As much of a work, a card or a stamp as there is: whatever is missing is not known. */
export type Rated = Partial<Pick<Work, 'adult' | 'rating' | 'tags' | 'young' | 'origin' | 'format' | 'longStrip' | 'doujinshi' | 'genres' | 'synopses' | 'ids'>> & { titles?: readonly { text: string; from?: string }[]; title?: string; sourceRefs?: readonly SourceRef[]; mixed?: boolean; key?: string };
/** The rating known of it: what was said, and what its own words say. (A catalogue's «not for adults» is believed over a mere
 *  tag; its tags speak where nobody rated it.) */
export const ratingOf = (w: Rated): Rating | undefined => (forAdults(w.rating) ? w.rating : higher(w.rating, ratingOfWords(w.rating ? w.genres : [...(w.genres ?? []), ...(w.tags ?? [])])));
/** Whether it is for adults, by anything known of it: also by a mark in its title, where nobody rated it (a source's list
 *  gives no more than that). */
export const isAdult = (w: Rated): boolean => w.adult === true || forAdults(ratingOf(w)) || (!w.rating && [w.title, w.titles?.[0]?.text].some((t) => !!t && titleMarked(t)));
/** Nobody gave it a rating (its tags are none: sites put «Drama, Romance» on works for adults), and it comes from a source
 *  that has such works among others. */
export const unsure = (w: Rated): boolean => !isAdult(w) && !w.rating && (w.mixed === true || (!!w.sourceRefs?.some((r) => r.mixed) && !w.sourceRefs.some((r) => !r.mixed && !r.adult)));
/** (A list is drawn again and again, and its works are the same: what was read of one is kept as long as it is made of the
 *  same parts. A copy of a work has its titles.) */
interface Read { of: readonly unknown[]; young?: Young | ''; never?: boolean; /** What the list of addresses says, as it stood at `at`. */ at?: number; out?: boolean }
const reads = new WeakMap<object, Read>();
function readOf(w: Rated): Read {
  const of = [w.adult, w.rating, w.tags, w.genres, w.title, w.sourceRefs, w.synopses, w.young, w.mixed, w.ids, w.key, w.titles?.length, w.sourceRefs?.length, w.genres?.length, w.tags?.length, turn, ownAt()]; const had = w.titles && reads.get(w.titles);
  if (had && had.of.every((x, i) => x === of[i])) return had; const r: Read = { of }; if (w.titles) reads.set(w.titles, r); return r;
}
export function youngIn(w: Rated): Young | undefined {
  if (w.young === 'never') return 'never'; const r = readOf(w); if (r.young !== undefined) return r.young || undefined;
  const words = [...(w.tags ?? []), ...(w.genres ?? [])], names = [...(w.titles ?? []).map((t) => t.text), ...(w.title ? [w.title] : []), ...(w.sourceRefs ?? []).flatMap((s) => (s.title ? [s.title] : []))];
  const y = olderOf(w.young, olderOf(youngOf(words), youngNamed(names, words))) ?? (w.synopses?.some((s) => youngInText(s.text)) ? 'cast' : undefined); r.young = y ?? ''; return y;
}
/** Never shown, counted, asked for or kept, whatever is switched on: a work for adults that names characters who are
 *  children, in a tag, a genre, any of its names or its synopsis; and one that nobody rated, from a source with works for
 *  adults, when it is tagged with them as a taste. */
export function never(w: Rated): boolean { const r = readOf(w); return (r.never ??= isAdult(w) ? !!youngIn(w) : unsure(w) && youngIn(w) === 'never'); }

// A source lists an entry by its name alone; that it is one of those is only known from its page, or from a catalogue. So
// the address is remembered once it is known (as a number, not as a name), and the row is not there the next time.
// (What a chapter's name told stands in a list of its own: no card says it again, so it is not pushed out by those that do. In
// this run none is forgotten, and all that one drawn list finds is written down once.)
const KEY = 'kt.manga.never', TOLD = 'kt.manga.never.told', MOST = 4000; let known: Set<string> | null = null, told = new Set<string>(), owed = false;
const numberOf = (text: string): string => { let a = 0x811c9dc5, b = 0x1b873593; for (const c of text) { const x = c.codePointAt(0)!; a = Math.imul(a ^ x, 0x01000193); b = Math.imul(b ^ x, 0x85ebca6b) ^ (b >>> 13); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
const addressesOf = (w: Rated): string[] => (w.sourceRefs ?? []).map((r) => `${r.sourceId}|${r.url}`);
/** Also what a catalogue knows it by, and the key a stamp stands under. */
const placesOf = (w: Rated): string[] => [...addressesOf(w), ...(w.ids?.al ? [`al:${w.ids.al}`] : []), ...(w.ids?.md ?? []).map((m) => `md:${m}`), ...(w.ids?.mb ? [`mb:${w.ids.mb}`] : []), ...(w.key ? [w.key.replace(/^src:/, '')] : [])];
let changes = 0; // (counted, so that a work is not looked up in a list that is as it was)
export const barsKnown = (): number => changes;
function kept(key: string): string[] { let l: unknown; try { l = JSON.parse(localStorage.getItem(key) ?? '[]'); } catch { /* none */ } return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : []; }
function list(): Set<string> { if (!known) { told = new Set(kept(TOLD)); known = new Set([...kept(KEY), ...told]); } return known; }
function write(): void { owed = false; try { localStorage.setItem(TOLD, JSON.stringify([...told].slice(-MOST))); localStorage.setItem(KEY, JSON.stringify([...known!].filter((n) => !told.has(n)).slice(-MOST))); } catch { /* full: for this run then */ } }
/** True: some of them was not known. */
function remember(places: readonly string[], by?: Set<string>): boolean {
  const l = list(), all = places.map(numberOf), more = all.filter((n) => !l.has(n)), late = by ? all.filter((n) => !by.has(n)) : []; if (!more.length && !late.length) return false;
  for (const n of more) l.add(n); for (const n of late) by!.add(n); if (more.length) changes++; if (!owed) { owed = true; queueMicrotask(write); } return more.length > 0;
}
/** Something that is no part of the work's card said it (the name of a chapter, chapterRule.ts): everything the work is known
 *  by is remembered, a catalogue's number too, since the card alone will never say so. */
export const bar = (w: Rated): void => { list(); remember(placesOf(w), told); noTrace(w); };
/** What the device had kept of it only to be quicker goes; no more stays than that it is one of those. */
export const noTrace = (w: Rated): void => forget?.(w);
/** Who lets it go (rating.ts). This file is in the worker of the lists too (feedWorker.ts), which keeps nothing: were it named
 *  here, the whole store would be in there with it. */
export const onNoTrace = (f: (w: Rated) => void): void => { forget = f; }; let forget: ((w: Rated) => void) | undefined;
/** never(), and what is remembered: what every list asks (policy.ts mayShow). One that a catalogue rates as not for adults is
 *  believed over an address. */
export function barred(w: Rated): boolean {
  const r = readOf(w), sure = never(w); if (r.at === changes) return sure || !!r.out;
  // (By its addresses only: what a catalogue has under that number may be another work, joined with this one by mistake.)
  if (sure) { if (remember(addressesOf(w))) noTrace(w); } else r.out = list().size > 0 && (!w.rating || isAdult(w)) && placesOf(w).some((x) => known!.has(numberOf(x)));
  r.at = changes; return sure || !!r.out;
}
