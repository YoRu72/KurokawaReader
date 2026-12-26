import { factsOfWork, namesFor } from './chapterFeed';
import type { EngineManga, EngineSource } from './engine';
import { sourceFacts } from './facts';
import { partQueries } from './partFind';
import { inParts, partsKnown } from './partPlace';
import type { SourceRef, Work } from './types';
import { keysOf, WorkPool, type HandLinks } from './works';

export async function newParts(w: Work, s: Pick<EngineSource, 'id' | 'lang' | 'warning' | 'home'>, search: (name: string) => Promise<readonly EngineManga[]>, links?: HandLinks): Promise<SourceRef[]> {
  const of = partsKnown(w); if (!of || !inParts(w)) return []; const pool = new WorkPool(links).add(factsOfWork(w)), had = new Set(w.sourceRefs.filter((r) => r.sourceId === s.id).map((r) => r.url)), mine = new Set(keysOf(w));
  for (const name of [...namesFor(w, s.lang).slice(0, 1), ...partQueries(of, new Set(w.sourceRefs.flatMap((r) => (r.sourceId === s.id && r.part ? [r.part] : []))), s.lang, 2)]) pool.add(...(await search(name)).filter((m) => !had.has(m.url)).slice(0, 25).map((m) => sourceFacts(m, s)));
  return pool.works().filter((x) => keysOf(x).some((k) => mine.has(k))).flatMap((x) => x.sourceRefs.filter((r) => r.part && r.sourceId === s.id && !had.has(r.url)));
}
