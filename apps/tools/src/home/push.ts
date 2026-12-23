// The «Continue» tile kept up to date (Settings › «Continue watching outside the app»; on by default): what was left
// half-way, the next episodes and what is out today, handed to the system a moment after the start and as the app is
// left. Nothing is asked of the network for it, except once in six hours for series with a widget on the home screen.
import { t, localDigits, countMinutes } from '../i18n';
import { getSettings } from '../settings';
import { nativePlatform } from '../native';
import { history, getPrefs } from '../player/prefs';
import { cwEntries, type Seen } from '../library/continueWatching';
import { framesFor } from '../library/cwFrames';
import { activeProfile } from '../library/profiles';
import { epLabel } from '../views/epLabel';
import { tileItems, todayOnly, playLink, TODAY_LINK, DL_LINK, type TileItem, type TileToday } from './tile';

type Phone = { homeState?(o: { json: string }): Promise<{ widgets: number }> };
type Desk = { os?: string; jumpList?(o: { groups: { title: string; items: { title: string; sub?: string; link: string }[] }[] }): Promise<unknown> };
const TV_KEY = 'kt.tmp.homeTv'; const TV_EVERY = 6 * 3600e3;
interface TvKept { who: string; at: number; next: TileItem[]; days: TileToday[] }
const showOf = (m: Seen): string => (m.anilistId ? `anime:${m.anilistId}` : `${m.season === undefined ? 'film' : 'tv'}:${m.imdbId}`);
const label = (show: string, season?: number, episode?: number): string => epLabel({ kind: show.startsWith('tv:') ? 'tv' : 'anime', season, episode });
const clock = (at: number): string => localDigits(new Date(at).toLocaleTimeString(document.documentElement.lang || undefined, { hour: 'numeric', minute: '2-digit' }));

/** Half watched, from the player's memory; and the next ones: a file here first, then the anime list as it was last read. */
async function gather(): Promise<{ part: TileItem[]; next: TileItem[]; today: TileToday[] }> {
  const es = cwEntries(history(), { watchedPct: getPrefs().watchedAt || 90 }); const half = es.filter((x) => x.kind === 'part').map((x) => x.m); const pics = await framesFor(half.map((m) => m.key));
  const part = half.map((m): TileItem => ({ show: showOf(m), season: m.season, episode: m.episode, title: m.show ?? '', sub: [label(showOf(m), m.season, m.episode), t('timeLeft', { t: countMinutes(Math.max(1, Math.round((m.duration - m.pos) / 60))) })].filter(Boolean).join(' · '), pic: pics.get(m.key) ?? m.cover, pct: Math.round((m.pos / m.duration) * 100) }));
  const next: TileItem[] = []; const today: TileToday[] = []; const done = es.filter((x) => x.kind === 'next').map((x) => x.m); const now = Date.now() / 1000;
  const [{ onDevice }, L, al, { titleOf }] = await Promise.all([import('../local/onDevice'), import('../anime/listCache'), import('../anilist'), import('../views/anime')]); await L.ready().catch(() => undefined);
  const dev = await onDevice({ quick: true }).catch(() => []); const list = al.linked() ? L.cached<import('../anilist').Anime[]>(`list:${al.user()?.id ?? 0}:cont`)?.v ?? [] : [];
  for (const m of done) {
    const show = showOf(m); const here = dev.filter((e) => e.show === show && !e.watched && (m.anilistId ? (e.episode ?? 0) > (m.episode ?? 0) : (e.season ?? 1) > (m.season ?? 1) || ((e.season ?? 1) === (m.season ?? 1) && (e.episode ?? 0) > (m.episode ?? 0)))).sort((a, b) => (a.season ?? 1) - (b.season ?? 1) || (a.episode ?? 0) - (b.episode ?? 0))[0];
    if (here) { next.push({ show, season: here.season, episode: here.episode, title: m.show ?? here.title, sub: label(show, here.season, here.episode), pic: m.cover ?? here.cover }); continue; }
    const a = list.find((x) => x.id === m.anilistId); const n = Math.max(a?.entry?.progress ?? 0, m.episode ?? 0) + 1; if (a && n <= (a.nextAiring ? a.nextAiring.episode - (a.nextAiring.airingAt > now ? 1 : 0) : a.episodes ?? 0)) next.push({ show, episode: n, title: titleOf(a), sub: label(show, undefined, n), pic: a.banner ?? a.cover });
  }
  for (const a of list) if (a.nextAiring && (a.entry?.status === 'CURRENT' || a.entry?.status === 'REPEATING')) today.push({ show: `anime:${a.id}`, episode: a.nextAiring.episode, title: titleOf(a), at: a.nextAiring.airingAt * 1000, time: clock(a.nextAiring.airingAt * 1000) });
  return { part, next, today };
}
const tvKept = (): TvKept | null => { try { const k = JSON.parse(localStorage.getItem(TV_KEY) ?? 'null') as TvKept | null; return k?.who === activeProfile().id ? k : null; } catch { return null; } };
async function askTv(): Promise<void> {
  const [cm, lib, more] = await Promise.all([import('../tv/cinemeta'), import('../tv/library'), import('../library/cwMore')]); const next: TileItem[] = []; const days: TileToday[] = [];
  const ids = [...new Set([...history().filter((m) => m.imdbId && !m.anilistId && m.season !== undefined).map((m) => m.imdbId!), ...lib.watchingIds()])].slice(0, 10);
  await Promise.all(ids.map(async (id) => { try {
    const x = await cm.meta('series', id); const m = history().find((y) => y.imdbId === id && y.season !== undefined); const ls = m ? { season: m.season!, episode: m.episode ?? 0 } : lib.lastSeen(x); const nx = ls ? more.nextOf(x, ls.season, ls.episode) : null; const show = `tv:${id}`;
    if (nx?.aired) next.push({ show, season: nx.v.season, episode: nx.v.episode, title: x.name, sub: label(show, nx.v.season, nx.v.episode), pic: nx.v.thumbnail ?? x.background ?? x.poster });
    for (const v of x.videos ?? []) { const at = Date.parse(v.released ?? ''); if (Math.abs(at - Date.now()) < 2 * 864e5) days.push({ show, season: v.season, episode: v.episode, title: x.name, at, time: clock(at) }); }
  } catch { /* another time */ } }));
  try { localStorage.setItem(TV_KEY, JSON.stringify({ who: activeProfile().id, at: Date.now(), next, days } satisfies TvKept)); } catch { /* full */ }
}

