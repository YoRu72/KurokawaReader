// Who made a show, as AniList lists it: the roles a viewer looks for (out of the dozens it knows: assistants, key
// animation, one episode's director) with their people, its studios and producers, and where it stands among all shows.
// And one person's works. Names only: pictures of real people are never asked for.
import { gql, toAnimes, CARD, type Anime, type Net } from '../anilist';

export interface Person { id: number; name: string; native?: string }
export type StaffRole = 'creator' | 'charOrig' | 'director' | 'writer' | 'charDesign' | 'art' | 'sound' | 'music';
export interface StaffRow { role: StaffRole; people: Person[] }
export interface StudioRef { id: number; name: string }
export interface Crew { staff: StaffRow[]; studios: StudioRef[]; producers: StudioRef[] }
export interface Rank { rank: number; type: 'RATED' | 'POPULAR'; year?: number }

/** What the show's page asks besides, inside the one request it already sends. */
export const CREW_FIELDS = `staff(perPage: 25, sort: [RELEVANCE, ID]) { edges { role node { id name { full native } } } }
  crew: studios { edges { isMain node { id name isAnimationStudio } } }
  rankings { rank type allTime year season }`;
type RawPerson = { id: number; name?: { full?: string | null; native?: string | null } | null };
export type RawCrew = {
  staff?: { edges?: { role?: string | null; node?: RawPerson | null }[] | null } | null;
  crew?: { edges?: { isMain?: boolean | null; node?: { id: number; name?: string | null; isAnimationStudio?: boolean | null } | null }[] | null } | null;
  rankings?: { rank: number; type: string; allTime?: boolean | null; year?: number | null; season?: string | null }[] | null;
};
/** «Director (eps 1-278)» → «Director». */
export const plainRole = (r: string | null | undefined): string => (r ?? '').replace(/\s*\([^)]*\)?\s*$/, '').replace(/\s+/g, ' ').trim();
const ROLES: [StaffRole, RegExp][] = [
  ['creator', /^(original (creator|story|work|author)|story & art|story|art)$/i], ['charOrig', /^original character design$/i], ['director', /^((chief|general|series) )?director$/i],
  ['writer', /^(series composition|screenplay|script supervisor)$/i], ['charDesign', /^(main |anime )?character design$/i], ['art', /^art director$/i], ['sound', /^sound director$/i], ['music', /^music( composer| composition)?$/i],
];
export const roleOf = (r: string | null | undefined): StaffRole | undefined => { const p = plainRole(r); return ROLES.find(([, re]) => re.test(p))?.[0]; };
/** People in one role at most: a show that ran for decades had many directors. */
const MOST = 4;

export function toCrew(m: RawCrew): Crew {
  const by = new Map<StaffRole, Person[]>(); const scripts: Person[] = [];
  for (const e of m.staff?.edges ?? []) {
    const n = e?.node; const name = n?.name?.full?.replace(/\s+/g, ' ').trim(); if (!n || !name) continue; const p: Person = { id: n.id, name, native: n.name?.native ?? undefined };
    if (/^script$/i.test(plainRole(e.role))) { if (!scripts.some((x) => x.id === p.id)) scripts.push(p); continue; }
    const r = roleOf(e.role); if (!r) continue; const had = by.get(r) ?? []; if (!had.some((x) => x.id === p.id)) had.push(p); by.set(r, had);
  }
  // (No one in charge of the story named: those who wrote the episodes stand for it.)
  if (!by.has('writer') && scripts.length) by.set('writer', scripts);
  const studios: StudioRef[] = []; const producers: StudioRef[] = [];
  for (const e of m.crew?.edges ?? []) { const n = e?.node; const name = n?.name?.trim(); if (!n || !name) continue; const to = e.isMain ? studios : n.isAnimationStudio ? null : producers; if (to && !to.some((x) => x.id === n.id || x.name === name)) to.push({ id: n.id, name }); }
  return { staff: ROLES.flatMap(([role]) => { const people = by.get(role); return people ? [{ role, people: people.slice(0, MOST) }] : []; }), studios, producers: producers.slice(0, 6) };
}
/** Where it stands, at most one line for its rating and one for its popularity: among all shows when it is in the first
 *  hundred there, else in its year when in the first twenty. */
