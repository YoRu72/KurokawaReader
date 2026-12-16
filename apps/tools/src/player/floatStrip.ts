// A small horizontal strip floating over the video (PL1): the frame strip (a frame back · the picture saved · a
// frame on · close) and the A/B strip (A · clear · B · the clip) are this one component. Four equal targets (48 px on
// a phone, 40 on a computer) in a rounded pill of the app's dark surface; dragged anywhere by its body (a tap on a
// button stays a tap), its place kept per orientation, inside the screen's safe area; it stays while the player's
// controls hide, and takes only the touches inside its own box. Two strips shown at once never overlap: the second
// docks below the first unless it was placed by hand. The order is left to right in every language
// when the caller says so (the player's two strips, as the seek bar); the caller gives the items in that order.
import { h, icon } from '../ui/dom';
import { zoomOf } from '../ui/zoomOf';

export interface StripItem {
  id: string; label: string; icon?: string; text?: string; /** Extra classes of its button. */ cls?: string;
  run(): void;
  /** Held: another action (the frame strip's camera reopens the full sheet). */ hold?(): void;
  /** Held down: repeated (the frame steps). */ repeat?: boolean;
  disabled?(): boolean; on?(): boolean;
  /** A toggle: its state as aria-pressed (and the highlight). */ pressed?(): boolean;
  /** Its name now (a toggle's state, a disabled button's reason). */ title?(): string;
  /** A tiny label under the button (A's set time). */ sub?(): string;
}
export interface Strip { el: HTMLElement; refresh(): void; tick(id: string): void; shake(id: string): void; remove(): void; /** Put in its place again (kept, or its home). */ place(): void; /** Placed by hand in this orientation. */ placed(): boolean }
type Pos = { x: number; y: number };
const KEY = (k: string, portrait: boolean) => `kt.player.strip.${k}.${portrait ? 'p' : 'l'}`;
const shown = new Set<HTMLElement>();

/** Where a strip was left in this orientation (fractions of the player's box), or `legacy` (an older key's place). */
export function savedPos(key: string, portrait: boolean, legacy?: string): Pos | null {
  for (const k of [KEY(key, portrait), legacy].filter(Boolean) as string[]) { try { const p = JSON.parse(localStorage.getItem(k) || 'null') as Pos | null; if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) return p; } catch { /* none */ } }
  return null;
}
/** A place kept inside the box: margins for the screen's safe area (its insets, or 8 px). */
export function clampPos(x: number, y: number, w: number, hh: number, box: { width: number; height: number }, safe = { top: 8, bottom: 8, left: 8, right: 8 }): Pos {
  return { x: Math.max(safe.left, Math.min(box.width - w - safe.right, x)), y: Math.max(safe.top, Math.min(box.height - hh - safe.bottom, y)) };
}

