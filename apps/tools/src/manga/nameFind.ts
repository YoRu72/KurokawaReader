// The names a filter's field, the people's search and «Same as…» offer while one types: people, translators' groups,
// magazines and publishers. What is known here comes out of the book of names (nameBook.ts) — the reader's own first,
// each with its other spelling and how many works and sources know it —, then the catalogues are asked for more (AniList
// and MangaDex know people, MangaDex the groups), and what they say goes into the book. In whatever script it is typed.
// What cannot be reached is left out: any name can be asked for as it is typed.
import { gql, type Net } from '../anilist';
import { makeCatalogue } from './catalogue';
import { mdQueue } from './mangadex';
import { scriptOf, spelled } from './nameAlias';
import { findNames, learn, nameOf, onlyForAdults, ownNames, type BookName, type CataloguePerson, type NameSort } from './nameBook';
import { usedNames, type NameKind } from './query';

export interface NameHit {
  name: string; /** Whom a catalogue means by it: «al:12», «md:…». */ key?: string; /** Another spelling, shown beside it: the one that was typed, else the name in its own script. */ other?: string;
  /** The reader's own: asked for lately, or in the library. */ mine?: boolean; /** How many works and sources name it, as far as the book has seen. */ works?: number; sources?: number;
}
export interface NameAsk { signal?: AbortSignal; adult?: boolean }

/** How well what was typed fits a name, whatever the order of its words, its marks and its long vowels: 0 whole, 1 its
 *  start, 2 a word's start, 3 inside a longer word; -1 not at all. */
export function fits(typed: string, name: string): number {
  const q = spelled(typed), n = spelled(name); if (!q || !n || !typed.trim()) return -1; if (q.key === n.key) return 0; if (n.line.startsWith(q.line)) return 1;
  if (q.line.split(' ').every((w) => ` ${n.line}`.includes(` ${w}`))) return 2; const all = q.line.replace(/ /g, ''); return all.length > 1 && n.line.replace(/ /g, '').includes(all) ? 3 : -1;
}
const fit = (typed: string, x: NameHit): number => Math.min(...[x.name, x.other].map((n) => (n ? fits(typed, n) : -1)).map((n) => (n < 0 ? 9 : n)));

const SORTS: Record<NameKind, readonly NameSort[]> = { people: ['person', 'circle'], magazines: ['magazine', 'publisher'], groups: ['group'] };
/** A name of the book as a field shows it. */
export function hitOf(n: BookName, typed = ''): NameHit {
  const other = typed && fits(typed, n.name) < 0 ? n.spellings.find((x) => fits(typed, x) >= 0) : n.spellings.find((x) => scriptOf(x) !== scriptOf(n.name)) ?? n.spellings[1]; const key = n.ids.al ? `al:${n.ids.al}` : n.ids.md ? `md:${n.ids.md}` : undefined;
  return { name: n.name, ...(key ? { key } : {}), ...(other && other !== n.name ? { other } : {}), ...(n.mine ? { mine: true } : {}), ...(n.works ? { works: n.works } : {}), ...(n.sources.length ? { sources: n.sources.length } : {}) };
}
/** What is known here, at once: with nothing typed, the ones asked for lately and the library's. */
export function namesHere(kind: NameKind, typed: string, o: NameAsk = {}): NameHit[] {
  const adult = !!o.adult, q = typed.trim(); const used = usedNames(kind, adult).map((x): NameHit => { const n = SORTS[kind].map((s) => nameOf(s, x.name)).find((y) => y), h = n ? hitOf(n) : null, other = [h?.other, h?.name].find((y) => y && y !== x.name); return { ...h, ...x, other, mine: true }; });
  if (!q) return unite([used, SORTS[kind].flatMap((s) => ownNames(s, { adult, limit: 8 })).map((n) => hitOf(n))]).slice(0, 8);
  // (The book puts its names in order for one sort; the two sorts of a field are laid together by how well each fits.)
  const book = SORTS[kind].flatMap((sort) => findNames(q, { sort, adult, limit: 12 })).map((n) => hitOf(n, q)); return unite([used, book].map((l) => l.map((x) => ({ x, s: fit(q, x) })).filter((y) => y.s < 9).sort((a, b) => a.s - b.s).map((y) => y.x)));
}

