// A computer's player tooltips (another player's): one tip over the control the pointer rests on, after 500 ms, fading
// in 100 ms; above it 6 px off (below when there is no room), shifted to stay 8 px inside the window; the action's keys
// in force as key caps beside its name, a second line where there is one. Hidden while a menu of the bars is open.
import { h } from '../../ui/dom';
import { zoomOf } from '../../ui/zoomOf';
import * as KT from '../keyTable';

export interface TipSpec { label: () => string; keys?: () => string | null; sub?: () => string }
const GAP = 6; const EDGE = 8; const DELAY = 500;

/** The key caps of an action's keys: one cap per key of a combination, «/» between the combinations. */
export function keyCaps(keyId: string): HTMLElement | null {
  const hint = KT.keyHint(keyId); if (!hint) return null;
  const out = h('span', { class: 'pcx-caps', dir: 'ltr' });
  hint.split(' / ').forEach((combo, i) => { if (i) out.append(h('span', { class: 'pcx-caps-or' }, '/')); out.append(h('span', { class: 'pcx-combo' }, ...combo.split('+').map((k) => h('kbd', { class: 'pcx-kbd' }, k)))); });
  return out;
}

export interface Tips { tip(el: HTMLElement, spec: TipSpec): void; hide(): void; el: HTMLElement }
export function pcTips(root: HTMLElement, busy: () => boolean): Tips {
  const el = h('div', { class: 'pcx-tip', role: 'tooltip', 'aria-hidden': 'true' });
  const specs = new WeakMap<Element, TipSpec>(); let timer = 0; let over: HTMLElement | null = null;
  const hide = () => { window.clearTimeout(timer); el.classList.remove('on'); over = null; };
  const place = (b: HTMLElement) => {
    // (In the tip's own CSS px: the window's measures divided by its zoom — the interface size, pcwide.css.)
    const z = zoomOf(el); const q = b.getBoundingClientRect(); const r = { left: q.left / z, top: q.top / z, width: q.width / z, bottom: q.bottom / z }; const tw = el.offsetWidth, th = el.offsetHeight;
    const above = r.top - GAP - th >= EDGE || r.bottom + GAP + th > window.innerHeight / z - EDGE;
    let left = r.left + r.width / 2 - tw / 2; left = Math.max(EDGE, Math.min(window.innerWidth / z - EDGE - tw, left));
    el.style.left = `${Math.round(left)}px`; el.style.top = `${Math.round(above ? r.top - GAP - th : r.bottom + GAP)}px`;
  };
  const show = (b: HTMLElement) => {
    const s = specs.get(b); if (!s || !b.isConnected || busy()) return;
    const keys = s.keys?.(); const caps = keys ? keyCaps(keys) : null;
    const main = h('span', { class: 'pcx-tip-main' }, h('span', { dir: 'auto' }, s.label()), caps);
    const sub = s.sub?.(); el.replaceChildren(main, sub ? h('span', { class: 'pcx-tip-sub', dir: 'auto' }, sub) : '');
    place(b); el.classList.add('on');
  };
  const of = (e: Event) => { let n = e.target as Element | null; while (n && n !== root) { if (specs.has(n)) return n as HTMLElement; n = n.parentElement; } return null; };
  root.addEventListener('pointerover', (e) => { if ((e as PointerEvent).pointerType !== 'mouse') return; const b = of(e); if (b === over) return; hide(); if (!b) return; over = b; timer = window.setTimeout(() => show(b), DELAY); });
  root.addEventListener('pointerout', (e) => { const to = (e as PointerEvent).relatedTarget as Node | null; if (over && (!to || !over.contains(to))) hide(); });
  root.addEventListener('pointerdown', hide, true); root.addEventListener('wheel', hide, { passive: true });
  root.append(el);
  return { el, hide, tip: (b, spec) => { specs.set(b, spec); b.removeAttribute('title'); } };
}
