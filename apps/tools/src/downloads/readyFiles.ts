// (DL1-A) What of a download can be watched now: its videos whole on disk, in episode order, each with a clean label
// (the episode's number, else the title read from the name) and its raw file name; the one to offer first — the next
// finished episode not yet watched, else the last finished one. Pure: the page (views/task.ts) and tests/dl1logic.cjs.
import type { Task, TaskFile } from '../engine/types';
import { parseFilename } from '../anime/anitomy';

// (The engine's own test of a video's name, src/engine/index.ts isVideo — kept here so this file stays free of the engines.)
const isVideo = (name: string): boolean => /\.(mkv|mp4|m4v|webm|avi|mov|ts|m2ts|mts|wmv|flv|ogv|3gp)$/i.test(name);

export interface ReadyVideo { index: number; path: string; name: string; episode?: number; season?: number; title: string }

/** A file whole on disk: the task done, or its every byte here (a torrent stopped or paused after it finished). */
export const fileWhole = (x: Task, f: TaskFile): boolean => (x.state === 'done' && f.priority > 0) || (f.size > 0 && f.done >= f.size);

/** The task's finished videos, the wanted ones only, in natural name order (an episode's number decides when both have one). */
export function readyVideos(x: Task): ReadyVideo[] {
  const out: ReadyVideo[] = [];
  for (const f of x.files ?? []) {
    if (!isVideo(f.path) || f.priority === 0 || !fileWhole(x, f)) continue;
    const name = f.path.split(/[\\/]/).pop() ?? f.path; const p = parseFilename(name);
    const ep = p.episode !== undefined && p.episodeEnd === undefined && !p.extra ? p.episode : undefined;
    out.push({ index: f.index, path: f.path, name, episode: ep, season: p.season, title: p.title || name.replace(/\.[^.]+$/, '') });
  }
  return out.sort((a, b) => ((a.season ?? 0) - (b.season ?? 0)) || (a.episode !== undefined && b.episode !== undefined ? a.episode - b.episode : 0) || a.path.localeCompare(b.path, undefined, { numeric: true }));
}

/** The one to offer: the first finished video after the last one watched that is not watched itself; none watched → the
 *  first; every one watched → the last finished. */
export function mainReady(list: ReadyVideo[], watched: (v: ReadyVideo) => boolean): ReadyVideo | undefined {
  if (!list.length) return undefined;
  let lastSeen = -1; list.forEach((v, i) => { if (watched(v)) lastSeen = i; });
  for (let i = lastSeen + 1; i < list.length; i++) if (!watched(list[i])) return list[i];
  return list.find((v) => !watched(v)) ?? list[list.length - 1];
}

/** A file row's own action: a finished video plays; anything else — not whole yet, not a video, left out — has none. */
export const rowPlays = (x: Task, f: TaskFile): boolean => isVideo(f.path) && f.priority > 0 && fileWhole(x, f);
