// Who made it: a picture, a few words and the person's own links, from the open catalogues — AniList, MangaDex,
// MangaUpdates, MyAnimeList (through its mirror) and Wikipedia. Each is asked on its own and may be missing: what the
// others say is there as it comes. What two catalogues say is put together only when they surely mean the same person:
// the same id, or the same name and a work in common. Two people often share a name, so a name alone is enough only
// when all the catalogues together know one person of that name.
// Nothing about their private life is taken (birthday, home, blood type…), and no picture is looked for elsewhere.
import { gql, type Net } from '../anilist';
import { get as mirror } from '../anime/mirror';
import { kept, makeCatalogue, queueOf, type Catalogue } from './catalogue';
import { langMatch, langTag } from './lang';
import { mdQueue } from './mangadex';
import { joinLinks, langOf, proseOf, readAbout, readField, unborn, type PersonLink, type ReadLink } from './personText';
import { mangaPrefs, readingLangs } from './prefs';
import { normTitle, readTitle, sameAuthors, splitNames } from './titles';
import type { Lang, Work } from './types';

export type AboutFrom = 'al' | 'md' | 'mu' | 'mal' | 'wp';
/** Who is meant: a person of people.ts, or only a name. */
export interface AskedPerson { names?: readonly string[]; name?: string; al?: number; md?: string | readonly string[]; mu?: number }
export interface AboutText { lang: Lang; text: string; from: AboutFrom; url?: string }
export interface About {
  pictures: { src: string; from: AboutFrom }[];
  /** Only what somebody wrote, the best introduction first. */
  texts: AboutText[];
  links: PersonLink[];
  /** The years they publish in: from, to (null: still). */
  years?: [number, number | null];
  /** Their name as the catalogues write it, and their ids there. */
  names: string[]; ids: { al?: number; md?: string; mu?: number; mal?: number };
  /** Every catalogue has answered, or is not going to. */
  done: boolean;
}
export interface AboutOptions {
  signal?: AbortSignal;
  /** Works known to be theirs: the proof that a catalogue's person of that name is the one meant. */
  works?: readonly Pick<Work, 'ids' | 'titles'>[];
  /** Works learned while the catalogues are being asked: given to the function handed over, they count at once. (They
   *  can only help: when no catalogue knows one of them, what the name alone proves still holds.) */
  later?: (add: (works: NonNullable<AboutOptions['works']>) => void) => void;
  /** Told at every change, until `done`. */
  on?: (a: About) => void;
}

/* ---------- one catalogue's person ---------- */
interface Mark { ids: string[]; titles: string[] }
export interface Candidate {
  from: AboutFrom; id: string;
  /** The names it goes by there: its main one first. */ own: string[];
  /** Other spellings and pen names. */ also: string[];
  /** Several people under one name: the other names are its members'. */ circle?: boolean;
  works: Mark[]; picture?: string; texts: Omit<AboutText, 'from'>[]; links: ReadLink[]; years?: [number, number | null];
}
const str = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 200) : '');
const list = <T>(v: readonly T[] | null | undefined): readonly T[] => (Array.isArray(v) ? v : []);
const uniq = <T>(v: readonly T[]): T[] => [...new Set(v)];

/* names */
type Script = 'latin' | 'cjk' | 'other' | 'none';
const scriptOf = (s: string): Script => (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(s) ? 'cjk' : /[\p{Script=Latin}]/u.test(s) ? 'latin' : /\p{L}/u.test(s) ? 'other' : 'none');
const SAID = /^(?:story|art|artist|author|writer|original|illustrat\w*|script|circle|group|studio|pen ?name|real name|name|mangaka|manga|former(?:ly)?|english|romaji|kanji|japanese|korean|chinese|turkish|thai|arabic|russian|french|spanish|german|italian|portuguese|vietnamese|indonesian|polish)$/i;
/** The ways one written name spells somebody. «Oda Eiichirou (尾田栄一郎)» is two; «Hayashi (II)» and «CLAMP (Akiyama
 *  Tamayo)» are a name of their own, not Hayashi and not CLAMP. */
