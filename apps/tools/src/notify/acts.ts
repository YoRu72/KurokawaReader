// What a notice's buttons do. Loaded when one is pressed.
import { getEngine } from '../engine';
import { navigate } from '../router';
import { toast } from '../ui/dom';
import type { LogRow } from '../manga/updates';
import type { Act, ActId, Note } from './rules';
import { openPage } from './notify';

const rowsOf = (n: Note): LogRow[] => (n.items ?? []).map((i) => i.d as LogRow | undefined).filter((r): r is LogRow => !!r && typeof r.u === 'string');
export async function act(a: Act, n: Note): Promise<void> {
  switch (n.kind) {
    case 'chapters': return chapters(a, n);
    case 'episodes': return episodes(a, n);
    case 'videos': return videos(a, n);
    case 'done': case 'failed': return n.key === 'manga:chapters' ? onChapters(a.id) : n.key.startsWith('file:') ? onFile(n.key.slice(5), n.kind === 'done') : onTask(n.key, a.id);
    case 'app': return void (await import('../updates')).openOffer(n.key);
    case 'lists': return navigate(n.open);
    default: return openPage(n.open);
  }
}
async function chapters(a: Act, n: Note): Promise<void> {
  const rows = rowsOf(n); if (a.id === 'open' || !rows.length) return openPage(n.open);
  const m = await import('../views/manga/updateActs'); if (a.id === 'read') { openPage(n.open); await m.read(n.key, rows); } else if (a.id === 'markRead') await m.markRead(n.key, rows, n.title); else if (a.id === 'download') await m.download(n.key, rows, n.title);
}
/** The key says which: `anime:<id>` or `tv:<id>`. */
async function episodes(a: Act, n: Note): Promise<void> {
  const [kind, ...rest] = n.key.split(':'), mid = rest.join(':'), first = n.items?.find((i) => i.n !== undefined); openPage(n.open); if (a.id === 'open' || !first) return;
  if (a.id === 'play') { await (await import('../library/queuePlay')).playItem({ kind: kind === 'anime' ? 'anime' : 'tv', mid, ...(kind === 'anime' ? {} : { type: 'series' as const, season: first.s ?? 1 }), episode: first.n, name: n.title } as Parameters<typeof import('../library/queuePlay')['playItem']>[0]); return; }
  if (a.id === 'download' && kind === 'anime') { const x = await (await import('../anilist')).media(Number(mid)); await (await import('../views/animeEntry')).torrentSheet(x, first.n!, 'download'); }
}
/** New ones of the followed channels: all of them, or the list to pick from. (One that has begun: `begin:<the download>`.) */
async function videos(a: Act, n: Note): Promise<void> {
  if (n.key.startsWith('begin:')) return onTask(n.key.slice(6), 'open'); if (a.id !== 'download') return openPage(n.open);
  const F = await import('../video/follow'), keys = new Set((n.items ?? []).map((i) => i.k)), k = await F.takeNew(F.news().filter((x) => keys.has(x.k))); const { t, localDigits } = await import('../i18n'); toast(k ? t('fvAdded', { n: localDigits(k) }) : t('fvNone')); if (k) openPage('/');
}
/** A download, by its own name in the engine: one that is no more does nothing but show the list. */
export async function onTask(id: string, a: ActId): Promise<void> {
  if (id === 'manga-done' || id === 'manga-failed') return onChapters(a);
  const e = getEngine(), x = (await e.list().catch(() => [])).find((y) => y.id === id); if (!x) { navigate('/'); return; }
  if (a === 'again') { await e.resume(id).catch((er: unknown) => toast(String((er as Error).message ?? er), 'error')); return openPage(`/task/${id}`); }
  if (a === 'folder' && e.open) { await Promise.resolve(e.open(id, -1)).catch((er: unknown) => toast(String((er as Error).message ?? er), 'error')); return; }
  openPage(`/task/${id}`);
}
/** The queue of chapters; `again`: those that failed are tried once more (one that waits for its site is not among them). */
async function onChapters(a: ActId): Promise<void> {
  openPage('/manga/downloads'); if (a !== 'again') return; const J = await import('../manga/jobs'); if (!(await J.startJobs())) return;
  await J.resumeJobs(J.mangaJobs().filter((j) => j.error && j.error !== 'needs-page' && j.pause !== 'user' && J.jobShown(j)).map((j) => j.id)).catch((er: unknown) => toast(String((er as Error).message ?? er), 'error'));
}
async function onFile(path: string, there: boolean): Promise<void> {
  if (!there) return navigate('/'); const N = await import('../native'), p = N.ktPlugin() as unknown as { openWith?(o: { path: string }): Promise<unknown> } | null;
  try { if (p?.openWith) await p.openWith({ path }); else await N.openFolder(path); } catch (er) { toast(String((er as Error).message ?? er), 'error'); }
}
