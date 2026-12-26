import type { SourceList } from './chapters';
import { partsKnown } from './partPlace';
import { bar, barred, isAdult, tagIds, unsure, youngNamed, type Rated } from './rated';
import { allWords, type About } from './rating';
import type { Work } from './types';

const namesOf = (w: Rated): string[] => [...(w.titles ?? []).map((t) => t.text), ...(w.title ? [w.title] : []), ...(w.sourceRefs ?? []).flatMap((r) => (r.title ? [r.title] : []))];

function sayer(all: Rated, single: boolean): ((name: string | undefined) => boolean) | null {
  const adult = isAdult(all); if (!adult && !unsure(all)) return null; const one = single || all.format === 'oneshot' || all.doujinshi === true, names = one ? namesOf(all) : [], words = wordsOf(all);
  return chapterSayer(adult, one ? (n) => youngNamed([...names, n], words) : undefined);
}
const wordsOf = (all: Rated): string[] => [...(all.tags ?? []), ...(all.genres ?? [])];
export const wouldGo = (w: About, names: readonly string[]): boolean => { const says = sayer(allWords(w), names.length === 1); return !!says && names.some(says); };
export function chaptersShown<T>(w: About, rows: readonly T[], name: (row: T) => string | undefined, single = false): readonly T[] {
  if (!rows.length) return rows; const all = allWords(w); if (barred(all)) return []; const says = sayer(all, single); if (!says) return rows;
  const left = rows.filter((x) => !says(name(x))); if (left.length === rows.length) return rows; if (tagIds(wordsOf(all)).includes('anthology')) return left; bar(all); return [];
}
export function listsShown(w: About & Pick<Partial<Work>, 'parts'>, lists: readonly SourceList[]): readonly SourceList[] {
  const own = lists.some((l) => l.part) ? partsKnown({ titles: [], synopses: w.synopses ?? [], ...(w.parts ? { parts: w.parts } : {}) })?.parts.flatMap((p) => p.names) ?? [] : []; if (own.length && !chaptersShown(w, own, (x) => x).length) return [];
  const all = lists.flatMap((l) => l.chapters); const single = new Set(all.map((c) => c.number ?? c.name)).size === 1; const left = chaptersShown(w, all, (c) => c.name, single);
  if (left === all) return lists; const there = new Set(left); return lists.map((l) => ({ ...l, chapters: l.chapters.filter((c) => there.has(c)) })).filter((l) => l.chapters.length);
}
export const chapterShown = (w: About, name: string | undefined): boolean => !name || chaptersShown(w, [name], (x) => x).length > 0;
export function rowsShown<T>(rows: readonly T[], work: (row: T) => About | undefined, name: (row: T) => string | undefined): readonly T[] {
  const gone = new Set<T>(); for (const x of rows) { const w = work(x); if (w && !chapterShown(w, name(x))) gone.add(x); }
  return gone.size ? rows.filter((x) => { const w = work(x); return !gone.has(x) && !(w && barred(allWords(w))); }) : rows;
}
