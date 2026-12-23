// What is inside each place of the bar: its tabs (Anime: Discover, Season, Schedule…), a storage of Files, a page of
// Settings — each with its name, its icon and its address. One table for everything that offers them: the menu of a held
// place (ui/holdMenu.ts), the open place tapped again (ui/placeAgain.ts), the search of the whole app (views/findAll.ts).
// A new section adds one line here. The names are the strings' keys, so the table is plain data (tests/navplaces.cjs).
export interface InnerPlace { key: string; /** Its name: a string's key… */ name?: string; /** …or its own words (a storage, a search made before). */ text?: string; icon: string; path: string }
/** What is there on this device: the add-ons, the shell, the accounts signed in. */
export interface PlaceEnv { addons: string[]; platform: string; anilist: boolean; mal: boolean; /** The storages of Files, once known. */ volumes?: { name: string; path: string; removable?: boolean }[]; /** Searches made before, newest first. */ recent?: Record<string, string[]> }

const tab = (base: string, key: string, name: string, icon: string): InnerPlace => ({ key, name, icon, path: `${base}?tab=${key}` });
const again = (base: string, words: string[] = []): InnerPlace[] => words.slice(0, 5).map((q) => ({ key: `q:${q}`, text: q, icon: 'history', path: `${base}?q=${encodeURIComponent(q)}` }));

/** The places inside `id`, in the order its own page has them; the first is its start. */
export function innerPlaces(id: string, env: PlaceEnv): InnerPlace[] {
  const has = (a: string) => env.addons.includes(a); const app = env.platform === 'android' || env.platform === 'desktop';
  switch (id) {
    case 'downloads': return [
      { key: 'all', name: 'filterAll', icon: 'download', path: '/' },
      { key: 'active', name: 'filterActive', icon: 'play', path: '/?f=active' },
      { key: 'done', name: 'filterDone', icon: 'check', path: '/?f=done' },
      { key: 'failed', name: 'filterFailed', icon: 'alert', path: '/?f=failed' }];
    case 'anime': return [
      tab('/anime', 'discover', 'tvDiscover', 'star'), tab('/anime', 'season', 'animeSeason', 'calendar'), tab('/anime', 'schedule', 'animeSchedule', 'clock'), tab('/anime', 'list', 'animeMyList', 'bookmark'),
      ...(env.mal ? [{ key: 'mal', text: 'MyAnimeList', icon: 'bookmarkAdd', path: '/anime?tab=mal' }] : []),
      tab('/anime', 'library', 'animeLibrary', 'library'), ...(app ? [tab('/anime', 'downloads', 'navDownloads', 'download')] : []), ...(env.anilist ? [tab('/anime', 'diary', 'animeDiary', 'chart')] : [])];
    case 'tv': return [tab('/tv', 'discover', 'tvDiscover', 'star'), tab('/tv', 'browse', 'tvBrowse', 'grid'), tab('/tv', 'schedule', 'animeSchedule', 'clock'), tab('/tv', 'watchlist', 'tvWatchlist', 'bookmark'), ...(app ? [tab('/tv', 'disk', 'dskTab', 'storage'), tab('/tv', 'downloads', 'navDownloads', 'download')] : [])];
    case 'manga': return ([['discover', 'tvDiscover', 'star'], ['library', 'animeLibrary', 'library'], ['updates', 'mgsUpdates', 'bell'], ['downloads', 'navDownloads', 'download'], ['extensions', 'mfExt', 'puzzle']] as const).map(([key, name, icon]) => ({ key, name, icon, path: `/manga/${key}` }));
    case 'videos': return [
      tab('/videos', 'phone', env.platform === 'android' ? 'videosPhone' : 'videosFiles', 'folder'), tab('/videos', 'recent', 'videosRecent', 'history'), tab('/videos', 'playlists', 'videosPlaylists', 'list'),
      ...(app ? [tab('/videos', 'shorts', 'vlShorts', 'film')] : []), tab('/videos', 'servers', 'videosServers', 'cloud'), ...(has('video') ? [tab('/videos', 'followed', 'videosFollowed', 'bell')] : [])];
    case 'fonts': return [{ key: 'mine', name: 'fpMine', icon: 'type', path: '/fonts' }, tab('/fonts', 'find', 'fpFind', 'search'), tab('/fonts', 'needed', 'fpNeeded', 'list')];
    case 'capture': return [tab('/capture', 'episodes', 'capEpisodes', 'film'), tab('/capture', 'gallery', 'capGallery', 'images'), tab('/capture', 'editor', 'capEditor', 'scissors')];
    case 'files': return (env.volumes ?? []).map((v) => ({ key: v.path, text: v.name, icon: v.removable ? 'archive' : 'storage', path: `/files?p=${encodeURIComponent(v.path)}` }));
    case 'search': return again('/search', env.recent?.torrents);
    case 'subs': return again('/subs', env.recent?.subs);
    case 'settings': return [
      { key: 'home', name: 'navSettings', icon: 'settings', path: '/settings' }, { key: 'downloads', name: 'setBandDownloads', icon: 'download', path: '/settings/downloads' },
      ...(has('player') ? [{ key: 'player', name: 'playerSection', icon: 'playCircle', path: '/settings/player' }] : []),
      { key: 'addons', name: 'addons', icon: 'puzzle', path: '/settings/addons' }, { key: 'appearance', name: 'setBandAppearance', icon: 'brightness', path: '/settings/appearance' }];
    default: return [];
  }
}
const parts = (path: string): [string, URLSearchParams] => { const [p, q] = path.split('?'); return [p || '/', new URLSearchParams(q ?? '')]; };
/** Whether `path` is one of the section's own tabs (or its plain start), not a page opened from one. */
export function isTabOf(path: string, list: InnerPlace[], root: string): boolean {
  if (path === root || list.some((x) => x.path === path)) return true;
  // (A search typed in the section stands in its address with its tab; a server's folder, a playlist, a storage's folder are pages.)
  const [p, q] = parts(path); const [rp] = parts(root); if (p !== rp) return false;
  return [...q.keys()].every((k) => k === 'tab' || k === 'q' || k === 'f') && !/^(user|notifs|finduser|compare|person|episode|queue)$/.test(q.get('tab') ?? '');
}
/** Which of the places the address stands on, −1 when none is. */
export function placeAt(path: string, list: InnerPlace[]): number {
  const exact = list.findIndex((x) => x.path === path); if (exact >= 0) return exact;
  const [p, q] = parts(path); return list.findIndex((x) => { const [xp, xq] = parts(x.path); return xp === p && !!xq.get('tab') && xq.get('tab') === q.get('tab'); });
}
