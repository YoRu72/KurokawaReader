// An episode's download deleted from its show's page (Anime, TV & Movies): when the episode is one file of a larger
// download (a batch, a season pack), only its file — or the whole download, if that is what is wanted.
import { h, icon, toast, openSheet } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { getEngine } from '../engine';
import type { Task } from '../engine/types';
import type { EpCopy } from '../anime/epIndex';
import { keepPart, titleOfTask } from './libActions';
import type { TitleItem } from '../ui/titleMenu';

export async function deleteEpisodeSheet(got: Task, n: number, changed: () => void, season?: number, fileIdx?: number, select?: () => void, title?: TitleItem): Promise<void> {
  // (AN3) The episode index knows the episode's own file (a batch numbered from the first season too): that one, not a guess.
  const D = await import('../downloads/deleteFile'); const fi = fileIdx !== undefined && got.files.length > 1 ? fileIdx : await D.fileOfEpisode(got, n, season);
  const one = fi !== undefined && got.files.some((f) => f.index !== fi && f.priority > 0);
  const c = openSheet(t('epDeleteDownload'), t('close'), { stack: true });
  c.body.append(h('p', null, one ? t('epDeleteAskBatch', { n: localDigits(n) }) : t('epDeleteAsk', { n: localDigits(n) })), h('p', { class: 'src', dir: 'auto' }, one ? (got.files.find((f) => f.index === fi)!.path.split('/').pop() ?? '') : got.name));
  // (What stays: the title in the library — or not, when that is what is wanted.)
  const lib = await keepPart(title ? [title] : titleOfTask(got.meta, got.name));
  const whole = async () => { c.close(); try { await getEngine().remove(got.id, true); } catch (er) { toast(String((er as Error).message ?? er), 'error'); changed(); return; } void import('../downloads/episodeCache').then((m) => m.forget(got.id)); toast(t('epDeleted', { n: localDigits(n) })); lib?.done(); changed(); };
  const file = async () => { c.close(); try { await D.deleteTaskFile(got, fi!); void import('../downloads/episodeCache').then((m) => m.forget(got.id)); toast(t('epDeleted', { n: localDigits(n) })); lib?.done(); } catch (er) { toast(String((er as Error).message ?? er), 'error'); } changed(); };
  if (lib) c.body.append(lib.el);
  // (A choice of several as the menu's rows: select others first, then the deletes together at the foot — this
  // episode's file directly above the whole download, the more sweeping one last.)
  if (one || select) {
    const row = (ic: string, label: string, fn: () => void, act: string, cls = '') => h('button', { type: 'button', class: 'dest-row' + cls, dataset: { act }, onclick: fn }, icon(ic), h('span', { class: 'grow', dir: 'auto' }, label));
    c.body.append(h('div', { class: 'ep-del-opts' }, ...(select ? [row('check', t('epSelectEps'), () => { c.close(); select(); }, 'select')] : []),
      ...(one ? [row('trash', t('epDeleteFileOnly'), () => void file(), 'file', ' danger'), row('trash', t('epDeleteWhole'), () => void whole(), 'whole', ' danger')]
        : [row('trash', t('epDeleteYes'), () => void whole(), 'whole', ' danger')])));
    c.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => c.close() }, t('cancel')));
    return;
  }
  c.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => c.close() }, t('cancel')), h('button', { type: 'button', class: 'btn primary danger', onclick: () => void whole() }, icon('trash'), t('epDeleteYes')));
}

/** (AN3) An episode's file found on the disk (not a download of the app's): asked in the app's sheet, then moved to the
 *  phone's app trash or the computer's recycle bin — restorable from there. */
export async function deleteDiskSheet(path: string, n: number, changed: () => void, title?: TitleItem): Promise<void> {
  const lib = await keepPart(title ? [title] : []);
  const c = openSheet(t('epDeleteFile'), t('close'), { stack: true });
  c.body.append(h('p', null, t('epDeleteAsk', { n: localDigits(n) })), h('p', { class: 'src', dir: 'auto' }, path.split(/[\\/]/).pop() ?? path), lib?.el ?? '');
  const go = async () => {
    c.close();
    try {
      await (await import('../downloads/deleteFile')).trashPath(path, true);
      toast(t('epDeleted', { n: localDigits(n) })); lib?.done(); changed();
    } catch (er) { toast(String((er as Error).message ?? er), 'error'); }
  };
  c.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => c.close() }, t('cancel')), h('button', { type: 'button', class: 'btn primary danger', onclick: () => void go() }, icon('trash'), t('epDeleteYes')));
}

/** Episodes selected together, deleted in one pass: each download's files left out in one change (the whole download
 *  removed when nothing else of it is wanted, as «The whole download» does), each file on the disk to the trash. */
export async function deleteCopies(picks: { n: number; b: EpCopy }[], tasks: Task[]): Promise<{ done: number[]; failed: number[] }> {
  const D = await import('../downloads/deleteFile'); const done: number[] = []; const failed: number[] = [];
  const byTask = new Map<string, { x: Task; idx: number[]; ns: number[] }>();
  for (const { n, b } of picks) {
    if (b.kind === 'task') {
      const x = tasks.find((y) => y.id === b.taskId); if (!x) { failed.push(n); continue; }
      const fi = x.files.length > 1 ? b.fileIdx ?? await D.fileOfEpisode(x, n) : undefined;
      // (A file of a larger download not known for sure: never the whole download in its place.)
      if (x.files.length > 1 && fi === undefined) { failed.push(n); continue; }
      const g = byTask.get(x.id) ?? byTask.set(x.id, { x, idx: [], ns: [] }).get(x.id)!; if (fi !== undefined) g.idx.push(fi); g.ns.push(n);
    } else if (b.path) { try { await D.trashPath(b.path, true); done.push(n); } catch { failed.push(n); } }
    else failed.push(n);
  }
  for (const g of byTask.values()) {
    try { if (g.idx.length) await D.deleteTaskFiles(g.x, g.idx); else await getEngine().remove(g.x.id, true); void import('../downloads/episodeCache').then((m) => m.forget(g.x.id)); done.push(...g.ns); }
    catch { failed.push(...g.ns); }
  }
  return { done, failed };
}
