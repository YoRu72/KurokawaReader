// Release alerts, «where to watch» and the genres a profile watched — small stores on the device, and the check that
// raises a notification when a title with an alert on has an episode aired that the stored list did not hold. The check
// runs when the app opens and then every hour while it is open; on a phone the notification is the app's own (the
// channel of its finished jobs, through the plugin), on a computer a system notification beside the in-app message.
// The notification permission is asked only when the first alert is turned on.
import { toast } from '../ui/dom';
import { t } from '../i18n';
import { pk } from '../library/profiles';
import { ktPlugin, nativePlatform } from '../native';
import { airedKeys, alertNotice, uniqueNames, type AlertEp } from './extras';
import type { TvMeta } from './cinemeta';
import { aired } from './cinemeta';

/** `episodes` / `seasons`: what is told (every new episode, a season's start; both when unset); `poster` and `open`
 *  (the title page's address) for the list of alerts; `at`: when it was turned on (nothing aired before is told). */
export interface AlertRec { id: string; kind: 'tv' | 'anime'; name: string; known: string[] | null; poster?: string; open?: string; episodes?: boolean; seasons?: boolean; at?: number; /** Told only once subtitles in the reader's language are out (readyAlerts.ts). */ ready?: boolean }
type AlertIn = Omit<AlertRec, 'known'> & { known?: string[] | null };
const read = <T>(k: string, d: T): T => { try { return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? d; } catch { return d; } };
const write = (k: string, v: unknown): void => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };

/* ---- the alerts of the profile */
export const alerts = (): AlertRec[] => read<AlertRec[]>(pk('kt.tv.alerts'), []);
export const alertOf = (id: string): AlertRec | undefined => alerts().find((a) => a.id === id);
export function setAlert(rec: AlertIn, on: boolean): void {
  const rest = alerts().filter((a) => a.id !== rec.id);
  write(pk('kt.tv.alerts'), on ? [...rest, { episodes: true, seasons: true, at: Date.now(), ...rec, known: rec.known ?? null }] : rest);
  if (!on) seenAlerts([rec.id]); else changed();
}
/** What an alert tells (at least one of the two stays on: turning the last off is refused). */
export function setAlertKinds(id: string, o: { episodes?: boolean; seasons?: boolean; ready?: boolean }): void {
  write(pk('kt.tv.alerts'), alerts().map((a) => { if (a.id !== id) return a; const n = { ...a, ...o }; return n.episodes === false && n.seasons === false ? a : n; }));
  changed();
}
export function removeAlert(id: string): void { const a = alertOf(id); if (a) setAlert(a, false); changed(); }

/* ---- the alerts told since the list was last looked at (the badge) */
const UNSEEN = (): string => pk('kt.tv.alertsUnseen');
export const unseenAlerts = (): string[] => read<string[]>(UNSEEN(), []).filter((x) => typeof x === 'string');
function markUnseen(id: string): void { const u = unseenAlerts(); if (!u.includes(id)) { write(UNSEEN(), [...u, id]); changed(); } }
/** Cleared: those given (an alert removed), or all (the list opened). */
export function seenAlerts(ids?: string[]): void { const u = unseenAlerts(); const left = ids ? u.filter((x) => !ids.includes(x)) : []; if (left.length !== u.length) { write(UNSEEN(), left); changed(); } }
const subs = new Set<() => void>();
/** Told when the alerts or the badge change (the bell and the list redraw). Answers the unsubscribe. */
export function onAlerts(fn: () => void): () => void { subs.add(fn); return () => { subs.delete(fn); }; }
function changed(): void { for (const f of subs) { try { f(); } catch { /* one listener */ } } }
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
export async function tell(id: string, title: string, text: string, poster?: string): Promise<void> { toast(`${title} · ${text}`, 'info', 6000); await note(id, title, text, undefined, poster); }
/** The notification alone. `open`: the page of the app it leads to, where a click on it is heard. */
export async function note(id: string, title: string, text: string, open?: string, poster?: string): Promise<void> {
  const p = ktPlugin() as unknown as { progressNote?(o: { id: string; title: string; text: string; done: boolean }): Promise<void> } | null;
  if (p?.progressNote && nativePlatform() === 'android') { await p.progressNote({ id: `alert:${id}`, title, text, done: true }).catch(() => undefined); return; }
  if (hasNotification() && Notification.permission === 'granted') { try { const n = new Notification(title, { body: text, silent: true, ...(poster ? { icon: poster } : {}) }); if (open) n.onclick = () => { window.focus(); location.hash = `#${open}`; n.close(); }; } catch { /* not here */ } }
}
/** Settings → Notifications: «Send a test notification». */
export async function sendTest(): Promise<boolean> {
  const ok = await askNotify(); await tell('test', t('alertTestTitle'), t('alertTestBody')); return ok;
}