export function spellings(name: string): string[] {
  const n = str(name).replace(/[,،]\s*/g, ' '); if (!n || /^n\s*[/.]\s*a\.?$/i.test(n) || !splitNames(n).names.length) return [];
  const m = /^(.+?)\s*[(（]([^()（）]*)[)）]$/.exec(n); if (!m) return [n]; const [, base, inner] = m;
  if (!inner.trim() || SAID.test(inner.trim())) return [base];
  const a = scriptOf(base), b = scriptOf(inner); return a !== b && b !== 'none' ? uniq([base, ...inner.split(/[‚、/／]/).map((x) => x.trim()).filter(Boolean)]) : [`${base} ${inner}`];
}
const sameName = (a: string, b: string): boolean => spellings(a).some((x) => spellings(b).some((y) => sameAuthors([x], [y]) === 'same'));
/** Its other names are those of three people or more: a circle. */
function manyPeople(names: readonly string[]): boolean {
  const seen = new Set<string>(); let n = 0;
  for (const x of names) { const w = spellings(x)[0]?.toLowerCase().split(/[\s-]+/).filter(Boolean) ?? []; if (w.length < 2 || scriptOf(x) !== 'latin' || w.some((y) => seen.has(y))) continue; w.forEach((y) => seen.add(y)); n++; }
  return n >= 3;
}
/** 2: it goes by that name there; 1: only one of its other names; 0: somebody else. */
const nameRank = (c: Candidate, known: readonly string[]): 0 | 1 | 2 => (c.own.some((x) => known.some((y) => sameName(x, y))) ? 2 : !c.circle && c.also.some((x) => known.some((y) => sameName(x, y))) ? 1 : 0);
const han = (names: readonly string[]): string[] => names.flatMap(spellings).filter((x) => /[\u3400-\u9fff]/.test(x));
/** Written in other characters: often another person with the same sound. */
const clash = (a: readonly string[], b: readonly string[]): boolean => { const x = han(a), y = han(b); return !!x.length && !!y.length && !x.some((p) => y.some((q) => sameName(p, q))); };

/* works */
const VAGUE = new Set(['oneshot', 'untitled', 'anthology', 'illustrations', 'artbook', 'artworks', 'works', 'tanpenshu', 'shortstories', 'collection', 'doujinshi', 'original', 'manga', 'comic']);
const titleKeys = (ts: readonly (string | null | undefined)[]): string[] => uniq(ts.flatMap((x) => { const s = str(x); if (!s) return []; const b = readTitle(s).base; return [b, b.replace(/\s*\([^()]*\)\s*$/, '')].map(normTitle); })).filter((k) => k.length >= (scriptOf(k) === 'latin' ? 4 : 2) && !VAGUE.has(k));
export const markOf = (w: Pick<Work, 'ids' | 'titles'>): Mark => ({ ids: [w.ids.al ? `al:${w.ids.al}` : '', w.ids.mal ? `mal:${w.ids.mal}` : '', ...(w.ids.md ?? []).map((x) => `md:${x}`), w.ids.mu ? `mu:${w.ids.mu.toLowerCase()}` : ''].filter(Boolean), titles: titleKeys(w.titles.map((x) => x.text)) });
/** How many works two lists share: by a catalogue's own word, and by their titles. */
function shared(a: readonly Mark[], b: readonly Mark[]): { ids: number; all: number } {
  const ids = new Set(b.flatMap((m) => m.ids)), titles = new Set(b.flatMap((m) => m.titles)); let i = 0, n = 0;
  for (const m of a) { const x = m.ids.some((k) => ids.has(k)); if (x) i++; if (x || m.titles.some((k) => titles.has(k))) n++; } return { ids: i, all: n };
}

/* ---------- who is who ---------- */
export type Answers = Partial<Record<AboutFrom, readonly Candidate[]>>;
const FROMS: readonly AboutFrom[] = ['al', 'mal', 'wp', 'mu', 'md'];
const idOf = (p: AskedPerson, from: AboutFrom): string[] => (from === 'al' && p.al ? [String(p.al)] : from === 'mu' && p.mu ? [String(p.mu)] : from === 'md' && p.md ? (typeof p.md === 'string' ? [p.md] : [...p.md]) : []);
const namesOf = (p: AskedPerson): string[] => uniq([...(p.names ?? []), ...(p.name ? [p.name] : [])].map(str).filter((n) => spellings(n).length)).slice(0, 12);

/** Of what the catalogues answered, the entries that are the person meant: one of each at most. `all`: nobody else will
 *  answer — until then a bare name proves nothing. */
