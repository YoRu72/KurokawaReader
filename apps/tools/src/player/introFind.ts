// Intros and credits found by sound in a local series (the matching is introPrint.ts): when episodes of the same show
// lie in the same folder, the sound of the first and last minutes of this one and of its nearest neighbour is read
// (ffmpeg's route, as «Sync to speech» reads it: 8 kHz mono into a temporary file), printed and laid together; the
// longest shared stretch near the start is the intro, near the end the credits. A second neighbour is read only to
// confirm. Done in the background after playback has started, a little at a time, stopped when the player closes;
// kept per file (its size and time) so each file is worked out once — the neighbour's parts are kept too.
// Settings → Player → Skipping: «Find intros by sound in local series» (on on a computer, off on a phone: it costs
// battery) and «Forget found intros».
import { ktPlugin } from '../native';
import { getSettings } from '../settings';
import { readLocal } from './files';
import { audioRoute } from './subsyncRun';
import { printOf, sharedPart, partsToSegments, sameFinding, neighbours, PRINT, type FoundParts } from './introPrint';
import type { Segment } from './segments';

const STORE = 'kt.player.introprint';
const MAX_KEPT = 400;
type Entry = { name: string; path: string; dir?: boolean; size: number; mtime: number };

/** The route there (a file on this device, ffmpeg reachable): as for «Sync to speech». */
export const canFindBySound = (localPath?: string): boolean => !!localPath && !!audioRoute();
/** The switch: on on a computer, off on a phone, unless set. */
export function findBySoundOn(): boolean {
  const v = getSettings().playerSkip?.sound; if (typeof v === 'boolean') return v;
  const r = audioRoute(); return !!r && !r.phone;
}

type Kept = Record<string, FoundParts | { none: true; at: number }>;
const load = (): Kept => { try { return JSON.parse(localStorage.getItem(STORE) ?? '{}') as Kept; } catch { return {}; } };
function save(k: Kept): void {
  const keys = Object.keys(k); if (keys.length > MAX_KEPT) for (const x of keys.sort((a, b) => k[a].at - k[b].at).slice(0, keys.length - MAX_KEPT)) delete k[x];
  try { localStorage.setItem(STORE, JSON.stringify(k)); } catch { /* full */ }
}
/** A file's key: its path, size and time (a file replaced is worked out again). */
export const fileKey = (e: { path: string; size: number; mtime: number }): string => `${e.path}|${e.size}|${Math.round(e.mtime)}`;
/** «Forget found intros»: everything kept let go; what was kept given back (for Undo). */
export function forgetFound(): string | null { const was = localStorage.getItem(STORE); localStorage.removeItem(STORE); return was; }
export function restoreFound(was: string | null): void { if (was) try { localStorage.setItem(STORE, was); } catch { /* full */ } }
/** How many files have parts kept. */
export const foundCount = (): number => Object.values(load()).filter((v) => !('none' in v)).length;

const dirOf = (p: string): string => p.replace(/[\\/][^\\/]*$/, '');
const nameOf = (p: string): string => p.replace(/^.*[\\/]/, '');
async function listing(dir: string): Promise<Entry[]> {
  const d = window.kurokawaTools as unknown as { listDir?(p: string): Promise<{ entries: Entry[] }> } | undefined;
  try {
    if (d?.listDir) return (await d.listDir(dir)).entries ?? [];
    const p = ktPlugin() as unknown as { listDir?(o: { path: string }): Promise<{ entries: Entry[] }> } | null;
    if (p?.listDir) return (await p.listDir({ path: dir })).entries ?? [];
  } catch { /* none */ }
  return [];
}
/** This file's entry in its folder, and the folder (one listing for both). */
async function here(path: string): Promise<{ me: Entry | null; all: Entry[] }> {
  const all = await listing(dirOf(path)); return { me: all.find((e) => e.path === path || e.name === nameOf(path)) ?? null, all };
}

/** The parts kept for this file, as segments (fast: one folder listing; nothing worked out). */
export async function keptSegments(path: string, duration: number): Promise<Segment[]> {
  if (!findBySoundOn()) return [];
  const { me } = await here(path); if (!me) return [];
  const k = load()[fileKey(me)]; return k && !('none' in k) ? partsToSegments(k, duration) : [];
}

const idle = (): Promise<void> => new Promise((r) => { const ric = (window as Window & { requestIdleCallback?(f: () => void, o?: { timeout: number }): number }).requestIdleCallback; if (ric) ric(() => r(), { timeout: 200 }); else window.setTimeout(r, 15); });
let runs = 0;
/** One end of a file's sound, printed: the first `min` minutes, or the last (`tail`: then `from` is where it began,
 *  counted back from the end). */
