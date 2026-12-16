// (AN3-E) Settings → Downloads on a computer: the download folder's layout — the root picked with the system's folder
// chooser, each section's folder (Anime, TV, Movies, Other downloads) shown and changeable on its own (Change /
// Reset), a line saying where the next episode would land, and «Move existing downloads into this layout» (a dry run
// first: how many files, how much, from → to; then the move with its progress, and Undo). On a phone: one note under
// its own folder setting.
import { h, icon, toast, openSheet } from '../ui/dom';
import { t, localDigits, formatBytes } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { getEngine } from '../engine';
import type { Task } from '../engine/types';
import { sectionDir, joinPath, fitPath, safeName, APP_FOLDER, planMove, runMove, undoItems, type Section, type PlanTask, type MovePlan } from '../downloads/layout';

const SECTIONS: [Section, 'dlSecAnime' | 'dlSecTv' | 'dlSecMovies' | 'dlSecOther'][] = [['anime', 'dlSecAnime'], ['tv', 'dlSecTv'], ['movies', 'dlSecMovies'], ['other', 'dlSecOther']];
export function layoutBlock(rerender: () => void): HTMLElement {
  const box = h('div', { class: 'dl-layout' });
  const tidy = h('label', { class: 'row switch-row dl-tidy' }, h('span', null, t('dlTidy'), h('small', { class: 'src' }, t('dlTidyHint'))),
    h('input', { type: 'checkbox', role: 'switch', checked: getSettings().dlTidy !== false, onchange: (e: Event) => updateSettings({ dlTidy: (e.target as HTMLInputElement).checked }) }));
  if (!window.kurokawaTools) { box.append(h('p', { class: 'hint dl-layout-note' }, t('dlLayoutPhoneNote')), tidy); return box; }
  const L = () => import('../downloads/layoutRuntime');
  const pick = async (): Promise<string | null> => { try { return (await window.kurokawaTools?.pickDir?.()) ?? null; } catch { return null; } };
  const l = getSettings().dlLayout ?? {};
  // (One grid: the label and its path on the left, one fixed actions cell on the right — Change and Reset on every row,
  // Reset off while the row is at its default.)
  const grid = h('div', { class: 'dl-layout-grid' });
  const line = (label: string, path: string | undefined, change: () => void, reset: (() => void) | null, cls: string) => grid.append(
    h('span', { class: 'dl-layout-text ' + cls }, h('span', null, label), path ? h('small', { class: 'src dl-path', dir: 'ltr' }, path) : h('small', { class: 'src' }, t('dlLayoutUnset'))),
    h('span', { class: 'dl-layout-btns ' + cls }, h('button', { type: 'button', class: 'btn tonal small dl-change', onclick: change }, icon('folder'), t('dlChange')), h('button', { type: 'button', class: 'btn tonal small dl-reset', disabled: !reset, onclick: () => reset?.() }, t('dlReset'))));
  line(t('dlLayoutRoot'), l.root ? joinPath(l.root, APP_FOLDER) : undefined, () => void pick().then(async (d) => { if (!d) return; (await L()).setRoot(d); rerender(); }), l.root ? () => void L().then((m) => { m.setRoot(null); rerender(); }) : null, 'dl-root');
  const on = !!(l.root || SECTIONS.some(([x]) => l[x]));
  if (on) for (const [sec, key] of SECTIONS) line(t(key), sectionDir(l, sec), () => void pick().then(async (d) => { if (!d) return; (await L()).setSection(sec, d); rerender(); }), l[sec] ? () => void L().then((m) => { m.setSection(sec, null); rerender(); }) : null, `dl-sec dl-sec-${sec}`);
  box.append(h('h4', { class: 'dl-layout-head' }, t('dlLayoutTitle')), h('p', { class: 'hint' }, t('dlLayoutHint')), grid);
  if (on) {
    // (Where the next episode would land: the last anime downloaded, else a sample.)
    const prev = h('p', { class: 'src dl-preview', dir: 'ltr' });
    void getEngine().list().catch(() => [] as Task[]).then(async (ts) => {
      const a = [...ts].reverse().find((x) => x.meta?.anilistId && x.meta.kind !== 'subtitle'); const name = a?.meta?.title?.split(' · ')[0] || t('dlPreviewShow');
      const d = sectionDir(l, 'anime'); if (!d) { prev.remove(); return; }
      prev.replaceChildren(icon('folder'), ' ', t('dlPreview', { path: fitPath(joinPath(d, safeName(name)), `${safeName(name)} - 05 [1080p].mkv`) }));
    });
    grid.append(h('span', { class: 'dl-layout-text' }, prev), h('span', { class: 'dl-layout-btns dl-move-cell' }, h('button', { type: 'button', class: 'btn tonal small dl-move-btn', onclick: () => void moveSheet() }, icon('folder'), h('span', { class: 'dl-move-label' }, t('dlMoveExisting')))));
    box.append(tidy);
  }
  return box;
}

