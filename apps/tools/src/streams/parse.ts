// Streams as every source hands them out, read one way: a manifest add-on's stream entry (all its fields and hints),
// and the releases the other kinds give (the built-in torrent source, plugins, the anime providers) turned into the
// same record. Also the rules around them: which add-on serves a title (its types and id prefixes), the ids asked,
// the request address, quality, size and codec read from the text, the size badge, and each stream's identity.
import type { TorrentResult, ProviderEntry } from '../anime/providers';
import type { DebridId } from '../debrid';

export type SourceKind = 'builtin' | 'addon' | 'plugin' | 'provider';
export interface StreamHints { bingeGroup?: string; notWebReady?: boolean; videoHash?: string; videoSize?: number; filename?: string }
export interface StreamItem extends StreamHints {
  /** Identity inside its group (duplicates replace each other). */
  key: string;
  sourceId: string; sourceName: string; sourceKind: SourceKind;
  name?: string; title?: string; description?: string;
  url?: string; infoHash?: string; fileIdx?: number; externalUrl?: string; ytId?: string; nzbUrl?: string; clientResolve?: Record<string, unknown>;
  sources?: string[]; type?: string; servers?: string[]; fileMustInclude?: unknown;
  /** Request headers the address needs (the entry's proxy request headers, a Range header never among them). */
  headers?: Record<string, string>; responseHeaders?: Record<string, string>;
  /** Read from the text: the vertical resolution (0 unknown), the size in bytes (0 unknown), the video codec. */
  resolution: number; size: number; codec?: 'hevc' | 'avc' | 'av1';
  seeders?: number;
  /** What the debrid services with a key answered for its hash in the gathering (a service missing: not asked yet). */
  cached: Partial<Record<DebridId, boolean>>;
  /** The services whose account holds its torrent already (./library.ts): cached there, and said so. */
  inLibrary?: Partial<Record<DebridId, boolean>>;
  /** Its file's name in that library: the file asked of the service by name (no file index — each numbers its own). */
  libraryFile?: string;
  /** The release the app's player and downloader take (a torrent's magnet and file, or the direct address). */
  release: TorrentResult;
  /** A site's row the app is not sure is the title asked (a film pack, a file that names neither the show nor a
   *  season): listed, never picked by itself (./trust.ts). */
  loose?: boolean;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
const strList = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined);
const int = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : typeof v === 'string' && /^\s*\d+\s*$/.test(v) ? Number(v) : undefined);

/** A header map as kept: keys and values trimmed, blank ones dropped, no Range header; undefined when empty. */
export function cleanHeaders(v: unknown): Record<string, string> | undefined {
  if (!isObj(v)) return undefined; const out: Record<string, string> = {};
  for (const [k, x] of Object.entries(v)) { const key = k.trim(); const val = typeof x === 'string' || typeof x === 'number' ? String(x).trim() : ''; if (key && val && key.toLowerCase() !== 'range') out[key] = val; }
  return Object.keys(out).length ? out : undefined;
}

