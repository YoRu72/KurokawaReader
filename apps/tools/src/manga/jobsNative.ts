import { chapterAt, chapterOf } from './chapterAddress';
import type { EngineErrorKind } from './engine';
import type { DownloadJob, Release, Work } from './types';
import { ktPlugin, listen } from '../native';

export type JobError = EngineErrorKind | 'space' | 'folder' | 'pages';

export interface MangaJob extends DownloadJob {
  error?: JobError;
  folder: string;
  name: string;
  next: Release[];
  place: number;
  tried?: { place: number; error: JobError }[];
  speed?: number;
  doneAt?: number;
  estimate: number;
  from?: { sourceId: string; name?: string; site?: string };
  info: { number: number | null; piece?: true; part?: number; volume?: string; title?: string; authors?: string[]; genres?: string[]; web?: string; ids?: Work['ids']; rtl?: boolean };
  work: Pick<Work, 'adult' | 'origin' | 'format' | 'longStrip'>;
}
export type JobLive = Pick<MangaJob, 'id' | 'stage' | 'pause' | 'error' | 'place' | 'tried' | 'done' | 'total' | 'bytes' | 'speed' | 'file' | 'doneAt' | 'from'>;

export interface JobOptions {
  atOnce: number;
  wifiOnly: boolean;
  root?: string;
  quiet: boolean;
}
export interface JobEvent {
  jobs: JobLive[];
  gone?: string[];
}
export interface MangaJobsNative {
  mangaJobAdd(o: { jobs?: MangaJob[]; order?: string[]; options?: JobOptions }): Promise<void>;
  mangaJobPause(o: { ids: string[] }): Promise<void>;
  mangaJobResume(o: { ids: string[] }): Promise<void>;
  mangaJobRemove(o: { ids: string[] }): Promise<void>;
  mangaJobList(): Promise<{ jobs: MangaJob[] }>;
  onMangaJob(f: (e: JobEvent) => void): () => void;
}

export const placesOf = (j: Pick<MangaJob, 'release' | 'next'>): { sourceId: string; url: string; release: Release }[] => [j.release, ...j.next].flatMap((release) => release.places.filter((p) => (p.access ?? 'open') === 'open').map((p) => ({ sourceId: p.sourceId, url: p.url, release })));

type Told = Release['places'][number] & { of?: string };
const each = <J extends MangaJob>(j: J, f: (p: Told) => Told): J => { const r = (x: Release): Release => (x.places.some((p) => f(p) !== p) ? { ...x, places: x.places.map(f) } : x); return { ...j, ...(j.release ? { release: r(j.release) } : {}), ...(j.next ? { next: j.next.map(r) } : {}) }; };
export const jobOut = (j: MangaJob): MangaJob => each(j, (p) => { const { url, of } = chapterAt(p.url); return of === undefined ? p : { ...p, url, of }; });
export const jobIn = (j: MangaJob): MangaJob => each(j, (p) => { if (p.of === undefined) return p; const { of, ...x } = p; return { ...x, url: chapterOf(p.url, of) }; });

type Desk = Partial<MangaJobsNative>;
type Phone = Partial<Omit<MangaJobsNative, 'onMangaJob'>> & { addListener(ev: string, fn: (e: JobEvent) => void): unknown };
export function jobsNative(): MangaJobsNative | null {
  const w = window as unknown as { __ktMangaJobs?: MangaJobsNative; kurokawaTools?: Desk };
  if (w.__ktMangaJobs) return w.__ktMangaJobs;
  const told = (n: Omit<MangaJobsNative, 'onMangaJob'>): Pick<MangaJobsNative, 'mangaJobAdd' | 'mangaJobList'> => ({ mangaJobAdd: (o) => n.mangaJobAdd(o.jobs ? { ...o, jobs: o.jobs.map(jobOut) } : o), mangaJobList: async () => ({ jobs: (await n.mangaJobList()).jobs.map(jobIn) }) });
  const d = w.kurokawaTools; if (typeof d?.mangaJobList === 'function' && typeof d.onMangaJob === 'function') { const n = d as MangaJobsNative; return { ...told(n), mangaJobPause: (o) => n.mangaJobPause(o), mangaJobResume: (o) => n.mangaJobResume(o), mangaJobRemove: (o) => n.mangaJobRemove(o), onMangaJob: (f) => n.onMangaJob(f) }; }
  const p = ktPlugin() as unknown as Phone | null; if (d || typeof p?.mangaJobList !== 'function') return null;
  const on = (f: (e: JobEvent) => void): (() => void) => { let off = false, un: (() => void) | null = null; void listen<JobEvent>(p, 'mangaJob', (e) => { if (!off) f(e); }).then((x) => { un = () => x.remove(); if (off) un(); }); return () => { off = true; un?.(); }; };
  return { ...told(p as unknown as MangaJobsNative), mangaJobPause: (o) => p.mangaJobPause!(o), mangaJobResume: (o) => p.mangaJobResume!(o), mangaJobRemove: (o) => p.mangaJobRemove!(o), onMangaJob: on };
}
