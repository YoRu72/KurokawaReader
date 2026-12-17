// The profile's own Trakt lists brought into Collections: each list one collection of the same name (made the first
// time, filled again later — a title already in it is not added twice, and nothing the user added here is taken out).
// Titles without an IMDb id are left out (the app knows films and series by it). Loaded only from Settings → Sync.
import { collections, createCollection, addToCollection, inCollection } from '../library/collections';
import { traktLists, traktListItems } from './extra';

export async function importTraktLists(): Promise<{ lists: number; added: number }> {
  const lists = await traktLists(); let added = 0; let made = 0;
  for (const l of lists) {
    const items = await traktListItems(l.id);
    const c = collections().find((x) => x.name === l.name) ?? createCollection(l.name); if (!c) continue; made++;
    for (const x of items) if (x.imdb && !inCollection(c.id, { kind: 'tv', id: x.imdb }) && addToCollection(c.id, { kind: 'tv', id: x.imdb, type: x.type, name: x.name, ...(x.poster ? { poster: x.poster } : {}), ...(x.year ? { year: String(x.year) } : {}) }, false)) added++;
  }
  return { lists: made, added };
}
