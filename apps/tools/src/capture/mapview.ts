// Capture — the scene map drawn: the whole episode as a strip coloured scene by scene, the opening and ending shaded
// with their names, cuts as ticks, a dot for each pick; under it «busy / calm» and «speech». Hover (a computer) or
// tap (a phone) a scene: its picture, its time, «Pick this scene» and «Add a pick here»; zoom in to see the cuts of a
// busy stretch apart. The time runs left to right in every language, as on the player's seek bar.
import { h, icon, iconButton, toast } from '../ui/dom';
import { t } from '../i18n';
import { captureIO } from './io';
import { prepFor, addPick } from './ops';
import { sceneMapModel, sceneAtTime, timeAtX, rangeAt, type MapModel } from './scenemap';
import { timeLabel } from './job';
import { getLib } from './live';
import { findEp } from './library';
import { zoomOf } from '../ui/zoomOf';

const isPc = () => document.documentElement.classList.contains('pc');
const H_STRIP = 34, H_TRACK = 16, GAP = 6;

export function sceneMap(epId: string, host: HTMLElement, o: { onPicked?(): void }): { dispose(): void; picks(times: number[]): void } {
  let model: MapModel | null = null; let zoom = 1; let picks: number[] = []; let gone = false; let cues: Parameters<typeof sceneMapModel>[1] = [];
  let scan: Awaited<ReturnType<typeof prepFor>>['scan'] | null = null;
  const canvas = h('canvas', { class: 'cap-map-canvas', role: 'img', 'aria-label': t('capSceneMap') }) as HTMLCanvasElement;
  const scroller = h('div', { class: 'cap-map-scroll', dir: 'ltr' }, canvas);
  const tip = h('div', { class: 'cap-map-tip', hidden: true, role: 'dialog', 'aria-label': t('capSceneMap') });
  const legend = h('div', { class: 'cap-map-legend' }, h('span', null, h('i', { class: 'lg-strip' }), t('capMapScenes')), h('span', null, h('i', { class: 'lg-motion' }), t('capMapBusy')), h('span', null, h('i', { class: 'lg-speech' }), t('capMapSpeech')), h('span', null, h('i', { class: 'lg-range' }), t('capMapRanges')));
  const zoomRow = h('div', { class: 'cap-map-zoom' }, iconButton('zoomOut', t('capZoomOut'), () => setZoom(zoom / 2)), h('output', { dir: 'ltr' }, '1×'), iconButton('zoomIn', t('capZoomIn'), () => setZoom(zoom * 2)));
  const wrap = h('div', { class: 'cap-map-wrap' }, zoomRow, scroller, tip, legend);
  const setZoom = (z: number) => { const c = scroller.scrollLeft / Math.max(1, scroller.scrollWidth); zoom = Math.max(1, Math.min(16, z)); (zoomRow.querySelector('output') as HTMLOutputElement).textContent = `${zoom}×`; paint(); scroller.scrollLeft = c * scroller.scrollWidth; };
  const css = (v: string, d: string) => getComputedStyle(host).getPropertyValue(v).trim() || d;
  const width = () => Math.max(200, Math.floor((scroller.clientWidth || host.clientWidth || 320) * zoom));
  function paint(): void {
    if (!model) return; const W = width(), Hh = H_STRIP + GAP + H_TRACK * 2 + GAP; const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(Hh * dpr); canvas.style.width = `${W}px`; canvas.style.height = `${Hh}px`;
    const g = canvas.getContext('2d'); if (!g) return; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, Hh);
    const X = (s: number) => (s / model!.duration) * W;
    for (const s of model.scenes) { g.fillStyle = s.color; g.fillRect(X(s.start), 4, Math.max(1, X(s.end) - X(s.start)), H_STRIP - 8); }
    // (The marked ranges: a veil, striped, with the name when there is room.)
    for (const r of model.ranges) { const x0 = X(r.start), x1 = X(r.end); g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(x0, 4, x1 - x0, H_STRIP - 8); g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; for (let x = x0 - (H_STRIP); x < x1; x += 8) { g.beginPath(); g.moveTo(Math.max(x0, x), 4 + Math.max(0, x0 - x)); g.lineTo(Math.min(x1, x + H_STRIP - 8), H_STRIP - 4 - Math.max(0, x + H_STRIP - 8 - x1)); g.stroke(); }
      const nm = rangeName(r.kind); g.font = '600 11px system-ui, sans-serif'; if (g.measureText(nm).width + 8 < x1 - x0) { g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(nm, x0 + 4, H_STRIP / 2); } }
    g.fillStyle = css('--md-on-surface', '#eee'); for (const c of model.cuts) g.fillRect(Math.round(X(c)), 0, 1, 5);
    const pr = css('--md-primary', '#9cf'); for (const p of picks) { g.beginPath(); g.arc(X(p), H_STRIP - 4, 4.5, 0, Math.PI * 2); g.fillStyle = pr; g.fill(); g.lineWidth = 1.5; g.strokeStyle = css('--md-surface', '#111'); g.stroke(); }
    const track = (vals: number[], y: number, col: string) => { const bw = W / vals.length; g.fillStyle = css('--md-surface-container-high', '#333'); g.fillRect(0, y, W, H_TRACK); g.fillStyle = col; vals.forEach((v, k) => { const hh = Math.round(v * (H_TRACK - 2)); if (hh > 0) g.fillRect(k * bw, y + H_TRACK - hh, Math.max(1, bw - (bw > 3 ? 1 : 0)), hh); }); };
    track(model.motion, H_STRIP + GAP, css('--md-tertiary', '#7cb')); track(model.speech, H_STRIP + GAP + H_TRACK + 2, css('--md-secondary', '#cba'));
  }
  const rangeName = (k: string) => t(({ opening: 'capOpening', ending: 'capEnding', credits: 'capCredits', preview: 'capPreviewRange' } as const)[k as 'opening'] ?? 'capOpening');
  const tipThumbs = new Map<number, string>();
  const showTip = async (clientX: number, pinned: boolean) => {
    if (!model || !scan) return; const r = canvas.getBoundingClientRect(); const x = clientX - r.left; const tm = timeAtX(model, x, r.width); const sc = sceneAtTime(model, tm); if (!sc) return;
    const rk = rangeAt(model, tm);
    const im = h('img', { alt: '' }) as HTMLImageElement; const have = tipThumbs.get(sc.index); if (have) im.src = have;
    tip.replaceChildren(...[h('div', { class: 'cap-map-tipimg' }, im), h('p', { dir: 'ltr', class: 'cap-map-tiptime' }, `${timeLabel(sc.start)} – ${timeLabel(sc.end)}`), rk ? h('small', { class: 'src' }, rangeName(rk)) : null,
      h('div', { class: 'cap-map-tipacts' },
        h('button', { type: 'button', class: 'btn tonal small', onclick: () => void doPick({ scene: sc.index }) }, icon('aperture'), h('span', null, t('capPickScene'))),
        h('button', { type: 'button', class: 'btn tonal small', onclick: () => void doPick({ t: tm }) }, icon('plus'), h('span', null, t('capPickHere', { time: timeLabel(tm) })))),
      pinned ? iconButton('close', t('close'), () => { tip.hidden = true; }) : null].filter((x): x is NonNullable<typeof x> => !!x));
    tip.hidden = false; const wr = wrap.getBoundingClientRect(); const z = zoomOf(tip); const left = Math.max(0, Math.min(wr.width / z - 240, (clientX - wr.left) / z - 120)); tip.style.left = `${left}px`; tip.dataset.pinned = pinned ? '1' : '';
    if (!have && sc.best !== null) {
      const ep = findEp(getLib(), epId); if (!ep) return;
      const f = await captureIO().frame(ep.src, sc.best, { width: 0, format: 'jpg', quality: 75, tile: 240 }, `capmaptip-${sc.index}`).catch(() => null);
      if (f?.tile && !gone) { const u = URL.createObjectURL(new Blob([f.tile as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })); tipThumbs.set(sc.index, u); if (im.isConnected) im.src = u; }
    }
  };
  const doPick = async (w: { t?: number; scene?: number }) => {
    tip.hidden = true; const ep = findEp(getLib(), epId); if (!ep?.batches.some((b) => !b.all)) { toast(t('capMapNeedRun')); return; }
    try { const it = await addPick(epId, w); if (it) { toast(t(it.had ? 'capPickHad' : 'capPickAdded', { time: timeLabel(it.t ?? 0) })); o.onPicked?.(); } } catch (e) { toast(t('capFailed', { why: String((e as Error)?.message ?? e).slice(0, 160) }), 'error'); }
  };
  let hoverT = 0;
  canvas.addEventListener('pointermove', (e) => { if (!isPc() || e.pointerType !== 'mouse' || tip.dataset.pinned) return; clearTimeout(hoverT); const x = e.clientX; hoverT = window.setTimeout(() => void showTip(x, false), 120); });
  wrap.addEventListener('pointerleave', () => { if (!tip.dataset.pinned) tip.hidden = true; });
  canvas.addEventListener('click', (e) => void showTip(e.clientX, true));
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => paint()) : null;
  void prepFor(epId, (p) => { host.firstElementChild?.replaceWith(h('p', { class: 'hint' }, `${t('capPhaseScan')} ${Math.round(p * 100)}%`)); }).then((prep) => {
    if (gone) return; scan = prep.scan; cues = prep.cues; model = sceneMapModel(prep.scan, cues, picks, 480);
    host.replaceChildren(wrap); ro?.observe(scroller); paint();
  }).catch((e) => { if (!gone) host.replaceChildren(h('p', { class: 'hint error' }, t('capFailed', { why: String((e as Error)?.message ?? e).slice(0, 160) }))); });
  return {
    dispose() { gone = true; ro?.disconnect(); clearTimeout(hoverT); for (const u of tipThumbs.values()) URL.revokeObjectURL(u); tipThumbs.clear(); },
    picks(times: number[]) { picks = times.slice().sort((a, b) => a - b); if (model) { model = { ...model, picks }; paint(); } },
  };
}
