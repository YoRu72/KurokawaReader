// A show's further facts from AniList, fetched after its page is up (one request, kept for the session): its other
// titles, tags (spoilers marked), how its watchers rate and keep it, its related works with covers (the anime apart
// from the manga and novels), its characters with their voice actors (names only — no pictures of real people), and
// what AniList's users recommend beside it. Its discussion threads and their comments are read on demand.
import { gql, myList } from '../anilist';

export interface TitleRow { kind: 'native' | 'romaji' | 'english' | 'synonyms'; value: string }
export interface DetailTag { name: string; rank: number; spoiler: boolean }
export interface StatusSlice { status: string; amount: number }
export interface ScoreBucket { score: number; amount: number }
export interface Related { id: number; title: string; relation: string; manga: boolean; format?: string; cover?: string; year?: number; score?: number; upcoming: boolean; url: string }
export interface Va { name: string; native?: string; lang: 'ja' | 'en' }
export interface Character { id: number; name: string; native?: string; image?: string; role: string; favourites?: number; url?: string; vas: Va[] }
export interface Rec { id: number; title: string; cover?: string; banner?: string; color?: string; format?: string; year?: number; score?: number; weight: number }
export interface Detail { titles: TitleRow[]; tags: DetailTag[]; status: StatusSlice[]; scores: ScoreBucket[]; related: Related[]; adaptations: Related[]; characters: Character[]; recs: Rec[] }

const VA = 'id name { full native }';
const DETAIL_QUERY = `query ($id: Int) { Media(id: $id, type: ANIME) { id title { romaji english native userPreferred } synonyms
  tags { name rank isMediaSpoiler isGeneralSpoiler }
  stats { statusDistribution { status amount } scoreDistribution { score amount } }
  relations { edges { relationType(version: 2) node { id type format status seasonYear averageScore siteUrl title { userPreferred romaji english native } coverImage { large } startDate { year } } } }
  characters(sort: [ROLE, RELEVANCE, ID], perPage: 25) { edges { role node { id siteUrl favourites name { full native } image { large medium } } ja: voiceActors(language: JAPANESE, sort: [RELEVANCE, ID]) { ${VA} } en: voiceActors(language: ENGLISH, sort: [RELEVANCE, ID]) { ${VA} } } }
  recommendations(sort: [RATING_DESC, ID], perPage: 16) { nodes { rating mediaRecommendation { id type isAdult format seasonYear averageScore title { userPreferred romaji } coverImage { large color } } } } } }`;

type RawTitle = { romaji?: string | null; english?: string | null; native?: string | null; userPreferred?: string | null };
type RawVa = { id: number; name?: { full?: string | null; native?: string | null } | null };
export type RawDetail = {
  title?: RawTitle; synonyms?: string[] | null;
  tags?: { name: string; rank?: number | null; isMediaSpoiler?: boolean; isGeneralSpoiler?: boolean }[] | null;
  stats?: { statusDistribution?: { status: string; amount: number }[] | null; scoreDistribution?: { score: number; amount: number }[] | null } | null;
  relations?: { edges?: { relationType?: string | null; node?: { id: number; type?: string | null; format?: string | null; status?: string | null; seasonYear?: number | null; averageScore?: number | null; siteUrl?: string | null; title?: RawTitle; coverImage?: { large?: string | null } | null; startDate?: { year?: number | null } | null } | null }[] | null } | null;
  characters?: { edges?: { role?: string | null; node?: { id: number; siteUrl?: string | null; favourites?: number | null; name?: { full?: string | null; native?: string | null } | null; image?: { large?: string | null; medium?: string | null } | null } | null; ja?: RawVa[] | null; en?: RawVa[] | null }[] | null } | null;
  recommendations?: { nodes?: { rating?: number | null; mediaRecommendation?: { id: number; type?: string | null; isAdult?: boolean | null; bannerImage?: string | null; format?: string | null; seasonYear?: number | null; averageScore?: number | null; title?: RawTitle; coverImage?: { large?: string | null; color?: string | null } | null } | null }[] | null } | null;
};

