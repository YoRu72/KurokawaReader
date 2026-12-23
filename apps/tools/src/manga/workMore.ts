// What a work is tied to, and what others liked beside it. Both are asked for by id so that each card says for itself
// whether it may be shown (policy.ts): a relation alone does not tell a work for adults from any other.
import type { Net } from '../anilist';
import { gql } from '../anilist';
import { mangaByIds } from './alManga';
import { kept } from './catalogue';
import { alFacts, type AlMedia } from './facts';
import { mdByIds } from './mangadex';
import { mayShow } from './policy';
import type { Work, WorkFacts } from './types';
import { buildWorks } from './works';

export interface Related { work: Work; /** How it is tied: AniList's or MangaDex's word for it. */ how: string }
const CARD = 'id idMal title { romaji english native userPreferred } synonyms coverImage { large extraLarge } bannerImage format status chapters volumes countryOfOrigin startDate { year } genres averageScore popularity isAdult tags { name rank }';
const card = (f: WorkFacts): Work => buildWorks([f]).works[0];

/** The works it is tied to: the story itself first, then what grew beside it. (Novels and films are not manga: left out.) */
export async function relatedOf(w: Work, net?: Net): Promise<Related[]> {
  const rel = (w.relations ?? []).filter((r) => /^(al|md):/.test(r.key)); if (!rel.length) return [];
  const facts = await kept(`rel:${w.key}:${rel.length}`, 7, async () => {
    const al = rel.filter((r) => r.key.startsWith('al:')).map((r) => Number(r.key.slice(3))), md = rel.filter((r) => r.key.startsWith('md:')).map((r) => r.key.slice(3));
    return [...(al.length ? (await mangaByIds(al, net)).map((x) => x.facts) : []), ...(md.length ? await mdByIds(md, net).catch(() => []) : [])];
  });
  const of = new Map<string, string>(); for (const r of rel) if (!of.has(r.key)) of.set(r.key, r.relation);
  const out: Related[] = []; const seen = new Set<string>([w.key]);
  for (const f of facts) { const c = card(f); const how = of.get(f.at) ?? of.get(c.key); if (!how || seen.has(c.key) || c.format === 'novel' || !mayShow(c, 'browse')) continue; seen.add(c.key); out.push({ work: c, how }); }
  const rank = (x: Related): number => { const i = ORDER.indexOf(kindOf(w, x)); return i < 0 ? 99 : i; }; return out.sort((a, b) => rank(a) - rank(b) || (a.work.year ?? 9999) - (b.work.year ?? 9999));
}
export type Tie = 'pilot' | 'series' | 'prequel' | 'sequel' | 'parent' | 'side' | 'spinoff' | 'alternative' | 'summary' | 'edition' | 'other';
const ORDER: Tie[] = ['pilot', 'series', 'prequel', 'sequel', 'parent', 'side', 'spinoff', 'alternative', 'edition', 'summary', 'other'];
/** What to call the tie. A one-shot and the series it grew into name each other. */
export function kindOf(w: Pick<Work, 'format'>, r: Related): Tie {
  const h = r.how.toLowerCase().replace(/[^a-z]+/g, '_'), same = /^(alternative|alternative_version|alternate_version|alternate_story|prequel|sequel|parent|based_on|preserialization|serialization|main_story)$/.test(h);
  if (h === 'preserialization' || (same && r.work.format === 'oneshot' && w.format !== 'oneshot')) return 'pilot'; if (h === 'serialization' || (same && w.format === 'oneshot' && r.work.format !== 'oneshot')) return 'series';
  if (h === 'prequel' || h === 'sequel') return h; if (h === 'parent' || h === 'main_story' || h === 'source' || h === 'based_on') return 'parent'; if (h === 'side_story') return 'side'; if (h === 'spin_off') return 'spinoff';
  if (/^alternat/.test(h)) return 'alternative'; if (h === 'summary' || h === 'compilation' || h === 'contains') return 'summary'; if (h === 'colored' || h === 'monochrome') return 'edition'; return 'other';
}

/** «More like this»: what its readers put beside it, on AniList. Kept for a week. */
export async function moreLike(w: Work, net?: Net): Promise<Work[]> {
  if (!w.ids.al) return []; const id = w.ids.al;
  const raw = await kept(`al:rec:${id}`, 7, async () => {
    const d = await gql<{ Media: { recommendations?: { nodes?: ({ rating?: number | null; mediaRecommendation?: (AlMedia & { type?: string }) | null } | null)[] | null } | null } | null }>(`query ($id: Int) { Media(id: $id, type: MANGA) { recommendations(perPage: 24, sort: [RATING_DESC]) { nodes { rating mediaRecommendation { type ${CARD} } } } } }`, { id }, true, false, net);
    return (d.Media?.recommendations?.nodes ?? []).filter((n) => n?.mediaRecommendation && n.mediaRecommendation.type !== 'ANIME' && (n.rating ?? 1) > 0).map((n) => alFacts(n!.mediaRecommendation!));
  });
  const tied = new Set((w.relations ?? []).map((r) => r.key)); return raw.map(card).filter((c) => c.format !== 'novel' && !tied.has(c.key) && c.key !== w.key && mayShow(c, 'browse'));
}
