// Subtitle and audio files the reader adds to a video by hand, kept by their place (a path, or the content:// address
// the phone's picker gives) in the video's memory and put back when it opens again — the subtitle read and loaded as
// any other, the audio file added to mpv (`audio-add`), the one that was playing chosen again. A file gone since is
// passed over without a word. Loaded only when the reader adds a file or a video remembers one.
import { t } from '../i18n';
import { toast } from '../ui/dom';
import { memoryOf, remember } from './prefs';
import type { MpvControl } from './mpv';

/** At most this many files of each kind remembered per video (the newest kept). */
export const EXT_MAX = 8;
/** A place a file can be read from again: an absolute path (a phone's, a computer's) or the phone's content address. */
export const isPlace = (p: unknown): p is string => typeof p === 'string' && p.length < 2048 && /^(\/|content:\/\/|file:\/\/|[A-Za-z]:[\\/]|\\\\)/.test(p) && !/[\r\n\0]/.test(p);
/** A place's file name. */
export const placeName = (p: string): string => { let d = p; try { d = decodeURIComponent(p); } catch { /* as it is */ } return d.split(/[\\/]/).pop() || p; };
/** The list with `place` last (newest), once, at most EXT_MAX. */
export function withPlace(list: string[] | undefined, place: string): string[] { return [...(list ?? []).filter((x) => x !== place && isPlace(x)), place].slice(-EXT_MAX); }

/** Remembered for this video: an added subtitle or audio file (and, for audio, that it is the one playing). */
export function rememberExt(key: string, kind: 'sub' | 'audio', place: string): void {
  if (!isPlace(place)) return; const m = memoryOf(key);
  if (kind === 'sub') remember(key, { extSubs: withPlace(m?.extSubs, place) }); else remember(key, { extAudio: withPlace(m?.extAudio, place), extAudioOn: place });
}
/** The phone's or the computer's file picker, by place: null when cancelled, undefined when this build has none. */
export async function pickPlace(): Promise<string | null | undefined> {
  const A = await import('../archives'); const d = window.kurokawaTools as unknown as { pickFile?: unknown } | undefined; const { ktPlugin } = await import('../native');
  if (!d?.pickFile && !(ktPlugin() as unknown as { pickFile?: unknown } | null)?.pickFile) return undefined;
  try { return (await A.pickFiles(false))[0] ?? null; } catch { return null; }
}
/** A subtitle file picked by place and read: its place, name and bytes; null cancelled or unreadable; undefined: no picker. */
export async function pickAndRead(): Promise<{ place: string; name: string; bytes: Uint8Array } | null | undefined> {
  const place = await pickPlace(); if (place === undefined) return undefined; if (!place) return null;
  const b = await readPlace(place); return b ? { place, name: placeName(place), bytes: b } : null;
}
export async function readPlace(place: string): Promise<Uint8Array | null> { if (!isPlace(place)) return null; return (await import('./files')).readLocal(place).catch(() => null); }

/** «Add an audio file»: picked, added to mpv and chosen, remembered for this video. */
export async function addAudioFile(mpv: MpvControl, key: string): Promise<boolean> {
  const place = await pickPlace(); if (place === undefined) { toast(t('audioAddNone'), 'error'); return false; } if (!place) return false;
  try { await mpv.exec('audio-add', place, 'select', placeName(place)); } catch { toast(t('audioAddFailed'), 'error'); return false; }
  rememberExt(key, 'audio', place); toast(t('audioAdded', { name: placeName(place) })); return true;
}
/** The remembered audio files added again when the video opens (the one that was playing chosen). */
export function reattachAudio(mpv: MpvControl, key: string): void {
  const m = memoryOf(key); for (const p of m?.extAudio ?? []) if (isPlace(p)) void mpv.exec('audio-add', p, p === m?.extAudioOn ? 'select' : 'auto', placeName(p)).catch(() => undefined);
}
