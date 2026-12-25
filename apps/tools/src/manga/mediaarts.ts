// The Media Arts Database of Japan's Agency for Cultural Affairs: the printed volumes of Japanese comics, old ones above
// all, with their month and their number in the trade. Asked only for a Japanese work whose volumes nobody else dated. (Its
// data may be used by anybody who names it: named in the licences.)
import type { Net } from '../anilist';
import { kept, makeCatalogue, queueOf } from './catalogue';
import { dayOf, tidy } from './facts';
import { homeMakers, homeTitle, sameMaker, tieOf, type Alone, type Known } from './moreTie';
import { splitNames } from './titles';
import type { VolumeBook, WorkFacts } from './types';

const madb = makeCatalogue('Media Arts Database', 'https://mediaarts-db.artmuseums.go.jp', queueOf('Media Arts Database', 15, 1, 1));
/** One printed book there. `of`: the set it is a volume of (an edition). */
export interface MaBook { v: string; day?: string; isbn?: string; who: string; house?: string; of: string; adult?: boolean }
const text = (s: string): string => `"${s.replace(/[\\"]/g, '\\$&').replace(/[\n\r\t]/g, ' ')}"`;
export const maQuery = (names: readonly string[]): string => `PREFIX schema: <https://schema.org/> PREFIX class: <https://mediaarts-db.artmuseums.go.jp/data/class#> SELECT ?s ?vol ?isbn ?day ?pub ?who ?rate ?of WHERE { VALUES ?name { ${names.map(text).join(' ')} } ?s schema:name ?name ; a class:MangaBook . OPTIONAL { ?s schema:volumeNumber ?vol } OPTIONAL { ?s schema:isbn ?isbn } OPTIONAL { ?s schema:datePublished ?day } OPTIONAL { ?s schema:publisher ?pub FILTER(isLiteral(?pub)) } OPTIONAL { ?s schema:creator ?who FILTER(isLiteral(?who)) } OPTIONAL { ?s schema:contentRating ?rate } OPTIONAL { ?s schema:isPartOf ?of } } LIMIT 600`;
type Row = Partial<Record<'s' | 'vol' | 'isbn' | 'day' | 'pub' | 'who' | 'rate' | 'of', { value: string }>>;
/** (One book is several rows when it has two makers or two prints of its number.) */
export function maRead(rows: readonly Row[]): MaBook[] {
  const by = new Map<string, MaBook>(); for (const r of rows) {
    const s = r.s?.value, v = /^\s*(?:第\s*)?(\d{1,3}(?:\.\d)?)/.exec((r.vol?.value ?? '1').normalize('NFKC'))?.[1]; if (!s || !v) continue; const day = dayOf(r.day?.value), isbn = r.isbn?.value.replace(/[^\dXx]/g, ''), house = r.pub?.value.split('∥')[0].trim(), had = by.get(s);
    if (had) { if (r.who && !had.who.includes(r.who.value)) had.who += `、${r.who.value}`; continue; } by.set(s, { v: String(Number(v)), ...(day ? { day } : {}), ...(isbn && /^(?:97[89]\d{10}|\d{9}[\dXx])$/.test(isbn) ? { isbn } : {}), who: r.who?.value ?? '', ...(house ? { house } : {}), of: r.of?.value.split('/').at(-1) ?? '', ...(/成年|成人/.test(r.rate?.value ?? '') ? { adult: true } : {}) });
  } return [...by.values()];
}
/** «[著]林田球», «原作：…、作画：…»: the names alone. */
const makersIn = (who: string): string[] => { const p = splitNames(who.replace(/[[［【(（][^\]］】)）]*[\]］】)）]/g, '、').replace(/(?:著者?|原作|作画|漫画|画|作|構成|編)\s*[:：]/g, '、')); return [...p.names, ...p.alt]; };
/** Of the editions by its own maker, the one it first came out in: the oldest of those with the most volumes it can have. */
export function maPick(l: readonly MaBook[], k: Known): MaBook[] {
  const home = homeMakers(k), sets = new Map<string, MaBook[]>(); for (const b of l) if (makersIn(b.who).some((m) => home.some((h) => sameMaker(m, h)))) { const s = sets.get(b.of); if (s) s.push(b); else sets.set(b.of, [b]); }
  const most = k.w.volumes, began = k.w.year; const may = [...sets.values()].map((s) => { const one = new Map<string, MaBook>(); for (const b of [...s].sort((a, c) => ((a.day ?? '9') < (c.day ?? '9') ? -1 : 1))) if (!one.has(b.v)) one.set(b.v, b); return [...one.values()]; })
    .filter((s) => { const first = s.map((b) => b.day).filter((d): d is string => !!d).sort()[0]; return !!first && (!most || Math.max(...s.map((b) => Number(b.v))) <= most) && (!began || (Number(first.slice(0, 4)) >= began - 1 && Number(first.slice(0, 4)) <= began + 4)); });
  return may.sort((a, b) => b.length - a.length || ((a[0].day ?? '') < (b[0].day ?? '') ? -1 : 1))[0] ?? [];
}
/** Its volumes; kept for two months. (Nobody named as he is written in Japan: nothing would prove whose they are.) */
export async function maOf(k: Known, names: readonly string[], net?: Net): Promise<MaBook[]> {
  if (!names.length || !homeMakers(k).length) return []; return kept<MaBook[]>(`ma:${tieOf(k.w)[0]}`, 60, async () => { const r = await madb.get<{ results?: { bindings?: Row[] } }>('/sparql', [['query', maQuery(names.slice(0, 4))]], net); return maPick(maRead(r?.results?.bindings ?? []), k); }, { quiet: net?.quiet });
}
export function maFacts(l: readonly MaBook[], k: Known): WorkFacts | null {
  if (!l.length) return null; const books: VolumeBook[] = l.map((b) => ({ volume: b.v, lang: 'ja', ...(b.day ? { day: b.day } : {}), ...(b.isbn ? { isbn: b.isbn } : {}), from: 'ma' })), house = l.find((b) => b.house)?.house, adult = l.some((b) => b.adult);
  return tidy<WorkFacts>({ from: 'ma', at: `ma:${l[0].of || tieOf(k.w)[0]}`, tie: tieOf(k.w), full: true, ids: {}, titles: [], authors: [], synopses: [], books, ...(house ? { publishers: [house] } : {}), ...(adult ? { adult: true, rating: 'erotica' as const } : {}) });
}

/** What moreVoices.ts asks it for: the one door into this file. */
export const MEDIA_ARTS: Alone = {
  id: 'ma', name: 'Media Arts Database', does: 'mgsDataMa',
  wants: (k, l) => l.days && k.w.origin === 'ja' && !!homeTitle(k) && !!homeMakers(k).length,
  ask: async (k, _numbers, net) => { const t = homeTitle(k)!, l = await maOf(k, [...new Set([t, t.normalize('NFKC')])], net); return (now) => maFacts(l, now); },
};
