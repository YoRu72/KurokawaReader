// Capture — «Frames → GIF»: still pictures (a multi-selection in the results or the gallery, the grid tool's pictures,
// an «All frames» batch folder) made into one GIF. The order: as selected, or by their time in the episode; the frame
// rate and the size; the quality and the Advanced fold (gifControls.ts); a preview of the first frames played at that
// rate; then «Save». Made by the High-quality GIF add-on when it is the engine (gifAddon.ts), else by the computer's
// own encoder (kt:gifStills) or the phone's (gifPhone.ts), else — a build without it — by ffmpeg's palette path. The GIF is saved beside
// the first picture (or in the default folder) and added to the episode's results and the gallery.
import { h, icon, openSheet, toast } from '../ui/dom';
import { t, countLabel, localDigits, formatBytes, getLang } from '../i18n';
import { captureIO, workDir } from './io';
import { itemUrl, dirOf, isWeb } from './ops';
import { unique } from './naming';
import { getLib, setLib } from './live';
import { addBatch, batchFromClips } from './library';
import { inWork } from './keep';
import { getSettings, updateSettings } from '../settings';
import { gifControls, engineLine } from './gifControls';
import { cleanLook, lookAsk, type GifLook } from './gifLook';

export interface FrameSrc { path: string; name: string; t?: number }
const isPc = () => document.documentElement.classList.contains('pc');
/** The most pictures one GIF takes here (the add-on's own cap; the built-in encoder's is the same, for one rule). */
export const FRAMES_MAX = 1500;

