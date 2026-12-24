// What an extension answered to a search or gave as its list, kept on the device with its age (as the app this section
// learned from keeps the answers of the sites, five megabytes of them), so that the same question does not go to sixty
// sites again on the next day: askAll.ts shows what is kept at once and asks anew behind it when it is no longer fresh. The
// oldest go first when there is no more room. Nothing is noted while one reads in private or of a source that is private, and nothing that is never shown.
import { db } from '../db';
import type { EngineList, EngineSource } from './engine';
import { behind } from './hands';
import { noNotes } from './library';
import { asAsked, isNever } from './policy';

/** Up to so old an answer is shown; older than FRESH it is asked for again behind it. */
const KEEP = 3 * 86_400_000; export const FRESH = 3_600_000;
const ROOM = 5 << 20, INDEX = 'mangaAnswers', AT = 'mg:ans:'; type Index = Map<string, [at: number, size: number]>;
let index: Index | null = null, reading: Promise<Index> | null = null, saving = false, epoch = 0;
function open(): Promise<Index> { const mine = epoch; return (reading ??= db.getMeta<[string, [number, number]][]>(INDEX).catch(() => undefined).then((l) => (index ??= new Map(mine === epoch && Array.isArray(l) ? l : [])))); }
function save(): void { if (saving) return; saving = true; setTimeout(() => { saving = false; if (index) void db.setMeta(INDEX, [...index]).catch(() => undefined); }, 1500); }

export async function answerKept(key: string): Promise<{ at: number; list: EngineList } | null> {
  const i = index ?? await open(), e = i.get(key); if (!e || Date.now() - e[0] > KEEP) return null;
  try { const s = await db.getMeta<string>(AT + key); if (typeof s === 'string' && i.get(key) === e) return { at: e[0], list: JSON.parse(s) as EngineList }; } catch { /* not readable: not there */ } i.delete(key); save(); return null;
}
/** (Written while the page has nothing better to do. That a site had nothing is not kept: it may have been unwell.) */
export function keepAnswer(key: string, list: EngineList, src: EngineSource): void {
  if (!list.items.length || noNotes(undefined, src.id)) return; const mine = epoch, at = Date.now();
  behind(() => {
    if (mine !== epoch) return; const s = JSON.stringify({ items: list.items.filter((m) => !isNever(asAsked(m, src))), more: list.more } satisfies EngineList); if (s.length > ROOM / 20) return;
    void open().then((i) => { if (mine !== epoch) return; i.delete(key); i.set(key, [at, s.length]); let all = 0; for (const [, n] of i.values()) all += n; for (const [k, [, n]] of i) { if (all <= ROOM) break; i.delete(k); all -= n; void db.deleteMeta(AT + k).catch(() => undefined); } return db.setMeta(AT + key, s).then(save); }).catch(() => undefined);
  });
}
/** All of them gone (a source's settings were changed). */
export function forgetKept(): void { epoch++; const old = index ? [...index.keys()] : []; index = new Map(); reading = Promise.resolve(index); for (const k of old) void db.deleteMeta(AT + k).catch(() => undefined); save(); }
