// The play queue's actions, loaded when first used (the store itself is library/queue.ts): an item started — its
// streams picked as the next-episode rules pick them (src/streams/nextUp.ts goNext), else its list —, added or taken
// off with a word and Undo, and what the player remembers as watched (the pruning's input).
import { t } from '../i18n';
import { toast } from '../ui/dom';
import { offerUndo } from '../ui/undo';
import * as Q from './queue';

/** A title (a card, a title page) and maybe one of its episodes, as a queue item. */
export function itemFor(x: { kind: Q.QueueKind; id: string; type?: 'movie' | 'series'; name: string; poster?: string }, ep?: { season?: number; episode: number }): Q.QueueNew {
  return { kind: x.kind, mid: x.id, ...(x.kind === 'tv' ? { type: x.type ?? (ep ? 'series' : 'movie') } : {}), name: x.name, ...(x.poster ? { poster: x.poster } : {}), ...(ep ? { season: ep.season ?? 1, episode: ep.episode } : {}) };
}
/** In or out of the queue, said (with Undo); true when it is in now. */
export function toggleQueued(x: Q.QueueNew): boolean {
  const snap = Q.snapshot(); const was = Q.isQueued(x);
  if (!was && Q.queue().length >= Q.QUEUE_MAX) { toast(t('queueFull'), 'error'); return false; }
  const on = Q.toggle(x);
  offerUndo(on ? t('queueAdded') : t('queueRemoved'), () => Q.restore(snap));
  return on;
}
/** What the player remembers of each video (the pruning's «watched since queued»). */
export async function seenNow(): Promise<Q.Watched[]> { try { return (await import('../player/prefs')).history(); } catch { return []; } }
export async function pruneNow(): Promise<number> { return Q.pruneWatched(await seenNow()); }

/** The film or episode an item stands for, ready to play (null: none — not aired, or the series is all seen). */
export async function upOf(it: Q.QueueItem): Promise<import('../streams/nextUp').NextUp | null> {
  if (it.kind === 'anime') { const id = Number(it.mid); if (!id) return null; return (await import('../anime/watch')).upAnime(id, it.episode); }
  return (await import('../views/tvTitle')).queuedUpTv(it.mid, it.type ?? (it.episode !== undefined ? 'series' : 'movie'), it.season, it.episode);
}
/** An item played: `leave` first (the player closed), then its stream picked by itself or its list. Nothing to play:
 *  said, and false. */
export async function playItem(it: Q.QueueItem, leave: () => void = () => undefined): Promise<boolean> {
  const n = await upOf(it).catch(() => null);
  if (!n) { toast(t('queueNothing', { name: `⁨${it.name}⁩` }), 'error', 4000); return false; }
  const N = await import('../streams/nextUp'); N.goNext(n, leave); return true;
}
