// The screensaver (Settings → Appearance): after the chosen minutes with no touch, key, pointer or wheel — never while a
// video plays or a sheet is open, and only while the window is shown — the screen fills with wide pictures of titles
// (those in the library first, the catalogue's popular ones else) fading one into the next with a slow drift, or the
// user's own pictures and videos (Settings → Appearance → Your pictures), with the time and the date. After six minutes
// more it keeps only the clock, dimmed. Any touch, key or movement ends it. Reduced motion: no drift, slower turns.
import { h } from './dom';
import { pushLayer } from './backstack';
import { getSettings, onSettingsChange } from '../settings';
import { dateLocale } from '../i18n';
import { nativePlatform } from '../native';

const ACTIVITY = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
const TICK_MS = 4000; const ROTATE_MS = 13000; const FADE_MS = 1600; const DEEP_MS = 6 * 60000;
export interface Slide { src: string; title: string; video?: boolean }
let watching = false; let last = 0; let showing: { stop: () => void } | null = null; let timer = 0;

/** No video playing, no player or sheet open, no other full-screen layer. */
export const busy = (): boolean => !!document.querySelector('.kt-player, .sheet, .prof-pin, .curfew-lock, .screensaver') || [...document.querySelectorAll('video')].some((v) => !v.paused && !v.closest('.screensaver'));
const minutes = (): number => Math.max(1, Math.min(120, Number(getSettings().screensaverMin) || 5));

/** Watches for idleness while the screensaver is on (once; it lets go when turned off). */
export function watchIdle(): void {
  if (watching) return; watching = true; last = performance.now();
  const onAct = () => { last = performance.now(); };
  const bump = () => { if (document.visibilityState === 'visible') last = performance.now(); };
  for (const ev of ACTIVITY) window.addEventListener(ev, onAct, { passive: true, capture: true });
  window.addEventListener('focus', bump); document.addEventListener('visibilitychange', bump);
  timer = window.setInterval(() => {
    if (showing || document.visibilityState !== 'visible') return;
    if (busy()) { last = performance.now(); return; }
    if (performance.now() - last >= minutes() * 60000) void show();
  }, TICK_MS);
  const off = onSettingsChange((s) => { if (s.screensaver) return; window.clearInterval(timer); for (const ev of ACTIVITY) window.removeEventListener(ev, onAct, { capture: true }); window.removeEventListener('focus', bump); document.removeEventListener('visibilitychange', bump); showing?.stop(); watching = false; off(); });
}

/** The pictures: the user's own, or the titles' wide pictures — the library's (watchlist, ratings, collections), then popular ones. */
export async function slides(kind = getSettings().screensaverShow ?? 'backdrops'): Promise<Slide[]> {
  if (kind === 'mine') {
    try {
      const L = await import('../theme/bgLib'); const out: Slide[] = [];
      // (Android: mpv alone plays video — the user's videos left out, their pictures shown.)
      const android = nativePlatform() === 'android';
      for (const it of L.libItems().filter((x) => !(android && x.kind === 'video')).slice(0, 16)) { const b = await L.itemFile(it); if (b) out.push({ src: URL.createObjectURL(b), title: it.name, video: it.kind === 'video' }); }
      if (out.length) return out;
    } catch { /* the titles below */ }
  }
  const seen = new Set<string>(); const out: Slide[] = [];
  const add = (id: string, title: string, bg?: string) => { if (!/^tt\d+$/.test(id) || seen.has(id)) return; seen.add(id); out.push({ src: bg ?? `https://images.metahub.space/background/medium/${id}/img`, title }); };
  try {
    const [lib, R, C] = await Promise.all([import('../tv/library'), import('../ratings/store'), import('../library/collections')]);
    for (const x of lib.watchlist()) add(x.id, x.name);
    for (const r of R.allRatings()) if (r.score >= 7) add(r.id, r.title);
    for (const c of C.collections()) for (const x of c.items) if (x.kind === 'tv') add(x.id, x.name);
  } catch { /* none */ }
  if (out.length < 6) { try { const cm = await import('../tv/cinemeta'); for (const type of ['movie', 'series'] as const) for (const m of (await cm.catalog(type, 'top')).metas.slice(0, 10)) add(m.id, m.name, m.background); } catch { /* offline */ } }
  return out.sort(() => Math.random() - 0.5).slice(0, 16);
}

