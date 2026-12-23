// Reads a backup made by Mihon, or by Tachiyomi and the apps that came from it (.tachibk, .proto.gz): gzip around one
// protobuf message. The file comes from outside, so everything in it is measured before it is believed: how large it
// is, how much it unpacks to, how long an entry, a list, a name may be. It is read as a stream, one manga at a time, so
// that the whole of it is never in memory: once for what there is (`readList`, and `readWorks` with the chapters only
// counted), and once more, manga by manga, when it is brought in (backupPlan.ts, backupBring.ts).
// Its fields 104 and 105 — the other app's settings, sign-ins and tokens — are passed over by their length, never read.
// Field numbers from Mihon's data/backup/models (commit e432937015fd6a8ba91f9cfec4e1692e6a265c3c), Copyright © 2015
// Javier Tomás, © 2024 Mihon Open Source Project, Apache License 2.0 (NOTICE.md); the reader itself is our own.

import type { Young } from './types';

/** `not-a-backup`: something else · `old-json`: Tachiyomi's format before 2021 · `broken`: cut off or damaged ·
 *  `changed`: not the file that was looked at before. */
export type BackupTrouble = 'not-a-backup' | 'old-json' | 'too-big' | 'broken' | 'no-gzip' | 'changed';
export class BackupProblem extends Error { constructor(public kind: BackupTrouble) { super(kind); this.name = 'BackupProblem'; } }
export const LIMITS = { file: 256 * 2 ** 20, inside: 768 * 2 ** 20, entry: 24 * 2 ** 20, works: 50_000, chapters: 1_500_000, perWork: 20_000, sources: 5_000, categories: 500 };
export type Limits = typeof LIMITS;
class Bad extends Error {}

export interface RawChapter { url: string; name: string; groups: string[]; read: boolean; marked: boolean; page: number; found: number; at: number; number?: number; volume?: string; lang?: string }
export interface RawTrack { service: number; id: string; progress: number; total: number; score: number; status: number; started: number; finished: number }
/** Its chapters counted, a chapter with several uploads once. */
type Says = (name: string) => Young | '';
/** For an entry, what reads the names of its chapters; null: they need not be read (it is not for adults). */
export type Names = (m: Pick<RawManga, 'source' | 'genres'>) => Says | null;
export interface RawSum { uploads: number; chapters: number; read: number; marked: number; /** Left in the middle. */ begun: number; /** The number of the last chapter there. */ top?: number; /** When it was last read. */ lastAt: number; /** The name of its first chapter. */ first?: string; /** What their names say of the work (chapterRule.ts), where that was asked. */ young?: Young }
export interface RawManga {
  source: string; url: string; title: string; alt: string[]; artist: string; author: string; about: string; genres: string[]; status: number; cover: string; added: number;
  /** As the source lists them; empty when only counted. */ chapters: RawChapter[]; sum: RawSum;
  /** By the category's place in the list. */ cats: number[]; tracks: RawTrack[]; favourite: boolean; history: { url: string; at: number; ms: number }[]; groupsOut: string[]; note: string;
  /** How it is read: 1 to the right, 2 to the left, 3 page under page, 4 one strip, 5 a strip with gaps; 0 as usual. */ mode: number;
  origin: string; rating: number; ids: [string, string][];
  /** What this app wrote beside it into a file made for the other one (mihonExport.ts): text still to be checked. */ ours?: string;
}
export interface RawStore { url: string; name: string; key?: string }
export interface RawList { categories: { name: string; order: number; flags: number }[]; sources: { id: string; name: string; lang: string }[]; stores: RawStore[]; works: number; bytes: number; /** The other app's own settings are in it. */ settings: boolean }
/** Ours, in a file made here: of an entry, and at the end the works the other app has no place for. It passes by a field it
 *  does not know. */
export const OURS = 7700;

