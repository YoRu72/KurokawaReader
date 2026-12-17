// Your own buttons' pure parts (another player's CustomButtonManager, adapted): an mpv command line split as mpv's
// input.conf reads it, and the buttons written to a file and read back (forgiving: what is not understood is left out).
import type { CustomBtn, CustomDo, CustomAct } from './prefs';

const ACTS: CustomAct[] = ['seek', 'speed', 'jump', 'ab', 'shot', 'sub', 'audio', 'subline', 'mpv'];
/** At most this many of your own buttons. */
export const CUSTOM_MAX = 12;

/** «cycle sub-visibility; set speed 1.5» → [['cycle', 'sub-visibility'], ['set', 'speed', '1.5']]: commands apart at
 *  «;», words apart at spaces, a quoted word kept whole (its quotes taken off, \" inside kept). */
export function mpvCommands(line: string): string[][] {
  const out: string[][] = []; let cur: string[] = []; let w = ''; let q: string | null = null; let had = false;
  const word = () => { if (had) cur.push(w); w = ''; had = false; };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '\\' && i + 1 < line.length) { w += line[++i]; } else if (c === q) q = null; else w += c; continue; }
    if (c === '"' || c === "'") { q = c; had = true; continue; }
    if (c === ';') { word(); if (cur.length) out.push(cur); cur = []; continue; }
    if (/\s/.test(c)) { word(); continue; }
    w += c; had = true;
  }
  word(); if (cur.length) out.push(cur);
  return out;
}

const cleanDo = (x: unknown): CustomDo | null => {
  const o = x as Partial<CustomDo> | null; if (!o || typeof o !== 'object' || !ACTS.includes(o.act as CustomAct)) return null;
  const d: CustomDo = { act: o.act as CustomAct };
  if (typeof o.v === 'number' && isFinite(o.v)) d.v = o.v;
  if (typeof o.cmd === 'string' && o.cmd.trim()) d.cmd = o.cmd.trim().slice(0, 2000);
  if (d.act === 'mpv' && !d.cmd) return null;
  return d;
};
export function cleanButton(x: unknown): CustomBtn | null {
  const d = cleanDo(x); if (!d) return null; const o = x as Partial<CustomBtn>; const b: CustomBtn = { ...d };
  if (typeof o.title === 'string' && o.title.trim()) b.title = o.title.trim().slice(0, 24);
  const hd = o.hold ? cleanDo(o.hold) : null; if (hd) b.hold = hd;
  if (o.off === true) b.off = true;
  return b;
}
export const BUTTONS_TAG = 'kurokawa-buttons';
export const exportButtons = (list: CustomBtn[]): string => JSON.stringify({ format: BUTTONS_TAG, version: 1, buttons: list }, null, 2);
/** A file's buttons, or null when it is not such a file. */
export function importButtons(text: string): CustomBtn[] | null {
  try {
    const o = JSON.parse(text) as { format?: unknown; buttons?: unknown } | unknown[];
    const arr = Array.isArray(o) ? o : o && (o as { format?: unknown }).format === BUTTONS_TAG ? (o as { buttons?: unknown }).buttons : null;
    if (!Array.isArray(arr)) return null;
    return arr.map(cleanButton).filter((x): x is CustomBtn => !!x);
  } catch { return null; }
}
/** Imported buttons put in: one whose title matches a kept one takes its place, the rest added at the end. */
export function mergeButtons(have: CustomBtn[], got: CustomBtn[]): CustomBtn[] {
  const out = [...have];
  for (const b of got) { const i = b.title ? out.findIndex((x) => x.title === b.title) : -1; if (i >= 0) out[i] = b; else out.push(b); }
  return out.slice(0, CUSTOM_MAX);
}
