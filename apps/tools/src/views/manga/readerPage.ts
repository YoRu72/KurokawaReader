// One page out of the reader: saved, shared, copied, or made the work's cover. A phone's go into its gallery, a computer's
// under the download folder, the web build hands over a file.
import { t } from '../../i18n';
import { ktPlugin } from '../../native';
import { h, openSheet, toast } from '../../ui/dom';
import { canShareFiles, shareFiles } from '../../ui/shareMany';
import { dropCover, keepPage } from '../../manga/covers';
import { infoOf, setCover } from '../../manga/known';
import { readerPrefs } from '../../manga/readerPrefs';
import type { Work } from '../../manga/types';
import { WHOLE, type Piece } from '../../../../../shared/comic-ts/process';
import { action, darkSheets, glyph, isPc, num } from './readerUi';

type Plug = { writeTempBytes?(o: { name: string; b64: string; sub: string }): Promise<{ path: string }>; mediaSave?(o: { id: string; paths: string[]; album: string }): Promise<{ saved?: string[]; failed?: { why?: string }[] }>; deletePath?(o: { path: string }): Promise<unknown>; copyImage?(o: { path: string; title: string }): Promise<unknown> };
type Desk = { saveBytes?(o: { dir: string; name: string; b64: string }): Promise<{ path: string }>; revealPath?(p: string): Promise<unknown> };
const plug = (): Plug | null => { const p = ktPlugin() as unknown as Plug | null; return p?.writeTempBytes ? p : null; };
const desk = (): Desk | null => { const d = (window as unknown as { kurokawaTools?: Desk }).kurokawaTools; return d?.saveBytes ? d : null; };
/** Fit for a file's or a folder's name on every system. */
const safe = (s: string): string => s.replace(/[\\/:*?"<>|\u0000-\u001f\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '') || 'Manga';
const EXT: Record<string, string> = { 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'image/bmp': 'bmp' };
const b64Of = (b: Blob): Promise<string> => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] ?? ''); r.onerror = () => no(r.error); r.readAsDataURL(b); });

/** The page as it is shown: trimmed, one half, turned. */
async function shownBlob(b: Blob, p: Piece): Promise<Blob> {
  const m = await createImageBitmap(b), [x, y, w, hh] = [p.crop[0] * m.width, p.crop[1] * m.height, Math.max(1, p.crop[2] * m.width), Math.max(1, p.crop[3] * m.height)].map(Math.round), side = p.rotate % 2 === 1;
  const c = document.createElement('canvas'); c.width = side ? hh : w; c.height = side ? w : hh; const g = c.getContext('2d')!; g.translate(c.width / 2, c.height / 2); g.rotate((p.rotate * Math.PI) / 2); g.drawImage(m, x, y, w, hh, -w / 2, -hh / 2, w, hh); m.close();
  return new Promise((ok, no) => { c.toBlob((o) => (o ? ok(o) : no(new Error('no picture'))), b.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.95); });
}
export interface PageOut { work: Work; title: string; /** «Chapter 12», for the file's name. */ chapter: string; page: number; piece: Piece; blob: () => Promise<Blob> }
const nameOf = (o: PageOut, b: Blob): string => `${safe(`${o.title} - ${o.chapter} - ${String(o.page + 1).padStart(3, '0')}`)}.${EXT[b.type] ?? 'jpg'}`;
const temp = async (p: Plug, name: string, b: Blob): Promise<string> => (await p.writeTempBytes!({ name, b64: await b64Of(b), sub: 'pages' })).path;
const failed = (): void => toast(t('mrPageFailed'), 'error', 4000);