/* ---------- protobuf, as much of it as is needed ---------- */
const text = new TextDecoder();
/** Most strings are short and plain: made without the decoder, which costs more than they do. */
function decode(b: Uint8Array, from: number, to: number): string {
  if (to - from > 80) return text.decode(b.subarray(from, to)); for (let i = from; i < to; i++) if (b[i] > 127) return text.decode(b.subarray(from, to));
  return String.fromCharCode.apply(null, b.subarray(from, to) as unknown as number[]);
}
/** One message inside its bytes. A field of another kind than asked for is passed over, as if it were not there. */
class Msg {
  field = 0; private wire = 0; private lo = 0; private hi = 0;
  constructor(private b: Uint8Array, private at = 0, private end = b.length) {}
  private varint(): void {
    const b = this.b; let lo = 0, hi = 0;
    for (let i = 0; i < 10; i++) {
      if (this.at >= this.end) throw new Bad(); const c = b[this.at++];
      if (i < 4) lo |= (c & 127) << (7 * i); else if (i === 4) { lo |= (c & 15) << 28; hi = (c & 127) >> 4; } else hi |= (c & 127) << (7 * i - 32);
      if (c < 128) { this.lo = lo >>> 0; this.hi = hi >>> 0; return; }
    }
    throw new Bad();
  }
  next(): boolean { if (this.at >= this.end) return false; this.varint(); if (this.hi) throw new Bad(); this.field = this.lo >>> 3; this.wire = this.lo & 7; return true; }
  private span(): [number, number] { this.varint(); const from = this.at, to = from + this.lo; if (this.hi || to > this.end) throw new Bad(); this.at = to; return [from, to]; }
  skip(): void { if (this.wire === 0) this.varint(); else if (this.wire === 2) { this.varint(); this.at += this.hi ? Infinity : this.lo; if (this.at > this.end) throw new Bad(); } else { this.at += this.wire === 1 ? 8 : this.wire === 5 ? 4 : Infinity; if (this.at > this.end) throw new Bad(); } }
  int(): number { if (this.wire !== 0) { this.skip(); return 0; } this.varint(); return (this.hi | 0) * 4294967296 + this.lo; }
  yes(or = false): boolean { if (this.wire !== 0) { this.skip(); return or; } return this.int() !== 0; }
  /** A 64-bit number, written out. */
  id(): string { if (this.wire !== 0) { this.skip(); return ''; } this.varint(); return BigInt.asIntN(64, (BigInt(this.hi) << 32n) | BigInt(this.lo)).toString(); }
  float(): number { const at = this.at, w = this.wire; this.skip(); if (w !== 5 && w !== 1) return NaN; const v = new DataView(this.b.buffer, this.b.byteOffset + at, w === 5 ? 4 : 8); return w === 5 ? v.getFloat32(0, true) : v.getFloat64(0, true); }
  str(max: number): string { if (this.wire !== 2) { this.skip(); return ''; } const [from, to] = this.span(); const s = decode(this.b, from, Math.min(to, from + max * 4)); return s.length > max ? s.slice(0, max) : s; }
  /** The rest of it, as text. */
  text(max: number): string { const s = decode(this.b, this.at, Math.min(this.end, this.at + max * 4)); return s.length > max ? s.slice(0, max) : s; }
  sub(): Msg | null { if (this.wire !== 2) { this.skip(); return null; } const [from, to] = this.span(); return new Msg(this.b, from, to); }
  /** A list of numbers, in one piece or one by one. */
  ints(out: number[], max: number): void { if (this.wire === 2) { const s = this.sub()!; while (s.at < s.end) { s.varint(); if (out.length < max) out.push((s.hi | 0) * 4294967296 + s.lo); } } else { const w = this.wire, n = this.int(); if (w === 0 && out.length < max) out.push(n); } }
}
const few = (l: string[], s: string, max: number): void => { if (s && l.length < max) l.push(s); };

