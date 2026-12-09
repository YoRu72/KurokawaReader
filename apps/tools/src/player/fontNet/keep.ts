// Keeping fetched fonts outside the app's cache: on a phone saved into the user's own fonts folder, on a Windows PC
// installed for the current account. One rule for both, the same in the phone's plugin (KtFontWalk.planKeep) and the
// PC shell (fontkeep.rs plan_keep), all three run on one table (tests/data/fontkeep-cases.txt):
//   - a file there with the same bytes (sha256) → already there, nothing written;
//   - a file there with the same name and size whose bytes were not read → already there;
//   - otherwise written under its own name, or « (2)», « (3)»… when that name is taken by another file — a file there
//     is never written over.
// Names compared without case (Windows' and most providers' way). Pure: no screen, no storage.

export interface KeepHave { name: string; size: number; sha256?: string }
export type KeepPlan = { act: 'alreadyThere' | 'write'; as: string };
export type KeepResultKind = 'saved' | 'installed' | 'alreadyThere' | 'removed' | 'failed';
export interface KeepResult { name: string; result: KeepResultKind; as?: string; reason?: string }

const lc = (s: string): string => s.toLowerCase();
/** A flat, safe file name: path and reserved characters made «_», leading dots dropped; «font.ttf» when nothing is left. */
export function safeName(name: string): string {
  const s = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/^[.\s]+/, '').trim();
  return s || 'font.ttf';
}
/** `name`, or the first « (n)» variant no file there has. */
export function freeName(name: string, taken: Set<string>): string {
  if (!taken.has(lc(name))) return name;
  const dot = name.lastIndexOf('.'); const base = dot > 0 ? name.slice(0, dot) : name; const ext = dot > 0 ? name.slice(dot) : '';
  for (let n = 2; n < 1000; n++) { const c = `${base} (${n})${ext}`; if (!taken.has(lc(c))) return c; }
  return `${base} (${Date.now()})${ext}`;
}
/** What to do with one file given what is there already. */
export function planKeep(f: { name: string; size: number; sha256: string }, have: KeepHave[]): KeepPlan {
  for (const x of have) if (x.sha256 && x.sha256 === f.sha256) return { act: 'alreadyThere', as: x.name };
  for (const x of have) if (!x.sha256 && x.size === f.size && lc(x.name) === lc(f.name)) return { act: 'alreadyThere', as: x.name };
  return { act: 'write', as: freeName(f.name, new Set(have.map((x) => lc(x.name)))) };
}
/** A batch's results counted: written, already there, and the names that failed with their reasons. */
export function tally(rs: KeepResult[]): { done: number; already: number; failed: { name: string; reason: string }[] } {
  let done = 0, already = 0; const failed: { name: string; reason: string }[] = [];
  for (const r of rs) { if (r.result === 'saved' || r.result === 'installed') done++; else if (r.result === 'alreadyThere') already++; else failed.push({ name: r.name, reason: r.reason || 'failed' }); }
  return { done, already, failed };
}
