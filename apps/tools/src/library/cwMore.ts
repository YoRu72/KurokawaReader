// What «Continue watching» adds beyond its own cards (loaded with the home pages, never at the start): the «New
// episodes» row — the episodes that came out since a series was last watched, in the last 45 days, each one dismissed
// on its own or all at once —, the «+N» count of those episodes on a card, the countdown of an episode not out yet,
// and whether a card taken off comes back because its next episode has come out since.
import { t, localDigits, countDays, countHours, countMinutes, getLang } from '../i18n';
import { keyFor, activeProfile } from './profiles';
import type { TvMeta, TvEpisode } from '../tv/cinemeta';

export const RECENT_MS = 45 * 864e5;
const TTL = 6 * 3600e3;
const DISMISS = 'kt.newEps.dismissed';
const dKey = (): string => keyFor(DISMISS, activeProfile().id);

const released = (v: { released?: string }): number => (v.released ? Date.parse(v.released) : NaN);

/** The episodes of a series out after `since` (when it was last watched), out by now, and out in the last 45 days. */
export function newSince(m: Pick<TvMeta, 'videos'>, since: number, now = Date.now()): TvEpisode[] {
  return (m.videos ?? []).filter((v) => { const r = released(v); return Number.isFinite(r) && r <= now && r > since && now - r < RECENT_MS && !(v.season === 0 && v.episode === 0); });
}

/** One card of «New episodes». */
export interface NewEp { key: string; id: string; name: string; season: number; episode: number; title: string; still?: string; poster?: string; released: number; href: string }

// (Kept for six hours a series and the time it was last watched — to the minute —, so coming back to the page asks nothing.)
const listCache = new Map<string, { at: number; items: NewEp[] }>();
/** A series' new episodes (not the ones already seen), the meta asked through `meta` once in six hours. */
export async function newEpisodesFor(id: string, since: number, meta: (id: string) => Promise<TvMeta>, isSeen: (key: string) => boolean): Promise<NewEp[]> {
  const ck = `${id}|${Math.floor(since / 60000)}`; const hit = listCache.get(ck);
  const items = hit && Date.now() - hit.at < TTL ? hit.items : await meta(id).then((m) => {
    const out = newSince(m, since).map((v): NewEp => ({ key: `${id}:${v.season}:${v.episode}`, id, name: m.name, season: v.season, episode: v.episode, title: v.name, still: v.thumbnail, poster: m.background ?? m.poster, released: released(v), href: `/tv/series/${id}?s=${v.season}` }));
    listCache.set(ck, { at: Date.now(), items: out }); return out;
  });
  return items.filter((x) => !isSeen(x.key));
}
/** The anime twin, from the list: the episodes aired past the list's progress, each one's day reckoned back from the
 *  next one's (a week apart — AniList gives the next airing only), those of the last 45 days. */
export function animeNewEps(a: { id: number; title: string; image?: string; progress: number; next?: { episode: number; airingAt: number } }, since: number, now = Date.now()): NewEp[] {
  if (!a.next) return []; const aired = a.next.episode - 1; const out: NewEp[] = [];
  for (let ep = Math.max(1, a.progress + 1); ep <= aired; ep++) {
    const at = (a.next.airingAt - (aired - ep + 1) * 7 * 86400) * 1000;
    if (at > now || now - at >= RECENT_MS || at <= since) continue;
    out.push({ key: `anime:${a.id}:${ep}`, id: String(a.id), name: a.title, season: 1, episode: ep, title: '', poster: a.image, released: at, href: `/anime/${a.id}` });
  }
  return out;
}

/** The episodes dismissed (their keys, the newest 600). */
export function dismissed(): Set<string> {
  try { const j = JSON.parse(localStorage.getItem(dKey()) ?? '[]') as unknown; return new Set(Array.isArray(j) ? j.filter((x): x is string => typeof x === 'string') : []); } catch { return new Set(); }
}
const writeDismissed = (s: Set<string>): void => { try { localStorage.setItem(dKey(), JSON.stringify([...s].slice(-600))); } catch { /* full */ } };
export function dismissEps(keys: string[]): void { const s = dismissed(); for (const k of keys) { s.delete(k); s.add(k); } writeDismissed(s); }
/** Undo: the keys given back. */
export function undismissEps(keys: string[]): void { const s = dismissed(); for (const k of keys) s.delete(k); writeDismissed(s); }

/** «+3»: the count on a card, and what it says in words. */
export const newBadge = (n: number): { text: string; label: string } => ({ text: `+${localDigits(n)}`, label: t('cwNewSince', { n: localDigits(n) }) });

/** The time until an episode airs, «2 d 4 h» (Arabic counts its nouns). */
export function untilText(secs: number): string {
  if (secs <= 0) return t('animeAiredNow');
  const d = Math.floor(secs / 86400), hh = Math.floor((secs % 86400) / 3600), m = Math.max(1, Math.floor((secs % 3600) / 60));
  if (getLang() === 'ar') return d ? `${countDays(d)}${hh ? ` و${countHours(hh)}` : ''}` : hh ? `${countHours(hh)}${m ? ` و${countMinutes(m)}` : ''}` : countMinutes(m);
  return d ? (hh ? t('untilDays', { d, h: hh }) : t('untilDaysOnly', { d })) : hh ? t('untilHours', { h: hh, m }) : t('untilMinutes', { m });
}

/** After the episode (season, episode) of a series: the next one — out (`aired`), or coming on a known day (`soon`). */
export function nextOf(m: Pick<TvMeta, 'videos'>, season: number, episode: number, now = Date.now()): { v: TvEpisode; aired: boolean } | null {
  const vs = (m.videos ?? []).filter((v) => v.season > 0); const i = season > 0 ? vs.findIndex((v) => v.season === season && v.episode === episode) : -1;
  const v = season > 0 ? (i >= 0 ? vs[i + 1] : undefined) : vs[0]; if (!v) return null;
  const r = released(v); if (!v.released || !Number.isFinite(r) || r <= now) return { v, aired: true };
  return { v, aired: false };
}
/** A card taken off at `removedAt` comes back when the next episode came out after that (a known day only). */
export const resurfaces = (next: { v: { released?: string }; aired: boolean } | null, removedAt: number): boolean => { if (!next?.aired) return false; const r = released(next.v); return Number.isFinite(r) && r > removedAt; };
/** The anime twin: the next episode out (by the list) and the last one aired — reckoned a week before the next
 *  airing — after the card was taken off. */
export const animeResurfaces = (a: { progress: number; next?: { episode: number; airingAt: number } }, removedAt: number): boolean => !!a.next && a.next.episode - 1 > a.progress && (a.next.airingAt - 7 * 86400) * 1000 > removedAt;
