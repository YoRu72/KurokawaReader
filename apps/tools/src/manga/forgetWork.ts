// What the device keeps of a work only to be quicker the next time, let go: he reads it in private from now on, or it has
// turned out to be one that is never shown — of that one no more stays than the bare word that it is one (keptRule.ts).
// Nothing that is his goes: not the library, not what he has read or marked.
import { amend, cached, names, ready } from '../anime/listCache';
import { db } from '../db';
import type { EngineList } from './engine';
import { isVerdict } from './keptRule';
import { asRows, rowsBut, rowsWithout, type KeptRows } from './keptRows';
import { MB_SITES } from './mangabaka';
import { muNumber } from './mangaupdates';
import type { Rated } from './rated';
import { forgetMarks } from './sourceMarks';
import type { WorkFacts } from './types';
import { wdKey } from './wikidata';

const DISCOVER = 'discover:manga';
type Gone = Pick<Rated, 'key' | 'ids' | 'sourceRefs' | 'titles' | 'title'>;
const keysIn = (w: Gone): string[] => [...new Set([...(w.key ? [w.key] : []), ...(w.ids?.al ? [`al:${w.ids.al}`] : []), ...(w.ids?.md ?? []).map((m) => `md:${m}`), ...(w.ids?.mb ? [`mb:${w.ids.mb}`] : []), ...(w.sourceRefs ?? []).map((r) => `src:${r.sourceId}|${r.url}`)])];
/** `bare`: under these stands what a catalogue says of the work by its number; the verdict alone may stay there. */
function namesOf(w: Gone): { bare: string[]; all: string[]; within: string[] } {
  const keys = keysIn(w), of = (p: string): string[] => keys.filter((k) => k.startsWith(p)).map((k) => k.slice(p.length)), al = of('al:'), md = of('md:'), mb = of('mb:'), mu = muNumber(w.ids?.mu), wd = w.ids && wdKey(w.ids); const text = [...(w.titles ?? []).map((t) => t.text), ...(w.title ? [w.title] : [])];
  return {
    bare: [...al.map((n) => `al:full:${n}`), ...md.map((m) => `md:${m}`), ...mb.map((n) => `mb:${n}`), ...MB_SITES.flatMap(([k, site]) => { const n = w.ids?.[k] ?? (k === 'al' ? al[0] : undefined); return n ? [`mb:${site}:${n}`] : []; })],
    all: [...of('src:').map((x) => `det:${x}`), ...al.map((n) => `al:rec:${n}`), ...md.map((m) => `md:agg:${m}`), ...mb.map((n) => `mb:img:${n}`), ...text.map((t) => `md:q:${t.toLowerCase()}`), ...keys.flatMap((k) => [`bg:s:${k}`, `ma:${k}`]), ...(mu ? [`mu:s:${mu}`] : []), ...(w.ids?.kt ? [`kt:m:${w.ids.kt}`] : []), ...(wd ? [`wd:${wd}`] : [])],
    within: [...keys.flatMap((k) => [`rel:al:${k}:`, `rel:md:${k}:`]), ...md],
  };
}
const verdict = (v: unknown): boolean => (Array.isArray(v) ? v.length > 0 && v.every(verdict) : !!v && typeof v === 'object' && ('verdict' in v || isVerdict(v as WorkFacts)));
const drop = (k: string): Promise<void> => db.deleteMeta(k).catch(() => undefined), keysAt = (pre: string): Promise<string[] | null> => Promise.resolve().then(() => db.metaKeys(pre)).catch(() => null);

const due: { w: Gone; never: boolean }[] = []; let turn: Promise<void> | null = null;
/** (Many at once — a list that is drawn finds several — are looked for in one go.) */
export function forgetWork(w: Gone, never = false): Promise<void> { due.push({ w, never }); return (turn ??= Promise.resolve().then(async () => { try { while (due.length) await letGo(due.splice(0)); } finally { turn = null; } })); }
async function letGo(l: readonly { w: Gone; never: boolean }[]): Promise<void> {
  const there = await keysAt('mg:'), has = there && new Set(there), rows = (keys: ReadonlySet<string>, never: boolean): Promise<void> => inRows((v) => (asRows(v) ? rowsWithout(v as KeptRows, keys) : never ? listsWithout(v, keys) : null));
  for (const { w, never } of l) {
    const n = namesOf(w), here = (k: string): boolean => !has || has.has(k); for (const k of n.all) if (here(`mg:${k}`)) await drop(`mg:${k}`);
    for (const k of n.bare) if (here(`mg:${k}`) && !(never && verdict((await db.getMeta<{ v?: unknown }>(`mg:${k}`).catch(() => undefined))?.v))) await drop(`mg:${k}`);
    for (const k of there ?? []) if (/^mg:(?:rel:|md:cov:)/.test(k) && n.within.some((x) => (x.startsWith('rel:') ? k.startsWith(`mg:${x}`) : k.startsWith('mg:md:cov:') && k.includes(x)))) await drop(k);
  }
  await rows(new Set(l.filter((x) => !x.never).flatMap((x) => keysIn(x.w))), false); const never = l.filter((x) => x.never), refs = (x: typeof l): { sourceId: string; url: string }[] => x.flatMap((y) => keysIn(y.w)).flatMap((k) => { const m = /^src:([^|]+)\|(.+)$/s.exec(k); return m ? [{ sourceId: m[1], url: m[2] }] : []; });
  if (never.length) { await rows(new Set(never.flatMap((x) => keysIn(x.w))), true); await inAnswers(refs(never)); } await inAnswers(refs(l.filter((x) => !x.never)), true);
}
/** Discover's rows, the catalogue's own too. */
async function inRows(without: (v: unknown) => unknown): Promise<void> { if (!names(DISCOVER).length) return; await ready(); for (const k of names(DISCOVER)) { const v = without(cached(k)?.v); if (v) amend(k, v); } }
type Lists = { facts?: WorkFacts }[]; const listsWithout = (v: unknown, keys: ReadonlySet<string>): unknown => {
  let some = false; const of = (l: Lists): Lists => l.filter((x) => { const out = !!x?.facts && keys.has(x.facts.at); some ||= out; return !out; }); const now = Array.isArray(v) ? of(v as Lists) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, l]) => [k, Array.isArray(l) ? of(l as Lists) : l])) : v; return some ? now : null;
};
/** What a source answered to a search (answerStore.ts), without these entries of it. `whole`: the answer goes, for they are to
 *  be there the next time. */
async function inAnswers(refs: readonly { sourceId: string; url: string }[], whole = false): Promise<void> {
  for (const id of new Set(refs.map((r) => r.sourceId))) for (const k of (await keysAt(`mga:${id}@`)) ?? []) {
    const x = await db.getMeta<{ at: number; s: string }>(k).catch(() => undefined); let l: EngineList; try { l = JSON.parse(x!.s) as EngineList; } catch { continue; } const items = l.items.filter((m) => !refs.some((r) => r.sourceId === id && r.url === m.url)); if (items.length === l.items.length) continue;
    await (items.length && !whole ? db.setMeta(k, { at: x!.at, s: JSON.stringify({ ...l, items }) }).catch(() => undefined) : drop(k));
  }
}
/** Everything these sources ever answered. */
export async function forgetAnswered(ids: readonly string[]): Promise<void> {
  for (const id of ids) for (const pre of [`mg:det:${id}|`, `mga:${id}@`]) for (const k of (await keysAt(pre)) ?? []) await drop(k);
  forgetMarks(ids); const of = new Set(ids); await inRows((v) => (asRows(v) ? rowsBut(v as KeptRows, of) : null));
}
