import type { EngineChapter } from './engine';
import { parseName } from './chapterNumber';
import { isHouse, printOf, sameStory, sameText, taleOf, taleWords, telling } from './proofs';
import { normTitle, readTitle, sameAuthors, sameLetters, splitNames } from './titles';
import type { SourceRef, Work, WorkFacts } from './types';

export type Tie = 'sure' | 'weak' | 'other';
const makers = (f: WorkFacts): string[] => [...f.authors, ...(f.authorsAlt ?? [])].filter((a) => !isHouse(a, true));
const namesOf = (fs: readonly WorkFacts[], by: readonly string[], loose = false): Map<string, string> => new Map(fs.flatMap((f) => f.titles.flatMap((t) => { const r = readTitle(t.text, { authors: [...f.authors, ...by] }); return [r.base, ...(r.others ?? []), ...(loose ? (r.doubts ?? []).flatMap((d) => (d.or ? [d.name, d.or] : [])) : [])]; }).map((b): [string, string] => [normTitle(b), b])).filter(([k]) => k.length > 1));
const signed = (f: WorkFacts): string[] => f.titles.flatMap((t) => (readTitle(t.text).doubts ?? []).flatMap((d) => (d.who ?? []).flatMap((w) => splitNames(w).names)));
const script = (s: string): string => (/\p{Script=Latin}/u.test(s) ? 'latin' : /\p{Script=Arabic}/u.test(s) ? 'arabic' : /\p{Script=Hangul}/u.test(s) ? 'hangul' : /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(s) ? 'east' : 'other');
export function tieOf(f: WorkFacts, others: readonly WorkFacts[]): Tie {
  const a = f.ids, some = (g: (o: WorkFacts) => boolean): boolean => others.some(g);
  if (some(({ ids: b }) => (!!a.al && a.al === b.al) || (!!a.mal && a.mal === b.mal) || (!!a.mb && a.mb === b.mb) || (!!a.mu && a.mu === b.mu) || (!!a.kt && a.kt === b.kt) || !!a.md?.some((x) => b.md?.includes(x)))) return 'sure';
  const mine = makers(f), its = others.flatMap(makers), who = sameAuthors(mine, its); if (who === 'same' ? sameLetters(mine, its) : who === 'unknown' && sameLetters(signed(f), its)) return 'sure';
  const texts = f.synopses.map((s) => taleOf(s.text)), theirs = others.flatMap((o) => o.synopses.map((s) => taleOf(s.text)));
  if (texts.some((x) => { const p = printOf(x); return theirs.some((y) => sameText(p, printOf(y)) >= 0.5); })) return 'sure'; const story = sameStory(texts.map(taleWords), theirs.map(taleWords)); if (story === 'same' || (story !== 'other' && (who === 'same' || (who === 'unknown' && sameAuthors(signed(f), its) === 'same')))) return 'sure';
  if (who === 'other') return 'other'; const names = namesOf([f], its, true), known = namesOf(others, its), shared = [...names.keys()].filter((k) => known.has(k)), rare = shared.some((k) => telling(names.get(k)!)) || new Set(shared.map((k) => script(names.get(k)!))).size > 1;
  if (rare) return f.full && story !== 'other' ? 'sure' : 'weak'; return story === 'other' && who === 'unknown' && !mine.length ? 'other' : 'weak';
}
export function isAnother(f: WorkFacts, others: readonly WorkFacts[]): boolean {
  if (tieOf(f, others) !== 'other' || sameAuthors(makers(f), others.flatMap(makers)) !== 'other') return false; const told = f.synopses.filter((s) => !PRAISE.test(s.text)).map((s) => taleWords(taleOf(s.text)));
  return sameStory(told, others.flatMap((o) => o.synopses.map((s) => taleWords(taleOf(s.text))))) === 'other';
}
const PRAISE = /\bread(?:ing)?\b[^.]{0,80}\b(?:manga|manhwa|manhua|webtoon|comic)s?\b|\bonline (?:for )?free\b|\bfree online\b|\btranslated chapters\b/i;

