// People: who is who, and everything somebody made. One person is written in many ways — «Tatsuki Fujimoto», «Fujimoto
// Tatsuki», «藤本タツキ», «후지모토 타츠키» —, and what makes them one is never a guess: the same letters in any order and
// with long vowels either way, or a catalogue that lists the spellings side by side. Two numbers of one catalogue are two
// people, and so are two names that only sound alike and are written with other characters.
//
// Their works come from AniList, MangaDex and MangaBaka first, then from every extension that may be asked: through its
// own field for a name when it has one, else by a plain search (askName.ts). Of what an extension answers only that
// counts whose author really is this person. All of it goes over one board (askBoard.ts): one card per work, the filters
// of the Search page on top, and what may not be shown (policy.ts) neither shown nor counted.
import { gql, type Net } from '../anilist';
import { device, mayAskNow, notWaiting, quietly, takes, type Need } from './asks';
import { fold } from '../util/arNorm';
import { CARD, alVoice } from './askAniList';
import { filtersOf, hostOf, whomToAsk, within } from './askAll';
import { Board, type Card } from './askBoard';
import { askMangaBaka, planMangaBaka } from './askMangaBaka';
import { askMangaDex, planMangaDex } from './askMangaDex';
import { askName } from './askName';
import { sourceVoice } from './askSource';
import { mangaEngine, type EngineError, type EngineErrorKind, type EngineManga, type EngineSource, type MangaEngine } from './engine';
import type { AlMedia } from './facts';
import { saysText, type Voice } from './fits';
import { followed, type Followed } from './follow';
import { keep } from './keep';
import { handLinks, mangaLibrary } from './library';
import { mbFind } from './mangabaka';
import { mdGet } from './mangadex';
import { nameByKey, nameOf, openBook, spellingsAt, type BookName, type NameSort } from './nameBook';
import { fits, namesFound, namesHere, type NameHit } from './nameFind';
import { onPassed } from './passes';
import { adultOn, alwaysOut, isAdult, mayShow, onPolicyChange, own, queryNow, ready } from './policy';
import { numbers } from './pace';
import { mangaPrefs } from './prefs';
import { isPrivate } from './private';
import { chosenCount, emptyQuery, type MangaQuery } from './query';
import { barred } from './rated';
import { onRated } from './rating';
import { resting, wake, wantsReader, went } from './sourceHealth';
import { nameKeys, sameAuthors, shownTitle, splitNames } from './titles';
import type { Work } from './types';
import { Round, type Got } from './whom';
import { buildWorks, keysOf } from './works';

/* ---------- who is who ---------- */
/** `key`: «al:<number>», else «md:<id>», else «n:<the name as it is compared>». `names`: every spelling that is surely
 *  theirs, the one to show first. */
export interface Person { key: string; names: string[]; al?: number; md?: string[]; mb?: number }
/** Somebody to look for. `of`: a work they are credited on (its key), which tells them from others of the same name. */
export type AskedPerson = Partial<Person> & { name?: string; of?: string; /** What the name is, when it is no maker's (nameLearn.ts): a parody or a character is asked of the extensions alone. */ sort?: NameSort };
const isSubject = (s: NameSort | undefined): boolean => s === 'parody' || s === 'character';
export type Role = 'author' | 'artist';

/** «Unknown», «Various», «Anthology»: a name for nobody, never a link. */
export const isNobody = (name: string): boolean => !/[\p{L}\p{N}]/u.test(name) || !splitNames(name).names.length;
/** One written name as its spellings: «Oda Eiichirou (尾田栄一郎)» is two of them. */
export function spelled(name: string): string[] { const { names, alt } = splitNames(name); return names.length === 1 ? [...new Set([names[0], ...alt])] : [name.trim()].filter(Boolean); }
const nameKey = (name: string): string => `n:${nameKeys(name)[0] ?? fold(name)}`;
const keyFor = (p: Pick<Person, 'al' | 'md' | 'names'>): string => (p.al ? `al:${p.al}` : p.md?.length ? `md:${p.md[0]}` : nameKey(p.names[0] ?? ''));
const uniqueNames = (names: readonly (string | null | undefined)[]): string[] => { const seen = new Set<string>(); return names.map((n) => n?.replace(/\s+/g, ' ').trim()).filter((n): n is string => !!n && !isNobody(n) && !seen.has(fold(n)) && !!seen.add(fold(n))); };

/** A name as it stands beside a work. */
export function personOf(name: string, work?: Pick<Work, 'key'>): AskedPerson & Person { const names = uniqueNames(spelled(name)); const n = names.length ? names : [name.trim()]; return { key: nameKey(n[0]), names: n, ...(work ? { of: work.key } : {}) }; }

/** Written in the same letters, and not the same: 佐藤秀峰 and 佐藤周峰 are two, whatever their reading. Romaji is only a
 *  reading, so it never tells two apart this way. */
function atOdds(a: readonly string[], b: readonly string[]): boolean {
  for (const s of ['cjk', 'kana', 'hangul', 'arabic', 'cyrillic', 'thai'] as const) { const x = a.filter((n) => writing(n) === s), y = b.filter((n) => writing(n) === s); if (x.length && y.length && !x.some((n) => y.some((m) => nameKeys(n).some((k) => nameKeys(m).includes(k))))) return true; }
  return false;
}
const writing = (s: string): string => (/\p{Script=Han}/u.test(s) ? 'cjk' : /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(s) ? 'kana' : /\p{Script=Hangul}/u.test(s) ? 'hangul' : /\p{Script=Arabic}/u.test(s) ? 'arabic' : /\p{Script=Cyrillic}/u.test(s) ? 'cyrillic' : /\p{Script=Thai}/u.test(s) ? 'thai' : 'latin');
/** Whether two names' owners are one: proof only. */
export const sameName = (a: readonly string[], b: readonly string[]): boolean => sameAuthors(a, b) === 'same' && !atOdds(a, b);
export function samePerson(a: Pick<Person, 'names'> & Partial<Person>, b: Pick<Person, 'names'> & Partial<Person>): boolean {
  if (a.al && b.al) return a.al === b.al; if (a.md?.length && b.md?.length) return a.md.some((x) => b.md!.includes(x)); return sameName(a.names, b.names);
}
/** Whether one of the people credited here is this one. Undefined: nobody is named, or it cannot be told. */
export function creditedTo(p: Pick<Person, 'names'>, names: readonly string[]): boolean | undefined {
  const all = names.flatMap(spelled).filter((n) => !isNobody(n)); if (!all.length) return undefined; const s = sameAuthors(p.names, all); return s === 'same' ? true : s === 'other' ? false : undefined;
}

