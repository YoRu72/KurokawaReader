// The anime library and the AniList list kept the same (anime/myLibrary.ts holds the library and the rules): the whole
// list read when the app opens, when it comes back after a while and when the library is opened; what changed here sent
// at once, one title at a time; what cannot be sent now stays marked in the library and is tried again by itself.
import * as al from '../anilist';
import * as L from './myLibrary';
import { retrier } from '../util/retry';

type RawEntry = { id: number; status: al.AlStatus; progress: number; score: number; updatedAt?: number; startedAt?: al.AlDate; completedAt?: al.AlDate; media?: { id: number; episodes?: number | null; format?: string; seasonYear?: number; startDate?: al.AlDate; title?: { userPreferred?: string; english?: string; romaji?: string }; coverImage?: { extraLarge?: string; large?: string } } | null };
const LIST = 'query ($user: Int) { MediaListCollection(userId: $user, type: ANIME) { lists { entries { id status progress score updatedAt startedAt { year month day } completedAt { year month day } media { id episodes format seasonYear startDate { year month day } title { userPreferred english romaji } coverImage { extraLarge large } } } } } }';

export const titleOfAnime = (a: al.Anime): L.LibTitle => ({ id: a.id, name: a.title, cover: a.cover, year: a.seasonYear ?? a.startDate?.year ?? undefined, eps: a.episodes ?? undefined, format: a.format });
const remoteOf = (e: RawEntry): L.Remote | null => (e?.media?.id ? { id: e.media.id, name: e.media.title?.userPreferred || e.media.title?.english || e.media.title?.romaji || '', cover: e.media.coverImage?.extraLarge ?? e.media.coverImage?.large, year: e.media.seasonYear ?? e.media.startDate?.year ?? undefined, eps: e.media.episodes ?? undefined, format: e.media.format, status: e.status, progress: e.progress ?? 0, score: e.score, at: (e.updatedAt ?? 0) * 1000 } : null);
async function wholeList(user: number, net?: al.Net): Promise<{ remote: L.Remote[]; raw: Map<number, RawEntry> }> {
  const d = await al.gql<{ MediaListCollection: { lists: ({ entries: RawEntry[] } | null)[] | null } | null }>(LIST, { user }, true, false, net);
  // (No list at all in the answer is no answer: never read as «everything was deleted there».)
  if (!Array.isArray(d.MediaListCollection?.lists)) throw new Error('AniList: no list');
  const raw = new Map<number, RawEntry>(); const remote: L.Remote[] = [];
  for (const l of d.MediaListCollection!.lists!) for (const e of l?.entries ?? []) { const r = e ? remoteOf(e) : null; if (!r || raw.has(r.id)) continue; raw.set(r.id, e); remote.push(r); }
  return { remote, raw };
}
/** The entry to write: what the account has, with the status and progress wanted and the days they imply. */
function written(was: Partial<RawEntry> | al.AlEntry | undefined, w: { status: L.LibStatus; progress: number }): al.AlEntry {
  const start = was?.startedAt?.year ? was.startedAt : w.status !== 'PLANNING' && w.progress > 0 ? al.today() : was?.startedAt;
  const end = w.status === 'COMPLETED' ? (was?.completedAt?.year ? was.completedAt : al.today()) : was?.completedAt;
  return { status: w.status, progress: w.progress, score: was?.score ?? 0, startedAt: start, completedAt: end };
}

let chain: Promise<unknown> = Promise.resolve();
const serial = <T>(f: () => Promise<T>): Promise<T> => { const p = chain.then(f, f); chain = p.catch(() => undefined); return p; };
const retry = retrier(async () => { if (!al.linked()) return false; await sync().catch(() => undefined); return al.linked() && L.unsent() > 0; });
/** (A change refused for good is not asked for again and again in the same run of the app.) */
const refused = new Set<string>();
const sig = (x: { id: number; status: string; progress: number }): string => `${x.id}:${x.status}:${x.progress}`;

