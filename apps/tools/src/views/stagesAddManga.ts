// The adding sheet (views/stagesAdd.ts) for a manga's chapters: from a chapter's row, from the work's page, or from the
// ones ticked. The language and the group are the reader's own habit for this work, changed in one tap.
import { h, openSheet, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { langName } from './tvFeed';
import type { ChapterTable } from '../manga/chapters';
import type { ChapterKey, ChapterRow, Work } from '../manga/types';
import type { Choice, ReleasePrefs } from '../manga/releases';
import { choose, marksOf } from '../manga/library';
import { addJobs, groupsOf, habitOf, languagesOf, nameOf, plannerOf, planOf, startJobs, type Planner } from '../manga/jobs';
import { chapterName } from './stagesManga';
import { openAddSheet, type Measured } from './stagesAdd';

export interface MangaAdd {
  work: Work; table: ChapterTable;
  /** Asked from this chapter's row; `choice`: read in this language and by this group there. */
  at?: ChapterKey | ChapterRow; choice?: Choice;
  /** The chapters ticked in the list. */
  picked?: readonly (ChapterKey | ChapterRow)[];
  /** The work's name as its page shows it (its folder's name too). */
  title?: string;
}
const keyOf = (x: ChapterKey | ChapterRow): ChapterKey => (typeof x === 'string' ? x : x.key);
const nameRow = (r: ChapterRow): string => chapterName({ chapterKey: r.key, info: { number: r.number, ...(r.piece ? { piece: true as const } : {}), ...(r.part ? { part: r.part } : {}), ...(r.volume ? { volume: r.volume } : {}), ...(r.title ? { title: r.title } : {}) } });

/** One chapter, at once, the usual way (a tap on its row's own button). False: it cannot be had. */
export async function addChapter(o: MangaAdd & { at: ChapterKey | ChapterRow }): Promise<boolean> {
  const row = [...o.table.rows, ...o.table.volumes].find((r) => r.key === keyOf(o.at)); if (!row) return false;
  const p = planOf(o.work, o.table, [row], { ...(o.title ? { title: o.title } : {}), ...(o.choice ? { choice: o.choice } : {}) }); if (!p.jobs.length) return p.have > 0; await addJobs(p.jobs); return true;
}
export async function openAdd(o: MangaAdd): Promise<void> {
  if (!(await startJobs())) { toast(t('stgNone'), 'info', 5000); return; }
  // (A work with whole volumes alone is asked by volume.)
  const rows = o.table.rows.some((r) => r.releases.length || r.parts?.length) ? o.table.rows : o.table.volumes; const at = o.at ? rows.findIndex((r) => r.key === keyOf(o.at!)) : -1; const picked = o.picked?.length ? new Set(o.picked.map(keyOf)) : null; const marks = marksOf(o.work); const title = o.title ?? nameOf(o.work);
  let prefs: ReleasePrefs = habitOf(o.work); const langs = languagesOf(rows, prefs); if (o.choice) prefs = { ...prefs, lang: o.choice.lang, ...(o.choice.groups.length ? { groups: [...o.choice.groups, ...(prefs.groups ?? [])] } : {}) };
  // (One language for all of them: the habit's, else the first the chapter — or the ones — asked for can be had in.)
  const asked = picked ? rows.filter((r) => picked.has(r.key)) : at >= 0 ? [rows[at]] : rows; const near = asked === rows && !o.choice ? langs : languagesOf(asked, prefs); if (near.length && !near.some((l) => l.lang === prefs.lang)) prefs = { ...prefs, lang: near[0].lang };
  const lang = (): string => prefs.lang ?? langs[0]?.lang ?? ''; let touched = false; let own = o.choice;
  // (Looked through once for these choices: a range dragged over a thousand chapters only adds up.)
  let look: Planner | null = null; const planner = (): Planner => (look ??= plannerOf(o.work, o.table, { title, prefs })); const mine = (ix: number[]): Choice | undefined => (ix.length === 1 && ix[0] === at ? own : undefined);
  openAddSheet({
    section: 'manga', title, list: rows.map((r) => ({ no: r.number, label: nameRow(r), ...(r.volume ? { part: r.volume } : {}), seen: marks.isRead(r) })), ...(at >= 0 ? { at, atLabel: nameRow(rows[at]) } : {}),
    ...(picked ? { picked: rows.map((r, i) => (picked.has(r.key) ? i : -1)).filter((i) => i >= 0) } : {}), part: { short: (p) => localDigits(p), name: (p) => t('stgVolume', { n: localDigits(p) }) },
    measure: (ix): Measured => { const r = ix.map((i) => rows[i]), c = mine(ix); const p = c ? planner().plan(r, c) : planner().measure(r); return { count: p.chapters, bytes: p.bytes, have: p.have, missing: p.missing }; },
    missing: (n) => t('stgMissing', { lang: langName(lang()), n: localDigits(n) }),
    how: { icon: 'translate', text: () => `${langName(lang())} · ${prefs.groups?.[0] ?? t('stgAnyShort')}`, open: (changed) => howSheet(rows, langs, prefs, (p) => { prefs = p; look = null; own = undefined; touched = true; changed(); }) },
    // (Looked at anew: something may have come meanwhile.)
    add: async (ix) => { look = null; await addJobs(planner().plan(ix.map((i) => rows[i]), mine(ix)).jobs); if (touched) choose(o.work, { lang: lang(), preferredGroups: [...(prefs.groups ?? [])] }); },
  });
}

/** The languages with how many chapters each has, and under them the groups of the one chosen. */
function howSheet(rows: readonly ChapterRow[], langs: { lang: string; count: number }[], p: ReleasePrefs, set: (p: ReleasePrefs) => void): void {
  const sh = openSheet(t('stgLang'), t('done'), { stack: true }); sh.el.classList.add('stg-add'); let cur = p;
  const opt = (label: string, count: number | null, on: boolean, pick: () => void) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(on), class: 'stg-opt', onclick: () => { pick(); set(cur); draw(); } }, h('span', { class: 'stg-dot', 'aria-hidden': 'true' }), h('span', { class: 't', dir: 'auto' }, label), h('span', { class: 'c' }, count === null ? '' : localDigits(count)));
  const draw = (): void => {
    const groups = groupsOf(rows, cur.lang ?? '').slice(0, 30); const y = sh.body.scrollTop;
    sh.body.replaceChildren(h('div', { class: 'stg-opts', role: 'radiogroup', 'aria-label': t('stgLang') }, ...langs.map((l) => opt(langName(l.lang), l.count, l.lang === cur.lang, () => { if (l.lang !== cur.lang) { const { groups: _g, ...rest } = cur; cur = { ...rest, lang: l.lang }; } }))),
      ...(groups.length > 1 ? [h('p', { class: 'stg-h' }, t('stgGroup')), h('div', { class: 'stg-opts', role: 'radiogroup', 'aria-label': t('stgGroup') }, opt(t('stgAnyGroup'), null, !cur.groups?.length, () => { const { groups: _g, ...rest } = cur; cur = rest; }), ...groups.map((g) => opt(g.name, g.count, cur.groups?.[0] === g.name, () => { cur = { ...cur, groups: [g.name] }; })))] : [])); sh.body.scrollTop = y;
  }; draw();
}
