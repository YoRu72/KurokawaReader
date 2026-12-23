// Whether a work is what was asked for. Every catalogue and source that answers is a voice: what it says of the work, and
// what it was told and keeps («only finished ones»). A question has three answers here — yes, no, not known — and what is
// not known never drops a work: it goes last (askAll.ts). In order of weight: what a voice says; what a catalogue would
// have said, had it been so; what the voice was told. No screens and no network here.
import { fold } from '../util/arNorm';
import { LANGS_OF, typeOfLang, type HomeType, type TypeId } from './kinds';
import { langMatch, langTag } from './lang';
import { AUDIENCES, RATINGS, type Audience, type Held, type MangaQuery, type QueryPerson, type Rating } from './query';
import { tagById } from './tags';
import { normTitle, sameAuthors } from './titles';
import type { Lang, Work, WorkFacts } from './types';

export interface Voice {
  facts: WorkFacts;
  /** Where it stood in that voice's list, over all its pages, from 0. */
  rank: number;
  /** Tags it gives the work (tags.ts ids, audiences too). */
  has: readonly string[];
  /** Whether it would have said this tag, had the work it: then the work has it not. */
  tells?: (id: string) => boolean;
  /** What its age rating can be: one, or two when the voice only knows «for adults» or «not». */
  ratings?: readonly Rating[];
  readIn?: readonly Lang[]; writers?: readonly string[]; artists?: readonly string[]; magazines?: readonly string[]; groups?: readonly string[];
  score?: number; status?: Work['status'];
  /** A sign, not a proof, of where it is from: enough to leave it out, never enough for «from Korea» wanted. */
  hint?: Lang;
  /** Conditions (their ids) this voice was asked with and keeps. */
  met?: ReadonlySet<string>;
  /** Conditions it was only asked for in words: somebody has to say that they hold, or the work goes. */
  needs?: ReadonlySet<string>;
}
export interface Evidence {
  has: ReadonlySet<string>; lacks(id: string): boolean; ratings?: readonly Rating[]; adult?: boolean; origin?: Lang; longStrip?: boolean; format?: Work['format']; status?: Work['status']; year?: number; chapters?: number; score?: number;
  readIn: readonly Lang[]; writers: readonly string[]; artists: readonly string[]; people: readonly string[]; magazines: readonly string[]; groups: readonly string[]; titles: readonly string[]; hint?: Lang; met: ReadonlySet<string>; inLibrary?: boolean;
}
export interface Condition { id: string; /** Left out for good, not in this search: nobody knowing it is no reason to doubt the work. */ quiet?: boolean; /** Of the wanted kind: a source that cannot be told it has nothing to give without words to look for. */ narrows: boolean; ask(e: Evidence): boolean | undefined }

const CATALOGUE = (v: Voice): boolean => ['al', 'md', 'mb'].includes(v.facts.from);
const PLACE = (v: Voice): number => ['al', 'md', 'mb'].indexOf(v.facts.from) + 1 || 9;
const uniq = <T>(l: Iterable<T>): T[] => [...new Set(l)];

/** What all voices together say of one work. */
export function evidenceOf(voices: readonly Voice[]): Evidence {
  const vs = [...voices].sort((a, b) => PLACE(a) - PLACE(b) || (a.facts.at < b.facts.at ? -1 : 1)); const first = <T>(of: (v: Voice) => T | undefined): T | undefined => { for (const v of vs) { const x = of(v); if (x !== undefined) return x; } return undefined; };
  const has = new Set(vs.flatMap((v) => (v.facts.doujinshi ? [...v.has, 'doujinshi'] : v.has))); const cats = vs.filter(CATALOGUE), said = cats.length ? cats : vs;
  // (Two voices that rate it: what both allow; when they do not agree, the stricter one.)
  let ratings: readonly Rating[] | undefined;
  for (const v of vs) if (v.ratings?.length) { if (!ratings) ratings = v.ratings; else { const both: Rating[] = ratings.filter((r) => v.ratings!.includes(r)); ratings = both.length ? both : [RATINGS[Math.max(...[...ratings, ...v.ratings].map((r) => RATINGS.indexOf(r)))]]; } }
  const adult = vs.some((v) => v.facts.adult) || (vs.some((v) => v.facts.adultSite) && !cats.some((v) => v.facts.adult === false)) ? true : ratings ? ratings.every((r) => r === 'erotica' || r === 'explicit') : cats.some((v) => v.facts.adult === false) ? false : undefined;
  // (A tag that only works of a higher rating carry is not on one that is safe.)
  const top = ratings ? Math.max(...ratings.map((r) => RATINGS.indexOf(r))) : undefined;
  const lacks = (id: string): boolean => { if (has.has(id)) return false; const r = tagById(id)?.rating; if (r && top !== undefined && top < RATINGS.indexOf(r)) return true; return vs.some((v) => v.tells?.(id)); };
  const met = new Set<string>(); for (const v of vs) for (const id of v.met ?? []) met.add(id);
  return {
    has, lacks, ratings, adult, origin: first((v) => v.facts.origin), longStrip: vs.some((v) => v.facts.longStrip) ? !cats.some((v) => v.facts.origin === 'ja') : cats.some((v) => v.facts.from !== 'mb') ? false : undefined, format: first((v) => v.facts.format), status: first((v) => v.status ?? v.facts.status), year: first((v) => v.facts.year),
    // (A catalogue that counts the chapters of running works knows more than one that waits for the end.)
    chapters: first((v) => v.facts.chapters), score: first((v) => v.score ?? v.facts.score), readIn: uniq(vs.flatMap((v) => v.readIn ?? [])), writers: uniq(vs.flatMap((v) => v.writers ?? [])), artists: uniq(vs.flatMap((v) => v.artists ?? [])),
    people: uniq(said.concat(vs).flatMap((v) => [...v.facts.authors, ...(v.facts.authorsAlt ?? [])])), magazines: uniq(vs.flatMap((v) => v.magazines ?? [])), groups: uniq(vs.flatMap((v) => v.groups ?? [])), titles: uniq(vs.flatMap((v) => v.facts.titles.map((t) => t.text))), hint: first((v) => v.hint), met,
  };
}

