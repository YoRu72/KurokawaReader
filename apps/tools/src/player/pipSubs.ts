// (S17, Harbor's «Subtitles in picture-in-picture») The web view's own floating window shows only the <video>: the
// lines the page draws over it stay behind. While the window is open, the line on screen is copied into a text track
// of the video — one cue from now on, replaced when the line changes —, and the track is let go when it closes. Not for
// mpv (Windows' floating window is mpv's own, drawing its subtitles) nor a phone (its floating window is the page).
const LABEL = 'kt-pip';

/** Starts the copy for this open window; `now()` is the text on screen ('' for none). Returns the stop. */
export function startPipSubs(video: HTMLVideoElement, now: () => string): () => void {
  const list = video.textTracks; let track: TextTrack | null = null;
  for (let i = 0; i < list.length; i++) if (list[i].label === LABEL) track = list[i];
  track ??= video.addTextTrack('subtitles', LABEL);
  const tr = track; tr.mode = 'showing'; let last = '\u0000';
  const clear = () => { for (const c of Array.from(tr.cues ?? [])) tr.removeCue(c); };
  const tick = () => {
    const text = now().trim(); if (text === last) return; last = text; clear();
    if (!text || typeof VTTCue === 'undefined') return;
    // (From a hair before now to far ahead: shown until the next change, paused or not.)
    const at = Math.max(0, video.currentTime - 0.05); const cue = new VTTCue(at, at + 24 * 3600, text); cue.line = -2; tr.addCue(cue);
  };
  const onSeek = () => { last = '\u0000'; tick(); };
  tick(); const timer = window.setInterval(tick, 200); video.addEventListener('seeked', onSeek);
  return () => { window.clearInterval(timer); video.removeEventListener('seeked', onSeek); clear(); tr.mode = 'disabled'; };
}
