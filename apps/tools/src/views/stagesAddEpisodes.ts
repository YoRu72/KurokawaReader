// The adding sheet (views/stagesAdd.ts) before the sheets Anime and TV & Movies already have: it asks which episodes,
// they find the releases and add them. How large it will be is told from what is here of the show, else from its length.
import { getSettings } from '../settings';
import type { Task } from '../engine/types';
import type { Anime } from '../anilist';
import { t, localDigits } from '../i18n';
import { toast } from '../ui/dom';
import { titleOf } from './anime';
import { openAddSheet, type AddEntry, type Measured } from './stagesAdd';

/** Megabytes a minute, as releases of each quality usually are. */
const RATE: Record<string, number> = { 2160: 120, 1080: 45, 720: 22, 480: 11 };
const each = (tasks: readonly Task[], minutes: number): number => {
  const one = tasks.filter((x) => x.state === 'done' && x.meta?.episode && !x.meta.batch && x.total > 0).map((x) => x.total); if (one.length) return one.reduce((n, x) => n + x, 0) / one.length;
  return (minutes || 24) * (RATE[getSettings().animeQuality] ?? RATE[1080]) * 1e6;
};
export interface EpisodesAdd { /** The next one to watch that is not here. */ at?: number; /** Those here or on their way are left out of the count. */ pending: ReadonlySet<number>; tasks: readonly Task[]; /** The show's own choices, when it has some. */ quality?: string; group?: string }

export function addAnime(a: Anime, aired: number, o: EpisodesAdd, run: { one(ep: number): void; range(from: number, to: number, missing: boolean): void; all(): void; /** The same, asking the quality, the group and the rest first. */ ask(from: number, to: number): void }): void {
  const seen = a.entry?.progress ?? 0; const list: AddEntry[] = Array.from({ length: Math.max(1, aired) }, (_, i) => ({ no: i + 1, label: t('episodeN', { n: localDigits(i + 1) }), seen: i + 1 <= seen }));
  const size = each(o.tasks.filter((x) => x.meta?.anilistId === a.id), a.duration ?? 24); const at = o.at ? o.at - 1 : undefined;
  openAddSheet({ section: 'anime', title: titleOf(a), list, quiet: true, ...(at !== undefined && list[at] ? { at, atLabel: list[at].label } : {}),
    measure: (ix): Measured => { const count = ix.filter((i) => o.pending.has(i + 1)).length; return { count, bytes: count * size, have: ix.length - count, missing: 0 }; },
    how: { icon: 'settings', text: () => { const q = o.quality ?? getSettings().animeQuality; return [q ? `${localDigits(q)}p` : t('stgAnyShort'), o.group].filter(Boolean).join(' · '); }, open: (_c, ix, close) => { close(); run.ask(ix[0] + 1, ix[ix.length - 1] + 1); } },
    add: async (ix, what) => { if (what === 'all') run.all(); else if (what === 'one') run.one(ix[0] + 1); else run.range(ix[0] + 1, ix[ix.length - 1] + 1, true); } });
}
export interface TvEp { season: number; episode: number }
export function addTv<E extends TvEp>(m: { title: string; minutes?: number; imdb: string }, eps: readonly E[], o: { at?: E; season?: number; pending: ReadonlySet<E>; seen(e: E): boolean; tasks: readonly Task[] }, run: (list: E[]) => Promise<unknown>): void {
  const list: AddEntry[] = eps.map((e) => ({ no: e.episode, label: `${t('tvSeasonN', { n: localDigits(e.season) })} · ${t('episodeN', { n: localDigits(e.episode) })}`, part: String(e.season), seen: o.seen(e) })); const size = each(o.tasks.filter((x) => x.meta?.imdbId === m.imdb), m.minutes ?? 45); const at = o.at ? eps.indexOf(o.at) : -1;
  openAddSheet({ section: 'tv', title: m.title, list, quiet: true, ...(at >= 0 ? { at, atLabel: list[at].label } : {}), part: { short: (p) => t('tvSeasonN', { n: localDigits(p) }), name: (p) => t('tvSeasonN', { n: localDigits(p) }) },
    measure: (ix): Measured => { const count = ix.filter((i) => o.pending.has(eps[i])).length; return { count, bytes: count * size, have: ix.length - count, missing: 0 }; },
    // (Season by season: each may come as one pack.)
    add: async (ix) => { const want = ix.map((i) => eps[i]).filter((e) => o.pending.has(e)); void (async () => { for (const s of new Set(want.map((e) => e.season))) await run(want.filter((e) => e.season === s)); })().catch((e: unknown) => toast(String((e as Error)?.message ?? e), 'error', 5000)); } });
}
