// What a stream search tells the rest of the app when it ends, set by the app at start (main.ts): the search itself
// (gather.ts) stays free of the pages' storage, so it loads outside a browser too (the tests run it in plain Node).
/** A title's own add-ons that gave streams («Where to watch» on its page). */
export const streamHooks: { recordWhere?: (metaId: string, names: string[]) => void } = {};

/** A stream chosen to play (./autoplay.ts): what to keep of it — the last link, the release group — once the player
 *  that opens next shows its picture, so a stream that never starts is not reused. */
let pending: { at: number; commit: () => void } | null = null;
export function onStreamStarted(commit: (() => void) | null): void { pending = commit ? { at: Date.now(), commit } : null; }
/** Given back by a player closed before its picture (a retry, another engine): for the next one, unless another
 *  stream was chosen meanwhile. */
export function returnStreamStarted(commit: () => void): void { if (!pending) pending = { at: Date.now(), commit }; }
/** Taken by the player opening (player/recoverHost.ts): the stream's, when chosen in the last two minutes. */
export function takeStreamStarted(): (() => void) | null { const p = pending; pending = null; return p && Date.now() - p.at < 120_000 ? p.commit : null; }
