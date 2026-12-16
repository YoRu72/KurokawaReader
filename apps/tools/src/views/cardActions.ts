// A title card's own menu rows (Harbor's card menu): mark watched or unwatched, the watchlist (AniList's Planning for an
// anime), new episodes downloaded by themselves, the title's page in the browser, «Share as link» and, on a «continue
// watching» card that streams, its link copied. Each change is offered back with Undo. The anime rows that write to
// AniList are there only while an AniList account is linked (nothing is sent otherwise).
import { toast } from '../ui/dom';
import { t } from '../i18n';
import { offerUndo } from '../ui/undo';
import { getSettings } from '../settings';
import { shareLinkOf } from '../library/titleLink';
import type { ColItem } from '../library/collections';
import type { MenuRow } from './libraryUi';

type Item = Omit<ColItem, 'added'>;
const named = (s: string) => `⁨${s}⁩`;
const fail = (e: unknown) => toast(String((e as Error)?.message ?? e), 'error');
const remount = () => window.dispatchEvent(new Event('kt:remount'));

/** Text to the clipboard (a hidden text box when the clipboard API is refused). */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* below */ }
  try { const a = document.createElement('textarea'); a.value = text; a.style.position = 'fixed'; a.style.opacity = '0'; document.body.append(a); a.select(); const ok = document.execCommand('copy'); a.remove(); return ok; } catch { return false; }
}
/** «Share as link»: the system's share sheet where there is one (a phone), else the link copied. */
export async function shareTitle(item: Item): Promise<void> {
  const link = shareLinkOf(item); if (!link) return;
  const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
  if (nav.share && !document.documentElement.classList.contains('pc')) { try { await nav.share({ title: item.name, text: link }); return; } catch (e) { if ((e as Error)?.name === 'AbortError') return; } }
  toast(await copyText(link) ? t('cmLinkCopied') : t('cmCopyFailed'), 'info', 3000);
}
/** The title's page on the web: AniList for an anime, IMDb for a title with an IMDb id. */
export function webPageOf(item: Item): string | null {
  if (item.kind === 'anime') return /^\d+$/.test(item.id) ? `https://anilist.co/anime/${item.id}` : null;
  return /^tt\d+$/.test(item.id) ? `https://www.imdb.com/title/${item.id}/` : null;
}

/* ---------- TV & films (kept on the device: tv/library.ts) ---------- */
async function tvRows(item: Item): Promise<MenuRow[]> {
  const lib = await import('../tv/library'); const type = item.type ?? 'series'; const series = type === 'series';
  const rows: MenuRow[] = [];
  const onWl = lib.inWatchlist(item.id);
  rows.push({ icon: onWl ? 'check' : 'bookmark', label: onWl ? t('cmWlRemove') : t('tvAddWatchlist'), run: () => {
    const m = { id: item.id, type, name: item.name, poster: item.poster, year: item.year, imdbRating: item.rating, genres: [] };
    const on = lib.toggleWatchlist(m); remount();
    offerUndo(on ? t('tvAddedWl') : t('tvRemovedWl'), () => { lib.toggleWatchlist(m); remount(); });
  } });
  // (A series' own mark stands for «all watched»; «Mark all watched» also marks each aired episode.)
  const watched = lib.isSeen(item.id);
  rows.push({ icon: watched ? 'eyeOff' : 'eye', label: watched ? t('cmUnwatched') : series ? t('cmAllWatched') : t('cmWatched'), run: () => void (async () => {
    const was = { ...lib.seen() };
    if (!series) lib.setSeen(item.id, !watched);
    else if (watched) { for (const k of Object.keys(lib.seen())) if (k === item.id || k.startsWith(`${item.id}:`)) lib.setSeen(k, false); }
    else { const cm = await import('../tv/cinemeta'); const m = await cm.meta('series', item.id); for (const v of (m.videos ?? []).filter((x) => x.season > 0 && cm.aired(x))) lib.markWatched(item.id, v.season, v.episode); lib.setSeen(item.id, true); }
    remount();
    offerUndo(watched ? t('cmMarkedUnwatched', { name: named(item.name) }) : t('cmMarkedWatched', { name: named(item.name) }), () => { lib.putSeen(was); remount(); });
  })().catch(fail) });
  if (series && getSettings().addons.includes('tv')) {
    const f = lib.followOf(item.id); const on = !!f?.enabled;
    rows.push({ icon: on ? 'bell' : 'download', label: on ? t('cmAutoStop') : t('cmAutoStart'), run: () => void (async () => {
      if (on && f) { lib.dropFollow(item.id); offerUndo(t('cmAutoStopped', { name: named(item.name) }), () => { lib.saveFollow(f); void import('../tv/auto').then((a) => a.startTvAuto()); }); return; }
      const cm = await import('../tv/cinemeta'); const { tvPrefs } = await import('../tv/torrentio'); const m = await cm.meta('series', item.id);
      const last = lib.lastSeen(m); const latest = (m.videos ?? []).filter((v) => v.season > 0 && cm.aired(v)).pop();
      // (From the episode after the last one seen, else after the latest out — as the title page's «Follow».)
      lib.saveFollow({ id: m.id, name: m.name, poster: m.poster, season: last?.season ?? latest?.season ?? 1, episode: (last ? last.episode : latest?.episode ?? 0) + 1, quality: tvPrefs().quality, enabled: true });
      const a = await import('../tv/auto'); a.startTvAuto();
      offerUndo(t('cmAutoStarted', { name: named(item.name) }), () => { lib.dropFollow(item.id); a.startTvAuto(); });
    })().catch(fail) });
  }
  return rows;
}

