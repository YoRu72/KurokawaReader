// The player's keys on a computer (PL1), one table: every action, its group, its default keys, and the reader's own
// (kept on this device). The player's key handling, its «?» list, the buttons' tooltips and Settings → Player →
// Shortcuts all read it. A key is written as a «combo»: the modifiers (Ctrl, Alt, Shift) and the PHYSICAL key for
// letters, digits and punctuation (KeyS, Digit1, Comma — so an Arabic or any other layout works the same), the key's
// own name for the named keys (ArrowLeft, PrintScreen, Space, Home). Pure: tested alone.

export type KeyGroup = 'playback' | 'seeking' | 'subsSound' | 'pictures' | 'window';
export interface KeyAction { id: string; group: KeyGroup; label: string; keys: string[]; /** Not changeable (listed only). */ fixed?: boolean }
/** `label`: a string key of the app's (i18n). */
export const KEY_ACTIONS: KeyAction[] = [
  { id: 'playPause', group: 'playback', label: 'scPlayPause', keys: ['Space', 'KeyK'] },
  { id: 'speedUp', group: 'playback', label: 'scSpeedUp', keys: ['BracketRight', 'Shift+Period'] },
  { id: 'speedDown', group: 'playback', label: 'scSpeedDown', keys: ['BracketLeft', 'Shift+Comma'] },
  { id: 'speedUpFine', group: 'playback', label: 'scSpeedUpFine', keys: ['Shift+Equal'] },
  { id: 'speedDownFine', group: 'playback', label: 'scSpeedDownFine', keys: ['Minus'] },
  { id: 'speedReset', group: 'playback', label: 'scSpeedReset', keys: ['Equal'] },
  { id: 'next', group: 'playback', label: 'scNext', keys: ['KeyN'] },
  { id: 'prev', group: 'playback', label: 'scPrev', keys: ['KeyP'] },
  { id: 'seekFwd', group: 'seeking', label: 'scSeekFwd', keys: ['ArrowRight', 'KeyL'] },
  { id: 'seekBack', group: 'seeking', label: 'scSeekBack', keys: ['ArrowLeft', 'KeyJ'] },
  { id: 'seekFwdLong', group: 'seeking', label: 'scSeekFwdLong', keys: ['Shift+ArrowRight'] },
  { id: 'seekBackLong', group: 'seeking', label: 'scSeekBackLong', keys: ['Shift+ArrowLeft'] },
  { id: 'frameFwd', group: 'seeking', label: 'frameForward', keys: ['Period', 'KeyE'] },
  { id: 'frameBack', group: 'seeking', label: 'frameBack', keys: ['Comma'] },
  { id: 'home', group: 'seeking', label: 'scHome', keys: ['Home'] },
  { id: 'end', group: 'seeking', label: 'scEnd', keys: ['End'] },
  { id: 'seekPercent', group: 'seeking', label: 'scSeekPercent', keys: ['Digit0'], fixed: true },
  // (PLY2b: T is the owner's subtitles on/off; the time moved to Shift+O, mpv's own «show the progress» key.)
  { id: 'showTime', group: 'seeking', label: 'scShowTime', keys: ['Shift+KeyO'] },
  { id: 'bookmark', group: 'seeking', label: 'addBookmark', keys: ['Shift+KeyB'] },
  { id: 'volUp', group: 'subsSound', label: 'scVolUp', keys: ['ArrowUp'] },
  { id: 'volDown', group: 'subsSound', label: 'scVolDown', keys: ['ArrowDown'] },
  { id: 'mute', group: 'subsSound', label: 'scMute', keys: ['KeyM'] },
  { id: 'nextSub', group: 'subsSound', label: 'scNextSub', keys: ['KeyV'] },
  { id: 'toggleSubs', group: 'subsSound', label: 'scToggleSubs', keys: ['KeyT'] },
  { id: 'nextAudio', group: 'subsSound', label: 'scNextAudio', keys: ['KeyB'] },
  { id: 'subDelayMinus', group: 'subsSound', label: 'scSubEarlier', keys: ['KeyZ', 'KeyG'] },
  { id: 'subDelayPlus', group: 'subsSound', label: 'scSubLater', keys: ['KeyX', 'KeyH'] },
  { id: 'syncHeard', group: 'subsSound', label: 'scSyncHeard', keys: ['Shift+KeyH'] },
  { id: 'syncSeen', group: 'subsSound', label: 'scSyncSeen', keys: ['Shift+KeyJ'] },
  { id: 'subPrev', group: 'subsSound', label: 'scSubPrev', keys: ['Ctrl+ArrowLeft'] },
  { id: 'subNext', group: 'subsSound', label: 'scSubNext', keys: ['Ctrl+ArrowRight'] },
  { id: 'savePicture', group: 'pictures', label: 'scSavePicture', keys: ['KeyS', 'Shift+KeyS', 'PrintScreen'] },
  { id: 'savePictureClean', group: 'pictures', label: 'scSavePictureClean', keys: ['Shift+PrintScreen'] },
  { id: 'shotSheet', group: 'pictures', label: 'scShotSheet', keys: ['Ctrl+PrintScreen'] },
  { id: 'frameStrip', group: 'pictures', label: 'scFrameStrip', keys: ['Ctrl+Shift+KeyF'] },
  { id: 'clipMark', group: 'pictures', label: 'scClipMark', keys: ['Ctrl+KeyT'] },
  { id: 'captureScenes', group: 'pictures', label: 'capTitle', keys: ['Ctrl+Shift+KeyT'] },
  { id: 'toggleShotSubs', group: 'pictures', label: 'scToggleShotSubs', keys: [] },
  { id: 'toggleClipSubs', group: 'pictures', label: 'scToggleClipSubs', keys: [] },
  { id: 'abLoop', group: 'pictures', label: 'toolAbLoop', keys: ['KeyA'] },
  { id: 'setA', group: 'pictures', label: 'abSetA', keys: ['KeyI'] },
  { id: 'setB', group: 'pictures', label: 'abSetB', keys: ['KeyO'] },
  { id: 'clearAb', group: 'pictures', label: 'scClearAb', keys: ['Backslash'] },
  { id: 'abStrip', group: 'pictures', label: 'scAbStrip', keys: ['Shift+KeyA'] },
  { id: 'fullscreen', group: 'window', label: 'fullscreen', keys: ['KeyF'] },
  { id: 'crop', group: 'window', label: 'scCrop', keys: ['KeyC'] },
  { id: 'rotate', group: 'window', label: 'scRotate', keys: ['KeyR'] },
  { id: 'info', group: 'window', label: 'mediaInfo', keys: ['Shift+KeyI'] },
  { id: 'help', group: 'window', label: 'shortcutsTitle', keys: ['Shift+Slash'] },
  { id: 'close', group: 'window', label: 'scClose', keys: ['Escape'], fixed: true },
];
export const KEY_GROUPS: KeyGroup[] = ['playback', 'seeking', 'subsSound', 'pictures', 'window'];
const NAMED = new Set(['Space', 'Enter', 'Tab', 'Escape', 'Backspace', 'Delete', 'Insert', 'Home', 'End', 'PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PrintScreen', 'Pause', 'ScrollLock', 'ContextMenu']);

