// Who is in front of the app: the profiles' registry as the start reads it — whose places, whose name in the menu, whether to
// ask. Making, changing, deleting and moving profiles, and the PIN, are library/profiles.ts, which passes all of this on.
import type { ProfileKey } from './profiles';

export const MAX_PROFILES = 6;
/** The built-in colours (cool and neutral: never a yellow, amber or orange) and glyphs (no pictures of anyone). */
export const PROFILE_COLORS = ['#4f8cff', '#2bb3a3', '#8a6cf0', '#d45ab0', '#3aa76d', '#5c6bc0', '#c2447a', '#6e8b9e'] as const;
export const PROFILE_GLYPHS = ['user', 'star', 'film', 'tv', 'playCircle', 'heart', 'music', 'bookmark'] as const;

export interface PinHash { salt: string; hash: string; iter: number }
export interface Profile { id: string; name: string; color: number; glyph: number; pin?: PinHash; created: number; /** Deleted in this run of the app (its session id): gone for good when the app closes. */ gone?: { at: number; session: string } }
export interface Registry { v: 1; active: string; ask: boolean; list: Profile[]; /** The next profile's number (never one used before). */ next?: number }
export const REG = 'kt.profiles';

let cache: Registry | null = null; let cacheRaw: string | null | undefined;
export const ls = (): Storage => globalThis.localStorage;

/** The store's key for a profile: the first profile's are the app's own keys; another's sit under «kt.p.<id>.». */
export function keyFor(base: string, id: string): string { return id === 'p1' ? base : `kt.p.${id}.${base.replace(/^kt\./, '')}`; }
/** A per-profile store's key for the profile in use. */
export const pk = (base: ProfileKey): string => keyFor(base, activeId());

const okId = (s: unknown): s is string => typeof s === 'string' && /^p\d{1,4}$/.test(s);
export const clampInt = (n: unknown, max: number): number => (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < max ? n : 0);
export const cleanName = (s: unknown): string => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, '').trim().slice(0, 24) : '');
function cleanPin(p: unknown): PinHash | undefined {
  const x = p as Partial<PinHash> | null; if (!x || typeof x !== 'object') return undefined;
  return typeof x.salt === 'string' && /^[0-9a-f]{32}$/.test(x.salt) && typeof x.hash === 'string' && /^[0-9a-f]{64}$/.test(x.hash) && typeof x.iter === 'number' && x.iter >= 1000 ? { salt: x.salt, hash: x.hash, iter: x.iter } : undefined;
}
/** The registry as kept, checked; null when there is none or it cannot be read. */
export function parseRegistry(raw: string | null): Registry | null {
  if (!raw) return null;
  try {
    const j = JSON.parse(raw) as Partial<Registry>; if (!j || j.v !== 1 || !Array.isArray(j.list)) return null;
    const seen = new Set<string>(); const list: Profile[] = [];
    for (const p of j.list) {
      if (!p || !okId(p.id) || seen.has(p.id)) continue; seen.add(p.id);
      list.push({ id: p.id, name: cleanName(p.name), color: clampInt(p.color, PROFILE_COLORS.length), glyph: clampInt(p.glyph, PROFILE_GLYPHS.length), ...(cleanPin(p.pin) ? { pin: cleanPin(p.pin) } : {}), created: typeof p.created === 'number' ? p.created : 0, ...(p.gone && typeof p.gone.session === 'string' ? { gone: { at: Number(p.gone.at) || 0, session: p.gone.session } } : {}) });
    }
    if (!list.some((p) => !p.gone)) return null;
    const active = list.some((p) => p.id === j.active && !p.gone) ? j.active! : list.find((p) => !p.gone)!.id;
    return { v: 1, active, ask: j.ask !== false, list, ...(typeof j.next === 'number' && Number.isInteger(j.next) && j.next > 1 && j.next < 10000 ? { next: j.next } : {}) };
  } catch { return null; }
}
/** A registry made from what is in storage when none can be read: the first profile, and every «kt.p.<id>.» found. */
export function rebuild(): Registry {
  const ids = new Set<string>(['p1']);
  for (let i = 0; i < ls().length; i++) { const m = /^kt\.p\.(p\d{1,4})\./.exec(ls().key(i) ?? ''); if (m) ids.add(m[1]); }
  return { v: 1, active: 'p1', ask: true, list: [...ids].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))).slice(0, MAX_PROFILES).map((id) => ({ id, name: '', color: (Number(id.slice(1)) - 1) % PROFILE_COLORS.length, glyph: 0, created: 0 })) };
}
/** The registry (read again only when the kept text changed: another copy of this module, a restore). */
export function registry(): Registry { const raw = ls().getItem(REG); if (!cache || raw !== cacheRaw) { cache = parseRegistry(raw) ?? rebuild(); cacheRaw = raw; } return cache; }
export function saveRegistry(r: Registry): void { cache = r; const raw = JSON.stringify(r); try { ls().setItem(REG, raw); cacheRaw = raw; } catch { cacheRaw = undefined; } }
/** Forgets what was read (the tests, and a restore). */
export function reread(): void { cache = null; }

export const activeId = (): string => registry().active;
/** The profiles in use (not deleted). */
export const profiles = (): Profile[] => registry().list.filter((p) => !p.gone);
export const profileOf = (id: string): Profile | undefined => profiles().find((p) => p.id === id);
export const activeProfile = (): Profile => profileOf(activeId()) ?? profiles()[0];
/** Whether the start should ask who is watching: several profiles and «Ask at start», or a PIN on the one in use. */
export const askAtStart = (): boolean => (profiles().length > 1 && registry().ask) || !!activeProfile()?.pin;
/** The registry is still to be written down (a first start, or one that cannot be read), or a deleted profile's stores are
 *  still to be emptied: library/profiles.ts migrate. */
export const profilesUnkept = (): boolean => { const r = parseRegistry(ls().getItem(REG)); return !r || r.list.some((p) => p.gone); };