/** The titles besides the one shown in the heading: each only once, none equal to the heading (case and spaces ignored). */
export function titleRows(t: RawTitle | undefined, synonyms: string[] | null | undefined, primary: string): TitleRow[] {
  const seen = new Set<string>([primary.trim().toLowerCase()]);
  const fresh = (v?: string | null): v is string => { const k = (v ?? '').trim().toLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; };
  const rows: TitleRow[] = [];
  if (fresh(t?.native)) rows.push({ kind: 'native', value: t!.native!.trim() });
  if (fresh(t?.romaji)) rows.push({ kind: 'romaji', value: t!.romaji!.trim() });
  if (fresh(t?.english)) rows.push({ kind: 'english', value: t!.english!.trim() });
  for (const s of synonyms ?? []) if (fresh(s)) rows.push({ kind: 'synonyms', value: s.trim() });
  return rows;
}

/** Recommendations weighed by their rating (as many users agreeing, the higher): one seed or several, the same work
 *  summed across seeds; the seeds themselves and anything in `exclude` left out, adult works unless allowed. */
export function weighRecs(seeds: RawDetail[], exclude: Set<number>, adult = false): Rec[] {
  const by = new Map<number, Rec>();
  for (const s of seeds) for (const n of s.recommendations?.nodes ?? []) {
    const m = n?.mediaRecommendation; if (!m || exclude.has(m.id) || (m.type && m.type !== 'ANIME') || (m.isAdult && !adult)) continue;
    const w = Math.max(0, n.rating ?? 0) + 1; const was = by.get(m.id);
    if (was) { was.weight += w; continue; }
    by.set(m.id, { id: m.id, title: m.title?.userPreferred || m.title?.romaji || '', cover: m.coverImage?.large ?? undefined, banner: m.bannerImage ?? undefined, color: m.coverImage?.color ?? undefined, format: m.format ?? undefined, year: m.seasonYear ?? undefined, score: m.averageScore ?? undefined, weight: w });
  }
  return [...by.values()].filter((r) => r.title).sort((a, b) => b.weight - a.weight);
}

/** The donut's arcs: each slice's share in percent, and where it starts (from the top, clockwise) on a circle of
 *  circumference 100 — the stroke-dasharray / stroke-dashoffset of an SVG circle of r = 15.9155. */
export function donutArcs(slices: StatusSlice[]): { status: string; amount: number; pct: number; dash: string; offset: number }[] {
  const total = slices.reduce((s, x) => s + x.amount, 0); if (total <= 0) return [];
  let at = 0;
  return slices.map((x) => { const pct = (x.amount / total) * 100; const o = { status: x.status, amount: x.amount, pct, dash: `${pct} ${100 - pct}`, offset: 25 - at }; at += pct; return o; });
}

export function toDetail(m: RawDetail, primary: string, selfId: number, adult = false): Detail {
  const tags = (m.tags ?? []).filter((x) => x?.name).map((x) => ({ name: x.name, rank: x.rank ?? 0, spoiler: !!(x.isMediaSpoiler || x.isGeneralSpoiler) })).sort((a, b) => b.rank - a.rank);
  const status = (m.stats?.statusDistribution ?? []).filter((x) => x.amount > 0).sort((a, b) => b.amount - a.amount);
  const scores = (m.stats?.scoreDistribution ?? []).filter((x) => x.amount >= 0).sort((a, b) => a.score - b.score);
  const related: Related[] = []; const adaptations: Related[] = [];
  for (const e of m.relations?.edges ?? []) {
    const n = e?.node; if (!n || n.id == null) continue;
    const title = n.title?.userPreferred || n.title?.romaji || n.title?.english || n.title?.native || ''; if (!title) continue;
    const manga = n.type === 'MANGA';
    const r: Related = { id: n.id, title, relation: e.relationType ?? 'OTHER', manga, format: n.format ?? undefined, cover: n.coverImage?.large ?? undefined, year: n.seasonYear ?? n.startDate?.year ?? undefined, score: n.averageScore || undefined, upcoming: n.status === 'NOT_YET_RELEASED', url: n.siteUrl || `https://anilist.co/${manga ? 'manga' : 'anime'}/${n.id}` };
    (manga ? adaptations : related).push(r);
  }
  // (The story's order first: what came before, then after, then the rest.)
  const order = ['PREQUEL', 'SEQUEL', 'PARENT', 'SIDE_STORY', 'SPIN_OFF', 'ALTERNATIVE', 'SUMMARY', 'COMPILATION', 'CONTAINS', 'CHARACTER', 'OTHER'];
  const rank = (r: string) => { const i = order.indexOf(r); return i < 0 ? order.length : i; };
  related.sort((a, b) => rank(a.relation) - rank(b.relation) || (a.year ?? 9999) - (b.year ?? 9999));
  adaptations.sort((a, b) => (a.relation === 'SOURCE' ? 0 : 1) - (b.relation === 'SOURCE' ? 0 : 1) || (a.year ?? 9999) - (b.year ?? 9999));
  const vas = (xs: RawVa[] | null | undefined, lang: Va['lang']): Va[] => (xs ?? []).filter((v) => v?.name?.full).slice(0, 2).map((v) => ({ name: v.name!.full!.trim(), native: v.name?.native ?? undefined, lang }));
  const characters: Character[] = [];
  for (const e of m.characters?.edges ?? []) {
    const n = e?.node; const name = n?.name?.full?.trim(); if (!n || !name) continue;
    characters.push({ id: n.id, name, native: n.name?.native ?? undefined, image: n.image?.large ?? n.image?.medium ?? undefined, role: e.role ?? 'SUPPORTING', favourites: n.favourites && n.favourites > 0 ? n.favourites : undefined, url: n.siteUrl ?? undefined, vas: [...vas(e.ja, 'ja'), ...vas(e.en, 'en')] });
  }
  return { titles: titleRows(m.title, m.synonyms, primary), tags, status, scores, related, adaptations, characters, recs: weighRecs([m], new Set([selfId]), adult) };
}

