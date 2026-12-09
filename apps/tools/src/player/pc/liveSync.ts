// Guided live sync (S6): a card at the side of the picture listing the subtitle's lines around now, the one on screen
// marked. Play; when a line is HEARD, press its «Heard now» (or Shift+H for the line on screen): the subtitle moves so
// that line shows now. A second line far from the first (3 s or more) also fixes a drift (a subtitle made for another
// frame rate); two too close, or a drift past 5 %, keep the latest alone, and say why. ±0.1 s nudges on top. Done keeps
// it (this video remembers it); Cancel puts back what was there. textSync.ts does the sums.
import { h } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { addPoint, evaluatePoints, timingOf, lineAt, type SyncPoint } from '../textSync';
import { pcIcon } from './icons';
import type { PlayerApi } from '../core';

export interface LiveSyncHost {
  /** The lines of the subtitle on now (its own times), or null when none can be read. */ cues(): { start: number; end: number; text: string }[] | null;
  timing(): { delay: number; rate: number }; setTiming(delay: number, rate: number, keep: boolean): void;
}
let cur: { close(keep: boolean): void; heard(): void } | null = null;
/** Shift+H: the line on screen is heard now (the card opened when it is not). */
export function heardNow(api: PlayerApi, host: LiveSyncHost): void { if (!cur) openLiveSync(api, host); cur?.heard(); }
export function openLiveSync(api: PlayerApi, host: LiveSyncHost): void {
  if (cur) return; const cues = host.cues(); const was = host.timing();
  const card = h('div', { class: 'pcx-ls', role: 'dialog', 'aria-label': t('psLiveSync'), dir: document.documentElement.dir || 'ltr' });
  if (!cues?.length) { card.append(h('header', { class: 'pcx-ls-head' }, h('b', null, t('psLiveSync')), h('button', { type: 'button', class: 'pcx-pop-close', 'aria-label': t('close'), onclick: () => close(false) }, pcIcon('x', 14, 2.2))), h('p', { class: 'pcx-pop-note', dir: 'auto' }, t('psLiveNoLines'))); }
  let points: SyncPoint[] = []; let nudge = 0;
  // (The line's own time at the video's time `c`, under the timing in use when the card opened plus the points so far.)
  const own = (c: number) => { const tm = host.timing(); return (c - tm.delay) / (tm.rate || 1); };
  const apply = () => { const base = points.length ? timingOf(points, nudge) : { delay: was.delay + nudge, rate: was.rate }; host.setTiming(base.delay, base.rate, false); paint(); };
  const heardLine = (i: number) => { if (!cues?.[i]) return; points = addPoint(points, { t: cues[i].start, at: api.video.currentTime }); nudge = 0; apply(); };
  const list = h('div', { class: 'pcx-ls-list' }); const state = h('p', { class: 'pcx-ls-state', 'aria-live': 'polite' }); const warn = h('p', { class: 'pcx-ls-warn', 'aria-live': 'polite' });
  const nv = h('span', { class: 'pcx-delay-v', dir: 'ltr' });
  let shownFrom = -1;
  const paint = () => {
    if (!cues?.length) return;
    const tm = host.timing(); const i = Math.max(0, lineAt(cues, own(api.video.currentTime)));
    if (i !== shownFrom) { shownFrom = i; const from = Math.max(0, i - 2); list.replaceChildren(...cues.slice(from, from + 7).map((c, k) => { const idx = from + k; return h('div', { class: 'pcx-ls-row' + (idx === i ? ' now' : ''), dataset: { i: String(idx) } }, h('span', { class: 'pcx-ls-time', dir: 'ltr' }, fmt(c.start * tm.rate + tm.delay)), h('span', { class: 'pcx-ls-text', dir: 'auto' }, c.text.replace(/\{[^}]*\}|<[^>]+>/g, '').replace(/\\N/g, ' ').split('\n').join(' ')), h('button', { type: 'button', class: 'pcx-sp-use', onclick: () => heardLine(idx) }, t('psHeardNow'))); })); }
    state.textContent = points.length === 0 ? t('psLiveStep1') : points.length === 1 ? t('psLiveStep2') : t('psLiveStep3');
    const ev = evaluatePoints(points); warn.textContent = ev.gapSec !== null ? t('psLiveTooClose', { s: localDigits(ev.gapSec) }) : ev.slopePct !== null ? t('psLiveTooSteep', { p: localDigits(ev.slopePct) }) : ''; warn.hidden = !warn.textContent;
    nv.textContent = `${tm.delay > 0 ? '+' : tm.delay < 0 ? '−' : ''}${localDigits(Math.abs(tm.delay).toFixed(2))} s${Math.abs(tm.rate - 1) > 1e-5 ? ` · ×${localDigits(tm.rate.toFixed(4))}` : ''}`;
  };
  const fmt = (s: number) => { const v = Math.max(0, s); const m = Math.floor(v / 60); return localDigits(`${m}:${String(Math.floor(v % 60)).padStart(2, '0')}`); };
  const nb = (d: number) => h('button', { type: 'button', class: 'pcx-delay-step', dir: 'ltr', onclick: () => { nudge = Math.round((nudge + d) * 100) / 100; apply(); } }, `${d > 0 ? '+' : '−'}${localDigits('0.1')}s`);
  if (cues?.length) card.append(
    h('header', { class: 'pcx-ls-head' }, pcIcon('audioLines', 15, 2.2), h('b', { class: 'grow' }, t('psLiveSync')), nv),
    state, warn, list,
    h('div', { class: 'pcx-delay-steps' }, nb(-0.1), h('i'), nb(0.1)),
    h('div', { class: 'pcx-ls-foot' }, h('button', { type: 'button', class: 'pcx-sp-use ghost', onclick: () => { points = []; nudge = 0; host.setTiming(was.delay, was.rate, false); paint(); } }, pcIcon('rotateCcw', 12, 2.2), t('reset')), h('span', { class: 'grow' }),
      h('button', { type: 'button', class: 'pcx-sp-use ghost', onclick: () => close(false) }, t('cancel')), h('button', { type: 'button', class: 'pcx-sp-use pcx-ls-done', onclick: () => close(true) }, pcIcon('check', 12, 2.6), t('psDone'))));
  const tick = window.setInterval(() => { if (!card.isConnected) { window.clearInterval(tick); return; } paint(); }, 250);
  const onKey = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; e.preventDefault(); e.stopImmediatePropagation(); close(false); };
  window.addEventListener('keydown', onKey, true);
  function close(keep: boolean) { if (!cur) return; cur = null; window.clearInterval(tick); window.removeEventListener('keydown', onKey, true); card.remove(); api.holdChrome(false, 'panel'); const tm = host.timing(); if (keep) host.setTiming(tm.delay, tm.rate, true); else host.setTiming(was.delay, was.rate, false); }
  cur = { close, heard: () => { if (!cues?.length) return; const i = lineAt(cues, own(api.video.currentTime)); if (i >= 0) heardLine(i); } };
  api.root.append(card); api.holdChrome(true, 'panel'); paint();
}
