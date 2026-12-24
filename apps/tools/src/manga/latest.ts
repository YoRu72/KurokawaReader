// «Which works moved?», asked once for many works: a source's own list of what came out last, compared with how it stood
// the last time, and a catalogue that answers for a hundred of its works in one question. What moved is only a hint: the
// work's own chapters are asked for then, and only they make news (updates.ts). A list is believed once it has shown, for
// works that were asked for one by one beside it, that nothing passes it by; and no longer than it does.
// Nothing here asks, waits or keeps anything.
import type { EngineList } from './engine';
import { DAY, HOW } from './watch';

/** How a source's list stood when it was last read, and how far it is to be believed. */
export interface Sig {
  /** The version of the extension: another one is learned anew. */ v: number;
  /** When it was last read; its first addresses then, as short hashes. */ at: number; top: string[];
  /** Since then every look met the one before it: nothing went past unseen. */ since: number;
  looks: number; shown: number; missed: number; lastMiss?: number;
  /** Addresses of works that had moved. (Settled once the work was asked for there after that look: nothing to cross off.) */ left?: string[];
  /** Times in a row that the list itself could not be read, and when the last time was. */ bad?: number; badAt?: number;
}
export interface Look { /** Above what stood there last time. */ moved: string[]; /** The first few of the list. */ first: string[]; /** What stood there last time was not reached. */ gap: boolean; top: string[]; pages: number }

/** Seven letters for an address: only the order of sixty of them is ever compared. */
export function short(s: string): string { let a = 0x811c9dc5; for (let i = 0; i < s.length; i++) { a ^= s.charCodeAt(i); a = Math.imul(a, 0x01000193); } return (a >>> 0).toString(36); }

/** Where the old order begins in the new list: from there on the entries stand one after another as they did, and what is
 *  missing between them has moved up. (A few may be gone from the site.) -1: not reached. */
export function meets(now: readonly string[], old: readonly string[], whole: boolean): number {
  const was = new Map(old.map((x, i) => [x, i])); const above = new Set<string>();
  for (let i = 0; i < now.length; i++) {
    const run = whole ? Math.min(HOW.order, now.length - i) : HOW.order; if (i + run > now.length) return -1;
    let last = -1, ok = true; for (let j = i; ok && j < i + run; j++) { const at = was.get(now[j]); if (at === undefined || at <= last) ok = false; else last = at; }
    if (ok) { const seen = new Set([...above, ...now.slice(i, i + run)]); let gone = 0; for (let j = 0; j <= last; j++) if (!seen.has(old[j])) gone++; if (gone <= HOW.gone) return i; }
    above.add(now[i]);
  }
  return whole ? now.length : -1;
}
/** Reads the list page by page until it meets how it stood. The first look only learns: one page. */
export async function readList(was: Sig | undefined, page: (n: number) => Promise<Pick<EngineList, 'more'> & { items: readonly { url: string }[] }>, most: number): Promise<Look> {
  const urls: string[] = [], had = new Set<string>(); let pages = 0, end = -1, more = true;
  while (more && pages < (was ? most : 1)) {
    const l = await page(++pages); let grew = false; for (const m of l.items) if (!had.has(m.url)) { had.add(m.url); urls.push(m.url); grew = true; } more = l.more && grew;
    if (was) { end = meets(urls.map(short), was.top, !more); if (end >= 0) break; }
  }
  return { ...stood(was, urls, end), pages };
}
/** What a list says against how it stood. `end`: where that begins in it (`meets`). */
export function stood(was: Sig | undefined, urls: readonly string[], end: number): Look {
  // (Not met: what was not among the first there last time has moved for certain; of the rest nobody knows.)
  const old = new Set(was?.top); return { moved: end >= 0 ? urls.slice(0, end) : was ? urls.filter((u) => !old.has(short(u))) : [], first: urls.slice(0, HOW.first), gap: end < 0, top: urls.slice(0, HOW.kept).map(short), pages: 1 };
}
/** What is written down after a look. `left`: of what moved, and what was owed before, the addresses the library has. */
export function looked(was: Sig | undefined, l: Look, o: { v: number; now: number; left: readonly string[] }): Sig {
  return { v: o.v, at: o.now, top: l.top, since: was && !l.gap ? was.since : o.now, looks: was && !l.gap ? was.looks + 1 : was?.looks ?? 0, shown: was?.shown ?? 0, missed: was?.missed ?? 0, ...(was?.lastMiss ? { lastMiss: was.lastMiss } : {}), ...(o.left.length ? { left: [...o.left] } : {}) };
}
/** Three looks, two works shown, none passed by; after one that was, a month of asking one by one, and the same again. */
export const trusted = (s: Sig, now: number): boolean => s.looks >= HOW.looks && s.shown >= HOW.shown && !(s.lastMiss !== undefined && now - s.lastMiss < HOW.doubt * DAY);
/** What the works asked for one by one said of the list: it had shown so many that brought something new, and so many not. */
export const judged = (s: Sig, shown: number, missed: number, now: number): Sig => (missed ? { ...s, looks: 0, shown: 0, missed: s.missed + missed, lastMiss: now } : shown ? { ...s, shown: s.shown + shown } : s);

/** A list, or a catalogue's answer, as the plan of a round asks it about one work at one source. */
export interface Heard {
  /** It moved, or is still owed from an earlier look. */ moved: ReadonlySet<string>; /** The look before: what moved did so after it. */ before?: number;
  /** Nothing new there since `asked`, as far as it is believed. */ quiet(url: string, asked: number | undefined): boolean;
  /** For `judged`: it would have shown a chapter that came since `asked`. */ saw?(url: string, asked: number | undefined): boolean | undefined;
}
export function heardList(was: Sig | undefined, now: Sig, l: Look, owed: readonly string[]): Heard {
  const moved = new Set([...l.moved, ...owed]), first = new Set(l.first), sure = !l.gap && !!was && trusted(was, now.at);
  // (The first of the list may have moved again since the last look without standing elsewhere: nobody can tell.)
  return { moved, ...(was ? { before: was.at } : {}), quiet: (url, asked) => sure && !moved.has(url) && !first.has(url) && asked !== undefined && asked >= now.since, saw: (url, asked) => (moved.has(url) ? true : l.gap || !was || first.has(url) || asked === undefined || asked < now.since ? undefined : false) };
}

/* ---------- a catalogue that answers for many ---------- */
/** For each of its works: its last chapter as it said it last time, and since when it is known here. */
export interface Ids { at: number; last: Record<string, [chapter: string, since: number]>; left?: string[] }
/** `said`: work → its last chapter now; one it does not name is as before. */
export function heardIds(was: Ids | undefined, said: ReadonlyMap<string, string>, now: number, owed: readonly string[] = []): { ids: Ids; moved: string[] } {
  const last: Ids['last'] = { ...was?.last }, moved = new Set(owed); for (const [id, c] of said) { const o = last[id], s = short(c); if (o && o[0] !== s) moved.add(id); last[id] = [s, o ? o[1] : now]; }
  return { ids: { at: now, last, ...(moved.size ? { left: [...moved] } : {}) }, moved: [...moved] };
}
export const idsQuiet = (i: Ids, id: string, moved: ReadonlySet<string>, asked: number | undefined): boolean => !moved.has(id) && asked !== undefined && !!i.last[id] && asked >= i.last[id][1];
