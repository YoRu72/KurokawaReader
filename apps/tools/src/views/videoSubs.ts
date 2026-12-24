// Subtitles in the video sheet, and «Get subtitles» for a video already here. Written ones first; the automatic ones are
// said to be so, the language spoken apart from what a machine translated. Beside the video they come after it, one
// language at a time, so a site that refuses them never holds the video up.
import { h, icon, openSheet, toast } from '../ui/dom';
import { t, getLang } from '../i18n';
import { getEngine } from '../engine';
import type { Task } from '../engine/types';
import { getSettings } from '../settings';
import { langNamed } from '../downloads/subsMissed';
import { canAskSubs, shell } from '../video/archive';
import { build, defaultOptions } from '../video/choice';
import { videoError } from '../video/errors';
import { pageInfo, videoShell, type VideoInfo } from '../video/ytdlp';
import { block, chip, chips, note, sw, videoOf, type VideoState } from './videoBits';

export interface Langs { written: string[]; spoken: string[]; machine: string[] }
export function langsOf(v: Pick<VideoInfo, 'subtitles' | 'autoSubs' | 'autoOrig'>): Langs {
  const written = v.subtitles.filter((l) => l !== 'live_chat'); const auto = (v.autoSubs ?? []).filter((l) => !written.includes(l)); const orig = new Set(v.autoOrig ?? []);
  // («en-orig» is «en» again.)
  const spoken = auto.filter((l) => orig.has(l)); return { written, spoken, machine: auto.filter((l) => !orig.has(l) && !/-orig$/.test(l)) };
}
const mineIn = (xs: string[]): string[] => { const w = getSettings().subLangs; const rank = (l: string) => { const i = w.findIndex((x) => l === x || l.startsWith(`${x}-`)); return i < 0 ? 99 : i; }; return xs.filter((l) => rank(l) < 99).sort((a, b) => rank(a) - rank(b)); };
/** The ones to begin with: the reader's languages, written before automatic. */
export const wanted = (x: Langs): string[] => { const a = mineIn(x.written); const have = new Set(a.map((l) => l.split('-')[0])); return [...a, ...mineIn(x.spoken).filter((l) => !have.has(l.split('-')[0]))].slice(0, 2); };
const sep = (): string => (getLang() === 'ar' ? '، ' : ['ja', 'zh'].includes(getLang()) ? '、' : ', ');
export const langWords = (langs: string[], x: Langs | null): string => langs.map((l) => (x && !x.written.includes(l) ? t('vpAuto', { lang: langNamed(l) }) : langNamed(l))).join(sep());
export const subsWords = (s: VideoState): string => (s.o.subs.on && s.o.subs.langs.length ? langWords(s.o.subs.langs, videoOf(s) ? langsOf(videoOf(s)!) : null) : t('videoSponsorOff'));

/** The languages to tap: `on` holds the chosen ones, in the order they were chosen. */
function languages(x: Langs, on: string[], change: () => void): (HTMLElement | null)[] {
  const flip = (l: string) => () => { const i = on.indexOf(l); if (i >= 0) on.splice(i, 1); else if (on.length < 12) on.push(l); change(); };
  const row = (xs: string[], cls = '') => xs.map((l) => chip(langNamed(l), on.includes(l), flip(l), { k: `lang:${l}`, ic: on.includes(l) ? 'check' : undefined, title: l, cls }));
  const front = [...new Set([...mineIn(x.written), ...x.written.filter((l) => on.includes(l)), ...x.written])]; const few = front.slice(0, 12); const rest = front.slice(12);
  const machine = [...new Set([...mineIn(x.machine), ...x.machine.filter((l) => on.includes(l))])]; const other = [...rest, ...x.machine.filter((l) => !machine.includes(l))];
  const names = other.map((l) => [l, langNamed(l)] as const).sort((a, b) => a[1].localeCompare(b[1], getLang()));
  const pick = names.length ? h('select', { class: 'field vp-more-langs', 'aria-label': t('vpSubOther'), 'data-k': 'otherlang', onchange: (e: Event) => { const l = (e.target as HTMLSelectElement).value; if (l) flip(l)(); } }, h('option', { value: '' }, t('vpSubOther')), ...names.map(([l, n]) => h('option', { value: l }, rest.includes(l) ? n : t('vpAuto', { lang: n })))) : null;
  return [x.written.length ? block(t('vpSubWritten'), chips(t('vpSubWritten'), ...row(few), ...row(rest.filter((l) => on.includes(l))))) : null,
    x.spoken.length || machine.length ? block(t('vpSubAuto'), chips(t('vpSubAuto'), ...row(x.spoken, 'auto'), ...row(machine, 'auto')), note(t(machine.length ? 'vpSubMachineHint' : 'vpSubAutoHint'))) : null, pick];
}

