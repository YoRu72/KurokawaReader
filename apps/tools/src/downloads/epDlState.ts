// One episode's (or a film's) download as its ring button shows it: from an engine task, or from an anime episode's
// entry in the show index. Pure: no DOM, no engine.
import type { Task } from '../engine/types';
import type { EpInfo } from '../anime/epIndex';
import { matchEpisodeFileIndex } from '../debrid/episode';

export type EpDlKind = 'none' | 'queued' | 'downloading' | 'paused' | 'done' | 'failed';
export interface EpDl { kind: EpDlKind; pct: number; taskId?: string; fileIdx?: number }

const NONE: EpDl = { kind: 'none', pct: 0 };
const KIND: Record<Task['state'], EpDlKind> = { queued: 'queued', metadata: 'downloading', checking: 'downloading', downloading: 'downloading', paused: 'paused', done: 'done', seeding: 'done', failed: 'failed' };
const EP: Record<EpInfo['state'], EpDlKind> = { none: 'none', gone: 'none', queued: 'queued', downloading: 'downloading', paused: 'paused', partly: 'paused', downloaded: 'done', ondisk: 'done' };
const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const isTask = (x: Task | EpInfo): x is Task => typeof (x as Task).id === 'string';

/** The state of a task or of an anime episode's entry; nothing gives «none». */
export function epDl(x: Task | EpInfo | null | undefined): EpDl {
  if (!x) return NONE;
  if (isTask(x)) {
    const kind = KIND[x.state] ?? 'none';
    const pct = kind === 'done' ? 100 : x.total > 0 ? clamp((x.done / x.total) * 100) : 0;
    return { kind, pct, taskId: x.id, ...(x.meta?.fileIdx !== undefined ? { fileIdx: x.meta.fileIdx } : {}) };
  }
  const kind = EP[x.state] ?? 'none'; if (kind === 'none') return NONE;
  const pct = kind === 'done' ? 100 : x.state === 'partly' && x.parts ? clamp((x.parts.done / x.parts.total) * 100) : clamp(x.pct ?? 0);
  const b = x.best?.kind === 'task' ? x.best : undefined;
  return { kind, pct, ...(b?.taskId ? { taskId: b.taskId } : {}), ...(b?.fileIdx !== undefined ? { fileIdx: b.fileIdx } : {}) };
}

const RANK: Record<EpDlKind, number> = { downloading: 0, queued: 1, paused: 2, done: 3, failed: 4, none: 5 };
/** A title's download of one episode (season and episode given) or of the film itself (neither: only a task with no
 *  season and no episode), by its IMDb id; one still running before one done, one done before one that failed. */
export function taskFor(tasks: readonly Task[], imdbId: string, season?: number | null, episode?: number | null): Task | undefined {
  const mine = tasks.filter((x) => {
    const m = x.meta; if (m?.imdbId !== imdbId) return false;
    return season != null && episode != null ? m.season === season && m.episode === episode : m.season == null && m.episode == null;
  });
  const one = mine.sort((a, b) => RANK[KIND[a.state] ?? 'none'] - RANK[KIND[b.state] ?? 'none'])[0];
  if (one || season == null || episode == null) return one;
  // (A season pack holding the episode — tv/seasonDownload.ts —: its file, seen as a download of its own — that file's
  // progress, done once the file is whole; the pack's files not read yet: the pack itself.)
  for (const x of tasks) {
    const m = x.meta; if (m?.imdbId !== imdbId || !m.batch || m.season !== season || x.state === 'failed') continue;
    if (!x.files.length) return { ...x, meta: { ...m, episode } };
    const names = x.files.map((f) => f.path.split('/').pop() ?? f.path); const i = matchEpisodeFileIndex(names, { season, episode }); const f = i >= 0 ? x.files[i] : undefined;
    if (!f || f.priority === 0) continue;
    const whole = f.size > 0 && f.done >= f.size;
    return { ...x, done: f.done, total: f.size, state: whole && x.state !== 'seeding' ? 'done' : x.state, meta: { ...m, episode, fileIdx: f.index } };
  }
  return undefined;
}
