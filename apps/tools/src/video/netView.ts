// How a network folder is shown in the Videos page (WebDAV, SMB, FTP, SFTP): sorted by name, date or size, either way,
// folders first; files and folders whose names start with a dot hidden unless chosen; pictures of the videos only when
// chosen (each one reads part of the video over the network). One choice for every network folder, kept here.
export interface NetView { sort: 'name' | 'date' | 'size'; desc: boolean; hidden: boolean; thumbs: boolean }
const KEY = 'kt.videos.netView';
export const netView = (): NetView => { try { return { sort: 'name', desc: false, hidden: false, thumbs: false, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<NetView>) }; } catch { return { sort: 'name', desc: false, hidden: false, thumbs: false }; } };
export const setNetView = (o: Partial<NetView>): void => { try { localStorage.setItem(KEY, JSON.stringify({ ...netView(), ...o })); } catch { /* full */ } };

/** `xs` as the view shows them: hidden ones left out (unless chosen), folders first, then by the order chosen. */
export function arrange<T extends { name: string; folder: boolean; size?: number; mtime?: number }>(xs: T[], v: NetView = netView()): T[] {
  const by = (a: T, b: T): number => v.sort === 'date' ? (a.mtime ?? 0) - (b.mtime ?? 0) : v.sort === 'size' ? (a.size ?? 0) - (b.size ?? 0) : a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  return xs.filter((x) => v.hidden || !x.name.startsWith('.')).sort((a, b) => Number(b.folder) - Number(a.folder) || (v.desc ? -by(a, b) : by(a, b)) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}
