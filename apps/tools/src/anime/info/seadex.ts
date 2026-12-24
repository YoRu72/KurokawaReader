// The releases recommended for a show, by their hash: a found release is marked only when its hash is one of these, and
// nothing is ever added to the list from here. A row without a public hash (a private tracker's) is not kept.
import type { Answer, Pick, Source } from './types';

const DAY = 86400000;
type Raw = { items?: { expand?: { trs?: ({ infoHash?: string; isBest?: boolean } | null)[] } }[] };
export function readPicks(body: string): Record<string, Pick> {
  const j = JSON.parse(body) as Raw; if (!Array.isArray(j?.items)) throw new Error('not an answer'); const out: Record<string, Pick> = {};
  for (const r of j.items.flatMap((x) => x?.expand?.trs ?? [])) { const k = String(r?.infoHash ?? '').toLowerCase(); if (/^[0-9a-f]{40}$/.test(k) && out[k] !== 'best') out[k] = r!.isBest ? 'best' : 'alt'; }
  return out;
}
export const seadex: Source = {
  id: 'seadex', host: 'seadex.moe', wait: 8000,
  url: (id) => (id > 0 ? `https://seadex.moe/api/collections/entries/records?filter=${encodeURIComponent(`alID="${id}"`)}&expand=trs` : null),
  read: (b): Answer => ({ picks: readPicks(b) }),
  fresh: (p, now, h) => { const age = now - p.at; return !p.stale && age >= 0 && age < (h?.airing ? 1 : 14) * DAY; },
};
