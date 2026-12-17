// (S9) Dual subtitles, as Harbor's (use-secondary-sub.ts, secondary-sub.ts, sub-style.ts applySecondarySubNative): a
// second language shown with the main subtitle. Per video the choice is «auto» — the best track in the second
// language, never the main one, never a picture subtitle, never a forced one — until a «2nd» button sets one or none.
// Its line sits at the top of the picture or just above the main line, at a size relative to the main one; mpv takes
// the same as secondary-sub-pos / -scale / -visibility. Pure (tests/dualsubs.cjs).
import { pickSubtitle, langScore, isForcedTrack, type SubCand } from './subPick';
import type { SecondPrefs } from './subPrefs';

/** The per-video choice: 'auto' (the second language's best track), a track's id, or null (none). */
export type SecondChoice = 'auto' | string | null;
/** A picture subtitle (PGS, VobSub, DVB…) cannot be the second (mpv draws only text there; the page cannot at all). */
export const isPictureCodec = (codec?: string): boolean => /pgs|hdmv|dvd_?sub|dvb_?sub|xsub|vobsub/i.test(codec ?? '');
export interface SecondCand extends SubCand { codec?: string }
export const canBeSecond = (c: SecondCand | null | undefined): boolean => !!c && !isPictureCodec(c.codec);

/** The track the second line should show now (its id), or null. `primaryId`: the main subtitle's. */
export function wantedSecond<T extends SecondCand>(cands: T[], choice: SecondChoice, lang: string, primaryId: string | null, block?: string[]): string | null {
  if (!primaryId) return null;
  let want: string | null;
  if (choice === 'auto') {
    if (!lang.trim()) return null;
    const pool = cands.filter((c) => c.id !== primaryId && canBeSecond(c) && !isForcedTrack(c) && langScore(c.lang, [lang]) >= 0);
    want = pickSubtitle(pool, [lang], { block })?.id ?? null;
  } else want = choice;
  const tr = cands.find((c) => c.id === want) ?? null;
  return tr && tr.id !== primaryId && canBeSecond(tr) ? tr.id : null;
}

/** mpv's rows for the second subtitle: its place (0 — the top; its own; else a little above the main line), its size (the
 *  main size times the second's scale) and whether it shows. `subPos`: the main line's place (100 = the bottom). */
export function secondRows(s: SecondPrefs, subPos: number, subSize: number, visible = true): [string, string][] {
  const r2 = (v: number) => String(Math.round(v * 100) / 100);
  // (REX: a place of its own, 0–150 as mpv's secondary-sub-pos — 'pos', or where the line was dragged.)
  const own = s.place === 'pos' ? (typeof s.pos === 'number' && Number.isFinite(s.pos) ? s.pos : 10) : s.pos;
  const pos = typeof own === 'number' ? Math.max(0, Math.min(150, Math.round(own))) : s.place === 'top' ? 0 : Math.max(0, Math.min(100, Math.round(subPos) - 8));
  return [['secondary-sub-pos', String(pos)], ['secondary-sub-scale', r2(Math.max(0.1, Math.min(5, (subSize / 100) * s.scale)))], ['secondary-sub-visibility', visible ? 'yes' : 'no']];
}
