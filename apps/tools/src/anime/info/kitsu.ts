// The stand-in: a show's episodes (titles, dates, pictures) from a second catalogue, asked only when the episode host
// failed or has none, and its viewers' mark, asked when the statistics are looked at. Asked by its own number, which the
// id host gives.
import { idNum, realTitle, summaryText } from './anizip';
import { merged } from './merge';
import { peek } from './store';
import type { Answer, EpPart, Source } from './types';

const DAY = 86400000; const API = 'https://kitsu.app/api/edge/anime/'; const PAGE = 20;
const own = (id: number): number | undefined => (id > 0 ? merged(peek(id)).ids.kitsu : undefined);
type RawEp = { attributes?: { titles?: Record<string, string | null>; canonicalTitle?: string | null; number?: number; airdate?: string | null; length?: number | null; synopsis?: string | null; description?: string | null; thumbnail?: { small?: string; medium?: string; large?: string; original?: string } | null } };
export function readEpisodes(body: string): { eps: Record<string, EpPart>; count: number } {
  const j = JSON.parse(body) as { data?: RawEp[]; meta?: { count?: number } }; if (!Array.isArray(j?.data)) throw new Error('not an answer');
  const eps: Record<string, EpPart> = {};
  for (const { attributes: a } of j.data) {
    const n = idNum(a?.number); if (!a || !n) continue; const T = a.titles ?? {}; const pic = a.thumbnail?.medium || a.thumbnail?.small || a.thumbnail?.large || a.thumbnail?.original;
    const k = realTitle(T.en || T.en_us || a.canonicalTitle), x = realTitle(T.en_jp), ja = realTitle(T.ja_jp), ov = summaryText(a.synopsis ?? a.description);
    const e: EpPart = { ...(k || x || ja ? { t: { ...(k ? { k } : {}), ...(x ? { x } : {}), ...(ja ? { ja } : {}) } } : {}), ...(/^https:/.test(pic ?? '') ? { img: pic! } : {}), ...(a.airdate ? { air: a.airdate.slice(0, 10) } : {}), ...(a.length ? { rt: a.length } : {}), ...(ov ? { ov } : {}) };
    if (Object.keys(e).length) eps[n] = e;
  }
  return { eps, count: Number(j.meta?.count) || 0 };
}
export const kitsu: Source = {
  id: 'kitsu', host: 'kitsu.app', url: (id) => (own(id) ? `${API}${own(id)}/episodes` : null), read: (b): Answer => ({ eps: readEpisodes(b).eps }),
  async load(id, get) {
    const page = (i: number) => get(`${API}${own(id)}/episodes?page%5Blimit%5D=${PAGE}&page%5Boffset%5D=${i * PAGE}&sort=number`, readEpisodes);
    const first = await page(0); if (!first) return { none: true }; const eps = first.eps; const n = Math.ceil(first.count / PAGE);
    // (A very long show: its first forty and its newest eighty. It is a stand-in, not the list itself.)
    const rest = Array.from({ length: Math.max(0, n - 1) }, (_, i) => i + 1).filter((i) => n <= 6 || i < 2 || i >= n - 4);
    // (A page that did not come leaves a gap: shown with it, and asked for again the next time.)
    let gap = false; for (const p of await Promise.all(rest.map((i) => page(i).catch(() => { gap = true; return null; })))) Object.assign(eps, p?.eps);
    return { eps, ...(gap ? { stale: true } : {}) };
  },
  fresh: (p, now, h) => { const age = now - p.at; return !p.stale && age >= 0 && age < (h?.airing ? 1 : 30) * DAY; },
};
export function readScore(body: string): Answer {
  const a = (JSON.parse(body) as { data?: { attributes?: { averageRating?: string | number | null } } })?.data?.attributes; if (!a) throw new Error('not an answer');
  const s = Math.round(Number(a.averageRating)); return s > 0 && s <= 100 ? { score: s } : {};
}
export const kscore: Source = {
  id: 'kscore', host: 'kitsu.app', url: (id) => (own(id) ? `${API}${own(id)}?fields%5Banime%5D=averageRating` : null), read: readScore,
  fresh: (p, now, h) => { const age = now - p.at; return !p.stale && age >= 0 && age < (h?.airing ? 3 : 30) * DAY; },
};
