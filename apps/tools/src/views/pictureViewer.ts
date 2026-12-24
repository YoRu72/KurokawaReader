// The large view of a list of pictures, full screen: a manga's covers, a page or a banner of the reader, Capture's stills.
// It knows nothing of where they come from: the caller gives the list, a way to load each one, and what can be done.
// A phone: a swipe turns to the next one, which already looks in at the edge; pinch and double tap zoom; a swipe down
// closes. A computer: arrows on the picture, ← → Home End Esc + −, the wheel. Below, a strip of small ones that follows.
// In Arabic the list runs from right to left: the strip, the swipe and the keys with it.
// (Its styles come with it, as text put in the page once: CSS imported from a lazy module would land in app.css.)
import css from '../styles/picture-viewer.css' with { type: 'text' };
import { h, icon, iconButton, openSheet } from '../ui/dom';
import { pushLayer } from '../ui/backstack';
import { reducedMotion, Track, commits } from '../ui/drag';
import { zoomOf } from '../ui/zoomOf';
import { t, localDigits } from '../i18n';

export interface Picture { /** The same as long as it is the same picture. */ id: string; /** Shown blurred. */ veil?: boolean; title?: string; sub?: string; /** Its size in pixels, when known before it is loaded. */ w?: number; h?: number; /** A video's still: a Play button on it. */ play?: boolean }
/** `small` for the strip and the first moment, `big` for the screen, `full` once it is zoomed in. */
export type PictureSize = 'small' | 'big' | 'full';
export interface PictureAction { id: string; icon: string; label: string; run(p: Picture, i: number): unknown; /** The wide button; the others are round. */ main?: boolean; /** Not offered for this picture when false. */ when?(p: Picture): boolean; /** How it looks when it is already so for this picture. */ done?(p: Picture): { icon: string; label: string } | null; /** Its key on a computer ('Delete', 'ctrl+c'). */ key?: string }
export interface PictureViewerOpts {
  items: Picture[]; start?: number;
  /** What the whole is, for a screen reader. */
  label: string;
  /** An address an <img> may be given (never a site's that refuses to be shown in a page); null: it cannot be had. */
  load(p: Picture, size: PictureSize): string | null | Promise<string | null>;
  /** Forgets that a picture failed, before «Try again». */
  retry?(p: Picture): void;
  actions?: PictureAction[]; more?: PictureAction[];
  /** A line about the picture, once it is drawn. */
  details?(p: Picture, img: HTMLImageElement): string | Promise<string>;
  /** Something other than a picture in its place (a video with its own controls). */
  own?(p: Picture): { el: HTMLElement; stop(): void } | null;
  onPlay?(p: Picture): void;
  onShow?(p: Picture, i: number): void; onClose?(at: number): void;
  strip?: boolean; /** Zoom buttons on a phone too. */ zoomButtons?: boolean;
  /** Width over height that most of them have: 2/3 for covers and pages. */
  ratio?: number;
  /** Class names of an older viewer that tests and styles know its parts by: `<alias>-img`, `<alias>-stage`… */
  alias?: string; cls?: string; name?: string;
}
export interface PictureViewer { el: HTMLElement; readonly at: number; go(i: number): void; /** Another list (one deleted, more found); `at`: which one is shown. */ set(items: Picture[], at: number): void; /** What the buttons say, read again. */ again(): void; close(): void }

interface Slide { i: number; id: string; el: HTMLElement; pic: HTMLElement; small: HTMLImageElement; img: HTMLImageElement; fail: HTMLElement; ratio: number; w: number; h: number; own?: { el: HTMLElement; stop(): void }; full?: boolean }
const isPc = (): boolean => document.documentElement.classList.contains('pc');
const GAP = 14;

