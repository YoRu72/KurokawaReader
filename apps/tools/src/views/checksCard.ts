// «Checking for what is new» (Settings → Updates and notifications): everything the clock (check/clock.ts) looks for by itself, each with
// how it went the last time, when the next one is or what it waits for, and a button to look now or to stop.
import { checkNow, onChecks, states, stop, type CheckId, type CheckState, type Waits } from '../check/clock';
import { dateLocale, localDigits, t } from '../i18n';
import type { Strings } from '../i18n/en';
import { getSettings } from '../settings';
import { h, icon, iconButton } from '../ui/dom';

type Key = keyof Strings;
const NAME: Partial<Record<CheckId, [Key]>> = { manga: ['ckManga'], episodes: ['neTitle'], lists: ['ckLists'], live: ['ckLive'], repos: ['ckRepos'], app: ['updates'], video: ['fvCheck'] };
const WAITS: Record<Waits, Key> = { offline: 'ckWaitsNet', free: 'ckWaitsFree', wifi: 'ckWaitsWifi', charging: 'ckWaitsCharge', battery: 'ckWaitsBattery', away: 'ckWaitsAway' };
const HOUR = 36e5, DAY = 864e5;
/** «in 3 hours», «5 minutes ago». */
export function near(at: number, now = Date.now()): string {
  const d = at - now, a = Math.abs(d); const [n, u]: [number, Intl.RelativeTimeFormatUnit] = a < 6e4 ? [d < 0 ? 0 : 1, d < 0 ? 'second' : 'minute'] : a < HOUR ? [Math.round(d / 6e4), 'minute'] : a < 2 * DAY ? [Math.round(d / HOUR), 'hour'] : [Math.round(d / DAY), 'day']; return new Intl.RelativeTimeFormat(dateLocale(), { numeric: 'auto' }).format(n, u);
}
/** What stands in the second line: one thing, the one that matters now. */
export function sayOf(s: CheckState, now = Date.now()): string {
  if (s.running) return t('checking'); if (s.waits) return t(WAITS[s.waits]); const failed = s.how === 'failed' && s.why !== 'offline';
  return [failed ? t('ckFailed') : '', s.next !== undefined ? t('ckNext', { when: near(Math.max(s.next, now + 6e4), now) }) : ''].filter(Boolean).join(' · ');
}
/** (A kind that has nothing to look for — no show followed, nothing unsent — is not there; one switched off says so.) */
export const shown = (l: readonly CheckState[]): CheckState[] => l.filter((s) => NAME[s.id] && (s.every > 0 || s.running || s.id === 'app' || s.id === 'live'));

/** Only the settings page has these rows: a page opened anew lets the clock of the one before go, also when that one was left before it was ever drawn. */
let before: (() => void) | null = null;
/** When anything is looked for at all: a page only while it is open, a computer's app from the tray too, a phone by itself
 *  now and then — and then whether it has, and what it cannot look for there. */
export async function whenSaid(): Promise<string> {
  const [{ out }, { notePrefs }] = await Promise.all([import('../notify/out'), import('../notify/notify')]), o = out().name; if (o === 'desk') return t('ntTray'); if (o !== 'android' || !notePrefs().closed) return t('mlUpdOpen');
  const s = await (await import('../notify/look')).lookState(); return [s.last ? t('ntBackLast', { when: near(s.last) }) : t('ntBackNever'), !s.manga && getSettings().addons.includes('manga') ? t('ntBackNoManga') : ''].filter(Boolean).join(' — ');
}
/** A row for each, as the settings have them; it follows what goes on for as long as it is on the page. `closed`: also
 *  what becomes of it while the app is closed (a phone says that at its switch). */
export function checkRows(closed = true): HTMLElement {
  const list = h('div', { class: 'ck-list' }), when = h('p', { class: 'hint ck-when' }, t('mlUpdOpen')), box = h('div', { class: 'ck-box' }, list, when); when.hidden = !closed; if (closed) void whenSaid().then((x) => { when.textContent = x; when.hidden = !x; }).catch(() => undefined);
  const row = (s: CheckState): HTMLElement => {
    const name = t(NAME[s.id]![0]), last = Math.max(s.good ?? 0, s.last ?? 0) || s.ended, bad = s.how === 'failed' && !s.running && !s.waits && s.why !== 'offline'; const words = s.running ? [t('checking')] : [s.every ? '' : t('mlEveryHand'), last ? t('mgdChecked', { ago: near(last) }) : t('mgdNeverChecked'), sayOf(s)].filter(Boolean);
    return h('div', { class: 'row ck-row', 'data-id': s.id }, h('span', null, name, h('small', { class: `src${bad ? ' bad' : ''}`, 'aria-live': 'polite' }, words.join(' · '))), h('span', { class: 'row-actions' },
      s.id === 'manga' ? iconButton('settings', `${t('settings')}: ${name}`, () => { void import('./manga/librarySheets').then((m) => m.updateSettings()); }) : null,
      h('button', { type: 'button', class: `icon-btn ck-go${s.running ? ' on' : ''}`, 'aria-label': `${t(s.running ? 'mgdStop' : 'ckNow')}: ${name}`, title: t(s.running ? 'mgdStop' : 'ckNow'), onclick: () => { if (s.running) stop(s.id); else void checkNow(s.id); } }, s.running ? h('span', { class: 'spinner', 'aria-hidden': 'true' }) : null, icon(s.running ? 'close' : 'refresh'))));
  };
  let was = '', seen = false; const draw = (): void => {
    if (box.isConnected) seen = true; else if (seen) { quit(); return; }
    const l = shown(states()), now = JSON.stringify([l, Math.floor(Date.now() / 6e4)]); if (now === was) return; was = now; const el = document.activeElement as HTMLElement | null, on = el?.closest<HTMLElement>('.ck-row')?.dataset.id, which = el?.classList.contains('ck-go') ? '.ck-go' : '.icon-btn'; list.replaceChildren(...l.map(row)); if (on) list.querySelector<HTMLElement>(`[data-id="${on}"] ${which}`)?.focus({ preventScroll: true });
  };
  const off = onChecks(draw), beat = window.setInterval(() => { if (box.isConnected) draw(); else quit(); }, 30_000), quit = (): void => { off(); clearInterval(beat); };
  before?.(); before = quit; draw(); return box;
}
