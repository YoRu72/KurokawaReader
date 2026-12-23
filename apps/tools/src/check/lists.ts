// Changes of the person's lists that could not be sent when they were made (no network, the service busy): AniList for
// anime and for manga, MyAnimeList, episodes watched, plays for the tracking services. Each part keeps its own queue and
// its own rules of what is still true when it is sent; here they are only asked to try again, all in one round, and only
// while something waits. Nothing is given up here.
import { getSettings } from '../settings';
import { queue } from '../sync/store';
import { SERVICES } from '../sync/types';
import type { Check } from './clock';

const HOUR = 3_600_000;
const kept = (k: string): Record<string, unknown> => { try { const x = JSON.parse(localStorage.getItem(k) ?? '{}') as unknown; return x && typeof x === 'object' ? (x as Record<string, unknown>) : {}; } catch { return {}; } };
const size = (x: unknown): number => (x && typeof x === 'object' ? Object.keys(x).length : 0);

interface Line { name: string; waits: () => number; send: () => Promise<unknown> }
const lines = (): Line[] => [
  { name: 'anilist', waits: () => size(getSettings().anilistPending), send: async () => (await import('../anilist')).flushPending() },
  { name: 'manga', waits: () => Object.values(kept('kt.tmp.mangaAlPending')).reduce<number>((n, x) => n + size(x), 0), send: async () => (await import('../manga/alManga')).flushManga() },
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
    const left = unsent(); return left && left >= was ? { ended: 'failed', why: 'unsent' } : { ended: 'ok', found: was - left };
  },
});