const md = makeCatalogue('MangaDex', 'https://api.mangadex.org', mdQueue);
interface Named { id?: string; attributes?: { name?: string } | null }
/** (AniList's staff are everybody who works on anything: only those who write or draw.) */
const DRAWS = /manga|manhwa|manhua|artist|writer|author|illustrat|novel|story|cartoon|comic|original creator/i;
interface Staff { id: number; name?: { full?: string | null; native?: string | null; alternative?: (string | null)[] | null } | null; primaryOccupations?: (string | null)[] | null; staffMedia?: { nodes?: ({ isAdult?: boolean | null } | null)[] | null } | null }
/** A catalogue's people, and whether each is known for more than works for adults (undefined: it does not say). */
type Found = CataloguePerson & { safe?: boolean };
async function alPeople(q: string, net: Net): Promise<Found[]> {
  const r = await gql<{ Page?: { staff?: (Staff | null)[] | null } | null }>('query($q:String){Page(perPage:12){staff(search:$q,sort:[SEARCH_MATCH,FAVOURITES_DESC]){id name{full native alternative} primaryOccupations staffMedia(type:MANGA,sort:[POPULARITY_DESC],perPage:6){nodes{isAdult}}}}}', { q }, false, false, net);
  return (r.Page?.staff ?? []).flatMap((s) => {
    const name = s?.name?.full?.trim(); const work = (s?.primaryOccupations ?? []).filter((x): x is string => !!x); if (!s || !name || (work.length && !work.some((x) => DRAWS.test(x)))) return [];
    const made = (s.staffMedia?.nodes ?? []).filter((x) => !!x); return [{ from: 'al' as const, id: s.id, sort: 'person' as const, names: [name, s.name?.native, ...(s.name?.alternative ?? [])].filter((x): x is string => !!x?.trim()), ...(made.length ? { safe: made.some((x) => !x!.isAdult) } : {}) }];
  });
}
async function mdNames(path: '/author' | '/group', q: string, net: Net): Promise<Found[]> {
  const r = await md.get<{ data?: Named[] | null }>(path, [['name', q], ['limit', 15]], net);
  return (r?.data ?? []).flatMap((x) => { const name = x.attributes?.name?.trim(); return name && x.id ? [{ from: 'md' as const, id: x.id, sort: path === '/group' ? 'group' as const : 'person' as const, names: [name] }] : []; });
}
/** The catalogues' names for what was typed; `on` with each answer, everything known so far. Ends when all have answered;
 *  false when none could be asked. */
export async function namesFound(kind: NameKind, typed: string, on: (hits: NameHit[]) => void, o: NameAsk = {}): Promise<boolean> {
  const q = typed.trim(), here = namesHere(kind, q, o); if ((spelled(q)?.line ?? '').replace(/ /g, '').length < (/[㐀-鿿぀-ヿ가-힣]/.test(q) ? 1 : 2)) return true;
  const net: Net = { signal: o.signal, quick: true, prio: 3 }; const asks = kind === 'people' ? [alPeople(q, net), mdNames('/author', q, net)] : kind === 'groups' ? [mdNames('/group', q, net)] : [];
  const got: NameHit[][] = asks.map(() => []); let ok = !asks.length;
  await Promise.all(asks.map((a, i) => a.then((l) => {
    ok = true; const may = l.filter((p) => (o.adult || (p.safe !== false && !onlyForAdults(p.sort, p.names.slice(0, 1), `${p.from}:${p.id}`))) && p.names.some((n) => fits(q, n) >= 0));
    // (Whom a catalogue does not vouch for is learned as one that may be for adults: found again, never listed by itself.)
    for (const safe of [true, false]) { const people = may.filter((p) => (p.safe === true) === safe).map(({ safe: _, ...p }) => p); if (people.length) learn({ sourceId: people[0].from, adult: !safe, people }); }
    got[i] = may.map((p) => { const [name, ...rest] = p.names, other = fits(q, name) >= 0 ? rest.find((x) => scriptOf(x) !== scriptOf(name)) : rest.find((x) => fits(q, x) >= 0); return { name, key: `${p.from}:${p.id}`, ...(other && other !== name ? { other } : {}) }; });
    if (!o.signal?.aborted) on(unite([here, ...got]));
  }, () => undefined)));
  return ok;
}
/** Lists into one, each name once: the reader's own keep their place, and take the key a catalogue knows them by. */
export function unite(lists: readonly (readonly NameHit[])[]): NameHit[] {
  const out: NameHit[] = [], at = new Map<string, number>();
  for (const l of lists) for (const x of l) {
    const ids = [x.key, ...[x.name, x.other].map((n) => n && spelled(n)?.key)].filter((k): k is string => !!k); const i = ids.map((k) => at.get(k)).find((k) => k !== undefined); for (const k of ids) if (!at.has(k)) at.set(k, i ?? out.length); if (i === undefined) { out.push(x); continue; }
    // (Two of one catalogue under one name are two people: only the first is offered, as nothing here tells them apart.)
    out[i] = { ...x, ...Object.fromEntries(Object.entries(out[i]).filter(([, v]) => v !== undefined)), ...(out[i].other ?? (x.other === out[i].name ? undefined : x.other) ? { other: out[i].other ?? x.other } : {}) } as NameHit;
  }
  return out;
}
