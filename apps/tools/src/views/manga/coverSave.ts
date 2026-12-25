// A cover out of the app: saved (one, or many into a folder named after the work), shared, copied. A phone's go into its
// gallery, a computer's under the download folder, the web build hands over a file, or one zip for many.
import { h, icon, toast } from '../../ui/dom';
import { shareFiles, canShareFiles } from '../../ui/shareMany';
import { t, localDigits } from '../../i18n';
import { ktPlugin } from '../../native';
import { pictureOnce } from '../../manga/covers';
import { UNKNOWN } from '../../manga/lang';
import type { Cover } from '../../manga/coverSet';
import type { Work } from '../../manga/types';

type Plug = { writeTempBytes?(o: { name: string; b64: string; sub: string }): Promise<{ path: string }>; mediaSave?(o: { id: string; paths: string[]; album: string }): Promise<{ saved?: string[]; failed?: { name?: string; why?: string }[] }>; deletePath?(o: { path: string }): Promise<unknown>; copyImage?(o: { path: string; title?: string }): Promise<void> };
type Desk = { saveBytes?(o: { dir: string; name: string; b64: string }): Promise<{ path: string }>; revealPath?(p: string): Promise<unknown> };
const plug = (): Plug | null => { const p = ktPlugin() as unknown as Plug | null; return p?.writeTempBytes ? p : null; };
const desk = (): Desk | null => { const d = (window as unknown as { kurokawaTools?: Desk }).kurokawaTools; return d?.saveBytes ? d : null; };
const ALBUM = 'Kurokawa';

/** Fit for a file's or a folder's name on every system. */
export const safeName = (s: string): string => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '') || 'Manga';
const pad = (v: string): string => (/^\d+(?:\.\d+)?$/.test(v) ? v.replace(/^\d+/, (n) => n.padStart(2, '0')) : safeName(v));
/** «Title v01 (ar)», the way scans are named everywhere; two in the same place are told apart by a number. */
export function coverName(title: string, c: Cover, all: readonly Cover[]): string {
  const spot = (x: Cover): string => [x.volume === undefined ? (x.parts?.length ? `c${pad(String(x.parts[0]))}${x.parts.length > 1 ? `-${pad(String(x.parts[x.parts.length - 1]))}` : ''}` : 'cover') : `${x.kind === 'chapter' ? 'c' : 'v'}${pad(x.volume)}`, x.kind === 'back' ? 'back' : '', x.edition ?? '', x.lang === UNKNOWN ? '' : `(${x.lang})`].filter(Boolean).join(' ');
  const mine = spot(c); const same = all.filter((x) => spot(x) === mine); const i = same.findIndex((x) => x.id === c.id); return `${safeName(title)} ${mine.replace(/[\\/:*?"<>|]+/g, ' ')}${i > 0 ? ` ${i + 1}` : ''}`;
}
const EXT: Record<string, string> = { 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'image/bmp': 'bmp' };
async function bytesOf(c: Cover, signal?: AbortSignal): Promise<Blob> {
  const get = async (u: string): Promise<Blob> => { if (!/^(?:blob:|data:|https?:\/\/(?:127\.0\.0\.1|localhost)[:/])/.test(u)) return pictureOnce(u, { signal, prio: 0 }); const r = await fetch(u, { signal }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.blob(); };
  try { return await get(c.full); } catch (e) { if (signal?.aborted || c.big === c.full) throw e; return get(c.big); }
}
const b64Of = (b: Blob): Promise<string> => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] ?? ''); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
const fileOf = async (title: string, c: Cover, all: readonly Cover[], signal?: AbortSignal): Promise<{ name: string; blob: Blob }> => { const blob = await bytesOf(c, signal); return { name: `${coverName(title, c, all)}.${EXT[blob.type] ?? 'jpg'}`, blob }; };
const tempOf = async (p: Plug, f: { name: string; blob: Blob }): Promise<string> => (await p.writeTempBytes!({ name: f.name, b64: await b64Of(f.blob), sub: 'covers' })).path;
/** Written where this device keeps such things; the path on a computer. */
async function put(f: { name: string; blob: Blob }, folder: string | null): Promise<string | undefined> {
  const d = desk(); if (d) return (await d.saveBytes!({ dir: folder ? `Manga covers/${folder}` : 'Manga covers', name: f.name, b64: await b64Of(f.blob) })).path;
  const p = plug(); if (p?.mediaSave) { const path = await tempOf(p, f); try { const r = await p.mediaSave({ id: `cover-${Date.now()}`, paths: [path], album: folder ?? ALBUM }); if (r.failed?.length || !r.saved?.length) throw new Error(r.failed?.[0]?.why ?? 'not saved'); } finally { void p.deletePath?.({ path }).catch(() => undefined); } return undefined; }
  (await import('../../capture/webkeep')).download(f.blob, f.name); return undefined;
}
const reveal = (path: string | undefined): { label: string; run: () => void } | undefined => { const d = desk(); return path && d?.revealPath ? { label: t('showInFolder'), run: () => void d.revealPath!(path) } : undefined; };