/** A theme colour as «#rrggbb» (tokens may be mixes: read back from a painted dot). */
function hex(token: string): string { const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d', { willReadFrequently: true })!; const e = document.createElement('i'); e.style.color = `var(${token})`; document.body.append(e); x.fillStyle = getComputedStyle(e).color; e.remove(); x.fillRect(0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data; return `#${[d[0], d[1], d[2]].map((n) => n.toString(16).padStart(2, '0')).join('')}`; }

/** Nothing of a profile behind a PIN is said where no PIN is asked. */
export const tileOn = (): boolean => getSettings().homeTile !== false && !activeProfile().pin;

let sent = ''; let at = 0; let busy = false;
export async function pushTile(): Promise<void> {
  const s = getSettings(); if (busy || s.incognito) return; busy = true;
  try {
    const phone = nativePlatform() === 'android' ? ((await import('../native')).ktPlugin() as unknown as Phone | null) : null; const desk = window.kurokawaTools as unknown as Desk | undefined; if (!phone?.homeState && !(desk?.jumpList && /^win/.test(desk.os ?? ''))) return;
    const on = tileOn(); const g = on ? await gather() : { part: [], next: [], today: [] }; const kept = on ? tvKept() : null; const has = s.addons;
    // (A next episode kept from hours ago and watched since: the player's memory says so.)
    const late = (kept?.next ?? []).filter((x) => !history().some((m) => m.imdbId === x.show.slice(3) && m.season === x.season && m.episode === x.episode && (m.watched || m.pos > 60)));
    const items = tileItems(g.part, [...g.next, ...late]); const today = todayOnly([...g.today, ...(kept?.days ?? [])]); const cal = has.includes('anime') || has.includes('tv');
    if (phone?.homeState) {
      const json = JSON.stringify(on ? { rtl: document.documentElement.dir === 'rtl', colors: { bg: hex('--md-surface-container'), fg: hex('--md-on-surface'), dim: hex('--md-on-surface-variant'), accent: hex('--md-primary') },
        words: { cont: t('continueWatching'), today: t('hmToday'), downloads: t('navDownloads'), empty: t('hmEmpty'), pause: t('pauseAll'), resume: t('resumeAll'), paused: t('hmPaused') }, links: { today: cal ? TODAY_LINK : '', downloads: DL_LINK },
        items: items.map((x) => ({ t: x.title, s: x.sub, u: playLink(x), p: x.pic ?? '', pct: x.pct ?? 0 })), today: today.map((x) => ({ t: x.title, s: [label(x.show, x.season, x.episode), x.time].join(' · '), u: playLink(x) })) } : { off: true });
      const r = json === sent ? null : await phone.homeState({ json }).catch(() => null); if (r) sent = json;
      if (r?.widgets && has.includes('tv') && (!kept || Date.now() - kept.at > TV_EVERY) && navigator.onLine) { await askTv(); busy = false; await pushTile(); }
    } else if (desk?.jumpList && /^win/.test(desk.os ?? '')) {
      const groups = on ? [{ title: t('continueWatching'), items: items.slice(0, 5).map((x) => ({ title: x.title, sub: x.sub, link: playLink(x) })) }, { title: '', items: [...(cal ? [{ title: t('hmToday'), link: TODAY_LINK }] : []), { title: t('navDownloads'), link: DL_LINK }] }] : [];
      const json = JSON.stringify(groups); if (json !== sent) { await desk.jumpList({ groups }).then(() => { sent = json; }).catch(() => undefined); }
    }
  } finally { busy = false; }
}
export function startTile(): void {
  window.setTimeout(() => void pushTile().catch(() => undefined), 6000);
  const leave = (): void => { if (Date.now() - at < 5000) return; at = Date.now(); void pushTile().catch(() => undefined); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') leave(); }); if (nativePlatform() !== 'android') window.addEventListener('blur', leave);
}