const kept = new Map<number, Promise<Detail>>();
/** The show's further facts, once a session (a failure is not kept, so the next visit asks again). */
export function detailOf(id: number, primary: string, adult = false): Promise<Detail> {
  let p = kept.get(id);
  if (!p) { p = gql<{ Media: RawDetail }>(DETAIL_QUERY, { id }, true, false, { prio: 2 }).then((d) => toDetail(d.Media ?? {}, primary, id, adult)); p.catch(() => kept.delete(id)); kept.set(id, p); }
  return p;
}

/* ---------- discussion threads (read-only) ---------- */
export interface Thread { id: number; title: string; body: string; replies: number; views: number; sticky: boolean; locked: boolean; at: number; by: string; url: string }
export interface Comment { id: number; text: string; likes: number; at: number; by: string; depth: number }
const THREADS_QUERY = `query ($id: Int, $page: Int) { Page(page: $page, perPage: 10) { pageInfo { hasNextPage } threads(mediaCategoryId: $id, sort: [IS_STICKY, REPLIED_AT_DESC]) { id title body(asHtml: false) replyCount viewCount isLocked isSticky createdAt siteUrl user { name } } } }`;
const COMMENTS_QUERY = `query ($id: Int, $page: Int) { Page(page: $page, perPage: 25) { pageInfo { hasNextPage } threadComments(threadId: $id, sort: [ID]) { id comment(asHtml: false) likeCount createdAt user { name } childComments } } }`;
type RawThread = { id: number; title?: string; body?: string | null; replyCount?: number; viewCount?: number; isLocked?: boolean; isSticky?: boolean; createdAt?: number; siteUrl?: string | null; user?: { name?: string } | null };
type RawComment = { id: number; comment?: string | null; likeCount?: number; createdAt?: number; user?: { name?: string } | null; childComments?: RawComment[] | null };

export async function threadsOf(mediaId: number, page = 1): Promise<{ threads: Thread[]; more: boolean }> {
  const d = await gql<{ Page: { pageInfo?: { hasNextPage?: boolean }; threads?: RawThread[] | null } }>(THREADS_QUERY, { id: mediaId, page }, true, false, { prio: 2 });
  const threads = (d.Page?.threads ?? []).filter((x) => x?.id).map((x) => ({ id: x.id, title: (x.title ?? '').trim(), body: x.body ?? '', replies: x.replyCount ?? 0, views: x.viewCount ?? 0, sticky: !!x.isSticky, locked: !!x.isLocked, at: x.createdAt ?? 0, by: x.user?.name ?? '', url: x.siteUrl || `https://anilist.co/forum/thread/${x.id}` }));
  return { threads, more: !!d.Page?.pageInfo?.hasNextPage };
}
/** A thread's comments in reading order, each reply under the one it answers (replies of replies kept to three levels). */
export function flattenComments(xs: RawComment[] | null | undefined, depth = 0, out: Comment[] = []): Comment[] {
  for (const c of xs ?? []) {
    if (!c || c.id == null) continue;
    out.push({ id: c.id, text: c.comment ?? '', likes: c.likeCount ?? 0, at: c.createdAt ?? 0, by: c.user?.name ?? '', depth: Math.min(depth, 3) });
    flattenComments(Array.isArray(c.childComments) ? c.childComments : [], depth + 1, out);
  }
  return out;
}
export async function commentsOf(threadId: number, page = 1): Promise<{ comments: Comment[]; more: boolean }> {
  const d = await gql<{ Page: { pageInfo?: { hasNextPage?: boolean }; threadComments?: RawComment[] | null } }>(COMMENTS_QUERY, { id: threadId, page }, true, false, { prio: 2 });
  return { comments: flattenComments(d.Page?.threadComments), more: !!d.Page?.pageInfo?.hasNextPage };
}