/** What a catalogue lists beside a name: further spellings of it — in another script, or sharing a part of it — and other
 *  names (a pen name, the members of a circle), which are nobody's proof: «CLAMP» is not each of its four. */
export function readAliases(n: { full?: string | null; native?: string | null; alternative?: readonly (string | null | undefined)[] | null }): { sure: string[]; other: string[] } {
  const sure = uniqueNames([n.full, n.native]), other: string[] = []; const parts = (s: string): string[] => fold(s).split(/[^\p{L}\p{N}]+/u).filter((x) => x.length > 2); const have = new Set(sure.map(writing)), known = new Set(sure.flatMap(parts));
  for (const line of n.alternative ?? []) {
    if (!line || isNobody(line)) continue; const xs = spelled(line); const near = xs.some((x) => sameAuthors(sure, [x]) === 'same' || parts(x).some((p) => known.has(p)));
    // (One line in a script that is not there yet is the name again; a line of two spellings, both strange, is another name.)
    if (near || (xs.length === 1 && !have.has(writing(xs[0])) && writing(xs[0]) !== 'latin' && !(writing(xs[0]) === 'kana' && have.has('cjk')))) sure.push(...xs); else other.push(...xs);
  }
  return { sure: uniqueNames(sure), other: uniqueNames(other) };
}

/* ---------- what they did ---------- */
/** story, art, the work it was made from, the look of its characters. */
export const WROTE = 1, DREW = 2, FIRST = 4, LOOKS = 8;
/** A line of a staff list as what it says; 0: helped, translated, lettered — not a work of theirs. */
export function didAs(role: string | null | undefined): number {
  const r = (role ?? '').toLowerCase().replace(/\([^)]*\)/g, ' '); if (/assist|translat|letter|edit(?!ion)|touch|typeset|proofread|supervis|research|cooperat|advis|publish|cover|assistant/.test(r)) return 0;
  if (/design/.test(r)) return /character|chara/.test(r) ? LOOKS : 0; const first = /original (?:story|creator|work|concept|plan|author|novel)|原作|原案/.test(r);
  return (first ? FIRST : /\bstory|writ|script|scenario|composition|\btext\b|author|storyboard/.test(r) ? WROTE : 0) | (/\bart\b|artist|illustrat|draw|sketch|作画/.test(r) ? DREW : 0);
}
/** What a list of writers and one of artists say of somebody. */
export function didBy(p: Pick<Person, 'names'>, writers: readonly string[] | undefined, artists: readonly string[] | undefined): number { return (writers?.length && creditedTo(p, writers) ? WROTE : 0) | (artists?.length && creditedTo(p, artists) ? DREW : 0); }
export type Chip = 'all' | 'both' | 'story' | 'art' | 'original' | 'design' | 'oneshot' | 'library';
export const CHIPS: readonly Chip[] = ['all', 'both', 'story', 'art', 'original', 'design', 'oneshot', 'library'];
export interface PersonCard extends Card { /** WROTE | DREW | FIRST | LOOKS; 0: nobody says what exactly. */ did: number; mine: boolean }
export function inChip(c: Pick<PersonCard, 'did' | 'mine'> & { work: Pick<Work, 'format'> }, chip: Chip): boolean {
  const told = c.did & (WROTE | FIRST), drew = c.did & DREW;
  switch (chip) {
    case 'all': return true; case 'both': return !!told && !!drew; case 'story': return !!(c.did & WROTE) && !drew; case 'art': return !!drew && !told;
    case 'original': return !!(c.did & FIRST) && !(c.did & WROTE) && !drew; case 'design': return c.did === LOOKS; case 'oneshot': return c.work.format === 'oneshot'; case 'library': return c.mine;
  }
}

/* ---------- the catalogues ---------- */
type AlName = { full?: string | null; native?: string | null; alternative?: (string | null)[] | null };
interface Staff { id: number; name?: AlName | null; favourites?: number | null; staffMedia?: { pageInfo?: { hasNextPage?: boolean } | null; edges?: ({ staffRole?: string | null; node?: AlMedia | null } | null)[] | null } | null }
const WHO = 'id name { full native alternative } favourites';
/** Somebody a catalogue knows, by its number. `n`: how well known they are there. */
interface Known { id: string; names: string[]; other: string[]; n: number }
const known = (s: Staff): Known => { const { sure, other } = readAliases(s.name ?? {}); return { id: String(s.id), names: sure, other, n: s.favourites ?? 0 }; };
/** The ones that really bear one of these names, the best known first. */
const bearers = (list: readonly Known[], names: readonly string[]): Known[] => list.filter((k) => sameName(k.names, names)).sort((a, b) => b.n - a.n);
async function alNamed(names: readonly string[], net: Net): Promise<Known[]> {
  const ask = names.slice(0, 3); if (!ask.length) return [];
  const d = await gql<Record<string, { staff?: (Staff | null)[] | null } | null>>(`query (${ask.map((_, i) => `$s${i}: String`).join(', ')}) { ${ask.map((_, i) => `p${i}: Page(perPage: 15) { staff(search: $s${i}, sort: [SEARCH_MATCH, FAVOURITES_DESC]) { ${WHO} staffMedia(type: MANGA, perPage: 1) { edges { staffRole } } } }`).join(' ')} }`, Object.fromEntries(ask.map((s, i) => [`s${i}`, s])), false, false, net);
  const seen = new Set<number>(); return ask.flatMap((_, i) => d[`p${i}`]?.staff ?? []).filter((s): s is Staff => !!s?.id && !!s.staffMedia?.edges?.length && !seen.has(s.id) && !!seen.add(s.id)).map(known);
}
/** The people of one work, as its page there lists them. */
async function alOfWork(id: number, net: Net): Promise<Known[]> {
  const d = await gql<{ Media?: { staff?: { edges?: ({ role?: string | null; node?: Staff | null } | null)[] | null } | null } | null }>(`query ($id: Int) { Media(id: $id, type: MANGA) { staff(perPage: 25) { edges { role node { ${WHO} } } } } }`, { id }, false, false, net);
  return (d.Media?.staff?.edges ?? []).flatMap((e) => (e?.node && didAs(e.role) ? [known(e.node)] : []));
}
type MdNamed = { id: string; type?: string; attributes?: { name?: string } | null; relationships?: { type: string }[] };
const mdKnown = (a: MdNamed): Known => ({ id: a.id, names: uniqueNames(spelled(a.attributes?.name ?? '')), other: [], n: (a.relationships ?? []).filter((r) => r.type === 'manga').length });
async function mdNamed(names: readonly string[], net: Net): Promise<Known[]> {
  const out = new Map<string, Known>(); let said = false, wrong: unknown;
  for (const name of names) try { for (const a of (await mdGet<{ data?: MdNamed[] | null }>('/author', [['name', name], ['limit', 25]], net))?.data ?? []) if (a.attributes?.name) out.set(a.id, mdKnown(a)); said = true; } catch (e) { wrong = e; }
  if (!said && wrong) throw wrong; return [...out.values()];
}
async function mdOfWork(id: string, net: Net): Promise<Known[]> {
  const d = await mdGet<{ data?: { relationships?: MdNamed[] } | null }>(`/manga/${id}`, [['includes[]', 'author'], ['includes[]', 'artist']], net);
  return (d?.data?.relationships ?? []).filter((r) => (r.type === 'author' || r.type === 'artist') && r.attributes?.name).map(mdKnown);
}
const latin = (names: readonly string[]): string[] => { const seen = new Set<string>(); return names.filter((n) => writing(n) === 'latin' && !seen.has(fold(n).split(/[^\p{L}\p{N}]+/u).sort().join(' ')) && !!seen.add(fold(n).split(/[^\p{L}\p{N}]+/u).sort().join(' '))); };

