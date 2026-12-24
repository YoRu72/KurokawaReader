// Parental controls of a profile (Settings → Library → a profile's Edit → Parental controls): a parent PIN, the places
// of the bar hidden until it is entered, a daily limit of watching and of reading manga; the page shown at a locked
// place; the lock once the day's time is used up (attachCurfew: the player's own hook, attachTime: any reader's).
import { pushLayer } from '../ui/backstack';
import { h, icon, openSheet, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { getSettings } from '../settings';
import { navPlacesAll } from '../ui/navPlaces';
import * as P from '../library/profiles';
import * as Pa from '../library/parental';
import { back } from '../router';
import { hasManga } from '../anime/mangaIn';

const nameOf = (p: P.Profile): string => p.name || t('profileN', { n: localDigits(P.profiles().indexOf(p) + 1 || 1) });
const pad = (p: P.Profile, mode: 'check' | 'set', title?: string) => import('./profilesUi').then((m) => m.pinPad(p, mode, mode === 'check' ? { check: (pin) => Pa.checkParentPin(p.id, pin), wait: () => Pa.waitFor(p.id), title: title ?? t('parentPinEnter') } : { title: title ?? t('parentPinNew') }));
/** The parent PIN asked (none asked when parental controls are off, or already entered in this run). */
async function askParent(p: P.Profile): Promise<boolean> { if (!Pa.ruleOf(p.id) || Pa.isOpen(p.id)) return true; return !!(await pad(p, 'check')); }
const sw = (on: boolean, label: string, change: (on: boolean) => void, cls = '') => { const i = h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: () => change(i.checked) }) as HTMLInputElement; return h('label', { class: `row par-row ${cls}` }, h('span', { class: 'grow' }, label), h('span', { class: 'switch' }, i, h('i'))); };

export async function parentalSheet(id: string, changed?: () => void): Promise<void> {
  const p = P.profileOf(id); if (!p || !(await askParent(p))) return;
  const sh = openSheet(t('parentalTitle'), t('close'), { stack: true }); sh.el.classList.add('parental-sheet', 'p12-solid');
  const draw = () => {
    const r = Pa.ruleOf(id);
    if (!r) {
      sh.body.replaceChildren(h('div', { class: 'par-intro' }, h('span', { class: 'par-ic' }, icon('shield')), h('p', null, t('parentalIntro', { name: `⁨${nameOf(p)}⁩` }))));
      sh.actions.replaceChildren(h('button', { type: 'button', class: 'btn primary par-on', onclick: async () => { const pin = await pad(p, 'set'); if (!pin) return; await Pa.setParentPin(id, pin); Pa.open(id); toast(t('parentalOnToast')); draw(); changed?.(); } }, icon('lock'), t('parentalTurnOn')));
      return;
    }
    const tabs = new Set(r.tabs ?? []); const places = navPlacesAll(getSettings()).filter(([pid]) => pid !== 'settings');
    const left = Pa.minutesLeft(id); const used = Math.round(Pa.curfewOf(id).seconds / 60);
    sh.body.replaceChildren(
      h('h4', { class: 'par-h' }, t('parentalPlaces')), h('p', { class: 'hint' }, t('parentalPlacesHint')),
      ...places.map(([pid, , key]) => sw(tabs.has(pid), t(key as 'navTv'), (on) => { if (on) tabs.add(pid); else tabs.delete(pid); Pa.setTabs(id, [...tabs]); changed?.(); }, `par-place-${pid}`)),
      h('h4', { class: 'par-h' }, t('parentalLimit')), h('p', { class: 'hint' }, t(hasManga() ? 'parentalLimitRead' : 'parentalLimitHint')),
      h('div', { class: 'chip-row wrap par-limits' }, ...Pa.LIMITS.map((m) => h('button', { type: 'button', class: 'chip' + ((r.limit ?? 0) === m ? ' on' : ''), 'aria-pressed': String((r.limit ?? 0) === m), dataset: { min: String(m) }, onclick: () => { Pa.setLimit(id, m); draw(); changed?.(); } }, m ? t('parentalMinutes', { n: localDigits(m) }) : t('parentalNoLimit')))),
      ...(r.limit ? [h('p', { class: 'src par-today' }, t('parentalToday', { used: localDigits(used), left: left === null ? '–' : localDigits(left) }))] : []),
      h('div', { class: 'row-actions wrap par-actions' },
        h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { const pin = await pad(p, 'set'); if (!pin) return; await Pa.setParentPin(id, pin); toast(t('profilePinSaved')); } }, icon('key'), t('parentPinChange')),
        id === P.activeId() ? (Pa.isOpen(id) ? h('button', { type: 'button', class: 'btn tonal small par-lock', onclick: () => { Pa.lock(); sh.close(); location.reload(); } }, icon('lock'), t('parentalLockNow')) : null) : null,
        h('button', { type: 'button', class: 'btn text small par-off', onclick: () => { Pa.turnOff(id); toast(t('parentalOffToast')); draw(); changed?.(); } }, t('parentalTurnOff'))));
    sh.actions.replaceChildren(h('button', { type: 'button', class: 'btn primary', onclick: () => { sh.close(); if (id === P.activeId()) location.reload(); } }, t('done')));
  };
  draw();
}