export function whoIsIt(p: AskedPerson, answers: Answers, works: readonly Mark[] = [], all = true): Candidate[] {
  const sure = new Map<AboutFrom, Candidate>(); const names = namesOf(p);
  for (const f of FROMS) { const ids = idOf(p, f); const hit = ids.length ? (answers[f] ?? []).find((c) => ids.includes(c.id)) : undefined; if (hit) sure.set(f, hit); }
  const spread = (): void => {
    for (let more = true; more;) {
      more = false;
      for (const f of FROMS) {
        if (sure.has(f) || idOf(p, f).length) continue; const got = [...sure.values()]; const known = [...names, ...got.flatMap((c) => c.own)]; const theirs = [...works, ...got.flatMap((c) => c.works)]; if (!theirs.length) return;
        const fit = (answers[f] ?? []).flatMap((c) => {
          const rank = nameRank(c, known); if (!rank) return []; const n = shared(c.works, theirs);
          // (Only another name of theirs, or the name in other characters: one title alike may be chance.)
          const weak = rank === 1 || clash(c.own, [...names, ...got.flatMap((x) => x.own)]); return n.ids > 0 || n.all >= (weak ? 2 : 1) ? [{ c, rank, n: n.all }] : [];
        }).sort((a, b) => b.rank - a.rank || b.n - a.n);
        if (fit.length && !(fit[1] && fit[1].rank === fit[0].rank && fit[1].n === fit[0].n)) { sure.set(f, fit[0].c); more = true; }
      }
    }
  };
  spread();
  if (sure.size || !all || works.length || FROMS.some((f) => idOf(p, f).length)) return FROMS.flatMap((f) => sure.get(f) ?? []);
  // Only a name: the people who go by it, those with a work in common being one.
  const left = FROMS.flatMap((f) => (answers[f] ?? []).filter((c) => c.works.some((m) => m.titles.length) && nameRank(c, names) === 2)); const groups: Candidate[][] = [];
  for (const c of left) { const near = groups.filter((g) => g.some((x) => x.from !== c.from && shared(c.works, x.works).all > 0)); const one = [c, ...near.flat()]; for (const g of near) groups.splice(groups.indexOf(g), 1); groups.push(one); }
  if (groups.length !== 1) return [];
  return FROMS.flatMap((f) => { const xs = groups[0].filter((c) => c.from === f).map((c) => ({ c, n: shared(c.works, groups[0].filter((x) => x.from !== f).flatMap((x) => x.works)).all })).sort((a, b) => b.n - a.n); return xs.length && !(xs[1] && xs[1].n === xs[0].n) ? [xs[0].c] : []; });
}

/** What those entries say, put together. `langs`: the languages read, the first one first. */
export function aboutOf(sure: readonly Candidate[], o: { langs?: readonly Lang[]; adult?: boolean; done?: boolean } = {}): About {
  const of = (f: AboutFrom): Candidate | undefined => sure.find((c) => c.from === f); const num = (f: AboutFrom): number | undefined => { const c = of(f); return c ? Number(c.id) : undefined; };
  const bonus: Record<AboutFrom, number> = { wp: .5, md: .2, al: .2, mal: .1, mu: 0 }; const texts = sure.flatMap((c) => c.texts.map((x) => ({ ...x, from: c.from, n: proseOf(x.text) + bonus[c.from] }))).sort((a, b) => b.n - a.n);
  const years = of('al')?.years; const ids = { al: num('al'), md: of('md')?.id, mu: num('mu'), mal: num('mal') }; for (const k of Object.keys(ids) as (keyof typeof ids)[]) if (ids[k] === undefined) delete ids[k];
  return {
    pictures: sure.flatMap((c) => (c.picture ? [{ src: c.picture, from: c.from }] : [])), texts: texts.filter((x, i) => texts.findIndex((y) => y.text === x.text) === i).map(({ n: _, ...x }) => x),
    links: joinLinks([...sure].sort((a, b) => 'md al mu mal wp'.indexOf(a.from) - 'md al mu mal wp'.indexOf(b.from)).flatMap((c) => c.links), { langs: o.langs, adult: o.adult }),
    ...(years ? { years } : {}), names: uniq(sure.flatMap((c) => c.own.flatMap(spellings))).filter((x, i, all) => all.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i), ids, done: o.done ?? true,
  };
}

