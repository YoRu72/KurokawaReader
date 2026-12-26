import type { EngineChapter } from './engine';

const MARK = '#of:';
export const chapterAt = (url: string): { url: string; of?: string } => { const i = url.lastIndexOf(MARK); return i < 0 ? { url } : { url: url.slice(0, i), of: url.slice(i + MARK.length) }; };
export const chapterOf = (url: string, work: string): string => (url.includes(MARK) ? url : `${url}${MARK}${work}`);
export const wasAt = (place: string, kept: string): boolean => place === kept || (!kept.includes(MARK) && place.startsWith(kept + MARK));

const low = (s: string): string => { try { return decodeURIComponent(s).toLowerCase(); } catch { return s.toLowerCase(); } };
const PLAIN = new Set('chapter chapters chap ch c episode episodes ep e volume vol v part pt p season s raw raws end final extra extras special side story bonus epilogue prologue afterword hiatus note notice official uncensored read manga manhwa manhua webtoon comic comics series html php'.split(' '));
export function saysNoWork(url: string, work: string, noted: boolean): boolean {
  const u = low(url).replace(/^https?:\/\/[^/]+/, ''), last = low(work).replace(/[?#].*$/, '').split('/').filter(Boolean).pop()?.replace(/\.(?:html?|php)$/, '') ?? '';
  if (/\d{5,}/.test(u) || /(?=[a-z]*\d)[0-9a-f]{8,}/.test(u) || (last.length > 2 && u.includes(last))) return false;
  return noted || (/\d/.test(u) && (u.match(/\p{L}+/gu) ?? []).every((w) => PLAIN.has(w)));
}
export const toldOf = (list: readonly EngineChapter[], work: string, old = false): EngineChapter[] => list.map((c) => (!chapterAt(c.url).of && (old || c.note) && saysNoWork(c.url, work, !old) ? { ...c, url: chapterOf(c.url, work) } : c));
