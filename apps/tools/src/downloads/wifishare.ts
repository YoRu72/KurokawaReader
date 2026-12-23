// Files handed to another phone or computer over Wi-Fi (a web share): the app serves them at an address shown as a QR
// code and as text; the other device opens it in its browser. Asked for from Downloads (finished tasks), Videos and
// Files (paths); its sheet and page load when it is opened (wifiSheet.ts, wifiPage.ts).
import { ktPlugin } from '../native';
import type { Task } from '../engine/types';
import { localPathOf } from '../engine/localPath';

/** How a share stands (KtShare.java's status, wifisend.rs's). */
export type WifiShare = {
  running: boolean; /** It ended by itself: nobody asked for anything for half an hour. */ idle?: boolean; url: string | null;
  files: number; bytes: number; sent: number; /** Devices that opened it. */ hits: number; received: number; /** Files sent back. */ got: number;
  upload: boolean; /** Where those land. */ into: string; /** The paths the app asked for. */ chosen: string[];
};
export type WifiShareApi = {
  shareWifi(o: { paths: string[]; names: string[]; page: string; units: string[]; into: string; note: Record<'title' | 'sent' | 'got' | 'stop' | 'channel', string> } | { paths: string[]; names: string[]; add: true } | { upload: boolean }): Promise<WifiShare>;
  shareWifiStop(): Promise<void>; shareWifiStatus(): Promise<WifiShare>;
};
export const wifiShareApi = (): WifiShareApi | null => { const d = window.kurokawaTools as unknown as Partial<WifiShareApi> | undefined; if (d?.shareWifi) return d as WifiShareApi; const p = ktPlugin() as unknown as Partial<WifiShareApi> | null; return p?.shareWifi ? (p as WifiShareApi) : null; };
export const canShareWifi = (): boolean => !!wifiShareApi();

export interface ShareItem { path: string; name: string }

/** The finished files of these tasks, as paths the server reads. */
export function filesOf(tasks: Task[]): { paths: string[]; names: string[] } {
  const paths: string[] = []; const names: string[] = [];
  for (const x of tasks) {
    if (x.state !== 'done' || !x.dir || x.dir.startsWith('content:')) continue; const dir = x.dir.replace(/[\\/]$/, '');
    const picked = x.files.filter((f) => f.priority > 0); const list = picked.length ? picked : x.files;
    if (!list.length) { paths.push(`${dir}/${x.name}`); names.push(x.name); continue; }
    // (The same path the app opens the file by: a torrent's files already carry its folder — it was put in twice.)
    for (const f of list) { const p = localPathOf(x, f.index) ?? `${dir}/${f.path || x.name}`; paths.push(/^[\\/]{2}/.test(p) ? p : p.replace(/\/+/g, '/')); names.push(f.path.split(/[\\/]/).pop() || x.name); }
  }
  return { paths, names };
}

/** Files and folders by their paths (a folder's files keep its name in front). */
export async function shareWifiItems(items: ShareItem[]): Promise<void> { await (await import('./wifiSheet')).wifiSheet(items); }
/** The finished files of these tasks. */
export async function shareWifiSheet(tasks: Task[]): Promise<void> { const { paths, names } = filesOf(tasks); await shareWifiItems(paths.map((path, i) => ({ path, name: names[i] }))); }
