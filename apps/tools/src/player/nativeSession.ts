// (Android) The player in the phone's own media controls — headset and Bluetooth buttons, the lock screen, the
// system's media panel and, while playing on in the background, a media notification —: the web view has none of
// its own (mpv plays outside it). What the page's media session holds is told to the native side (KtMediaSession,
// which decides from it with KtMediaPlan what to show), and the buttons come back as the same actions, run by the
// same handlers as the page's media session — so they take the on-screen controls' paths. Loaded only on Android.
import { ktPlugin } from '../native';
import { getPrefs } from './prefs';

type Handlers = Partial<Record<MediaSessionAction, MediaSessionActionHandler>>;
type Plug = {
  mediaSession?(o: Record<string, unknown>): Promise<void>;
  addListener(ev: 'mediaAction', fn: (e: { action?: string; seekTime?: number }) => void): Promise<{ remove(): void }> | { remove(): void };
};

/** Told now and at every change that matters; null where the shell has no media session (an older APK). */
export function nativeSessionOn(meta: { title: string; artist: string; album: string }, video: HTMLVideoElement, h: Handlers): (() => void) | null {
  const p = ktPlugin() as unknown as Plug | null; if (!p?.mediaSession) return null;
  const plugSend = p.mediaSession.bind(p); const send = (o: Record<string, unknown>): Promise<void> => Promise.resolve().then(() => plugSend(o)); let gone = false; let bg = !!getPrefs().backgroundPlay; let stalled = false;
  const text = meta.album || meta.artist;
  const tell = () => {
    if (gone) return; bg = !!getPrefs().backgroundPlay; const d = video.duration;
    void send({ on: true, title: meta.title, text, playing: !video.paused, buffering: stalled, visible: document.visibilityState !== 'hidden', background: bg,
      next: !!h.nexttrack, previous: !!h.previoustrack, position: video.currentTime || 0, duration: isFinite(d) && d > 0 ? d : -1, speed: video.playbackRate || 1 }).catch(() => undefined);
  };
  // (Background play switched in the player's tools while it plays: told on the next tick of the place, which costs a compare.)
  const tick = () => { if (!!getPrefs().backgroundPlay !== bg) tell(); };
  // (Waiting for data: mpv's stand-in keeps readyState at 4 through a stall, so the stall is followed by its events.)
  const waiting = () => { stalled = true; tell(); }; const going = () => { stalled = false; tell(); };
  const evs: [EventTarget, string, () => void][] = [...['durationchange', 'ratechange', 'loadedmetadata', 'play'].map((e): [EventTarget, string, () => void] => [video, e, tell]),
    [video, 'waiting', waiting], [video, 'playing', going], [video, 'seeked', going], [video, 'pause', going], [video, 'timeupdate', tick], [document, 'visibilitychange', tell]];
  for (const [t, e, f] of evs) t.addEventListener(e, f);
  let sub: { remove(): void } | null = null;
  void Promise.resolve(p.addListener('mediaAction', (e) => {
    const a = e?.action as MediaSessionAction | undefined; const f = a ? h[a] : undefined; if (!f || gone) return;
    // (Away from the app without background play the player paused itself; a headset's play must not start it unseen.)
    if (a === 'play' && document.visibilityState === 'hidden' && !getPrefs().backgroundPlay) return;
    f({ action: a!, ...(typeof e.seekTime === 'number' ? { seekTime: e.seekTime } : {}) } as MediaSessionActionDetails);
  })).then((s) => { if (gone) s.remove(); else sub = s; }).catch(() => undefined);
  tell();
  return () => { gone = true; for (const [t, e, f] of evs) t.removeEventListener(e, f); sub?.remove(); void send({ on: false }).catch(() => undefined); };
}
