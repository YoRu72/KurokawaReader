// GIF — a finished one: it plays, with its size and its place, and what can be done with it — shared, copied, its
// folder opened. Closing it goes back to the editor, as it was.
import { h, icon, openSheet, toast } from '../ui/dom';
import { t, formatBytes, localDigits } from '../i18n';
import type { CaptureIO } from '../capture/io';
import { itemUrl } from '../capture/ops';
import { mpvOnly, videoStill } from '../ui/videoStill';
import { canCopyFile, copyFile } from '../ui/copyFile';
import { canShareFiles, shareFiles } from '../ui/shareMany';
import type { Format } from './project';

export interface Result { path: string; format: Format; bytes: number; w: number; h: number; /** It weighs more than was asked for. */ over: number | null }
export function resultSheet(r: Result, io: CaptureIO): void {
  const sh = openSheet(t('gifReady'), t('close')); sh.el.classList.add('gif-result'); const name = r.path.split(/[\\/]/).pop() ?? r.path; const dir = r.path.slice(0, -name.length - 1);
  const box = h('div', { class: 'gif-result-pic', style: { aspectRatio: `${r.w} / ${r.h}` } }); // (An MP4 where only mpv plays video — Android —: its still; «Open» plays it.)
  const still = r.format === 'mp4' && mpvOnly(); void (still ? videoStill(r.path, 1280) : itemUrl(r.path)).then((u) => { if (!u) return; const el = r.format === 'mp4' && !still ? h('video', { src: u, autoplay: true, loop: true, muted: true, playsinline: true, 'aria-label': name }) : h('img', { src: u, alt: name }); el.onerror = () => box.replaceChildren(icon('gif')); box.replaceChildren(el); });
  const btn = (act: string, glyph: string, label: string, main: boolean, fn: () => void) => h('button', { type: 'button', class: `btn ${main ? 'primary' : 'tonal'}`, 'data-act': act, onclick: fn }, icon(glyph), h('span', null, label)); const bad = (e: unknown) => toast(String((e as Error)?.message ?? e).slice(0, 200), 'error', 5000); const share = canShareFiles(), copy = canCopyFile();
  sh.body.append(box, h('div', { class: 'gif-result-name' }, h('b', { dir: 'auto' }, name), h('span', null, formatBytes(r.bytes), ' · ', h('bdi', { dir: 'ltr' }, `${localDigits(r.w)}×${localDigits(r.h)}`)), h('small', { dir: 'auto' }, dir)), ...(r.over ? [h('p', { class: 'hint gif-warn' }, t('gifOverLimit', { size: formatBytes(r.over) }))] : []));
  sh.body.append(h('div', { class: 'gif-result-acts' }, share ? btn('gif-share', 'share', t('share'), true, () => void shareFiles([r.path]).catch(bad)) : null, copy ? btn('gif-copy', 'copy', t('copy'), !share, () => void copyFile(r.path).then(() => toast(t('gifCopied')), bad)) : null,
    io.kind === 'pc' ? btn('gif-folder', 'folder', t('openFolder'), !share && !copy, () => void io.open(dir).catch(bad)) : btn('gif-open', 'external', t('open'), false, () => void io.open(r.path).catch(bad))));
}
