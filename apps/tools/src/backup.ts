// The app's settings in one file and back: every setting, the player's preferences and memory, add-on choices,
// search histories, notes — what lives in the app's own storage under «kt.» —, not the downloads themselves (the
// list has its own export) nor caches. Restored, the app reloads to take them up.
import type { Packed } from './manga/keep';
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
  for (const f of ['pluginTmdbKey', 'omdbKey', 'mdblistKey', 'rpdbKey']) out.push([f, s, f]);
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
  const plan = restorePlan(data, kr); const [{ confirmSheet }, { t, localDigits }] = await Promise.all([import('./ui/askFirst'), import('./i18n')]);
  const ok = await confirmSheet(t('restoreAskTitle'), [t('restoreAskBody', { n: localDigits(plan.keys.length), d: localDigits(plan.differ) }), t('restoreAskUndo')], t('restoreAskGo'), false);
  return ok ? applyRestore(data, kr) : null;
}
/** A backup put back (only the app's own keys); how many were restored. */
export function restoreBackup(text: string): number { return applyRestore(parseBackup(text)); }
/** The Manga library's records as they were before the restore, or what was kept of them let go. */
const mangaAgain = (back: boolean): Promise<void> => import('./manga/keep').then((m) => m.undoUnpack(back)).catch(() => undefined);
/** After the reload a restore asks for: «Undo restore», until dismissed — every key as it was before, and a reload. */
export async function offerRestoreUndo(): Promise<void> {
  type Snap = { n: number; prev: Record<string, string | null> }; let snap: Snap | null = null;
  try { snap = JSON.parse(localStorage.getItem(UNDO) ?? 'null') as Snap | null; } catch { snap = null; }
  if (!snap?.prev) return;
  const [{ offerUndo }, { t, localDigits }] = await Promise.all([import('./ui/undo'), import('./i18n')]);
  const prev = snap.prev;
  offerUndo(t('restoreUndoMsg', { n: localDigits(snap.n) }), () => {
    for (const [k, v] of Object.entries(prev)) { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); }
    localStorage.removeItem(UNDO); void mangaAgain(true).finally(() => setTimeout(() => location.reload(), 900));
  }, undefined, { ms: 0, scope: '*', commit: () => { localStorage.removeItem(UNDO); void mangaAgain(false); } });
}

