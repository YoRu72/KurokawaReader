// Parental controls at the start (kept tiny: the rest is library/parental.ts and views/parental.ts, fetched when used):
// the places of the bar a profile has locked, hidden until the parent PIN is entered in this run of the app.
export const PARENTAL_KEY = 'kt.parental'; export const PARENTAL_OPEN = 'kt.parental.open';
export interface ParentalRule { pin?: { salt: string; hash: string; iter: number }; tabs?: string[]; limit?: number }
export function ruleOf(id: string): ParentalRule | null { try { const j = JSON.parse(localStorage.getItem(PARENTAL_KEY) ?? '{}') as Record<string, ParentalRule>; return j?.[id]?.pin ? j[id] : null; } catch { return null; } }
/** Unlocked with the parent PIN in this run of the app. */
export const isOpen = (id: string): boolean => { try { return sessionStorage.getItem(PARENTAL_OPEN) === id; } catch { return false; } };
/** The places hidden now (never Settings, the way back in). */
export const lockedPlaces = (id: string): string[] => { const r = ruleOf(id); return r && !isOpen(id) ? (r.tabs ?? []).filter((x) => x !== 'settings') : []; };
