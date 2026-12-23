// What each catalogue and each source says of a manga, in one shape. The works are made of these (works.ts), so whatever
// is to be known of a work — above all whether it is for adults — has to be read here, from every one of them.
import { fold } from '../util/arNorm';
import type { EngineManga, EngineSource } from './engine';
import { guessLang, langTag, UNKNOWN } from './lang';
import { cleanSynopsis } from './synopsis';
import { normTitle, readTitle, splitNames } from './titles';
import type { EditionId, Lang, Synopsis, Work, WorkFacts, WorkRelation, WorkTitle } from './types';

const num = (v: unknown): number | undefined => { const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+(?:\.\d+)?$/.test(v.trim()) ? Number(v) : NaN; return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined; };
const id = (v: unknown): number | undefined => num(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : undefined);
/** The set values only, so that two answers can be compared and stored small. */
const tidy = <T extends object>(o: T): T => { for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined || o[k] === null || (Array.isArray(o[k]) && !(o[k] as unknown[]).length && !['titles', 'authors', 'synopses'].includes(k as string))) delete o[k]; return o; };
function titles(list: (WorkTitle | null | undefined)[]): WorkTitle[] {
  const seen = new Set<string>(); const out: WorkTitle[] = [];
  for (const t of list) { const text = t?.text?.replace(/\s+/g, ' ').trim(); if (!t || !text) continue; const k = `${text.toLowerCase()}|${t.kind === 'main' ? t.lang ?? '' : ''}`; if (seen.has(k) || (t.kind === 'alt' && out.some((o) => o.text.toLowerCase() === text.toLowerCase()))) continue; seen.add(k); out.push({ ...t, text }); }
  return out;
}
const tagged = (text: string | null | undefined, lang: Lang, kind: WorkTitle['kind'], from: string): WorkTitle | null => (text ? { text, ...(lang !== UNKNOWN ? { lang } : {}), kind, from } : null);
const people = (names: (string | null | undefined)[]): { names: string[]; alt: string[] } => { const x = names.map((n) => splitNames(n ?? undefined)); return { names: [...new Set(x.flatMap((p) => p.names))], alt: [...new Set(x.flatMap((p) => p.alt))] }; };
const synopsis = (raw: string | null | undefined, lang: Lang, from: string): Synopsis[] => { const text = cleanSynopsis(raw); return text ? [{ lang, text, from }] : []; };

/* ---------- for adults? ---------- */
const ADULT_GENRE = /^(?:hentai|adults?|adult only|18\s?\+|\+\s?18|r-?18g?|nsfw|erotica|erotic|porn(?:o|ographic)?|smut|pwp|للكبار(?: فقط)?|للبالغين|بالغ|هنتاي|اباحي|اباحيه|\+?18|成人|エロ|성인|19금)$/;
/** Whether a list of genres says it is for adults. («Ecchi» and «Mature» do not.) */
export const adultGenres = (genres: readonly string[] | undefined): boolean => (genres ?? []).some((g) => ADULT_GENRE.test(fold(g)));
const adultRating = (r: unknown): boolean | undefined => (r === 'erotica' || r === 'pornographic' ? true : r === 'safe' || r === 'suggestive' ? false : undefined);