/* ---------- read from the text ---------- */
const word = (alts: string) => new RegExp(`(?:^|[^a-z0-9])(?:${alts})(?![a-z0-9])`, 'i');
const RES: [RegExp, number][] = [[word('2160p|4k|uhd'), 2160], [word('1440p|2k'), 1440], [word('1080p|fhd'), 1080], [word('720p|hd'), 720], [word('576p'), 576], [word('480p|sd'), 480], [word('360p'), 360]];
/** The resolution named in a text, as whole words (2160p, 4K, UHD → 2160; 1440p, 2K; 1080p, FHD; 720p, HD; 576p; 480p, SD; 360p); 0 when none. */
export function resolutionOf(text: string): number { for (const [re, v] of RES) if (re.test(text)) return v; return 0; }
/** A size's number: «1,234.5» with thousands commas, or one dot or comma decimal («1.5», «1,5», «.5»). */
export const SIZE_NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?|\.\d+`;
/** That number read (thousands commas dropped, a lone comma as the decimal point); 0 when it is no number. */
export function sizeNumber(s: string): number { const n = Number(/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.')); return Number.isFinite(n) ? n : 0; }
const SIZE = new RegExp(`(${SIZE_NUM})\\s*(TB|GB|MB|KB)\\b`, 'i');
const MULT: Record<string, number> = { KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4 };
/** A size written in a text (a number, a dot or comma decimal, then TB, GB, MB or KB), binary units; 0 when none or zero. */
export function sizeOfText(...texts: (string | undefined)[]): number {
  for (const t of texts) { const m = t ? SIZE.exec(t) : null; if (!m) continue; const n = Math.round(sizeNumber(m[1]) * MULT[m[2].toUpperCase()]); if (n > 0) return n; }
  return 0;
}
/** The video codec a text names (HEVC/x265/H.265, AV1, AVC/x264/H.264). */
export function codecOf(text: string): StreamItem['codec'] {
  return word('hevc|x265|h\\.?265').test(text) ? 'hevc' : word('av1').test(text) ? 'av1' : word('avc|x264|h\\.?264').test(text) ? 'avc' : undefined;
}
/** The size badge: one decimal in GB from 1 GiB, else whole MB (binary units). */
export function sizeBadge(bytes: number): string {
  if (!(bytes > 0)) return '';
  return bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

/* ---------- which add-on, which id, which address ---------- */
/** Whether a manifest add-on serves streams for this type and id: its stream resource's types (or the manifest's)
 *  name the type, and its id prefixes (none: every id) include the id's start — case-sensitive. */
export function supportsStream(p: Pick<ProviderEntry, 'format' | 'serves' | 'media'> & { streamRes?: { types?: string[]; idPrefixes?: string[] } }, type: string, id: string): boolean {
  if (p.format !== 'stremio' || (p.serves && !p.serves.includes('stream'))) return false;
  const types = p.streamRes?.types ?? []; const prefixes = p.streamRes?.idPrefixes ?? (p.media ?? '').split(',').filter(Boolean);
  if (types.length && !types.includes(type)) return false;
  return !prefixes.length || prefixes.some((x) => id.startsWith(x));
}
/** The id a film or an episode is asked by: a film's own id; an episode's id from the title data, else
 *  «<id>:<season>:<episode>». */
export function videoIdFor(metaId: string, season?: number, episode?: number, videoId?: string): string {
  if (season === undefined || episode === undefined) return metaId;
  return videoId?.trim() ? videoId.trim() : `${metaId}:${season}:${episode}`;
}
/** An id as a path segment: UTF-8 bytes, letters, digits and - _ . ~ kept, every other byte %XX (upper case). */
export function encodeId(id: string): string {
  let out = ''; for (const b of new TextEncoder().encode(id)) { const c = String.fromCharCode(b); out += /[A-Za-z0-9\-_.~]/.test(c) ? c : `%${b.toString(16).toUpperCase().padStart(2, '0')}`; }
  return out;
}
/** A manifest add-on's stream address: its base, «stream/<type>/<id>.json», its manifest's query string as it was. */
export function streamUrl(p: Pick<ProviderEntry, 'code' | 'query'>, type: string, id: string): string {
  return `${p.code.split('?')[0].replace(/\/manifest\.json$/, '').replace(/\/+$/, '')}/stream/${type}/${encodeId(id)}.json${p.query ?? ''}`;
}

/* ---------- identity ---------- */
/** The key two copies of one stream share inside a group: the info hash and file, else the client-resolve hash and file,
 *  else the address (with the stream's name), the outside address, the video id, else source, name and title. */
export function identityKey(s: Pick<StreamItem, 'infoHash' | 'fileIdx' | 'clientResolve' | 'url' | 'externalUrl' | 'ytId' | 'name' | 'title' | 'sourceName'>): string {
  if (s.infoHash) return `bt:${s.infoHash.toLowerCase()}:${s.fileIdx ?? ''}`;
  const cr = s.clientResolve; const crHash = cr && typeof cr.infoHash === 'string' ? cr.infoHash : '';
  if (crHash) return `cr:${crHash.toLowerCase()}:${typeof cr!.fileIdx === 'number' ? cr!.fileIdx : ''}`;
  if (s.url) return `url:${s.url}|${s.name ?? ''}`;
  if (s.externalUrl) return `ext:${s.externalUrl}`;
  if (s.ytId) return `yt:${s.ytId}`;
  return `${s.sourceName}:${s.name ?? ''}:${s.title ?? ''}`;
}
/** What is actually played (two sources handing out the same file are the same to play): the torrent's hash and
 *  file, else the address. */
export function playbackId(s: Pick<StreamItem, 'infoHash' | 'fileIdx' | 'url' | 'externalUrl' | 'nzbUrl' | 'key'>): string {
  return s.infoHash ? `bt:${s.infoHash.toLowerCase()}:${s.fileIdx ?? ''}` : s.url ? `url:${s.url}` : s.nzbUrl ? `nzb:${s.nzbUrl}` : s.externalUrl ? `ext:${s.externalUrl}` : s.key;
}

/* ---------- reading ---------- */
const HASH = /^[a-f0-9]{40}$/i;
const hashFromUrl = (u: string): string => { const m = /btih:([a-f0-9]{40})/i.exec(u) ?? /^torrent:\/\/?([a-f0-9]{40})/i.exec(u); return m ? m[1].toLowerCase() : ''; };
/** One manifest add-on stream entry, or null when it has nothing to play or open (no address, info hash, outside
 *  address, video id, client-resolve data or NZB). */
export function parseStreamEntry(raw: unknown, src: { id: string; name: string; kind: SourceKind }): StreamItem | null {
  if (!isObj(raw)) return null;
  const url = str(raw.url)?.trim(); const externalUrl = str(raw.externalUrl)?.trim(); const ytId = str(raw.ytId)?.trim(); const nzbUrl = str(raw.nzbUrl)?.trim();
  const clientResolve = isObj(raw.clientResolve) ? raw.clientResolve : undefined;
  let infoHash = str(raw.infoHash)?.trim().toLowerCase(); if (infoHash && !HASH.test(infoHash)) infoHash = undefined;
  const fromUrl = url && /^(magnet:|torrent:)/i.test(url) ? hashFromUrl(url) : '';
  if (!infoHash && fromUrl) infoHash = fromUrl;
  if (!url && !infoHash && !externalUrl && !ytId && !clientResolve && !nzbUrl) return null;
  const name = str(raw.name); const title = str(raw.title); const description = str(raw.description) ?? title;
  const bh = isObj(raw.behaviorHints) ? raw.behaviorHints : {};
  const ph = isObj(bh.proxyHeaders) ? bh.proxyHeaders : {};
  const headers = cleanHeaders(ph.request); const responseHeaders = cleanHeaders(ph.response);
  const videoSize = int(bh.videoSize); const filename = str(bh.filename)?.trim();
  const direct = url && /^https?:/i.test(url) ? url : undefined;
  const fileIdx = int(raw.fileIdx) ?? (url && /^torrent:/i.test(url) ? int(/^torrent:\/\/?[a-z0-9]+\/(\d+)/i.exec(url)?.[1]) : undefined);
  const text = [name, title, description, filename].filter(Boolean).join(' ');
  const size = videoSize && videoSize > 0 ? videoSize : sizeOfText(description, title, name);
  const seeders = Number(/👤\s*(\d+)/.exec(description ?? '')?.[1]) || undefined;
  const item: StreamItem = { key: '', sourceId: src.id, sourceName: src.name, sourceKind: src.kind, name, title, description,
    ...(direct ? { url: direct } : {}), ...(infoHash ? { infoHash } : {}), ...(fileIdx !== undefined ? { fileIdx } : {}), ...(externalUrl ? { externalUrl } : {}), ...(ytId ? { ytId } : {}), ...(nzbUrl ? { nzbUrl } : {}), ...(clientResolve ? { clientResolve } : {}),
    sources: strList(raw.sources), type: str(raw.type)?.trim().toLowerCase() || undefined, servers: strList(raw.servers), fileMustInclude: raw.fileMustInclude,
    bingeGroup: str(bh.bingeGroup), notWebReady: bh.notWebReady === true || !!headers || !!responseHeaders, videoHash: str(bh.videoHash), videoSize, filename,
    ...(headers ? { headers } : {}), ...(responseHeaders ? { responseHeaders } : {}),
    resolution: resolutionOf(text), size, codec: codecOf(text), ...(seeders ? { seeders } : {}), cached: {}, release: null as unknown as TorrentResult };
  item.key = identityKey(item); item.release = releaseOf(item);
  return item;
}
/** The release the player and downloader take for a stream (its first line, or its file, as the title). */
export function releaseOf(s: StreamItem): TorrentResult {
  const title = (s.filename || (s.description ?? s.title ?? '').split('\n')[0] || s.name || '').trim() || s.sourceName;
  const trackers = (s.sources ?? []).filter((x) => x.startsWith('tracker:')).map((x) => `&tr=${encodeURIComponent(x.slice(8))}`).join('');
  return { title, link: s.infoHash ? `magnet:?xt=urn:btih:${s.infoHash}&dn=${encodeURIComponent(title)}${trackers}` : s.url ?? s.externalUrl ?? '', hash: s.infoHash ?? '', size: s.size, seeders: s.seeders ?? 0, leechers: 0, downloads: 0, accuracy: 'high',
    provider: s.sourceName, resolution: s.resolution ? `${s.resolution}p` : undefined, ...(s.fileIdx !== undefined ? { fileIdx: s.fileIdx } : {}), ...(s.url ? { url: s.url } : {}), ...(s.headers ? { headers: s.headers } : {}),
    hints: { bingeGroup: s.bingeGroup, filename: s.filename, videoSize: s.videoSize, videoHash: s.videoHash, notWebReady: s.notWebReady } };
}
/** A release from another kind of source (the built-in torrents, a plugin, an anime provider) as a stream. */
export function fromRelease(r: TorrentResult & { file?: string; languages?: string }, src: { id: string; name: string; kind: SourceKind }): StreamItem {
  const hints = r.hints ?? {};
  const filename = hints.filename ?? r.file;
  const text = [r.title, filename, r.resolution].filter(Boolean).join(' ');
  const item: StreamItem = { key: '', sourceId: src.id, sourceName: src.name, sourceKind: src.kind, name: r.provider !== src.name ? r.provider : undefined, title: r.title, description: [r.title, r.languages].filter(Boolean).join('\n'),
    ...(r.url ? { url: r.url } : {}), ...(r.hash ? { infoHash: r.hash.toLowerCase() } : {}), ...(r.fileIdx !== undefined ? { fileIdx: r.fileIdx } : {}), ...(r.headers ? { headers: cleanHeaders(r.headers) } : {}),
    bingeGroup: hints.bingeGroup, notWebReady: hints.notWebReady || !!r.headers, videoHash: hints.videoHash, videoSize: hints.videoSize, filename,
    resolution: (r.resolution ? resolutionOf(r.resolution) : 0) || resolutionOf(text), size: r.size || hints.videoSize || 0, codec: codecOf(text), seeders: r.seeders, cached: {}, release: r };
  item.key = identityKey(item); return item;
}
