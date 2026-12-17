// Settings → Player → Shortcuts (PL1, a computer only): every player action with its keys, by group; a key changed by
// pressing the new one (Esc cancels, Backspace clears), a key another action has said in the row itself — «X is used
// for Y. Press another key or cancel.», with Swap — while it still waits for a key (another player's), the keys the
// system or the app keep refused with the reason, Reset per row, «Reset all shortcuts» with Undo, a search field.
// Kept on this device (keyTable.ts).
import { h, icon, toast } from '../ui/dom';
import { t } from '../i18n';
import { offerUndo } from '../ui/undo';
import * as KT from './keyTable';
import * as AK from '../ui/appKeyTable';

/** One table of keys as the editor works it: the player's (keyTable.ts) or the app's own (ui/appKeyTable.ts). */
interface Table {
  rows: { id: string; group: string; label: string; fixed?: boolean }[]; groups: string[];
  keysOf(c: KT.Custom): Record<string, string[]>; collisions(c: KT.Custom): Record<string, string[]>;
  rebind(c: KT.Custom, id: string, combo: string, slot: number): { custom: KT.Custom; conflict?: string; reserved?: string };
  swap(c: KT.Custom, id: string, combo: string, slot: number, other: string): KT.Custom; clearKey(c: KT.Custom, id: string, slot: number): KT.Custom; resetKey(c: KT.Custom, id: string): KT.Custom;
  load(): KT.Custom; save(c: KT.Custom): void; comboLabel(c: string): string;
}
const PLAYER: Table = { rows: KT.KEY_ACTIONS, groups: KT.KEY_GROUPS, keysOf: KT.keysOf, collisions: KT.collisions, rebind: KT.rebind, swap: KT.swap, clearKey: KT.clearKey, resetKey: KT.resetKey, load: KT.loadKeys, save: KT.saveKeys, comboLabel: KT.comboLabel };
// (H15b: the app's keys — the search, the places, full screen, the size — in a group of their own, first.)
const APP: Table = { rows: AK.APP_ACTIONS.map((a) => ({ ...a, group: 'app' })), groups: ['app'], keysOf: AK.appKeysOf, collisions: AK.appCollisions, rebind: AK.appRebind, swap: AK.appSwap, clearKey: AK.appClearKey, resetKey: AK.appResetKey, load: AK.loadAppKeys, save: AK.saveAppKeys, comboLabel: AK.appComboLabel };

const label = (id: string, tb: Table = PLAYER) => { const a = tb.rows.find((x) => x.id === id); return a ? t(a.label as 'scPlayPause') : id; };
/** The player's actions a phone has no use for: a Windows computer's mpv (RTX Video HDR, Super Resolution, HDR to SDR). */
const PC_ONLY = new Set(['rtxHdr', 'rtxVsr', 'hdrToSdr']);
/** Whether this computer is Windows (its PrintScreen may be kept by the system's own screenshot). */
const windows = () => /Win/i.test(navigator.platform || navigator.userAgent);

/** `phone` (Android): only the player's keys that a Bluetooth or USB keyboard, a TV box's remote or a controller can
 *  press there — not the app's own computer keys, not the Windows-only ones —, under a heading that says so. */
