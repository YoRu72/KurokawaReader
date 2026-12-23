// Followed channels and playlists: each looked at now and then (yt-dlp's flat listing), its new videos either
// added on their own — the preferred quality, into the follow's folder — or counted and told; a download archive
// (what was already taken, by address) keeps a video from coming twice, however many follows list it.
//
// The rules that keep a follow honest (tests/videofollow.cjs):
// - the first look that answers only takes note of what is there — asked for by hand or not, a failed one before it or
//   not —: nothing from before the follow is ever downloaded; a part of a channel (Shorts, Live) seen for the first time too;
// - what is found and not taken — above «at most per look», or an add that failed — waits its turn, it is not forgotten;
// - in a list read only in part, or once kept only in part, what stands below the last known video is old;
// - what has not begun, or is live now, is not a new video yet: it comes when it is over, whole;
// - a look takes up to a minute and a half: only this follow's own findings are written afterwards, into the list as it
//   is by then. A follow added, changed or removed meanwhile stays so.
import { getSettings } from '../settings';
import { getEngine } from '../engine';
import { forgetPageInfo, pageInfo, videoEnabled, type ListEntry, type PageInfo } from './ytdlp';
import { videoKey } from './archiveKey';
import { t } from '../i18n';

/** A new video not taken yet. `at`: when it was found; `dur`: seconds. */
export interface Waiting { url: string; title?: string; id?: string; site?: string; item?: number; thumb?: string; dur?: number; date?: string; tab?: string; at?: number }
export interface Follow {
  id: string; url: string; title: string;
  /** Hours between looks. */
  every: number;
  /** The last look that answered, and the last one tried. */
  lastAt?: number; triedAt?: number;
  /** The videos known, by id (the first look only notes: nothing is downloaded from the past). */
  seen: string[];
  /** The parts of the page whose videos were noted once ('' for a page without parts), and whether `seen` holds every one of them. */
  seeded?: string[]; whole?: boolean;
  /** New ones not taken yet, the first found first. */
  wait?: Waiting[];
  /** Taken by itself when found; else told of, to be picked from. */
  auto: boolean; dir?: string;
  /** Which parts of a channel ('videos', 'shorts', 'live'); none said: all of them. */
  tabs?: string[];
  /** What to get (followOpts.ts), '' or none: as every video; its looks and downloads over Wi-Fi alone; its picture. */
  q?: string; wifi?: boolean; pic?: string;
  /** How many new ones at most per look (the rest wait). */
  max: number;
  newCount?: number; error?: string;
  /** Being looked at now (never kept). */
  checking?: boolean;
}
const KEY = 'kt.follows'; const ARCHIVE = 'kt.videoArchive';
const SEEN_MAX = 3000; const WAIT_MAX = 1000;
/** A channel's newest videos, per part: enough for any time between two looks, and one request instead of fifty. */
const WINDOW = 200;
const busy = new Set<string>();
const stored = (): Follow[] => { try { const a = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Follow[]; return Array.isArray(a) ? a : []; } catch { return []; } };
export const follows = (): Follow[] => stored().map((f) => ({ ...f, checking: busy.has(f.id) }));
const listeners = new Set<() => void>(); export const onFollowsChange = (f: () => void): (() => void) => { listeners.add(f); return () => listeners.delete(f); };
const told = (): void => listeners.forEach((f) => f());
/** The list kept; false when it could not be (the storage is full). */
export const saveFollows = (a: Follow[]): boolean => { let ok = true; try { localStorage.setItem(KEY, JSON.stringify(a.map((f) => { const { checking: _now, ...kept } = f; return kept; }))); } catch { ok = false; } told(); return ok; };
/** The download archive: every video added by a follow. */
export const archive = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(ARCHIVE) ?? '[]') as string[]); } catch { return new Set(); } };
export const remember = (keys: string[]): void => { const a = archive(); for (const k of keys) a.add(k); const list = [...a]; try { localStorage.setItem(ARCHIVE, JSON.stringify(list.slice(-5000))); } catch { /* none */ } };
export const archiveKey = (site: string | undefined, id: string | undefined, url: string): string => (site && id ? `${site.toLowerCase()}:${id}` : url);