export type CatalogueId = 'al' | 'md' | 'mb';
export type How = 'busy' | 'ok' | 'none' | 'failed';
interface Finding {
  net: Net; /** What was found, as it comes; `did`: what they did on each (by its entry's address). `proved`: a catalogue says so by number, not by name. */
  add(voices: readonly Voice[], did: ReadonlyMap<string, number>, proved: boolean): void;
  who(p: Person, others: readonly Person[], also: readonly Person[]): void; state(c: CatalogueId, how: How): void; query: () => MangaQuery;
  /** Their spellings are known: the sites can be asked. */ named?(): void;
}
const PAGES = 20;
/** Who it is, and their works in the three catalogues. What one of them does not know another often does: «Eiichiro Oda»
 *  is nobody to AniList until MangaDex has written him «Oda Eiichirou (尾田栄一郎)». */
async function inCatalogues(asked: Person & AskedPerson, f: Finding): Promise<Person> {
  const { net } = f; let who: Person = { key: asked.key, names: [...asked.names], ...(asked.al ? { al: asked.al } : {}), ...(asked.md?.length ? { md: asked.md } : {}) }; const others: Person[] = [], also: Person[] = [];
  const alAt = Number(/^al:(\d+)$/.exec(asked.of ?? '')?.[1]) || 0, mdAt = /^md:([0-9a-f-]{36})$/.exec(asked.of ?? '')?.[1];
  // (What a catalogue says stands right after the name asked for: their own script before any pen name.)
  const tell = (more: Partial<Person>): void => { who = { ...who, ...more, names: uniqueNames([who.names[0], ...(more.names ?? []), ...who.names.slice(1)]) }; who.key = keyFor(who); f.who(who, others, also); };
  const down = new Set<CatalogueId>(); const attempt = async <T>(c: CatalogueId, run: () => Promise<T>): Promise<T | null> => { try { return await run(); } catch (e) { if (net.signal?.aborted) throw e; down.add(c); f.state(c, 'failed'); return null; } };
  const personAt = (k: Known, c: 'al' | 'md'): Person => ({ key: `${c}:${k.id}`, names: k.names, ...(c === 'al' ? { al: Number(k.id) } : { md: [k.id] }) });
  const h = queryNow(f.query()), ratings = h?.query.ratings ?? []; if (!h || !ratings.length) return who;

  // Their page on AniList: by its number, by the work the name stood beside, else by the name.
  const askedAl = new Set<string>(); const findAl = async (): Promise<Known | null> => {
    const beside = alAt && !askedAl.has('of') ? bearers((await alOfWork(alAt, net)), who.names)[0] : undefined; askedAl.add('of'); if (beside) return beside;
    const ask = who.names.filter((n) => !askedAl.has(fold(n))).slice(0, 3); for (const n of ask) askedAl.add(fold(n)); const all = await alNamed(ask, net), found = bearers(all, who.names); others.push(...found.slice(1).map((k) => personAt(k, 'al')));
    // (The name is another one of somebody: a pen name, a member of a circle. Offered, never taken for the same.)
    for (const k of found.length ? [] : all.filter((x) => sameName(x.other, who.names)).slice(0, 2)) if (!also.some((x) => x.al === Number(k.id))) also.push(personAt(k, 'al')); return found[0] ?? null;
  };
  let mdFound: Known[] = []; const askedMd = new Set<string>(); const findMd = async (): Promise<Known[]> => {
    const beside = mdAt && !askedMd.has('of') ? bearers(await mdOfWork(mdAt, net), who.names) : []; askedMd.add('of'); if (beside.length) return beside;
    const ask = latin(who.names).filter((n) => !askedMd.has(fold(n))).slice(0, 2); for (const n of ask) askedMd.add(fold(n)); return bearers(await mdNamed(ask, net), who.names);
  };
  f.state('al', 'busy'); f.state('md', 'busy'); f.state('mb', 'busy');
  const canMd = latin(asked.names).length > 0; const [a, m] = await Promise.all([asked.al ? null : attempt('al', findAl), asked.md?.length ? null : canMd || mdAt ? attempt('md', findMd) : null]);
  if (a) tell({ al: Number(a.id), names: a.names }); mdFound = m ?? [];
  // (Its spellings are taken over only when it can be nobody else.)
  if (!who.al && !down.has('al') && mdFound.length) { const more = uniqueNames(mdFound.flatMap((k) => k.names)); if (mdFound.length === 1 || mdFound.every((k) => sameName(k.names, mdFound[0].names))) { tell({ names: more }); const again = await attempt('al', findAl); if (again) tell({ al: Number(again.id), names: again.names }); } }

  // Everything they are listed for there, page after page.
  const ids = new Set<number>(); if (!asked.al || who.names.length > 1) f.named?.();
  const inAl = async (): Promise<void> => { if (who.al) await attempt('al', async () => {
    for (let page = 1; page <= PAGES; page++) {
      const d = await gql<{ Staff?: Staff | null }>(`query ($id: Int, $page: Int) { Staff(id: $id) { ${WHO} staffMedia(type: MANGA, page: $page, perPage: 25, sort: [POPULARITY_DESC]) { pageInfo { hasNextPage } edges { staffRole node { ...C } } } } } ${CARD}`, { id: who.al, page }, false, false, net); const s = d.Staff; if (!s) break;
      if (page === 1) { tell({ names: known(s).names }); f.named?.(); } const voices: Voice[] = [], did = new Map<string, number>();
      (s.staffMedia?.edges ?? []).forEach((e, i) => { const n = e?.node, as = didAs(e?.staffRole); if (!n?.id || !n.title || !as) return; ids.add(n.id); const v = alVoice(n, (page - 1) * 25 + i); voices.push(v); did.set(v.facts.at, (did.get(v.facts.at) ?? 0) | as); });
      f.add(voices, did, true); if (!s.staffMedia?.pageInfo?.hasNextPage) break;
    }
  }); if (!down.has('al')) f.state('al', ids.size ? 'ok' : 'none'); };

  // MangaDex. One person may stand there twice («Yusuke Murata», «Murata Yuusuke»): the works tell whether it is them.
  const inMd = async (al: Promise<void>): Promise<void> => {
    // (Known by number and in their own script alone: AniList says how that is read, and the other two are asked with it.)
    if (!latin(who.names).length) await al;
    if (!who.md?.length && !mdFound.length && !down.has('md')) mdFound = (await attempt('md', findMd)) ?? []; if (down.has('md')) return;
    const list: Known[] = who.md?.length ? who.md.map((id) => ({ id, names: who.names, other: [], n: 0 })) : mdFound.slice(0, 3); let any = false; const spare: { k: Known; add: () => void; n: number }[] = [];
    await attempt('md', async () => {
      for (const k of list) {
        const plan = planMangaDex({ ...h, query: { ...h.query, people: [{ name: k.names[0], key: `md:${k.id}`, role: 'any', want: 1 }] } }, ratings); if (!plan) continue; const got: Voice[] = [];
        for (let page = 1; page <= PAGES; page++) { const r = await askMangaDex(plan, page, net); got.push(...r.voices); if (!r.more) break; }
        const p = { names: uniqueNames([...k.names, ...who.names]) }, did = new Map(got.map((v) => [v.facts.at, didBy(p, v.writers, v.artists)])); const take = (): void => { any ||= got.length > 0; if (!who.md?.includes(k.id)) tell({ md: [...(who.md ?? []), k.id], names: k.names }); f.add(got, did, true); };
        if (list.length > 1) await al;
        if (who.md?.includes(k.id) || got.some((v) => v.facts.ids.al && ids.has(v.facts.ids.al)) || (list.length === 1 && !atOdds(k.names, who.names))) take(); else spare.push({ k, add: take, n: got.length });
      }
      // (Nobody of them shares a work with AniList's: the one with the most, the rest are others of that name.)
      spare.sort((x, y) => y.n - x.n); for (const [i, s] of spare.entries()) if (!i && !any && !ids.size) s.add(); else if (s.n) others.push(personAt(s.k, 'md'));
    });
    if (!down.has('md')) f.state('md', any ? 'ok' : 'none');
  };
  // MangaBaka knows no people, only words of their names.
  const inMb = async (al: Promise<void>): Promise<void> => {
    if (!latin(who.names).length) await al; let any = false; const names = latin(who.names); const ask = (names.length ? names : who.names).slice(0, 3);
    await attempt('mb', async () => {
      for (const name of ask) {
        const plan = planMangaBaka({ ...h, query: { ...h.query, people: [{ name, role: 'any', want: 1 }] } }, ratings); if (!plan) continue;
        for (let page = 1; page <= 6; page++) {
          const r = await askMangaBaka(plan, page, net); const mine = r.voices.filter((v) => creditedTo(who, [...(v.writers ?? []), ...(v.artists ?? [])]) === true).map((v) => ({ ...v, met: undefined })); any ||= mine.length > 0;
          f.add(mine, new Map(mine.map((v) => [v.facts.at, didBy(who, v.writers, v.artists)])), false); if (!r.more || mine.length < 5) break;
        }
      }
    });
    if (!down.has('mb')) f.state('mb', any ? 'ok' : 'none');
  };
  const al = inAl(); await Promise.all([al, inMd(al), inMb(al)]); f.named?.(); f.who(who, others, also); return who;
}