/** The screensaver now (also «Preview» in Settings): ends at the first touch, key or movement after it began. */
export async function show(preview = false): Promise<void> {
  if (showing) return; const list = await slides(); if (showing) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stage = h('div', { class: 'ss-stage' }); const cap = h('div', { class: 'ss-title', dir: 'auto' });
  const time = h('div', { class: 'ss-time' }); const date = h('div', { class: 'ss-date' });
  const el = h('div', { class: 'screensaver' + (reduce ? ' reduce' : ''), role: 'presentation', 'aria-hidden': 'true' }, stage, h('div', { class: 'ss-shade' }), h('div', { class: 'ss-clock' }, time, date, cap));
  const tf = new Intl.DateTimeFormat(dateLocale('prose'), { hour: 'numeric', minute: '2-digit' }); const df = new Intl.DateTimeFormat(dateLocale('prose'), { weekday: 'long', day: 'numeric', month: 'long' });
  const clock = () => { const d = new Date(); time.textContent = tf.format(d); date.textContent = df.format(d); }; clock();
  let i = -1;
  const next = () => {
    if (!list.length) return; i = (i + 1) % list.length; const s = list[i];
    const pic = s.video ? h('video', { class: 'ss-pic', src: s.src, muted: true, autoplay: true, loop: true, playsinline: true }) as HTMLVideoElement : h('img', { class: 'ss-pic', src: s.src, alt: '', decoding: 'async' });
    if (s.video) (pic as HTMLVideoElement).muted = true;
    const show1 = () => { requestAnimationFrame(() => pic.classList.add('in')); cap.textContent = s.title; [...stage.children].slice(0, -1).forEach((old) => { old.classList.remove('in'); setTimeout(() => old.remove(), FADE_MS + 200); }); };
    pic.addEventListener(s.video ? 'loadeddata' : 'load', show1, { once: true }); pic.addEventListener('error', () => { pic.remove(); list.splice(i, 1); i--; if (list.length) next(); }, { once: true });
    stage.append(pic);
  };
  next();
  const rot = list.length > 1 ? window.setInterval(next, reduce ? ROTATE_MS * 2 : ROTATE_MS) : 0; const tick = window.setInterval(clock, 1000);
  // (Deep idle: the pictures go, the clock dims — less light, less work.)
  const deep = window.setTimeout(() => { window.clearInterval(rot); el.classList.add('deep'); stage.replaceChildren(); }, DEEP_MS);
  const armed = performance.now() + (preview ? 700 : 0);
  const unLayer = pushLayer({ kind: 'overlay', name: 'screensaver', back: () => { stop(); return true; }, on: () => el.isConnected });
  const stop = () => {
    if (!showing) return; showing = null; unLayer(); window.clearInterval(rot); window.clearInterval(tick); window.clearTimeout(deep);
    for (const ev of ['pointerdown', 'keydown', 'wheel', 'pointermove', 'touchstart']) window.removeEventListener(ev, end, true);
    el.classList.remove('on'); setTimeout(() => { el.remove(); for (const s of list) if (s.src.startsWith('blob:')) URL.revokeObjectURL(s.src); }, 450); last = performance.now();
  };
  const end = (e: Event) => { if (performance.now() < armed) return; if (e.type === 'pointermove' && (e as PointerEvent).movementX === 0 && (e as PointerEvent).movementY === 0) return; e.preventDefault(); e.stopPropagation(); stop(); };
  for (const ev of ['pointerdown', 'keydown', 'wheel', 'pointermove', 'touchstart']) window.addEventListener(ev, end, { capture: true, passive: false });
  showing = { stop }; document.body.append(el); requestAnimationFrame(() => el.classList.add('on'));
}
