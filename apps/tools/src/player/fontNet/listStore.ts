// Where the sources' lists are kept: the app's own database (kt.fontList:<source>), not its settings nor a backup — a
// list can be fetched again.
import type { KeptList, ListStore } from '../../../../../shared/font-ts/lists';

export const dbListStore: ListStore = {
  get: async (id) => (await import('../../db')).db.getMeta<KeptList>(`fontList:${id}`), set: async (id, v) => (await import('../../db')).db.setMeta(`fontList:${id}`, v), drop: async (id) => (await import('../../db')).db.deleteMeta(`fontList:${id}`),
};
