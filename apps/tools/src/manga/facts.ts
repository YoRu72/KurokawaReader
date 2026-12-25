// What each catalogue and each source says of a manga, in one shape. The works are made of these (works.ts), so whatever
// is to be known of a work — above all whether it is for adults — has to be read here, from every one of them.
import { fold } from '../util/arNorm';
import type { EngineManga, EngineSource } from './engine';
import { guessLang, langTag, UNKNOWN } from './lang';
import { cleanSynopsis } from './synopsis';
import { adultGenres, forAdults, higher, olderOf, ratingOfWords, sourceRating, tagIds, youngInText, youngNamed, youngOf } from './rated';
import { idsInCover, readAside } from './proofs';
import { nameKeys, normTitle, readTitle, sameAuthors, splitNames } from './titles';
import type { EditionId, Lang, Rating, Synopsis, Work, WorkFacts, WorkRelation, WorkTitle, Young } from './types';

const num = (v: unknown): number | undefined => { const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+(?:\.\d+)?$/.test(v.trim()) ? Number(v) : NaN; return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined; };
const id = (v: unknown): number | undefined => num(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : undefined);
/** The set values only, so that two answers can be compared and stored small. */
export const tidy = <T extends object>(o: T): T => { for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined || o[k] === null || (Array.isArray(o[k]) && !(o[k] as unknown[]).length && !['titles', 'authors', 'synopses'].includes(k as string))) delete o[k]; return o; };
function titles(list: (WorkTitle | null | undefined)[]): WorkTitle[] {
  const seen = new Set<string>(); const out: WorkTitle[] = [];
  for (const t of list) { const text = t?.text?.replace(/\s+/g, ' ').trim(); if (!t || !text) continue; const k = `${text.toLowerCase()}|${t.kind === 'main' ? t.lang ?? '' : ''}`; if (seen.has(k) || (t.kind === 'alt' && out.some((o) => o.text.toLowerCase() === text.toLowerCase()))) continue; seen.add(k); out.push({ ...t, text }); }
  return out;
}
const tagged = (text: string | null | undefined, lang: Lang, kind: WorkTitle['kind'], from: string): WorkTitle | null => (text ? { text, ...(lang !== UNKNOWN ? { lang } : {}), kind, from } : null);
const people = (names: (string | null | undefined)[]): { names: string[]; alt: string[] } => { const x = names.map((n) => splitNames(n ?? undefined)); return { names: [...new Set(x.flatMap((p) => p.names))], alt: [...new Set(x.flatMap((p) => p.alt))] }; };
/** Who drew it, where that is another than who wrote it. */
const apartFrom = (artists: string | (string | null | undefined)[] | null | undefined, authors: string | (string | null | undefined)[] | null | undefined): string[] | undefined => { const d = people([artists ?? []].flat()).names, w = people([authors ?? []].flat()).names; return d.length && w.length && !d.some((x) => w.some((y) => nameKeys(x).some((k) => nameKeys(y).includes(k)))) ? d : undefined; };
const synopsis = (raw: string | null | undefined, lang: Lang, from: string): Synopsis[] => { const text = cleanSynopsis(raw); return text ? [{ lang, text, from }] : []; };

/** A day as every voice gives it here: '2000-11-30', '2000-11', or nothing (a year alone is `year`). */
export function dayOf(y: unknown, m?: unknown, d?: unknown): string | undefined {
  // (As written: «2000-11-30 (…)», «2001年4月». «2008年11月号» and «1973年48号» name an issue, not a day.)
  if (typeof y === 'string' && m === undefined) { const x = /(\d{4})(?:\s*[-/.]\s*(\d{1,2})(?:\s*[-/.]\s*(\d{1,2}))?(?!\d)|\s*年\s*(\d{1,2})\s*月(?!\s*[号號])(?:\s*(\d{1,2})\s*日)?)/.exec(y); return x ? dayOf(Number(x[1]), Number(x[2] ?? x[4]), Number(x[3] ?? x[5])) : undefined; }
  const [a, b, c] = [Number(y), Number(m), Number(d)]; if (!(a > 1860 && a < 2100) || !(b >= 1 && b <= 12)) return undefined; const two = (n: number): string => String(n).padStart(2, '0'); return `${a}-${two(b)}${c >= 1 && c <= 31 ? `-${two(c)}` : ''}`;
}

