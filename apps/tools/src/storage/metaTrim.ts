// The app's IndexedDB metadata store held to a size: only the entries db.ts stamps with their time (thumbnails, scans,
// subtitle translations, list data — all made or fetched again when missing) count toward META_MAX, and
// past it the oldest go until 90% is left, so a full store is not counted again at every write. Add-on manifests,
// indexes and libraries are never let go. Also what the Storage card shows: each group's count and size, cleared.
import { openMeta, STAMPED } from '../db';
import { STAMPS } from './keys';

export const META_MAX = 2000;
const TARGET = Math.floor(META_MAX * 0.9);

type Row = { key: string; at: number; bytes: number };
/** A value's rough size in bytes (binary as is, the rest as its JSON). */
export function sizeOf(v: unknown): number {
  if (v instanceof Blob) return v.size;
  if (v instanceof ArrayBuffer) return v.byteLength;
  if (ArrayBuffer.isView(v)) return v.byteLength;
  if (v && typeof v === 'object' && (v as { __ktAt?: number }).__ktAt !== undefined) return sizeOf((v as { v?: unknown }).v) + 16;
  // (Bytes among other things: counted as bytes, not as the long list of numbers they would be as text.)
  if (v && typeof v === 'object' && !Array.isArray(v)) { const xs = Object.values(v); if (xs.some((x) => x instanceof Blob || x instanceof ArrayBuffer || ArrayBuffer.isView(x))) return xs.reduce<number>((n, x) => n + sizeOf(x), 16); }
  try { return (JSON.stringify(v) ?? '').length; } catch { return 0; }
}

/** Every entry under these prefixes: its key, when written (0: before stamps), its size. (Only those are read: beside them
 *  stand a thousand covers of a manga library.) */
function under(prefix: string, only: (key: string) => boolean = () => true): Promise<Row[]> {
  return openMeta().then((d) => new Promise<Row[]>((res) => {
    const out: Row[] = [];
    try {
      const q = d.transaction('meta', 'readonly').objectStore('meta').openCursor(IDBKeyRange.bound(prefix, `${prefix}\uffff`));
      q.onsuccess = () => { const c = q.result; if (!c) { res(out); return; } const key = String(c.key); if (only(key)) { const v = c.value as { __ktAt?: number } | null; out.push({ key, at: Number(v && typeof v === 'object' ? v.__ktAt : 0) || 0, bytes: sizeOf(c.value) }); } c.continue(); };
      q.onerror = () => res(out);
    } catch { res(out); }
  })).catch(() => []);
}

const scan = async (prefixes: readonly string[], only?: (key: string) => boolean): Promise<Row[]> => (await Promise.all(prefixes.map((p) => under(p, only)))).flat();

/** The keys removed, each only if not written again since it was read. */
function drop(rows: Row[]): Promise<number> {
  if (!rows.length) return Promise.resolve(0);
  return openMeta().then((d) => new Promise<number>((res) => {
    let n = 0;
    try {
      const t = d.transaction('meta', 'readwrite'); const s = t.objectStore('meta');
      for (const r of rows) { const g = s.get(r.key); g.onsuccess = () => { const v = g.result as { __ktAt?: number } | undefined; if (v !== undefined && (Number(v && typeof v === 'object' ? v.__ktAt : 0) || 0) === r.at) s.delete(r.key).onsuccess = () => { n++; }; }; }
      t.oncomplete = () => res(n); t.onerror = () => res(n); t.onabort = () => res(n);
    } catch { res(0); }
  })).catch(() => 0);
}

let running: Promise<number> | null = null;
/** Past `max` stamped entries the oldest removed until `keep` are left (default: past META_MAX, to 90% of it). How
 *  many were removed. */
export function trimMeta(keep?: number, max = keep ?? META_MAX): Promise<number> {
  running ??= (async () => {
    const rows = await scan(STAMPS, (k) => STAMPED.test(k));
    if (rows.length <= max) return 0;
    rows.sort((a, b) => a.at - b.at);
    return drop(rows.slice(0, rows.length - Math.max(0, keep ?? TARGET)));
  })().finally(() => { running = null; });
  return running;
}

/** Each prefix's count and size in bytes. */
export async function metaUsage(prefixes: string[]): Promise<Record<string, { n: number; bytes: number }>> {
  const out: Record<string, { n: number; bytes: number }> = {}; for (const p of prefixes) out[p] = { n: 0, bytes: 0 };
  for (const r of await scan(prefixes)) { const p = prefixes.find((x) => r.key.startsWith(x))!; out[p].n++; out[p].bytes += r.bytes; }
  return out;
}

/** Every entry under these prefixes removed (their indexes too, when named). */
export async function clearMeta(prefixes: string[], alsoKeys: string[] = []): Promise<number> {
  const rows: Pick<Row, 'key'>[] = [...await scan(prefixes), ...alsoKeys.map((key) => ({ key }))];
  return openMeta().then((d) => new Promise<number>((res) => {
    try { const t = d.transaction('meta', 'readwrite'); const s = t.objectStore('meta'); for (const r of rows) s.delete(r.key); t.oncomplete = () => res(rows.length); t.onerror = () => res(0); } catch { res(0); }
  })).catch(() => 0);
}
