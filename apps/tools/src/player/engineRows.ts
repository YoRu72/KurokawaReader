// Settings → Player → «Decoding», mpv's own options past the decoding rows (loaded when the page is drawn): on the
// phone, the profile mpv starts with and Vulkan (both taken when mpv starts — the app's next start), the device's codecs;
// on both, the reader's key bindings (input.conf, mpvInput.ts); on the phone, Lua scripts (luaScripts.ts) — a computer's
// shell never loads a script the page gives it.
import { h, icon, pickButton, openSheet, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { getPrefs, updatePrefs, type PlayerPrefs } from './prefs';
import { setDecoding } from './decodingState';

const PROFILES: NonNullable<PlayerPrefs['mpvProfile']>[] = ['fast', 'default', 'high-quality', 'gpu-hq', 'low-latency', 'sw-fast'];
const row = (key: string, label: string, control: HTMLElement, hint?: string): HTMLElement => h('div', { class: 'row', 'data-eng': key }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), control);
const sw = (key: string, label: string, on: boolean, set: (v: boolean) => void, hint?: string): HTMLElement => h('label', { class: 'row switch-row', 'data-eng': key }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));

export function engineRows(pc: boolean, rerender: () => void): HTMLElement {
  const P = getPrefs(); const rows: HTMLElement[] = [];
  if (!pc) {
    const prof = P.mpvProfile ?? 'fast';
    rows.push(row('mpvProfile', t('mpvProfile'), pickButton(t('mpvProfile'), PROFILES.map((v) => [v, t(`mpvProfile_${v.replace(/-/g, '_')}` as 'mpvProfile_fast'), t(`mpvProfile_${v.replace(/-/g, '_')}_hint` as 'mpvProfile_fast_hint')]), prof, (v) => { setDecoding({ mpvProfile: v } as never); toast(t('mpvStartNext')); rerender(); }, t('close')), t('mpvProfileHint')));
    rows.push(sw('vulkan', t('decVulkan'), !!P.vulkan, (v) => { setDecoding({ vulkan: v } as never); toast(t('mpvStartNext')); rerender(); }, t('decVulkanHint')));
    rows.push(h('button', { type: 'button', class: 'row kt-codecs-open', 'data-eng': 'codecs', onclick: () => void codecSheet() }, h('span', null, t('codecsTitle'), h('small', { class: 'src' }, t('codecsHint'))), icon('chevronRight')));
  }
  // ---- input.conf (both): the bindings, a line about what was read
  { const note = h('small', { class: 'src kt-input-note', role: 'status' });
    const check = (raw: string) => void import('./mpvInput').then((M) => { const n = M.parseInputConf(raw).size; const bad = M.badLines(raw); note.textContent = raw.trim() ? [t('inputConfRead', { n: localDigits(n) }), ...(bad ? [t('ppMpvConfSkipped', { n: localDigits(bad) })] : [])].join(' ') : ''; });
    check(P.inputConf ?? '');
    rows.push(h('label', { class: 'field', 'data-eng': 'inputConf' }, h('span', null, t('inputConf'), h('small', { class: 'src' }, t(pc ? 'inputConfHintPc' : 'inputConfHint'))),
      h('textarea', { rows: 4, dir: 'ltr', spellcheck: 'false', placeholder: 'Ctrl+RIGHT seek 85\nb cycle deband\nF1 add volume 10', oninput: (e: Event) => check((e.target as HTMLTextAreaElement).value), onchange: (e: Event) => updatePrefs({ inputConf: (e.target as HTMLTextAreaElement).value }) }, P.inputConf ?? ''), note)); }
  // ---- Lua scripts (the phone)
  if (!pc) rows.push(luaRows(rerender));
  return h('div', { class: 'kt-set-rows kt-engine-rows' }, h('h4', null, t('mpvEngineGroup')), ...rows);
}

