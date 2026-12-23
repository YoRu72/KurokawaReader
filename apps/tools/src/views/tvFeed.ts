// Discover's rows from the film and series database, with the reader's own key (tv/feed.ts holds the logic): the
// discovery queue's entry, what is trending today, the day's moods (turning with the hour), «Because you like» the
// genres this profile likes, the season's own mood, «Top rated», the day's decade and closing row, and a row of each
// original language chosen — every row ordered by the profile's taste.
import { h, icon } from '../ui/dom';
import { t, getLang, localDigits } from '../i18n';
import { navigate } from '../router';
import { getSettings } from '../settings';
import { rail } from '../ui/discover';
import * as T from '../tv/tmdb';
import * as F from '../tv/feed';
import { goneOf, learn, wholeRow } from '../tv/tmdbSeen';
import { tmdbPoster } from './tvTmdb';
import { tvGenreName } from './tvDiscover';
import * as lib from '../tv/library';
import { pk } from '../library/profiles';
import { netReason } from '../ui/netReason';

/** What was watched or put in the watchlist before the key was given (or never opened since) taught to the taste — a few
 *  titles each visit, each once, so a long history does not spend the key's requests at once. */
const DONE = 'kt.tv.taste.done';
async function backfill(max = 8): Promise<void> {
  let done: string[] = []; try { done = JSON.parse(localStorage.getItem(pk(DONE)) ?? '[]') as string[]; } catch { /* none */ }
  const seen = Object.entries(lib.seen()).sort((p, q) => q[1] - p[1]).map(([k]) => k.split(':')[0]);
  const wl = lib.watchlist().map((x) => x.id);
  const todo = [...new Set([...seen, ...wl])].filter((id) => /^tt\d+$/.test(id) && !done.includes(id)).slice(0, max);
  for (const id of todo) {
    const wlOf = lib.watchlist().find((x) => x.id === id); const series = wlOf ? wlOf.type === 'series' : Object.keys(lib.seen()).some((k) => k.startsWith(`${id}:`));
    const hit = await T.findId(id, series).catch(() => undefined); if (hit === undefined) return; // (the database not answering: tried again next visit)
    if (hit) { const tm = await T.title(hit.kind, hit.id).catch(() => null); if (!tm) return;
      F.remember({ kind: seen.includes(id) ? 'watched' : 'watchlist', key: `${tm.kind}:${tm.id}`, meta: { genres: tm.genreIds, language: tm.language, decade: F.decadeOf(tm.year), cast: tm.cast.slice(0, 5).map((c) => c.id) } }); }
    done.push(id); try { localStorage.setItem(pk(DONE), JSON.stringify(done.slice(-2000))); } catch { /* full */ }
  }
}

