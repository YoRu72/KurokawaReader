// The names a filter's field offers while one types: people, translators' groups, magazines and publishers. First the
// reader's own — asked for lately, or on works of the library —, then the catalogues' (AniList and MangaDex know people,
// MangaDex the groups; the magazines are in magazines.ts). In whatever script it is typed. What cannot be reached is
// left out: any name can be asked for as it is typed.
import { gql, type Net } from '../anilist';
import { makeCatalogue } from './catalogue';
import { mdQueue } from './mangadex';
import { mangaLibrary } from './library';
import { MAGAZINES } from './magazines';
import { nameKey, usedNames, type NameKind } from './query';
import { plain } from './tags';

export interface NameHit { name: string; key?: string; /** Another spelling, shown beside it: the one that was typed, else the name in its own script. */ other?: string; /** The reader's own: asked for lately, or in the library. */ mine?: boolean }
export interface NameAsk { signal?: AbortSignal; adult?: boolean }

/** A person's name whatever the order of its words, its long vowels and its marks: «Eiichiro Oda», «ODA Eiichirou». */
export const looseName = (s: string): string => plain(s).replace(/ou|oo|oh(?![aeiou])/g, 'o').replace(/uu/g, 'u').split(' ').sort().join(' ');
/** How well what was typed fits a name: 0 whole, 1 its start, 2 a word's start, 3 inside a longer word; -1 not at all. */
export function fits(typed: string, name: string): number {
  const q = plain(typed), n = plain(name); if (!q || !n) return -1;
  if (n === q || looseName(name) === looseName(typed)) return 0; if (n.startsWith(q)) return 1; if (` ${n}`.includes(` ${q}`)) return 2;
  const l = looseName(typed).split(' '), w = looseName(name).split(' '); if (l.every((x) => w.some((y) => y.startsWith(x)))) return 2;
  return q.length > 1 && n.replace(/ /g, '').includes(q.replace(/ /g, '')) ? 3 : -1;
}

const NOBODY = /^(unknown|various|various artists|anthology|n a|none|not available|مجهول|غير معروف|不明|作者不明|未知|佚名|미상|アンソロジー)$/;
/** The people credited in the library, the ones with the most works first. */
function ownPeople(): string[] {
  const n = new Map<string, { name: string; n: number }>();
  for (const { work } of mangaLibrary()) for (const a of work.authors) { if (NOBODY.test(plain(a))) continue; const k = looseName(a); const x = n.get(k); if (x) x.n++; else n.set(k, { name: a, n: 1 }); }
  return [...n.values()].sort((a, b) => b.n - a.n).map((x) => x.name);
}
/** What is known here, at once: with nothing typed, the ones asked for lately and the library's. */
export function namesHere(kind: NameKind, typed: string, o: NameAsk = {}): NameHit[] {
  const own: NameHit[] = [...usedNames(kind, !!o.adult), ...(kind === 'people' ? ownPeople().map((name) => ({ name })) : [])].map((x) => ({ ...x, mine: true }));
  if (!plain(typed)) return unite([own]).slice(0, 8);
  const best = (list: NameHit[], names: (x: NameHit) => readonly string[]): NameHit[] => list.map((x) => {
    const s = names(x).map((n) => ({ n, s: fits(typed, n) })).filter((y) => y.s >= 0).sort((a, b) => a.s - b.s)[0]; return s ? { x: s.n === x.name ? x : { ...x, other: s.n }, s: s.s } : null;
  }).filter((x) => x !== null).sort((a, b) => a.s - b.s).map((x) => x.x);
  const mags = kind === 'magazines' ? MAGAZINES.map(([name, ...rest]): NameHit => ({ name, ...(rest[0] && rest[0] !== name ? { other: rest[0] } : {}) })) : [];
  const all = new Map(MAGAZINES.map((m) => [m[0], m]));
  return unite([best(own, (x) => [x.name]), best(mags, (x) => all.get(x.name) ?? [x.name])]);
}