export function shortcutRows(o: { phone?: boolean } = {}): HTMLElement {
  const tables: Table[] = o.phone ? [{ ...PLAYER, rows: PLAYER.rows.filter((a) => !PC_ONLY.has(a.id)) }] : [APP, PLAYER];
  const customs = new Map<Table, KT.Custom>(tables.map((tb) => [tb, tb.load()])); KT.setKeyWords({ Space: t('kbSpace') });
  const q = h('input', { type: 'search', class: 'search-input small', dir: 'auto', placeholder: t('scSearch'), 'aria-label': t('scSearch') }) as HTMLInputElement;
  const list = h('div', { class: 'kt-keys' });
  const box = h('div', { class: 'kt-keys-box', 'data-row': 'shortcuts' });
  const save = (tb: Table, c: KT.Custom) => { customs.set(tb, c); warn = null; tb.save(c); draw(); };
  let capturing: (() => void) | null = null;
  /** A key another action has: said in that row, the capture still waiting. */
  let warn: { tb: Table; id: string; combo: string; slot: number; other: string } | null = null;
  const rowSel = (tb: Table, id: string) => `.kt-key-row[data-table="${tb === APP ? 'app' : 'player'}"][data-action="${id}"]`;
  /** The «press a key» capture on a chip: the next key decides. */
  const capture = (tb: Table, chip: HTMLButtonElement, id: string, slot: number) => {
    capturing?.(); chip.classList.add('capturing'); chip.textContent = t('scPress'); chip.setAttribute('aria-live', 'polite');
    const stop = () => { window.removeEventListener('keydown', onDown, true); window.removeEventListener('keyup', onUp, true); capturing = null; };
    const take = (combo: string) => {
      stop();
      const r = tb.rebind(customs.get(tb)!, id, combo, slot);
      if (r.reserved) { toast(t(r.reserved as 'scReservedApp'), 'error'); draw(); return; }
      if (r.conflict) { warn = { tb, id, combo: tb === APP && id === 'goPlace' ? AK.placeForm(combo) : combo, slot, other: r.conflict }; draw(); const c = list.querySelector<HTMLButtonElement>(`${rowSel(tb, id)} .kt-key-chip[data-slot="${slot}"]`); if (c) capture(tb, c, id, slot); return; }
      save(tb, r.custom);
    };
    // (Settings left with the mouse while a chip waits: the capture ends and the key goes where it was meant to, not
    // into a shortcut no one sees.)
    const gone = () => { if (box.isConnected) return false; stop(); return true; };
    const onDown = (e: KeyboardEvent) => {
      if (gone()) return;
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape' && !e.ctrlKey && !e.shiftKey && !e.altKey) { stop(); warn = null; draw(); return; }
      if (e.key === 'Backspace' && !e.ctrlKey && !e.shiftKey && !e.altKey) { stop(); save(tb, tb.clearKey(customs.get(tb)!, id, slot)); return; }
      const c = KT.comboOf(e); if (c) { if (/PrintScreen$/.test(c)) try { localStorage.setItem('kt.player.printSeen', '1'); } catch { /* private */ } take(c); }
    };
    // (PrintScreen: often only its key-up reaches the page.)
    const onUp = (e: KeyboardEvent) => { if (gone()) return; if (e.key !== 'PrintScreen' && e.code !== 'PrintScreen') return; e.preventDefault(); const c = KT.comboOf(e); if (c) { try { localStorage.setItem('kt.player.printSeen', '1'); } catch { /* private */ } take(c); } };
    window.addEventListener('keydown', onDown, true); window.addEventListener('keyup', onUp, true); capturing = () => { stop(); };
  };
  const draw = () => {
    const k = q.value.trim().toLowerCase(); list.replaceChildren();
    for (const tb of tables) {
      const custom = customs.get(tb)!; const tbl = tb.keysOf(custom); const lostAll = tb.collisions(custom); const tname = tb === APP ? 'app' : 'player';
      for (const g of tb.groups) {
        const rows = tb.rows.filter((a) => a.group === g).filter((a) => !k || label(a.id, tb).toLowerCase().includes(k) || tbl[a.id].some((c) => tb.comboLabel(c).toLowerCase().includes(k)));
        if (!rows.length) continue;
        list.append(h('h4', { class: 'kt-keys-group' }, t(`scGroup_${g}` as 'scGroup_playback')));
        for (const a of rows) {
          const keys = tbl[a.id]; const changed = !!custom[a.id];
          const chips = a.fixed ? [h('kbd', { dir: 'ltr', title: t('scFixed') }, a.id === 'seekPercent' ? '0–9' : keys.map(tb.comboLabel).join(' / '))]
            : [...keys.map((c, i) => { const b = h('button', { type: 'button', class: 'kt-key-chip', dir: 'ltr', 'data-key': c, 'data-slot': String(i), 'aria-label': `${label(a.id, tb)}: ${tb.comboLabel(c)}` }, tb.comboLabel(c)) as HTMLButtonElement; b.addEventListener('click', () => capture(tb, b, a.id, i)); return b; }),
              (() => { const b = h('button', { type: 'button', class: 'kt-key-chip add', 'data-slot': String(keys.length), 'aria-label': `${label(a.id, tb)}: ${t('scAddKey')}`, title: t('scAddKey') }, icon('plus')) as HTMLButtonElement; b.addEventListener('click', () => capture(tb, b, a.id, keys.length)); return b; })()];
          const lost = lostAll[a.id];
          const note = lost?.length ? h('small', { class: 'hint kt-keys-note kt-keys-flag', role: 'note' }, t('scFlagged', { key: lost.map(tb.comboLabel).join(' / ') }))
            : a.id === 'savePicture' && windows() && !localStorage.getItem('kt.player.printSeen') ? h('small', { class: 'hint kt-keys-note' }, t('scPrintTaken'))
            : a.id === 'goPlace' ? h('small', { class: 'hint kt-keys-note' }, t('akGoPlaceHint')) : null;
          const w = warn?.tb === tb && warn.id === a.id ? warn : null;
          const said = w ? h('span', { class: 'kt-keys-conflict', role: 'alert' }, h('span', null, t('scConflictWarn', { key: tb.comboLabel(w.combo), x: label(w.other, tb) })),
            h('span', { class: 'kt-keys-conflict-acts' }, h('button', { type: 'button', class: 'btn text small', 'data-act': 'cancel', onclick: () => { capturing?.(); warn = null; draw(); } }, t('cancel')),
              h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'swap', onclick: () => { capturing?.(); save(tb, tb.swap(customs.get(tb)!, w.id, w.combo, w.slot, w.other)); } }, icon('swap'), t('scSwap')))) : null;
          list.append(h('div', { class: 'row kt-key-row' + (w ? ' warn' : ''), 'data-table': tname, 'data-action': a.id },
            h('span', { class: 'grow' }, label(a.id, tb), note, said),
            h('span', { class: 'kt-key-chips' }, ...chips),
            // (PERF1: Reset in a cell of its own, always there — empty when nothing changed — so no row's keys move.)
            h('span', { class: 'kt-key-reset' }, changed ? h('button', { type: 'button', class: 'btn text small', 'data-act': 'reset', onclick: () => save(tb, tb.resetKey(customs.get(tb)!, a.id)) }, t('scResetOne')) : null)));
        }
      }
    }
  };
  const resetAll = h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'reset-all', onclick: () => {
    const was = new Map(customs); if (![...was.values()].some((c) => Object.keys(c).length)) return;
    const clear = () => { for (const tb of tables) save(tb, {}); };
    clear(); offerUndo(t('scResetAllDone'), () => { for (const [tb, c] of was) save(tb, c); }, clear);
  } }, icon('undo'), t('scResetAll'));
  q.addEventListener('input', draw); draw();
  box.append(...(o.phone ? [h('h4', { class: 'kt-keys-title' }, t('scPhoneKeysTitle')), h('p', { class: 'hint' }, t('scPhoneKeysHint'))] : [h('p', { class: 'hint' }, t('scSettingsHint'), ' ', t('scCtrlDragHint'))]), h('div', { class: 'row-actions' }, q, resetAll), list);
  return box;
}
