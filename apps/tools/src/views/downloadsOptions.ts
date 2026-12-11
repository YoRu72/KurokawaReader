// The Downloads page's options, the way the reader's Library sheet has them (the manga reader's Filter · Sort · Display in
// one place), with what matters for downloads: filters by state, kind, category and size; sorting by when added,
// name, size, progress, speed or time left (a second tap turns the order round); and the look — comfortable,
// compact or names only — grouped by state, category, day or show, with the details each card shows. (The sheet itself is
// downloadsSheet.ts, loaded on the first tap: the page's first screen does not need it.)
import { t } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { displayName } from '../engine';
import type { Task, TaskState } from '../engine/types';
import { categoryOf, categoryName } from '../downloads/categories';

export type DlSort = 'queue' | 'added' | 'name' | 'size' | 'state' | 'progress' | 'speed' | 'eta';
export type DlLook = 'comfortable' | 'compact' | 'minimal';
export type DlGroup = 'none' | 'state' | 'category' | 'day' | 'show';
export interface DlPrefs {
  states: string[]; kinds: string[]; cats: string[]; sizes: string[];
  desc: boolean; look: DlLook; group: DlGroup; activeFirst: boolean;
  show: { speed: boolean; eta: boolean; peers: boolean; size: boolean };
}
export const DL_DEFAULT: DlPrefs = { states: [], kinds: [], cats: [], sizes: [], desc: true, look: 'comfortable', group: 'none', activeFirst: false, show: { speed: true, eta: true, peers: true, size: true } };
export const dlPrefs = (): DlPrefs => { const p = getSettings().dl as Partial<DlPrefs> | undefined; return { ...DL_DEFAULT, ...p, show: { ...DL_DEFAULT.show, ...p?.show } }; };
export const setDl = (o: Partial<DlPrefs>) => updateSettings({ dl: { ...dlPrefs(), ...o } });

export const STATE_GROUPS: [string, string, TaskState[]][] = [['downloading', 'stateDownloading', ['downloading', 'metadata', 'checking']], ['queued', 'stateQueued', ['queued']], ['paused', 'statePaused', ['paused']], ['seeding', 'stateSeeding', ['seeding']], ['done', 'stateDone', ['done']], ['failed', 'stateFailed', ['failed']]];
export const KINDS: [string, string, string][] = [['torrent', 'kindTorrent', 'magnet'], ['http', 'kindHttp', 'link'], ['video', 'kindVideo', 'film'], ['debrid', 'kindDebrid', 'cloud']];
export const SIZES: [string, string, (n: number) => boolean][] = [['s', 'sizeSmall', (n) => n > 0 && n < 100 * 1048576], ['m', 'sizeMedium', (n) => n >= 100 * 1048576 && n < 1073741824], ['l', 'sizeLarge', (n) => n >= 1073741824]];
export const catOf = (x: Task) => categoryOf(displayName(x), x.kind);
export const kindOf = (x: Task) => (x.meta as { kind?: string } | undefined)?.kind === 'video' ? 'video' : x.kind;
const ACTIVE: TaskState[] = ['downloading', 'metadata', 'checking', 'queued', 'seeding'];

