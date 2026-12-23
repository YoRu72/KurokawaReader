// Subtitles chosen before a video starts — the part without a screen (the step itself: views/subsBefore.ts): the ranked
// results by language, the reader's languages first and in their order, and the one marked as the best match. After
// Harbor's subtitle step (MIT, © 2026 Harbor — NOTICE.md).
import type { RankedSub } from './search';

export interface LangGroup { lang: string; items: RankedSub[] }
/** What the step gives the player: a file to turn on, or subtitles left off. */
export interface PickedSubs { file?: { name: string; bytes: Uint8Array; lang?: string }; off?: boolean }
const UNKNOWN = '?';
export const langOf = (x: RankedSub): string => (x.r.language ?? '').toLowerCase().slice(0, 2) || UNKNOWN;

/** The results by language: the reader's own first, in their order; then the most found; the unnamed last. */
export function byLanguage(xs: RankedSub[], mine: string[]): LangGroup[] {
  const groups = new Map<string, RankedSub[]>(); for (const x of xs) { const l = langOf(x); const g = groups.get(l); if (g) g.push(x); else groups.set(l, [x]); }
  const at = (l: string) => { const i = mine.findIndex((m) => m.toLowerCase().slice(0, 2) === l); return l === UNKNOWN ? 9999 : i < 0 ? 999 : i; };
  return [...groups].map(([lang, items]) => ({ lang, items })).sort((a, b) => at(a.lang) - at(b.lang) || b.items.length - a.items.length);
}
/** The best match: the first of the first language that is this very episode in full; else none is marked, only the
 *  first preselected. Never one in a language the reader did not ask for. */
export function bestOf(groups: LangGroup[], episode: number | undefined, mine: string[], prefer?: string): { x: RankedSub; sure: boolean } | null {
  const ok = groups.filter((g) => (prefer ? g.lang === prefer : mine.some((m) => m.toLowerCase().slice(0, 2) === g.lang))); const sure = (x: RankedSub) => !x.pack && !x.r.partial && !x.r.forced && (episode === undefined || x.score >= 100);
  for (const g of ok) { const x = g.items.find(sure); if (x) return { x, sure: true }; } const first = ok[0]?.items[0]; return first ? { x: first, sure: false } : null;
}