/** The page at a place the profile has locked: the parent PIN opens it (and every locked place) for this run. */
export function lockedView(dest: string): HTMLElement & { dispose?: () => void } {
  const p = P.activeProfile(); const place = navPlacesAll(getSettings()).find(([id]) => id === dest);
  return h('div', { class: 'view par-locked-view' }, h('header', { class: 'topbar' }, h('div', { class: 'title' }, h('span', null, place ? t(place[2] as 'navTv') : t('parentalTitle')))),
    h('div', { class: 'body' }, h('div', { class: 'empty par-locked' }, h('div', { class: 'glyph' }, icon('lock')), h('h2', null, t('parentalLockedTitle')), h('p', null, t('parentalLockedText', { name: `⁨${nameOf(p)}⁩` })),
      h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn primary par-unlock', onclick: async () => { if (!(await pad(p, 'check'))) return; Pa.open(p.id); location.reload(); } }, icon('key'), t('parentPinEnterBtn')),
        h('button', { type: 'button', class: 'btn tonal', onclick: () => back('/') }, t('back')))))) as HTMLElement & { dispose?: () => void };
}

/** The lock over everything once today's time is used up: the parent PIN gives the rest of the day; another profile can be chosen. */
export function curfewLock(): void {
  if (document.querySelector('.curfew-lock')) return; const p = P.activeProfile();
  const el = h('div', { class: 'curfew-lock', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': t('curfewTitle') },
    h('div', { class: 'curfew-box' }, h('span', { class: 'curfew-ic' }, icon('timer')), h('h2', null, t('curfewTitle')), h('p', null, t('curfewText', { name: `⁨${nameOf(p)}⁩` })),
      h('div', { class: 'row-actions wrap' },
        h('button', { type: 'button', class: 'btn primary curfew-pin', onclick: async () => { if (!(await pad(p, 'check'))) return; Pa.unlockToday(p.id); close(); toast(t('curfewUnlocked')); } }, icon('key'), t('parentPinEnterBtn')),
        P.profiles().length > 1 ? h('button', { type: 'button', class: 'btn tonal', onclick: () => void import('./profilesUi').then((m) => m.chooser()) }, icon('swap'), t('profileSwitch')) : null,
        h('button', { type: 'button', class: 'btn text curfew-ok', onclick: () => close() }, t('close')))));
  const unLayer = pushLayer({ kind: 'overlay', name: 'time is up', back: () => { close(); return true; }, on: () => el.isConnected });
  function close(): void { unLayer(); el.remove(); }
  document.body.append(el); requestAnimationFrame(() => el.querySelector<HTMLElement>('.curfew-pin')?.focus());
}

/** The player's hook: each second a video plays is counted; once the limit is reached the player closes and the lock shows. */
export const attachCurfew = (video: HTMLVideoElement, close: () => void): { close(): void } => attachTime(() => !video.paused && !video.ended, close);
/** The same for whatever else takes the day's time: `runs` says each second whether it does just now. */
export const attachTime = (runs: () => boolean, close: () => void): { close(): void } => ({ close: Pa.countTime(P.activeId(), runs, () => { close(); curfewLock(); }) });
