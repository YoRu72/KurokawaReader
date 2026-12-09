// One episode's (or a film's) download as its ring button shows it: from an engine task, or from an anime episode's
// entry in the show index. Pure: no DOM, no engine.
import type { Task } from '../engine/types';
import type { EpInfo } from '../anime/epIndex';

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
  return mine.sort((a, b) => RANK[KIND[a.state] ?? 'none'] - RANK[KIND[b.state] ?? 'none'])[0];
}
