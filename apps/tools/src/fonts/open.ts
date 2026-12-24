// A font opened: the user's own line large, in every weight; all the letters it has of each script; what it says of
// itself, its licence, its files; where it is used; and what can be done with it. The right half of the page on a
// computer, a page of its own on a phone. A font tried and not kept is shown the same way, with «Get».
import { h, icon, iconButton, toast } from '../ui/dom';
import { t, localDigits, formatBytes } from '../i18n';
import type { ShelfFont } from '../player/fontNet/shelf';
import type { ScriptName, FontFacts } from '../../../../shared/font-ts/facts';
import type { Cmap } from '../../../../shared/font-ts/sfnt';
import { faceOf, handsOf, isDamaged, kindOf, stepsOf, type Family } from './families';
import { lettersOfScript, lineFor } from './samples';
import { btn, familyMenu, removeFamily, ring, sampleBar, sampleIn, sampleOf, sideOf, toggleApp, toggleSubs } from './bits';
import { dayWord, handWord, kindWord, licenceWord, placeWord, scriptWord, weightWord } from './words';
import * as A from './act';
import type { Ctx, Subject } from './ctx';

export interface OpenPane { el: HTMLElement; draw(s: Subject | null): void }
const CMAPS = 12; const SIZE = 'kt.fonts.big'; const MIN = 20, MAX = 96;

