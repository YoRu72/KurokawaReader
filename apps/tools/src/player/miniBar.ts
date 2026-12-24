// (C26, REX Player's mini player) The video goes on while the app is browsed: Back while it plays (Player › «Back keeps
// it playing in a mini bar») or the tools' «Mini player» hides the player — its picture decoding off — and this bar
// sits over the app, above the tab bar: the cover or a frame, the title, previous · play/pause · next, close; a tap on
// the picture or the title brings the player back. Loaded only when first used. The buttons stay left to right in
// Arabic, as every player control (the words follow their own direction).
import { bottomBarTop } from '../ui/bottomBar';
import { h, icon, iconButton } from '../ui/dom';
import { t } from '../i18n';

export interface MiniHost {
  title: string; sub: string; art: string; video: HTMLVideoElement;
  prev?: () => void; next?: () => void; toggle(): void; open(): void; close(): void;
  /** A computer: the bar under the video itself, small in the window's corner — no picture of its own. */ corner?: boolean;
  /** A frame of the video when there is no cover (once, after it shows). */
  frame?(): Promise<string | null>;
}
const OWN: Record<string, string> = { skipPrev: '<path d="M6 5v14"/><path d="M19 5 9 12l10 7z"/>', skipNext: '<path d="M18 5v14"/><path d="M5 5l10 7-10 7z"/>' };
const own = (name: string, label: string, run: () => void): HTMLButtonElement => { const b = iconButton(name, label, (e) => { e.stopPropagation(); run(); }); b.querySelector('svg')!.innerHTML = OWN[name]; return b; };

export function miniBar(m: MiniHost): { remove(): void } {
  const v = m.video;
  const pic = h('div', { class: 'kt-mini-art', 'aria-hidden': 'true' }, m.art ? h('img', { src: m.art, alt: '' }) : icon('film'));
  const play = iconButton(v.paused ? 'play' : 'pause', v.paused ? t('play') : t('pause'), (e) => { e.stopPropagation(); m.toggle(); });
  const fill = h('i', { class: 'kt-mini-fill' });
  const bar = h('div', { class: `kt-minibar${m.corner ? ' corner' : ''}`, role: 'region', 'aria-label': t('mpMini'), dir: 'ltr' },
    h('div', { class: 'kt-mini-line', 'aria-hidden': 'true' }, fill),
    h('button', { type: 'button', class: 'kt-mini-open', 'aria-label': t('mpMiniBack'), onclick: () => m.open() }, m.corner ? null : pic,
      h('span', { class: 'kt-mini-text' }, h('b', { dir: 'auto' }, m.title), m.sub ? h('small', { dir: 'auto' }, m.sub) : null)),
    h('div', { class: 'kt-mini-btns' }, m.prev ? own('skipPrev', t('previous'), m.prev) : null, play, m.next ? own('skipNext', t('next'), m.next) : null,
      m.corner ? iconButton('fullscreen', t('mpMiniBack'), (e) => { e.stopPropagation(); m.open(); }) : null,
      iconButton('close', t('mpMiniClose'), (e) => { e.stopPropagation(); m.close(); })));
  // (Above the phone's tab bar, its height measured; a computer's bar beside the rail.)
  const place = () => bar.style.setProperty('--mini-bottom', `${Math.round(window.innerHeight - bottomBarTop())}px`);
  const state = () => { const p = v.paused; play.setAttribute('aria-label', p ? t('play') : t('pause')); play.title = p ? t('play') : t('pause'); play.dataset.icon = p ? 'play' : 'pause'; play.querySelector('svg')?.replaceWith(icon(p ? 'play' : 'pause')); };
  const time = () => { const d = v.duration; fill.style.width = `${isFinite(d) && d > 0 ? Math.min(100, (v.currentTime / d) * 100) : 0}%`; };
  const evs: [string, () => void][] = [['play', state], ['pause', state], ['timeupdate', time], ['durationchange', time]];
  for (const [e, f] of evs) v.addEventListener(e, f);
  window.addEventListener('resize', place); document.documentElement.classList.add('kt-minibar-on');
  document.body.append(bar); place(); state(); time();
  if (!m.corner && !m.art && m.frame) void m.frame().then((d) => { if (d && bar.isConnected) pic.replaceChildren(h('img', { src: d, alt: '' })); }).catch(() => undefined);
  return { remove: () => { for (const [e, f] of evs) v.removeEventListener(e, f); window.removeEventListener('resize', place); bar.remove(); document.documentElement.classList.remove('kt-minibar-on'); } };
}
