// Parental controls of a profile (local only): a parent PIN (salted and hashed as the profile PIN is, its own five tries
// then a wait), the places of the bar hidden until it is entered, and a daily limit — the seconds a video plays or manga
// is read are counted per profile per day; once the limit is reached both close and stay locked until the parent
// PIN is entered (for the rest of that day) or the day changes.
import { hashPin, validPin, PIN_TRIES, PIN_WAIT_MS, type PinAnswer } from './profiles';
import { PARENTAL_KEY, PARENTAL_OPEN, ruleOf, type ParentalRule } from './parentalGate';
export { ruleOf, lockedPlaces, isOpen } from './parentalGate';

const all = (): Record<string, ParentalRule> => { try { return (JSON.parse(localStorage.getItem(PARENTAL_KEY) ?? '{}') as Record<string, ParentalRule>) ?? {}; } catch { return {}; } };
const putAll = (m: Record<string, ParentalRule>) => { try { if (Object.keys(m).length) localStorage.setItem(PARENTAL_KEY, JSON.stringify(m)); else localStorage.removeItem(PARENTAL_KEY); } catch { /* full */ } try { window.dispatchEvent(new Event('kt-parental')); } catch { /* no page */ } };
/** The choices a rule can hold: the daily limits offered (minutes; 0 none). */
export const LIMITS = [0, 30, 60, 90, 120, 180, 240] as const;
const cleanTabs = (l: unknown): string[] => (Array.isArray(l) ? [...new Set(l.filter((x): x is string => typeof x === 'string' && /^[a-z]{2,12}$/.test(x) && x !== 'settings'))] : []);

/** Parental controls turned on with a parent PIN (or the PIN changed). */
export async function setParentPin(id: string, pin: string): Promise<boolean> {
  if (!validPin(pin)) return false; const m = all(); m[id] = { ...(m[id] ?? {}), pin: await hashPin(pin) }; putAll(m); clearTries(id); return true;
}
/** Parental controls off for the profile: its PIN, places and limit forgotten. */
export function turnOff(id: string): void { const m = all(); delete m[id]; putAll(m); try { if (sessionStorage.getItem(PARENTAL_OPEN) === id) sessionStorage.removeItem(PARENTAL_OPEN); } catch { /* none */ } localStorage.removeItem(curfewKey(id)); }
export function setTabs(id: string, tabs: string[]): void { const m = all(); if (!m[id]?.pin) return; m[id] = { ...m[id], tabs: cleanTabs(tabs) }; putAll(m); }
export function setLimit(id: string, minutes: number): void { const m = all(); if (!m[id]?.pin) return; m[id] = { ...m[id], limit: (LIMITS as readonly number[]).includes(minutes) ? minutes : 0 }; putAll(m); }

/* ---------- the parent PIN tried (its own count of wrong tries) ---------- */
const TRIES = 'kt.parental.tries';
type Tries = Record<string, { fails: number; until: number }>;
const tries = (): Tries => { try { return JSON.parse(localStorage.getItem(TRIES) ?? '{}') as Tries; } catch { return {}; } };
const putTries = (id: string, v: { fails: number; until: number } | null) => { const t = tries(); if (v) t[id] = v; else delete t[id]; try { localStorage.setItem(TRIES, JSON.stringify(t)); } catch { /* full */ } };
function clearTries(id: string): void { putTries(id, null); }
export const waitFor = (id: string, now = Date.now()): number => { const x = tries()[id]; return x && x.until > now ? x.until - now : 0; };
export async function checkParentPin(id: string, pin: string, now = Date.now()): Promise<PinAnswer> {
  const r = ruleOf(id); if (!r?.pin) return { ok: true };
  const w = waitFor(id, now); if (w) return { ok: false, left: 0, wait: w };
  const h = await hashPin(pin, r.pin.salt, r.pin.iter);
  let diff = h.hash.length ^ r.pin.hash.length; for (let i = 0; i < h.hash.length; i++) diff |= h.hash.charCodeAt(i) ^ (r.pin.hash.charCodeAt(i) || 0);
  if (!diff && validPin(pin)) { clearTries(id); return { ok: true }; }
  const fails = (tries()[id]?.fails ?? 0) + 1;
  if (fails >= PIN_TRIES) { putTries(id, { fails: 0, until: now + PIN_WAIT_MS }); return { ok: false, left: 0, wait: PIN_WAIT_MS }; }
  putTries(id, { fails, until: 0 }); return { ok: false, left: PIN_TRIES - fails, wait: 0 };
}
/** Unlocked for this run of the app (the hidden places shown again), or locked again. */
export function open(id: string): void { try { sessionStorage.setItem(PARENTAL_OPEN, id); } catch { /* none */ } }
export function lock(): void { try { sessionStorage.removeItem(PARENTAL_OPEN); } catch { /* none */ } }

/* ---------- the daily limit ---------- */
export interface Curfew { date: string; seconds: number; unlocked: boolean }
const curfewKey = (id: string) => `kt.curfew.${id}`;
export const today = (d = new Date()): string => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
export function curfewOf(id: string, now = new Date()): Curfew {
  const day = today(now);
  try { const j = JSON.parse(localStorage.getItem(curfewKey(id)) ?? 'null') as Partial<Curfew> | null; if (j && j.date === day) return { date: day, seconds: Math.max(0, Number(j.seconds) || 0), unlocked: !!j.unlocked }; } catch { /* below */ }
  return { date: day, seconds: 0, unlocked: false };
}
export function saveCurfew(id: string, c: Curfew): void { try { localStorage.setItem(curfewKey(id), JSON.stringify(c)); } catch { /* full */ } }
/** Over today's limit (and not unlocked by the parent PIN today). */
export function timeUp(id: string, now = new Date()): boolean { const r = ruleOf(id); if (!r?.limit) return false; const c = curfewOf(id, now); return !c.unlocked && c.seconds >= r.limit * 60; }
/** Seconds of play added; answers whether the limit is now reached. */
export function addPlay(id: string, seconds: number, now = new Date()): boolean {
  const r = ruleOf(id); if (!r?.limit) return false; const c = curfewOf(id, now); if (c.unlocked) return false;
  c.seconds += seconds; saveCurfew(id, c); return c.seconds >= r.limit * 60;
}
/** The day's time runs while `runs` says so, a second at a time; `up` when it is used up, or was already. Answers how to stop counting. */
export function countTime(id: string, runs: () => boolean, up: () => void): () => void {
  if (!ruleOf(id)?.limit) return () => undefined; if (timeUp(id)) { const now = setTimeout(up, 0); return () => clearTimeout(now); }
  const timer = setInterval(() => { if (runs() && addPlay(id, 1)) { clearInterval(timer); up(); } }, 1000); return () => clearInterval(timer);
}
/** The rest of today unlocked (the parent PIN entered at the lock). */
export function unlockToday(id: string, now = new Date()): void { const c = curfewOf(id, now); saveCurfew(id, { ...c, unlocked: true }); }
/** Minutes left today (null: no limit). */
export function minutesLeft(id: string, now = new Date()): number | null { const r = ruleOf(id); if (!r?.limit) return null; const c = curfewOf(id, now); return c.unlocked ? null : Math.max(0, Math.ceil((r.limit * 60 - c.seconds) / 60)); }
