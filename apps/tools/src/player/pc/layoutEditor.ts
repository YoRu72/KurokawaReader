// A computer's player layout edited over the video: the bars drawn as their seven slots (top left and right, either
// side of the seek bar, bottom left, centre and right), each button dragged to any slot or onto Hidden; a click
// selects one to move with the arrows or send to a slot. Shells to start from (Classic, Centred, Compact left,
// Minimal) and the reader's own saved layouts. Done keeps it (prefs.pcSlots), Cancel or Escape leaves it as it was.
// The mock runs left to right in every language, like the bars it stands for. Styles: styles/layoutEditor.css.
import { h, icon, iconButton, toast } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { getPrefs, updatePrefs } from '../prefs';
import { pushLayer } from '../../ui/backstack';
import { classicLayout, pcLayout, type Controls } from '../controls';
import { FIXED_IDS, KEEP, PRESET_IDS, SLOTS, layoutKey, moveInSlot, placeControl, presetPlaces, sanitizeProfiles, sanitizeSlots, type PcPlace, type PlayerSlot, type PresetId } from '../pcSlots';
import type { PlayerApi } from '../core';
import css from '../../styles/layoutEditor.css' with { type: 'text' };

type Drop = PlayerSlot | 'hidden';
const DRAG_PX = 6;
/** Saved layouts kept at most: one past it is refused, never the oldest dropped. */
export const MAX_PROFILES = 30;
const PRESET_KEY: Record<PresetId, string> = { classic: 'lyClassic', centred: 'lyCentred', left: 'lyLeft', minimal: 'lyMinimal' };
const SLOT_KEY: Record<PlayerSlot, string> = { 'top-left': 'lySlotTopLeft', 'top-right': 'lySlotTopRight', 'seek-leading': 'lySlotSeekLead', 'seek-trailing': 'lySlotSeekTrail', 'bottom-left': 'lySlotBottomLeft', 'bottom-center': 'lySlotBottomCenter', 'bottom-right': 'lySlotBottomRight' };
/** The bars' own parts: an icon (or a word) and a label. */
const PART: Record<string, [string, string]> = {
  back: ['chevronLeft', 'back'], title: ['type', 'lyPartTitle'], 'subs-menu': ['subtitles', 'navSubs'], 'audio-menu': ['music', 'audioTracks'], batch: ['list', 'episodes'],
  clock: ['clock', 'lyPartClock'], more: ['more', 'more'], 'time-start': ['', 'lyPartTimeStart'], 'time-end': ['', 'lyPartTimeEnd'], lock: ['lock', 'lockScreen'],
  prev: ['chevronLeft', 'previous'], 'seek-back': ['rewind', 'lyPartSeekBack'], 'play-pause': ['play', 'lyPartPlay'], 'seek-forward': ['fastForward', 'lyPartSeekFwd'], next: ['chevronRight', 'next'],
  volume: ['volume', 'volume'], custom: ['plus', 'customButtons'], 'tools-grid': ['grid', 'playerTools'], fullscreen: ['fullscreen', 'fullscreen'],
};
const SAME_AS_PART = new Set(['lock', 'audio', 'subs', 'episodes']);
const TIME_WORD: Record<string, string> = { 'time-start': '0:12', 'time-end': '−21:48' };

/** Where a drop at (x, y) lands: the nearest slot within 48 px, before the first button whose middle is past x. */
export function dropAt(root: HTMLElement, x: number, y: number, dragging: string): { slot: Drop; before: string | null } | null {
  let zone: HTMLElement | null = null; let best = Infinity;
  for (const z of root.querySelectorAll<HTMLElement>('[data-drop-slot]')) {
    const r = z.getBoundingClientRect(); const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0; const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
    const d = Math.hypot(dx, dy); if (d < best) { best = d; zone = z; }
  }
  if (!zone || best > 48) return null;
  const items = [...zone.querySelectorAll<HTMLElement>('[data-drag-id]')].filter((el) => el.dataset.dragId !== dragging);
  const before = items.find((el) => { const r = el.getBoundingClientRect(); return y < r.top || (y <= r.bottom && x < r.left + r.width / 2); });
  return { slot: zone.dataset.dropSlot as Drop, before: before?.dataset.dragId ?? null };
}

