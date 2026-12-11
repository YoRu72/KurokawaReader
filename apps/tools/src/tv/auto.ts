// Followed series: every aired episode past the last one fetched is looked for among the stream sources and the
// download picked as Harbor's auto-download does (src/streams/autoDownload.ts): a cached stream through the debrid
// service as one direct file first, then a torrent (only that episode's file from a season pack); one not out yet
// in a usable form waits for the next check. Checked shortly after the app opens and every hour.
import { toast } from '../ui/dom';
import { t } from '../i18n';
import { getEngine } from '../engine';
import { magnetOf } from '../anime/providers';
import { follows, saveFollow, type Follow } from './library';
import { meta, aired } from './cinemeta';
import { tvPrefs, type TvRelease } from './torrentio';

let busy = false;
export async function checkFollows(quiet = true): Promise<number> {
  if (busy) return 0; busy = true; let n = 0;
  try {
    for (const f of follows().filter((x) => x.enabled)) {
      let m; try { m = await meta('series', f.id); } catch { continue; }
      let next: Follow = { ...f };
      for (const v of (m.videos ?? []).filter((x) => x.season > 0 && (x.season > f.season || (x.season === f.season && x.episode >= f.episode)) && aired(x))) {
        // (Every source the «Ask for streams from» setting allows — the built-in torrents, the add-ons, the plugins.)
        const items = await (async () => { const { gather } = await import('../streams/gather'); const s = await gather({ kind: 'title', type: 'series', metaId: f.id, season: v.season, episode: v.episode, videoId: v.id, tmdbId: m.tmdb }); await s.done; return s.items(); })().catch(() => []);
        const { resolveBestDownload } = await import('../streams/autoDownload');
        const pick = await resolveBestDownload(items, { allowP2p: true, maxHeight: Number(f.quality || tvPrefs().quality) || null, hint: { season: v.season, episode: v.episode }, ...(tvPrefs().debrid ? {} : { services: [] }) });
        if (!pick) break;
        const best = pick.stream.release as TvRelease;
        const dir = await import('../downloads/layoutRuntime').then((L) => L.dirForMeta({ imdbId: f.id, title: m.name, season: v.season }, { year: m.year })).catch(() => undefined);
        const tmeta = { imdbId: f.id, title: m.name, season: v.season, episode: v.episode, cover: m.poster, provider: best.provider, hash: best.hash, fileIdx: best.fileIdx };
        if (pick.kind === 'debrid') await (await import('../downloads/viaDebrid')).addDebridLink(pick, { meta: tmeta, dir });
        else await getEngine().add({ ...(dir ? { dir } : {}), source: best.url ? { url: best.url, ...(best.headers ? { headers: best.headers } : {}) } : { magnet: magnetOf(best) }, name: best.url ? best.title : undefined, sequential: !!best.url, files: !best.url && best.fileIdx !== undefined ? [best.fileIdx] : undefined, meta: tmeta });
        n++; toast(t('tvAutoAdded', { title: m.name, s: v.season, e: v.episode }));
        next = { ...next, season: v.season, episode: v.episode + 1 };
      }
      saveFollow({ ...next, at: Date.now() });
    }
  } finally { busy = false; }
  if (!quiet && !n) toast(t('autoNothingNew'));
  return n;
}
let timer = 0;
export function startTvAuto(): void { window.clearInterval(timer); if (!follows().some((f) => f.enabled)) return; setTimeout(() => void checkFollows(), 40000); timer = window.setInterval(() => void checkFollows(), 60 * 60000); }
