// The sources' lists kept on the device with their date: what a source of a small whole list has (its `all`), and the
// one page some sources are asked for whatever the name. With them a name is asked only where it can be — the source
// whose list has it first, one whose list lacks it not at all —, and a search shows its first results without a request.
// Fetched and renewed in the background, one at a time, when nothing else is asked, never over mobile data. Only
// addresses that say nothing of the user leave: the same for every name.
import type { Net } from './fetcher';
import type { Clock } from './queue';
import { wholeList, wordsOf, type Offered } from './offered';
import { askNames, matchKeys, matchScore, WEAK } from './match';
import { aliasesOf } from './aliases';
import type { SourceDef } from './source';

/** After this a list is asked for again; after `OLD_MS` it is no longer believed. */
export const RENEW_MS = 7 * 86_400_000; export const OLD_MS = 45 * 86_400_000;
/** A page kept is believed for less: the addresses of its files may move. */
export const PAGE_MS = 7 * 86_400_000;
export interface KeptList { at: number; items?: Offered[]; url?: string; body?: string }
export interface ListStore { get(id: string): Promise<KeptList | undefined>; set(id: string, v: KeptList): Promise<void>; drop(id: string): Promise<void> }
/** Kept in the app's own database (kt.fontList:<source>), not in its settings nor in a backup: it can be fetched again. */
export const dbListStore: ListStore = {
  get: async (id) => (await import('../../db')).db.getMeta<KeptList>(`fontList:${id}`), set: async (id, v) => (await import('../../db')).db.setMeta(`fontList:${id}`, v), drop: async (id) => (await import('../../db')).db.deleteMeta(`fontList:${id}`),
};

/** The one address a source is first asked at whatever the name, or null. */
export function samePage(def: SourceDef): string | null {
  if (def.kind !== 'index' || def.table) return null;
  try { if (def.direct?.('Qzvx Kolm') || def.direct?.('Wmur Tajp')) return null; const a = def.first('Qzvx Kolm'), b = def.first('Wmur Tajp'); return a && a === b && !/qzvx|kolm/i.test(a) ? a : null; } catch { return null; }
}

