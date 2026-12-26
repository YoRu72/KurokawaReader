import { fold } from '../util/arNorm';
import { CAMPUS, LATER, SCHOOL, STUDENT, UNIFORM, decide, readName, tasteIn } from './childfilter';
import { ownAt, ownIds, tagById } from './tags';
import { catalogueWords, wordsOf } from './tagFind';
import type { Rating, SourceRef, Work, Young } from './types';

const ORDER: readonly Rating[] = ['safe', 'suggestive', 'erotica', 'explicit'];
export const higher = (a: Rating | undefined, b: Rating | undefined): Rating | undefined => (!a ? b : !b ? a : ORDER.indexOf(a) >= ORDER.indexOf(b) ? a : b);
export const forAdults = (r: Rating | undefined): boolean => r === 'erotica' || r === 'explicit';

const ADULT_GENRE = /^(?:hentai|adults?|adult only|18\s?\+|\+\s?18|r-?18g?|nsfw|erotica|erotic|porn(?:o|ographic)?|smut|pwp|للكبار(?: فقط)?|(?:لل)?بالغين(?: فقط)?|بالغ|ايروتيكي?|ايروتيكيه|هنتاي|اباحي|اباحيه|\+?18|成人(?:向け?|指定|漫画|漫畫|コミック)?|成年(?:向け?|漫画|漫畫|コミック)|エロ(?:漫画|マンガ)?|성인(?:용|물|만화|웹툰)?|19금|dewasa|(?:truyen )?nguoi lon|18 ?tuoi\+?)$/;
const LABEL = /^\s*(?:content |age )?rating\s*[:：]\s*/i;
const MARKED = /(?<!\d)(?:18|19)\s?\+|\+\s?1[89](?!\d)|(?<![a-z])r-?18g?(?![a-z\d])|(?:18|19)\s?[禁금]/;
export function adultWord(w: string): boolean { let v = plain.get(w); if (v === undefined) { const f = fold(w); v = ADULT_GENRE.test(f) || MARKED.test(f); if (plain.size > 20_000) plain.clear(); plain.set(w, v); } return v; }
const plain = new Map<string, boolean>();
const SAID = /(?<![a-z\d])r-?18g?(?![a-z\d])|(?<![\p{L}\d+.~–-])(?:1[89]\+|\+18)(?!\d)|1[89][禁금]|成人(?:向け|指定|漫画)|للكبار فقط/u, marks = new Map<string, boolean>();
export function titleMarked(t: string): boolean {
  let v = marks.get(t); if (v === undefined) { v = SAID.test(fold(t)) || [...t.matchAll(/[[(（【<]\s*([^\])）】>]{2,24}?)\s*[\])）】>]/g)].some((m) => adultWord(m[1])); if (marks.size > 20_000) marks.clear(); marks.set(t, v); } return v;
}
export function ratingOfWords(words: readonly string[] | undefined): Rating | undefined {
  let out: Rating | undefined;
  for (const raw of words ?? []) {
    const w = raw.replace(LABEL, ''); if (adultWord(w)) out = higher(out, 'erotica');
    for (const id of tagById(w) ? [w] : wordsOf(w) ?? []) out = higher(out, id.startsWith('rating:') ? ORDER.find((r) => r === id.slice(7)) : tagById(id)?.rating);
  }
  return out;
}
export function ratingSaid(m: { rating?: string; genres?: readonly string[] }, warning?: string): Rating | undefined {
  const field = ({ everyone: 'safe', teen: 'suggestive', mature: warning === 'mixed' ? undefined : 'suggestive', adults: 'erotica' } as Record<string, Rating | undefined>)[m.rating ?? ''];
  let label: Rating | undefined; for (const raw of m.genres ?? []) for (const id of wordsOf(raw.replace(LABEL, '')) ?? []) if (id.startsWith('rating:')) label = higher(label, ORDER.find((r) => r === id.slice(7))); return higher(field, label);
}
export function sourceRating(m: { rating?: string; genres?: readonly string[] }, warning?: string): Rating | undefined {
  const told = ratingSaid(m, warning), all = higher(told, ratingOfWords(m.genres)); return warning === 'mixed' && !told && !forAdults(all) ? undefined : all;
}
export const adultGenres = (genres: readonly string[] | undefined): boolean => (genres ?? []).some((g) => adultWord(g.replace(LABEL, ''))) || forAdults(ratingOfWords(genres));
export const tagIds = (words: readonly string[] | undefined): string[] => [...new Set((words ?? []).flatMap((w) => (tagById(w) ? [w] : [...(wordsOf(w) ?? [])])).filter((id) => tagById(id)))];

