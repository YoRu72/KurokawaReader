// The further facts of a show's page, as they are asked of AniList: its tags, how its watchers keep and score it, its
// related works with covers — and the works related to those, few words each, so a chain of seasons is walked without
// another request —, its characters with their voices, what is recommended beside it, who made it. In the same request as the page
// itself (anilist.ts WHOLE_SHOW): AniList counts the two together as one, and one alone was half of what a page cost.
import { CREW_FIELDS } from './staff';

const VA = 'id name { full native }';
export const MORE_FIELDS = `tags { name rank isMediaSpoiler isGeneralSpoiler isAdult }
  stats { statusDistribution { status amount } scoreDistribution { score amount } }
  relations { edges { relationType(version: 2) node { id type format episodes status seasonYear averageScore siteUrl title { userPreferred romaji english native } coverImage { large } startDate { year }
    relations { edges { relationType(version: 2) node { id type format episodes status seasonYear startDate { year } title { userPreferred romaji english native } } } } } } }
  characters(sort: [ROLE, RELEVANCE, ID], perPage: 25) { edges { role node { id siteUrl favourites name { full native } image { large medium } } ja: voiceActors(language: JAPANESE, sort: [RELEVANCE, ID]) { ${VA} } en: voiceActors(language: ENGLISH, sort: [RELEVANCE, ID]) { ${VA} } } }
  recommendations(sort: [RATING_DESC, ID], perPage: 16) { nodes { rating mediaRecommendation { id type isAdult format seasonYear averageScore title { userPreferred romaji } coverImage { large color } } } }
  ${CREW_FIELDS}`;
