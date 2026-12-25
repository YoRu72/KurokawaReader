// Profiles: up to six people on one device, each with their own watch history, continue watching, library and
// collections, player memories, home layout, search histories and episode notes (anime/notes.ts, in the database); the app's settings, downloads, add-ons and sign-ins stay shared.
// The first profile keeps the keys the app always used (nothing moves, so nothing can be lost); every other profile
// keeps its own copy of the same stores under «kt.p.<id>.». A PIN is kept salted and hashed (PBKDF2), never as typed;
// five wrong tries in a row make the next wait 30 s. A profile deleted stays until the app closes (Undo brings it
// back); only then are its stores emptied. Switching reloads the page, so no module keeps the other profile's data.

// (What the start reads — the registry, whose turn it is — is library/profilesCore.ts, passed on here.)
import { MAX_PROFILES, PROFILE_COLORS, PROFILE_GLYPHS, REG, activeProfile, clampInt, cleanName, keyFor, ls, parseRegistry, profileOf, profiles, rebuild, registry, saveRegistry as save, type PinHash, type Profile } from './profilesCore';
export { MAX_PROFILES, PROFILE_COLORS, PROFILE_GLYPHS, activeId, activeProfile, askAtStart, keyFor, pk, profileOf, profiles, registry, reread, type PinHash, type Profile, type Registry } from './profilesCore';

/** The stores that belong to a profile (each read through `pk`). */
export const PROFILE_KEYS = ['kt.favGroups', 'kt.manga.rated', 'kt.tags.out', 'kt.player.memory', 'kt.tv.seen', 'kt.tv.watchlist', 'kt.watchedTasks', 'kt.collections', 'kt.anime.library', 'kt.home.layout', 'kt.cw', 'kt.lib.view', 'kt.lib.hist', 'kt.lib.histNames', 'kt.tv.alerts', 'kt.tv.alertsUnseen', 'kt.tv.alertsHeld', 'kt.tv.genres', 'kt.tv.unseen', 'kt.searchHistory.anime', 'kt.searchHistory.tv', 'kt.queue', 'kt.queue.stopAtEnd', 'kt.ratings', 'kt.detail.layout', 'kt.taste.genres', 'kt.tv.taste', 'kt.tv.votes', 'kt.tv.taste.done', 'kt.manga.lib', 'kt.manga.read', 'kt.manga.place', 'kt.manga.links', 'kt.manga.names', 'kt.manga.prefs', 'kt.manga.search.saved', 'kt.manga.search.recent', 'kt.manga.tagHands', 'kt.manga.search.tags', 'kt.manga.leftOut', 'kt.manga.search.names', 'kt.manga.work', 'kt.manga.shelf', 'kt.manga.updates', 'kt.manga.habits', 'kt.manga.private', 'kt.manga.move', 'kt.manga.reader'] as const;
export type ProfileKey = typeof PROFILE_KEYS[number];
export const PIN_TRIES = 5; export const PIN_WAIT_MS = 30_000;
/** All a profile keeps: those, and the stores kept through `keyFor` by their own modules (the Videos page's playlists, links and
 *  plays, «Surprise me», the new episodes put away) — they go out, come in and are emptied with the rest. */
const STORES = [...PROFILE_KEYS, 'kt.playlists', 'kt.videos.links', 'kt.videos.autoPl', 'kt.surprise.recent', 'kt.newEps.dismissed'] as const;
const LOCK = 'kt.profiles.lock'; const SESSION = 'kt.session';

/** This run of the app (kept while it runs, reloads included; a new one when it starts again). */
export function sessionId(): string {
  const ss = globalThis.sessionStorage; let s: string | null = null;
  try { s = ss?.getItem(SESSION) ?? null; } catch { s = null; }
  if (!s) { s = Math.random().toString(36).slice(2, 10); try { ss?.setItem(SESSION, s); } catch { /* none */ } }
  return s;
}

/** At the start: the registry made when there is none (the app's existing data is the first profile — no key moves;
 *  the old «Hide unreleased» setting becomes its home layout's), profiles deleted in an earlier run emptied for good.
 *  Running it again changes nothing. Answers whether it made the registry now. */
