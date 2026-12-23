// The subtitle workshop: a subtitle file opened (.srt, .ass/.ssa, .vtt, .sub), its lines shown and edited, shifted
// in time or stretched, translated whole (the screen translator's engine: Google, DeepL or an AI), made bilingual
// with a second file, saved as .srt or .vtt beside the original — and, on a phone with the ffmpeg pack, spoken by
// the phone's own voice into a dub muxed into a copy of the video.
import { h, icon, iconButton, openSheet, toast, pickButton } from '../ui/dom';
import { t, localDigits, countItems } from '../i18n';
import { ktPlugin, nativePlatform } from '../native';
import { parseCues, sniffFormat, decodeSubtitle, cuesToSrt, type Cue } from '../player/subs';
import { readLocal } from '../player/files';
import { pickFiles } from '../archives';
import { History } from '../theme/history';
import { undoScope } from '../ui/undo';
import { dirtyGuard, confirmSheet } from '../ui/askFirst';

type Plug = { filesWrite(o: { path: string; text: string }): Promise<unknown>; dubMake?(o: { id: string; lang: string; video: string; out: string; cues: string }): Promise<{ path: string }>; dubCancel?(o: { id: string }): Promise<void>; addListener?(ev: string, fn: (e: { id: string; done: number; total: number; phase: string }) => void): Promise<{ remove(): void }> };
type Desk = { writeText?(o: { path: string; text: string }): Promise<unknown> };
const fmtTime = (s: number) => { const ms = Math.round(s * 1000); const hh = Math.floor(ms / 3600000), mm = Math.floor((ms % 3600000) / 60000), ss = Math.floor((ms % 60000) / 1000), f = ms % 1000; return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')},${String(f).padStart(3, '0')}`; };
const cuesToVtt = (cues: Cue[]): string => `WEBVTT\n\n${cues.map((c) => `${fmtTime(c.start).replace(',', '.')} --> ${fmtTime(c.end).replace(',', '.')}\n${c.text}\n`).join('\n')}`;
async function writeText(path: string, text: string): Promise<boolean> { const p = ktPlugin() as unknown as Plug | null; if (p?.filesWrite) { await p.filesWrite({ path, text }); return true; } const d = window.kurokawaTools as unknown as Desk | undefined; if (d?.writeText) { await d.writeText({ path, text }); return true; } return false; }

/** The workshop on a subtitle file (picked when none given); `video` the file it belongs to, when known (for the dub). */
export async function workshopSheet(path?: string, video?: string): Promise<void> {
  if (!path) { const ps = await pickFiles(false); path = ps[0]; if (!path) return; }
  const bytes = await readLocal(path); if (!bytes) { toast(t('wsCantRead'), 'error'); return; }
  const name = path.split('/').pop() ?? path; const text = decodeSubtitle(bytes); const fmt = sniffFormat(name, text); let cues = parseCues(text, fmt);
  if (!cues.length) { toast(t('wsNoCues'), 'error'); return; }
  // ---- Undo / Redo: every edit one step — a line changed, the times shifted or stretched, the whole translated,
  // a second language merged in —, as far back as the file was opened; unsaved work asked about before closing.
  const copy = (l: Cue[]): Cue[] => l.map((c) => ({ ...c })); const hist = new History<Cue[]>(copy(cues), 100);
  let saved = JSON.stringify(cues); const dirty = () => JSON.stringify(cues) !== saved;
  const pc = document.documentElement.classList.contains('pc');
  const commit = (next: Cue[]) => { cues = next; hist.push(copy(cues)); draw(); };
  const step = (op: 'undo' | 'redo'): boolean => { const st = op === 'undo' ? hist.undo() : hist.redo(); if (!st) return false; cues = copy(st); draw(); toast(op === 'undo' ? t('undoneMsg') : t('redoneMsg')); return true; };
  const undoBtn = iconButton('undo', pc ? `${t('undoAct')} (Ctrl+Z)` : t('undoAct'), () => step('undo')); const redoBtn = iconButton('redo', pc ? `${t('redoAct')} (Ctrl+Shift+Z)` : t('redoAct'), () => step('redo'));
  undoBtn.classList.add('ws-undo'); redoBtn.classList.add('ws-redo');
  const sh = openSheet(name, t('close'), { beforeClose: dirtyGuard(dirty, () => saveAs('srt'), () => name), onClose: () => offKeys() }); sh.el.classList.add('subs-workshop');
  sh.el.querySelector('.sheet-head h3')!.after(h('div', { class: 'ws-history' }, undoBtn, redoBtn));
  const offKeys = undoScope((op) => (sh.el.isConnected && !sh.el.parentElement?.querySelector('.sheet.stacked') ? (step(op), true) : false));
  const list = h('div', { class: 'ws-list' }); const info = h('p', { class: 'hint' });
  const draw = () => {
    undoBtn.disabled = !hist.canUndo; redoBtn.disabled = !hist.canRedo;
    info.textContent = `${countItems(cues.length)} · \u2066${fmtTime(cues[0].start)} → ${fmtTime(cues[cues.length - 1].end)}\u2069 · ${fmt.toUpperCase()}`;
    list.replaceChildren(...cues.slice(0, 400).map((c, i) => h('div', { class: 'ws-cue' }, h('small', { class: 'src', dir: 'ltr' }, `${localDigits(i + 1)} · ${fmtTime(c.start)} → ${fmtTime(c.end)}`), h('div', { class: 'ws-text', contenteditable: 'true', dir: 'auto', onblur: (e: Event) => { const v = (e.target as HTMLElement).innerText.trim(); if (v === c.text) return; const next = copy(cues); next[i].text = v; commit(next); } }, c.text))), cues.length > 400 ? h('p', { class: 'hint' }, t('wsMore', { n: localDigits(cues.length - 400) })) : h('span'));
  };
  // ---- time: shift by seconds, stretch by a factor (a subtitle for another cut of the film)
  // (A number with its label, its unit and − / + either side; Apply only once one of them is not the identity.)
  const shift = h('input', { type: 'number', class: 'ws-num-in', step: '0.1', value: '0', inputmode: 'decimal', dir: 'ltr', 'aria-label': t('wsShiftBy') }) as HTMLInputElement; const stretch = h('input', { type: 'number', class: 'ws-num-in', step: '0.001', min: '0.5', max: '2', value: '1', inputmode: 'decimal', dir: 'ltr', 'aria-label': t('wsStretchBy') }) as HTMLInputElement;
  const applyBtn = h('button', { type: 'button', class: 'btn primary ws-apply', disabled: true, onclick: () => applyTime() }, icon('check'), t('apply')) as HTMLButtonElement;
  const syncApply = () => { applyBtn.disabled = (Number(shift.value) || 0) === 0 && (Number(stretch.value) || 1) === 1; };
  const stepper = (label: string, unit: string, input: HTMLInputElement, by: number, digits: number) => {
    const bump = (d: number) => { input.value = String(Math.round(((Number(input.value) || 0) + d) * 10 ** digits) / 10 ** digits); syncApply(); };
    input.addEventListener('input', syncApply);
    return h('div', { class: 'ws-num' }, h('span', { class: 'ws-num-label' }, label), h('div', { class: 'ws-step' }, iconButton('minus', t('less'), () => bump(-by)), h('span', { class: 'ws-num-box' }, input, h('span', { class: 'ws-unit' }, unit)), iconButton('plus', t('more'), () => bump(by))));
  };
  function applyTime() { const d = Number(shift.value) || 0, k = Number(stretch.value) || 1; if (d === 0 && k === 1) return; commit(cues.map((c) => ({ ...c, start: Math.max(0, c.start * k + d), end: Math.max(0, c.end * k + d) }))); shift.value = '0'; stretch.value = '1'; syncApply(); toast(t('wsApplied')); }
  // ---- translate whole, through the screen translator's engine
  let target = ''; const translateBtn = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
    const { loadScreen, SCREEN_LANGS, engineReady } = await import('../screen/config'); const { translateTexts } = await import('../screen/translate');
    const cfg = loadScreen(); if (!target) target = cfg.target; if (!engineReady(cfg)) cfg.engine = 'google'; cfg.target = target;
    const label = SCREEN_LANGS.find(([c]) => c === target)?.[1] ?? target; translateBtn.disabled = true; const busy = toast(t('wsTranslating', { lang: label }), undefined, 60000); void busy;
    try { const out: string[] = []; for (let k = 0; k < cues.length; k += 40) { const part = cues.slice(k, k + 40).map((c) => c.text); out.push(...(await translateTexts(part, cfg))); } commit(cues.map((c, i) => ({ ...c, text: out[i] || c.text }))); toast(t('wsTranslated')); }
    catch (e) { toast(String((e as Error).message ?? e), 'error', 5000); } translateBtn.disabled = false;
  } }, icon('translate'), t('wsTranslate'));
  const langBtn = (async () => { const { SCREEN_LANGS, loadScreen } = await import('../screen/config'); target = loadScreen().target; return pickButton(t('wsTarget'), SCREEN_LANGS.map(([c, l]) => [c, l] as [string, string]), target, (v) => { target = v; }, t('close')); })();
  // ---- bilingual with a second file
  const bilingualBtn = h('button', { type: 'button', class: 'btn tonal', onclick: async () => {
    const ps = await pickFiles(false); if (!ps[0]) return; const b = await readLocal(ps[0]); if (!b) return; const other = parseCues(decodeSubtitle(b), sniffFormat(ps[0], decodeSubtitle(b)));
    commit(cues.map((c) => { const o = other.filter((x) => { const ov = Math.min(c.end, x.end) - Math.max(c.start, x.start); return ov > 0 && ov * 2 >= Math.min(c.end - c.start, x.end - x.start); }).map((x) => x.text.replace(/\n/g, ' ')).join(' '); return o ? { ...c, text: `${c.text}\n${o}` } : c; })); toast(t('wsMerged'));
  } }, icon('subtitles'), t('wsBilingual'));
  // ---- save as .srt / .vtt beside the original
  // (A file of that name there already — an earlier save —: asked before it is replaced.)
  async function saveAs(ext: 'srt' | 'vtt'): Promise<boolean> {
    const out = `${path!.replace(/\.[^./]+$/, '')}.kurokawa.${ext}`; const outName = out.split('/').pop() ?? out;
    if (await readLocal(out).catch(() => null) && !(await confirmSheet(t('wsOverwriteTitle'), [t('wsOverwriteAsk', { name: outName })], t('wsReplace')))) return false;
    const text = ext === 'srt' ? cuesToSrt(cues) : cuesToVtt(cues); const ok = await writeText(out, text).catch(() => false);
    if (ok) saved = JSON.stringify(cues);
    toast(ok ? t('wsSaved', { name: outName }) : t('wsCantWrite'), ok ? undefined : 'error', 5000); return ok;
  }
  // ---- the dub (Android, ffmpeg pack): the phone's voice, into a copy of the video
  const p = ktPlugin() as unknown as Plug | null; let dubLang = '';
  const dubBtn = p?.dubMake ? h('button', { type: 'button', class: 'btn primary', onclick: async () => {
    const { SCREEN_LANGS } = await import('../screen/config'); if (!dubLang) dubLang = target || 'en';
    const d = openSheet(t('wsDub'), t('cancel'), { stack: true }); const status = h('p', { class: 'src' }); const id = `dub-${Date.now()}`;
    d.body.append(h('p', { class: 'hint' }, t('wsDubHint')), h('div', { class: 'row' }, h('span', null, t('wsDubVoice')), pickButton(t('wsDubVoice'), SCREEN_LANGS.map(([c, l]) => [c, l] as [string, string]), dubLang, (v) => { dubLang = v; }, t('close'))), status);
    d.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: async (e: Event) => {
      (e.currentTarget as HTMLButtonElement).disabled = true; const out = video ? video.replace(/\.[^./]+$/, '') + `.dub-${dubLang}.` + (/\.mp4$/i.test(video) ? 'mp4' : 'mkv') : path!.replace(/\.[^./]+$/, '') + `.dub-${dubLang}.m4a`;
      const sub = await p.addListener?.('dub', (ev) => { if (ev.id === id) status.textContent = `${ev.phase === 'speak' ? t('wsDubSpeaking') : ev.phase === 'mix' ? t('wsDubMixing') : t('wsDubMuxing')} ${localDigits(ev.done)} / ${localDigits(ev.total)}`; });
      try { const r = await p.dubMake!({ id, lang: dubLang, video: video ?? '', out, cues: JSON.stringify(cues.map((c) => ({ start: c.start, end: c.end, text: c.text }))) }); toast(t('wsDubDone', { name: r.path.split('/').pop() ?? r.path }), undefined, 6000); d.close(); }
      catch (err) { const m = String((err as Error).message ?? err); toast(/ttsNoVoice/.test(m) ? t('wsDubNoVoice') : /ttsUnavailable/.test(m) ? t('wsDubNoTts') : /pack:ffmpeg/.test(m) ? t('packWhyVideo') : m, 'error', 6000); (e.currentTarget as HTMLButtonElement).disabled = false; }
      sub?.remove();
    } }, icon('music'), t('wsDubMake')));
    d.el.addEventListener('transitionend', () => undefined); const origClose = d.close; d.close = () => { void p.dubCancel?.({ id }); origClose(); };
  } }, icon('music'), t('wsDub')) : null;
  // Three groups, each on its own surface: the timing (and its Apply), the translation (into which language, then
  // the whole file or a second language beside it), the dub (where the phone can make one).
  const group = (title: string, ...kids: (HTMLElement | null)[]) => h('section', { class: 'ws-group' }, h('h4', { class: 'ws-group-title' }, title), ...kids);
  const lang = await langBtn; lang.classList.add('ws-lang');
  sh.body.append(info,
    h('div', { class: 'ws-groups' },
      group(t('wsTiming'), h('div', { class: 'ws-nums' }, stepper(t('wsShiftBy'), t('wsUnitSec'), shift, 0.1, 2), stepper(t('wsStretchBy'), '×', stretch, 0.001, 3)), h('div', { class: 'ws-group-actions' }, applyBtn)),
      group(t('wsTranslation'), h('label', { class: 'ws-field' }, h('span', { class: 'ws-num-label' }, t('wsTarget')), lang), h('div', { class: 'ws-pair' }, translateBtn, bilingualBtn)),
      dubBtn ? group(t('wsDubbing'), h('p', { class: 'hint ws-group-hint' }, t('wsDubShort')), h('div', { class: 'ws-group-actions' }, dubBtn)) : null),
    list);
  // (The footer: saving in the file's own kind is the primary action, the other kind beside it.)
  const vttFirst = fmt === 'vtt'; const vttBtn = h('button', { type: 'button', class: 'btn ' + (vttFirst ? 'primary' : 'tonal'), onclick: () => void saveAs('vtt') }, icon('download'), 'VTT'); const srtBtn = h('button', { type: 'button', class: 'btn ' + (vttFirst ? 'tonal' : 'primary'), onclick: () => void saveAs('srt') }, icon('download'), t('wsSaveSrt'));
  sh.actions.classList.add('ws-footer'); sh.actions.append(...(vttFirst ? [srtBtn, vttBtn] : [vttBtn, srtBtn]));
  draw(); void nativePlatform; void iconButton;
}
