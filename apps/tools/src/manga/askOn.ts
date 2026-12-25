// A round of asking whose page was left. What the extensions were asked is still wanted when the reader comes back from a
// work to the search it was found in, or opens a chapter while half of them have yet to say what they have of it: so the
// round goes on behind everything else (asks.ts, need 2) and is taken up where it stands by whoever asks the same. One of
// each kind; another question ends it, and so does time. What it has learned is kept by then, as after any other.
import { onPolicyChange } from './policy';

type Kind = 'search' | 'work';
interface Left { key: string; what: unknown; stop: () => void; timer: ReturnType<typeof setTimeout> }
/** So long after the page was left nobody is coming back to it. */
const LEFT = 5 * 60_000; const left = new Map<Kind, Left>(); let wired = false;
/** Whoever asked the last question of this kind is not waited for any more. */
export function letGo(kind: Kind): void { const l = left.get(kind); if (!l) return; left.delete(kind); clearTimeout(l.timer); l.stop(); }
export function leaveOn(kind: Kind, key: string, what: unknown, stop: () => void): void {
  // (What may be asked has changed: it is begun anew by whoever looks at it next.)
  if (!wired) { wired = true; onPolicyChange(() => { letGo('search'); letGo('work'); }); } letGo(kind); left.set(kind, { key, what, stop, timer: setTimeout(() => letGo(kind), LEFT) });
}
/** What was left under one of these names; anything else of its kind ends. */
export function takeUp<T>(kind: Kind, keys: readonly string[]): T | null { const l = left.get(kind); if (!l) return null; if (!keys.includes(l.key)) { letGo(kind); return null; } left.delete(kind); clearTimeout(l.timer); return l.what as T; }