/* ---------- for adults? ---------- */
const rated = (r: unknown): Rating | undefined => (r === 'pornographic' ? 'explicit' : r === 'erotica' || r === 'suggestive' || r === 'safe' ? r : undefined);
const said = (r: Rating | undefined): boolean | undefined => (r ? forAdults(r) : undefined);
/** (Read here, from every name and tag there is: a work keeps only some of them.) */
const young = (f: WorkFacts, words: readonly string[]): Young | undefined => olderOf(youngOf(words), youngNamed([...f.titles.map((t) => t.text), ...(f.ref?.title ? [f.ref.title] : []), ...(f.about ?? [])], words)) ?? (f.synopses.some((s) => youngInText(s.text)) ? 'cast' : undefined);
export const marked = (f: WorkFacts, words: readonly string[]): WorkFacts => tidy<WorkFacts>({ ...f, tags: tagIds(words), young: young(f, words) });

/* ---------- AniList (type MANGA) ---------- */
interface AlName { full?: string | null; native?: string | null; alternative?: (string | null)[] | null }
interface AlDay { year?: number | null; month?: number | null; day?: number | null }
export interface AlMedia {
  id: number; idMal?: number | null; title: { romaji?: string | null; english?: string | null; native?: string | null }; synonyms?: string[] | null; coverImage?: { large?: string | null; extraLarge?: string | null } | null; bannerImage?: string | null;
  format?: string | null; status?: string | null; chapters?: number | null; volumes?: number | null; countryOfOrigin?: string | null; startDate?: AlDay | null; endDate?: AlDay | null; genres?: string[] | null; averageScore?: number | null; popularity?: number | null;
  isAdult?: boolean | null; tags?: ({ name: string; rank?: number | null } | null)[] | null; description?: string | null; staff?: { edges?: { role?: string | null; node?: { name?: AlName | null } | null }[] | null } | null;
  relations?: { edges?: { relationType?: string | null; node?: { id: number; type?: string | null; format?: string | null; isAdult?: boolean | null; genres?: string[] | null; title?: { userPreferred?: string | null; romaji?: string | null } | null; coverImage?: { large?: string | null } | null } | null }[] | null } | null;
}
const ORIGIN: Record<string, string> = { JP: 'ja', KR: 'ko', CN: 'zh', TW: 'zh', HK: 'zh' };
const AL_STATUS: Record<string, Work['status']> = { RELEASING: 'ongoing', FINISHED: 'finished', HIATUS: 'hiatus', CANCELLED: 'cancelled', NOT_YET_RELEASED: 'upcoming' };
const alFormat = (f: string | null | undefined): Work['format'] | undefined => (f === 'NOVEL' ? 'novel' : f === 'ONE_SHOT' ? 'oneshot' : f === 'MANGA' ? 'manga' : undefined);
/** (Of two equal ones the English is kept: else «Dr. STONE» has no English name, and one of its by-names is shown.) */
const sameText = (a?: string | null, b?: string | null): boolean => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
export function alFacts(m: AlMedia): WorkFacts {
  const origin = m.countryOfOrigin ? ORIGIN[m.countryOfOrigin] ?? undefined : undefined; const latin = origin ? `${origin}-Latn` : UNKNOWN;
  const makers = (m.staff?.edges ?? []).filter((e) => /\b(?:story|art|original|illustration)\b/i.test(e.role ?? '') && !/translat|letter|assist|edit|touch|design/i.test(e.role ?? '')).map((e) => e.node?.name).filter((n): n is AlName => !!n);
  const drew = (role: RegExp): (string | null | undefined)[] => (m.staff?.edges ?? []).filter((e) => role.test(e?.role ?? '') && !/translat|letter|assist|edit|touch|design/i.test(e?.role ?? '')).map((e) => e?.node?.name?.full);
  const relations: WorkRelation[] = (m.relations?.edges ?? []).flatMap((e) => { const n = e.node; if (!n) return []; const f = alFormat(n.format); return [tidy({ relation: (e.relationType ?? 'OTHER').toLowerCase(), key: n.type === 'ANIME' ? `anime:${n.id}` : `al:${n.id}`, title: n.title?.userPreferred ?? n.title?.romaji ?? '', format: n.type === 'ANIME' ? undefined : f, cover: n.coverImage?.large ?? undefined, adult: n.isAdult === true || adultGenres(n.genres ?? undefined) || undefined, young: youngOf([...(n.genres ?? []), n.title?.romaji ?? '', n.title?.userPreferred ?? '']) })]; });
  // (It says «for adults» or not; how much so is in its genres and tags. What is only a trace of a tag is no tag.)
  const words = [...(m.genres ?? []), ...(m.tags ?? []).filter((t) => (t?.rank ?? 0) >= 18).map((t) => t!.name)], level = ratingOfWords(words); const rating: Rating | undefined = m.isAdult === true ? higher(level, 'erotica') : m.isAdult === false ? (level ? 'suggestive' : 'safe') : level;
  return marked({
    from: 'al', at: `al:${m.id}`, ids: tidy({ al: m.id, mal: id(m.idMal) }), full: !!m.staff,
    titles: titles([...(sameText(m.title.romaji, m.title.english) ? [tagged(m.title.english, 'en', 'main', 'al')] : []), tagged(m.title.romaji, latin, 'main', 'al'), tagged(m.title.english, 'en', 'main', 'al'), tagged(m.title.native, origin ?? UNKNOWN, 'main', 'al'), ...(m.synonyms ?? []).map((s) => tagged(s, guessLang(s), 'alt', 'al'))]),
    authors: [...new Set(makers.map((n) => n.full?.replace(/\s+/g, ' ').trim()).filter((x): x is string => !!x))], authorsAlt: [...new Set(makers.flatMap((n) => [n.native, ...(n.alternative ?? [])]).filter((x): x is string => !!x))],
    drawn: apartFrom(drew(/\bart\b|illustration/i), drew(/story|original/i)), year: m.startDate?.year ?? undefined, format: alFormat(m.format), origin, status: AL_STATUS[m.status ?? ''], genres: m.genres ?? undefined, synopses: synopsis(m.description, 'en', 'al'),
    cover: m.coverImage?.extraLarge ?? m.coverImage?.large ?? undefined, banner: m.bannerImage ?? undefined, adult: typeof m.isAdult === 'boolean' ? m.isAdult : undefined, rating, relations,
    score: m.averageScore ?? undefined, popularity: m.popularity ?? undefined, chapters: num(m.chapters), volumes: num(m.volumes), longStrip: (m.tags ?? []).some((t) => t?.name === 'Long Strip' && (t.rank ?? 0) >= 50) || (origin === 'ko' && m.format !== 'NOVEL' && (m.startDate?.year ?? 0) >= 2013) || undefined, began: dayOf(m.startDate?.year, m.startDate?.month, m.startDate?.day), ended: dayOf(m.endDate?.year, m.endDate?.month, m.endDate?.day),
  }, [...words, ...(m.tags ?? []).map((t) => t?.name ?? '').filter((n) => youngOf([n]))]);
}