/* ---------- what each catalogue answers, read ---------- */
/** A picture's address, unless it is the one everybody without a picture has. */
const pic = (v: unknown): string | undefined => { const s = typeof v === 'string' ? v.trim() : ''; return /^https:\/\/[^\s"'<>]{5,600}$/.test(s) && !/\/(?:default|questionmark\w*|na|no[_-]?image|apple-touch-icon)\.\w+$/i.test(s) ? s : undefined; };
const written = (raw: unknown, lang?: Lang, url?: string): { texts: Candidate['texts']; links: ReadLink[] } => { const r = readAbout(raw); return { links: r.links, texts: r.text ? [{ lang: lang ?? langOf(r.text), text: r.text, ...(url ? { url } : {}) }] : [] }; };
const thisYear = (): number => new Date().getFullYear();

export interface AlStaff { id: number; name?: { full?: string | null; native?: string | null; alternative?: (string | null)[] | null } | null; image?: { large?: string | null } | null; description?: string | null; yearsActive?: (number | null)[] | null; staffMedia?: { nodes?: ({ id: number; idMal?: number | null; title?: { romaji?: string | null; english?: string | null; native?: string | null } | null } | null)[] | null } | null }
export function fromAl(s: AlStaff): Candidate {
  const own = uniq([str(s.name?.full), str(s.name?.native)].filter(Boolean)), also = list(s.name?.alternative).map(str).filter(Boolean);
  const ys = list(s.yearsActive).filter((y): y is number => typeof y === 'number' && y > 1880 && y <= thisYear() + 1); const w = written(s.description);
  return { from: 'al', id: String(s.id), own, also, ...(manyPeople(also) ? { circle: true } : {}), works: list(s.staffMedia?.nodes).filter((n): n is NonNullable<typeof n> => !!n?.id).map((n) => ({ ids: [`al:${n.id}`, ...(n.idMal ? [`mal:${n.idMal}`] : [])], titles: titleKeys([n.title?.romaji, n.title?.english, n.title?.native]) })), picture: pic(s.image?.large), ...w, ...(ys.length ? { years: [ys[0], ys[1] && ys[1] >= ys[0] ? ys[1] : null] as [number, number | null] } : {}) };
}

const MD_FIELDS = ['twitter', 'pixiv', 'fanBox', 'booth', 'skeb', 'fantia', 'melonBook', 'namicomi', 'nicoVideo', 'tumblr', 'youtube', 'weibo', 'naver', 'website'] as const;
export interface MdAuthor { id: string; attributes?: Record<string, unknown> | null; relationships?: { id: string; type: string; attributes?: { title?: Record<string, string> | null; altTitles?: Record<string, string>[] | null; links?: Record<string, string> | null } | null }[] | null }
export function fromMd(a: MdAuthor): Candidate {
  const at = a.attributes ?? {}; const bio = at.biography && typeof at.biography === 'object' && !Array.isArray(at.biography) ? Object.entries(at.biography as Record<string, unknown>) : [];
  const native = bio.map(([, x]) => /name in (?:native|original) language[\s:*_]*([^\n*_]{1,80})/i.exec(typeof x === 'string' ? x : '')?.[1]?.trim()).find(Boolean); const read = bio.map(([l, x]) => written(x, langTag(l)));
  return {
    from: 'md', id: a.id, own: uniq([str(at.name), str(native)].filter(Boolean)), also: [], texts: read.flatMap((r) => r.texts), links: [...MD_FIELDS.flatMap((f) => readField(f, at[f])), ...read.flatMap((r) => r.links)], picture: pic(at.imageUrl),
    works: list(a.relationships).filter((r) => r?.type === 'manga').map((r) => { const l = r.attributes?.links ?? {}; return { ids: [`md:${r.id}`, l.al ? `al:${l.al}` : '', l.mal ? `mal:${l.mal}` : '', l.mu ? `mu:${String(l.mu).toLowerCase()}` : ''].filter(Boolean), titles: titleKeys([...Object.values(r.attributes?.title ?? {}), ...list(r.attributes?.altTitles).flatMap((x) => Object.values(x ?? {}))]) }; }),
  };
}

export interface MuAuthor { id: number; name?: string | null; actualname?: string | null; associated?: ({ name?: string | null } | null)[] | null; image?: { url?: { original?: string | null } | null } | null; social?: { officialsite?: string | null; facebook?: string | null; twitter?: string | null } | null; comments?: string | null }
export interface MuSeries { series_list?: ({ title?: string | null; series_id?: number | null } | null)[] | null }
export function fromMu(a: MuAuthor, s: MuSeries | null): Candidate {
  const w = written(a.comments); const also = list(a.associated).map((x) => str(x?.name)).filter(Boolean);
  return { from: 'mu', id: String(a.id), own: uniq([str(a.name), str(a.actualname)].filter((x) => x && x !== 'N/A')), also, ...(manyPeople(also) ? { circle: true } : {}), picture: pic(a.image?.url?.original), texts: w.texts, links: [...readField('website', a.social?.officialsite), ...readField('twitter', a.social?.twitter), ...readField('facebook', a.social?.facebook), ...w.links],
    works: list(s?.series_list).filter((x): x is NonNullable<typeof x> => !!x).slice(0, 80).map((x) => ({ ids: x.series_id ? [`mu:${x.series_id.toString(36)}`] : [], titles: titleKeys([x.title]) })) };
}

export interface MalPerson { mal_id: number; name?: string | null; given_name?: string | null; family_name?: string | null; alternate_names?: (string | null)[] | null; website_url?: string | null; images?: { jpg?: { image_url?: string | null } | null } | null; about?: string | null; manga?: ({ manga?: { mal_id?: number; title?: string | null } | null } | null)[] | null }
export function fromMal(p: MalPerson): Candidate {
  const w = written(p.about); const [f, g] = [str(p.family_name), str(p.given_name)];
  return { from: 'mal', id: String(p.mal_id), own: uniq([str(p.name), f && g ? `${f}${scriptOf(f) === 'latin' ? ' ' : ''}${g}` : ''].filter(Boolean)), also: list(p.alternate_names).map(str).filter(Boolean), picture: pic(p.images?.jpg?.image_url), texts: w.texts, links: [...readField('website', p.website_url), ...w.links],
    works: list(p.manga).flatMap((m) => (m?.manga?.mal_id ? [{ ids: [`mal:${m.manga.mal_id}`], titles: titleKeys([m.manga.title]) }] : [])).slice(0, 80) };
}

export interface WikiPage { title?: string; index?: number; missing?: boolean | string; extract?: string; thumbnail?: { source?: string } | null; langlinks?: { lang?: string; title?: string; '*'?: string }[] | null; pageprops?: Record<string, unknown> | null }
/** An article, when it is this person's: its title is a name of theirs and its first lines name a work of theirs. */
export function fromWiki(lang: string, pages: readonly WikiPage[], names: readonly string[], works: readonly Mark[], sure = false): Candidate | null {
  for (const p of [...pages].sort((a, b) => (a.index ?? 0) - (b.index ?? 0))) {
    const title = str(p.title), intro = typeof p.extract === 'string' ? p.extract.replace(/\r/g, '').replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\( ?[;,]? ?\)/g, '').trim() : ''; if (!title || !intro || p.missing !== undefined || (p.pageprops && 'disambiguation' in p.pageprops)) continue;
    const bare = title.replace(/\s*[(（][^()（）]*[)）]$/, ''); const said = normTitle(intro);
    const told = works.flatMap((w) => w.titles).filter((k) => k.length >= (scriptOf(k) === 'latin' ? 5 : 3) && said.includes(k)); if (!sure && !(told.length && names.some((n) => sameName(n, bare)))) continue;
    // (The brackets behind the name hold the date of birth and the name as it is written, which stands under the name already.)
    const paras = unborn(intro.replace(/^([^.。\n]{1,120}?)\s*[(（](?=[^\n]{0,200}?\d{4})(?:[^()（）\n]|[(（][^()（）\n]*[)）]){1,400}[)）](?:\s*[(（](?=[^\n]{0,200}?\d{4})(?:[^()（）\n]|[(（][^()（）\n]*[)）]){1,400}[)）]){0,2}/, '$1')).split(/\n+/).map((x) => x.trim()).filter(Boolean); if (!paras.length) continue; const text = paras[0].length < 160 && paras[1] ? `${paras[0]}\n${paras[1]}` : paras[0]; const url = `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
    return { from: 'wp', id: `${lang}:${title}`, own: [bare], also: [], works: told.length ? [{ ids: [], titles: uniq(told) }] : [], texts: [{ lang: langTag(lang), text, url }], links: [{ kind: 'wikipedia', label: 'Wikipedia', url, same: `wikipedia|${lang}`, lang }], picture: pic(p.thumbnail?.source) };
  }
  return null;
}

/* ---------- asking ---------- */
const MOST_WORKS = 60; const DAYS = 30; const HOUR = 3_600_000; const PATIENCE = 20_000;
const mdex = makeCatalogue('MangaDex', 'https://api.mangadex.org', mdQueue);
const updates = makeCatalogue('MangaUpdates', 'https://api.mangaupdates.com/v1', queueOf('MangaUpdates', 60, 3, 1));
const wikiQueue = queueOf('Wikipedia', 30, 2, 1); const wikis = new Map<string, Catalogue>();
const wikiAt = (lang: string): Catalogue => { let c = wikis.get(lang); if (!c) wikis.set(lang, (c = makeCatalogue('Wikipedia', `https://${lang}.wikipedia.org/w`, wikiQueue))); return c; };
/** One that refused or is not there is left alone for a while. */
const rest = new Map<AboutFrom, number>(); const REST: Partial<Record<AboutFrom, number>> = { wp: HOUR, mal: HOUR / 4 };

/** «Eiichiro» is «Eiichirou» in AniList, whose search does not know they are one. */
const long = (n: string): string => n.replace(/ō/g, 'ou').replace(/ū/g, 'uu').replace(/\p{L}+/gu, (w) => (/^(?:sato|ito|kato|goto|saito|endo|kondo|ando|muto|kudo|naito|shindo|hondo|oto|eto)$/i.test(w) || /[a-z]{2}(?:ro|zo)$/i.test(w) ? `${w}${w === w.toUpperCase() ? 'U' : 'u'}` : /^yu(?!u)(?=[kjsthm])/i.test(w) ? `${w.slice(0, 2)}u${w.slice(2)}` : w));
const STAFF = 'fragment S on Staff { id name { full native alternative } image { large } description(asHtml: false) yearsActive staffMedia(type: MANGA, perPage: 25, sort: POPULARITY_DESC) { nodes { id idMal title { romaji english native } } } }';
/** What is looked for: names not alike, one of each script first. */
function wordsFor(names: readonly string[], most: number): string[] {
  const all = uniq(names.flatMap(spellings)); const latin = all.filter((x) => scriptOf(x) === 'latin'), native = all.filter((x) => scriptOf(x) === 'cjk'); const first = latin[0] ? [latin[0], native[0], long(latin[0])] : [native[0], native[1]];
  return uniq([...first, ...all].filter((x): x is string => !!x)).slice(0, most);
}
const about = (cs: readonly Candidate[], names: readonly string[]): Candidate[] | null => { const xs = cs.filter((c) => nameRank(c, names) > 0).slice(0, 6); return xs.length ? xs : null; };

async function askAl(p: AskedPerson, names: readonly string[], work: number | undefined, net: Net): Promise<readonly Candidate[]> {
  if (p.al) { const id = p.al; return await kept(`pa1:al:${id}`, DAYS, async () => { const s = (await gql<{ Staff?: AlStaff | null }>(`query ($i: Int) { Staff(id: $i) { ...S } } ${STAFF}`, { i: id }, false, false, net)).Staff; return s ? [fromAl(s)] : null; }) ?? []; }
  const ws = wordsFor(names, 3); if (!ws.length) return [];
  return await kept(`pa1:al:${work ?? ''}:${ws.map(normTitle).join('|')}`, DAYS, async () => {
    const v: Record<string, unknown> = {}; ws.forEach((w, i) => { v[`q${i}`] = w; }); if (work) v.w = work;
    const r = await gql<Record<string, { staff?: AlStaff[] | { nodes?: AlStaff[] | null } | null } | null>>(`query (${ws.map((_, i) => `$q${i}: String`).join(', ')}${work ? ', $w: Int' : ''}) { ${ws.map((_, i) => `s${i}: Page(perPage: 5) { staff(search: $q${i}) { ...S } }`).join(' ')}${work ? ' w: Media(id: $w, type: MANGA) { staff(perPage: 10, sort: RELEVANCE) { nodes { ...S } } }' : ''} } ${STAFF}`, v, false, false, net);
    const seen = new Map<number, AlStaff>(); for (const x of Object.values(r)) for (const s of Array.isArray(x?.staff) ? x.staff : list(x?.staff?.nodes)) if (s?.id) seen.set(s.id, s); return about([...seen.values()].map(fromAl), names);
  }) ?? [];
}
async function askMd(p: AskedPerson, names: readonly string[], net: Net): Promise<readonly Candidate[]> {
  const ids = idOf(p, 'md').filter((x) => /^[0-9a-f-]{36}$/.test(x)); const has = [['includes[]', 'manga']] as const;
  if (ids.length) return (await Promise.all(ids.slice(0, 2).map((id) => kept(`pa1:md:${id}`, DAYS, async () => { const a = (await mdex.get<{ data?: MdAuthor | null }>(`/author/${id}`, has, net))?.data; return a?.id ? fromMd(a) : null; })))).filter((x): x is Candidate => !!x);
  const w = wordsFor(names, 1)[0]; if (!w) return [];
  return await kept(`pa1:md:${normTitle(w)}`, DAYS, async () => about(list((await mdex.get<{ data?: MdAuthor[] | null }>('/author', [['name', w], ['limit', 10], ...has], net))?.data).filter((a) => a?.id).map(fromMd), names)) ?? [];
}
async function askMu(p: AskedPerson, names: readonly string[], net: Net): Promise<readonly Candidate[]> {
  const whole = (id: number): Promise<Candidate | null> => kept(`pa1:mu:${id}`, DAYS, async () => { const [a, s] = await Promise.all([updates.get<MuAuthor>(`/authors/${id}`, [], net), updates.get<MuSeries>(`/authors/${id}/series`, [], net, undefined, { orderby: 'year' })]); return a?.id ? fromMu(a, s) : null; });
  const w = p.mu ? '' : wordsFor(names, 1)[0]; if (!p.mu && !w) return [];
  const ids = p.mu ? [p.mu] : await kept(`pa1:mu:${normTitle(w!)}`, DAYS, async () => {
    const r = await updates.get<{ results?: ({ hit_name?: string | null; record?: { id?: number; name?: string | null } | null } | null)[] | null }>('/authors/search', [], net, undefined, { search: w, perpage: 10 });
    const hits = list(r?.results).filter((x) => x?.record?.id).map((x) => ({ id: x!.record!.id!, main: names.some((n) => sameName(n, str(x!.record!.name))), hit: names.some((n) => sameName(n, str(x!.hit_name))) })).filter((x) => x.main || x.hit).sort((a, b) => Number(b.main) - Number(a.main)); return hits.length ? uniq(hits.map((x) => x.id)).slice(0, 3) : null;
  }) ?? [];
  return (await Promise.all(ids.map(whole))).filter((x): x is Candidate => !!x);
}
async function askMal(names: readonly string[], net: Net): Promise<readonly Candidate[]> {
  const w = wordsFor(names, 1)[0]; if (!w) return [];
  return await kept(`pa1:mal:${normTitle(w)}`, DAYS, async () => {
    const found = list((await mirror<{ data?: MalPerson[] | null }>(`/people?limit=8&q=${encodeURIComponent(w)}`, { signal: net.signal, prio: 1 }))?.data).filter((x) => x?.mal_id && nameRank(fromMal(x), names) > 0).slice(0, 2);
    const whole = await Promise.all(found.map(async (x) => (await mirror<{ data?: MalPerson | null }>(`/people/${x.mal_id}/full`, { signal: net.signal, prio: 1 }))?.data)); return about(whole.filter((x): x is MalPerson => !!x?.mal_id).map(fromMal), names);
  }) ?? [];
}
/** Wikipedia in the reader's language when it has the person, else in English. (At most three requests, one at a time.) */
async function askWiki(sure: readonly Candidate[], names: readonly string[], works: readonly Mark[], langs: readonly Lang[], net: Net): Promise<readonly Candidate[]> {
  const first = (langs[0] ?? 'en').split('-')[0]; const all = uniq([...sure.flatMap((c) => c.own), ...names].flatMap(spellings)); const theirs = [...works, ...sure.flatMap((c) => c.works)]; if (!theirs.length) return [];
  // («ODA Eiichiro», family name first, is «Eiichiro Oda» there.)
  const latin = uniq(all.filter((x) => scriptOf(x) === 'latin').map((x) => { const w = x.split(' '); return w.length === 2 && w[0].length > 1 && w[0] === w[0].toUpperCase() && w[1] !== w[1].toUpperCase() ? `${w[1]} ${w[0][0]}${w[0].slice(1).toLowerCase()}` : x; })).slice(0, 3), native = all.filter((x) => scriptOf(x) === 'cjk').slice(0, 2); if (!latin.length && !native.length) return [];
  return await kept(`pa1:wp:${first}:${normTitle((latin[0] ?? '') + (native[0] ?? ''))}:${theirs[0].ids[0] ?? theirs[0].titles[0] ?? ''}`, DAYS, async () => {
    const ask = async (lang: string, by: readonly (readonly [string, string | number])[]): Promise<WikiPage[]> => { const r = await wikiAt(lang).get<{ query?: { pages?: WikiPage[] | Record<string, WikiPage> | null } | null }>('/api.php', [['action', 'query'], ['format', 'json'], ['formatversion', 2], ['origin', '*'], ['redirects', 1], ['prop', 'extracts|pageimages|pageprops|langlinks'], ['exintro', 1], ['explaintext', 1], ['exlimit', 4], ['piprop', 'thumbnail'], ['pithumbsize', 400], ['ppprop', 'disambiguation'], ['lllimit', 20], ['lllang', first], ...by], net); return Object.values(r?.query?.pages ?? {}); };
    const search = (ns: readonly string[]) => [['generator', 'search'], ['gsrlimit', 4], ['gsrsearch', ns.map((n) => `"${n.replace(/"/g, '')}"`).join(' OR ')]] as const;
    if (/^(?:ja|ko|zh)$/.test(first) && native.length) { const c = fromWiki(first, await ask(first, search(native)), all, theirs); if (c) return [c]; }
    if (!latin.length) return null; const pages = await ask('en', search(latin)); const en = fromWiki('en', pages, all, theirs); if (!en || first === 'en') return en ? [en] : null;
    const there = pages.find((x) => `en:${x.title}` === en.id)?.langlinks?.find((x) => x.lang === first); const title = there?.title ?? there?.['*']; const own = title ? fromWiki(first, await ask(first, [['titles', title]]), all, theirs, true) : null;
    // (One entry with both texts: they are of one article.)
    return [own ? { ...own, texts: [...own.texts, ...en.texts], links: [...own.links, ...en.links], picture: en.picture ?? own.picture, own: uniq([...own.own, ...en.own]), works: en.works } : en];
  }) ?? [];
}

const blank = (done: boolean): About => ({ pictures: [], texts: [], links: [], names: [], ids: {}, done });
/** A person's pictures, texts and links. `on` is told as the catalogues answer; the promise is kept when all have, and
 *  never broken: one that cannot be reached only leaves out what it knows. Answers are kept for 30 days. */
export async function personAbout(p: AskedPerson, o: AboutOptions = {}): Promise<About> {
  const names = namesOf(p); const works = list(o.works).slice(0, MOST_WORKS).map(markOf); let extra: Mark[] = [], over = false; const byId = !!(p.al || p.md || p.mu); if (!names.length && !byId) { const a = blank(true); o.on?.(a); return a; }
  const net: Net = { signal: o.signal, quick: true, prio: 1 }; const answers: Partial<Record<AboutFrom, Candidate[]>> = {}; const missing = new Set<AboutFrom>(); const langs = readingLangs(); const adult = mangaPrefs().adult; let told = '', last = blank(false);
  const sure = (all: boolean): Candidate[] => { const got = whoIsIt(p, answers, [...works, ...extra], all); return got.length || !extra.length ? got : whoIsIt(p, answers, works, all); };
  const tell = (done: boolean, all = done): void => { last = aboutOf(sure(all), { langs, adult, done }); const s = JSON.stringify(last); if (s === told || o.signal?.aborted) return; told = s; try { o.on?.(last); } catch { /* a listener's fault */ } };
  o.later?.((more) => { if (over || o.signal?.aborted) return; extra = more.slice(0, MOST_WORKS).map(markOf); tell(last.done); });
  const ask = async (from: AboutFrom, run: () => Promise<readonly Candidate[]>): Promise<void> => {
    if (o.signal?.aborted || (rest.get(from) ?? 0) > Date.now()) { missing.add(from); return; }
    const work = run().then((got) => { const had = answers[from] ?? []; answers[from] = [...had, ...got.filter((c) => !had.some((x) => x.id === c.id))]; if (got.length) tell(last.done); }, () => { missing.add(from); if (REST[from] && !o.signal?.aborted) rest.set(from, Date.now() + REST[from]!); });
    // (One that takes long is not waited for: what it says is still told when it comes.)
    let timer: ReturnType<typeof setTimeout> | undefined; await Promise.race([work, new Promise<void>((r) => { timer = setTimeout(r, PATIENCE); })]); clearTimeout(timer);
  };
  const al = list(o.works).find((w) => w.ids.al)?.ids.al; const slow = ask('mal', () => askMal(names, net));
  await Promise.all([ask('al', () => askAl(p, names, al, net)), ask('md', () => askMd(p, names, net)), ask('mu', () => askMu(p, names, net))]);
  // (One knew them and another did not: asked once more under the names the first one writes.)
  const again = (): Promise<unknown> => {
    const got = sure(false); if (!got.length) return Promise.resolve(); const learned = uniq([...got.flatMap((c) => c.own), ...names]); if (learned.length <= names.length) return Promise.resolve(); const no = (f: AboutFrom): boolean => !got.some((c) => c.from === f) && !missing.has(f) && !idOf(p, f).length; const fresh = learned.filter((n) => !names.includes(n)); const all = [...fresh, ...names];
    return Promise.all([no('al') && ask('al', () => askAl(p, all, undefined, net)), no('md') && ask('md', () => askMd(p, all, net)), no('mu') && ask('mu', () => askMu(p, all, net))]);
  };
  await again(); const known = sure(false); const wiki = known.length ? ask('wp', () => askWiki(known, names, [...works, ...extra], langs, net)) : null; await Promise.all([slow, wiki]);
  // (Only the name was given: whoever it is, is known now that all have answered.)
  if (!wiki) { await again(); const got = sure(true); if (got.length) { tell(false, true); await ask('wp', () => askWiki(got, names, [...works, ...extra], langs, net)); } }
  over = true; tell(true); return last;
}
/** The text to begin with, of those in the language that fits best. */
export const textIn = (texts: readonly AboutText[], lang: Lang): AboutText | undefined => texts.find((x) => langMatch(x.lang, lang) === 2) ?? texts.find((x) => langMatch(x.lang, lang) === 1);
