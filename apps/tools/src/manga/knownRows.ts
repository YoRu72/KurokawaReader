// The chapters of a work as the catalogues count them, for its page while no extension has given any: by the outline of
// volumes, else by how many there are. Rows like any other, but with nobody behind them yet (`guess`): opened, looked into
// or downloaded, the chapter is looked for first.
import { buildChapters, type ChapterTable, type Outline } from './chapters';
import { inParts } from './partPlace';
import type { Work } from './types';

const MOST = 5000;
export function knownRows(w: Pick<Work, 'format' | 'chapters' | 'resetsPerVolume' | 'sourceRefs'>, outline?: Outline): ChapterTable | null {
  if (w.format === 'oneshot' || inParts(w)) return null; const told = (outline ?? []).map((v) => ({ ...v, chapters: v.chapters.filter((c) => c !== '' && Number.isFinite(Number(c))) })).filter((v) => v.chapters.length);
  // (Where every volume begins at one again, how many there are says nothing of their numbers.)
  const have = new Set(told.flatMap((v) => v.chapters.map((c) => Math.floor(Number(c))))), rest = w.resetsPerVolume ? [] : Array.from({ length: Math.min(MOST, w.chapters ?? 0) }, (_, i) => i + 1).filter((n) => !have.has(n)).map(String);
  if (have.size + rest.length < 2) return null; return { ...buildChapters({ lists: [], outline: rest.length ? [...told, { volume: 'none', chapters: rest }] : told, resets: w.resetsPerVolume, skeleton: true }), guess: true };
}
