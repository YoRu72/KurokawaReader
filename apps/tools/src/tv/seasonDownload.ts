// A series' season downloaded: the episodes still to fetch (none of their own download, or only a failed one; seen ones
// left out when asked); from a season pack when one is found — one torrent, its files read once, every wanted episode's
// file taken in one add (or, the same torrent already here, added to the files it takes), after Harbor's
// season-download.ts — else each handed to the page's own «best release» download, two at a time.
// When the engine cannot take the pack, each episode's file comes from a debrid service that holds it (packViaDebrid).
// Pure: the engine's calls are given.
import type { Task, TaskSource, TorrentInfo } from '../engine/types';
import { epDl, taskFor } from '../downloads/epDlState';
import { matchEpisodeFileIndex, VIDEO_EXT_RE } from '../debrid/episode';
import { parseFilename } from '../anime/anitomy';

export interface TvEp { season: number; episode: number }
export interface SeasonResult { total: number; queued: number; failed: number }
export const MAX_AT_ONCE = 2;

/** The episodes with nothing downloading or here (a failed download counts as nothing); `skip` leaves out more (seen). */
export function pendingTv<E extends TvEp>(imdbId: string, eps: readonly E[], tasks: readonly Task[], skip?: (e: E) => boolean): E[] {
  return eps.filter((e) => { if (skip?.(e)) return false; const k = epDl(taskFor(tasks, imdbId, e.season, e.episode)).kind; return k === 'none' || k === 'failed'; });
}

/** `fn` run on each item, never more than `max` at once, in their order. */
export function limiter(max: number): <T>(fn: () => Promise<T>) => Promise<T> {
  let active = 0; const wait: (() => void)[] = [];
  return async (fn) => {
    if (active >= max) await new Promise<void>((r) => wait.push(r));
    active++;
    try { return await fn(); } finally { active--; wait.shift()?.(); }
  };
}

/** Each episode handed to `add` (true when it was queued), two at a time; `onProgress` after each; stopped when `stop` says. */
export async function perEpisode<E extends TvEp>(eps: readonly E[], add: (e: E) => Promise<boolean>, o: { onProgress?: (done: number, total: number) => void; stop?: () => boolean } = {}): Promise<SeasonResult> {
  const r: SeasonResult = { total: eps.length, queued: 0, failed: 0 }; let settled = 0;
  const limit = limiter(MAX_AT_ONCE);
  await Promise.all(eps.map((e) => limit(async () => {
    if (o.stop?.()) return;
    const ok = await add(e).catch(() => false);
    if (ok) r.queued++; else r.failed++;
    o.onProgress?.(++settled, eps.length);
  })));
  return r;
}

/** A release that is a season pack of `season` (Harbor's season-pack.ts): a torrent (a hash, no link) whose name holds a
 *  season and no episode — a single episode's release names its episode. */
export function isSeasonPack(r: { hash?: string; url?: string; title: string }, season: number): boolean {
  if (!r.hash || r.url) return false; const p = parseFilename(r.title);
  if (p.episode !== undefined) return false;
  return p.season !== undefined ? p.season <= season && (p.seasonEnd ?? p.season) >= season : /\b(complete|season|saison|temporada|staffel)\b/i.test(r.title);
}

/** Each episode's file in a pack (a video first, Harbor's packFileForEpisode): an episode with no file, or with a file
 *  another episode took already, is `missing`. */
export function packFiles<E extends TvEp>(files: readonly { index: number; path: string }[], eps: readonly E[]): { picks: { ep: E; idx: number }[]; missing: E[] } {
  const vids = files.filter((f) => VIDEO_EXT_RE.test(f.path)); const pool = vids.length ? vids : files;
  const names = pool.map((f) => f.path.split('/').pop() ?? f.path); const used = new Set<number>();
  const picks: { ep: E; idx: number }[] = []; const missing: E[] = [];
  for (const ep of eps) {
    const i = matchEpisodeFileIndex(names, { season: ep.season, episode: ep.episode }); const idx = i >= 0 ? pool[i].index : -1;
    if (idx < 0 || used.has(idx)) { missing.push(ep); continue; }
    used.add(idx); picks.push({ ep, idx });
  }
  return { picks, missing };
}

