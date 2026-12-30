// Optional reading fonts (Harbor's e-book reader's that the app does not ship): listed from the add-on repository's
// catalogue (repo/reader/fonts.json), each font's files fetched from the font's own upstream the first time it is
// chosen, checked against the catalogue's size (and SHA-256 where it gives one), kept in IndexedDB beside the books'
// files — so they work offline afterwards — and registered with the FontFace API. Nothing of them in the package.
//
// The catalogue: { kurokawa: 'fonts', format: 1, fonts: [{ id, name, family, script: 'latin' | 'arabic',
//   faces: [{ url, weight, style, size, sha256? }] }] }. A setting names one as `extra:<id>`.
import { db } from './db';
import { addonUrl } from './repo';

export interface ExtraFace { url: string; weight?: string; style?: string; size: number; sha256?: string }
export interface ExtraFont { id: string; name: string; family: string; script: 'latin' | 'arabic'; faces: ExtraFace[] }

// (The owner's rule: the Amiri family is never offered, fetched or shown — whatever a catalogue says.)
const banned = (f: Pick<ExtraFont, 'id' | 'name' | 'family'>): boolean => /amiri/i.test(`${f.id} ${f.name} ${f.family}`);
const valid = (f: ExtraFont): boolean => !!f && typeof f.id === 'string' && /^[\w-]+$/.test(f.id) && typeof f.family === 'string' && !!f.family && (f.script === 'latin' || f.script === 'arabic')
  && Array.isArray(f.faces) && f.faces.length > 0 && f.faces.every((x) => typeof x.url === 'string' && /^https?:\/\//.test(x.url) && x.size > 0);

/** Where the catalogue is: the repository's, or another given for development and tests (a server on this machine). */
const indexUrl = (): string => { try { return localStorage.getItem('kr.fontIndex') || addonUrl('reader/fonts.json'); } catch { return addonUrl('reader/fonts.json'); } };

let catalogue: ExtraFont[] = []; let kept: ExtraFont[] = [];
const listeners = new Set<() => void>();
const changed = (): void => listeners.forEach((fn) => fn());
export function onExtrasChange(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }

/** The catalogue as last read (kept on the device, so the list is there offline) and the fonts on the device. */
export const extrasSync = (): { catalogue: ExtraFont[]; kept: ExtraFont[] } => ({ catalogue, kept });
export const isKept = (id: string): boolean => kept.some((f) => f.id === id);
/** The CSS family of a setting's `extra:<id>`: the font's while it is on the device, else nothing. */
export const extraFamily = (id: string): string | undefined => { const f = kept.find((x) => x.id === id); return f ? `'${f.family.replace(/'/g, '')}'` : undefined; };

async function register(f: ExtraFont, i: number, blob: Blob): Promise<FontFace> {
  const face = new FontFace(f.family.replace(/'/g, ''), await blob.arrayBuffer(), { weight: f.faces[i].weight || '400', style: f.faces[i].style || 'normal', display: 'swap' });
  await face.load(); return face;
}

/** The catalogue the app was built with stands in until the repository's has been read once: given by the lists of fonts
 *  as they are loaded (src/ui/options.ts), or read when a font of it is fetched — the library never needs it. */
export function standIn(j: unknown): void { if (!catalogue.length && indexUrl() === addonUrl('reader/fonts.json')) { catalogue = (j as { fonts: ExtraFont[] }).fonts.filter((f) => valid(f) && !banned(f)); } }

/** At start: the kept fonts registered from the device, the catalogue last read put back. No request. */
export async function loadExtras(): Promise<void> {
  const last = await db.getMeta<ExtraFont[]>('fontExtras.index').catch(() => undefined); if (last) catalogue = last.filter((f) => valid(f) && !banned(f));
  kept = ((await db.getMeta<ExtraFont[]>('fontExtras.kept').catch(() => undefined)) ?? []).filter((f) => valid(f) && !banned(f));
  for (const f of kept) for (let i = 0; i < f.faces.length; i++) {
    const blob = await db.getFile(`font:extra:${f.id}:${i}`).catch(() => undefined);
    if (blob) await register(f, i, blob).then((face) => document.fonts.add(face)).catch(() => undefined);
  }
  changed();
}

let refreshed = false; let triedAt = 0;
/** The catalogue read again from the repository: once a session (offline, tried again a minute later at the soonest).
 *  True for the one call that found it changed — the caller draws the lists again then, and only then. */
export async function refreshExtras(): Promise<boolean> {
  if (refreshed || Date.now() - triedAt < 60_000) return false;
  refreshed = true; triedAt = Date.now();
  try {
    const { themeIo } = await import('./readertheme/io');
    const j = JSON.parse(new TextDecoder().decode(await themeIo.fetchBytes(indexUrl()))) as { kurokawa?: string; fonts?: ExtraFont[] };
    if (j.kurokawa !== 'fonts' || !Array.isArray(j.fonts)) return false;
    const next = j.fonts.filter((f) => valid(f) && !banned(f));
    if (JSON.stringify(next) === JSON.stringify(catalogue)) return false;
    catalogue = next; await db.setMeta('fontExtras.index', next).catch(() => undefined); changed(); return true;
  } catch { refreshed = false; return false; }
}

const busy = new Map<string, Promise<void>>();
export const isFetching = (id: string): boolean => busy.has(id);
/** A font's files fetched, checked, registered and kept. Throws (keeping nothing) when one cannot be had. */
export function fetchExtra(id: string): Promise<void> {
  const had = busy.get(id); if (had) return had;
  const p = (async () => {
    if (!catalogue.length) standIn((await import('../../../repo/reader/fonts.json')).default);
    const f = catalogue.find((x) => x.id === id) ?? kept.find((x) => x.id === id);
    if (!f || banned(f)) throw new Error('unknown font');
    if (isKept(id)) return;
    const [{ themeIo }, { sha256Hex }] = await Promise.all([import('./readertheme/io'), import('./theme/packs')]);
    const blobs: Blob[] = []; const faces: FontFace[] = [];
    for (const [i, x] of f.faces.entries()) {
      const bytes = await themeIo.fetchBytes(x.url);
      if (bytes.length !== x.size) throw new Error(`size ${bytes.length} ≠ ${x.size}`);
      if (x.sha256 && (await sha256Hex(bytes)) !== x.sha256.toLowerCase()) throw new Error('checksum differs');
      const blob = new Blob([bytes as unknown as ArrayBuffer], { type: 'font/otf' });
      faces.push(await register(f, i, blob)); blobs.push(blob);   // (a file that is not a font throws here, before anything is kept)
    }
    for (const [i, b] of blobs.entries()) await db.putFile(`font:extra:${f.id}:${i}`, b);
    for (const face of faces) document.fonts.add(face);
    kept = [...kept.filter((x) => x.id !== id), f];
    await db.setMeta('fontExtras.kept', kept);
    changed();
  })().finally(() => busy.delete(id));
  busy.set(id, p); changed();
  return p;
}

/** A kept font taken off the device. */
export async function removeExtra(id: string): Promise<void> {
  const f = kept.find((x) => x.id === id); if (!f) return;
  for (const face of [...document.fonts]) if (face.family.replace(/^['"]|['"]$/g, '') === f.family) document.fonts.delete(face);
  for (let i = 0; i < f.faces.length; i++) await db.deleteFile(`font:extra:${f.id}:${i}`).catch(() => undefined);
  kept = kept.filter((x) => x.id !== id);
  await db.setMeta('fontExtras.kept', kept);
  changed();
}
