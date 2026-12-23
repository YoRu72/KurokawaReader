// A show's extra information (episode titles and pictures, specials, ids, titles in other languages), from one record:
// what is kept is given at once — also past its date, also offline — and asked for again behind it when it is old, so a
// page never waits for these services twice and never waits at all once a show was seen. Whoever shows it says so with
// `onInfo` and is told when something newer came.
import { ask } from './run';
import { anizip } from './anizip';
import { arm } from './arm';
import { merged, type Info } from './merge';
import { read, write, peek, takeOld } from './store';
import type { Hint, Part, Rec, Source } from './types';
import type { IdMap } from '../../anilist';
export type { Info } from './merge';
export type { EpPart, Pic, Texts } from './types';
export { epTitle, localTitle } from './merge';

let ready: Promise<unknown> | null = null;
// (Two seconds at most: a database that does not answer must not hold the page, or a search that needs the ids.)
const start = (): Promise<unknown> => (ready ??= Promise.race([takeOld().catch(() => 0), new Promise((ok) => { setTimeout(ok, 2000); })]));
const subs = new Map<number, Set<(i: Info) => void>>();
/** Told whenever newer information about the show has come. Returns how to stop. */
export function onInfo(id: number, fn: (i: Info) => void): () => void { const s = subs.get(id) ?? new Set(); subs.set(id, s); s.add(fn); return () => { s.delete(fn); if (!s.size && subs.get(id) === s) subs.delete(id); }; }

async function get(src: Source, id: number, o: { prio?: number; wait?: boolean } = {}): Promise<Rec | undefined> {
  const p = await ask(src, id, o); if (!p) return peek(id);
  const had = (await read(id))?.by[src.id];
  // (A show the service knew yesterday and does not find today: yesterday's answer stays.)
  const part: Part = p.none && had && !had.none ? { ...had, at: p.at, stale: undefined } : p;
  const r = await write(id, src.id, part);
  // (The same as before but for its date: nobody is made to draw again.)
  const words = (x?: Part) => JSON.stringify(x && { ...x, at: 0, stale: undefined }); if (had && words(had) === words(part)) return r;
  const i = merged(r); for (const f of [...(subs.get(id) ?? [])]) { try { f(i); } catch { /* a listener's fault */ } }
  return r;
}
// (A refresh nobody waits for: once at a time, and once more after a «slow down».)
const behind = new Map<string, Promise<unknown>>();
function refresh(src: Source, id: number): void { const k = `${src.id}:${id}`; if (!behind.has(k)) behind.set(k, get(src, id, { prio: 2, wait: true }).catch(() => undefined).finally(() => behind.delete(k))); }

// (Whoever waits for an answer — a page's files, a stream search — is let go after this long; the answer itself is still
// taken when it comes, kept, and told to those who listen.)
const EPS_MS = 8000; const IDS_MS = 6000; const SECOND_MS = 1500;
const within = <T>(p: Promise<T>, ms: number): Promise<T | undefined> => { let tm: ReturnType<typeof setTimeout>; return Promise.race([p, new Promise<undefined>((ok) => { tm = setTimeout(() => ok(undefined), ms); })]).finally(() => clearTimeout(tm)); };

/** What is known of the show: at once when anything is kept, else the service's answer — empty when it has none or could
 *  not be reached (nothing of that is remembered: the next caller asks again). `whole`: a copy taken over from an older
 *  version, which has titles and pictures only, is not enough. */
export async function infoOf(id: number, h?: Hint, whole = false): Promise<Info> {
  await start(); const r = await read(id); const p = r?.by.anizip;
  if (p && !(whole && p.stale)) { if (!anizip.fresh(p, Date.now(), h)) refresh(anizip, id); return merged(r); }
  try { return merged(await within(get(anizip, id), EPS_MS) ?? peek(id)); } catch (e) {
    // (Told to slow down: asked again when the pause ends. Not reached: once more in a while, if somebody still looks.)
    if ((e as { limited?: boolean }).limited) refresh(anizip, id); else if (subs.has(id)) setTimeout(() => { if (subs.has(id)) refresh(anizip, id); }, 20000);
    return merged(peek(id));
  }
}
/** What is held of the show now, without asking anyone or waiting. */
export const heldInfo = (id: number): Info => merged(peek(id));

/** The show's numbers on the other sites, within six seconds: from what is kept, else the id host — and the episode host
 *  beside it when the first is slow or has neither of the two the sources go by. */
export async function idsFor(id: number): Promise<IdMap> {
  await start(); let r = await read(id); const now = Date.now();
  const enough = (i: IdMap) => !!(i.kitsu || i.anidb) && !!i.mal && !!(i.imdb || i.tmdb); const has = (x?: Rec) => { const i = merged(x).ids; return !!(i.kitsu || i.anidb); };
  const usable = (p?: Part) => !!p && !p.stale;
  if (enough(merged(r).ids)) { if (r!.by.arm && !arm.fresh(r!.by.arm, now)) refresh(arm, id); return merged(r).ids; }
  const none = (): undefined => undefined;
  const first = usable(r?.by.arm) && arm.fresh(r!.by.arm!, now) ? null : get(arm, id).catch(none);
  if (first) r = await within(first, SECOND_MS) ?? await read(id);
  if (has(r) || usable(r?.by.anizip)) return merged(r).ids;
  const second = get(anizip, id).catch(none);
  // (The first of the two that has them; both without: whatever they gave.)
  await within(new Promise<void>((ok) => { let left = first ? 2 : 1; for (const p of [first, second]) void p?.then((x) => { if (has(x) || !--left) ok(); }); }), IDS_MS - (first ? SECOND_MS : 0));
  return merged(peek(id) ?? await read(id)).ids;
}
