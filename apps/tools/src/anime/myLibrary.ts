// The user's own anime library: the titles he keeps, each with its status and progress — his list, not the files on
// the device. Deleting a title's files never takes it out, and it holds as many titles as he wants. Kept per profile;
// with an AniList account it follows that list both ways (anime/libSync.ts): what each side had when they last agreed
// (`base`) says which of the two has changed since, so what waits to be sent needs no queue of its own.
import { pk } from '../library/profiles';
import type { AlStatus } from '../anilist';

export type LibStatus = AlStatus;
export interface LibTitle { id: number; name: string; cover?: string; year?: number; eps?: number; format?: string }
export interface LibEntry extends LibTitle {
  status: LibStatus; progress: number; score?: number;
  added: number;
  /** When the status or the progress was last changed here. */
  at: number;
  /** Where it came from: put in by the user (or by watching), the account's list, or files of it found on the device
   *  (kept here so it outlives them, but never written to the account by itself). */
  src: 'app' | 'al' | 'files';
  /** The status and progress both sides had when they last agreed; absent: never on the account's list. */
  base?: { s: LibStatus; p: number };
}
export interface Store {
  /** The account the entries follow. */
  uid?: number;
  items: Record<string, LibEntry>;
  /** Taken out by the user (id → when): not brought back by the account's list or by files of it on the device, until
   *  put back, or watched again. */
  hidden: Record<string, number>;
  /** To be deleted from the account's list too, by the user's own choice, once it can be reached (id → when asked). */
  drop: Record<string, number>;
}
/** A title as the account's list has it (`at`: ms). */
export interface Remote extends LibTitle { status: LibStatus; progress: number; score?: number; at: number }

const KEY = (): string => pk('kt.anime.library');
const fresh = (): Store => ({ items: {}, hidden: {}, drop: {} });
let mem: { key: string; raw: string | null; s: Store } | null = null;
export function store(): Store {
  const key = KEY(); let raw: string | null = null; try { raw = localStorage.getItem(key); } catch { /* none */ }
  if (mem && mem.key === key && mem.raw === raw) return mem.s;
  let s = fresh();
  try { const j = JSON.parse(raw ?? 'null') as Partial<Store> | null; if (j && typeof j === 'object') s = { ...(j.uid ? { uid: j.uid } : {}), items: j.items ?? {}, hidden: j.hidden ?? {}, drop: j.drop ?? {} }; } catch { /* unreadable: begun anew */ }
  mem = { key, raw, s }; return s;
}
// (Which titles changed since a moment: a list being read meanwhile is older than they are.)
const edits = new Map<number, number>(); let turn = 0;
export const moment = (): number => turn;
export const changedSince = (id: number, m: number): boolean => (edits.get(id) ?? 0) > m;
/** Asked to be deleted from the account's list, the Undo still offered: not sent until it is over (in memory only: the
 *  app closed meanwhile, it goes with the next sync). */
export const held = new Set<number>();
/** Kept, and said to whoever shows it (`kt-anime-library`: the ids changed). */
export function keep(s: Store, ids: number[] = []): void {
  for (const id of ids) edits.set(id, ++turn);
  const raw = JSON.stringify(s); try { localStorage.setItem(KEY(), raw); } catch { /* full: held in memory */ }
  mem = { key: KEY(), raw: (() => { try { return localStorage.getItem(KEY()); } catch { return null; } })(), s };
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') window.dispatchEvent(new CustomEvent('kt-anime-library', { detail: { ids } }));
}

export const entry = (id: number): LibEntry | undefined => store().items[id];
export const inLibrary = (id: number): boolean => !!entry(id);
export const all = (): LibEntry[] => Object.values(store().items);
const put = (e: LibEntry): LibEntry => { const s = store(); s.items[e.id] = e; delete s.hidden[e.id]; delete s.drop[e.id]; keep(s, [e.id]); return e; };
/** What the title says of itself, the blanks of the one kept filled in (a cover learned later). */
const facts = (n: Partial<LibTitle>, o?: LibEntry): LibTitle => ({ id: n.id ?? o!.id, name: n.name || o?.name || '', cover: n.cover ?? o?.cover, year: n.year ?? o?.year, eps: n.eps ?? o?.eps, format: n.format ?? o?.format });

