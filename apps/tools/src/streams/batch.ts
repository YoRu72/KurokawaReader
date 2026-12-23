// The batch in use: a release of several episodes (a season pack) an episode was streamed from is gone on in for the
// show's other episodes — the player's next, autoplay, «Watch now» on the page and whatever is fetched ahead —, the same
// torrent with that episode's own file. Another source only when the batch does not hold the episode, and it is said.
// Kept per show: an anime's in `kt.watchPick` (anime/watch.ts), a series' in `kt.stream.batch`, by its id. What the
// batch holds is told by its name until its files were seen once, then by them.
import { getEngine, isVideo } from '../engine';
import type { Task } from '../engine/types';
import { fileComplete } from '../player/source';
import { parseFilename } from '../anime/anitomy';
import type { TorrentResult } from '../anime/providers';
import type { WatchTarget } from './autoplay';
import type { StreamItem } from './parse';
import { t } from '../i18n';

export interface Batch { title: string; hash: string; link: string; provider: string; at: number;
  /** False: the source last played was one episode only (no batch in use). */ batch: boolean;
  /** The season it was used for (a series). */ season?: number;
  /** The episodes its files hold («2:5»; an anime's season is 1), once seen. */ eps?: string[];
  /** Its name counts otherwise than the show (a range from the first season, «13-24», the episode played not in it): what
   *  it holds is not told by it. */ odd?: boolean;
  /** Its episodes come as an add-on's own links, not as the torrent: the next one's is asked of the add-ons again. */ direct?: boolean }
const TV = 'kt.stream.batch'; const ANIME = 'kt.watchPick'; const MAX = 200;
const place = (parentId: string): { store: string; id: string } => (parentId.startsWith('anime:') ? { store: ANIME, id: parentId.slice(6) } : { store: TV, id: parentId });
const read = (store: string): Record<string, Batch> => { try { const v = JSON.parse(localStorage.getItem(store) ?? '{}') as unknown; return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, Batch> : {}; } catch { return {}; } };
function write(parentId: string, b: Batch): void {
  const { store, id } = place(parentId); const all = read(store); all[id] = b;
  for (const k of Object.keys(all).sort((x, y) => (all[y].at ?? 0) - (all[x].at ?? 0)).slice(MAX)) delete all[k];
  try { localStorage.setItem(store, JSON.stringify(all)); } catch { /* full */ }
}
/** The source last played for a show, a batch or not. */
export const lastSource = (parentId: string): Batch | undefined => { const { store, id } = place(parentId); return read(store)[id]; };
/** The batch in use for a show. */
export const batchInUse = (parentId: string): Batch | undefined => { const b = lastSource(parentId); return b?.batch && b.hash ? b : undefined; };

const keyOf = (season: number | undefined, ep: number): string => `${season ?? 1}:${ep}`;
/** Does a name say a release of several episodes: a batch word, a range, or a season and no episode. */
export function packName(title: string): boolean { const p = parseFilename(title); return p.batch || p.episodeEnd !== undefined || (p.episode === undefined && p.season !== undefined); }
/** Is a release a batch by what its source says of it: its kind, its name, or a torrent larger than its one file. */
export const isBatch = (r: { title: string; type?: string; packSize?: number; size?: number }): boolean => r.type === 'batch' || packName(r.title) || (!!r.packSize && !!r.size && r.packSize > r.size * 1.5);
/** Does the batch hold the episode: by its files once they were seen, else by its name (yes when the name says nothing of it). */
export function covers(parentId: string, b: Batch, season: number | undefined, ep: number): boolean {
  if (b.eps) return b.eps.includes(keyOf(season, ep));
  // (An anime's own entry is one season whatever its release calls it.)
  if (parentId.startsWith('anime:')) season = undefined;
  const p = parseFilename(b.title);
  if (season !== undefined && p.season !== undefined && !(season >= p.season && season <= (p.seasonEnd ?? p.season))) return false;
  if (p.episode === undefined || b.odd) return true;
  // (A name with one number: a pack known by its size or its kind only, named after the file played.)
  return p.episodeEnd !== undefined ? ep >= p.episode && ep <= p.episodeEnd : b.season === undefined || b.season === season;
}
/** The batch in use when it holds this episode — what «Watch now · same batch» says. */
export const sameBatch = (parentId: string, season: number | undefined, ep: number | undefined): Batch | undefined => { const b = ep === undefined ? undefined : batchInUse(parentId); return b && covers(parentId, b, season, ep!) ? b : undefined; };

/** «Watch now» for an episode, saying when it goes on in the batch in use (the page shows a way to another source beside it). */
export const watchLabel = (parentId: string, season: number | undefined, ep: number | undefined): string => t(sameBatch(parentId, season, ep) ? 'watchSameBatch' : 'epWatchNow');
/** The releases of several episodes first, each part in the order it had. */
export const packsFirst = <T>(rows: T[], pack: (x: T) => boolean): T[] => [...rows.filter(pack), ...rows.filter((x) => !pack(x))];

