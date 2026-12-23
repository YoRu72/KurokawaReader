// «Checking for what is new» (Settings → App updates): everything the clock (check/clock.ts) looks for by itself, each with
// how often, how it went the last time, when the next one is or what it waits for, and a button to look now or to stop.
// Loaded when it is opened.
import css from '../styles/checks.css' with { type: 'text' };
import { checkNow, onChecks, states, stop, type CheckId, type CheckState, type Waits } from '../check/clock';
import { dateLocale, localDigits, t } from '../i18n';
import type { Strings } from '../i18n/en';
import { getSettings } from '../settings';
import { h, icon, iconButton, openSheet } from '../ui/dom';

type Key = keyof Strings;
const NAME: Partial<Record<CheckId, [Key, string]>> = { manga: ['ckManga', 'book'], episodes: ['neTitle', 'tv'], lists: ['ckLists', 'list'], live: ['ckLive', 'puzzle'], app: ['updates', 'apps'] };
const WAITS: Record<Waits, Key> = { offline: 'ckWaitsNet', free: 'ckWaitsFree', wifi: 'ckWaitsWifi', charging: 'ckWaitsCharge', battery: 'ckWaitsBattery' };
const HOUR = 36e5, DAY = 864e5;
/** «in 3 hours», «5 minutes ago». */
export function near(at: number, now = Date.now()): string {
  const d = at - now, a = Math.abs(d); const [n, u]: [number, Intl.RelativeTimeFormatUnit] = a < 6e4 ? [d < 0 ? 0 : 1, d < 0 ? 'second' : 'minute'] : a < HOUR ? [Math.round(d / 6e4), 'minute'] : a < 2 * DAY ? [Math.round(d / HOUR), 'hour'] : [Math.round(d / DAY), 'day']; return new Intl.RelativeTimeFormat(dateLocale(), { numeric: 'auto' }).format(n, u);
}
const often = (ms: number): string => { const n = Math.max(1, Math.round(ms / HOUR)); return !ms ? t('mlEveryHand') : n % 24 === 0 ? (n === 24 ? t('mlDay1') : n === 48 ? t('mlDays2') : n === 168 ? t('mlWeek1') : t(n / 24 > 10 ? 'mlDays' : 'mlDaysFew', { n: localDigits(n / 24) })) : n === 1 ? t('ckHour1') : t(n > 10 ? 'mlHours' : 'mlHoursFew', { n: localDigits(n) }); };
/** What stands in the second line: one thing, the one that matters now. */
export function sayOf(s: CheckState, now = Date.now()): string {
  if (s.running) return t('checking'); if (s.waits) return t(WAITS[s.waits]); const failed = s.how === 'failed' && s.why !== 'offline';
  return [failed ? t('ckFailed') : '', s.next !== undefined ? t('ckNext', { when: near(Math.max(s.next, now + 6e4), now) }) : ''].filter(Boolean).join(' · ');
}
/** (A kind that has nothing to look for — no show followed, nothing unsent — is not there; one switched off says so.) */
export const shown = (l: readonly CheckState[]): CheckState[] => l.filter((s) => NAME[s.id] && (s.every > 0 || s.running || s.id === 'app' || s.id === 'live'));

/** When anything is looked for at all: a page only while it is open, a computer's app from the tray too, a phone by itself
 *  now and then — and then whether it has, and what it cannot look for there. */
export async function whenSaid(): Promise<string> {
  const [{ out }, { notePrefs }] = await Promise.all([import('../notify/out'), import('../notify/notify')]), o = out().name; if (o === 'desk') return t('ntTray'); if (o !== 'android' || !notePrefs().closed) return t('mlUpdOpen');
  const s = await (await import('../notify/look')).lookState(); return [s.last ? t('ntBackLast', { when: near(s.last) }) : t('ntBackNever'), !s.manga && getSettings().addons.includes('manga') ? t('ntBackNoManga') : ''].filter(Boolean).join(' — ');
}
export function checksSheet(): void {
  if (!document.getElementById('kt-checks-css')) document.head.append(h('style', { id: 'kt-checks-css' }, css)); const sh = openSheet(t('ckTitle'), t('close'), { onClose: () => { off(); clearInterval(beat); } }); sh.el.classList.add('checks-sheet'); const list = h('ul', { class: 'ck-list', role: 'list' }); const when = h('p', { class: 'hint' }, t('mlUpdOpen')); sh.body.append(list, when); void whenSaid().then((x) => { when.textContent = x; }).catch(() => undefined);
  const row = (s: CheckState): HTMLElement => {
    const [key, ic] = NAME[s.id]!, name = t(key), last = s.good ?? s.ended, words = [h('b', null, name), h('small', null, [often(s.every), last ? t('mgdChecked', { ago: near(last) }) : t('mgdNeverChecked')].join(' · ')), h('small', { class: `ck-now${s.how === 'failed' && !s.running && !s.waits && s.why !== 'offline' ? ' bad' : ''}`, 'aria-live': 'polite' }, sayOf(s))];
    const own = s.id === 'manga'; const at = h(own ? 'button' : 'span', own ? { type: 'button', class: 'ck-open', onclick: () => { void import('./manga/librarySheets').then((m) => m.updateSettings()); } } : { class: 'ck-open' }, h('span', { class: 'ck-ic', 'aria-hidden': 'true' }, s.running ? h('span', { class: 'spinner' }) : icon(ic)), h('span', { class: 'grow' }, ...words), own ? icon('chevronRight') : null);
    return h('li', { class: 'ck-row', 'data-id': s.id }, at, iconButton(s.running ? 'close' : 'refresh', `${t(s.running ? 'mgdStop' : 'ckNow')}: ${name}`, () => { if (s.running) stop(s.id); else void checkNow(s.id); }));
  };
  let was = ''; const draw = (): void => { const l = shown(states()), now = JSON.stringify([l, Math.floor(Date.now() / 6e4)]); if (now === was) return; was = now; const on = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.ck-row')?.dataset.id, btn = document.activeElement?.classList.contains('icon-btn'); list.replaceChildren(...l.map(row)); if (on) list.querySelector<HTMLElement>(`[data-id="${on}"] ${btn ? '.icon-btn' : '.ck-open'}`)?.focus({ preventScroll: true }); };
  const off = onChecks(draw), beat = window.setInterval(draw, 30_000); draw();
}
