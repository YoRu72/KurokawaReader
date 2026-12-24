// A backup being brought in, as the other pages tell it: how far it is, or that the app was closed in the middle of it.
// Small enough to be asked by any page: what carries it out (backupBring.ts) is not loaded for it.
import { activeId } from '../library/profiles';

export interface BringNow { id: string; /** Works done, of all. */ a: number; b: number; /** Nobody carries it out: it can go on. */ cut: boolean }
const AT = 'kt.tmp.mangaBring', SAID = 'kt-manga-bring'; let live = '';
const store = (): Storage | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };
/** Null: it is over, or was stopped: nothing is left to say. */
export function tellBring(n: { id: string; a: number; b: number } | null, profile: string): void {
  live = n?.id ?? ''; try { if (n) store()?.setItem(AT, JSON.stringify({ ...n, p: profile })); else store()?.removeItem(AT); } catch { /* full: only the pages do not hear of it */ }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') window.dispatchEvent(new Event(SAID));
}
/** Of this profile. */
export function bringNow(): BringNow | null {
  try { const x = JSON.parse(store()?.getItem(AT) ?? 'null') as { id?: unknown; a?: unknown; b?: unknown; p?: unknown } | null; return x && typeof x.id === 'string' && x.p === activeId() ? { id: x.id, a: Number(x.a) || 0, b: Number(x.b) || 0, cut: live !== x.id } : null; } catch { return null; }
}
export const forgetBring = (): void => { if (!live) { try { store()?.removeItem(AT); } catch { /* none */ } } };
export function onBring(f: () => void): () => void { window.addEventListener(SAID, f); return () => window.removeEventListener(SAID, f); }
