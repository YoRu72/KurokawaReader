// A computer's player paused when the window is minimised or loses the focus, and played on when the window comes
// back — only a pause this made, never one the person made (Settings → Window, or the tray: the shell's winextras.rs
// sends each change of the window's state with the two switches). Loaded by player.ts on the computer's shell only.

export interface WindowActivity { focused: boolean; minimized: boolean; pauseMin: boolean; pauseUnfocus: boolean }
type Bridge = { onWindowActivity?(cb: (e: WindowActivity) => void): () => void };

/** What to do on a change of the window's state: pause (it was playing and the switch for this case is on), play on
 *  (the window is back and this paused it), or nothing. */
export function decide(e: WindowActivity, playing: boolean, autoPaused: boolean): 'pause' | 'play' | null {
  if (e.focused) return autoPaused ? 'play' : null;
  const want = e.minimized ? e.pauseMin : e.pauseUnfocus;
  return want && playing ? 'pause' : null;
}

/** `floating`: the picture is shown outside the main window (picture in picture, mpv's own window) — the main
 *  window losing the focus or minimised then is the point, not leaving: no pause. */
export function pauseOnInactive(video: HTMLVideoElement, floating: () => boolean = () => false): () => void {
  const d = window.kurokawaTools as unknown as Bridge | undefined;
  if (!d?.onWindowActivity) return () => undefined;
  let auto = false; let wasPlaying = false; let hiddenAt = 0;
  // (Minimised, the page is hidden first and player.ts's own «left the app» pause may come before the shell's word:
  // whether it played just then is noted ahead of that pause — a capturing listener runs first.)
  const vis = () => { if (document.visibilityState === 'hidden') { wasPlaying = !video.paused; hiddenAt = Date.now(); } };
  document.addEventListener('visibilitychange', vis, true);
  // (The person's own play in the meantime: nothing of ours to undo any more.)
  const played = () => { if (!document.hidden) auto = false; };
  video.addEventListener('play', played);
  const off = d.onWindowActivity((e) => {
    if (!e || typeof e !== 'object') return;
    if (!e.focused && floating()) return;
    const playing = !video.paused || (e.minimized && wasPlaying && Date.now() - hiddenAt < 3000);
    const what = decide(e, playing, auto);
    if (what === 'pause') { auto = true; if (!video.paused) video.pause(); }
    else if (what === 'play') { auto = false; void video.play()?.catch?.(() => undefined); }
  });
  return () => { if (typeof off === 'function') off(); document.removeEventListener('visibilitychange', vis, true); video.removeEventListener('play', played); };
}
