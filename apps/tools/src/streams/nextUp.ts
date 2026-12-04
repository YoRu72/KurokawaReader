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
/** The card, put into the player. `running` says whether the countdown may go on (the video playing, or ended);
 *  `leave` closes the player before the next one starts (or the list opens). `ask`: «Still watching?» first
 *  (src/player/nextRules.ts), answered within a minute or the card goes; `onAuto`: the countdown ran out. */
/** How far a finger takes the card before it is put away (px). */
export const SWIPE_PX = 60;
export function nextCard(host: HTMLElement, n: NextUp, o: { running: () => boolean; leave: () => void; prefs?: PickPrefs; ask?: () => boolean; onAuto?: () => void; onAnswer?: (stay: boolean) => void }): NextCard {
  const p = o.prefs ?? pickPrefs();
  const auto = autoNext(p, { parentId: n.w.parentId, key: lastLinkKey(n.w.type, n.w.videoId, n.w.parentId, n.w.season, n.w.episode), ready: !!n.ready });
  let left = COUNTDOWN_S; let gone = false; let timer = 0; let stopped = false;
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
  function remove() { if (gone) return; gone = true; window.clearInterval(timer); window.removeEventListener('keydown', onEsc, true); el.remove(); }
  // (P15: put away without a choice — Esc on a computer (before the player's own Esc, which would close it), a swipe
  // down or sideways on a phone past 60 px (it follows the finger, and comes back when let go short). Its buttons stay
  // the buttons: a drag starts only off them.)
  const onEsc = (e: KeyboardEvent) => { if (e.key !== 'Escape' || gone || document.querySelector('.sheet')) return; e.preventDefault(); e.stopImmediatePropagation(); remove(); };
  window.addEventListener('keydown', onEsc, true);
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || (e.target as Element).closest('button')) return;
    const x0 = e.clientX, y0 = e.clientY; let dx = 0, dy = 0; try { el.setPointerCapture(e.pointerId); } catch { /* a pointer the page made */ } el.classList.add('dragging');
    const mv = (ev: PointerEvent) => { dx = ev.clientX - x0; dy = Math.max(0, ev.clientY - y0); const side = Math.abs(dx) > dy; el.style.transform = side ? `translateX(${dx}px)` : `translateY(${dy}px)`; el.style.opacity = String(Math.max(0.3, 1 - Math.max(Math.abs(side ? dx : dy)) / 200)); };
    const up = (ev: Event) => {
      el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); el.classList.remove('dragging');
      const away = ev.type === 'pointerup' && (dy > SWIPE_PX || Math.abs(dx) > SWIPE_PX);
      if (!away) { el.style.transform = ''; el.style.opacity = ''; return; }
      el.style.transform = Math.abs(dx) > dy ? `translateX(${Math.sign(dx) * 120}%)` : 'translateY(120%)'; el.style.opacity = '0'; el.classList.add('leaving');
      window.setTimeout(remove, 180);
    };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  });
  const countdown = () => { paint(); timer = window.setInterval(() => { if (gone || !el.isConnected) { remove(); return; } if (stopped || !o.running()) return; left--; paint(); if (left <= 0) go(() => { o.onAuto?.(); void playNext(n, true); }); }, 1000); };
  host.append(el);
  if (auto && o.ask?.()) {
    // «Still watching?»: the countdown waits for an answer; none within a minute → the card goes (the normal end).
    const body = el.firstChild as HTMLElement; const acts = el.lastChild as HTMLElement; const keep = [...body.childNodes, ...acts.childNodes];
    let wait = 60; const line = h('small', { 'aria-live': 'polite' }, t('stillWatchingBody', { n: localDigits(wait) }));
    el.classList.add('ask'); body.replaceChildren(h('b', null, t('stillWatchingTitle')), line);
    const answer = (stay: boolean) => { window.clearInterval(timer); o.onAnswer?.(stay); if (!stay) { remove(); return; } el.classList.remove('ask'); body.replaceChildren(...keep.slice(0, 2)); acts.replaceChildren(...keep.slice(2)); countdown(); };
    acts.replaceChildren(h('button', { type: 'button', class: 'btn primary small kt-still-yes', onclick: () => answer(true) }, t('stillWatchingYes')), h('button', { type: 'button', class: 'btn tonal small kt-still-no', onclick: () => answer(false) }, t('stillWatchingNo')));
    timer = window.setInterval(() => { if (gone || !el.isConnected) { remove(); return; } wait--; line.textContent = t('stillWatchingBody', { n: localDigits(wait) }); if (wait <= 0) answer(false); }, 1000);
  } else if (auto) countdown();
  const stop = () => { if (!auto || stopped || gone || el.classList.contains('ask')) return; stopped = true; el.classList.add('stopped'); count.hidden = true; };
  return { el, auto, remove, live: () => !gone, stop };
}
