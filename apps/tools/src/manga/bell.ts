// What is told of a work: his choice for each. `lang` stands for all he never chose for: new chapters in the language he
// reads it in. `all`: in any language he reads, at once. `official`: only what its publisher put up, or a site marks as
// official. `none`: nothing. Told or not, new chapters are listed under Updates, and downloaded as they were.
// Works on what updates.ts worked out; nothing here asks or keeps anything besides the choice.
import { editInfo, type WorkInfo } from './known';
import type { Keep } from './keep';
import { marked, sourceMarks } from './releaseMarks';
import type { ChapterKey, Release } from './types';
import type { LogRow } from './updates';

export type Bell = 'all' | 'lang' | 'official' | 'none';
export const BELLS: readonly Bell[] = ['all', 'lang', 'official', 'none'];
export const bellOf = (i: Pick<WorkInfo, 'bell'> | undefined): Bell => (i?.bell && BELLS.includes(i.bell) ? i.bell : 'lang');
export const official = (r: Pick<Release, 'marks'>): boolean => marked(r, 'official') || marked(r, 'publisher');
/** Its publisher's own site. */
export const press = (s: { name?: string; pkg?: string } | undefined): boolean => !!s && sourceMarks(s).includes('publisher');

/** (What was official before he asked for it is not news: it is learned anew.) */
export async function setBell(work: string, b: Bell, k?: Keep): Promise<WorkInfo> {
  const i = await editInfo(work, { bell: b === 'lang' ? undefined : b, offTop: undefined }, k); try { window.dispatchEvent(new CustomEvent('kt-manga-bell', { detail: work })); } catch { /* no page */ } return i;
}

/** A chapter found: `q` it is not told, only downloaded where he has that; `late` told, and not downloaded. */
export type DueRow = LogRow & { q?: 1; late?: 1 };
export const toTell = (rows: readonly DueRow[]): DueRow[] => rows.filter((r) => !r.q);
export const toGet = (rows: readonly DueRow[]): DueRow[] => rows.filter((r) => !r.late);
/** Found again before the first was told: what either of them was for still holds. */
export function joinDue(old: readonly DueRow[], now: readonly DueRow[]): DueRow[] {
  const was = new Map(old.map((r) => [r.k, r])); return [...old.filter((r) => !now.some((n) => n.k === r.k)), ...now.map((n) => { const o = was.get(n.k); if (!o) return n; const { q, late, ...r } = n; return { ...r, ...(q && o.q ? { q: 1 as const } : {}), ...(late && o.late ? { late: 1 as const } : {}) }; })];
}

/** What updates.ts worked out for one work. */
export interface News {
  bell: Bell; rows: readonly LogRow[]; /** Those of them that are news only because of his choice: not in his language. */ foreign: ReadonlySet<ChapterKey>;
  /** Told in another language before, and there in his own now. */ now: readonly LogRow[]; /** He asked to be told of these. */ wished: ReadonlySet<ChapterKey>;
  /** The highest chapter known to be official; none yet: this look only learns. */ offTop?: number; /** Of every chapter there is, its official release. */ off: ReadonlyMap<ChapterKey, { n?: number; row: () => LogRow; read: boolean }>;
  /** Of many at once only what came out after this. */ since: number; few: number;
}
/** What of the news is to be told, and what only to be downloaded; `top`: the highest official chapter from now on. */
export function sort(x: News): { due: DueRow[]; top?: number } {
  if (x.bell === 'none') return { due: x.rows.map((r) => (x.wished.has(r.k) ? r : { ...r, q: 1 })) };
  const far = (r: LogRow): DueRow => (x.foreign.has(r.k) ? { ...r, late: 1 } : r); // (Told already as it was found in another language; in his own it is there to be downloaded.)
  const again = x.bell === 'lang' ? [] : x.now.map((r): DueRow => ({ ...r, q: 1 })); if (x.bell !== 'official') return { due: [...x.rows.map(far), ...again] };
  const here = new Set(x.rows.map((r) => r.k)), top = Math.max(x.offTop ?? -1, ...[...x.off.values()].map((o) => o.n ?? -1)); const rows = x.rows.map((r): DueRow => { const o = x.off.get(r.k); return o ? far({ ...o.row(), ...(r.c ? { c: r.c } : {}) }) : x.wished.has(r.k) ? r : { ...r, q: 1 }; });
  // (Fans had it before: its official release is what he waits for. One found as news now is told above.)
  const late = x.offTop === undefined ? [] : [...x.off].filter(([k, o]) => !here.has(k) && !o.read && o.n !== undefined && o.n > x.offTop!).map(([, o]) => ({ ...o.row(), late: 1 as const }));
  return { due: [...rows, ...(late.length <= x.few ? late : late.filter((r) => (r.at ?? 0) > x.since)), ...again.filter((r) => !here.has(r.k))], ...(x.off.size ? { top } : x.offTop !== undefined ? { top: x.offTop } : {}) };
}
