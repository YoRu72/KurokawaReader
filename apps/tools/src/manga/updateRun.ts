// The one check for new chapters the app has: started from the library, from the updates page or by the clock, it is the
// same one that runs, and every page shows its state. (updates.ts does the work; here it gets the engine, the library and
// the reader's choices.)
import type { Check, Ran } from '../check/clock';
import { poke, register } from '../check/clock';
import { toGet, toTell, type DueRow } from './bell';
import { EngineError, mangaEngine, type EngineLook, type EngineSource, type EngineWork, type MangaEngine } from './engine';
import { isRead, knownOf, marksIn } from './known';
import { keep } from './keep';
import { addEntries, categories, fullWork, handLinks, libraryPort } from './library';
import { mdLast } from './mangadex';
import { numbers } from './pace';
import { workOfRef } from './partPlace';
import { mayShow, sourcesAllowed } from './policy';
import { mangaPrefs, readingLangs } from './prefs';
import { isPhone } from '../player/prefs';
import { pace, resting, siteOfSource } from './sourceHealth';
import type { Work } from './types';
import { dueKey, dues, updatePrefs, Updates, type Due, type Found, type LogRow, type UpdateDeps } from './updates';

const extra: Partial<UpdateDeps> = {};
/** What other parts add to it: who is told of what was found, works by people followed, facts asked for again. */
export function wireUpdates(d: Pick<Partial<UpdateDeps>, 'onFound' | 'refresh' | 'worksOf'>): void { Object.assign(extra, d); }

/** The engine, started; an error says why not. */
export async function engineReady(): Promise<MangaEngine> { const e = mangaEngine(); if (!e) throw new EngineError('no-engine', 'no engine here'); await e.start(); return e; }
/** The sources that can be asked and may be shown. */
export async function sourcesHere(): Promise<EngineSource[]> { return sourcesAllowed(await (await engineReady()).sources(), 'library'); }

/** The questions of a round stand behind everything else in the one line there is; those of a tap are asked even of a site at rest. */
const asker = async (tap: boolean): Promise<MangaEngine> => { await engineReady(); return mangaEngine('later', tap ? { kind: 'updates', tap: true, fresh: true } : { kind: 'updates' })!; };

const moved = async (e: MangaEngine, id: string, url: string, known: string, signal?: AbortSignal, work?: EngineWork): Promise<EngineLook> => (e.moved ? e.moved(id, url, known, signal, work) : { items: await e.chapters(id, url, signal, work) });
/** A chapter is open. (That a finger scrolls is the conductor's to mind.) */
const reading = (): boolean => typeof document !== 'undefined' && !!document.querySelector('.mr-root');

/** The catalogue that answers for many works in one question: its site, and its name for the work at an address there. */
export const MANY = { site: 'mangadex.org', id: (url: string): string | undefined => /\/(?:manga|title)\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/i.exec(url)?.[1]?.toLowerCase() };
let one: Updates | null = null;
export function mangaUpdates(): Updates {
  if (one) return one; one = new Updates({
    engine: { chapters: async (id, url, signal, work) => (await asker(false)).chapters(id, url, signal, work), moved: async (id, url, known, signal, work) => moved(await asker(false), id, url, known, signal, work), newest: async (id, page, signal) => { const e = await asker(false); return (e.newest ?? e.latest)(id, page, signal); } },
    tapped: { chapters: async (id, url, signal, work) => (await asker(true)).chapters(id, url, signal, work), moved: async (id, url, known, signal, work) => moved(await asker(true), id, url, known, signal, work) }, reading,
    many: { ...MANY, ask: (ids, signal) => mdLast(ids, { signal, prio: 2 }) },
    site: siteOfSource, resting: (s) => resting(s, Date.now(), 'work'), pace, phone: isPhone, perDay: () => numbers({ phone: isPhone() }).day.checks,
    library: libraryPort, sources: sourcesHere, keepEntries: (key, refs) => void addEntries(key, refs), keepLists: (key, heard, at) => void Promise.all([import('./listStore'), sourcesHere()]).then(([m, all]) => m.hearLists(key, heard, (id) => { const s = all.find((x) => x.id === id); return s && m.slim(s); }, at)).catch(() => undefined),
    weigh: async (w, ref, signal) => { const s = (await sourcesHere()).find((x) => x.id === ref.sourceId); return s ? (await import('./chapterFeed')).weighPlace((await fullWork(w.key, { all: true })) ?? w, ref, s, async () => (await asker(false)).details(ref.sourceId, ref.url, signal, workOfRef(ref))) : null; },
    newParts: async (w, id, signal) => { const e = await asker(false), s = (await sourcesHere()).find((x) => x.id === id); return s ? (await import('./partNews')).newParts(w, s, async (name) => (await e.search(id, name, 1, undefined, signal)).items, handLinks()) : []; },
    langs: (e) => (e?.lang ? [e.lang, ...readingLangs().filter((l) => l !== e.lang)] : readingLangs()),
    cats: () => categories({ all: true }).map((c) => c.id), order: () => mangaPrefs().sources, off: () => mangaPrefs().off, show: (w: Work) => mayShow({ ...w, mine: true }, 'library'), online: () => navigator.onLine !== false,
    ...(extra.onFound ? { onFound: (f: Found) => extra.onFound?.(f) } : {}), refresh: async (w, s) => (extra.refresh ? extra.refresh(w, s) : (await import('./renewFacts')).fromSource(w, await engineReady(), await sourcesHere(), s)), worksOf: async (p, s) => (extra.worksOf ?? (await import('./people')).worksOf)(p, s),
  });
  // (When it is over, or stopped: what it found is told, and the works' own facts are asked for again.)
  let went = false; one.on(() => { if (one!.running) { went = true; return; } if (!went) return; went = false; void tellDue(); if (updatePrefs.get().facts && navigator.onLine !== false) void import('./renewFacts').then((m) => m.renewFacts()).catch(() => undefined); });
  return one;
}

