// The computer's home as each profile wants it: which rows show and in what order (the first row stays first), the
// hero on or off, the rows' density, and titles not out yet hidden. Rows are named by keys the home pages give
// (a catalogue, the genres, a collection «col:<id>»); a key the home has but the layout does not know yet takes its
// default place, a key the layout knows but the home no longer has is ignored (kept, should it come back).
import { pk } from './profiles';

export type HomePage = 'tv' | 'anime';
export interface HomeLayout { v: 1; order: Partial<Record<HomePage, string[]>>; hidden: Partial<Record<HomePage, string[]>>; hero: boolean; /** the hero turns through a few titles (else it shows one) */ spotlight: boolean; density: 'comfortable' | 'compact'; hideUnreleased: boolean;
  /** A row's own name (a key not here: the row's name). */ names?: Partial<Record<HomePage, Record<string, string>>>;
  /** A row's Top-10 numerals turned on or off (a key not here: the row's default). */ ranked?: Partial<Record<HomePage, Record<string, boolean>>>;
  /** The rows that feed the hero (none: the page's default rows). */ heroRows?: Partial<Record<HomePage, string[]>>;
  /** Titles that look like anime kept out of the TV & Movies rows (anime has its own tab). */ hideAnime?: boolean;
  /** Titles already watched kept out of the rows of both homes (library/hideSeen.ts). */ hideSeen?: boolean }
export const LAYOUT_DEFAULT: HomeLayout = { v: 1, order: {}, hidden: {}, hero: true, spotlight: true, density: 'comfortable', hideUnreleased: false };
/** A row's name as the profile set it: one line, no control or direction-override characters, 60 at most. */
export const cleanRowName = (v: unknown): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) : '');
const key = (): string => pk('kt.home.layout');
const strs = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string' && s.length <= 120).slice(0, 200) : []);
export function layout(): HomeLayout {
  let j: Partial<HomeLayout> | null = null; try { j = JSON.parse(localStorage.getItem(key()) ?? 'null') as Partial<HomeLayout> | null; } catch { j = null; }
  if (!j || typeof j !== 'object') return { ...LAYOUT_DEFAULT, order: {}, hidden: {} };
  const pages = (o: unknown): Partial<Record<HomePage, string[]>> => { const r = (o ?? {}) as Record<string, unknown>; return { ...(r.tv ? { tv: strs(r.tv) } : {}), ...(r.anime ? { anime: strs(r.anime) } : {}) }; };
  const maps = <V>(o: unknown, val: (x: unknown) => V | undefined): Partial<Record<HomePage, Record<string, V>>> => {
    const r = (o ?? {}) as Record<string, unknown>; const out: Partial<Record<HomePage, Record<string, V>>> = {};
    for (const pg of ['tv', 'anime'] as const) { const m = r[pg]; if (!m || typeof m !== 'object') continue; const kept: Record<string, V> = {}; for (const [k, x] of Object.entries(m as Record<string, unknown>).slice(0, 200)) { const v = val(x); if (k.length <= 120 && v !== undefined) kept[k] = v; } out[pg] = kept; }
    return out;
  };
  return { v: 1, order: pages(j.order), hidden: pages(j.hidden), hero: j.hero !== false, spotlight: j.spotlight !== false, density: j.density === 'compact' ? 'compact' : 'comfortable', hideUnreleased: !!j.hideUnreleased,
    names: maps(j.names, (x) => cleanRowName(x) || undefined), ranked: maps(j.ranked, (x) => (typeof x === 'boolean' ? x : undefined)), heroRows: pages(j.heroRows), hideAnime: !!j.hideAnime, hideSeen: !!j.hideSeen };
}
export function setLayout(patch: Partial<HomeLayout>): HomeLayout { const n = { ...layout(), ...patch, v: 1 as const }; try { localStorage.setItem(key(), JSON.stringify(n)); } catch { /* full */ } return n; }
/** Back to the defaults; answers what was there (for Undo: `putLayout`). */
export function resetLayout(): string | null { const was = localStorage.getItem(key()); const l = layout(); setLayout({ ...LAYOUT_DEFAULT, order: {}, hidden: {}, names: {}, ranked: {}, heroRows: {}, hideUnreleased: l.hideUnreleased, hideAnime: l.hideAnime, hideSeen: l.hideSeen }); return was; }
export function putLayout(raw: string | null): void { if (raw === null) localStorage.removeItem(key()); else try { localStorage.setItem(key(), raw); } catch { /* full */ } }

/** The two ready-made homes offered at the first start (ui/onboard.ts) and in Settings → TV & Movies: «featured» — the hero
 *  turning through titles over roomy rows —, «simple» — no hero, compact rows. Null: the profile's own mix. */
export type HomePreset = 'featured' | 'simple';
export const presetOf = (l: HomeLayout = layout()): HomePreset | null => (l.hero && l.density === 'comfortable' ? 'featured' : !l.hero && l.density === 'compact' ? 'simple' : null);
export const applyPreset = (p: HomePreset): HomeLayout => setLayout(p === 'featured' ? { hero: true, spotlight: true, density: 'comfortable' } : { hero: false, density: 'compact' });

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

/** A row's name: the profile's own, else `fallback`. */
export const rowName = (page: HomePage, k: string, fallback: string): string => layout().names?.[page]?.[k] || fallback;
/** A row renamed; an empty name (or the row's own) puts its own back. */
export function setRowName(page: HomePage, k: string, name: string, own: string): void {
  const l = layout(); const cur = { ...(l.names?.[page] ?? {}) }; const n = cleanRowName(name);
  if (!n || n === own) delete cur[k]; else cur[k] = n; setLayout({ names: { ...l.names, [page]: cur } });
}
/** Whether a row shows the Top-10 numerals: the profile's choice, else the row's default. */
export const isRanked = (page: HomePage, k: string, byDefault: boolean): boolean => layout().ranked?.[page]?.[k] ?? byDefault;
export function setRanked(page: HomePage, k: string, on: boolean, byDefault: boolean): void {
  const l = layout(); const cur = { ...(l.ranked?.[page] ?? {}) }; if (on === byDefault) delete cur[k]; else cur[k] = on; setLayout({ ranked: { ...l.ranked, [page]: cur } });
}
/** The rows chosen to feed the hero, kept to `known` (empty: the page's default rows). */
export const heroRowsOf = (page: HomePage, known: string[]): string[] => (layout().heroRows?.[page] ?? []).filter((k) => known.includes(k));
/** A row put in or taken out of the hero's sources (four at most: the oldest choice goes). */
export function setHeroRow(page: HomePage, k: string, on: boolean): void {
  const l = layout(); let cur = (l.heroRows?.[page] ?? []).filter((x) => x !== k); if (on) cur = [...cur, k].slice(-HERO_ROWS_MAX);
  setLayout({ heroRows: { ...l.heroRows, [page]: cur } });
}
export const HERO_ROWS_MAX = 4;
