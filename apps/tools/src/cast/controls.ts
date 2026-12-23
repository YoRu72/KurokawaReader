// What the television plays, in full: the place on a bar, ten seconds back and forward, play or pause, the next one, its
// volume, the subtitle shown, «Watch here» and stop. When something went wrong, why, and what can be done about it.
import { h, icon, openSheet, pickButton, throttle } from '../ui/dom';
import { t, getLang } from '../i18n';
import { langLabel } from '../player/langPrefs';
import { fmtTime } from '../player/source';
import { fmt, valueSlider } from '../ui/valueSlider';
import { STEP, current, errorLine, goNext, here, onCast, retry, seekTo, stateLine, stop, subTo, toggle, volumeTo, type Cast } from './run';
import { cover, nextButton, playButton, styles } from './parts';

export function castControls(): void {
  const c0 = current(); if (!c0) return; styles();
  const sh = openSheet(t('tvcRow'), t('close'), { onClose: () => { off(); window.clearInterval(tick); } }); sh.el.classList.add('kt-cast-sheet');
  const head = h('div', { class: 'kt-cast-head' }); const line = h('small', { class: 'src', dir: 'auto', role: 'status' });
  // ---- the place
  const at = h('span', { class: 'kt-cast-t' }); const end = h('span', { class: 'kt-cast-t' }); let held = false;
  const seek = h('input', { type: 'range', min: '0', max: '1000', step: '1', value: '0', 'aria-label': t('seekBar') }) as HTMLInputElement;
  const drag = () => { const d = current()?.video.duration ?? 0; const s = (Number(seek.value) / 1000) * (d > 0 ? d : 0); at.textContent = fmtTime(s); seek.setAttribute('aria-valuetext', fmtTime(s)); return s; };
  seek.addEventListener('input', () => { held = true; drag(); }); seek.addEventListener('change', () => { const s = drag(); held = false; seekTo(s); });
  const time = () => {
    const v = current()?.video; if (!v || held) return; const d = v.duration > 0 ? v.duration : 0;
    seek.value = String(d ? Math.round((v.currentTime / d) * 1000) : 0); at.textContent = fmtTime(v.currentTime); end.textContent = d ? fmtTime(d) : '–:––'; seek.setAttribute('aria-valuetext', at.textContent);
  };
  // ---- the buttons
  const jump = (by: number, name: string, word: string) => h('button', { type: 'button', class: 'icon-btn kt-cast-jump', 'aria-label': word, title: word, onclick: () => { const v = current()?.video; if (v) { seekTo(Math.max(0, v.currentTime + by)); time(); } } }, icon(name));
  const play = playButton(toggle); play.el.classList.add('kt-cast-play'); const next = nextButton(goNext); const back = jump(-STEP, 'rewind', t('pbBack')); const fwd = jump(STEP, 'fastForward', t('pbForward'));
  const gap = h('span', { class: 'kt-cast-gap' });
  const deck = h('div', { class: 'kt-cast-deck', dir: 'ltr' }, h('div', { class: 'kt-cast-seek' }, seek, h('div', { class: 'kt-cast-times' }, at, end)), h('div', { class: 'kt-cast-btns' }, gap, back, play.el, fwd, next));
  // ---- its volume, the subtitle
  const send = throttle((x: number) => volumeTo(x), 300);
  const vol = valueSlider({ label: t('volume'), min: 0, max: 100, step: 1, value: Math.round((c0.volume ?? 0) * 100), format: fmt.pct, onInput: (v) => { volHeld = Date.now(); send(v / 100); }, onChange: (v) => volumeTo(v / 100) }); let volHeld = 0;
  const subs = h('div', { class: 'field kt-cast-subs' });
  const msg = h('p', { class: 'kt-cast-msg', role: 'alert' });
  const againB = h('button', { type: 'button', class: 'btn primary', onclick: retry }, icon('refresh'), t('retry'));
  const hereB = h('button', { type: 'button', class: 'btn tonal', onclick: () => { sh.close(); here(); } }, icon('play'), t('tvcHere'));
  const stopB = h('button', { type: 'button', class: 'btn tonal', onclick: () => { sh.close(); stop(); } }, icon('stop'), t('tvcStop'));
  sh.body.append(head, msg, deck, vol.el, subs); sh.actions.append(againB, hereB, stopB);
  let of: Cast | null = null; let subsFor: unknown = null; let pick: { setValue(v: string): void } | null = null;
  const subName = (s: { name: string; lang: string }, i: number) => { const l = s.lang ? langLabel(s.lang, getLang()).name : ''; return [l, s.name && s.name.toLowerCase() !== l.toLowerCase() ? `⁨${s.name}⁩` : ''].filter(Boolean).join(' · ') || `#${i + 1}`; };
  const paint = () => {
    const c = current(); if (!c) { sh.close(); return; }
    if (of !== c) { of = c; head.replaceChildren(cover(c, 'kt-cast-art'), h('div', { class: 'kt-cast-words' }, h('b', { dir: 'auto' }, c.title), line)); }
    if (subsFor !== c.subs) {
      subsFor = c.subs; const b = c.subs.length ? pickButton(t('kindSubs'), [['-1', t('capNoSubs')], ...c.subs.map((s, i): [string, string] => [String(i), subName(s, i)])], String(c.sub), (v) => subTo(Number(v)), t('close')) : null; pick = b;
      subs.replaceChildren(...(b ? [h('span', null, t('kindSubs')), b] : []));
    } else pick?.setValue(String(c.sub));
    const bad = c.phase === 'error'; const on = c.phase === 'on'; line.textContent = bad ? c.line : stateLine(c); msg.textContent = bad ? errorLine(c) : ''; msg.hidden = !bad;
    deck.hidden = bad; vol.el.hidden = bad || c.volume === null; subs.hidden = bad || !c.subs.length; againB.hidden = !bad; seek.disabled = back.disabled = fwd.disabled = !on || !(c.video.duration > 0);
    next.hidden = !c.next; gap.hidden = !c.next; next.disabled = c.going; hereB.classList.toggle('primary', c.phase === 'over'); play.set(c);
    if (c.volume !== null && Date.now() - volHeld > 2500) vol.set(Math.round(c.volume * 100)); time();
  };
  const off = onCast(paint); const tick = window.setInterval(time, 1000); paint();
}