const memo = new Map<string, Young | ''>();
export const readAgain = (): void => { memo.clear(); turn++; };
let turn = 0;
const strongest = (ids: readonly string[], v: Young | ''): Young | '' => { for (const id of ids) { const y = tagById(id)?.young; if (y === 'never') return y; if (y) v = y; } return v; };
function levelOf(word: string): Young | '' {
  let v = memo.get(word); if (v === undefined) { const says = decide(readName(word)); v = says === 'never' ? says : strongest([word, ...(catalogueWords(word) ?? [])], says); if (memo.size > 20_000) memo.clear(); memo.set(word, v); }
  return v || strongest(ownIds(word) ?? [], '');
}
export const olderOf = (a: Young | undefined, b: Young | undefined): Young | undefined => (a === 'never' || b === 'never' ? 'never' : a ?? b);
export function youngOf(words: Iterable<string>): Young | undefined { let out: Young | undefined; for (const w of words) { const y = levelOf(w); if (y === 'never') return y; if (y) out = y; } return out; }
export function youngNamed(names: Iterable<string>, tags: readonly string[] = []): Young | undefined {
  let b = 0; for (const n of names) b |= readName(n); if (!b) return undefined; let v = decide(b); if (v === 'never') return v;
  if (tags.length) { const ids = tagIds(tags); if (b & (STUDENT | LATER | UNIFORM) && ids.includes('school-life')) b |= SCHOOL; if (ids.includes('college')) b |= CAMPUS; v = decide(b); } return v || undefined;
}
const AGE = /(?<!\d)(?:1[0-7]|[1-9])(?:[\s-]?(?:years?|yrs?)[\s-]old\b|[\s-]?y\/?o\b|\s?歳(?!\s*(?:年上|年下|上|下|差|若|離))|\s?[岁歲](?!\s*(?:以上|差))|\s?살(?!\s*(?:연상|연하|차이|많|어린|위|아래))|\s?세(?!기|대|\s*(?:연상|연하|차이|이상)))|(?:عمره|عمرها|بعمر|تبلغ|يبلغ|سنها|سنه)[^\d]{0,14}(?:1[0-7]|[1-9])(?!\d)\s*(?:عام|سنه|سنوات|اعوام)|\bunder-?age\b|\bpre-?teens?\b|未成年|미성년|小学生|小學生|초등학생/u;
export const youngInText = (text: string): Young | undefined => (tasteIn(text) || AGE.test(fold(text)) ? 'cast' : undefined);

export type Rated = Partial<Pick<Work, 'adult' | 'rating' | 'tags' | 'young' | 'origin' | 'format' | 'longStrip' | 'doujinshi' | 'genres' | 'synopses' | 'ids'>> & { titles?: readonly { text: string; from?: string }[]; title?: string; sourceRefs?: readonly SourceRef[]; mixed?: boolean; key?: string };
export const ratingOf = (w: Rated): Rating | undefined => (forAdults(w.rating) ? w.rating : higher(w.rating, ratingOfWords(w.rating ? w.genres : [...(w.genres ?? []), ...(w.tags ?? [])])));
export const isAdult = (w: Rated): boolean => w.adult === true || forAdults(ratingOf(w)) || (!w.rating && [w.title, w.titles?.[0]?.text].some((t) => !!t && titleMarked(t)));
export const unsure = (w: Rated): boolean => !isAdult(w) && !w.rating && (w.mixed === true || (!!w.sourceRefs?.some((r) => r.mixed) && !w.sourceRefs.some((r) => !r.mixed && !r.adult)));
interface Read { of: readonly unknown[]; young?: Young | ''; never?: boolean; at?: number; out?: boolean }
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
export function never(w: Rated): boolean { const r = readOf(w); return (r.never ??= isAdult(w) ? !!youngIn(w) : unsure(w) && youngIn(w) === 'never'); }

const KEY = 'kt.manga.never', TOLD = 'kt.manga.never.told', MOST = 4000; let known: Set<string> | null = null, told = new Set<string>(), owed = false;
const numberOf = (text: string): string => { let a = 0x811c9dc5, b = 0x1b873593; for (const c of text) { const x = c.codePointAt(0)!; a = Math.imul(a ^ x, 0x01000193); b = Math.imul(b ^ x, 0x85ebca6b) ^ (b >>> 13); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
const addressesOf = (w: Rated): string[] => (w.sourceRefs ?? []).map((r) => `${r.sourceId}|${r.url}`);
const placesOf = (w: Rated): string[] => [...addressesOf(w), ...(w.ids?.al ? [`al:${w.ids.al}`] : []), ...(w.ids?.md ?? []).map((m) => `md:${m}`), ...(w.ids?.mb ? [`mb:${w.ids.mb}`] : []), ...(w.key ? [w.key.replace(/^src:/, '')] : [])];
let changes = 0;
export const barsKnown = (): number => changes;
function kept(key: string): string[] { let l: unknown; try { l = JSON.parse(localStorage.getItem(key) ?? '[]'); } catch { } return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : []; }
function list(): Set<string> { if (!known) { told = new Set(kept(TOLD)); known = new Set([...kept(KEY), ...told]); } return known; }
function write(): void { owed = false; try { localStorage.setItem(TOLD, JSON.stringify([...told].slice(-MOST))); localStorage.setItem(KEY, JSON.stringify([...known!].filter((n) => !told.has(n)).slice(-MOST))); } catch { } }
function remember(places: readonly string[], by?: Set<string>): boolean {
  const l = list(), all = places.map(numberOf), more = all.filter((n) => !l.has(n)), late = by ? all.filter((n) => !by.has(n)) : []; if (!more.length && !late.length) return false;
  for (const n of more) l.add(n); for (const n of late) by!.add(n); if (more.length) changes++; if (!owed) { owed = true; queueMicrotask(write); } return more.length > 0;
}
export const bar = (w: Rated): void => { list(); remember(placesOf(w), told); noTrace(w); };
export const noTrace = (w: Rated): void => forget?.(w);
export const onNoTrace = (f: (w: Rated) => void): void => { forget = f; }; let forget: ((w: Rated) => void) | undefined;
export function barred(w: Rated): boolean {
  const r = readOf(w), sure = never(w); if (r.at === changes) return sure || !!r.out;
  if (sure) { if (remember(addressesOf(w))) noTrace(w); } else r.out = list().size > 0 && (!w.rating || isAdult(w)) && placesOf(w).some((x) => known!.has(numberOf(x)));
  r.at = changes; return sure || !!r.out;
}
