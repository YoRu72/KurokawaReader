// The next episode, offered as the one playing nears its end (the player's «Play the next one» on — Player settings):
// a card over the picture with a countdown, «Play now» and Cancel. When the countdown runs out the next episode's
// stream is picked as Settings → Streaming says — a download already holding it first, then the last link, the
// release group, the mode, the sources preloaded — and played with the same failing-over rules (autoplay.ts).
// «I choose» with nothing ready and no next-episode playing: no countdown, the card offers «Choose a release».
import { h, icon } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { pickPrefs, bingeOf, lastLink, lastLinkKey, isEffectivelyEnabled, effectivePrefs, type PickPrefs } from './pick';
import type { WatchTarget } from './autoplay';

export interface NextUp {
  /** The next episode's name (the show · S01E02, or · Episode 2). */
  label: string;
  w: WatchTarget;
  /** A download (preloaded, or picked before) already holds it: played as it is. */
  ready?: () => Promise<void>;
}
/** The card shows this long before the end; the countdown is this long. */
export const LEAD_S = 20; export const COUNTDOWN_S = 10;

/** Whether the next episode may start by itself: something ready or chosen before, or picking by itself on for it. */
export function autoNext(p: PickPrefs, n: { parentId: string; key: string; ready: boolean }): boolean {
  if (n.ready) return true;
  if (p.streamReuseLastLinkEnabled && lastLink(n.key, p.streamReuseLastLinkCacheHours)) return true;
  // (As pickStream decides for a next episode: the release group preferred without «next episode» playing (or its
  // fallback) means that group only — a choice made for the last episode —; else the mode, «I choose» counting as the
  // first stream once «next episode» playing is on. «I choose» alone never starts by itself.)
  const groupOnly = p.streamAutoPlayPreferBingeGroup && (!p.streamAutoPlayNextEpisodeEnabled || !p.streamAutoPlayNextEpisodeFallbackEnabled);
  const group = p.streamAutoPlayReuseBingeGroup && p.streamAutoPlayPreferBingeGroup && !!bingeOf(n.parentId)?.group;
  if (groupOnly) return group;
  return group || isEffectivelyEnabled(effectivePrefs(p, true));
}

/** The next episode of what plays (an AniList show's, or a series' from its IMDb id); null when there is none yet. */
export async function nextOf(m: { anilistId?: number; imdbId?: string; season?: number; episode?: number; title?: string }): Promise<NextUp | null> {
  if (!m.episode) return null;
  if (m.anilistId) { const W = await import('../anime/watch'); return W.nextUpAnime(m.anilistId, m.episode); }
  if (m.imdbId && m.season !== undefined) { const T = await import('../views/tvTitle'); return T.nextUpTv(m.imdbId, m.season, m.episode); }
  return null;
}

/** Played: as it is when a download holds it, else picked (the next-episode rules); nothing picked — the list. */
export async function playNext(n: NextUp): Promise<void> {
  if (n.ready) { await n.ready(); return; }
  const A = await import('./autoplay'); await A.watchAuto({ ...n.w, next: true });
}

export interface NextCard { el: HTMLElement; auto: boolean; remove: () => void; live: () => boolean }
/** The card, put into the player. `running` says whether the countdown may go on (the video playing, or ended);
 *  `leave` closes the player before the next one starts (or the list opens). */
export function nextCard(host: HTMLElement, n: NextUp, o: { running: () => boolean; leave: () => void; prefs?: PickPrefs }): NextCard {
  const p = o.prefs ?? pickPrefs();
  const auto = autoNext(p, { parentId: n.w.parentId, key: lastLinkKey(n.w.type, n.w.videoId, n.w.parentId, n.w.season, n.w.episode), ready: !!n.ready });
  let left = COUNTDOWN_S; let gone = false; let timer = 0;
  const count = h('span', { class: 'kt-next-count', 'aria-live': 'polite' });
  const ring = h('span', { class: 'kt-next-ring', 'aria-hidden': 'true' }, h('i'));
  const go = (fn: () => void) => { if (gone) return; remove(); o.leave(); fn(); };
  const el = h('div', { class: 'kt-next' + (auto ? ' auto' : ' manual'), role: 'dialog', 'aria-label': t('nextUpTitle', { name: n.label }) },
    h('div', { class: 'kt-next-text' }, h('b', { dir: 'auto' }, t('nextUpTitle', { name: n.label })), auto ? count : h('small', null, t('nextUpManual'))),
    h('div', { class: 'kt-next-actions' },
      auto ? h('button', { type: 'button', class: 'btn primary small kt-next-play', onclick: () => go(() => void playNext(n)) }, ring, icon('play'), t('nextUpPlay'))
        : h('button', { type: 'button', class: 'btn primary small kt-next-choose', onclick: () => go(() => n.w.list()) }, icon('list'), t('epChoose')),
      h('button', { type: 'button', class: 'btn tonal small kt-next-cancel', onclick: () => remove() }, t('cancel'))));
  // (Taps on the card are the card's: not a tap on the picture that shows or hides the controls.)
  for (const ev of ['pointerdown', 'pointerup', 'click', 'dblclick', 'touchstart', 'touchend']) el.addEventListener(ev, (e) => e.stopPropagation());
  const paint = () => { count.textContent = t('nextUpIn', { n: localDigits(left) }); (ring.firstChild as HTMLElement).style.width = `${Math.round(((COUNTDOWN_S - left) / COUNTDOWN_S) * 100)}%`; };
  function remove() { if (gone) return; gone = true; window.clearInterval(timer); el.remove(); }
  host.append(el);
  if (auto) { paint(); timer = window.setInterval(() => { if (gone || !el.isConnected) { remove(); return; } if (!o.running()) return; left--; paint(); if (left <= 0) go(() => void playNext(n)); }, 1000); }
  return { el, auto, remove, live: () => !gone };
}
