// Changes of the person's lists that could not be sent when they were made (no network, the service busy): AniList for
// anime and for manga, MyAnimeList, episodes watched, plays for the tracking services. Each part keeps its own queue and
// its own rules of what is still true when it is sent; here they are only asked to try again, all in one round, and only
// while something waits. Nothing is given up here.
import { mangaPrefs } from '../manga/prefs';
import { getSettings } from '../settings';
import { queue } from '../sync/store';
import { SERVICES } from '../sync/types';
import type { Check } from './clock';

const HOUR = 3_600_000;
const kept = (k: string): Record<string, unknown> => { try { const x = JSON.parse(localStorage.getItem(k) ?? '{}') as unknown; return x && typeof x === 'object' ? (x as Record<string, unknown>) : {}; } catch { return {}; } };
const size = (x: unknown): number => (x && typeof x === 'object' ? Object.keys(x).length : 0);

/** Since when each one has not been sent: after a day it is told, once, and no more as soon as it is. */
const LATE = 'kt.tmp.checks.unsent', DAY = 24 * HOUR; const LABEL: Record<string, string> = { mal: 'MyAnimeList', trakt: 'Trakt', simkl: 'Simkl' };
async function late(now = Date.now()): Promise<void> {
  const was = kept(LATE) as Record<string, number>, is: Record<string, number> = {}; for (const l of lines()) if (l.waits()) is[l.name] = typeof was[l.name] === 'number' ? was[l.name] : now;
  try { localStorage.setItem(LATE, JSON.stringify(is)); } catch { /* full */ } const N = Object.keys({ ...was, ...is }).length ? await import('../notify/notify') : null; if (!N) return;
  for (const name of Object.keys(was)) if (!is[name]) await N.gone('lists', name);
  const { t, localDigits } = await import('../i18n'), told = new Set(N.told().filter((r) => r.n.kind === 'lists' && r.at > now - 7 * DAY).map((r) => r.n.key));
  const l = lines().filter((x) => is[x.name] && now - is[x.name] >= DAY && !told.has(x.name)); if (l.length) await N.tell(l.map((x) => ({ kind: 'lists' as const, key: x.name, title: LABEL[x.name] ?? 'AniList', text: t('ntUnsent', { n: localDigits(x.waits()) }), open: '/settings/sync', acts: [{ id: 'signin' as const }, { id: 'later' as const }] })));
}

interface Line { name: string; waits: () => number; send: () => Promise<unknown> }
const lines = (): Line[] => [
  { name: 'anilist', waits: () => size(getSettings().anilistPending), send: async () => (await import('../anilist')).flushPending() },
  { name: 'manga', waits: () => (mangaPrefs().tracking ? Object.values(kept('kt.tmp.mangaAlWaits')).reduce<number>((n, x) => n + size(x), 0) : 0), send: async () => (await import('../manga/alManga')).flushManga() },
  { name: 'mal', waits: () => size(kept('kt.tmp.malPending')), send: async () => (await import('../anime/mal')).malFlush() },
  { name: 'watched', waits: () => size(kept('kt.tmp.animeWatchPending')), send: async () => (await import('../anime/progress')).flushWatched() },
  ...SERVICES.map((s): Line => ({ name: s, waits: () => queue(s).length, send: async () => (await import('../sync/scrobble')).flushQueue(s) })),
];
/** How many changes wait to be sent, in all. */
export const unsent = (): number => lines().reduce((n, l) => n + l.waits(), 0);
export const lists = (): Check => ({
  id: 'lists', own: true, every: () => (unsent() ? HOUR : 0),
  async run({ signal }) {
    const was = unsent(); for (const l of lines()) { if (signal.aborted) return { ended: 'cut' }; if (l.waits()) await l.send().catch((e: unknown) => console.warn('lists', l.name, e)); }
    await late().catch((e: unknown) => console.warn('lists', e));
    const left = unsent(); return left && left >= was ? { ended: 'failed', why: 'unsent' } : { ended: 'ok', found: was - left };
  },
});