/* ---------- AniList (type MANGA) ---------- */
interface AlName { full?: string | null; native?: string | null; alternative?: (string | null)[] | null }
export interface AlMedia {
  id: number; idMal?: number | null; title: { romaji?: string | null; english?: string | null; native?: string | null }; synonyms?: string[] | null; coverImage?: { large?: string | null; extraLarge?: string | null } | null; bannerImage?: string | null;
  format?: string | null; status?: string | null; chapters?: number | null; volumes?: number | null; countryOfOrigin?: string | null; startDate?: { year?: number | null } | null; genres?: string[] | null; averageScore?: number | null; popularity?: number | null;
  isAdult?: boolean | null; tags?: ({ name: string; rank?: number | null } | null)[] | null; description?: string | null; staff?: { edges?: { role?: string | null; node?: { name?: AlName | null } | null }[] | null } | null;
  relations?: { edges?: { relationType?: string | null; node?: { id: number; type?: string | null; format?: string | null; title?: { userPreferred?: string | null; romaji?: string | null } | null; coverImage?: { large?: string | null } | null } | null }[] | null } | null;
}
const ORIGIN: Record<string, string> = { JP: 'ja', KR: 'ko', CN: 'zh', TW: 'zh', HK: 'zh' };
const AL_STATUS: Record<string, Work['status']> = { RELEASING: 'ongoing', FINISHED: 'finished', HIATUS: 'hiatus', CANCELLED: 'cancelled', NOT_YET_RELEASED: 'upcoming' };
const alFormat = (f: string | null | undefined): Work['format'] | undefined => (f === 'NOVEL' ? 'novel' : f === 'ONE_SHOT' ? 'oneshot' : f === 'MANGA' ? 'manga' : undefined);
export function alFacts(m: AlMedia): WorkFacts {
  const origin = m.countryOfOrigin ? ORIGIN[m.countryOfOrigin] ?? undefined : undefined; const latin = origin ? `${origin}-Latn` : UNKNOWN;
  const makers = (m.staff?.edges ?? []).filter((e) => /\b(?:story|art|original|illustration)\b/i.test(e.role ?? '') && !/translat|letter|assist|edit|touch|design/i.test(e.role ?? '')).map((e) => e.node?.name).filter((n): n is AlName => !!n);
  const relations: WorkRelation[] = (m.relations?.edges ?? []).flatMap((e) => { const n = e.node; if (!n) return []; const f = alFormat(n.format); return [tidy({ relation: (e.relationType ?? 'OTHER').toLowerCase(), key: n.type === 'ANIME' ? `anime:${n.id}` : `al:${n.id}`, title: n.title?.userPreferred ?? n.title?.romaji ?? '', format: n.type === 'ANIME' ? undefined : f, cover: n.coverImage?.large ?? undefined })]; });
  return tidy<WorkFacts>({
    from: 'al', at: `al:${m.id}`, ids: tidy({ al: m.id, mal: id(m.idMal) }), full: !!m.staff,
    titles: titles([tagged(m.title.romaji, latin, 'main', 'al'), tagged(m.title.english, 'en', 'main', 'al'), tagged(m.title.native, origin ?? UNKNOWN, 'main', 'al'), ...(m.synonyms ?? []).map((s) => tagged(s, guessLang(s), 'alt', 'al'))]),
    authors: [...new Set(makers.map((n) => n.full?.replace(/\s+/g, ' ').trim()).filter((x): x is string => !!x))], authorsAlt: [...new Set(makers.flatMap((n) => [n.native, ...(n.alternative ?? [])]).filter((x): x is string => !!x))],
    year: m.startDate?.year ?? undefined, format: alFormat(m.format), origin, status: AL_STATUS[m.status ?? ''], genres: m.genres ?? undefined, synopses: synopsis(m.description, 'en', 'al'),
    cover: m.coverImage?.extraLarge ?? m.coverImage?.large ?? undefined, banner: m.bannerImage ?? undefined, adult: typeof m.isAdult === 'boolean' ? m.isAdult : undefined, relations,
    score: m.averageScore ?? undefined, popularity: m.popularity ?? undefined, chapters: num(m.chapters), volumes: num(m.volumes), longStrip: (m.tags ?? []).some((t) => t?.name === 'Long Strip' && (t.rank ?? 0) >= 50) || (origin === 'ko' && m.format !== 'NOVEL' && (m.startDate?.year ?? 0) >= 2013) || undefined,
  });
}

