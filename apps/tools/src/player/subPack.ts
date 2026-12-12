// A subtitle that came packed — a .zip from a subtitle site (one file, or a season's worth), or a .gz — opened in
// the page itself: its subtitle files, the one for this episode first. Anything else is given back as it came. The
// limits of a subtitle site's download (SUB_LIMITS): an archive refused whole when it holds too many entries, a path
// that leaves its folder, or another archive; a subtitle too large is left out.
import { zipEntries, zipRead } from '../ipa/zip';

export const SUB_LIMITS = {
  /** What a subtitle download may weigh. */ networkBytes: 12 * 1024 * 1024,
  /** All of an archive's files unpacked. */ archiveInflatedBytes: 32 * 1024 * 1024,
  archiveEntries: 100,
  /** One SRT/VTT; a styled (ASS) file may carry its fonts inside, so it may be larger (styledBytes). */ subtitleFileBytes: 4 * 1024 * 1024, styledBytes: 20 * 1024 * 1024,
} as const;
export class SubPrepError extends Error { constructor(public reason: 'too-many-entries' | 'unsafe-path' | 'nested-archive' | 'inflated-limit' | 'network-limit', msg: string) { super(msg); } }
/** A path inside an archive that stays inside it (no root, drive, «..» or NUL). */
export function safeArchivePath(name: string): boolean {
  if (!name || name.includes('\0')) return false; const n = name.replace(/\\/g, '/');
  return !(n.startsWith('/') || /^[a-z]:\//i.test(n) || n.split('/').some((x) => x === '..'));
}
const ARCHIVE = /\.(zip|gz|7z|rar|tar|tgz)$/i;

export interface SubFile { name: string; bytes: Uint8Array }
const SUB = /\.(srt|ass|ssa|vtt|sub)$/i;

export const isZip = (b: Uint8Array) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
export const isGzip = (b: Uint8Array) => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;

/** Unpacked only up to the limit: reading stops past it (never the whole bomb in memory). */
async function gunzip(b: Uint8Array): Promise<Uint8Array> {
  const r = new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const parts: Uint8Array[] = []; let n = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; n += value.length; if (n > SUB_LIMITS.archiveInflatedBytes) { void r.cancel(); throw new SubPrepError('inflated-limit', 'unpacked too large'); } parts.push(value); }
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
/** A download over the limit refused (12 MB). */
export function checkDownload(b: Uint8Array): Uint8Array { if (b.length > SUB_LIMITS.networkBytes) throw new SubPrepError('network-limit', 'download too large'); return b; }
/** The most one subtitle file may weigh: a styled one more (its fonts may be inside). */
export const subFileLimit = (name: string): number => (/\.(ass|ssa)$/i.test(name) ? SUB_LIMITS.styledBytes : SUB_LIMITS.subtitleFileBytes);

/** The subtitle files in what was fetched or picked; `episode` puts that episode's first. Empty for a pack with
 *  none in it; the same bytes back for a plain subtitle. */
export async function unpackSubtitle(name: string, bytes: Uint8Array, episode?: number): Promise<SubFile[]> {
  if (isGzip(bytes)) { const inner = await gunzip(bytes); if (isZip(inner) || isGzip(inner)) throw new SubPrepError('nested-archive', name); return unpackSubtitle(name.replace(/\.gz$/i, ''), inner, episode); }
  if (!isZip(bytes)) return [{ name, bytes }];
  const blob = new Blob([bytes as BlobPart]);
  const all = (await zipEntries(blob)).filter((e) => !e.name.endsWith('/'));
  if (all.length > SUB_LIMITS.archiveEntries) throw new SubPrepError('too-many-entries', `more than ${SUB_LIMITS.archiveEntries} files`);
  for (const e of all) { if (!safeArchivePath(e.name)) throw new SubPrepError('unsafe-path', e.name); if (ARCHIVE.test(e.name)) throw new SubPrepError('nested-archive', e.name); }
  if (all.reduce((a, e) => a + e.usize, 0) > SUB_LIMITS.archiveInflatedBytes) throw new SubPrepError('inflated-limit', 'unpacked too large');
  const subs = all.filter((e) => SUB.test(e.name) && !/(^|\/)__MACOSX\//.test(e.name) && e.usize <= subFileLimit(e.name));
  const { parseFilename } = await import('../anime/anitomy');
  const base = (n: string) => n.split('/').pop() ?? n;
  const rank = (n: string) => { const ep = parseFilename(base(n)).episode; return (episode !== undefined && ep === episode ? 10 : 0) + (/\.ass$/i.test(n) ? 1 : 0); };
  subs.sort((a, b) => rank(b.name) - rank(a.name) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  const out: SubFile[] = [];
  // (What came out checked again — a size the archive's list understated, or another archive inside — and left out.)
  for (const e of subs.slice(0, 40)) { try { const b = await zipRead(blob, e); if (b.length <= subFileLimit(e.name) && !isZip(b) && !isGzip(b)) out.push({ name: base(e.name), bytes: b }); } catch { /* one unreadable */ } }
  return out;
}
