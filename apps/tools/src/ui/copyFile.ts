// A file put on the clipboard as a file, to be pasted into a chat or a folder: by the computer's shell, or the phone's
// plugin (a content address other apps may read). Not there (an older shell, the web build): no button offers it.
import { ktPlugin } from '../native';
type Desk = { copyFile?(path: string): Promise<void> }; type Plug = { copyFile?(o: { path: string }): Promise<void> };
const desk = (): Desk | undefined => (window as unknown as { kurokawaTools?: Desk }).kurokawaTools; const plug = (): Plug | null => ktPlugin() as unknown as Plug | null;
export const canCopyFile = (): boolean => typeof (desk() ?? plug())?.copyFile === 'function';
export async function copyFile(path: string): Promise<void> { const d = desk(); if (d?.copyFile) return d.copyFile(path); const p = plug(); if (!p?.copyFile) throw new Error('unsupported'); await p.copyFile({ path }); }
