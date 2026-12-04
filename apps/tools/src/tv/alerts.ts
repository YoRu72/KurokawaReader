// Release alerts, «where to watch» and the genres a profile watched — small stores on the device, and the check that
// raises a notification when a title with an alert on has an episode aired that the stored list did not hold. The check
// runs when the app opens and then every hour while it is open; on a phone the notification is the app's own (the
// channel of its finished jobs, through the plugin), on a computer a system notification beside the in-app message.
// The notification permission is asked only when the first alert is turned on.
import { toast } from '../ui/dom';
import { t } from '../i18n';
import { pk } from '../library/profiles';
import { ktPlugin, nativePlatform } from '../native';
import { airedKeys, diffEpisodes, uniqueNames, type AlertEp } from './extras';
import type { TvMeta } from './cinemeta';
import { aired } from './cinemeta';

export interface AlertRec { id: string; kind: 'tv' | 'anime'; name: string; known: string[] | null }
const read = <T>(k: string, d: T): T => { try { return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? d; } catch { return d; } };
const write = (k: string, v: unknown): void => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };

/* ---- the alerts of the profile */
export const alerts = (): AlertRec[] => read<AlertRec[]>(pk('kt.tv.alerts'), []);
export const alertOf = (id: string): AlertRec | undefined => alerts().find((a) => a.id === id);
export function setAlert(rec: Omit<AlertRec, 'known'> & { known?: string[] | null }, on: boolean): void {
  const rest = alerts().filter((a) => a.id !== rec.id); write(pk('kt.tv.alerts'), on ? [...rest, { id: rec.id, kind: rec.kind, name: rec.name, known: rec.known ?? null }] : rest);
}
export function keepKnown(id: string, known: string[]): void { write(pk('kt.tv.alerts'), alerts().map((a) => (a.id === id ? { ...a, known } : a))); }

/* ---- the genres a profile watched (a title is noted when it is seen or listed) */
export const genreLog = (): Record<string, string[]> => read<Record<string, string[]>>(pk('kt.tv.genres'), {});
export function noteGenres(id: string, genres: string[]): void { if (!genres.length) return; const g = genreLog(); if (g[id]?.join() === genres.join()) return; g[id] = genres.slice(0, 8); const ks = Object.keys(g); for (const k of ks.slice(0, Math.max(0, ks.length - 400))) delete g[k]; write(pk('kt.tv.genres'), g); }

/* ---- where to watch: the user's own add-ons that returned streams for a title last time (shared by the profiles) */
const WHERE = 'kt.tv.where';
export const whereOf = (id: string): string[] => read<Record<string, { at: number; names: string[] }>>(WHERE, {})[id]?.names ?? [];
export function recordWhere(id: string, names: string[]): void {
  const all = read<Record<string, { at: number; names: string[] }>>(WHERE, {}); const n = uniqueNames(names);
  if (n.length) all[id] = { at: Date.now(), names: n.slice(0, 12) }; else delete all[id];
  const ks = Object.keys(all).sort((a, b) => all[a].at - all[b].at); for (const k of ks.slice(0, Math.max(0, ks.length - 150))) delete all[k];
  write(WHERE, all);
}

