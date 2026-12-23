// What a backup takes from the app's database, because nothing else can bring it back: the channels of a long M3U list
// read from a file (video/bigLists.ts; one read from an address is read again from there), and the titles put right by
// hand on «On device» (tv/disk.ts). The rest of the backup — the small storage — is backup.ts.
import { db } from './db';

const HAND = 'tv.disk.hand'; const listKey = (id: string): string => `m3u.items:${id}`; const ID = /^[a-z0-9]{6,24}$/;
type Hand = { titles: Record<string, unknown>; files: Record<string, unknown> };
export interface Kept { lists?: Record<string, { url: string; name: string }[]>; hand?: Hand }
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** The long lists named in these keys (every profile's own) that have no address to be read from again. */
function fromFiles(data: Record<string, string>): string[] {
  return Object.entries(data).filter(([k]) => /^kt\.(?:p\.[a-z0-9]+\.)?playlists$/.test(k)).flatMap(([, v]) => { try { return (JSON.parse(v) as { id: string; big?: number; src?: string }[]).filter((p) => p?.big && !/^https?:/i.test(p.src ?? '')).map((p) => p.id); } catch { return []; } }).filter((id) => ID.test(id));
}
/** What goes with a backup's keys; null: nothing. `lists`: the section the corrections belong to was chosen. */
export async function keptFor(data: Record<string, string>, lists: boolean): Promise<Kept | null> {
  const out: Kept = {};
  for (const id of fromFiles(data)) { const xs = await db.getMeta<{ url: string; name: string }[]>(listKey(id)).catch(() => undefined); if (Array.isArray(xs) && xs.length) (out.lists ??= {})[id] = xs; }
  if (lists) { const x = await db.getMeta<Hand>(HAND).catch(() => undefined); if (x && Object.keys({ ...x.titles, ...x.files }).length) out.hand = x; }
  return out.lists || out.hand ? out : null;
}
/** Put back beside the restored keys: nothing that is here already is replaced. */
export async function putKept(k: unknown, data: Record<string, string>, lists: boolean): Promise<void> {
  if (!isObj(k)) return; const from = isObj(k.lists) ? k.lists : {};
  for (const id of fromFiles(data)) {
    const xs = from[id]; if (!Array.isArray(xs) || (await db.getMeta<unknown[]>(listKey(id)).catch(() => null))?.length) continue;
    const ok = xs.filter((x) => isObj(x) && typeof x.url === 'string' && typeof x.name === 'string'); if (ok.length) await db.setMeta(listKey(id), ok);
  }
  if (!lists || !isObj(k.hand) || !isObj(k.hand.titles) || !isObj(k.hand.files)) return;
  const here = await db.getMeta<Hand>(HAND).catch(() => undefined); await db.setMeta(HAND, { titles: { ...k.hand.titles, ...here?.titles }, files: { ...k.hand.files, ...here?.files } });
}