/** A kept list looked up by a name's keys. */
const indexes = new WeakMap<KeptList, Map<string, Offered[]>>();
export function named(l: KeptList, name: string): Offered[] {
  let m = indexes.get(l); if (!m) { m = new Map(); for (const x of l.items ?? []) for (const k of x.k ?? matchKeys(x.name)) { const a = m.get(k); if (a) a.push(x); else m.set(k, [x]); } indexes.set(l, m); }
  return [...new Set(matchKeys(name).flatMap((k) => m.get(k) ?? []))];
}
const breath = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });
export interface Lists {
  load(): Promise<void>;
  /** Whether a source's list has a name: null when no list says. A copy of a catalogue whose list is here too. */
  says(def: SourceDef, family: string): 'has' | 'lacks' | null;
  /** The kept answer of an address every name asks for. */
  page(url: string): { status: number; body: string; url: string } | null;
  /** Such an address answered: kept, and what it had is what the next name reads. */
  answered(url: string, body: string): void;
  /** What a kept page said no longer holds (its file is gone): asked again next time. */
  stale(url: string): boolean;
  whole(def: SourceDef): KeptList | null;
  /** The lists fetched that are missing or old (`all`: every one); how many came. */
  renew(net: Net, o?: { all?: boolean; go?: () => boolean; use?: (d: SourceDef) => boolean }): Promise<number>;
  /** What is kept, with its date (the settings show it). */
  kept(): { id: string; label: string; at: number; fonts?: number }[];
  forget(): Promise<void>;
}
export function makeLists(o: { defs: () => SourceDef[]; origins: () => Record<string, string>; clock: Pick<Clock, 'now'>; store?: ListStore }): Lists {
  const store = o.store ?? dbListStore; const mem = new Map<string, KeptList>(); let loading: Promise<void> | null = null; let same: Map<string, SourceDef> | null = null; const memo = new Map<string, 'has' | 'lacks'>();
  const base = (d: SourceDef): string => o.origins()[d.id] ?? d.origin; const abs = (d: SourceDef, a: string): string => new URL(a, base(d)).href;
  /** Address → the source whose every name starts there. */
  const pages = (): Map<string, SourceDef> => { if (!same) { same = new Map(); for (const d of o.defs()) { const p = samePage(d); if (p) same.set(abs(d, p), d); } } return same; };
  const young = (k: KeptList | undefined, ms: number): k is KeptList => !!k && o.clock.now() - k.at < ms && k.at <= o.clock.now() + 60_000;
  const put = (id: string, v: KeptList): void => { mem.set(id, v); memo.clear(); void store.set(id, v).catch(() => undefined); };
  const lists: Lists = {
    load: () => (loading ??= Promise.all(o.defs().filter((d) => d.all || samePage(d)).map(async (d) => { const k = await store.get(d.id).catch(() => undefined); if (k && typeof k.at === 'number' && !mem.has(d.id)) mem.set(d.id, k); })).then(() => { memo.clear(); }).catch(() => undefined)),
    whole: (d) => { const k = mem.get(d.id); return d.all && young(k, OLD_MS) && k.items?.length ? k : null; },
    says: (d, family) => {
      const own = lists.whole(d) ? d : d.copyOf ? o.defs().find((x) => x.allOf === d.copyOf && lists.whole(x)) : undefined; if (!own) return null;
      const copy = own !== d; const key = `${own.id}${copy ? '*' : ''}|${family}`; let r = memo.get(key);
      if (!r) { const ask = [...askNames(family), ...aliasesOf(family)]; r = ask.some((n) => named(lists.whole(own)!, n).some((x) => !(copy && x.apart) && matchScore(n, x.name) >= WEAK)) ? 'has' : 'lacks'; if (memo.size > 400) memo.clear(); memo.set(key, r); }
      return r;
    },
    page: (url) => { const d = pages().get(url); const k = d && mem.get(d.id); return k?.body !== undefined && k.url === url && young(k, PAGE_MS) ? { status: 200, body: k.body, url } : null; },
    answered: (url, body) => { const d = pages().get(url); if (d && body.length > 200 && body.length < 1 << 20) put(d.id, { at: o.clock.now(), url, body }); },
    stale: (url) => { const d = pages().get(url); if (!d || !mem.has(d.id)) return false; mem.delete(d.id); void store.drop(d.id).catch(() => undefined); return true; },
    renew: async (net, r = {}) => {
      await lists.load(); let n = 0;
      for (const d of o.defs()) {
        const page = d.all ? null : samePage(d); if ((!d.all && !page) || r.use?.(d) === false) continue; if (!r.all && young(mem.get(d.id), RENEW_MS)) continue; if (r.go && !r.go()) break;
        const url = abs(d, d.all ?? page!); const a = await net.text(url).catch(() => null); if (!a || a.status !== 200) continue;
        if (page) { if (a.body.length > 200 && /[<{[]/.test(a.body)) { put(d.id, { at: o.clock.now(), url, body: a.body }); n++; } continue; }
        const items = wholeList(a.body); if (items.length >= 5) { for (const [i, x] of items.entries()) { x.w = wordsOf(x.name).join(' '); x.k = matchKeys(x.name); if (i % 100 === 99) await breath(); } put(d.id, { at: o.clock.now(), items }); n++; }
      }
      return n;
    },
    kept: () => o.defs().flatMap((d) => { const k = mem.get(d.id); return k ? [{ id: d.id, label: d.label, at: k.at, ...(k.items ? { fonts: k.items.length } : {}) }] : []; }),
    forget: async () => { for (const id of [...mem.keys()]) await store.drop(id).catch(() => undefined); mem.clear(); memo.clear(); },
  };
  return lists;
}

/** Answers of the last minutes read again instead of asked again: the same address wanted by two sources, two fonts, or
 *  a search and then the player. Failures and refusals are never kept. `fresh`: asked anyway (the user's «again»). */
export function remember(net: Net, clock: Pick<Clock, 'now'>, lists: Pick<Lists, 'page' | 'answered'> | null, mem: Memo): (fresh?: boolean) => Net {
  return (fresh = false) => ({
    text: (url) => {
      if (!fresh) { const k = lists?.page(url); if (k) return Promise.resolve(k); const m = mem.text.get(url); if (m && clock.now() - m.at < MEMO_MS) return Promise.resolve(m.r); }
      const on = mem.flying.get(url); if (on) return on;
      const p = net.text(url).then((r) => {
        if ((r.status === 200 || r.status === 404) && r.body.length < 1 << 19) { mem.text.delete(url); mem.text.set(url, { at: clock.now(), r }); for (const k of mem.text.keys()) { if (mem.text.size <= 120) break; mem.text.delete(k); } }
        if (r.status === 200 && (!r.url || r.url === url)) lists?.answered(url, r.body); return r;
      }).finally(() => { mem.flying.delete(url); });
      mem.flying.set(url, p); return p;
    },
    bytes: (url, max, part) => net.bytes(url, max, part),
  });
}
export const MEMO_MS = 10 * 60_000;
export interface Memo { text: Map<string, { at: number; r: Awaited<ReturnType<Net['text']>> }>; flying: Map<string, Promise<Awaited<ReturnType<Net['text']>>>> }
export const newMemo = (): Memo => ({ text: new Map(), flying: new Map() });
