// A saved frame on a computer: written to <download folder>/Screenshots/<Show>/<name> (kt:saveBytes makes the folder on
// the first one), then a card at the top for 3 s — the picture, «Saved to <Show>», Open and Show in folder.
import { h } from '../../ui/dom';
import { t } from '../../i18n';
import { titleKeyOf, type PlayerSource } from '../source';
import { pcIcon } from './icons';

export type ShotDesk = { saveBytes(o: { dir: string; name: string; b64: string }): Promise<{ path: string }>; openPath?(p: string): Promise<unknown>; revealPath?(p: string): Promise<unknown> };
const HOLD_MS = 3000;

/** A file-name-safe show name: the series title, else the title's key (a file's own name without its folder or type). */
export function shotShow(src: PlayerSource): string {
  const m = src.task?.meta ?? src.meta; let s = (m?.title ?? '').trim();
  if (!s) { const k = titleKeyOf(src); s = /[\\/]/.test(k) ? k.split(/[\\/]/).filter(Boolean).pop()!.replace(/\.[^.]+$/, '') : k; }
  return s.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').slice(0, 80).replace(/[. ]+$/, '').trim() || 'Kurokawa';
}

const b64Of = (b: Blob): Promise<string> => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).replace(/^data:[^,]*,/, '')); r.onerror = () => rej(r.error); r.readAsDataURL(b); });

/** Writes the picture and shows the card; the saved file's path. */
export async function savePcShot(root: HTMLElement, desk: ShotDesk, src: PlayerSource, blob: Blob, name: string): Promise<string> {
  const show = shotShow(src);
  const { path } = await desk.saveBytes({ dir: `Screenshots/${show}`, name, b64: await b64Of(blob) });
  shotCard(root, desk, blob, show, path); return path;
}

export function shotCard(root: HTMLElement, desk: ShotDesk, blob: Blob, show: string, path: string): void {
  root.querySelector('.pcx-shot')?.dispatchEvent(new Event('kt-gone'));
  const url = URL.createObjectURL(blob); let timer = 0; let over = false; let keys = false;
  const act = (cls: string, label: string, ic: SVGElement | null, run: () => Promise<unknown> | undefined) =>
    h('button', { type: 'button', class: `pcx-shot-b ${cls}`, onclick: () => { void run()?.catch(() => undefined); } }, ...(ic ? [ic] : []), h('span', null, label));
  const card = h('div', { class: 'pcx-shot', role: 'status', 'aria-live': 'polite' },
    h('img', { class: 'pcx-shot-img', src: url, alt: '' }),
    h('span', { class: 'pcx-shot-t', dir: 'auto' }, t('shotSavedTo', { show })),
    ...(desk.openPath ? [act('pcx-shot-open', t('open'), null, () => desk.openPath!(path))] : []),
    ...(desk.revealPath ? [act('pcx-shot-dir', t('showInFolder'), pcIcon('folderOpen', 12, 2.2), () => desk.revealPath!(path))] : []));
  const gone = () => { window.clearTimeout(timer); card.remove(); URL.revokeObjectURL(url); };
  const leave = () => { card.classList.add('out'); timer = window.setTimeout(gone, 200); };
  // (Kept while the pointer is on it or a key has moved into it — not by the focus a click leaves.)
  const arm = () => { window.clearTimeout(timer); card.classList.remove('out'); if (!over && !keys) timer = window.setTimeout(leave, HOLD_MS); };
  card.addEventListener('kt-gone', gone);
  card.addEventListener('pointerenter', () => { over = true; arm(); }); card.addEventListener('pointerleave', () => { over = false; arm(); });
  card.addEventListener('focusin', (e) => { keys = (e.target as Element).matches(':focus-visible'); arm(); }); card.addEventListener('focusout', (e) => { if (!card.contains(e.relatedTarget as Node | null)) { keys = false; arm(); } });
  root.append(card); arm();
}
