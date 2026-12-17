// Subtitle files picked by hand for a video, kept so they come back when the same video is opened again — REX Player
// stores the picked files' addresses per video and adds them again quietly (PlayerPlaybackStateController.kt); a page
// has no lasting address for a picked file, so its bytes are kept instead (IndexedDB, the same store as the saved
// translations): six files a video, 4 MB each at most, the newest 150 videos. The list part is pure (tests/rexsubs.cjs).
import { db } from '../db';

export interface AddedSub { name: string; bytes: Uint8Array; lang?: string; /** Its place on the device, when known (a file handed to mpv by its path). */ path?: string; at: number }
export const ADDED_MAX = 6; export const ADDED_BYTES = 4 * 1024 * 1024; const VIDEOS = 150;
const INDEX = 'subadd:index';
const hash = (s: string): string => { let a = 0x811c9dc5; for (let i = 0; i < s.length; i++) { a ^= s.charCodeAt(i); a = Math.imul(a, 0x01000193) >>> 0; } return a.toString(36); };
const keyOf = (video: string): string => `subadd:${hash(video)}`;
/** The list with `sub` added: the same name replaced, the newest last, `max` kept; too large a file is not kept. */
export function mergeAdded(list: AddedSub[], sub: AddedSub, max = ADDED_MAX): AddedSub[] {
  if (!sub.name || sub.bytes.length > ADDED_BYTES) return list;
  return [...list.filter((x) => x.name !== sub.name), sub].slice(-max);
}
/** The files kept for `video` (its player key). */
export async function addedFor(video: string): Promise<AddedSub[]> { try { return (await db.getMeta<AddedSub[]>(keyOf(video))) ?? []; } catch { return []; } }
export async function keepAdded(video: string, sub: Omit<AddedSub, 'at'>): Promise<void> {
  try {
    const k = keyOf(video); await db.setMeta(k, mergeAdded(await addedFor(video), { ...sub, at: Date.now() }));
    const idx = ((await db.getMeta<string[]>(INDEX)) ?? []).filter((x) => x !== k); idx.push(k);
    for (const old of idx.splice(0, Math.max(0, idx.length - VIDEOS))) void db.deleteMeta(old);
    await db.setMeta(INDEX, idx);
  } catch { /* no room: not kept */ }
}
/** A file taken out of the track list: not added again. */
export async function dropAdded(video: string, name: string): Promise<void> {
  try { const k = keyOf(video); const left = (await addedFor(video)).filter((x) => x.name !== name); if (left.length) await db.setMeta(k, left); else await db.deleteMeta(k); } catch { /* */ }
}
