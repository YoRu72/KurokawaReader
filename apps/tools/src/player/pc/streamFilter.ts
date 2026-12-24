// The stream switcher's filters (another player's): the kind (both, direct or debrid, peer to peer), the quality
// (4K … SD, and the cinema copies — telecine, telesync, CAM — apart), the format (Remux, BluRay, WEB-DL, WEBRip,
// HDTV, CAM), one source, the cached ones only. Each choice's count, a choice no stream has any more put back to
// «any». Pure: tested alone (tests/pcswitch.cjs).
import type { StreamItem } from '../../streams/parse';

export type Mode = 'both' | 'direct' | 'p2p';
export type QualityKey = '4K' | '1080p' | '720p' | '480p' | 'SD' | 'telecine' | 'telesync' | 'cam';
export const QUALITY_ORDER: QualityKey[] = ['4K', '1080p', '720p', '480p', 'SD', 'telecine', 'telesync', 'cam'];
export const QUALITY_LABEL: Record<QualityKey, string> = { '4K': '4K UHD', '1080p': '1080p', '720p': '720p', '480p': '480p', SD: 'SD', telecine: 'Telecine', telesync: 'Telesync', cam: 'CAM' };
export const FORMAT_ORDER = ['Remux', 'BluRay', 'WEB-DL', 'WEBRip', 'HDTV', 'CAM'] as const;
export type Format = typeof FORMAT_ORDER[number];
export interface Filters { mode: Mode; quality: QualityKey | 'all'; format: Format | 'all'; source: string; cachedOnly: boolean }
export const NO_FILTERS: Filters = { mode: 'both', quality: 'all', format: 'all', source: 'all', cachedOnly: false };
/** The rows shown at first, and each «Load more». */
export const PAGE = 80;

const textOf = (s: StreamItem): string => [s.name, s.title, s.description, s.release?.title, s.filename].filter(Boolean).join(' ');
const CAM = /\b(?:hd-?)?cam(?:-?rip)?\b/i; const TS = /\b(?:hd-?)?(?:ts|telesync)\b/i; const TC = /\b(?:tc|telecine)\b/i;
export function qualityKey(s: StreamItem): QualityKey {
  const x = textOf(s);
  if (CAM.test(x)) return 'cam'; if (TS.test(x)) return 'telesync'; if (TC.test(x)) return 'telecine';
  const r = s.resolution || 0; return r >= 2160 ? '4K' : r >= 1080 ? '1080p' : r >= 720 ? '720p' : r >= 480 ? '480p' : 'SD';
}
export function formatOf(s: StreamItem): Format | null {
  const x = textOf(s);
  if (/\bremux\b/i.test(x)) return 'Remux'; if (/\b(?:blu-?ray|bd-?rip|br-?rip|bdremux|bd)\b/i.test(x)) return 'BluRay';
  if (/\bweb-?dl\b/i.test(x)) return 'WEB-DL'; if (/\bweb-?rip\b/i.test(x)) return 'WEBRip'; if (/\bhdtv\b/i.test(x)) return 'HDTV';
  return CAM.test(x) ? 'CAM' : null;
}
export const modeOf = (s: StreamItem): Mode => (s.url ? 'direct' : 'p2p');

export interface Opt<K extends string = string> { id: K; count: number }
export interface Shown { list: StreamItem[]; quality: Opt<QualityKey>[]; format: Opt<Format>[]; source: Opt[]; uncached: number; filters: Filters; active: number }
/** The list as filtered (an episode's batches, told by `pack`, first), the choices with their counts (over every stream), and how many filters are on. */
export function applyFilters(all: StreamItem[], f0: Filters, cached: (s: StreamItem) => boolean, hasDebrid: boolean, pack?: (s: StreamItem) => boolean): Shown {
  const count = <K extends string>(key: (s: StreamItem) => K | null, order?: readonly K[]): Opt<K>[] => {
    const n = new Map<K, number>(); for (const s of all) { const k = key(s); if (k !== null) n.set(k, (n.get(k) ?? 0) + 1); }
    return (order ? order.filter((k) => n.has(k)) : [...n.keys()]).map((id) => ({ id, count: n.get(id)! }));
  };
  const quality = count(qualityKey, QUALITY_ORDER); const format = count(formatOf, FORMAT_ORDER); const source = count((s) => s.sourceId);
  // (A choice no stream has any more: back to «any».)
  const f: Filters = { ...f0,
    quality: f0.quality !== 'all' && !quality.some((o) => o.id === f0.quality) ? 'all' : f0.quality,
    format: f0.format !== 'all' && !format.some((o) => o.id === f0.format) ? 'all' : f0.format,
    source: f0.source !== 'all' && !source.some((o) => o.id === f0.source) ? 'all' : f0.source };
  const cachedList = all.filter(cached); const uncached = all.length - cachedList.length;
  // (Cached only: with a debrid service, and some cached — never an empty list from it.)
  let list = f.cachedOnly && hasDebrid && cachedList.length ? cachedList : all;
  if (f.mode !== 'both') list = list.filter((s) => modeOf(s) === f.mode);
  if (f.source !== 'all') list = list.filter((s) => s.sourceId === f.source);
  if (f.quality !== 'all') list = list.filter((s) => qualityKey(s) === f.quality);
  if (f.format !== 'all') list = list.filter((s) => formatOf(s) === f.format);
  const active = Number(f.mode !== 'both') + Number(f.quality !== 'all') + Number(f.format !== 'all') + Number(f.source !== 'all') + Number(f.cachedOnly);
  if (pack) list = [...list.filter(pack), ...list.filter((s) => !pack(s))];
  return { list, quality, format, source, uncached, filters: f, active };
}
/** Whether a stream is the one playing: the same torrent and file, or the same address. */
export function isCurrent(s: StreamItem, cur: { hash?: string; fileIdx?: number; url?: string }): boolean {
  if (cur.hash && s.infoHash && s.infoHash.toLowerCase() === cur.hash.toLowerCase()) return s.fileIdx == null || cur.fileIdx == null || s.fileIdx === cur.fileIdx;
  return !!s.url && !!cur.url && s.url === cur.url;
}
