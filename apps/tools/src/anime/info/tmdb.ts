// The film database's words for a show in the app's language (its summary, its episodes' titles and summaries), with the
// reader's own key only: without one, or with the app in English — which every other service writes already —, nothing is
// asked. It counts seasons its own way, so an episode is matched by the day it aired, never by its number alone; when
// most of a show's days do not agree, none of its episodes' words are taken.
import { getLang } from '../../i18n';
import { tmdbGet, tmdbKey, tmdbLang, img } from '../../tv/tmdb';
import { realTitle, summaryText } from './anizip';
import { merged, inLanguage } from './merge';
import { peek } from './store';
import type { Answer, EpPart, Source, Texts } from './types';

const DAY = 86400000; const SHARE = 0.8;
type Ep = { air_date?: string | null; episode_number?: number; name?: string; overview?: string; still_path?: string | null };
type Season = { season_number: number; air_date?: string | null; episode_count?: number; overview?: string; episodes?: Ep[] };
type Show = { overview?: string; first_air_date?: string; release_date?: string; genres?: { id: number }[]; seasons?: Season[] } & Record<string, unknown>;
const dayOf = (s: string | null | undefined): number => { const n = s ? Date.parse(`${s.slice(0, 10)}T00:00:00Z`) : NaN; return n / DAY; };

/** Each of the show's episodes and theirs that aired the same day, or a day off where time zones differ; null when fewer
 *  than eight in ten that have aired find one. Two of one day are paired in their order. */
export function byDate<T extends { air_date?: string | null }>(own: [number, string | undefined][], theirs: T[], now = Date.now()): Map<number, T> | null {
  const mine = own.map(([n, d]): [number, number] => [n, dayOf(d)]).filter(([, d]) => d * DAY <= now).sort((a, b) => a[1] - b[1] || a[0] - b[0]); if (!mine.length) return null;
  const at = new Map<number, T[]>(); for (const x of theirs) { const d = dayOf(x.air_date); if (!isNaN(d)) at.set(d, [...(at.get(d) ?? []), x]); }
  // (A daily show a day off throughout would else be paired with its neighbours: the shift that fits most goes first.)
  const fits = (by: number) => mine.filter(([, d]) => at.has(d + by)).length; const turns = [0, -1, 1].sort((a, b) => fits(b) - fits(a));
  const out = new Map<number, T>(); for (const by of turns) for (const [n, d] of mine) { if (out.has(n)) continue; const x = at.get(d + by)?.shift(); if (x) out.set(n, x); }
  return out.size / mine.length >= SHARE ? out : null;
}

export const tmdb: Source = {
  id: 'tmdb', host: 'api.themoviedb.org',
  url: (id) => (id > 0 && getLang() !== 'en' && tmdbKey() && merged(peek(id)).ids.tmdb ? 'https://api.themoviedb.org/3' : null),
  read: () => { throw new Error('asked in parts'); },
  async load(id, _get, h) {
    const lang = getLang() as keyof Texts; const language = tmdbLang(); const i = merged(peek(id)); const none: Answer = { none: true, lang }; if (!h?.kind) return none;
    const path = `/${h.kind}/${i.ids.tmdb}`; const show = await tmdbGet<Show>(path, { language });
    const began = Number((show.release_date || show.first_air_date || '').slice(0, 4)); const off = h.year && began ? began - h.year : 0;
    // (The number does not say whether it is a film's or a series': only an animated title that had begun by then.)
    if (!(show.genres ?? []).some((g) => g.id === 16) || off > 1 || (h.kind === 'movie' && off < -1)) return none;
    const say = (s: string | undefined): Texts | undefined => { const v = summaryText(s); return v && inLanguage(v, lang) ? { [lang]: v } : undefined; };
    let about = say(show.overview); const eps: Record<string, EpPart> = {};
    if (h.kind === 'tv') {
      const own = [...i.eps].map(([n, e]): [number, string | undefined] => [n, e.air]); const days = own.map(([, d]) => dayOf(d)).filter((d) => !isNaN(d));
      // (Every season that could hold them; a show kept as one here and as twenty there needs all twenty.)
      const all = (show.seasons ?? []).filter((s) => s.season_number > 0 && s.air_date).sort((a, b) => dayOf(a.air_date) - dayOf(b.air_date)); const from = Math.min(...days) - 1, to = Math.max(...days) + 1;
      const want = days.length ? all.filter((s, k) => dayOf(s.air_date) <= to && !(all[k + 1] && dayOf(all[k + 1].air_date) <= from)) : [];
      const got: (Ep & { of: Season })[] = [];
      for (let k = 0; k < want.length; k += 20) {
        const part = want.slice(k, k + 20); const r = await tmdbGet<Show>(path, { language, append_to_response: part.map((s) => `season/${s.season_number}`).join(',') });
        for (const s of part) { const full = r[`season/${s.season_number}`] as Season | undefined; got.push(...(full?.episodes ?? []).map((e) => ({ ...e, of: full! }))); }
      }
      const pairs = byDate(own, got);
      for (const [n, e] of pairs ?? []) {
        const name = realTitle(e.name); const o = say(e.overview); const pic = img(e.still_path, 'w300');
        const x: EpPart = { ...(name && inLanguage(name, lang) ? { t: { [lang]: name } } : {}), ...(o ? { o } : {}), ...(pic ? { img: pic } : {}) }; if (Object.keys(x).length) eps[n] = x;
      }
      // (A later season's page: that season's own words, where it has any.)
      const of = [...new Set([...(pairs?.values() ?? [])].map((e) => e.of))]; if (of.length === 1 && of[0].season_number > 1) about = say(of[0].overview) ?? about;
    }
    return { lang, eps, ...(about ? { about } : {}) };
  },
  fresh: (p, now, h) => { const age = now - p.at; return !p.stale && p.lang === getLang() && age >= 0 && age < (h?.airing ? 3 : 30) * DAY; },
};