async function readEnd(path: string, tail: boolean, gone: () => boolean): Promise<{ print: Uint32Array; len: number } | null> {
  const r = audioRoute(); if (!r || gone()) return null;
  const secs = (tail ? PRINT.tailMin : PRINT.headMin) * 60; const id = `introprint-${Date.now()}-${++runs}`;
  const tmp = await r.temp(`${id}.pcm`);
  const stop = window.setInterval(() => { if (gone()) { cancel(id); window.clearInterval(stop); } }, 250);
  try {
    const x = await r.run({ id, args: ['-y', '-hide_banner', '-nostdin', '-v', 'error', ...(tail ? ['-sseof', `-${secs}`] : []), '-i', path, '-vn', '-sn', '-dn', '-map', '0:a:0?', '-t', String(secs), '-ac', '1', '-ar', String(PRINT.rate), '-f', 's16le', tmp] });
    if (x?.code !== 0 || gone()) return null;
    const b = await readLocal(tmp); if (!b || b.length < PRINT.rate * 2 * PRINT.minRun) return null;
    const pcm = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~1)));
    const print = await printOf(pcm, { pause: idle, yieldEvery: 200, gone }); return print ? { print, len: pcm.length / PRINT.rate } : null;
  } catch { return null; } finally { window.clearInterval(stop); void r.remove?.(tmp).catch(() => undefined); }
}
function cancel(id: string): void {
  const d = window.kurokawaTools as unknown as { ffmpegCancel?(id: string): Promise<void> } | undefined; if (d?.ffmpegCancel) { void d.ffmpegCancel(id).catch(() => undefined); return; }
  const p = ktPlugin() as unknown as { ffmpegCancel?(o: { id: string }): Promise<void> } | null; void p?.ffmpegCancel?.({ id }).catch(() => undefined);
}

/** Whether ffmpeg is here without asking (a phone's pack never fetched by itself for this). */
async function ffmpegHere(): Promise<boolean> {
  const r = audioRoute(); if (!r) return false; if (!r.phone) return true;
  try { const st = await (await import('../packs')).status() as unknown as { ffmpeg?: { version?: string | null } } | null; return !!st?.ffmpeg?.version; } catch { return false; }
}

type Ends = { head: { print: Uint32Array; len: number } | null; tail: { print: Uint32Array; len: number } | null };
/** The parts two files share: the intro (times from the start) and the credits (times from the end) of each. */
function shared(a: Ends, b: Ends): { a: Omit<FoundParts, 'at'>; b: Omit<FoundParts, 'at'> } {
  const out = { a: {} as Omit<FoundParts, 'at'>, b: {} as Omit<FoundParts, 'at'> };
  if (a.head && b.head) { const s = sharedPart(a.head.print, b.head.print, 0, 0); if (s) { out.a.intro = [s.start, s.end]; out.b.intro = [s.otherStart, s.otherEnd]; } }
  if (a.tail && b.tail) { const s = sharedPart(a.tail.print, b.tail.print, 0, 0); if (s) { out.a.outro = [a.tail.len - s.start, a.tail.len - s.end]; out.b.outro = [b.tail.len - s.otherStart, b.tail.len - s.otherEnd]; } }
  return out;
}
const any = (p: Omit<FoundParts, 'at'>): boolean => !!(p.intro || p.outro);

/** Works this file's parts out (once: kept per file), in the background; [] when it cannot or finds nothing.
 *  `parse` reads an episode's title and number from its name. */
export async function findBySound(o: { path: string; duration: number; gone: () => boolean; parse: (n: string) => { title?: string; episode?: number } }): Promise<Segment[]> {
  if (!findBySoundOn() || !canFindBySound(o.path) || !(await ffmpegHere()) || o.gone()) return [];
  const { me, all } = await here(o.path); if (!me || o.gone()) return [];
  const kept = load(); const k0 = kept[fileKey(me)]; if (k0) return 'none' in k0 ? [] : partsToSegments(k0, o.duration);
  const near = neighbours(me.name, all, o.parse, 2) as (Entry & { episode: number })[]; if (!near.length) return [];
  const ends = async (p: string): Promise<Ends> => { const head = await readEnd(p, false, o.gone); await idle(); const tail = o.gone() ? null : await readEnd(p, true, o.gone); return { head, tail }; };
  const mine = await ends(o.path); if (o.gone() || (!mine.head && !mine.tail)) return [];
  let found: Omit<FoundParts, 'at'> = {}; let n = 1; const now = Date.now(); const store = load();
  for (let i = 0; i < near.length; i++) {
    if (o.gone()) return [];
    const other = await ends(near[i].path); if (o.gone()) return [];
    const s = shared(mine, other);
    if (!any(found)) {
      found = s.a; if (any(s.b)) store[fileKey(near[i])] = { ...s.b, n: 1, at: now };
      continue; // (Found with the first: the second only confirms; found nothing: the second is tried instead.)
    }
    // (The second neighbour: what agrees is surer; what it finds that the first did not is taken too.)
    const agreeIntro = found.intro && s.a.intro && sameFinding(found.intro, s.a.intro); const agreeOutro = found.outro && s.a.outro && sameFinding(found.outro, s.a.outro);
    if (agreeIntro || agreeOutro) n = 2;
    if (!found.intro && s.a.intro) found.intro = s.a.intro; if (!found.outro && s.a.outro) found.outro = s.a.outro;
    if (any(s.b)) store[fileKey(near[i])] = { ...s.b, n: agreeIntro || agreeOutro ? 2 : 1, at: now };
    break;
  }
  store[fileKey(me)] = any(found) ? { ...found, n, at: now } : { none: true, at: now };
  save(store);
  return any(found) ? partsToSegments({ ...found, n, at: now }, o.duration) : [];
}
