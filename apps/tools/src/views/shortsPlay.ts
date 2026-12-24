// Shorts that play in the feed (videoShorts.ts): one video element for the whole feed, moved to the clip that fills most
// of it; the still stays until the first frame. A tap pauses and goes on, a hold on either side speeds up, a thin bar at
// the bottom is dragged. A sheet over the feed, the app in the background, another player or leaving the page pauses it
// and lets the file go; its last frame stays in sight. A clip the page cannot play stays a picture whose Play opens the
// full player. Nothing here writes a place into the history.
// How it behaves follows REX Player's Shorts (Apache-2.0, see NOTICE.md), written anew; the rules are in shortsRules.ts.
import { h, icon, iconButton } from '../ui/dom';
import { reducedMotion } from '../ui/drag';
import { claimTouch } from '../ui/touchOwner';
import { t, localDigits } from '../i18n';
import { ktPlugin } from '../native';
import { localFileUrl } from '../player/files';
import { LONG_PRESS_MS, LONG_PRESS_STILL_PX } from '../player/gestureMath';
import { getPrefs } from '../player/prefs';
import * as R from './shortsRules';
import css from '../styles/shortsplay.css' with { type: 'text' };

export interface FeedHost {
  feed: HTMLElement;
  /** «Play on to the next». */
  auto(): boolean;
  /** A clip's width ÷ height as the library knows it, 0 when it does not. */
  shape(path: string): number;
  /** The full player from this clip on, at this second. */
  open(path: string, at: number): void;
}
export interface FeedPlay {
  /** The clips now in the feed, in its order. */
  watch(cards: HTMLElement[]): void;
  /** A clip was tapped. */
  tap(card: HTMLElement): void;
  /** Paused and the file let go, until the next tap or the next clip. */
  hold(): void;
  stop(): void;
}