/** What `fromPack` asks the engine (the page gives it). */
export interface PackIo {
  tasks: readonly Task[];
  info(source: TaskSource): Promise<TorrentInfo>;
  add(source: TaskSource, files: number[]): Promise<unknown>;
  setFiles(id: string, priorities: (0 | 1 | 2)[]): Promise<void>;
}
/** The season from one pack: its files read once, the episodes' files taken in one go — a new download of only those
 *  files, or the same torrent's download here already given them too (never a second download of it, never the whole
 *  season by mistake). `missing`: the episodes the pack does not hold, for the caller to fetch one by one. */
export async function fromPack<E extends TvEp>(eps: readonly E[], source: TaskSource, hash: string, io: PackIo): Promise<SeasonResult & { missing: E[] }> {
  const info = await io.info(source);
  const { picks, missing } = packFiles(info.files, eps); const r = { total: eps.length, queued: 0, failed: 0, missing };
  if (!picks.length) return r;
  const h = hash.toLowerCase();
  const same = io.tasks.find((x) => x.kind === 'torrent' && x.state !== 'failed' && (x.meta?.hash?.toLowerCase() === h || (x.source.magnet ?? '').toLowerCase().includes(`btih:${h}`)));
  if (same) {
    const n = Math.max(info.files.length, ...same.files.map((f) => f.index + 1)); const want = new Set(picks.map((p) => p.idx));
    const pri = Array.from({ length: n }, (_, i): 0 | 1 | 2 => same.files.find((f) => f.index === i)?.priority || (want.has(i) ? 1 : 0));
    await io.setFiles(same.id, pri);
  } else await io.add(source, picks.map((p) => p.idx).sort((a, b) => a - b));
  r.queued = picks.length; return r;
}

/** Whether a file's name is this episode (SxxEyy and the like, else its own plain number), or says nothing either way. */
export function fileIsEpisode(name: string | undefined, ep: TvEp): boolean {
  const file = (name ?? '').split(/[\\/]/).pop() ?? ''; if (!file) return true;
  if (matchEpisodeFileIndex([file], ep) >= 0) return true;
  const p = parseFilename(file); return p.episode === undefined ? !/s\d{1,3}[ ._-]*e\d{1,4}|\d{1,3}x\d{1,4}/i.test(file) : p.episode === ep.episode && (p.season === undefined || p.season === ep.season);
}
/** The season from a pack through debrid (Harbor's season-download.ts, when the engine cannot take the pack): each
 *  episode's own file asked of the services that hold it and added as one direct download, two at a time; a link
 *  that names another episode is not added. `missing`: the episodes it gave nothing for. */
export async function packViaDebrid<E extends TvEp, L extends { link: { name?: string } }>(eps: readonly E[], linkFor: (e: E) => Promise<L | null>, add: (e: E, l: L) => Promise<unknown>, o: { stop?: () => boolean } = {}): Promise<SeasonResult & { missing: E[] }> {
  const r = { total: eps.length, queued: 0, failed: 0, missing: [] as E[] }; const limit = limiter(MAX_AT_ONCE);
  await Promise.all(eps.map((e) => limit(async () => {
    if (o.stop?.()) { r.missing.push(e); return; }
    const l = await linkFor(e).catch(() => null);
    if (!l || !fileIsEpisode(l.link.name, e) || !(await add(e, l).then(() => true, () => false))) { r.missing.push(e); return; }
    r.queued++;
  })));
  r.missing.sort((a, b) => eps.indexOf(a) - eps.indexOf(b)); return r;
}