export function newFollow(url: string, title = ''): Follow { return { id: Math.random().toString(36).slice(2, 10), url, title: title || url, every: 12, seen: [], auto: false, max: 5, wifi: true }; }
/** One follow's fields written into the list as it is now (null: it is not there any more). Another address is another page: begun anew. */
function write(id: string, patch: Partial<Follow>): Follow | null | false {
  const a = stored(); const f = a.find((x) => x.id === id); if (!f) return null;
  if (patch.url !== undefined && patch.url !== f.url) Object.assign(f, { seen: [], seeded: undefined, whole: undefined, wait: undefined, lastAt: undefined, triedAt: undefined, newCount: undefined, error: undefined });
  Object.assign(f, patch); return saveFollows(a) ? f : false;
}
/** (A part switched off is forgotten as seen: switched on again, what came meanwhile is only noted.) */
export const setFollow = (id: string, patch: Partial<Follow>): void => { const was = patch.tabs ? stored().find((f) => f.id === id)?.seeded : undefined; write(id, { ...patch, ...(was && !patch.seeded ? { seeded: was.filter((g) => !g || patch.tabs!.includes(g)) } : {}) }); };
export const addFollow = (f: Follow): void => { saveFollows([...stored().filter((x) => x.id !== f.id), f]); };
export const unfollow = (id: string): void => { saveFollows(stored().filter((f) => f.id !== id)); };
/** A removed follow put back in its place, the others left as they are now. */
export const refollow = (f: Follow, at: number): void => { const a = stored(); if (a.some((x) => x.id === f.id)) return; a.splice(Math.max(0, Math.min(at, a.length)), 0, f); saveFollows(a); };
/** When a follow is looked at next: never looked, in a minute; a look that failed is tried again in half an hour, not at once and for ever. */
export const dueAt = (f: Follow, now = Date.now()): number => Math.max(f.lastAt ? f.lastAt + f.every * 3600e3 : now, f.triedAt && f.triedAt > (f.lastAt ?? 0) ? f.triedAt + Math.min(f.every * 3600e3, 30 * 60000) : 0);

