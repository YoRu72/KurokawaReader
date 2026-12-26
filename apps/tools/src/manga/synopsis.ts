import { langMatch, langTag, UNKNOWN } from './lang';
import type { Lang, Synopsis } from './types';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', ntilde: 'ñ', uuml: 'ü', ouml: 'ö', auml: 'ä' };
const decode = (s: string): string => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (all, d?: string, x?: string, n?: string) => { const c = d ? Number(d) : x ? parseInt(x, 16) : 0; return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : n ? ENTITIES[n.toLowerCase()] ?? all : all; });
const LINK_LINE = /^[\s>*•·-]*(?:\*\*)?(?:\[[^\]]*\]\([^)]*\)|https?:\/\/\S+)(?:\*\*)?[\s,;|./&-]*(?:\[[^\]]*\]\([^)]*\)[\s,;|./&-]*)*$/;
const HEAD_LINE = /^[\s*_#-]*(?:official |alternative |other |related )?(?:links?|titles?|names?|sources?|raws?|series|anime|twitter|note)[^.!?]{0,40}:?[\s*_]*$/i;
const CREDIT = /^\s*[([（]?\s*(?:source|sources|written by|via|from|المصدر|出典|출처)\s*[:：]?.{0,80}$/i;

export function cleanSynopsis(raw: string | null | undefined): string {
  let s = decode((raw ?? '').replace(/\r/g, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(?:p|div|li)>/gi, '\n').replace(/<[^>\n]{1,200}>/g, ''));
  let lines = s.split('\n').map((l) => l.replace(/\s+/g, ' ').trim());
  const rule = lines.findIndex((l, i) => i > 0 && /^(?:-{3,}|\*{3,}|_{3,})$/.test(l));
  if (rule > 0 && lines.slice(rule + 1).every((l) => !l || LINK_LINE.test(l) || HEAD_LINE.test(l) || /^[-*•]/.test(l) || l.length < 60)) lines = lines.slice(0, rule);
  lines = lines.filter((l) => !LINK_LINE.test(l) && !/^(?:-{3,}|\*{3,}|_{3,}|~{3,}|#+)$/.test(l) && !CREDIT.test(l) && !(/^\[?written by /i.test(l)));
  s = lines.join('\n').replace(/\[([^\]]+)\]\((?:https?:|\/)[^)]*\)/g, '$1').replace(/(\*\*|__|~!|!~)/g, '').replace(/(^|\s)[*_](\S[^*_\n]*\S|\S)[*_](?=[\s.,;:!?)]|$)/g, '$1$2').replace(/^#+\s*/gm, '')
    .replace(/\s*[([（](?:source|via|المصدر)\s*[:：][^)\]）]*[)\]）]\s*$/gim, '');
  return s.replace(/\n{3,}/g, '\n\n').trim();
}

export interface SynopsisPrefs { work?: Lang; app: Lang; user?: readonly Lang[] }
export interface ShownSynopsis { lang: Lang; text: string; from: string; why: 'work' | 'app' | 'user' | 'english' | 'any' }

const best = (list: readonly Synopsis[], want: Lang): Synopsis | undefined => {
  const hits = list.filter((s) => langMatch(s.lang, want) > 0).sort((a, b) => langMatch(b.lang, want) - langMatch(a.lang, want));
  const near = hits.filter((s) => langMatch(s.lang, want) === langMatch(hits[0].lang, want)); return near.find((s) => s.text.length >= 80) ?? near.sort((a, b) => b.text.length - a.text.length)[0];
};
export function pickSynopsis(list: readonly Synopsis[], p: SynopsisPrefs): ShownSynopsis | null {
  const all = list.filter((s) => s.text.trim()); if (!all.length) return null;
  const order: [Lang | undefined, ShownSynopsis['why']][] = [[p.work, 'work'], [p.app, 'app'], ...(p.user ?? []).map((l): [Lang, 'user'] => [l, 'user']), ['en', 'english']];
  for (const [l, why] of order) { const hit = l ? best(all, l) : undefined; if (hit) return { ...hit, why }; }
  return { ...(all.find((s) => s.lang !== UNKNOWN) ?? all[0]), why: 'any' };
}
export function synopsisLangs(list: readonly Synopsis[], p?: Pick<SynopsisPrefs, 'app' | 'user'>): Lang[] {
  const out = [...new Set(list.filter((s) => s.text.trim()).map((s) => langTag(s.lang)))]; const mine = p ? [p.app, ...(p.user ?? []), 'en'] : ['en'];
  const at = (l: Lang): number => { const i = mine.findIndex((m) => langMatch(l, m) > 0); return l === UNKNOWN ? 999 : i < 0 ? 500 : i; };
  return out.sort((a, b) => at(a) - at(b) || (a < b ? -1 : 1));
}
