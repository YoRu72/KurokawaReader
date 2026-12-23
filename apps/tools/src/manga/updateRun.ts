// The one check for new chapters the app has: started from the library, from the updates page or by the clock, it is the
// same one that runs, and every page shows its state. (updates.ts does the work; here it gets the engine, the library and
// the reader's choices.)
import { EngineError, mangaEngine, type EngineSource, type MangaEngine } from './engine';
import { libraryPort } from './library';
import { mayShow, sourcesAllowed } from './policy';
import { mangaPrefs, readingLangs } from './prefs';
import type { Work } from './types';
import { Updates, type UpdateDeps } from './updates';

const extra: Partial<UpdateDeps> = {};
/** What other parts add to it: who is told of what was found, works by people followed, facts asked for again. */
export function wireUpdates(d: Pick<Partial<UpdateDeps>, 'onFound' | 'refresh' | 'worksOf'>): void { Object.assign(extra, d); }

/** The engine, started; an error says why not. */
export async function engineReady(): Promise<MangaEngine> { const e = mangaEngine(); if (!e) throw new EngineError('no-engine', 'no engine here'); await e.start(); return e; }
/** The sources that can be asked and may be shown. */
export async function sourcesHere(): Promise<EngineSource[]> { return sourcesAllowed(await (await engineReady()).sources(), 'library'); }

let one: Updates | null = null;
export function mangaUpdates(): Updates {
  return (one ??= new Updates({
    engine: { chapters: async (id, url, signal) => (await engineReady()).chapters(id, url, signal) },
    library: libraryPort, sources: sourcesHere,
    langs: (e) => (e?.lang ? [e.lang, ...readingLangs().filter((l) => l !== e.lang)] : readingLangs()),
    order: () => mangaPrefs().sources, off: () => mangaPrefs().off, show: (w: Work) => mayShow({ ...w, mine: true }, 'library'), online: () => navigator.onLine !== false,
    onFound: (f) => extra.onFound?.(f), refresh: async (w, s) => extra.refresh?.(w, s), ...(extra.worksOf ? { worksOf: extra.worksOf } : {}),
  }));
}