export const keyOf = (e: { id?: string; url: string; item?: number }): string => (e.id || e.url) + (e.id || !e.item ? '' : `#${e.item}`);
/** A channel's page: its lists have the newest first. (A playlist may have them last: read whole.) */
const channel = (url: string): boolean => /^https?:\/\/(www\.|m\.)?youtube\.com\/(@|channel\/|c\/|user\/)/i.test(url);
/** A YouTube channel's own address, and the part of it a link names. */
export function channelOf(url: string): { root: string; tab?: string } | null {
  const m = /^(https?:\/\/(?:www\.|m\.)?youtube\.com\/(?:@[^/?#]+|(?:channel|c|user)\/[^/?#]+))(?:\/(videos|shorts|streams|live|featured))?\/?(?:[?#].*)?$/i.exec(url); if (!m) return null;
  const tab = m[2]?.toLowerCase().replace('streams', 'live'); return { root: m[1], ...(tab && tab !== 'featured' ? { tab } : {}) };
}
/** The page a follow is looked at on: one part of a channel alone is asked for by its own address (one question, not three). */
export function pageOf(f: Pick<Follow, 'url' | 'tabs'>): { url: string; tab?: string } {
  const c = channelOf(f.url); const one = c && !c.tab && f.tabs?.length === 1 ? f.tabs[0] : undefined; return one ? { url: `${c!.root}/${one === 'live' ? 'streams' : one}`, tab: one } : { url: f.url };
}
/** The videos of an answer this follow is about: its parts, over and done. */
export const mineOf = (f: Pick<Follow, 'tabs'>, entries: readonly ListEntry[], tab?: string): ListEntry[] => entries.filter((e) => e.url && !e.soon && !e.live && !e.gone).map((e) => (tab && !e.tab ? { ...e, tab } : e)).filter((e) => !f.tabs || !e.tab || f.tabs.includes(e.tab) || !['videos', 'shorts', 'live'].includes(e.tab));

/** What a look found, against what is known: the new ones, and what is known afterwards. Pure. */
export function sift(f: Pick<Follow, 'seen' | 'seeded' | 'whole' | 'wait' | 'lastAt'>, entries: ListEntry[], o: { more?: boolean; taken?: (e: ListEntry) => boolean } = {}): { fresh: ListEntry[]; seen: string[]; seeded: string[]; whole: boolean } {
  const known = new Set(f.seen); const waits = new Set((f.wait ?? []).map(keyOf)); const seeded = new Set(f.seeded ?? []); const fresh: ListEntry[] = [];
  // (A follow kept by an earlier version has no `seeded`: its list held the first 500 ids, or a channel's own id once a part — then nothing here is known.)
  const whole = f.whole ?? (!!f.lastAt && f.seen.length < 500);
  const groups = new Map<string, ListEntry[]>(); for (const e of entries) { const g = e.tab ?? ''; if (!groups.has(g)) groups.set(g, []); groups.get(g)!.push(e); }
  for (const [g, list] of groups) {
    let last = -1; list.forEach((e, i) => { if (known.has(keyOf(e))) last = i; });
    // (Nothing known: the first time this part is seen — or a page that changed altogether, which is no reason to fetch all of it.)
    // (Nor a part switched off for a while and on again: what came meanwhile was not wanted.)
    if (last < 0 ? !seeded.has(g) || list.length >= 30 : !!f.seeded && !seeded.has(g) && !seeded.has('')) { seeded.add(g); continue; }
    seeded.add(g);
    list.forEach((e, i) => { const k = keyOf(e); if (known.has(k) || waits.has(k) || o.taken?.(e)) return; if (i < last || last < 0 || (whole && !o.more)) fresh.push(e); });
  }
  const seen: string[] = []; const put = new Set<string>(); const all = [...entries.map(keyOf), ...f.seen];
  for (const k of all) if (!put.has(k)) { put.add(k); if (seen.length < SEEN_MAX) seen.push(k); }
  return { fresh, seen, seeded: [...seeded], whole: !o.more && put.size <= SEEN_MAX };
}

/** A follow made from a page that is open: what stands in it now is known, so the next look finds only what is new. */
export function followFrom(page: PageInfo, url: string): Follow {
  if (page.kind === 'video') return { ...newFollow(page.channelUrl ?? '', page.channel ?? page.uploader ?? ''), tabs: channelOf(page.channelUrl ?? '') ? ['videos', 'live'] : undefined };
  const at = page.url || url, c = channelOf(at); const f = newFollow(c?.root ?? at, page.channel && c ? page.channel : page.title);
  const entries = c?.tab ? page.entries.map((e) => ({ ...e, tab: e.tab ?? c.tab })) : page.entries; const tabs = c ? (c.tab ? [c.tab] : ['videos', 'live']) : undefined; if (tabs) f.tabs = tabs;
  const got = sift({ seen: [] }, mineOf(f, entries), { more: page.more }); return { ...f, seen: got.seen, seeded: got.seeded, whole: got.whole, lastAt: Date.now(), ...(page.thumbnail ? { pic: page.thumbnail } : {}) };
}
/** The follow of this page, if there is one. */
export function followed(url: string | undefined): Follow | undefined { if (!url) return undefined; const same = (u: string): string => (channelOf(u)?.root ?? u).replace(/^https?:\/\/(www\.|m\.)?/i, '').replace(/\/$/, '').toLowerCase(); const u = same(url); return stored().find((f) => same(f.url) === u); }

/** What a round of looks found, by follow. */
export interface Found { id: string; title: string; auto: boolean; items: Waiting[] }
export const waitingOf = (e: ListEntry): Waiting => ({ url: e.url, title: e.title, id: e.id, ...(e.site ? { site: e.site } : {}), ...(e.item ? { item: e.item } : {}), ...(e.thumb ? { thumb: e.thumb } : {}), ...(e.duration ? { dur: Math.round(e.duration) } : {}), ...(e.date ? { date: e.date } : {}), ...(e.tab ? { tab: e.tab } : {}), at: Date.now() });

/** One follow looked at: new entries found, added or counted. Returns how many were added (or, only counted, found). */
export async function check(f: Follow, force = false, found?: Found[]): Promise<number> {
  const start = stored().find((x) => x.id === f.id); if (!videoEnabled() || !start || busy.has(f.id)) return 0;
  busy.add(f.id); told();
  const fail = (e: unknown) => { write(f.id, { error: String((e as Error)?.message ?? e).slice(0, 200), triedAt: Date.now() }); return 0; };
  try {
    const at = pageOf(start); if (force) forgetPageInfo(at.url);   // (asked for now: not the answer of ten minutes ago)
    let info: PageInfo; try { info = await pageInfo(at.url, true, channel(start.url) ? { first: WINDOW } : {}); } catch (e) { return fail(e); }
    const page = info;
    const me = stored().find((x) => x.id === f.id); if (!me || me.url !== start.url || pageOf(me).url !== at.url) return 0;   // (unfollowed, or pointed at another page, while this one was read)
    const list = page.kind === 'playlist'; const entries: ListEntry[] = mineOf(me, list ? page.entries : [{ url: page.url || me.url, title: page.title, id: page.id }], at.tab);
    if (!entries.length) { write(f.id, { lastAt: Date.now(), triedAt: undefined, error: undefined }); return 0; }   // (an empty answer is no first look: the next one notes what is there)
    // (Taken before: by a follow, or by hand — the archive of everything downloaded, video/archive.ts.)
    const arc = archive(); const had = await import('./archive').then((m) => m.archiveMap()).catch(() => new Map<string, unknown>());
    const got = sift(me, entries, { more: list && page.more, taken: (e) => arc.has(archiveKey(list ? undefined : page.site, e.id, e.url)) || had.has(videoKey(e.url, e.id, e.site ?? (list ? undefined : page.site), e.item)) });
    const wait: Waiting[] = [...(me.wait ?? []), ...got.fresh.map(waitingOf)].slice(0, WAIT_MAX);
    const kept = write(f.id, { ...(page.title && (me.title === me.url || !me.title) ? { title: page.title } : {}), ...(list && page.thumbnail && !me.pic ? { pic: page.thumbnail } : {}), seen: got.seen, seeded: got.seeded, whole: got.whole, wait, newCount: wait.length, lastAt: Date.now(), triedAt: undefined, error: undefined });
    // (Not kept — the storage is full —: nothing is added either, or the same ones would be added at every look.)
    if (kept === false) return fail(t('errNoSpaceHint')); if (!kept) return 0;
    if (got.fresh.length) found?.push({ id: f.id, title: kept.title, auto: kept.auto, items: got.fresh.map(waitingOf) });
    return kept.auto ? await takeNext(f.id) : got.fresh.length;
  } finally { busy.delete(f.id); told(); }
}
/** The next ones waiting added, at most as many as the follow says; one that could not be stays, behind the others. Returns how many were added. */
export async function takeNext(id: string): Promise<number> {
  // (Those downloaded by hand since they were found — or that the phone, which has no archive, found — leave the queue.)
  const had = await import('./archive').then((m) => m.archiveMap()).catch(() => new Map<string, unknown>()); const f = stored().find((x) => x.id === id); if (!f) return 0;
  const wait = (f.wait ?? []).filter((w) => !had.has(videoKey(w.url, w.id, w.site, w.item))); if (wait.length !== (f.wait?.length ?? 0)) write(id, { wait, newCount: wait.length });
  return take(id, wait.slice(0, Math.max(1, f.max)));
}
/** Those being added this moment: a look, a tap and what the phone found may ask for the same one. */
const adding = new Set<string>();
async function take(id: string, batch: readonly Waiting[]): Promise<number> {
  const s = getSettings(); const eng = getEngine(); let n = 0;
  for (const e of batch) {
    const me = stored().find((x) => x.id === id); if (!me) break;   // (unfollowed meanwhile)
    const one = `${id} ${keyOf(e)}`; if (adding.has(one) || !me.wait?.some((w) => keyOf(w) === keyOf(e))) continue; adding.add(one);
    let error: string | undefined;
    try {
      const dir = me.dir || s.downloadDir || undefined; const base = { title: e.title, vkey: videoKey(e.url, e.id, e.site, e.item), ...(e.thumb ? { thumbnail: e.thumb } : {}), ...(e.item ? { item: e.item } : {}) };
      const video = me.q ? { ...(await (await import('./followOpts')).videoFor(me, e, dir)), ...base } : await (async () => { const pf = (await import('../views/addVideo')).preferredFormat(); return { ...pf, container: pf.audioOnly ? undefined : s.videoContainer, embedThumb: s.videoEmbedThumb, sponsorblock: s.videoSponsor, ...base }; })();
      await eng.add({ source: { url: e.url }, dir, ...(me.wifi ? { meta: { wifiOnly: true } } : {}), video }); remember([archiveKey(undefined, e.id, e.url)]); n++;
    } catch (x) { error = String((x as Error)?.message ?? x).slice(0, 200); }
    adding.delete(one); const now = stored().find((x) => x.id === id); if (!now) break; const rest = (now.wait ?? []).filter((w) => keyOf(w) !== keyOf(e)); const wait = error ? [...rest, e] : rest;
    write(id, { wait, newCount: wait.length, ...(error ? { error } : {}) });
  }
  return n;
}

/* ---------- the new videos, to pick from ---------- */
/** One of them: its follow, its name there. */
export interface New { f: string; k: string; from: string; w: Waiting }
/** Those of the follows that ask, the newest found first. (The others take theirs by themselves.) */
export const news = (): New[] => stored().filter((f) => !f.auto).flatMap((f) => (f.wait ?? []).map((w): New => ({ f: f.id, k: keyOf(w), from: f.title, w }))).map((x, i): [New, number] => [x, i]).sort((a, b) => (b[0].w.at ?? 0) - (a[0].w.at ?? 0) || a[1] - b[1]).map(([x]) => x);
/** These downloaded; returns how many were added. */
export async function takeNew(xs: readonly New[]): Promise<number> { let n = 0; for (const id of new Set(xs.map((x) => x.f))) n += await take(id, xs.filter((x) => x.f === id).map((x) => x.w)); return n; }
/** These not wanted: off the list, and known (they do not come again). Returns the way back. */
export function dismiss(xs: readonly New[]): () => void {
  for (const id of new Set(xs.map((x) => x.f))) { const f = stored().find((y) => y.id === id); if (!f) continue; const no = new Set(xs.filter((x) => x.f === id).map((x) => x.k)); const wait = (f.wait ?? []).filter((w) => !no.has(keyOf(w))); write(id, { wait, newCount: wait.length }); }
  return () => { for (const id of new Set(xs.map((x) => x.f))) { const f = stored().find((y) => y.id === id); if (!f) continue; const have = new Set((f.wait ?? []).map(keyOf)); const wait = [...xs.filter((x) => x.f === id && !have.has(x.k)).map((x) => x.w), ...(f.wait ?? [])]; write(id, { wait, newCount: wait.length }); } };
}
/** The videos known, for the phone's own look: `seen` holds the parts of a look one after another, up to WINDOW of each, and a
 *  part of which nothing is known counts as seen for the first time there (KtFollowRules). */
export const knownOf = (f: Pick<Follow, 'seen' | 'tabs'>): string[] => f.seen.slice(0, f.tabs?.length === 1 ? 150 : 3 * WINDOW + 20);
/** What the phone found by itself while the app was closed: joins what waits, and is known from now on. Returns what of it was new here. */
export function takeOver(id: string, items: readonly Waiting[], at: number): Waiting[] {
  const f = stored().find((x) => x.id === id); if (!f) return []; const known = new Set([...f.seen, ...(f.wait ?? []).map(keyOf)]); const more = items.filter((w) => !!w?.url && /^https?:/i.test(w.url) && !known.has(keyOf(w))); if (!more.length) return [];
  const wait = [...(f.wait ?? []), ...more].slice(0, WAIT_MAX); return write(id, { wait, newCount: wait.length, seen: [...more.map(keyOf), ...f.seen].slice(0, SEEN_MAX), lastAt: Math.max(f.lastAt ?? 0, at) }) ? more : [];
}

let looking: Promise<Round> | null = null;
export interface Round { asked: number; failed: number; added: number; found: Found[]; cut?: boolean }
/** The follows that are due (all of them: `force`) looked at, one after another. `wifi` false: those that want it are left for later. */
export function lookAll(o: { force?: boolean; wifi?: boolean; signal?: AbortSignal } = {}): Promise<Round> {
  return (looking ??= (async (): Promise<Round> => {
    const r: Round = { asked: 0, failed: 0, added: 0, found: [] }; if (!videoEnabled()) return r; const now = Date.now();
    for (const f of stored().filter((x) => o.force || (dueAt(x, now) <= now && !(x.wifi && o.wifi === false)))) {
      if (o.signal?.aborted) { r.cut = true; break; } r.asked++; const n = await check(f, o.force, r.found); const is = stored().find((x) => x.id === f.id); if (is?.auto) r.added += n; if (is?.error) r.failed++;
    }
    return r;
  })().finally(() => { looking = null; }));
}