/* ---------- MangaDex ---------- */
type ByLang = Record<string, string>;
export interface MdManga {
  id: string; attributes: { title: ByLang; altTitles?: ByLang[] | null; description?: ByLang | [] | null; links?: Record<string, string> | null; originalLanguage?: string | null; lastVolume?: string | null; lastChapter?: string | null; status?: string | null; year?: number | null; contentRating?: string | null; tags?: { attributes: { name: ByLang; group?: string } }[] | null; chapterNumbersResetOnNewVolume?: boolean | null };
  relationships?: { id: string; type: string; related?: string; attributes?: { name?: string; fileName?: string; title?: ByLang; contentRating?: string } | null }[] | null;
}
const STATUS: Record<string, Work['status']> = { ongoing: 'ongoing', releasing: 'ongoing', publishing: 'ongoing', completed: 'finished', finished: 'finished', complete: 'finished', hiatus: 'hiatus', 'on hiatus': 'hiatus', cancelled: 'cancelled', canceled: 'cancelled', upcoming: 'upcoming', 'publishing finished': 'finished', مستمره: 'ongoing', مستمر: 'ongoing', مكتمله: 'finished', مكتمل: 'finished', منتهيه: 'finished', متوقفه: 'hiatus', متوقف: 'hiatus' };
export const mdCover = (mangaId: string, file: string, size: 256 | 512 | 'full' = 512): string => `https://uploads.mangadex.org/covers/${mangaId}/${file}${size === 'full' ? '' : `.${size}.jpg`}`;
export function mdFacts(m: MdManga): WorkFacts {
  // (Its tag «Oneshot» is on books of them too: several chapters, or still going on.)
  const a = m.attributes, rel = m.relationships ?? [], links = a.links ?? {}; const origin = a.originalLanguage ? langTag(a.originalLanguage).split('-')[0] : undefined;
  const tags = (a.tags ?? []).map((t) => ({ name: t.attributes.name.en ?? Object.values(t.attributes.name)[0] ?? '', group: t.attributes.group })); const has = (n: string): boolean => tags.some((t) => t.name.toLowerCase() === n);
  const main = Object.entries(a.title), read = readTitle(main[0]?.[1] ?? ''); const makers = people(rel.filter((r) => r.type === 'author' || r.type === 'artist').map((r) => r.attributes?.name));
  const kin = rel.filter((r) => r.type === 'manga' && r.related);
  const edition: EditionId | undefined = has('fan colored') ? 'fan-colour' : has('official colored') ? 'colour' : read.edition ?? (kin.some((r) => r.related === 'monochrome') ? 'colour' : undefined);
  const cover = rel.find((r) => r.type === 'cover_art')?.attributes?.fileName;
  return marked({
    from: 'md', at: `md:${m.id}`, full: true, ids: tidy({ md: [m.id], al: id(links.al), mal: id(links.mal), mu: str(links.mu), kt: str(links.kt) }),
    titles: titles([...main.map(([l, t]) => tagged(t, langTag(l), 'main', 'md')), ...(a.altTitles ?? []).flatMap((o) => Object.entries(o).map(([l, t]) => tagged(t, langTag(l), 'alt', 'md')))]),
    authors: makers.names, authorsAlt: makers.alt, drawn: apartFrom(rel.filter((r) => r.type === 'artist').map((r) => r.attributes?.name), rel.filter((r) => r.type === 'author').map((r) => r.attributes?.name)), year: a.year ?? undefined, format: read.format === 'oneshot' || (has('oneshot') && (num(a.lastChapter) ?? 1) < 2 && (num(a.lastVolume) ?? 1) < 2 && !['ongoing', 'hiatus'].includes(a.status ?? '')) ? 'oneshot' : 'manga', origin, status: STATUS[a.status ?? ''], genres: tags.filter((t) => t.group === 'genre' || t.group === 'theme').map((t) => t.name),
    contents: [...new Set(Object.values(a.description ?? {}).flatMap((t) => readAside(t as string).contents))], synopses: Object.entries(a.description ?? {}).flatMap(([l, t]) => synopsis(t as string, langTag(l), 'md')), cover: cover ? mdCover(m.id, cover) : undefined, adult: said(rated(a.contentRating)), rating: rated(a.contentRating),
    edition, editionLabel: edition ? read.label : undefined, editionOf: kin.filter((r) => r.related === 'colored' || r.related === 'monochrome').map((r) => `md:${r.id}`),
    doujinshi: has('doujinshi') || read.doujinshi || undefined, longStrip: has('long strip') || undefined, resetsPerVolume: a.chapterNumbersResetOnNewVolume || undefined, chapters: num(a.lastChapter), volumes: num(a.lastVolume),
    relations: kin.filter((r) => r.related !== 'colored' && r.related !== 'monochrome' && r.attributes?.title).map((r) => tidy({ relation: r.related!, key: `md:${r.id}`, title: Object.values(r.attributes!.title!)[0] ?? '', rating: rated(r.attributes!.contentRating), young: youngOf(Object.values(r.attributes!.title!).filter((x): x is string => !!x)) })),
  }, tags.map((t) => t.name));
}

