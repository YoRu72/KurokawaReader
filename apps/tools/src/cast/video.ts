// What plays on the television, as the rest of the app knows a video: the place, the length, paused or not, and the
// same events — so the system's media controls, the watching services and the media servers follow a casting exactly
// as they follow the app's own player.
import type { Status } from './bridge';

export interface Tell { play(): void; pause(): void; seek(s: number): void }

export class CastVideo extends EventTarget {
  paused = true; ended = false; duration = NaN; playbackRate = 1; readyState = 0; volume = 1; muted = false; stalled = false;
  private p = 0; private at = 0;
  constructor(private tellTv: Tell, start: number, dur: number) { super(); this.p = start; if (dur > 0) this.duration = dur; }
  private say(...evs: string[]): void { for (const e of evs) this.dispatchEvent(new Event(e)); }
  get currentTime(): number { const t = this.p + (this.paused || this.stalled ? 0 : Math.min(5, (Date.now() - this.at) / 1000)); return this.duration > 0 ? Math.min(t, this.duration) : t; }
  set currentTime(s: number) { const t = Math.max(0, this.duration > 0 ? Math.min(s, this.duration - 1) : s); this.p = t; this.at = Date.now(); this.say('seeking', 'timeupdate'); this.tellTv.seek(t); this.say('seeked'); }
  play(): Promise<void> { if (this.paused && !this.ended) { this.at = Date.now(); this.paused = false; this.say('play'); this.tellTv.play(); } return Promise.resolve(); }
  pause(): void { if (!this.paused) { this.p = this.currentTime; this.paused = true; this.say('pause'); this.tellTv.pause(); } }
  /** The television's own word, once a second. */
  feed(s: Status): void {
    const was = { paused: this.paused, stalled: this.stalled, dur: this.duration, ready: this.readyState };
    if (s.dur > 0 && s.dur !== this.duration) this.duration = s.dur;
    this.p = s.pos; this.at = Date.now(); if (s.volume !== null) this.volume = s.volume;
    this.ended = s.state === 'ended'; this.stalled = s.state === 'loading' || s.state === 'buffering'; this.paused = s.state === 'paused' || this.ended || s.state === 'stopped' || s.state === 'error';
    if (s.state === 'playing' || s.state === 'paused') this.readyState = 4;
    if (this.duration !== was.dur) this.say('durationchange'); if (was.ready === 0 && this.readyState === 4) this.say('loadedmetadata');
    if (was.paused && !this.paused) this.say('play'); if (!was.paused && this.paused) this.say('pause');
    if (this.stalled && !was.stalled) this.say('waiting'); if (!this.paused && !this.stalled && (was.paused || was.stalled || was.ready === 0)) this.say('playing');
    this.say('timeupdate'); if (this.ended) this.say('ended');
  }
}
export const asVideo = (v: CastVideo): HTMLVideoElement => v as unknown as HTMLVideoElement;
/** The next one's name without the show's, which stands on the line above: on a phone only the show's was left of it. */
export function nextLabel(title: string, label: string): string {
  return (title && label.startsWith(title) && /^\s+[·–—-]\s+(.+)$/.exec(label.slice(title.length))?.[1]) || label;
}
