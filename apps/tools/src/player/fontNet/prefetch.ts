// A finished download's fonts, ahead of playback: the families its subtitle files ask for (fontsUsed) that are nowhere
// on the device and did not come with it (font files in the download, a video's attached fonts) are asked of the
// engine in the background, at low priority — after any family a playing video waits for. The switch, the miss cache
// and the connection are the engine's; on a phone, nothing is fetched over mobile data for a download. Each download
// once. And the main Arabic subtitle font (Bahij Nassim, placeholderFont.ts) fetched ahead when a video or a subtitle
// is done (its own switch, not over mobile data). Called from the «download finished» path (downloads/done.ts); loaded
// only then.
import type { Task } from '../../engine/types';
import type { FontState } from './index';
import { normFamily } from '../../../../../shared/font-ts/normalise';

const SUB = /\.(ass|ssa)$/i; const FONT = /\.(ttf|otf|ttc|otc)$/i;
const VIDEO = /\.(mkv|mka|mks)$/i; const PLAYABLE = /\.(mkv|mp4|m4v|webm|avi|mov|ts|ass|ssa|srt|vtt)$/i;
const MAX_SUBS = 24; const MAX_SUB_BYTES = 8 << 20; const MAX_FONTS = 120; const MAX_FONT_BYTES = 40 << 20;

export interface PrefetchDeps {
  read(path: string): Promise<Uint8Array | null>;
  /** The families a subtitle names that the device cannot supply. */
  missing(text: string): Promise<string[]>;
  fontsUsed(text: string): string[];
  familyNames(b: Uint8Array): string[];
  /** A video's attached fonts' names (none where they cannot be read here). */
  attached(path: string): Promise<string[]>;
  ensure(families: string[], o: { low: true; text: string }): Promise<Record<string, FontState>>;
  enabled(): Promise<boolean>;
  /** A phone on mobile data (nothing fetched for a download then). */
  metered(): boolean;
  /** The main Arabic subtitle font fetched ahead (placeholderFont.ts). */
  mainFont(): Promise<unknown>;
}

const defaults = (): PrefetchDeps => ({
  read: async (p) => (await import('../files')).readLocal(p),
  missing: async (text) => (await import('./missing')).missingFor(text),
  fontsUsed: () => [], familyNames: () => [],
  attached: async (p) => { try { const E = await import('../embedded'); if (!E.canReadEmbedded()) return []; return (await E.attachedFontFiles(p)).flatMap((a) => a.names); } catch { return []; } },
  ensure: async (f, o) => (await import('./index')).ensureFonts(f, o),
  enabled: async () => (await (await import('./index')).onlinePrefs()).enabled,
  metered: () => {
    const phone = !!(window as unknown as { Capacitor?: { isNativePlatform?(): boolean } }).Capacitor?.isNativePlatform?.();
    const c = (navigator as unknown as { connection?: { saveData?: boolean; metered?: boolean; type?: string } }).connection;
    return phone && !!(c && (c.saveData || c.metered || c.type === 'cellular'));
  },
  mainFont: async () => (await import('../placeholderFont')).ensurePlaceholder({ ahead: true }),
});

/** A finished download's whole files on the disk (a torrent of several files under its own folder); none in a
 *  content:// folder (not read here). */
export function wholeFiles(x: Task): { path: string; size: number }[] {
  if (!x.dir || x.dir.startsWith('content:')) return [];
  const root = x.dir.replace(/[\\/]$/, ''); const many = x.kind === 'torrent' && x.files.length > 1;
  return x.files.filter((f) => f.priority > 0 || (f.size > 0 && f.done >= f.size)).map((f) => ({ path: `${root}/${many ? `${x.name}/` : ''}${f.path}`.replace(/\/+/g, '/'), size: f.size }));
}
export const decode = (b: Uint8Array): string => {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
  return new TextDecoder().decode(b).replace(/^﻿/, '');
};

const asked = new Set<string>(); const mainAsked = new Set<string>();
/** (Tests) Downloads forgotten. */
export const _forget = (): void => { asked.clear(); mainAsked.clear(); };

/** The missing fonts of a finished download's subtitles asked for at low priority; what the engine made of them, or
 *  null when nothing was asked (no subtitle, the feature off, mobile data, asked before). */
export async function prefetchFor(x: Task, d: Partial<PrefetchDeps> = {}): Promise<Record<string, FontState> | null> {
  const D: PrefetchDeps = { ...defaults(), ...d };
  const files = wholeFiles(x);
  if (!mainAsked.has(x.id) && (PLAYABLE.test(x.name) || x.files.some((f) => PLAYABLE.test(f.path))) && !D.metered()) { mainAsked.add(x.id); void D.mainFont().catch(() => undefined); }
  if (asked.has(x.id)) return null; const subs = files.filter((f) => SUB.test(f.path) && f.size <= MAX_SUB_BYTES).slice(0, MAX_SUBS);
  if (!subs.length) return null;
  asked.add(x.id);
  if (!(await D.enabled().catch(() => false)) || D.metered()) return null;
  if (!d.fontsUsed || !d.familyNames) { const F = await import('../fonts'); D.fontsUsed = d.fontsUsed ?? F.fontsUsed; D.familyNames = d.familyNames ?? F.familyNames; }
  // (The fonts that came with it: font files in the download, a video's attached fonts.)
  const have = new Set<string>();
  for (const f of files.filter((y) => FONT.test(y.path) && y.size <= MAX_FONT_BYTES).slice(0, MAX_FONTS)) { const b = await D.read(f.path).catch(() => null); if (b) for (const n of D.familyNames(b)) have.add(normFamily(n)); }
  for (const v of files.filter((y) => VIDEO.test(y.path)).slice(0, 3)) for (const n of await D.attached(v.path).catch(() => [])) have.add(normFamily(n));
  const texts: string[] = []; const want: string[] = []; const seen = new Set<string>();
  for (const s of subs) {
    const b = await D.read(s.path).catch(() => null); if (!b) continue; const text = decode(b); texts.push(text);
    if (!D.fontsUsed(text).length) continue;
    for (const fam of await D.missing(text).catch(() => [])) { const k = normFamily(fam); if (k && !have.has(k) && !seen.has(k)) { seen.add(k); want.push(fam); } }
  }
  if (!want.length) return null;
  return D.ensure(want, { low: true, text: texts.join('\n') });
}
