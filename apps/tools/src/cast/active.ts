// While a television plays (run.ts), what the app opens goes there and not to the player: a hook the player asks first,
// and nothing more here — the rest of casting is loaded when it is first used.
import type { PlayerSource } from '../player/source';

let take: ((src: PlayerSource) => void) | null = null;
export const castTaker = (f: ((src: PlayerSource) => void) | null): void => { take = f; };
export const casting = (): boolean => !!take;
/** True: the television has it. (A video another app asked for is played here: that app waits for its answer.) */
export function castTakes(src: PlayerSource): boolean { if (!take || src.forCaller) return false; take(src); return true; }
/** What a television plays, for a page loaded again meanwhile, or a phone's app closed and opened (run.ts resume). */
export const CAST_KEY = 'kt.tmp.cast';   // (kt.tmp: never in the settings backup)
