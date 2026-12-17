// The wavy seek bar (another player's, the phone's media style): the played part drawn as a wave that moves while the
// video plays and eases flat at a pause and while the bar is dragged (550 ms down, 800 ms back up); the rest of the
// track stays the plain line under it. Drawn on a canvas inside the bar only when the bar's look is «Wavy», only
// while the controls show, about 30 times a second while it moves and not at all once it is flat and still.
import { h } from '../ui/dom';

/** Wave length, height and line width in CSS px; how far the wave travels in a second. */
export const WAVE = { length: 32, amp: 3, stroke: 4, speed: 10, flatMs: 550, riseMs: 800, frameMs: 33 } as const;

/** The wave's height (0 flat … 1 full) `ms` after it began going to `target` from `from`, at its own pace. */
export function easeHeight(from: number, target: number, ms: number): number {
  const span = target < from ? WAVE.flatMs : WAVE.riseMs; const k = Math.max(0, Math.min(1, ms / span));
  return from + (target - from) * k;
}
/** The y of the wave at `x` px (relative to the line) for a phase and a height, faded out over the last wave length
 *  before `end` — the played edge — so the line meets the flat track. */
export function waveY(x: number, phase: number, height: number, end: number): number {
  const fade = Math.max(0, Math.min(1, (end + WAVE.length * 0.75 - x) / (WAVE.length * 1.5)));
  return Math.sin(((x + phase) / WAVE.length) * Math.PI * 2) * WAVE.amp * height * fade;
}

export interface WaveBar { restyle(): void; dispose(): void }
export function waveBar(o: { bar: HTMLElement; root: HTMLElement; video: HTMLVideoElement; dragging: () => boolean; reduce: () => boolean }): WaveBar {
  const { bar, root, video } = o;
  const canvas = h('canvas', { class: 'kt-wave', 'aria-hidden': 'true' }) as HTMLCanvasElement;
  const played = bar.querySelector('.kt-played') as HTMLElement;
  let on = false; let raf = 0; let last = 0; let phase = 0; let height = video.paused ? 0 : 1; let from = height; let target = height; let since = 0;
  const shown = () => on && canvas.isConnected && !root.classList.contains('hide-ui') && !document.hidden;
  const draw = () => {
    const w = bar.clientWidth, hh = 24; const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(hh * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(hh * dpr); }
    const g = canvas.getContext('2d'); if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, hh);
    const frac = Math.max(0, Math.min(1, (parseFloat(played.style.width) || 0) / 100)); const end = frac * w; if (end <= 0) return;
    const rtl = getComputedStyle(bar).direction === 'rtl';
    g.save(); if (rtl) { g.translate(w, 0); g.scale(-1, 1); }
    g.beginPath(); g.rect(0, 0, end, hh); g.clip();
    g.strokeStyle = getComputedStyle(bar.querySelector('.kt-knob') ?? bar).backgroundColor || '#fff'; g.lineWidth = WAVE.stroke; g.lineCap = 'round';
    g.beginPath(); for (let x = 0; x <= end + 1; x += 2) { const y = hh / 2 + waveY(x, phase, height, end); if (x === 0) g.moveTo(x, y); else g.lineTo(x, y); } g.stroke();
    g.restore();
  };
  const frame = (now: number) => {
    raf = 0; if (!shown()) return;
    const dt = last ? Math.min(100, now - last) : 0; if (dt && dt < WAVE.frameMs - 2) { raf = requestAnimationFrame(frame); return; }
    last = now; since += dt;
    const want = video.paused || o.dragging() ? 0 : 1; if (want !== target) { from = height; target = want; since = 0; }
    height = easeHeight(from, target, since);
    if (!o.reduce() && !video.paused && !o.dragging()) phase = (phase + (dt / 1000) * WAVE.speed) % WAVE.length;
    draw();
    // (Still once flat and paused, or with fewer animations asked: no next frame until something changes.)
    const moving = height !== target || (!video.paused && !o.dragging() && !o.reduce());
    if (moving) raf = requestAnimationFrame(frame); else last = 0;
  };
  const kick = () => { if (!raf && shown()) { last = 0; raf = requestAnimationFrame(frame); } };
  const evs = ['play', 'pause', 'seeked', 'timeupdate'] as const; for (const e of evs) video.addEventListener(e, kick);
  // (The look chosen — data-seek, set by subtitles.ts applySubStyle — followed as it changes.)
  const mo = new MutationObserver(() => { if ((root.dataset.seek === 'wave') !== on) restyle(); else kick(); }); mo.observe(root, { attributes: true, attributeFilter: ['class', 'data-seek'] }); mo.observe(bar, { attributes: true, attributeFilter: ['class'] });
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(kick) : null; ro?.observe(bar);
  document.addEventListener('visibilitychange', kick);
  const restyle = () => { on = root.dataset.seek === 'wave'; if (on && !canvas.isConnected) bar.prepend(canvas); else if (!on) canvas.remove(); kick(); };
  restyle();
  return { restyle, dispose: () => { cancelAnimationFrame(raf); raf = 0; for (const e of evs) video.removeEventListener(e, kick); mo.disconnect(); ro?.disconnect(); document.removeEventListener('visibilitychange', kick); canvas.remove(); } };
}
