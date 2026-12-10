// The small parts the AniList profile screens share (views/aniProfile*.ts): avatars, covers, times, the status names,
// the section context, and the styles put in the page once.
import { h, icon, fadeIn } from '../ui/dom';
import { t, getLang, localDigits } from '../i18n';
import css from '../styles/aniprofile.css' with { type: 'text' };
import cssList from '../styles/aniprofile-list.css' with { type: 'text' };
import cssMore from '../styles/aniprofile-more.css' with { type: 'text' };
import type * as P from '../anime/alProfile';
import type * as al from '../anilist';

export function styles(): void { if (!document.getElementById('ap-css')) document.head.append(h('style', { id: 'ap-css' }, [css, cssList, cssMore].join('\n') as string)); }
export const isPc = (): boolean => document.documentElement.classList.contains('pc');

/** A round avatar: the picture, or the name's first letter on a colour of its own. */
export function ava(u: { name: string; avatar?: string } | null | undefined, cls = ''): HTMLElement {
  const name = u?.name ?? ''; let hue = 0; for (const c of name) hue = (hue * 31 + c.charCodeAt(0)) % 360;
  const el = h('span', { class: `ap-ava ${cls}`, 'aria-hidden': 'true', style: { background: `linear-gradient(135deg, hsl(${hue} 38% 42%), hsl(${(hue + 40) % 360} 42% 56%))` } }, (name[0] ?? '?').toUpperCase());
  if (u?.avatar) { const im = h('img', { src: u.avatar, alt: '', loading: 'lazy', decoding: 'async', onerror: () => im.remove() }); el.append(im); }
  return el;
}
/** A cover (2:3), its colour while the picture comes. */
export function cover(m: { cover?: string; image?: string; color?: string } | undefined, cls = ''): HTMLElement {
  const src = m?.cover ?? m?.image;
  return h('span', { class: `ap-cover ${cls}`, 'aria-hidden': 'true', style: m?.color ? { '--cover-color': m.color } : undefined }, src ? h('img', { class: 'fade', src, alt: '', loading: 'lazy', decoding: 'async', onload: fadeIn, onerror: (e: Event) => (e.target as HTMLElement).remove() }) : null);
}
/** A piece of text in its own direction (names and titles keep theirs in an Arabic page). */
export const bidi = (s: string, cls = ''): HTMLElement => h('bdi', { class: cls, dir: 'auto' }, s);
/** «2 h ago», «Yesterday» — in the page's language, digits 0-9. */
export function ago(sec: number, now = Date.now() / 1000): string {
  const loc = getLang() === 'ar' ? 'ar-u-nu-latn' : getLang();
  const s = Math.max(0, now - sec); const rtf = new Intl.RelativeTimeFormat(loc, { numeric: 'auto', style: 'short' });
  if (s < 60) return rtf.format(0, 'second');
  if (s < 3600) return rtf.format(-Math.floor(s / 60), 'minute');
  if (s < 86400) return rtf.format(-Math.floor(s / 3600), 'hour');
  const d = Math.floor(s / 86400); if (d < 7) return rtf.format(-d, 'day');
  if (d < 30) return rtf.format(-Math.floor(d / 7), 'week');
  if (d < 365) return rtf.format(-Math.floor(d / 30), 'month');
  return rtf.format(-Math.floor(d / 365), 'year');
}
export const num = (n: number): string => localDigits(n.toLocaleString('en-US'));
export const statusLabel = (s: al.AlStatus): string => t(({ CURRENT: 'statusWatching', PLANNING: 'statusPlanning', COMPLETED: 'statusCompleted', PAUSED: 'statusPaused', DROPPED: 'statusDropped', REPEATING: 'statusRepeating' } as const)[s]);
export const fmtDate = (d?: al.AlDate | null): string => (d?.year ? [d.year, d.month && String(d.month).padStart(2, '0'), d.day && String(d.day).padStart(2, '0')].filter(Boolean).join('-') : '');
/** An icon of these screens' own (the app's set has no door or speech bubble). */
const OWN: Record<string, string> = {
  signOut: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5"/><path d="M5 12h11"/>',
  reply: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12z"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8"/><path d="M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/>',
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>',
  send: '<path d="M4 12l16-8-6 16-3-7z"/>',
};
export function ic(name: string): SVGElement { const s = icon(OWN[name] ? 'more' : name); if (OWN[name]) s.innerHTML = OWN[name]; return s; }

export type Section = 'overview' | 'list' | 'favourites' | 'stats' | 'activity' | 'social' | 'reviews';
export const SECTIONS: [Section, string, string][] = [['overview', 'apOverview', 'home'], ['list', 'apAnimeList', 'list'], ['favourites', 'apFavourites', 'heart'], ['stats', 'apStats', 'chart'], ['activity', 'apActivity', 'reply'], ['social', 'apSocial', 'users'], ['reviews', 'apReviews', 'pen']];
/** What a section is drawn with. */
export interface Ctx {
  me: boolean; user: P.PUser; pc: boolean; signal: AbortSignal;
  /** Opens another section of the page. */ go(s: Section, sub?: string): void;
  /** The user's page read again (a follow changed it). */ refresh(): void;
  /** Where the section starts (a sub-tab: a status, Following / Followers). */ sub?: string;
}
