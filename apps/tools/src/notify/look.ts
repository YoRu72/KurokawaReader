// What a phone looks for while the app is closed (KtUpdateJob.java). The page writes down what to look after — names,
// numbers and addresses; no sign-in, nothing of a profile with a PIN, no work that may not be told of —, Android starts the
// check when it sees fit, and what was found and told there is taken over here, so nothing is told twice. New chapters are
// handed over and taken back in full (manga/phoneRun.ts): there the phone does the same work as the page's own check.
import { activeId, activeProfile } from '../library/profiles';
import type { LogRow } from '../manga/updates';
import type { PhoneSide } from '../manga/phoneRun';
import { ktPlugin, listen } from '../native';
import { getSettings, onSettingsChange } from '../settings';
import { notePrefs, onNotePrefs, teller } from './notify';
import { idOf, nextAt, whereTo, type Item, type Note } from './rules';

/** One work. `no` its number at the site asked; `s`, `e` the newest episode known; `top` the highest chapter known. */
interface Work { id: string; key: string; title: string; open: string; pic?: string }
interface Show extends Work { no: number | string; s: number; e: number; since: number; eps: boolean; seasons: boolean; next?: number; asked?: number }
/** A followed channel or list: its page, what is known of it (the newest first), its parts. */
interface Page { id: string; url: string; title: string; known: string[]; tab?: string; tabs?: string[]; every: number; wifi?: true; asked?: number }
interface Where { net: 'any' | 'free' | 'wifi'; charging: boolean; battery: boolean }
/** `every`: minutes between two looks. */
export interface Watch extends Where { profile: string; every: number; anime: Show[]; series: Show[]; /** All of them have one notice: its name, key and page. */ videos?: Work & { every: number; net: Where['net']; list: Page[] } }
export interface LookState { /** When the phone looked last by itself. */ last?: number; /** Whether it can ask the manga sources without the app's window. */ manga?: boolean; /** The same of new chapters, and when they are due there next. */ chapters?: { runs?: boolean; last?: number; next?: number } }
interface Found { id: string; kind: 'episodes' | 'chapters' | 'videos'; /** The follow it belongs to. */ f?: string; key: string; at: number; title: string; open: string; pic?: string; items: { k: string; n: number; s?: number; t?: string; url?: string; src?: string; name?: string; lang?: string; group?: string; date?: number }[] }
interface Phone { lookPlan(o: { watch?: Watch }): Promise<void>; lookTake(): Promise<{ found?: Found[] } & LookState>; lookState(): Promise<LookState>; addListener?(ev: string, f: (d: unknown) => void): unknown }
const phone = (): (Phone & PhoneSide) | null => ktPlugin() as unknown as (Phone & PhoneSide) | null;

const HOURS4 = 240, SHOWS = 150, PAGES = 60;
/** The newest of the episodes known, from their «season:episode». */
export function newest(known: readonly string[]): [number, number] { let s = 0, e = 0; for (const k of known) { const [a, b] = k.split(':').map(Number); if (a > s || (a === s && b > e)) { s = a; e = b; } } return [s, e]; }