/** A post's text as plain pieces: AniList's markdown and HTML reduced to words — pictures and videos to a marker,
 *  links to their words, ~!spoilers!~ kept apart to be hidden until tapped. Never parsed as HTML. */
export function postPieces(src: string): { text: string; spoiler?: boolean; media?: boolean }[] {
  let s = src.replace(/\r/g, '');
  s = s.replace(/img\s*\d*%?\s*\(([^)]*)\)/gi, '\u0001').replace(/(?:youtube|webm)\s*\(([^)]*)\)/gi, '\u0001');
  s = s.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>/gi, '\n').replace(/<img[^>]*>/gi, '\u0001').replace(/<[^>]+>/g, '');
  s = s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/(\*\*|__)(.*?)\1/g, '$2').replace(/(^|\s)[*_](\S[^*_]*?)[*_](?=\s|$)/g, '$1$2').replace(/^#{1,6}\s*/gm, '').replace(/^>\s?/gm, '').replace(/~~~/g, '');
  s = s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  s = s.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  const out: { text: string; spoiler?: boolean; media?: boolean }[] = [];
  const re = /~!([\s\S]*?)!~|\u0001/g; let at = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > at) out.push({ text: s.slice(at, m.index) });
    out.push(m[0] === '\u0001' ? { text: '', media: true } : { text: m[1].trim(), spoiler: true });
    at = re.lastIndex;
  }
  if (at < s.length) out.push({ text: s.slice(at) });
  return out.filter((x) => x.media || x.text);
}

/* ---------- recommended for you (the home's row) ---------- */
const SEED_QUERY = `query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids, type: ANIME) { id recommendations(sort: [RATING_DESC, ID], perPage: 6) { nodes { rating mediaRecommendation { id type isAdult format seasonYear averageScore bannerImage title { userPreferred romaji } coverImage { large color } } } } } } }`;
/** The list's shows that say most of a taste: watching or seen, the best scored and the latest first (40 at most). */
export function seedsOf(list: { id: number; entry?: { status: string; score: number; completedAt?: { year?: number | null; month?: number | null; day?: number | null } | null } }[]): number[] {
  const when = (d?: { year?: number | null; month?: number | null; day?: number | null } | null) => (d?.year ?? 0) * 400 + (d?.month ?? 0) * 32 + (d?.day ?? 0);
  return list.filter((a) => a.entry && ['CURRENT', 'COMPLETED', 'REPEATING'].includes(a.entry.status))
    .sort((a, b) => (b.entry!.score - a.entry!.score) || (when(b.entry!.completedAt) - when(a.entry!.completedAt)) || (a.entry!.status === 'CURRENT' ? -1 : 1))
    .slice(0, 40).map((a) => a.id);
}
let forYouP: Promise<Rec[]> | null = null;
/** What AniList's users recommend beside the shows on the signed-in user's list, weighed together; nothing already on
 *  the list (any state). Once a session. */
export function forYou(adult = false): Promise<Rec[]> {
  forYouP ??= (async () => {
    const list = await myList(undefined, { prio: 2 }); const ids = seedsOf(list); if (!ids.length) return [];
    const d = await gql<{ Page: { media: RawDetail[] } }>(SEED_QUERY, { ids }, true, false, { prio: 2 });
    return weighRecs(d.Page?.media ?? [], new Set(list.map((a) => a.id)), adult).slice(0, 24);
  })();
  forYouP.catch(() => { forYouP = null; });
  return forYouP;
}
