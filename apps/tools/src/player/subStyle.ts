// The subtitle style as the phone's mpv takes it — pure, tested alone (tests/substyle.cjs). The shared look (size,
// colours, outline, box or shadow, bold, italic, how ASS takes it) is assStyle.ts mpvSubProps; these are the rows the
// phone adds on top: the place of both subtitles and the second one's size, the alignment and line room, right-to-left
// handling and the encoding. Every row is written the moment its setting changes (only the rows whose value changed),
// all of them again once each file is loaded, and the same names go at open (engine.ts) so the first line is drawn
// right. The reader's own mpv.conf «sub-*» lines are written after them and win.

/** The ranges the controls and the stored values keep (mpv's own: sub-pos 0–150). */
export const SUB_RANGES = { subPos: [0, 150], sub2Pos: [0, 150], subOutlineWidth: [0, 20], subSize: [40, 250], sub2Size: [40, 200] } as const;
const clamp = (v: number, lo: number, hi: number): number => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo);

export interface PhoneStyle { subSize: number; subPos: number; sub2Pos: number; sub2Size: number; subForceLtr: boolean; subCodepage: string; align: 'left' | 'center' | 'right'; spacing: number }
/** The phone's rows, in order. The second subtitle's size is relative to the first's (as on the page). */
export function phoneRows(s: PhoneStyle): [string, string][] {
  const r2 = (v: number) => String(Math.round(v * 100) / 100);
  return [
    ['sub-pos', String(Math.round(clamp(s.subPos, 0, 150)))],
    ['secondary-sub-pos', String(Math.round(clamp(s.sub2Pos, 0, 150)))],
    ['secondary-sub-scale', r2(clamp((s.subSize / 100) * (s.sub2Size / 100), 0.1, 5))],
    ['sub-align-x', s.align === 'left' || s.align === 'right' ? s.align : 'center'],
    ['sub-spacing', r2(clamp(s.spacing, -10, 10))],
    ['sub-vsfilter-bidi-compat', s.subForceLtr ? 'yes' : 'no'],
    ['sub-codepage', (s.subCodepage || '').trim() || 'auto'],
  ];
}
/** The place mpv draws the line at while the controls show: the saved place, or higher when the line would run under
 *  the controls (a place past 100 sits in the bar under the picture). mpv puts the line's bottom at (height − margin) ×
 *  place / 100 from the picture's top, its margin 22 of 720. `vrH`: the picture's height; `vrB`: the room under it;
 *  `bar`: the controls' height from the bottom (0 when hidden). The saved value is not changed. */
export function liftedSubPos(pos: number, g: { vrH: number; vrB: number; bar: number }): number {
  const p = Math.round(clamp(pos, 0, 150)); if (!(g.bar > 0) || !(g.vrH > 0)) return p;
  const room = g.vrH + Math.max(0, g.vrB) - g.bar - 10; const m = (g.vrH * 22) / 720;
  return Math.min(p, Math.max(0, Math.floor((room / (g.vrH - m)) * 100)));
}
/** Rows that only take effect when the track is read again (mpv's sub-reload). */
export const RELOAD_ROWS = ['sub-vsfilter-bidi-compat'];
/** mpv's value as a string (booleans as yes/no). */
export const mpvValue = (v: string | number | boolean): string => (typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v));

/** The reader's mpv.conf lines that set a subtitle style («sub-…», «secondary-sub-…»), in order; the fonts folder and
 *  font provider stay the app's (subtitles never fall to the system's fonts). */
export function confStyleRows(conf: string | undefined): [string, string][] {
  const out: [string, string][] = [];
  for (const line of (conf ?? '').split('\n')) {
    const l = line.trim(); if (!l || l.startsWith('#')) continue; const i = l.indexOf('=');
    const k = (i > 0 ? l.slice(0, i) : l).trim().replace(/^--/, ''); const v = i > 0 ? l.slice(i + 1).trim() : 'yes';
    if (!/^(secondary-)?sub-[a-z0-9-]+$/.test(k) || /^sub-(fonts-dir|font-provider|file-paths|auto)$/.test(k)) continue;
    out.push([k, v]);
  }
  return out;
}

/** The writes to send now: every row (later ones of the same name win — the reader's mpv.conf last) whose value differs
 *  from what was sent; `sent` is updated. `reload`: a row read only when the track is read again changed after the
 *  first send. */
export function styleWrites(rows: [string, string | number | boolean][], sent: Map<string, string>): { writes: [string, string][]; reload: boolean } {
  const want = new Map<string, string>(); for (const [k, v] of rows) { want.delete(k); want.set(k, mpvValue(v)); }
  const writes: [string, string][] = []; let reload = false;
  for (const [k, v] of want) { const was = sent.get(k); if (was === v) continue; if (was !== undefined && RELOAD_ROWS.includes(k)) reload = true; sent.set(k, v); writes.push([k, v]); }
  return { writes, reload };
}
