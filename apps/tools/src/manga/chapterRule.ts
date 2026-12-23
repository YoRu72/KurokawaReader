// What the chapters of a work are called says of it what its own names say (rated.ts never). An extension may give a title
// in one language and the chapter's name in another, and of a one-shot often only the chapter has a name one can read. So
// everything that lists chapters asks here first: from a source, or kept (the history, the updates, the downloads, where
// reading stopped). tests/mangapolicy.cjs knows the makers of such lists and fails when a new one does not.
//   · A work of one chapter: its name is one more title.
//   · A longer one: each name is read by itself, and one is enough for the whole work to go. «Child» or «kid» alone are no
//     word on it there («If I Were a Kid» is a chapter of an office story).
//   · An anthology gathers works of many hands: the chapter goes, the book stays.
// On works that are not for adults such names mean nothing, as everywhere.
import type { SourceList } from './chapters';
import { decide, readName } from './childWords';
import { partsKnown } from './partPlace';
import { bar, barred, isAdult, tagIds, unsure, youngNamed, type Rated } from './rated';
import { allWords, type About } from './rating';
import type { Work, Young } from './types';

/** «Vol.3 Ch. 12»: nothing to read. (Most names are no more than that.) */
const BARE = /^(?:[\s\d.,:;!?#&+*~()[\]{}'"–—_/|-]|(?:vol(?:ume)?|v|ch(?:ap(?:ter|itre)?)?|c|cap(?:[ií]tulo)?|ep(?:isode|isodio)?|season|s|part|p|extra|end|final|omake|epilogue|prologue|oneshot|bab|chuong)(?![a-z]))*$/i;
/** (Not where they are part of a sure word: «school kids», «small child».) */
const LOOSE = /(?<!\p{L})(?<!(?:school|small|little|grade|elementary|under)[\s-]?)(?:kids?|child(?:ren)?|menin[ao]s?|niñ[ao]s?|enfants?|bambin[aoie]|kind(?:er)?|anak|çocuk(?:lar)?|дет(?:и|ей|ям)|реб[её]н(?:ок|ка))(?!\p{L})|子供|子ども|こども|孩子|아이|طفل|أطفال/giu;
const heard = new Map<string, Young | ''>();
function saidBy(name: string): Young | '' {
  if (BARE.test(name)) return ''; let v = heard.get(name); if (v !== undefined) return v; v = decide(readName(name)); if (v === 'cast' && name.search(LOOSE) >= 0) v = decide(readName(name.replace(LOOSE, ' ')));
  if (heard.size > 40_000) heard.clear(); heard.set(name, v); return v;
}
/** What a chapter's name says by itself. */
export const chapterSays = saidBy;
const namesOf = (w: Rated): string[] => [...(w.titles ?? []).map((t) => t.text), ...(w.title ? [w.title] : []), ...(w.sourceRefs ?? []).flatMap((r) => (r.title ? [r.title] : []))];

/** Which of these names say that the work is never shown; null: none can, whatever they are. */
function sayer(all: Rated, single: boolean): ((name: string | undefined) => boolean) | null {
  const adult = isAdult(all); if (!adult && !unsure(all)) return null; const one = single || all.format === 'oneshot' || all.doujinshi === true, names = one ? namesOf(all) : [], words = wordsOf(all);
  return (n) => { if (!n || BARE.test(n)) return false; const v = one ? youngNamed([...names, n], words) : saidBy(n); return v === 'never' || (adult && !!v); };
}
const wordsOf = (all: Rated): string[] => [...(all.tags ?? []), ...(all.genres ?? [])];
/** Whether chapters of these names would make it one that is never shown (an entry not joined with it yet: nothing is
 *  remembered of the work). */
export const wouldGo = (w: About, names: readonly string[]): boolean => { const says = sayer(allWords(w), names.length === 1); return !!says && names.some(says); };
/** The chapters of a work as they may be there: all of them, the very list that was given; none, and then the work itself is
 *  gone from every list; or, of an anthology, those that are left. `single`: there is no other chapter. */
export function chaptersShown<T>(w: About, rows: readonly T[], name: (row: T) => string | undefined, single = false): readonly T[] {
  if (!rows.length) return rows; const all = allWords(w); if (barred(all)) return []; const says = sayer(all, single); if (!says) return rows;
  const left = rows.filter((x) => !says(name(x))); if (left.length === rows.length) return rows; if (tagIds(wordsOf(all)).includes('anthology')) return left; bar(all); return [];
}
/** The same for what sources answered, before the lists are laid beside each other. (A part of a work goes by the name its
 *  catalogue has for it, whatever the uploads are called: partPlace.ts. That one is read too.) */
export function listsShown(w: About & Pick<Partial<Work>, 'parts'>, lists: readonly SourceList[]): readonly SourceList[] {
  const own = lists.some((l) => l.part) ? partsKnown({ titles: [], synopses: w.synopses ?? [], ...(w.parts ? { parts: w.parts } : {}) })?.parts.flatMap((p) => p.names) ?? [] : []; if (own.length && !chaptersShown(w, own, (x) => x).length) return [];
  const all = lists.flatMap((l) => l.chapters); const single = new Set(all.map((c) => c.number ?? c.name)).size === 1; const left = chaptersShown(w, all, (c) => c.name, single);
  if (left === all) return lists; const there = new Set(left); return lists.map((l) => ({ ...l, chapters: l.chapters.filter((c) => there.has(c)) })).filter((l) => l.chapters.length);
}
/** Whether a kept row that names one chapter may be there. */
export const chapterShown = (w: About, name: string | undefined): boolean => !name || chaptersShown(w, [name], (x) => x).length > 0;
/** Rows that each belong to a work (the updates, the downloads): looked at whole first, since the last of them may say of
 *  the work what the first does not. */
export function rowsShown<T>(rows: readonly T[], work: (row: T) => About | undefined, name: (row: T) => string | undefined): readonly T[] {
  const gone = new Set<T>(); for (const x of rows) { const w = work(x); if (w && !chapterShown(w, name(x))) gone.add(x); }
  return gone.size ? rows.filter((x) => { const w = work(x); return !gone.has(x) && !(w && barred(allWords(w))); }) : rows;
}