export function subsBody(s: VideoState): (Node | null)[] {
  const o = s.o; const v = videoOf(s); const x = v ? langsOf(v) : null; const audio = o.mode === 'audio'; const put = () => { s.change(); s.redraw(); };
  if (x && !x.written.length && !x.spoken.length && !x.machine.length) return [note(t('vpSubNone'))];
  // (A list: its videos are not read one by one, so the languages are the reader's own.)
  const langs = x ?? { written: [...new Set([...getSettings().subLangs, ...o.subs.langs])], spoken: [], machine: [] };
  const change = () => { o.subs.on = o.subs.langs.length > 0; o.subs.auto = !x ? o.subs.auto : o.subs.langs.some((l) => !x.written.includes(l)); put(); };
  const two = o.subs.on && !audio && o.subs.langs.length >= 2;
  return [
    sw(t('vpGetSubs'), o.subs.on, (on) => { o.subs.on = on; if (on && !o.subs.langs.length) { o.subs.langs = x ? wanted(x) : getSettings().subLangs.slice(0, 2); if (x && !o.subs.langs.length) o.subs.langs = [...x.written, ...x.spoken].slice(0, 1); } o.subs.auto = !!x && o.subs.langs.some((l) => !x.written.includes(l)); put(); }, undefined, 'subs'),
    ...(o.subs.on ? [...(x ? languages(x, o.subs.langs, change) : [chips(t('vcSubs'), ...langs.written.map((l) => chip(langNamed(l), o.subs.langs.includes(l), () => { const i = o.subs.langs.indexOf(l); if (i >= 0) o.subs.langs.splice(i, 1); else o.subs.langs.push(l); change(); }, { k: `lang:${l}` }))), sw(t('vpSubAutoToo'), o.subs.auto, (a) => { o.subs.auto = a; put(); }, t('vpSubAutoHint'), 'autotoo')]),
      audio ? note(t('vcSubsAudio')) : block(t('vpSubWhere'), chips(t('vpSubWhere'), chip(t('vcSubsEmbed'), o.subs.how === 'embed', () => { o.subs.how = 'embed'; put(); }, { k: 'how:e' }), chip(t('vcSubsFile'), o.subs.how === 'file', () => { o.subs.how = 'file'; put(); }, { k: 'how:f' }))),
      audio || o.subs.how === 'file' ? chips(t('extension'), ...(['srt', 'vtt', 'ass'] as const).map((f) => chip(f.toUpperCase(), o.subs.fmt === f, () => { o.subs.fmt = f; put(); }, { k: `fmt:${f}`, cls: 'small' }))) : null,
      two ? sw(t('videoBilingual', { a: langNamed(o.subs.langs[0]), b: langNamed(o.subs.langs[1]) }), s.bilingual, (b) => { s.bilingual = b; put(); }, t('videoBilingualHint'), 'two') : null,
      canAskSubs() && !s.bilingual && (audio || o.subs.how === 'file') ? note(t('vpSubAfter')) : null] : [])];
}
/** Whether the subtitles are asked for after the video, by themselves. */
export const subsApart = (s: VideoState): boolean => canAskSubs() && s.o.subs.on && s.o.subs.langs.length > 0 && !s.bilingual && (s.o.mode === 'audio' || s.o.subs.how === 'file');

/* ---------- a video that is already here ---------- */
export function getSubsSheet(x: Task): void {
  const sh = openSheet(t('vpGetSubs'), t('close')); sh.el.classList.add('vp-subs-sheet'); void import('./videoSheet').then((m) => m.styles());
  const ac = new AbortController(); const on: string[] = []; let fmt: 'srt' | 'vtt' | 'ass' = 'srt';
  const go = h('button', { type: 'button', class: 'btn primary', disabled: true, onclick: () => void ask() }, icon('subtitles'), h('span', null, t('vpGetSubs'))) as HTMLButtonElement; sh.actions.append(go);
  const name = h('p', { class: 'vp-note', dir: 'auto' }, x.name ?? '');
  const ask = async () => {
    go.disabled = true; const o = { ...defaultOptions(), subs: { on: true, langs: [...on], auto: true, how: 'file' as const, fmt } };
    try { const r = await shell()!.videoSubs!({ id: x.id, langs: on, args: build(o, true).args }); if (!r?.ok) throw new Error(t('vpSubsBusy')); toast(t('vpSubsAsked', { langs: langWords(on, null) })); sh.close(); const m = await import('../downloads/subsAgain'); void m.watchSubs(x.id); } catch (e) { toast(String((e as Error)?.message ?? e), 'error'); go.disabled = false; }
  };
  const draw = (l: Langs) => {
    const focus = (document.activeElement as HTMLElement | null)?.dataset?.k; const none = !l.written.length && !l.spoken.length && !l.machine.length; go.disabled = !on.length;
    sh.body.replaceChildren(...[name, ...(none ? [note(t('vpSubNone'))] : [...languages(l, on, () => draw(l)), chips(t('extension'), ...(['srt', 'vtt', 'ass'] as const).map((f) => chip(f.toUpperCase(), fmt === f, () => { fmt = f; draw(l); }, { k: `fmt:${f}`, cls: 'small' }))), note(t('vpSubsBeside'))])].filter((e): e is HTMLElement => !!e));
    if (focus) sh.body.querySelector<HTMLElement>(`[data-k="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  };
  const load = () => {
    sh.body.replaceChildren(name, h('div', { class: 'vp-wait', role: 'status' }, h('span', { class: 'spinner small' }), h('span', null, t('vpSubsLooking'))));
    void pageInfo(x.source.url!, false, { signal: ac.signal, ...(x.meta && (x.meta as { cookieJar?: string }).cookieJar ? { cookieJar: (x.meta as { cookieJar?: string }).cookieJar } : {}) }).then((i) => {
      if (!sh.el.isConnected) return; if (i.kind !== 'video') { sh.body.replaceChildren(name, note(t('vpSubNone'))); return; } const l = langsOf(i); on.push(...wanted(l)); draw(l);
    }, (e: unknown) => { if (!sh.el.isConnected) return; const err = videoError(e, videoShell()); sh.body.replaceChildren(name, h('div', { class: 'video-failed' }, h('p', { class: 'video-err-msg', dir: 'auto' }, icon('alert'), ' ', t(err.key as 'vErrOther')), err.action === 'retry' || err.action === 'retryLater' ? h('div', { class: 'video-err-actions' }, h('button', { type: 'button', class: 'btn tonal small', onclick: () => load() }, icon('refresh'), t('vTryAgain'))) : null)); });
  };
  const mo = new MutationObserver(() => { if (!sh.el.isConnected) { mo.disconnect(); ac.abort(); } }); mo.observe(document.body, { childList: true });
  load();
}
