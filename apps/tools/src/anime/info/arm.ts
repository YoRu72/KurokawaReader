// The id host: which number a show has on each of the other sites.
import { idNum } from './anizip';
import type { Source } from './types';

const DAY = 86400000;
export const arm: Source = {
  id: 'arm', host: 'arm.haglund.dev', wait: 5500,
  url: (id) => (id > 0 ? `https://arm.haglund.dev/api/v2/ids?source=anilist&id=${id}` : null),
  read(body) {
    const j = JSON.parse(body) as Record<string, unknown> | null; if (j === null) return { none: true }; if (typeof j !== 'object') throw new Error('not an answer');
    return { ids: { anidb: idNum(j.anidb), kitsu: idNum(j.kitsu), mal: idNum(j.myanimelist), imdb: typeof j.imdb === 'string' && /^tt\d+$/.test(j.imdb) ? j.imdb : undefined, tmdb: idNum(j.themoviedb), tvdb: idNum(j.thetvdb), livechart: idNum(j.livechart) } };
  },
  // (A show just added gets its numbers one site at a time: one still without them is looked up again soon.)
  fresh: (p, now) => { const age = now - p.at; return !p.stale && age >= 0 && age < (p.ids?.anidb && p.ids.mal && (p.ids.imdb || p.ids.tmdb) ? 60 : 1) * DAY; },
};
