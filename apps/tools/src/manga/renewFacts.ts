// Names, covers, tags and states of the library's works asked for again after a check, where the reader wants it: a work
// that ended is seen to have ended, a better cover comes. Those a catalogue knows by its number go many in one question;
// a work only its extension knows is asked for there, along the way of the check (`fromSource`).
import type { MangaEngine } from './engine';
import { sourceFacts } from './facts';
import { factsOfWork } from './chapterFeed';
import { lasting } from './coverOf';
import type { EngineSource } from './engine';
import { keep, type Keep } from './keep';
import { fillWorks, fullWork, handLinks, libraryPort } from './library';
import { workOfRef } from './partPlace';
import { carried } from './policy';
import type { Work, WorkFacts } from './types';
import { buildWorks, type HandLinks } from './works';

const DAY = 864e5, EVERY_DAYS = 3; /** One that ended is asked about in every so many rounds only: each time another part of them. */ const ENDED = 30;
/** The work with what was just told of it, or null when that is another work, or nothing new. Its key, its places and the
 *  names it had stay. */
export function renewed(w: Work, facts: readonly WorkFacts[], hand: HandLinks = { same: [], apart: [] }): Work | null {
  if (!facts.length) return null; const own = factsOfWork(w), told = facts.map((f) => ({ ...f, full: true as const }));
  const r = buildWorks([...told.filter((f) => f.at !== own.at), { ...own, full: false }], hand), same = told.filter((f) => f.at === own.at || r.of.get(f.at) === r.of.get(own.at)); if (!same.length) return null;
  const x = buildWorks(same, hand).works[0]; if (!x) return null; const names = new Set(x.titles.map((t) => t.text)), refs = new Set(w.sourceRefs.map((y) => `${y.sourceId}|${y.url}`));
  const next: Work = { ...w, ...x, key: w.key, ids: { ...x.ids, ...w.ids }, titles: [...x.titles, ...w.titles.filter((t) => !names.has(t.text))], authors: x.authors.length ? x.authors : w.authors, synopses: x.synopses.length ? x.synopses : w.synopses, sourceRefs: [...w.sourceRefs, ...x.sourceRefs.filter((y) => !refs.has(`${y.sourceId}|${y.url}`))], editions: w.editions, cover: (x.cover && lasting(x.cover) ? x.cover : undefined) ?? w.cover };
  return carried(next, w);
}
/** (All that is kept of it, not only its card.) */
const base = async (w: Work): Promise<Work> => (await fullWork(w.key, { all: true })) ?? w;
export interface RenewDeps { al(ids: number[], signal?: AbortSignal): Promise<WorkFacts[]>; md(ids: string[], signal?: AbortSignal): Promise<WorkFacts[]>; keep?: Keep; now?: number; pace?: number; /** All of them, because he asked for it; told how far it is (0 to 1). */ all?: (done: number) => void; /** … and then the covers they have now too. */ covers?(works: Work[], signal: AbortSignal): Promise<unknown> }
const catalogues: RenewDeps = {
  al: async (ids, signal) => (await (await import('./alManga')).mangaByIds(ids, { prio: 2, signal })).map((x) => x.facts),
  md: async (ids, signal) => (await import('./mangadex')).mdByIds(ids, { prio: 2, signal }),
  covers: async (works, signal) => (await import('./coverOf')).renewCovers(works.map((work) => ({ key: work.key, work, lib: true })), signal),
};
/** Every work the catalogues know that still runs, at most every third day; those that ended about four times a year. How many cards changed; null: not yet due. */
export async function renewFacts(signal?: AbortSignal, o: Partial<RenewDeps> = {}): Promise<number | null> {
  const d: RenewDeps = { ...catalogues, ...o }, k = d.keep ?? keep(), now = d.now ?? Date.now(), at = await k.get<number>('factsAt'); if (!d.all && at && at <= now && now - at < EVERY_DAYS * DAY) return null;
  const round = Math.floor(now / (EVERY_DAYS * DAY)) % ENDED, turn = (w: Work): boolean => { let x = 0; for (let i = 0; i < w.key.length; i++) x = (x * 31 + w.key.charCodeAt(i)) >>> 0; return x % ENDED === round; };
  const all = libraryPort.all().map((e) => e.work).filter((w) => (w.ids.al || w.ids.md?.length) && (!!d.all || (w.status !== 'finished' && w.status !== 'cancelled') || turn(w))); const hand = handLinks(); let n = 0, answered = !all.length;
  for (let i = 0; i < all.length && !signal?.aborted; i += 50) {
    const part = all.slice(i, i + 50), by = new Map<string, WorkFacts>(); const take = (l: WorkFacts[]): void => { answered = true; for (const f of l) by.set(f.at, f); };
    // (One of them away: what the other knows still comes.)
    await Promise.all([d.al(part.flatMap((w) => (w.ids.al ? [w.ids.al] : [])), signal).then(take, () => undefined), d.md(part.flatMap((w) => (w.ids.al ? [] : w.ids.md ?? [])), signal).then(take, () => undefined)]);
    const list: { key: string; work: Work }[] = []; for (const w of part) { const f = [w.ids.al ? by.get(`al:${w.ids.al}`) : undefined, ...(w.ids.md ?? []).map((id) => by.get(`md:${id}`))].filter((x): x is WorkFacts => !!x); const next = f.length ? renewed(await base(w), f, hand) : null; if (next && libraryPort.get(w.key)) list.push({ key: w.key, work: next }); }
    if (list.length) { if (!fillWorks(list)) break; n += list.length; } if (d.all) await d.covers?.(part.flatMap((w) => libraryPort.get(w.key)?.work ?? []), signal ?? new AbortController().signal).catch(() => undefined); d.all?.(Math.min(1, (i + 50) / all.length)); await new Promise((r) => setTimeout(r, d.pace ?? 1200));
  }
  if (answered && !signal?.aborted) await k.set('factsAt', now); return n;
}
/** A work no catalogue knows: its own extension says what it says today. */
export async function fromSource(w: Work, engine: Pick<MangaEngine, 'details'>, sources: readonly EngineSource[], signal: AbortSignal): Promise<boolean> {
  if (w.ids.al || w.ids.md?.length) return false; const ref = w.sourceRefs.find((r) => sources.some((s) => s.id === r.sourceId && s.supported)), s = sources.find((x) => x.id === ref?.sourceId); if (!ref || !s) return false;
  const next = renewed(await base(w), [sourceFacts(await engine.details(s.id, ref.url, signal, workOfRef(ref)), s, { full: true })], handLinks()); return !!next && !!libraryPort.get(w.key) && fillWorks([{ key: w.key, work: next }]);
}
