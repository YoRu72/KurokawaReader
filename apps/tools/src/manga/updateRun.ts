// The one check for new chapters the app has: started from the library, from the updates page or by the clock, it is the
// same one that runs, and every page shows its state. (updates.ts does the work; here it gets the engine, the library and
// the reader's choices.)
import { EngineError, mangaEngine, type EngineSource, type MangaEngine } from './engine';
import { categories, libraryPort } from './library';
import { mayShow, sourcesAllowed } from './policy';
import { mangaPrefs, readingLangs } from './prefs';
import type { Work } from './types';
import { due, updatePrefs, Updates, type Conditions, type Found, type UpdateDeps } from './updates';

const extra: Partial<UpdateDeps> = {};
/** What other parts add to it: who is told of what was found, works by people followed, facts asked for again. */
export function wireUpdates(d: Pick<Partial<UpdateDeps>, 'onFound' | 'refresh' | 'worksOf'>): void { Object.assign(extra, d); }

/** The engine, started; an error says why not. */
export async function engineReady(): Promise<MangaEngine> { const e = mangaEngine(); if (!e) throw new EngineError('no-engine', 'no engine here'); await e.start(); return e; }
/** The sources that can be asked and may be shown. */
export async function sourcesHere(): Promise<EngineSource[]> { return sourcesAllowed(await (await engineReady()).sources(), 'library'); }

let one: Updates | null = null; const found: Found[] = [];
export function mangaUpdates(): Updates {
  if (one) return one; one = new Updates({
    engine: { chapters: async (id, url, signal) => (await engineReady()).chapters(id, url, signal) },
    library: libraryPort, sources: sourcesHere,
    langs: (e) => (e?.lang ? [e.lang, ...readingLangs().filter((l) => l !== e.lang)] : readingLangs()),
    cats: () => categories({ all: true }).map((c) => c.id), order: () => mangaPrefs().sources, off: () => mangaPrefs().off, show: (w: Work) => mayShow({ ...w, mine: true }, 'library'), online: () => navigator.onLine !== false,
    onFound: (f) => { found.push(f); extra.onFound?.(f); }, refresh: async (w, s) => (extra.refresh ? extra.refresh(w, s) : (await import('./renewFacts')).fromSource(w, await engineReady(), await sourcesHere(), s)), worksOf: async (p, s) => (extra.worksOf ?? (await import('./people')).worksOf)(p, s),
  });
  // (When it is over, or stopped: what it found is told, and the works' own facts are asked for again.)
  let went = false; one.on(() => { if (one!.running) { went = true; return; } if (!went) return; went = false; const list = found.splice(0); void import('../views/manga/updateNotice').then((m) => m.tellNew(list)).catch(() => undefined); if (updatePrefs.get().facts && navigator.onLine !== false) void import('./renewFacts').then((m) => m.renewFacts()).catch(() => undefined); });
  return one;
}

/* ---------- by itself ---------- */
type Net = { type?: string; saveData?: boolean; metered?: boolean };
async function asThingsAre(): Promise<Conditions> {
  const c = (navigator as unknown as { connection?: Net }).connection, metered = !!(c && (c.metered || c.saveData || c.type === 'cellular'));
  const b = await (navigator as Navigator & { getBattery?(): Promise<{ charging: boolean }> }).getBattery?.().catch(() => undefined);
  // (A computer often cannot say how it is connected: then by a cable or by Wi-Fi.)
  return { online: navigator.onLine !== false, wifi: c?.type ? c.type === 'wifi' || c.type === 'ethernet' : !metered, metered, charging: b ? b.charging : true };
}
/** Looks for new chapters when it is time and things are as the reader wants them; one cut short goes on. False: not now. */
export async function checkIfDue(): Promise<boolean> {
  const u = mangaUpdates(), p = updatePrefs.get(); if (!p.every || u.running || !mangaEngine() || !libraryPort.all().length) return false;
  const last = await u.last(), cut = u.canResume() && last?.stopped !== 'user', now = Date.now(); if (due(p, cut ? undefined : last?.at, now, await asThingsAre()) !== 'now' || u.running) return false;
  await (cut ? u.resume() : u.start({ by: 'auto' })); return true;
}
let clock = 0;
/** From now on, as long as the app is open. (Nothing wakes the app for it when it is closed.) */
export function checkByItself(): void { if (clock) return; const look = (): void => { void checkIfDue().catch(() => undefined); }; window.setTimeout(look, 20_000); clock = window.setInterval(look, 15 * 60_000); }
