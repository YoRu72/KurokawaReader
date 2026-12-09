// An episode's (or a film's) download button: an arrow to start it, a ring that fills as it comes (its number swapped
// for a cross on hover or focus: a tap cancels), the ring dimmed when paused (a tap resumes), a tick when it is here,
// a turning arrow when it failed (a tap retries). `update` moves it in place as the engine reports.
// (Its styles come with it, as text put in the page once: CSS imported from a lazy module would land in app.css.)
import css from '../styles/epdl.css' with { type: 'text' };
import { h, icon } from '../ui/dom';
import { t, localDigits } from '../i18n';
import type { EpDl } from '../downloads/epDlState';

export interface EpDlOptions {
  onStart: () => void;
  /** Queued or downloading: tapped to cancel. */
  onCancel: () => void;
  /** Paused or failed: tapped to resume or retry. */
  onRetry: () => void;
  /** Downloaded: tapped (nothing when not given). */
  onDone?: () => void;
  /** Its side in px (at least 40: a finger's). */
  size?: number;
  /** A label beside the ring (a film's button, not a row's): what a tap does. */
  label?: boolean;
}
export type EpDlButton = HTMLButtonElement & { update: (s: EpDl) => void };

const NS = 'http://www.w3.org/2000/svg';
const GLYPH: Record<EpDl['kind'], string> = { none: 'download', queued: 'clock', downloading: '', paused: 'pause', done: 'check', failed: 'refresh' };

/** What a tap does, said (its label and its tooltip). */
export function epDlLabel(s: EpDl): string {
  const p = localDigits(s.pct);
  switch (s.kind) {
    case 'queued': return t('epDlQueued');
    case 'downloading': return t('epDlCancelPct', { p });
    case 'paused': return t('epDlPaused', { p });
    case 'done': return t('downloaded');
    case 'failed': return t('epDlRetry');
    default: return t('epDlStart');
  }
}

export function epDlButton(state: EpDl, o: EpDlOptions): EpDlButton {
  if (!document.getElementById('epdl-css')) document.head.append(h('style', { id: 'epdl-css' }, css as string));
  const dim = Math.max(40, o.size ?? 40);
  const r = (dim - 7) / 2; const circ = 2 * Math.PI * r; const stroke = dim >= 38 ? 2.5 : 2.2;
  const ring = document.createElementNS(NS, 'svg'); ring.setAttribute('class', 'ep-dl-ring'); ring.setAttribute('aria-hidden', 'true');
  ring.setAttribute('width', String(dim)); ring.setAttribute('height', String(dim)); ring.setAttribute('viewBox', `0 0 ${dim} ${dim}`);
  const circle = (cls: string) => { const c = document.createElementNS(NS, 'circle'); c.setAttribute('class', cls); c.setAttribute('cx', String(dim / 2)); c.setAttribute('cy', String(dim / 2)); c.setAttribute('r', String(r)); c.setAttribute('fill', 'none'); c.setAttribute('stroke-width', String(stroke)); return c; };
  const track = circle('ep-dl-track'); const arc = circle('ep-dl-arc'); arc.setAttribute('stroke-linecap', 'round'); arc.setAttribute('stroke-dasharray', String(circ));
  ring.append(track, arc);
  const num = h('span', { class: 'ep-dl-pct' }); const glyph = h('span', { class: 'ep-dl-ic' }); const x = h('span', { class: 'ep-dl-x' }, icon('close'));
  const disc = h('span', { class: 'ep-dl-disc', style: { width: `${dim}px`, height: `${dim}px` } }, ring, num, glyph, x);
  const text = o.label ? h('span', { class: 'ep-dl-l' }) : null;
  let cur = state;
  const b = h('button', { type: 'button', class: 'ep-dl' + (o.label ? ' labelled' : ''), onclick: (ev: Event) => {
    ev.stopPropagation();
    const k = cur.kind;
    if (k === 'none') o.onStart(); else if (k === 'queued' || k === 'downloading') o.onCancel(); else if (k === 'paused' || k === 'failed') o.onRetry(); else o.onDone?.();
  } }, disc, text) as EpDlButton;
  let glyphOf = '';
  b.update = (s: EpDl) => {
    cur = s; b.dataset.st = s.kind;
    const label = epDlLabel(s); b.setAttribute('aria-label', label); b.title = label;
    if (text) text.textContent = s.kind === 'none' ? t('epDownloadBest') : label;
    arc.setAttribute('stroke-dashoffset', String(circ * (1 - Math.min(1, Math.max(0.03, s.pct / 100)))));
    num.textContent = s.kind === 'downloading' ? localDigits(s.pct) : '';
    if (glyphOf !== GLYPH[s.kind]) { glyphOf = GLYPH[s.kind]; glyph.replaceChildren(...(glyphOf ? [icon(glyphOf)] : [])); }
  };
  b.update(state);
  return b;
}