/** Put in by the user (already there: only its facts filled in). */
export function add(x: LibTitle, status: LibStatus = 'PLANNING', now = Date.now()): LibEntry {
  const o = entry(x.id); if (o) return put({ ...o, ...facts(x, o), src: o.src === 'files' ? 'app' : o.src });
  return put({ ...facts(x), status, progress: 0, added: now, at: now, src: 'app' });
}
/** Titles whose files are on the device: kept too, so that they stay when the files go. How many came in. */
export function noteFiles(xs: LibTitle[], now = Date.now()): number {
  const s = store(); const ids: number[] = [];
  for (const x of xs) { if (!(x.id > 0) || s.items[x.id] || s.hidden[x.id] || s.drop[x.id]) continue; s.items[x.id] = { ...facts(x), status: 'PLANNING', progress: 0, added: now, at: now, src: 'files' }; ids.push(x.id); }
  if (ids.length) keep(s, ids); return ids.length;
}
/** The status, the progress set by the user. «Completed» sets the progress to the last episode, as AniList does. */
export function change(id: number, c: { status?: LibStatus; progress?: number }, now = Date.now()): LibEntry | undefined {
  const o = entry(id); if (!o) return undefined; const n: LibEntry = { ...o, ...c, at: now, src: o.src === 'files' ? 'app' : o.src };
  if (c.status === 'COMPLETED' && c.progress === undefined && n.eps) n.progress = n.eps;
  return put(n);
}
/** An episode watched: the progress moved to it (never back), «watching» from the first, «completed» with the last. */
export function watched(x: LibTitle, ep: number, now = Date.now()): LibEntry {
  const o = entry(x.id); const f = facts(x, o);
  if (o && o.progress >= ep) return o;
  return put({ ...(o ?? { added: now, src: 'app' as const }), ...f, src: o && o.src !== 'files' ? o.src : 'app', progress: ep, status: statusAfter(o?.status, ep, f.eps), at: now });
}
/** The status an entry has once `ep` is watched. */
export const statusAfter = (was: LibStatus | undefined, ep: number, eps?: number | null): LibStatus => (eps && ep >= eps ? 'COMPLETED' : was === 'REPEATING' ? 'REPEATING' : 'CURRENT');
/** Taken out. `account`: from the account's list too (sent when it can be); else only from here, and kept hidden. */
export function take(id: number, account: boolean, now = Date.now()): LibEntry | undefined {
  const s = store(); const o = s.items[id]; if (!o) return undefined;
  delete s.items[id]; s.hidden[id] = now; if (account) s.drop[id] = now;
  keep(s, [id]); return o;
}
/** Put back as it was (Undo). */
export const restore = (e: LibEntry): void => { put(e); };

/* ---------- the account's list and this one, made the same ---------- */
export const dirty = (e: LibEntry): boolean => (e.base ? e.status !== e.base.s || e.progress !== e.base.p : e.src !== 'files');
/** Both sides of one title: changed on one side, that side's; on both, the higher progress and the newer status. With
 *  nothing to compare to (the first time), the same as both changed. Null: the account needs nothing. */
export function settle(l: LibEntry, r: Remote): { entry: LibEntry; send: { status: LibStatus; progress: number } | null } {
  // (Put in here and nothing more: it takes what the account has.)
  const b = l.base; const mine = !b ? l.src !== 'files' && !(l.status === 'PLANNING' && !l.progress) : dirty(l); const theirs = !b || r.status !== b.s || r.progress !== b.p;
  let status = r.status, progress = r.progress, at = r.at;
  if (mine && !theirs) ({ status, progress, at } = l);
  else if (mine) {
    progress = Math.max(l.progress, r.progress); if (l.at > r.at) { status = l.status; at = l.at; }
    // (An episode watched on the other side is not «planning» here; the last one watched is the end.)
    if (progress > 0 && status === 'PLANNING') status = (l.progress >= r.progress ? l.status : r.status) === 'PLANNING' ? 'CURRENT' : l.progress >= r.progress ? l.status : r.status;
    const eps = r.eps ?? l.eps; if (eps && progress >= eps && status === 'CURRENT') status = 'COMPLETED';
  }
  // («Completed» chosen here, by a card that did not know how many episodes there are.)
  const end = r.eps ?? l.eps; if (mine && end && l.status === 'COMPLETED' && b?.s !== 'COMPLETED' && status === 'COMPLETED') progress = Math.max(progress, end);
  const entry: LibEntry = { ...l, ...facts(r, l), status, progress, score: r.score, at, src: l.src === 'files' ? 'al' : l.src, base: { s: r.status, p: r.progress } };
  return { entry, send: status !== r.status || progress !== r.progress ? { status, progress } : null };
}
export interface Plan { store: Store; send: { id: number; status: LibStatus; progress: number }[]; drop: number[]; ids: number[] }
/** One sync worked out from the account's whole list (pure: nothing sent or kept here). Nothing is ever deleted from
 *  the account but what the user asked for (`drop`), and a title deleted there stays here, sent again only once it
 *  is changed here. */