export function migrate(o: { hideUnreleased?: boolean } = {}): boolean {
  const had = parseRegistry(ls().getItem(REG)); let made = false;
  if (!had) {
    const r = rebuild(); save(r); made = true;
    const lk = keyFor('kt.home.layout', 'p1');
    if (o.hideUnreleased !== undefined && ls().getItem(lk) === null) { try { ls().setItem(lk, JSON.stringify({ v: 1, hideUnreleased: !!o.hideUnreleased })); } catch { /* full */ } }
  } else registry();
  purgeGone(sessionId());
  return made;
}
/** Profiles deleted in another run of the app: their stores emptied, their entries dropped. */
export function purgeGone(session: string): number {
  const r = registry(); const drop = r.list.filter((p) => p.gone && p.gone.session !== session); if (!drop.length) return 0;
  for (const p of drop) clearData(p.id);
  try { const l = JSON.parse(ls().getItem(LOCK) ?? '{}') as Record<string, unknown>; for (const p of drop) delete l[p.id]; ls().setItem(LOCK, JSON.stringify(l)); } catch { /* none */ }
  save({ ...r, list: r.list.filter((p) => !drop.includes(p)) });
  return drop.length;
}
function clearData(id: string): void {
  // (Its tracking services' sign-ins and sync state too: «kt.sync.<service>.<id>.…», never exported — sync/store.ts.)
  const pre = `kt.p.${id}.`; const sync = new RegExp(`^kt\\.sync\\.[a-z]+\\.${id}\\.`); const ks: string[] = [];
  for (let i = 0; i < ls().length; i++) { const k = ls().key(i); if (k && ((id !== 'p1' && k.startsWith(pre)) || sync.test(k))) ks.push(k); }
  ks.forEach((k) => ls().removeItem(k));
  if (id === 'p1') for (const k of STORES) ls().removeItem(k);
}

/** A new profile (null when six are there). */
export function addProfile(name: string, color?: number, glyph?: number): Profile | null {
  const r = registry(); if (profiles().length >= MAX_PROFILES) return null;
  // (A number never used before in this registry, so a deleted profile's leftovers can never become someone else's.)
  let n = r.next ?? 2; for (const p of r.list) n = Math.max(n, Number(p.id.slice(1)) + 1);
  const used = new Set(profiles().map((p) => p.color));
  const p: Profile = { id: `p${n}`, name: cleanName(name), color: color !== undefined ? clampInt(color, PROFILE_COLORS.length) : (PROFILE_COLORS.findIndex((_, i) => !used.has(i)) + PROFILE_COLORS.length) % PROFILE_COLORS.length, glyph: clampInt(glyph ?? 0, PROFILE_GLYPHS.length), created: Date.now() };
  save({ ...r, list: [...r.list, p], next: n + 1 }); return p;
}
export function editProfile(id: string, patch: Partial<Pick<Profile, 'name' | 'color' | 'glyph'>>): void {
  const r = registry(); save({ ...r, list: r.list.map((p) => (p.id === id ? { ...p, ...(patch.name !== undefined ? { name: cleanName(patch.name) } : {}), ...(patch.color !== undefined ? { color: clampInt(patch.color, PROFILE_COLORS.length) } : {}), ...(patch.glyph !== undefined ? { glyph: clampInt(patch.glyph, PROFILE_GLYPHS.length) } : {}) } : p)) });
}
export function setAsk(on: boolean): void { save({ ...registry(), ask: on }); }
/** The profile in use changed (the caller reloads the page). */
export function setActive(id: string): boolean { const r = registry(); if (!profileOf(id)) return false; save({ ...r, active: id }); return true; }
/** Deleted until the app closes: false for the last one and the one in use. */
export function removeProfile(id: string): boolean {
  const r = registry(); if (profiles().length <= 1 || id === r.active || !profileOf(id)) return false;
  save({ ...r, list: r.list.map((p) => (p.id === id ? { ...p, gone: { at: Date.now(), session: sessionId() } } : p)) }); return true;
}
export function undoRemove(id: string): boolean {
  const r = registry(); const p = r.list.find((x) => x.id === id); if (!p?.gone || profiles().length >= MAX_PROFILES) return false;
  save({ ...r, list: r.list.map((x) => (x.id === id ? { ...x, gone: undefined } : x)) }); return true;
}
/* ---------- the PIN ---------- */
const hex = (b: ArrayBuffer | Uint8Array): string => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (s: string): Uint8Array => new Uint8Array((s.match(/../g) ?? []).map((x) => parseInt(x, 16)));
export const PIN_ITER = 120_000;
export async function hashPin(pin: string, salt?: string, iter = PIN_ITER): Promise<PinHash> {
  const c = globalThis.crypto; const s = salt ?? hex(c.getRandomValues(new Uint8Array(16)));
  const key = await c.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await c.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(s) as BufferSource, iterations: iter }, key, 256);
  return { salt: s, hash: hex(bits), iter };
}
export const validPin = (pin: string): boolean => /^\d{4}$/.test(pin);
export async function setPin(id: string, pin: string | null): Promise<boolean> {
  if (pin !== null && !validPin(pin)) return false;
  const h = pin === null ? undefined : await hashPin(pin); const r = registry();
  save({ ...r, list: r.list.map((p) => { if (p.id !== id) return p; const { pin: _old, ...rest } = p; void _old; return h ? { ...rest, pin: h } : rest; }) });
  clearLock(id); return true;
}
type Lock = { fails: number; until: number };
const locks = (): Record<string, Lock> => { try { return JSON.parse(ls().getItem(LOCK) ?? '{}') as Record<string, Lock>; } catch { return {}; } };
const putLock = (id: string, l: Lock | null) => { const all = locks(); if (l) all[id] = l; else delete all[id]; try { ls().setItem(LOCK, JSON.stringify(all)); } catch { /* full */ } };
function clearLock(id: string): void { putLock(id, null); }
/** How long the profile must still wait (ms; 0: it can be tried). */
export function lockedFor(id: string, now = Date.now()): number { const l = locks()[id]; return l && l.until > now ? l.until - now : 0; }
export type PinAnswer = { ok: true } | { ok: false; left: number; wait: number };
/** A PIN tried: right (the wrong tries forgotten), or wrong — the tries left before the wait, and the wait (ms). */
export async function checkPin(id: string, pin: string, now = Date.now()): Promise<PinAnswer> {
  const p = profileOf(id); if (!p?.pin) return { ok: true };
  const wait = lockedFor(id, now); if (wait) return { ok: false, left: 0, wait };
  const h = await hashPin(pin, p.pin.salt, p.pin.iter);
  let diff = h.hash.length ^ p.pin.hash.length; for (let i = 0; i < h.hash.length; i++) diff |= h.hash.charCodeAt(i) ^ (p.pin.hash.charCodeAt(i) || 0);
  if (!diff && validPin(pin)) { clearLock(id); return { ok: true }; }
  const fails = (locks()[id]?.fails ?? 0) + 1;
  if (fails >= PIN_TRIES) { putLock(id, { fails: 0, until: now + PIN_WAIT_MS }); return { ok: false, left: 0, wait: PIN_WAIT_MS }; }
  putLock(id, { fails, until: 0 }); return { ok: false, left: PIN_TRIES - fails, wait: 0 };
}

