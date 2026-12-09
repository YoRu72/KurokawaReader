// The next episode, offered as the one playing nears its end (the player's «Play the next one» on — Player settings):
// a card over the picture with a countdown, «Play now» and Cancel. When the countdown runs out the next episode's
// stream is picked as Settings → Streaming says — a download already holding it first, then the last link, the
// release group, the mode, the sources preloaded — and played with the same failing-over rules (autoplay.ts).
// «I choose» with nothing ready and no next-episode playing: no countdown, the card offers «Choose a release».
import { h, icon } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { pickPrefs, bingeOf, lastLink, lastLinkKey, isEffectivelyEnabled, effectivePrefs, type PickPrefs } from './pick';
import type { WatchTarget } from './autoplay';
import { endCard } from '../player/endCard';

export interface NextUp {
  /** The next episode's name (the show · S01E02, or · Episode 2). */
  label: string;
  w: WatchTarget;
  /** A download (preloaded, or picked before) already holds it: played as it is. */
  ready?: () => Promise<void>;
  /** The episode's still or the show's cover, when known. */
  thumb?: string;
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

/** The next episode of what plays (an AniList show's, or a series' from its tt id); null when there is none yet. */
export async function nextOf(m: { anilistId?: number; imdbId?: string; season?: number; episode?: number; title?: string }): Promise<NextUp | null> {
  if (!m.episode) return null;
  // (Each way tried in turn: a series' catalogue, then the anime section's list — a show known to both, or to one.)
  const tv = async () => { if (!m.imdbId || m.season === undefined) return null; const T = await import('../views/tvTitle'); return T.nextUpTv(m.imdbId, m.season, m.episode!).catch(() => null); };
  const anime = async () => { if (!m.anilistId) return null; const W = await import('../anime/watch'); return W.nextUpAnime(m.anilistId, m.episode!).catch(() => null); };
  // (Both asked at once; the anime list's answer waited for 5 s at most — an unreachable list never holds the card.)
  const a = Promise.race([anime(), new Promise<null>((r) => setTimeout(() => r(null), 5000))]); const b = tv();
  return m.anilistId ? (await a) ?? (await b) : (await b) ?? (await a);
}

/** Played: as it is when a download holds it, else picked (the next-episode rules); nothing picked — the list.
 *  Started by the countdown: the picked stream announced with 3-2-1 first (autoplay.ts). */
export async function playNext(n: NextUp, countdown = false): Promise<void> {
  if (n.ready) { await n.ready(); return; }
  const A = await import('./autoplay'); await A.watchAuto({ ...n.w, next: true, ...(countdown ? { countdown: true } : {}) });
}

export interface NextCard { el: HTMLElement; auto: boolean; remove: () => void; live: () => boolean; /** The countdown stopped (any input): the card stays, waiting for a press. */ stop: () => void }
export { SWIPE_PX } from '../player/endCard';
/** The next episode started now (the player left first): played when it may start by itself, else its list. */
export function goNext(n: NextUp, leave: () => void, prefs?: PickPrefs): void {
  const p = prefs ?? pickPrefs(); leave();
  if (autoNext(p, { parentId: n.w.parentId, key: lastLinkKey(n.w.type, n.w.videoId, n.w.parentId, n.w.season, n.w.episode), ready: !!n.ready })) void playNext(n); else n.w.list();
}
/** The card, put into the player (its frame — small, closable by X, Esc, Back or a swipe — is src/player/endCard.ts).
 *  `running` says whether the countdown may go on (the video playing, or ended); `leave` closes the player before the
 *  next one starts (or the list opens). `ask`: «Still watching?» first (src/player/nextRules.ts), answered within a
 *  minute or the card goes; `onAuto`: the countdown ran out. */
export function nextCard(host: HTMLElement, n: NextUp, o: { running: () => boolean; leave: () => void; prefs?: PickPrefs; ask?: () => boolean; onAuto?: () => void; onAnswer?: (stay: boolean) => void }): NextCard {
  const p = o.prefs ?? pickPrefs();
  const auto = autoNext(p, { parentId: n.w.parentId, key: lastLinkKey(n.w.type, n.w.videoId, n.w.parentId, n.w.season, n.w.episode), ready: !!n.ready });
  let left = COUNTDOWN_S; let timer = 0; let stopped = false;
  const card = endCard(host, { cls: auto ? 'auto' : 'manual', label: t('nextUpTitle', { name: n.label }), thumb: n.thumb, onRemove: () => window.clearInterval(timer) });
  const { el, text, acts } = card; const remove = card.remove;
  const count = h('span', { class: 'kt-next-count', 'aria-live': 'polite' });
  const ring = h('span', { class: 'kt-next-ring', 'aria-hidden': 'true' }, h('i'));
  const go = (fn: () => void) => { if (!card.live()) return; remove(); o.leave(); fn(); };
  const title = h('b', { dir: 'auto' }, t('nextUpTitle', { name: n.label }));
  const keep = [title, auto ? count : h('small', null, t('nextUpManual')),
    auto ? h('button', { type: 'button', class: 'btn primary small kt-next-play', onclick: () => go(() => void playNext(n)) }, ring, icon('play'), t('nextUpPlay'))
      : h('button', { type: 'button', class: 'btn primary small kt-next-choose', onclick: () => go(() => n.w.list()) }, icon('list'), t('epChoose')),
    h('button', { type: 'button', class: 'btn tonal small kt-next-cancel', onclick: () => remove() }, t('cancel'))];
  text.append(keep[0], keep[1]); acts.append(keep[2], keep[3]);
  const paint = () => { count.textContent = t('nextUpIn', { n: localDigits(left) }); (ring.firstChild as HTMLElement).style.width = `${Math.round(((COUNTDOWN_S - left) / COUNTDOWN_S) * 100)}%`; };
  const countdown = () => { paint(); timer = window.setInterval(() => { if (!card.live()) { remove(); return; } if (stopped || !o.running()) return; left--; paint(); if (left <= 0) go(() => { o.onAuto?.(); void playNext(n, true); }); }, 1000); };
  if (auto && o.ask?.()) {
    // «Still watching?»: the countdown waits for an answer; none within a minute → the card goes (the normal end).
    let wait = 60; const line = h('small', { 'aria-live': 'polite' }, t('stillWatchingBody', { n: localDigits(wait) }));
    el.classList.add('ask'); text.replaceChildren(h('b', null, t('stillWatchingTitle')), line);
    const answer = (stay: boolean) => { window.clearInterval(timer); o.onAnswer?.(stay); if (!stay) { remove(); return; } el.classList.remove('ask'); text.replaceChildren(keep[0], keep[1]); acts.replaceChildren(keep[2], keep[3]); countdown(); };
    acts.replaceChildren(h('button', { type: 'button', class: 'btn primary small kt-still-yes', onclick: () => answer(true) }, t('stillWatchingYes')), h('button', { type: 'button', class: 'btn tonal small kt-still-no', onclick: () => answer(false) }, t('stillWatchingNo')));
    timer = window.setInterval(() => { if (!card.live()) { remove(); return; } wait--; line.textContent = t('stillWatchingBody', { n: localDigits(wait) }); if (wait <= 0) answer(false); }, 1000);
  } else if (auto) countdown();
  const stop = () => { if (!auto || stopped || !card.live() || el.classList.contains('ask')) return; stopped = true; el.classList.add('stopped'); count.hidden = true; };
  return { el, auto, remove, live: card.live, stop };
}
