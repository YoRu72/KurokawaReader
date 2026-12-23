// «Ready in my language» (an alert's third choice, tv/alerts.ts): the notice of a new episode is held until subtitles in
// the reader's own language are found for it by the installed subtitle sources, and told then — not before. Looked for
// with the hourly check, each episode again after three hours at the soonest, and let go after two months. Pure but for
// `findSubs` (tests/newideas.cjs).
import { pk } from '../library/profiles';
import type { AlertRec } from './alerts';
import type { AlertEp } from './extras';

export interface Held { id: string; key: string; label: string; season: number; episode: number; at: number; /** last looked */ tried: number }
const KEY = (): string => pk('kt.tv.alertsHeld'); const AGAIN = 3 * 3600e3; const GONE = 60 * 864e5; const MAX_LOOKS = 6;
export const held = (): Held[] => { try { const j = JSON.parse(localStorage.getItem(KEY()) ?? '[]') as Held[]; return Array.isArray(j) ? j.filter((x) => x && typeof x.key === 'string') : []; } catch { return []; } };
const write = (l: Held[]): void => { try { localStorage.setItem(KEY(), JSON.stringify(l.slice(-200))); } catch { /* full */ } };
/** The episodes of a held notice, kept (each once). */
export function hold(a: Pick<AlertRec, 'id'>, eps: AlertEp[], now = Date.now()): void {
  const l = held(); for (const e of eps) { const [s, n] = e.key.split(':').map(Number); if (Number.isFinite(s) && Number.isFinite(n) && !l.some((x) => x.id === a.id && x.key === e.key)) l.push({ id: a.id, key: e.key, label: e.label, season: s, episode: n, at: now, tried: 0 }); } write(l);
}
/** Whether an answer of the sources holds this episode's subtitles in `lang`: its own file, whole, confidently its. */
export const readyIn = (cands: { r: { language?: string; title: string; partial?: boolean; forced?: boolean; episode?: number }; pack: boolean; score: number }[], lang: string, episode: number, langOf: (title: string) => string | undefined, epOf: (title: string) => number | undefined, floor = 120): boolean =>
  cands.some((x) => !x.pack && !x.r.partial && !x.r.forced && x.score >= floor && (x.r.language ?? langOf(x.r.title))?.split('-')[0] === lang && (x.r.episode ?? epOf(x.r.title)) === episode);

/** Looks for the held episodes' subtitles, the newest first, and tells those that are ready — one notice a title. */
export async function checkHeld(recs: AlertRec[], find: (a: AlertRec, h: Held) => Promise<boolean | null>, say: (a: AlertRec, eps: Held[]) => Promise<void> | void, now = Date.now()): Promise<number> {
  // (An alert removed, or its choice turned off: nothing is held for it any more.)
  let l = held().filter((x) => now - x.at < GONE && recs.some((a) => a.id === x.id && a.ready)); let looks = 0; const ready = new Map<string, Held[]>();
  for (const x of [...l].sort((a, b) => b.at - a.at || b.episode - a.episode)) {
    if (now - x.tried < AGAIN || looks >= MAX_LOOKS) continue; looks++; const a = recs.find((r) => r.id === x.id)!; const got = await find(a, x).catch(() => null); if (got === null) { x.tried = now; continue; }
    x.tried = now; if (got) { ready.set(a.id, [...(ready.get(a.id) ?? []), x]); l = l.filter((y) => y !== x); }
  }
  // (What was held meanwhile by another check stays.)
  const had = new Set(l.map((x) => `${x.id}|${x.key}`)); const told = new Set([...ready.values()].flat().map((x) => `${x.id}|${x.key}`)); write([...l, ...held().filter((x) => !had.has(`${x.id}|${x.key}`) && !told.has(`${x.id}|${x.key}`) && recs.some((a) => a.id === x.id && a.ready) && now - x.at < GONE)]);
  for (const [id, eps] of ready) await say(recs.find((r) => r.id === id)!, eps.sort((a, b) => a.season - b.season || a.episode - b.episode));
  return ready.size;
}
/** The language the notice waits for: the first of the subtitle languages in Settings. */
export async function readyLang(): Promise<string> { const { getSettings } = await import('../settings'); return (getSettings().subLangs?.[0] ?? 'en').split('-')[0]; }
/** The installed sources asked for this episode; null when none could be asked. */
export async function findSubs(a: AlertRec, x: Held): Promise<boolean | null> {
  const S = await import('../subs/search'); const srcs = await S.subtitleSources(); if (!srcs.length) return null;
  const { networkAllows, AUTO_FLOOR } = await import('../subs/auto'); if (!(await networkAllows())) return null;
  const { lookup, enrich, bestCard } = await import('../subs/lookup'); const M = await import('../player/subMatch'); const lang = await readyLang(); const season = a.kind === 'anime' ? undefined : x.season;
  const card = bestCard(await lookup(a.kind === 'anime' ? `anilist:${a.id}` : a.id), a.name, { season, episode: x.episode }); if (!card) return null;
  const q = S.queryFor(await enrich(card), season, x.episode, [lang]); let bad = 0; const found = await S.searchSubtitles(q, (_s, res) => { if (res instanceof Error) bad++; }); if (!found.length && bad === srcs.length) return null;
  return readyIn(await S.rankForEpisode(found, { langs: [lang], episode: x.episode, season }), lang, x.episode, (n) => M.langOfName(n), (n) => M.subEpisode(`${n}.srt`).episode, AUTO_FLOOR);
}
/** Told: the episode is out, and its subtitles too. */
export async function sayReady(a: AlertRec, eps: Held[]): Promise<void> {
  const [{ noteOf }, { tell }, { t }, { langName }] = await Promise.all([import('./alerts'), import('../notify/notify'), import('../i18n'), import('../views/tvFeed')]); const lang = langName(await readyLang());
  await tell(await noteOf(a, eps, eps.length > 1 ? t('rdyMany', { n: eps.length, ep: eps[eps.length - 1].label, lang }) : t('rdyOne', { ep: eps[0].label, lang })));
}