export function toRanks(m: RawCrew): Rank[] {
  return (['RATED', 'POPULAR'] as const).flatMap((type): Rank[] => {
    const xs = (m.rankings ?? []).filter((x) => x?.type === type && x.rank > 0 && !x.season);
    const all = xs.find((x) => x.allTime && x.rank <= 100); if (all) return [{ rank: all.rank, type }];
    const y = xs.find((x) => !x.allTime && x.year && x.rank <= 20); return y ? [{ rank: y.rank, type, year: y.year! }] : [];
  });
}

/* ---------- one person's works ---------- */
/** A work with what the person did in it: the roles (`voice`: the characters played). */
export interface Credit { a: Anime; did: string[] }
export interface PersonWorks { person: Person & { jobs: string[]; favourites?: number; url?: string }; art?: string; works: Credit[]; hasNext: boolean; /** There is something of each kind. */ makes: boolean; voices: boolean }
type RawNode = { id: number; siteUrl?: string | null; isAdult?: boolean | null; bannerImage?: string | null };
type RawConn = { pageInfo?: { hasNextPage?: boolean; total?: number } | null; edges?: { staffRole?: string | null; characters?: (RawPerson | null)[] | null; node?: RawNode | null }[] | null } | null;
type RawStaff = RawPerson & { primaryOccupations?: string[] | null; favourites?: number | null; siteUrl?: string | null; works?: RawConn; made?: RawConn; voiced?: RawConn };

export function toWorks(s: RawStaff, voice: boolean, adult: boolean): PersonWorks {
  // (The same show once, with everything done in it: AniList gives one entry a role.)
  const by = new Map<number, Credit>(); let art: string | undefined;
  for (const e of s.works?.edges ?? []) {
    const n = e?.node; if (!n?.siteUrl || (n.isAdult && !adult)) continue; let c = by.get(n.id);
    if (!c) { const a = toAnimes([n as never])[0]; if (!a) continue; by.set(n.id, c = { a, did: [] }); art ??= n.bannerImage ?? undefined; }
    for (const d of voice ? (e.characters ?? []).map((x) => x?.name?.full?.trim() ?? '') : [plainRole(e.staffRole)]) if (d && !c.did.includes(d)) c.did.push(d);
  }
  return { person: { id: s.id, name: s.name?.full?.trim() || '', native: s.name?.native ?? undefined, jobs: s.primaryOccupations ?? [], favourites: s.favourites || undefined, url: s.siteUrl ?? undefined }, art, works: [...by.values()], hasNext: !!s.works?.pageInfo?.hasNextPage, makes: (s.made?.pageInfo?.total ?? 0) > 0, voices: (s.voiced?.pageInfo?.total ?? 0) > 0 };
}
export async function staffWorks(id: number, o: { page?: number; sort?: string; voice?: boolean; adult?: boolean; net?: Net } = {}): Promise<PersonWorks> {
  const list = o.voice ? 'characterMedia(page: $page, perPage: 25, sort: $sort) { pageInfo { hasNextPage } edges { characters { id name { full } } node { TYPE } } }' : 'staffMedia(type: ANIME, page: $page, perPage: 25, sort: $sort) { pageInfo { hasNextPage } edges { staffRole node { TYPE } } }';
  const d = await gql<{ Staff: RawStaff | null }>(`query ($id: Int, $page: Int, $sort: [MediaSort]) { Staff(id: $id) { id name { full native } primaryOccupations favourites siteUrl made: staffMedia(type: ANIME, perPage: 1) { pageInfo { total } } voiced: characterMedia(perPage: 1) { pageInfo { total } } works: ${list.replace('TYPE', `${CARD} bannerImage`)} } }`, { id, page: o.page ?? 1, sort: [o.sort ?? 'POPULARITY_DESC'] }, true, false, o.net);
  if (!d.Staff || typeof d.Staff.id !== 'number') throw Object.assign(new Error('AniList: no such person'), { kind: 'bad' });
  return toWorks(d.Staff, !!o.voice, !!o.adult);
}
