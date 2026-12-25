// Many sites call a chapter «chapter-45» and nothing more, and tell in a note to themselves whose it is. The engine finds
// the note by source and address alone, so whichever work's list was read last there answers for all of them: chapter 45 of
// one work was read under the name of another. Here such an address carries the work's own page with it, all through the
// app, and the engine is told whose chapter is meant (rightWork.ts).
import type { EngineChapter } from './engine';

const MARK = '#of:';
/** The address as the site gives it, and the page of the work it stands under when it does not say so itself. */
export const chapterAt = (url: string): { url: string; of?: string } => { const i = url.lastIndexOf(MARK); return i < 0 ? { url } : { url: url.slice(0, i), of: url.slice(i + MARK.length) }; };
export const chapterOf = (url: string, work: string): string => (url.includes(MARK) ? url : `${url}${MARK}${work}`);
/** Whether a remembered place (`source|address`) is this one: before this was known it was kept without the work. */
export const wasAt = (place: string, kept: string): boolean => place === kept || (!kept.includes(MARK) && place.startsWith(kept + MARK));

const low = (s: string): string => { try { return decodeURIComponent(s).toLowerCase(); } catch { return s.toLowerCase(); } };
const PLAIN = new Set('chapter chapters chap ch c episode episodes ep e volume vol v part pt p season s raw raws end final extra extras special side story bonus epilogue prologue afterword hiatus note notice official uncensored read manga manhwa manhua webtoon comic comics series html php'.split(' '));
/** Whether another work's chapter may have the very same address there. */
export function saysNoWork(url: string, work: string, noted: boolean): boolean {
  const u = low(url).replace(/^https?:\/\/[^/]+/, ''), last = low(work).replace(/[?#].*$/, '').split('/').filter(Boolean).pop()?.replace(/\.(?:html?|php)$/, '') ?? '';
  if (/\d{5,}/.test(u) || /(?=[a-z]*\d)[0-9a-f]{8,}/.test(u) || (last.length > 2 && u.includes(last))) return false;
  return noted || (/\d/.test(u) && (u.match(/\p{L}+/gu) ?? []).every((w) => PLAIN.has(w)));
}
/** A list as the engine gave it, or as it was kept before this was known (`old`: without the notes). */
export const toldOf = (list: readonly EngineChapter[], work: string, old = false): EngineChapter[] => list.map((c) => (!chapterAt(c.url).of && (old || c.note) && saysNoWork(c.url, work, !old) ? { ...c, url: chapterOf(c.url, work) } : c));