export async function savePage(o: PageOut): Promise<void> {
  try {
    const b = await o.blob(), name = nameOf(o, b), folder = readerPrefs().folders ? safe(o.title) : null; const d = desk();
    if (d) { const { path } = await d.saveBytes!({ dir: folder ? `Manga pages/${folder}` : 'Manga pages', name, b64: await b64Of(b) }); toast(t('mrPageSaved'), 'info', 4000, d.revealPath ? { label: t('showInFolder'), run: () => void d.revealPath!(path) } : undefined); return; }
    const p = plug();
    if (p?.mediaSave) { const path = await temp(p, name, b); try { const r = await p.mediaSave({ id: `page-${Date.now()}`, paths: [path], album: folder ?? 'Kurokawa' }); if (r.failed?.length || !r.saved?.length) throw new Error('not saved'); } finally { void p.deletePath?.({ path }).catch(() => undefined); } } else (await import('../../capture/webkeep')).download(b, name);
    toast(t('mrPageSaved'));
  } catch { failed(); }
}
export async function sharePage(o: PageOut): Promise<void> {
  try {
    const b = await o.blob(), name = nameOf(o, b), p = plug(); if (p && canShareFiles()) { await shareFiles([await temp(p, name, b)]); return; }
    const files = [new File([b], name, { type: b.type || 'image/jpeg' })]; if (!navigator.canShare?.({ files })) { await savePage(o); return; } await navigator.share({ files });
  } catch (e) { if ((e as Error)?.name !== 'AbortError') failed(); }
}
async function png(b: Blob): Promise<Blob> { return b.type === 'image/png' ? b : shownPng(b); }
async function shownPng(b: Blob): Promise<Blob> { const m = await createImageBitmap(b), c = document.createElement('canvas'); c.width = m.width; c.height = m.height; c.getContext('2d')!.drawImage(m, 0, 0); m.close(); return new Promise((ok, no) => { c.toBlob((x) => (x ? ok(x) : no(new Error('no png'))), 'image/png'); }); }
export async function copyPage(o: PageOut): Promise<void> {
  try {
    const p = plug(); if (p?.copyImage) { const b = await o.blob(); await p.copyImage({ path: await temp(p, nameOf(o, b), b), title: o.title }); } else await navigator.clipboard.write([new ClipboardItem({ 'image/png': o.blob().then(png) })]); toast(t('copied'));
  } catch { failed(); }
}
export async function pageAsCover(o: PageOut): Promise<void> {
  try {
    const was = (await infoOf(o.work.key)).cover ?? null, key = await keepPage(o.work.key, await o.blob()); await setCover(o.work.key, key); let back = false;
    toast(t('mrCoverSet'), 'info', 6000, { label: t('undo'), run: () => { back = true; void setCover(o.work.key, was).then(() => dropCover(key)); } });
    if (was?.startsWith('page:')) setTimeout(() => { if (!back) void dropCover(was); }, 7000);
  } catch { failed(); }
}

/** What a long press on a page (a right click) offers. */
export function pageMenu(o: PageOut, at?: Event): void {
  const sh = openSheet(t('mrPageN', { n: num(o.page + 1) }), t('close'), { stack: true, at: isPc() ? at : undefined, menu: true }); darkSheets(); const list = h('div', { class: 'dest-list mr-menu' }); sh.body.append(list);
  const cut = o.piece.rotate !== 0 || o.piece.crop.some((x, i) => Math.abs(x - WHOLE.crop[i]) > 0.001); const src = o.blob;
  const row = (ic: string, label: string, run: (o: PageOut) => void): HTMLElement => h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); if (!cut) { run(o); return; } which(run); } }, glyph(ic), h('span', { class: 'grow' }, label));
  // (A page shown trimmed, halved or turned: which of the two pictures.)
  const which = (run: (o: PageOut) => void): void => { const w = openSheet(t('mrWhich'), t('close'), { stack: true }); darkSheets(); w.actions.append(action(t('mrWhole'), () => { w.close(); run(o); }), action(t('mrAsShown'), () => { w.close(); run({ ...o, blob: async () => shownBlob(await src(), o.piece) }); })); };
  list.append(row('download', t('mrSavePage'), (x) => void savePage(x)), row('share', t('share'), (x) => void sharePage(x)), row('copy', t('copy'), (x) => void copyPage(x)), row('images', t('mrSetCover'), (x) => void pageAsCover(x)));
}
