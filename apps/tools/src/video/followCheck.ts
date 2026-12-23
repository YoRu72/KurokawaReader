// The followed channels in the one clock (check/clock.ts), and what a round of looks says: one notice for all of them,
// however many have something new. While the app is closed the phone looks by itself (KtFollow.java); what it found and
// told there is taken over here.
import { getSettings } from '../settings';
import { conn } from '../manga/conn';
import { poke, register, type Check } from '../check/clock';
import type { Note } from '../notify/rules';
import { dueAt, follows, keyOf, onFollowsChange, takeNext, takeOver, lookAll, type Found, type Waiting } from './follow';

const HOUR = 3600e3;
export const PAGE = '/videos?tab=followed'; export const KEY = 'new';
const on = (): boolean => getSettings().addons.includes('video');
/** Those that may be asked over the connection there is. */
const able = () => { const w = conn().wifi; return follows().filter((f) => w || !f.wifi); };
export const videoCheck: Check = {
  id: 'video', every: () => { const l = on() ? follows() : []; return l.length ? Math.max(1, Math.min(...l.map((f) => f.every))) * HOUR : 0; },
  needs: () => { const l = follows(); return l.length && l.every((f) => f.wifi) ? { wifi: true } : {}; },
  // (Each follow has a time of its own; the first of them is when the clock comes. Those that wait for Wi-Fi do not wake it.)
  soonest: () => { const l = able(); return l.length ? Math.min(...l.map((f) => dueAt(f))) : null; },
  async run({ by, signal, conn: c }) { const r = await lookAll({ force: by === 'tap', wifi: c.wifi, signal }); await say(r.found, r.added); return r.cut ? { ended: 'cut' } : r.asked && r.failed === r.asked ? { ended: 'failed', why: 'network' } : { ended: 'ok', found: r.found.reduce((n, f) => n + f.items.length, 0) }; },
};
const itemsOf = (from: string, xs: readonly Waiting[]): NonNullable<Note['items']> => xs.map((w) => ({ k: keyOf(w), t: w.title || w.url, d: { ch: from } }));
/** The one notice of all that is new; those fetched by themselves only say so in the app. */
export async function say(found: readonly Found[], added = 0): Promise<void> {
  const mine = found.filter((f) => !f.auto); if (added && !document.hidden) void Promise.all([import('../ui/dom'), import('../i18n')]).then(([d, i]) => d.toast(i.t('fvAdded', { n: i.localDigits(added) })));
  if (mine.length) { const { tell } = await import('../notify/notify'); await tell(await noteOf(mine)); }
}
export async function noteOf(found: readonly { title: string; items: readonly Waiting[] }[]): Promise<Note> {
  const { loadRest, t } = await import('../i18n'); await loadRest().catch(() => undefined); const pic = found.flatMap((f) => f.items).find((w) => w.thumb)?.thumb;
  return { kind: 'videos', key: KEY, title: t('ntVideos'), open: PAGE, items: found.flatMap((f) => itemsOf(f.title, f.items)), ...(pic ? { pic } : {}), acts: [{ id: 'download' }, { id: 'later' }] };
}
/** Looked at, downloaded or put aside: the notice goes, or holds only the rest. */
export const seen = async (keys?: readonly string[]): Promise<void> => { const { gone } = await import('../notify/notify'); await gone('videos', KEY, keys ? new Set(keys) : undefined); };

/** What the phone found while the app was closed, by follow. Returns what of it was new here, for the book of notices; follows
 *  that take theirs by themselves begin now (Android starts no download from a check in the background). */
export function fromPhone(list: readonly { f?: string; at: number; items: readonly (Waiting & { k?: string })[] }[]): { title: string; items: Waiting[]; auto: boolean }[] {
  const out: { title: string; items: Waiting[]; auto: boolean }[] = [];
  for (const x of list) { const f = follows().find((y) => y.id === x.f); if (!f || !Array.isArray(x.items)) continue; const items = takeOver(f.id, x.items, x.at); if (!items.length) continue; out.push({ title: f.title, items, auto: f.auto }); if (f.auto) void takeNext(f.id).then((n) => (n ? say([], n) : undefined)).catch((e) => console.warn('follow', e)); }
  return out;
}

let begun = false;
export function startFollows(): void { if (begun) return; begun = true; register(videoCheck); let t = 0; onFollowsChange(() => { window.clearTimeout(t); t = window.setTimeout(poke, 1500); }); poke(); }