/* ---------- everything somebody made ---------- */
export interface WaitingSource { id: string; name: string; why: EngineErrorKind; url?: string }
export interface PersonAsking {
  person: Person; /** Others of exactly this name. */ others: Person[]; /** Those who list this name as another one of theirs. */ also: Person[];
  cards: PersonCard[]; /** How many there are of each kind, with the filters. */ counts: Record<Chip, number>; /** Anything was found at all, whatever the filters leave of it. */ found: boolean;
  catalogues: Record<CatalogueId, How>;
  /** Extensions: how many are to be asked, how many have answered. */ total: number; asked: number; waiting: WaitingSource[]; /** Names of those that gave no answer. */ failed: string[]; /** Those that gave their first pages and stopped at a later one: retry() asks for that very page. (They are not among `waiting` and `failed`.) */ stuck: { source: EngineSource; why: EngineErrorKind; url?: string }[]; resting: number; /** In his languages, and asked only when he says so. */ rest: number; otherLangs: number; noEngine: boolean;
  /** Something is still being asked. */ busy: boolean; /** The three catalogues are through. */ settled: boolean;
  years?: [number, number]; banner?: string;
}
export interface PersonOptions { signal?: AbortSignal; engine?: MangaEngine | null | (() => Promise<MangaEngine | null>); query?: MangaQuery; atOnce?: number; paintMs?: number; /** Of one call to a source. */ limitMs?: number; /** Pages of one source. */ pages?: number; /** Whether the page is on the screen (whom.ts). */ there?: () => boolean }
export interface PersonHandle { filter(q: MangaQuery): void; /** How many works these filters would leave. */ count(q: MangaQuery): { n: number; more: boolean }; /** The other sources too, and when none is left those of other languages. */ askTheRest(): void; retry(ids?: readonly string[]): void; /** Every work found, what is hidden or filtered away too: none of them is ever told as new. */ everything(): Work[]; /** A page made anew goes on with it (askAll.ts AskHandle). */ back(there?: () => boolean): void; stop(): void }
interface Job { src: EngineSource; host: string; state: 'new' | 'busy' | 'ok' | 'failed' | 'waiting' | 'resting'; why?: EngineErrorKind; url?: string; page: number; /** It has something of theirs. */ hit?: boolean; name?: ReturnType<typeof askName> }
const computer = (): boolean => { try { return matchMedia('(min-width: 900px) and (pointer: fine)').matches; } catch { return true; } };
const ERR: readonly string[] = ['network', 'needs-page', 'limited', 'locked', 'gone', 'source-error', 'crashed', 'unsupported', 'no-engine'];
const kindOf = (e: unknown): EngineErrorKind => { const k = (e as EngineError)?.kind; return ERR.includes(k) ? k : 'source-error'; };

