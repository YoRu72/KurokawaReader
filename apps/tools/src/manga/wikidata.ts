// Wikidata: the names of a work and of who made it in many languages, by the numbers the catalogues gave them there. Many
// works are asked about in one question: those wanted in the same moment go together. Its data is free of any condition
// (CC0); what it asks for is few questions, and a pause when it says so.
import type { Net } from '../anilist';
import { kept, makeCatalogue, queueOf } from './catalogue';
import { marked } from './facts';
import { langTag } from './lang';
import { byNumber, tieOf, type Known } from './moreTie';
import { forAdults, ratingOfWords } from './rated';
import type { Work, WorkFacts } from './types';

const wikidata = makeCatalogue('Wikidata', 'https://query.wikidata.org', queueOf('Wikidata', 10, 2, 1));
export interface WdItem { q: string; names: [lang: string, name: string][]; more: [lang: string, name: string][]; /** By language: «{en: 'Q Hayashida', ja: '林田球'}». */ makers: Record<string, string>[]; magazines: Record<string, string>[]; houses: Record<string, string>[]; kinds: string[]; /** Bangumi's numbers for it. */ bg: number[] }
type Ids = Work['ids']; const NUMBERS = [['al', 'P8731'], ['mal', 'P4087'], ['mu', 'P11149'], ['kt', 'P11494']] as const;
/** (Written into a question: letters and digits only.) */
const clean = (v: string | number | undefined): string | undefined => { const s = String(v ?? ''); return /^[0-9a-z-]{1,40}$/i.test(s) ? s : undefined; };
/** (AniList's number and MyAnimeList's are nearly always there; the others only for a work that has neither.) */
const numbersOf = (ids: Ids): string[] => { const l = NUMBERS.flatMap(([k]) => { const v = clean(ids[k]); return v ? [`${k}:${v}`] : []; }), known = l.filter((n) => /^(?:al|mal):/.test(n)); return known.length ? known : l; };
/** (Every part begins with the numbers: put once before them all, the service reads through everything it has.) */
export function wdQuery(numbers: readonly string[]): string {
  const P = Object.fromEntries(NUMBERS), at = `VALUES (?n ?i) { ${numbers.map((x) => { const [k, i] = x.split(':'); return `(wdt:${P[k]} "${i}")`; }).join(' ')} } ?s ?n ?i .`;
  const said = ([['P1433', 'm'], ['P123', 'h'], ['P50', 'w'], ['P110', 'w'], ['P136', 'g']] as const).map(([p, k]) => `{ ${at} ?s wdt:${p} ?o . ?o rdfs:label ?v . FILTER(LANG(?v) IN ("en","ja","ko","zh","ar")) BIND("${k}" AS ?p) }`);
  return `SELECT DISTINCT ?s ?p ?v ?o WHERE { ${[`{ ${at} BIND(CONCAT(STRAFTER(STR(?n), "direct/"), ":", ?i) AS ?v) BIND("k" AS ?p) }`, `{ ${at} ?s rdfs:label ?v . BIND("n" AS ?p) }`, `{ ${at} ?s skos:altLabel ?v . BIND("a" AS ?p) }`, `{ ${at} ?s wdt:P5732 ?v . BIND("b" AS ?p) }`, ...said].join(' UNION ')} }`;
}
type Cell = { value: string; 'xml:lang'?: string }; export type WdRow = { s: Cell; p: Cell; v: Cell; o?: Cell };
/** The rows of an answer, put together for each number that was asked with. */
export function wdRead(rows: readonly WdRow[]): Map<string, WdItem> {
  const by = new Map<string, WdRow[]>(), out = new Map<string, WdItem>(); for (const r of rows) { const l = by.get(r.s.value); if (l) l.push(r); else by.set(r.s.value, [r]); }
  for (const [s, l] of by) {
    const said = (p: string): [string, string][] => l.filter((r) => r.p.value === p).map((r) => [r.v['xml:lang'] ?? '', r.v.value]);
    const things = (p: string): Record<string, string>[] => { const m = new Map<string, Record<string, string>>(); for (const r of l) if (r.p.value === p && r.o) { const had = m.get(r.o.value) ?? {}; had[r.v['xml:lang'] ?? ''] ??= r.v.value; m.set(r.o.value, had); } return [...m.values()]; };
    const x: WdItem = { q: s.split('/').at(-1)!, names: said('n'), more: said('a'), makers: things('w'), magazines: things('m'), houses: things('h'), kinds: [...new Set(things('g').flatMap((g) => Object.values(g)))], bg: said('b').map(([, v]) => Number(v)).filter((n) => n > 0) }; for (const [, k] of said('k')) { const [p, i] = k.split(':'), n = NUMBERS.find((y) => y[1] === p)?.[0]; if (n && !out.has(`${n}:${i}`)) out.set(`${n}:${i}`, x); }
  }
  return out;
}
// (Who asks within the same moment is answered together: a page that opens three works puts one question.)
const GATHER = 80, AT_ONCE = 10; let line: { numbers: string[]; done: (m: Map<string, WdItem>) => void; fail: (e: unknown) => void }[] = [], due = 0;
function together(numbers: string[], net?: Net): Promise<Map<string, WdItem>> {
  return new Promise((done, fail) => {
    line.push({ numbers, done, fail }); if (due) return; due = setTimeout(() => { due = 0; const all = line; line = []; for (let i = 0; i < all.length; i += AT_ONCE) { const part = all.slice(i, i + AT_ONCE); void wikidata.get<{ results?: { bindings?: WdRow[] } }>('/sparql', [['format', 'json'], ['query', wdQuery([...new Set(part.flatMap((p) => p.numbers))])]], { prio: net?.prio }).then((r) => { const m = wdRead(r?.results?.bindings ?? []); for (const p of part) p.done(m); }, (e: unknown) => { for (const p of part) p.fail(e); }); } }, GATHER) as unknown as number;
  });
}
/** Under which of its numbers that is kept. */
export const wdKey = (ids: Ids): string | undefined => numbersOf(ids)[0];
/** Its item for a work, by any of its numbers; kept for two months, since it hardly changes. */
export async function wdOf(ids: Ids, net?: Net): Promise<WdItem | null> { const n = numbersOf(ids); if (!n.length) return null; const r = await kept<{ x: WdItem | null }>(`wd:${n[0]}`, 60, async () => { const m = await together(n, net); return { x: n.map((k) => m.get(k)).find((x) => !!x) ?? null }; }, { quiet: net?.quiet }); return r.x; }

