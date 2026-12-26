import { editInfo, type WorkInfo } from './known';
import type { Keep } from './keep';
import { marked, sourceMarks } from './releaseMarks';
import type { ChapterKey, Release } from './types';
import type { LogRow } from './updates';

export type Bell = 'all' | 'lang' | 'official' | 'none';
export const BELLS: readonly Bell[] = ['all', 'lang', 'official', 'none'];
export const bellOf = (i: Pick<WorkInfo, 'bell'> | undefined): Bell => (i?.bell && BELLS.includes(i.bell) ? i.bell : 'lang');
export const official = (r: Pick<Release, 'marks'>): boolean => marked(r, 'official') || marked(r, 'publisher');
export const press = (s: { name?: string; pkg?: string } | undefined): boolean => !!s && sourceMarks(s).includes('publisher');

export async function setBell(work: string, b: Bell, k?: Keep): Promise<WorkInfo> {
  const i = await editInfo(work, { bell: b === 'lang' ? undefined : b, offTop: undefined }, k); try { window.dispatchEvent(new CustomEvent('kt-manga-bell', { detail: work })); } catch { } return i;
}

export type DueRow = LogRow & { q?: 1; late?: 1 };
export const toTell = (rows: readonly DueRow[]): DueRow[] => rows.filter((r) => !r.q);
export const toGet = (rows: readonly DueRow[]): DueRow[] => rows.filter((r) => !r.late);
export function joinDue(old: readonly DueRow[], now: readonly DueRow[]): DueRow[] {
  const was = new Map(old.map((r) => [r.k, r])); return [...old.filter((r) => !now.some((n) => n.k === r.k)), ...now.map((n) => { const o = was.get(n.k); if (!o) return n; const { q, late, ...r } = n; return { ...r, ...(q && o.q ? { q: 1 as const } : {}), ...(late && o.late ? { late: 1 as const } : {}) }; })];
}

export interface News {
  bell: Bell; rows: readonly LogRow[]; foreign: ReadonlySet<ChapterKey>;
  now: readonly LogRow[]; wished: ReadonlySet<ChapterKey>;
  offTop?: number; off: ReadonlyMap<ChapterKey, { n?: number; row: () => LogRow; read: boolean }>;
  since: number; few: number;
}
export function sort(x: News): { due: DueRow[]; top?: number } {
  if (x.bell === 'none') return { due: x.rows.map((r) => (x.wished.has(r.k) ? r : { ...r, q: 1 })) };
  const far = (r: LogRow): DueRow => (x.foreign.has(r.k) ? { ...r, late: 1 } : r);
  const again = x.bell === 'lang' ? [] : x.now.map((r): DueRow => ({ ...r, q: 1 })); if (x.bell !== 'official') return { due: [...x.rows.map(far), ...again] };
  const here = new Set(x.rows.map((r) => r.k)), top = Math.max(x.offTop ?? -1, ...[...x.off.values()].map((o) => o.n ?? -1)); const rows = x.rows.map((r): DueRow => { const o = x.off.get(r.k); return o ? far({ ...o.row(), ...(r.c ? { c: r.c } : {}) }) : x.wished.has(r.k) ? r : { ...r, q: 1 }; });
  const late = x.offTop === undefined ? [] : [...x.off].filter(([k, o]) => !here.has(k) && !o.read && o.n !== undefined && o.n > x.offTop!).map(([, o]) => ({ ...o.row(), late: 1 as const }));
  return { due: [...rows, ...(late.length <= x.few ? late : late.filter((r) => (r.at ?? 0) > x.since)), ...again.filter((r) => !here.has(r.k))], ...(x.off.size ? { top } : x.offTop !== undefined ? { top: x.offTop } : {}) };
}
