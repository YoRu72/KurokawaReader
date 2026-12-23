// What searching for a font and trying one need of the app: its sources, its network, its stored fonts. Tools hands in
// the player's engine (player/fontNet/index.ts); the Reader has makeEngine below do.
import type { FetchOpts, Net } from './fetcher';
import { makeLists, newMemo, remember, type Lists, type ListStore } from './lists';
import type { SourcePrefs } from './plan';
import { makeQueue, realClock, type Clock, type Keep, type Queue } from './queue';
import type { SourceDef } from './source';
import { makeStats, type Stats } from './stats';
import type { Store } from './store';

export interface Engine {
  d: {
    sources: SourceDef[]; /** Another origin per source id (a test's stub server). */ origins: Record<string, string>;
    prefs: () => SourcePrefs & { enabled: boolean }; store: Pick<Store, 'here'>; clock: Clock; online: () => boolean; familyNames: FetchOpts['familyNames'];
  };
  q: Queue; stats: Stats; lists: Lists;
  /** The network, each host's turn kept and nothing asked twice (`fresh`: asked anyway). */
  line: (fresh?: boolean) => Net;
  /** Whether anything may be asked now (online; not over mobile data when he said so). */
  allowed: () => boolean;
}
export interface EngineParts extends Omit<Engine['d'], 'clock'> { clock?: Clock; net: () => Promise<Net>; keep: Keep; listStore: ListStore; metered: () => boolean; prefs: () => SourcePrefs & { enabled: boolean; wifiOnly?: boolean } }

/** An engine of the parts handed in; `renew`: the sources' lists that are missing or old fetched again (never over
 *  mobile data), how many came. */
export async function makeEngine(p: EngineParts): Promise<Engine & { renew(all?: boolean): Promise<number> }> {
  const clock = p.clock ?? realClock; const q = makeQueue(clock, p.keep); const stats = makeStats(clock, p.keep); const memo = newMemo();
  const lists = makeLists({ defs: () => p.sources, origins: () => p.origins, clock, store: p.listStore }); const net = q.gate(await p.net()); await lists.load();
  const host = (d: SourceDef): string => { try { return new URL(p.origins[d.id] ?? d.origin).host.toLowerCase(); } catch { return ''; } };
  const free = (): boolean => p.online() && !p.metered() && p.prefs().enabled;
  return {
    d: { ...p, clock }, q, stats, lists, line: remember(net, clock, lists, memo), allowed: () => p.online() && !(p.prefs().wifiOnly && p.metered()),
    renew: async (all) => (free() ? lists.renew(net, { all, go: free, use: (d) => p.prefs().sources.find((x) => x.id === d.id)?.on !== false && !stats.resting(d.id) && !q.paused(host(d)) }) : 0),
  };
}