/** The plan: each finished download, from where it is to its place in the layout (a batch's own wrapper folder dropped, its extras under Extras/). */
export async function buildPlan(): Promise<MovePlan> {
  const R = await import('../downloads/layoutRuntime');
  const ts = await getEngine().list().catch(() => [] as Task[]); const out: PlanTask[] = [];
  for (const x of ts) out.push(await R.planTaskOf(x));
  return planMove(out);
}
const DONE_KEY = 'kt.dl.moveDone';
export async function moveSheet(): Promise<void> {
  const sh = openSheet(t('dlMoveExisting'), t('close')); sh.el.classList.add('dl-move-sheet');
  sh.body.append(h('div', { class: 'center' }, h('div', { class: 'spinner small' })));
  const plan = await buildPlan(); const R = await import('../downloads/layoutRuntime');
  const seeding = plan.skipped.filter((x) => x.why === 'seeding').length, active = plan.skipped.filter((x) => x.why === 'active').length;
  sh.body.replaceChildren(
    h('p', { class: 'dl-move-sum' }, plan.items.length ? t('dlMovePlan', { n: localDigits(plan.items.length), size: formatBytes(plan.bytes) }) : t('dlMoveNothing')),
    ...(seeding ? [h('p', { class: 'hint' }, t('dlMoveSeeding', { n: localDigits(seeding) }))] : []),
    ...(active ? [h('p', { class: 'hint' }, t('dlMoveActive', { n: localDigits(active) }))] : []),
    h('div', { class: 'dl-move-list' }, ...plan.items.slice(0, 40).map((x) => h('div', { class: 'dl-move-item', dir: 'ltr' }, h('small', { class: 'src' }, x.from), h('span', null, `→ ${x.to}`)))));
  const prog = h('p', { class: 'src dl-move-prog', role: 'status' }); const bar = h('div', { class: 'task-bar' }, h('i', { style: { width: '0%' } }));
  const go = h('button', { type: 'button', class: 'btn primary', disabled: !plan.items.length }, icon('folder'), t('dlMoveStart')) as HTMLButtonElement;
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => sh.close() }, t('cancel')), go);
  go.addEventListener('click', async () => {
    const fs = await R.shellFs(); if (!fs) { toast(t('dlMoveNoShell'), 'error'); return; }
    go.disabled = true; sh.body.prepend(prog, bar);
    const { progLine } = await import('../ui/progress');
    // (Resumable: what was moved before an interruption is remembered and skipped.)
    let done: Set<string>; try { done = new Set(JSON.parse(localStorage.getItem(DONE_KEY) ?? '[]') as string[]); } catch { done = new Set(); }
    const r = await runMove(plan.items, fs, (d, tot) => { prog.textContent = progLine({ done: d, total: tot }); (bar.firstChild as HTMLElement).style.width = `${tot ? Math.round((d * 100) / tot) : 100}%`; try { localStorage.setItem(DONE_KEY, JSON.stringify([...done])); } catch { /* full */ } }, done);
    try { localStorage.removeItem(DONE_KEY); } catch { /* none */ }
    R.noteRelocated(r.moved);
    sh.close();
    const msg = r.failed.length ? `${t('dlMoveDone', { n: localDigits(r.moved.length) })} · ${t('dlMoveFailed', { n: localDigits(r.failed.length) })}` : t('dlMoveDone', { n: localDigits(r.moved.length) });
    toast(msg, r.failed.length ? 'error' : 'info', 8000, r.moved.length ? { label: t('undo'), run: () => void (async () => { const back = await runMove(undoItems(r), fs); R.noteRelocated(back.moved.map((x) => ({ ...x, to: x.from })), true); toast(t('dlMoveUndone', { n: localDigits(back.moved.length) })); })() } : undefined);
  });
}
