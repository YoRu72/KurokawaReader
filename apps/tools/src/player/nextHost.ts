// The end of an episode or a film in the player (the rules in nextRules.ts): the «next episode» card (src/streams/
// nextUp.ts) when its time comes — the outro's start when one is known, else Settings → Player → Next episode's
// percentage or minutes —, or offered at once (the credits skipped); its countdown stopped by any key or touch; the
// «Still watching?» question before it after N episodes in a row with no input (when switched on); and for a film the
// post-play screen instead: Watch the credits, Watch again, Close the player.
import { t } from '../i18n';
import { toast } from '../ui/dom';
import { getPrefs } from './prefs';
import { nextPrefs } from './skipPrefs';
import { cardDue, postPlayAt, isFilm, StillWatching } from './nextRules';
import { endCard, pillBtn, type EndCard } from './endCard';
import type { Segment } from './segments';
import type { PlayerSource } from './source';

export interface NextHost {
  tick(c: number, d: number): void;
  /** The natural end: true when the card or the post-play screen took it. */ ended(): boolean;
  /** The next episode offered now. */ offerNow(): void;
  /** A card or the post-play screen is up. */ cardUp(): boolean;
  /** Something is still being asked (the next episode's details). */ asking(): boolean;
  /** An episode with a next-episode card: the controls' «Next episode» button shows. */ canNext(): boolean;
  /** That button: the next episode now — once known (the card put away or not); before, as soon as it is. */ goNext(): void;
  stop(): void;
}
export const stillWatching = (): StillWatching => new StillWatching({ get: () => { try { return sessionStorage.getItem('kt.stillwatch'); } catch { return null; } }, set: (v) => { try { sessionStorage.setItem('kt.stillwatch', v); } catch { /* none */ } } });

export function attachNext(o: { root: HTMLElement; video: HTMLVideoElement; src: PlayerSource; segments: () => Segment[]; leave: () => void; close: () => void; gone: () => boolean; /** The sleep timer ends with this episode: the card not offered before its end, so the end closes the player. */ sleepStop?: () => boolean; /** No next episode (the last one): the controls' button goes. */ onNone?: () => void }): NextHost {
  const m = o.src.task?.meta ?? o.src.meta; const film = isFilm(m);
  const still = stillWatching();
  let asked = false; let asking = false; let none = false; let pressed = false; let nx: import('../streams/nextUp').NextUp | null = null; let card: { remove(): void; live(): boolean; stop(): void } | null = null;
  let post: EndCard | null = null; let postShown = false;
  // (The last file of a download's episodes: the show goes on after it like after a single one.)
  const lastInList = (): boolean => { const l = o.src.playlist ?? []; return l.length <= 1 || (!getPrefs().shuffle && l[l.length - 1].url === o.src.url); };
  const episodeCard = (): boolean => !!getPrefs().autoplayNext && !!m?.episode && !!(m.anilistId || m.imdbId) && lastInList();
  function offer(): void {
    if (asked || o.gone() || !episodeCard()) return; asked = true; asking = true;
    void import('../streams/nextUp').then(async (N) => {
      const n = await N.nextOf(m!).catch(() => null); asking = false; nx = n; if (o.gone()) return;
      // (Asked for by the button: played, as a press once it is known does.)
      if (n && pressed) { pressed = false; N.goNext(n, o.leave); return; }
      if (n) card = N.nextCard(o.root, n, { running: () => !o.video.paused || o.video.ended, leave: o.leave, ask: () => still.due(nextPrefs()), onAuto: () => still.noteAuto(), onAnswer: (stay) => { if (stay) still.noteInput(); }, onInput: () => still.noteInput() });
      else { none = true; o.onNone?.(); if (pressed) toast(t('noNextEpisode')); }
      // (The last one of an anime made from a manga: where the story goes on — anime/mangaNext.ts.)
      if (!n && m?.anilistId) { asking = true; const c = await Promise.race([import('../anime/mangaNext').then((M) => M.storyCard(o.root, m, { gone: o.gone, leave: o.leave })).catch(() => null), new Promise<null>((r) => window.setTimeout(() => r(null), 8000))]); asking = false; if (c) card = { ...c, stop: () => undefined }; }
      if (!n && !card?.live() && o.video.ended && !o.gone() && getPrefs().closeAtEnd) o.close();
    }).catch(() => { asking = false; });
  }
  function postPlay(atEnd: boolean): void {
    if (post?.live()) { if (atEnd) post.el.querySelector('.kt-post-credits')?.remove(); return; }
    postShown = true;
    const name = m?.title || o.src.name;
    const c = endCard(o.root, { cls: 'kt-postplay', label: t('postPlayTitle', { name }) });
    c.title.textContent = t('postPlayTitle', { name }); c.sub.hidden = true; c.eyebrow.hidden = true;
    c.acts.append(
      atEnd ? '' : pillBtn('kt-post-credits', false, t('postPlayCredits'), () => c.remove(), 'list'),
      pillBtn('kt-post-again', false, t('postPlayAgain'), () => { c.remove(true); postShown = false; o.video.currentTime = 0; void o.video.play(); }, 'repeat'),
      pillBtn('kt-post-close', true, t('postPlayClose'), () => { c.remove(true); o.close(); }, 'stop'));
    post = c;
  }
  // (Any key or touch in the player: the viewer is here — the «Still watching?» count starts again, a running countdown stops.)
  const onInput = (e: Event) => { if (e.type === 'keydown' && !o.root.isConnected) return; still.noteInput(); if (card?.live()) card.stop(); };
  o.root.addEventListener('pointerdown', onInput); window.addEventListener('keydown', onInput);
  return {
    tick(c, d) {
      if (o.gone() || !(d > 0)) return;
      if (film) { const at = postPlayAt(d, o.segments()); if (!postShown && at !== null && c >= at && c < d - 0.5) postPlay(false); return; }
      if (!asked && d > 60 && !o.sleepStop?.() && cardDue(c, d, o.segments(), nextPrefs())) offer();
    },
    ended() {
      if (film) { postPlay(true); return true; }
      offer(); return asking || !!card?.live();
    },
    offerNow() { if (film) postPlay(false); else if (!o.sleepStop?.()) offer(); },
    cardUp: () => !!card?.live() || !!post?.live(),
    asking: () => asking,
    canNext: () => !film && episodeCard() && !none,
    // (Before the next episode is known: asked now, then played, or «No next episode» when this is the last one.)
    goNext() { if (film) return; if (!nx) { if (none) { toast(t('noNextEpisode')); o.onNone?.(); return; } pressed = true; offer(); return; } card?.remove(); void import('../streams/nextUp').then((N) => N.goNext(nx!, o.leave)); },
    stop() { o.root.removeEventListener('pointerdown', onInput); window.removeEventListener('keydown', onInput); },
  };
}