export function openLayoutEditor(api: PlayerApi, ctl: Controls): void {
  const { root } = api; if (root.querySelector('.kt-lyed')) return;
  if (!document.getElementById('lyed-css')) document.head.append(h('style', { id: 'lyed-css' }, css as unknown as string));
  const P0 = getPrefs(); const classic = () => classicLayout(getPrefs());
  let draft: PcPlace[] = pcLayout(P0).map((c) => ({ ...c }));
  let active = P0.pcProfile ?? (P0.pcSlots?.length ? '' : 'classic');
  let profiles = sanitizeProfiles(P0.pcProfiles, classic());
  let selected: string | null = null;
  const tools = () => ctl.here();
  const labelOf = (id: string) => { const p = PART[id]; if (p) return t(p[1] as 'back'); return ctl.all.find((x) => x.id === id)?.label ?? id; };
  // (Tools that do what a bar part does — the lock (the same id), the sound and subtitle menus, the episodes — are
  // not offered twice in Hidden; one already placed by the bar's prefs still shows where it is.)
  const known = () => [...new Set([...FIXED_IDS, ...tools().map((x) => x.id).filter((id) => !SAME_AS_PART.has(id))])];

  const item = (id: string): HTMLElement => {
    const x = ctl.all.find((c) => c.id === id); const p = PART[id];
    const face = TIME_WORD[id] ? h('b', { class: 'kt-lyed-word' }, TIME_WORD[id]) : p ? icon(p[0]) : x?.text ? h('b', { class: 'kt-lyed-word' }, x.text) : icon(x?.icon || 'more');
    const b = h('button', { type: 'button', class: 'kt-lyed-item' + (selected === id ? ' sel' : '') + (KEEP.includes(id) ? ' keep' : ''), 'data-drag-id': id, 'aria-pressed': String(selected === id), title: labelOf(id) },
      face, h('span', { class: 'kt-lyed-name', dir: 'auto' }, labelOf(id)));
    b.addEventListener('pointerdown', (e) => begin(id, e));
    b.addEventListener('click', () => { if (performance.now() - droppedAt < 250) return; selected = selected === id ? null : id; draw(); });
    return b;
  };
  const zone = (s: Drop, cls = ''): HTMLElement => {
    const ids = s === 'hidden' ? known().filter((id) => !draft.some((c) => c.id === id && !c.hidden)) : draft.filter((c) => c.slot === s && !c.hidden).sort((a, b) => a.order - b.order).map((c) => c.id);
    return h('div', { class: `kt-lyed-zone ${cls}`, 'data-drop-slot': s, 'aria-label': s === 'hidden' ? t('lyHidden') : t(SLOT_KEY[s] as 'back') },
      ...(ids.length ? ids.map(item) : [h('span', { class: 'kt-lyed-empty' }, s === 'hidden' ? t('lyHiddenEmpty') : t(SLOT_KEY[s] as 'back'))]));
  };

  // ---- the frame: the head (shells, my layouts), the mock bars over a picture, Hidden, the selection's actions
  const shells = h('div', { class: 'kt-lyed-chips', role: 'group', 'aria-label': t('lyShells') });
  const mine = h('div', { class: 'kt-lyed-chips', role: 'group', 'aria-label': t('lyMyLayouts') });
  const nameIn = h('input', { type: 'text', class: 'kt-lyed-name-in', maxlength: '40', placeholder: t('lyNamePh'), 'aria-label': t('lyNamePh') }) as HTMLInputElement;
  const saveAs = h('button', { type: 'button', class: 'btn tonal small', onclick: () => saveNew() }, icon('bookmarkAdd'), t('lySaveAs'));
  // (Another player's profile menu: the saved layout in use renamed; a layout written to a file and read back.)
  const renameBtn = h('button', { type: 'button', class: 'btn text small', 'data-act': 'rename', onclick: () => rename() }, icon('pencil'), t('lyRename'));
  const fileIn = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => void importFile() }) as HTMLInputElement;
  const fileRow = h('span', { class: 'kt-lyed-files' },
    h('button', { type: 'button', class: 'btn text small', 'data-act': 'export', onclick: () => void exportFile() }, icon('download'), t('lyExport')),
    h('button', { type: 'button', class: 'btn text small', 'data-act': 'import', onclick: () => fileIn.click() }, icon('upload'), t('lyImport')), fileIn);
  const stage = h('div', { class: 'kt-lyed-stage', dir: 'ltr' });
  const tray = h('div', { class: 'kt-lyed-tray' });
  const inspector = h('div', { class: 'kt-lyed-insp' });
  const done = h('button', { type: 'button', class: 'btn filled', 'data-act': 'done', onclick: () => finish(true) }, t('lyDone'));
  const panel = h('div', { class: 'kt-lyed-panel' },
    h('div', { class: 'kt-lyed-head' }, h('h2', null, icon('layout'), t('lyEditTitle')), h('p', { class: 'hint' }, t('lyHint'))),
    h('div', { class: 'kt-lyed-row' }, h('span', { class: 'kt-lyed-k' }, t('lyShells')), shells),
    h('div', { class: 'kt-lyed-row' }, h('span', { class: 'kt-lyed-k' }, t('lyMyLayouts')), mine, h('span', { class: 'kt-lyed-saveas' }, nameIn, saveAs, renameBtn), fileRow),
    stage, inspector, tray,
    h('div', { class: 'kt-lyed-actions' },
      h('button', { type: 'button', class: 'btn text', 'data-act': 'reset', onclick: () => { draft = classic(); active = 'classic'; selected = null; draw(); } }, icon('undo'), t('lyReset')),
      h('span', { class: 'grow' }),
      h('button', { type: 'button', class: 'btn text', 'data-act': 'cancel', onclick: () => finish(false) }, t('lyCancel')), done));
  const ov = h('div', { class: 'kt-lyed', 'data-layout-editor': '', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('lyEditTitle') }, panel);

  function draw() {
    shells.replaceChildren(...PRESET_IDS.map((id) => h('button', { type: 'button', class: 'chip small' + (active === id ? ' on' : ''), 'aria-pressed': String(active === id), 'data-shell': id,
      onclick: () => { draft = presetPlaces(id, classic()); active = id; selected = null; draw(); } }, t(PRESET_KEY[id] as 'back'))));
    mine.replaceChildren(...(profiles.length ? profiles.map((p) => h('span', { class: 'kt-lyed-mine' + (active === p.id ? ' on' : '') },
      h('button', { type: 'button', class: 'chip small' + (active === p.id ? ' on' : ''), 'aria-pressed': String(active === p.id), 'data-profile': p.id, dir: 'auto',
        onclick: () => { draft = sanitizeSlots(p.places, classic()); active = p.id; selected = null; draw(); } }, p.name),
      iconButton('close', t('lyDeleteLayout', { name: p.name }), () => { profiles = profiles.filter((q) => q.id !== p.id); if (active === p.id) active = ''; draw(); })))
      : [h('span', { class: 'kt-lyed-empty' }, t('lyNoLayouts'))]));
    renameBtn.hidden = !profiles.some((p) => p.id === active);
    // (The mock: the top bar's two ends, the seek row around a bar, the control row's three groups — over a dimmed frame.)
    stage.replaceChildren(
      h('div', { class: 'kt-lyed-bar top' }, zone('top-left', 'l'), zone('top-right', 'r')),
      h('div', { class: 'kt-lyed-mid' }, icon('playCircle')),
      h('div', { class: 'kt-lyed-bar seek' }, zone('seek-leading', 'l'), h('span', { class: 'kt-lyed-seek', 'aria-hidden': 'true' }, h('i')), zone('seek-trailing', 'r')),
      h('div', { class: 'kt-lyed-bar bottom' }, zone('bottom-left', 'l'), zone('bottom-center', 'c'), zone('bottom-right', 'r')));
    tray.replaceChildren(h('span', { class: 'kt-lyed-k' }, icon('eyeOff'), t('lyHidden')), zone('hidden', 'tray'));
    drawInspector();
  }
  function drawInspector() {
    const id = selected; const at = id ? draft.find((c) => c.id === id && !c.hidden) : undefined;
    if (!id) { inspector.replaceChildren(); inspector.hidden = true; return; }
    inspector.hidden = false;
    const put = (to: Drop) => { draft = placeControl(draft, id, to, null); if (to === 'hidden') selected = null; markEdited(); draw(); };
    inspector.replaceChildren(h('b', { class: 'kt-lyed-k', dir: 'auto' }, labelOf(id)),
      // (The arrows as the mock runs: left to right in every language.)
      ...(at ? [h('span', { class: 'kt-lyed-arrows', dir: 'ltr' }, iconButton('chevronLeft', t('lyEarlier'), () => { draft = moveInSlot(draft, id, -1); markEdited(); draw(); }), iconButton('chevronRight', t('lyLater'), () => { draft = moveInSlot(draft, id, 1); markEdited(); draw(); }))] : []),
      h('span', { class: 'kt-lyed-k' }, t('lyMoveTo')),
      ...SLOTS.map((s) => h('button', { type: 'button', class: 'chip small' + (at?.slot === s ? ' on' : ''), 'data-to': s, onclick: () => put(s) }, t(SLOT_KEY[s] as 'back'))),
      ...(at && !KEEP.includes(id) ? [h('button', { type: 'button', class: 'chip small', 'data-to': 'hidden', onclick: () => put('hidden') }, icon('eyeOff'), t('lyHide'))] : []));
  }
  /** A change by hand: the layout is the reader's own now (a saved one of theirs keeps its name — Done updates it). */
  const markEdited = () => { if (!profiles.some((p) => p.id === active)) active = ''; };
  // (Saving, importing, renaming and deleting stay in the draft: Done writes them with the layout, Cancel drops them.)
  const full = () => { if (profiles.length < MAX_PROFILES) return false; toast(t('lyTooMany', { n: localDigits(MAX_PROFILES) }), 'error'); return true; };
  function saveNew() {
    const name = nameIn.value.trim(); if (!name) { nameIn.focus(); return; } if (full()) return;
    const p = { id: `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: name.slice(0, 40), places: draft.map((c) => ({ ...c })) };
    profiles = [...profiles, p]; active = p.id; nameIn.value = ''; toast(t('lySaved', { name: p.name })); draw();
  }
  function rename() {
    const name = nameIn.value.trim().slice(0, 40); const p = profiles.find((q) => q.id === active); if (!p) return; if (!name) { nameIn.focus(); return; }
    profiles = profiles.map((q) => (q.id === p.id ? { ...q, name } : q)); nameIn.value = ''; toast(t('lySaved', { name })); draw();
  }
  /** The layout on screen as a file: its name (the saved one's, else the shell's) and its places. */
  async function exportFile() {
    const p = profiles.find((q) => q.id === active); const name = p?.name ?? (PRESET_IDS.includes(active as PresetId) ? t(PRESET_KEY[active as PresetId] as 'back') : t('lyEditTitle'));
    const { saveText } = await import('../../native');
    const at = await saveText(`${name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'layout'}.json`, JSON.stringify({ kind: 'kurokawa-player-layout', version: 1, name, places: draft }, null, 2), 'application/json').catch(() => null);
    if (at) toast(t('lyExported', { name }));
  }
  /** A layout file read back: kept as a saved layout of its own (a name taken twice gets a number) and put on screen. */
  async function importFile() {
    const f = fileIn.files?.[0]; fileIn.value = ''; if (!f) return;
    let x: { kind?: string; name?: unknown; places?: unknown } | null = null; try { x = JSON.parse(await f.text()); } catch { x = null; }
    if (!x || x.kind !== 'kurokawa-player-layout' || !Array.isArray(x.places) || !x.places.length) { toast(t('lyImportBad'), 'error'); return; }
    if (full()) return;
    const base = (typeof x.name === 'string' && x.name.trim() ? x.name.trim() : f.name.replace(/\.json$/i, '')).slice(0, 36);
    let name = base; for (let n = 2; profiles.some((q) => q.name === name); n++) name = `${base} ${n}`;
    const p = { id: `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, places: sanitizeSlots(x.places, classic()) };
    profiles = [...profiles, p]; active = p.id; draft = p.places.map((c) => ({ ...c })); selected = null; toast(t('lySaved', { name })); draw();
  }
  function finish(keep: boolean) {
    popBack();
    if (keep) {
      const P = getPrefs(); const same = layoutKey(draft) === layoutKey(classicLayout(P));
      profiles = profiles.map((p) => (p.id === active ? { ...p, places: draft.map((c) => ({ ...c })) } : p));
      // (The classic shell untouched: no saved slots — the bar's prefs go on placing the tools.)
      updatePrefs({ pcSlots: same && (active === 'classic' || active === '') ? undefined : draft, pcProfile: same && active === '' ? 'classic' : active, pcProfiles: profiles });
      api.redraw();
    }
    window.removeEventListener('keydown', onKey, true); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancelDrag);
    ghost.remove(); ov.remove();
  }

  // ---- dragging (a short press still selects)
  let pending: { id: string; x: number; y: number } | null = null; let dragging: string | null = null; let droppedAt = 0; let target: ReturnType<typeof dropAt> = null;
  const ghost = h('div', { class: 'kt-lyed-ghost', 'aria-hidden': 'true' });
  function begin(id: string, e: PointerEvent) { if (e.button !== 0) return; pending = { id, x: e.clientX, y: e.clientY }; }
  const mark = () => {
    ov.querySelectorAll('.over, .before').forEach((el) => el.classList.remove('over', 'before'));
    if (!target) return; ov.querySelector(`[data-drop-slot="${target.slot}"]`)?.classList.add('over');
    if (target.before) ov.querySelector(`[data-drop-slot="${target.slot}"] [data-drag-id="${CSS.escape(target.before)}"]`)?.classList.add('before');
  };
  function move(e: PointerEvent) {
    if (!pending) return;
    if (!dragging && Math.hypot(e.clientX - pending.x, e.clientY - pending.y) < DRAG_PX) return;
    if (!dragging) { dragging = pending.id; ghost.textContent = labelOf(dragging); document.body.append(ghost); ov.classList.add('dragging'); }
    e.preventDefault(); ghost.style.left = `${e.clientX}px`; ghost.style.top = `${e.clientY}px`;
    target = dropAt(ov, e.clientX, e.clientY, dragging); mark();
  }
  function up() {
    const id = dragging; pending = null; if (!id) return;
    droppedAt = performance.now(); dragging = null; ghost.remove(); ov.classList.remove('dragging');
    if (target) { draft = placeControl(draft, id, target.slot, target.before); selected = target.slot === 'hidden' ? null : id; markEdited(); }
    target = null; draw();
  }
  function cancelDrag() { pending = null; dragging = null; target = null; ghost.remove(); ov.classList.remove('dragging'); mark(); }
  // (The player's keys rest while the editor is open; Escape cancels a drag, else the editor; the arrows move the selection.)
  function onKey(e: KeyboardEvent) {
    if (!ov.isConnected) return;
    const typing = e.target === nameIn;
    // (The name field's Enter saves — its own listener never hears it, stopped here at the window.)
    if (typing && e.key === 'Enter') { e.preventDefault(); saveNew(); }
    else if (e.key === 'Escape') { e.preventDefault(); if (dragging) cancelDrag(); else finish(false); }
    else if (!typing && selected && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); draft = moveInSlot(draft, selected, e.key === 'ArrowLeft' ? -1 : 1); markEdited(); draw(); (ov.querySelector(`[data-drag-id="${CSS.escape(selected)}"]`) as HTMLElement | null)?.focus(); }
    else if (!typing && selected && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); draft = placeControl(draft, selected, 'hidden', null); selected = null; markEdited(); draw(); }
    e.stopImmediatePropagation();
  }
  window.addEventListener('keydown', onKey, true); window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancelDrag);
  // (Back — a mouse's, a remote's, a controller's B — cancels the editor, not the player under it.)
  const popBack = pushLayer({ kind: 'editor', name: 'pc-layout-editor', on: () => ov.isConnected, back: () => { finish(false); return true; } });
  draw(); root.append(ov); done.focus();
}
