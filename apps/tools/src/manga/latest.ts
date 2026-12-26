import type { EngineList } from './engine';
import { DAY, HOW } from './watch';

export interface Sig {
  v: number;
  at: number; top: string[];
  since: number;
  looks: number; shown: number; missed: number; lastMiss?: number;
  left?: string[];
  bad?: number; badAt?: number;
}
export interface Look { moved: string[]; first: string[]; gap: boolean; top: string[]; pages: number }

export function short(s: string): string { let a = 0x811c9dc5; for (let i = 0; i < s.length; i++) { a ^= s.charCodeAt(i); a = Math.imul(a, 0x01000193); } return (a >>> 0).toString(36); }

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
export async function readList(was: Sig | undefined, page: (n: number) => Promise<Pick<EngineList, 'more'> & { items: readonly { url: string }[] }>, most: number): Promise<Look> {
  const urls: string[] = [], had = new Set<string>(); let pages = 0, end = -1, more = true;
  while (more && pages < (was ? most : 1)) {
    const l = await page(++pages); let grew = false; for (const m of l.items) if (!had.has(m.url)) { had.add(m.url); urls.push(m.url); grew = true; } more = l.more && grew;
    if (was) { end = meets(urls.map(short), was.top, !more); if (end >= 0) break; }
  }
  return { ...stood(was, urls, end), pages };
}
export function stood(was: Sig | undefined, urls: readonly string[], end: number): Look {
  const old = new Set(was?.top); return { moved: end >= 0 ? urls.slice(0, end) : was ? urls.filter((u) => !old.has(short(u))) : [], first: urls.slice(0, HOW.first), gap: end < 0, top: urls.slice(0, HOW.kept).map(short), pages: 1 };
}
export function looked(was: Sig | undefined, l: Look, o: { v: number; now: number; left: readonly string[] }): Sig {
  return { v: o.v, at: o.now, top: l.top, since: was && !l.gap ? was.since : o.now, looks: was && !l.gap ? was.looks + 1 : was?.looks ?? 0, shown: was?.shown ?? 0, missed: was?.missed ?? 0, ...(was?.lastMiss ? { lastMiss: was.lastMiss } : {}), ...(o.left.length ? { left: [...o.left] } : {}) };
}
export const trusted = (s: Sig, now: number): boolean => s.looks >= HOW.looks && s.shown >= HOW.shown && !(s.lastMiss !== undefined && now - s.lastMiss < HOW.doubt * DAY);
export const judged = (s: Sig, shown: number, missed: number, now: number): Sig => (missed ? { ...s, looks: 0, shown: 0, missed: s.missed + missed, lastMiss: now } : shown ? { ...s, shown: s.shown + shown } : s);

export interface Heard {
  moved: ReadonlySet<string>; before?: number;
  quiet(url: string, asked: number | undefined): boolean;
  saw?(url: string, asked: number | undefined): boolean | undefined;
}
export function heardList(was: Sig | undefined, now: Sig, l: Look, owed: readonly string[]): Heard {
  const moved = new Set([...l.moved, ...owed]), first = new Set(l.first), sure = !l.gap && !!was && trusted(was, now.at);
  return { moved, ...(was ? { before: was.at } : {}), quiet: (url, asked) => sure && !moved.has(url) && !first.has(url) && asked !== undefined && asked >= now.since, saw: (url, asked) => (moved.has(url) ? true : l.gap || !was || first.has(url) || asked === undefined || asked < now.since ? undefined : false) };
}

export interface Ids { at: number; last: Record<string, [chapter: string, since: number]>; left?: string[] }
export function heardIds(was: Ids | undefined, said: ReadonlyMap<string, string>, now: number, owed: readonly string[] = []): { ids: Ids; moved: string[] } {
  const last: Ids['last'] = { ...was?.last }, moved = new Set(owed); for (const [id, c] of said) { const o = last[id], s = short(c); if (o && o[0] !== s) moved.add(id); last[id] = [s, o ? o[1] : now]; }
  return { ids: { at: now, last, ...(moved.size ? { left: [...moved] } : {}) }, moved: [...moved] };
}
export const idsQuiet = (i: Ids, id: string, moved: ReadonlySet<string>, asked: number | undefined): boolean => !moved.has(id) && asked !== undefined && !!i.last[id] && asked >= i.last[id][1];
