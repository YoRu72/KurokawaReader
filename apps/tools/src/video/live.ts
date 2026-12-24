// A stream that is on the air, and one that has not begun: from which point it is taken, when a premiere's download starts by
// itself, and what a stream stopped half way says of itself. (Making the piece that came a video that plays is the shells':
// kt-core videolive.rs, KtVideoLive.java.)
import { t, getLang, localDigits } from '../i18n';
import type { Task } from '../engine/types';
import type { VideoInfo } from './ytdlp';
import { NOT_LIVE } from './notLive';

export type From = 'now' | 'start';
/** The sites whose streams yt-dlp can take from their beginning. */
export const canStart = (i: Pick<VideoInfo, 'live' | 'site'>): boolean => !!i.live && /^(youtube|twitch|tver)/i.test(i.site ?? '');
const MIN = 60_000;
/** When a stream's or a premiere's download begins: a premiere (its length is known) once it was shown whole, then the file
 *  itself is there; a live stream as it goes on the air. */
export const beginOf = (at: number, duration?: number): number => (duration ? at + duration * 1000 + 2 * MIN : at);
/** «24 Dec, 21:00», with the weekday when it is this week. */
export function whenWords(at: number, now = Date.now()): string {
  const l = getLang(), d = new Date(at), near = at - now < 6 * 24 * 60 * MIN && at > now;
  try { return localDigits(new Intl.DateTimeFormat(l === 'ar' ? 'ar-u-nu-latn' : l, { ...(near ? { weekday: 'long' } : {}), day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}), hour: 'numeric', minute: '2-digit' }).format(d)); } catch { return d.toLocaleString(); }
}

/* ---- begun by itself ---- */
// (Kept beside the tasks, not in them: a computer's engine changes no meta after a download was added.)
type Tried = { at: number; n: number; /** It could not even be started: still to be tried. */ no?: true }; const KEY = 'kt.videoSoon'; const AGAIN = 10 * MIN, TRIES = 36;
const book = (): Record<string, Tried> => { try { const b = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Tried>; return b && typeof b === 'object' ? b : {}; } catch { return {}; } };
const keep = (b: Record<string, Tried>): void => { const ids = Object.keys(b); for (const k of ids.slice(0, Math.max(0, ids.length - 100))) delete b[k]; try { localStorage.setItem(KEY, JSON.stringify(b)); } catch { /* full: tried once more, then */ } };
/** The time a download waits for, or is tried again at because the stream is late; null: it waits for nothing. One started
 *  by hand, or paused after it began, is left alone. */
export function soonAt(x: Task): number | null {
  const at = (x.meta as { soon?: number } | undefined)?.soon; if (typeof at !== 'number' || (x.state !== 'paused' && x.state !== 'failed')) return null;
  const was = book()[x.id]; if (x.state === 'paused') return x.done > 0 || (was && (!was.no || was.n >= TRIES)) ? null : was?.at ?? at;
  return !NOT_LIVE.test(x.error ?? '') || (was?.n ?? 0) >= TRIES ? null : was?.at ?? at;
}
/** Those whose time has come, started. */
export async function beginDue(tasks: readonly Task[], resume: (id: string) => Promise<unknown>, now = Date.now()): Promise<void> {
  for (const x of tasks) { const at = soonAt(x); if (at === null || at > now) continue; const b = book(); b[x.id] = { at: now + AGAIN, n: (b[x.id]?.n ?? 0) + 1 }; keep(b); try { await resume(x.id); } catch { const c = book(); if (c[x.id]) { c[x.id].no = true; keep(c); } } }
}
/** At its time, said also while the app is closed: a phone starts no download from the background. */
export async function sayAt(x: Pick<Task, 'id'>, title: string, at: number, pic?: string): Promise<void> {
  const { tell } = await import('../notify/notify'); await tell({ kind: 'videos', key: `begin:${x.id}`, title, text: t('vlBegins'), open: `/task/${x.id}`, when: at, ...(pic ? { pic } : {}) });
}

/* ---- on its card ---- */
/** Whether stopping it keeps what came. */
export const stopKeeps = (x: Task): boolean => !!x.meta?.live && (x.state === 'downloading' || x.state === 'metadata') && x.meta.phase !== 'merge';
export const pauseWords = (x: Task): { icon: string; label: string } => (stopKeeps(x) ? { icon: 'stop', label: t('vlStop') } : { icon: 'pause', label: t('pause') });
/** «Begins Thursday, 24 December, 21:00», «On the air», «Kept up to where it was stopped». */
export function liveNote(x: Task): string {
  if (x.kind !== 'video') return ''; if (x.state === 'done') return x.meta?.livePart ? t('vlPart') : x.meta?.liveCut ? t('vlCut') : '';
  if (stopKeeps(x)) return t('vlOn'); const at = soonAt(x); return at === null ? '' : t('vlBeginsAt', { when: whenWords(at) });
}