/* ---------- MangaBaka ---------- */
export interface MbSeries {
  id: number; state?: string; merged_with?: number | null; title?: string | null; native_title?: string | null; romanized_title?: string | null; titles?: { language: string; title: string }[] | null; authors?: string[] | null; artists?: string[] | null; description?: string | null; year?: number | null;
  status?: string | null; type?: string | null; original_language?: string | null; content_rating?: string | null; total_chapters?: string | number | null; final_volume?: string | number | null; genres?: string[] | null; cover?: { raw?: { url?: string | null } | null; x350?: { x1?: string | null } | null } | null; source?: Record<string, { id?: string | number | null } | null> | null;
  published?: { start_date?: string | null; end_date?: string | null; start_date_is_estimated?: boolean | null; end_date_is_estimated?: boolean | null } | null; publishers?: ({ name?: string | null; type?: string | null } | null)[] | null;
  tags?: (string | null)[] | null; tags_v2?: ({ name?: string | null } | null)[] | null;
}
/** Who publishes it in its own country: those who sell it elsewhere are many, and say little. */
export const houses = (l: readonly ({ name?: string | null; type?: string | null } | null)[]): string[] => [...new Set(l.filter((p) => p?.type === 'Original').map((p) => p?.name?.trim()).filter((x): x is string => !!x))];
export function mbFacts(s: MbSeries): WorkFacts {
  // (It has no word for a one-shot: one chapter, or no number, says nothing of which it is.)
  const origin = s.original_language ? langTag(s.original_language).split('-')[0] : undefined; const makers = people([...(s.authors ?? []), ...(s.artists ?? [])]);
  const genres = s.genres?.map((g) => g.replace(/_/g, ' ')), rating = higher(rated(s.content_rating), ratingOfWords(genres));
  const f = marked({
    from: 'mb', at: `mb:${s.id}`, full: true, ids: tidy({ mb: s.id, al: id(s.source?.anilist?.id), mal: id(s.source?.my_anime_list?.id), mu: str(s.source?.manga_updates?.id), kt: str(s.source?.kitsu?.id) }),
    titles: titles([tagged(s.title, 'en', 'main', 'mb'), tagged(s.romanized_title, origin ? `${origin}-Latn` : UNKNOWN, 'main', 'mb'), tagged(s.native_title, origin ?? UNKNOWN, 'main', 'mb'), ...(s.titles ?? []).map((t) => tagged(t.title, langTag(t.language), 'alt', 'mb'))]),
    authors: makers.names, authorsAlt: makers.alt, drawn: apartFrom(s.artists, s.authors), year: s.year ?? undefined, format: s.type === 'novel' ? 'novel' : s.type && s.type !== 'other' && ((num(s.total_chapters) ?? 0) > 1 || num(s.final_volume) || STATUS[s.status ?? ''] === 'ongoing') ? 'manga' : undefined, origin, status: STATUS[s.status ?? ''], genres,
    synopses: synopsis(s.description, s.description ? guessLang(s.description, 'en') : 'en', 'mb'), cover: s.cover?.x350?.x1 ?? s.cover?.raw?.url ?? undefined, adult: said(rating), rating,
    longStrip: s.type === 'manhwa' || undefined, doujinshi: (s.genres ?? []).includes('doujinshi') || undefined, chapters: num(s.total_chapters), volumes: num(s.final_volume),
    // (A day it only guessed is no day.)
    began: s.published?.start_date_is_estimated ? undefined : dayOf(s.published?.start_date ?? undefined), ended: s.published?.end_date_is_estimated ? undefined : dayOf(s.published?.end_date ?? undefined), publishers: houses(s.publishers ?? []),
  }, genres ?? []), about = childTags(s, rating); return { ...f, ...(about.young ? { young: olderOf(f.young, about.young) } : {}), ...(about.perhaps ? { perhaps: about.perhaps } : {}) };
}
/** What its tags (some eighty for each work, gathered from everywhere) say of characters who are children; they are read for
 *  that alone, and can only make it stricter. The words of that taste always count. The plainer ones tell as well what befalls
 *  a child in a story for grown-ups («Child Abuse», «Male Lead with Children»), so where it is not plainly for adults and AniList has
 *  the work, AniList's own tags, which are asked for before it is settled (fill.ts), are the word on it; what these said is kept (`perhaps`) for
 *  when AniList does not have it after all. */
