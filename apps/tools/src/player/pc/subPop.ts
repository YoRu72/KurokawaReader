// (PC) The subtitles in a window of their own — «Pop out subtitles»: the shell's small always-on-top window under the
// player (desktop-tauri subpop.rs, the page on #/subpop: views/subpop.ts). While it is open the line playing now is
// pushed to it (only when it changed) and the subtitles in the picture are hidden; the window's own close, or the
// player's, ends it.

import css from '../../styles/subpop.css' with { type: 'text' };

/** `face`: the subtitle font's family (loaded in the window as the player loads it); `font`: the stack it is drawn in. */
export interface SubPopCue { text: string; lang: string | null; paused: boolean; face?: string; font?: string }
type Bridge = {
  subpopOpen(): Promise<boolean>; subpopClose(): Promise<boolean>; subpopPush(c: SubPopCue): Promise<boolean>; subpopIsOpen(): Promise<boolean>;
  onSubpopReady(cb: () => void): () => void; onSubpopClosed(cb: () => void): () => void;
};
const bridge = (): Bridge | null => { const k = (window as unknown as { kurokawaTools?: Partial<Bridge> }).kurokawaTools; return k?.subpopOpen && k.onSubpopClosed ? (k as Bridge) : null; };
export const canPopSubs = (): boolean => !!bridge();

/** The window's text from an ASS or plain cue: override tags dropped, \N and \n as new lines. */
export const cueText = (s: string): string => s.replace(/\{[^}]*\}/g, '').replace(/\\[Nn]/g, '\n').replace(/\\h/g, ' ').trim();

export interface SubPop { open(): boolean; toggle(): Promise<boolean>; close(): void; dispose(): void }
/** `cue()`: the line now; `hide(on)`: the subtitles in the picture hidden or shown again; `changed(open)`: told on each change. */
export function subPop(cue: () => SubPopCue, hide: (on: boolean) => void, changed: (open: boolean) => void): SubPop {
  if (!document.getElementById('kt-subpop-css')) { const st = document.createElement('style'); st.id = 'kt-subpop-css'; st.textContent = css as string; document.head.append(st); }
  const b = bridge(); let isOpen = false; let last = ''; let timer = 0;
  const push = (force = false) => { if (!b || !isOpen) return; const c = cue(); const key = `${c.text}\u0000${c.lang ?? ''}\u0000${c.paused ? 1 : 0}\u0000${c.font ?? ''}`; if (!force && key === last) return; last = key; void b.subpopPush(c).catch(() => undefined); };
  const set = (on: boolean) => { if (on === isOpen) return; isOpen = on; hide(on); window.clearInterval(timer); if (on) { last = ''; timer = window.setInterval(() => push(), 150); push(true); } changed(on); };
  const offReady = b?.onSubpopReady(() => push(true)); const offClosed = b?.onSubpopClosed(() => set(false));
  void b?.subpopIsOpen().then((up) => { if (up) set(true); }).catch(() => undefined);
  return {
    open: () => isOpen,
    toggle: async () => { if (!b) return false; if (isOpen) { set(false); await b.subpopClose().catch(() => undefined); return false; } const ok = await b.subpopOpen().catch(() => false); set(!!ok); return !!ok; },
    close: () => { if (!isOpen) return; set(false); void b?.subpopClose().catch(() => undefined); },
    dispose: () => { offReady?.(); offClosed?.(); if (isOpen) { isOpen = false; window.clearInterval(timer); void b?.subpopClose().catch(() => undefined); } },
  };
}
