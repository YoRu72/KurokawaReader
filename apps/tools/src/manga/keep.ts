// Where the Manga library keeps what is its own, apart for each profile: in IndexedDB what grows with the library (each
// work's counts and note, its known chapters, the history, what a check found), and in the app's storage the few choices
// (categories, filters), which so travel in the app's own backup. None of it can be fetched again, so nothing here is
// ever let go to make room (storage/metaTrim.ts passes these keys by). Without IndexedDB it is kept until the app closes.
import { openMeta } from '../db';
import { touched } from '../storage/keys';
import { activeId, keyFor, registry, type ProfileKey } from '../library/profiles';
import { setItemWithRecovery } from '../storage/recovery';
import type { ChapterKey, Lang, LibraryEntry, Work } from './types';

const BASE = 'manga.lib:';
export type Op = [key: string, value: unknown];
/** The place itself: tests bring their own. `undefined` written takes the key away. */
export interface Backing { get(key: string): Promise<unknown>; /** Several at once. */ some?(keys: readonly string[]): Promise<unknown[]>; range(from: string, to: string): Promise<[string, unknown][]>; keys(from: string, to: string): Promise<string[]>; write(ops: readonly Op[]): Promise<void> }

const request = <T>(run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => openMeta().then((d) => new Promise<T>((res, rej) => { const q = run(d.transaction('meta', 'readonly').objectStore('meta')); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }));
const idb: Backing = {
  get: (k) => request((s) => s.get(k)),
  some: (keys) => openMeta().then((d) => new Promise((res, rej) => { const t = d.transaction('meta', 'readonly'), s = t.objectStore('meta'), qs = keys.map((k) => s.get(k)); t.oncomplete = () => res(qs.map((q) => q.result as unknown)); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); })),
  keys: (a, b) => request((s) => s.getAllKeys(IDBKeyRange.bound(a, b))).then((ks) => ks.map(String)),
  range: (a, b) => openMeta().then((d) => new Promise((res, rej) => {
    const t = d.transaction('meta', 'readonly'), s = t.objectStore('meta'), r = IDBKeyRange.bound(a, b); const ks = s.getAllKeys(r), vs = s.getAll(r);
    t.oncomplete = () => res(ks.result.map((k, i) => [String(k), vs.result[i]])); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  })),
  // (All of them or none: a work's counts and its history never tell two stories.)
  write: (ops) => openMeta().then((d) => new Promise<void>((res, rej) => {
    const t = d.transaction('meta', 'readwrite'), s = t.objectStore('meta'); for (const [k, v] of ops) if (v === undefined) s.delete(k); else s.put(v, k);
    t.oncomplete = () => { for (const [k] of ops) touched.add(k); res(); }; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  })),
};
export function inMemory(m = new Map<string, unknown>()): Backing & { map: Map<string, unknown> } {
  const keys = (a: string, b: string): string[] => [...m.keys()].filter((k) => k >= a && k <= b).sort(); const copy = (v: unknown): unknown => (v === undefined ? undefined : structuredClone(v));
  return { map: m, get: async (k) => copy(m.get(k)), keys: async (a, b) => keys(a, b), range: async (a, b) => keys(a, b).map((k) => [k, copy(m.get(k))]), write: async (ops) => { for (const [k, v] of ops) if (v === undefined) m.delete(k); else m.set(k, copy(v)); } };
}
let backing: Backing | null = null;
const place = (): Backing => (backing ??= typeof indexedDB === 'undefined' ? inMemory() : idb);
export function useBacking(b: Backing | null): void { backing = b; }

