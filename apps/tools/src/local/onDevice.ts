// What is on this device, read once and kept a minute: the finished downloads' videos and the library's folders, put
// together by local/devEps.ts with what the player remembers. Used by the scene search, the «Tonight» card and «Free up
// space», each loaded when it is shown.
import { getEngine } from '../engine';
import type { Task } from '../engine/types';
import { localPathOf } from '../engine/localPath';
import { readyVideos } from '../downloads/readyFiles';
import { watchedAt } from '../downloads/episodeCache';
import { memories } from '../player/prefs';
import { isSeen } from '../tv/library';
import { assemble, type DevEp, type Played, type RawEp } from './devEps';
export * from './devEps';

let kept: { at: number; list: DevEp[] } | null = null; let going: Promise<DevEp[]> | null = null;
/** Something changed (a file deleted, a download done): read again next time. */
export const forgetOnDevice = (): void => { kept = null; };
export function onDevice(o: { fresh?: boolean; /** The downloads only (no folder walked): at once. */ quick?: boolean } = {}): Promise<DevEp[]> {
  if (!o.fresh && kept && Date.now() - kept.at < 60_000) return Promise.resolve(kept.list);
  if (o.quick) return read(false);
  return (going ??= read(true).then((list) => { kept = { at: Date.now(), list }; return list; }).finally(() => { going = null; }));
}
async function read(folders: boolean): Promise<DevEp[]> {
  const tasks: Task[] = await getEngine().list().catch(() => []); const raw: RawEp[] = [];
  const { episodeOfFile } = await import('../anime/epIndex'); const { keptFileEps } = await import('../anime/epState');
  for (const x of tasks) {
    const m = x.meta; if (m?.kind && m.kind !== 'video') continue;
    for (const v of readyVideos(x)) {
      const path = localPathOf(x, v.index); if (!path) continue; const f = x.files.find((g) => g.index === v.index);
      const film = !!m?.imdbId && m.season === undefined && v.episode === undefined;
      const ep = m?.anilistId ? episodeOfFile(x, v.index, keptFileEps(x)) ?? v.episode ?? (x.files.length < 2 ? m.episode : undefined) : film ? undefined : v.episode ?? (x.files.length < 2 ? m?.episode : undefined);
      raw.push({ path, name: v.name, size: f?.size || (x.files.length < 2 ? x.total : 0), at: x.doneAt ?? x.addedAt, title: (m?.anilistId || m?.imdbId ? m.title : '') || v.title, anilistId: m?.anilistId, imdbId: m?.imdbId, season: v.season ?? m?.season, episode: ep, cover: m?.cover, task: x.id, file: v.index, watched: !!watchedAt(x.id) && x.files.length < 2 });
    }
  }
  if (folders) { try { const L = await import('../anime/library'); for (const f of await L.scanFiles(await L.libraryDirs(tasks))) raw.push({ path: f.path, name: f.name, size: f.size, at: f.mtime, title: f.title, season: f.season, episode: f.episode }); } catch { /* the downloads alone */ } }
  const mem = memories();
  // (By its path, or by the stream it was watched from while it came.)
  const played = (e: RawEp): Played | undefined => { const a = mem[e.path]; const b = e.task ? mem[`stream:/${e.task}/${e.file}`] : undefined; return a && b ? { ...b, ...a, watched: a.watched || b.watched } : a ?? b; };
  return assemble(raw, played, (id, s, n) => isSeen(s !== undefined && n !== undefined ? `${id}:${s}:${n}` : id));
}
/** Played as the rest of the app plays it: a download's file with its show, or the file on the disk. */
export async function playDev(e: DevEp, startAt?: number): Promise<void> {
  const P = await import('../views/player');
  if (e.task && startAt === undefined) { const x = (await getEngine().list().catch(() => [] as Task[])).find((y) => y.id === e.task); if (x) { await P.playTaskFile(x, e.file ?? 0); return; } }
  const { localFileUrl } = await import('../player/files'); const u = await localFileUrl(e.path);
  if (!u) { const [{ toast }, { t }] = await Promise.all([import('../ui/dom'), import('../i18n')]); toast(t('playerCantPlay'), 'error'); return; }
  const x = e.task ? (await getEngine().list().catch(() => [] as Task[])).find((y) => y.id === e.task) : undefined;
  const meta = { ...x?.meta, title: e.title, anilistId: e.anilistId, imdbId: e.imdbId, season: e.season ?? x?.meta?.season, episode: e.episode, cover: e.cover } as Task['meta'];
  await P.openPlayer(u, e.name, { localPath: e.path, task: x ? { ...x, meta } : undefined, fileIndex: x ? e.file : undefined, meta, startAt });
}
