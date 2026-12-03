// The skip button in the player (the rules in skipState.ts, the parts from segSources.ts): it shows when playback
// enters an intro, a recap, the credits or a preview, labelled by kind, above the controls and never over them; the
// subtitles move up while it shows. After about 10 s it tucks into the controls (shown with them while the part
// lasts). Enter or a gamepad's A button presses it. Pressing it jumps to the part's end (the credits: to a
// post-credits scene when a source names one, else their end, and the next episode offered). Auto-skip (Settings →
// Player → Skipping, each kind off by default): once per part per play, a toast «Skipped the intro · Undo» (Undo goes
// back to the part's start and leaves it alone); never a part the viewer sought into on purpose.
import { h, toast } from '../ui/dom';
import { t } from '../i18n';
import { request } from '../http';
import { SkipState } from './skipState';
import { labelKey, skippedKey, EPISODE_KINDS, type Segment } from './segments';
import { findSegments, chaptersProvider, timestampsProvider, fingerprintProvider, type SegQuery } from './segSources';
import { skipPrefs, segmentService } from './skipPrefs';
import type { Chapter } from './chapterKinds';

export interface SkipHostOpts {
  root: HTMLElement; video: HTMLVideoElement;
  controls: () => boolean; scrubbing: () => boolean; locked: () => boolean;
  /** The next-episode card is up: the button gives way to it. */ cardUp: () => boolean;
  /** The next episode offered now (the credits skipped with nothing after them). */ offerNext: () => void;
  /** What to ask the sources, once the length is known (null: nothing to ask — no title, no chapters). */
  query: (duration: number, chapters: Chapter[]) => Omit<SegQuery, 'chapters' | 'duration'>;
  chapters: () => Promise<Chapter[]>;
  /** Silences of a local file (when «Skip silences» is on): found once, jumped over quietly. */
  silences?: () => Promise<{ start: number; end: number }[]>;
  now?: () => number;
}
export interface SkipHost {
  tick(t: number): void; segments(): Segment[]; onSegments(fn: (s: Segment[]) => void): void;
  /** A key from the player's own handler: true when it was the skip's. */ key(e: KeyboardEvent): boolean;
  stop(): void; el: HTMLElement;
}

