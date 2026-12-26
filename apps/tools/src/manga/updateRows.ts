import { keep, type Keep } from './keep';
import type { ChapterRow } from './types';
import type { LogRow, UpdateDay, UpdateFlag, UpdateItem } from './updates';

export interface UpdateLine { key: string; day: number; work: UpdateDay['works'][number]['work']; title: string; items: UpdateItem[]; unread: UpdateItem[]; fresh: boolean }
export interface UpdateRows { day: number; at: number; n: number; rows: UpdateLine[] }
const first = (a: UpdateItem, b: UpdateItem): number => (a.row.n ?? Infinity) - (b.row.n ?? Infinity) || a.row.f - b.row.f;
export function updateRows(days: readonly UpdateDay[]): UpdateRows[] {
  return days.map((d) => {
    const rows = d.works.map((w): UpdateLine => { const items = [...w.items].sort(first), unread = items.filter((i) => !i.read); return { key: `${d.day} ${w.key}`, day: d.day, work: w.work, title: w.title, items, unread, fresh: unread.some((i) => i.fresh) }; });
    return { day: d.day, at: d.at, n: d.n, rows: [...rows.filter((r) => r.unread.length), ...rows.filter((r) => !r.unread.length)] };
  });
}
export function runs(numbers: readonly number[]): [number, number][] {
  const out: [number, number][] = []; for (const n of [...new Set(numbers)].sort((a, b) => a - b)) { const l = out[out.length - 1]; if (l && Number.isInteger(n) && Number.isInteger(l[1]) && n === l[1] + 1) l[1] = n; else out.push([n, n]); } return out;
}
export const chapterOf = (r: LogRow): ChapterRow => ({
  key: r.k, number: r.n ?? null, ...(r.t ? { title: r.t } : {}), order: 0,
  releases: [{ id: `${r.s}|${r.u}`, lang: r.l, groups: r.g ?? [], edition: 'main', ...(r.at ? { at: r.at } : {}), access: 'open', places: [{ sourceId: r.s, url: r.u }], covers: 'whole' }],
});

export interface UpdatesView { filter: Partial<Record<UpdateFlag, 1>>; catsOut?: string[]; groupsOut?: boolean; seenAt: number }
export async function updatesView(k: Keep = keep()): Promise<UpdatesView> { const v = await k.get<Partial<UpdatesView>>('updview'); return { filter: v?.filter ?? {}, seenAt: v?.seenAt ?? 0, catsOut: v?.catsOut ?? [], groupsOut: v?.groupsOut === true }; }
export const saveUpdatesView = (p: Partial<UpdatesView>, k: Keep = keep()): Promise<unknown> => k.change<UpdatesView>('updview', (v) => ({ filter: {}, seenAt: 0, ...v, ...p }));
