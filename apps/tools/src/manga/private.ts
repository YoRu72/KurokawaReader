import { getSettings } from '../settings';
import { activeId, keyFor } from '../library/profiles';
import { choice, obj, strings } from './keep';
import type { Work } from './types';
import { keysOf } from './works';

export interface PrivatePrefs { sources: string[]; works: string[]; also?: Record<string, string> }
const names = (x: unknown): { also?: Record<string, string> } => { const l = Object.entries(obj(x)).filter((e): e is [string, string] => typeof e[1] === 'string').slice(-100_000); return l.length ? { also: Object.fromEntries(l) } : {}; };
export const privatePrefs = choice<PrivatePrefs>('kt.manga.private', (x) => ({ sources: strings(obj(x).sources), works: strings(obj(x).works, 50_000, 3000), ...names(obj(x).also) }));
const unsaved = new Map<string, PrivatePrefs>(); const none: PrivatePrefs = { sources: [], works: [] };
interface Now extends PrivatePrefs { also: Record<string, string>; all: ReadonlySet<string> }
let last: { id: string; raw: string | null; u?: PrivatePrefs; v: Now } | null = null;
function now(id = activeId()): Now {
  let raw: string | null = null; try { raw = localStorage.getItem(keyFor('kt.manga.private', id)); } catch { } const u = unsaved.get(id); if (last && last.id === id && last.raw === raw && last.u === u) return last.v;
  const p = privatePrefs.get(id), also = { ...p.also, ...u?.also }, works = [...new Set([...p.works, ...(u?.works ?? [])])], v: Now = { sources: [...p.sources, ...(u?.sources ?? [])], works, also, all: new Set([...works, ...Object.keys(also)]) }; last = { id, raw, u, v }; return v;
}
export const privateOf = (id: string): { sources: readonly string[]; works: ReadonlySet<string> } => { const p = now(id); return { sources: p.sources, works: p.all }; };
export function isPrivate(w?: Pick<Work, 'key' | 'ids' | 'sourceRefs'>, release?: string): boolean {
  if (getSettings().incognito === true) return true; const p = now();
  return (!!release && p.sources.includes(release.split('|', 1)[0])) || (!!w && p.all.size > 0 && keysOf(w).some((k) => p.all.has(k)));
}
export const workPrivate = (w: Pick<Work, 'ids'> & Partial<Pick<Work, 'key' | 'sourceRefs'>>): boolean => { const p = now(); return p.all.size > 0 && keysOf({ key: '', sourceRefs: [], ...w }).some((k) => p.all.has(k)); };
export const quietFor = (w: Parameters<typeof workPrivate>[0], net?: { quiet?: () => boolean }): (() => boolean) => () => !!net?.quiet?.() || workPrivate(w);
const put = (l: readonly string[], keys: readonly string[], on: boolean): string[] => (on ? [...new Set([...l, ...keys])] : l.filter((x) => !keys.includes(x)));
function change(on: boolean, to: (p: PrivatePrefs, on: boolean) => PrivatePrefs): boolean {
  const stored = privatePrefs.set(to(privatePrefs.get(), on)), left = to(unsaved.get(activeId()) ?? none, on && !stored);
  if (left.sources.length || left.works.length || Object.keys(left.also ?? {}).length) unsaved.set(activeId(), left); else unsaved.delete(activeId()); return stored;
}
const mainsOf = (p: Now, keys: readonly string[]): Set<string> => new Set(keys.flatMap((k) => (p.works.includes(k) ? [k] : p.also[k] ? [p.also[k]] : [])));
const parted = choice<[string, string][]>('kt.manga.links', (x) => (Array.isArray(obj(x).apart) ? (obj(x).apart as unknown[]).filter((y): y is [string, string] => Array.isArray(y) && typeof y[0] === 'string' && typeof y[1] === 'string') : []));
const withWork = (w: Pick<Work, 'key' | 'ids' | 'sourceRefs'>) => (p: PrivatePrefs, on: boolean): PrivatePrefs => {
  const keys = keysOf(w), mine = new Set(keys), all = now(), mains = mainsOf(all, keys), also = p.also ?? {};
  if (on) { const main = [...mains][0] ?? w.key; return { ...p, works: [...new Set([...p.works.filter((k) => !mains.has(k)), main])], also: { ...Object.fromEntries(Object.entries(also).filter(([k]) => k !== main).map(([k, x]) => [k, mains.has(x) ? main : x])), ...Object.fromEntries([...mains, ...keys].filter((k) => k !== main).map((k) => [k, main])) } }; }
  const away = new Set(parted.get().flatMap(([a, b]) => (mine.has(a) ? [b] : mine.has(b) ? [a] : []))), others = new Set([...all.works, ...Object.keys(all.also)].filter((k) => away.has(k) && !mine.has(k)).map((k) => all.also[k] ?? k));
  const goes = (k: string): boolean => { const x = also[k] ?? k; return mine.has(k) || (mains.has(x) && !others.has(x)); }, works = p.works.filter((k) => !goes(k)), left: Record<string, string> = {}, heir = new Map<string, string>();
  for (const [k, x] of Object.entries(also)) if (!goes(k)) { if (!goes(x)) left[k] = x; else if (heir.has(x)) left[k] = heir.get(x)!; else { heir.set(x, k); works.push(k); } }
  return { ...p, works, also: left };
};
export function setPrivateSource(ids: string | readonly string[], on: boolean): boolean { const l = typeof ids === 'string' ? [ids] : ids, done = change(on, (p, x) => ({ ...p, sources: put(p.sources, l, x) })); if (on) forgotten((m) => m.forgetAnswered(l)); return done; }
const forgotten = (f: (m: typeof import('./forgetWork')) => Promise<void>): void => { void import('./forgetWork').then(f).catch(() => undefined); };
export const sourcesPrivate = (ids: readonly string[]): boolean => { const s = now().sources; return ids.length > 0 && ids.every((x) => s.includes(x)); };
export const leaveNone = (w: Pick<Work, 'key' | 'ids' | 'sourceRefs'>): void => forgotten((m) => m.forgetWork(w));
export const setPrivateWork = (w: Pick<Work, 'key' | 'ids' | 'sourceRefs'>, on: boolean): boolean => { const done = change(on, withWork(w)); if (on) leaveNone(w); return done; };
export const moreOfPrivate = (w: Pick<Work, 'key' | 'ids' | 'sourceRefs'>): boolean => { const p = now(), keys = keysOf(w), mains = mainsOf(p, keys); if (!mains.size || (mains.size < 2 && keys.every((k) => p.all.has(k)))) return false; change(true, withWork(w)); return true; };
