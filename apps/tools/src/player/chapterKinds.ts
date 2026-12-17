// The file's own chapters as skip segments: each chapter's title read against a table of words in several languages
// (the whole title, once its numbering, brackets and punctuation are taken off), a chapter running to the next one's
// start (the last to the file's end). A bare «Intro» counts only when no chapter is called the opening plainly. An
// opening or ending left untitled is guessed from the chapters' lengths and places (unnamedThemes).
import type { Segment, SegKind } from './segments';

export interface Chapter { start: number; end?: number; title: string }
type Kind = Exclude<SegKind, 'mixed' | 'sponsor' | 'silence'> | 'mixedIntro' | 'mixedOutro';

/** Whole titles, lower-cased, by kind. */
export const CHAPTER_WORDS: Record<Kind, string[]> = {
  intro: [
    'op', 'opening', 'opening credits', 'opening theme', 'opening song', 'opening titles', 'title sequence', 'main titles', 'theme song', 'creditless opening', 'nc op', 'ncop',
    'オープニング', 'オープニングテーマ', 'op映像', '오프닝', '오프닝 크레딧', '片头', '片頭', '片头曲', '片頭曲', '开场', '開場', '主题曲', '主題曲',
    'المقدمة', 'مقدمة', 'الشارة', 'شارة البداية', 'الشارة الافتتاحية', 'التتر', 'تتر البداية',
    'apertura', 'abertura', 'générique', 'générique de début', 'vorspann', 'заставка', 'опенинг', 'начальная заставка',
  ],
  outro: [
    'ed', 'ending', 'ending credits', 'ending theme', 'ending song', 'credits', 'end credits', 'closing credits', 'outro', 'end titles', 'creditless ending', 'nc ed', 'nced',
    'エンディング', 'エンディングテーマ', 'スタッフロール', 'スタッフクレジット', '엔딩', '엔딩 크레딧', '크레딧', '片尾', '片尾曲', '演职员表', '演職員表',
    'شارة النهاية', 'الشارة الختامية', 'الخاتمة', 'التترات', 'تتر النهاية',
    'créditos', 'créditos finales', 'cierre', 'encerramento', 'générique de fin', 'abspann', 'титры', 'эндинг', 'финальные титры',
  ],
  recap: [
    'recap', 'previously', 'previously on', 'summary', 'story so far', 'the story so far',
    '前回のあらすじ', 'あらすじ', 'これまでのあらすじ', '지난 이야기', '요약', '이전 이야기', '前情提要', '前情回顾', '前情回顧', '回顾', '回顧',
    'ملخص', 'ملخص الحلقة السابقة', 'ما سبق', 'في الحلقة السابقة', 'resumen', 'anteriormente', 'récap', 'précédemment', 'résumé', 'rückblick', 'zuvor', 'ранее', 'краткое содержание',
  ],
  preview: [
    'preview', 'next episode', 'next time', 'next episode preview', 'next preview', 'trailer',
    '次回予告', '予告', '次回', '예고', '다음 화 예고', '다음 이야기', '预告', '預告', '下集预告', '下集預告', '下回预告',
    'إعلان', 'إعلان الحلقة القادمة', 'الحلقة القادمة', 'لمحة عن الحلقة القادمة', 'avance', 'próximo episodio', 'prochain épisode', 'aperçu', 'vorschau', 'превью', 'анонс', 'в следующей серии',
  ],
  post: ['post credits', 'post credits scene', 'after credits', 'mid credits', 'cパート', 'ポストクレジット', '彩蛋', 'مشهد ما بعد الشارة', 'مشهد ما بعد التترات'],
  mixedIntro: ['mixed op', 'mixed intro', 'mixed opening'],
  mixedOutro: ['mixed ed', 'mixed credits', 'mixed ending', 'mixed outro'],
};
/** A plain «intro» or «prologue»: an intro only when no chapter says «opening». */
const WEAK_INTRO = new Set(['intro', 'イントロ', '인트로', 'prologue']);
const LOOKUP = new Map<string, Kind>(); for (const [k, ws] of Object.entries(CHAPTER_WORDS) as [Kind, string[]][]) for (const w of ws) LOOKUP.set(w, k);

/** The title as the table has it: NFKC, lower case, brackets' contents and numbering («OP 2», «ED02», «Opening II»,
 *  «Chapter 3 - …») taken off, punctuation to spaces. */
