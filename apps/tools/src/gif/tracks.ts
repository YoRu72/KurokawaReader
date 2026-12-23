// GIF — when each layer is on, under the strip and on its scale: a bar for each of them on a computer, for the one at
// hand on a phone. Moved whole or by its ends; an end taken to the range's own end stays with it. Left to right always.
import { h, icon } from '../ui/dom';
import { t } from '../i18n';
import type { Layer } from './layers';
import { KIND_ICON, layerName } from './parts';
import type { GifProject } from './project';
import { momentLabel } from './strip';

export interface TrackOptions { onPick(id: string): void; onSpan(id: string, from: number | null, to: number | null, done: boolean): void }
const pct = (v: number): string => `${Math.round(Math.min(1, Math.max(0, v)) * 1e5) / 1e3}%`;

export class LayerTracks {
  readonly el: HTMLElement; private p!: GifProject; private from = 0; private to = 1; private hand = false; private last = '';
  constructor(private o: TrackOptions) { this.el = h('div', { class: 'gif-tracks', dir: 'ltr', role: 'group', 'aria-label': t('gifTracks'), hidden: true }); this.drag(); }
  private at(x: number): number { return (x - this.from) / (this.to - this.from); }
  set(p: GifProject, from: number, to: number, sel: string | null, all: boolean): void {
    this.p = p; this.from = from; this.to = Math.max(from + 0.04, to); const ls = all ? [...p.layers].reverse() : p.layers.filter((l) => l.id === sel); this.el.hidden = !ls.length;
    const key = `${ls.map((l) => `${l.id}:${l.kind}:${layerName(l)}`).join('|')}/${sel}`; if (key !== this.last && !this.hand) { this.last = key; this.el.replaceChildren(...ls.map((l) => this.row(l, l.id === sel))); }
    for (const l of ls) {
      const row = this.el.querySelector<HTMLElement>(`[data-track="${l.id}"]`); if (!row) continue; const a = l.from === null ? p.a : l.from, b = l.to === null ? p.b : l.to; const x0 = this.at(Math.max(a, this.from)), x1 = this.at(Math.min(b, this.to)); const bar = row.firstElementChild as HTMLElement; bar.style.left = pct(x0); bar.style.width = pct(Math.max(0, x1 - x0)); row.classList.toggle('off', b <= p.a || a >= p.b);
      for (const g of bar.querySelectorAll<HTMLElement>('[data-end]')) { const v = g.dataset.end === 'a' ? a : b; g.setAttribute('aria-valuemin', '0'); g.setAttribute('aria-valuemax', String(Math.round(p.src.dur * 10) / 10)); g.setAttribute('aria-valuenow', String(Math.round(v * 10) / 10)); g.setAttribute('aria-valuetext', momentLabel(v)); }
    }
  }
  private row(l: Layer, on: boolean): HTMLElement { const grip = (end: 'a' | 'b') => h('i', { class: `gif-track-h ${end}`, 'data-end': end, tabindex: '0', role: 'slider', 'aria-label': `${t(end === 'a' ? 'gifFrom' : 'gifTo')} — ${layerName(l)}` }); return h('div', { class: 'gif-track' + (on ? ' on' : ''), 'data-track': l.id }, h('div', { class: 'gif-track-bar', 'data-end': 'both' }, on ? grip('a') : null, h('span', { dir: 'auto' }, icon(KIND_ICON[l.kind]), layerName(l)), on ? grip('b') : null)); }
  private told(l: Layer, end: string, a0: number, b0: number, d: number, done: boolean): void {
    const { p } = this; const s = p.speed / p.look.fps; let a = a0, b = b0; if (end === 'both') { a += d; b += d; } else if (end === 'a') a = Math.min(b - s, a + d); else b = Math.max(a + s, b + d);
    a = Math.max(p.a, a); b = Math.min(p.b, b); if (b - a < s) return; this.o.onSpan(l.id, a <= p.a + s / 2 ? null : a, b >= p.b - s / 2 ? null : b, done);
  }
  private ends(l: Layer): [number, number] { return [Math.max(this.p.a, l.from ?? this.p.a), Math.min(this.p.b, l.to ?? this.p.b)]; }
  private drag(): void {
    this.el.addEventListener('pointerdown', (ev) => {
      const row = (ev.target as HTMLElement).closest<HTMLElement>('[data-track]'); if (!row || (ev.pointerType === 'mouse' && ev.button !== 0)) return; const l = this.p.layers.find((x) => x.id === row.dataset.track); if (!l) return; const end = (ev.target as HTMLElement).closest<HTMLElement>('[data-end]')?.dataset.end; ev.preventDefault(); if (!end) { this.o.onPick(l.id); return; }
      const [a, b] = this.ends(l); const w = this.el.getBoundingClientRect().width; const x0 = ev.clientX; let moved = false; this.hand = true; this.el.setPointerCapture(ev.pointerId); const by = (m: PointerEvent) => ((m.clientX - x0) / w) * (this.to - this.from);
      // (A bar as long as the range has nowhere to go: moved whole only when it is shorter.)
      const go = (m: PointerEvent) => { if (m.pointerId !== ev.pointerId || (!moved && Math.abs(m.clientX - x0) < 4)) return; moved = true; const d = by(m); this.told(l, end, a, b, end === 'both' ? Math.min(this.p.b - b, Math.max(this.p.a - a, d)) : d, false); };
      const up = (m: PointerEvent) => { if (m.pointerId !== ev.pointerId) return; for (const [k, f] of [['pointermove', go], ['pointerup', up], ['pointercancel', up]] as const) this.el.removeEventListener(k, f as EventListener); this.hand = false; if (moved) { const d = by(m); this.told(l, end, a, b, end === 'both' ? Math.min(this.p.b - b, Math.max(this.p.a - a, d)) : d, true); } else this.o.onPick(l.id); };
      this.el.addEventListener('pointermove', go); this.el.addEventListener('pointerup', up); this.el.addEventListener('pointercancel', up);
    });
    this.el.addEventListener('keydown', (ev) => {
      const g = (ev.target as HTMLElement).closest<HTMLElement>('i[data-end]'); const d = ev.key === 'ArrowLeft' ? -1 : ev.key === 'ArrowRight' ? 1 : 0; const l = g && this.p.layers.find((x) => x.id === g.closest<HTMLElement>('[data-track]')?.dataset.track); if (!g || !d || !l) return; ev.preventDefault(); ev.stopPropagation(); this.told(l, g.dataset.end!, ...this.ends(l), ((ev.shiftKey ? 10 : 1) * d * this.p.speed) / this.p.look.fps, true);
    });
  }
}
