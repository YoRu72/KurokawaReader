// The days a work and its volumes came out, as the page of a work and its covers write them.
import { calendarPref, dateLocale, formatDate, formatHijri } from '../../i18n';
import { langMatch } from '../../manga/lang';
import type { Lang, VolumeBook, Work } from '../../manga/types';

const MONTH: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'long' }; let month: { l: string; f: Intl.DateTimeFormat } | null = null;
/** «2002-01-30», or a month alone, in the reader's words. */
export function dayText(s: string): string {
  const [y, m, d] = s.split('-').map(Number), at = new Date(y, m - 1, d || 15, 12); if (d) return formatDate(at.getTime()); if (calendarPref() === 'hijri') return formatHijri(at, MONTH);
  const l = dateLocale(); if (month?.l !== l) month = { l, f: new Intl.DateTimeFormat(l, MONTH) }; return month.f.format(at);
}
/** From its first day to its last: one day for what came out in one piece. */
export const spanDays = (w: Pick<Work, 'began' | 'ended'>): string[] => [...new Set([w.began, w.ended].filter((x): x is string => !!x).map(dayText))];
/** A volume's books: the edition in the language read first, then the one in its own. */
export function booksOf(w: Pick<Work, 'books' | 'origin'>, volume: string, lang?: Lang): VolumeBook[] {
  const rank = (b: VolumeBook): number => (lang && langMatch(b.lang, lang) > 0 ? 0 : w.origin && langMatch(b.lang, w.origin) > 0 ? 1 : 2); return (w.books ?? []).filter((b) => b.volume === volume).sort((a, b) => rank(a) - rank(b));
}
export const volumeDay = (w: Pick<Work, 'books' | 'origin'>, volume: string, lang?: Lang): string => { const b = booksOf(w, volume, lang).find((x) => x.day); return b ? dayText(b.day!) : ''; };
