// Trying fonts, wherever one is offered (the Fonts page's «Find», «Look-alikes», the player's sheet): how each one
// stands — coming, here, behind a check, not to be had —, by its name; the words for it; and «Get».
import { t, localDigits } from '../i18n';
import { toast } from '../ui/dom';
import { subsetsFor, normFamily } from '../../../../shared/font-ts/normalise';
import { tryFont, wearTried, triedFont, keepTried, type Tried } from '../player/fontNet/tryout';

export type Try = { state: 'coming'; percent?: number; stop: AbortController } | { state: 'ready'; font: Tried } | { state: 'check'; host: string } | { state: 'no'; why: 'notFound' | 'offline' | 'tooBig' | 'broken' | 'failed' };
export interface Wanted { family: string; places?: { source: string; name: string }[] }
const all = new Map<string, Try>(); const subs = new Set<() => void>(); const tell = (): void => { for (const f of subs) f(); };
const key = (family: string): string => normFamily(family) || family.toLowerCase();
export const onTries = (fn: () => void): (() => void) => { subs.add(fn); return () => { subs.delete(fn); }; };
/** How it stands now; one the memory has let go since is as if it was never asked. */
export function tryOf(family: string): Try | undefined { const k = key(family); const x = all.get(k); if (x?.state === 'ready' && !triedFont(x.font.id)) { all.delete(k); return undefined; } return x; }
export async function start(f: Wanted, letters?: string): Promise<Try> {
  const k = key(f.family); const now = tryOf(f.family); if (now?.state === 'coming' || now?.state === 'ready') return now; const stop = new AbortController(); const me: Try = { state: 'coming', stop }; all.set(k, me); tell();
  const r = await tryFont(f, { signal: stop.signal, subsets: letters ? subsetsFor(letters) : undefined, on: (p) => { if (all.get(k) === me && me.percent !== p) { me.percent = p; tell(); } } }).catch(() => ({ state: 'failed' as const }));
  if (all.get(k) !== me) return me; let out: Try | null;
  if (r.state === 'ready') out = (await wearTried(r.font.id).catch(() => null)) ? { state: 'ready', font: r.font } : { state: 'no', why: 'broken' }; else if (r.state === 'check') out = { state: 'check', host: r.host }; else out = r.state === 'stopped' ? null : { state: 'no', why: r.state };
  if (out) all.set(k, out); else all.delete(k); tell(); return out ?? { state: 'no', why: 'failed' };
}
export function cancel(family: string): void { const x = all.get(key(family)); if (x?.state === 'coming') { x.stop.abort(); all.delete(key(family)); tell(); } }
export function forget(family?: string): void { if (family) all.delete(key(family)); else { for (const x of all.values()) if (x.state === 'coming') x.stop.abort(); all.clear(); } tell(); }
export const whyNot = (why: Extract<Try, { state: 'no' }>['why']): string => t(why === 'notFound' ? 'fpNotThere' : why === 'offline' ? 'fpOffline' : why === 'tooBig' ? 'fnTooBig' : why === 'broken' ? 'fpBrokenThere' : 'fnFailed');
export const comingWord = (x: Extract<Try, { state: 'coming' }>): string => (x.percent !== undefined && x.percent > 0 ? `${t('fnLoading')} · ${localDigits(x.percent)}%` : t('fnLoading'));
/** Kept (and, with `asked`, drawn for that name from now on). */
export async function get(x: Tried, asked?: string): Promise<boolean> { const ok = await keepTried(x.id, { asked }); if (!ok) { toast(t('fpGetFailed', { name: x.family }), 'error', 5000); return false; } forget(x.family); toast(asked ? t('fpGotFor', { name: x.family, asked }) : t('fpGot', { name: x.family })); return true; }