export function openPictures(o: PictureViewerOpts): PictureViewer {
  if (!document.getElementById('pv-css')) document.head.append(h('style', { id: 'pv-css' }, css as string));
  let items = o.items; let at = Math.max(0, Math.min(items.length - 1, o.start ?? 0)); let pos = at; let shut = false; let way = 1;
  const pc = isPc(); const rtl = document.documentElement.dir === 'rtl'; const dir = rtl ? -1 : 1; const usual = o.ratio ?? 2 / 3; const neighbour = pc ? 0.8 : 0.91;
  const c = (part: string): string => `pv-${part}${o.alias ? ` ${o.alias}-${part}` : ''}`;
  const opener = document.activeElement as HTMLElement | null;

  /* ---------- its parts ---------- */
  const title = h('b', { class: c('name'), dir: 'auto' }); const sub = h('span', { class: c('sub'), dir: 'auto' }); const count = h('span', { class: c('count'), 'aria-live': 'polite' });
  const zoomIn = iconButton('zoomIn', t('capZoomIn'), () => zoomBy(1.6)); const zoomOut = iconButton('zoomOut', t('capZoomOut'), () => zoomBy(1 / 1.6)); const zooms = pc || o.zoomButtons;
  const menuBtn = iconButton('more', t('more'), (e) => openMore(e)); menuBtn.hidden = !o.more?.length;
  const head = h('div', { class: c('head') }, iconButton('close', t('close'), () => close()), h('span', { class: 'pv-names' }, title, sub), count, ...(zooms ? [zoomOut, zoomIn] : []), menuBtn);
  const stage = h('div', { class: c('stage') });
  const prev = h('button', { type: 'button', class: `${c('prev')} pv-arrow`, 'aria-label': t('previous'), title: t('previous'), onclick: () => go(at - 1) }, icon(rtl ? 'chevronRight' : 'chevronLeft')) as HTMLButtonElement;
  const next = h('button', { type: 'button', class: `${c('next')} pv-arrow`, 'aria-label': t('next'), title: t('next'), onclick: () => go(at + 1) }, icon(rtl ? 'chevronLeft' : 'chevronRight')) as HTMLButtonElement;
  if (pc) stage.append(prev, next);
  const hint = h('p', { class: 'pv-hint', hidden: true }, t('pvHint')); const line = h('p', { class: c('details'), dir: 'auto', hidden: !o.details });
  const strip = h('div', { class: 'pv-strip', role: 'listbox', 'aria-label': t('pvAll'), hidden: o.strip === false }); const belt = h('div', { class: 'pv-belt' }); strip.append(belt);
  const acts = h('div', { class: c('bar') });
  const foot = h('div', { class: c('foot') }, hint, line, strip, acts);
  const root = h('div', { class: `pv${o.cls ? ` ${o.cls}` : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': o.label, tabindex: '-1' }, h('div', { class: 'pv-dark' }), stage, head, foot);

  /* ---------- where each picture stands ---------- */
  const slides = new Map<number, Slide>(); let W = 0, H = 0, rootH = 0, midY = 0;
  const measure = (): void => { const k = zoomOf(stage); const s = stage.getBoundingClientRect(), r = root.getBoundingClientRect(); W = s.width / k; H = s.height / k; rootH = r.height / k; midY = (s.top - r.top + s.height / 2) / k; for (const s1 of slides.values()) size(s1); place(); const x = Math.min(W / 2 - 40, Math.max(60, (H * usual) / 2 - 44)); for (const [b, side] of [[prev, -dir], [next, dir]] as const) b.style.transform = `translateX(${side * x}px)`; drawStrip(true); };
  const size = (s: Slide): void => {
    const side = items.length > 1 ? (pc ? 72 : Math.max(36, W * 0.097)) : pc ? 24 : 12; const box = { w: Math.max(80, W - side * 2), h: Math.max(80, H - 16) }; const p = items[s.i];
    let w = Math.min(box.w, box.h * s.ratio); const own = p?.w ?? s.img.naturalWidth; if (own && !s.own) w = Math.min(w, own * 1.5);
    s.w = w; s.h = w / s.ratio; Object.assign(s.el.style, { width: `${s.w}px`, height: `${s.h}px`, marginInlineStart: `${-s.w / 2}px`, marginTop: `${-s.h / 2}px` });
  };
  const wide = (i: number): number => slides.get(i)?.w ?? Math.min(W * 0.8, H * usual);
  /** How far slide `i` stands from the middle when `mid` is in the middle. */
  const far = (i: number, mid: number): number => { const s = Math.sign(i - mid); let x = 0; for (let k = mid; k !== i; k += s) x += wide(k) * (k === mid ? 1 : neighbour) / 2 + GAP + wide(k + s) * neighbour / 2; return s * x; };
  let zoom = 1, zx = 0, zy = 0, dropY = 0;
  function place(): void {
    const a = Math.floor(pos), f = pos - a;
    for (const s of slides.values()) {
      const x = f ? far(s.i, a) * (1 - f) + far(s.i, a + 1) * f : far(s.i, a); const d = Math.min(1, Math.abs(s.i - pos)); const mine = s.i === at;
      const k = (1 - (1 - neighbour) * d) * (mine && dropY > 0 ? Math.max(0.7, 1 - dropY / 1600) : 1);
      s.el.style.transform = `translate3d(${dir * x}px, ${mine ? dropY : 0}px, 0) scale(${k})`; s.el.style.opacity = zoom > 1 && !mine ? '0' : String(1 - (pc ? 0.65 : 0.55) * d); s.el.style.zIndex = d < 0.5 ? '2' : '1';
      s.pic.style.transform = mine && (zoom !== 1 || zx || zy) ? `translate3d(${zx}px, ${zy}px, 0) scale(${zoom})` : '';
    }
    root.style.setProperty('--pv-fade', String(Math.max(0, 1 - Math.max(0, dropY) / 420)));
  }

  /* ---------- the pictures themselves ---------- */
  const make = (i: number): Slide => {
    const p = items[i]; const small = h('img', { class: 'pv-small', alt: '', draggable: 'false', 'aria-hidden': 'true' }) as HTMLImageElement; const img = h('img', { class: 'pv-img', alt: [p.title, p.sub].filter(Boolean).join(' · '), draggable: 'false' }) as HTMLImageElement;
    const fail = h('div', { class: 'pv-fail', hidden: true }, icon('images'), h('span', null, t('pvFailed')), h('button', { type: 'button', class: 'btn tonal small', onclick: () => { o.retry?.(items[s.i]); fail.hidden = true; void fill(s, true); } }, t('tryAgain')));
    const pic = h('div', { class: 'pv-pic' }, small, img); const el = h('div', { class: `pv-slide loading${p.veil ? ' veil' : ''}`, 'data-i': String(i) }, pic, fail);
    const s: Slide = { i, id: p.id, el, pic, small, img, fail, ratio: p.w && p.h ? p.w / p.h : usual, w: 0, h: 0 };
    if (p.play) el.append(h('button', { type: 'button', class: c('play'), 'aria-label': t('play'), onclick: () => o.onPlay?.(items[s.i]) }, icon('play')));
    const learn = (e: HTMLImageElement) => () => { if (!(p.w && p.h) && e.naturalWidth && Math.abs(e.naturalWidth / e.naturalHeight - s.ratio) > 0.004) { s.ratio = e.naturalWidth / e.naturalHeight; size(s); place(); } el.classList.add(e === img ? 'ready' : 'near'); if (e === img) { el.classList.remove('loading'); fail.hidden = true; if (s.i === at) say(); } };
    small.onload = learn(small); img.onload = learn(img); img.onerror = () => { if (!img.getAttribute('src')) return; failed(s); };
    size(s); stage.append(el); return s;
  };
  const failed = (s: Slide): void => { s.el.classList.remove('loading'); s.fail.hidden = false; if (s.i === at) say(); };
  const got = async (p: Picture, z: PictureSize): Promise<string | null> => { try { return await o.load(p, z); } catch { return null; } };
  const fill = async (s: Slide, again = false): Promise<void> => {
    const p = items[s.i]; const alive = (): boolean => !shut && slides.get(s.i) === s; if (again) { s.el.classList.add('loading'); s.img.removeAttribute('src'); }
    if (s.i === at && !s.own) { const own = o.own?.(p); if (own) { s.own = own; s.el.classList.remove('loading'); s.el.classList.add('has-own'); s.el.append(own.el); size(s); say(); return; } }
    if (!s.small.getAttribute('src')) void got(p, 'small').then((u) => { if (u && alive() && !s.el.classList.contains('ready')) s.small.src = u; });
    if (s.img.getAttribute('src')) return; const u = await got(p, 'big'); if (!alive()) return; if (u) s.img.src = u; else failed(s);
  };
  const leave = (s: Slide): void => { s.own?.stop(); s.img.removeAttribute('src'); s.small.removeAttribute('src'); s.el.remove(); slides.delete(s.i); };
  /** The one shown, the one before it and the next two: made and loaded in that order; all others are let go, so a list of
   *  hundreds never holds more than five. */
  const around = (): void => {
    const want = [at, at + way, at - way, at + 2 * way, at - 2 * way].filter((i) => i >= 0 && i < items.length);
    for (const s of [...slides.values()]) { if (!want.includes(s.i) || items[s.i]?.id !== s.id) leave(s); else if (s.own && s.i !== at) { s.own.stop(); s.own.el.remove(); s.own = undefined; s.el.classList.remove('has-own'); } }
    const mine = slides.get(at) ?? make(at); slides.set(at, mine);
    for (const s of slides.values()) { const on = s.i === at; for (const k of c('img').split(' ').slice(1)) s.img.classList.toggle(k, on); s.el.classList.toggle('on', on); if (on) s.el.removeAttribute('aria-hidden'); else s.el.setAttribute('aria-hidden', 'true'); }
    for (const i of want) if (!slides.has(i)) slides.set(i, make(i));
    void (async () => { for (const i of want.slice(0, 4)) { const s = slides.get(i); if (!s) continue; const f = fill(s); if (i === at) await Promise.race([f, new Promise((r) => { setTimeout(r, 600); })]); if (shut) return; } })();
  };
  const say = (): void => { const s = slides.get(at); const p = items[at]; if (!s || !p || !o.details) return; const my = at; void Promise.resolve(o.details(p, s.img)).then((x) => { if (my === at && !shut) line.textContent = x; }); };

  /* ---------- turning ---------- */
  let frame = 0;
  /** A spring that takes up the finger's own speed (`v`: pictures a millisecond) and settles without swinging. */
  const settle = (to: number, v = 0): void => {
    cancelAnimationFrame(frame); if (reducedMotion()) { pos = to; place(); return; }
    const x0 = pos - to, w = 0.0155, b = v + w * x0, t0 = performance.now();
    const step = (now: number): void => { const dt = Math.max(0, now - t0); pos = to + (x0 + b * dt) * Math.exp(-w * dt); if (dt > 60 && Math.abs(pos - to) < 0.0015) pos = to; place(); if (pos !== to && !shut) frame = requestAnimationFrame(step); };
    frame = requestAnimationFrame(step);
  };
  function go(i: number, v = 0): void {
    const to = Math.max(0, Math.min(items.length - 1, i)); if (to === at) { settle(at, v); return; }
    way = to > at ? 1 : -1; const jump = Math.abs(to - at) > 1; unzoom(); at = to; if (jump) pos = to - way * 0.35; around(); show(); settle(at, v);
  }
  function show(): void {
    const p = items[at]; if (!p) return; title.textContent = p.title ?? ''; sub.textContent = p.sub ?? ''; sub.hidden = !p.sub; count.textContent = items.length > 1 ? t('pvOf', { n: localDigits(at + 1), total: localDigits(items.length) }) : '';
    prev.disabled = at <= 0; next.disabled = at >= items.length - 1; prev.hidden = next.hidden = items.length < 2; line.textContent = ''; if (slides.get(at)?.el.classList.contains('ready')) say();
    drawActs(); drawStrip(); zoomState(); o.onShow?.(p, at);
  }

  /* ---------- zoom ---------- */
  const top = (): number => { const s = slides.get(at); const px = items[at]?.w ?? s?.img.naturalWidth ?? 0; return s ? Math.max(3, Math.min(8, (px / Math.max(1, s.w)) * 2)) : 3; };
  const zoomState = (): void => { root.classList.toggle('zoomed', zoom > 1); stage.classList.toggle('zoomed', zoom > 1); zoomOut.disabled = zoom <= 1; zoomIn.disabled = zoom >= top() - 0.01; };
  const bound = (): void => {
    const s = slides.get(at); if (!s) return; const bw = Math.max(0, (s.w * zoom - W) / 2); zx = Math.max(-bw, Math.min(bw, zx));
    const lo = rootH - midY - (s.h * zoom) / 2, hi = (s.h * zoom) / 2 - midY; zy = lo > hi ? 0 : Math.max(lo, Math.min(hi, zy));
  };
  /** Zoomed to `z` with the point (`x`, `y`, from the stage's middle) staying where it is. */
  const zoomTo = (z: number, x = 0, y = 0, ease = true): void => {
    const s = slides.get(at); if (!s || s.own) return; const to = Math.max(1, Math.min(top(), z)); zx = x - (x - zx) * (to / zoom); zy = y - (y - zy) * (to / zoom); zoom = to < 1.03 ? 1 : to; if (zoom === 1) { zx = 0; zy = 0; } else bound();
    s.pic.classList.toggle('ease', ease && !reducedMotion()); place(); zoomState();
    // (The picture itself once more is wanted than the screen's copy holds.)
    if (zoom > 1.3 && !s.full) { s.full = true; void got(items[at], 'full').then(async (u) => { if (!u || shut || slides.get(s.i) !== s) return; const big = new Image(); big.src = u; try { await big.decode(); } catch { return; } if (slides.get(s.i) === s) s.img.src = u; }); }
  };
  const zoomBy = (f: number): void => zoomTo(zoom * f);
  const unzoom = (): void => { if (zoom !== 1) { zoom = 1; zx = zy = 0; slides.get(at)?.pic.classList.remove('ease'); zoomState(); } };
  const point = (e: { clientX: number; clientY: number }): [number, number] => { const r = stage.getBoundingClientRect(), k = zoomOf(stage); return [(e.clientX - r.left - r.width / 2) / k, (e.clientY - r.top - r.height / 2) / k]; };

  /* ---------- fingers and the mouse ---------- */
  const pts = new Map<number, [number, number]>(); let tr: Track | null = null; let from = 0; let pan0: [number, number] = [0, 0]; let pinch: { d: number; z: number } | null = null; let many = false; let tap = { at: 0, x: 0, y: 0 }; let touch = false; let moved = false; let mouse: PointerEvent | null = null;
  const theirs = (e: Event): boolean => !!(e.target as Element).closest?.('button, video, [data-own]');
  // (The finger is the picture's alone, and the browser is told so: a flick it was not told about goes on inside it as a scroll nobody sees,
  // and the next tap — on a button of the page the picture was pulled away from — only stops that.)
  stage.addEventListener('touchmove', (e) => { if (e.cancelable && !theirs(e)) e.preventDefault(); }, { passive: false });
  stage.addEventListener('pointerdown', (e) => {
    if (theirs(e) || (e.pointerType === 'mouse' && e.button)) return; touch = e.pointerType !== 'mouse'; try { stage.setPointerCapture(e.pointerId); } catch { /* a pointer the browser no longer has */ }
    pts.set(e.pointerId, [e.clientX, e.clientY]); cancelAnimationFrame(frame); slides.get(at)?.pic.classList.remove('ease');
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: zoom }; many = true; tr = null; if (pos !== at || dropY) { dropY = 0; pos = at; place(); } return; }
    if (pts.size > 2) return; many = false; moved = false; mouse = touch ? null : e; tr = new Track(e.clientX, e.clientY, e.timeStamp); from = pos; pan0 = [zx, zy];
  });
  stage.addEventListener('pointermove', (e) => {
    const was = pts.get(e.pointerId); if (!was) return; pts.set(e.pointerId, [e.clientX, e.clientY]); const k = zoomOf(stage);
    if (pinch && pts.size >= 2) {
      const [a, b] = [...pts.values()]; const mid = { clientX: (a[0] + b[0]) / 2, clientY: (a[1] + b[1]) / 2 }; const [x, y] = point(mid);
      zx += (e.clientX - was[0]) / 2 / k; zy += (e.clientY - was[1]) / 2 / k; zoomTo(pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / Math.max(1, pinch.d), x, y, false); return;
    }
    if (!tr || many) return; tr.add(e.clientX, e.clientY, e.timeStamp); if (Math.abs(tr.dx) + Math.abs(tr.dy) > 6) moved = true;
    if (zoom > 1) { const want: [number, number] = [pan0[0] + tr.dx / k, pan0[1] + tr.dy / k]; [zx, zy] = want; bound(); over = want[0] - zx; zx += over * 0.25; place(); return; }
    const axis = tr.read(8, 1.1); if (axis === 'x' && items.length > 1) { const s = Math.sign(-tr.dx * dir) || 1; const step = Math.abs(far(at + s, at)) || W; let p = from - (tr.dx * dir) / k / step; const last = items.length - 1; if (p < 0) p *= 0.25; else if (p > last) p = last + (p - last) * 0.25; pos = Math.max(at - 1, Math.min(at + 1, p)); place(); }
    else if (axis === 'y' && touch) { dropY = tr.dy > 0 ? tr.dy / k : tr.dy / k * 0.15; place(); }
  });
  let over = 0;
  const up = (e: PointerEvent, cancelled = false): void => {
    if (!pts.delete(e.pointerId)) return; if (pinch && pts.size < 2) { pinch = null; if (zoom < 1.12) zoomTo(1); else { bound(); place(); } }
    if (pts.size) return; const g = tr; tr = null; if (!g || many) { many = false; return; } const k = zoomOf(stage);
    if (!cancelled) g.add(e.clientX, e.clientY, e.timeStamp);
    if (zoom > 1) {
      const o1 = over; over = 0; if (!cancelled && Math.abs(o1) > 70) { go(at + (o1 * dir < 0 ? 1 : -1)); return; } bound(); slides.get(at)?.pic.classList.add('ease'); place();
    } else if (g.read(8, 1.1) === 'x' && items.length > 1) {
      const v = g.velocity('x', e.timeStamp); const toNext = g.dx * dir < 0; const step = Math.abs(far(at + (toNext ? 1 : -1), at)) || W; const speed = -(v * dir) / k / step; const turn = !cancelled && commits(Math.abs(g.dx), 60, Math.abs(v) * (Math.sign(v) === Math.sign(g.dx) ? 1 : 0), 0.35, 24);
      go(turn ? at + (toNext ? 1 : -1) : at, speed); if (turn) taught(); return;
    } else if (dropY || g.axis === 'y') { const v = g.velocity('y', e.timeStamp); if (!cancelled && touch && commits(g.dy, 110, v, 0.5, 40)) { close(); return; } root.classList.add('settling'); dropY = 0; place(); setTimeout(() => root.classList.remove('settling'), 260); }
    else if (pos !== at) settle(at);
    if (cancelled || moved) return;
    if (touch) { const now = e.timeStamp; if (now - tap.at < 300 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 32) { tap.at = 0; const [x, y] = point(e); zoomTo(zoom > 1 ? 1 : 2.5, x, y); return; } tap = { at: now, x: e.clientX, y: e.clientY }; }
    if (zoom > 1) return; const [x, y] = point(e); const s = slides.get(at); if (!s) return; const out = Math.abs(x) - s.w / 2;
    // (Beside the picture: its neighbour looking in there; on a computer the empty dark closes, as a click beside a window does.)
    if (out > 0 && items.length > 1) { const side = at + (x * dir > 0 ? 1 : -1); const n = slides.get(side); if (n && out > GAP && out < GAP + n.w * neighbour && Math.abs(y) < n.h * neighbour / 2) { go(side); return; } }
    if (mouse && (out > 0 || Math.abs(y) > s.h / 2)) close();
  };
  stage.addEventListener('pointerup', (e) => up(e)); stage.addEventListener('pointercancel', (e) => up(e, true));
  stage.addEventListener('dblclick', (e) => { if (touch || theirs(e)) return; const [x, y] = point(e); zoomTo(zoom > 1 ? 1 : 2.5, x, y); });
  let side = 0; let sideAt = 0;
  stage.addEventListener('wheel', (e) => {
    e.preventDefault(); const k = e.deltaMode === 1 ? 30 : 1;
    // (Two fingers sideways on a touch pad turn, once for each push.)
    if (!e.ctrlKey && zoom === 1 && Math.abs(e.deltaX) > Math.abs(e.deltaY)) { if (e.timeStamp - sideAt > 160) side = 0; sideAt = e.timeStamp; if (side === Infinity) return; side += e.deltaX * k; if (Math.abs(side) > 60) { go(at + (side * dir > 0 ? 1 : -1)); side = Infinity; } return; }
    const [x, y] = point(e); zoomTo(zoom * Math.exp(-e.deltaY * k * (e.ctrlKey ? 0.01 : 0.0018)), x, y, false);
  }, { passive: false });

  /* ---------- keys ---------- */
  const onKey = (e: KeyboardEvent): void => {
    if (root.hidden || [...document.querySelectorAll('.sheet')].some((s) => root.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING)) return; const fwd = rtl ? 'ArrowLeft' : 'ArrowRight', back = rtl ? 'ArrowRight' : 'ArrowLeft'; const k = e.key;
    const act = (fn: () => void): void => { e.preventDefault(); e.stopPropagation(); fn(); }; if ((e.target as Element).closest?.('video')) { if (k === 'Escape') act(close); return; }
    if (k === 'Tab') { const all = [...root.querySelectorAll<HTMLElement>('button:not([disabled])')].filter((b) => b.offsetParent !== null && b.tabIndex >= 0); const i = all.indexOf(document.activeElement as HTMLElement); if (all.length && (i < 0 || (e.shiftKey ? i === 0 : i === all.length - 1))) act(() => all[e.shiftKey ? all.length - 1 : 0].focus()); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) { const a = [...(o.actions ?? []), ...(o.more ?? [])].find((x) => x.key === `ctrl+${k.toLowerCase()}`); if (a && !e.altKey && usable(a)) act(() => void a.run(items[at], at)); return; }
    if (k === 'Escape') act(() => { if (zoom > 1) zoomTo(1); else close(); }); else if (k === fwd || k === 'PageDown') act(() => go(at + 1)); else if (k === back || k === 'PageUp') act(() => go(at - 1)); else if (k === 'Home') act(() => go(0)); else if (k === 'End') act(() => go(items.length - 1));
    else if (k === '+' || k === '=') act(() => zoomBy(1.6)); else if (k === '-' || k === '_') act(() => zoomBy(1 / 1.6)); else if (k === '0') act(() => zoomTo(1)); else { const a = [...(o.actions ?? []), ...(o.more ?? [])].find((x) => x.key === k); if (a && usable(a)) act(() => void a.run(items[at], at)); }
  };

  /* ---------- what can be done ---------- */
  const usable = (a: PictureAction): boolean => !!items[at] && a.when?.(items[at]) !== false;
  const drawActs = (): void => {
    const p = items[at]; const list = (o.actions ?? []).filter(usable); acts.hidden = !list.length; const had = (document.activeElement as HTMLElement | null)?.dataset?.act;
    acts.replaceChildren(...list.map((a) => { const d = a.done?.(p); const l = d ?? a; const run = (): void => void a.run(items[at], at); return a.main ? h('button', { type: 'button', class: `btn ${d ? 'tonal' : 'primary'} pv-main`, 'data-act': a.id, onclick: run }, icon(l.icon), h('span', null, l.label)) : h('button', { type: 'button', class: 'pv-round', 'data-act': a.id, 'aria-label': l.label, title: l.label, onclick: run }, icon(l.icon)); }));
    if (had) acts.querySelector<HTMLElement>(`[data-act="${had}"]`)?.focus({ preventScroll: true });
  };
  const openMore = (e: MouseEvent): void => {
    const sh = openSheet(title.textContent || o.label, t('close'), { stack: true, at: e, menu: true });
    sh.body.append(...(o.more ?? []).filter(usable).map((a) => h('button', { type: 'button', class: 'dest-row', 'data-act': a.id, onclick: () => { sh.close(); void a.run(items[at], at); } }, icon(a.icon), h('span', { class: 'grow' }, a.label))));
  };

  /* ---------- the strip ---------- */
  const CELL_H = 74; const cellW = Math.round(Math.max(44, Math.min(108, CELL_H * usual))); const STEP = cellW + 9; const cells = new Map<number, HTMLElement>(); let follow = true;
  function drawStrip(jump = false): void {
    if (o.strip === false || !W) return; strip.hidden = items.length < 2; if (strip.hidden) return; const total = items.length * STEP - 9; const view = strip.clientWidth || W; belt.style.width = `${total}px`; strip.classList.toggle('fits', total <= view);
    if (follow) { const want = dir * Math.max(0, Math.min(total - view, at * STEP + cellW / 2 - view / 2)); const gap = Math.abs(want - strip.scrollLeft); if (gap > 1) strip.scrollTo({ left: want, behavior: jump || gap > view * 1.5 || reducedMotion() ? 'auto' : 'smooth' }); }
    paintStrip();
  }
  function paintStrip(): void {
    const view = strip.clientWidth || W; const x = Math.abs(strip.scrollLeft); const a = Math.max(0, Math.floor(x / STEP) - 6), b = Math.min(items.length - 1, Math.ceil((x + view) / STEP) + 6);
    for (const [i, el] of cells) if (i < a || i > b || el.dataset.id !== items[i]?.id) { el.remove(); cells.delete(i); }
    for (let i = a; i <= b; i++) {
      let el = cells.get(i);
      if (!el) { const p = items[i]; const im = h('img', { alt: '', draggable: 'false' }) as HTMLImageElement; im.onload = () => im.classList.add('in'); el = h('button', { type: 'button', role: 'option', class: `pv-cell${p.veil ? ' veil' : ''}`, tabindex: '-1', 'data-id': p.id, 'data-i': String(i), 'aria-label': [p.title, p.sub].filter(Boolean).join(' · ') || String(i + 1), style: { insetInlineStart: `${i * STEP}px`, width: `${cellW}px`, height: `${CELL_H}px` }, onclick: () => go(i) }, im); belt.append(el); cells.set(i, el); void got(p, 'small').then((u) => { if (u && im.isConnected) im.src = u; }); }
      el.classList.toggle('on', i === at); el.setAttribute('aria-selected', String(i === at));
    }
  }
  let painting = 0; strip.addEventListener('scroll', () => { if (!painting) painting = requestAnimationFrame(() => { painting = 0; if (!shut) paintStrip(); }); }, { passive: true });
  // (Left alone while a hand is on it; it follows again with the next picture.)
  strip.addEventListener('pointerdown', () => { follow = false; }); strip.addEventListener('pointerup', () => { follow = true; }); strip.addEventListener('pointercancel', () => { follow = true; });
  strip.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); strip.scrollLeft += dir * e.deltaY; } }, { passive: false });

  /* ---------- the first times: what the fingers can do ---------- */
  const SEEN = 'kt.pv.hint'; const seen = (): number => { try { return Number(localStorage.getItem(SEEN) ?? 0); } catch { return 9; } };
  const taught = (): void => { if (hint.hidden) return; hint.classList.add('gone'); try { localStorage.setItem(SEEN, String(seen() + 1)); } catch { /* private */ } };
  if (!pc && items.length > 1 && seen() < 3) hint.hidden = false;

  /* ---------- open and close ---------- */
  const unLayer = pushLayer({ kind: 'overlay', back: () => { if (zoom > 1) zoomTo(1); else close(); return true; }, on: () => root.isConnected && !root.hidden, name: o.name ?? 'picture viewer' });
  const ro = new ResizeObserver(() => { if (!shut) measure(); });
  function close(): void {
    if (shut) return; shut = true; cancelAnimationFrame(frame); ro.disconnect(); window.removeEventListener('keydown', onKey, true); unLayer(); for (const s of slides.values()) s.own?.stop();
    const gone = (): void => { for (const s of [...slides.values()]) leave(s); root.remove(); }; if (reducedMotion() || root.hidden) gone(); else { root.classList.add('closing'); setTimeout(gone, 150); }
    o.onClose?.(at); if (opener?.isConnected) opener.focus({ preventScroll: true });
  }
  document.body.append(root); window.addEventListener('keydown', onKey, true); ro.observe(stage); measure(); around(); measure(); show(); root.focus({ preventScroll: true });
  return {
    el: root, get at() { return at; }, go: (i) => go(i), again: () => { if (!shut) { drawActs(); } }, close,
    set: (list, i) => { if (shut) return; if (!list.length) { close(); return; } const same = list[i]?.id === items[at]?.id; const was = at; if (!same) unzoom(); items = list; at = Math.max(0, Math.min(list.length - 1, i)); cancelAnimationFrame(frame);
      // (More covers are found while a finger is on the picture, or while it still slides: neither may jump.)
      if (same) { pos += at - was; from += at - was; } else pos = at;
      // (A picture that is still in it keeps what it shows, wherever it stands now.)
      const old = [...slides.values()]; slides.clear(); for (const s of old) { const j = list.findIndex((p) => p.id === s.id); if (j >= 0) { s.i = j; s.el.dataset.i = String(j); slides.set(j, s); } else { s.own?.stop(); s.el.remove(); } }
      around(); place(); show(); if (pos !== at && !tr) settle(at); },
  };
}
