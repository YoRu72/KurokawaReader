// What a notice is, and the one table of where it goes: a message in the app, the system's own notification, the list
// behind the bell only, or nowhere yet. Pure: the same table is read by the phone's part (KtLookRules.java) and by the
// computer's (noticelogic.rs) — tests/data/notify/where.tsv holds them together.

export type Kind = 'chapters' | 'episodes' | 'videos' | 'done' | 'failed' | 'site' | 'lists' | 'app' | 'test';
export const KINDS: readonly Kind[] = ['chapters', 'episodes', 'videos', 'done', 'failed', 'site', 'lists', 'app', 'test'];
export type ActId = 'open' | 'read' | 'markRead' | 'play' | 'download' | 'again' | 'folder' | 'signin' | 'install' | 'later';
export const ACTS: readonly ActId[] = ['open', 'read', 'markRead', 'play', 'download', 'again', 'folder', 'signin', 'install', 'later'];
export interface Act { id: ActId; arg?: string }
/** One new thing of a notice — a chapter, an episode, a file. `n` its number (`s`: the season's), `d` what its buttons need. */
export interface Item { k: string; n?: number; s?: number; t?: string; d?: unknown }
export interface Note {
  kind: Kind; /** The same key again is the same notice: what is new joins it. */ key: string; title: string;
  /** The app's page it leads to. */ open: string; /** Words of its own; else they are made of `items`. */ text?: string;
  items?: Item[]; /** How many there are, where `items` is only a part. */ count?: number; pic?: string; acts?: Act[]; /** Not before this time (ms): something that is known to begin then. */ when?: number; /** Only for adults: taken away when those are hidden. */ adult?: boolean;
}

/** `lock`: no names on the lock screen. `hide`: none anywhere. `quiet`: without a sound between two times of the day
 *  (minutes from midnight). `digest`: new chapters and episodes once a day, at `at`. `closed`: a phone also looks for what
 *  is new while the app is closed. */
export interface NotePrefs { off: Kind[]; hide: boolean; lock: boolean; closed: boolean; quiet: { on: boolean; from: number; to: number }; digest: { on: boolean; at: number } }
const DAY_MIN = 1440; const minute = (x: unknown, or: number): number => (typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < DAY_MIN ? x : or);
export function cleanPrefs(x: unknown): NotePrefs {
  const o = (x && typeof x === 'object' ? x : {}) as Partial<NotePrefs>, q = (o.quiet ?? {}) as Partial<NotePrefs['quiet']>, d = (o.digest ?? {}) as Partial<NotePrefs['digest']>;
  return { off: Array.isArray(o.off) ? KINDS.filter((k) => o.off!.includes(k)) : [], hide: o.hide === true, lock: o.lock === true, closed: o.closed !== false, quiet: { on: q.on === true, from: minute(q.from, 23 * 60), to: minute(q.to, 8 * 60) }, digest: { on: d.on === true, at: minute(d.at, 20 * 60) } };
}
/** Whether `m` (minutes from midnight) is in the quiet hours; they may go over midnight. Two times alike are the whole day. */
export const isQuiet = (q: NotePrefs['quiet'], m: number): boolean => q.on && (q.from === q.to || (q.from < q.to ? m >= q.from && m < q.to : m >= q.from || m < q.to));
export const minuteOf = (d: Date): number => d.getHours() * 60 + d.getMinutes();
/** The next time the clock shows `at`, after `now`. */
export function nextAt(at: number, now: number): number { const d = new Date(now); d.setHours(Math.floor(at / 60), at % 60, 0, 0); if (d.getTime() <= now) d.setDate(d.getDate() + 1); return d.getTime(); }

export const DAILY: readonly Kind[] = ['chapters', 'episodes'];
/** `front`: the app is being looked at. `busy`: and something is watched or read in it. `looking`: at that very thing.
 *  `access`: the system lets the app notify. `daily`: the day's one time is now. */
export interface Here { front: boolean; busy: boolean; looking: boolean; access: boolean; daily?: boolean }
/** 'seen': nothing to say. 'bell': only kept. 'wait': for the day's one time. 'hold': until what is watched is closed. */
export type Where = 'seen' | 'bell' | 'wait' | 'hold' | 'page' | 'system';
export function whereTo(kind: Kind, h: Here, p: Pick<NotePrefs, 'off' | 'digest'>): Where {
  if (kind === 'test') return h.access ? 'system' : 'page';
  if (h.front && h.looking) return 'seen';
  if (p.off.includes(kind)) return 'bell';
  if (p.digest.on && !h.daily && DAILY.includes(kind)) return 'wait';
  if (h.front) return h.busy ? 'hold' : 'page';
  return h.access ? 'system' : 'bell';
}

/** At most this many works of a kind have a notice of their own; the rest are lines of the one that holds them together. */
export const MOST = 5;
/** «Later»: comes back after so long. */
export const LATER_MS = 3 * 3600e3;
/** `<kind>.<eleven letters>`: letters, digits and a dot, so it may stand in a link; from who is using the app and what it
 *  is about, neither to be read out of it. */
export function idOf(kind: Kind, profile: string, key: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57; const s = `${profile}|${key}`;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${kind}.${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36).padStart(11, '0')}`;
}
export const sumId = (kind: Kind): string => `${kind}.sum`;
export function kindOf(id: string): Kind | null { const k = id.split('.')[0] as Kind; return KINDS.includes(k) && /^[a-z]+\.[a-z0-9]{1,16}$/.test(id) ? k : null; }
