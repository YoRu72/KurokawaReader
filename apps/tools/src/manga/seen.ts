import { activeId } from '../library/profiles';
import { keep, type Keep, type Op } from './keep';
import { editInfo } from './known';
import type { MarksData } from './readMarks';
import type { ChapterKey, LibraryEntry, Work } from './types';
import { keysOf } from './works';

export interface Seen { w: Work; m: MarksData; at: number; marks?: ChapterKey[]; last?: LibraryEntry['last']; out?: string[]; woke?: 1 }
export interface SeenAt { to: string }
export const seenKey = (work: string): string => `seen:${work}`;
export const isSeen = (x: Seen | SeenAt): x is Seen => 'w' in x;

export type Addresses = Record<string, { p: string; u: Record<ChapterKey, string> }>;
export const addrKey = (work: string): string => `addr:${work}`;
export function packAddresses(list: readonly { key: ChapterKey; url: string }[]): Addresses[string] {
  let p = list[0]?.url ?? ''; for (const x of list) { let i = 0; while (i < p.length && p[i] === x.url[i]) i++; p = p.slice(0, i); } if (list.length === 1) p = '';
  const u: Record<ChapterKey, string> = {}; for (const x of list) { const rest = x.url.slice(p.length); u[x.key] = x.key in u ? `${u[x.key]}\n${rest}` : rest; } return { p, u };
}
export const addressesOf = (a: Addresses[string]): { key: ChapterKey; url: string }[] => Object.entries(a.u).flatMap(([key, l]) => l.split('\n').map((rest) => ({ key, url: a.p + rest })));
export function joinAddresses(a: Addresses | undefined, b: Addresses): Addresses {
  if (!a) return b; const out = { ...a }; let did = false;
  for (const [at, x] of Object.entries(b)) { const had = a[at] && addressesOf(a[at]), have = new Set(had?.map((y) => y.url)); const more = addressesOf(x).filter((y) => !have.has(y.url)); if (had && !more.length) continue; out[at] = had ? packAddresses([...had, ...more]) : x; did = true; }
  return did ? out : a;
}

export async function waiting(w: Pick<Work, 'key' | 'ids' | 'sourceRefs'>, k: Keep = keep()): Promise<{ home: string; seen: Seen }[]> {
  const at = await k.some<Seen | SeenAt>(keysOf(w).map(seenKey)); if (!at.size) return []; const homes = [...new Set([...at].map(([key, x]) => (isSeen(x) ? key : seenKey(x.to))))];
  return [...await k.some<Seen>(homes)].filter(([, s]) => isSeen(s)).map(([key, seen]) => ({ home: key.slice(5), seen }));
}
export const gone = (home: string, s: Seen): Op[] => [seenKey(home), ...keysOf(s.w).map(seenKey)].map((key) => [key, undefined]);
export async function wake(w: Work, id = activeId()): Promise<boolean> {
  const k = keep(id), found = await waiting(w, k); if (!found.length) return false; const lib = (await import('./library')).libraryOf(id); let did = false;
  for (const { home, seen: s } of found) {
    const mine = lib.all().find((e) => keysOf(w).includes(e.workKey)); const had = s.woke && lib.marks(w) > 0; if (had && !mine) continue;
    if (!had) { lib.takeMarks(w, s.m, s.last); did = true; } if (!mine) { await k.set(seenKey(home), { ...s, woke: 1 }); continue; }
    if (s.marks?.length || s.out?.length) await editInfo(mine.workKey, (i) => ({ marks: [...new Set([...(i.marks ?? []), ...(s.marks ?? [])])], groupsOut: [...new Set([...(i.groupsOut ?? []), ...(s.out ?? [])])] }), k);
    await (await import('./adopt')).adopt([home, ...keysOf(s.w)], mine.workKey, k); await k.write(gone(home, s)); did = true;
  }
  return did;
}