/* ---------- MangaDex ---------- */
type ByLang = Record<string, string>;
export interface MdManga {
  id: string; attributes: { title: ByLang; altTitles?: ByLang[] | null; description?: ByLang | [] | null; links?: Record<string, string> | null; originalLanguage?: string | null; lastVolume?: string | null; lastChapter?: string | null; status?: string | null; year?: number | null; contentRating?: string | null; tags?: { attributes: { name: ByLang; group?: string } }[] | null; chapterNumbersResetOnNewVolume?: boolean | null };
  relationships?: { id: string; type: string; related?: string; attributes?: { name?: string; fileName?: string; title?: ByLang } | null }[] | null;
}
const STATUS: Record<string, Work['status']> = { ongoing: 'ongoing', releasing: 'ongoing', publishing: 'ongoing', completed: 'finished', finished: 'finished', complete: 'finished', hiatus: 'hiatus', 'on hiatus': 'hiatus', cancelled: 'cancelled', canceled: 'cancelled', upcoming: 'upcoming', 'publishing finished': 'finished', مستمره: 'ongoing', مستمر: 'ongoing', مكتمله: 'finished', مكتمل: 'finished', منتهيه: 'finished', متوقفه: 'hiatus', متوقف: 'hiatus' };
export const mdCover = (mangaId: string, file: string, size: 256 | 512 | 'full' = 512): string => `https://uploads.mangadex.org/covers/${mangaId}/${file}${size === 'full' ? '' : `.${size}.jpg`}`;
export function mdFacts(m: MdManga): WorkFacts {
  const a = m.attributes, rel = m.relationships ?? [], links = a.links ?? {}; const origin = a.originalLanguage ? langTag(a.originalLanguage).split('-')[0] : undefined;
  const tags = (a.tags ?? []).map((t) => ({ name: t.attributes.name.en ?? Object.values(t.attributes.name)[0] ?? '', group: t.attributes.group })); const has = (n: string): boolean => tags.some((t) => t.name.toLowerCase() === n);
  const main = Object.entries(a.title), read = readTitle(main[0]?.[1] ?? ''); const makers = people(rel.filter((r) => r.type === 'author' || r.type === 'artist').map((r) => r.attributes?.name));
  const kin = rel.filter((r) => r.type === 'manga' && r.related);
  const edition: EditionId | undefined = has('fan colored') ? 'fan-colour' : has('official colored') ? 'colour' : read.edition ?? (kin.some((r) => r.related === 'monochrome') ? 'colour' : undefined);
  const cover = rel.find((r) => r.type === 'cover_art')?.attributes?.fileName;
  return tidy<WorkFacts>({
    from: 'md', at: `md:${m.id}`, full: true, ids: tidy({ md: [m.id], al: id(links.al), mal: id(links.mal), mu: str(links.mu), kt: str(links.kt) }),
    titles: titles([...main.map(([l, t]) => tagged(t, langTag(l), 'main', 'md')), ...(a.altTitles ?? []).flatMap((o) => Object.entries(o).map(([l, t]) => tagged(t, langTag(l), 'alt', 'md')))]),
    authors: makers.names, authorsAlt: makers.alt, year: a.year ?? undefined, format: has('oneshot') || read.format === 'oneshot' ? 'oneshot' : 'manga', origin, status: STATUS[a.status ?? ''], genres: tags.filter((t) => t.group === 'genre' || t.group === 'theme').map((t) => t.name),
    synopses: Object.entries(a.description ?? {}).flatMap(([l, t]) => synopsis(t as string, langTag(l), 'md')), cover: cover ? mdCover(m.id, cover) : undefined, adult: adultRating(a.contentRating),
    edition, editionLabel: edition ? read.label : undefined, editionOf: kin.filter((r) => r.related === 'colored' || r.related === 'monochrome').map((r) => `md:${r.id}`),
    doujinshi: has('doujinshi') || read.doujinshi || undefined, longStrip: has('long strip') || undefined, resetsPerVolume: a.chapterNumbersResetOnNewVolume || undefined, chapters: num(a.lastChapter), volumes: num(a.lastVolume),
    relations: kin.filter((r) => r.related !== 'colored' && r.related !== 'monochrome' && r.attributes?.title).map((r) => ({ relation: r.related!, key: `md:${r.id}`, title: Object.values(r.attributes!.title!)[0] ?? '' })),
  });
}

