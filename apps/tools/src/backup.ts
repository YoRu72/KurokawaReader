// The app's settings in one file and back: every setting, the player's preferences and memory, add-on choices,
// search histories, notes — what lives in the app's own storage under «kt.» —, not the downloads themselves (the
// list has its own export) nor caches. Restored, the app reloads to take them up.
import { saveText } from './native';
import { safeStored } from './settingsSafe';
import { setItemWithRecovery } from './storage/recovery';

const SKIP = /^kt\.(cache|tmp|anilist\.token|debrid\.key)|token|secret|password/i;
// (The secrets kept inside kt.settings itself, whose key name says nothing: aria2's secret, the local API's token, the
// Hugging Face token, the TMDB key, a media server's password and token, an add-on's key-like fields.)
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const SECRET_FIELD = /(?:^|[^a-z])(?:api)?key|key$|token|secret|passw|^pass$|cookie/i;
/** Each secret slot of a settings object: a name for it, the object holding it, the field. */
function slots(s: Obj): [string, Obj, string][] {
  const out: [string, Obj, string][] = [];
  for (const [o, f] of [['aria2', 'secret'], ['localApi', 'token'], ['hf', 'token']]) if (isObj(s[o])) out.push([`${o}.${f}`, s[o] as Obj, f]);
  out.push(['pluginTmdbKey', s, 'pluginTmdbKey']);
  if (Array.isArray(s.mediaServers)) for (const m of s.mediaServers) if (isObj(m)) for (const f of ['pass', 'token']) out.push([`ms.${String(m.id)}.${f}`, m, f]);
  if (isObj(s.addonSettings)) for (const [id, o] of Object.entries(s.addonSettings)) if (isObj(o)) for (const f of Object.keys(o)) if (SECRET_FIELD.test(f)) out.push([`ad.${id}.${f}`, o, f]);
  return out;
}
/** kt.settings without its secrets (unchanged when it is not JSON). */
export function scrubSettings(json: string): string {
  let s: unknown; try { s = JSON.parse(json); } catch { return json; }
  if (!isObj(s)) return json;
  for (const [, o, f] of slots(s)) delete o[f];
  return JSON.stringify(s);
}
/** A restored kt.settings with this device's secrets kept where the backup has none (a backup made now carries none). */
export function keepSecrets(json: string, here: string | null): string {
  let b: unknown, c: unknown; try { b = JSON.parse(json); c = JSON.parse(here ?? 'null'); } catch { return json; }
  if (!isObj(b) || !isObj(c)) return json;
  const mine = new Map(slots(c).map(([n, o, f]) => [n, o[f]]));
  // (An add-on's secret fields, taken away by the scrub, are named again in the backup's add-on so they are filled below.)
  if (isObj(c.addonSettings) && isObj(b.addonSettings)) for (const [id, o] of Object.entries(c.addonSettings)) if (isObj(o) && isObj(b.addonSettings[id])) for (const f of Object.keys(o)) if (SECRET_FIELD.test(f) && !(f in (b.addonSettings[id] as Obj))) (b.addonSettings[id] as Obj)[f] = undefined;
  for (const [n, o, f] of slots(b)) { const v = mine.get(n); if ((o[f] === undefined || o[f] === '') && v !== undefined) o[f] = v; }
  return JSON.stringify(b);
}
/** A key's value as a backup carries it. */
const backedUp = (k: string): string => { const v = localStorage.getItem(k) ?? ''; return k === 'kt.settings' ? scrubSettings(v) : v; };
/** A key's value as a restore writes it. */
const restored = (k: string, v: string): string => { const w = safeStored(k, v); return k === 'kt.settings' ? keepSecrets(w, localStorage.getItem(k)) : w; };
export function backupText(): string {
  const data: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('kt.') && !SKIP.test(k)) data[k] = backedUp(k); }
  return JSON.stringify({ app: 'kurokawa-tools', kind: 'settings', version: 1, at: new Date().toISOString(), data }, null, 1);
}
export async function saveBackup(): Promise<string | null> { return saveText(`kurokawa-tools-settings-${new Date().toISOString().slice(0, 10)}.json`, backupText(), 'application/json'); }
/** The full backup (Settings › Backup): the same keys, kr.* besides. */
export function fullBackupText(version: string): string {
  const data: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && backupKey(k, true)) data[k] = backedUp(k); }
  return JSON.stringify({ kurokawa: 'tools-backup', version, at: new Date().toISOString(), data }, null, 1);
}
/** Saved through the app (a phone's web view drops a page's own download): where, or null. */
export async function saveFullBackup(version: string): Promise<string | null> { return saveText(`kurokawa-tools-${new Date().toISOString().slice(0, 10)}.json`, fullBackupText(version), 'application/json'); }
/** Whether a key travels in a backup and comes back from one: the app's own (`kr.` too for the full backup),
 *  never a secret, a cache or a scratch value. */
