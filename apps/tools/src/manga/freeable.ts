// Manga's side of «Free up space»: what each work holds on this device, which of it was read, and which read chapters a
// sweep leaves alone — one with a bookmark, and one that no extension has any more, as far as they were asked lately. (One
// chosen by itself always goes: Undo is there.)
import type { StageItem } from '../downloads/stageItems';
import type { EngineSource } from './engine';
import type { MangaJob } from './jobsNative';
import { stillListed } from './lastPlaces';
import type { Work } from './types';

export interface HeldWork { key: string; title: string; items: StageItem[]; bytes: number; read: StageItem[]; readBytes: number }
export const bytesOf = (xs: readonly Pick<StageItem, 'bytes'>[]): number => xs.reduce((n, x) => n + (x.bytes ?? 0), 0);
/** The chapters that are whole on the device, by work, the largest first; a work's in the order they are read. */
export function heldWorks(items: readonly StageItem[]): HeldWork[] {
  const by = new Map<string, StageItem[]>(); for (const x of items) if (x.stage === 'ready') { const l = by.get(x.group); if (l) l.push(x); else by.set(x.group, [x]); }
  return [...by].map(([key, l]): HeldWork => { const read = l.filter((x) => x.seen); return { key, title: l[0].title, items: [...l].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)), bytes: bytesOf(l), read, readBytes: bytesOf(read) }; }).sort((a, b) => b.bytes - a.bytes || (a.key < b.key ? -1 : 1));
}
/** Of these chapters of one work, those that a sweep leaves. */
export async function staying(w: Pick<Work, 'key' | 'ids' | 'sourceRefs'> & Partial<Work>, jobs: readonly MangaJob[], sources?: Promise<EngineSource[] | null>): Promise<string[]> {
  const [{ listsNow }, { infoOf }] = await Promise.all([import('./chapterFeed'), import('./known')]); const marks = new Set((await infoOf(w.key)).marks ?? []), lists = await listsNow(w, sources);
  const free = jobs.filter((j) => !marks.has(j.chapterKey) && !marks.has(j.chapterKey.replace(/#\d+$/, ''))), go = new Set(lists.length ? await stillListed(free, lists, w) : free); return jobs.filter((j) => !go.has(j)).map((j) => j.id);
}