/* ---------- what is found and not told yet ---------- */
/** What is to be told now, a work at a time: what was read meanwhile, or may not be told, is not in it. */
export async function untold(): Promise<{ found: Found[]; /** It was told: never again. */ done: () => Promise<void> }> {
  const k = keep(), all = await dues(k), found: Found[] = []; for (const [key, d] of all) {
    const e = libraryPort.get(key), work = e?.work ?? d.work; if (!work || !mayShow({ ...work, mine: true }, 'notify')) continue; let rows = d.rows;
    if (e && rows.length) { const marks = marksIn(e.readKeys), read = new Set((await knownOf(key, k)).filter((c) => isRead(c, marks)).map((c) => c.k)); rows = rows.filter((r) => !read.has(r.k)); } if (rows.length || d.wishes.length) found.push({ key, work, rows, told: d.wishes });
  }
  // (Found again while it was being told: that is for the next time.)
  return { found, done: async () => { for (const [key, d] of all) await k.change<Due>(dueKey(key), (now) => (now && now.at > d.at ? now : undefined)); } };
}
let telling: Promise<void> | null = null;
/** Told once, also when the app was closed between the finding and the telling. */
export function tellDue(): Promise<void> { return (telling ??= untold().then(async (u) => { if (u.found.length) { const of = (pick: (rows: readonly DueRow[]) => LogRow[]): Found[] => u.found.map((f) => ({ ...f, rows: pick(f.rows) })).filter((f) => f.rows.length || f.told.length); void import('./jobHabits').then((m) => m.foundNew(of(toGet))).catch(() => undefined); await (await import('../views/manga/updateNotice')).tellNew(of(toTell)); } await u.done(); }).catch((e) => console.warn('manga', e)).finally(() => { telling = null; })); }

/* ---------- by itself ---------- */
const HOUR = 36e5, GRACE = 3 * HOUR; let phone = false;
/** A phone looks for new chapters by itself, in its own time, while the app is closed (phoneRun.ts). */
export function phoneLooks(on: boolean): void { if (on !== phone) { phone = on; poke(); } }
const ran = (u: Updates): Ran => { const s = u.state!; return !s.stopped ? { ended: 'ok', found: s.chapters } : s.stopped === 'user' ? { ended: 'stopped' } : { ended: s.stopped === 'store' ? 'failed' : 'cut', why: s.stopped, found: s.chapters }; };
/** The round of new chapters as the clock knows it: when the reader said, only where he allows it. One cut short goes on
 *  where it was; one he stopped does not by itself. */
export const mangaCheck = (): Check => ({
  id: 'manga', own: true, every: () => (mangaEngine() && libraryPort.all().length ? updatePrefs.get().every * HOUR : 0), last: () => { const s = mangaUpdates().state; return s?.ended ?? s?.at ?? 0; }, grace: () => (phone ? GRACE : 0),
  needs: () => { const p = updatePrefs.get(); return { wifi: p.wifi, free: p.unmetered, charging: p.charging, battery: p.battery }; },
  async run({ by, signal }) {
    const u = mangaUpdates(); if (u.few) await u.few; if (signal.aborted) return { ended: 'stopped' }; if (by !== 'tap' && reading()) return { ended: 'cut', why: 'reading' }; const end = (): void => u.stop(signal.reason === 'stopped' ? 'user' : 'closed'); signal.addEventListener('abort', end);
    try { const last = await u.last(); await engineReady(); if (u.canResume() && (last?.stopped !== 'user' || by === 'tap')) await u.resume(); else await u.start({ by: by === 'tap' ? 'user' : 'auto' }); return ran(u); } finally { signal.removeEventListener('abort', end); }
  },
});
/** The lists of the repositories, once a day: what is newer of an extension there is used from then on. (The engine does the
 *  same when it starts; this is for an app that stays open.) One that cannot be had keeps the list of the day before. */
const reposCheck = (): Check => ({ id: 'repos', every: () => (mangaEngine() ? 24 * HOUR : 0), needs: () => ({ free: true }), async run() { const l = await (await engineReady()).repos(true), on = l.filter((r) => r.on); return on.length && on.every((r) => r.error) ? { ended: 'failed', why: 'source' } : { ended: 'ok' }; } });
let on = false;
/** From now on, as long as the app is open. (Nothing wakes the app for it when it is closed.) */
export function checkByItself(): void { if (on) { poke(); return; } on = true; void mangaUpdates().last().catch(() => undefined).then(() => { register(mangaCheck()); register(reposCheck()); void tellDue(); }); }