/* ---- telling the viewer */
const hasNotification = (): boolean => typeof Notification !== 'undefined';
/** Whether a notification can be shown now (the phone: allowed in the system; a computer: the page's permission). */
export async function canNotify(): Promise<boolean> {
  const p = ktPlugin() as unknown as { notifyAccess?(o: { ask?: boolean }): Promise<{ granted: boolean }> } | null;
  if (p?.notifyAccess) return !!(await p.notifyAccess({}).catch(() => null))?.granted;
  return hasNotification() && Notification.permission === 'granted';
}
/** Asks for the permission (only when the first alert is turned on, or «Send a test notification» is tapped). */
export async function askNotify(): Promise<boolean> {
  const p = ktPlugin() as unknown as { notifyAccess?(o: { ask?: boolean }): Promise<{ granted: boolean }> } | null;
  if (p?.notifyAccess) { await p.notifyAccess({ ask: true }).catch(() => null); for (let i = 0; i < 20; i++) { if (await canNotify()) return true; await new Promise((r) => setTimeout(r, 700)); } return false; }
  if (!hasNotification()) return false; if (Notification.permission === 'granted') return true; if (Notification.permission === 'denied') return false;
  try { return (await Notification.requestPermission()) === 'granted'; } catch { return false; }
}
/** One notification: the app's own on a phone, the system's on a computer — and the same words in the app. */
export async function tell(id: string, title: string, text: string): Promise<void> {
  toast(`${title} · ${text}`, 'info', 6000);
  const p = ktPlugin() as unknown as { progressNote?(o: { id: string; title: string; text: string; done: boolean }): Promise<void> } | null;
  if (p?.progressNote && nativePlatform() === 'android') { await p.progressNote({ id: `alert:${id}`, title, text, done: true }).catch(() => undefined); return; }
  if (hasNotification() && Notification.permission === 'granted') { try { new Notification(title, { body: text, silent: true }); } catch { /* not here */ } }
}
/** Settings → Notifications: «Send a test notification». */
export async function sendTest(): Promise<boolean> {
  const ok = await askNotify(); await tell('test', t('alertTestTitle'), t('alertTestBody')); return ok;
}

/* ---- the check */
let busy = false;
/** Looks at each title with an alert on: its episodes now against the stored list. `load` gives a title's data
 *  (injected so a test needs no network). Answers the notices raised. */
export async function checkAlerts(load: (a: AlertRec) => Promise<AlertEp[] | null>, say: (a: AlertRec, fresh: AlertEp[]) => void | Promise<void> = (a, f) => tell(a.id, t('alertNewTitle', { name: `⁨${a.name}⁩` }), f.length === 1 ? t('alertNewOne', { ep: f[0].label }) : t('alertNewMany', { n: f.length, ep: f[f.length - 1].label }))): Promise<number> {
  if (busy) return 0; busy = true; let n = 0;
  try {
    for (const a of alerts()) {
      let now: AlertEp[] | null = null; try { now = await load(a); } catch { now = null; }
      if (!now) continue;
      const d = diffEpisodes(a.known, now); keepKnown(a.id, d.keep);
      if (d.fresh.length) { n++; await say(a, d.fresh); }
    }
  } finally { busy = false; }
  return n;
}
/** The episodes of a title with an alert, from the catalogue (or its add-on); AniList's for an anime. */
export async function loadEpisodes(a: AlertRec): Promise<AlertEp[] | null> {
  if (a.kind === 'anime') {
    const al = await import('../anilist'); const x = await al.media(Number(a.id)).catch(() => null); if (!x) return null;
    const now = Date.now() / 1000; const last = x.status === 'FINISHED' ? x.episodes ?? 0 : x.nextAiring ? x.nextAiring.episode - 1 : Math.max(0, ...(x.schedule ?? []).filter((s) => s.airingAt <= now).map((s) => s.episode));
    return Array.from({ length: Math.min(last, 5000) }, (_, i) => ({ key: `1:${i + 1}`, label: `E${i + 1}` }));
  }
  const cm = await import('./cinemeta'); let m: TvMeta | null = null;
  try { m = /^tt\d+$/.test(a.id) ? await cm.meta('series', a.id) : null; } catch { m = null; }
  if (!m) { const A = await import('./addonCatalog'); m = await A.addonMeta('series', a.id).catch(() => null); }
  return m ? airedKeys(m.videos, (v) => aired(v)) : null;
}
let timer = 0;
/** Starts the check: shortly after the app opens, then every hour (nothing runs while no alert is on). */
export function startAlerts(): void {
  window.clearInterval(timer); if (!alerts().length) return;
  setTimeout(() => void checkAlerts(loadEpisodes), 25000); timer = window.setInterval(() => void checkAlerts(loadEpisodes), 60 * 60000);
}