/** Looks for everything by somebody and tells it as it comes in. */
export function askPerson(p0: AskedPerson, on: (a: PersonAsking) => void, o: PersonOptions = {}): PersonHandle {
  const first = p0.names?.length ? p0.names : spelled(p0.name ?? ''); const asked: Person & AskedPerson = { ...p0, names: uniqueNames(first).length ? uniqueNames(first) : first, key: '' }; asked.key = p0.key || keyFor(asked);
  let q = o.query ?? emptyQuery(), person: Person = asked, others: Person[] = [], also: Person[] = [], stop = new AbortController(), ended = false, begun = false, noEngine = false, everyLang = false; let engine: MangaEngine | null = null;
  let halt = new AbortController(); const tapped = new Set<string>(); let voices = new Map<string, Voice>(), did = new Map<string, { n: number; from: number }>(), proved = new Set<string>(), jobs: Job[] = [], rest: EngineSource[] = [], board: Board | null = null, timer: ReturnType<typeof setTimeout> | undefined; const hosts = new Set<string>();
  const subject = isSubject(p0.sort), sort = subject ? p0.sort! : 'person'; let book: BookName | null = null; const bare = asked.names;
  /** What the book of names knows of them: every way they are written, and what the reader joined by hand. */
  const lookUp = async (): Promise<void> => {
    await Promise.race([openBook(), new Promise((ok) => setTimeout(ok, 800))]); book = (asked.al ? nameByKey(`al:${asked.al}`) : null) ?? bare.map((n) => nameOf(sort, n) ?? (subject ? null : nameOf('circle', n))).find((x) => x) ?? null; if (!book || (asked.al && book.ids.al && book.ids.al !== asked.al)) book = null;
    asked.names = uniqueNames([...bare, ...(book?.spellings ?? [])]); person = { ...person, names: asked.names };
  };
  const cats: Record<CatalogueId, How> = { al: 'busy', md: 'busy', mb: 'busy' }; const atOnce = o.atOnce ?? (computer() ? 16 : 8), pages = o.pages ?? 6;

  /* ---- what is there ---- */
  /** Works for the board: the page's own words are looked for in the titles, below. */
  const boardFor = (q: MangaQuery): Board | null => {
    // (Always left out elsewhere: here the reader came for them.)
    const own = (alwaysOut().people ?? []).filter((n) => creditedTo(person, [n]) === true), ask: MangaQuery = { ...q, text: '', people: [...q.people, ...own.map((name) => ({ name, role: 'any' as const, want: 1 as const }))] }; const h = queryNow(ask), pins = mangaPrefs().sources; if (!h) return null;
    const b = new Board({ ...h, query: { ...h.query, people: h.query.people.filter((p) => !own.includes(p.name)) } }, ask, handLinks(), (id) => { const i = pins.indexOf(id); return i < 0 ? 1e6 : i; }); put(b, q, [...voices.values()]); return b;
  };
  const fresh = (): void => { board = boardFor(q); };
  const put = (b: Board | null, q: MangaQuery, list: readonly Voice[]): void => { const only = Array.isArray(q.sources) ? new Set(q.sources) : null; b?.add(only ? list.map((v) => (v.facts.ref && only.has(v.facts.ref.sourceId) ? v : { ...v, rank: Infinity })) : list); };
  /** The most exact voice counts: AniList says what somebody did, a site often puts one name in both places. */
  const role = (keys: readonly string[]): number => { let best: { n: number; from: number } | undefined; for (const k of keys) { const d = did.get(k); if (d?.n && (!best || d.from < best.from)) best = d; else if (d?.n && best && d.from === best.from) best = { n: best.n | d.n, from: d.from }; } return best?.n ?? 0; };
  let lib: { of: string; works: Work[] } | null = null; const ofLibrary = (): Work[] => { const l = mangaLibrary(), at = `${l.length}|${person.names.join('|')}`; if (lib?.of !== at) lib = { of: at, works: subject ? [] : l.map((e) => e.work).filter((w) => creditedTo(person, w.authors) === true) }; return lib.works; };
  const cards = (b = board, ask = q): PersonCard[] => {
    const mine = own.keys(), out: PersonCard[] = [], seen = new Set<string>(); const text = ask.text.trim();
    for (const c of b?.cards() ?? []) {
      // (Put together before somebody said who it is for.)
      if (!mayShow(c.work, 'library')) continue;
      const keys = [...keysOf(c.work), ...c.alike.map((r) => `src:${r.sourceId}|${r.url}`)]; for (const k of keys) seen.add(k); if (text && !saysText(c.work.titles.map((t) => t.text), text)) continue;
      // (Several people bear exactly this name: then a name alone proves nothing.)
      if (others.length && !keys.some((k) => proved.has(k))) continue; out.push({ ...c, did: role(keys), mine: keys.some((k) => mine.has(k)) });
    }
    // What the library holds of theirs, though nobody named it.
    if (!others.length && !chosenCount({ ...ask, text: '' })) for (const work of ofLibrary()) {
      if (keysOf(work).some((k) => seen.has(k)) || (text && !saysText(work.titles.map((t) => t.text), text))) continue; out.push({ work, alike: [], fits: 'yes', open: [], hidden: false, match: 0, near: 0, places: 0, adult: isAdult(work), name: shownTitle(work), did: role(keysOf(work)), mine: true });
    }
    return out;
  };
  const draw = (): void => {
    clearTimeout(timer); timer = undefined; if (ended) return; const list = cards(), counts = Object.fromEntries(CHIPS.map((c) => [c, list.filter((x) => inChip(x, c)).length])) as Record<Chip, number>; const years = list.filter((c) => c.did && c.work.year).map((c) => c.work.year!);
    const settled = !Object.values(cats).includes('busy'), over = stops(), open = jobs.filter((j) => (j.state === 'new' && !over) || j.state === 'busy').length, all = jobs.filter((j) => j.state !== 'resting' && j.state !== 'waiting').length, told = jobs.filter((j) => j.state === 'ok' || j.state === 'failed' || j.page > 0).length;
    on({
      person, others, also, cards: list, counts, found: list.length > 0 || voices.size > 0, catalogues: { ...cats }, total: over ? told : Math.min(all, Math.max(told + hosts.size, round.limit(sofar()))), asked: told,
      waiting: jobs.filter((j) => j.state === 'waiting' && !j.page).map((j) => ({ id: j.src.id, name: j.src.name, why: j.why ?? 'needs-page', ...(j.url ? { url: j.url } : {}) })), failed: jobs.filter((j) => j.state === 'failed' && !j.page).map((j) => j.src.name), stuck: jobs.filter((j) => j.page > 0 && (j.state === 'failed' || j.state === 'waiting')).map((j) => ({ source: j.src, why: j.why!, ...(j.url ? { url: j.url } : {}) })), resting: jobs.filter((j) => j.state === 'resting').length, rest: over ? jobs.filter((j) => j.state === 'new').length : 0, otherLangs: everyLang ? 0 : rest.length,
      noEngine, busy: !begun || !settled || open > 0, settled, ...(years.length ? { years: [Math.min(...years), Math.max(...years)] as [number, number] } : {}), ...(((b) => (b ? { banner: b } : {}))([...list].sort((a, b) => (b.work.popularity ?? 0) - (a.work.popularity ?? 0)).find((c) => c.work.banner)?.work.banner)),
    });
  };
  const paint = (): void => { if (!ended) timer ??= setTimeout(draw, o.paintMs ?? 120); };
  const RANKS: Record<string, number> = { al: 0, mb: 1, md: 2 };
  const add = (list: readonly Voice[], as: ReadonlyMap<string, number>, sure: boolean): void => {
    for (const v of list) { const at = v.facts.at, n = as.get(at) ?? 0, from = RANKS[v.facts.from] ?? 3, had = did.get(at); did.set(at, { n: n | (had?.n ?? 0), from }); if (sure) proved.add(at); if (!voices.has(at)) voices.set(at, v); } put(board, q, list); paint();
  };

  /* ---- the extensions ---- */
  // (Page after page, and between two of them the section may have been left: by the signal of now, not that of its first.)
  const limited = (e: MangaEngine, src: EngineSource, need: Need): Pick<MangaEngine, 'search' | 'filters' | 'details'> => { const ms = o.limitMs ?? 10_000; return {
    search: (id, text, page, filters) => within(ms, halt.signal, (s) => quietly(need > 1, () => e.search(id, text, page, filters, s))), details: (id, url) => within(ms, halt.signal, (s) => quietly(need > 1, () => e.details(id, url, s))), filters: () => within(ms, halt.signal, (s) => filtersOf(e, src, s)),
  }; };
  const run = async (j: Job, need: Need): Promise<void> => {
    const mine = stop, signal = halt.signal, give = takes(need); round.begins(j.src, need); j.state = 'busy'; hosts.add(j.host);
    try {
      j.name ??= askName(limited(engine!, j.src, need), j.src, { sort, spellings: person.names }, { ...(subject ? {} : { is: (names: readonly string[]) => creditedTo(person, names) }), spellingsAt: (id) => (book ? spellingsAt(book.key, id) : []) });
      const r = await j.name.next(signal); if (mine !== stop || ended) return; if (signal.aborted) throw signal.reason; j.hit ||= r.items.length > 0; went(j.src, 'ok'); const base = j.page++ * 30;
      const items: EngineManga[] = r.items.map((m) => (subject || m.author || m.artist ? m : { ...m, author: person.names[0] })); const list = items.map((m, i) => sourceVoice(m, j.src, { met: new Set<string>(), vocabulary: new Set<string>() }, base + i));
      add(list, new Map(list.map((v, i) => [v.facts.at, r.items[i].author || r.items[i].artist ? didBy(person, r.items[i].author ? [r.items[i].author!] : [], r.items[i].artist ? [r.items[i].artist!] : []) : 0])), false);
      j.state = r.more && r.items.length && j.page < pages ? 'new' : 'ok';
    } catch (e) {
      // (Called off, for the section was left: as if it had not been asked.)
      if (mine !== stop || ended) return; if (signal.aborted) { j.state = 'new'; if (!j.page) delete j.name; return; } const why = kindOf(e), d = (e as Partial<EngineError>).detail ?? {}; went(j.src, why, { retryAfter: d.retryAfter }); j.why = why; if (wantsReader(why)) { j.state = 'waiting'; j.url = d.url ?? j.src.home; } else j.state = 'failed'; // (At a later page too: what it gave stands there, and «Try again» asks for that one.)
    } finally { give(); if (mine === stop) { hosts.delete(j.host); pump(); paint(); } }
  };
  /** Of a name catalogues know there is something from the start; enough is what fills the page, from many. */
  const sofar = (): Got => { const n = numbers(device()).enough.wide; return !voices.size ? 0 : voices.size >= n.cards || jobs.filter((j) => j.hit).length >= n.answers ? 2 : 1; };
  const next = (l: readonly Job[], out: number): ReturnType<Round['next']> => round.next(l.map((j) => j.src), { out, most: atOnce, asked: jobs.filter((j) => j.page > 0 || !['new', 'resting', 'waiting'].includes(j.state)).length, got: sofar(), need: 1, tapped, sure: (id) => jobs.some((j) => j.src.id === id && j.page > 0) });
  /** Some were not asked yet, and nobody of them is by itself. */
  const stops = (): boolean => { const l = jobs.filter((j) => j.state === 'new'); return !!engine && l.length > 0 && next(l, 0) === 'over'; };
  const round: Round = new Round({ there: o.there, go: () => { pump(); paint(); }, hold: () => { halt.abort(); halt = new AbortController(); } });
  /** One at a time for each site, everybody's first page before anybody's second. */
  const pump = (): void => {
    if (ended || !engine) return;
    for (;;) { const l = jobs.filter((j) => j.state === 'new' && !hosts.has(j.host)).sort((a, b) => a.page - b.page), x = next(l, hosts.size); if (typeof x === 'string' || !mayAskNow(x.need, pump)) return; void run(l.find((j) => j.src.id === x.s.id)!, x.need); }
  };
  const jobOf = (src: EngineSource): Job => { const r = resting(src); return { src, host: hostOf(src), page: 0, ...(!r ? { state: 'new' as const } : wantsReader(r.why) ? { state: 'waiting' as const, why: r.why, url: src.home } : { state: 'resting' as const, why: r.why }) }; };
  const line = (list: readonly EngineSource[]): void => { const w = whomToAsk(list, q), have = new Set(jobs.map((j) => j.src.id)); rest = w.rest.filter((s) => !have.has(s.id)); jobs.push(...(everyLang ? [...w.now, ...w.rest] : w.now).filter((s) => !have.has(s.id)).map(jobOf)); };

  /* ---- beginning ---- */
  let list: EngineSource[] = [];
  const begin = async (): Promise<void> => {
    const mine = stop; await ready(); if (mine !== stop || ended) return; fresh(); draw(); await lookUp(); if (mine !== stop || ended) return;
    let named: () => void = () => undefined; const known = new Promise<void>((ok) => { named = ok; });
    const engineUp = (async () => { try { const e = o.engine === undefined ? mangaEngine() : typeof o.engine === 'function' ? await o.engine() : o.engine; list = e ? await e.sources() : []; if (mine === stop) { noEngine = !e; if (e) line(list); } return e; } catch { if (mine === stop) noEngine = true; return null; } })();
    // (The spellings the catalogues give are what the sites are asked with, so they come after those are known.)
    const sites = known.then(() => engineUp).then((e) => { if (mine !== stop || ended) return; engine = e; begun = true; pump(); paint(); });
    if (!subject) try {
      person = await inCatalogues(asked, { net: { signal: mine.signal, prio: 1 }, named, query: () => ({ ...emptyQuery(), sort: 'follows' }), add: (v, d, sure) => { if (mine === stop) add(v, d, sure); }, who: (p, l, a) => { if (mine === stop) { person = p; others = [...l]; also = [...a]; paint(); } }, state: (c, how) => { if (mine === stop) { cats[c] = how; paint(); } } });
    } catch { /* called off */ }
    if (mine !== stop || ended) return; for (const c of ['al', 'md', 'mb'] as const) if (cats[c] === 'busy') cats[c] = 'none';
    named(); await sites; if (mine === stop) draw();
  };
  /** `keep`: the same is asked once more, and what was found stands there meanwhile. */
  const reset = (keep = false): void => { stop.abort(); stop = new AbortController(); halt.abort(); halt = new AbortController(); round.further(0); if (!keep) { voices = new Map(); did = new Map(); proved = new Set(); others = []; also = []; } jobs = []; rest = []; hosts.clear(); begun = false; engine = null; cats.al = cats.md = cats.mb = 'busy'; };
  const off = onPolicyChange(() => { if (!ended) { reset(); void begin(); } }), unrated = onRated((lists) => { if (lists && board) paint(); });
  const retry = (ids?: readonly string[]): void => {
    if (ended) return; if (!ids && Object.values(cats).includes('failed')) { reset(true); void begin(); return; }
    const again = jobs.filter((j) => (j.state === 'failed' || j.state === 'waiting' || j.state === 'resting') && (!ids || ids.includes(j.src.id))); wake(ids ?? again.map((j) => j.src.id)); for (const j of again) { j.state = 'new'; tapped.add(j.src.id); delete j.why; delete j.url; if (!j.page) delete j.name; } if (noEngine) { noEngine = false; reset(true); void begin(); return; } pump(); draw();
  };
  // The reader has been at a site, from wherever its page was opened: its sources are asked now.
  const offPassed = onPassed((stands) => { const ids = jobs.filter((j) => j.state === 'waiting' && j.why === 'needs-page' && (stands(j.src.home) || stands(j.url ?? ''))).map((j) => j.src.id); if (ids.length) retry(ids); });
  const end = (): void => { if (ended) return; ended = true; off(); unrated(); offPassed(); round.end(); notWaiting(pump); stop.abort(); halt.abort(); clearTimeout(timer); o.signal?.removeEventListener('abort', end); };
  if (o.signal?.aborted) end(); else { o.signal?.addEventListener('abort', end); void begin(); }
  return {
    count(to) { return { n: cards(boardFor(to), to).length, more: !begun || jobs.some((j) => j.state === 'new' || j.state === 'busy') || Object.values(cats).includes('busy') }; },
    filter(to) { q = to; if (ended) return; fresh(); if (list.length) { line(list); pump(); } draw(); },
    askTheRest() { if (ended) return; if (round.all || !jobs.some((j) => j.state === 'new')) { if (everyLang) return; everyLang = true; line(list); } round.all = true; pump(); draw(); },
    retry,
    everything: () => buildWorks([...voices.values()].map((v) => v.facts), handLinks()).works.filter((w) => !barred(w)),
    back: (there) => { round.back(there); if (!ended) { pump(); paint(); } },
    stop: end,
  };
}

