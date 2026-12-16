// A computer's seek bar (another player's): the track 6 px, 2 px more under the pointer and 4 px more while dragged;
// the dot shown only then, 16 px, +3, +6; the place held where it was let go until playback is within 0.75 s of it
// (2.5 s at most); the pill 36 px above the pointer — the time, the chapter there and its place among them («3/6») —
// left out within the dot's reach, where the dot itself says it. The bar runs left to right in every language. While a
// digit key is held (and 1.6 s after), the ten 0–9 jump marks above it, the one playing now lit; not over a hover pill.
import { h } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { fmtTime } from '../source';
import { rangesAt } from '../seekMarks';
import type { PlayerApi } from '../core';
import { zoomOf } from '../../ui/zoomOf';

const PENDING_MAX_MS = 2500; const PENDING_NEAR = 0.75; const DOT = 16;

export interface PcSeek {
  /** The pill at `clientX` for time `tm`; null takes it away. */ pill(clientX: number | null, tm?: number): void;
  /** Whether the pointer is on the dot (no pill nor picture there unless dragging). */ onDot(clientX: number): boolean;
  /** The place to draw for playback at `c`: where it was dragged or let go, until playback gets there. */ shownAt(c: number): number;
  /** Let go at `to`. */ landed(to: number): void;
  /** The chapter line under the time: its name and «n/N». */ chapterLine(tm: number): string;
  /** The 0–9 jump marks shown (or hidden), the tenth playing now lit. */ marks(on: boolean): void;
}

export function pcSeek(api: PlayerApi, bar: HTMLElement): PcSeek {
  const { video } = api; bar.setAttribute('dir', 'ltr'); bar.classList.add('pcx-seek');
  const played = bar.querySelector('.kt-played') as HTMLElement; const knob = bar.querySelector('.kt-knob') as HTMLElement;
  const pillEl = h('div', { class: 'pcx-pill', hidden: true, 'aria-hidden': 'true' });
  let scrub: number | null = null; let pending: number | null = null; let pendingAt = 0;
  const dur = () => video.duration || 0;
  const frac = (x: number) => { const r = bar.getBoundingClientRect(); return r.width ? Math.max(0, Math.min(1, (x - r.left) / r.width)) : 0; };
  const draw = (tm: number) => { const d = dur(); if (!d) return; const p = `${Math.max(0, Math.min(1, tm / d)) * 100}%`; played.style.width = p; knob.style.insetInlineStart = p; };
  const ranges = (tm: number) => rangesAt(api.chapters(), tm, (n) => t('chapterN', { n: localDigits(n) }));
  bar.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') bar.classList.add('hover'); });
  bar.addEventListener('pointerleave', () => { bar.classList.remove('hover'); });
  bar.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; pending = null; scrub = frac(e.clientX) * dur(); bar.classList.add('scrub'); draw(scrub); });
  bar.addEventListener('pointermove', (e) => { if (scrub === null) return; scrub = frac(e.clientX) * dur(); draw(scrub); });
  const end = () => { scrub = null; bar.classList.remove('scrub'); };
  bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', () => { end(); pending = null; });
  // (Away from the window: no hover, no drag left behind.)
  const away = () => { end(); bar.classList.remove('hover'); pillEl.hidden = true; };
  api.listen(window, 'blur', away); api.listen(document, 'visibilitychange', () => { if (document.visibilityState !== 'visible') away(); });
  const jump = h('div', { class: 'pcx-jump', hidden: true, 'aria-hidden': 'true' }, ...Array.from({ length: 10 }, (_x, d) => h('span', { class: 'pcx-jump-m', style: `left:${d * 10}%` }, h('kbd', { class: 'pcx-kbd' }, String(d)), h('i'))));
  queueMicrotask(() => bar.append(pillEl, jump));
  return {
    chapterLine: (tm) => { const r = ranges(tm); return r ? `${r.name} · ${localDigits(r.n)}/${localDigits(r.of)}` : ''; },
    onDot: (x) => { if (scrub !== null) return false; const r = bar.getBoundingClientRect(); const d = dur(); if (!r.width || !d) return false; return Math.abs(x - r.left - (video.currentTime / d) * r.width) <= DOT / 2 + 8; },
    pill: (x, tm) => {
      if (x === null || tm === undefined || !dur()) { pillEl.hidden = true; return; }
      const r = ranges(tm);
      pillEl.replaceChildren(h('b', { class: 'pcx-pill-t' }, fmtTime(tm)), ...(r ? [h('span', { class: 'kt-pill-chap', dir: 'auto' }, r.name), h('span', { class: 'pcx-pill-n' }, `${localDigits(r.n)}/${localDigits(r.of)}`)] : []));
      // (In the pill's own CSS px: the window's measures divided by its zoom — the interface size, pcwide.css.)
      pillEl.hidden = false; const br = bar.getBoundingClientRect(); const w = pillEl.offsetWidth; const z = zoomOf(pillEl);
      pillEl.style.left = `${Math.max(w / 2, Math.min(br.width / z - w / 2, (x - br.left) / z))}px`;
    },
    shownAt: (c) => { if (scrub !== null) return scrub; if (pending !== null && (Math.abs(c - pending) < PENDING_NEAR || Date.now() - pendingAt >= PENDING_MAX_MS)) pending = null; return pending ?? c; },
    landed: (to) => { pending = to; pendingAt = Date.now(); draw(to); },
    // (While they show, the floating strips and pads near the bar step up over them — playerpc.css —: both are seen.)
    marks: (on) => { jump.hidden = !on || !dur(); bar.closest('.kt-player')?.classList.toggle('pcx-jumping', !jump.hidden); if (jump.hidden) return; const lit = Math.min(9, Math.round((video.currentTime / dur()) * 10)); [...jump.children].forEach((m, d) => m.classList.toggle('lit', d === lit)); },
  };
}