export async function saveOne(_w: Work, title: string, c: Cover, all: readonly Cover[]): Promise<void> { const path = await put(await fileOf(title, c, all), null); toast(t('mcSavedOne'), 'info', 4000, reveal(path)); }

/** One run at a time; it goes on when the page is left, its bar with it. */
let going: AbortController | null = null;
export async function saveCovers(w: Work, title: string, list: readonly Cover[], all: readonly Cover[]): Promise<void> {
  if (!list.length) return; if (list.length === 1) { await saveOne(w, title, list[0], all).catch(() => toast(t('mcSaveFailed'), 'error', 4000)); return; }
  going?.abort(); const my = (going = new AbortController()); document.querySelector('.mc-save')?.remove();
  const words = h('span', { class: 'grow', role: 'status' }); const fill = h('i'); const bar = h('div', { class: 'mc-save' }, icon('download'), h('div', { class: 'mc-save-mid' }, words, h('div', { class: 'mc-save-line' }, fill)), h('button', { type: 'button', class: 'btn text small', onclick: () => my.abort() }, t('stop')));
  document.body.append(bar); const folder = safeName(title); const web = !desk() && !plug()?.mediaSave; const zip: { name: string; bytes: Uint8Array }[] = []; let ok = 0, bad = 0, last: string | undefined;
  const tell = (): void => { words.textContent = t('mcSaving', { n: localDigits(Math.min(list.length, ok + bad + 1)), total: localDigits(list.length) }); fill.style.width = `${(ok + bad) / list.length * 100}%`; }; tell(); const line = [...list];
  const one = async (): Promise<void> => {
    for (let c = line.shift(); c && !my.signal.aborted; c = line.shift()) {
      try { const f = await fileOf(title, c, all, my.signal); if (my.signal.aborted) return; if (web) zip.push({ name: `${folder}/${f.name}`, bytes: new Uint8Array(await f.blob.arrayBuffer()) }); else last = (await put(f, folder)) ?? last; ok++; } catch { if (my.signal.aborted) return; bad++; } tell();
    }
  };
  await Promise.all([one(), one(), one()]); bar.remove(); if (going === my) going = null;
  if (web && zip.length && !my.signal.aborted) { const { zipStore } = await import('../../capture/zip'); zip.sort((a, b) => (a.name < b.name ? -1 : 1)); (await import('../../capture/webkeep')).download(new Blob([zipStore(zip) as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), `${folder}.zip`); }
  if (!ok) { if (bad) toast(t('mcSaveFailed'), 'error', 4000); return; } if (web && my.signal.aborted) return;
  toast([t('mcSavedMany', { n: localDigits(ok) }), bad ? t('mcNotSaved', { n: localDigits(bad) }) : ''].filter(Boolean).join(' · '), bad ? 'error' : 'info', 5000, reveal(last));
}

export async function shareCover(title: string, c: Cover, all: readonly Cover[]): Promise<void> {
  const f = await fileOf(title, c, all); const p = plug(); if (p && canShareFiles()) { await shareFiles([await tempOf(p, f)]); return; }
  const files = [new File([f.blob], f.name, { type: f.blob.type })]; if (!navigator.canShare?.({ files })) throw new Error('no share'); await navigator.share({ files });
}
async function pngOf(b: Blob): Promise<Blob> {
  if (b.type === 'image/png') return b; const m = await createImageBitmap(b); const c = document.createElement('canvas'); c.width = m.width; c.height = m.height; c.getContext('2d')!.drawImage(m, 0, 0); m.close();
  return new Promise((res, rej) => { c.toBlob((x) => (x ? res(x) : rej(new Error('no png'))), 'image/png'); });
}
/** The picture itself on the clipboard (a chat, an editor takes it as a picture). */
export async function copyCover(title: string, c: Cover): Promise<void> {
  const p = plug(); if (p?.copyImage) { await p.copyImage({ path: await tempOf(p, await fileOf(title, c, [c])), title }); return; }
  // (Handed over as a promise: the browser asks for the click that wanted it, which a download would outlast.)
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': bytesOf(c).then(pngOf) })]);
}
