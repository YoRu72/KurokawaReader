// Which chapters of a work are read. Kept by chapter, never by source or upload, so a mark holds whatever the next
// chapter is read from: a chapter cut into parts and the same one whole, a volume's file and its chapters, «12.1» as one
// source writes the first part, numbers counted through or begun again in every volume.
import type { ChapterTable } from './chapters';
import type { ChapterKey, ChapterRow } from './types';

/** As kept: whole chapters as ranges ('1-24,26'), those of volumes that count for themselves by volume, the rest by key. */
export interface MarksData { n?: string; v?: Record<string, string>; o?: ChapterKey[]; /** Made while the numbers began again in every volume. */ r?: 1 }

const PLAIN = /^n:(\d+)$/, INVOL = /^v([^/]+)\/n:(\d+)$/; const PACK = /^x:(v[^/]+\/)?(\d+)-(\d+)$/; const MOST = 20_000;
export function toRanges(s: ReadonlySet<number>): string {
  const a = [...s].sort((x, y) => x - y), out: string[] = []; for (let i = 0; i < a.length; i++) { let j = i; while (a[j + 1] === a[j] + 1) j++; out.push(j > i ? `${a[i]}-${a[j]}` : `${a[i]}`); i = j; } return out.join(',');
}
export function fromRanges(s: unknown): Set<number> {
  const out = new Set<number>(); if (typeof s !== 'string') return out;
  for (const p of s.split(',')) { const m = /^(\d+)(?:-(\d+))?$/.exec(p.trim()); if (!m) continue; const a = Number(m[1]), b = m[2] ? Number(m[2]) : a; for (let n = a; n <= b && n - a < MOST; n++) out.add(n); }
  return out;
}
/** 'n:12#1' and 'n:12.1' are one thing written two ways. */
const twin = (k: ChapterKey): ChapterKey | null => { const p = /^(.*n:\d+)#(\d)$/.exec(k); if (p) return p[2] === '0' ? null : `${p[1]}.${p[2]}`; const d = /^(.*n:\d+)\.([1-9])$/.exec(k); return d ? `${d[1]}#${d[2]}` : null; };
/** 'v3/' of a chapter, or a file of several, where the volumes count for themselves. */
const countOf = (k: ChapterKey): string => /^(?:x:)?(v[^/]+\/)/.exec(k)?.[1] ?? '';
const wholeOf = (k: ChapterKey): ChapterKey | null => { const i = k.indexOf('#'); return i > 0 ? k.slice(0, i) : null; };
/** (What stands apart is the same story counted another way: it is not counted twice.) */
const counted = (r: ChapterRow): boolean => r.number !== null && Number.isInteger(r.number) && r.number >= 1 && !r.extra && !r.apart;

export class ReadMarks {
  private n: Set<number>; private v = new Map<string, Set<number>>(); private o: Set<ChapterKey>; private perVolume: boolean;
  constructor(d: MarksData = {}) { this.n = fromRanges(d.n); for (const [k, s] of Object.entries(d.v ?? {})) this.v.set(k, fromRanges(s)); this.o = new Set((Array.isArray(d.o) ? d.o : []).filter((x) => typeof x === 'string')); this.perVolume = d.r === 1; }
  data(): MarksData { const v = [...this.v].filter(([, s]) => s.size); return { ...(this.n.size ? { n: toRanges(this.n) } : {}), ...(v.length ? { v: Object.fromEntries(v.map(([k, s]) => [k, toRanges(s)])) } : {}), ...(this.o.size ? { o: [...this.o].sort() } : {}), ...(this.perVolume ? { r: 1 as const } : {}) }; }
  get size(): number { return this.n.size + this.o.size + [...this.v.values()].reduce((a, s) => a + s.size, 0); }
  keys(): ChapterKey[] { return [...[...this.n].sort((a, b) => a - b).map((x) => `n:${x}`), ...[...this.v].flatMap(([k, s]) => [...s].sort((a, b) => a - b).map((x) => `v${k}/n:${x}`)), ...this.o]; }
  /** The highest whole chapter marked, where numbers count through. */
  get top(): number { return this.perVolume ? 0 : Math.max(0, ...this.n); }
  has(k: ChapterKey): boolean { const p = PLAIN.exec(k); if (p) return this.n.has(Number(p[1])); const q = INVOL.exec(k); return q ? !!this.v.get(q[1])?.has(Number(q[2])) : this.o.has(k); }
  put(k: ChapterKey, on = true): void {
    const set = (s: Set<number>, x: number): void => { if (on) s.add(x); else s.delete(x); }; const p = PLAIN.exec(k); if (p) { set(this.n, Number(p[1])); return; }
    const q = INVOL.exec(k); if (q) { let s = this.v.get(q[1]); if (!s) this.v.set(q[1], (s = new Set())); set(s, Number(q[2])); return; } if (on) this.o.add(k); else this.o.delete(k);
  }
  private either(k: ChapterKey): boolean { const t = twin(k); return this.has(k) || (!!t && this.has(t)); }
  isRead(row: ChapterRow): boolean {
    if (this.either(row.key)) return true; const whole = wholeOf(row.key); if (whole && this.has(whole)) return true;
    if (row.parts?.length && row.parts.every((p) => this.either(p.key))) return true;
    if (row.volume && row.number !== null && this.o.has(`vol:${row.volume}`)) return true;
    const of = countOf(row.key); return !!row.spans && (of ? true : !this.perVolume) && row.spans[1] - row.spans[0] < 500 && Array.from({ length: row.spans[1] - row.spans[0] + 1 }, (_, i) => row.spans![0] + i).every((x) => this.has(`${of}n:${x}`));
  }
  /** These rows marked as read or not, with everything that says the same of the same chapters. */
  mark(rows: readonly ChapterRow[], on: boolean, t: Pick<ChapterTable, 'rows' | 'resets'>): void {
    const clear = (r: ChapterRow): void => { this.put(r.key, false); const x = twin(r.key); if (x) this.put(x, false); };
    /** A chapter that a volume's file, or a file of several chapters, holds. */
    const within = (r: ChapterRow, x: ChapterRow): boolean => r.number === null && x.number !== null && (r.key === `vol:${x.volume}` || (holds(r) && countOf(x.key) === countOf(r.key) && x.number >= r.spans![0] && Math.floor(x.number) <= r.spans![1]));
    /** Its numbers say which chapters are in it. (Not when it counts through and they do not.) */
    const holds = (r: ChapterRow): boolean => !!r.spans && (!t.resets || !!countOf(r.key)) && r.spans[1] - r.spans[0] < 500;
    const parentOf = (r: ChapterRow): ChapterRow | undefined => { const w = wholeOf(r.key); return w ? t.rows.find((x) => x.key === w) : undefined; };
    for (const r of rows) {
      if (on) {
        this.put(r.key); for (const p of r.parts ?? []) clear(p);
        for (const x of t.rows) if (within(r, x)) this.put(x.key);
        if (holds(r)) for (let n = r.spans![0]; n <= r.spans![1]; n++) this.put(`${countOf(r.key)}n:${n}`);
        const whole = parentOf(r); if (whole?.parts?.every((p) => this.either(p.key))) { this.put(whole.key); whole.parts.forEach(clear); }
        continue;
      }
      // (Taken back from under something wider: the rest of that stays read.)
      if (r.volume && r.key !== `vol:${r.volume}` && this.o.has(`vol:${r.volume}`)) { this.o.delete(`vol:${r.volume}`); for (const x of t.rows) if (x.volume === r.volume && x.number !== null && x !== r) this.put(x.key); }
      const whole = parentOf(r); if (whole && this.has(whole.key)) { this.put(whole.key, false); for (const p of whole.parts ?? []) if (p.key !== r.key) this.put(p.key); }
      clear(r); for (const p of r.parts ?? []) clear(p); if (holds(r)) for (let n = r.spans![0]; n <= r.spans![1]; n++) this.put(`${countOf(r.key)}n:${n}`, false);
      for (const x of t.rows) if (within(r, x)) clear(x);
      // (A file of several chapters with this one in it is not read any more; the others of it stay so.)
      if (r.number !== null) for (const k of [...this.o]) { const p = PACK.exec(k); if (p && (p[1] ?? '') === countOf(r.key) && r.number >= Number(p[2]) && Math.floor(r.number) <= Number(p[3])) this.o.delete(k); }
    }
  }
  /** The numbers turned out to begin again in every volume, or not to: the marks go to the same chapters by their place.
   *  Left as they are when the list does not reach that far. True when they changed. */
  follow(t: Pick<ChapterTable, 'rows' | 'resets'>): boolean {
    if (t.resets === this.perVolume) return false; if (!this.n.size && !this.v.size) { this.perVolume = t.resets; return false; }
    if (t.resets) {
      const seq = t.rows.filter((r) => counted(r) && r.volume); if (Math.max(...this.n) > seq.length) return false;
      for (const n of [...this.n]) if (n >= 1) { this.n.delete(n); this.put(seq[n - 1].key); }
    } else {
      const moves: [string, number, ChapterRow][] = []; for (const [v, s] of this.v) { const held = t.rows.filter((r) => counted(r) && r.volume === v); for (const n of s) { const r = held[n - 1]; if (!r) return false; moves.push([v, n, r]); } }
      this.v.clear(); for (const [, , r] of moves) this.put(r.key);
    }
    this.perVolume = t.resets; return true;
  }
  /** Everything read in either. */
  join(b: ReadMarks): void { if (b.perVolume !== this.perVolume && !this.n.size && !this.v.size) this.perVolume = b.perVolume; for (const k of b.keys()) this.put(k); }
}
/** How many chapters are left to read: numbered ones, each once however many uploads it has. */
export const unread = (t: Pick<ChapterTable, 'rows'>, m: ReadMarks): number => t.rows.filter((r) => r.number !== null && !r.extra && !r.apart && !m.isRead(r)).length;

export interface Reached { /** Chapters, whole ones, as AniList counts them; undefined: it cannot be told from here. */ progress?: number; volumes: number }
/** How far a work is read: the highest finished chapter («12.5» is past 12, a cut chapter counts when all its parts are
 *  read), and the volumes read whole. */
export function reached(t: Pick<ChapterTable, 'rows' | 'volumes' | 'resets'>, m: ReadMarks, w: { status?: string; chapters?: number; format?: string }): Reached {
  // (A one-shot has one chapter, whatever it is called.)
  if (w.format === 'oneshot') return { progress: [...t.rows, ...t.volumes].some((r) => m.isRead(r)) || m.top > 0 ? 1 : 0, volumes: 0 };
  const main = t.rows.filter((r) => r.number !== null && !r.extra && !r.apart); let progress: number | undefined;
  if (!t.resets) progress = Math.max(m.top, 0, ...main.filter((r) => m.isRead(r)).map((r) => Math.floor(r.number!)));
  else {
    // (Counted by place: only when no chapter is missing before it.)
    const seq = main.filter(counted); let n = 0, ok = true, vol = 0, last = 0;
    seq.forEach((r, i) => { const v = Number(r.volume); if (v !== vol) { ok &&= v === vol + 1; vol = v; last = 0; } ok &&= r.number === last + 1; last = r.number!; if (ok && m.isRead(r)) n = i + 1; else if (m.isRead(r)) n = -1; });
    progress = n < 0 || (w.chapters && seq.length > w.chapters) ? undefined : n;
  }
  const byVol = new Map<number, ChapterRow[]>(); for (const r of main) { const v = Number(r.volume); if (r.volume && Number.isInteger(v) && v > 0) byVol.set(v, [...(byVol.get(v) ?? []), r]); }
  let volumes = 0; const nums = [...byVol.keys()]; const top = Math.max(0, ...nums);
  for (const [v, rows] of byVol) {
    // (The newest volume may still be growing; a hole in its numbers means the list lacks one of its chapters.)
    const f = [...new Set(rows.map((r) => Math.floor(r.number!)))]; const holes = Math.max(...f) - Math.min(...f) + 1 !== f.length, closed = v < top || w.status === 'finished' || t.volumes.some((x) => x.volume === String(v));
    if (v > volumes && closed && !holes && rows.every((r) => m.isRead(r))) volumes = v;
  }
  for (const k of m.keys()) { const x = /^vol:(\d+)$/.exec(k); if (x) volumes = Math.max(volumes, Number(x[1])); }
  return { ...(progress !== undefined ? { progress: w.status === 'finished' && w.chapters ? Math.min(progress, w.chapters) : progress } : {}), volumes };
}
