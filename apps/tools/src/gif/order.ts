// GIF — the still pictures a GIF is made from, put in order: moved by the handle or the arrows, one shown twice, taken
// out, more added. Nothing changes until it is confirmed.
import { h, icon, iconButton, openSheet, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import type { CaptureIO } from '../capture/io';
import { itemUrl } from '../capture/ops';
import { reorderList } from '../ui/reorder';
import { eachOf, MAX_FRAMES, type GifProject, type GifSource } from './project';
import { picturesSource, STILL_FILE } from './source';

/** Rows drawn at once; the rest wait behind «Show more» (a phone stands still over a thousand). */
const PAGE = 100;

export function orderSheet(p: GifProject, io: CaptureIO, done: (src: GifSource) => void): void {
  const ms = p.src.ms?.[0] ?? 500; let list = (p.src.files ?? []).map((path, i) => ({ path, key: `${i}` })); let n = list.length; let upto = PAGE; const sh = openSheet(t('gifOrder'), t('cancel')); sh.el.classList.add('gif-order'); const urls = new Map<string, Promise<string | null>>();
  const seen = new IntersectionObserver((xs) => { for (const x of xs) if (x.isIntersecting) { seen.unobserve(x.target); const im = x.target as HTMLImageElement; const path = im.dataset.path!; let u = urls.get(path); if (!u) urls.set(path, (u = itemUrl(path))); void u.then((v) => { if (v) im.src = v; }); } });
  const name = (s: string) => s.split(/[\\/]/).pop() ?? s; const ok = h('button', { type: 'button', class: 'btn primary', 'data-act': 'gif-order-ok', onclick: () => void go() }, icon('check'), h('span', null, t('save'))) as HTMLButtonElement;
  const rows = reorderList({ move: (key, to) => { const at = list.findIndex((x) => x.key === key); list.splice(to, 0, list.splice(at, 1)[0]); draw(); }, moveLabel: (l) => `${t('moveUp')} / ${t('moveDown')}: ${l}`, rowClass: 'gif-order-row' });
  const rest = h('button', { type: 'button', class: 'btn tonal', 'data-act': 'gif-order-rest', onclick: () => { upto += PAGE; draw(); } });
  const draw = () => { rest.hidden = list.length <= upto; rest.textContent = `${t('flMore')} (${localDigits(Math.max(0, list.length - upto))})`; rows.set(list.slice(0, upto).map((x, i) => { const im = h('img', { alt: '', 'data-path': x.path }) as HTMLImageElement; seen.observe(im); return { key: x.key, label: name(x.path), body: [im, h('span', { class: 'grow' }, h('b', null, localDigits(i + 1)), h('small', { dir: 'auto' }, name(x.path)))], tail: [iconButton('copy', t('gifCopyLayer'), () => { list.splice(i + 1, 0, { path: x.path, key: `${n++}` }); draw(); }), iconButton('trash', t('delete'), () => { list.splice(i, 1); draw(); })] }; })); ok.disabled = list.length < 2; };
  const more = async () => { const { pickFiles } = await import('../archives'); const fs = (await pickFiles(true).catch(() => [] as string[])).filter((f) => STILL_FILE.test(f)); if (fs.length) { list = [...list, ...fs.map((path) => ({ path, key: `${n++}` }))].slice(0, MAX_FRAMES); upto = Math.max(upto, Math.min(list.length, upto + PAGE)); draw(); } };
  const go = async () => { try { const s = await picturesSource(list.map((x) => x.path), Math.min(ms, eachOf(list.length, io.kind !== 'pc')), io, p.src.name); sh.close(); done({ ...s.src, w: p.src.w, h: p.src.h }); } catch { toast(t('gifPictureBad'), 'error', 4000); } };
  sh.body.append(rows.el, rest); sh.actions.append(h('button', { type: 'button', class: 'btn tonal', 'data-act': 'gif-order-add', onclick: () => void more() }, icon('plus'), h('span', null, t('gifAddPictures'))), ok); draw();
}