/** Everything the catalogues know of somebody, for the look after those one follows (follow.ts checkPeople): no site is
 *  asked for that. It fails when a catalogue that knows them cannot be reached, so that what it would have said is never
 *  taken for new the next time. */
export async function worksOf(p: AskedPerson, signal: AbortSignal): Promise<Work[]> {
  await ready(); const names = p.names?.length ? p.names : spelled(p.name ?? ''); const voices = new Map<string, Voice>(), proved = new Set<string>(); let others = 0; const how: Record<CatalogueId, How> = { al: 'busy', md: 'busy', mb: 'busy' };
  await inCatalogues({ ...p, names, key: p.key ?? nameKey(names[0] ?? '') }, { net: { signal, quick: false, prio: 4 }, query: () => ({ ...emptyQuery(), sort: 'follows' }), add: (l, _d, sure) => { for (const v of l) { voices.set(v.facts.at, v); if (sure) proved.add(v.facts.at); } }, who: (_p, l) => { others = l.length; }, state: (c, x) => { how[c] = x; } });
  signal.throwIfAborted(); if (Object.values(how).includes('failed')) throw new Error('not everybody answered');
  return buildWorks([...voices.values()].map((v) => v.facts), handLinks()).works.filter((w) => !barred(w)).filter((w) => !others || keysOf(w).some((k) => proved.has(k)));
}

