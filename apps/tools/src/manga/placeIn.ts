// Where he is in each chapter of a work: noted for the chapter and not for the address it was read at (history.ts keeps
// page and count of every chapter), so that another extension's copy opens at the same page when it has about as many.
import { histKey, type HistWork } from './history';
import { keep, type Keep } from './keep';
import type { Reached } from './samePage';
import type { ChapterKey, Work } from './types';
import { keysOf } from './works';

/** Of every chapter that was begun and not finished. */
export async function placesIn(w: Work, k: Keep = keep()): Promise<Map<ChapterKey, Reached>> {
  const out = new Map<ChapterKey, Reached & { at: number }>(); for (const key of keysOf(w)) { const h = await k.get<HistWork>(histKey(key)).catch(() => undefined); for (const c of h?.c ?? []) if (!(c.d && c.p >= c.of - 1) && c.of > 1 && (out.get(c.k)?.at ?? 0) < c.at) out.set(c.k, { page: c.p, pages: c.of, releaseId: c.r, at: c.at, ...(c.o ? { off: c.o } : {}) }); } return out;
}
