// Capture — the save log (Tools 0.24.4): every file «Save to gallery» / «Save to…» could not save, with its plain reason
// and the technical one (the step, the exception's class and message, the folder's address), kept on the device so
// the owner can open it from Capture's settings (or a failed save's «Details») and copy it whole. Nothing is sent.
import { h, icon, openSheet, toast } from '../ui/dom';
import { t } from '../i18n';

export interface SaveLogEntry { at: number; how: 'gallery' | 'tree' | 'copy'; file: string; why: string; step?: string; tech?: string; where?: string }
const KEY = 'kt.capture.saveLog'; const MAX = 60;

export function saveLog(): SaveLogEntry[] { try { const x = JSON.parse(localStorage.getItem(KEY) ?? '[]') as SaveLogEntry[]; return Array.isArray(x) ? x.filter((e) => e && typeof e.file === 'string') : []; } catch { return []; } }
export function logSaveFailures(es: Omit<SaveLogEntry, 'at'>[], now = Date.now()): void {
  if (!es.length) return; const all = [...saveLog(), ...es.map((e) => ({ ...e, at: now }))].slice(-MAX);
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* full or private */ }
}
export function clearSaveLog(): void { try { localStorage.removeItem(KEY); } catch { /* private */ } }
/** The log as plain text (what «Copy» puts on the clipboard). */
export function saveLogText(es: SaveLogEntry[] = saveLog()): string {
  return es.map((e) => `${new Date(e.at).toISOString()} ${e.how} «${e.file}» — ${e.why}${e.step ? ` [${e.step}]` : ''}${e.tech ? `\n    ${e.tech}` : ''}${e.where ? `\n    ${e.where}` : ''}`).join('\n');
}
/** The log in a sheet: newest first, «Copy» and «Clear». */
export function openSaveLog(): void {
  const sh = openSheet(t('capSaveLog'), t('close'), { stack: true }); sh.el.classList.add('cap-savelog-sheet');
  const draw = () => {
    const es = saveLog().slice().reverse();
    sh.body.replaceChildren(es.length ? h('pre', { class: 'cap-savelog', dir: 'ltr' }, saveLogText(es)) : h('p', { class: 'hint' }, t('capSaveLogEmpty')));
    sh.actions.replaceChildren(
      h('button', { type: 'button', class: 'btn', 'data-act': 'log-clear', disabled: !es.length, onclick: () => { clearSaveLog(); draw(); } }, icon('trash'), h('span', null, t('capSaveLogClear'))),
      h('button', { type: 'button', class: 'btn primary', 'data-act': 'log-copy', disabled: !es.length, onclick: () => void navigator.clipboard?.writeText(saveLogText(saveLog())).then(() => toast(t('copied')), () => undefined) }, icon('copy'), h('span', null, t('copy'))));
  };
  sh.actions.classList.add('cap-actions'); draw();
}
