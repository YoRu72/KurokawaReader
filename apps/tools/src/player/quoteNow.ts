// «Quote card» from the player's picture sheet: the frame on screen without its subtitles, and the line said over it
// (or the last one, when nobody is speaking), given to views/quoteCard.ts, where the words can be changed.
import type { PlayerSource } from './source';
import { epLabel } from '../views/epLabel';

/** The line at `t`, else the last one that ended up to 15 s before; '' for none. Pure (tests/newideas.cjs). */
export function lineAt(cues: { start: number; end: number; text: string }[], t: number): string {
  const now = cues.filter((c) => c.start <= t && c.end > t); const last = now.length ? now : cues.filter((c) => c.end <= t && t - c.end <= 15).slice(-1);
  return last.map((c) => c.text.replace(/\{[^}]*\}|<[^>]*>/g, '').replace(/\\[Nn]/g, '\n').trim()).filter(Boolean).join('\n');
}
export async function quoteNow(o: { src: PlayerSource; frame: Blob; text: string; at: number }): Promise<void> {
  const m = o.src.task?.meta ?? o.src.meta; const Q = await import('../views/quoteCard');
  await Q.quoteCard({ frame: o.frame, text: o.text, title: m?.title || o.src.name, ep: epLabel({ kind: m?.imdbId && !m.anilistId ? 'tv' : 'anime', season: m?.season, episode: m?.episode }), at: o.at });
}
