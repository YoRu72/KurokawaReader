// Settings → Player → Shortcuts (PL1, a computer only): every player action with its keys, by group; a key changed by
// pressing the new one (Esc cancels, Backspace clears), a key another action has offered to swap, the keys the
// system or the app keep refused with the reason, Reset per row, «Reset all shortcuts» with Undo, a search field.
// Kept on this device (keyTable.ts).
import { h, icon, openSheet, toast } from '../ui/dom';
import { t } from '../i18n';
import { offerUndo } from '../ui/undo';
import * as KT from './keyTable';

const label = (id: string) => { const a = KT.KEY_ACTIONS.find((x) => x.id === id); return a ? t(a.label as 'scPlayPause') : id; };
/** Whether this computer is Windows (its PrintScreen may be kept by the system's own screenshot). */
const windows = () => /Win/i.test(navigator.platform || navigator.userAgent);

export function shortcutRows(): HTMLElement {
  let custom = KT.loadKeys(); KT.setKeyWords({ Space: t('kbSpace') });
  const q = h('input', { type: 'search', class: 'search-input small', dir: 'auto', placeholder: t('scSearch'), 'aria-label': t('scSearch') }) as HTMLInputElement;
  const list = h('div', { class: 'kt-keys' });
  const box = h('div', { class: 'kt-keys-box', 'data-row': 'shortcuts' });
  const save = (c: KT.Custom) => { custom = c; KT.saveKeys(c); draw(); };
  let capturing: (() => void) | null = null;
  /** The «press a key» capture on a chip: the next key decides. */
  const capture = (chip: HTMLButtonElement, id: string, slot: number) => {
    capturing?.(); chip.classList.add('capturing'); chip.textContent = t('scPress'); chip.setAttribute('aria-live', 'polite');
    const stop = () => { window.removeEventListener('keydown', onDown, true); window.removeEventListener('keyup', onUp, true); capturing = null; };
    const take = (combo: string) => {
      stop();
      const r = KT.rebind(custom, id, combo, slot);
      if (r.reserved) { toast(t(r.reserved as 'scReservedApp'), 'error'); draw(); return; }
      if (r.conflict) { conflictSheet(id, combo, slot, r.conflict); draw(); return; }
      save(r.custom);
    };
    const onDown = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape' && !e.ctrlKey && !e.shiftKey && !e.altKey) { stop(); draw(); return; }
      if (e.key === 'Backspace' && !e.ctrlKey && !e.shiftKey && !e.altKey) { stop(); save(KT.clearKey(custom, id, slot)); return; }
      const c = KT.comboOf(e); if (c) { if (/PrintScreen$/.test(c)) try { localStorage.setItem('kt.player.printSeen', '1'); } catch { /* private */ } take(c); }
    };
    // (PrintScreen: often only its key-up reaches the page.)
    const onUp = (e: KeyboardEvent) => { if (e.key !== 'PrintScreen' && e.code !== 'PrintScreen') return; e.preventDefault(); const c = KT.comboOf(e); if (c) { try { localStorage.setItem('kt.player.printSeen', '1'); } catch { /* private */ } take(c); } };
    window.addEventListener('keydown', onDown, true); window.addEventListener('keyup', onUp, true); capturing = () => { stop(); };
  };
  const conflictSheet = (id: string, combo: string, slot: number, other: string) => {
    const sh = openSheet(KT.comboLabel(combo), t('cancel'), { stack: true });
    sh.body.append(h('p', { class: 'kt-keys-conflict' }, t('scUsedBy', { x: label(other) })));
    sh.actions.append(h('button', { type: 'button', class: 'btn text', 'data-act': 'cancel', onclick: () => sh.close() }, t('cancel')));
    sh.actions.append(h('button', { type: 'button', class: 'btn primary', 'data-act': 'swap', onclick: () => { sh.close(); save(KT.swap(custom, id, combo, slot, other)); } }, icon('swap'), t('scSwap')));
  };
  const draw = () => {
    const k = q.value.trim().toLowerCase(); const tbl = KT.keysOf(custom); list.replaceChildren();
    // (Group headers stick just under the settings page's own sticky head.)
    const head = document.querySelector<HTMLElement>('.settings-head'); box.style.setProperty('--kt-keys-sticky', `${head ? head.offsetHeight : 0}px`);
    for (const g of KT.KEY_GROUPS) {
      const rows = KT.KEY_ACTIONS.filter((a) => a.group === g).filter((a) => !k || label(a.id).toLowerCase().includes(k) || tbl[a.id].some((c) => KT.comboLabel(c).toLowerCase().includes(k)));
      if (!rows.length) continue;
      list.append(h('h4', { class: 'kt-keys-group' }, t(`scGroup_${g}` as 'scGroup_playback')));
      for (const a of rows) {
        const keys = tbl[a.id]; const changed = !!custom[a.id];
        const chips = a.fixed ? [h('kbd', { dir: 'ltr', title: t('scFixed') }, a.id === 'seekPercent' ? '0–9' : keys.map(KT.comboLabel).join(' / '))]
          : [...keys.map((c, i) => { const b = h('button', { type: 'button', class: 'kt-key-chip', dir: 'ltr', 'data-key': c, 'aria-label': `${label(a.id)}: ${KT.comboLabel(c)}` }, KT.comboLabel(c)) as HTMLButtonElement; b.addEventListener('click', () => capture(b, a.id, i)); return b; }),
            (() => { const b = h('button', { type: 'button', class: 'kt-key-chip add', 'aria-label': `${label(a.id)}: ${t('scAddKey')}`, title: t('scAddKey') }, icon('plus')) as HTMLButtonElement; b.addEventListener('click', () => capture(b, a.id, keys.length)); return b; })()];
        const lost = KT.collisions(custom)[a.id];
        const note = lost?.length ? h('small', { class: 'hint kt-keys-note kt-keys-flag', role: 'note' }, t('scFlagged', { key: lost.map(KT.comboLabel).join(' / ') })) : a.id === 'savePicture' && windows() && !localStorage.getItem('kt.player.printSeen') ? h('small', { class: 'hint kt-keys-note' }, t('scPrintTaken')) : null;
        list.append(h('div', { class: 'row kt-key-row', 'data-action': a.id },
          h('span', { class: 'grow' }, label(a.id), note),
          h('span', { class: 'kt-key-chips' }, ...chips),
          // (PERF1: Reset in a cell of its own, always there — empty when nothing changed — so no row's keys move.)
          h('span', { class: 'kt-key-reset' }, changed ? h('button', { type: 'button', class: 'btn text small', 'data-act': 'reset', onclick: () => save(KT.resetKey(custom, a.id)) }, t('scResetOne')) : null)));
      }
    }
  };
  const resetAll = h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'reset-all', onclick: () => {
    const was = custom; if (!Object.keys(was).length) return; save({}); offerUndo(t('scResetAllDone'), () => save(was), () => save({}));
  } }, icon('undo'), t('scResetAll'));
  q.addEventListener('input', draw); draw();
  box.append(h('p', { class: 'hint' }, t('scSettingsHint'), ' ', t('scCtrlDragHint')), h('div', { class: 'row-actions' }, q, resetAll), list);
  return box;
}
