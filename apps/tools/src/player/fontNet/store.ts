// Where the player's fetched fonts are kept: with the app's own stored fonts, their notes in its database. The keeping
// itself is shared (shared/font-ts/store.ts).
import { makeStore as make, type Store, type StoreBackend, type StoredFont } from '../../../../../shared/font-ts/store';
export { FILE_CAP, sha256 } from '../../../../../shared/font-ts/store';
export type { Store, StoreBackend, StoredFont } from '../../../../../shared/font-ts/store';

const META = 'fontNet:store';
/** The app's stored fonts (fonts.ts addFonts — the same list the player and the font picker read) and its database. */
function appBackend(): StoreBackend {
  return {
    add: async (file) => { const F = await import('../fonts'); const before = new Set((await F.library()).map((x) => x.id)); await F.addFonts([file]); return (await F.library()).find((x) => !before.has(x.id))?.id ?? null; },
    remove: async (id) => { const F = await import('../fonts'); await F.removeFont(id); },
    ids: async () => { const F = await import('../fonts'); return new Set((await F.library()).map((x) => x.id)); },
    names: async () => { const F = await import('../fonts'); return [...(await F.library()).flatMap((x) => x.families), ...((await F.folderIndex().catch(() => null)) ?? []).flatMap((x) => x.families)]; },
    fonts: async () => {
      const F = await import('../fonts'); const FS = await import('../fontSources');
      return [...(await F.library()).map((x) => ({ names: x.families, ref: `db:${x.id}`, size: x.size, read: () => FS.fontBytes(`db:${x.id}`) })), ...((await F.folderIndex().catch(() => null)) ?? []).map((x) => ({ names: x.families, ref: `path:${x.path}`, size: x.size, read: () => FS.fontBytes(`path:${x.path}`) }))];
    },
    read: async () => { const { db } = await import('../../db'); return (await db.getMeta<StoredFont[]>(META)) ?? []; },
    write: async (v) => { const { db } = await import('../../db'); await db.setMeta(META, v); },
  };
}
export const makeStore = (be: StoreBackend = appBackend(), now: () => number = Date.now): Store => make(be, now);