export function floatStrip(root: HTMLElement, o: { key: string; label: string; items: StripItem[]; legacyPos?: string; onPress?(): void; cls?: string; /** Its own direction (left to right, as the seek bar, in every language). */ dir?: 'ltr'; /** Its place when not placed by hand (the player's: beside the frame pad). */ home?(w: number, h: number): Pos | null }): Strip {
  const el = h('div', { class: 'kt-fstrip' + (o.cls ? ` ${o.cls}` : ''), role: 'toolbar', 'aria-label': o.label, 'data-strip': o.key, dir: o.dir ?? null });
  const btns = new Map<string, HTMLButtonElement>(); let timer = 0;
  const stop = () => { window.clearTimeout(timer); window.clearInterval(timer); timer = 0; };
  for (const it of o.items) {
    const b = h('button', { type: 'button', class: 'kt-fs-btn' + (it.cls ? ` ${it.cls}` : ''), 'data-id': it.id, 'aria-label': it.label, title: it.label }, it.text ? h('b', null, it.text) : icon(it.icon ?? 'close'), h('small', { class: 'kt-fs-sub', 'aria-hidden': 'true' })) as HTMLButtonElement;
    let held = false;
    b.addEventListener('pointerdown', () => {
      if (b.disabled) return; held = false; stop();
      if (it.repeat) { it.run(); held = true; timer = window.setTimeout(() => { timer = window.setInterval(() => it.run(), 110); }, 420); }
      else if (it.hold) timer = window.setTimeout(() => { held = true; timer = 0; it.hold!(); }, 550);
    });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const) b.addEventListener(ev, stop);
    b.addEventListener('click', (e) => { e.stopPropagation(); if (held) { held = false; return; } if (!b.disabled) { it.run(); o.onPress?.(); } refresh(); });
    btns.set(it.id, b); el.append(b);
  }
  const refresh = () => { for (const it of o.items) { const b = btns.get(it.id)!; const dis = !!it.disabled?.(); b.disabled = dis; b.setAttribute('aria-disabled', String(dis)); b.classList.toggle('on', !!it.on?.() || !!it.pressed?.()); if (it.pressed) b.setAttribute('aria-pressed', String(!!it.pressed())); if (it.title) { const tt = it.title(); b.title = tt; b.setAttribute('aria-label', tt); } const s = it.sub?.() ?? ''; const sm = b.querySelector('.kt-fs-sub')!; sm.textContent = s; b.classList.toggle('has-sub', !!s); } };
  // ---- the place
  const portrait = () => window.innerHeight >= window.innerWidth;
  const safe = () => { const cs = getComputedStyle(root); const v = (n: string) => parseFloat(cs.getPropertyValue(n)) || 0; return { top: 8 + Math.max(v('--safe-top'), 0), bottom: 8 + Math.max(v('--safe-bottom'), 0), left: 8 + Math.max(v('--safe-left'), 0), right: 8 + Math.max(v('--safe-right'), 0) }; };
  // (A box of the window in the strip's own CSS px: divided by its zoom — the interface size, pcwide.css.)
  const inZ = (q: DOMRect) => { const z = zoomOf(el); return { left: q.left / z, top: q.top / z, right: q.right / z, bottom: q.bottom / z, width: q.width / z, height: q.height / z }; };
  const place = () => {
    const r = inZ(root.getBoundingClientRect()); const w = el.offsetWidth, hh = el.offsetHeight; if (!r.width || !w) return;
    let p = savedPos(o.key, portrait(), o.legacyPos); let x: number, y: number;
    if (p) { x = p.x * r.width; y = p.y * r.height; }
    else {
      // (Not placed yet: its home, else at the right in every language, a fifth down; below the other strip when one is there.)
      const hm = o.home?.(w, hh); x = hm ? hm.x : r.width - w - 16; y = hm ? hm.y : r.height * 0.2;
      if (!hm) for (const other of shown) if (other !== el && other.isConnected) { const q = inZ(other.getBoundingClientRect()); y = Math.max(y, q.bottom - r.top + 10); }
    }
    const c = clampPos(x, y, w, hh, r, safe()); el.style.left = `${c.x}px`; el.style.top = `${c.y}px`;
    // (Still over another strip — both placed by hand on the same spot —: moved below it.)
    for (const other of shown) if (other !== el && other.isConnected) { const a = inZ(el.getBoundingClientRect()), q = inZ(other.getBoundingClientRect()); if (a.left < q.right && a.right > q.left && a.top < q.bottom && a.bottom > q.top) { const c2 = clampPos(a.left - r.left, q.bottom - r.top + 10, w, hh, r, safe()); el.style.top = `${c2.y}px`; if (c2.y + hh > q.top - r.top && c2.y < q.bottom - r.top) el.style.top = `${clampPos(0, q.top - r.top - hh - 10, w, hh, r, safe()).y}px`; } }
  };
  el.addEventListener('pointerdown', (e) => {
    e.stopPropagation(); const onBtn = (e.target as HTMLElement).closest('button');
    const z = zoomOf(el); const r0 = inZ(root.getBoundingClientRect()); const p0 = inZ(el.getBoundingClientRect()); const dx = e.clientX / z - p0.left, dy = e.clientY / z - p0.top; const sx = e.clientX, sy = e.clientY; let moving = false;
    const mv = (m: PointerEvent) => {
      if (!moving && Math.hypot(m.clientX - sx, m.clientY - sy) < 8) return;
      if (!moving) { moving = true; stop(); el.classList.add('dragging'); try { el.setPointerCapture(m.pointerId); } catch { /* gone */ } }
      m.preventDefault(); const c = clampPos(m.clientX / z - r0.left - dx, m.clientY / z - r0.top - dy, p0.width, p0.height, r0, safe()); el.style.left = `${c.x}px`; el.style.top = `${c.y}px`;
    };
    const up = () => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); el.classList.remove('dragging');
      if (!moving) return; const r = root.getBoundingClientRect(), p1 = el.getBoundingClientRect();
      try { localStorage.setItem(KEY(o.key, portrait()), JSON.stringify({ x: (p1.left - r.left) / r.width, y: (p1.top - r.top) / r.height })); } catch { /* private */ }
      // (A drag that began on a button is not also its tap.)
      if (onBtn) { const kill = (c: Event) => { c.stopPropagation(); c.preventDefault(); }; onBtn.addEventListener('click', kill, { capture: true, once: true }); window.setTimeout(() => onBtn.removeEventListener('click', kill, { capture: true }), 50); }
    };
    if (!onBtn) e.preventDefault();
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  });
  el.addEventListener('click', (e) => e.stopPropagation()); el.addEventListener('dblclick', (e) => e.stopPropagation());
  const onResize = () => place(); window.addEventListener('resize', onResize);
  root.append(el); shown.add(el); refresh(); requestAnimationFrame(place);
  return {
    el, refresh,
    tick: (id) => { const b = btns.get(id); if (!b) return; b.classList.remove('ticked'); void b.offsetWidth; b.classList.add('ticked'); window.setTimeout(() => b.classList.remove('ticked'), 1400); },
    shake: (id) => { const b = btns.get(id); if (!b) return; b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake'); window.setTimeout(() => b.classList.remove('shake'), 400); },
    place, placed: () => !!savedPos(o.key, portrait(), o.legacyPos),
    remove: () => { stop(); window.removeEventListener('resize', onResize); shown.delete(el); el.remove(); },
  };
}
