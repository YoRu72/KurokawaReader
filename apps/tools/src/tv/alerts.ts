// Release alerts, «where to watch» and the genres a profile watched — small stores on the device, and the check that
// raises a notification when a title with an alert on has an episode aired that the stored list did not hold. When that is
// looked at, and who is asked, is check/episodes.ts's; how it is told is notify/notify.ts's.
// The notification permission is asked only when the first alert is turned on.
import { t } from '../i18n';
import { pk } from '../library/profiles';
import type { Note } from '../notify/rules';
import { alertNotice, uniqueNames, type AlertEp } from './extras';
import type { TvMeta } from './cinemeta';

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

/* ---- telling the viewer (notify/notify.ts: the app's one door for it) */
/** Whether a notification can be shown now (the phone: allowed in the system; a computer: the page's permission). */
export const canNotify = async (): Promise<boolean> => (await (await import('../notify/notify')).access()).granted;
/** Asks for the permission (only when the first alert is turned on, or «Send a test notification» is tapped). */
export const askNotify = async (): Promise<boolean> => (await import('../notify/notify')).wantAccess();
export const pageOf = (a: Pick<AlertRec, 'id' | 'kind' | 'open'>): string => { const p = a.open?.replace(/^#/, '').replace(/\?.*$/, ''); return p && /^\/(anime|tv)\/./.test(p) ? p : a.kind === 'anime' ? `/anime/${a.id}` : `/tv/series/${a.id}`; };
/** New episodes of a title as a notice: watched or downloaded from it, or put off. `text`: words of its own («with Arabic
 *  subtitles»); the episodes alone make them otherwise. */
export async function noteOf(a: AlertRec, eps: readonly AlertEp[], text?: string): Promise<Note> {
  const adult = a.kind === 'anime' && !!Object.entries((await import('../check/episodes')).book()).find(([k, v]) => k.endsWith(`/a:${a.id}`) && v.a);
  return { kind: 'episodes', key: `${a.kind}:${a.id}`, title: a.name, open: pageOf(a), ...(text ? { text } : {}), ...(a.poster ? { pic: a.poster } : {}), ...(adult ? { adult: true } : {}),
    items: eps.map((e) => { const [s, n] = e.key.split(':').map(Number); return { k: e.key, t: e.label, ...(Number.isFinite(n) ? { n } : {}), ...(Number.isFinite(s) && a.kind === 'tv' ? { s } : {}) }; }), acts: [{ id: 'play' }, ...(a.kind === 'anime' ? [{ id: 'download' as const }] : []), { id: 'later' }] };
}

/* ---- the check */
let busy = false;
/** A notice of one check: the title, what is told and its words. */
export interface AlertNote { a: AlertRec; fresh: AlertEp[]; season?: number; text: string }
export const noteText = (fresh: AlertEp[], season?: number): string => season ? t('alertSeason', { n: season }) : fresh.length === 1 ? t('alertNewOne', { ep: fresh[0].label }) : t('alertNewMany', { n: fresh.length, ep: fresh[fresh.length - 1].label });
/** Looks at each title with an alert on: its episodes now against the stored list (alertNotice: fresh ones only, a
 *  season's start or the episodes, as the alert asks). `load` gives a title's data (injected so a test needs no network);
 *  `say` tells one (else all of them are told together). Each told alert is marked unseen (the badge), and the notices go
 *  on to the user's Discord / Telegram when set (tv/webhooks.ts). Answers the notices raised. */
export async function checkAlerts(load: (a: AlertRec) => Promise<AlertEp[] | null>, say: ((a: AlertRec, fresh: AlertEp[], season: number | undefined, i: number) => void | Promise<void>) | null = null, post: ((notes: AlertNote[]) => Promise<unknown>) | null = postDefault): Promise<number> {
  if (busy) return 0; busy = true; const notes: AlertNote[] = [], known: [string, string[]][] = [];
  try {
    for (const a of alerts()) {
      let now: AlertEp[] | null = null; try { now = await load(a); } catch { now = null; }
      if (!now) continue;
      const d = alertNotice(a.known, now, { episodes: a.episodes, seasons: a.seasons, since: a.at }); if (d.tell && !a.ready && !say) known.push([a.id, d.keep]); else keepKnown(a.id, d.keep);
      if (d.tell && a.ready) { (await import('./readyAlerts')).hold(a, d.fresh); continue; }
      if (d.tell) { const season = d.tell === 'season' ? d.season : undefined; await say?.(a, d.fresh, season, notes.length); notes.push({ a, fresh: d.fresh, season, text: noteText(d.fresh, season) }); markUnseen(a.id); }
    }
    // (Known only once it is told: an app closed in between tells it the next time.)
    if (known.length) { const N = await import('../notify/notify'); await N.tell(await Promise.all(notes.map((n) => noteOf(n.a, n.fresh, n.season ? n.text : undefined)))); for (const [id, keep] of known) keepKnown(id, keep); }
  } finally { busy = false; }
  if (notes.length && post) await post(notes).catch(() => undefined);
  return notes.length;
}
async function postDefault(notes: AlertNote[]): Promise<void> { const w = await import('./webhooks'); if (w.webhooksOn()) await w.postNotes(notes); }
/** A series' page, from the catalogue or from its add-on; null when neither answers. */
export async function seriesOf(id: string): Promise<TvMeta | null> {
  const cm = await import('./cinemeta'); const m = /^tt\d+$/.test(id) ? await cm.meta('series', id).catch(() => null) : null;
  return m ?? (await import('./addonCatalog')).addonMeta('series', id).catch(() => null);
}
/** The notices waiting for their subtitles. */
export async function checkReady(): Promise<void> {
  if (!alerts().some((a) => a.ready)) return;
  const R = await import('./readyAlerts'); await R.checkHeld(alerts(), R.findSubs, async (a, eps) => { await R.sayReady(a, eps); markUnseen(a.id); });
}
/** An alert was turned on or off: the clock looks at its list again (check/episodes.ts asks for the episodes). */
export function startAlerts(): void { void import('../check/clock').then((m) => m.poke()).catch(() => undefined); }
