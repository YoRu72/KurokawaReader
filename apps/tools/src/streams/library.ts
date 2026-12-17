// What the user's debrid accounts already hold, as streams of the title asked (Harbor's streams/library.ts, MIT): each
// service's ready torrents (one listing, kept five minutes, shared with the cache check) matched to the film or the
// episode by a file's name, else the torrent's name, else — a season folder of plainly numbered files — the episode's
// place among its videos. A match is a stream held by that service: cached, and marked as in the library.
import { parseFilename } from '../anime/anitomy';
import { VIDEO_EXT_RE } from '../debrid/episode';
import { DEBRID_NAMES, magnetFromHash, type Debrid, type DebridId, type DebridTorrent } from '../debrid';
import { fromRelease, type StreamItem, type SourceKind } from './parse';

export interface LibraryQuery { type: 'movie' | 'series'; title: string; year?: number; season?: number; episode?: number }
export interface LibraryMatch { fileIdx?: number; name: string; size: number }

const NON_EPISODE = /(?:^|[^a-z0-9])(?:ncop|nced|creditless|opening|ending|preview|trailer|extras?|special|sample|menu|bonus|interview|making|scan|booklet|ost)(?:[^a-z0-9]|$)/i;
/** A title as compared: lower case, accents and punctuation and spaces gone. */
export const normalize = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[\s.\-_()[\]:;,!?'"‘’“”–—&]+/g, '');
const base = (p: string): string => p.split(/[\\/]/).pop() ?? p;
/** What may follow the title's own name in a file's (as streams/sites.ts fits() reads it): a country, a year, a season word. */
const TAIL = /^(?:us|uk|gb|au|nz|ca|ie|(?:19|20)\d{2}|s\d{1,2}|seasons?\d{0,2}|saison|temporada|staffel|complete)*$/;
/** The title asked (`a`) and a name's (`b`) the same work: equal, or the name's the title's with only a country, a year
 *  or a season word after it (or more of it in another script), or a nearly whole cut of it. «Supernatural» is not «Up»,
 *  «Lost in Space» not «Lost». */
const sameTitle = (a: string, b: string): boolean => {
  const x = normalize(a); const y = normalize(b);
  if (x.length < 2 || y.length < 2) return false;
  if (x === y) return true;
  if (y.startsWith(x)) { const rest = y.slice(x.length); return TAIL.test(rest) || /^[^\x00-\x7f]+$/.test(rest); }
  return y.length >= 4 && x.startsWith(y) && y.length >= x.length * 0.8;
};

/** One name read against the title asked (Harbor's checkText): a film a year off by more than one, another season or
 *  another episode, or a series' name naming neither season nor episode, is not it. */
export function nameMatches(text: string, q: LibraryQuery): boolean {
  const p = parseFilename(base(text));
  if (q.type === 'movie' && q.year != null && p.year != null && Math.abs(p.year - q.year) > 1) return false;
  if (q.season != null && p.season != null && (q.season < p.season || q.season > (p.seasonEnd ?? p.season))) return false;
  if (q.episode != null && p.episode != null && (q.episode < p.episode || q.episode > (p.episodeEnd ?? p.episode))) return false;
  if (q.type === 'series' && (q.season != null || q.episode != null) && p.season == null && p.episode == null) return false;
  return sameTitle(q.title, p.title || base(text));
}

/** The file of a ready torrent that is the film or the episode, or null. */
export function matchEntry(e: Pick<DebridTorrent, 'name' | 'files' | 'size'>, q: LibraryQuery): LibraryMatch | null {
  const files = e.files ?? [];
  // (A file's own name first: a pack's file names the episode, a collection's file the film — its largest copy.)
  const hits = files.map((f, i) => ({ f, i })).filter((x) => (files.length === 1 || VIDEO_EXT_RE.test(x.f.name)) && !NON_EPISODE.test(base(x.f.name)) && nameMatches(x.f.name, q));
  if (q.type === 'movie') hits.sort((a, b) => b.f.size - a.f.size);
  if (hits[0]) return { fileIdx: hits[0].i, name: base(hits[0].f.name), size: hits[0].f.size };
  if (nameMatches(e.name, q)) {
    const vids = files.map((f, i) => ({ f, i })).filter((x) => VIDEO_EXT_RE.test(x.f.name) && !NON_EPISODE.test(base(x.f.name)));
    // (A series' torrent named for the season, with several videos and none of them the episode: not it.)
    if (q.type === 'series' && q.episode != null && vids.length > 1 && parseFilename(base(e.name)).episode == null) return positional(e, q);
    const big = vids.sort((a, b) => b.f.size - a.f.size)[0];
    return big ? { fileIdx: big.i, name: base(big.f.name), size: big.f.size } : { name: e.name, size: e.size };
  }
  return positional(e, q);
}

/** A season folder of plainly numbered files («01.mkv», «Show 01.mkv»): the episode's place among its videos, the
 *  torrent's own name naming the title (and no other season). */
function positional(e: Pick<DebridTorrent, 'name' | 'files'>, q: LibraryQuery): LibraryMatch | null {
  if (q.type !== 'series' || q.episode == null) return null;
  const files = e.files ?? []; if (files.length < 2) return null;
  const pe = parseFilename(base(e.name));
  if (!sameTitle(q.title, pe.title || e.name)) return null;
  if (q.season != null && pe.season != null && (q.season < pe.season || q.season > (pe.seasonEnd ?? pe.season))) return null;
  // (Several seasons in one torrent: places are not episodes.)
  if (pe.seasonEnd != null && pe.seasonEnd !== pe.season) return null;
  const vids = files.map((f, i) => ({ f, i })).filter((x) => VIDEO_EXT_RE.test(x.f.name) && !NON_EPISODE.test(base(x.f.name)));
  if (vids.length < 2) return null;
  // (Files that carry their own numbers were read by name already: their places say nothing more.)
  if (vids.some((x) => { const p = parseFilename(base(x.f.name)); return p.episode != null && sameTitle(q.title, p.title); })) return null;
  vids.sort((a, b) => a.f.name.localeCompare(b.f.name, undefined, { numeric: true, sensitivity: 'base' }));
  const at = vids[q.episode - 1]; if (!at) return null;
  return { fileIdx: at.i, name: base(at.f.name), size: at.f.size };
}

/** The streams the services' libraries hold for the title, one per torrent and file (held by several services:
 *  one stream, each of them marked). */
export function libraryItems(lists: { id: DebridId; entries: DebridTorrent[] }[], q: LibraryQuery, src: { id: string; name: string; kind: SourceKind }): StreamItem[] {
  const by = new Map<string, StreamItem>();
  for (const { id, entries } of lists) for (const e of entries) {
    const hash = e.hash?.toLowerCase(); if (!hash || !/^[a-f0-9]{40}$/.test(hash)) continue;
    const m = matchEntry(e, q); if (!m) continue;
    const k = `${hash}:${m.name}`; const had = by.get(k);
    if (had) { had.cached[id] = true; (had.inLibrary ??= {})[id] = true; continue; }
    // (No file index: the services number their files their own way; the episode's file is found again by its name.)
    const it = fromRelease({ title: m.name, link: `${magnetFromHash(hash)}&dn=${encodeURIComponent(m.name)}`, hash, size: m.size, seeders: 0, leechers: 0, downloads: 0, accuracy: 'high', provider: DEBRID_NAMES[id], hints: { filename: m.name } }, src);
    it.cached = { [id]: true }; it.inLibrary = { [id]: true }; it.libraryFile = m.name; by.set(k, it);
  }
  return [...by.values()];
}

/** The library streams of a title from the services given (a service that fails is left out). */
export async function libraryStreams(services: Debrid[], q: LibraryQuery, src: { id: string; name: string; kind: SourceKind }, signal?: AbortSignal): Promise<StreamItem[]> {
  const ac = signal ?? new AbortController().signal;
  const lists = await Promise.all(services.map(async (d) => { const r = await Promise.resolve().then(() => d.listLibrary(ac)).catch(() => null); return r?.ok ? { id: d.id, entries: r.data } : null; }));
  return libraryItems(lists.filter((x): x is { id: DebridId; entries: DebridTorrent[] } => !!x), q, src);
}