/** A torrent's hash in an add-on's own link («…/resolve/…/<40 hex>/…»). */
const hashIn = (url?: string): string => /(?:^|[/=:])([a-f0-9]{40})(?=[/?&.]|$)/i.exec(url ?? '')?.[1]?.toLowerCase() ?? '';
export const hashOfStream = (s: { infoHash?: string; url?: string }): string => (s.infoHash ?? '').toLowerCase() || hashIn(s.url);

/** A source played for an episode: from then on the one to go on in. One episode's own source takes a batch's place
 *  unless it only filled in for an episode the batch lacks. */
export function noteSource(parentId: string, at: { season?: number; episode?: number }, s: Omit<Batch, 'at' | 'season'>): void {
  const was = lastSource(parentId); const same = !!was && !!s.hash && was.hash === s.hash;
  if (!s.batch && !same && was?.batch && at.episode !== undefined && !covers(parentId, was, at.season, at.episode)) return;
  if (!s.hash) { if (was) write(parentId, { ...was, batch: false, at: Date.now() }); return; }
  const p = parseFilename(s.title); const odd = (same && was.odd) || (s.batch && at.episode !== undefined && p.episode !== undefined && p.episodeEnd !== undefined && (at.episode < p.episode || at.episode > p.episodeEnd));
  // (The same torrent again — its next episode, named after another file —: what is known of it stays.)
  write(parentId, { ...s, ...(same ? { title: was.batch && (packName(was.title) || !packName(s.title)) ? was.title : s.title, batch: was.batch || s.batch, link: s.link || was.link, ...(was.eps ? { eps: was.eps } : {}) } : {}), ...(at.season === undefined || parentId.startsWith('anime:') ? {} : { season: at.season }), ...(odd ? { odd: true } : {}), at: Date.now() });
}
/** The pack a stream comes from, by name. (An add-on's stream is named after its file; the pack's own name is a line of
 *  its text.) */
export const packLine = (s: StreamItem): string | undefined => [s.release.title, ...(s.description ?? s.title ?? '').split('\n').slice(0, 3)].map((x) => x.trim()).find((x) => x.length > 5 && packName(x));
/** Is a stream one file of a batch. */
export const streamOfBatch = (s: StreamItem): boolean => !!packLine(s) || isBatch({ ...s.release, size: s.release.size || s.size });
/** A stream played (its picture came): its torrent kept as the one in use (streams/autoplay.ts). */
export function noteStream(w: Pick<WatchTarget, 'parentId' | 'season' | 'episode'>, s: StreamItem): void {
  if (w.episode === undefined) return;
  const r = s.release;
  noteSource(w.parentId, w, { title: packLine(s) ?? r.title, hash: hashOfStream(s), link: s.infoHash ? r.link : '', provider: s.sourceName, batch: streamOfBatch(s), ...(s.infoHash ? {} : { direct: true }) });
}
/** The files of a torrent seen: whether it is a batch after all, and which episodes it holds. `eps` nothing when its
 *  names do not tell (the episode played not among them). */
export function noteFiles(parentId: string, hash: string | undefined, videos: number, eps: { season?: number; episode: number }[], now: { season?: number; episode?: number }): void {
  const was = lastSource(parentId); if (!was || !hash || was.hash !== hash.toLowerCase()) return;
  const keys = [...new Set(eps.map((e) => keyOf(e.season, e.episode)))]; const sure = now.episode !== undefined && keys.length > 1;
  write(parentId, { ...was, batch: videos > 1 && (was.batch || keys.length > 1), ...(sure ? { eps: keys } : {}) });
}

/** A file of a download of several episodes played (views/player.ts): that download is the batch in use. `eps` the
 *  episodes its videos hold; `sure` false: read off names that count otherwise than the show, so not kept. */
export function noteDownload(parentId: string, x: Task, now: { season?: number; episode?: number }, eps: { season?: number; episode: number }[], sure = true): void {
  const hash = (x.infoHash ?? x.meta?.hash ?? /btih:([a-f0-9]{40})/i.exec(x.source.magnet ?? '')?.[1] ?? '').toLowerCase(); if (x.kind !== 'torrent' || !hash || now.episode === undefined || eps.length < 2) return;
  noteSource(parentId, now, { title: x.name, hash, link: x.source.magnet ?? '', provider: x.meta?.provider ?? '', batch: true });
  if (sure) noteFiles(parentId, hash, eps.length, eps, now);
}
/** The batch as a release, no file named: the episode's own is found in it. */
export const releaseOfBatch = (b: Batch): TorrentResult => ({ title: b.title, link: b.link || `magnet:?xt=urn:btih:${b.hash}&dn=${encodeURIComponent(b.title)}`, hash: b.hash, size: 0, seeders: 0, leechers: 0, downloads: 0, accuracy: 'high', provider: b.provider, type: 'batch' });
export const sameTorrent = (x: Task, hash: string): boolean => x.kind === 'torrent' && x.state !== 'failed' && (x.source.magnet ?? x.infoHash ?? x.meta?.hash ?? '').toLowerCase().includes(hash.toLowerCase());
/** The download of a torrent to go on in for an episode: of several (a finished one that could not take more files), the
 *  one that has its file, else the one still open to more. */
