// A game controller's buttons and what they do (pure: tests/gamepad.cjs runs it alone). Browsing: the D-pad and the
// left stick move the focus, A opens, B goes back, X the page's search, Y the focused card's menu, the bumpers the
// places before and after, Start or the guide button the first place. In the player each button runs one of the
// player's actions (player/keyTable.ts), the reader's choice in Settings → Controllers; the right stick is the volume.
// The settings (on, background, deadzone, repeat) live on this device only.

export type PadButton = 'south' | 'east' | 'west' | 'north' | 'lb' | 'rb' | 'lt' | 'rt' | 'back' | 'start' | 'lstick' | 'rstick' | 'dup' | 'ddown' | 'dleft' | 'dright' | 'guide';
export type PadAxis = 'lx' | 'ly' | 'rx' | 'ry';
export type Dir = 'up' | 'down' | 'left' | 'right';
export type NavAction = Dir | 'select' | 'back' | 'home' | 'prevTab' | 'nextTab' | 'options' | 'search';

/** The browser's «standard» mapping: the button at each index. */
export const STANDARD_BUTTONS: (PadButton | null)[] = ['south', 'east', 'west', 'north', 'lb', 'rb', 'lt', 'rt', 'back', 'start', 'lstick', 'rstick', 'dup', 'ddown', 'dleft', 'dright', 'guide'];
export const STANDARD_AXES: (PadAxis | null)[] = ['lx', 'ly', 'rx', 'ry'];
/** A trigger counts as pressed from half way. */
export const PRESS_THRESHOLD = 0.5;

export const NAV_BUTTON: Partial<Record<PadButton, NavAction>> = {
  dup: 'up', ddown: 'down', dleft: 'left', dright: 'right',
  south: 'select', east: 'back', west: 'search', north: 'options', start: 'home', guide: 'home', lb: 'prevTab', rb: 'nextTab',
};
export const NAV_REPEATABLE = new Set<PadButton>(['dup', 'ddown', 'dleft', 'dright']);
export const NAV_AXIS: Partial<Record<PadAxis, { neg: NavAction; pos: NavAction }>> = { lx: { neg: 'left', pos: 'right' }, ly: { neg: 'up', pos: 'down' } };

/** The buttons the reader may give a player action, in the order Settings lists them. */
export const PLAYER_BUTTONS: PadButton[] = ['south', 'east', 'west', 'north', 'lb', 'rb', 'lt', 'rt', 'dleft', 'dright', 'dup', 'ddown', 'back', 'start', 'lstick', 'rstick'];
/** What a button does in the player by default ('' nothing). `close` leaves the player (Back). */
export const PLAYER_DEFAULT: Record<string, string> = {
  south: 'playPause', east: 'close', west: 'toggleSubs', north: 'stats', lb: 'prev', rb: 'next', lt: 'seekBack', rt: 'seekFwd',
  dleft: 'seekBack', dright: 'seekFwd', dup: 'volUp', ddown: 'volDown', back: 'episodes', start: 'fullscreen', lstick: 'mute', rstick: '',
};
/** The actions a button may be given (keyTable.ts ids, and `close`). */
export const PLAYER_CHOICES = ['playPause', 'close', 'seekBack', 'seekFwd', 'seekBackLong', 'seekFwdLong', 'volUp', 'volDown', 'mute', 'prev', 'next', 'skipSegment', 'toggleSubs', 'nextSub', 'nextAudio', 'chapterPrev', 'chapterNext', 'speedDown', 'speedUp', 'speedReset', 'fullscreen', 'episodes', 'streams', 'info', 'stats', 'savePicture'];
/** Held, these run again and again (seeking, the volume). */
export const PLAYER_REPEATABLE = new Set(['seekBack', 'seekFwd', 'seekBackLong', 'seekFwdLong', 'volUp', 'volDown', 'speedUp', 'speedDown']);
export const PLAYER_AXIS: Partial<Record<PadAxis, { neg: string; pos: string }>> = { ry: { neg: 'volUp', pos: 'volDown' } };

/** The pointer the right stick moves (browsing): its look, size in px, and how long it stays after the stick rests. */
export type CursorStyle = 'dot' | 'ring' | 'arrow' | 'custom';
export const CURSOR_STYLES: CursorStyle[] = ['dot', 'ring', 'arrow', 'custom'];
export const CURSOR_SPEED = 900;
/** A picture of one's own for the pointer: a data URL, at most this long (it is shrunk to 128 px first). */
export const CURSOR_IMAGE_MAX = 200_000;
export interface PadPrefs { on: boolean; background: boolean; deadzone: number; repeatMs: number; delayMs: number; map: Record<string, string>;
  cursor: boolean; cursorStyle: CursorStyle; cursorSize: number; cursorHideMs: number; cursorImage: string }