/* ---------- H13a: a backup by sections ---------- */
// The keys in sections the reader chooses when saving and when restoring (those the file holds). The longest pattern
// that starts a key names its section (a profile's own copy, «kt.p.<id>.x», counts as «kt.x»); none: «other». The
// sign-ins — the tokens, keys and passwords kept apart, and the secrets inside kt.settings — travel only when asked
// for, off by default and flagged: the file then holds what lets anyone with it sign in as the reader.
export type SectionKey = 'settings' | 'theme' | 'player' | 'shortcuts' | 'addons' | 'lists' | 'trackers' | 'files' | 'searches' | 'other' | 'signins';
export const SECTIONS: { key: SectionKey; patterns: string[]; warning?: boolean }[] = [
  { key: 'settings', patterns: ['kt.settings', 'kr.', 'kt.profiles', 'kt.home.', 'kt.rail.', 'kt.pc.', 'kt.hero.', 'kt.anim.', 'kt.firstrun', 'kt.screen', 'kt.notes', 'kt.music', 'kt.lastLimit', 'kt.update.skip'] },
  { key: 'theme', patterns: ['kt.mainTheme', 'kt.myThemes', 'kt.themeMigrated', 'kt.placeholderFont'] },
  { key: 'player', patterns: ['kt.player', 'kt.sub', 'kt.playerPacksAsked', 'kt.clip.', 'kt.stream.', 'kt.streams.', 'kt.stillwatch', 'kt.watchPick', 'kt.silence.', 'kt.mediaSnap'] },
  { key: 'shortcuts', patterns: ['kt.player.keys', 'kt.app.keys'] },
  { key: 'addons', patterns: ['kt.addon', 'kt.rustSwitch', 'kt.ipaInstaller', 'kt.videoArchive', 'kt.archive.', 'kt.video.', 'kt.aria2.', 'kt.http.'] },
  { key: 'lists', patterns: ['kt.anime.', 'kt.tv.', 'kt.al.', 'kt.cw', 'kt.collections', 'kt.follows', 'kt.courses', 'kt.lib.', 'kt.videos.', 'kt.watchedTasks', 'kt.resume.', 'kt.stats', 'kt.trails', 'kt.meta.', 'kt.manga.', 'kt.tags.', 'kt.favGroups'] },
  { key: 'trackers', patterns: ['kt.trackers', 'kt.sync.', 'kt.anilist.', 'kt.mal.', 'kt.session'] },
  { key: 'files', patterns: ['kt.files.', 'kt.capture.', 'kt.grab.', 'kt.dl.', 'kt.recorder', 'kt.browser.tasks', 'kt.trash', 'kt.extract.', 'kt.relink', 'kt.autoRelink'] },
  { key: 'searches', patterns: ['kt.searchHistory.', 'kt.anime.search', 'kt.files.searches', 'kt.fsearch.', 'kt.al.recentUsers', 'kt.browser.recent', 'kt.manga.search.'] },
  { key: 'other', patterns: [] },
  { key: 'signins', patterns: [], warning: true },
];
export const SECTION_KEYS: SectionKey[] = SECTIONS.map((x) => x.key);
/** A sign-in kept under a key of its own (never a cache's or a scratch value's). */
const SIGNIN = /^kt\.(?!cache|tmp)(?:.*(?:token|secret|password)|debrid\.key)/i;
export const isSignInKey = (k: string): boolean => SIGNIN.test(k);
export function sectionOf(k: string): SectionKey {
  if (SIGNIN.test(k)) return 'signins';
  const key = k.replace(/^kt\.p\.[a-z0-9]+\./, 'kt.'); let best: SectionKey = 'other'; let len = 0;
  for (const sec of SECTIONS) for (const p of sec.patterns) if (key.startsWith(p) && p.length > len) { best = sec.key; len = p.length; }
  return best;
}
/** The secrets inside a settings object, by their slot's name. */
function secretsIn(json: string | null): Record<string, string> {
  let s: unknown; try { s = JSON.parse(json ?? 'null'); } catch { return {}; } if (!isObj(s)) return {};
  const out: Record<string, string> = {}; for (const [n, o, f] of slots(s)) if (typeof o[f] === 'string' && o[f]) out[n] = o[f] as string; return out;
}
/** A settings object with these secrets written into it. */
export function putSecrets(json: string, sec: Record<string, string>): string {
  let s: unknown; try { s = JSON.parse(json); } catch { return json; } if (!isObj(s)) return json;
  const have = new Map(slots(s).map(([n, o, f]) => [n, [o, f] as const]));
  for (const [n, v] of Object.entries(sec)) {
    if (typeof v !== 'string') continue;
    const at = have.get(n); if (at) { at[0][at[1]] = v; continue; }
    // (An add-on's secret field, gone from the scrubbed settings: named again under its add-on.)
    const m = /^ad\.([^.]+)\.(.+)$/.exec(n); if (m && SECRET_FIELD.test(m[2])) { const a = (isObj(s.addonSettings) ? s.addonSettings : (s.addonSettings = {})) as Obj; if (!isObj(a[m[1]])) a[m[1]] = {}; (a[m[1]] as Obj)[m[2]] = v; }
  }
  return JSON.stringify(s);
}
/** What this device holds, per section (sign-ins: the keys and the secrets inside the settings). */
export function sectionCounts(kr = true): Record<SectionKey, number> {
  const n = Object.fromEntries(SECTION_KEYS.map((k) => [k, 0])) as Record<SectionKey, number>;
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (!k) continue; if (backupKey(k, kr)) n[sectionOf(k)]++; else if (SIGNIN.test(k)) n.signins++; }
  n.signins += Object.keys(secretsIn(localStorage.getItem('kt.settings'))).length;
  return n;
}
export interface SectionedBackup { kurokawa: 'tools-backup'; version: string; at: string; sections: SectionKey[]; data: Record<string, string>; signins?: { keys: Record<string, string>; settings: Record<string, string> }; /** The Manga library's records, by profile (manga/keep.ts); they go with «lists». */ manga?: Packed; /** From the app's database (backupKept.ts). */ kept?: unknown; /** One record to a line, the library's works after everything else (backupStream.ts). */ lines?: 1 }
/** The backup of the chosen sections (the full format, its sections listed). */
export function sectionedBackupText(version: string, chosen: SectionKey[], manga?: Packed): string {
  const want = new Set(chosen); const data: Record<string, string> = {}; const keys: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i); if (!k) continue;
    if (backupKey(k, true) && want.has(sectionOf(k))) data[k] = backedUp(k);
    else if (want.has('signins') && SIGNIN.test(k)) keys[k] = localStorage.getItem(k) ?? '';
  }
  const out: SectionedBackup = { kurokawa: 'tools-backup', version, at: new Date().toISOString(), sections: SECTION_KEYS.filter((k) => want.has(k)), data };
  if (want.has('signins')) out.signins = { keys, settings: secretsIn(localStorage.getItem('kt.settings')) };
  if (manga && want.has('lists') && Object.keys(manga).length) out.manga = manga;
  return JSON.stringify(out, null, 1);
}
export async function saveSectionedBackup(version: string, chosen: SectionKey[], told?: (n: number) => void): Promise<string | null> {
  // (With a Manga library it is packed, and carries what is known of each work: nothing of it is asked again on the next phone.)
  if (chosen.includes('lists')) { const S = await import('./backupStream'); if (await S.hasLibrary()) { const b = await S.packBackup(version, chosen, told); const at = await (await import('./saveFile')).saveFile(b, `kurokawa-tools-${new Date().toISOString().slice(0, 10)}.json.gz`); return at && (at.path ?? 'saved'); } }
  const manga = chosen.includes('lists') ? await (await import('./manga/keep')).packKeep() : undefined; let text = sectionedBackupText(version, chosen, manga); const j = JSON.parse(text) as SectionedBackup; const kept = await (await import('./backupKept')).keptFor(j.data, chosen.includes('lists')); if (kept) text = JSON.stringify({ ...j, kept });
  return saveText(`kurokawa-tools-${new Date().toISOString().slice(0, 10)}.json`, text, 'application/json');
}
/** Either kind of file read: its keys, whether kr.* come back, its sign-ins (only a file that lists them), or an error. */
export interface ReadBackup { data: Record<string, string>; kr: boolean; signins: { keys: Record<string, string>; settings: Record<string, string> } | null; manga?: unknown; kept?: unknown; /** The file itself: the library's records and works are read out of it when it is brought in. */ more?: Blob }
export function readAnyBackup(text: string): ReadBackup {
  const j = JSON.parse(text) as Partial<SectionedBackup> & { app?: string; kind?: string };
  if (j.app === 'kurokawa-tools' && j.kind === 'settings' && isObj(j.data)) return { data: j.data as Record<string, string>, kr: false, signins: null };
  if (j.kurokawa !== 'tools-backup' || !isObj(j.data)) throw new Error('not a backup');
  const sg = Array.isArray(j.sections) && j.sections.includes('signins') && isObj(j.signins) ? j.signins : null;
  const str = (o: unknown): Record<string, string> => Object.fromEntries(Object.entries(isObj(o) ? o : {}).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
  return { data: j.data as Record<string, string>, kr: true, signins: sg ? { keys: Object.fromEntries(Object.entries(str(sg.keys)).filter(([k]) => SIGNIN.test(k))), settings: str(sg.settings) } : null, ...(isObj(j.manga) ? { manga: j.manga } : {}), ...(j.kept ? { kept: j.kept } : {}) };
}
/** The sections a file holds, with how many of its keys each. */
export function fileSections(b: ReadBackup): Partial<Record<SectionKey, number>> {
  const n: Partial<Record<SectionKey, number>> = {};
  for (const k of Object.keys(b.data)) if (backupKey(k, b.kr)) { const s = sectionOf(k); n[s] = (n[s] ?? 0) + 1; }
  const sg = b.signins ? Object.keys(b.signins.keys).length + Object.keys(b.signins.settings).length : 0; if (sg) n.signins = sg;
  return n;
}
/** The file's keys of the chosen sections only. */
export const pickSections = (data: Record<string, string>, chosen: SectionKey[]): Record<string, string> => { const want = new Set(chosen); return Object.fromEntries(Object.entries(data).filter(([k]) => want.has(sectionOf(k)))); };
/** The sign-ins put back (a restore that asked for them): the keys, the secrets into the settings. Kept for «Undo restore». */
export function applySignIns(sg: NonNullable<ReadBackup['signins']>): number {
  let undo: { at: number; n: number; prev: Record<string, string | null> } | null = null; try { undo = JSON.parse(localStorage.getItem(UNDO) ?? 'null'); } catch { undo = null; }
  const prev = undo?.prev ?? {}; let n = 0;
  for (const [k, v] of Object.entries(sg.keys)) { if (!(k in prev)) prev[k] = localStorage.getItem(k); try { localStorage.setItem(k, v); n++; } catch { /* full */ } }
  if (Object.keys(sg.settings).length) { const cur = localStorage.getItem('kt.settings'); if (!('kt.settings' in prev)) prev['kt.settings'] = cur; if (cur) { localStorage.setItem('kt.settings', putSecrets(cur, sg.settings)); n += Object.keys(sg.settings).length; } }
  localStorage.setItem(UNDO, JSON.stringify({ at: Date.now(), n: (undo?.n ?? 0) + n, prev }));
  const after = new Map(Object.keys(sg.keys).concat(Object.keys(sg.settings).length ? ['kt.settings'] : []).map((k) => [k, localStorage.getItem(k)]));
  if (typeof window !== 'undefined') window.addEventListener('pagehide', () => { for (const [k, v] of after) if (v !== null) try { localStorage.setItem(k, v); } catch { /* full */ } }, { once: true });
  return n;
}
