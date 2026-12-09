// Fetched fonts kept with the app's own stored fonts (fonts.ts addFonts — the same list the player and the font
// picker read), each with its sha256, the source it came from, its licence label, when it was fetched and last used.
// The fetched fonts together stay under the cache cap (fontDir.ts capMb, 500 MB by default): the least recently used
// go first, and a font in use is never removed. One file is at most 40 MB. The same bytes are never kept twice.
import type { Licence } from './source';
import { normFamily } from './normalise';

export const FILE_CAP = 40 << 20;
export interface StoredFont { id: string; family: string; file: string; size: number; sha256: string; source: string; licence: Licence; fetchedAt: number; lastUsed: number }
/** Where the files and their notes live (the app's fonts and its database; a test hands in its own). */
export interface StoreBackend {
  add(file: File): Promise<string | null>;
  remove(id: string): Promise<void>;
  ids(): Promise<Set<string>>;
  names(): Promise<string[]>;
  read(): Promise<StoredFont[]>;
  write(v: StoredFont[]): Promise<void>;
}
const META = 'fontNet:store';
export function appBackend(): StoreBackend {
  return {
    add: async (file) => { const F = await import('../fonts'); const before = new Set((await F.library()).map((x) => x.id)); await F.addFonts([file]); return (await F.library()).find((x) => !before.has(x.id))?.id ?? null; },
    remove: async (id) => { const F = await import('../fonts'); await F.removeFont(id); },
    ids: async () => { const F = await import('../fonts'); return new Set((await F.library()).map((x) => x.id)); },
    names: async () => { const F = await import('../fonts'); return [...(await F.library()).flatMap((x) => x.families), ...((await F.folderIndex().catch(() => null)) ?? []).flatMap((x) => x.families)]; },
    read: async () => { const { db } = await import('../../db'); return (await db.getMeta<StoredFont[]>(META)) ?? []; },
    write: async (v) => { const { db } = await import('../../db'); await db.setMeta(META, v); },
  };
}

export async function sha256(b: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>)); return [...d].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export interface Store {
  /** Whether the app already has the family (its stored fonts, the user's fonts folder), by normalised name. */
  has(family: string): Promise<boolean>;
  /** The files kept for the family; 'present' when every one was already kept, 'tooBig' when none fit. */
  save(files: { name: string; bytes: Uint8Array }[], note: { family: string; source: string; licence: Licence }): Promise<{ state: 'saved' | 'present' | 'tooBig'; ids: string[] }>;
  /** The family's fonts marked as used now. */
  touch(family: string): Promise<void>;
  /** The least recently used fetched fonts removed until they fit `capBytes`; a held family is kept. */
  evict(capBytes: number, held: (family: string) => boolean): Promise<string[]>;
  list(): Promise<StoredFont[]>;
  /** These fetched fonts removed (their files and their notes); the ids removed. */
  remove(ids: string[]): Promise<string[]>;
}

export function makeStore(be: StoreBackend = appBackend(), now: () => number = Date.now): Store {
  // (One change at a time: two families saved together never write over each other's notes.)
  let chain: Promise<unknown> = Promise.resolve();
  const one = <T,>(fn: () => Promise<T>): Promise<T> => { const p = chain.then(fn); chain = p.catch(() => undefined); return p; };
  const live = async (): Promise<StoredFont[]> => { const ids = await be.ids(); return (await be.read()).filter((x) => ids.has(x.id)); };
  return {
    has: async (family) => { const n = normFamily(family); return !!n && (await be.names()).some((x) => normFamily(x) === n); },
    save: (files, note) => one(async () => {
      const list = await live(); const ids: string[] = []; let kept = 0, fit = 0;
      for (const f of files) {
        if (f.bytes.length > FILE_CAP) continue; fit++;
        const sum = await sha256(f.bytes); const had = list.find((x) => x.sha256 === sum);
        if (had) { had.lastUsed = now(); ids.push(had.id); continue; }
        const id = await be.add(new File([f.bytes as Uint8Array<ArrayBuffer>], f.name, { type: 'font/ttf' })); if (!id) continue;
        list.push({ id, family: note.family, file: f.name, size: f.bytes.length, sha256: sum, source: note.source, licence: note.licence, fetchedAt: now(), lastUsed: now() }); ids.push(id); kept++;
      }
      await be.write(list);
      return { state: !fit ? 'tooBig' : kept ? 'saved' : 'present', ids };
    }),
    touch: (family) => one(async () => { const n = normFamily(family); const list = await be.read(); let hit = false; for (const x of list) if (normFamily(x.family) === n) { x.lastUsed = now(); hit = true; } if (hit) await be.write(list); }),
    evict: (capBytes, held) => one(async () => {
      const list = await live(); let total = list.reduce((a, x) => a + x.size, 0); const gone: string[] = [];
      for (const x of [...list].sort((a, b) => a.lastUsed - b.lastUsed)) {
        if (total <= capBytes) break; if (held(x.family)) continue;
        await be.remove(x.id); total -= x.size; gone.push(x.id);
      }
      await be.write(list.filter((x) => !gone.includes(x.id))); return gone;
    }),
    list: () => live(),
    remove: (ids) => one(async () => {
      const list = await live(); const gone: string[] = [];
      for (const x of list) if (ids.includes(x.id)) { await be.remove(x.id); gone.push(x.id); }
      await be.write(list.filter((x) => !gone.includes(x.id))); return gone;
    }),
  };
}