/** How many filters are in force (for the badge on the options button). */
export const activeFilters = (p = dlPrefs()): number => p.states.length + p.kinds.length + p.cats.length + p.sizes.length;
export function applyFilters(tasks: Task[], q: string): Task[] {
  const p = dlPrefs(); const needle = q.trim().toLowerCase();
  const states = new Set(STATE_GROUPS.filter(([id]) => p.states.includes(id)).flatMap(([, , s]) => s));
  return tasks.filter((x) => (!states.size || states.has(x.state)) && (!p.kinds.length || p.kinds.includes(kindOf(x))) && (!p.cats.length || p.cats.includes(catOf(x).id))
    && (!p.sizes.length || SIZES.some(([id, , ok]) => p.sizes.includes(id) && ok(x.total || 0))) && (!needle || displayName(x).toLowerCase().includes(needle)));
}
const ORDER: Record<TaskState, number> = { downloading: 0, metadata: 1, checking: 2, queued: 3, seeding: 4, paused: 5, failed: 6, done: 7 };
export function sortTasks(list: Task[]): Task[] {
  const k = getSettings().sort as DlSort; const p = dlPrefs(); const dir = p.desc ? -1 : 1;
  const prog = (x: Task) => (x.total > 0 ? x.done / x.total : x.state === 'done' ? 1 : 0);
  const eta = (x: Task) => (x.eta && x.eta > 0 ? x.eta : x.state === 'done' ? 0 : Infinity);
  const pos = new Map(list.map((x, i) => [x.id, i]));
  const by: Record<DlSort, (a: Task, b: Task) => number> = {
    queue: (a, b) => ((pos.get(a.id) ?? 0) - (pos.get(b.id) ?? 0)) * dir,
    added: (a, b) => (a.addedAt - b.addedAt) * dir, name: (a, b) => displayName(a).localeCompare(displayName(b), undefined, { numeric: true }) * dir,
    size: (a, b) => ((a.total || 0) - (b.total || 0)) * dir, progress: (a, b) => (prog(a) - prog(b)) * dir, speed: (a, b) => ((a.downSpeed || 0) - (b.downSpeed || 0)) * dir,
    eta: (a, b) => (eta(a) === eta(b) ? 0 : eta(a) < eta(b) ? -1 : 1) * dir, state: (a, b) => (ORDER[a.state] - ORDER[b.state]) * -dir || b.addedAt - a.addedAt,
  };
  const out = [...list].sort(by[k] ?? by.added);
  return p.activeFirst ? out.sort((a, b) => Number(ACTIVE.includes(b.state)) - Number(ACTIVE.includes(a.state))) : out;
}
/** The heading a task goes under, when the list is grouped. */
export function groupOf(x: Task, g: DlGroup): { key: string; label: string } | null {
  if (g === 'state') { const s = STATE_GROUPS.find(([, , st]) => st.includes(x.state)) ?? STATE_GROUPS[0]; return { key: s[0], label: t(s[1] as 'stateDone') }; }
  if (g === 'category') { const c = catOf(x); return { key: c.id, label: categoryName(c) }; }
  if (g === 'day') {
    const d = new Date(x.addedAt); const today = new Date(); const day = (v: Date) => new Date(v.getFullYear(), v.getMonth(), v.getDate()).getTime(); const diff = Math.round((day(today) - day(d)) / 86400000);
    const label = diff === 0 ? t('dayToday') : diff === 1 ? t('dayYesterday') : diff < 7 ? t('dayThisWeek') : diff < 31 ? t('dayThisMonth') : new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(d);
    return { key: diff < 7 ? `d${Math.min(diff, 2)}` : diff < 31 ? 'm' : `${d.getFullYear()}-${d.getMonth()}`, label };
  }
  // (A show: its AniList or IMDb id — the episodes of one series together, a film on its own; the rest under «Other».)
  if (g === 'show') { const m = x.meta; const id = m?.anilistId ? `a${m.anilistId}` : m?.imdbId ? `i${m.imdbId}` : ''; return id ? { key: id, label: m?.title || displayName(x) } : { key: 'other', label: t('dlGroupOther') }; }
  return null;
}
/** The page of the show a download belongs to (an anime's, a series' or a film's), or null. */
export const showRoute = (m: Task['meta']): string | null => m?.anilistId ? `/anime/${m.anilistId}` : m?.imdbId ? `/tv/${m.season === undefined ? 'movie' : 'series'}/${encodeURIComponent(m.imdbId)}${m.season ? `?s=${m.season}` : ''}` : null;
/** The sheet, loaded on its first tap. */
export const downloadsOptionsSheet = (...a: Parameters<typeof import('./downloadsSheet').downloadsOptionsSheet>): void => { void import('./downloadsSheet').then((m) => m.downloadsOptionsSheet(...a)); };
