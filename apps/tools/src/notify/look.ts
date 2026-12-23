// What a phone looks for while the app is closed (KtUpdateJob.java). The page writes down what to look after — names,
// numbers and addresses; no sign-in, nothing of a profile with a PIN, no work that may not be told of —, Android starts the
// check when it sees fit, and what was found and told there is taken over here, so nothing is told twice.
import { activeId, activeProfile } from '../library/profiles';
import type { LogRow } from '../manga/updates';
import { ktPlugin } from '../native';
import { getSettings, onSettingsChange } from '../settings';
import { notePrefs, onNotePrefs, teller } from './notify';
import { idOf, nextAt, whereTo, type Item, type Note } from './rules';

/** One work. `no` its number at the site asked; `s`, `e` the newest episode known; `top` the highest chapter known. */
interface Work { id: string; key: string; title: string; open: string; pic?: string }
interface Show extends Work { no: number | string; s: number; e: number; since: number; eps: boolean; seasons: boolean; next?: number; asked?: number }
interface Manga extends Work { src: string; url: string; top: number; lang?: string }
/** A followed channel or list: its page, what is known of it (the newest first), its parts. */
interface Page { id: string; url: string; title: string; known: string[]; tab?: string; tabs?: string[]; every: number; wifi?: true; asked?: number }
interface Where { net: 'any' | 'free' | 'wifi'; charging: boolean; battery: boolean }
/** `every`: minutes between two looks; the manga part has hours and wishes of its own. */
export interface Watch extends Where { profile: string; every: number; anime: Show[]; series: Show[]; manga?: { works: Manga[]; every: number; adult: boolean } & Where; /** All of them have one notice: its name, key and page. */ videos?: Work & { every: number; net: Where['net']; list: Page[] } }
export interface LookState { /** When the phone looked last by itself. */ last?: number; /** Whether it can ask the manga sources without the app's window. */ manga?: boolean }
interface Found { id: string; kind: 'episodes' | 'chapters' | 'videos'; /** The follow it belongs to. */ f?: string; key: string; at: number; title: string; open: string; pic?: string; items: { k: string; n: number; s?: number; t?: string; url?: string; src?: string; name?: string; lang?: string; group?: string; date?: number }[] }
interface Phone { lookPlan(o: { watch?: Watch }): Promise<void>; lookTake(): Promise<{ found?: Found[] } & LookState>; lookState(): Promise<LookState> }
const phone = (): Phone | null => ktPlugin() as unknown as Phone | null;

const HOURS4 = 240, SHOWS = 150, MANGA = 400, PAGES = 60, KNOWN = 150;
/** The newest of the episodes known, from their «season:episode». */
export function newest(known: readonly string[]): [number, number] { let s = 0, e = 0; for (const k of known) { const [a, b] = k.split(':').map(Number); if (a > s || (a === s && b > e)) { s = a; e = b; } } return [s, e]; }

