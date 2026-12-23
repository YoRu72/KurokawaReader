// «How long do you have?»: from the episodes not watched yet, the ones that fit in the time given — what is half
// watched first, then the next episodes of what is being watched, then what waits on the device or in the library.
// Pure (tests/newideas.cjs); the card is views/tonight.ts.
export interface TnEp { season?: number; episode?: number; /** What is left of it, in minutes. */ minutes: number; part?: boolean; /** On this device. */ path?: string; name?: string; pic?: string }
export interface TnShow { show: string; title: string; kind: 'anime' | 'tv' | 'film' | 'other'; id?: string; cover?: string; /** In order, the first one next. */ eps: TnEp[]; /** When it was last watched, or came. */ at: number; /** 0 half watched, 1 being watched, 2 not begun. */ rank: 0 | 1 | 2 }
export interface TnItem { show: TnShow; ep: TnEp }
export const TN_TIMES = [30, 60, 120] as const;
/** A little over is still tonight: a tenth, three minutes at least. */
export const roomFor = (minutes: number): number => minutes + Math.max(3, Math.round(minutes * 0.1));

const order = (xs: TnShow[]): TnShow[] => [...xs].filter((x) => x.eps.length).sort((a, b) => a.rank - b.rank || b.at - a.at);
/** The evening: begins with the first show that fits (`turn` begins with the next one), at most three of one show in a
 *  row while another fits, up to six in all; then the first show again if there is still room. */
export function tonight(shows: TnShow[], minutes: number, turn = 0): { items: TnItem[]; total: number; starts: number } {
  const room = roomFor(minutes); const sorted = order(shows); const starts = sorted.filter((x) => x.eps[0].minutes <= room); if (!starts.length) return { items: [], total: 0, starts: 0 };
  const first = starts[((turn % starts.length) + starts.length) % starts.length]; const line = [first, ...sorted.filter((x) => x !== first)];
  const at = new Map<TnShow, number>(); const items: TnItem[] = []; let total = 0;
  const take = (x: TnShow, max: number) => { for (let n = 0; n < max && items.length < 6; n++) { const i = at.get(x) ?? 0; const ep = x.eps[i]; if (!ep || total + ep.minutes > room) return; items.push({ show: x, ep }); at.set(x, i + 1); total += ep.minutes; } };
  for (const x of line) take(x, 3); for (const x of line) take(x, 6);
  // (One show's episodes together, in order.)
  items.sort((a, b) => line.indexOf(a.show) - line.indexOf(b.show) || a.show.eps.indexOf(a.ep) - b.show.eps.indexOf(b.ep));
  return { items, total, starts: starts.length };
}
/** The shortest thing there is, for when nothing fits. */
export const shortest = (shows: TnShow[]): number => Math.min(...shows.filter((x) => x.eps.length).map((x) => x.eps[0].minutes));
/** «1h 45m», «45 min», «105» as minutes; 0 when unread. */
export function runtimeOf(s: string | undefined): number { if (!s) return 0; const h = /(\d+)\s*h/i.exec(s); const m = /(\d+)\s*(?:m|$)/i.exec(s.replace(/\d+\s*h(ours?|rs?)?/i, '').trim()); return (h ? Number(h[1]) * 60 : 0) + (m ? Number(m[1]) : 0); }

/** The same show from two places (what the player remembers, the list, the device) as one: the best rank, each episode
 *  once — the device's file kept with it —, in order from the first. */
export function mergeShows(xs: TnShow[]): TnShow[] {
  const by = new Map<string, TnShow>(); const k = (e: TnEp) => `${e.season ?? 1}:${e.episode ?? 0}`;
  for (const x of xs) {
    const had = by.get(x.show); if (!had) { by.set(x.show, { ...x, eps: [...x.eps] }); continue; }
    had.rank = Math.min(had.rank, x.rank) as 0; had.at = Math.max(had.at, x.at); had.cover ??= x.cover; if (!had.title) had.title = x.title;
    for (const e of x.eps) { const i = had.eps.findIndex((y) => k(y) === k(e)); if (i < 0) had.eps.push(e); else { const y = had.eps[i]; had.eps[i] = { ...e, ...y, path: y.path ?? e.path, pic: y.pic ?? e.pic, minutes: y.part ? y.minutes : e.part ? e.minutes : y.minutes, part: y.part || e.part }; } }
  }
  for (const x of by.values()) { x.eps.sort((a, b) => Number(!!b.part) - Number(!!a.part) || (a.season ?? 1) - (b.season ?? 1) || (a.episode ?? 0) - (b.episode ?? 0)); const p = x.eps[0]; if (p?.part) x.eps = x.eps.filter((e) => e === p || (e.season ?? 1) > (p.season ?? 1) || ((e.season ?? 1) === (p.season ?? 1) && (e.episode ?? 0) > (p.episode ?? 0))); }
  return [...by.values()];
}
