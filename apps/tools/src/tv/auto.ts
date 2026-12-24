// Followed series: every aired episode past the last one fetched is looked for among the stream sources and the
// download picked as Harbor's auto-download does (src/streams/autoDownload.ts): a cached stream through the debrid
// service as one direct file first, then a torrent (only that episode's file from a season pack); one not out yet
// in a usable form waits for the next check, the others are fetched all the same. Harbor's runner (MIT): two episodes
// at a time, a run given 8 minutes, an episode claimed while it is added, each series' status kept (fetched, the
// last one, no sources found, when checked, when the next airs) and its stop rule kept (src/downloads/autoState.ts).
// When they are looked at is check/episodes.ts's.
import { toast } from '../ui/dom';
import { t } from '../i18n';
import { getEngine } from '../engine';
import { magnetOf } from '../anime/providers';
import { follows, followOf, saveFollow, type Follow } from './library';
import { meta, aired } from './cinemeta';
import * as AS from '../downloads/autoState';
import { tvPrefs, type TvRelease } from './torrentio';

let busy = false; const claimed = new Set<string>();
/** The follows checked (or one of them): every aired episode past the cursor not fetched yet looked for and added. */
export async function checkFollows(quiet = true, only?: string | ReadonlySet<string>): Promise<number> {
  if (busy) return 0; busy = true; AS.setRunning('tv', true); let n = 0;
  try {
    await AS.budgeted(async (signal) => {
      const limit = AS.createLimiter(AS.MAX_CONCURRENT);
      for (const f of follows().filter((x) => x.enabled && (!only || (typeof only === 'string' ? x.id === only : only.has(x.id))))) {
        if (signal.aborted) break;
        AS.setChecking(`tv:${f.id}`, true);
        try { n += await checkOne(f, limit, signal); } finally { AS.setChecking(`tv:${f.id}`, false); }
      }
    });
  } finally { busy = false; AS.setRunning('tv', false); }
  if (!quiet && !n) toast(t('autoNothingNew'));
  return n;
}
const patch = (id: string, p: Partial<Follow>) => { const cur = followOf(id); if (cur) saveFollow({ ...cur, ...p }); };
/** Looked at, with nothing to fetch: when, and when the next one airs (the manager shows it). */
export const noteFollow = (id: string, nextAir: number | null): void => patch(id, { lastCheckedAt: Date.now(), at: Date.now(), nextAir });
async function checkOne(f: Follow, limit: ReturnType<typeof AS.createLimiter>, signal: AbortSignal): Promise<number> {
  let m; try { m = await meta('series', f.id); } catch { patch(f.id, { lastCheckedAt: Date.now(), lastError: 'meta', at: Date.now() }); return 0; }
  const vs = (m.videos ?? []).filter((x) => x.season > 0);
  const due = vs.filter((x) => (x.season > f.season || (x.season === f.season && x.episode >= f.episode)) && aired(x));
  patch(f.id, { lastCheckedAt: Date.now(), nextAir: AS.nextUnaired(vs.map((x) => x.released)), stop: AS.anchorStop(f, due[0]?.season ?? f.season), at: Date.now() });
  const cur = followOf(f.id) ?? f;
  if (AS.limitReached(cur, f.season)) return 0;
  const tasks = await getEngine().list().catch(() => []); const { taskFor } = await import('../downloads/epDlState');
  const eps = AS.eligible(f.id, due, cur, (v) => !!taskFor(tasks, f.id, v.season, v.episode));
  let attempted = 0, found = 0, n = 0;
  await Promise.all(eps.map((v) => limit(async () => {
    const now = followOf(f.id); if (!now?.enabled || signal.aborted || AS.limitReached(now)) return;
    const key = AS.grabKey(f.id, v.season, v.episode); if (claimed.has(key) || now.grabbedKeys?.includes(key)) return;
    attempted++;
    // (Every source the «Ask for streams from» setting allows — the built-in torrents, the add-ons, the plugins.)
    const items = await (async () => { const { gather } = await import('../streams/gather'); const s = await gather({ kind: 'title', type: 'series', metaId: f.id, season: v.season, episode: v.episode, videoId: v.id, tmdbId: m.tmdb, name: m.name }); await s.done; return s.items(); })().catch(() => []);
    const { resolveBestDownload } = await import('../streams/autoDownload');
    const pick = await resolveBestDownload(items, { allowP2p: now.allowP2p !== false, maxHeight: Number(now.quality || tvPrefs().quality) || null, hint: { season: v.season, episode: v.episode }, noWholePacks: true, signal, ...(tvPrefs().debrid ? {} : { services: [] }) }).catch(() => null);
    if (!pick || signal.aborted) return;
    found++; if (claimed.has(key)) return; claimed.add(key);
    try {
      const best = pick.stream.release as TvRelease;
      const dir = await import('../downloads/layoutRuntime').then((L) => L.dirForMeta({ imdbId: f.id, title: m.name, season: v.season }, { year: m.year })).catch(() => undefined);
      const tmeta = { imdbId: f.id, title: m.name, season: v.season, episode: v.episode, cover: m.poster, provider: best.provider, hash: best.hash, fileIdx: best.fileIdx };
      const add = pick.kind === 'debrid' ? (await import('../downloads/viaDebrid')).addDebridLink(pick, { meta: tmeta, dir })
        : getEngine().add({ ...(dir ? { dir } : {}), source: best.url ? { url: best.url, ...(best.headers ? { headers: best.headers } : {}) } : { magnet: magnetOf(best) }, name: best.url ? best.title : undefined, sequential: !!best.url, files: !best.url && best.fileIdx !== undefined ? [best.fileIdx] : undefined, meta: tmeta });
      await AS.withTimeout(add, AS.ENQUEUE_TIMEOUT_MS);
      const after = followOf(f.id); if (after) saveFollow(AS.recordGrab(after, key, AS.epLabel(v)));
      n++; toast(t('tvAutoAdded', { title: m.name, s: v.season, e: v.episode }));
    } catch { /* looked for again next time */ } finally { claimed.delete(key); }
  })));
  // (The cursor moves past the episodes fetched or had, up to the first one that was not — looked for again next time.)
  const keys = new Set(followOf(f.id)?.grabbedKeys ?? []); let cursor = { season: f.season, episode: f.episode };
  for (const v of due) { if (keys.has(AS.grabKey(f.id, v.season, v.episode)) || taskFor(tasks, f.id, v.season, v.episode)) cursor = { season: v.season, episode: v.episode + 1 }; else break; }
  patch(f.id, { ...cursor, ...(attempted > 0 && found === 0 ? { lastError: 'none' as const } : found ? { lastError: null } : {}) });
  return n;
}
/** A follow was made or changed: the clock looks at the list again. */
export function startTvAuto(): void { void import('../check/clock').then((m) => m.poke()).catch(() => undefined); }
