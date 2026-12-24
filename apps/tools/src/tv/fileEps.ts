// Which episodes of a series the files of one download hold (a season pack's, each by its own name; the folder's season,
// or `season`, where a name gives none). Extras are none.
import type { Task } from '../engine/types';
import { parseFilename } from '../anime/anitomy';

export interface FileEp { index: number; season: number; episode: number }
const VIDEO = /\.(mkv|mp4|m4v|webm|avi|mov|ts|m2ts|mts|wmv|flv|ogv|3gp)$/i;
export function tvFileEps(x: Pick<Task, 'files'>, season = 1): FileEp[] {
  return x.files.filter((f) => VIDEO.test(f.path)).flatMap((f) => {
    const parts = f.path.split(/[\\/]/); const name = parts.pop() ?? f.path; const p = parseFilename(name); const x2 = /(?:^|[^\dA-Za-z])(\d{1,2})x(\d{2,3})(?!\d)/i.exec(name);
    const ep = x2 ? Number(x2[2]) : p.episode; if (p.extra || ep === undefined || !Number.isInteger(ep)) return [];
    const dir = parts.map((d) => /(?:^|[\s._-])(?:season|s)[ ._-]?(\d{1,2})(?:\D|$)/i.exec(d)?.[1]).filter(Boolean).pop();
    const s = x2 ? Number(x2[1]) : p.season ?? (dir ? Number(dir) : season); const end = p.episodeEnd !== undefined && p.episodeEnd > ep && p.episodeEnd - ep <= 3 ? p.episodeEnd : ep;
    return Array.from({ length: end - ep + 1 }, (_, i) => ({ index: f.index, season: s, episode: ep + i }));
  });
}
/** The episode a file of a series' download holds: a pack's by its name (the last of a multi-episode file), else the
 *  episode the download was made for. */
export function tvEpisodeOfFile(x: Task, index: number): { season?: number; episode?: number } {
  const m = x.meta; const own = { season: m?.season, episode: m?.episode }; if (x.files.filter((f) => VIDEO.test(f.path)).length <= 1) return own;
  if (m?.episode !== undefined && !m.batch && m.fileIdx === index) return own;
  const all = tvFileEps(x, m?.season); const mine = all.filter((e) => e.index === index).pop(); if (mine) return { season: mine.season, episode: mine.episode };
  // (No number in its name: the download's own episode when no other file is that one; an extra of a pack is none.)
  return all.length < 2 ? own : { season: m?.season };
}
