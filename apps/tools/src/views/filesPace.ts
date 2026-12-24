// What a file job's row says while it runs: how much of how much, how many files, how fast, how long it still takes —
// the engines put the last two in their progress events (Android's KtFileWork, a computer's transferpace.rs).
import { t, formatBytes, localDigits, getLang } from '../i18n';
import { joinMeta } from './filesNames';

export type PaceEvent = { done?: number; total?: number; files?: number; ofFiles?: number; name?: string; /** Bytes a second. */ speed?: number; /** Seconds. */ eta?: number };

const unit = (n: number, u: 'hour' | 'minute' | 'second'): string => localDigits(new Intl.NumberFormat(getLang() === 'ar' ? 'ar-u-nu-latn' : getLang(), { style: 'unit', unit: u, unitDisplay: 'short' }).format(n));
/** «40 sec», «3 min», «1 hr 20 min»: seconds by fives (a number that does not run), minutes rounded. */
export const timeLeft = (s: number): string => {
  if (s <= 10) return unit(Math.max(1, Math.round(s)), 'second'); if (s < 60) return unit(Math.min(55, Math.ceil(s / 5) * 5), 'second');
  const m = Math.round(s / 60); if (m < 60) return unit(m, 'minute');
  return unit(Math.floor(m / 60), 'hour') + (m % 60 ? ` ${unit(m % 60, 'minute')}` : '');
};
export const paceText = (ev: PaceEvent): string => joinMeta([ev.speed ? t('perSecond', { n: formatBytes(ev.speed) }) : '', ev.speed && ev.eta ? t('timeLeft', { t: timeLeft(ev.eta) }) : '']);
/** The numbers' line; the file's name has a line of its own (a long one hid them). */
export const jobMeta = (ev: PaceEvent): string => joinMeta([
  ev.total ? `${formatBytes(ev.done ?? 0)} / ${formatBytes(ev.total)}` : ev.done ? formatBytes(ev.done) : '',
  ev.ofFiles ? `${localDigits(ev.files ?? 0)}/${localDigits(ev.ofFiles)}` : '', paceText(ev)]);
/** How far, 0–100: by bytes, else by files. */
export const jobPct = (ev: PaceEvent): number => { const [a, b] = ev.total ? [ev.done ?? 0, ev.total] : [ev.files ?? 0, ev.ofFiles ?? 0]; return b ? Math.min(100, Math.round((a / b) * 100)) : 0; };
