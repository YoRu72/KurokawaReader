// Fetched fonts kept outside the app's cache (keep.ts holds the rule): a phone saves them into the user's own fonts
// folder (the plugin's fontsSave, through the folder's kept grant); a Windows PC installs them for this account only
// (the shell's fontInstall / fontUninstall / fontInstalled). The cache keeps its copy either way. Loaded with the
// screens, never at start.
import { getSettings } from '../../settings';
import { ktPlugin } from '../../native';
import { isPhone } from '../fontDir';
import type { KeepResult } from './keep';
import type { StoredFont } from './store';

type SaveR = { state: 'ok' | 'noFolder' | 'noAccess'; files?: KeepResult[] };
type Plug = { fontsSave?(o: { uri: string; files: { name: string; b64: string }[] }): Promise<SaveR> };
type InstR = { state: string; files: (KeepResult & { path?: string })[] };
type Desk = { os?: string; fontInstall?(o: { files: { name: string; title: string; b64: string }[] }): Promise<InstR>; fontUninstall?(o: { paths?: string[] }): Promise<InstR>; fontInstalled?(o: object): Promise<{ fonts: { path: string; sha256?: string }[] }> };
const desk = (): Desk | undefined => (window as unknown as { kurokawaTools?: Desk }).kurokawaTools;

/** What this device can do with a fetched font: save it to the fonts folder (a phone), install it (Windows), neither. */
export function keepMode(): 'phone' | 'windows' | null {
  if (isPhone()) return 'phone';
  const d = desk(); if (d && /^win/.test(String(d.os ?? '')) && typeof d.fontInstall === 'function') return 'windows';
  return null;
}
const b64of = (b: Uint8Array): string => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
async function bytesOf(x: StoredFont): Promise<Uint8Array | null> {
  const { db } = await import('../../db'); const b = await db.getFile(`font:${x.id}`).catch(() => undefined);
  return b ? new Uint8Array(await b.arrayBuffer()) : null;
}
/** Files in calls of at most this many bytes (the bridge carries text). */
const CHUNK = 12 << 20;
async function inChunks<T>(list: StoredFont[], send: (part: { x: StoredFont; b64: string }[]) => Promise<T[] | 'stop'>): Promise<{ results: T[]; missing: StoredFont[]; stopped: boolean }> {
  const results: T[] = []; const missing: StoredFont[] = []; let part: { x: StoredFont; b64: string }[] = []; let size = 0;
  const flush = async (): Promise<boolean> => { if (!part.length) return true; const r = await send(part); part = []; size = 0; if (r === 'stop') return false; results.push(...r); return true; };
  for (const x of list) {
    const b = await bytesOf(x); if (!b) { missing.push(x); continue; }
    if (size && size + b.length > CHUNK && !(await flush())) return { results, missing, stopped: true };
    part.push({ x, b64: b64of(b) }); size += b.length;
  }
  const ok = await flush(); return { results, missing, stopped: !ok };
}
const lost = (x: StoredFont): KeepResult => ({ name: x.file, result: 'failed', reason: 'notInCache' });

/** A phone: these fonts saved into the user's fonts folder. 'noFolder' / 'noAccess': none chosen, or its grant gone. */
export async function saveToFolder(list: StoredFont[]): Promise<{ state: 'ok' | 'noFolder' | 'noAccess'; results: KeepResult[] }> {
  const uri = getSettings().playerFontsTree ?? ''; if (!uri) return { state: 'noFolder', results: [] };
  const p = ktPlugin() as unknown as Plug | null; if (!p?.fontsSave) return { state: 'noAccess', results: [] };
  let state: 'ok' | 'noFolder' | 'noAccess' = 'ok';
  const r = await inChunks<KeepResult>(list, async (part) => {
    const a = await p.fontsSave!({ uri, files: part.map((f) => ({ name: f.x.file, b64: f.b64 })) }).catch((e) => ({ state: 'ok' as const, files: part.map((f) => ({ name: f.x.file, result: 'failed' as const, reason: String((e as Error)?.message ?? e) })) }));
    if (a.state !== 'ok') { state = a.state; return 'stop'; }
    return a.files ?? [];
  });
  return { state, results: state === 'ok' ? [...r.results, ...r.missing.map(lost)] : [] };
}

/** Windows: these fonts installed for this account. */
export async function installFonts(list: StoredFont[]): Promise<KeepResult[]> {
  const d = desk(); if (!d?.fontInstall) return list.map(lost);
  const r = await inChunks<KeepResult>(list, async (part) => {
    try { return (await d.fontInstall!({ files: part.map((f) => ({ name: f.x.file, title: f.x.family, b64: f.b64 })) })).files; }
    catch (e) { return part.map((f) => ({ name: f.x.file, result: 'failed' as const, reason: String((e as Error)?.message ?? e) })); }
  });
  return [...r.results, ...r.missing.map(lost)];
}
/** Windows: the fonts this app installed, by their bytes' sha256 → the installed file. */
export async function installedBySha(): Promise<Map<string, string>> {
  const d = desk(); const m = new Map<string, string>(); if (!d?.fontInstalled) return m;
  for (const f of (await d.fontInstalled({}).catch(() => ({ fonts: [] }))).fonts ?? []) if (f.sha256) m.set(f.sha256, f.path);
  return m;
}
/** Windows: installed fonts of this app removed (by their installed files). */
export async function uninstallFonts(paths: string[]): Promise<KeepResult[]> {
  const d = desk(); if (!d?.fontUninstall || !paths.length) return [];
  try { return (await d.fontUninstall({ paths })).files; } catch (e) { return paths.map((p) => ({ name: p.split(/[\\/]/).pop() ?? p, result: 'failed' as const, reason: String((e as Error)?.message ?? e) })); }
}
