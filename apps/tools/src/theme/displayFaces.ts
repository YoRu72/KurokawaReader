// Harbor's display faces the app does not ship, each for one role of the interface (a CSS variable of styles/fonts.css:
// --font-anime …): listed in the add-on repository's catalogue (repo/tools/fonts.json), a font's file fetched from the
// address there the first time its surface shows, checked against the catalogue's size and SHA-256, kept in the app's
// storage (so it works offline afterwards) and registered with the FontFace API. Until then — offline, or when a check
// fails — the role's stack goes on to the app's own font. Nothing of them is in the package. Loaded with its surface.
//
// The catalogue: { kurokawa: 'fonts', app: 'tools', format: 1, fonts: [{ id, name, family, role, faces: [{ url, weight,
// style, size, sha256 }] }] }.
import { addonUrl } from '../repo';

export interface DisplayFace { url: string; weight?: string; style?: string; size: number; sha256: string }
export interface DisplayFont { id: string; name: string; family: string; role: string; faces: DisplayFace[] }
/** What the faces need of the app (tests hand in their own). */
export interface FacesIo {
  fetchBytes(url: string): Promise<Uint8Array>;
  getMeta<T>(key: string): Promise<T | undefined>; setMeta<T>(key: string, v: T): Promise<void>;
  getFile(key: string): Promise<Blob | undefined>; putFile(key: string, b: Blob): Promise<void>;
  sha256(b: Uint8Array): Promise<string>;
  /** The face registered on the page; throws when the bytes are not a font. */
  add(family: string, bytes: ArrayBuffer, face: DisplayFace): Promise<void>;
}

// (The owner's rule: the Amiri family is never offered, fetched or shown — whatever a catalogue says.)
const banned = (f: DisplayFont): boolean => /amiri/i.test(`${f.id} ${f.name} ${f.family}`);
export const validFont = (f: DisplayFont): boolean => !!f && typeof f.id === 'string' && /^[\w-]{1,40}$/.test(f.id) && typeof f.family === 'string' && /^[\w -]{1,60}$/.test(f.family)
  && typeof f.role === 'string' && /^--font-[a-z-]{1,30}$/.test(f.role) && Array.isArray(f.faces) && f.faces.length > 0 && f.faces.length <= 4
  && f.faces.every((x) => !!x && typeof x.url === 'string' && /^https?:\/\//.test(x.url) && Number.isInteger(x.size) && x.size > 0 && x.size <= 4 << 20 && typeof x.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(x.sha256))
  && !banned(f);

/** Where the catalogue is: the repository's, or another given for development and tests (a server on this machine). */
const indexUrl = (): string => { try { return localStorage.getItem('kt.fontIndex') || addonUrl('tools/fonts.json'); } catch { return addonUrl('tools/fonts.json'); } };
const KEPT = 'displayFaces.kept'; const INDEX = 'displayFaces.index';
const fileKey = (id: string, i: number): string => `font:display:${id}:${i}`;

function appIo(): FacesIo {
  const lazy = { db: import('../db'), io: import('../themeIo'), packs: import('./packs') };
  return {
    fetchBytes: async (url) => (await lazy.io).themeIo.fetchBytes(url),
    getMeta: async (k) => (await lazy.db).db.getMeta(k), setMeta: async (k, v) => (await lazy.db).db.setMeta(k, v),
    getFile: async (k) => (await lazy.db).db.getFile(k), putFile: async (k, b) => (await lazy.db).db.putFile(k, b),
    sha256: async (b) => (await lazy.packs).sha256Hex(b),
    add: async (family, bytes, face) => { const ff = new FontFace(family, bytes, { weight: face.weight || '400', style: face.style || 'normal', display: 'swap' }); await ff.load(); document.fonts.add(ff); },
  };
}

/** A font's catalogue entry: the catalogue read from the repository (kept, so an offline start has the last one), else
 *  the one kept. */
async function entry(id: string, io: FacesIo): Promise<DisplayFont | undefined> {
  let list: DisplayFont[] | undefined;
  try {
    const j = JSON.parse(new TextDecoder().decode(await io.fetchBytes(indexUrl()))) as { kurokawa?: string; app?: string; fonts?: DisplayFont[] };
    if (j.kurokawa === 'fonts' && Array.isArray(j.fonts)) { list = j.fonts.filter(validFont); await io.setMeta(INDEX, list).catch(() => undefined); }
  } catch { /* offline: the one kept */ }
  list ??= ((await io.getMeta<DisplayFont[]>(INDEX).catch(() => undefined)) ?? []).filter(validFont);
  // (The catalogue the app was built with stands in where the repository's has no such font yet.)
  return list.find((f) => f.id === id) ?? ((await import('../../../../repo/tools/fonts.json')).default as { fonts: DisplayFont[] }).fonts.filter(validFont).find((f) => f.id === id);
}

const asked = new Map<string, Promise<boolean>>(); const failedAt = new Map<string, number>();
// (Several faces can arrive at once — the font picker asks for three: the kept list is read again and written one at a
//  time, or the last one in would drop the others from it.)
let keeping: Promise<unknown> = Promise.resolve();
/** A role's face (its catalogue id) on the page: registered from the device when kept; else its file fetched, checked
 *  (size and SHA-256), registered and kept. true once it is there; false — the app's own font stays — when it cannot be
 *  had (tried again a minute later at the soonest). */
export function ensureFace(id: string, io: FacesIo = appIo()): Promise<boolean> {
  const had = asked.get(id); if (had) return had;
  if (Date.now() - (failedAt.get(id) ?? 0) < 60_000) return Promise.resolve(false);
  const p = (async (): Promise<boolean> => {
    const kept = ((await io.getMeta<DisplayFont[]>(KEPT).catch(() => undefined)) ?? []).filter(validFont);
    const k = kept.find((f) => f.id === id);
    if (k) {
      const blobs = await Promise.all(k.faces.map((_, i) => io.getFile(fileKey(id, i)).catch(() => undefined)));
      if (blobs.every(Boolean)) { for (const [i, b] of blobs.entries()) await io.add(k.family, await b!.arrayBuffer(), k.faces[i]); return true; }
    }
    const f = await entry(id, io); if (!f) return false;
    const got: Uint8Array[] = [];
    for (const x of f.faces) {
      const b = await io.fetchBytes(x.url);
      if (b.length !== x.size) throw new Error(`size ${b.length} ≠ ${x.size}`);
      if ((await io.sha256(b)).toLowerCase() !== x.sha256.toLowerCase()) throw new Error('checksum differs');
      got.push(b);
    }
    // (Registered first: a file that is not a font throws here, before anything is kept.)
    for (const [i, b] of got.entries()) await io.add(f.family, b.slice().buffer as ArrayBuffer, f.faces[i]);
    for (const [i, b] of got.entries()) await io.putFile(fileKey(id, i), new Blob([b as Uint8Array<ArrayBuffer>], { type: 'font/ttf' }));
    await (keeping = keeping.catch(() => undefined).then(async () => io.setMeta(KEPT, [...((await io.getMeta<DisplayFont[]>(KEPT).catch(() => undefined)) ?? []).filter(validFont).filter((x) => x.id !== id), f])));
    return true;
  })().catch(() => false).then((ok) => { if (!ok) { asked.delete(id); failedAt.set(id, Date.now()); } return ok; });
  asked.set(id, p);
  return p;
}
/** (Tests) forget what was asked this session. */
export const forgetAsked = (): void => { asked.clear(); failedAt.clear(); };
