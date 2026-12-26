import { db } from '../db';
import type { EngineList, EngineSource } from './engine';
import { behind } from './hands';
import { noNotes } from './library';
import { asAsked, isNever } from './policy';
import { workPrivate } from './private';

const KEEP = 3 * 86_400_000; export const FRESH = 3_600_000;
const AT = 'mga:', LARGE = 256 << 10; interface Kept { at: number; s: string }
let since = 0, tidied = false;
async function older(): Promise<void> {
  if (tidied) return; tidied = true; const was = 'mangaAnswers', l = await db.getMeta<[string][]>(was).catch(() => undefined); if (!Array.isArray(l)) return;
  await Promise.all(l.map(([k]) => db.deleteMeta(`mg:ans:${k}`).catch(() => undefined))); await db.deleteMeta(was).catch(() => undefined);
}

export async function answerKept(key: string): Promise<{ at: number; list: EngineList } | null> {
  const x = await db.getMeta<Kept>(AT + key).catch(() => undefined); if (!x || typeof x.s !== 'string' || x.at <= since) return null;
  try { if (Date.now() - x.at <= KEEP) return { at: x.at, list: JSON.parse(x.s) as EngineList }; } catch { } void db.deleteMeta(AT + key).catch(() => undefined); return null;
}
export function keepAnswer(key: string, list: EngineList, src: EngineSource): void {
  if (!list.items.length || noNotes(undefined, src.id) || list.items.some((m) => workPrivate({ key: `src:${src.id}|${m.url}`, ids: {} }))) return; const at = Date.now();
  behind(() => {
    if (at <= since) return; void older(); const items = list.items.filter((m) => !isNever(asAsked(m, src))); if (!items.length) return; const s = JSON.stringify({ items, more: list.more } satisfies EngineList); if (s.length > LARGE) return;
    void db.setMeta(AT + key, { at, s } satisfies Kept).catch(() => undefined);
  });
}
export function forgetKept(): void { since = Date.now(); void import('../storage/bounds').then((m) => m.bounded('searches')[0].clear()).catch(() => undefined); }