/** A key event as a combo (null for a modifier alone). The physical key for letters, digits and punctuation. */
export function comboOf(e: { key: string; code: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; shiftKey?: boolean }): string | null {
  if (/^(Control|Shift|Alt|Meta|OS|AltGraph)/.test(e.key) || /^(Control|Shift|Alt|Meta|OS)(Left|Right)$/.test(e.code)) return null;
  let k: string;
  if (/^(Key[A-Z]|Digit[0-9]|Numpad[0-9]|Comma|Period|Slash|Backslash|BracketLeft|BracketRight|Minus|Equal|Semicolon|Quote|Backquote|IntlBackslash)$/.test(e.code)) k = e.code.replace(/^Numpad/, 'Digit');
  else if (e.key === ' ' || e.code === 'Space') k = 'Space';
  else if (NAMED.has(e.key) || /^F([1-9]|1[0-9]|2[0-4])$/.test(e.key)) k = e.key;
  else if (e.code === 'PrintScreen' || e.key === 'Print') k = 'PrintScreen';
  else if (e.code) k = e.code; else return null;
  return [(e.ctrlKey || e.metaKey) && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', k].filter(Boolean).join('+');
}
/** A combo as the reader reads it: «Ctrl+Shift+T», «,», «PrtSc». */
export function comboLabel(c: string): string {
  const SYM: Record<string, string> = { Comma: ',', Period: '.', Slash: '/', Backslash: '\\', BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Semicolon: ';', Quote: "'", Backquote: '`', Space: 'Space', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', PrintScreen: 'PrtSc', Escape: 'Esc', Delete: 'Del', PageUp: 'PgUp', PageDown: 'PgDn' };
  return c.split('+').map((p) => (/^Key[A-Z]$/.test(p) ? p.slice(3) : /^Digit\d$/.test(p) ? p.slice(5) : SYM[p] ?? p)).join('+');
}
/** Keys the player may not take, and why (a string key): the system's and the app's own. */
export function reservedWhy(c: string): string | null {
  if (/^(Ctrl\+)?(Alt\+)?(Shift\+)?(Tab)$/.test(c) || /^Alt\+F4$/.test(c) || /^Ctrl\+(KeyW|KeyQ|Shift\+KeyN|KeyN|Shift\+Tab)$/.test(c)) return 'scReservedSystem';
  if (/^Ctrl\+(KeyZ|KeyY|Shift\+KeyZ)$/.test(c)) return 'scReservedUndo';
  if (c === 'Escape' || c === 'Backspace' || c === 'Enter' || /^F5$|^Ctrl\+KeyR$/.test(c)) return 'scReservedApp';
  if (/^Ctrl\+KeyF$/.test(c)) return 'scReservedApp';
  return null;
}

export type Custom = Partial<Record<string, string[]>>;
/** The table in force: each action's keys (the reader's where set). */
export function keysOf(custom: Custom = {}): Record<string, string[]> {
  const out: Record<string, string[]> = {}; for (const a of KEY_ACTIONS) out[a.id] = a.fixed ? a.keys : custom[a.id] ?? a.keys; return out;
}
/** The action a combo runs (digits 0–9 are «seekPercent»). */
export function actionFor(c: string | null, custom: Custom = {}): string | null {
  if (!c) return null; if (/^Digit\d$/.test(c)) return 'seekPercent'; if (c === 'Escape') return 'close';
  const t = keysOf(custom); for (const a of KEY_ACTIONS) if (t[a.id].includes(c)) return a.id; return null;
}
/** Who uses a combo now (other than `except`). */
export function usedBy(c: string, custom: Custom, except?: string): string | null { const t = keysOf(custom); for (const a of KEY_ACTIONS) if (a.id !== except && (t[a.id].includes(c) || (a.id === 'seekPercent' && /^Digit\d$/.test(c)))) return a.id; return null; }
/** `id`'s key at `slot` (0: the first; past the end: added) made `c`. A conflict is said, not resolved: see swap. */
export function rebind(custom: Custom, id: string, c: string, slot = 0): { custom: Custom; conflict?: string; reserved?: string } {
  const why = reservedWhy(c); if (why) return { custom, reserved: why };
  const other = usedBy(c, custom, id); if (other) return { custom, conflict: other };
  const cur = [...keysOf(custom)[id]]; if (slot < cur.length) cur[slot] = c; else cur.push(c);
  return { custom: { ...custom, [id]: [...new Set(cur)] } };
}
/** The conflict resolved by swapping: `c` taken from `other` (which gets `id`'s old key at that slot, or loses it). */
export function swap(custom: Custom, id: string, c: string, slot: number, other: string): Custom {
  const t = keysOf(custom); const mine = [...t[id]]; const old = mine[slot]; const theirs = t[other].map((k) => (k === c ? old : k)).filter((k): k is string => !!k);
  if (slot < mine.length) mine[slot] = c; else mine.push(c);
  return { ...custom, [id]: [...new Set(mine)], [other]: [...new Set(theirs)] };
}
/** A key of an action cleared (Backspace in the capture field). */
export function clearKey(custom: Custom, id: string, slot: number): Custom { const cur = [...keysOf(custom)[id]]; cur.splice(slot, 1); return { ...custom, [id]: cur }; }
/** One action back to its default keys; or all. */
export function resetKey(custom: Custom, id: string): Custom { const n = { ...custom }; delete n[id]; return n; }
export const STORE = 'kt.player.keys';
export function loadKeys(): Custom { try { const v = JSON.parse(localStorage.getItem(STORE) || '{}') as Custom; return v && typeof v === 'object' ? v : {}; } catch { return {}; } }
export function saveKeys(c: Custom): void { try { if (Object.keys(c).length) localStorage.setItem(STORE, JSON.stringify(c)); else localStorage.removeItem(STORE); } catch { /* private */ } }
/** An action's keys as the reader reads them (for tooltips and the «?» list). */
export const keyHint = (id: string, custom: Custom = loadKeys()): string => (keysOf(custom)[id] ?? []).map(comboLabel).join(' / ');
