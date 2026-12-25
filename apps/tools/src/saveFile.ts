// A file made here, saved where the device keeps such files.
import { t } from './i18n';
import { ktPlugin } from './native';
import { canShareFiles, shareFiles } from './ui/shareMany';

type Desk = { saveBytes?(o: { dir: string; name: string; b64: string }): Promise<{ path: string }>; revealPath?(p: string): Promise<unknown> }; type Phone = { saveText?(o: { name: string; text: string; b64: string }): Promise<{ path: string }> };
const b64Of = (b: Blob): Promise<string> => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] ?? ''); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
/** Among the downloads: the app's folder there on a computer and a phone, wherever the browser puts it on the web. */
export async function saveFile(file: Blob, name: string): Promise<{ path?: string; act?: { label: string; icon: string; run: () => void } } | null> {
  const d = (window as unknown as { kurokawaTools?: Desk }).kurokawaTools; if (d?.saveBytes) { const { path } = await d.saveBytes({ dir: '', name, b64: await b64Of(file) }); return { path, ...(d.revealPath ? { act: { label: t('showInFolder'), icon: 'folder', run: () => void d.revealPath!(path) } } : {}) }; }
  const p = ktPlugin() as unknown as Phone | null; if (p?.saveText) { const { path } = await p.saveText({ name, text: '', b64: await b64Of(file) }); return { path, ...(canShareFiles() ? { act: { label: t('share'), icon: 'share', run: () => void shareFiles([path]).catch(() => undefined) } } : {}) }; }
  (await import('./capture/webkeep')).download(file, name); return {};
}
