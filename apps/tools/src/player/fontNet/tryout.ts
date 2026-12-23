// A font tried without keeping it (shared/font-ts/tryout.ts) over the player's own sources; kept, it goes where every
// fetched font goes, and may become the user's choice for a name (choices.ts).
import * as Try from '../../../../../shared/font-ts/tryout';
import { normFamily, normName } from '../../../../../shared/font-ts/normalise';
import { setChoice, undoChoice, unrefuse } from './choices';
import { engine } from './index';

export { dropTried, triedFont, triedFonts, wearTried } from '../../../../../shared/font-ts/tryout';
export type { Tried, TriedFile, TryOpts, TryResult } from '../../../../../shared/font-ts/tryout';
const { dropTried, triedFont } = Try;
const same = (a: string, b: string): boolean => normName(a) === normName(b);
export const tryFont = (font: { family: string; places?: { source: string; name: string }[] }, o?: Try.TryOpts): Promise<Try.TryResult> => Try.tryFont(engine, font, o);
/** (`ref`: as fontSources.ts names it.) */
export const tryHere = (ref: string, o?: { family?: string; computer?: boolean }): Promise<Try.TryResult> => Try.tryHere(ref, async () => (await import('../fontSources')).fontBytes(ref), o);
/** Kept: with the app's fetched fonts, and never removed to make room. `asked`: the name it is to be drawn for from now
 *  on. False: it could not be written, or it is not tried any more. */
export async function keepTried(id: string, o: { asked?: string } = {}): Promise<boolean> {
  const t = triedFont(id); if (!t) return false; const E = await engine(); const asked = o.asked?.trim().replace(/^@/, '');
  if (!t.here) {
    const s = await E.d.store.save(t.files.map(({ name, bytes }) => ({ name, bytes })), { family: t.family, source: t.source ?? '', mine: true }).catch(() => null); if (s?.state !== 'saved' && s?.state !== 'present') return false;
    if (s.state === 'saved' && E.d.prefs().keep) void E.d.keepOut(s.ids).catch(() => undefined); E.q.clearMiss(normFamily(t.family));
  }
  dropTried(id);
  if (asked && !same(asked, t.family)) { await setChoice(asked, { use: 'font', family: t.family, ...(t.source ? { source: t.source } : {}), ...(t.here?.computer ? { computer: true } : {}) }); return true; }
  // (The font of that very name chosen: an earlier choice or refusal of it no longer stands.)
  if (asked) { await undoChoice(asked); await unrefuse(asked); } try { E.d.onReady(); } catch { /* the player gone */ } return true;
}
