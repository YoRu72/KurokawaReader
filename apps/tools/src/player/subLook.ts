// The plain subtitle line's look and the words that keep a track from being chosen by itself, as Harbor has them
// (its HTML subtitle overlay and track auto-load): the soft three-layer shadow, a round outline ring of text shadows,
// the box in any colour at its opacity, the whole line's opacity, and «Never auto-select tracks containing» for
// subtitles and audio alike. Pure (tests/sublookcss.cjs).
import { langScore } from './subPick';

/** The «Shadow» edge: a close dark shadow, a softer one below and a wide glow. */
export const SUB_SHADOW = '0 1px 2px rgb(0 0 0 / .95), 0 2px 6px rgb(0 0 0 / .85), 0 0 18px rgb(0 0 0 / .55)';
const clamp = (v: number, lo: number, hi: number): number => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo);

/** The «Outline» edge: a ring of hard text shadows `size` px round (half-pixel steps, 0.5–6, every offset inside
 *  the circle), the stroke drawn outside the letters rather than over them. Wider than 6 px the ring would be hundreds
 *  of shadows: '' then, and the page keeps its stroke. */
export function outlineRing(color: string, width: number): string {
  if (!(width > 0) || width > 6) return '';
  const size = Math.max(0.5, Math.round(width * 2) / 2); const out: string[] = [];
  for (let dx = -size; dx <= size; dx++) for (let dy = -size; dy <= size; dy++) {
    const r = Math.sqrt(dx * dx + dy * dy); if (r > size + 0.1 || r < 0.1) continue;
    out.push(`${dx}px ${dy}px 0 ${color}`);
  }
  return out.join(', ');
}
/** #rrggbb at an opacity 0–1 as CSS rgb(); a colour that is not #rrggbb is black. */
export function rgbA(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? '').trim()); const n = m ? parseInt(m[1], 16) : 0;
  return `rgb(${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255} / ${Math.round(clamp(a, 0, 1) * 1000) / 1000})`;
}
/** The line's opacity (the pref is 20–100 %) as 0.2–1; unset is fully opaque. */
export const textOpacity = (pct: number | undefined): number => (pct == null ? 1 : clamp(pct, 20, 100) / 100);

/** The block words as stored: trimmed, lower case, no empty ones, each once. */
export function blockWords(list: readonly string[] | undefined): string[] {
  return [...new Set((list ?? []).map((w) => String(w).trim().toLowerCase()).filter(Boolean))];
}
/** The settings box's text (commas, Arabic commas or new lines between words) as the list. */
export const parseBlockWords = (text: string): string[] => blockWords(text.split(/[,،\n]+/));
const hit = (label: string, words: string[]) => { const l = label.toLowerCase(); return words.some((w) => l.includes(w)); };

/** An audio track chosen by itself whose name holds a block word (a commentary): the track to take instead — another of
 *  its language first, else the best of the reader's languages, else the first one allowed —; -1 to keep it (allowed,
 *  or every track is blocked). */
export function avoidBlockedAudio(tracks: { lang: string; label: string }[], current: number, words: string[], langs: string[]): number {
  const cur = tracks[current]; if (!cur || !words.length || !hit(cur.label, words)) return -1;
  const ok = tracks.map((x, i) => ({ ...x, i })).filter((x) => !hit(x.label, words)); if (!ok.length) return -1;
  const same = ok.find((x) => x.lang && cur.lang && x.lang.toLowerCase() === cur.lang.toLowerCase()); if (same) return same.i;
  let best = ok[0]; let score = langScore(best.lang, langs);
  for (const x of ok) { const s = langScore(x.lang, langs); if (s > score) { best = x; score = s; } }
  return best.i;
}
