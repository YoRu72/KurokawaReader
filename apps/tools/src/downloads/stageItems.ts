// The three stages every section's downloads menu shows — Waiting, Downloading, Ready — said of the downloads engine's
// own tasks, for Anime and for TV & Movies: a way of looking at the list the Downloads page shows, nothing kept of its
// own. (Manga's chapters are said the same way by views/stagesManga.ts.) Pure: no page, no words of the interface.
import type { Task } from '../engine/types';
import { failureOf } from './errors';
import type { DownloadStage } from '../manga/types';

/** Why something waits. `turn`: nothing holds it, others come first. `site`: the site wants to see the user's own browser. */
export type WaitWhy = 'turn' | 'user' | 'wifi' | 'battery' | 'space' | 'site' | 'failed';
export interface StageItem {
  id: string;
  stage: DownloadStage;
  /** The work it belongs to, and what is shown of it. */
  group: string; title: string; cover?: string;
  /** Its own name inside the work («Chapter 12», «Episode 3»). */
  name: string; sub?: string;
  why?: WaitWhy; /** In plain words, when `why` alone does not say it. */ whyText?: string;
  done: number; total: number; unit: 'pages' | 'bytes';
  /** What it takes on the device now, or will (`about`). */
  bytes: number; about?: boolean;
  speed?: number; eta?: number;
  /** Read, or watched. */ seen?: boolean;
  /** Its place in the work's order. */ order: number;
  /** Its number, when a run of them can be said («1–12»). */ no?: number;
  /** The file of a task holding several. */ file?: number;
  /** When it was finished. */ at?: number;
  /** The site it waits for. */ site?: string;
}

const NOT = new Set(['subtitle', 'apk', 'trailer']);
/** The tasks a section's menu shows. */
export function tasksFor(tasks: readonly Task[], section: 'anime' | 'tv'): Task[] {
  return tasks.filter((x) => { const m = x.meta; return !!m && !NOT.has(m.kind ?? '') && (section === 'anime' ? !!m.anilistId : !!m.imdbId && !m.anilistId); });
}
/** The stage of a task: finished (sharing goes on or not), under way, or waiting — for its turn, or for what holds it. */
export function stageOf(x: Pick<Task, 'state' | 'heldBy' | 'error'>): { stage: DownloadStage; why?: WaitWhy } {
  switch (x.state) {
    case 'done': case 'seeding': return { stage: 'ready' };
    case 'downloading': case 'metadata': case 'checking': return { stage: 'downloading' };
    case 'paused': return { stage: 'waiting', why: x.heldBy === 'metered' ? 'wifi' : x.heldBy === 'battery' ? 'battery' : 'user' };
    case 'failed': return { stage: 'waiting', why: failureOf(x.error)?.step === 'chooseFolder' && /space|ENOSPC|\(9\)/i.test(x.error ?? '') ? 'space' : 'failed' };
    default: return { stage: 'waiting', why: 'turn' };
  }
}

export interface Group { key: string; title: string; cover?: string; items: StageItem[] }
/** Waiting keeps the order things run in, so a work is a run of its items and may come twice; elsewhere a work is one
 *  group, the one last finished first, its items in the work's own order. */
export function groupItems(items: readonly StageItem[], stage: DownloadStage): Group[] {
  const out: Group[] = []; const by = new Map<string, Group>(), runs = new Map<string, number>(); let before: string | undefined;
  for (const x of items) {
    const last = stage !== 'waiting' || before === x.group ? by.get(x.group) : undefined; before = x.group;
    if (last) { last.items.push(x); last.cover ??= x.cover; continue; }
    const again = runs.get(x.group) ?? 0; runs.set(x.group, again + 1);
    const g: Group = { key: again ? `${x.group}~${again}` : x.group, title: x.title, ...(x.cover ? { cover: x.cover } : {}), items: [x] }; out.push(g); by.set(x.group, g);
  }
  if (stage === 'waiting') return out;
  for (const g of out) g.items.sort((a, b) => a.order - b.order || (a.file ?? 0) - (b.file ?? 0));
  if (stage === 'ready') { const at = new Map(out.map((g) => [g, Math.max(0, ...g.items.map((x) => x.at ?? 0))])); out.sort((a, b) => at.get(b)! - at.get(a)!); }
  return out;
}
/** «1–12, 14»: the numbers a group holds, runs joined; null when most have none, or they make too long a line. */
export function spanOf(orders: readonly number[], max = 3): [number, number][] | null {
  const xs = [...new Set(orders.filter((n) => Number.isFinite(n)))].sort((a, b) => a - b); if (!xs.length) return null;
  const runs: [number, number][] = []; for (const n of xs) { const l = runs[runs.length - 1]; if (l && n - l[1] <= 1) l[1] = n; else runs.push([n, n]); }
  return runs.length <= max ? runs : [[xs[0], xs[xs.length - 1]]];
}