export async function watchOf(): Promise<Watch | null> {
  const p = notePrefs(), me = activeId(), on = (x: string): boolean => getSettings().addons.includes(x); if (!p.closed || activeProfile()?.pin) return null; const anime: Show[] = [], series: Show[] = []; let manga: Watch['manga'];
  if (!p.off.includes('episodes') && (on('anime') || on('tv'))) {
    const [A, E] = await Promise.all([import('../tv/alerts'), import('../check/episodes')]), b = E.book(), adult = !!getSettings().animeAdult;
    // (One told only once its subtitles are out is for the app: the phone cannot look for those. And a first look only learns what is there. One not checked here yet may be for adults.)
    for (const a of A.alerts()) {
      const k = b[`${me}/${a.kind === 'anime' ? 'a' : 's'}:${a.id}`]; if (a.ready || !a.known || !on(a.kind === 'anime' ? 'anime' : 'tv') || (!adult && (k ? k.a : a.kind === 'anime'))) continue; if (a.kind === 'anime' ? !/^\d+$/.test(a.id) : !/^tt\d+$/.test(a.id)) continue;
      const [s, e] = newest(a.known), key = `${a.kind}:${a.id}`; (a.kind === 'anime' ? anime : series).push({ id: idOf('episodes', me, key), key, no: a.kind === 'anime' ? Number(a.id) : a.id, title: a.name, open: A.pageOf(a), ...(a.poster?.startsWith('https://') ? { pic: a.poster } : {}), s: a.kind === 'anime' ? 1 : s, e, since: a.at ?? 0, eps: a.episodes !== false, seasons: a.seasons !== false, ...(k?.next ? { next: k.next } : {}), ...(k ? { asked: k.at } : {}) });
    }
  }
  if (on('manga')) manga = await mangaOf(me).catch(() => undefined); const videos = on('video') && !p.off.includes('videos') ? await videosOf(me).catch(() => undefined) : undefined;
  if (!anime.length && !series.length && !manga?.works.length && !videos) return null; const shows = anime.length + series.length > 0; if (!manga?.works.length) manga = undefined;
  return { profile: me, every: shows ? HOURS4 : Math.max(HOURS4, Math.min(manga ? manga.every * 60 : Infinity, videos?.every ?? Infinity)), ...(shows || (manga && videos) ? { net: 'any' as const, charging: false, battery: true } : manga ? { net: manga.net, charging: manga.charging, battery: manga.battery } : { net: videos!.net, charging: false, battery: true }), anime: anime.slice(0, SHOWS), series: series.slice(0, SHOWS), ...(manga ? { manga } : {}), ...(videos ? { videos } : {}) };
}
/** The followed channels and lists that were looked at once. (Only what is on top of them is asked for, so a list that grows at its end is for the app.) */
async function videosOf(me: string): Promise<Watch['videos']> {
  const [F, C, { t }] = await Promise.all([import('../video/follow'), import('../video/followCheck'), import('../i18n')]); const list = F.follows().filter((f) => f.lastAt && f.seen.length).map((f): Page => {
    const at = F.pageOf(f); return { id: f.id, url: at.url, title: f.title, known: f.seen.slice(0, KNOWN), ...(at.tab ? { tab: at.tab } : {}), ...(f.tabs ? { tabs: f.tabs } : {}), every: Math.max(HOURS4, f.every * 60), ...(f.wifi ? { wifi: true as const } : {}), asked: Math.max(f.lastAt ?? 0, f.triedAt ?? 0) };
  }).slice(0, PAGES); if (!list.length) return undefined;
  return { id: idOf('videos', me, C.KEY), key: C.KEY, title: t('ntVideos'), open: C.PAGE, every: Math.min(...list.map((x) => x.every)), net: list.every((x) => x.wifi) ? 'wifi' : 'any', list };
}
/** The works of the library that its own check looks after, each at the source that had its newest chapter. */
async function mangaOf(me: string): Promise<Watch['manga']> {
  const [B, U, L, K, G, P, T, C, V] = await Promise.all([import('../manga/bell'), import('../manga/updates'), import('../manga/library'), import('../manga/known'), import('../manga/gate'), import('../manga/policy'), import('../manga/titles'), import('../manga/upcoming'), import('../views/manga/libraryUi')]);
  const p = U.updatePrefs.get(); if (!p.notify || !p.every) return undefined; const infos = await K.infos(), works: Manga[] = [];
  for (const e of L.libraryPort.all()) {
    const w = e.work, i = infos.get(e.work.key) ?? infos.get(K.infoKey(e.work.key)); if (!i?.checkedAt || i.top === undefined || !G.mayKeep(w, 'notify') || !C.inCategories(e.category, p.cats) || (p.unread && i.unread)) continue; const bell = B.bellOf(i); if (bell === 'none') continue;
    // (Only official ones: the phone can tell at the publisher's own site, and nowhere else.)
    const at = w.sourceRefs.filter((r) => i.from?.[r.sourceId] && !i.from[r.sourceId].fails && (bell !== 'official' || i.from[r.sourceId].p)).sort((a, b) => (i.from![b.sourceId].top ?? 0) - (i.from![a.sourceId].top ?? 0) || (i.from![a.sourceId].lag ?? 0) - (i.from![b.sourceId].lag ?? 0))[0]; if (!at) continue;
    const pic = P.coverOf({ ...w, mine: true }, 'notify') === 'show' && /^https:\/\//.test(w.cover ?? '') ? w.cover : undefined; works.push({ id: idOf('chapters', me, w.key), key: w.key, title: T.shownTitle(w, V.titleHow()), open: `/manga/work/${encodeURIComponent(w.key)}`, ...(pic ? { pic } : {}), src: at.sourceId, url: at.url, top: bell === 'official' ? i.from![at.sourceId].top ?? i.top : i.top, ...((i.lang ?? e.lang) ? { lang: i.lang ?? e.lang } : {}) });
  }
  // (More than a phone may ask for by itself: those read last.)
  const last = new Map(L.libraryPort.all().map((e) => [e.work.key, e.last?.at ?? 0])); works.sort((a, b) => (last.get(b.key) ?? 0) - (last.get(a.key) ?? 0));
  return { works: works.slice(0, MANGA), every: p.every, adult: P.adultOn(), net: p.wifi ? 'wifi' : p.unmetered ? 'free' : 'any', charging: p.charging, battery: p.battery };
}

