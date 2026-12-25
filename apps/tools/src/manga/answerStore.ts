// What an extension answered to a search or gave as its list, kept on the device with its age (as the app this section
// learned from keeps the answers of the sites, five megabytes of them), so that the same question does not go to sixty
// sites again on the next day: askAll.ts shows what is kept at once and asks anew behind it when it is no longer fresh. They
// have an account of their own (storage/bounds.ts `searches`): a day of searching takes no place from what is known of the works.
// Nothing is noted while one reads in private or of a source that is private, and nothing that is never shown.
import { db } from '../db';
import type { EngineList, EngineSource } from './engine';
import { behind } from './hands';
import { noNotes } from './library';
import { asAsked, isNever } from './policy';
import { workPrivate } from './private';

/** Up to so old an answer is shown; older than FRESH it is asked for again behind it. */
const KEEP = 3 * 86_400_000; export const FRESH = 3_600_000;
const AT = 'mga:', LARGE = 256 << 10; interface Kept { at: number; s: string }
/** Answers from before that moment count no more, whether they are gone already or not. */
let since = 0, tidied = false;
/** (Until 0.28.1 they lay among the works' facts, with an index of their own.) */
async function older(): Promise<void> {
  if (tidied) return; tidied = true; const was = 'mangaAnswers', l = await db.getMeta<[string][]>(was).catch(() => undefined); if (!Array.isArray(l)) return;
  await Promise.all(l.map(([k]) => db.deleteMeta(`mg:ans:${k}`).catch(() => undefined))); await db.deleteMeta(was).catch(() => undefined);
}

export async function answerKept(key: string): Promise<{ at: number; list: EngineList } | null> {
  const x = await db.getMeta<Kept>(AT + key).catch(() => undefined); if (!x || typeof x.s !== 'string' || x.at <= since) return null;
  try { if (Date.now() - x.at <= KEEP) return { at: x.at, list: JSON.parse(x.s) as EngineList }; } catch { /* not readable: not there */ } void db.deleteMeta(AT + key).catch(() => undefined); return null;
}
/** (Written while the page has nothing better to do. That a site had nothing is not kept: it may have been unwell. Nor is a
 *  list with a work in it that he reads in private: without that one it would be missing the next time.) */
export function keepAnswer(key: string, list: EngineList, src: EngineSource): void {
  if (!list.items.length || noNotes(undefined, src.id) || list.items.some((m) => workPrivate({ key: `src:${src.id}|${m.url}`, ids: {} }))) return; const at = Date.now();
  behind(() => {
    if (at <= since) return; void older(); const items = list.items.filter((m) => !isNever(asAsked(m, src))); if (!items.length) return; const s = JSON.stringify({ items, more: list.more } satisfies EngineList); if (s.length > LARGE) return;
    void db.setMeta(AT + key, { at, s } satisfies Kept).catch(() => undefined);
  });
}
/** All of them gone (a source's settings were changed). */
export function forgetKept(): void { since = Date.now(); void import('../storage/bounds').then((m) => m.bounded('searches')[0].clear()).catch(() => undefined); }