const SESSION: Record<F.Bucket, string> = { morning: 'tmMorning', afternoon: 'tmAfternoon', evening: 'tmTonight', late: 'tmLateNight' };
export const langName = (code: string): string => { try { return new Intl.DisplayNames([getLang()], { type: 'language' }).of(code) ?? code; } catch { return code; } };
/** Films and series of one query, one of each in turn, without what was voted down. */
const both = (params: (k: T.TmdbKind) => Record<string, string>) => async (page: number): Promise<T.TmdbCard[]> => {
  let bad = 0; let why: unknown; const [mv, tv] = await Promise.all((['movie', 'tv'] as const).map((k) => T.discover(k, params(k), page).catch((e) => { bad++; why = e; return [] as T.TmdbCard[]; }))); if (bad === 2) throw why;
  const out: T.TmdbCard[] = []; for (let i = 0; i < Math.max(mv.length, tv.length); i++) { if (tv[i]) out.push(tv[i]); if (mv[i]) out.push(mv[i]); }
  return out;
};
/** `done`: the titles the home leaves out (library/hideSeen.ts). */
export function feedRows(live: () => boolean, done: (x: { id: string }) => boolean = () => false, now = new Date()): HTMLElement {
  // (Its own heading first: the home layout names a row by the first title in it — views/libraryUi.ts.)
  const box = h('div', { class: 'tm-feed' }, h('div', { class: 'dc-head tm-feed-head' }, h('span', { class: 'dc-head-ic' }, icon('heart')), h('h3', { class: 'dc-title' }, t('tmForYou'))));
  const a = F.buildAffinity(F.events()); const down = F.votes();
  let gone = goneOf(done); const fits = (c: T.TmdbCard) => down[`${c.kind}:${c.id}`] !== 'down' && !!c.poster && !gone(c) && F.genresKept([c]).length > 0; const asks: (() => void)[] = [];
  const keep = (cs: T.TmdbCard[]) => F.rankByTaste(cs.filter(fits), a).slice(0, 20);
  const row = (title: string, ic: string, ask: (page: number) => Promise<T.TmdbCard[]>, key: string) => {
    const r = rail(title, ic); r.el.classList.add('tm-feed-row'); r.el.dataset.row = key; box.append(r.el);
    r.reload = () => void wholeRow(ask, fits).then((cs) => { if (live()) r.fill(keep(cs).map((c) => tmdbPoster(c))); }).catch((e) => { if (!live()) return; if (/HTTP 401/.test(String((e as Error)?.message ?? e))) r.el.hidden = true; else r.fail(netReason(e), e); });
    r.reload(); asks.push(r.reload);
  };
  // (The queue's door: a wide button, first.)
  box.append(h('button', { type: 'button', class: 'tm-queue-door', onclick: () => navigate('/tv?tab=queue') }, icon('thumbUp'), h('span', { class: 'grow' }, h('b', null, t('tmQueue')), h('small', null, t('tmQueueHint'))), icon('chevronRight')));
  row(t('tmTrending'), 'flash', (p) => T.trending('all', 'day', p), 'trending');
  row(t('tmTopRated'), 'star', both((k) => F.anchorParams('topRated', k)), 'top-rated');
  const season = F.seasonalOf(now);
  if (season) row(t(`tmSeason_${season.id}` as 'tmTonight'), 'calendar', both((k) => F.seasonalParams(season, k, now)), `season-${season.id}`);
  const { bucket, moods } = F.pickMoods(now, season ? 2 : 3, season?.kin);
  for (const m of moods) row(`${t(SESSION[bucket] as 'tmTonight')} · ${t(`tmMood_${m.id}` as 'tmTonight')}`, 'star', both((k) => F.moodParams(m, k)), `mood-${m.id}`);
  for (const g of F.topGenres(a, 2)) {
    const name = F.GENRE_NAME[g]; if (!name) continue;
    row(t('tmBecause', { genre: tvGenreName(name) }), 'heart', both((k) => ({ with_genres: String(k === 'tv' ? F.tvGenreOf(g) : g), sort_by: 'popularity.desc', 'vote_count.gte': '200' })), `genre-${g}`);
  }
  const decade = F.pickDecade(a, now);
  row(t('tmBestOf', { decade: localDigits(decade.slice(0, 4)) }), 'calendar', both((k) => F.decadeParams(decade, k)), `decade-${decade}`);
  for (const l of F.homeLangs(getSettings().tvHomeLangs, getLang()))
    row(t('tmLangRow', { lang: langName(l) }), 'translate', both(() => ({ with_original_language: l, sort_by: 'popularity.desc', 'vote_count.gte': '30' })), `lang-${l}`);
  const close = F.closingAnchor(now);
  row(t(`tmAnchor_${close}` as 'tmTonight'), 'star', both((k) => F.anchorParams(close, k)), `anchor-${close}`);
  void backfill();
  // (A finished title's number learned just now: the rows drawn again without it, from the answers kept.)
  void learn(done).then((n) => { if (n && live()) { gone = goneOf(done); for (const f of asks) f(); } });
  return box;
}
