// «Cut» in the video sheet: the whole video, a part of it (two handles on a bar, or the times typed), or some of its
// chapters; and the segments SponsorBlock knows — left alone, marked, or taken out, with how much that is. Each part is a
// file of its own (downloads/videoCut.ts).
import { h, icon, iconButton } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { SPONSOR_CATS, type VideoOptions } from '../downloads/videoArgs';
import { clock, lengthOf, parseTime, partOf, partsOfMarks, removed, segmentsOf, union, type Part } from '../downloads/videoCut';
import { youtubeId } from '../video/archiveKey';
import { block, chip, chips, note, sw, tick, videoOf, type Cut, type VideoState } from './videoBits';

export const freshCut = (): Cut => ({ how: 'whole', parts: [], at: 0, exact: false, marks: new Set(), match: '' });
/** A time to read: whole seconds. */
const lt = (sec: number): string => localDigits(clock(Math.round(sec)));
/** What the cut comes to: none for the whole video. Every chapter ticked is the whole video split, one download. */
export function partsOf(s: VideoState): Part[] {
  const v = videoOf(s); const c = s.cut; if (!v || c.how === 'whole') return [];
  if (c.how === 'marks') return partsOfMarks(v.marks ?? [], c.marks);
  return c.parts.filter((p) => p.end > p.start && !(p.start <= 0 && v.duration && p.end >= v.duration)).map((p) => partOf(p.start, p.end));
}
export const splitAll = (s: VideoState): boolean => { const n = videoOf(s)?.marks?.length ?? 0; return s.cut.how === 'marks' && n > 1 && s.cut.marks.size === n; };
export function cutWords(s: VideoState): string {
  const c = s.cut; const ps = partsOf(s); const gone = takenOut(s);
  const what = !ps.length ? t('vpWhole') : c.how === 'marks' ? t('vpMarksN', { n: localDigits(ps.length) }) : ps.length === 1 ? `${lt(ps[0].start)} – ${lt(ps[0].end)}` : t('vpPartsN', { n: localDigits(ps.length) });
  return [what, ps.length ? lt(lengthOf(ps)) : '', gone ? t('vpOut', { len: lt(gone) }) : ''].filter(Boolean).join(' · ');
}
/** Seconds that would be taken out (0: none, or not known). */
export const takenOut = (s: VideoState): number => (s.o.sponsor === 'remove' && Array.isArray(s.cut.found) ? removed(s.cut.found, s.o.sponsorCats) : 0);