export function taskOfBatch(tasks: readonly Task[], hash: string, fileOf?: (x: Task) => number): Task | undefined {
  const mine = tasks.filter((x) => sameTorrent(x, hash)); if (mine.length < 2) return mine[0];
  const file = (x: Task) => { const i = fileOf?.(x) ?? -1; return x.files.find((f) => f.index === i); };
  return mine.find((x) => { const f = file(x); return f && f.size > 0 && f.done >= f.size; }) ?? mine.find((x) => (file(x)?.priority ?? 0) > 0) ?? mine.find((x) => x.state !== 'done') ?? mine[0];
}
/** Is the episode's file in a download whole. */
export const wholeIn = (x: Task, fileOf: (x: Task) => number): boolean => { const i = x.files.some((f) => isVideo(f.path)) ? fileOf(x) : -1; return i >= 0 && fileComplete(x, i); };
const tasksNow = (): Promise<Task[]> => Promise.resolve().then(() => getEngine().list()).catch(() => [] as Task[]);

/** «This batch has no episode 7»: said when the episode gone on to is of the batch's season and is not in it. */
export async function sayLacks(w: Pick<WatchTarget, 'parentId' | 'season' | 'episode'>): Promise<void> {
  const b = batchInUse(w.parentId); if (!b || w.episode === undefined || (b.season !== undefined && w.season !== undefined && b.season !== w.season) || covers(w.parentId, b, w.season, w.episode)) return;
  const [{ toast }, { t, localDigits }] = await Promise.all([import('../ui/dom'), import('../i18n')]); toast(t('batchLacks', { n: localDigits(w.episode) }), 'info', 5000);
}
/** The episode played from the batch in use. False: no batch, or not in it (said) — the caller goes on its own way. When only the batch's files tell that it lacks the episode, another source is
 *  looked for from here. */
export async function goOnInBatch(w: WatchTarget): Promise<boolean> {
  const b = w.fresh || w.episode === undefined ? undefined : batchInUse(w.parentId); if (!b) return false;
  // (Whole on the device already, from whatever release: played from there.)
  if (await w.here?.()) { await w.plain(); return true; }
  if (!covers(w.parentId, b, w.season, w.episode!)) { await sayLacks(w); return false; }
  const other = async () => {
    const [{ toast }, { t, localDigits }] = await Promise.all([import('../ui/dom'), import('../i18n')]); toast(t('batchLacks', { n: localDigits(w.episode!) }), 'info', 5000);
    const again = { ...w, fresh: true }; const [N, P, A] = await Promise.all([import('./nextUp'), import('./pick'), import('./autoplay')]);
    if (w.next && !N.autoNext(P.pickPrefs(), { parentId: w.parentId, key: A.lastKeyFor(w), ready: false })) w.list(); else await A.watchAuto(again);
  };
  const r = releaseOfBatch(b); const task = taskOfBatch(await tasksNow(), b.hash, w.fileOf);
  if (task && !b.direct) { await w.torrent(r, undefined, () => void other()); return true; }
  const [{ fromRelease }, A, { pickPrefs }] = await Promise.all([import('./parse'), import('./autoplay'), import('./pick')]);
  let item: StreamItem | null = fromRelease(r, { id: 'batch', name: b.provider, kind: 'provider' });
  if (b.direct) {
    const { openStart } = await import('../player/starting'); const { t } = await import('../i18n');
    const start = openStart({ title: w.title, meta: w.meta, onCancel: () => undefined }); start.status(t('watchFinding'), 8);
    item = await findSame(w, b.hash); if (start.cancelled) return true; start.close();
    if (!item) { await other(); return true; }
  }
  await A.play({ ...w, torrent: (x, up) => w.torrent(x, up, () => void other()) }, item, pickPrefs(), { auto: false, session: null });
  return true;
}
/** The same torrent among an episode's streams, as the add-ons answer (15 s at most). */
async function findSame(w: WatchTarget, hash: string): Promise<StreamItem | null> {
  const { gather } = await import('./gather'); const s = await gather(w.target);
  return new Promise((resolve) => {
    let off = (): void => undefined; let settled = false; const end = (x: StreamItem | null) => { if (settled) return; settled = true; clearTimeout(tm); setTimeout(() => off()); resolve(x); };
    const tm = setTimeout(() => end(null), 15_000);
    const look = () => { const x = s.items().find((y) => hashOfStream(y) === hash); if (x) end(x); else if (!s.loading) end(null); };
    off = s.subscribe(look); look();
  });
}