/* ---------- those one follows ---------- */
/** How they are followed, under whatever key: from a name alone, or from a catalogue that knew them by then. */
export const followOf = async (p: Person): Promise<Followed | undefined> => { const l = await followed(); return l.find((f) => f.person.key === p.key) ?? l.find((f) => samePerson(f.person, p)); };

/* ---------- finding a name ---------- */
export interface PersonHit { person: Person; /** Another spelling: the one that was typed, else their own script's. */ other?: string; mine?: boolean }
const hitOf = (x: NameHit): PersonHit => { const id = /^(al|md):(.+)$/.exec(x.key ?? ''), names = uniqueNames([x.name, x.other]); const p: Person = { key: x.key ?? nameKey(x.name), names: names.length ? names : [x.name], ...(id?.[1] === 'al' ? { al: Number(id[2]) } : id ? { md: [id[2]] } : {}) }; return { person: p, ...(x.other ? { other: x.other } : {}), ...(x.mine ? { mine: true } : {}) }; };
const SEEN = 'people.seen'; interface Seen { p: Person; at: number; /** Everything of theirs is for adults. */ a?: 1 }
/** Their page was looked at: the first ones offered next time (in private reading it leaves nothing). */
export const sawPerson = async (p: Person, adult = false): Promise<unknown> => !isPrivate() && keep().change<Seen[]>(SEEN, (l) => [{ p: { ...p, names: p.names.slice(0, 6) }, at: Date.now(), ...(adult ? { a: 1 as const } : {}) }, ...(l ?? []).filter((x) => x.p.key !== p.key && !samePerson(x.p, p))].slice(0, 24));
export const seenPeople = async (): Promise<Person[]> => ((await keep().get<Seen[]>(SEEN)) ?? []).filter((x) => adultOn() || !x.a).map((x) => x.p);
/** People for what was typed, in any script: those looked at lately and the library's at once, then AniList's and
 *  MangaDex's, and MangaBaka's when those two have nobody of the whole name. False: none could be asked. */
