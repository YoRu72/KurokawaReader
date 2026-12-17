// mpv Lua scripts the reader writes (Settings → Player → Decoding → «Lua scripts»; the phone's mpv only — a computer's
// shell never lets the page load a script): each kept with a name and its text, turned on or off; when «Lua scripts» is
// on, those turned on are written to the app's cache and loaded into mpv (`load-script`) as a file opens, each once for
// mpv's life (mpv cannot unload a script: one turned off stops when the app starts again). In the player, the scripts'
// panel turns them on and sends a script's key binding (`script-binding`) or a message (`script-message`).
import type { MpvControl } from './mpv';

export interface LuaScript { name: string; code: string; on: boolean }
/** A script's name: letters, digits, «-» and «_», at most 40, «.lua» added when written. */
export const scriptName = (raw: string): string => raw.trim().replace(/\.lua$/i, '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
/** The list read leniently: named, text at most 256 KB, one of each name (the last kept). */
export function cleanScripts(list: unknown): LuaScript[] {
  if (!Array.isArray(list)) return []; const by = new Map<string, LuaScript>();
  for (const x of list) { const s = x as Partial<LuaScript>; const n = scriptName(String(s?.name ?? '')); if (!n || typeof s.code !== 'string' || s.code.length > 256 * 1024) continue; by.set(n, { name: n, code: s.code, on: s.on !== false }); }
  return [...by.values()];
}
/** A short hash of a script's text: the same name with new text is loaded again. */
export function textHash(s: string): string { let a = 5381; for (let i = 0; i < s.length; i++) a = ((a << 5) + a + s.charCodeAt(i)) | 0; return (a >>> 0).toString(36); }
/** The scripts mpv has now (name → text hash), for mpv's life. */
const loaded = new Map<string, string>();
export const loadedNow = (): ReadonlyMap<string, string> => loaded;
/** What to load: turned on, and not loaded already with this text. */
export const toLoad = (list: LuaScript[], have: ReadonlyMap<string, string> = loaded): LuaScript[] => cleanScripts(list).filter((s) => s.on && have.get(s.name) !== textHash(s.code));

const b64 = (s: string): string => { const u = new TextEncoder().encode(s); let bin = ''; for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(bin); };
/** Written to the cache (a file per script and text) and loaded into mpv; the names loaded. */
export async function loadOn(mpv: MpvControl, list: LuaScript[] | undefined): Promise<string[]> {
  const { ktPlugin } = await import('../native'); const p = ktPlugin() as unknown as { writeTempBytes?(o: { name: string; b64: string; sub: string }): Promise<{ path: string }> } | null;
  if (!p?.writeTempBytes) return []; const done: string[] = [];
  for (const s of toLoad(list ?? [])) {
    try { const h = textHash(s.code); const { path } = await p.writeTempBytes({ name: `${s.name}-${h}.lua`, b64: b64(s.code), sub: 'mpv-scripts' }); await mpv.exec('load-script', path); loaded.set(s.name, h); done.push(s.name); } catch { /* a script mpv refused: left out */ }
  }
  return done;
}
/** A script's key binding run, or a message sent to the scripts: «name» → script-binding, «message args…» with a
 *  leading «!» → script-message. Empty: nothing. */
export function runLine(line: string): string[] | null {
  const l = line.trim(); if (!l) return null;
  if (l.startsWith('!')) { const parts = l.slice(1).trim().split(/\s+/).filter(Boolean); return parts.length ? ['script-message', ...parts] : null; }
  return /^[\w./-]{1,80}$/.test(l) ? ['script-binding', l] : null;
}
