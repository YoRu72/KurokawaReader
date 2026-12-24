// The free space where downloads go: the folder chosen, else the app's own. −1 when the device does not say.
import { getSettings } from '../settings';
import { ktPlugin } from '../native';
import { layoutNow } from './layoutRuntime';
export async function freeSpace(): Promise<number> {
  try {
    const d = window.kurokawaTools as { defaultDir?(): Promise<string> } | undefined; const p = ktPlugin() as unknown as { defaultDir?(): Promise<{ dir: string }> } | null;
    const dir = layoutNow()?.root ?? (getSettings().downloadDir || (d ? await d.defaultDir?.() : (await p?.defaultDir?.())?.dir)); return dir && typeof dir === 'string' ? await (await import('../archives')).freeSpaceAt(dir) : -1;
  } catch { return -1; }
}