/** One profile's shelf of records. */
export class Keep {
  private turn = new Map<string, Promise<unknown>>();
  constructor(readonly profile: string) {}
  private at(key: string): string { return `${BASE}${this.profile}:${key}`; }
  get<T>(key: string): Promise<T | undefined> { return place().get(this.at(key)) as Promise<T | undefined>; }
  /** Every record whose key begins with `prefix`, by what follows it. */
  async many<T>(prefix: string): Promise<Map<string, T>> { const p = this.at(prefix); return new Map((await place().range(p, `${p}\uffff`)).map(([k, v]) => [k.slice(p.length), v as T])); }
  /** What follows `prefix` in the keys of those that begin with it. */
  async keys(prefix: string): Promise<string[]> { const p = this.at(prefix); return (await place().keys(p, `${p}\uffff`)).map((k) => k.slice(p.length)); }
  /** Several records, those there are. */
  async some<T>(keys: readonly string[]): Promise<Map<string, T>> { if (!keys.length) return new Map(); const b = place(), ks = keys.map((k) => this.at(k)); const vs = b.some ? await b.some(ks) : await Promise.all(ks.map((k) => b.get(k))); return new Map(keys.map((k, i): [string, T] => [k, vs[i] as T]).filter(([, v]) => v !== undefined)); }
  set(key: string, value: unknown): Promise<void> { return this.write([[key, value]]); }
  del(key: string): Promise<void> { return this.write([[key, undefined]]); }
  write(ops: readonly Op[]): Promise<void> { return ops.length ? place().write(ops.map(([k, v]) => [this.at(k), v])) : Promise.resolve(); }
  /** Read, changed and written again, one after another for the same key; `undefined` answered takes it away, the same
   *  value given back writes nothing. */
  change<T>(key: string, f: (old: T | undefined) => T | undefined): Promise<T | undefined> {
    const run = (this.turn.get(key) ?? Promise.resolve()).catch(() => undefined).then(async () => { const old = await this.get<T>(key); const next = f(old); if (next !== old) await this.set(key, next); return next; });
    this.turn.set(key, run); void run.catch(() => undefined).then(() => { if (this.turn.get(key) === run) this.turn.delete(key); }); return run;
  }
  /** Several records in one turn: `f` is given them as they are and writes them itself (`write`); meanwhile whoever
   *  wants to change one of them waits. */
  together<T>(keys: readonly string[], f: (now: Map<string, unknown>) => Promise<T>): Promise<T> {
    const before = [...new Set(keys.map((k) => this.turn.get(k)).filter((x): x is Promise<unknown> => !!x))]; const run = Promise.all(before.map((x) => x.catch(() => undefined))).then(async () => f(await this.some<unknown>(keys)));
    for (const k of keys) this.turn.set(k, run); void run.then(() => undefined, () => undefined).then(() => { for (const k of keys) if (this.turn.get(k) === run) this.turn.delete(k); }); return run;
  }
}
const open = new Map<string, Keep>();
/** The active profile's. */
export function keep(id = activeId()): Keep { let k = open.get(id); if (!k) open.set(id, k = new Keep(id)); return k; }

/** Records of profiles deleted for good are taken away. Only a number given out before and no longer in the list counts:
 *  a list that could not be read never costs anybody a library. */
export async function sweep(): Promise<number> {
  const r = registry(); const here = new Set(r.list.map((p) => p.id)); const next = r.next ?? 0;
  const gone = (await place().keys(BASE, `${BASE}\uffff`)).filter((k) => { const id = k.slice(BASE.length).split(':', 1)[0]; const n = /^p(\d+)$/.exec(id); return !!n && !here.has(id) && Number(n[1]) < next && here.size > 0; });
  if (gone.length) await place().write(gone.map((k) => [k, undefined])); return gone.length;
}

/* ---------- the few choices ---------- */
const heard = new Set<() => void>();
export function onChoices(f: () => void): () => void { heard.add(f); return () => { heard.delete(f); }; }
/** A small record in the app's storage, read through `clean` whatever is there; the active profile's, or another's.
 *  `set` answers whether it could be stored. */
