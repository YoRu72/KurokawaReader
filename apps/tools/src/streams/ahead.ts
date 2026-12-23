// The next episode fetched while one plays (the switch «Fetch the next episode while watching», off unless turned on) or
// its link made ready: always from the batch in use when that holds it — its own file raised in the same torrent —, never
// the same episode again and never a second release beside the batch. An anime with no batch in use: its best release.
import { getEngine } from '../engine';
import type { WatchTarget } from './autoplay';
import { batchInUse, covers, releaseOfBatch, sameBatch, taskOfBatch } from './batch';
import { fileComplete } from '../player/source';

type Place = { anilistId?: number; imdbId?: string; season?: number; episode?: number };
const asked = new Set<string>();
/** The episode after `m` as the player's next would play it. */
async function nextTarget(m: Place): Promise<WatchTarget | null> { const N = await import('./nextUp'); return (await N.nextOf(m))?.w ?? null; }

export async function fetchNext(m: Place): Promise<void> {
  if (!m.episode) return; const key = `${m.anilistId ?? m.imdbId}:${m.season ?? ''}:${m.episode}`; if (asked.has(key)) return; asked.add(key);
  const w = await nextTarget(m).catch(() => null); if (!w || w.episode === undefined) { asked.delete(key); return; }
  const say = async () => { const [{ toast }, { t, localDigits }] = await Promise.all([import('../ui/dom'), import('../i18n')]); toast(t('preloadedNext', { n: localDigits(w.episode!) })); };
  if (await w.here?.()) return;
  const b = batchInUse(w.parentId);
  if (b && covers(w.parentId, b, w.season, w.episode)) { if (await raise(w, b.hash)) await say(); return; }
  // (Not in the batch, or no batch: a series' next episode is left to be asked for when it is wanted.)
  if (m.anilistId && w.parentId.startsWith('anime:') && await (await import('../anime/watch')).preloadNext(m.anilistId, w.episode)) await say();
}
/** The next episode's file of the torrent in use wanted after the one playing. False: nothing to fetch (its link asked
 *  of a service or an add-on when it is played, the file here already, or not in the torrent). */
async function raise(w: WatchTarget, hash: string): Promise<boolean> {
  const eng = getEngine(); const task = taskOfBatch(await eng.list().catch(() => []), hash, w.fileOf);
  if (!task) { await warm(w.parentId, w.season, w.episode!); return false; }
  const i = w.fileOf?.(task) ?? -1; const f = task.files.find((x) => x.index === i);
  if (!f || fileComplete(task, i) || f.priority > 0 || !eng.setFiles) return false;
  // (The one playing stays first, the others as they were.)
  await eng.setFiles(task.id, task.files.map((x) => (x.index === i ? 1 : x.priority) as 0 | 1 | 2));
  if (task.state === 'paused') await eng.resume(task.id).catch(() => undefined);
  return true;
}
/** The batch's link for the next episode made ready at the services (Settings → Streaming); true when the batch in use
 *  holds the episode, so that no other source is looked for. */
export async function warm(parentId: string, season: number | undefined, episode: number): Promise<boolean> {
  const b = sameBatch(parentId, season, episode); if (!b || b.direct) return false;
  if (taskOfBatch(await getEngine().list().catch(() => []), b.hash)) return true;
  const R = await import('./resolve'); const services = await R.streamServices(); if (!services.length) return true;
  const { fromRelease } = await import('./parse'); const item = fromRelease(releaseOfBatch(b), { id: 'batch', name: b.provider, kind: 'provider' });
  await R.checkCached(item, services, new AbortController().signal); await R.prepareTop([item], R.hintOf({ season, episode }));
  return true;
}