function childTags(s: MbSeries, rating: Rating | undefined): Pick<WorkFacts, 'young' | 'perhaps'> {
  const y = youngOf([...(s.tags ?? []), ...(s.tags_v2 ?? []).map((t) => t?.name)].filter((t): t is string => typeof t === 'string')); return !y ? {} : y === 'never' || rating === 'explicit' || !id(s.source?.anilist?.id) ? { young: y } : { perhaps: y };
}
/** An entry as its newer question answers it (/v2/series/match): its names in one list, the year in a date, and neither a
 *  genre nor a tag, so whether it may ever be shown is not known by it alone (`brief`). No cover either: that comes with
 *  the answer that has the tags. Null: this is no such entry. */
export interface MbMatch { id: number; state?: string; merged_with?: number | null; titles?: ({ language?: string | null; title?: string | null; traits?: (string | null)[] | null; is_primary?: boolean | null } | null)[] | null }
export function mbShort(x: unknown): WorkFacts | null {
  const s = x as (MbMatch & Omit<MbSeries, 'titles' | 'title'>) | null; if (!s || typeof s !== 'object' || !id(s.id) || !Array.isArray(s.titles)) return null;
  const names = s.titles.filter((t): t is { language: string; title: string; traits?: string[]; is_primary?: boolean } => typeof t?.title === 'string' && !!t.title.trim() && typeof t.language === 'string'); if (!names.length) return null;
  // (Its titles are those of its own country, and the English ones it is sold under: the first is not always what it is known by.)
  const own = typeof s.original_language === 'string' ? s.original_language.split('-')[0] : '', main = (t: typeof names[number]): boolean => { const official = Array.isArray(t.traits) && t.traits.includes('official'); return t.language === 'en' ? official || !!t.is_primary : !!t.is_primary && (t.language === own || t.language === `${own}-Latn`); }, first = names.filter(main), heads = first.length ? first : names.slice(0, 1);
  const list = (l: unknown): string[] | null => (Array.isArray(l) ? l.filter((n): n is string => typeof n === 'string') : null), date = s.published?.start_date, year = typeof date === 'string' ? num(date.slice(0, 4)) : undefined;
  const f = mbFacts({ id: s.id, original_language: own || null, content_rating: s.content_rating, authors: list(s.authors), artists: list(s.artists), description: typeof s.description === 'string' ? s.description : null, year, status: s.status, type: s.type, total_chapters: s.total_chapters, final_volume: s.final_volume, source: s.source, published: s.published, titles: names.filter((t) => !heads.includes(t)) });
  return { ...f, titles: titles([...heads.sort((a, b) => Number(b.language === 'en') - Number(a.language === 'en')).map((t) => tagged(t.title, langTag(t.language), 'main', 'mb')), ...f.titles]), full: false, brief: true };
}

