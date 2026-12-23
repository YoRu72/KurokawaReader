// Trying fonts in «Find»: how each one stands by its name — coming, here, behind its site's check, not to be had.
import { engine } from './engine';
import { t, formatPercent } from '../i18n';
import { normFamily, subsetsFor } from '../../../../shared/font-ts/normalise';
import { tryFont, triedFont, wearTried, type Tried } from '../../../../shared/font-ts/tryout';

export type Try = { state: 'coming'; percent?: number; stop: AbortController } | { state: 'ready'; font: Tried } | { state: 'check'; host: string; label: string } | { state: 'no'; why: 'notFound' | 'offline' | 'tooBig' | 'broken' | 'failed' };
const all = new Map<string, Try>(); const subs = new Set<() => void>(); const tell = (): void => { for (const f of subs) f(); };
const key = (family: string): string => normFamily(family) || family.toLowerCase();
export const onTries = (fn: () => void): (() => void) => { subs.add(fn); return () => { subs.delete(fn); }; };
/** How it stands now; one the memory has let go since is as if it was never asked. */
export function tryOf(family: string): Try | undefined { const k = key(family); const x = all.get(k); if (x?.state === 'ready' && !triedFont(x.font.id)) { all.delete(k); return undefined; } return x; }
export async function start(f: { family: string; places?: { source: string; name: string }[] }, letters: string): Promise<Try> {
  const k = key(f.family); const now = tryOf(f.family); if (now?.state === 'coming' || now?.state === 'ready') return now; if (now?.state === 'check') (await engine()).q.resume(now.host);
  const stop = new AbortController(); const me: Try = { state: 'coming', stop }; all.set(k, me); tell();
  const r = await tryFont(engine, f, { signal: stop.signal, subsets: letters ? subsetsFor(letters) : undefined, on: (p) => { if (all.get(k) === me && me.percent !== p) { me.percent = p; tell(); } } }).catch(() => ({ state: 'failed' as const }));
  if (all.get(k) !== me) return me; let out: Try | null;
  if (r.state === 'ready') out = (await wearTried(r.font.id).catch(() => null)) ? { state: 'ready', font: r.font } : { state: 'no', why: 'broken' }; else if (r.state === 'check') out = { state: 'check', host: r.host, label: r.label }; else out = r.state === 'stopped' ? null : { state: 'no', why: r.state };
  if (out) all.set(k, out); else all.delete(k); tell(); return out ?? { state: 'no', why: 'failed' };
}
export function cancel(family: string): void { const x = all.get(key(family)); if (x?.state === 'coming') { x.stop.abort(); all.delete(key(family)); tell(); } }
export function forget(family?: string): void { if (family) all.delete(key(family)); else { for (const x of all.values()) if (x.state === 'coming') x.stop.abort(); all.clear(); } tell(); }
export const whyNot = (why: string): string => t(why === 'notFoundAny' ? 'ffNowhere' : why === 'notFound' ? 'ffNotThere' : why === 'offline' ? 'ffOffline' : why === 'tooBig' ? 'ffTooBig' : why === 'broken' ? 'ffBroken' : 'ffFailed');
export const comingWord = (percent?: number): string => (percent ? `${t('ffComing')} · ${formatPercent(percent)}` : t('ffComing'));