/** (Kept in 32 bits: 10.1 comes back as 10.100000381.) */
const plainNumber = (f: number): number | undefined => { const n = Math.round(f * 1000) / 1000; return n >= 0 && n < 1e6 ? n : undefined; };
type Placed = RawChapter & { order?: number };
function chapter(m: Msg): Placed {
  const c: Placed = { url: '', name: '', groups: [], read: false, marked: false, page: 0, found: 0, at: 0 }; let f = NaN, s = '';
  while (m.next()) switch (m.field) {
    case 1: c.url = m.str(2000); break; case 2: c.name = m.str(300); break; case 3: few(c.groups, m.str(200), 8); break; case 4: c.read = m.yes(); break; case 5: c.marked = m.yes(); break;
    case 6: c.page = m.int(); break; case 7: c.found = m.int(); break; case 8: c.at = m.int(); break; case 9: f = m.float(); break; case 10: c.order = m.int(); break;
    case 14: c.volume = m.str(20); break; case 15: s = m.str(20); break; case 16: few(c.groups, m.str(200), 8); break; case 17: c.lang = m.str(20); break; default: m.skip();
  }
  const n = /^\d{1,6}(?:\.\d{1,4})?$/.test(s) ? Number(s) : plainNumber(f); if (n !== undefined) c.number = n; if (c.groups.length > 1) c.groups = [...new Set(c.groups)]; return c;
}
/** A chapter only counted: its number, and whether it is read or marked. */
class Counter {
  private all = new Set<number>(); private done = new Set<number>(); private bare = 0; private bareDone = 0; uploads = 0; marked = 0; begun = 0; lastAt = 0; first: string | undefined;
  says: Says | null = null; private young: Young | undefined;
  hear(name: string): void { if (this.says && this.young !== 'never') this.young = this.says(name) || this.young; }
  add(m: Msg): void { let n: number | undefined, read = false, page = 0, name: Msg | null = null; while (m.next()) if (m.field === 2) name = m.sub(); else if (m.field === 4) read = m.yes(); else if (m.field === 5) { if (m.yes()) this.marked++; } else if (m.field === 6) page = m.int(); else if (m.field === 9) n = plainNumber(m.float()); else m.skip(); this.count(n, read); if (!read && page > 0) this.begun++; if (n === 1 && name) this.first ??= name.text(300); if (this.says && name) this.hear(name.text(300)); }
  count(n: number | undefined, read: boolean): void { this.uploads++; if (n === undefined) { this.bare++; if (read) this.bareDone++; } else { this.all.add(n); if (read) this.done.add(n); } }
  get sum(): RawSum { let top = this.all.size ? 0 : this.bare === 1 ? 1 : 0; for (const n of this.all) if (n > top) top = n; return { ...(top ? { top } : {}), uploads: this.uploads, chapters: this.all.size + this.bare, read: this.done.size + this.bareDone, marked: this.marked, begun: this.begun, lastAt: this.lastAt, ...(this.first ? { first: this.first } : {}), ...(this.young ? { young: this.young } : {}) }; }
}
function past(m: Msg, first: number): { url: string; at: number; ms: number } { const h = { url: '', at: 0, ms: 0 }; while (m.next()) if (m.field === first) h.url = m.str(2000); else if (m.field === first + 1) h.at = m.int(); else if (m.field === first + 2) h.ms = m.int(); else m.skip(); return h; }
function track(s: Msg): RawTrack | null {
  const t: RawTrack = { service: 0, id: '', progress: 0, total: 0, score: 0, status: 0, started: 0, finished: 0 }; let old = 0; const num = (x: number): number => (Number.isFinite(x) && x > 0 && x < 1e6 ? x : 0);
  while (s.next()) switch (s.field) { case 1: t.service = s.int(); break; case 3: old = s.int(); break; case 6: t.progress = num(s.float()); break; case 7: t.total = num(s.int()); break; case 8: t.score = num(s.float()); break; case 9: t.status = num(s.int()); break; case 10: t.started = s.int(); break; case 11: t.finished = s.int(); break; case 100: t.id = s.id(); break; default: s.skip(); }
  if (!t.id || t.id === '0') t.id = old > 0 ? String(old) : ''; return t.service > 0 && t.id ? t : null;
}
const blank = (): RawManga => ({ source: '', url: '', title: '', alt: [], artist: '', author: '', about: '', genres: [], status: 0, cover: '', added: 0, chapters: [], sum: { uploads: 0, chapters: 0, read: 0, marked: 0, begun: 0, lastAt: 0 }, cats: [], tracks: [], favourite: true, history: [], groupsOut: [], note: '', mode: 0, origin: '', rating: -1, ids: [] });
function manga(m: Msg, lim: Limits, whole: boolean, names?: Names): RawManga {
  const w = blank();
  const n = new Counter(), list: Placed[] = []; let since = 0, flags = -1; const story = (s: Msg | null, first: number): void => { if (!s || w.history.length >= lim.perWork) return; const h = past(s, first); if (h.at > n.lastAt) n.lastAt = h.at; if (whole) w.history.push(h); };
  while (m.next()) switch (m.field) {
    case 1: w.source = m.id(); break; case 2: w.url = m.str(2000); break; case 3: w.title = m.str(500); break; case 4: w.artist = m.str(300); break; case 5: w.author = m.str(300); break; case 6: w.about = m.str(4000); break; case 7: few(w.genres, m.str(60), 60); break; case 8: w.status = m.int(); break; case 9: w.cover = m.str(2000); break; case 13: w.added = m.int(); break;
    case 14: if (flags < 0) flags = m.int(); else m.skip(); break; case 103: flags = m.int(); break; case 107: since = m.int(); break;
    case 16: { const s = m.sub(); if (!s || n.uploads >= lim.perWork) break; if (!n.uploads && names) n.says = names(w); if (!whole) { n.add(s); break; } const c = chapter(s); n.hear(c.name); n.count(c.number, c.read); if (c.marked) n.marked++; if (!c.read && c.page > 0) n.begun++; if (c.url) list.push(c); break; }
    case 17: m.ints(w.cats, 100); break; case 18: { const s = m.sub(), t = s && track(s); if (t && w.tracks.length < 20) w.tracks.push(t); break; }
    case 100: w.favourite = m.yes(true); break; case 102: story(m.sub(), 0); break; case 104: story(m.sub(), 1); break;
    case 108: few(w.groupsOut, m.str(200), 100); break; case 110: w.note = m.str(10_000); break; case 114: few(w.alt, m.str(500), 40); break; case 117: w.rating = m.int(); break; case 121: w.origin = m.str(20); break;
    case 123: { const s = m.sub(); if (!s) break; let k = '', v = ''; while (s.next()) if (s.field === 1) k = s.str(40); else if (s.field === 2) v = s.str(80); else s.skip(); if (k && v && w.ids.length < 20) w.ids.push([k, v]); break; }
    case OURS: w.ours = m.str(4_000_000); break; default: m.skip();
  }
  // (Before the date of adding there was only the moment it was made a favourite, in seconds.)
  if (w.added <= 0 && since > 0) w.added = since * 1000; w.mode = flags > 0 && (flags & 7) <= 5 ? flags & 7 : 0; w.sum = n.sum;
  // (In the order the source lists them: its first is 0.)
  if (list.some((c, i) => i > 0 && (c.order ?? 0) < (list[i - 1].order ?? 0))) list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)); for (const c of list) delete c.order; w.chapters = list; return w;
}

