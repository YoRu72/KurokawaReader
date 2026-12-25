// Everything the app keeps only to be quicker, held to a size in bytes: one account for each kind — when an entry was used
// last and how large it is — looked at after every write and, whole, at a quiet moment (`settle`), so that nothing can grow
// without somebody noticing. What is too old goes first, then what was not used for longest. An entry that is worth keeping
// for good (`safe`: a work of the library's) is never in the account.
// The rules are ported from Mihon's TtlDiskCache.kt (core/common, mihon.core.common.cache, commit
// e432937015fd6a8ba91f9cfec4e1692e6a265c3c), Copyright © 2015 Javier Tomás, © 2024 Mihon Open Source Project, Apache
// License 2.0 (NOTICE.md). Changed: entries of the app's database instead of files, a bound in bytes beside the age, an
// account that also counts what it does not know yet; written in TypeScript.
import { openMeta } from '../db';
import { sizeOf } from './metaTrim';

export interface Bound { name: string; /** How its keys begin. */ pre: string; max: number; /** An entry nobody wrote or used for so long goes (ms). */ ttl: number; /** What is read much and hardly ever written: to have been read counts for a day, and is written down. */ read?: true }
const MB = 1024 * 1024, DAY = 864e5;
export const BOUNDS: readonly Bound[] = [
  { name: 'answers', pre: 'mg:', max: 12 * MB, ttl: 60 * DAY },
  { name: 'covers', pre: 'mcv:', max: 4 * MB, ttl: 60 * DAY },
  // (Chapter lists: those of the library's works are not counted, see tidy.ts.)
  { name: 'lists', pre: 'mgc:', max: 6 * MB, ttl: 30 * DAY },
  // (What the extensions answered to a search: manga/answerStore.ts.)
  { name: 'searches', pre: 'mga:', max: 5 * MB, ttl: 3 * DAY },
  // (The pictures of the extensions: manga/iconKept.ts.)
  { name: 'icons', pre: 'mgi:', max: 8 * MB, ttl: 90 * DAY, read: true },
];
/** Which keys stay whatever happens, told by whoever knows (manga/listStore.ts) and asked anew each time, for a work may have
 *  come into the library since. Where nobody can tell, all of them. */
export const stays: Record<string, () => Promise<(key: string) => boolean>> = {};
const safe = (name: string): Promise<(key: string) => boolean> => (name !== 'lists' ? Promise.resolve(() => false) : (stays[name]?.() ?? Promise.reject(new Error('nobody knows'))).catch(() => () => true));
type Row = [at: number, bytes: number]; const FILL = 0.85; const SAVE = 2000;