export async function watchOf(): Promise<Watch | null> {
  const p = notePrefs(), me = activeId(), on = (x: string): boolean => getSettings().addons.includes(x); if (!p.closed || activeProfile()?.pin) return null; const anime: Show[] = [], series: Show[] = [];
  if (!p.off.includes('episodes') && (on('anime') || on('tv'))) {
    const [A, E] = await Promise.all([import('../tv/alerts'), import('../check/episodes')]), b = E.book(), adult = !!getSettings().animeAdult;
    // (One told only once its subtitles are out is for the app: the phone cannot look for those. And a first look only learns what is there. One not checked here yet may be for adults.)
    for (const a of A.alerts()) {
      const k = b[`${me}/${a.kind === 'anime' ? 'a' : 's'}:${a.id}`]; if (a.ready || !a.known || !on(a.kind === 'anime' ? 'anime' : 'tv') || (!adult && (k ? k.a : a.kind === 'anime'))) continue; if (a.kind === 'anime' ? !/^\d+$/.test(a.id) : !/^tt\d+$/.test(a.id)) continue;
      const [s, e] = newest(a.known), key = `${a.kind}:${a.id}`; (a.kind === 'anime' ? anime : series).push({ id: idOf('episodes', me, key), key, no: a.kind === 'anime' ? Number(a.id) : a.id, title: a.name, open: A.pageOf(a), ...(a.poster?.startsWith('https://') ? { pic: a.poster } : {}), s: a.kind === 'anime' ? 1 : s, e, since: a.at ?? 0, eps: a.episodes !== false, seasons: a.seasons !== false, ...(k?.next ? { next: k.next } : {}), ...(k ? { asked: k.at } : {}) });
    }
  }
  const videos = on('video') && !p.off.includes('videos') ? await videosOf(me).catch(() => undefined) : undefined;
  if (!anime.length && !series.length && !videos) return null; const shows = anime.length + series.length > 0;
  return { profile: me, every: shows ? HOURS4 : Math.max(HOURS4, videos!.every), net: shows ? 'any' : videos!.net, charging: false, battery: true, anime: anime.slice(0, SHOWS), series: series.slice(0, SHOWS), ...(videos ? { videos } : {}) };
}
/** The followed channels and lists that were looked at once. (Only what is on top of them is asked for, so a list that grows at its end is for the app.) */
async function videosOf(me: string): Promise<Watch['videos']> {
  const [F, C, { t }] = await Promise.all([import('../video/follow'), import('../video/followCheck'), import('../i18n')]); const list = F.follows().filter((f) => f.lastAt && f.seen.length).map((f): Page => {
    const at = F.pageOf(f); return { id: f.id, url: at.url, title: f.title, known: F.knownOf(f), ...(at.tab ? { tab: at.tab } : {}), ...(f.tabs ? { tabs: f.tabs } : {}), every: Math.max(HOURS4, f.every * 60), ...(f.wifi ? { wifi: true as const } : {}), asked: Math.max(f.lastAt ?? 0, f.triedAt ?? 0) };
  }).slice(0, PAGES); if (!list.length) return undefined;
  return { id: idOf('videos', me, C.KEY), key: C.KEY, title: t('ntVideos'), open: C.PAGE, every: Math.min(...list.map((x) => x.every)), net: list.every((x) => x.wifi) ? 'wifi' : 'any', list };
}
/* ---------- handed over ---------- */
let was = '', timer = 0;
async function hand(): Promise<void> { const p = phone(); if (!p) return; const w = await watchOf(), now = JSON.stringify(w); if (now === was) return; was = now; await p.lookPlan(w ? { watch: w } : {}); }
/** The phone looks after the library by itself: he allows it, nobody needs a PIN for it, and it can ask the sources with no window open. */
let here: boolean | undefined; const manga = (): boolean => getSettings().addons.includes('manga'), chapters = async (): Promise<boolean> => (here ??= !!(await lookState()).manga) && notePrefs().closed && !activeProfile()?.pin;
const side = async (f: (R: typeof import('../manga/phoneRun'), p: PhoneSide) => Promise<void>): Promise<void> => { const p = phone(); if (p?.lookRound && manga()) await f(await import('../manga/phoneRun'), p).catch((e) => console.warn('look', e)); };
const back = (): Promise<void> => side(async (R, p) => { here = undefined; await R.takeOver(p, await chapters(), found); });
/** (The section taken off: nothing of it is looked after.) */
const left = async (): Promise<void> => { if (manga()) await side(async (R, p) => R.handOver(p, await chapters())); else await phone()?.lookChapters?.({}).catch(() => undefined); };
export function startLook(): void {
  const now = (): void => { clearTimeout(timer); void hand().catch((e) => console.warn('look', e)); }; const soon = (ms: number): void => { clearTimeout(timer); timer = window.setTimeout(now, ms); };
  // (When the app is left, with what it knows by then; and a while after its start, should it be ended before that. The
  // chapters only when it is left: it is the whole library.)
  document.addEventListener('visibilitychange', () => { if (document.hidden) { now(); void left(); } else void back(); }); onNotePrefs(() => { soon(500); void side(async (R, p) => { if (!(await chapters())) await R.takeBack(p); }); }); onSettingsChange(() => soon(5000)); soon(45_000);
  // (Not among the first things of a start. What may be seen has changed: what it was given then is not looked after any more.)
  setTimeout(() => { void back(); const p = phone(); if (p?.lookRound && p.addListener) void listen(p as Parameters<typeof listen>[0], 'lookDone', () => void back()).catch(() => undefined); if (manga()) void import('../manga/policy').then((P) => P.onPolicyChange(() => void side((R, x) => R.takeBack(x)))).catch(() => undefined); }, 4000);
}
export const lookState = async (): Promise<LookState> => { const s = (await phone()?.lookState().catch(() => null)) ?? {}, last = Math.max(s.last ?? 0, s.chapters?.last ?? 0); return { ...s, ...(last ? { last } : {}) }; };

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