/* ---------- MangaBaka ---------- */
export interface MbSeries {
  id: number; state?: string; merged_with?: number | null; title?: string | null; native_title?: string | null; romanized_title?: string | null; titles?: { language: string; title: string }[] | null; authors?: string[] | null; artists?: string[] | null; description?: string | null; year?: number | null;
  status?: string | null; type?: string | null; original_language?: string | null; content_rating?: string | null; total_chapters?: string | number | null; final_volume?: string | number | null; genres?: string[] | null; cover?: { raw?: { url?: string | null } | null; x350?: { x1?: string | null } | null } | null; source?: Record<string, { id?: string | number | null } | null> | null;
}
export function mbFacts(s: MbSeries): WorkFacts {
  const origin = s.original_language ? langTag(s.original_language).split('-')[0] : undefined; const makers = people([...(s.authors ?? []), ...(s.artists ?? [])]);
  return tidy<WorkFacts>({
    from: 'mb', at: `mb:${s.id}`, full: true, ids: tidy({ mb: s.id, al: id(s.source?.anilist?.id), mal: id(s.source?.my_anime_list?.id), mu: str(s.source?.manga_updates?.id), kt: str(s.source?.kitsu?.id) }),
    titles: titles([tagged(s.title, 'en', 'main', 'mb'), tagged(s.romanized_title, origin ? `${origin}-Latn` : UNKNOWN, 'main', 'mb'), tagged(s.native_title, origin ?? UNKNOWN, 'main', 'mb'), ...(s.titles ?? []).map((t) => tagged(t.title, langTag(t.language), 'alt', 'mb'))]),
    authors: makers.names, authorsAlt: makers.alt, year: s.year ?? undefined, format: s.type === 'novel' ? 'novel' : s.type && s.type !== 'other' ? 'manga' : undefined, origin, status: STATUS[s.status ?? ''], genres: s.genres?.map((g) => g.replace(/_/g, ' ')),
    synopses: synopsis(s.description, s.description ? guessLang(s.description, 'en') : 'en', 'mb'), cover: s.cover?.x350?.x1 ?? s.cover?.raw?.url ?? undefined, adult: adultRating(s.content_rating) || adultGenres(s.genres ?? undefined) || adultRating(s.content_rating),
    longStrip: s.type === 'manhwa' || undefined, doujinshi: (s.genres ?? []).includes('doujinshi') || undefined, chapters: num(s.total_chapters), volumes: num(s.final_volume),
  });
}

/* ---------- a source of the engine ---------- */
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
/** `full`: from the entry's own page, not from a list of results. */
export function sourceFacts(m: EngineManga, src: Pick<EngineSource, 'id' | 'lang' | 'warning' | 'home'>, o: { full?: boolean; firstChapter?: string } = {}): WorkFacts {
  const lang = langTag(src.lang), read = readTitle(m.title), makers = people([m.author, m.artist]); const site = src.warning === 'adult', genres = m.genres?.map((g) => g.trim()).filter(Boolean);
  // (A source of a catalogue we know shows its id in the address: the same work without a doubt.)
  const md = /(?:^|\/\/|\.)mangadex\.org/.test(src.home) ? UUID.exec(m.url)?.[0]?.toLowerCase() : undefined; const kind = (genres ?? []).map(fold);
  const format: Work['format'] | undefined = read.format ?? (kind.some((g) => /^(?:light |web )?novel$|^روايه$/.test(g)) ? 'novel' : kind.some((g) => /^one.?shot$/.test(g)) ? 'oneshot' : undefined);
  return tidy<WorkFacts>({
    from: m.sourceId, at: `src:${m.sourceId}|${m.url}`, ids: md ? { md: [md] } : {}, full: o.full || undefined,
    titles: titles([tagged(m.title, guessLang(m.title, UNKNOWN), 'main', m.sourceId), ...(m.altTitles ?? []).map((t) => tagged(t, guessLang(t, UNKNOWN), 'alt', m.sourceId))]),
    authors: makers.names, authorsAlt: makers.alt, format, status: STATUS[fold(m.status ?? '')], genres, synopses: m.description ? synopsis(m.description, guessLang(m.description, lang), m.sourceId) : [], cover: m.cover,
    adult: adultGenres(genres) || undefined, adultSite: site || undefined, edition: read.edition, editionLabel: read.label, doujinshi: read.doujinshi || kind.some((g) => g === 'doujinshi') || undefined, longStrip: kind.some((g) => /^(?:long strip|webtoons?|manhwa|مانهوا|ويبتون)$/.test(g)) || undefined,
    origin: kind.some((g) => /^manhwa$|^مانهوا$/.test(g)) ? 'ko' : kind.some((g) => /^manhua$|^مانها$/.test(g)) ? 'zh' : undefined, firstChapter: o.firstChapter && normTitle(o.firstChapter) ? o.firstChapter : undefined,
    ref: tidy({ sourceId: m.sourceId, url: m.url, title: m.title, edition: read.edition ?? 'main', linkedBy: md ? 'id' as const : 'title' as const, adult: site || adultGenres(genres) || undefined }),
  });
}
