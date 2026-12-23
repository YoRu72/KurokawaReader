// «Hide what I have watched» in the rows from the film and series database (views/tvFeed.ts): its titles go by the
// database's own numbers, the marks by IMDb ids. The number of each finished title is asked once and kept (one table for
// all profiles: it says which title is which, not who saw it), some twenty a visit, the latest watched first.
import * as T from './tmdb';
import { seen } from './library';
import { enough, hideSeenOn } from '../library/hideSeen';

const KEY = 'kt.tmdb.numbers'; const MAX = 3000; const A_VISIT = 20;
type Done = (x: { id: string }) => boolean;
/** IMDb id → «movie:12» / «tv:34»; empty: the database has no such title. */
const table = (): Record<string, string> => { try { const j = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string>; return j && typeof j === 'object' ? j : {}; } catch { return {}; } };
const keyOf = (c: { kind: T.TmdbKind; id: number }): string => `${c.kind}:${c.id}`;
/** Which of the database's titles the home leaves out (as last learned). */
export function goneOf(done: Done): (c: { kind: T.TmdbKind; id: number }) => boolean {
  if (!hideSeenOn()) return () => false;
  const by = new Map(Object.entries(table()).filter(([, k]) => k).map(([tt, k]) => [k, tt])); return (c) => { const tt = by.get(keyOf(c)); return !!tt && done({ id: tt }); };
}
/** The numbers of the finished titles not known yet; how many were found. Not answering: left for the next visit. */
export async function learn(done: Done, max = A_VISIT): Promise<number> {
  if (!hideSeenOn()) return 0;
  const all = table(); const s = Object.entries(seen()).sort((a, b) => b[1] - a[1]).map(([k]) => k.split(':')[0]);
  let found = 0;
  for (const id of [...new Set(s)].filter((x) => /^tt\d+$/.test(x) && !(x in all) && done({ id: x })).slice(0, max)) {
    const hit = await T.findId(id, false).catch(() => undefined); if (hit === undefined) break;
    all[id] = hit ? keyOf(hit) : ''; if (hit) found++;
    try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(all).slice(-MAX)))); } catch { /* full */ }
  }
  return found;
}
/** A row's titles, the next pages of its list too while fewer than eight are left (hideSeen.ts `enough`). */
export async function wholeRow(ask: (page: number) => Promise<T.TmdbCard[]>, left: (c: T.TmdbCard) => boolean): Promise<T.TmdbCard[]> {
  const tag = (cs: T.TmdbCard[]) => cs.map((c) => ({ id: keyOf(c), c }));
  return (await enough(tag(await ask(1)), (xs) => xs.filter((x) => left(x.c)), async (n) => tag(await ask(n + 1)))).map((x) => x.c);
}
