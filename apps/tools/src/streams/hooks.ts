// What a stream search tells the rest of the app when it ends, set by the app at start (main.ts): the search itself
// (gather.ts) stays free of the pages' storage, so it loads outside a browser too (the tests run it in plain Node).
/** A title's own add-ons that gave streams («Where to watch» on its page). */
export const streamHooks: { recordWhere?: (metaId: string, names: string[]) => void } = {};
