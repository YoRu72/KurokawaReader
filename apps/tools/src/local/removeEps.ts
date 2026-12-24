// Episodes taken off the device to free the space they hold: a torrent's file left out of it first (so it does not come
// again), a download with nothing else wanted removed whole, any other file deleted. On a phone for good — the app's
// trash would keep the space —; on a computer into its recycle bin. What was watched stays marked, and a series or film
// that was not in the library yet is put there, so its title is not lost with its files.
import { getEngine } from '../engine';
import type { Task } from '../engine/types';
import { ktPlugin } from '../native';
import { trashPath } from '../downloads/deleteFile';
import { forget } from '../downloads/episodeCache';
import { inWatchlist, markWatched, toggleWatchlist } from '../tv/library';
import { forgetOnDevice } from './onDevice';
import type { DevEp } from './devEps';

async function deletePath(path: string): Promise<void> {
  const p = ktPlugin() as unknown as { filesJob?(o: { op: 'delete'; paths: string[] }): Promise<unknown>; filesStat?(o: { path: string }): Promise<{ exists: boolean }> } | null;
  if (!p?.filesJob) { await trashPath(path); return; }
  // (The phone's job answers as it begins: gone is when the file is.)
  await p.filesJob({ op: 'delete', paths: [path] }); if (!p.filesStat) return;
  for (let i = 0; i < 40; i++) { if (!(await p.filesStat({ path }).catch(() => ({ exists: false }))).exists) return; await new Promise((r) => setTimeout(r, 60 + i * 10)); }
  throw new Error(path);
}
/** The tasks and loose files a removal touches: a task whole when none of its wanted files is left. Pure. */
export function removalPlan(list: DevEp[], tasks: Pick<Task, 'id' | 'files'>[]): { whole: string[]; part: { id: string; files: number[]; paths: string[] }[]; loose: string[] } {
  const of = new Map<string, DevEp[]>(); const loose: string[] = [];
  for (const e of list) if (e.task && e.file !== undefined && tasks.some((x) => x.id === e.task)) of.set(e.task, [...(of.get(e.task) ?? []), e]); else loose.push(e.path);
  const whole: string[] = [], part: { id: string; files: number[]; paths: string[] }[] = [];
  for (const [id, es] of of) { const x = tasks.find((y) => y.id === id)!; const drop = new Set(es.map((e) => e.file!)); if (x.files.length < 2 || !x.files.some((f) => !drop.has(f.index) && f.priority > 0)) whole.push(id); else part.push({ id, files: [...drop], paths: es.map((e) => e.path) }); }
  return { whole, part, loose };
}
/** What «Remove what is watched» takes: episodes and films, and what the app downloaded. Any other video found in the
 *  library's folders — one's own recording, played to its end — goes only when it is chosen by itself. Pure. */
export const sweepable = (e: Pick<DevEp, 'watched' | 'kind' | 'task'>): boolean => e.watched && (e.kind !== 'other' || !!e.task);
/** Removed for real; how many could not be. */
export async function removeEps(list: DevEp[]): Promise<number> {
  // (The list not read: nothing is touched — a torrent's file deleted without being left out of it would come again.)
  const eng = getEngine(); const tasks = await eng.list().catch(() => null); if (!tasks) return list.length; const plan = removalPlan(list, tasks); let bad = 0; const step = async (f: () => Promise<unknown>) => { try { await f(); } catch { bad++; } };
  for (const e of list) if (e.imdbId && e.kind !== 'anime') { if (e.watched) markWatched(e.imdbId, e.season, e.episode); if (!inWatchlist(e.imdbId)) toggleWatchlist({ id: e.imdbId, type: e.kind === 'film' ? 'movie' : 'series', name: e.title, poster: e.cover, genres: [] }); }
  for (const id of plan.whole) await step(async () => { await eng.remove(id, true); forget(id); });
  for (const p of plan.part) { const x = tasks.find((y) => y.id === p.id)!; const drop = new Set(p.files); if (eng.setFiles) try { await eng.setFiles(p.id, x.files.map((f) => (drop.has(f.index) ? 0 : f.priority) as 0 | 1 | 2)); } catch { bad += p.paths.length; continue; } for (const path of p.paths) await step(() => deletePath(path)); }
  for (const path of plan.loose) await step(() => deletePath(path));
  forgetOnDevice(); return bad;
}