export function normTitle(title: string): string {
  let x = (title || '').normalize('NFKC').toLowerCase();
  x = x.replace(/[([{【「『〔][^)\]}】」』〕]*[)\]}】」』〕]/g, ' ');
  x = x.replace(/^\s*(chapter|chap\.?|ch\.?|part)\s*\d+\s*[-–—:.]\s*/u, '');
  x = x.replace(/[-–—_:;,.!?'"“”‘’·•|/\\~*#]+/g, ' ');
  x = x.replace(/\s+(?:\d+|[ivx]+)\s*$/u, '').replace(/^(op|ed)\s*\d+$/u, '$1').replace(/\s*\d+$/u, '');
  return x.replace(/\s+/g, ' ').trim();
}
/** A chapter a video add-on wrote with the sponsor-segment convention: «[SponsorBlock]: <what>» — its words. */
export const SPONSOR_MARK = /^\[SponsorBlock\]:?\s*(.*)$/i;
/** The kind a chapter title names, or null. A whole title first; then the part before a separator («Opening - <song>»,
 *  «ED: <song>», «Recap | …»), so a title that only begins with the word, without one, is not taken («Opening Night»). */
export function chapterKind(title: string): Kind | 'weakIntro' | 'sponsor' | null {
  if (SPONSOR_MARK.test(title || '')) return 'sponsor';
  const raw = (title || '').normalize('NFKC').toLowerCase();
  if (/\b(post|mid|after)[\s-]?credits?\b/.test(raw)) return 'post';
  const whole = (t: string): Kind | 'weakIntro' | null => { const n = normTitle(t); if (!n) return null; if (WEAK_INTRO.has(n)) return 'weakIntro'; return LOOKUP.get(n) ?? null; };
  const k = whole(title); if (k) return k;
  const head = /^(.+?)\s*(?:\s[-–—|]\s|[:：|｜「『])/u.exec((title || '').normalize('NFKC'));
  return head ? whole(head[1]) : null;
}

/** The chapters as segments (at least two chapters and a known length; parts are checked for length when merged). */
export function chapterSegments(chapters: Chapter[], duration: number): Segment[] {
  // (Sponsor stretches count even in a file with one chapter; the episode's parts need two at least.)
  if (!(duration > 0) || !chapters || !chapters.length) return [];
  const few = chapters.length < 2;
  const cs = [...chapters].filter((c) => Number.isFinite(c.start)).sort((a, b) => a.start - b.start);
  const kinds = cs.map((c) => chapterKind(c.title));
  const strongIntro = kinds.includes('intro');
  const out: Segment[] = [];
  cs.forEach((c, i) => {
    const k = kinds[i]; if (!k || (k === 'weakIntro' && strongIntro) || (few && k !== 'sponsor')) return;
    // (A sponsor chapter keeps its own end — the add-on wrote it; the others run to the next chapter.)
    const end = k === 'sponsor' && Number.isFinite(c.end) && (c.end as number) > c.start ? (c.end as number) : i + 1 < cs.length ? cs[i + 1].start : duration;
    const base = { start: c.start, end, source: 'chapters' as const, confidence: k === 'weakIntro' ? 0.7 : 0.9 };
    if (k === 'sponsor') { out.push({ ...base, kind: 'sponsor', label: SPONSOR_MARK.exec(c.title)?.[1] ?? '' }); return; }
    if (k === 'mixedIntro') out.push({ ...base, kind: 'mixed', of: 'intro' });
    else if (k === 'mixedOutro') out.push({ ...base, kind: 'mixed', of: 'outro' });
    else out.push({ ...base, kind: k === 'weakIntro' ? 'intro' : k });
  });
  return few ? out : [...out, ...unnamedThemes(cs, duration, out)];
}

/** An episode's opening and ending told by shape alone, for releases that ship them as chapters titled «Chapter 2»,
 *  blank or in a language the table lacks: an episode up to 35 min; a chapter 30–110 s long that no named part covers;
 *  the intro starting in the first fifth (the one closest to 90 s long), the outro ending in the last fifth — only
 *  when it is the one such chapter there (several are a music disc's tracks, not an episode's). A guess: under every
 *  named source (segments.ts). */
export const THEME = { episodeMax: 35 * 60, min: 30, max: 110, ideal: 90, edge: 0.2 };
export function unnamedThemes(cs: Chapter[], duration: number, named: Segment[]): Segment[] {
  if (!(duration > 0) || duration > THEME.episodeMax || cs.length < 2) return [];
  const spans = cs.map((c, i) => ({ start: c.start, end: i + 1 < cs.length ? cs[i + 1].start : duration }))
    .filter((x) => x.end - x.start >= THEME.min && x.end - x.start <= THEME.max && !named.some((s) => x.start < s.end && s.start < x.end));
  const has = (side: 'intro' | 'outro') => named.some((s) => s.kind === side || (s.kind === 'mixed' && s.of === side));
  const out: Segment[] = []; const guess = { source: 'heuristic' as const, confidence: 0.5 };
  if (!has('intro')) {
    const [intro] = spans.filter((x) => x.start <= duration * THEME.edge).sort((a, b) => Math.abs(a.end - a.start - THEME.ideal) - Math.abs(b.end - b.start - THEME.ideal));
    if (intro) out.push({ kind: 'intro', ...intro, ...guess });
  }
  if (!has('outro')) {
    const endings = spans.filter((x) => x.end >= duration * (1 - THEME.edge) && !out.some((s) => s.start === x.start));
    if (endings.length === 1) out.push({ kind: 'outro', ...endings[0], ...guess });
  }
  return out;
}