/* ---------- a source of the engine ---------- */
const ofPicture = (url: string | undefined): WorkFacts['shown'] => { const x = idsInCover(url); return x.al || x.md ? x : undefined; };
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
/** The numbers a source gives for the catalogues. (MangaUpdates' is a long one there, and a short word in its addresses.) */
function idsGiven(g: EngineManga['ids']): WorkFacts['ids'] {
  const mu = g?.mu?.trim().toLowerCase(), whole = (s: string | undefined): number | undefined => (/^[1-9]\d{0,9}$/.test(s ?? '') ? Number(s) : undefined);
  return tidy({ al: whole(g?.al), mal: whole(g?.mal), mb: whole(g?.mb), kt: whole(g?.kt)?.toString(), mu: mu && /^\d{10,14}$/.test(mu) ? BigInt(mu).toString(36) : mu && /^(?=.*[a-z])[0-9a-z]{5,9}$/.test(mu) ? mu : undefined });
}
/** `full`: from the entry's own page, not from a list of results. `held`: the number of its last chapter there. */
export function sourceFacts(m: EngineManga, src: Pick<EngineSource, 'id' | 'lang' | 'warning' | 'home'>, o: { full?: boolean; firstChapter?: string; held?: number } = {}): WorkFacts {
  const lang = langTag(src.lang), given = people([m.author, m.artist]), read = readTitle(m.title, { authors: [...given.names, ...given.alt] }); // (Fans' works carry who made them in the title: «[Circle (Artist)] …».)
  const signed = people([...(read.artists ?? []), read.circle]); const makers = given.names.length ? given : signed; const site = src.warning === 'adult', genres = m.genres?.map((g) => g.trim()).filter(Boolean);
  // (Its whole title in two languages, one below the other: the bracket before the second names whom the first one's does.)
  const aside = readAside(m.description), heads = aside.whole.map((t) => /^[[【［]([^\]】］]{1,80})[\]】］]/u.exec(t)?.[1]), theirs = [...makers.names, ...makers.alt, ...signed.names, ...signed.alt];
  const twice = heads.length === 2 && heads[0] && heads[1] && splitNames(heads[0]).names.concat(splitNames(heads[0]).alt).some((n) => sameAuthors([n], theirs) === 'same') ? splitNames(heads[1]) : { names: [], alt: [] };
  // (A source of a catalogue we know shows its id in the address: the same work without a doubt.)
  const md = /(?:^|\/\/|\.)mangadex\.org/.test(src.home) ? UUID.exec(m.url)?.[0]?.toLowerCase() : undefined; const kind = (genres ?? []).map(fold);
  // (A fans' work names whose people it draws; the series a doujinshi became, and that doujinshi, are two of one name.)
  const alone = o.held !== undefined && o.held <= 1 && !!o.firstChapter && readTitle(`X (${o.firstChapter})`).format === 'oneshot'; const fans = read.doujinshi || !!read.event || !!read.parent || kind.some((g) => g === 'doujinshi') || !!aside.parody.length || !!aside.doujinshi;
  const early = aside.made === 'into' && (fans || /\boriginal\b[^.\n]{0,24}doujin/i.test(m.description ?? '')); const made = early ? 'into' as const : !fans && (aside.made || kind.some((g) => /^(?:based on|adapted from) (?:a |an |the )?doujin(?:shi)?$/.test(g))) ? 'from' as const : undefined;
  const format: Work['format'] | undefined = read.format ?? (alone ? 'oneshot' : undefined) ?? (kind.some((g) => /^(?:light |web )?novel$|^روايه$/.test(g)) && !kind.some((g) => /^(?:manga|manhwa|manhua|comic|webtoon|doujinshi)s?$/.test(g)) ? 'novel' : kind.some((g) => /^one.?shot$/.test(g)) ? 'oneshot' : undefined);
  const said = sourceRating({ rating: m.rating, genres }, src.warning), rating = higher(said, read.adult ? 'erotica' : undefined), strip = m.reading === 'strip', from = langTag(m.origin).split('-')[0];
  return marked({
    from: m.sourceId, at: `src:${m.sourceId}|${m.url}`, ids: { ...aside.ids, ...idsGiven(m.ids), ...(md ? { md: [md] } : {}) }, shown: md ? undefined : ofPicture(m.cover), full: o.full || undefined,
    titles: titles([m.title, ...aside.whole].map((t) => tagged(t, guessLang(t, UNKNOWN), 'main', m.sourceId)).concat([...(m.altTitles ?? []), ...aside.names.filter((n) => !aside.whole.includes(n))].map((t) => tagged(t, guessLang(t, UNKNOWN), 'alt', m.sourceId)))),
    authors: makers.names, authorsAlt: [...new Set([...makers.alt, ...signed.names, ...signed.alt, ...twice.names, ...twice.alt])].filter((n) => !makers.names.includes(n)), format, contents: aside.contents, chapters: aside.chapters, volumes: aside.volumes, held: o.held, status: STATUS[fold(m.status ?? '')], genres, synopses: aside.story ? synopsis(aside.story, guessLang(aside.story, lang), m.sourceId) : [], cover: m.cover,
    drawn: apartFrom(m.artist, m.author), drewOnly: (!!m.artist && !people([m.author]).names.length && people([m.artist]).names.length > 0) || undefined, about: [...aside.parody, ...aside.cast], pages: aside.pages, made, adult: forAdults(rating) || undefined, adultSite: site || undefined, rating, edition: read.edition, editionLabel: read.label, year: read.year, doujinshi: fans || early || undefined, longStrip: strip || kind.some((g) => /^(?:long strip|webtoons?|manhwa|مانهوا|ويبتون)$/.test(g)) || undefined,
    origin: from !== UNKNOWN ? from : kind.some((g) => /^manhwa$|^مانهوا$/.test(g)) ? 'ko' : kind.some((g) => /^manhua$|^مانها$/.test(g)) ? 'zh' : undefined, firstChapter: o.firstChapter && normTitle(o.firstChapter) ? o.firstChapter : undefined,
    ref: tidy({ sourceId: m.sourceId, url: m.url, title: m.title, edition: read.edition ?? 'main', linkedBy: md ? 'id' as const : 'title' as const, adult: site || forAdults(rating) || undefined, mixed: (src.warning === 'mixed' && !rating) || undefined }),
  }, genres ?? []);
}
