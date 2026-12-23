// Fetched fonts kept with the app's own stored fonts (fonts.ts addFonts — the same list the player and the font
// picker read), each with its sha256, the source it came from, when it was fetched and last used.
// The fetched fonts together stay under the cache cap (fontDir.ts capMb, 500 MB by default): the least recently used
// go first, and a font in use is never removed. One file is at most 40 MB. The same bytes are never kept twice.
import { normFamily } from './normalise';
import { matchScore } from './match';
import { normName } from '../fontResolve';

export const FILE_CAP = 40 << 20;
export interface StoredFont { id: string; family: string; file: string; size: number; sha256: string; source: string; fetchedAt: number; lastUsed: number; /** Kept by the user's own hand (tryout.ts): never removed to make room. */ mine?: true }
/** Where the files and their notes live (the app's fonts and its database; a test hands in its own). */
export interface StoreBackend {
  add(file: File): Promise<string | null>;
  remove(id: string): Promise<void>;
  ids(): Promise<Set<string>>;
  names(): Promise<string[]>;
  /** Those fonts, each with its names, its reference and a way to read it (none: an alias is never made). */
  fonts?(): Promise<{ names: string[]; ref?: string; size?: number; read(): Promise<Uint8Array | null> }[]>;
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
    fonts: async () => {
      const F = await import('../fonts'); const FS = await import('../fontSources');
      return [...(await F.library()).map((x) => ({ names: x.families, ref: `db:${x.id}`, size: x.size, read: () => FS.fontBytes(`db:${x.id}`) })), ...((await F.folderIndex().catch(() => null)) ?? []).map((x) => ({ names: x.families, ref: `path:${x.path}`, size: x.size, read: () => FS.fontBytes(`path:${x.path}`) }))];
    },
    read: async () => { const { db } = await import('../../db'); return (await db.getMeta<StoredFont[]>(META)) ?? []; },
    write: async (v) => { const { db } = await import('../../db'); await db.setMeta(META, v); },
  };
}

export async function sha256(b: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>)); return [...d].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export interface Store {
  /** Whether the app already has a font of exactly this name (its stored fonts, the user's fonts folder), as the player
   *  looks for it: a font only alike — «Foo Extra Bold» for «Foo» — is not found by a subtitle asking «Foo».
   *  `not`: files the user refused for the name (their references) do not count. */
  has(family: string, not?: string[]): Promise<boolean>;
  /** The fonts here that are the family under another name, the nearest name's only (index.ts makes the alias); one the
   *  user refused for it is passed over. */
  near(family: string, refuse?: ((b: Uint8Array) => boolean) | null): Promise<{ score: number; files: Uint8Array[] }>;
  /** Every font here, with a way to read it. */
  here(): Promise<{ names: string[]; ref?: string; size?: number; read(): Promise<Uint8Array | null> }[]>;
  /** The files kept for the family; 'present' when every one was already kept, 'tooBig' when none fit. */
  save(files: { name: string; bytes: Uint8Array }[], note: { family: string; source: string; mine?: boolean }): Promise<{ state: 'saved' | 'present' | 'tooBig'; ids: string[] }>;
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
    has: async (family, not) => {
      const n = normName(family); if (!n) return false; const is = (x: string): boolean => normName(x) === n;
      return not?.length && be.fonts ? (await be.fonts()).some((f) => f.names.some(is) && !not.includes(f.ref ?? '')) : (await be.names()).some(is);
    },
    near: async (family, refuse) => {
      const by = new Map<number, { read(): Promise<Uint8Array | null> }[]>();
      for (const f of (await be.fonts?.()) ?? []) { const s = Math.max(0, ...f.names.map((n) => matchScore(family, n))); if (s) by.set(s, [...(by.get(s) ?? []), f]); }
      for (const [score, top] of [...by].sort((a, b) => b[0] - a[0])) {
        const files: Uint8Array[] = []; for (const f of top.slice(0, 16)) { const b = await f.read().catch(() => null); if (b && !refuse?.(b)) files.push(b); } if (files.length || !refuse) return { score, files };
      }
      return { score: 0, files: [] };
    },
    here: async () => (await be.fonts?.()) ?? [],
    save: (files, note) => one(async () => {
      const list = await live(); const ids: string[] = []; let kept = 0, fit = 0;
      for (const f of files) {
        if (f.bytes.length > FILE_CAP) continue; fit++;
        const sum = await sha256(f.bytes); const had = list.find((x) => x.sha256 === sum);
        if (had) { had.lastUsed = now(); if (note.mine) had.mine = true; ids.push(had.id); continue; }
        const id = await be.add(new File([f.bytes as Uint8Array<ArrayBuffer>], f.name, { type: 'font/ttf' })); if (!id) continue;
        list.push({ id, family: note.family, file: f.name, size: f.bytes.length, sha256: sum, source: note.source, fetchedAt: now(), lastUsed: now(), ...(note.mine ? { mine: true as const } : {}) }); ids.push(id); kept++;
      }
      await be.write(list);
      return { state: !fit ? 'tooBig' : kept ? 'saved' : 'present', ids };
    }),
    touch: (family) => one(async () => { const n = normFamily(family); const list = await be.read(); let hit = false; for (const x of list) if (normFamily(x.family) === n) { x.lastUsed = now(); hit = true; } if (hit) await be.write(list); }),
    evict: (capBytes, held) => one(async () => {
      const list = await live(); let total = list.reduce((a, x) => a + x.size, 0); const gone: string[] = [];
      for (const x of [...list].sort((a, b) => a.lastUsed - b.lastUsed)) {
        if (total <= capBytes) break; if (x.mine || held(x.family)) continue;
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