/** The pictures in the order asked: as given (the selection's order) or by their time (those without a time last, in order). */
export function framesOrder(xs: FrameSrc[], by: 'selection' | 'time'): FrameSrc[] {
  if (by === 'selection') return xs.slice();
  return xs.map((x, i) => ({ x, i })).sort((a, b) => (a.x.t ?? Infinity) - (b.x.t ?? Infinity) || a.i - b.i).map((p) => p.x);
}
/** An «All frames» batch folder's pictures, in their numbered folders' order (capped). */
export async function batchFrames(dir: string, cap = FRAMES_MAX): Promise<FrameSrc[]> {
  const io = captureIO(); const out: FrameSrc[] = []; const pic = /\.(png|jpe?g|webp)$/i;
  const top = (await io.names(dir)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  for (const n of top) {
    if (out.length >= cap) break;
    if (pic.test(n)) { out.push({ path: io.join(dir, n), name: n }); continue; }
    if (/^\d+$/.test(n)) for (const m of (await io.names(io.join(dir, n))).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) { if (out.length >= cap) break; if (pic.test(m)) out.push({ path: io.join(io.join(dir, n), m), name: m }); }
  }
  return out;
}

export function openFramesGif(o: { items: FrameSrc[]; epId?: string; dir?: string; name?: string; truncated?: boolean }): void {
  const io = captureIO();
  if (io.kind === 'web') { toast(t('framesGifWeb'), 'error'); return; }
  let order: 'selection' | 'time' = o.items.some((x) => x.t !== undefined) ? 'time' : 'selection';
  let look: GifLook = cleanLook(getSettings().capture?.gifLook ?? {});
  let engine: 'addon' | 'builtin' | 'basic' = 'builtin'; let alive = true; let timer = 0; let busy = false; let runId = '';
  const items = o.items.slice(0, FRAMES_MAX);
  const sh = openSheet(t('framesGifTitle'), t('close'), { stack: true, onClose: () => { alive = false; window.clearInterval(timer); if (busy && runId) void cancelRun(runId); } });
  sh.el.classList.add('cap-framesgif');
  const pv = h('img', { class: 'cap-fg-preview', alt: t('framesGifPreview') }) as HTMLImageElement;
  const strip = h('div', { class: 'cap-fg-strip', role: 'list', 'aria-label': t('framesGifFirst') });
  const line = h('p', { class: 'src cap-fg-line', 'aria-live': 'polite' });
  const form = h('div', { class: 'cap-form cap-fg-form' });
  const urls = new Map<string, Promise<string | null>>(); const urlOf = (p: string) => { let u = urls.get(p); if (!u) { u = itemUrl(p); urls.set(p, u); } return u; };
  const list = () => framesOrder(items, order);
  // (The first frames, and the preview playing them at the chosen rate — one timer, stopped when the sheet closes.)
  const FIRST = 12;
  const drawPreview = () => {
    window.clearInterval(timer); const xs = list().slice(0, FIRST); let k = 0;
    strip.replaceChildren(...xs.map((x, i) => { const im = h('img', { alt: '', loading: 'lazy' }) as HTMLImageElement; void urlOf(x.path).then((u) => { if (u) im.src = u; }); return h('div', { class: 'cap-fg-item', role: 'listitem', 'data-i': String(i), title: x.name }, im, h('span', { class: 'cap-gt-n', dir: 'ltr' }, localDigits(i + 1))); }));
    const step = () => { const x = xs[k % Math.max(1, xs.length)]; k++; if (x) void urlOf(x.path).then((u) => { if (u && alive) pv.src = u; }); };
    step(); if (xs.length > 1) timer = window.setInterval(() => { if (!alive) { window.clearInterval(timer); return; } step(); }, Math.round(1000 / look.fps));
  };
  const setLook = (l: GifLook) => { look = l; updateSettings({ capture: { ...(getSettings().capture ?? { presets: [] }), gifLook: l } }); draw(); drawPreview(); };
  function draw(): void {
    const seconds = items.length / look.fps;
    form.replaceChildren(...[
      h('div', { class: 'cap-field' }, h('span', { class: 'cap-label' }, t('framesGifOrder')), h('div', { class: 'segmented cap-seg', role: 'group', 'aria-label': t('framesGifOrder'), 'data-seg': 'fgorder' },
        h('button', { type: 'button', 'aria-pressed': String(order === 'selection'), 'data-v': 'selection', onclick: () => { order = 'selection'; draw(); drawPreview(); } }, t('framesGifBySelection')),
        h('button', { type: 'button', 'aria-pressed': String(order === 'time'), 'data-v': 'time', disabled: !items.some((x) => x.t !== undefined), onclick: () => { order = 'time'; draw(); drawPreview(); } }, t('framesGifByTime')))),
      ...gifControls(look, setLook, { lift: true }),
      engineLine(engine),
      h('p', { class: 'src cap-fg-sum', 'data-sum': '' }, t('framesGifSum', { n: countLabel(items.length), len: getLang() === 'ar' ? t('secShort', { n: localDigits(seconds.toFixed(1)) }) : `${seconds.toFixed(1)}s` })),
      o.truncated || o.items.length > FRAMES_MAX ? h('small', { class: 'src cap-ed-note' }, t('framesGifCapped', { n: localDigits(FRAMES_MAX) })) : null,
    ].filter((x): x is HTMLElement => !!x));
  }
  const cancelRun = async (id: string) => { await io.cancel(id).catch(() => undefined); const A = await import('./gifAddon'); await A.cancelAddon(id); };
  const saveBtn = h('button', { type: 'button', class: 'btn primary', 'data-act': 'framesgif-save', disabled: items.length < 2, onclick: () => void save() }, icon('download'), h('span', null, t('capSave'))) as HTMLButtonElement;
  const cancelBtn = h('button', { type: 'button', class: 'btn', onclick: () => { if (busy && runId) void cancelRun(runId); else sh.close(); } }, t('cancel'));
  async function save(): Promise<void> {
    if (busy || items.length < 2) return; busy = true; saveBtn.disabled = true; runId = `fg-${Date.now().toString(36)}`; line.textContent = t('framesGifMaking');
    const xs = list(); const first = xs[0];
    try {
      const dir = o.dir || (first && !isWeb(first.path) ? dirOf(first.path) : '') || await io.defaultDir();
      const stem = (o.name?.trim() || 'frames').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80).trim() || 'frames';
      const name = unique(`${stem} GIF`, 'gif', new Set((await io.names(dir)).map((x) => x.toLowerCase()))); const out = io.join(dir, name);
      const a = lookAsk(look); const ask = { id: runId, files: xs.map((x) => x.path), out, fps: a.fps, maxWidth: a.width, quality: a.quality, motion: a.motion, lossy: a.lossy, fast: a.fast, loop: a.loop };
      let bytes = 0;
      if (engine === 'addon') bytes = (await (await import('./gifAddon')).addonFromStills(ask)).bytes;
      else {
        const S = io.kind === 'pc' ? await import('./gifShell') : null;
        // (An older shell that answers with nothing of its kind: ffmpeg's path, as for a phone.)
        let done = false; if (S?.shellStillsAvailable()) { try { bytes = (await S.gifFromStills(ask)).bytes; done = true; } catch (e) { if ((e as Error).message !== 'unavailable') throw e; } }
        if (!done && io.kind === 'android') { try { bytes = (await (await import('./gifPhone')).phoneFromStills(ask, io)).bytes; done = true; } catch (e) { if ((e as Error).message !== 'unavailable') throw e; } }
        if (!done) await ffmpegStills(ask);
      }
      if (!alive) return;
      if (o.epId) {
        const ts = xs.map((x) => x.t).filter((v): v is number => v !== undefined); const b = batchFromClips({ dir, files: [out] }, undefined, [ts.length ? [{ a: Math.min(...ts), b: Math.max(...ts) }] : []]);
        // (Tools 0.25.1: made beside stills only in the app — it is only in the app too, until saved.)
        const work = inWork(dir, await workDir().catch(() => '')); setLib(addBatch(getLib(), o.epId, work ? { ...b, work: true, items: b.items.map((x) => ({ ...x, work: true })) } : b));
      }
      toast(t('framesGifSaved', { name: `⁨${name}⁩`, size: bytes ? formatBytes(bytes) : '—' }), 'info', 6000, isPc() ? { label: t('openFolder'), run: () => void io.open(dir) } : undefined); sh.close();
    } catch (e) {
      const m = String((e as Error)?.message ?? e); line.textContent = m === 'cancelled' ? t('cancelled') : t('capFailed', { why: m.slice(0, 200) });
    } finally { busy = false; saveBtn.disabled = items.length < 2; }
  }
  // (A phone's build without the app's own encoder: ffmpeg's palette path over the pictures in order.)
  async function ffmpegStills(a: { id: string; files: string[]; out: string; fps: number; maxWidth: number; loop: number }): Promise<void> {
    const C = await import('./clipPlan'); const list0 = await io.temp(`kt-fg-${a.id}.txt`, C.imagesList(a.files, a.fps));
    const args = ['-y', '-hide_banner', '-nostdin', '-f', 'concat', '-safe', '0', '-i', list0, '-vf', `scale='min(${a.maxWidth},iw)':-2:flags=lanczos,fps=${a.fps},split[x][y];[x]palettegen=stats_mode=diff[p];[y][p]paletteuse=dither=sierra2_4a`, '-loop', String(a.loop), '-frames:v', String(a.files.length), '-progress', 'pipe:1', '-nostats', a.out];
    const r = await io.ff(args, a.id); if (r.code !== 0) throw new Error((r.log || 'ffmpeg').split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 200));
  }
  sh.body.append(h('div', { class: 'cap-fg-layout' }, h('div', { class: 'cap-fg-left' }, h('div', { class: 'cap-fg-pv' }, pv), strip, line), form));
  sh.actions.classList.add('cap-actions'); sh.actions.append(cancelBtn, saveBtn);
  draw(); drawPreview();
  void import('./gifAddon').then((m) => m.engineNow()).then((e) => { engine = e; if (alive) draw(); }).catch(() => undefined);
}
