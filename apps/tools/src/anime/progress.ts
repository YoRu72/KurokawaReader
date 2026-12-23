// Tracking what is watched: an episode finished in any player moves the show's progress — in the app's own library at
// once (anime/myLibrary.ts), and on AniList and MyAnimeList (when signed in) right behind it. The episode is written
// down before it is sent, so nothing is lost when the app is closed or killed on the way; what cannot be sent is tried
// again by itself. A finished download is not a watched episode, and changes nothing here.
import { getSettings } from '../settings';
import * as al from '../anilist';
import * as L from './myLibrary';
import { retrier } from '../util/retry';
import { toast } from '../ui/dom';
import { t, localDigits } from '../i18n';

let started = false;
export function watchProgress(): void {
  if (started) return; started = true;
  void al.flushPending(); void flushWatched();
  void import('./libSync').then((m) => m.startLibrarySync());
}
/** The one switch for every automatic list update and its queues: «Update my list after watching» (the older «mark
 *  watched as downloads finish» carried over when it was off). */
export function autoOn(): boolean { const s = getSettings(); return s.animeTrackAfterWatch ?? s.anilistAutoProgress !== false; }
const SENT = 'kt.anime.tracked';
const sentList = (): string[] => { try { return JSON.parse(localStorage.getItem(SENT) ?? '[]') as string[]; } catch { return []; } };
const noteSent = (k: string) => { const l = sentList().filter((x) => x !== k); l.push(k); try { localStorage.setItem(SENT, JSON.stringify(l.slice(-300))); } catch { /* full */ } };
const malNow = () => import('./mal').then((m) => (m.malLinked() ? m : null)).catch(() => null);
/** «Title · 1/24» (or only the episode, when how many there are is not known). */
const said = (title: string, ep: number, eps?: number | null): string => t('animeProgressNow', { title: `⁨${title}⁩`, n: eps ? `⁦${localDigits(ep)}/${localDigits(eps)}⁩` : localDigits(ep) });

/** An episode watched: the library's progress set to it now, the lists' when they are behind it (never backwards),
 *  each episode once (a second watch of it sends nothing, unless the list is behind it again: a rewatch). */