export function choice<T>(base: ProfileKey, clean: (x: unknown) => T): { get(id?: string): T; set(v: T, id?: string): boolean; edit(f: (v: T) => T, id?: string): T } {
  const get = (id = activeId()): T => { try { return clean(JSON.parse(localStorage.getItem(keyFor(base, id)) ?? 'null')); } catch { return clean(null); } };
  const set = (v: T, id = activeId()): boolean => { const ok = setItemWithRecovery(keyFor(base, id), JSON.stringify(clean(v))); for (const f of [...heard]) f(); return ok; };
  return { get, set, edit: (f, id = activeId()) => { const v = clean(f(get(id))); set(v, id); return v; } };
}
/** Text from a person or a file: one line, no direction tricks, not endless. */
export const line = (s: unknown, max: number): string => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
export const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : {});
export const strings = (x: unknown, max = 500, long = 400): string[] => (Array.isArray(x) ? [...new Set(x.filter((s): s is string => typeof s === 'string' && s.length <= long))].slice(0, max) : []);
export const oneOf = <T extends string | number>(x: unknown, all: readonly T[], or: T): T => (all.includes(x as T) ? x as T : or);

/* ---------- the library itself, as these files need it (manga/library.ts keeps it) ---------- */
/** What is to change of one work: only the fields given. */
export interface LibraryChange {
  key: string;
  /** Put in the library, or its card replaced. */ /** What `work` says of its age and its cover is taken as it stands, also where it says less than the card kept (two works told apart again). */ outright?: true; work?: Work;
  /** Taken out of it. */ gone?: true;
  category?: string[]; addedAt?: number;
  read?: ChapterKey[]; unread?: ChapterKey[] | 'all';
  last?: LibraryEntry['last'] | null;
  lang?: Lang; synopsisLang?: Lang; preferredGroups?: string[]; readerPrefs?: LibraryEntry['readerPrefs']; /** What a list elsewhere says of it. */ al?: LibraryEntry['al'] | null;
}
export interface LibraryPort { all(): LibraryEntry[]; get(key: string): LibraryEntry | null; /** Told when anything in it changes. */ on?(f: () => void): () => void; /** All of them written at once, or none: null when there is no room; else how to take it back. */ change(list: readonly LibraryChange[]): (() => void) | null }

