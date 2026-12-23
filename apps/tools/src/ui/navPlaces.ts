// The places of the bottom bar (the side rail on a computer), each with its icon, its name's key and its page: those
// the installed add-ons bring, Settings last. The reader orders them and leaves some off (Settings → The app).
import type { Settings } from '../settings';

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
    ...(s.addons.includes('files') ? [['files', 'folder', 'navFiles', '/files'] as [string, string, string, string]] : []),
    ...(s.addons.includes('subtitles') ? [['subs', 'subtitles', 'navSubs', '/subs'] as [string, string, string, string]] : []),
    ['settings', 'settings', 'navSettings', '/settings'],
  ];
}

/** A phone's bar: this many main places at most, the rest (Settings among them) in its «≡» menu. */
export const BAR_MAX = 4;
/** The phone's bar split, from the places shown in the reader's order (Settings last): null when all fit on the bar. */
export function phoneSplit<T extends [string, ...unknown[]]>(s: Settings, shown: T[]): { main: T[]; menu: T[] } | null {
  if (shown.length <= BAR_MAX + 1) return null;
  const rest = shown.filter((d) => d[0] !== 'settings');
  const ids = s.navMain ? s.navMain.filter((id) => rest.some((d) => d[0] === id)).slice(0, BAR_MAX) : rest.slice(0, BAR_MAX).map((d) => d[0]);
  return { main: ids.map((id) => rest.find((d) => d[0] === id)!), menu: shown.filter((d) => !ids.includes(d[0])) };
}