/* ---- the check */
let busy = false;
/** At most this many notices at once; past it, one more saying how many titles have news (a device back after long). */
export const NOTIFY_CAP = 10;
/** A notice of one check: the title, what is told and its words. */
export interface AlertNote { a: AlertRec; fresh: AlertEp[]; season?: number; text: string }
export const noteText = (fresh: AlertEp[], season?: number): string => season ? t('alertSeason', { n: season }) : fresh.length === 1 ? t('alertNewOne', { ep: fresh[0].label }) : t('alertNewMany', { n: fresh.length, ep: fresh[fresh.length - 1].label });
/** The i-th notice of a check: shown, the one «more titles have news» in its place, or none (past the cap). */
export const noticeSlot = (i: number): 'show' | 'more' | null => (i < NOTIFY_CAP ? 'show' : i === NOTIFY_CAP ? 'more' : null);
const sayDefault = async (a: AlertRec, fresh: AlertEp[], season: number | undefined, i: number): Promise<void> => {
  const slot = noticeSlot(i);
  if (slot === 'show') await tell(a.id, t('alertNewTitle', { name: `⁨${a.name}⁩` }), noteText(fresh, season), a.poster);
  else if (slot === 'more') await tell('more', t('alertsTitle'), t('alertMoreTitles'));
};
/** Looks at each title with an alert on: its episodes now against the stored list (alertNotice: fresh ones only, a
 *  season's start or the episodes, as the alert asks). `load` gives a title's data (injected so a test needs no network);
 *  `say` tells one (the i-th of this check). Each told alert is marked unseen (the badge), and the notices go on to the
 *  user's Discord / Telegram when set (tv/webhooks.ts). Answers the notices raised. */
export async function checkAlerts(load: (a: AlertRec) => Promise<AlertEp[] | null>, say: (a: AlertRec, fresh: AlertEp[], season: number | undefined, i: number) => void | Promise<void> = sayDefault, post: ((notes: AlertNote[]) => Promise<unknown>) | null = postDefault): Promise<number> {
  if (busy) return 0; busy = true; const notes: AlertNote[] = [];
  try {
    for (const a of alerts()) {
      let now: AlertEp[] | null = null; try { now = await load(a); } catch { now = null; }
      if (!now) continue;
      const d = alertNotice(a.known, now, { episodes: a.episodes, seasons: a.seasons, since: a.at }); keepKnown(a.id, d.keep);
      if (d.tell && a.ready) { (await import('./readyAlerts')).hold(a, d.fresh); continue; }
      if (d.tell) { const season = d.tell === 'season' ? d.season : undefined; await say(a, d.fresh, season, notes.length); notes.push({ a, fresh: d.fresh, season, text: noteText(d.fresh, season) }); markUnseen(a.id); }
    }
  } finally { busy = false; }
  if (notes.length && post) await post(notes).catch(() => undefined);
  return notes.length;
}
async function postDefault(notes: AlertNote[]): Promise<void> { const w = await import('./webhooks'); if (w.webhooksOn()) await w.postNotes(notes); }
/** The episodes of a title with an alert, from the catalogue (or its add-on); AniList's for an anime. */
export async function loadEpisodes(a: AlertRec): Promise<AlertEp[] | null> {
  if (a.kind === 'anime') {
    const al = await import('../anilist'); const x = await al.media(Number(a.id)).catch(() => null); if (!x) return null;
    const now = Date.now() / 1000; const last = x.status === 'FINISHED' ? x.episodes ?? 0 : x.nextAiring ? x.nextAiring.episode - 1 : Math.max(0, ...(x.schedule ?? []).filter((s) => s.airingAt <= now).map((s) => s.episode));
    const when = new Map((x.schedule ?? []).map((s) => [s.episode, s.airingAt * 1000]));
    return Array.from({ length: Math.min(last, 5000) }, (_, i) => ({ key: `1:${i + 1}`, label: `E${i + 1}`, ...(when.has(i + 1) ? { at: when.get(i + 1) } : {}) }));
  }
  const cm = await import('./cinemeta'); let m: TvMeta | null = null;
  try { m = /^tt\d+$/.test(a.id) ? await cm.meta('series', a.id) : null; } catch { m = null; }
  if (!m) { const A = await import('./addonCatalog'); m = await A.addonMeta('series', a.id).catch(() => null); }
  return m ? airedKeys(m.videos, (v) => aired(v)) : null;
}
/** The hourly check: what is out, then the notices waiting for their subtitles. */
async function check(): Promise<void> {
  await checkAlerts(loadEpisodes); if (!alerts().some((a) => a.ready)) return;
  const R = await import('./readyAlerts'); await R.checkHeld(alerts(), R.findSubs, async (a, eps) => { await R.sayReady(a, eps); markUnseen(a.id); });
}
let timer = 0;
/** Starts the check: shortly after the app opens, then every hour (nothing runs while no alert is on). */
export function startAlerts(): void {
  window.clearInterval(timer); if (!alerts().length) return;
  setTimeout(() => void check(), 25000); timer = window.setInterval(() => void check(), 60 * 60000);
}
