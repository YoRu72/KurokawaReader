// The player's keys on a computer (PL1), one table: every action, its group, its default keys, and the reader's own
// (kept on this device). The player's key handling, its «?» list, the buttons' tooltips and Settings → Player →
// Shortcuts all read it. A key is written as a «combo»: the modifiers (Ctrl, Alt, Shift) and the PHYSICAL key for
// letters, digits and punctuation (KeyS, Digit1, Comma — so an Arabic or any other layout works the same), the key's
// own name for the named keys (ArrowLeft, PrintScreen, Space, Home). Pure: tested alone.

export type KeyGroup = 'playback' | 'sound' | 'subtitles' | 'picture' | 'pictures' | 'window' | 'seeking';
export interface KeyAction { id: string; group: KeyGroup; label: string; keys: string[]; /** Not changeable (listed only). */ fixed?: boolean }
/** `label`: a string key of the app's (i18n). (KEYS1: «everything has a job» — every action has a default key; + and −
 *  are the volume (the owner's choice), the speed lives on [ ] { } and Backspace as in mpv; Ctrl+± the audio delay,
 *  Alt+± the zoom, PgUp/PgDn the chapters, as in mpv.) */
export const KEY_ACTIONS: KeyAction[] = [
  { id: 'playPause', group: 'playback', label: 'scPlayPause', keys: ['Space', 'KeyK'] },
  { id: 'speedUp', group: 'playback', label: 'scSpeedUp', keys: ['BracketRight', 'Shift+Period'] },
  { id: 'speedDown', group: 'playback', label: 'scSpeedDown', keys: ['BracketLeft', 'Shift+Comma'] },
  { id: 'speedUpFine', group: 'playback', label: 'scSpeedUpFine', keys: ['Shift+BracketRight'] },
  { id: 'speedDownFine', group: 'playback', label: 'scSpeedDownFine', keys: ['Shift+BracketLeft'] },
  { id: 'speedReset', group: 'playback', label: 'scSpeedReset', keys: ['Backspace'] },
  { id: 'sleepEnd', group: 'playback', label: 'scSleepEnd', keys: ['Ctrl+Shift+KeyL'] },
  { id: 'next', group: 'playback', label: 'scNext', keys: ['KeyN'] },
  { id: 'prev', group: 'playback', label: 'scPrev', keys: ['KeyP'] },
  { id: 'undoSkip', group: 'playback', label: 'undoSkip', keys: ['Shift+KeyK'] },
  { id: 'skipSegment', group: 'playback', label: 'scSkipSegment', keys: ['Enter', 'Ctrl+KeyK'] },
  { id: 'episodes', group: 'playback', label: 'scEpisodes', keys: ['Shift+KeyE'] },
  { id: 'streams', group: 'playback', label: 'scStreams', keys: ['KeyW'] },
  { id: 'volUp', group: 'sound', label: 'scVolUp', keys: ['ArrowUp', 'Shift+Equal', 'Equal', 'NumpadAdd'] },
  { id: 'volDown', group: 'sound', label: 'scVolDown', keys: ['ArrowDown', 'Minus', 'NumpadSubtract'] },
  { id: 'volUpBig', group: 'sound', label: 'scVolUpBig', keys: ['Shift+ArrowUp'] },
  { id: 'volDownBig', group: 'sound', label: 'scVolDownBig', keys: ['Shift+ArrowDown'] },
  { id: 'mute', group: 'sound', label: 'scMute', keys: ['KeyM'] },
  { id: 'nextAudio', group: 'sound', label: 'scNextAudio', keys: ['KeyB', 'KeyY'] },
  { id: 'prevAudio', group: 'sound', label: 'scPrevAudio', keys: ['Shift+KeyY'] },
  { id: 'audioDelayPlus', group: 'sound', label: 'scAudioDelayPlus', keys: ['Ctrl+Equal', 'Ctrl+Shift+Equal', 'Ctrl+NumpadAdd'] },
  { id: 'audioDelayMinus', group: 'sound', label: 'scAudioDelayMinus', keys: ['Ctrl+Minus', 'Ctrl+NumpadSubtract'] },
  { id: 'nextSub', group: 'subtitles', label: 'scNextSub', keys: ['KeyV'] },
  { id: 'prevSub', group: 'subtitles', label: 'scPrevSub', keys: ['Shift+KeyV'] },
  { id: 'toggleSubs', group: 'subtitles', label: 'scToggleSubs', keys: ['KeyT'] },
  { id: 'subDelayMinus', group: 'subtitles', label: 'scSubEarlier', keys: ['KeyZ', 'KeyG'] },
  { id: 'subDelayPlus', group: 'subtitles', label: 'scSubLater', keys: ['KeyX', 'KeyH'] },
  { id: 'subDelayMinusFine', group: 'subtitles', label: 'scSubEarlierFine', keys: ['Shift+KeyZ'] },
  { id: 'subDelayPlusFine', group: 'subtitles', label: 'scSubLaterFine', keys: ['Shift+KeyX'] },
  { id: 'syncHeard', group: 'subtitles', label: 'scSyncHeard', keys: ['Shift+KeyH'] },
  { id: 'syncSeen', group: 'subtitles', label: 'scSyncSeen', keys: ['Shift+KeyJ'] },
  { id: 'subPrev', group: 'subtitles', label: 'scSubPrev', keys: ['Ctrl+ArrowLeft'] },
  { id: 'subNext', group: 'subtitles', label: 'scSubNext', keys: ['Ctrl+ArrowRight'] },
  { id: 'zoomIn', group: 'picture', label: 'scZoomIn', keys: ['Alt+Equal', 'Alt+Shift+Equal', 'Alt+NumpadAdd'] },
  { id: 'zoomOut', group: 'picture', label: 'scZoomOut', keys: ['Alt+Minus', 'Alt+NumpadSubtract'] },
  { id: 'zoomReset', group: 'picture', label: 'scZoomReset', keys: ['Alt+Backspace'] },
  { id: 'crop', group: 'picture', label: 'scCrop', keys: ['KeyC'] },
  { id: 'rotate', group: 'picture', label: 'scRotate', keys: ['KeyR'] },
  { id: 'aspect', group: 'picture', label: 'scAspect', keys: ['Alt+KeyV'] },
  // (Another player's panscan steps: a little zoom at a time, for an ultrawide's black bars.)
  { id: 'panUp', group: 'picture', label: 'scPanUp', keys: ['Alt+ArrowUp'] },
  { id: 'panDown', group: 'picture', label: 'scPanDown', keys: ['Alt+ArrowDown'] },
  // (A computer's mpv on Windows: RTX Video HDR, RTX Super Resolution and HDR to SDR, each on or off — the video opened again.)
  { id: 'rtxHdr', group: 'picture', label: 'scRtxHdr', keys: ['Ctrl+Alt+KeyH'] },
  { id: 'rtxVsr', group: 'picture', label: 'scRtxVsr', keys: ['Ctrl+Alt+KeyU'] },
  { id: 'hdrToSdr', group: 'picture', label: 'scHdrToSdr', keys: ['Ctrl+Alt+KeyD'] },
  { id: 'savePicture', group: 'pictures', label: 'scSavePicture', keys: ['KeyS', 'Shift+KeyS', 'PrintScreen'] },
  { id: 'savePictureClean', group: 'pictures', label: 'scSavePictureClean', keys: ['Shift+PrintScreen'] },
  { id: 'shotSheet', group: 'pictures', label: 'scShotSheet', keys: ['Ctrl+PrintScreen'] },
  { id: 'frameStrip', group: 'pictures', label: 'scFrameStrip', keys: ['Ctrl+Shift+KeyF'] },
  { id: 'clipMark', group: 'pictures', label: 'scClipMark', keys: ['Ctrl+KeyT'] },
  { id: 'clipLast', group: 'pictures', label: 'scClipLast', keys: ['Alt+KeyC'] },
  { id: 'captureScenes', group: 'pictures', label: 'capTitle', keys: ['Ctrl+Shift+KeyT'] },
  { id: 'gif', group: 'pictures', label: 'scGif', keys: ['Ctrl+Shift+KeyG'] },
  { id: 'toggleShotSubs', group: 'pictures', label: 'scToggleShotSubs', keys: ['Ctrl+Shift+KeyS'] },
  { id: 'toggleClipSubs', group: 'pictures', label: 'scToggleClipSubs', keys: ['Ctrl+Shift+KeyC'] },
  { id: 'abLoop', group: 'pictures', label: 'toolAbLoop', keys: ['KeyA'] },
  { id: 'setA', group: 'pictures', label: 'abSetA', keys: ['KeyI'] },
  { id: 'setB', group: 'pictures', label: 'abSetB', keys: ['KeyO'] },
  { id: 'clearAb', group: 'pictures', label: 'scClearAb', keys: ['Backslash', 'Shift+KeyL'] },
  { id: 'abStrip', group: 'pictures', label: 'scAbStrip', keys: ['Shift+KeyA'] },
  { id: 'fullscreen', group: 'window', label: 'fullscreen', keys: ['KeyF'] },
  { id: 'info', group: 'window', label: 'mediaInfo', keys: ['Shift+KeyI'] },
  { id: 'help', group: 'window', label: 'shortcutsTitle', keys: ['Shift+Slash'] },
  { id: 'pip', group: 'window', label: 'scPip', keys: ['KeyU'] },
  { id: 'lock', group: 'window', label: 'scLock', keys: ['Ctrl+KeyL'] },
  { id: 'stats', group: 'window', label: 'scStats', keys: ['Ctrl+KeyI'] },
  { id: 'editLayout', group: 'window', label: 'scEditLayout', keys: ['Ctrl+KeyE'] },
  { id: 'download', group: 'window', label: 'scDownload', keys: ['KeyD'] },
  { id: 'reload', group: 'window', label: 'scReload', keys: ['Ctrl+Alt+KeyR'] },
  { id: 'restartStream', group: 'window', label: 'scRestartStream', keys: ['Ctrl+Alt+KeyS'] },
  { id: 'close', group: 'window', label: 'scClose', keys: ['Escape'], fixed: true },
  { id: 'seekFwd', group: 'seeking', label: 'scSeekFwd', keys: ['ArrowRight', 'KeyL'] },
  { id: 'seekBack', group: 'seeking', label: 'scSeekBack', keys: ['ArrowLeft', 'KeyJ'] },
  { id: 'seekFwdLong', group: 'seeking', label: 'scSeekFwdLong', keys: ['Shift+ArrowRight'] },
  { id: 'seekBackLong', group: 'seeking', label: 'scSeekBackLong', keys: ['Shift+ArrowLeft'] },
  { id: 'seekFwdShort', group: 'seeking', label: 'scSeekFwdShort', keys: ['Ctrl+Shift+ArrowRight'] },
  { id: 'seekBackShort', group: 'seeking', label: 'scSeekBackShort', keys: ['Ctrl+Shift+ArrowLeft'] },
  { id: 'chapterNext', group: 'seeking', label: 'scChapterNext', keys: ['PageUp'] },
  { id: 'chapterPrev', group: 'seeking', label: 'scChapterPrev', keys: ['PageDown'] },
  { id: 'frameFwd', group: 'seeking', label: 'frameForward', keys: ['Period', 'KeyE'] },
  { id: 'frameBack', group: 'seeking', label: 'frameBack', keys: ['Comma'] },
  { id: 'home', group: 'seeking', label: 'scHome', keys: ['Home'] },
  { id: 'end', group: 'seeking', label: 'scEnd', keys: ['End'] },
  { id: 'seekPercent', group: 'seeking', label: 'scSeekPercent', keys: ['Digit0'], fixed: true },
  // (PLY2b: T is the owner's subtitles on/off; the time moved to Shift+O, mpv's own «show the progress» key.)
  { id: 'showTime', group: 'seeking', label: 'scShowTime', keys: ['Shift+KeyO'] },
  { id: 'bookmark', group: 'seeking', label: 'addBookmark', keys: ['Shift+KeyB'] },
];
export const KEY_GROUPS: KeyGroup[] = ['playback', 'sound', 'subtitles', 'picture', 'pictures', 'window', 'seeking'];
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
/** (KEYS1) A shifted punctuation key read as the character it types on the usual layout: Shift+= is «+», Shift+] «}». */
const SHIFTED: Record<string, string> = { Equal: '+', BracketRight: '}', BracketLeft: '{', Slash: '?', Period: '>', Comma: '<', Semicolon: ':', Quote: '"', Backquote: '~', Minus: '_' };
/** The words a key may be read with in the reader's language (only Space has one: the rest are printed on the keys). */
let keyWords: Record<string, string> = {};
export const setKeyWords = (w: Record<string, string>): void => { keyWords = w; };
export function comboLabel(c: string): string {
  const parts0 = c.split('+'); const last = parts0[parts0.length - 1];
  if (parts0.includes('Shift') && SHIFTED[last]) { const rest = parts0.filter((x) => x !== 'Shift' && x !== last); return [...rest, SHIFTED[last]].join('+'); }
  const SYM: Record<string, string> = { Comma: ',', Period: '.', Slash: '/', Backslash: '\\', BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Semicolon: ';', Quote: "'", Backquote: '`', Space: 'Space', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', PrintScreen: 'PrtSc', Escape: 'Esc', Delete: 'Del', PageUp: 'PgUp', PageDown: 'PgDn', NumpadAdd: 'Num +', NumpadSubtract: 'Num −', Backspace: '⌫ Backspace', Enter: '↵ Enter', ...keyWords };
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
  // (KEYS1: a key the reader gave another action wins over a default that came later — that default is left out, and
  // flagged in the table: collisions().)
  const taken = new Set(Object.entries(custom).flatMap(([, ks]) => ks ?? []));
  const out: Record<string, string[]> = {}; for (const a of KEY_ACTIONS) out[a.id] = a.fixed ? a.keys : custom[a.id] ?? a.keys.filter((k) => !taken.has(k)); return out;
}
/** The default keys left out because the reader gave them to another action (by action). */
export function collisions(custom: Custom = {}): Record<string, string[]> {
  const taken = new Set(Object.entries(custom).flatMap(([, ks]) => ks ?? [])); const out: Record<string, string[]> = {};
  for (const a of KEY_ACTIONS) { if (a.fixed || custom[a.id]) continue; const lost = a.keys.filter((k) => taken.has(k)); if (lost.length) out[a.id] = lost; }
  return out;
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
