// The computer's home as each profile wants it: which rows show and in what order (the first row stays first), the
// hero on or off, the rows' density, and titles not out yet hidden. Rows are named by keys the home pages give
// (a catalogue, the genres, a collection «col:<id>»); a key the home has but the layout does not know yet takes its
// default place, a key the layout knows but the home no longer has is ignored (kept, should it come back).
import { pk } from './profiles';

export type HomePage = 'tv' | 'anime';
export interface HomeLayout { v: 1; order: Partial<Record<HomePage, string[]>>; hidden: Partial<Record<HomePage, string[]>>; hero: boolean; /** the hero turns through a few titles (else it shows one) */ spotlight: boolean; density: 'comfortable' | 'compact'; hideUnreleased: boolean }
export const LAYOUT_DEFAULT: HomeLayout = { v: 1, order: {}, hidden: {}, hero: true, spotlight: true, density: 'comfortable', hideUnreleased: false };
const key = (): string => pk('kt.home.layout');
const strs = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string' && s.length <= 120).slice(0, 200) : []);
export function layout(): HomeLayout {
  let j: Partial<HomeLayout> | null = null; try { j = JSON.parse(localStorage.getItem(key()) ?? 'null') as Partial<HomeLayout> | null; } catch { j = null; }
  if (!j || typeof j !== 'object') return { ...LAYOUT_DEFAULT, order: {}, hidden: {} };
  const pages = (o: unknown): Partial<Record<HomePage, string[]>> => { const r = (o ?? {}) as Record<string, unknown>; return { ...(r.tv ? { tv: strs(r.tv) } : {}), ...(r.anime ? { anime: strs(r.anime) } : {}) }; };
  return { v: 1, order: pages(j.order), hidden: pages(j.hidden), hero: j.hero !== false, spotlight: j.spotlight !== false, density: j.density === 'compact' ? 'compact' : 'comfortable', hideUnreleased: !!j.hideUnreleased };
}
export function setLayout(patch: Partial<HomeLayout>): HomeLayout { const n = { ...layout(), ...patch, v: 1 as const }; try { localStorage.setItem(key(), JSON.stringify(n)); } catch { /* full */ } return n; }
/** Back to the defaults; answers what was there (for Undo: `putLayout`). */
export function resetLayout(): string | null { const was = localStorage.getItem(key()); const keepHide = layout().hideUnreleased; setLayout({ ...LAYOUT_DEFAULT, order: {}, hidden: {}, hideUnreleased: keepHide }); return was; }
export function putLayout(raw: string | null): void { if (raw === null) localStorage.removeItem(key()); else try { localStorage.setItem(key(), raw); } catch { /* full */ } }

/** The rows in the profile's order: `locked` first, then the saved order, a row not placed yet at its default place. */
export function arrange(page: HomePage, defaults: string[], locked?: string): string[] {
  const saved = (layout().order[page] ?? []).filter((k) => defaults.includes(k) && k !== locked);
  const out = [...saved];
  defaults.forEach((k, i) => {
    if (k === locked || out.includes(k)) return;
    // (After the row that comes before it by default, when that one is placed; else at the front.)
    const before = defaults.slice(0, i).reverse().find((b) => out.includes(b));
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, k);
  });
  return locked && defaults.includes(locked) ? [locked, ...out] : out;
}
export const isHidden = (page: HomePage, k: string): boolean => (layout().hidden[page] ?? []).includes(k);
export function setHidden(page: HomePage, k: string, hide: boolean): void { const l = layout(); const cur = new Set(l.hidden[page] ?? []); if (hide) cur.add(k); else cur.delete(k); setLayout({ hidden: { ...l.hidden, [page]: [...cur] } }); }
/** A row moved to place `to` among `defaults` arranged (never above the locked row); answers the new order. */
export function moveRow(page: HomePage, defaults: string[], k: string, to: number, locked?: string): string[] {
  const cur = arrange(page, defaults, locked); const from = cur.indexOf(k); if (from < 0 || k === locked) return cur;
  const min = locked && cur[0] === locked ? 1 : 0; const dest = Math.max(min, Math.min(cur.length - 1, to));
  const next = [...cur]; next.splice(from, 1); next.splice(dest, 0, k);
  const l = layout(); setLayout({ order: { ...l.order, [page]: next.filter((x) => x !== locked) } }); return next;
}
