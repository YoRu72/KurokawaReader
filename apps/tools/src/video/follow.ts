// Followed channels and playlists: each looked at now and then (yt-dlp's flat listing), its new videos either
// added on their own — the preferred quality, into the follow's folder — or counted and told; a download archive
// (what was already taken, by address) keeps a video from coming twice, however many follows list it.
//
// The rules that keep a follow honest (tests/videofollow.cjs):
// - the first look that answers only takes note of what is there — asked for by hand or not, a failed one before it or
//   not —: nothing from before the follow is ever downloaded; a part of a channel (Shorts, Live) seen for the first time too;
// - what is found and not taken — above «at most per look», or an add that failed — waits its turn, it is not forgotten;
// - in a list read only in part, or once kept only in part, what stands below the last known video is old;
// - a look takes up to a minute and a half: only this follow's own findings are written afterwards, into the list as it
//   is by then. A follow added, changed or removed meanwhile stays so.
import { getSettings } from '../settings';
import { getEngine } from '../engine';
import { forgetPageInfo, pageInfo, videoEnabled, type ListEntry, type PageInfo } from './ytdlp';
import { videoKey } from './archiveKey';
import { t } from '../i18n';
import { toast } from '../ui/dom';

/** A new video not taken yet. */
export interface Waiting { url: string; title?: string; id?: string; site?: string; item?: number }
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
  auto: boolean; dir?: string;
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

export function newFollow(url: string, title = ''): Follow { return { id: Math.random().toString(36).slice(2, 10), url, title: title || url, every: 6, seen: [], auto: false, max: 5 }; }
/** One follow's fields written into the list as it is now (null: it is not there any more). Another address is another page: begun anew. */
function write(id: string, patch: Partial<Follow>): Follow | null | false {
  const a = stored(); const f = a.find((x) => x.id === id); if (!f) return null;
  if (patch.url !== undefined && patch.url !== f.url) Object.assign(f, { seen: [], seeded: undefined, whole: undefined, wait: undefined, lastAt: undefined, triedAt: undefined, newCount: undefined, error: undefined });
  Object.assign(f, patch); return saveFollows(a) ? f : false;
}
export const setFollow = (id: string, patch: Partial<Follow>): void => { write(id, patch); };
export const addFollow = (f: Follow): void => { saveFollows([...stored().filter((x) => x.id !== f.id), f]); };
export const unfollow = (id: string): void => { saveFollows(stored().filter((f) => f.id !== id)); };
/** A removed follow put back in its place, the others left as they are now. */
export const refollow = (f: Follow, at: number): void => { const a = stored(); if (a.some((x) => x.id === f.id)) return; a.splice(Math.max(0, Math.min(at, a.length)), 0, f); saveFollows(a); };
/** When a follow is looked at next: never looked, in a minute; a look that failed is tried again in half an hour, not at once and for ever. */
export const dueAt = (f: Follow, now = Date.now()): number => Math.max(f.lastAt ? f.lastAt + f.every * 3600e3 : now, f.triedAt && f.triedAt > (f.lastAt ?? 0) ? f.triedAt + Math.min(f.every * 3600e3, 30 * 60000) : 0);

const keyOf = (e: { id?: string; url: string; item?: number }): string => (e.id || e.url) + (e.id || !e.item ? '' : `#${e.item}`);
/** A channel's page: its lists have the newest first. (A playlist may have them last: read whole.) */
const channel = (url: string): boolean => /^https?:\/\/(www\.|m\.)?youtube\.com\/(@|channel\/|c\/|user\/)/i.test(url);

/** What a look found, against what is known: the new ones, and what is known afterwards. Pure. */
export function sift(f: Pick<Follow, 'seen' | 'seeded' | 'whole' | 'wait' | 'lastAt'>, entries: ListEntry[], o: { more?: boolean; taken?: (e: ListEntry) => boolean } = {}): { fresh: ListEntry[]; seen: string[]; seeded: string[]; whole: boolean } {
  const known = new Set(f.seen); const waits = new Set((f.wait ?? []).map(keyOf)); const seeded = new Set(f.seeded ?? []); const fresh: ListEntry[] = [];
  // (A follow kept by an earlier version has no `seeded`: its list held the first 500 ids, or a channel's own id once a part — then nothing here is known.)
  const whole = f.whole ?? (!!f.lastAt && f.seen.length < 500);
  const groups = new Map<string, ListEntry[]>(); for (const e of entries) { const g = e.tab ?? ''; if (!groups.has(g)) groups.set(g, []); groups.get(g)!.push(e); }
  for (const [g, list] of groups) {
    let last = -1; list.forEach((e, i) => { if (known.has(keyOf(e))) last = i; });
    // (Nothing known: the first time this part is seen — or a page that changed altogether, which is no reason to fetch all of it.)
    if (last < 0 && (!seeded.has(g) || list.length >= 30)) { seeded.add(g); continue; }
    seeded.add(g);
    list.forEach((e, i) => { const k = keyOf(e); if (known.has(k) || waits.has(k) || o.taken?.(e)) return; if (i < last || last < 0 || (whole && !o.more)) fresh.push(e); });
  }
  const seen: string[] = []; const put = new Set<string>(); const all = [...entries.map(keyOf), ...f.seen];
  for (const k of all) if (!put.has(k)) { put.add(k); if (seen.length < SEEN_MAX) seen.push(k); }
  return { fresh, seen, seeded: [...seeded], whole: !o.more && put.size <= SEEN_MAX };
}

