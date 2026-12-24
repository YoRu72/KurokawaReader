// User fonts: stored as blobs in IndexedDB and registered with the FontFace API
// at start-up, so they work offline and show up in the Visual Options lists.
import { db, uid } from './db';
import { extraFamily } from './fontextras';
import { safeDecode } from './formats/types';

export type FontScript = 'latin' | 'arabic' | 'cjk';
/** A font of the reader's own. One with several faces is several of these under one `family`: the first is the font,
 *  the others name it (`of`). What the file says of itself is read when it is looked at (src/fontfind/keep.ts). */
export interface CustomFont {
  id: string; name: string; family: string; script: FontScript; size: number;
  of?: string; weight?: number; italic?: boolean; /** A variable font's lightest and heaviest. */ weights?: [number, number];
  /** The family's own names, the first its main one. */ names?: string[]; /** The scripts it draws whole (font-ts facts.ts). */ scripts?: string[];
  /** Where it came from, its licence, when it came. */ from?: string; licence?: string; licenceKind?: string; at?: number;
  sha?: string; /** The file is damaged: kept, never drawn. */ damaged?: boolean;
}

let cache: CustomFont[] | null = null;
const listeners = new Set<(ids: string[]) => void>();
const tell = (ids: string[]): void => listeners.forEach((fn) => fn(ids));

export async function listFonts(): Promise<CustomFont[]> {
  if (!cache) cache = (await db.getMeta<CustomFont[]>('fonts')) ?? [];
  return cache;
}
/** The reader's fonts, each once (its other faces under it: facesSync). */
export function fontsSync(): CustomFont[] { return (cache ?? []).filter((f) => !f.of); }
/** Every face there is, of every font. */
export const allFaces = (): readonly CustomFont[] => cache ?? [];
export const facesSync = (id: string): CustomFont[] => (cache ?? []).filter((f) => f.id === id || f.of === id);
/** `ids`: the fonts that came, went, or came into the page. */
export function onFontsChange(fn: (ids: string[]) => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }

async function register(font: CustomFont, blob: Blob): Promise<void> {
  const w = font.weights ? `${font.weights[0]} ${font.weights[1]}` : font.weight ? String(font.weight) : undefined;
  const face = new FontFace(font.family, await blob.arrayBuffer(), { ...(w ? { weight: w } : {}), ...(font.italic ? { style: 'italic' } : {}) });
  await face.load();
  document.fonts.add(face);
}