/** Languages told apart by a place or a script stay as they are; «simple English», «en-gb» are English. */
const tag = (l: string): string => (/^(?:zh|pt|es|sr)-/.test(l) ? langTag(l) : l.split('-')[0]);
/** (A name that is only the English one again says nothing, but where a reader may look for it in his language.) */
const SAID = new Set(['ar', 'ja', 'ko', 'zh', 'fr', 'es', 'de', 'it', 'pt', 'id', 'ru', 'tr', 'vi', 'th', 'pl', 'uk', 'fa']);
export function wdFacts(x: WdItem, k: Known): WorkFacts | null {
  const makers = x.makers.flatMap((m) => Object.values(m)); if (!byNumber(k, { names: [...x.names, ...x.more].map(([, n]) => n), makers })) return null;
  // (Its one name in each language, not its other names: an item often stands for a whole franchise, and those are the names of
  // the work's sequel or its anime as well. «Noblesse (Webtoon)» is told from others of that name there, not called so.)
  const name = (n: string): string => n.replace(/\s*[(（][^()（）]*[)）]\s*$/, '').trim() || n; const en = x.names.find(([l]) => l === 'en')?.[1], seen = new Set<string>(), adult = forAdults(ratingOfWords(x.kinds));
  const names = x.names.map(([l, n]): [string, string] => [l, name(n)]).filter(([l, n]) => (l === 'en' || n !== en || SAID.has(tag(l))) && !seen.has(tag(l)) && !!seen.add(tag(l)));
  return marked({
    from: 'wd', at: `wd:${x.q}`, tie: tieOf(k.w), full: true, ids: {}, titles: names.map(([l, text]) => ({ text, lang: tag(l), kind: 'alt' as const, from: 'wd' })), authors: x.makers.map((m) => m.en ?? Object.values(m)[0]).filter(Boolean), authorsAlt: makers, synopses: [],
    magazines: x.magazines.map((m) => m.en ?? Object.values(m)[0]), publishers: x.houses.map((m) => m.en ?? Object.values(m)[0]), ...(adult ? { adult: true, rating: ratingOfWords(x.kinds) } : {}),
  }, x.kinds);
}