/* ---------- the parts of a question ---------- */
const root = (l: Lang): string => langTag(l).split('-')[0];
const isType = (e: Evidence, t: TypeId): boolean | undefined => { if (t === 'webtoon') return tag(e, 'long-strip'); const of = typeOfLang(e.origin); return of && of === t; };
const anyOf = (l: (boolean | undefined)[]): boolean | undefined => (l.some((x) => x === true) ? true : l.every((x) => x === false) ? false : undefined);
const not = (x: boolean | undefined): boolean | undefined => (x === undefined ? undefined : !x);
// (A long strip shows in other ways too: Korean series are, by a catalogue that has no word for it.)
const tag = (e: Evidence, id: string): boolean | undefined => (e.has.has(id) ? true : id === 'long-strip' ? e.longStrip ?? (e.origin === 'ja' || e.lacks(id) ? false : undefined) : e.lacks(id) ? false : undefined);
const without = (e: Evidence, id: string): boolean | undefined => not(tag(e, id) ?? (id === 'long-strip' && e.hint === 'ko' ? true : undefined));
/** For whom it is; `none`: a catalogue that would say so says nothing, and nobody else says it. */
const forWhom = (e: Evidence, a: Audience): boolean | undefined => (a !== 'none' ? tag(e, a) : AUDIENCES.some((x) => x !== 'none' && e.has.has(x)) ? false : e.has.has('none') || undefined);
const among = (n: number | undefined, [a, b]: readonly [number | null, number | null]): boolean | undefined => (n === undefined ? undefined : (a === null || n >= a) && (b === null || n <= b));
const named = (list: readonly string[], name: string): boolean | undefined => { const k = fold(name).replace(/\s+/g, ' ').trim(); if (!list.length) return undefined; return list.some((x) => { const y = fold(x).replace(/\s+/g, ' ').trim(); return y === k || ` ${y} `.includes(` ${k} `); }); };
/** Whether one of these names is that person: names only, in any order and spelling (titles.ts). */
export const isBy = (names: readonly string[], p: Pick<QueryPerson, 'name'>, also: readonly string[] = []): boolean | undefined => { if (!names.length) return undefined; const s = sameAuthors([p.name, ...also], names); return s === 'same' ? true : s === 'other' ? false : undefined; };
/** Whether the words are in one of the titles. */
export function saysText(titles: readonly string[], text: string): boolean {
  const k = normTitle(text); if (!k) return true; const words = fold(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return titles.some((t) => { const n = normTitle(t); if (n.includes(k)) return true; const f = ` ${fold(t).replace(/[^\p{L}\p{N}]+/gu, ' ')} `; return words.length > 0 && words.every((w) => f.includes(` ${w}`)); });
}

export const personId = (p: QueryPerson): string => `${p.want === 1 ? '+' : '-'}by:${p.role}:${fold(p.name)}`;
/** What has to hold for a result, one by one. `asked`: the search as it was typed, before what is left out for good was put
 *  into it. `also`: how else somebody is written (the book of names). */
export function conditionsOf(h: Held, asked: MangaQuery = h.query, also: (p: QueryPerson) => readonly string[] = () => []): Condition[] {
  const q = h.query, out: Condition[] = []; const quiet = (id: string): boolean => id.startsWith('-tag:') && !(asked.tags[id.slice(5)] === -1 || asked.audience[id.slice(5) as Audience] === -1);
  const add = (id: string, narrows: boolean, ask: Condition['ask']): void => { if (!out.some((c) => c.id === id)) out.push({ id, narrows, ask, ...(quiet(id) ? { quiet: true } : {}) }); };
  const split = <K extends string>(r: Partial<Record<K, 1 | -1>>): [K[], K[]] => { const e = Object.entries(r) as [K, 1 | -1][]; return [e.filter((x) => x[1] === 1).map((x) => x[0]).sort(), e.filter((x) => x[1] === -1).map((x) => x[0]).sort()]; };
  if (q.text.trim()) add('text', false, (e) => (saysText(e.titles, q.text) ? true : undefined));
  const [yes, no] = split(q.tags); const lasting = h.tags.filter((id) => !no.includes(id) && !AUDIENCES.includes(id as Audience));
  // (Being told a tag is as good as saying it: the source lists the work under it.)
  if (q.yesMode === 'any' && yes.length > 1) add('+tags', true, (e) => (e.met.has('+tags') ? true : anyOf(yes.map((id) => tag(e, id))))); else for (const id of yes) add(`+tag:${id}`, true, (e) => (e.met.has(`+tag:${id}`) ? true : tag(e, id)));
  if (q.noMode === 'all' && no.length > 1) add('-tags', false, (e) => { const all = no.map((id) => tag(e, id)); return all.every((x) => x === true) ? false : all.some((x) => x === false) ? true : undefined; }); else for (const id of no) add(`-tag:${id}`, false, (e) => without(e, id));
  for (const id of lasting) add(`-tag:${id}`, false, (e) => without(e, id));
  const novel = q.tags.novel === 1; add('novel', false, (e) => (novel ? true : e.format !== 'novel'));
  const [types, noTypes] = split(q.types); if (types.length) add('+type', true, (e) => anyOf(types.map((t) => isType(e, t))));
  for (const t of noTypes) add(`-type:${t}`, false, (e) => { const is = isType(e, t); return is === undefined && e.hint && LANGS_OF[t as HomeType]?.includes(e.hint) ? false : not(is); });
  const [from, notFrom] = split(q.origin); if (from.length) add('+origin', true, (e) => (e.origin ? from.some((l) => root(l) === root(e.origin!)) : undefined));
  for (const l of notFrom) add(`-origin:${l}`, false, (e) => (e.origin ? root(l) !== root(e.origin) : e.hint && root(l) === e.hint ? false : undefined));
  const [aud, noAud] = split(q.audience); if (aud.length) add('+audience', true, (e) => anyOf(aud.map((a) => forWhom(e, a)))); for (const a of uniq([...noAud, ...h.tags.filter((x): x is Audience => AUDIENCES.includes(x as Audience))])) if (q.audience[a] !== 1) add(`-tag:${a}`, false, (e) => not(forWhom(e, a)));
  if (q.status.length) add('status', true, (e) => (e.status ? q.status.includes(e.status) : undefined));
  if (q.ratings.length) add('rating', true, (e) => (e.ratings ? (e.ratings.every((r) => q.ratings.includes(r)) ? true : e.ratings.some((r) => q.ratings.includes(r)) ? undefined : false) : undefined));
  if (q.chapters && (q.chapters[0] !== null || q.chapters[1] !== null)) { const r = q.chapters; add('chapters', true, (e) => among(e.chapters, r)); }
  if (q.years && (q.years[0] !== null || q.years[1] !== null)) { const r = q.years; add('years', true, (e) => among(e.year, r)); }
  if (q.score) { const n = q.score; add('score', true, (e) => (e.score === undefined ? undefined : e.score >= n)); }
  if (q.added) add('added', true, () => undefined); // (Only who was told it and kept it knows.)
  if (q.readIn.length) add('readIn', true, (e) => (e.readIn.some((l) => q.readIn.some((w) => langMatch(l, w))) ? true : undefined));
  for (const p of q.people) {
    const more = also(p), is = (e: Evidence): boolean | undefined => { const own = p.role === 'author' ? e.writers : p.role === 'artist' ? e.artists : []; if (own.length) { const x = isBy(own, p, more); if (x !== undefined) return x; } return isBy([...e.people, ...(p.role === 'any' ? [...e.writers, ...e.artists] : [])], p, more); };
    add(personId(p), p.want === 1, p.want === 1 ? is : (e) => not(is(e)));
  }
  for (const [n, v] of Object.entries(q.magazines)) add(`${v === 1 ? '+' : '-'}mag:${fold(n)}`, v === 1, (e) => {
    // (The catalogues name publishers, hardly ever the magazine: not being named there says nothing.)
    const x = named(e.magazines, n) || undefined; return v === 1 ? x : not(x); });
  for (const [n, v] of [...Object.entries(q.groups), ...h.groups.filter((g) => q.groups[g] === undefined).map((g) => [g, -1] as const)]) add(`${v === 1 ? '+' : '-'}group:${fold(n)}`, v === 1, (e) => (v === 1 && named(e.groups, n)) || undefined);
  if (q.inLibrary) { const want = q.inLibrary === 1; add('library', false, (e) => !!e.inLibrary === want); }
  return out;
}
/** Does it fit? `open`: the conditions nobody could answer. A magazine or a translators' group that is left out is no
 *  reason to doubt a work — hardly anybody says them, and others may have translated it too — so it is never open. */
export function judge(conditions: readonly Condition[], e: Evidence): { fits: 'yes' | 'no' | 'unknown'; open: string[] } {
  const open: string[] = [];
  for (const c of conditions) { const a = c.ask(e) ?? (e.met.has(c.id) ? true : undefined); if (a === false) return { fits: 'no', open: [] }; if (a === undefined && !c.quiet && !/^-(?:group|mag):/.test(c.id)) open.push(c.id); }
  return { fits: open.length ? 'unknown' : 'yes', open };
}