export async function markWatched(anilistId: number, episode: number, title?: string): Promise<void> {
  // (Told to Simkl as well when signed in there, by its own switch — sync/simklAnime.ts.)
  if (/"id":"[^"]/.test(localStorage.getItem('kt.sync.secret.simkl') ?? '')) void import('../sync/simklAnime').then((m) => m.sendAnimeWatched(anilistId, episode)).catch(() => undefined);
  if (!autoOn()) return;
  const k = keyOf(anilistId, episode); const once = sentList().includes(k); const linked = al.linked();
  // (The AniList sign-in ended — refused, not undone by the user —: the episode waits for the next sign-in.)
  const alGone = !linked && !!al.expired();
  if (linked || alGone) keep(k, { id: anilistId, ep: episode, title });
  const was = L.entry(anilistId); const now = L.watched({ id: anilistId, name: title ?? was?.name ?? '' }, episode);
  // (Said at once when the library already follows the account; else once the account's own progress is known.)
  const told = linked && was !== undefined && now.progress === episode && was.progress < episode;
  if (told) toast(said(now.name || (title ?? ''), episode, now.eps));
  // (No account to say how many episodes there are: asked for, so that the last one completes it.)
  if (!linked && !now.eps) void import('./libSync').then((m) => m.learn(anilistId)).catch(() => undefined);
  await send(k, { id: anilistId, ep: episode, title }, { once, told });
}
// (One at a time, in the order watched: two episodes finished close together never pass each other.)
let chain: Promise<unknown> = Promise.resolve();
const send = (k: string, x: Waited, o: { once?: boolean; told?: boolean } = {}): Promise<void> => { const p = chain.then(() => sendNow(k, x, o)); chain = p.catch(() => undefined); return p; };
async function sendNow(k: string, x: Waited, o: { once?: boolean; told?: boolean }): Promise<void> {
  const linked = al.linked(); if (o.once && !linked) return;
  const mal = await malNow(); if (!linked && !mal) return;
  try {
    const a = await al.media(x.id, undefined, true); const e = a.entry;
    if (o.once && linked && !(e && e.progress < x.ep)) { drop(k); return; }
    // (Both lists together: a slow or silent one never holds the other's back.)
    const toMal = mal ? mal.malProgress(a.idMal, x.ep, a.episodes).catch(() => undefined) : null;
    if (linked) {
      if (!e || e.progress < x.ep) {
        const status = L.statusAfter(e?.status, x.ep, a.episodes);
        const entry: al.AlEntry = { ...(e ?? { progress: 0, score: 0, startedAt: al.today() }), status, progress: x.ep, ...(e?.status === 'PLANNING' ? { startedAt: al.today() } : {}), ...(status === 'COMPLETED' ? { completedAt: al.today() } : {}) };
        await al.save(x.id, entry);
        if (!o.told) toast(said(x.title ?? a.title, x.ep, a.episodes));
      }
      drop(k);
    }
    await toMal; if (!linked && !al.expired()) drop(k);
    if (!al.expired()) noteSent(k);
  } catch (err) {
    // (Out of reach, or the sign-in refused: the episode stays kept and is tried again — the entry read anew then.)
    // (With MyAnimeList alone too: its id for the show was never learned, so its own queue has nothing of it.)
    if (al.isLater(err)) { keep(k, x); if (linked || !al.expired()) retry.soon(); } else if (!al.isAuth(err)) drop(k);
    /* else refused; the user can set it by hand */
  }
}
const WAIT = 'kt.tmp.animeWatchPending';   // (kt.tmp: not in the settings backup)
interface Waited { id: number; ep: number; title?: string }
type Waiting = Record<string, Waited & { /** (An older version's, kept for a finished download.) */ dl?: boolean }>;
const keyOf = (id: number, ep: number): string => `${id}:${ep}`;
const waiting = (): Waiting => { try { return JSON.parse(localStorage.getItem(WAIT) ?? '{}') as Waiting; } catch { return {}; } };
const keepWaiting = (w: Waiting) => { try { localStorage.setItem(WAIT, JSON.stringify(w)); } catch { /* full */ } };
const keep = (k: string, x: Waited): void => { const w = waiting(); w[k] = x; keepWaiting(w); };
const drop = (k: string): void => { const w = waiting(); if (k in w) { delete w[k]; keepWaiting(w); } };
/** A list to send to: AniList, or MyAnimeList alone (an AniList sign-in that ended waits for the next one). */
const canSend = async (): Promise<boolean> => al.linked() || (!al.expired() && !!(await malNow()));
const retry = retrier(async () => { await flushWatched(); return Object.keys(waiting()).length > 0 && canSend(); });
let flushing: Promise<void> | null = null;
/** The episodes watched that did not reach the lists yet, sent now (each show read anew: never lowered). */
export function flushWatched(): Promise<void> {
  if (!autoOn() || !Object.keys(waiting()).length) return Promise.resolve();
  return (flushing ??= (async () => {
    if (!(await canSend())) return;
    // (Of one show, its last episode says it all.)
    const top = new Map<number, string>(); const w = waiting();
    for (const [k, x] of Object.entries(w)) { if (x.dl) { drop(k); continue; } const o = top.get(x.id); if (!o || w[o].ep < x.ep) top.set(x.id, k); }
    for (const [id, k] of top) { await send(k, w[k]); if (!(k in waiting())) for (const [k2, x] of Object.entries(w)) if (x.id === id && x.ep < w[k].ep) { drop(k2); noteSent(k2); } }
  })().finally(() => { flushing = null; }));
}
/** The switch turned off: what was waiting to be sent by itself is dropped (AniList's and MyAnimeList's). */
export function clearAutoQueues(): void { try { localStorage.removeItem(WAIT); localStorage.removeItem('kt.tmp.malPending'); } catch { /* none */ } }
window.addEventListener('online', () => void flushWatched());
// (Signed in to AniList again: what waited for it sent.)
window.addEventListener('kt-al-account', () => { if (al.linked()) void flushWatched(); });