export const PAD_KEY = 'kt.pad';
export const PAD_DEFAULTS: PadPrefs = { on: true, background: false, deadzone: 0.35, repeatMs: 140, delayMs: 420, map: {}, cursor: true, cursorStyle: 'dot', cursorSize: 30, cursorHideMs: 3000, cursorImage: '' };
const clamp = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
/** Read and made safe: numbers in range, only known buttons and actions in the map. */
export function sanitizePad(v: unknown): PadPrefs {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<PadPrefs>; const map: Record<string, string> = {};
  if (o.map && typeof o.map === 'object') for (const [b, a] of Object.entries(o.map)) if (PLAYER_BUTTONS.includes(b as PadButton) && (a === '' || PLAYER_CHOICES.includes(a))) map[b] = a;
  const img = typeof o.cursorImage === 'string' && o.cursorImage.startsWith('data:image/') && o.cursorImage.length <= CURSOR_IMAGE_MAX ? o.cursorImage : '';
  const style = CURSOR_STYLES.includes(o.cursorStyle as CursorStyle) && (o.cursorStyle !== 'custom' || img) ? o.cursorStyle as CursorStyle : 'dot';
  return { on: o.on !== false, background: o.background === true, deadzone: clamp(o.deadzone, 0.05, 0.6, PAD_DEFAULTS.deadzone), repeatMs: clamp(o.repeatMs, 60, 400, PAD_DEFAULTS.repeatMs), delayMs: clamp(o.delayMs, 200, 700, PAD_DEFAULTS.delayMs), map,
    cursor: o.cursor !== false, cursorStyle: style, cursorSize: Math.round(clamp(o.cursorSize, 16, 72, PAD_DEFAULTS.cursorSize)), cursorHideMs: Math.round(clamp(o.cursorHideMs, 500, 10_000, PAD_DEFAULTS.cursorHideMs)), cursorImage: img };
}
export function loadPad(): PadPrefs { try { return sanitizePad(JSON.parse(localStorage.getItem(PAD_KEY) || '{}')); } catch { return sanitizePad({}); } }
export function savePad(p: Partial<PadPrefs>): PadPrefs { const n = sanitizePad({ ...loadPad(), ...p }); try { localStorage.setItem(PAD_KEY, JSON.stringify(n)); } catch { /* private */ } return n; }
/** The action a button runs in the player now. */
export const playerActionOf = (b: PadButton, p: PadPrefs = loadPad()): string => (b in p.map ? p.map[b] : PLAYER_DEFAULT[b] ?? '');

/** TV mode: «auto» (on for a television: Android with no touch screen and no mouse), on, off. */
export type TvPref = 'auto' | 'on' | 'off';
export const TV_KEY = 'kt.tvmode';
export function tvPref(): TvPref { try { const v = localStorage.getItem(TV_KEY); return v === 'on' || v === 'off' ? v : 'auto'; } catch { return 'auto'; } }
export const tvWanted = (pref: TvPref, android: boolean, noPointer: boolean): boolean => pref === 'on' || (pref === 'auto' && android && noPointer);

