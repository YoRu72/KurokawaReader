// Which sources are asked for one family, and in what order: the user's own order and switches, what the kept lists say,
// what each source did before (stats.ts), the scripts it is made for.
import { aliasesOf } from './aliases';
import type { Lists } from './lists';
import { askNames } from './match';
import { normFamily } from './normalise';
import type { Script, SourceDef } from './source';
import type { Stats } from './stats';

/** The user's list of sources: his order, and those he turned off. */
export interface SourcePrefs { sources: { id: string; on: boolean }[] }
/** The user's order with every source defined: one he has never seen (added after he saved his list) goes in at its
 *  built-in place — after the last of his that comes before it there (first if none) — on; never appended after his. */
export function sourceOrder(saved: { id: string; on?: boolean }[], all: SourceDef[]): { id: string; on: boolean }[] {
  const ids = all.map((d) => d.id); const out: { id: string; on: boolean }[] = []; const seen = new Set<string>();
  for (const s of saved) if (ids.includes(s.id) && !seen.has(s.id)) { seen.add(s.id); out.push({ id: s.id, on: s.on !== false }); }
  ids.forEach((id, i) => { if (seen.has(id)) return; seen.add(id); let at = 0; out.forEach((x, j) => { if (ids.indexOf(x.id) < i) at = j + 1; }); out.splice(at, 0, { id, on: true }); });
  return out;
}
/** The sources to ask, in the user's order (sourceOrder); those he turned off left out. A source whose files are split
 *  per script is asked after every other: a whole file is taken first wherever one exists. */
export function orderedSources(p: SourcePrefs, all: SourceDef[]): SourceDef[] {
  const byId = new Map(all.map((s) => [s.id, s]));
  const out = sourceOrder(p.sources, all).filter((s) => s.on).map((s) => byId.get(s.id)!);
  const split = (d: SourceDef) => d.kind === 'catalogue' && d.split === true;
  return [...out.filter((d) => !split(d)), ...out.filter(split)];
}

const SUB_SCRIPT: Record<string, Script> = { arabic: 'arabic', japanese: 'cjk', korean: 'cjk', 'chinese-simplified': 'cjk', cyrillic: 'cyrillic', greek: 'greek', hebrew: 'hebrew', thai: 'thai' };
/** The scripts a family is wanted for: those of its lines (beyond Latin) and of its own name's letters. */
export function scriptsWanted(family: string, subsets?: string[]): Set<Script> {
  const w = new Set<Script>(); for (const x of subsets ?? []) if (SUB_SCRIPT[x]) w.add(SUB_SCRIPT[x]);
  if (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(family)) w.add('cjk'); if (/[\u0600-\u06ff\u0750-\u077f]/.test(family)) w.add('arabic');
  if (/[\u0400-\u04ff]/.test(family)) w.add('cyrillic'); if (/[\u0370-\u03ff]/.test(family)) w.add('greek'); if (/[\u0590-\u05ff]/.test(family)) w.add('hebrew'); if (/[\u0e00-\u0e7f]/.test(family)) w.add('thai');
  return w;
}
/** A source that cannot have the name (its first address is none, by the name, its family alone, or another name). */
function cannotHave(def: SourceDef, family: string): boolean {
  if (def.kind !== 'index') return false;
  try { return [...askNames(family), ...aliasesOf(family)].every((n) => !def.direct?.(n) && def.first(n) === null); } catch { return false; }
}
/** A source of the wanted script itself, not a catalogue of every script. */
const madeFor = (d: SourceDef, want: Set<Script>): boolean => !!want.size && !!d.scripts?.length && !d.scripts.includes('all') && d.scripts.some((x) => x !== 'latin' && want.has(x));
/** Copies of one catalogue asked for a font before the rest of them are taken to lack it too. */
export const COPIES = 2;
/**
 * The sources to ask for one family, in order: those on (the user's order), less those that cannot have the name, rest
 * after failing, or said in the last 12 hours that they lack it (`force`: those asked again); those for the family's
 * scripts first (a catalogue of every script among them), Latin-only ones next, those of other scripts last; within
 * that — a source made for the script right after the first catalogue: a face named by an Arabic or a Japanese foundry
 * is on none of the open catalogues, and thirty of those would use up the search's time before it — by how often each had the font and how fast (stats.ts — the user's order as the prior, so it stands while
 * nothing is known); a source of split files last whatever the order.
 */
export function plan(family: string, subsets: string[] | undefined, p: SourcePrefs, all: SourceDef[], st: Pick<Stats, 'resting' | 'lacks' | 'score'>, force: boolean, says?: Lists['says']): { ask: SourceDef[]; resting: SourceDef[]; /** What the kept lists say: a source has it, or those with a list lack it. */ known?: 'has' | 'lacks' } {
  const on = orderedSources(p, all); const key = normFamily(family); const want = scriptsWanted(family, subsets);
  const tier = (d: SourceDef): number => {
    const sc = d.scripts ?? []; if (!sc.length || sc.includes('all')) return 0;
    if (want.size) return [...want].some((w) => sc.includes(w)) ? 0 : sc.includes('latin') ? 1 : 2;
    return sc.includes('latin') ? 0 : 2;
  };
  const resting: SourceDef[] = []; const ask: { d: SourceDef; t: number; s: number; i: number }[] = [];
  // (The lists kept on the device: a source whose list has the name first, one whose list lacks it not asked — but one
  // copy of a catalogue, which may hold a family newer than the list; the user's «again» asks them all the same.)
  let known: 'has' | 'lacks' | undefined; const copy = new Set<string>();
  on.forEach((d, i) => {
    if (cannotHave(d, family) || (!force && st.lacks(d.id, key))) return;
    const say = says?.(d, family) ?? null; if (say === 'has' || (say && !known)) known = say; if (d.table) known = 'has';
    if (say === 'lacks' && !force) { if (!d.copyOf || copy.has(d.copyOf)) return; copy.add(d.copyOf); }
    if (st.resting(d.id)) { resting.push(d); return; }
    const s = st.score(d.id, 1 - (0.5 * i) / Math.max(1, on.length)) + (say === 'has' ? 2 : 0); const t = d.table || say === 'has' ? 0 : tier(d);
    ask.push({ d, t, s: d.table ? 2 : t === 0 && madeFor(d, want) ? Math.max(s, Math.min(s + 0.3, 0.995)) : s, i });
  });
  const split = (d: SourceDef) => d.kind === 'catalogue' && d.split === true;
  ask.sort((a, b) => Number(split(a.d)) - Number(split(b.d)) || a.t - b.t || b.s - a.s || a.i - b.i);
  return { ask: ask.map((x) => x.d), resting, ...(known ? { known } : {}) };
}