/* ---------- one profile's data out and in ---------- */
/** One profile's stores as a file (no PIN in it): its way back is «Import profile». */
export function exportProfile(id: string): string {
  const p = profileOf(id) ?? activeProfile(); const data: Record<string, string> = {};
  for (const k of STORES) { const v = ls().getItem(keyFor(k, p.id)); if (v !== null) data[k] = v; }
  return JSON.stringify({ app: 'kurokawa-tools', kind: 'profile', v: 1, profile: { name: p.name, color: p.color, glyph: p.glyph }, data });
}
// (Playlists can hold thousands of channels: room for all a browser's store holds.)
export const PROFILE_FILE_MAX = 12 * 1024 * 1024;
/** A profile file read into a new profile: only the known stores, each as JSON text; nothing else of the file kept. */
export function importProfile(text: string, fallbackName = ''): { ok: true; profile: Profile } | { ok: false; why: 'size' | 'format' | 'full' | 'room' } {
  if (text.length > PROFILE_FILE_MAX) return { ok: false, why: 'size' };
  let j: { app?: unknown; kind?: unknown; v?: unknown; profile?: { name?: unknown; color?: unknown; glyph?: unknown }; data?: Record<string, unknown> };
  try { j = JSON.parse(text); } catch { return { ok: false, why: 'format' }; }
  if (!j || j.app !== 'kurokawa-tools' || j.kind !== 'profile' || j.v !== 1 || !j.data || typeof j.data !== 'object') return { ok: false, why: 'format' };
  const data: [string, string][] = [];
  for (const k of STORES) { const v = j.data[k]; if (typeof v !== 'string') continue; try { JSON.parse(v); data.push([k, v]); } catch { /* not kept */ } }
  if (profiles().length >= MAX_PROFILES) return { ok: false, why: 'full' };
  const p = addProfile(cleanName(j.profile?.name) || fallbackName, typeof j.profile?.color === 'number' ? j.profile.color : undefined, typeof j.profile?.glyph === 'number' ? j.profile.glyph : undefined)!;
  // (All of it or none: a profile without its playlists must not pass for the one that was saved.)
  try { for (const [k, v] of data) ls().setItem(keyFor(k, p.id), v); } catch { clearData(p.id); const r = registry(); r.list = r.list.filter((x) => x.id !== p.id); save(r); return { ok: false, why: 'room' }; }
  return { ok: true, profile: p };
}