const DAY = 864e5;
export const numberOf = (c: EngineChapter): number | undefined => { const n = parseName(c.name)?.value ?? c.number; return n !== undefined && Number.isFinite(n) && n >= 0 ? n : undefined; };
const own = (name: string): string => normTitle(name.replace(/^.*?(?:chapter|chap|ch|episode|ep|#|الفصل|فصل|第)?[ .:#-]*\d+(?:\.\d+)?\s*(?:話|话|章|화)?[\s:.\-–—|]*/i, ''));
interface Read { n: number; at?: number; name: string }
const kept = new WeakMap<readonly EngineChapter[], Map<number, Read>>();
const reads = (cs: readonly EngineChapter[]): Map<number, Read> => { let m = kept.get(cs); if (!m) kept.set(cs, (m = read(cs))); return m; };
const read = (cs: readonly EngineChapter[]): Map<number, Read> => { const m = new Map<number, Read>(); for (const c of cs) { const n = numberOf(c); if (n === undefined) continue; const had = m.get(n), at = c.at || undefined; if (!had) m.set(n, { n, ...(at ? { at } : {}), name: own(c.name) }); else { if (at && (!had.at || at < had.at)) had.at = at; if (!had.name) had.name = own(c.name); } } return m; };
export function sameList(a: readonly EngineChapter[], b: readonly EngineChapter[]): boolean {
  const x = reads(a), y = reads(b); const both = [...x.values()].flatMap((p) => { const q = y.get(p.n); return q ? [[p, q] as const] : []; }); if (both.length < 5) return false;
  const dated = both.filter(([p, q]) => p.at && q.at), near = dated.filter(([p, q]) => Math.abs(p.at! - q.at!) <= 2 * DAY); if (new Set(near.map(([p]) => Math.round(p.at! / DAY))).size >= 5 && near.length * 2 >= dated.length) return true;
  const named = both.filter(([p, q]) => p.name.length > 3 && q.name.length > 3), alike = named.filter(([p, q]) => p.name === q.name); return new Set(alike.map(([p]) => p.name)).size >= 5 && alike.length * 2 >= named.length;
}
export function notItsOwn(list: readonly EngineChapter[], others: readonly (readonly EngineChapter[])[], w: { began?: string; total?: number }): string[] {
  const from = w.began && w.began.length > 6 ? Date.parse(w.began.length > 7 ? w.began : `${w.began}-01`) - 45 * DAY : NaN, out: string[] = [], old = (at?: number): boolean => !!at && at > 1e11 && at < from;
  const early = Number.isFinite(from) ? list.filter((c) => old(c.at)) : [];
  if (early.length && early.length * 2 < list.length) for (const c of early) { const n = numberOf(c); if (n === undefined) continue; let its = 0, not = 0; for (const o of others) { const at = reads(o).get(n)?.at; if (at) { if (old(at)) not++; else its++; } } if (its > not || !(its + not)) out.push(c.url); }
  const end = w.total && w.total > 4 ? w.total * 1.2 + 5 : Infinity, top = (cs: readonly EngineChapter[]): number => Math.max(0, ...reads(cs).keys());
  if (top(list) > end) { const full = others.map(top).filter((n) => n >= w.total!), over = full.filter((n) => n > end).length; if (full.length - over > 1 && over * 3 <= full.length) for (const c of list) if ((numberOf(c) ?? 0) >= w.total! + 1) out.push(c.url); }
  return [...new Set(out)];
}

const given = (w: Pick<Work, 'key'>, x: SourceRef): boolean => x.linkedBy !== 'title' || x.sure === true || (!!x.part && x.sure === undefined) || `src:${x.sourceId}|${x.url}` === w.key;
export const oneGiven = (w: Pick<Work, 'key' | 'sourceRefs'>): boolean => w.sourceRefs.some((x) => given(w, x));
export const placeKey = (r: Pick<SourceRef, 'sourceId' | 'url'>): string => `${r.sourceId}|${r.url}`;
export interface Ground { odd?: readonly string[]; by?: () => string | undefined }
export function speaksFor(w: Pick<Work, 'key' | 'sourceRefs'>, r: Pick<SourceRef, 'sourceId' | 'url'>, g: Ground = {}): 'yes' | 'no' | 'open' {
  const k = placeKey(r), me = w.sourceRefs.find((x) => placeKey(x) === k); if (!me || given(w, me)) return 'yes'; const rest = w.sourceRefs.filter((x) => placeKey(x) !== k); if (!rest.length) return 'yes'; if (me.sure === undefined) return 'open'; if (rest.some((x) => given(w, x))) return 'no';
  const odd = (x: SourceRef): boolean => !!g.odd?.includes(placeKey(x)); if (odd(me) && !rest.every(odd)) return 'no'; return (g.by?.() ?? placeKey(w.sourceRefs.find((x) => !odd(x)) ?? w.sourceRefs[0])) === k ? 'yes' : 'no';
}
