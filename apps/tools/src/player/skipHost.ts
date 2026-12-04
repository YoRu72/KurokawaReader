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
import { labelKey, skippedKey, merge, EPISODE_KINDS, type Segment } from './segments';
import { findSegments, chaptersProvider, timestampsProvider, fingerprintProvider, setFingerprintProvider, clearSegmentCache, type SegQuery } from './segSources';
import { skipPrefs, segmentService } from './skipPrefs';
import type { Chapter } from './chapterKinds';

// (Our own sound prints — introFind.ts —: the parts kept for a local file, at once; working them out is done below,
// in the background after playback has started.)
setFingerprintProvider({ id: 'fingerprint', find: async (q) => (q.path ? (await import('./introFind')).keptSegments(q.path, q.duration) : []) });
/** How long after playback starts the sound of a local series is read (start is never slowed). */
export const FIND_AFTER_MS = 4000;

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
    const q = { ...o.query(dur, chapters), chapters, duration: dur };
    const segs = await findSegments(q, providers, base).catch(() => [] as Segment[]);
    if (stopped) return;
    if (q.path && !segs.some((x) => x.source === 'fingerprint')) void bySound(q.path, dur, q.film);
    state.setSegments(segs, dur); o.root.dataset.segments = String(segs.length);
    for (const f of subs) f(segs);
    if (o.silences && skipPrefs().mode.silence === 'auto') {
      const quiet = (await o.silences().catch(() => [])).filter((x) => x.end - x.start >= 1.2).map((x) => ({ kind: 'silence' as const, start: x.start, end: x.end, source: 'silence' as const, confidence: 1 }));
      if (!stopped && quiet.length) { state.setSegments([...state.segs.filter((x) => x.kind !== 'silence'), ...quiet].sort((a, b) => a.start - b.start), dur); o.root.dataset.silences = String(quiet.length); for (const f of subs) f(state.segs); }
    }
  })();
  /** The intro and credits of a local series worked out by sound (once per file, kept), merged under what the file's
   *  chapters and the shared source say — only what they leave out is filled. */
  async function bySound(path: string, dur: number, film: boolean): Promise<void> {
    const F = await import('./introFind'); if (stopped || !F.findBySoundOn() || !F.canFindBySound(path)) return;
    await new Promise<void>((res) => { const go = () => window.setTimeout(res, FIND_AFTER_MS); if (!o.video.paused && o.video.currentTime > 0) go(); else o.video.addEventListener('playing', go, { once: true }); });
    if (stopped) return;
    const { parseFilename } = await import('../anime/anitomy');
    const found = await F.findBySound({ path, duration: dur, gone: () => stopped, parse: parseFilename }).catch(() => [] as Segment[]);
    if (stopped || !found.length) return;
    clearSegmentCache();
    const rest = state.segs.filter((x) => x.kind !== 'silence'); const quiet = state.segs.filter((x) => x.kind === 'silence');
    const segs = merge([rest, found], dur, film); if (!segs.some((x) => x.source === 'fingerprint')) return;
    state.setSegments([...segs, ...quiet].sort((a, b) => a.start - b.start), dur); o.root.dataset.segments = String(segs.length);
    for (const f of subs) f(state.segs);
  }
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