const md = makeCatalogue('MangaDex', 'https://api.mangadex.org', mdQueue);
interface Named { id?: string; attributes?: { name?: string; altNames?: Record<string, string>[] | null } | null }
/** (AniList's staff are everybody who works on anything: only those who write or draw.) */
const DRAWS = /manga|manhwa|manhua|artist|writer|author|illustrat|novel|story|cartoon|comic|original creator/i;
interface Staff { id: number; name?: { full?: string | null; native?: string | null; alternative?: (string | null)[] | null } | null; primaryOccupations?: (string | null)[] | null }
async function alPeople(q: string, net: Net): Promise<NameHit[]> {
  const r = await gql<{ Page?: { staff?: (Staff | null)[] | null } | null }>('query($q:String){Page(perPage:12){staff(search:$q,sort:[SEARCH_MATCH,FAVOURITES_DESC]){id name{full native alternative} primaryOccupations}}}', { q }, false, false, net);
  return (r.Page?.staff ?? []).flatMap((s) => {
    const name = s?.name?.full?.trim(); const work = (s?.primaryOccupations ?? []).filter((x): x is string => !!x); if (!s || !name || (work.length && !work.some((x) => DRAWS.test(x)))) return [];
    const typed = [s.name?.native, ...(s.name?.alternative ?? [])].filter((x): x is string => !!x); const hit = fits(q, name) >= 0 ? undefined : typed.find((x) => fits(q, x) >= 0);
    const other = hit ?? s.name?.native; return [{ name, key: `al:${s.id}`, ...(other && other !== name ? { other } : {}) }];
  });
}
async function mdNames(path: '/author' | '/group', q: string, net: Net): Promise<NameHit[]> {
  const r = await md.get<{ data?: Named[] | null }>(path, [['name', q], ['limit', 15]], net);
  return (r?.data ?? []).flatMap((x) => { const name = x.attributes?.name?.trim(); return name ? [{ name, ...(x.id ? { key: `md:${x.id}` } : {}) }] : []; });
}
/** The catalogues' names for what was typed; `on` with each answer, everything known so far. Ends when all have answered;
 *  false when none could be asked. */
export async function namesFound(kind: NameKind, typed: string, on: (hits: NameHit[]) => void, o: NameAsk = {}): Promise<boolean> {
  const q = typed.trim(); const here = namesHere(kind, q, o); if (plain(q).replace(/ /g, '').length < (/[㐀-鿿぀-ヿ가-힣]/.test(q) ? 1 : 2)) return true;
  const net: Net = { signal: o.signal, quick: true, prio: 3 }; const asks = kind === 'people' ? [alPeople(q, net), mdNames('/author', q, net)] : kind === 'groups' ? [mdNames('/group', q, net)] : [];
  const got: NameHit[][] = asks.map(() => []); let ok = !asks.length;
  await Promise.all(asks.map((a, i) => a.then((l) => { ok = true; got[i] = l.filter((x) => fits(q, x.name) >= 0 || (x.other && fits(q, x.other) >= 0)); if (!o.signal?.aborted) on(unite([here, ...got], kind === 'people')); }, () => undefined)));
  return ok;
}
/** Lists into one, each name once: the reader's own keep their place, and take the key a catalogue knows them by. */
export function unite(lists: readonly (readonly NameHit[])[], people = false): NameHit[] {
  const out: NameHit[] = []; const at = new Map<string, number>(); const id = (n: string) => (people && looseName(n)) || nameKey(n);
  for (const l of lists) for (const x of l) {
    const k = id(x.name); const i = at.get(k); if (i === undefined) { at.set(k, out.length); out.push(x); continue; }
    // (Two of one catalogue under one name are two people: only the first is offered, as nothing here tells them apart.)
    const had = out[i]; out[i] = { ...had, ...(had.key ? {} : x.key ? { key: x.key } : {}), ...(had.other ? {} : x.other ? { other: x.other } : {}) };
  }
  return out;
}
