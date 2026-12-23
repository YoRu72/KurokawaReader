// The schedule service's days, asked for by the week's list and by the month calendar alike: two lists a day (the
// streaming services', the US channels'), kept half an hour, the week's on the device too. A service that is away is not
// asked for every day of a month: after four failures and no answer it is taken as away.
import { ask, scaled } from './tvCache';
import type { MazeEp, MazeShow } from './calendarCore';

const KEEP = 30 * 60_000;
const slimShow = (s: MazeShow): MazeShow => ({ id: s.id, name: s.name, image: s.image?.medium ? { medium: s.image.medium } : null, externals: { imdb: s.externals?.imdb ?? null }, network: s.network ? { name: s.network.name } : null, webChannel: s.webChannel ? { name: s.webChannel.name } : null });
/** The episodes of shows the catalogue can open (with an IMDb id), and only what the lists use of them. */
const read = (j: unknown): MazeEp[] => { if (!Array.isArray(j)) throw new SyntaxError('no list'); return (j as MazeEp[]).flatMap((e) => { const s = e?._embedded?.show ?? e?.show; return s?.externals?.imdb && e.airstamp ? [{ id: e.id, season: e.season, number: e.number, name: e.name, airstamp: e.airstamp, show: slimShow(s) }] : []; }); };

/** One list. A «too many requests» is asked again (twice), as the service asks callers to. */
async function list(url: string, keep: boolean, part?: (v: MazeEp[]) => void): Promise<MazeEp[]> {
  for (let i = 0; ; i++) { try { return await ask(url, { ttl: KEEP, read, keep, part }); } catch (e) { if (i >= 2 || (e as Error)?.message !== 'HTTP 429') throw e; await new Promise((r) => setTimeout(r, scaled(1500 * (i + 1)))); } }
}
export interface Days { eps: MazeEp[][]; /** The days a list of which did not come, and why. */ missing: string[]; why?: unknown; /** Every one of those is here as it was last time. */ old: boolean }
export interface DaysOpts { keep?: boolean; live?: () => boolean; at?: number; part?: (d: Days) => void; count?: (done: number, total: number) => void }
/** The lists of these days (YYYY-MM-DD), `at` a time (three); `part` as they come, an older copy first where one is kept.
 *  Throws when nothing came at all. */
export async function mazeDays(days: string[], o: DaysOpts = {}): Promise<Days> {
  const urls = days.flatMap((d) => [`https://api.tvmaze.com/schedule/web?date=${d}`, `https://api.tvmaze.com/schedule?country=US&date=${d}`]);
  const got: (MazeEp[] | undefined)[] = []; const bad = new Map<number, unknown>(); let done = 0; let ok = 0; let at = 0; let why: unknown;
  const now = (): Days => ({ eps: got.filter((x): x is MazeEp[] => !!x), missing: [...new Set([...bad.keys()].sort((a, b) => a - b).map((i) => days[i >> 1]))], why, old: [...bad.keys()].every((i) => !!got[i]) });
  const live = o.live ?? (() => true); o.count?.(0, urls.length);
  await Promise.all(Array.from({ length: Math.min(o.at ?? 3, urls.length) }, async () => {
    while (at < urls.length && live()) {
      const i = at++;
      if (bad.size >= 4 && !ok) { bad.set(i, why); o.count?.(++done, urls.length); continue; }
      try { got[i] = await list(urls[i], !!o.keep, (v) => { got[i] = v; o.part?.(now()); }); ok++; } catch (e) { bad.set(i, e); why ??= e; }
      o.count?.(++done, urls.length); if (live()) o.part?.(now());
    }
  }));
  if (!ok && !got.some(Boolean) && bad.size) throw why; return now();
}