export function plan(was: Store, remote: Remote[], uid: number): Plan {
  let s: Store = { uid, items: { ...was.items }, hidden: { ...was.hidden }, drop: { ...was.drop } };
  if (was.uid !== undefined && was.uid !== uid) {
    // (Another account: what came from the first one's list goes with it; the user's own titles stay. Those that were on
    // the first one's list are not written to this one by themselves — it may be another person's —, only once changed.)
    s = { uid, items: {}, hidden: {}, drop: {} };
    for (const e of Object.values(was.items)) if (e.src !== 'al') { const { base: old, ...mine } = e; s.items[e.id] = old ? { ...mine, src: 'files' } : mine; }
  }
  const send: Plan['send'] = []; const ids: number[] = []; const there = new Set<number>();
  for (const r of remote) {
    there.add(r.id); if (s.drop[r.id]) continue;
    const l = s.items[r.id];
    if (!l) {
      if (s.hidden[r.id] && r.at <= s.hidden[r.id]) continue;
      delete s.hidden[r.id]; s.items[r.id] = { ...facts(r), status: r.status, progress: r.progress, score: r.score, added: r.at, at: r.at, src: 'al', base: { s: r.status, p: r.progress } }; ids.push(r.id); continue;
    }
    const x = settle(l, r); if (JSON.stringify(x.entry) !== JSON.stringify(l)) ids.push(r.id); s.items[r.id] = x.entry; if (x.send) send.push({ id: r.id, ...x.send });
  }
  for (const e of Object.values(s.items)) if (!there.has(e.id) && dirty(e)) send.push({ id: e.id, status: e.status, progress: e.progress });
  const drop = Object.keys(s.drop).map(Number).filter((id) => there.has(id)); for (const id of Object.keys(s.drop)) if (!there.has(Number(id))) delete s.drop[id];
  return { store: s, send, drop, ids };
}
/** What the account's list now has for a title (an answer to a save, or an entry just read). `mine`: the user set it
 *  himself just now, so it is taken as it is; else an episode watched here meanwhile is kept. */
export function noteRemote(r: Remote, mine = false): void {
  const s = store(); if (s.drop[r.id]) return; const l = s.items[r.id];
  const e = !l ? { ...facts(r), status: r.status, progress: r.progress, score: r.score, added: r.at, at: r.at, src: 'al' as const, base: { s: r.status, p: r.progress } }
    : mine || l.progress <= r.progress ? { ...l, ...facts(r, l), status: r.status, progress: r.progress, score: r.score, src: l.src === 'files' ? 'app' as const : l.src, at: r.at, base: { s: r.status, p: r.progress } }
      : { ...l, ...facts(r, l), score: r.score, base: { s: r.status, p: r.progress } };
  put(e);
}
/** A change the user made on the title's page that waits to be sent: shown here already (no title of its own: added). */
export function edited(x: Remote): void {
  const o = entry(x.id); const f = facts(x, o);
  put({ ...(o ?? { added: x.at }), ...f, src: o && o.src !== 'files' ? o.src : 'app', status: x.status, progress: x.progress, score: x.score, at: x.at });
}
/** The title deleted from the account's list by the user: out of here too. */
export function noteRemoved(id: number): void { const s = store(); if (!s.items[id] && !s.drop[id]) return; delete s.items[id]; delete s.drop[id]; s.hidden[id] = Date.now(); keep(s, [id]); }
/** What waits to be sent to the account. */
export const unsent = (): number => { const s = store(); return Object.values(s.items).filter(dirty).length + Object.keys(s.drop).length; };
