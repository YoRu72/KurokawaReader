// The Updates page's rows: under each day the manga that brought something, those with chapters left to read first, each
// with its chapters of that day; and what the page remembers (its filter, when it was last looked at).
import { keep, type Keep } from './keep';
import type { ChapterRow } from './types';
import type { LogRow, UpdateDay, UpdateFlag, UpdateItem } from './updates';

export interface UpdateLine { key: string; day: number; work: UpdateDay['works'][number]['work']; title: string; /** The first to read first. */ items: UpdateItem[]; unread: UpdateItem[]; fresh: boolean }
export interface UpdateRows { day: number; at: number; n: number; rows: UpdateLine[] }
const first = (a: UpdateItem, b: UpdateItem): number => (a.row.n ?? Infinity) - (b.row.n ?? Infinity) || a.row.f - b.row.f;
export function updateRows(days: readonly UpdateDay[]): UpdateRows[] {
  return days.map((d) => {
    const rows = d.works.map((w): UpdateLine => { const items = [...w.items].sort(first), unread = items.filter((i) => !i.read); return { key: `${d.day} ${w.key}`, day: d.day, work: w.work, title: w.title, items, unread, fresh: unread.some((i) => i.fresh) }; });
    return { day: d.day, at: d.at, n: d.n, rows: [...rows.filter((r) => r.unread.length), ...rows.filter((r) => !r.unread.length)] };
  });
}
/** Its number, a run of numbers, or a few that do not follow each other: [from, to] pairs, the lowest first. */
export function runs(numbers: readonly number[]): [number, number][] {
  const out: [number, number][] = []; for (const n of [...new Set(numbers)].sort((a, b) => a - b)) { const l = out[out.length - 1]; if (l && Number.isInteger(n) && Number.isInteger(l[1]) && n === l[1] + 1) l[1] = n; else out.push([n, n]); } return out;
}
/** What was found, as the chapter a download is made of: that release at that source. */
export const chapterOf = (r: LogRow): ChapterRow => ({
  key: r.k, number: r.n ?? null, ...(r.t ? { title: r.t } : {}), order: 0,
  releases: [{ id: `${r.s}|${r.u}`, lang: r.l, groups: r.g ?? [], edition: 'main', ...(r.at ? { at: r.at } : {}), access: 'open', places: [{ sourceId: r.s, url: r.u }], covers: 'whole' }],
});

export interface UpdatesView { filter: Partial<Record<UpdateFlag, 1>>; /** Categories left out ('': manga in none), and whether chapters of groups left out are listed: the count of what is new takes them too. */ catsOut?: string[]; groupsOut?: boolean; /** When the page was last looked at: what came later counts as new (freshCount). */ seenAt: number }
export async function updatesView(k: Keep = keep()): Promise<UpdatesView> { const v = await k.get<Partial<UpdatesView>>('updview'); return { filter: v?.filter ?? {}, seenAt: v?.seenAt ?? 0, catsOut: v?.catsOut ?? [], groupsOut: v?.groupsOut === true }; }
export const saveUpdatesView = (p: Partial<UpdatesView>, k: Keep = keep()): Promise<unknown> => k.change<UpdatesView>('updview', (v) => ({ filter: {}, seenAt: 0, ...v, ...p }));
