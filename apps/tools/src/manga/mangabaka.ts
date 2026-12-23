// MangaBaka: a catalogue that knows the ids the others use for the same work, and has covers in many languages. Only an
// extra: closed or failing, everything goes on without it. Its published limits: 30 searches a minute and 180 of anything
// else, five at once; kept well under here, since they count for everybody behind one address.
import type { Net } from '../anilist';
import { kept, makeCatalogue, queueOf, type Params } from './catalogue';
import { mbFacts, type MbSeries } from './facts';
import type { Work, WorkFacts } from './types';

const queue = queueOf('MangaBaka', 120, 5, 2); const searching = queueOf('MangaBaka search', 24, 4, 1);
const mb = makeCatalogue('MangaBaka', 'https://api.mangabaka.org/v1', queue);
/** A search of its own making, in the searches' queue (askMangaBaka.ts). */
export const mbFind = (params: Params, net?: Net): Promise<{ data?: MbSeries[] | null; pagination?: { count?: number; next?: string | null } | null } | null> => mb.get('/series/search', params, net, searching);
export const mbClosed = (): number => mb.closed();
const live = (s: MbSeries | null | undefined): s is MbSeries => !!s?.id && s.state !== 'deleted' && s.state !== 'merged' && !s.merged_with;

export async function mbSearch(title: string, net?: Net, limit = 10): Promise<WorkFacts[]> {
  const q = title.trim(); if (!q) return [];
  const r = await mb.get<{ data?: MbSeries[] | null }>('/series/search', [['q', q], ['limit', limit]], net, searching); return (r?.data ?? []).filter(live).map(mbFacts);
}
export async function mbById(id: number, net?: Net, hops = 3): Promise<WorkFacts | null> {
  const s = await kept(`mb:${id}`, 7, async () => (await mb.get<{ data?: MbSeries }>(`/series/${id}`, [], net))?.data ?? null); if (!s) return null;
  // (Two entries of one work were joined: the one that is left.)
  if (s.merged_with && hops > 0) return mbById(s.merged_with, net, hops - 1);
  return live(s) ? mbFacts(s) : null;
}
const SITES = [['al', 'anilist'], ['mal', 'my-anime-list'], ['mu', 'manga-updates'], ['kt', 'kitsu']] as const;
/** What it has of a work, by any id known of it. Null: it does not know them. */
export async function mbOf(w: Pick<Work, 'ids'>, net?: Net): Promise<WorkFacts | null> {
  if (w.ids.mb) return mbById(w.ids.mb, net);
  for (const [k, site] of SITES) {
    const id = w.ids[k]; if (!id) continue;
    const list = await kept(`mb:${site}:${id}`, 7, async () => (await mb.get<{ data?: { series?: MbSeries[] | null } }>(`/source/${site}/${encodeURIComponent(id)}`, [], net))?.data?.series ?? []);
    const s = list.find(live); if (s) return mbFacts(s); const moved = list.find((x) => x.merged_with)?.merged_with; if (moved) return mbById(moved, net);
  }
  return null;
}

export interface MbImage { id: number; index?: string | null; type?: string | null; language?: string | null; note?: string | null; content_rating?: string | null; hashes?: { sha256?: string | null } | null; image?: { raw?: { url?: string | null; width?: number | null; height?: number | null } | null; x250?: { x1?: string | null } | null; x350?: { x1?: string | null } | null } | null }
// (One Piece has 1,073 pictures: 22 pages.)
const PAGES = 40;
/** Every picture it has of a series, all the pages of the list. */
export async function mbImages(id: number, net?: Net): Promise<MbImage[]> {
  return kept(`mb:img:${id}`, 7, async () => {
    const out: MbImage[] = [];
    for (let page = 1; page <= PAGES; page++) { const r = await mb.get<{ data?: MbImage[] | null; pagination?: { next?: string | null } | null }>(`/series/${id}/images`, [['limit', 50], ['page', page]], net); out.push(...(r?.data ?? [])); if (!r?.data?.length || !r.pagination?.next) break; }
    return out;
  });
}
