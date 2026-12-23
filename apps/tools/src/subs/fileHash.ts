// The fingerprint subtitle sites know a video file by: its size plus the sum of its first and its last 64 KB read as
// little-endian 64-bit numbers, written as 16 hex digits. Two small reads, never the whole file: a file on this device
// through the app's own file address, a stream by its link with its own headers. A stream whose add-on told its
// fingerprint uses that. None for a file under 128 KB, HLS or DASH, a live stream, a server without ranges, or a
// download whose end is not here yet. Kept in memory for each video; a refusal is kept too, a slow answer is not.
// After Harbor's src-tauri/src/subsync/moviehash.rs (MIT, see NOTICE.md), on the app's own range reads.
import { request, header } from '../http';
import type { Task } from '../engine/types';

export interface FileHash { hash: string; /** The file's size (unknown for a fingerprint an add-on told without one). */ size?: number }
/** The video asked about: what the player plays (a PlayerSource fits), or what another player is handed. */
export interface HashFile { url: string; localPath?: string; headers?: Record<string, string>; hls?: boolean; task?: Task; fileIndex?: number; meta?: Task['meta'] }

export const PIECE = 65536;
const PIECE_MS = 8000;

/* ---------- pure ---------- */
export function hashOf(size: number, head: Uint8Array, tail: Uint8Array): string {
  let sum = BigInt(size);
  for (const b of [head, tail]) { const v = new DataView(b.buffer, b.byteOffset, b.byteLength); for (let i = 0; i + 8 <= b.byteLength; i += 8) sum += v.getBigUint64(i, true); }
  return BigInt.asUintN(64, sum).toString(16).padStart(16, '0');
}
/** A fingerprint told by an add-on, when it reads as one. */
export const goodHash = (s: unknown): string | null => (typeof s === 'string' && /^[0-9a-f]{16}$/i.test(s.trim()) && !/^0+$/.test(s.trim()) ? s.trim().toLowerCase() : null);
/** «bytes 0-65535/734003200» → where the piece starts and the whole size; null when the size is not told (live). */
export function rangeOf(v: string | undefined): { from: number; to: number; total: number } | null { const m = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec((v ?? '').trim()); return m ? { from: Number(m[1]), to: Number(m[2]), total: Number(m[3]) } : null; }
const MANIFEST = /\.(m3u8|mpd)(\?|#|$)/i;
const LOOPBACK = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/i;
/** What each video is kept under. */
export const hashKey = (f: HashFile): string => f.localPath ?? (f.task ? `${f.task.id}/${f.fileIndex ?? 0}` : f.url);

/* ---------- where it is read ---------- */
interface Place { url: string; headers?: Record<string, string>; /** The size it must have (a file still being filled). */ size?: number }
/** The address its two ends are read from; `null` never, `later` not yet. */
async function placeOf(f: HashFile): Promise<Place | 'later' | null> {
  const local = async (path: string): Promise<Place | null> => { const u = await (await import('../player/files')).localFileUrl(path).catch(() => null); return u ? { url: u } : null; };
  if (f.localPath) return local(f.localPath);
  if (f.task && (f.task.kind === 'torrent' || LOOPBACK.test(f.url))) {
    const [{ fileComplete }, { localPathOf }, E] = await Promise.all([import('../player/source'), import('../engine/localPath'), import('../engine')]);
    const x = (await E.getEngine().list().catch(() => [] as Task[])).find((y) => y.id === f.task!.id) ?? f.task; const i = f.fileIndex ?? x.files[0]?.index ?? 0; const path = localPathOf(x, i);
    if (x.state === 'seeding' || fileComplete(x, i)) return (path ? await local(path) : null) ?? { url: f.url };
    // (Its first and last pieces here, the middle still coming: read from the file on the device, never through the
    // torrent's stream — a request there turns the download to the place asked for, away from what is watched.)
    const size = x.files.find((g) => g.index === i)?.size; const p = x.kind === 'torrent' && x.readyFile === i && path && size ? await local(path) : null;
    return p ? { ...p, size } : 'later';
  }
  return /^https?:\/\//i.test(f.url) ? { url: f.url, headers: f.headers } : null;
}

/* ---------- the two reads ---------- */
/** (Not the player's own range, nor a packed answer.) */
const SKIP = /^(range|accept-encoding|host|connection|content-(length|type))$/i;
/** One piece: its bytes and the file's size; `no` when this server will not give it; a throw when it may another time. */
async function piece(p: Place, from: number): Promise<{ bytes: Uint8Array; total: number } | 'no'> {
  const headers = Object.fromEntries(Object.entries(p.headers ?? {}).filter(([k]) => !SKIP.test(k.trim())));
  const r = await request(p.url, { headers: { ...headers, Range: `bytes=${from}-${from + PIECE - 1}`, 'Accept-Encoding': 'identity' }, binary: true, maxBytes: PIECE, timeoutMs: PIECE_MS, isolated: true });
  const at = r.status === 206 ? rangeOf(header(r, 'content-range')) : null; if (!at || at.from !== from) return 'no';
  return { bytes: Uint8Array.from(atob(r.body), (c) => c.charCodeAt(0)), total: at.total };
}
const blank = (b: Uint8Array): boolean => b.every((x) => x === 0);
async function read(p: Place): Promise<FileHash | null> {
  const a = await piece(p, 0); if (a === 'no' || a.total < PIECE * 2 || a.bytes.length < PIECE || (p.size && a.total !== p.size)) return null;
  if (/^\s*(#EXTM3U|<\?xml|<MPD)/.test(new TextDecoder('latin1').decode(a.bytes.subarray(0, 64)))) return null;
  const b = await piece(p, a.total - PIECE); if (b === 'no' || b.total !== a.total || b.bytes.length < PIECE) return null;
  if (p.size && (blank(a.bytes) || blank(b.bytes))) return null;   // (a file still being filled: its place kept, its bytes not here)
  return { hash: hashOf(a.total, a.bytes, b.bytes), size: a.total };
}

/* ---------- kept for each video ---------- */
const kept = new Map<string, { p: Promise<FileHash | null>; v?: FileHash | null }>();
/** What a stream's add-on told: of a link, or of a torrent's one file — the file played, never another of a pack. */
function told(f: HashFile): FileHash | null {
  const m = f.task ? f.task.meta : f.meta; const h = f.localPath ? null : goodHash(m?.videoHash); if (!h) return null;
  if (f.task && (m!.batch || (m!.fileIdx === undefined ? f.task.files.length !== 1 : m!.fileIdx !== f.fileIndex))) return null;
  const size = f.task ? f.task.files.find((x) => x.index === f.fileIndex)?.size : m!.videoSize; return { hash: h, ...(size ? { size } : {}) };
}
/** The video's fingerprint, or null when it has none (or none now). Never throws. */
export function fileHash(f: HashFile): Promise<FileHash | null> {
  const known = told(f); if (known) return Promise.resolve(known);
  if (f.hls || MANIFEST.test(f.localPath ?? f.url)) return Promise.resolve(null);
  const k = hashKey(f); const was = kept.get(k); if (was) return was.p;
  const e: { p: Promise<FileHash | null>; v?: FileHash | null } = { p: Promise.resolve(null) };
  const drop = () => { if (kept.get(k) === e) kept.delete(k); return null; };
  e.p = (async () => { const p = await placeOf(f); if (p === 'later') return drop(); const v = p ? await read(p) : null; if (p?.size && !v) return drop(); e.v = v; return v; })().catch(drop);
  kept.set(k, e); if (kept.size > 60) kept.delete(kept.keys().next().value as string);
  return e.p;
}
/** The fingerprint when it is known already (nothing asked, nothing waited for). */
export const knownHash = (f: HashFile): FileHash | null => told(f) ?? kept.get(hashKey(f))?.v ?? null;