const takeOff = (family: string): void => { for (const face of [...document.fonts]) if (face.family.replace(/^['"]|['"]$/g, '') === family) document.fonts.delete(face); };
const worn = new Map<string, Promise<boolean>>();
/** A font of the reader's own put in the page, once: true when a face of it is there. */
export function wearFont(id: string): Promise<boolean> {
  let p = worn.get(id);
  if (!p) {
    p = listFonts().then(async () => {
      let any = false;
      for (const f of facesSync(id)) { if (f.damaged) continue; const blob = await db.getFile(`font:${f.id}`); if (blob) any = (await register(f, blob).then(() => true, () => false)) || any; }
      return any;
    });
    worn.set(id, p);
  }
  return p;
}

/** The stored fonts put in the document at start-up, as many as weigh little together: the rest as they are needed
 *  (familyFor below, the lists) — a folder of fonts taken over is not read whole at every start. */
const AT_START = 24 << 20;
export async function loadFonts(): Promise<void> {
  await listFonts(); let sum = 0;
  for (const f of fontsSync()) { sum += facesSync(f.id).reduce((n, x) => n + x.size, 0); if (sum > AT_START) break; await wearFont(f.id); }
}

function guessScript(name: string, bytes: Uint8Array): FontScript {
  if (/arab|naskh|kufi|thuluth|ruqaa|amiri|cairo|tajawal|almarai|uthman|sultan|mohanad|scheherazade|lateef|harmattan|noto.*arab/i.test(name)) return 'arabic';
  if (/cjk|mincho|gothic|hiragino|meiryo|yu ?(gothic|mincho)|songti|heiti|simsun|simhei|pingfang|yahei|batang|dotum|gulim|malgun|nanum|source ?han|noto.*(jp|sc|tc|kr|hk)\b|\b(jp|sc|tc|kr)\b/i.test(name)) return 'cjk';
  // Look for an Arabic cmap range marker is overkill; fall back to the name heuristic.
  void bytes;
  return 'latin';
}

export async function addFontFromFile(file: File, script?: FontScript): Promise<CustomFont> {
  const bytes = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const name = file.name.replace(/\.(ttf|otf|woff2?)$/i, '').replace(/[-_]+/g, ' ');
  const id = uid();
  const font: CustomFont = { id, name, family: `KR-${id}`, script: script ?? guessScript(file.name, bytes), size: file.size };
  await register(font, file); // throws on an invalid font before anything is stored
  worn.set(id, Promise.resolve(true));
  await putFonts([{ font, blob: file }]);
  return font;
}

/** Fonts (or more faces of one) stored with their files, and told. */
export async function putFonts(list: { font: CustomFont; blob: Blob }[]): Promise<void> {
  for (const x of list) await db.putFile(`font:${x.font.id}`, x.blob);
  cache = [...(await listFonts()), ...list.map((x) => x.font)];
  await db.setMeta('fonts', cache);
  // (A new face of a font already in the page: it is put there anew.)
  for (const x of list) if (x.font.of && worn.delete(x.font.of)) takeOff(x.font.family);
  tell([...new Set(list.map((x) => x.font.of ?? x.font.id))]);
}
/** What was read of a font's file written beside it. */
export async function noteFont(id: string, patch: Partial<CustomFont>): Promise<void> {
  cache = (await listFonts()).map((f) => (f.id === id ? { ...f, ...patch } : f));
  await db.setMeta('fonts', cache);
}

export async function addFontFromUrl(url: string, script?: FontScript): Promise<CustomFont> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(String(r.status));
  const blob = await r.blob();
  const name = safeDecode(url.replace(/[?#].*$/, '').split('/').pop() || 'font');
  return addFontFromFile(new File([blob], name, { type: blob.type || 'font/ttf' }), script);
}

/** Removed with its files; the answer puts it back as it was (its files held in memory until that is let go). */
export async function removeFont(id: string): Promise<() => Promise<void>> {
  const fonts = await listFonts(); const held: { font: CustomFont; blob: Blob }[] = [];
  for (const x of facesSync(id)) { const b = await db.getFile(`font:${x.id}`); if (b) held.push({ font: x, blob: new Blob([await b.arrayBuffer()], { type: b.type }) }); }
  const f = fonts.find((x) => x.id === id); const gone = new Set(facesSync(id).map((x) => x.id));
  if (f) takeOff(f.family);
  cache = fonts.filter((x) => !gone.has(x.id)); worn.delete(id);
  await db.setMeta('fonts', cache);
  for (const x of gone) await db.deleteFile(`font:${x}`);
  tell([id]);
  return () => (held.length ? putFonts(held) : Promise.resolve());
}

/** CSS family for a font setting value: built-ins, `custom:<id>` or `extra:<id>`. */
export function familyFor(value: string, builtins: Record<string, string>): string {
  if (value.startsWith('system:')) return `'${value.slice(7).replace(/'/g, '')}'`;
  if (value.startsWith('extra:')) return extraFamily(value.slice(6)) ?? 'inherit';   // (an optional font: src/fontextras.ts)
  if (value.startsWith('custom:')) {
    const f = fontsSync().find((x) => x.id === value.slice(7));
    if (f) { const late = !worn.has(f.id); void wearFont(f.id).then((ok) => { if (ok && late) tell([f.id]); }); }
    return f ? `'${f.family}'` : 'inherit';
  }
  return builtins[value] ?? 'inherit';
}

/** Fonts installed on this computer (Local Font Access API: Chromium / Electron). Returns [] elsewhere. */
export async function listSystemFonts(): Promise<{ family: string; fullName: string }[]> {
  const q = (window as unknown as { queryLocalFonts?: () => Promise<{ family: string; fullName: string }[]> }).queryLocalFonts;
  if (!q) return [];
  try {
    const all = await q();
    const seen = new Map<string, string>();
    for (const f of all) if (!seen.has(f.family)) seen.set(f.family, f.fullName);
    return [...seen].map(([family, fullName]) => ({ family, fullName })).sort((a, b) => a.family.localeCompare(b.family));
  } catch { return []; }
}
export function canListSystemFonts(): boolean { return 'queryLocalFonts' in window; }