export function cutBody(s: VideoState): (Node | null)[] {
  const v = videoOf(s); const c = s.cut; if (!v) return [sponsorBlock(s)]; const long = Math.floor(v.duration ?? 0); const marks = v.marks ?? [];
  const go = (how: Cut['how']) => () => { c.how = how; if (how === 'part' && !c.parts.length) { c.parts = [{ start: 0, end: long }]; c.at = 0; } s.change(); s.redraw(); };
  return [
    long > 1 && !v.live ? h('div', { class: 'segmented', role: 'group', 'aria-label': t('vpCut') }, ...([['whole', t('vpWhole')], ['part', t('videoPart')], ...(marks.length > 1 ? [['marks', t('vcChapters')]] : [])] as [Cut['how'], string][]).map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(c.how === k), 'data-k': `cut:${k}`, onclick: go(k) }, l))) : null,
    ...(c.how === 'part' ? partEditor(s, long) : c.how === 'marks' ? markList(s) : []),
    c.how === 'part' || (partsOf(s).length && !splitAll(s)) ? sw(t('vpExact'), c.exact, (x) => { c.exact = x; s.change(); s.redraw(); }, c.exact ? t(lengthOf(partsOf(s)) > 1200 ? 'vpExactLong' : 'vpExactOn') : t('vpExactOff'), 'exact') : null,
    sponsorBlock(s),
  ];
}
function partEditor(s: VideoState, long: number): HTMLElement[] {
  const c = s.cut; const p = c.parts[c.at] ?? c.parts[0]; const marks = videoOf(s)?.marks ?? [];
  const pct = (x: number) => `${long ? (100 * x) / long : 0}%`; const words = h('p', { class: 'vp-cut-len', role: 'status' }); const chosen = h('span', { class: 'vp-bar-on' });
  const handle = (side: 'start' | 'end'): HTMLElement => h('button', { type: 'button', class: `vp-handle ${side}`, role: 'slider', 'aria-label': t(side === 'start' ? 'videoPartFrom' : 'videoPartTo'), 'aria-valuemin': '0', 'aria-valuemax': String(long), 'data-k': `h:${side}`, onkeydown: (e: KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 1; const by = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step, PageUp: 60, PageDown: -60 }[e.key]; const to = e.key === 'Home' ? 0 : e.key === 'End' ? long : by !== undefined ? p[side] + by : null; if (to === null) return; e.preventDefault(); set(side, to); } });
  const hs = { start: handle('start'), end: handle('end') };
  const bar = h('div', { class: 'vp-bar', dir: 'ltr' }, h('span', { class: 'vp-bar-line' }), chosen, ...marks.slice(1, 200).map((m) => h('span', { class: 'vp-bar-mark', style: { left: pct(m.start) } })), hs.start, hs.end);
  const field = (side: 'start' | 'end'): { el: HTMLElement; box: HTMLInputElement } => {
    const box = h('input', { type: 'text', class: 'field vp-time', dir: 'ltr', inputmode: 'text', autocapitalize: 'off', spellcheck: 'false', 'aria-label': t(side === 'start' ? 'videoPartFrom' : 'videoPartTo'), 'data-k': `t:${side}`, onchange: () => { const x = parseTime(box.value); if (x === null) { box.setAttribute('aria-invalid', 'true'); return; } set(side, x); } }) as HTMLInputElement;
    return { box, el: h('div', { class: 'vp-time-box' }, h('span', { class: 'label' }, t(side === 'start' ? 'videoPartFrom' : 'videoPartTo')), h('div', { class: 'vp-step', dir: 'ltr' }, iconButton('minus', t('vpSecLess'), () => set(side, p[side] - 1)), box, iconButton('plus', t('vpSecMore'), () => set(side, p[side] + 1)))) };
  };
  const from = field('start'); const to = field('end');
  const more = c.parts.length < 20 ? h('button', { type: 'button', class: 'btn text small vp-add-part', 'data-k': 'addpart', onclick: () => { const last = Math.max(...c.parts.map((x) => x.end)); const a = last < long - 1 ? last : 0; c.parts.push({ start: a, end: Math.min(long, a + Math.max(1, Math.round(p.end - p.start))) }); c.at = c.parts.length - 1; s.change(); s.redraw(); } }, icon('plus'), t('vpAddPart')) as HTMLButtonElement : null;
  const paint = () => { chosen.style.left = pct(p.start); chosen.style.width = pct(p.end - p.start); for (const k of ['start', 'end'] as const) { hs[k].style.left = pct(p[k]); hs[k].setAttribute('aria-valuenow', String(Math.round(p[k]))); hs[k].setAttribute('aria-valuetext', clock(p[k])); const box = k === 'start' ? from.box : to.box; if (document.activeElement !== box || box.value !== clock(p[k])) box.value = clock(p[k]); box.removeAttribute('aria-invalid'); } if (more) more.disabled = p.start <= 0 && p.end >= long; words.textContent = t('vpLenOf', { len: lt(p.end - p.start), all: lt(long) }); };
  function set(side: 'start' | 'end', x: number): void { const y = Math.min(long, Math.max(0, x)); if (side === 'start') p.start = Math.min(y, p.end - 1); else p.end = Math.max(y, p.start + 1); paint(); s.change(); }
  // (A finger anywhere on the bar takes the nearer handle; a chapter's edge holds it a little.)
  bar.addEventListener('pointerdown', (e) => {
    if (e.button) return; const box = bar.getBoundingClientRect(); const at = (x: number) => { const sec = Math.round(((x - box.left) / box.width) * long); const near = marks.find((m) => Math.abs(m.start - sec) < (long * 6) / box.width); return near ? near.start : sec; };
    const x = at(e.clientX); const side = (e.target as Element).closest('.vp-handle.start') ? 'start' : (e.target as Element).closest('.vp-handle.end') ? 'end' : Math.abs(x - p.start) <= Math.abs(x - p.end) ? 'start' : 'end';
    e.preventDefault(); e.stopPropagation(); hs[side].focus({ preventScroll: true }); bar.setPointerCapture(e.pointerId); if (!(e.target as Element).closest('.vp-handle')) set(side, x);
    const move = (m: PointerEvent) => set(side, at(m.clientX)); const end = () => { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', end); bar.removeEventListener('pointercancel', end); };
    bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
  });
  paint();
  const several = c.parts.length > 1 ? h('div', { class: 'vp-parts' }, ...c.parts.map((x, i) => h('span', { class: `vp-part${i === c.at ? ' on' : ''}` }, h('button', { type: 'button', class: 'plain', 'aria-pressed': String(i === c.at), 'data-k': `part:${i}`, onclick: () => { c.at = i; s.redraw(); } }, h('span', { dir: 'ltr' }, `${lt(x.start)} – ${lt(x.end)}`)),
    h('button', { type: 'button', class: 'plain x', 'aria-label': `${t('remove')}: ${clock(x.start)}–${clock(x.end)}`, onclick: () => { c.parts.splice(i, 1); c.at = Math.min(c.at, c.parts.length - 1); s.change(); s.redraw(); } }, icon('close'))))) : null;
  return [several, h('div', { class: 'vp-cutter' }, bar, h('div', { class: 'vp-times', dir: 'ltr' }, from.el, to.el), words), more, c.parts.length > 1 ? note(t('vpPartsEach')) : null].filter((x): x is HTMLElement => !!x);
}
function markList(s: VideoState): HTMLElement[] {
  const marks = videoOf(s)?.marks ?? []; const on = s.cut.marks; const all = on.size === marks.length; const head = h('span', { role: 'status' }, t('vpTicked', { n: localDigits(on.size), all: localDigits(marks.length) }));
  const put = () => { s.change(); s.redraw(); };
  return [h('div', { class: 'vp-marks-head' }, head, h('button', { type: 'button', class: 'btn text small', 'data-k': 'allmarks', onclick: () => { if (all) on.clear(); else marks.forEach((_, i) => on.add(i)); put(); } }, t(all ? 'vpNone' : 'vpAll'))),
    h('div', { class: 'vp-marks' }, ...marks.map((m, i) => h('button', { type: 'button', class: `vp-mark${on.has(i) ? ' on' : ''}`, role: 'checkbox', 'aria-checked': String(on.has(i)), 'data-k': `mark:${i}`, onclick: () => { if (on.has(i)) on.delete(i); else on.add(i); put(); } }, tick(), h('span', { class: 'vp-mark-name', dir: 'auto' }, m.title), h('small', { dir: 'ltr' }, lt(m.start)), h('small', { class: 'len' }, lt(m.end - m.start))))),
    note(t(all ? 'vpMarksAll' : 'vpMarksEach'))];
}

