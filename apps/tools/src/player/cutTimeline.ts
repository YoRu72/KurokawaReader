// The clip sheet's timeline: a window zoomed around A and B (or the whole video) with the video's pictures along it,
// A and B dragged on it. The window and its arithmetic are pure (tests/cliplogic.cjs); the pictures come from the
// seek bar's preview sheets when there are some, else from a second, silent copy of the video seeked picture by picture.
export interface Win { w0: number; w1: number }

/** The window shown: A to B with a margin either side (at least 3 s, or a third of the range), inside the video;
 *  `whole`: the whole video. */
export function zoomWindow(a: number, b: number, duration: number, whole = false): Win {
  const D = Math.max(duration, b, 0.1); if (whole) return { w0: 0, w1: D };
  const pad = Math.max(3, (b - a) / 3); let w0 = Math.max(0, a - pad); let w1 = Math.min(D, b + pad);
  // (A window kept at least 10 s wide where the video allows.)
  if (w1 - w0 < 10) { const c = (w0 + w1) / 2; w0 = Math.max(0, c - 5); w1 = Math.min(D, w0 + 10); w0 = Math.max(0, w1 - 10); }
  return { w0, w1 };
}
/** Where a time sits on the window (0…1, clamped); and the time at a place on it. */
export const fracOf = (tm: number, w: Win): number => Math.max(0, Math.min(1, (tm - w.w0) / Math.max(1e-6, w.w1 - w.w0)));
export const timeAt = (f: number, w: Win): number => w.w0 + Math.max(0, Math.min(1, f)) * (w.w1 - w.w0);
/** The times of `n` pictures along the window: each cell's middle. */
export function thumbTimes(w: Win, n: number): number[] { const k = Math.max(1, Math.round(n)); return Array.from({ length: k }, (_, i) => timeAt((i + 0.5) / k, w)); }
/** The Opening and the Ending of this file (the skip parts found for it), the first of each kind. */
export function openingEnding(skips: { kind: string; a: number; b: number }[] | undefined): { op?: [number, number]; ed?: [number, number] } {
  const op = skips?.find((s) => s.kind === 'intro' && s.b > s.a); const ed = skips?.find((s) => s.kind === 'outro' && s.b > s.a);
  return { ...(op ? { op: [op.a, op.b] as [number, number] } : {}), ...(ed ? { ed: [ed.a, ed.b] as [number, number] } : {}) };
}

export type ThumbAt = (tm: number) => { url: string; col: number; row: number; tileW: number; tileH: number; cols: number; rows: number } | null;
/** Fills the cells with the pictures at `times`: from the preview sheets (`at`) where there is one, else grabbed from a
 *  silent copy of the video (`src`), one seek at a time. Returns a stop for the grabbing. */
export function fillThumbs(cells: HTMLElement[], times: number[], o: { at?: ThumbAt; src?: string }): () => void {
  let stopped = false; const missing: number[] = [];
  cells.forEach((c, i) => {
    const s = o.at?.(times[i]);
    if (s) { c.style.backgroundImage = `url("${s.url}")`; c.style.backgroundSize = `${s.cols * 100}% ${s.rows * 100}%`; c.style.backgroundPosition = `${s.cols > 1 ? (s.col / (s.cols - 1)) * 100 : 0}% ${s.rows > 1 ? (s.row / (s.rows - 1)) * 100 : 0}%`; }
    else missing.push(i);
  });
  if (!missing.length || !o.src || /^blob:|^mediastream:/i.test(o.src)) return () => { stopped = true; };
  const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.src = o.src;
  const next = () => {
    const i = missing.shift(); if (stopped || i === undefined) { v.removeAttribute('src'); v.load(); return; }
    const onSeeked = () => {
      v.removeEventListener('seeked', onSeeked); if (stopped) return;
      const cv = document.createElement('canvas'); const w = 160; cv.width = w; cv.height = Math.round(w * ((v.videoHeight || 9) / (v.videoWidth || 16)));
      try { cv.getContext('2d')?.drawImage(v, 0, 0, cv.width, cv.height); cells[i].replaceChildren(cv); } catch { /* a picture that cannot be drawn: the cell stays plain */ }
      next();
    };
    v.addEventListener('seeked', onSeeked); try { v.currentTime = times[i]; } catch { next(); }
  };
  v.addEventListener('loadedmetadata', next, { once: true }); v.addEventListener('error', () => { stopped = true; }, { once: true });
  return () => { stopped = true; v.removeAttribute('src'); try { v.load(); } catch { /* gone */ } };
}
