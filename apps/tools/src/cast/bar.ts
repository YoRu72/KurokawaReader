// The small bar over the app while a television plays: the cover, the show, its episode and the television's name; play or
// pause, the next one, stop; the place along its top edge. A tap on the rest opens the full controls. It looks and sits
// as the player's own mini bar (miniBar.ts, anime.css .kt-minibar).
import { h, iconButton } from '../ui/dom';
import { t } from '../i18n';
import { current, goNext, onCast, retry, stateLine, stop, toggle } from './run';
import { cover, nextButton, playButton, styles } from './parts';

let bar: HTMLElement | null = null;
export function castBar(): void {
  if (bar || !current()) return; styles();
  const fill = h('i', { class: 'kt-mini-fill' }); const title = h('b', { dir: 'auto' }); const line = h('small', { dir: 'auto', role: 'status' }); const pic = h('span', { class: 'kt-cast-pic' });
  const play = playButton(toggle); const next = nextButton(goNext); const again = iconButton('refresh', t('retry'), retry);
  const open = h('button', { type: 'button', class: 'kt-mini-open', onclick: () => void import('./controls').then((m) => m.castControls()) }, pic, h('span', { class: 'kt-mini-text' }, title, line));
  const el = bar = h('div', { class: 'kt-minibar kt-castbar', role: 'region', 'aria-label': t('tvcRow'), dir: 'ltr' },
    h('div', { class: 'kt-mini-line', 'aria-hidden': 'true' }, fill), open, h('div', { class: 'kt-mini-btns' }, again, play.el, next, iconButton('stop', t('tvcStop'), stop)));
  const place = () => { const nav = document.querySelector<HTMLElement>('.bottom-nav'); const r = nav?.getBoundingClientRect(); el.style.setProperty('--mini-bottom', `${r && r.height && getComputedStyle(nav!).display !== 'none' ? Math.round(window.innerHeight - r.top) : 0}px`); };
  const time = () => { const v = current()?.video; fill.style.width = `${v && v.duration > 0 ? Math.min(100, (v.currentTime / v.duration) * 100) : 0}%`; };
  let of: unknown = null;
  const paint = () => {
    const c = current(); if (!c) { off(); window.clearInterval(tick); window.removeEventListener('resize', place); el.remove(); bar = null; document.documentElement.classList.remove('kt-minibar-on'); return; }
    if (of !== c) { of = c; pic.replaceChildren(cover(c, 'kt-mini-art')); title.textContent = c.title; }
    const s = stateLine(c); if (line.textContent !== s) line.textContent = s; open.setAttribute('aria-label', `${c.title}. ${s}`);
    const bad = c.phase === 'error'; el.classList.toggle('bad', bad); again.hidden = !bad; play.el.hidden = bad || c.phase === 'over'; next.hidden = bad || !c.next || c.going; play.set(c); time();
  };
  const off = onCast(paint); const tick = window.setInterval(time, 1000);
  window.addEventListener('resize', place); document.documentElement.classList.add('kt-minibar-on'); document.body.append(el); place(); paint();
}