/* ---------- anime (AniList's list, when linked; the auto-download rules: anime/auto.ts) ---------- */
async function animeRows(item: Item): Promise<MenuRow[]> {
  const id = Number(item.id); if (!Number.isFinite(id) || id <= 0) return [];
  const al = await import('../anilist'); const rows: MenuRow[] = [];
  if (al.linked()) {
    const a = await al.media(id).catch(() => null);
    if (a) {
      const e = a.entry; const done = e?.status === 'COMPLETED';
      const write = async (want: import('../anilist').AlEntry, msg: string) => {
        const r = await al.saveOrQueue(id, want, e ?? null); remount();
        offerUndo(msg, () => void (e ? al.saveOrQueue(id, e, r.entry) : r.entry.id ? al.remove(r.entry.id) : Promise.resolve()).then(remount).catch(fail));
      };
      if (!e) rows.push({ icon: 'bookmark', label: t('cmPlanAdd'), run: () => void write({ status: 'PLANNING', progress: 0, score: 0 }, t('apAddedPlanning')).catch(fail) });
      else if (e.status === 'PLANNING' && e.id) { const eid = e.id; rows.push({ icon: 'check', label: t('cmPlanRemove'), run: () => void al.remove(eid).then(() => { remount(); offerUndo(t('cmPlanRemoved'), () => void al.saveOrQueue(id, { ...e, id: undefined }, null).then(remount).catch(fail)); }).catch(fail) }); }
      rows.push(done
        ? { icon: 'eyeOff', label: t('cmUnwatched'), run: () => void write({ ...e!, status: 'PLANNING', progress: 0 }, t('cmMarkedUnwatched', { name: named(item.name) })).catch(fail) }
        : { icon: 'eye', label: t('cmWatched'), run: () => void write({ status: 'COMPLETED', progress: a.episodes ?? e?.progress ?? 0, score: e?.score ?? 0, ...(e?.startedAt ? { startedAt: e.startedAt } : {}) }, t('cmMarkedWatched', { name: named(item.name) })).catch(fail) });
    }
  }
  if (getSettings().addons.includes('anime')) {
    const auto = await import('../anime/auto'); const r = auto.ruleOf(id); const on = !!r?.enabled;
    rows.push({ icon: on ? 'bell' : 'download', label: on ? t('cmAutoStop') : t('cmAutoStart'), run: () => void (async () => {
      if (on && r) { auto.dropRule(id); offerUndo(t('cmAutoStopped', { name: named(item.name) }), () => { auto.saveRule(r); auto.startAuto(); }); return; }
      // (The defaults of the auto-download page's «Add»: from the episode after the latest aired.)
      const full = await al.media(id); const aired = full.nextAiring ? full.nextAiring.episode - 1 : full.status === 'FINISHED' ? full.episodes ?? 0 : 0;
      auto.saveRule({ anilistId: full.id, title: full.title, cover: full.cover, resolution: getSettings().animeQuality ?? '', group: '', dub: 'any', require: '', avoid: '', next: aired + 1, enabled: true });
      auto.startAuto();
      offerUndo(t('cmAutoStarted', { name: named(item.name) }), () => { auto.dropRule(id); auto.startAuto(); });
    })().catch(fail) });
  }
  return rows;
}

/** The rows of a title's card (async: an anime's list entry is read first — kept by the AniList layer). */
export async function titleRows(item: Item): Promise<MenuRow[]> {
  const rows = await (item.kind === 'anime' ? animeRows(item) : tvRows(item)).catch(() => [] as MenuRow[]);
  const web = webPageOf(item);
  if (web) rows.push({ icon: 'external', label: t('openInBrowser'), run: () => void import('../native').then((n) => n.openExternal(web)) });
  if (shareLinkOf(item)) rows.push({ icon: 'share', label: t('cmShareLink'), run: () => void shareTitle(item) });
  return rows;
}

/** A «continue watching» card's «Copy stream link»: the address it played, or its download's magnet / link. Only for
 *  a video remembered under an address or a download (a local file has nothing to share). */
export function streamLinkRow(memKey: string | undefined): MenuRow[] {
  if (!memKey || !/^(https?:|magnet:|stream:\/)/i.test(memKey)) return [];
  return [{ icon: 'link', label: t('cmCopyStream'), run: () => void (async () => {
    let link: string | undefined = /^(https?:|magnet:)/i.test(memKey) ? memKey : undefined;
    if (!link) {
      const id = memKey.slice('stream:/'.length).split('/')[0];
      const { getEngine } = await import('../engine'); const task = (await getEngine().list().catch(() => [])).find((x) => x.id === id);
      const src = task?.source as { magnet?: string; url?: string } | undefined; link = src?.magnet ?? src?.url;
    }
    if (!link) { toast(t('cmNoStream'), 'error'); return; }
    toast(await copyText(link) ? t('cmLinkCopied') : t('cmCopyFailed'), 'info', 3000);
  })().catch(fail) }];
}