export function attachSkip(o: SkipHostOpts): SkipHost {
  const state = new SkipState(o.now ?? (() => performance.now()));
  const label = h('span', { class: 'kt-skipseg-label' }); const bar = h('i', { class: 'kt-skipseg-bar', 'aria-hidden': 'true' });
  const btn = h('button', { type: 'button', class: 'kt-skipseg', hidden: true, onclick: (e: Event) => { e.stopPropagation(); press(); } }, label, bar) as HTMLButtonElement;
  for (const ev of ['pointerdown', 'pointerup', 'dblclick', 'touchstart', 'touchend']) btn.addEventListener(ev, (e) => e.stopPropagation());
  o.root.append(btn);
  let shown: Segment | null = null; let own = false; let started = false; let stopped = false; const subs: ((s: Segment[]) => void)[] = [];
  const seek = (to: number) => { own = true; o.video.currentTime = to; };
  // (A seek the viewer made — the bar, a key, a chapter — after playback began: the part it lands in is theirs.)
  const onSeeking = () => { if (own) { own = false; return; } if (started) state.userSeek(o.video.currentTime); };
  const onPlaying = () => { window.setTimeout(() => { started = true; }, 300); };
  o.video.addEventListener('seeking', onSeeking); o.video.addEventListener('playing', onPlaying, { once: true });
  function press(): void {
    const seg = shown; if (!seg) return;
    const to = state.press(seg); seek(to.to); hide(); if (to.offerNext) o.offerNext();
  }
  function hide(): void { shown = null; btn.hidden = true; o.root.classList.remove('skip-on'); stopPad(); }
  // (A gamepad's A button — the standard mapping's first — pressed while the button shows.)
  let pad = 0; let padWas = true;
  const padDown = (): boolean => { try { return [...(navigator.getGamepads?.() ?? [])].some((g) => !!g?.buttons?.[0]?.pressed); } catch { return false; } };
  const startPad = () => { if (pad || typeof navigator.getGamepads !== 'function') return; padWas = padDown(); pad = window.setInterval(() => { const d = padDown(); if (d && !padWas) press(); padWas = d; }, 100); };
  function stopPad(): void { window.clearInterval(pad); pad = 0; }
  void (async () => {
    const dur = await new Promise<number>((res) => { if (o.video.duration > 0 && Number.isFinite(o.video.duration)) res(o.video.duration); else o.video.addEventListener('loadedmetadata', () => res(o.video.duration), { once: true }); });
    if (stopped || !(dur > 0) || !Number.isFinite(dur)) return;
    const chapters = await o.chapters().catch(() => [] as Chapter[]); if (stopped) return;
    // (The shared source asked only while some part of an episode is wanted — a button or auto-skip —, as before.)
    const want = skipPrefs(); const base = EPISODE_KINDS.some((k) => want.mode[k] !== 'off') ? segmentService() : '';
    const providers = [chaptersProvider, timestampsProvider({ base: () => base, fetch: (u, x) => request(u, x),
      malOf: async (id) => (await import('../anilist')).idsOf(id).then((i) => (i as { mal?: number }).mal), online: () => navigator.onLine !== false }), fingerprintProvider()];
    const segs = await findSegments({ ...o.query(dur, chapters), chapters, duration: dur }, providers, base).catch(() => [] as Segment[]);
    if (stopped) return;
    state.setSegments(segs, dur); o.root.dataset.segments = String(segs.length);
    for (const f of subs) f(segs);
    if (o.silences && skipPrefs().mode.silence === 'auto') {
      const quiet = (await o.silences().catch(() => [])).filter((x) => x.end - x.start >= 1.2).map((x) => ({ kind: 'silence' as const, start: x.start, end: x.end, source: 'silence' as const, confidence: 1 }));
      if (!stopped && quiet.length) { state.setSegments([...segs, ...quiet].sort((a, b) => a.start - b.start), dur); o.root.dataset.silences = String(quiet.length); }
    }
  })();
  return {
    el: btn,
    tick(tm) {
      if (stopped || !state.segs.length) return;
      // (The silence a seek of our own just left is not «a part entered»: the quiet jump is ours.)
      const v = state.tick(tm, { controls: o.controls(), playing: !o.video.paused, scrubbing: o.scrubbing(), prefs: skipPrefs() });
      if (v.auto) {
        const a = v.auto; seek(a.to); hide();
        if (!a.quiet) toast(t(skippedKey(a.kind)) + (a.seg.label ? ` · ${a.seg.label}` : ''), 'info', 6000, { label: t('undo'), run: () => seek(state.undo(a.seg)) });
        if (a.offerNext) o.offerNext();
        return;
      }
      if (!v.seg || o.locked() || o.cardUp()) { if (shown) hide(); return; }
      if (shown !== v.seg) { shown = v.seg; label.textContent = t(labelKey(v.seg)) + (v.seg.label ? ` · ${v.seg.label}` : ''); btn.dataset.kind = v.seg.kind; }
      btn.hidden = false; btn.classList.toggle('tucked', v.mode === 'tucked'); bar.style.width = `${Math.round((1 - v.progress) * 100)}%`;
      o.root.classList.add('skip-on'); startPad();
    },
    segments: () => state.segs,
    onSegments(fn) { subs.push(fn); if (state.segs.length) fn(state.segs); },
    key(e) {
      if (e.key !== 'Enter' || btn.hidden || !shown || e.ctrlKey || e.metaKey || e.altKey) return false;
      const a = document.activeElement; if (a && a !== document.body && a.closest('button, input, select, textarea, a, [role=button]')) return false;
      e.preventDefault(); press(); return true;
    },
    stop() { stopped = true; stopPad(); o.video.removeEventListener('seeking', onSeeking); btn.remove(); o.root.classList.remove('skip-on'); },
  };
}
