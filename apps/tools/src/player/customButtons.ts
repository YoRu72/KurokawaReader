// «Your own buttons» (another player's Custom Buttons screen, adapted): each a word on the bar, what a tap does and what
// a hold does (a seek, a speed, a time, A/B, a picture, the next subtitle or sound track, the next line, or any mpv
// command), shown or kept hidden; written to a file and read back, choosing which to take.
import { h, icon, iconButton, pickButton, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { offerUndo } from '../ui/undo';
import { getPrefs, updatePrefs, type CustomAct, type CustomBtn, type CustomDo } from './prefs';
import { customLabel } from './controls';
import { fmtTime, parseTime } from './source';
import { openMenu } from './menu/host';
import { CUSTOM_MAX, exportButtons, importButtons, mergeButtons } from './customCmd';

const WITH_VALUE: CustomAct[] = ['seek', 'speed', 'jump'];
const acts = (): [CustomAct, string][] => [['seek', t('cbSeek')], ['speed', t('cbSpeed')], ['jump', t('cbJump')], ['ab', t('cbAb')], ['shot', t('screenshot')], ['sub', t('cbSub')], ['audio', t('cbAudio')], ['subline', t('subNextLine')], ['mpv', t('cbMpv')]];
const actName = (d: CustomDo): string => { const n = acts().find((a) => a[0] === d.act)?.[1] ?? d.act; return d.act === 'mpv' ? `${n}: ${d.cmd ?? ''}` : WITH_VALUE.includes(d.act) ? `${n} ${d.act === 'jump' ? fmtTime(d.v ?? 0) : localDigits(d.v ?? 0)}` : n; };
const ascii = (s: string) => s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

/** One action's fields: what it does, and its value or command. */
function actField(label: string, withNone: boolean, now: () => number) {
  let act: CustomAct | '' = withNone ? '' : 'seek';
  const val = h('input', { type: 'text', dir: 'ltr', class: 'kt-cb-val', 'aria-label': label }) as HTMLInputElement;
  const hint = h('small', { class: 'src' });
  const fit = (v: CustomAct | '', keep = false) => {
    act = v; val.hidden = !v || !(WITH_VALUE.includes(v) || v === 'mpv'); val.style.width = v === 'mpv' ? '100%' : '7em';
    if (!keep) val.value = v === 'seek' ? '85' : v === 'speed' ? '1.5' : v === 'jump' ? ascii(fmtTime(now())) : '';
    val.placeholder = v === 'mpv' ? 'cycle sub-visibility' : '';
    hint.textContent = v === 'seek' ? t('cbSeekHint') : v === 'speed' ? t('cbSpeedHint') : v === 'jump' ? t('cbJumpHint') : v === 'mpv' ? t('cbMpvHint') : '';
  };
  const opts = [...(withNone ? [['', t('cbNoHold')] as [CustomAct | '', string]] : []), ...acts()] as [CustomAct | '', string][];
  const pick = pickButton(label, opts, act, (v) => fit(v), t('close'));
  fit(act);
  return {
    el: h('div', { class: 'kt-cb-act' }, h('div', { class: 'row' }, h('span', null, label), pick), h('div', { class: 'row' }, hint), val),
    set(d: CustomDo | undefined) { const v = d?.act ?? (withNone ? '' : 'seek'); pick.setValue(v); fit(v, true); val.value = !d ? '' : d.act === 'mpv' ? d.cmd ?? '' : d.act === 'jump' ? ascii(fmtTime(d.v ?? 0)) : d.v !== undefined ? String(d.v) : ''; if (!d) fit(v); },
    /** The action as typed; undefined for «none»; null when the value does not fit. */
    read(): CustomDo | undefined | null {
      if (!act) return undefined;
      if (act === 'mpv') { const c = val.value.trim(); return c ? { act, cmd: c } : null; }
      if (!WITH_VALUE.includes(act)) return { act };
      const v = act === 'jump' ? parseTime(ascii(val.value)) ?? NaN : Number(ascii(val.value).replace(',', '.'));
      return !isFinite(v) || (act === 'speed' && (v <= 0 || v > 8)) ? null : { act, v };
    },
  };
}

export function customButtonsSheet(o: { now(): number; changed(): void }): void {
  const sh = openMenu(t('customButtons'), { id: 'custom' }); const list = h('div', { class: 'dest-list kt-cb-list' });
  const put = (l: CustomBtn[]) => { updatePrefs({ customButtons: l.slice(0, CUSTOM_MAX) }); draw(); o.changed(); };
  let editing = -1;
  const titleIn = h('input', { type: 'text', dir: 'auto', maxlength: '24', placeholder: t('cbTitleHint'), 'aria-label': t('cbTitle') }) as HTMLInputElement;
  const tap = actField(t('cbAction'), false, o.now); const hold = actField(t('cbHoldAction'), true, o.now);
  const formHead = h('h4', null, t('cbAdd'));
  const addBtn = h('button', { type: 'button', class: 'btn primary', onclick: () => save() }, icon('plus'), t('cbAdd'));
  const cancelBtn = h('button', { type: 'button', class: 'btn text', hidden: true, onclick: () => edit(-1) }, t('cancel'));
  const edit = (i: number) => {
    editing = i; const b = getPrefs().customButtons[i];
    titleIn.value = b?.title ?? ''; tap.set(b ?? undefined); hold.set(b?.hold);
    formHead.textContent = b ? t('cbEdit') : t('cbAdd'); addBtn.replaceChildren(icon(b ? 'check' : 'plus'), b ? t('save') : t('cbAdd')); cancelBtn.hidden = !b;
    if (b) formHead.scrollIntoView({ block: 'start' });
  };
  const save = () => {
    const d = tap.read(); const hd = hold.read();
    if (!d || hd === null) { toast(t('cbBad'), 'error'); return; }
    const all = [...getPrefs().customButtons]; if (editing < 0 && all.length >= CUSTOM_MAX) { toast(t('cbFull', { n: localDigits(CUSTOM_MAX) }), 'error'); return; }
    const b: CustomBtn = { ...d, ...(titleIn.value.trim() ? { title: titleIn.value.trim() } : {}), ...(hd ? { hold: hd } : {}), ...(editing >= 0 && all[editing]?.off ? { off: true } : {}) };
    if (editing >= 0) all[editing] = b; else all.push(b);
    put(all); edit(-1);
  };
  const draw = () => {
    const bs = getPrefs().customButtons;
    list.replaceChildren(...(bs.length ? bs.map((b, i) => {
      const sw = h('input', { type: 'checkbox', role: 'switch', checked: !b.off, 'aria-label': t('cbEnabled'), onchange: () => { const l = [...getPrefs().customButtons]; l[i] = { ...l[i], off: !sw.checked || undefined }; if (!l[i].off) delete l[i].off; put(l); } }) as HTMLInputElement;
      return h('div', { class: 'dest-row' + (b.off ? ' kt-cb-off' : '') },
        h('b', { class: 'chip small kt-cb-chip', dir: 'auto' }, customLabel(b)),
        h('span', { class: 'grow' }, h('span', { dir: 'auto' }, actName(b)), b.hold ? h('small', { class: 'src', style: { display: 'block' }, dir: 'auto' }, `${t('cbHoldShort')}: ${actName(b.hold)}`) : null),
        h('label', { class: 'switch-row inline' }, sw), iconButton('pencil', t('cbEdit'), () => edit(i)),
        iconButton('trash', t('delete'), () => { const was = [...getPrefs().customButtons]; const l = was.filter((_, j) => j !== i); put(l); offerUndo(t('cbRemoved', { name: customLabel(b) }), () => put(was), () => put(l), { scope: 'player' }); }));
    }) : [h('p', { class: 'src' }, t('cbNone'))]));
  };
  // ---- the buttons written to a file and read back (the reader chooses which to take)
  const fileIn = h('input', { type: 'file', hidden: true, accept: '.json,application/json', onchange: async () => { const f = fileIn.files?.[0]; fileIn.value = ''; if (!f) return; const got = importButtons(await f.text()); if (!got || !got.length) { toast(t('cbImportBad'), 'error'); return; } chooseImport(got); } }) as HTMLInputElement;
  const chooseImport = (got: CustomBtn[]) => {
    const m = openMenu(t('cbImportPick'), { stack: true, id: 'cbimport' }); const have = getPrefs().customButtons;
    const sws = got.map((b) => h('input', { type: 'checkbox', role: 'switch', checked: true, 'aria-label': customLabel(b) }) as HTMLInputElement);
    m.body.append(h('p', { class: 'hint' }, t('cbImportPickHint')), h('div', { class: 'dest-list' }, ...got.map((b, i) => h('div', { class: 'dest-row' }, h('b', { class: 'chip small kt-cb-chip', dir: 'auto' }, customLabel(b)), h('span', { class: 'grow' }, h('span', { dir: 'auto' }, actName(b)), b.title && have.some((x) => x.title === b.title) ? h('small', { class: 'src', style: { display: 'block' } }, t('cbWillReplace')) : null), h('label', { class: 'switch-row inline' }, sws[i])))));
    m.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: () => { const pick = got.filter((_, i) => sws[i].checked); put(mergeButtons(getPrefs().customButtons, pick)); m.close(); toast(t('cbImported', { n: localDigits(pick.length) })); } }, t('cbImport')));
  };
  draw();
  sh.body.append(list,
    h('div', { class: 'row-actions' },
      h('button', { type: 'button', class: 'btn tonal small', onclick: () => void import('../native').then((n) => n.saveText('kurokawa-buttons.json', exportButtons(getPrefs().customButtons), 'application/json')).then((p) => { if (p) toast(t('cbExported')); }) }, icon('download'), t('cbExport')),
      h('button', { type: 'button', class: 'btn tonal small', onclick: () => fileIn.click() }, icon('upload'), t('cbImport')), fileIn),
    formHead, h('label', { class: 'field' }, h('span', null, t('cbTitle')), titleIn), tap.el, hold.el);
  sh.actions.append(cancelBtn, addBtn);
}