/** The make, from the name the system gives: for the toast and the button names. */
export function padKind(name: string): 'xbox' | 'ps' | 'generic' {
  const n = name.toLowerCase();
  if (/xbox|xinput|045e|microsoft/.test(n)) return 'xbox';
  if (/dualsense|dualshock|playstation|sony|054c|\bps[345]\b/.test(n)) return 'ps';
  return 'generic';
}
/** Headsets and other devices that call themselves gamepads are left out. */
export function isLikelyGamepad(pad: { id: string; mapping: string; buttons: readonly unknown[]; axes: readonly number[] }): boolean {
  const id = pad.id.toLowerCase();
  if (/headset|headphone|audio|\bmic\b/.test(id)) return false;
  if (pad.mapping === 'standard') return true;
  return pad.buttons.length >= 8 && pad.axes.length >= 2;
}
/** In the player with its controls showing, these move the focus over the controls and press the focused one. */
export const NAV_WHEN_CONTROLS_UP = new Set<PadButton>(['dup', 'ddown', 'dleft', 'dright', 'south']);
/** The pointer's next place: moved by the stick past the deadzone, `speed` px a second at full tilt, kept on screen. */
export function cursorStep(x: number, y: number, rx: number, ry: number, dz: number, dt: number, w: number, h: number, speed = CURSOR_SPEED): { x: number; y: number; moved: boolean } {
  const vx = Math.abs(rx) < dz ? 0 : rx; const vy = Math.abs(ry) < dz ? 0 : ry;
  if (!vx && !vy) return { x, y, moved: false };
  return { x: Math.max(0, Math.min(w, x + vx * speed * dt)), y: Math.max(0, Math.min(h, y + vy * speed * dt)), moved: true };
}
/** A controller's on-screen keyboard: the rows of each layout (the Arabic one as on a computer's keyboard). */
export const KBD_ROWS: Record<'latin' | 'arabic', string[]> = { latin: ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'], arabic: ['ضصثقفغعهخحجد', 'شسيبلاتنمكط', 'ئءؤرىةوزظذ'] };
/** A key typed into a field's text at its selection: the new text and caret. */
export function typeAt(value: string, start: number, end: number, key: string): { value: string; caret: number } {
  if (key === 'Backspace') { if (start !== end) return { value: value.slice(0, start) + value.slice(end), caret: start }; const s = Math.max(0, start - 1); return { value: value.slice(0, s) + value.slice(end), caret: s }; }
  return { value: value.slice(0, start) + key + value.slice(end), caret: start + key.length };
}
/** A stick's direction past the deadzone. */
export const axisDir = (v: number, dz: number): 'neg' | 'pos' | null => (v <= -dz ? 'neg' : v >= dz ? 'pos' : null);

/** A key combo (keyTable.ts) as the key event that types it. */
export function comboKey(combo: string): { key: string; code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean } {
  const parts = combo.split('+'); const k = parts[parts.length - 1]; const shift = parts.includes('Shift');
  const PUNCT: Record<string, string> = { Comma: ',', Period: '.', Slash: '/', Backslash: '\\', BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Semicolon: ';', Quote: "'", Backquote: '`' };
  const key = /^Key[A-Z]$/.test(k) ? (shift ? k.slice(3) : k.slice(3).toLowerCase()) : /^Digit\d$/.test(k) ? k.slice(5) : k === 'Space' ? ' ' : PUNCT[k] ?? k;
  return { key, code: k, ctrlKey: parts.includes('Ctrl'), altKey: parts.includes('Alt'), shiftKey: shift };
}

export interface Box { x: number; y: number; w: number; h: number }
const gap1 = (a: number, al: number, b: number, bl: number): number => Math.max(0, Math.max(a, b) - Math.min(a + al, b + bl));
/** Where the focus goes from `cur` in a direction: the nearest box that way, one in line with it first (index, -1 none).
 *  Screen geometry, so right is right in Arabic too. */
export function pickNext(cur: Box, cands: Box[], dir: Dir): number {
  const horiz = dir === 'left' || dir === 'right'; const sign = dir === 'right' || dir === 'down' ? 1 : -1;
  const cx = cur.x + cur.w / 2; const cy = cur.y + cur.h / 2; let best = -1; let bestScore = Infinity;
  // (Sideways: a box in the same line, however far, before any in another line — a row of cards or buttons.)
  const inLine = horiz && cands.some((b) => gap1(cur.y, cur.h, b.y, b.h) === 0 && ((b.x + b.w / 2 - cx) * sign) > 2);
  cands.forEach((b, i) => {
    if (inLine && gap1(cur.y, cur.h, b.y, b.h) > 0) return;
    const bx = b.x + b.w / 2; const by = b.y + b.h / 2;
    const d = (horiz ? bx - cx : by - cy) * sign; if (d <= 2) return;
    const gap = horiz ? (sign > 0 ? b.x - (cur.x + cur.w) : cur.x - (b.x + b.w)) : (sign > 0 ? b.y - (cur.y + cur.h) : cur.y - (b.y + b.h));
    // (Mostly on top of each other along the way: a box that holds the other, not one beside it.)
    if (gap < -Math.min(horiz ? cur.w : cur.h, horiz ? b.w : b.h) / 2) return;
    const cross = horiz ? gap1(cur.y, cur.h, b.y, b.h) : gap1(cur.x, cur.w, b.x, b.w);
    const off = Math.abs(horiz ? by - cy : bx - cx);
    const score = Math.max(0, gap) + cross * 3 + off * 0.15 + d * 0.01;
    if (score < bestScore) { bestScore = score; best = i; }
  });
  return best;
}
