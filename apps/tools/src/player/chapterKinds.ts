// The file's own chapters as skip segments: each chapter's title read against a table of words in several languages
// (the whole title, once its numbering, brackets and punctuation are taken off), a chapter running to the next one's
// start (the last to the file's end). A bare «Intro» counts only when no chapter is called the opening plainly.
import type { Segment, SegKind } from './segments';

export interface Chapter { start: number; end?: number; title: string }
type Kind = Exclude<SegKind, 'mixed'> | 'mixedIntro' | 'mixedOutro';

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
/** The kind a chapter title names, or null. */
export function chapterKind(title: string): Kind | 'weakIntro' | null {
  const raw = (title || '').normalize('NFKC').toLowerCase();
  if (/\b(post|mid|after)[\s-]?credits?\b/.test(raw)) return 'post';
  const n = normTitle(title);
  if (!n) return null;
  if (WEAK_INTRO.has(n)) return 'weakIntro';
  return LOOKUP.get(n) ?? null;
}

/** The chapters as segments (at least two chapters and a known length; parts are checked for length when merged). */
export function chapterSegments(chapters: Chapter[], duration: number): Segment[] {
  if (!(duration > 0) || !chapters || chapters.length < 2) return [];
  const cs = [...chapters].filter((c) => Number.isFinite(c.start)).sort((a, b) => a.start - b.start);
  const kinds = cs.map((c) => chapterKind(c.title));
  const strongIntro = kinds.includes('intro');
  const out: Segment[] = [];
  cs.forEach((c, i) => {
    const k = kinds[i]; if (!k || (k === 'weakIntro' && strongIntro)) return;
    const end = i + 1 < cs.length ? cs[i + 1].start : duration;
    const base = { start: c.start, end, source: 'chapters' as const, confidence: k === 'weakIntro' ? 0.7 : 0.9 };
    if (k === 'mixedIntro') out.push({ ...base, kind: 'mixed', of: 'intro' });
    else if (k === 'mixedOutro') out.push({ ...base, kind: 'mixed', of: 'outro' });
    else out.push({ ...base, kind: k === 'weakIntro' ? 'intro' : k });
  });
  return out;
}