const read = <T>(f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => openMeta().then((d) => new Promise<T>((res, rej) => { const q = f(d.transaction('meta', 'readonly').objectStore('meta')); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }));
const write = (f: (s: IDBObjectStore) => void): Promise<void> => openMeta().then((d) => new Promise<void>((res, rej) => { const t = d.transaction('meta', 'readwrite'); f(t.objectStore('meta')); t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error); }));
export class Bounded {
  private rows: Map<string, Row> | null = null; private loading: Promise<Map<string, Row>> | null = null; private timer = 0; private sum = 0;
  constructor(readonly b: Bound, private now: () => number = Date.now) {}
  private get at(): string { return `mgx:${this.b.name}`; }
  private load(): Promise<Map<string, Row>> {
    return (this.loading ??= read((s) => s.get(this.at) as IDBRequest<Record<string, Row> | undefined>).catch(() => undefined).then((x) => { this.rows = new Map(Object.entries(x && typeof x === 'object' ? x : {}).filter(([, r]) => Array.isArray(r) && r[1] >= 0)); this.sum = 0; for (const [, n] of this.rows.values()) this.sum += n; return this.rows; }));
  }
  private save(): void { if (this.timer) return; this.timer = setTimeout(() => { this.timer = 0; void this.flush(); }, SAVE) as unknown as number; (this.timer as unknown as { unref?: () => void }).unref?.(); }
  async flush(): Promise<void> { if (this.rows) { const x = Object.fromEntries(this.rows); await write((s) => { s.put(x, this.at); }).catch(() => undefined); } }
  private set(key: string, r: Row | null): void { const had = this.rows!.get(key); this.sum += (r?.[1] ?? 0) - (had?.[1] ?? 0); if (r) this.rows!.set(key, r); else this.rows!.delete(key); }
  /** (Told by db.ts of every write; the reads are not worth a write of the account, so they count only while it is open, but
   *  where the bound says `read`: once a day for each entry.) */
  async wrote(key: string, v: unknown): Promise<void> { const n = sizeOf(v), is = await safe(this.b.name); await this.load(); if (is(key)) this.set(key, null); else this.set(key, [this.now(), n]); this.save(); if (this.sum > this.b.max) await this.trim(key); }
  used(key: string): void { if (!this.rows && this.b.read) { void this.load().then(() => this.used(key)); return; } const r = this.rows?.get(key), now = this.now(); if (!r) return; if (this.b.read && now - r[0] > DAY) this.save(); r[0] = now; }
  gone(key: string): void { if (this.rows?.has(key)) { this.set(key, null); this.save(); } }
  private async trim(but?: string): Promise<number> {
    await this.load(); const rows = this.rows!, is = await safe(this.b.name), now = this.now(), out: string[] = []; const go = (k: string): void => { this.set(k, null); out.push(k); };
    for (const k of [...rows.keys()]) if (is(k)) this.set(k, null);
    // (A clock set back must not make an entry immortal.)
    for (const r of rows.values()) if (r[0] > now + DAY) r[0] = now;
    for (const [k, [at]] of [...rows]) if (now - at > this.b.ttl) go(k);
    if (this.sum > this.b.max) for (const [k] of [...rows].sort((a, b) => a[1][0] - b[1][0])) { if (this.sum <= this.b.max * FILL) break; if (k !== but) go(k); }
    if (out.length) { await write((s) => { for (const k of out) s.delete(k); }).catch(() => undefined); this.save(); } return out.length;
  }
  /** The account made to agree with what is really there (another version of the app wrote, the app was closed in between);
   *  only what it does not know is read. */
  private async agree(): Promise<void> {
    await this.load(); const p = this.b.pre, is = await safe(this.b.name), keys = new Set((await read((s) => s.getAllKeys(IDBKeyRange.bound(p, `${p}\uffff`)))).map(String));
    for (const k of [...this.rows!.keys()]) if (!keys.has(k)) this.set(k, null); const fresh = [...keys].filter((k) => !this.rows!.has(k) && !is(k));
    for (let i = 0; i < fresh.length; i += 50) { const part = fresh.slice(i, i + 50), vs = await openMeta().then((d) => new Promise<unknown[]>((res, rej) => { const t = d.transaction('meta', 'readonly'), s = t.objectStore('meta'), qs = part.map((k) => s.get(k)); t.oncomplete = () => res(qs.map((q) => q.result as unknown)); t.onerror = () => rej(t.error); })); part.forEach((k, n) => { const v = vs[n] as { __ktAt?: number; at?: number } | undefined; if (v !== undefined) this.set(k, [Number(v?.__ktAt ?? v?.at) || this.now(), sizeOf(v)]); }); } if (fresh.length) this.save();
  }
  /** At a quiet moment: that, then held to its bounds. How many entries went. */
  async settle(): Promise<number> { await this.agree(); const n = await this.trim(); await this.flush(); return n; }
  async size(): Promise<{ n: number; bytes: number }> { await this.agree(); const is = await safe(this.b.name); let n = 0, bytes = 0; for (const [k, r] of this.rows!) if (!is(k)) { n++; bytes += r[1]; } return { n, bytes }; }
  async clear(): Promise<void> { await this.settle(); const ks = [...this.rows!.keys()]; for (const k of ks) this.set(k, null); await write((s) => { for (const k of ks) s.delete(k); }); await this.flush(); }
}
const all = BOUNDS.map((b) => new Bounded(b));
export const bounded = (name?: string): Bounded[] => all.filter((x) => !name || x.b.name === name);
const of = (key: string): Bounded | undefined => all.find((x) => key.startsWith(x.b.pre));
export const wrote = (key: string, v: unknown): Promise<void> | undefined => of(key)?.wrote(key, v);
export const used = (key: string): void => of(key)?.used(key);
export const gone = (key: string): void => of(key)?.gone(key);
