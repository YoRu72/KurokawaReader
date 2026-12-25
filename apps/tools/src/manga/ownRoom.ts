// How much room the library's own records take, each written down by itself, so that Settings can say it at once: a record
// is measured when it was written since (storage/keys.ts `touched`), and only then. Nothing in here is ever let go: that is tidy.ts's.
import { openMeta } from '../db';
import { touched } from '../storage/keys';
import { sizeOf } from '../storage/metaTrim';

const AT = 'mgx:own', NEW = 'mgx:own:new', MANY = 40; type Rows = Map<string, number>;
const read = <T>(f: (s: IDBObjectStore) => IDBRequest<T>[]): Promise<T[]> => openMeta().then((d) => new Promise<T[]>((res, rej) => { const t = d.transaction('meta', 'readonly'), qs = f(t.objectStore('meta')); t.oncomplete = () => res(qs.map((q) => q.result)); t.onerror = t.onabort = () => rej(t.error); }));
const write = (f: (s: IDBObjectStore) => void): Promise<void> => openMeta().then((d) => new Promise<void>((res, rej) => { const t = d.transaction('meta', 'readwrite'); f(t.objectStore('meta')); t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error); }));
let rows: Promise<Rows> | null = null, turn: Promise<unknown> = Promise.resolve();
const load = async (): Promise<Rows> => { const [x, late] = await read<unknown>((s) => [s.get(AT), s.get(NEW)]).catch(() => []), m: Rows = new Map(Object.entries((x && typeof x === 'object' ? x : {}) as Record<string, number>).filter(([, n]) => n >= 0)); for (const k of Array.isArray(late) ? late : []) m.delete(String(k)); return m; };
/** The bytes of every record whose key begins so (`mine`: only of these). `anew`: those measured again whatever is known. */
export function ownRoom(pres: readonly string[], mine: (key: string) => boolean = () => true, anew: (key: string) => boolean = () => false): Promise<Rows> {
  const p = turn.then(() => look(pres, mine, anew)); turn = p.catch(() => undefined); return p;
}
async function look(pres: readonly string[], mine: (key: string) => boolean, anew: (key: string) => boolean): Promise<Rows> {
  const all = await (rows ??= load()); let news = touched.size > 0; for (const k of touched) all.delete(k); touched.clear();
  const keys = (await read((s) => pres.map((p) => s.getAllKeys(IDBKeyRange.bound(p, `${p}\uffff`))))).flat().map(String).filter(mine), here = new Set(keys), out: Rows = new Map(); for (const k of [...all.keys()]) if (!here.has(k) && pres.some((p) => k.startsWith(p))) { all.delete(k); news = true; }
  // (Some at a time, for the page goes on meanwhile: the first time it is all of them.)
  const ask = keys.filter((k) => !all.has(k) || anew(k)); for (let i = 0; i < ask.length; i += MANY) { const part = ask.slice(i, i + MANY), vs = await read<unknown>((s) => part.map((k) => s.get(k))); part.forEach((k, n) => { if (vs[n] !== undefined) all.set(k, sizeOf(vs[n])); }); if (i) await new Promise((r) => setTimeout(r, 0)); }
  if (ask.length || news) await write((s) => { s.put(Object.fromEntries(all), AT); s.delete(NEW); }).catch(() => undefined); for (const k of keys) out.set(k, all.get(k) ?? 0); return out;
}
// (The app may be closed before anybody asks: which ones were written since is remembered.)
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'hidden' || !touched.size) return; const now = [...touched]; void read<unknown>((s) => [s.get(NEW)]).then(([had]) => write((s) => { s.put([...new Set([...(Array.isArray(had) ? had : []), ...now])], NEW); })).catch(() => undefined); });