/* ---------- handed over ---------- */
let was = '', timer = 0;
async function hand(): Promise<void> { const p = phone(); if (!p) return; const w = await watchOf(), now = JSON.stringify(w); if (now === was) return; was = now; await p.lookPlan(w ? { watch: w } : {}); }
export function startLook(): void {
  const now = (): void => { clearTimeout(timer); void hand().catch((e) => console.warn('look', e)); }; const soon = (ms: number): void => { clearTimeout(timer); timer = window.setTimeout(now, ms); };
  // (When the app is left, with what it knows by then; and a while after its start, should it be ended before that.)
  document.addEventListener('visibilitychange', () => { if (document.hidden) now(); }); onNotePrefs(() => soon(500)); onSettingsChange(() => soon(5000)); soon(45_000);
}
export const lookState = async (): Promise<LookState> => (await phone()?.lookState().catch(() => null)) ?? {};

/* ---------- taken over ---------- */
export function noteOfFound(f: Found): Note {
  if (f.kind === 'videos') return { kind: 'videos', key: f.key, title: f.title, open: f.open, ...(f.pic ? { pic: f.pic } : {}), items: f.items as unknown as Item[], acts: [{ id: 'download' }, { id: 'later' }] };
  const row = (x: Found['items'][number]): LogRow => ({ w: f.key, k: x.k, n: x.n, l: x.lang ?? '', s: x.src ?? '', u: x.url ?? '', f: f.at, ...(x.name ? { t: x.name } : {}), ...(x.group ? { g: [x.group] } : {}), ...(x.date ? { at: x.date } : {}) });
  const items = f.items.map((x): Item => ({ k: x.k, n: x.n, ...(x.s !== undefined ? { s: x.s } : {}), ...(x.t ? { t: x.t } : {}), ...(f.kind === 'chapters' ? { d: row(x) } : {}) }));
  return { kind: f.kind, key: f.key, title: f.title, open: f.open, ...(f.pic ? { pic: f.pic } : {}), items, acts: f.kind === 'chapters' ? [{ id: 'read' }, { id: 'markRead' }, { id: 'download' }, { id: 'later' }] : [{ id: 'play' }, ...(f.key.startsWith('anime:') ? [{ id: 'download' as const }] : []), { id: 'later' }] };
}
let taking: Promise<void> | null = null;
/** What the phone found since: written down as told there. (The checks of the page find it again, and say nothing more.) */
/** New videos: into their follows' lists, and one notice for all of them. */
async function videos(l: Found[]): Promise<Found[]> {
  if (!l.length) return []; const C = await import('../video/followCheck'), got = C.fromPhone(l.map((f) => ({ f: f.f, at: f.at, items: f.items as unknown as { url: string; title?: string }[] }))).filter((x) => !x.auto); if (!got.length) return [];
  const n = await C.noteOf(got); return [{ ...l[l.length - 1], key: n.key, title: n.title, open: n.open, ...(n.pic ? { pic: n.pic } : {}), items: (n.items ?? []) as unknown as Found['items'] }];
}
export function found(): Promise<void> {
  return (taking ??= (async () => {
    const r = await phone()?.lookTake().catch(() => null), all = (r?.found ?? []).filter((f) => f && Array.isArray(f.items) && f.items.length && typeof f.title === 'string'), l = [...all.filter((f) => f.kind === 'episodes' || f.kind === 'chapters'), ...await videos(all.filter((f) => f.kind === 'videos'))]; if (!l.length) return; const p = notePrefs(), me = activeId();
    // (Of another profile, or no longer to be told of: left alone.)
    await teller().learned(l.filter((f) => f.id === idOf(f.kind, me, f.key)).map((f) => { const to = whereTo(f.kind, { front: false, busy: false, looking: false, access: true }, p); return { n: noteOfFound(f), at: f.at, sys: to === 'system', ...(to === 'wait' ? { until: nextAt(p.digest.at, f.at) } : {}) }; }));
  })().finally(() => { taking = null; }));
}
