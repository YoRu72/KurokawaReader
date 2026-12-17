// (S6b) Subtitles corrected by live sync and saved as tracks of their own, kept on the device (IndexedDB) per video —
// at most 3 a video, the last 100 videos — so «Synced (SRT) · name» is there again the next time it plays.
import { db } from '../db';

export interface Kept { name: string; text: string; lang?: string }
const INDEX = 'ktsynced:index';
export async function keepSynced(video: string, k: Kept): Promise<void> {
  try {
    const mine = ((await db.getMeta<Kept[]>(`ktsynced:${video}`)) ?? []).filter((x) => x.name !== k.name);
    await db.setMeta(`ktsynced:${video}`, [...mine, k].slice(-3));
    const idx = ((await db.getMeta<string[]>(INDEX)) ?? []).filter((x) => x !== video); idx.push(video);
    for (const old of idx.splice(0, Math.max(0, idx.length - 100))) await db.deleteMeta(`ktsynced:${old}`).catch(() => undefined);
    await db.setMeta(INDEX, idx);
  } catch { /* not kept */ }
}
export async function keptFor(video: string): Promise<Kept[]> { try { return (await db.getMeta<Kept[]>(`ktsynced:${video}`)) ?? []; } catch { return []; } }