/* ---------- out and in, with the app's backup ---------- */
/** What a record has to look like to be taken from a file; a run under way and keys not known here are not taken. */
const rows = (v: unknown, ...text: string[]): boolean => Array.isArray(v) && v.every((x) => text.every((f) => typeof obj(x)[f] === 'string')); const isWork = (w: unknown): boolean => typeof obj(w).key === 'string' && rows(obj(w).titles, 'text') && Array.isArray(obj(w).sourceRefs) && Array.isArray(obj(w).authors) && !!obj(w).ids;
const FITS: [RegExp, (v: unknown) => boolean][] = [
  [/^info:./, (v) => !Array.isArray(v) && (obj(v).marks === undefined || strings(obj(v).marks, 1e6).length === (obj(v).marks as unknown[]).length) && ['undefined', 'string'].includes(typeof obj(v).note)], [/^told:./, (v) => !Array.isArray(v) && Object.values(obj(v)).every((x) => Array.isArray(x) && typeof x[0] === 'number' && typeof x[1] === 'string')], [/^known:./, (v) => rows(v, 'k') && (v as { l?: unknown }[]).every((x) => Array.isArray(x.l))],
  // (What was found out of it: whether it was asked about, and when it may be again; the covers it found by their addresses.)
  [/^fill:./, (v) => !Array.isArray(v) && ['at', 'next', 'h', 'x'].every((f) => ['undefined', 'number'].includes(typeof obj(v)[f])) && (obj(v).c === undefined || rows(obj(v).c, 'by', 'url'))],
  [/^hist:./, (v) => isWork(obj(v).w) && rows(obj(v).c, 'k', 'r') && Array.isArray(obj(v).d) && (obj(v).d as unknown[]).every((x) => Array.isArray(x) && typeof x[0] === 'number')], [/^watch:./, (v) => isWork(obj(v).work) && Array.isArray(obj(v).wishes)], [/^log(new)?$/, (v) => rows(v, 'w', 'k', 's', 'u')], [/^seen:./, (v) => (typeof obj(v).to === 'string' || (isWork(obj(v).w) && !!obj(v).m && typeof obj(v).m === 'object'))], [/^addr:./, (v) => !Array.isArray(v) && Object.values(obj(v)).every((x) => typeof obj(x).p === 'string' && !!obj(x).u && Object.values(obj(obj(x).u)).every((y) => typeof y === 'string'))], [/^names$/, (v) => !Array.isArray(v) && Object.values(obj(v)).every((x) => typeof obj(x).name === 'string')], [/^people$/, (v) => !Array.isArray(v) && Object.values(obj(v)).every((f) => typeof obj(obj(f).person).key === 'string')], [/^works$/, (v) => rows(v, 'p', 'name') && (v as unknown[]).every((x) => isWork(obj(x).work))],
];
export const packed = (key: string, v: unknown): boolean => !!v && typeof v === 'object' && key.length < 3000 && FITS.some(([r, ok]) => r.test(key) && ok(v));
/** Whether a record of this name goes with a backup. */
export const carriedKey = (key: string): boolean => FITS.some(([r]) => r.test(key));
export type Packed = Record<string, Record<string, unknown>>;
/** Everything the profiles keep here, for the app's backup. */
export async function packKeep(ids: readonly string[] = registry().list.map((p) => p.id)): Promise<Packed> {
  const out: Packed = {}; for (const id of ids) { const m = [...await keep(id).many<unknown>('')].filter(([k]) => FITS.some(([r]) => r.test(k))); if (m.length) out[id] = Object.fromEntries(m); } return out;
}
const TAKEN = 'manga.undo'; let part = 0;
/** (A cover kept on another phone is not kept on this one.) */
const bringable = (k: string, v: unknown): unknown => { if (!k.startsWith('fill:')) return v; const { p: _p, ...r } = obj(v); return r; };
/** The same as `unpackKeep`, some records at a time (backupStream.ts): begun, then as often as needed. */
export async function startKeep(): Promise<void> { part = 0; const old = await place().keys(`${TAKEN}:`, `${TAKEN}:\uffff`); await place().write([[TAKEN, undefined], ...old.map((k): Op => [k, undefined])]); }
export async function putKeep(id: string, list: readonly [string, unknown][]): Promise<number> {
  if (!/^p\d{1,6}$/.test(id)) return 0; const good = list.filter(([k, v]) => packed(k, v)); if (!good.length) return 0; const had = await keep(id).some<unknown>(good.map(([k]) => k));
  await place().write([[`${TAKEN}:${String(part++).padStart(6, '0')}`, good.map(([k]): Op => [`${BASE}${id}:${k}`, had.get(k) ?? null])], ...good.map(([k, v]): Op => [`${BASE}${id}:${k}`, bringable(k, v)])]); return good.length;
}
/** Put over what is here; answers how many records. What was there is set aside first, until the restore is agreed with
 *  or taken back (a file that brings none lets go of what an older restore set aside). */
export async function unpackKeep(data: unknown): Promise<number> {
  const was: Op[] = [], ops: Op[] = []; for (const [id, m] of Object.entries(obj(data))) { if (!/^p\d{1,6}$/.test(id)) continue; const had = await keep(id).many<unknown>(''); for (const [k, v] of Object.entries(obj(m))) if (packed(k, v)) { const at = `${BASE}${id}:${k}`; ops.push([at, bringable(k, v)]); was.push([at, had.get(k) ?? null]); } }
  await startKeep(); await place().write([[TAKEN, was.length ? was : undefined]]); for (let i = 0; i < ops.length; i += 500) await place().write(ops.slice(i, i + 500)); return ops.length;
}
export async function undoUnpack(back: boolean): Promise<void> {
  for (const at of [TAKEN, ...await place().keys(`${TAKEN}:`, `${TAKEN}:\uffff`)]) { const was = (await place().get(at)) as Op[] | undefined; if (was) await place().write([...(back ? was.map(([k, v]): Op => [k, v ?? undefined]) : []), [at, undefined]]); }
}
