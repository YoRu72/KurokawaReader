// The episodes and films on this device as one list, whatever brought them: finished downloads that know their show, and
// video files in the library's folders. A file with no show of its own takes that of a download or a played video of the
// same name. Pure (tests/newideas.cjs); read by local/onDevice.ts.
export type DevKind = 'anime' | 'tv' | 'film' | 'other';
export interface DevEp {
  path: string; name: string; size: number;
  /** When it came (ms). */ at: number;
  /** «anime:1», «tv:tt1», «film:tt1», else «n:<the name folded>». */ show: string; title: string; kind: DevKind;
  anilistId?: number; imdbId?: string; season?: number; episode?: number; cover?: string;
  /** The download it is a file of. */ task?: string; file?: number;
  watched: boolean; pos: number; duration: number; /** When it was last played (0: never). */ playedAt: number;
}
export interface RawEp { path: string; name: string; size: number; at: number; title: string; anilistId?: number; imdbId?: string; season?: number; episode?: number; cover?: string; task?: string; file?: number; watched?: boolean }
export interface Played { pos: number; duration: number; watched?: boolean; at: number; anilistId?: number; imdbId?: string; season?: number; episode?: number; show?: string; cover?: string }

export const nameKey = (s: string): string => s.toLowerCase().normalize('NFKC').replace(/\b(season|s)\s*\d+\b|\b\d+(st|nd|rd|th)\s+season\b/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const idKey = (x: { anilistId?: number; imdbId?: string; season?: number; episode?: number }): { show: string; kind: DevKind } | null =>
  x.anilistId ? { show: `anime:${x.anilistId}`, kind: 'anime' } : x.imdbId ? (x.season === undefined && x.episode === undefined ? { show: `film:${x.imdbId}`, kind: 'film' } : { show: `tv:${x.imdbId}`, kind: 'tv' }) : null;

/** One list: each file once (a download's entry before the folder's), its show, and what the player remembers of it. */
export function assemble(raw: RawEp[], playedOf: (e: RawEp) => Played | undefined, seen: (imdbId: string, season?: number, episode?: number) => boolean): DevEp[] {
  const byPath = new Map<string, RawEp>(); const norm = (p: string) => p.replace(/\\/g, '/');
  for (const e of raw) { const k = norm(e.path); const had = byPath.get(k); if (!had || (!had.task && e.task)) byPath.set(k, e); }
  const list = [...byPath.values()].map((e) => { const m = playedOf(e); return { e: { ...e, anilistId: e.anilistId ?? m?.anilistId, imdbId: e.imdbId ?? m?.imdbId, season: e.season ?? m?.season, episode: e.episode ?? m?.episode, cover: e.cover ?? m?.cover, title: (e.anilistId || e.imdbId ? e.title : m?.show) || e.title }, m }; });
  // (The names of what is known: a file beside it with the same name and season is the same show's.)
  const known = new Map<string, RawEp>();
  for (const { e } of list) if (idKey(e)) { known.set(`${nameKey(e.title)}|${e.season ?? 1}`, e); const own = nameKey(e.name.replace(/\.[^.]+$/, '').replace(/^\[[^\]]*\]\s*/, '').replace(/\s*[-–]\s*\d+.*$|\bs\d+e\d+.*$/i, '')); if (own) known.set(`${own}|${e.season ?? 1}`, e); }
  return list.map(({ e, m }) => {
    let id = idKey(e); let from: RawEp = e;
    if (!id) { const k = known.get(`${nameKey(e.title)}|${e.season ?? 1}`); if (k) { from = k; id = idKey(k.anilistId ? { anilistId: k.anilistId } : { ...k, episode: e.episode ?? k.episode }); } }
    const show = id ?? { show: `n:${nameKey(e.title)}|${e.season ?? 1}`, kind: 'other' as const };
    // (An anime's season is its own title there: «S2» in a file's name would make two of one episode.)
    const imdb = from.imdbId; const season = show.kind === 'anime' ? undefined : e.season;
    return { path: e.path, name: e.name, size: e.size, at: e.at, title: from.title || e.title, ...show, anilistId: from.anilistId, imdbId: imdb, season, episode: e.episode, cover: e.cover ?? from.cover, task: e.task, file: e.file,
      watched: !!(e.watched || m?.watched || (imdb && show.kind !== 'anime' && seen(imdb, e.season, e.episode))), pos: m?.pos ?? 0, duration: m?.duration ?? 0, playedAt: m?.at ?? 0 };
  });
}
export interface DevShow { show: string; kind: DevKind; title: string; cover?: string; anilistId?: number; imdbId?: string; eps: DevEp[]; bytes: number; watched: DevEp[]; watchedBytes: number }
/** The list by show, the one that holds most first; episodes in order. */
export function byShow(list: DevEp[]): DevShow[] {
  const m = new Map<string, DevShow>();
  for (const e of list) {
    const g = m.get(e.show) ?? { show: e.show, kind: e.kind, title: e.title, cover: e.cover, anilistId: e.anilistId, imdbId: e.imdbId, eps: [], bytes: 0, watched: [], watchedBytes: 0 };
    g.eps.push(e); g.bytes += e.size; g.cover ??= e.cover; if (e.watched) { g.watched.push(e); g.watchedBytes += e.size; } m.set(e.show, g);
  }
  for (const g of m.values()) { const o = (a: DevEp, b: DevEp) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 1e9) - (b.episode ?? 1e9) || a.name.localeCompare(b.name, undefined, { numeric: true }); g.eps.sort(o); g.watched.sort(o); }
  return [...m.values()].sort((a, b) => b.bytes - a.bytes || a.title.localeCompare(b.title));
}