export function openPane(c: Ctx, close: () => void, kept: (family: string) => void): OpenPane {
  const el = h('section', { class: 'fp-open', 'data-open-font': '1', 'aria-label': t('fpTheFont') }); let shownKey = ''; let script: ScriptName | '' = ''; let letters = 0;
  let size = (() => { const n = Number(localStorage.getItem(SIZE)); return n >= MIN && n <= MAX ? n : 44; })(); const maps = new Map<string, Promise<Cmap | null>>(); let serial = 0;
  const cmap = (key: string, get: () => Promise<Uint8Array | null>): Promise<Cmap | null> => { let p = maps.get(key); if (!p) { p = (async () => { const b = await get(); if (!b) return null; const S = await import('../../../../shared/font-ts/sfnt'); const f = S.facesOf(b)[0]; return f ? S.cmapOf(b, f) : null; })().catch(() => null); maps.set(key, p); if (maps.size > CMAPS) maps.delete(maps.keys().next().value!); } return p; };

  interface Shown { id: string; name: string; family?: Family; tried?: Extract<Subject, { tried: unknown }>['tried']; scripts: ScriptName[]; facts: FontFacts | null; lines: { weight: number; italic: boolean; draw: (o: { cls?: string; text?: string }) => HTMLElement }[]; bytes: () => Promise<Uint8Array | null>; bad: boolean }
  const shownOf = (s: Subject): Shown | null => {
    if ('tried' in s) {
      const x = s.tried; const css = `kt-${x.id}`; const facts = x.files[0].facts; const scripts = [...new Set(x.files.flatMap((f) => f.facts.scripts.filter((y) => y.whole).map((y) => y.script)))];
      return { id: x.id, name: x.family, tried: x, scripts, facts, bad: false, bytes: async () => x.files[0].bytes, lines: x.files.map((f) => ({ weight: f.facts.weight, italic: f.facts.italic, draw: (o: { cls?: string; text?: string }) => { const e = sampleIn(c, css, scripts, { ...o, weight: f.facts.weight }); if (f.facts.italic) e.style.fontStyle = 'italic'; return e; } })).sort((a, b) => Number(a.italic) - Number(b.italic) || a.weight - b.weight) };
    }
    const f = c.families().find((x) => x.key === s.key); if (!f) return null; const face = faceOf(f);
    const lines = f.files.filter((x) => !isDamaged(x)).flatMap((x) => (stepsOf(x).length ? stepsOf(x) : [400]).map((w) => ({ weight: w, italic: !!x.facts?.italic, draw: (o: { cls?: string; text?: string }) => sampleOf(c, x, f.scripts, { ...o, weight: x.facts?.weights ? w : undefined }) }))); const had = new Set<string>();
    return { id: f.key, name: f.name, family: f, scripts: f.scripts, facts: face.facts, bad: f.damaged, bytes: () => A.bytesOf(face.ref), lines: lines.filter((l) => { const k = `${l.weight}|${l.italic}`; return !had.has(k) && had.add(k); }).sort((a, b) => Number(a.italic) - Number(b.italic) || a.weight - b.weight) };
  };
  const card = (title: string, cls: string, ...kids: (Node | null)[]): HTMLElement => h('section', { class: `fp-card ${cls}` }, h('h3', null, title), ...kids);

  /* ---------- the letters ---------- */
  function lettersCard(x: Shown): HTMLElement | null {
    if (!x.scripts.length) return null; if (!script || !x.scripts.includes(script)) { const first = c.samples().on; script = x.scripts.includes(first) ? first : x.scripts[0]; }
    const grid = h('div', { class: 'fp-letters', lang: script === 'arabic' ? 'ar' : null, dir: script === 'arabic' || script === 'hebrew' ? 'rtl' : 'ltr' }, ring()); const big = h('div', { class: 'fp-letter-big', hidden: true }); const more = btn('chevronDown', t('more'), 'fp-letters-more', () => { letters += 240; void fill(); }, 'text small'); more.hidden = true; const mine = ++serial;
    const main = x.lines.find((l) => !l.italic && l.weight >= 400) ?? x.lines[0]; if (!main) return null;
    const fill = async (): Promise<void> => {
      const m = await cmap(x.id, x.bytes); if (mine !== serial || !el.isConnected) return; const r = m ? lettersOfScript(script as ScriptName, (cp) => m.glyph(cp) > 0, 0, 240 + letters) : null; if (!r?.letters.length) { grid.replaceChildren(h('p', { class: 'hint' }, t('fpNoLetters'))); return; }
      grid.replaceChildren(...r.letters.map((ch) => { const s = main.draw({ cls: 'fp-letter', text: ch }); s.removeAttribute('dir'); return h('button', { type: 'button', class: 'fp-letter-btn', 'aria-label': ch, onclick: (e: Event) => { grid.querySelector('.on')?.classList.remove('on'); (e.currentTarget as HTMLElement).classList.add('on'); big.hidden = false; const b = main.draw({ cls: 'fp-letter', text: ch }); b.removeAttribute('dir'); big.replaceChildren(b, h('small', { dir: 'ltr' }, `U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`)); c.faces.sync(); } }, s); })); more.hidden = !r.more; c.faces.sync();
    };
    void fill();
    return card(t('fpLetters'), 'fp-letters-card', x.scripts.length > 1 ? h('div', { class: 'fp-chips wrap' }, ...x.scripts.map((s) => h('button', { type: 'button', class: 'chip' + (s === script ? ' on' : ''), 'aria-pressed': String(s === script), onclick: () => { script = s; letters = 0; draw(c.opened(), true); } }, scriptWord(s)))) : null, big, grid, more);
  }
  /* ---------- what it says of itself ---------- */
  const facts = (x: Shown): HTMLElement => {
    const f = x.facts; const row = (k: string, v: string | null | undefined, dir = 'auto'): HTMLElement | null => (v ? h('div', { class: 'fp-fact' }, h('dt', null, k), h('dd', { dir }, v)) : null); const look = x.family?.look; const hands = handsOf(x.scripts); const ways = look ? hands.flatMap((hd) => (look[hd] ? [`${hands.length > 1 ? `${handWord(hd)}: ` : ''}${kindWord(look[hd]!)}`] : [])) : [];
    const names = [...new Set(x.family?.names ?? f?.names ?? [])].filter((n) => n !== x.name && !/^\s*$/.test(n)); const files = x.family?.files ?? []; const bytes = x.family?.size ?? x.tried?.size ?? f?.size ?? 0;
    return card(t('fpFacts'), 'fp-facts', h('dl', null, row(t('fpKind'), ways.length ? ways.join('، ').replace(/، /g, document.documentElement.lang === 'ar' ? '، ' : ', ') : null), row(t('fpWeights'), f?.weights ? `${localDigits(f.weights[0])}–${localDigits(f.weights[1])}` : x.lines.length > 1 ? localDigits(x.lines.length) : null),
      row(t('fpScripts'), x.scripts.map(scriptWord).join(document.documentElement.lang === 'ar' ? '، ' : ', ')), row(t('fpGlyphs'), f?.glyphs ? localDigits(f.glyphs) : null), row(t('fpDesigner'), f?.designer), row(t('fpMaker'), f?.maker ?? f?.vendor), row(t('fpVersion'), f?.version?.replace(/^version\s*/i, ''), 'ltr'), row(t('fpSize'), files.length > 1 ? `${formatBytes(bytes)} · ${t('fpFilesN', { n: localDigits(files.length) })}` : formatBytes(bytes)), names.length ? h('div', { class: 'fp-fact' }, h('dt', null, t('fpOtherNames')), h('dd', null, ...names.slice(0, 6).map((n) => h('bdi', { class: 'fp-name' }, n)))) : null));
  };
  const licence = (f: FontFacts | null): HTMLElement | null => { if (!f) return null; const text = f.licence ?? f.copyright; const say = h('p', { class: 'fp-lic-text', dir: 'auto' }, text ?? ''); const url = f.licenceUrl && /^https?:\/\//i.test(f.licenceUrl) ? f.licenceUrl : null;
    return card(t('fpLicence'), 'fp-lic', h('div', { class: 'fp-lic-kind', 'data-kind': f.licenceKind }, icon(f.licenceKind === 'open' || f.licenceKind === 'free' ? 'check' : 'info'), h('span', { class: 'grow' }, licenceWord(f.licenceKind)), url ? btn('external', t('fpLicPage'), 'fp-lic-open', () => void import('../native').then((n) => n.openExternal(url)), 'text small') : null), text ? h('details', null, h('summary', null, t('fpLicRead')), say) : null); };
  const used = (f: Family): HTMLElement => {
    const u = A.usesOf(f); const li = (ic: string, text: string, act?: HTMLElement): HTMLElement => h('li', null, icon(ic), h('span', { class: 'grow', dir: 'auto' }, text), act ?? null); const rows = [u.subs ? li('subtitles', t('fpUsedSubs')) : null, u.app ? li('type', t('fpUsedApp')) : null,
      ...u.asked.map((a) => li('film', t('fpUsedAsked', { name: a }), btn('undo', t('fpTakeBack'), 'fp-unchoose', async () => { const C = await import('../player/fontNet/choices'); const gone = await C.undoChoice(a); c.redraw(); toast(t('fpTakenBack', { name: a }), 'info', 5000, { label: t('undoAct'), run: () => { void C.putBack(gone).then(() => c.redraw()); } }); }, 'text small'))),
      f.files.some((x) => x.lastUsed) ? li('clock', t('fpLastDrawn', { d: dayWord(Math.max(...f.files.map((x) => x.lastUsed ?? 0))) })) : null].filter((x): x is HTMLElement => !!x);
    return card(t('fpUsedWhere'), 'fp-used', rows.length ? h('ul', null, ...rows) : h('p', { class: 'hint' }, t('fpUsedNot')));
  };
  const files = (f: Family): HTMLElement | null => {
    const one = (x: ShelfFont): HTMLElement => h('li', { 'data-ref': x.ref }, icon(x.place === 'computer' ? 'tv' : x.place === 'folder' ? 'folder' : 'file'), h('span', { class: 'grow' }, h('bdi', { class: 'fp-file' }, x.file), h('small', null, [x.facts ? `${weightWord(x.facts.weight)}${x.facts.italic ? ` · ${t('fpItalic')}` : ''}` : '', placeWord(x.place), formatBytes(x.size), isDamaged(x) ? t('fpDamagedOne') : ''].filter(Boolean).join(' · '))),
      x.path && A.canReveal() ? iconButton('external', t('showInFolder'), () => void A.reveal(x.path!)) : null, x.id && f.files.length > 1 ? iconButton('trash', t('remove'), () => void removeFamily(c, [x], x.file)) : null);
    const all = f.files; const list = h('ul', null, ...all.slice(0, 6).map(one)); const more = all.length > 6 ? btn('chevronDown', t('fontsShowAll', { n: localDigits(all.length) }), 'fp-files-more', () => { list.append(...all.slice(6).map(one)); more!.remove(); }, 'text small') : null; return card(t('fpFiles'), 'fp-files', list, more);
  };

  /* ---------- drawn ---------- */
  function draw(s: Subject | null, stay = false): void {
    const x = s ? shownOf(s) : null; el.classList.toggle('no-font', !x);
    if (!x) { shownKey = ''; el.replaceChildren(...(s ? [] : [h('div', { class: 'fp-open-none' }, icon('type'), h('p', null, t('fpPickOne')))])); if (s) close(); return; }
    const top = x.id === shownKey ? el.querySelector('.fp-open-body')?.scrollTop ?? 0 : 0; if (x.id !== shownKey) { script = ''; letters = 0; } shownKey = x.id; void stay;
    const f = x.family; const use = f ? A.usesOf(f) : null; const line = lineFor(x.scripts, c.samples()); const main = x.lines.find((l) => !l.italic && l.weight >= 400) ?? x.lines[0]; const k = f ? kindOf(f, c.samples().on) : null;
    const back = iconButton(c.pc() ? 'close' : 'back', t(c.pc() ? 'close' : 'back'), close); back.classList.add('fp-open-back');
    const own = f?.files.filter((y) => y.id) ?? []; const big = main ? main.draw({ cls: 'fp-big' }) : null; if (big) big.style.fontSize = `${size}px`;
    const zoom = h('input', { type: 'range', class: 'fp-zoom', min: MIN, max: MAX, step: 2, value: size, 'aria-label': t('fpLetterSize'), oninput: (e: Event) => { size = Number((e.target as HTMLInputElement).value); el.querySelectorAll<HTMLElement>('.fp-big').forEach((b) => { b.style.fontSize = `${size}px`; }); }, onchange: () => { try { localStorage.setItem(SIZE, String(size)); } catch { /* full */ } } });
    const lack = h('p', { class: 'fp-lack', hidden: true }); void cmap(x.id, x.bytes).then((m) => { if (!m || shownKey !== x.id) return; const miss = [...new Set([...line.text])].filter((ch) => /\S/.test(ch) && !(m.glyph(ch.codePointAt(0)!) > 0)); lack.hidden = !miss.length; lack.textContent = miss.length ? t('fpLacks', { x: miss.slice(0, 12).join(' ') }) : ''; });
    const kept1 = f && c.mode === 'phone' && own.length ? btn('folder', t('fpSaveShort'), 'fn-save', () => void A.keepOut(own)) : f && c.mode === 'windows' && own.length ? installBtn(f) : null;
    el.replaceChildren(h('header', { class: 'fp-open-head' }, back, h('div', { class: 'grow' }, h('h2', { dir: 'auto' }, x.name), h('small', null, [k ? kindWord(k.kind) : '', f ? f.places.map(placeWord).join(' · ') : t('fpTrying')].filter(Boolean).join(' · '))), f ? iconButton('more', t('fnMore'), (e) => void familyMenu(c, f, e, { opened: true })) : null),
      h('div', { class: 'fp-open-body' },
        x.bad ? h('div', { class: 'fp-bad' }, icon('alert'), h('span', null, t('fpDamagedLong'))) : null,
        x.bad ? null : h('div', { class: 'fp-stage' }, big, lack, h('div', { class: 'fp-stage-foot' }, sampleBar(c), h('label', { class: 'fp-zoom-box' }, h('span', { class: 'fp-zoom-a', 'aria-hidden': 'true' }, 'A'), zoom, h('span', { class: 'fp-zoom-a big', 'aria-hidden': 'true' }, 'A')))),
        f && !x.bad ? h('div', { class: 'fp-acts' }, btn(use!.subs ? 'check' : 'subtitles', t(use!.subs ? 'fpUsedSubs' : 'fpUseSubs'), 'fp-subs', () => void toggleSubs(c, f), use!.subs ? 'tonal on' : 'primary'), btn(use!.app ? 'check' : 'type', t(use!.app ? 'fpUsedApp' : 'fpUseApp'), 'fp-app', () => void toggleApp(c, f), use!.app ? 'tonal on' : 'tonal'), btn('columns', t('fpCompare'), 'fp-side', () => c.toggleSide(sideOf(f))), kept1, btn(c.shares ? 'share' : 'download', t(c.shares ? 'share' : 'fpCopyShort'), 'fp-share', () => void A.share(f.files)), own.length ? btn('trash', t('remove'), 'fn-remove', () => void removeFamily(c, own, f.name)) : null) : null,
        x.tried ? h('div', { class: 'fp-acts' }, btn('download', t('fpGet'), 'fp-get', () => void get(x.tried!.id, x.name), 'primary'), btn('columns', t('fpCompare'), 'fp-side', () => c.toggleSide({ id: x.id, name: x.name, css: `kt-${x.id}`, scripts: x.scripts })), btn('close', t('fpLetGo'), 'fp-drop', () => { void import('../player/fontNet/tryout').then((m) => { m.dropTried(x.id); close(); c.redraw(); }); })) : null,
        x.lines.length > 1 ? card(t('fpWeights'), 'fp-weights', ...x.lines.map((l) => h('div', { class: 'fp-weight' }, h('small', null, `${weightWord(l.weight)}${l.italic ? ` · ${t('fpItalic')}` : ''}`, h('span', null, localDigits(l.weight))), l.draw({})))) : null,
        x.bad ? null : lettersCard(x), f ? used(f) : null, facts(x), licence(x.facts), f ? files(f) : null));
    const body = el.querySelector('.fp-open-body'); if (body) body.scrollTop = top; c.faces.sync();
  }
  // (Installed already: the same button takes it out again.)
  const installBtn = (f: Family): HTMLElement => {
    const own = f.files.filter((x) => x.id); let at: string[] = []; const b = btn('download', t('fpInstallShort'), 'fn-install', async () => { b.disabled = true; if (b.dataset.act === 'fn-uninstall') await A.takeOut(at, f.name); else await A.keepOut(own); await look(); });
    const look = async (): Promise<void> => { at = await A.installedOf(own); const on = at.length > 0 && at.length >= own.length; b.dataset.act = on ? 'fn-uninstall' : 'fn-install'; b.lastElementChild!.textContent = t(on ? 'fnUninstall' : 'fpInstallShort'); b.disabled = false; }; void look(); return b;
  };
  async function get(id: string, name: string): Promise<void> { const ok = await (await import('../player/fontNet/tryout')).keepTried(id); if (!ok) { toast(t('fpGetFailed', { name }), 'error', 5000); return; } toast(t('fpGot', { name })); kept(name); }
  return { el, draw };
}
