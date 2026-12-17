// The subtitle style as the phone's mpv takes it — pure, tested alone (tests/substyle.cjs). The shared look (size,
// colours, outline, box or shadow, bold, italic, how ASS takes it) is assStyle.ts mpvSubProps; these are the rows the
// phone adds on top: the place of the main line (the second's — secondSub.ts secondRows), the alignment and line room, right-to-left
// handling and the encoding. Every row is written the moment its setting changes (only the rows whose value changed),
// all of them again once each file is loaded, and the same names go at open (engine.ts) so the first line is drawn
// right. The reader's own mpv.conf «sub-*» lines are written after them and win.

/** The ranges the controls and the stored values keep (mpv's own: sub-pos 0–150). */
export const SUB_RANGES = { subPos: [0, 150], subOutlineWidth: [0, 20], subSize: [40, 250] } as const;
const clamp = (v: number, lo: number, hi: number): number => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo);

export interface PhoneStyle { subPos: number; subForceLtr: boolean; subCodepage: string; align: 'left' | 'center' | 'right'; spacing: number }
/** The phone's rows, in order. */
export function phoneRows(s: PhoneStyle): [string, string][] {
  const r2 = (v: number) => String(Math.round(v * 100) / 100);
  return [
    ['sub-pos', String(Math.round(clamp(s.subPos, 0, 150)))],
    ['sub-align-x', s.align === 'left' || s.align === 'right' ? s.align : 'center'],
    ['sub-spacing', r2(clamp(s.spacing, -10, 10))],
    ['sub-vsfilter-bidi-compat', s.subForceLtr ? 'yes' : 'no'],
    ['sub-codepage', (s.subCodepage || '').trim() || 'auto'],
  ];
}
/** Rows that only take effect when the track is read again (mpv's sub-reload). */
export const RELOAD_ROWS = ['sub-vsfilter-bidi-compat', 'sub-codepage'];
/** mpv's value as a string (booleans as yes/no). */
export const mpvValue = (v: string | number | boolean): string => (typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v));

/** The reader's mpv.conf lines that set a subtitle style («sub-…», «secondary-sub-…»), in order; the fonts folder and
 *  font provider stay the app's. */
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
/** (0.27.3) A plain line is sized by the picture (sub-scale-with-window=no): on an upright phone the picture is a
 *  band a quarter of the screen tall, and the same share of it is too small to read. How much larger the text is drawn
 *  there: the square root of screen height over picture height — half way between «as the picture» and «as the
 *  screen» —, 1 sideways, never above 1.6. */
export function uprightBoost(screenW: number, screenH: number, videoW: number, videoH: number): number {
  if (!(screenW > 0 && screenH > screenW && videoW > 0 && videoH > 0)) return 1;
  const pictureH = Math.min(screenH, (screenW * videoH) / videoW); if (!(pictureH > 0)) return 1;
  return Math.round(Math.min(1.6, Math.max(1, Math.sqrt(screenH / pictureH))) * 100) / 100;
}
export function styleWrites(rows: [string, string | number | boolean][], sent: Map<string, string>): { writes: [string, string][]; reload: boolean } {
  const want = new Map<string, string>(); for (const [k, v] of rows) { want.delete(k); want.set(k, mpvValue(v)); }
  const writes: [string, string][] = []; let reload = false;
  for (const [k, v] of want) { const was = sent.get(k); if (was === v) continue; if (was !== undefined && RELOAD_ROWS.includes(k)) reload = true; sent.set(k, v); writes.push([k, v]); }
  return { writes, reload };
}