let last = 0;
/** One whole sync. False when there is no account. Throws what AniList answered when the list cannot be read. */
export function sync(net?: al.Net): Promise<boolean> {
  return serial(async () => {
    const u = al.user(); if (!al.linked() || !u) return false;
    // (Changes made on a title's page and episodes watched while away go first: the list read next has them.)
    await al.flushPending(); await import('./progress').then((p) => p.flushWatched()).catch(() => undefined);
    const from = L.moment(); const { remote: list, raw } = await wholeList(u.id, net);
    // (Changed here while the list was being read — an episode just watched: the list is older than that, and its own
    // entry is asked for instead.)
    const remote = list.filter((r) => { const old = !!L.entry(r.id) && L.changedSince(r.id, from); if (old) raw.delete(r.id); return !old; });
    if (al.user()?.id !== u.id) return false;
    const p = L.plan(L.store(), remote, u.id); L.keep(p.store, p.ids); last = Date.now(); for (const id of p.ids) al.forgetMedia(id, L.entry(id) ?? null);
    try {
      for (const id of p.drop) { if (L.held.has(id)) continue; const e = raw.get(id); if (e?.id) await al.remove(e.id, id); }
      for (const x of p.send) {
        if (refused.has(sig(x))) continue;
        // (Not in the list just read: its own entry is asked for first, so that nothing newer or higher is written over.)
        try { if (raw.has(x.id)) await al.save(x.id, written(raw.get(x.id), x)); else await one(x.id); } catch (e) { if (al.isLater(e) || al.isAuth(e)) throw e; refused.add(sig(x)); }
      }
    } catch (e) { if (al.isLater(e)) retry.soon(); return true; }
    if (L.unsent() === 0) retry.done(); return true;
  }).catch((e) => { if (L.unsent() && al.isLater(e)) retry.soon(); throw e; });
}
/** A sync unless one went through a short while ago. */
export async function syncIfOld(maxAgeMs = 10 * 60_000, net?: al.Net): Promise<void> { if (Date.now() - last >= maxAgeMs) await sync(net).catch(() => undefined); }
/** (Nobody waits for the list read by the app itself: behind whatever the open screen asks.) */
const BEHIND: al.Net = { prio: 2 };

/** One title made the same on both sides, its entry read first. True when the account had none and has one now. */
async function one(id: number): Promise<boolean> {
  const s = L.store(); const a = await al.media(id, undefined, true); const e = a.entry;
  if (s.drop[id]) { if (e?.id) await al.remove(e.id, id); else L.noteRemoved(id); return false; }
  const l = L.entry(id); if (!l) return false;
  if (!e) { if (!L.dirty(l)) return false; await al.save(id, written(undefined, l.status === 'COMPLETED' && a.episodes ? { ...l, progress: a.episodes } : l)); return true; }
  const x = L.settle(l, { ...titleOfAnime(a), status: e.status, progress: e.progress, score: e.score, at: l.base && e.status === l.base.s && e.progress === l.base.p ? 0 : l.at - 1 });
  const st = L.store(); st.items[id] = x.entry; L.keep(st, [id]);
  if (x.send) await al.save(id, { ...e, ...written(e, x.send) });
  return false;
}
/** One title just changed here, sent now. What could not go stays marked in the library and is tried again. */
export function push(id: number): Promise<boolean> {
  if (!al.linked()) return Promise.resolve(false);
  return serial(async () => { try { return await one(id); } catch (err) { if (al.isLater(err)) retry.soon(); return false; } });
}

/** How many episodes a title has, its cover — learned behind it when the card or the player did not know —, and what
 *  that says of its status. */
export async function learn(id: number): Promise<void> {
  const a = await al.media(id).catch(() => null); const o = L.entry(id); if (!a || !o || (o.eps && o.cover && o.name)) return;
  const eps = o.eps ?? a.episodes ?? undefined; const n = { ...o, name: o.name || a.title, cover: o.cover ?? a.cover, year: o.year ?? a.seasonYear ?? undefined, eps, format: o.format ?? a.format };
  if (eps && !al.linked()) { if (n.status === 'COMPLETED') n.progress = Math.max(n.progress, eps); else if (n.status === 'CURRENT' && n.progress >= eps) n.status = 'COMPLETED'; }
  const st = L.store(); st.items[id] = n; L.keep(st, [id]);
}

/** Titles being downloaded are in the library from then on, so they are still in it once their files are deleted. */
function noteDownloads(ts: { name: string; meta?: unknown }[]): void {
  const by = new Map<number, L.LibTitle>();
  for (const x of ts) { const m = x.meta as { anilistId?: number; title?: string; cover?: string } | undefined; if (m?.anilistId && !by.has(m.anilistId)) by.set(m.anilistId, { id: m.anilistId, name: m.title ?? x.name, cover: m.cover }); }
  if (by.size) L.noteFiles([...by.values()]);
}
let started = false;
/** At the app's start: a sync shortly after it, then when it comes back to the front, online, or to another account. */
export function startLibrarySync(): void {
  if (started) return; started = true;
  setTimeout(() => void syncIfOld(undefined, BEHIND), Math.max(30, 4000 * ((globalThis as unknown as { __ktRetryScale?: number }).__ktRetryScale ?? 1)));
  void import('../engine').then(({ getEngine }) => { const e = getEngine(); e.onChange(noteDownloads); void e.list().then(noteDownloads).catch(() => undefined); });
  window.addEventListener('online', () => void syncIfOld(60_000, BEHIND));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void syncIfOld(undefined, BEHIND); });
  window.addEventListener('kt-al-account', () => { last = 0; if (al.linked()) void sync().catch(() => undefined); });
}