/** One follow looked at: new entries found, added or counted. Returns how many were added (or, only counted, found). */
export async function check(f: Follow, force = false): Promise<number> {
  const start = stored().find((x) => x.id === f.id); if (!videoEnabled() || !start || busy.has(f.id)) return 0;
  busy.add(f.id); told();
  const fail = (e: unknown) => { write(f.id, { error: String((e as Error)?.message ?? e).slice(0, 200), triedAt: Date.now() }); return 0; };
  try {
    if (force) forgetPageInfo(start.url);   // (asked for now: not the answer of ten minutes ago)
    let info: PageInfo; try { info = await pageInfo(start.url, true, channel(start.url) ? { first: WINDOW } : {}); } catch (e) { return fail(e); }
    const page = info;
    const me = stored().find((x) => x.id === f.id); if (!me || me.url !== start.url) return 0;   // (unfollowed, or pointed at another page, while this one was read)
    const list = page.kind === 'playlist'; const entries: ListEntry[] = list ? page.entries.filter((e) => e.url) : [{ url: page.url || me.url, title: page.title, id: page.id }];
    if (!entries.length) { write(f.id, { lastAt: Date.now(), triedAt: undefined, error: undefined }); return 0; }   // (an empty answer is no first look: the next one notes what is there)
    // (Taken before: by a follow, or by hand — the archive of everything downloaded, video/archive.ts.)
    const arc = archive(); const had = await import('./archive').then((m) => m.archiveMap()).catch(() => new Map<string, unknown>());
    const got = sift(me, entries, { more: list && page.more, taken: (e) => arc.has(archiveKey(list ? undefined : page.site, e.id, e.url)) || had.has(videoKey(e.url, e.id, e.site ?? (list ? undefined : page.site), e.item)) });
    const wait: Waiting[] = [...(me.wait ?? []), ...got.fresh.map((e) => ({ url: e.url, title: e.title, id: e.id, ...(e.site ? { site: e.site } : {}), ...(e.item ? { item: e.item } : {}) }))].slice(0, WAIT_MAX);
    const kept = write(f.id, { ...(page.title && (me.title === me.url || !me.title) ? { title: page.title } : {}), seen: got.seen, seeded: got.seeded, whole: got.whole, wait, newCount: wait.length, lastAt: Date.now(), triedAt: undefined, error: undefined });
    // (Not kept — the storage is full —: nothing is added either, or the same ones would be added at every look.)
    if (kept === false) return fail(t('errNoSpaceHint')); if (!kept) return 0;
    return kept.auto ? await take(f.id, kept.max) : got.fresh.length;
  } finally { busy.delete(f.id); told(); }
}
/** The next ones waiting added, at most `max`; one that could not be stays, behind the others. Returns how many were added. */
async function take(id: string, max: number): Promise<number> {
  const { preferredFormat } = await import('../views/addVideo'); const s = getSettings(); const eng = getEngine(); let n = 0;
  const batch = (stored().find((x) => x.id === id)?.wait ?? []).slice(0, Math.max(1, max));
  for (const e of batch) {
    const me = stored().find((x) => x.id === id); if (!me) break;   // (unfollowed meanwhile)
    let error: string | undefined;
    try { const pf = preferredFormat(); await eng.add({ source: { url: e.url }, dir: me.dir || s.downloadDir || undefined, video: { ...pf, container: pf.audioOnly ? undefined : s.videoContainer, embedThumb: s.videoEmbedThumb, sponsorblock: s.videoSponsor, title: e.title, vkey: videoKey(e.url, e.id, e.site, e.item), ...(e.item ? { item: e.item } : {}) } }); remember([archiveKey(undefined, e.id, e.url)]); n++; } catch (x) { error = String((x as Error)?.message ?? x).slice(0, 200); }
    const now = stored().find((x) => x.id === id); if (!now) break; const rest = (now.wait ?? []).filter((w) => keyOf(w) !== keyOf(e)); const wait = error ? [...rest, e] : rest;
    write(id, { wait, newCount: wait.length, ...(error ? { error } : {}) });
  }
  return n;
}
let ticking = false;
/** The follows that are due looked at, one after another; what was found said once. */
export async function tick(force = false): Promise<void> {
  if (ticking || !videoEnabled()) return; ticking = true;
  try {
    const now = Date.now(); const due = stored().filter((f) => force || dueAt(f, now) <= now);
    let added = 0, waiting = 0;
    for (const f of due) { const n = await check(f, force); if (stored().find((x) => x.id === f.id)?.auto) added += n; else waiting += n; }
    if (added) toast(t('followAdded', { n: String(added) })); if (waiting) toast(t('followNew', { n: String(waiting) }));
  } finally { ticking = false; }
}
