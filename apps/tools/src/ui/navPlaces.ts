// The places of the bottom bar (the side rail on a computer), each with its icon, its name's key and its page: those
// the installed add-ons bring, Settings last. The reader orders them and leaves some off (Settings → The app).
import type { Settings } from '../settings';
import { canBrowse } from '../browser';

export function navPlacesAll(s: Settings): [id: string, icon: string, key: string, path: string][] {
  return [
    ['downloads', 'download', 'navDownloads', '/'],
    ['search', 'search', 'navSearch', '/search'],
    ...(s.addons.includes('anime') ? [['anime', 'tv', 'navAnime', '/anime'] as [string, string, string, string]] : []),
    ...(s.addons.includes('manga') ? [['manga', 'book', 'navManga', '/manga'] as [string, string, string, string]] : []),
    ...(s.addons.includes('tv') ? [['tv', 'film', 'navTv', '/tv'] as [string, string, string, string]] : []),
    ...(s.addons.includes('player') && s.videosTab !== false ? [['videos', 'playCircle', 'navVideos', '/videos'] as [string, string, string, string]] : []),
    // (Capture: stills, grids and GIFs from episodes — the player's own, so there whenever the player is.)
    ...(s.addons.includes('player') ? [['capture', 'aperture', 'navCapture', '/capture'] as [string, string, string, string]] : []),
    ...(s.addons.includes('gif') ? [['gif', 'gif', 'navGif', '/gif'] as [string, string, string, string]] : []),
    ...(s.addons.includes('files') ? [['files', 'folder', 'navFiles', '/files'] as [string, string, string, string]] : []),
    ...(s.addons.includes('subtitles') ? [['subs', 'subtitles', 'navSubs', '/subs'] as [string, string, string, string]] : []),
    ...(s.addons.includes('fonts') ? [['fonts', 'type', 'navFonts', '/fonts'] as [string, string, string, string]] : []),
    // (The app's own browser: opened over the app, so it is no page here.)
    ...(canBrowse() ? [['browser', 'globe', 'navBrowser', ''] as [string, string, string, string]] : []),
    ['settings', 'settings', 'navSettings', '/settings'],
  ];
}

/** The places left off: the reader's own choice; until one is made, a phone leaves the browser off its bar (its button is on the Downloads page). */
export const hiddenPlaces = (s: Settings): string[] => s.navHidden ?? (window.kurokawaTools ? [] : ['browser']);

/** A name for the phone's bar where the place's own is too wide for its slot (six at 360 px): main.ts fitNavLabels. */
export const SHORT: Record<string, string> = { downloads: 'navDownloadsShort', search: 'navSearchShort', tv: 'navTvShort', capture: 'navCaptureShort', subs: 'navSubsShort', files: 'navFilesShort' };

/** A phone's bar: three to five places of the reader's choosing (four until chosen), the rest in its «≡» menu. */
export const BAR_MIN = 3; export const BAR_MAX = 5; const BAR_FIRST = 4;
/** The phone's bar split, from the places shown in the reader's order (Settings last): null when all fit on the bar and the
 *  reader arranged none of it. Arranged: his order, and out of it only what he put in the menu himself (`navOrder` names
 *  it) — a place that came since stands on the bar while there is room; an empty menu needs no «≡». */
export function phoneSplit<T extends [string, ...unknown[]]>(s: Settings, shown: T[]): { main: T[]; menu: T[] } | null {
  if (shown.length <= BAR_FIRST + 1) {
    if (!s.navMain) return null; const own = s.navMain.flatMap((id, i, all) => (all.indexOf(id) === i ? shown.filter((d) => d[0] === id) : [])); const left = shown.filter((d) => !own.includes(d));
    const out = left.filter((d) => s.navOrder?.includes(d[0])); const main = [...own, ...left.filter((d) => !out.includes(d))]; while (main.length < BAR_MIN && out.length) main.push(out.shift()!);
    return { main, menu: out };
  }
  const rest = shown.filter((d) => d[0] !== 'settings');
  const ids = s.navMain ? s.navMain.filter((id, i, all) => all.indexOf(id) === i && shown.some((d) => d[0] === id)).slice(0, BAR_MAX) : rest.slice(0, BAR_FIRST).map((d) => d[0]);
  // (A place gone — its add-on taken out, hidden, locked —: the next one stands in, never a bar of one or two.)
  for (const d of rest) if (ids.length < BAR_MIN && !ids.includes(d[0])) ids.push(d[0]);
  return { main: ids.map((id) => shown.find((d) => d[0] === id)!), menu: shown.filter((d) => !ids.includes(d[0])) };
}
/** `key` put at `to` in the list as the sheet shows it — the bar, a line ('|') where the menu begins, the menu. Never
 *  fewer than three on the bar, nor more than five: the one next to the line goes over instead, and where that leaves
 *  everything as it was, `key` goes one further, so a step is always a step. */
export function barMove(bar: string[], menu: string[], key: string, to: number): { bar: string[]; menu: string[] } {
  const list = [...bar, '|', ...menu]; const from = list.indexOf(key); if (from < 0) return { bar, menu };
  const was = JSON.stringify([bar, menu]); const dir = to < from ? -1 : 1; const least = Math.min(BAR_MIN, list.length - 1);
  for (let at = to; at >= 0 && at < list.length; at += dir) {
    const next = list.filter((x) => x !== key); next.splice(at, 0, key);
    const all = next.filter((x) => x !== '|'); const cut = Math.max(least, Math.min(BAR_MAX, next.indexOf('|'))); const r = { bar: all.slice(0, cut), menu: all.slice(cut) };
    if (JSON.stringify([r.bar, r.menu]) !== was) return r;
  }
  return { bar, menu };
}