/** What to do with the segments SponsorBlock knows. (YouTube only: it knows no other site.) */
export function sponsorBlock(s: VideoState): HTMLElement | null {
  const v = videoOf(s); const id = v ? youtubeId(v.url) ?? (/^youtube$/i.test(v.site ?? '') ? v.id : null) : null; const rows = s.list?.youtube(); if (v ? !id : !rows) return null; const o = s.o; const c = s.cut;
  if (id && o.sponsor !== 'off' && c.found === undefined) { c.found = 'asking'; void segmentsOf(id, SPONSOR_CATS).then((x) => { c.found = x; }, () => { c.found = 'failed'; }).then(() => { s.change(); s.redraw(); }); }
  const set = (m: VideoOptions['sponsor']) => () => { o.sponsor = m; s.change(); s.redraw(); }; const f = c.found; const known = Array.isArray(f) ? f : null; const mine = known?.filter((x) => o.sponsorCats.includes(x.cat)) ?? [];
  const say = o.sponsor === 'off' || !id ? '' : f === 'asking' ? t('vpSbAsking') : f === 'failed' ? t('vpSbFailed') : !mine.length ? t('vpSbNone') : o.sponsor === 'remove' ? t('vpSbOut', { len: lt(takenOut(s)), all: lt(v?.duration ?? 0) }) : t('vpSbMarks', { n: localDigits(union(mine).length) });
  return block(t('videoSponsorMode'), h('div', { class: 'segmented', role: 'group', 'aria-label': t('videoSponsorMode') }, ...([['off', t('vpSbKeep')], ['mark', t('vpSbMark')], ['remove', t('vpSbRemove')]] as const).map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(o.sponsor === k), 'data-k': `sb:${k}`, onclick: set(k) }, l))),
    o.sponsor !== 'off' ? chips(t('videoSponsorCats'), ...SPONSOR_CATS.map((k) => { const n = known?.filter((x) => x.cat === k).reduce((a, x) => a + x.end - x.start, 0) ?? 0; return chip(t(`sbCat_${k}` as 'sbCat_sponsor'), o.sponsorCats.includes(k), () => { const i = o.sponsorCats.indexOf(k); if (i >= 0) { if (o.sponsorCats.length > 1) o.sponsorCats.splice(i, 1); } else o.sponsorCats.push(k); s.change(); s.redraw(); }, { k: `cat:${k}`, sub: n ? lt(n) : undefined }); })) : null,
    say ? h('p', { class: `vp-note${o.sponsor === 'remove' && mine.length ? ' strong' : ''}`, role: 'status' }, say) : null, o.sponsor === 'remove' && mine.length ? note(t('vpSbOutHint')) : null);
}