function luaRows(rerender: () => void): HTMLElement {
  const P = getPrefs(); const box = h('div', { class: 'kt-lua-rows' });
  box.append(sw('luaOn', t('luaOn'), !!P.luaOn, (v) => { updatePrefs({ luaOn: v }); rerender(); }, t('luaOnHint')));
  if (!P.luaOn) return box;
  void import('./luaScripts').then((L) => {
    const list = L.cleanScripts(getPrefs().luaScripts);
    const save = (next: import('./luaScripts').LuaScript[]) => { updatePrefs({ luaScripts: next }); rerender(); };
    for (const s of list) box.append(h('div', { class: 'row switch-row kt-lua-row', 'data-script': s.name },
      h('span', null, h('span', { dir: 'ltr' }, `${s.name}.lua`), h('small', { class: 'src' }, t('luaLines', { n: localDigits(s.code.split('\n').length) }))),
      h('span', { class: 'row-btns' },
        h('button', { type: 'button', class: 'btn tonal small', onclick: () => editScript(s, (x) => save(L.cleanScripts([...list.filter((y) => y.name !== s.name), x]))) }, t('luaEdit')),
        h('input', { type: 'checkbox', role: 'switch', checked: s.on, 'aria-label': `${s.name}.lua`, onchange: (e: Event) => save(list.map((y) => (y.name === s.name ? { ...y, on: (e.target as HTMLInputElement).checked } : y))) }))));
    box.append(h('button', { type: 'button', class: 'btn tonal kt-lua-add', 'data-act': 'lua-add', onclick: () => editScript({ name: '', code: '', on: true }, (x) => save(L.cleanScripts([...list, x]))) }, icon('plus'), h('span', null, t('luaAdd'))));
  });
  return box;
}
/** A script's sheet: its name and its text; Save, and Delete for one that exists. */
function editScript(s: import('./luaScripts').LuaScript, done: (x: import('./luaScripts').LuaScript) => void): void {
  const sh = openSheet(s.name ? `${s.name}.lua` : t('luaAdd'), t('close'));
  const name = h('input', { type: 'text', class: 'input', dir: 'ltr', value: s.name, placeholder: 'autoskip', 'aria-label': t('luaName') }) as HTMLInputElement;
  const code = h('textarea', { rows: 14, dir: 'ltr', spellcheck: 'false', class: 'kt-lua-code', placeholder: '-- mp.add_key_binding("n", "hello", function() mp.osd_message("hello") end)', 'aria-label': t('luaCode') }, s.code) as HTMLTextAreaElement;
  sh.body.append(h('label', { class: 'field' }, h('span', null, t('luaName')), name), h('label', { class: 'field' }, h('span', null, t('luaCode')), code));
  sh.actions.append(
    ...(s.name ? [h('button', { type: 'button', class: 'btn text', onclick: () => { const L = getPrefs().luaScripts ?? []; updatePrefs({ luaScripts: L.filter((x) => x.name !== s.name) }); sh.close(); done({ ...s, on: false, code: '' }); } }, t('delete'))] : []),
    h('button', { type: 'button', class: 'btn filled', onclick: () => void import('./luaScripts').then((L) => { const n = L.scriptName(name.value); if (!n) { toast(t('luaNameNeeded'), 'error'); return; } sh.close(); done({ name: n, code: code.value, on: s.on }); }) }, t('save')));
}

type Codec = { name: string; mime: string; kind: 'video' | 'audio' | 'other'; label: string; hw: boolean; w?: number; h?: number };
/** The device's decoders (another player's codec screen): All, Video, Audio, Hardware only — each with its type, its
 *  name and whether it runs in hardware; the largest picture a video one takes. */
async function codecSheet(): Promise<void> {
  const sh = openSheet(t('codecsTitle'), t('close')); sh.el.dataset.menu = 'codecs';
  const list = h('div', { class: 'dest-list kt-codec-list' }); const { ktPlugin } = await import('../native');
  const p = ktPlugin() as unknown as { mpvCodecs?(): Promise<{ codecs: Codec[] }> } | null;
  let all: Codec[] = []; try { all = (await p?.mpvCodecs?.())?.codecs ?? []; } catch { all = []; }
  let filter: 'all' | 'video' | 'audio' | 'hw' = 'all';
  const draw = () => {
    const shown = all.filter((c) => (filter === 'all' ? c.kind !== 'other' : filter === 'hw' ? c.hw : c.kind === filter)).sort((a, b) => a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label) || Number(b.hw) - Number(a.hw));
    if (!shown.length) { list.replaceChildren(h('p', { class: 'hint' }, all.length ? t('codecsNone') : t('codecsUnknown'))); return; }
    list.replaceChildren(...shown.map((c) => h('div', { class: 'dest-row kt-codec', 'data-hw': String(c.hw) }, icon(c.kind === 'audio' ? 'music' : 'film'),
      h('span', { class: 'grow' }, h('span', { class: 'name', dir: 'ltr' }, c.label), h('small', { class: 'src', dir: 'ltr' }, [c.name, c.w && c.h ? `${localDigits(c.w)} × ${localDigits(c.h)}` : ''].filter(Boolean).join(' · '))),
      h('span', { class: 'kt-codec-kind' + (c.hw ? ' hw' : '') }, c.hw ? t('codecsHw') : t('codecsSw')))));
  };
  const chips = h('div', { class: 'chips kt-codec-filter', role: 'group' }); const drawChips = () => chips.replaceChildren(...([['all', t('codecsAll')], ['video', t('codecsVideo')], ['audio', t('codecsAudio')], ['hw', t('codecsHwOnly')]] as [typeof filter, string][]).map(([v, l]) => h('button', { type: 'button', class: 'chip' + (filter === v ? ' on' : ''), 'aria-pressed': String(filter === v), onclick: () => { filter = v; drawChips(); draw(); } }, l)));
  drawChips(); draw();
  sh.body.append(h('p', { class: 'hint' }, t('codecsAbout')), chips, list);
}
