// Settings → Backup (H13a): saving and restoring by sections. Saving: a switch per section this device holds (how
// many entries each), all on but «Sign-ins», which is off and flagged — the file would then let anyone sign in as the
// reader. Restoring: the sections the chosen file holds, the same switches (Sign-ins again off), how many entries it
// writes and how many differ from what is here; then the restore with «Undo restore» after the reload (backup.ts).
// Either kind of file is read (the old «settings» one too). Loaded only when one of the two buttons is pressed.
import { h, icon, openSheet, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import * as B from '../backup';

const label = (k: B.SectionKey) => t(`bkSec_${k}` as 'bkSec_settings');
const hint = (k: B.SectionKey) => t(`bkSecHint_${k}` as 'bkSecHint_settings');

/** The section switches: each section's name, its hint and count; Sign-ins off and flagged. */
function switches(counts: Partial<Record<B.SectionKey, number>>, onChange: () => void): { el: HTMLElement; chosen: () => B.SectionKey[] } {
  const on = new Map<B.SectionKey, boolean>();
  const rows = B.SECTION_KEYS.filter((k) => (counts[k] ?? 0) > 0).map((k) => {
    on.set(k, k !== 'signins');
    const input = h('input', { type: 'checkbox', role: 'switch', checked: k !== 'signins', 'data-sec': k, onchange: (e: Event) => { on.set(k, (e.target as HTMLInputElement).checked); onChange(); } });
    const warn = k === 'signins';
    return h('label', { class: 'row switch-row bk-sec' + (warn ? ' bk-warn' : ''), 'data-sec': k },
      h('span', null, warn ? icon('alert') : null, h('b', { dir: 'auto' }, label(k)), ' ', h('span', { class: 'bk-count', dir: 'ltr' }, localDigits(counts[k] ?? 0)), h('small', { class: 'src', dir: 'auto' }, hint(k))), input);
  });
  return { el: h('div', { class: 'bk-secs' }, ...rows), chosen: () => [...on].filter(([, v]) => v).map(([k]) => k) };
}

export function saveBackupSheet(version: string): void {
  const counts = B.sectionCounts(true);
  const sh = openSheet(t('backupSave'), t('cancel')); sh.el.classList.add('bk-sheet');
  const go = h('button', { type: 'button', class: 'btn primary', 'data-act': 'save' }, icon('download'), t('bkSaveGo')) as HTMLButtonElement;
  const sw = switches(counts, () => { go.disabled = !sw.chosen().length; });
  go.onclick = async () => {
    const chosen = sw.chosen(); if (!chosen.length) return;
    go.disabled = true; go.setAttribute('aria-busy', 'true');
    try { if (await B.saveSectionedBackup(version, chosen)) { sh.close(); toast(t('backupMade')); } } catch (e) { toast(String((e as Error).message ?? e), 'error'); } finally { go.disabled = false; go.removeAttribute('aria-busy'); }
  };
  sh.body.append(h('p', { class: 'hint', dir: 'auto' }, t('bkSaveHint')), sw.el);
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => sh.close() }, t('cancel')), go);
}

/** While the library comes in, work after work: what the sheet's place says of it. */
function busy(): (n: number) => void { const sh = openSheet(t('restoreAskTitle'), '', { stack: true }); const p = h('p', { class: 'hint', role: 'status', dir: 'auto' }, t('bkLibraryIn', { n: localDigits(0) })); sh.body.append(p); return (n) => { if (n < 0) sh.close(); else p.textContent = t('bkLibraryIn', { n: localDigits(n) }); }; }
/** A file chosen and read; the sheet of its sections; restored and reloaded (or nothing, cancelled). */
export function restoreBackupPick(): void {
  const fi = h('input', { type: 'file', accept: '.json,.gz,application/json,application/gzip,application/x-gzip,application/octet-stream' }) as HTMLInputElement;
  fi.onchange = async () => {
    const f = fi.files?.[0]; if (!f) return;
    let b: B.ReadBackup; try { b = await (await import('../backupStream')).openBackup(f); } catch { toast(t('backupNotOurs'), 'error'); return; }
    restoreSheet(b);
  };
  fi.click();
}
export function restoreSheet(b: B.ReadBackup): void {
  const counts = B.fileSections(b);
  const sh = openSheet(t('restoreAskTitle'), t('cancel'), { stack: true }); sh.el.classList.add('confirm-sheet', 'bk-sheet');
  const said = h('p', { dir: 'auto', class: 'bk-said' });
  const go = h('button', { type: 'button', class: 'btn primary', 'data-act': 'restore' }, t('restoreAskGo')) as HTMLButtonElement;
  const tell = () => {
    const chosen = sw.chosen(); const plan = B.restorePlan(B.pickSections(b.data, chosen), b.kr);
    const sg = chosen.includes('signins') ? counts.signins ?? 0 : 0;
    said.textContent = t('restoreAskBody', { n: localDigits(plan.keys.length + sg), d: localDigits(plan.differ + sg) }); go.disabled = !chosen.length;
  };
  const sw = switches(counts, tell); tell();
  go.onclick = async () => {
    const chosen = sw.chosen(); sh.close(); const data = B.pickSections(b.data, chosen);
    let n = B.applyRestore(data, b.kr);
    if (chosen.includes('signins') && b.signins) n += B.applySignIns(b.signins);
    if (b.kept) await Promise.race([import('../backupKept').then((K) => K.putKept(b.kept, data, chosen.includes('lists'))), new Promise((r) => setTimeout(r, 8000))]).catch((e) => toast(String((e as Error).message ?? e), 'error'));
    if (b.more && chosen.includes('lists')) { const say = busy(); await import('../backupStream').then((S) => S.bring(b.more!, (k) => say(k))).catch((e) => toast(String((e as Error).message ?? e), 'error')); say(-1); }
    else await import('../manga/keep').then((m) => m.unpackKeep(chosen.includes('lists') ? b.manga : null)).catch(() => undefined);
    toast(t('backupRestored', { n: localDigits(n) })); setTimeout(() => location.reload(), 900);
  };
  sh.body.append(said, sw.el, h('p', { class: 'hint', dir: 'auto' }, t('restoreAskUndo')));
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => sh.close() }, t('cancel')), go);
}
