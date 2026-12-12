// Capture — the one card a save of pictures shows: «Saving 3 of 12…» with a thin line, then «Saved 12 images» and
// where (on a computer, «Open folder»), or «Couldn't save 2 images» and why. The app's snackbar, never two of it: a
// new save updates the same card. Gone by itself (not while the pointer or the focus is on it); said to a screen
// reader once at the start and once at the end, not at every step.
import { h, icon, placeToast } from '../ui/dom';
import { t, getLang, arCount, countItems, countLabel } from '../i18n';
import type { SaveReport } from './ops';

const DONE_MS = 3000, ERROR_MS = 6000;
const isPc = () => document.documentElement.classList.contains('pc');
/** Saved files that are pictures (stills, grids, GIFs) — not a clip or a video. */
export const allImages = (paths: string[]): boolean => paths.every((p) => !/\.(mp4|webm|mkv|mov|m4v)$/i.test(p));
/** «3 images» each language's way (Arabic by its grammar, after «حفظ»: genitive; CJK with their counters). */
export function countSaved(n: number, img: boolean): string {
  const lang = getLang();
  if (lang === 'ar') return arCount(n, img ? { one: 'صورة واحدة', two: 'صورتين', few: 'صور', many: 'صورةً', hundred: 'صورةٍ' } : { one: 'عنصر واحد', two: 'عنصرين', few: 'عناصر', many: 'عنصرًا', hundred: 'عنصرٍ' });
  if (!img) return countItems(n);
  const cjk = ({ ja: '{n}枚の画像', zh: '{n} 张图片', ko: '이미지 {n}개' } as Record<string, string>)[lang];
  return cjk ? cjk.replace('{n}', String(n)) : `${n} ${n === 1 ? 'image' : 'images'}`;
}
const iso = (s: string) => `⁨${s}⁩`;

let card: HTMLElement | null = null; let timer = 0; let held = false; let ending = 0;
function hide(): void { clearTimeout(timer); card?.remove(); }
function arm(): void { clearTimeout(timer); if (ending && !held) timer = window.setTimeout(hide, ending); }

/** The card, made once and reused while it is in the page; another snackbar left as it is. */
function ensure(): HTMLElement {
  if (card?.isConnected) return card;
  if (!card) {
    card = h('div', { class: 'toast cap-save-card', 'data-state': 'saving' },
      h('span', { class: 'cap-sc-ic', 'aria-hidden': 'true' }),
      h('span', { class: 'grow' }, h('span', { class: 'cap-sc-msg', dir: 'auto' }), h('small', { class: 'cap-sc-sub', dir: 'auto' })),
      h('span', { class: 'cap-sc-act' }),
      h('span', { class: 'cap-sc-bar', 'aria-hidden': 'true' }, h('i')),
      h('span', { class: 'cap-sc-live', role: 'status', 'aria-live': 'polite' }));
    const c = card; const on = () => { held = true; clearTimeout(timer); }; const off = () => { held = c.matches(':hover') || c.contains(document.activeElement); arm(); };
    c.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') on(); }); c.addEventListener('pointerleave', () => { held = false; arm(); });
    c.addEventListener('focusin', on); c.addEventListener('focusout', () => setTimeout(off));
  }
  held = false; placeToast(card); document.body.appendChild(card); return card;
}
const part = (sel: string) => card!.querySelector<HTMLElement>(sel)!;
function paint(state: 'saving' | 'done' | 'error', msg: string, sub: string, action?: { label: string; icon: string; run: () => void }): void {
  const c = ensure(); c.dataset.state = state; c.classList.toggle('error', state === 'error'); c.classList.toggle('with-action', !!action);
  part('.cap-sc-ic').replaceChildren(icon(state === 'saving' ? 'download' : state === 'error' ? 'alert' : 'check'));
  part('.cap-sc-msg').textContent = msg; const s = part('.cap-sc-sub'); s.textContent = sub; s.hidden = !sub;
  part('.cap-sc-act').replaceChildren(...(action ? [h('button', { type: 'button', class: 'toast-act', onclick: () => { hide(); action.run(); } }, icon(action.icon), h('span', null, action.label))] : []));
}
const say = (s: string) => { part('.cap-sc-live').textContent = s; };

/** A save under way: `done` of `total` copied (one picture: «Saving…» alone, no line). */
export function saving(done: number, total: number): void {
  const fresh = !card?.isConnected || card.dataset.state !== 'saving'; ending = 0; clearTimeout(timer);
  const many = total > 1; paint('saving', many ? t('capCardSaving', { i: Math.min(total, done + 1), n: total }) : t('capCardSavingOne'), '');
  const bar = part('.cap-sc-bar'); bar.hidden = !many; (bar.firstElementChild as HTMLElement).style.inlineSize = `${total ? Math.round((done / total) * 100) : 0}%`;
  if (fresh) say(t('capCardSavingOne'));
}
/** The save's end said: what is really in the folder, or what was not and why (the plain reason; the save log a tap away). */
export function finished(r: SaveReport, img: boolean, why: (w: string) => string): void {
  if (r.kind === 'none' || r.kind === 'zip') { hide(); return; }
  let msg: string, sub = '', action: Parameters<typeof paint>[3]; const err = r.failed.length > 0;
  if (!r.saved && !err) { if (!r.skipped) { hide(); return; } msg = t('capSaveAlready', { n: countLabel(r.skipped) }); sub = r.where ? t('capCardIn', { where: iso(r.where) }) : ''; }
  else if (!err) { msg = t('capCardSaved', { n: countSaved(r.saved, img) }); sub = r.where ? t('capCardIn', { where: iso(r.where) }) : '';
    if (isPc() && r.dir) { const dir = r.dir; action = { label: t('openFolder'), icon: 'folder', run: () => void import('./io').then((m) => m.captureIO().open(dir)).catch(() => undefined) }; } }
  else { const fail = t('capCardFailed', { n: countSaved(r.failed.length, img) }); msg = r.saved ? `${t('capCardSaved', { n: countSaved(r.saved, img) })} · ${fail}` : fail; sub = why(r.failed[0].why);
    action = { label: t('details'), icon: 'info', run: () => void import('./savelog').then((m) => m.openSaveLog()) }; }
  paint(err ? 'error' : 'done', msg, sub, action); part('.cap-sc-bar').hidden = true;
  say(sub ? `${msg} — ${sub}` : msg); ending = err ? ERROR_MS : DONE_MS; arm();
}
/** Taken away at once (a save that stopped before it said anything). */
export function dismiss(): void { if (card?.dataset.state === 'saving') hide(); }
