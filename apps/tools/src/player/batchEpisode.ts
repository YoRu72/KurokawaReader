// A file of a season's download (a batch) played: the batch's meta has no episode of its own (or only the one it was
// found for), so the file's own is put in — AniList, Continue watching, the skip times and the return to the episode
// list all read the episode from the task's meta. No DOM here (tests/batchepisode.cjs).
import type { Task } from '../engine/types';

type Meta = NonNullable<Task['meta']>;
/** The file's episode: the ones it was matched to when the download was added (meta.fileEps; a file of two episodes
 *  counts as its last), else its name's; none for an extra or a name with no number. null: not a show's batch. */
export function batchFileEpisode(meta: Meta | undefined, fileIndex: number, parsed: () => { episode?: number; episodeEnd?: number; extra?: unknown }): number | undefined | null {
  if (!meta?.batch || !meta.anilistId) return null;
  const eps = meta.fileEps?.[String(fileIndex)];
  if (eps) return eps.length ? Math.max(...eps) : undefined;
  const p = parsed(); if (p.extra || p.episode === undefined) return undefined;
  return p.episodeEnd !== undefined && p.episodeEnd > p.episode && p.episodeEnd - p.episode <= 3 ? p.episodeEnd : p.episode;
}
/** The task as the player is given it for one of its files: its meta with that file's episode. */
export function taskForFile(x: Task, fileIndex: number, parsed: () => { episode?: number; episodeEnd?: number; extra?: unknown }): Task {
  const ep = batchFileEpisode(x.meta, fileIndex, parsed);
  return ep === null ? x : { ...x, meta: { ...x.meta, episode: ep } };
}
