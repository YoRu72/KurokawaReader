// The anime awards the app knows (their winners: awardsData.json, read by awards.ts), apart so a list of them costs nothing.
export type AwardSource = 'crunchyroll' | 'taaf' | 'jmaf' | 'r_anime' | 'animation_kobe';
/** Each award's name, short name and weight (which shows first). */
export const SOURCES: Record<AwardSource, { name: string; short: string; prestige: number }> = {
  crunchyroll: { name: 'Crunchyroll Anime Awards', short: 'CR', prestige: 100 },
  taaf: { name: 'Tokyo Anime Award Festival', short: 'TAAF', prestige: 95 },
  jmaf: { name: 'Japan Media Arts Festival', short: 'JMAF', prestige: 90 },
  r_anime: { name: 'r/anime Awards', short: 'r/anime', prestige: 70 },
  animation_kobe: { name: 'Animation Kobe', short: 'Kobe', prestige: 60 },
};