export async function findPeople(typed: string, on: (hits: PersonHit[]) => void, o: { signal?: AbortSignal } = {}): Promise<boolean> {
  const ask = { signal: o.signal, adult: adultOn() }, lately = (await seenPeople()).filter((p) => !typed.trim() || p.names.some((n) => fits(typed, n) >= 0)).map((person): PersonHit => ({ person, mine: true, ...(person.names[1] ? { other: person.names[1] } : {}) })); let last: PersonHit[] = [];
  const tell = (l: readonly PersonHit[]): void => { if (o.signal?.aborted) return; const out: PersonHit[] = []; for (const h of [...lately, ...l]) if (!isNobody(h.person.names[0]) && !out.some((x) => x.person.key === h.person.key || samePerson(x.person, h.person))) out.push(h); last = out; on(out); };
  tell(namesHere('people', typed, ask).map(hitOf)); if (!typed.trim()) return true; let found: PersonHit[] = []; const ok = await namesFound('people', typed, (l) => { found = l.map(hitOf); tell(found); }, ask); if (o.signal?.aborted || last.some((h) => h.person.names.some((n) => fits(typed, n) === 0)) || latin([typed]).length === 0) return ok;
  try {
    const r = await mbFind([['staff', typed.trim()], ['limit', 20]], { signal: o.signal, quick: true }), names = uniqueNames((r?.data ?? []).flatMap((s) => [...(s.authors ?? []), ...(s.artists ?? [])]).flatMap(spelled)).filter((n) => fits(typed, n) >= 0 && fits(typed, n) < 3);
    tell([...(found.length ? found : namesHere('people', typed, ask).map(hitOf)), ...names.slice(0, 8).map((n) => ({ person: personOf(n) as Person }))]); return true;
  } catch { return ok; }
}

/* ---------- their page's address ---------- */
export function personAddress(p: AskedPerson, chip?: Chip): string {
  const names = p.names?.length ? p.names : [p.name ?? '']; const at = new URLSearchParams(); if (p.al) at.set('al', String(p.al)); if (p.md?.length) at.set('md', p.md.join(',')); for (const n of names.slice(1, 4)) at.append('n', n); if (p.of && !p.al && !p.md?.length && /^(?:al|md):/.test(p.of)) at.set('of', p.of); if (chip && chip !== 'all') at.set('as', chip); if (isSubject(p.sort)) at.set('kind', p.sort!);
  const s = at.toString(); return `/manga/person/${encodeURIComponent(names[0])}${s ? `?${s}` : ''}`;
}
export function readAddress(at: string): { person: AskedPerson & Person; chip: Chip; filters: string } {
  const [path, qs] = [at.split('?')[0], at.slice(at.split('?')[0].length + 1)]; let name = path; try { name = decodeURIComponent(path); } catch { /* as it is */ } const u = new URLSearchParams(qs); const al = Number(u.get('al')) || 0, md = (u.get('md') ?? '').split(',').filter((x) => /^[0-9a-f-]{36}$/.test(x)); const as = u.get('as') as Chip | null, of = u.get('of') ?? '', kind = u.get('kind') as NameSort | null;
  const names = uniqueNames([...spelled(name), ...u.getAll('n')]); const person: AskedPerson & Person = { key: '', names: names.length ? names : [name.trim()], ...(al ? { al } : {}), ...(md.length ? { md } : {}), ...(/^(?:al|md):/.test(of) ? { of } : {}), ...(kind && isSubject(kind) ? { sort: kind } : {}) }; person.key = keyFor(person);
  for (const k of ['al', 'md', 'n', 'of', 'as', 'kind']) u.delete(k); return { person, chip: as && CHIPS.includes(as) ? as : 'all', filters: u.toString() };
}
