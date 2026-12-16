// Named stream filters the user keeps (the stream list's chips; made and changed in a sheet, Settings → Streaming
// lists them): resolutions, kinds of release (CAM … REMUX), codecs, audio, HDR only, cached only, at least so many
// seeders, at most so many GB. An empty part lets everything through. Ported from Harbor's
// src/lib/streams/custom-filters.ts (MIT), over our streams and ./score.ts's reading of their text.
import type { StreamItem } from './parse';
import { traitsOf, type Source, type Audio } from './score';
import { cachedBadge } from './cached';

export type FRes = '4K' | '1080p' | '720p' | '480p' | 'SD';
export type FCodec = 'HEVC' | 'AVC' | 'AV1' | 'Other';
export interface StreamFilter {
  id: string; name: string;
  resolution?: FRes[]; source?: Source[]; codec?: FCodec[]; audio?: Audio[];
  hdr?: boolean; cachedOnly?: boolean; minSeeders?: number; maxSizeGb?: number;
}
export const RES_OPTIONS: FRes[] = ['4K', '1080p', '720p', '480p', 'SD'];
export const SOURCE_OPTIONS: Source[] = ['BluRay', 'REMUX', 'WEB-DL', 'WEBRip', 'HDRip', 'DVDRip', 'HDTV', 'CAM', 'TS', 'HDTS', 'TC', 'SCR', 'Other'];
export const CODEC_OPTIONS: FCodec[] = ['HEVC', 'AVC', 'AV1', 'Other'];
export const AUDIO_OPTIONS: Audio[] = ['Atmos', 'TrueHD', 'DTS-HD MA', 'DTS', 'DD+', 'AC3', 'AAC', 'Opus', 'FLAC', 'Other'];
const MAX_FILTERS = 20;

const resOf = (r: number): FRes => (r >= 2160 ? '4K' : r >= 1080 ? '1080p' : r >= 720 ? '720p' : r >= 480 ? '480p' : 'SD');
const codecOf = (c: StreamItem['codec']): FCodec => (c === 'hevc' ? 'HEVC' : c === 'avc' ? 'AVC' : c === 'av1' ? 'AV1' : 'Other');
const pos = (n: number | undefined): n is number => typeof n === 'number' && n > 0;

export const newFilter = (name = ''): StreamFilter => ({ id: `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name });
export const isEmptyFilter = (f: StreamFilter): boolean => !f.resolution?.length && !f.source?.length && !f.codec?.length && !f.audio?.length && !f.hdr && !f.cachedOnly && !pos(f.minSeeders) && !pos(f.maxSizeGb);
/** Whether a stream passes a filter. A seeder count or size the stream does not give passes the limits on them,
 *  as Harbor's does (a size), except «at least N seeders», which needs the count. */
export function matchesFilter(s: StreamItem, f: StreamFilter): boolean {
  if (f.resolution?.length && !f.resolution.includes(resOf(s.resolution))) return false;
  const tr = traitsOf(s);
  if (f.source?.length && !f.source.includes(tr.source)) return false;
  if (f.codec?.length && !f.codec.includes(codecOf(s.codec))) return false;
  if (f.audio?.length && !f.audio.includes(tr.audio)) return false;
  if (f.hdr && !tr.hdr) return false;
  if (f.cachedOnly && !cachedBadge(s) && !(s.release as { cached?: boolean } | undefined)?.cached) return false;
  if (pos(f.minSeeders) && (s.seeders == null || s.seeders < f.minSeeders)) return false;
  if (pos(f.maxSizeGb) && s.size > 0 && s.size > f.maxSizeGb * 1024 ** 3) return false;
  return true;
}
/** The filters as stored, cleaned (unknown values dropped, at most twenty, each with a name). */
export function normalizeFilters(v: unknown): StreamFilter[] {
  if (!Array.isArray(v)) return [];
  const only = <T>(x: unknown, ok: readonly T[]): T[] | undefined => (Array.isArray(x) ? [...new Set(x.filter((y) => ok.includes(y as T)) as T[])] : undefined);
  return v.filter((x): x is StreamFilter => !!x && typeof x === 'object' && typeof (x as StreamFilter).id === 'string').slice(0, MAX_FILTERS).map((x) => ({
    id: x.id, name: String(x.name ?? '').trim().slice(0, 40),
    resolution: only(x.resolution, RES_OPTIONS), source: only(x.source, SOURCE_OPTIONS), codec: only(x.codec, CODEC_OPTIONS), audio: only(x.audio, AUDIO_OPTIONS),
    hdr: x.hdr === true, cachedOnly: x.cachedOnly === true,
    ...(pos(Number(x.minSeeders)) ? { minSeeders: Math.round(Number(x.minSeeders)) } : {}), ...(pos(Number(x.maxSizeGb)) ? { maxSizeGb: Number(x.maxSizeGb) } : {}),
  }));
}
/** A filter's parts in short («1080p +1 / REMUX / HDR / 50+ seeds / ≤ 8 GB»); '' when it has none. */
export function summarizeFilter(f: StreamFilter, words: { hdr: string; cached: string; seeds: (n: number) => string; size: (n: number) => string }): string {
  const multi = (xs?: string[]) => (!xs?.length ? '' : xs.length === 1 ? xs[0] : `${xs[0]} +${xs.length - 1}`);
  return [multi(f.resolution), multi(f.source), multi(f.codec), multi(f.audio), f.hdr ? words.hdr : '', f.cachedOnly ? words.cached : '', pos(f.minSeeders) ? words.seeds(f.minSeeders) : '', pos(f.maxSizeGb) ? words.size(f.maxSizeGb) : ''].filter(Boolean).join(' / ');
}