/* ---------- the file ---------- */
/** The unpacked bytes, taken a piece at a time; what is passed over is never gathered. */
class Flow {
  private buf: Uint8Array = new Uint8Array(0); private at = 0; private size = 0;
  constructor(private r: ReadableStreamDefaultReader<Uint8Array>, private max: number, private signal?: AbortSignal) {}
  private async more(): Promise<boolean> {
    this.signal?.throwIfAborted(); let x: ReadableStreamReadResult<Uint8Array>; try { x = await this.r.read(); } catch { throw new Bad(); }
    if (x.done) return false; this.size += x.value.length; if (this.size > this.max) throw new BackupProblem('too-big'); this.buf = x.value; this.at = 0; return true;
  }
  private async byte(): Promise<number> { while (this.at >= this.buf.length) if (!(await this.more())) return -1; return this.buf[this.at++]; }
  async peek(): Promise<number> { while (this.at >= this.buf.length) if (!(await this.more())) return -1; return this.buf[this.at]; }
  /** −1 when it ends where a field would begin. */
  async varint(): Promise<number> { let n = 0; for (let i = 0; i < 10; i++) { const c = this.at < this.buf.length ? this.buf[this.at++] : await this.byte(); if (c < 0) { if (i) throw new Bad(); return -1; } n += (c & 127) * 2 ** (7 * i); if (c < 128) return n; } throw new Bad(); }
  async take(n: number): Promise<Uint8Array> {
    if (this.buf.length - this.at >= n) return this.buf.subarray(this.at, (this.at += n));
    // (A length is only a claim: room is made for what has come, not for what is promised.)
    const parts: Uint8Array[] = []; let have = 0; while (have < n) { if ((await this.peek()) < 0) throw new Bad(); const part = this.buf.subarray(this.at, this.at + n - have); parts.push(part); have += part.length; this.at += part.length; }
    const out = new Uint8Array(n); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out;
  }
  async pass(n: number): Promise<void> { while (n > 0) { if ((await this.peek()) < 0) throw new Bad(); const k = Math.min(n, this.buf.length - this.at); this.at += k; n -= k; } }
}
type On = (field: number, body: Uint8Array) => void | Promise<void>;
/** Every field at the top; `want` says which of them are handed over, the others are passed by. */
async function walk(file: Blob, want: (field: number) => boolean, on: On, o: { lim: Limits; signal?: AbortSignal; tell?: (field: number, size: number) => void }): Promise<void> {
  if (file.size > o.lim.file) throw new BackupProblem('too-big'); const head = new Uint8Array(await file.slice(0, 2).arrayBuffer()); const packed = head[0] === 0x1f && head[1] === 0x8b; if (packed && typeof DecompressionStream !== 'function') throw new BackupProblem('no-gzip');
  const stream = packed ? file.stream().pipeThrough(new DecompressionStream('gzip') as ReadableWritablePair<Uint8Array, Uint8Array>) : file.stream() as ReadableStream<Uint8Array>; const r = stream.getReader(), f = new Flow(r, o.lim.inside, o.signal); let any = false;
  try {
    const first = await f.peek(); if (first === 0x7b || first === 0x5b) throw new BackupProblem('old-json');
    for (;;) {
      const tag = await f.varint(); if (tag < 0) break; const field = Math.floor(tag / 8), wire = tag % 8; if (!field || field > 1e4) throw new Bad();
      if (wire === 2) { const n = await f.varint(); if (n < 0) throw new Bad(); const mine = want(field); if (mine && n > o.lim.entry) throw new BackupProblem(n > o.lim.inside ? 'broken' : 'too-big'); if (mine) await on(field, await f.take(n)); else await f.pass(n); any ||= field < 200; o.tell?.(field, n); }
      else if (wire === 0) await f.varint(); else if (wire === 1) await f.pass(8); else if (wire === 5) await f.pass(4); else throw new Bad();
    }
  } catch (e) { if (e instanceof Bad || (e instanceof BackupProblem && e.kind === 'broken')) throw new BackupProblem(any ? 'broken' : 'not-a-backup'); throw e; } finally { void r.cancel().catch(() => undefined); }
}
export const asFile = (x: Blob | Uint8Array): Blob => (x instanceof Uint8Array ? new Blob([x as Uint8Array<ArrayBuffer>]) : x);
/** Tells one file from another without reading all of it: its size and, packed, the sum at its end. */
export async function printOf(file: Blob): Promise<string> {
  const hex = (b: Uint8Array): string => [...b].map((x) => x.toString(16).padStart(2, '0')).join(''); const end = new Uint8Array(await file.slice(Math.max(0, file.size - 4096)).arrayBuffer());
  let h = 0x811c9dc5; for (const x of end) h = Math.imul(h ^ x, 0x01000193) >>> 0; return `${file.size.toString(36)}-${h.toString(36)}-${hex(end.slice(-8))}`;
}