export const backupKey = (k: string, kr = false): boolean => (k.startsWith('kt.') || (kr && k.startsWith('kr.'))) && !SKIP.test(k);
/** The settings backup read: its keys and values, or an error when it is not one. */
export function parseBackup(text: string): Record<string, string> {
  const j = JSON.parse(text) as { app?: string; kind?: string; data?: Record<string, string> };
  if (j.app !== 'kurokawa-tools' || j.kind !== 'settings' || !j.data) throw new Error('not a settings backup');
  return j.data;
}
/** What a restore would do: the keys it writes, and how many of them differ from what is here now. */
export function restorePlan(data: Record<string, string>, kr = false): { keys: string[]; differ: number } {
  const keys = Object.keys(data).filter((k) => backupKey(k, kr) && typeof data[k] === 'string');
  return { keys, differ: keys.filter((k) => localStorage.getItem(k) !== restored(k, data[k])).length };
}
/** A restore that can be taken back: what each key held before (or that it was not there) kept first, until the
 *  «Undo restore» after the reload is dismissed; then the backup's keys written. How many were. */
const UNDO = 'kt.tmp.restoreUndo';
export function applyRestore(data: Record<string, string>, kr = false): number {
  const { keys } = restorePlan(data, kr); const prev: Record<string, string | null> = {};
  for (const k of keys) prev[k] = localStorage.getItem(k);
  // (Full: caches freed first — storage/recovery.ts —; still full, the restore stops here, as before.)
  const undo = JSON.stringify({ at: Date.now(), n: keys.length, prev }); if (!setItemWithRecovery(UNDO, undo)) localStorage.setItem(UNDO, undo);
  // (Never a program to run nor its arguments: settingsSafe.ts.)
  const put = new Map(keys.map((k) => [k, restored(k, data[k])]));
  let n = 0; for (const [k, v] of put) if (setItemWithRecovery(k, v)) n++;
  // (Until the reload the app's modules still hold the old settings in memory, and any of them that saves — a debrid
  // poll, an anime rule, the player's preferences — would write them back over the restored ones: put back as the page goes.)
  if (typeof window !== 'undefined') window.addEventListener('pagehide', () => { for (const [k, v] of put) { try { localStorage.setItem(k, v); } catch { /* full */ } } }, { once: true });
  return n;
}
/** Asked first — how many settings the backup writes, how many of them differ from these — then restored (null: not). */
export async function restoreAsked(data: Record<string, string>, kr = false): Promise<number | null> {
  const plan = restorePlan(data, kr); const [{ confirmSheet }, { t, localDigits }] = await Promise.all([import('./ui/undo'), import('./i18n')]);
  const ok = await confirmSheet(t('restoreAskTitle'), [t('restoreAskBody', { n: localDigits(plan.keys.length), d: localDigits(plan.differ) }), t('restoreAskUndo')], t('restoreAskGo'), false);
  return ok ? applyRestore(data, kr) : null;
}
/** A backup put back (only the app's own keys); how many were restored. */
export function restoreBackup(text: string): number { return applyRestore(parseBackup(text)); }
/** After the reload a restore asks for: «Undo restore», until dismissed — every key as it was before, and a reload. */
export async function offerRestoreUndo(): Promise<void> {
  type Snap = { n: number; prev: Record<string, string | null> }; let snap: Snap | null = null;
  try { snap = JSON.parse(localStorage.getItem(UNDO) ?? 'null') as Snap | null; } catch { snap = null; }
  if (!snap?.prev) return;
  const [{ offerUndo }, { t, localDigits }] = await Promise.all([import('./ui/undo'), import('./i18n')]);
  const prev = snap.prev;
  offerUndo(t('restoreUndoMsg', { n: localDigits(snap.n) }), () => {
    for (const [k, v] of Object.entries(prev)) { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); }
    localStorage.removeItem(UNDO); setTimeout(() => location.reload(), 900);
  }, undefined, { ms: 0, scope: '*', commit: () => localStorage.removeItem(UNDO) });
}