/** What covers the feed: a sheet, a dialog, a player that is not the mini one, a lock. */
const OVER = '.sheet, body > dialog[open], .player-view:not(.kt-mini), .side-drawer, .screensaver, .curfew-lock, .prof-pin';
const clock = (s: number): string => localDigits(`${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);

export function feedPlay(o: FeedHost): FeedPlay {
  if (!document.getElementById('kt-shortsplay-css')) document.head.append(h('style', { id: 'kt-shortsplay-css' }, css as string));
  const { feed } = o; feed.classList.add('plays'); const over = new AbortController(); const { signal } = over;
  const video = h('video', { class: 'vl-live-video', playsinline: true, preload: 'auto', tabindex: '-1', 'aria-hidden': 'true', disablepictureinpicture: true, disableremoteplayback: true }) as HTMLVideoElement;
  const last = h('canvas', { class: 'vl-live-video', 'aria-hidden': 'true' }) as HTMLCanvasElement;
  const fill = h('i'); const pill = h('div', { class: 'vl-live-pill', dir: 'ltr', hidden: true });
  const bar = h('div', { class: 'vl-live-bar', role: 'slider', tabindex: '0', dir: 'ltr', 'aria-label': t('setSeekBar'), 'aria-valuemin': '0', 'data-no-page-swipe': '' }, h('span', { class: 'vl-live-track' }, fill));
  const sound = h('button', { type: 'button', class: 'vl-live-sound', hidden: true, onclick: () => { quiet = false; video.muted = false; } }, icon('volumeOff'), t('pcxUnmute'));
  const ui = h('div', { class: 'vl-live-ui' }, sound, iconButton('external', t('vlShortsOpen'), () => openFull()), pill, bar);

  let cards: HTMLElement[] = []; let cur: HTMLElement | null = null; const parts = new Map<Element, number>();
  /** Clips the page could not play in this visit; and the shapes read from the files themselves. */
  const cannot = new Set<string>(); const measured = new Map<string, number>();
  /** Clips that have shown a picture: a slow moment later does not count against them. */
  const played = new Set<string>();
  let loaded = false, shown = false, paused = false, gone = false, lost = false, quiet = false;
  /** Where the clip goes on from once its file is asked for again. */
  let at = 0; let turn = 0; let timer = 0; let since = 0;
  const path = (): string => cur?.dataset.path ?? '';
  const mini = (): HTMLElement | null => document.querySelector<HTMLElement>('.kt-player.kt-mini');
  const may = (): boolean => feed.isConnected && !document.hidden && !document.querySelector(OVER);
  const length = (): number => (loaded && Number.isFinite(video.duration) ? video.duration : 0);

  /* ---- what is seen ---- */
  const nameOf = (c: HTMLElement): string => c.querySelector('.vl-short-text b')?.textContent ?? '';
  const label = (c: HTMLElement, w: string): void => c.querySelector('.vl-short-play')?.setAttribute('aria-label', `${w} ${nameOf(c)}`);
  const paint = (): void => {
    if (!cur) return; const stuck = cannot.has(path()); const still = stuck || paused || (!loaded && !!mini());
    cur.classList.toggle('showing', shown); cur.classList.toggle('halt', still); cur.classList.toggle('cant', stuck);
    label(cur, still ? t('play') : t('pause')); sound.hidden = !loaded || !video.muted;
  };
  let drawn = 0;
  const bars = (now = video.currentTime): void => {
    const d = length(); const q = d > 0 ? Math.max(0, Math.min(1, now / d)) : 0;
    // (Steps of a quarter second drawn as one movement; a seek and a new clip at once.)
    fill.style.transition = q > drawn && (q - drawn) * d < 1 ? '' : 'none'; fill.style.transform = `scaleX(${q})`; drawn = q;
    bar.setAttribute('aria-valuemax', String(Math.round(d))); bar.setAttribute('aria-valuenow', String(Math.round(now))); bar.setAttribute('aria-valuetext', `${clock(now)} / ${clock(d)}`);
  };
  const say = (text: string | null): void => { pill.hidden = text === null; if (text !== null) pill.textContent = text; };
  const shapeOf = (c: HTMLElement): void => { const p = c.dataset.path ?? ''; c.classList.toggle('fill', R.fillsFeed(measured.get(p) || o.shape(p), feed.clientWidth / feed.clientHeight)); };

  /* ---- the file asked for, played, let go ---- */
  /** (For a page that does not tell of its first frame: the clock runs and frames were drawn.) */
  const seen = (): boolean => video.currentTime > at && (video.getVideoPlaybackQuality?.().totalVideoFrames ?? video.videoWidth) > 0;
  const judge = (): void => {
    if (!loaded || (shown && !video.error)) return; if (!video.error && seen()) { frame(); return; }
    if (R.startOf({ error: !!video.error, frame: shown, known: video.readyState >= 1, width: video.videoWidth, ms: played.has(path()) ? 0 : performance.now() - since }) === 'cannot') fail();
  };
  const frame = (): void => { if (!loaded || shown || !cur) return; shown = true; played.add(path()); window.clearTimeout(timer); last.remove(); cur.classList.remove('frozen'); paint(); };
  const go = (): void => {
    const my = turn; window.clearTimeout(timer);
    if (!shown) {
      since = performance.now(); timer = window.setTimeout(judge, R.NO_PICTURE_MS + 20);
      video.requestVideoFrameCallback?.(() => { if (my === turn) frame(); });
    }
    void video.play().catch((e: Error) => {
      if (my !== turn || e.name !== 'NotAllowedError') return;   // (A file it cannot play is told by its error, or the time.)
      if (!video.muted) { quiet = true; video.muted = true; go(); } else { window.clearTimeout(timer); paused = true; paint(); }
    });
    paint();
  };
  const load = async (): Promise<void> => {
    const p = path(); const my = ++turn; loaded = true; shown = false;
    const url = await localFileUrl(p).catch(() => null); if (my !== turn) return;
    if (!url) { fail(); return; }
    // (The player's own volume: full, the device's keys and mixer do the rest.)
    video.volume = 1; video.muted = quiet && !navigator.userActivation?.hasBeenActive;
    video.src = url; if (at > 0.3) video.currentTime = at;
    if (!paused) go(); else paint();
  };
  const unload = (): void => {
    turn++; window.clearTimeout(timer); release(); drag = null; say(null); if (!loaded) return;
    loaded = shown = false; video.pause(); video.removeAttribute('src'); video.load();
  };
  function fail(): void { cannot.add(path()); unload(); ui.remove(); video.remove(); last.remove(); cur?.classList.remove('frozen'); paint(); }
  /** Paused by something else than the reader: the last frame kept on the clip, the file let go. */
  const rest = (): void => {
    if (!loaded) return; const now = video.currentTime; const w = video.videoWidth, hh = video.videoHeight;
    const d = length(); if (now > 0 || shown) at = d > 0 && d - now < 0.3 ? 0 : now;
    if (shown && cur && w && hh) {
      const k = Math.min(1, 1280 / Math.max(w, hh)); last.width = Math.round(w * k); last.height = Math.round(hh * k);
      try { last.getContext('2d')!.drawImage(video, 0, 0, last.width, last.height); video.after(last); cur.classList.add('frozen'); } catch { /* the still instead */ }
    }
    unload(); paint();
  };
  /** What should be, now: the clip in sight plays unless the reader paused it, something covers it, or a mini player goes on. */
  const sync = (): void => {
    if (gone) return;
    if (!may()) { if (!feed.isConnected && cur) lost = true; rest(); return; }
    if (lost) { back(); return; }
    if (cur && !loaded && !paused && !cannot.has(path()) && !mini()) void load(); else paint();
  };

  /* ---- which clip ---- */
  const topOf = (c: HTMLElement): number => c.getBoundingClientRect().top - feed.getBoundingClientRect().top + feed.scrollTop;
  const to = (c: HTMLElement): void => feed.scrollTo({ top: topOf(c), behavior: reducedMotion() ? 'auto' : 'smooth' });
  /** The page kept away and shown again: the feed where it was. */
  const back = (): void => { lost = false; if (cur?.parentElement === feed) feed.scrollTop = topOf(cur); sync(); };
  const set = (c: HTMLElement | null): void => {
    if (c === cur) { sync(); return; }
    const focus = document.activeElement as HTMLElement | null; const kept = ui.contains(focus) ? focus : cur?.contains(focus) ? 'clip' : null;
    unload(); last.remove(); if (cur) { cur.classList.remove('showing', 'halt', 'frozen'); label(cur, t('play')); }
    cur = c; at = 0; paused = false; video.remove(); ui.remove(); if (!c) return;
    if (!cannot.has(path())) { c.prepend(video); c.append(ui); }
    // (The keyboard's focus comes along, or its next Tab would scroll back to the clip left.)
    if (kept) (kept !== 'clip' && ui.isConnected ? kept as HTMLElement : c.querySelector<HTMLElement>('.vl-short-play'))?.focus({ preventScroll: true });
    bars(0); paint(); sync();
  };
  const alive = (): HTMLElement[] => (cards = cards.filter((c) => c.parentElement === feed));
  const io = new IntersectionObserver((es) => {
    for (const e of es) parts.set(e.target, e.isIntersecting ? e.intersectionRatio : 0);
    if (gone) return; if (!feed.isConnected) { sync(); return; } if (lost) { back(); return; }
    const cs = alive(); set(cs[R.currentClip(cs.map((c) => parts.get(c) ?? 0), cur ? cs.indexOf(cur) : -1)] ?? null);
  }, { root: feed, threshold: [0, 0.25, 0.5, 0.75, 1] });
  // (Several steps while the feed still moves count from the clip it is moving to.)
  let aim: HTMLElement | null = null; let aimed = 0;
  const step = (d: 1 | -1): boolean => {
    const cs = alive(); const c = cs[(aim ?? cur ? cs.indexOf((aim ?? cur)!) : -1) + d]; if (!c) return false;
    aim = c; window.clearTimeout(aimed); aimed = window.setTimeout(() => { aim = null; }, 700); to(c); return true;
  };

  /* ---- a tap, and the full player ---- */
  const tap = (c: HTMLElement): void => {
    if (cannot.has(c.dataset.path ?? '')) { o.open(c.dataset.path ?? '', 0); return; }
    if (c !== cur) { to(c); return; }
    if (loaded && !paused) { paused = true; window.clearTimeout(timer); video.pause(); paint(); return; }
    // (A mini player goes when another video starts, as in the full player.)
    paused = false; mini()?.dispatchEvent(new CustomEvent('kt-close', { detail: 'replaced' }));
    if (loaded) go(); else sync();
  };
  const hold = (): void => { paused = true; rest(); paint(); };
  function openFull(): void { const p = path(); if (!p) return; const s = loaded ? video.currentTime : at; hold(); o.open(p, s); }

  /* ---- the hold on either side ---- */
  let holdT = 0, holding = false, letGo = -1e9; let from = { x: 0, y: 0 };
  function release(): void { window.clearTimeout(holdT); holdT = 0; if (!holding) return; holding = false; letGo = performance.now(); video.playbackRate = 1; say(null); }
  const down = (e: PointerEvent): void => {
    if (!e.isPrimary) { release(); return; }
    const b = (e.target as Element).closest('.vl-short-play'); const r = feed.getBoundingClientRect();
    if (e.button || !b || !cur?.contains(b) || !shown || paused || getPrefs().holdSpeedOn === false || !R.onSide(e.clientX - r.left, r.width)) return;
    from = { x: e.clientX, y: e.clientY };
    holdT = window.setTimeout(() => {
      if (!shown || paused || !claimTouch('shorts-hold')) return; holding = true; const v = R.heldRate(getPrefs().longPressSpeed);
      video.playbackRate = v; say(`${localDigits(v)}×`); void (ktPlugin() as unknown as { haptic?(x: { kind: string }): Promise<void> } | null)?.haptic?.({ kind: 'long' })?.catch(() => undefined);
    }, LONG_PRESS_MS);
  };
  const moved = (e: PointerEvent): void => { if (holdT && !holding && Math.hypot(e.clientX - from.x, e.clientY - from.y) > LONG_PRESS_STILL_PX) release(); };
  feed.addEventListener('pointerdown', down, { signal }); feed.addEventListener('pointermove', moved, { signal });
  // (A finger that holds does not scroll the feed; its lifting is no tap.)
  feed.addEventListener('touchmove', (e) => { if (holding && e.cancelable) e.preventDefault(); }, { passive: false, signal });
  feed.addEventListener('click', (e) => { if (performance.now() - letGo < 300) { e.preventDefault(); e.stopPropagation(); } }, { capture: true, signal });
  feed.addEventListener('contextmenu', (e) => { if ((e.target as Element).closest('.vl-short-play')) e.preventDefault(); }, { signal });

  /* ---- the bar ---- */
  let drag: { was: boolean; want: number } | null = null;
  const seek = (s: number): void => { const d = length(); if (!d) return; const v = Math.max(0, Math.min(d - 0.05, s)); if (drag) { drag.want = v; say(`${clock(v)} / ${clock(d)}`); } if (!drag || !video.seeking) video.currentTime = v; bars(v); };
  const dragTo = (e: PointerEvent): void => { const r = bar.firstElementChild!.getBoundingClientRect(); seek(((e.clientX - r.left) / Math.max(1, r.width)) * length()); };
  bar.addEventListener('pointerdown', (e) => { if (!e.isPrimary || e.button) return; if (!loaded && paused && cur) { tap(cur); return; } if (!shown || !length()) return; bar.setPointerCapture(e.pointerId); drag = { was: !paused, want: 0 }; video.pause(); ui.classList.add('dragged'); dragTo(e); });
  bar.addEventListener('pointermove', (e) => { if (drag) dragTo(e); });
  const dropped = (): void => { ui.classList.remove('dragged'); if (!drag) return; const g = drag; drag = null; say(null); if (!loaded) return; if (Math.abs(video.currentTime - g.want) > 0.05) video.currentTime = g.want; if (g.was && !paused) go(); };
  bar.addEventListener('pointerup', dropped); bar.addEventListener('pointercancel', dropped); bar.addEventListener('lostpointercapture', dropped);
  bar.addEventListener('keydown', (e) => {
    const d = length(); const by = Math.max(1, d / 20); const s = ({ ArrowLeft: video.currentTime - by, ArrowRight: video.currentTime + by, Home: 0, End: d } as Record<string, number>)[e.key];
    if (s === undefined || !d || e.altKey || e.ctrlKey || e.metaKey) return; e.preventDefault(); seek(s);
  });

  /* ---- the video's own events ---- */
  video.addEventListener('loadedmetadata', () => { if (video.videoWidth && video.videoHeight && cur) { measured.set(path(), video.videoWidth / video.videoHeight); shapeOf(cur); } judge(); bars(); });
  video.addEventListener('error', () => judge());
  video.addEventListener('timeupdate', () => { if (!loaded || drag) return; if (!shown && seen()) frame(); bars(); });
  video.addEventListener('seeked', () => { if (drag && Math.abs(video.currentTime - drag.want) > 0.1) video.currentTime = drag.want; });
  video.addEventListener('volumechange', () => paint());
  video.addEventListener('ended', () => {
    if (drag || !loaded || !cur) return; const cs = alive(); const again = (): void => { video.currentTime = 0; go(); };
    if (R.atEnd(o.auto(), cs.indexOf(cur), cs.length) === 'again') { again(); return; }
    // (The feed already on its way, by a key, the wheel or a finger: where it goes, not one clip further.)
    if (!aim && Math.abs(topOf(cur) - feed.scrollTop) < 2) step(1);
    // (Come back to this clip after all: the same again, not one that stands at its end.)
    const my = turn; window.setTimeout(() => { if (my === turn && video.ended && !paused) again(); }, 1500);
  });
  // (Taken out of the page with it: another place opened.)
  video.addEventListener('pause', () => { if (!feed.isConnected) sync(); });

  /* ---- a computer's wheel and keys ---- */
  const turnOf = R.wheel();
  const wheeled = (e: WheelEvent): void => { if (e.ctrlKey || !alive().length || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; e.preventDefault(); const d = R.wheelStep(turnOf, e.deltaMode ? e.deltaY * 40 : e.deltaY, performance.now()); if (d) step(d); };
  feed.addEventListener('wheel', wheeled, { passive: false, signal });
  const key = (e: KeyboardEvent): void => {
    const on = e.target as HTMLElement | null; if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !cur || !may() || on?.matches?.('input, textarea, select, [contenteditable]')) return;
    const d = ({ ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1 } as Record<string, 1 | -1>)[e.key]; if (d) { if (step(d)) e.preventDefault(); return; }
    if (e.key !== ' ') return;
    // (A button reached by the keyboard keeps its Space; one only clicked before does not.)
    if (on?.closest?.('button, a, [role=button], [role=tab]')?.matches(':focus-visible')) return;
    e.preventDefault(); if (!e.repeat) tap(cur);
  };

  /* ---- what covers it, what else plays ---- */
  const other = (e: Event): void => { const m = e.target as HTMLMediaElement; if (loaded && !paused && m !== video && !m.muted && m.volume > 0) hold(); };
  const later = (): void => { window.setTimeout(sync, 80); };
  const mo = new MutationObserver(sync); mo.observe(document.body, { childList: true });
  const ro = new ResizeObserver(() => { if (feed.clientHeight) cards.forEach(shapeOf); }); ro.observe(feed);
  document.addEventListener('visibilitychange', sync, { signal }); document.addEventListener('keydown', key, { signal }); document.addEventListener('play', other, { capture: true, signal });
  window.addEventListener('hashchange', later, { signal }); for (const ev of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(ev, release, { signal });

  return {
    watch(list) {
      cards = list; parts.clear(); io.disconnect();
      if (cur && !list.includes(cur)) set(null);
      for (const c of list) { shapeOf(c); c.classList.toggle('cant', cannot.has(c.dataset.path ?? '')); io.observe(c); }
    },
    tap, hold,
    stop() {
      set(null); gone = true; over.abort(); io.disconnect(); mo.disconnect(); ro.disconnect(); window.clearTimeout(aimed); feed.classList.remove('plays');
    },
  };
}