/** What is in it besides the works, and how many of those. */
export async function readList(file: Blob, o: { limits?: Partial<Limits>; signal?: AbortSignal; /** The works, handed over on the same way through, their chapters only counted. */ works?: (m: RawManga | null) => void | Promise<void>; names?: Names } = {}): Promise<RawList> {
  const lim = { ...LIMITS, ...o.limits }; const out: RawList = { categories: [], sources: [], stores: [], works: 0, bytes: 0, settings: false }; const seen = new Set<string>(); let known = 0, chapters = 0;
  await walk(file, (f) => f === 2 || f === 100 || f === 101 || f === 106 || (f === OURS && !!o.works) || (f === 1 && !!o.works), async (field, body) => {
    if (field === OURS) { for (const x of besides(body)) await o.works!(x); return; }
    if (field === 1) { if (out.works >= lim.works) throw new BackupProblem('too-big'); const m = one(body, lim, false, o.names); if (m && (chapters += m.sum.uploads) > lim.chapters) throw new BackupProblem('too-big'); await o.works!(m); return; }
    try {
      const m = new Msg(body);
      if (field === 2) { const c = { name: '', order: 0, flags: 0 }; while (m.next()) if (m.field === 1) c.name = m.str(200); else if (m.field === 2) c.order = m.int(); else if (m.field === 100) c.flags = m.int(); else m.skip(); if (out.categories.length < lim.categories) out.categories.push(c); }
      else if (field === 106) { const s: RawStore = { url: '', name: '' }; while (m.next()) if (m.field === 1) s.url = m.str(500); else if (m.field === 2) s.name = m.str(100); else if (m.field === 5) s.key = m.str(200); else m.skip(); if (!s.key) delete s.key; if (/^https:\/\//i.test(s.url) && out.stores.length < 100 && !out.stores.some((x) => x.url === s.url)) out.stores.push(s); }
      else { const old = field === 100 ? 0 : 1, s = { id: '', name: '', lang: '' }; while (m.next()) if (m.field === old) s.name = m.str(100); else if (m.field === old + 1) s.id = m.id(); else if (m.field === old + 2) s.lang = m.str(20); else m.skip(); if (s.id && !seen.has(s.id) && out.sources.length < lim.sources) { seen.add(s.id); out.sources.push(s); } }
    } catch (e) { if (!(e instanceof Bad)) throw e; /* (one damaged line of a list: the others stand) */ }
  }, { lim, signal: o.signal, tell: (f, n) => { if (f === 1) { out.works++; out.bytes += n; if (out.works > lim.works) throw new BackupProblem('too-big'); } if (f === 104 || f === 105) out.settings = true; if (f === 1 || f === 2 || (f >= 100 && f <= 106)) known++; } });
  if (!known) throw new BackupProblem('not-a-backup'); out.categories.sort((a, b) => a.order - b.order); return out;
}
/** One entry; null when it is damaged or has no address: the others are read all the same. */
function one(body: Uint8Array, lim: Limits, whole: boolean, names?: Names): RawManga | null { try { const m = manga(new Msg(body), lim, whole, names); return m.source && m.url ? m : null; } catch (e) { if (!(e instanceof Bad)) throw e; return null; } }
/** The works the other app has no place for (their source is empty). */
function besides(body: Uint8Array): RawManga[] { let l: unknown; try { l = JSON.parse(text.decode(body)); } catch { return []; } return (Array.isArray(l) ? l.slice(0, 5000) : []).filter((x) => x && typeof x === 'object').map((x) => ({ ...blank(), ours: JSON.stringify(x) })); }
/** Its works one by one with all their chapters, from the one numbered `from` on (counted from 0, damaged ones too). */
export async function readWorks(file: Blob, on: (m: RawManga | null, n: number) => void | Promise<void>, o: { limits?: Partial<Limits>; signal?: AbortSignal; from?: number; /** Chapters only counted. */ light?: boolean } = {}): Promise<void> {
  const lim = { ...LIMITS, ...o.limits }, from = o.from ?? 0; let n = 0, chapters = 0;
  await walk(file, (f) => f === OURS || (f === 1 && n >= from), async (f, body) => { if (f === OURS) { for (const x of besides(body)) { if (n >= from) await on(x, n); n++; } return; } if (n >= lim.works) throw new BackupProblem('too-big'); const m = one(body, lim, !o.light); if (m && (chapters += m.sum.uploads) > lim.chapters) throw new BackupProblem('too-big'); await on(m, n); }, { lim, signal: o.signal, tell: (f) => { if (f === 1) n++; } });
}
