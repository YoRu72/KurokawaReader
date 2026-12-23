// TV & Movies → Discover: the profile's own rows from the tracking services it is signed in to — on Trakt, its
// watchlist, its next episodes (the calendar of the shows it watches, two weeks ahead) and Trakt's recommendations of
// films and of series; on Simkl, what it watches, what it plans to watch, its next episodes (Simkl's open calendar
// matched to those two lists) and Simkl's trending today (this one needs only the client id). Posters by IMDb id from
// the open catalogue's picture service (no TMDB key). Each row is a home row like the others (hidden, moved on a
// computer). Loaded only when a service's application values are here.
import { t, localDigits, dateLocale } from '../i18n';
import { navigate } from '../router';
import { rail, poster } from '../ui/discover';
import { withMenu, type HomeRow } from './libraryUi';
import { isSeen } from '../tv/library';
import { suggested } from '../library/hideSeen';
import * as X from '../sync/extra';

const PER_ROW = 24;
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** Where a title opens: a film or a series by IMDb id; an anime by its AniList id, else searched by its name. */
export function openItem(x: X.TItem): void {
  if (x.anime && x.anilist) navigate(`/anime/${x.anilist}`);
  else if (x.imdb) navigate(`/tv/${x.type}/${x.imdb}`);
  else navigate(`/anime?tab=search&q=${encodeURIComponent(x.name)}`);
}
export function itemCard(x: X.TItem, sub?: string): HTMLElement {
  const c = poster({ key: x.imdb ?? `mal:${x.mal ?? x.anilist ?? x.name}`, image: x.poster, title: x.name, sub: sub ?? (x.year ? String(x.year) : ''), watched: !!x.imdb && isSeen(x.imdb), onClick: () => openItem(x) });
  return x.imdb ? withMenu(c, { kind: 'tv', id: x.imdb, type: x.type, name: x.name, ...(x.poster ? { poster: x.poster } : {}), ...(x.year ? { year: String(x.year) } : {}) }) : c;
}
const dedupe = (l: X.TItem[]): X.TItem[] => { const s = new Set<string>(); return l.filter((x) => { const k = x.imdb ?? `m${x.mal ?? x.simkl}`; if (s.has(k)) return false; s.add(k); return true; }); };

/** The rows, each filled as its answer comes; a row with nothing to show stays hidden. `done`: the titles the home
 *  leaves out, kept from the services' suggestions only: the reader's own lists there show everything. */
export function trackRows(live: () => boolean, done: (x: { id: string }) => boolean = () => false): HomeRow[] {
  const out: HomeRow[] = [];
  const row = (key: string, label: string, ic: string, ask: () => Promise<X.TItem[]>, min = 1, sub?: (x: X.TItem) => string, seeAll?: () => void, fits: (l: X.TItem[]) => X.TItem[] = (l) => l) => {
    const r = rail(label, ic, { count: 6, ...(seeAll ? { seeAll } : {}) }); r.el.dataset.row = key; r.el.classList.add('trk-rail');
    const load = () => ask().then((l) => { if (!live()) return; const all = dedupe(l); const d = fits(all); if (all.length < min || !d.length) { r.el.hidden = true; return; } r.fill(d.slice(0, PER_ROW).map((x) => itemCard(x, sub?.(x)))); }, (e) => { if (live()) r.fail(`${label}: ${String((e as Error)?.message ?? e)}`, e); });
    r.reload = () => void load(); void load();
    out.push({ key, el: r.el, label });
  };
  const epSub = (x: X.TItem) => `S${localDigits(String(x.season).padStart(2, '0'))}E${localDigits(String(x.episode).padStart(2, '0'))} · ${new Date(x.at!).toLocaleDateString(dateLocale('data'), { day: 'numeric', month: 'short' })}`;
  const pick = (l: X.TItem[]) => suggested(l, done);
  if (X.traktIn()) {
    row('trakt-wl', t('trkRowWl'), 'bookmark', () => X.traktWatchlist(), 4);
    row('trakt-up', t('trkRowUp'), 'calendar', () => X.myShowsCalendar(day(Date.now()), 14), 1, epSub);
    row('trakt-rec-m', t('trkRowRecM'), 'film', () => X.recommendations('movie'), 4, undefined, undefined, pick);
    row('trakt-rec-s', t('trkRowRecS'), 'tv', () => X.recommendations('series'), 4, undefined, undefined, pick);
  }
  if (X.simklIn()) {
    const lists = () => void import('./simklLists').then((m) => m.simklListsSheet());
    row('simkl-watching', t('skRowWatching'), 'playCircle', async () => (await X.simklAll()).filter((x) => x.status === 'watching').sort((a, b) => (b.at ?? '').localeCompare(a.at ?? '')), 1, undefined, lists);
    row('simkl-plan', t('skRowPlan'), 'bookmark', async () => (await X.simklAll()).filter((x) => x.status === 'plantowatch').sort((a, b) => (b.at ?? '').localeCompare(a.at ?? '')), 1, undefined, lists);
    row('simkl-up', t('skRowUp'), 'calendar', async () => { const [cal, mine] = await Promise.all([X.simklCalendar(), X.simklAll()]); const now = new Date(); now.setHours(0, 0, 0, 0); return X.mineOf(cal, mine, now.getTime(), now.getTime() + 30 * 86400_000); }, 1, (x) => (x.episode ? epSub({ ...x, season: x.season ?? 1 }) : ''));
  }
  if (X.simklReady()) row('simkl-trend', t('skRowTrend'), 'chart', () => X.simklTrending(), 4, undefined, undefined, pick);
  return out;
}
