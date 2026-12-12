// mpv.ts's Plug on a computer (Windows): the shell's own mpv methods (desktop-tauri/bridge.js → src-tauri mpvwin.rs),
// the same objects as the Android plugin's, the «mpv» event as onMpv; and the video's place on the page sent to the
// shell, which puts mpv's window there, under the page.
type Ev = { prop?: string; value?: unknown; event?: string; error?: string; log?: string };
export interface MpvRect { cssLeft: number; cssTop: number; cssWidth: number; cssHeight: number; cssViewW: number; cssViewH: number }
interface Desk {
  mpvAvailable(): Promise<{ available: boolean }>;
  mpvOpen(o: { url: string; options: Record<string, string | boolean>; headers?: Record<string, string>; extra?: string; highBitrate?: boolean }): Promise<void>;
  mpvCommand(o: { args: string[] }): Promise<void>;
  mpvSet(o: { name: string; value: string }): Promise<void>;
  mpvGet(o: { name: string }): Promise<{ value: string | null }>;
  mpvClose(): Promise<void>;
  mpvTimeRate(o: { ms: number }): Promise<void>;
  mpvShot(o: { name: string; subs: boolean }): Promise<{ name: string; path?: string; mime?: string }>;
  mpvFrame(o: { subs: boolean; format: 'png' | 'jpg' }): Promise<{ url: string }>;
  mpvRect(o: MpvRect): Promise<void>;
  /** (Windows) an mpv opened in a box of the page: its window over the page there (mpvBox.ts; win.rs place_box). */
  mpvBox?(o: import('./mpvBox').BoxRect & { cssViewW: number; cssViewH: number }): Promise<void>;
  mpvAudioDevices?(): Promise<{ devices: { name: string; description: string }[] }>;
  /** (Windows) picture in picture: mpv's window into a small floating one, and back (mpvwin/pip.rs). */
  mpvPipEnter?(o: { w: number; h: number }): Promise<void>; mpvPipExit?(o: { show: boolean }): Promise<void>;
  /** (Windows) the separate window to the front. */
  mpvWindowFront?(): Promise<void>;
  onMpv(cb: (e: Ev) => void): () => void;
}

/** The shell's mpv as mpv.ts's Plug, or null where the shell has none. */
export function deskPlug(): (Omit<Desk, 'onMpv'> & { addListener(ev: 'mpv', fn: (e: Ev) => void): Promise<{ remove(): void }> }) | null {
  const k = (window as unknown as { kurokawaTools?: Partial<Desk> }).kurokawaTools;
  if (!k || typeof k.mpvAvailable !== 'function' || typeof k.onMpv !== 'function') return null;
  const d = k as Desk;
  return {
    mpvAvailable: () => d.mpvAvailable(), mpvOpen: (o) => d.mpvOpen(o), mpvCommand: (o) => d.mpvCommand(o), mpvSet: (o) => d.mpvSet(o), mpvGet: (o) => d.mpvGet(o),
    mpvClose: () => d.mpvClose(), mpvTimeRate: (o) => d.mpvTimeRate(o), mpvShot: (o) => d.mpvShot(o), mpvFrame: (o) => d.mpvFrame(o), mpvRect: (o) => d.mpvRect(o),
    mpvAudioDevices: () => (d.mpvAudioDevices ? d.mpvAudioDevices() : Promise.resolve({ devices: [] })),
    ...(d.mpvWindowFront ? { mpvWindowFront: () => d.mpvWindowFront!() } : {}),
    ...(d.mpvBox ? { mpvBox: (r: import('./mpvBox').BoxRect) => d.mpvBox!({ ...r, cssViewW: window.innerWidth, cssViewH: window.innerHeight }) } : {}),
    ...(d.mpvPipEnter && d.mpvPipExit ? { mpvPipEnter: (o: { w: number; h: number }) => d.mpvPipEnter!(o), mpvPipExit: (o: { show: boolean }) => d.mpvPipExit!(o) } : {}),
    addListener: (_ev, fn) => Promise.resolve({ remove: d.onMpv(fn) }),
  };
}

/** The element's place in the page's CSS pixels, with the page's size (the window's client area in CSS pixels). */
export const rectOf = (el: HTMLElement): MpvRect => { const r = el.getBoundingClientRect(); return { cssLeft: r.left, cssTop: r.top, cssWidth: r.width, cssHeight: r.height, cssViewW: window.innerWidth, cssViewH: window.innerHeight }; };
const same = (a: MpvRect, b: MpvRect): boolean => a.cssLeft === b.cssLeft && a.cssTop === b.cssTop && a.cssWidth === b.cssWidth && a.cssHeight === b.cssHeight && a.cssViewW === b.cssViewW && a.cssViewH === b.cssViewH;

/** Keeps mpv's window on `host`'s place: one write in flight, the latest place queued behind it, sent again only when
 *  it changed (`force()`: sent anyway — the file loaded, the window was resized). `stop()` lets every listener go. */
export function trackRect(host: HTMLElement, send: (r: MpvRect) => Promise<void>): { force(): void; stop(): void } {
  let lastRect: MpvRect | null = null; let frame = 0; let active = true; let inFlight = false; let queued = false; let force = false;
  const schedule = () => { if (!active) return; queued = true; if (inFlight || frame) return; frame = window.requestAnimationFrame(() => { frame = 0; void tick(); }); };
  const tick = async () => {
    if (!active) return;
    if (inFlight) { queued = true; return; }
    inFlight = true; queued = false; const forced = force; force = false;
    try {
      const r = rectOf(host);
      if (!forced && lastRect && same(lastRect, r)) return;
      await send(r);
      if (active) lastRect = r;
    } catch { lastRect = null; } finally { inFlight = false; if (active && queued) void tick(); }
  };
  // (A trailing debounce never runs during a drag: the window's resize sends at once.)
  const kick = () => { void tick(); };
  const forceRefresh = () => { force = true; schedule(); };
  let ro: ResizeObserver | null = null;
  // (What moves the video without resizing it: a panel sliding in or out (its transition's end), the player's own
  // «kt-mpv-geom»; the window shown again — restored, back from another — and the shell's word that the window moved,
  // was resized or changed screens («geom», mpv.ts) put it again even when the page's rectangle is the same.)
  window.addEventListener('resize', kick);
  window.addEventListener('kt-mpv-geom', kick);
  document.addEventListener('transitionend', schedule);
  document.addEventListener('visibilitychange', forceRefresh);
  document.addEventListener('fullscreenchange', forceRefresh);
  if (typeof ResizeObserver !== 'undefined') { try { ro = new ResizeObserver(schedule); ro.observe(host); } catch { ro = null; } }
  void tick();
  return {
    force: forceRefresh,
    stop: () => { active = false; queued = false; if (frame) window.cancelAnimationFrame(frame); frame = 0; window.removeEventListener('resize', kick); window.removeEventListener('kt-mpv-geom', kick); document.removeEventListener('transitionend', schedule); document.removeEventListener('visibilitychange', forceRefresh); document.removeEventListener('fullscreenchange', forceRefresh); try { ro?.disconnect(); } catch { /* gone */ } ro = null; },
  };
}
