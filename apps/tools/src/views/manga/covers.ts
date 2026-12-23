// Every cover of one manga: by volume in all languages, or one language's volumes in a row. A phone opens a cover full
// screen; a computer keeps the chosen one large beside the grid. Which covers there are: manga/coverSet.ts; the full
// screen view: views/pictureViewer.ts, the app's own for any list of pictures.
import css from '../../styles/manga-covers.css' with { type: 'text' };
import { h, icon, iconButton, fadeEdges, openSheet, toast } from '../../ui/dom';
import { pushLayer } from '../../ui/backstack';
import { offerUndo } from '../../ui/undo';
import { canShareFiles } from '../../ui/shareMany';
import { t, getLang, localDigits, arCount } from '../../i18n';
import { openPictures, type Picture, type PictureAction, type PictureSize, type PictureViewer } from '../pictureViewer';
import { byVolume, chooseCover, chosenBytes, chosenCover, hashPixels, languages, loadCovers, volumeKey, volumeOrder, type ChosenCover, type Cover, type CoverKind, type CoverLoad, type CoverSet } from '../../manga/coverSet';
import { picture, pictureSrc } from '../../manga/covers';
import { mangaEngine, type MangaEngine } from '../../manga/engine';
import { infoOf, setCover } from '../../manga/known';
import { UNKNOWN } from '../../manga/lang';
import { coverOf, mayShow, onPolicyChange, sourcesAllowed } from '../../manga/policy';
import { onRated } from '../../manga/rating';
import type { Work } from '../../manga/types';
import { copyCover, saveCovers, saveOne, shareCover } from './coverSave';

const isPc = (): boolean => document.documentElement.classList.contains('pc');
/** An address of the engine on this device, or bytes already here: shown as it is. */
const local = (u: string): boolean => /^(?:blob:|data:|https?:\/\/(?:127\.0\.0\.1|localhost)[:/])/.test(u);

/* ---------- words ---------- */
const covers = (n: number): string => {
  const l = getLang(); if (l === 'ar') return arCount(n, { one: 'غلاف واحد', two: 'غلافان', few: 'أغلفة', many: 'غلافًا', hundred: 'غلافٍ' });
  return l === 'ja' ? `${n}点` : l === 'ko' ? `표지 ${n}개` : l === 'zh' ? `${n} 张` : `${n} ${n === 1 ? 'cover' : 'covers'}`;
};
const inLangs = (n: number): string => {
  const l = getLang(); if (l === 'ar') return n === 1 ? 'بلغة واحدة' : n === 2 ? 'بلغتين' : `بـ${arCount(n, { one: '', two: '', few: 'لغات', many: 'لغةً', hundred: 'لغةٍ' })}`;
  return l === 'ja' ? `${n}言語` : l === 'ko' ? `${n}개 언어` : l === 'zh' ? `${n} 种语言` : `${n} ${n === 1 ? 'language' : 'languages'}`;
};
const named = new Map<string, string>();
/** A language by its own name in its own script. `short`: without the country, where no other of that language is there. */
export function langName(tag: string, short = true): string {
  const k = `${tag}|${short}`; const had = named.get(k); if (had !== undefined) return had; const chinese = tag.startsWith('zh'); const ask = short && !chinese ? tag.split('-')[0] : tag; let s = tag;
  try { s = new Intl.DisplayNames([tag], { type: 'language', languageDisplay: chinese ? 'dialect' : 'standard' }).of(ask) ?? tag; } catch { /* the tag itself */ }
  s = s.charAt(0).toLocaleUpperCase(tag) + s.slice(1); named.set(k, s); return s;
}
const volumeName = (v: string): string => (Number.isFinite(volumeOrder(v)) ? t('mcVolume', { n: localDigits(v) }) : v);
/** What a cover is called: its volume, its chapter, or who has it. */
const nameOf = (c: Cover): string => (c.volume !== undefined ? (c.kind === 'chapter' ? t('chapterN', { n: localDigits(c.volume) }) : volumeName(c.volume)) : c.from === 'work' ? t('mcOriginal') : c.by ?? c.note ?? t('mcOthers'));

/* ---------- the engine ---------- */
let engineOf: (() => Promise<MangaEngine | null> | MangaEngine | null) | undefined = mangaEngine;
/** How to reach the engine that runs the extensions, told once by the section when it has one: every linked extension's
 *  own cover is then in the set. Without it the catalogues' covers are shown. */
export function setCoverEngine(f: (() => Promise<MangaEngine | null> | MangaEngine | null) | undefined): void { engineOf = f; }

interface Card { c: Cover; el: HTMLButtonElement; pic: HTMLElement; img: HTMLImageElement; cap: HTMLElement; ask?: AbortController; free?: () => void }
let shown: { close(): void } | null = null;

/** The covers of `w`. `at` opens one of them full screen at once: its address, its number, or a volume's. `title`: the
 *  title the page it is opened from shows. */
export function openCovers(w: Work, o: { at?: string; title?: string } = {}): void {
  // (Asked as for the library: what is always left out of browsing may still be opened, and then has its covers.)
  shown?.close(); if (!mayShow(w, 'library')) return; if (!document.getElementById('mc-css')) document.head.append(h('style', { id: 'mc-css' }, css as string));
  const pc = isPc(); const app = document.getElementById('app') ?? document.body; const title = o.title ?? (w.titles.find((x) => x.kind === 'main') ?? w.titles[0])?.text ?? '';
  const nav = (navigator.languages ?? []).map(String); const first = [getLang(), ...nav, 'en', ...(w.origin ? [w.origin] : [])]; const order = [...(w.origin ? [w.origin] : []), ...first];
  let set: CoverSet = { covers: [], kinds: [] }; let busy = true; let failed: string[] = []; let lang: string | null = null; let kind: CoverKind | 'front' = 'front'; let allLangs = false;
  let load: CoverLoad | null = null; let stop = new AbortController(); let viewer: PictureViewer | null = null; let gone = false; let want = o.at; let at = ''; let picked = false;

  /* ---------- its parts ---------- */
  const count = h('small', { class: 'mc-count' }); const saveBtn = iconButton('download', t('mcSaveMany'), (e) => openSave(e)); const moreBtn = iconButton('more', t('more'), (e) => openMore(e));
  const head = h('header', { class: 'topbar' }, iconButton('back', t('back'), () => close()), h('div', { class: 'title' }, h('span', null, h('bdi', null, pc ? title : t('mcCovers'))), pc ? null : count), h('div', { class: 'topbar-actions' }, saveBtn, moreBtn));
  const wait = h('div', { class: 'mc-wait', role: 'progressbar', 'aria-label': t('loading') }); const langs = h('div', { class: 'mc-chips', role: 'group', 'aria-label': t('language') }); const kinds = h('div', { class: 'mc-chips mc-kinds', role: 'group', 'aria-label': t('mcCovers'), hidden: true });
  const part = h('div', { class: 'mc-part', role: 'status', hidden: true }, icon('alert'), h('span', null, t('mcPart')), h('button', { type: 'button', class: 'btn tonal small', onclick: () => start() }, t('tryAgain')));
  const grid = h('div', { class: 'mc-grids' }); const total = h('span', { class: 'mc-total' }); const side = pc ? h('aside', { class: 'mc-side' }) : null;
  const body = pc ? h('div', { class: 'body mc-body' }, side, h('div', { class: 'mc-main' }, h('h1', { class: 'mc-h1' }, t('mcCovers'), total), langs, kinds, part, grid)) : h('div', { class: 'body mc-body' }, part, grid);
  const view = h('div', { class: `view mc${pc ? ' mc-pc' : ''}` }, head, ...(pc ? [wait] : [h('div', { class: 'mc-bars' }, langs, kinds), wait]), body);

  /* ---------- what is shown ---------- */
  const typed = (): boolean => set.kinds.some((k) => k.kind === 'back' || k.kind === 'chapter');
  const ofKind = (c: Cover): boolean => (typed() ? c.kind === (kind === 'front' ? 'volume' : kind) : true);
  const pool = (): Cover[] => set.covers.filter(ofKind); const list = (): Cover[] => pool().filter((c) => lang === null || c.lang === lang);
  /** A page the reader made its cover (readerPage.ts): it stands before any chosen here, until one is chosen here. */
  let page: string | null = null; const readPage = infoOf(w.key).then((i) => { page = i.cover ?? null; if (page && !gone) { marks(); if (pc) drawSide(); viewer?.again(); } }, () => undefined);
  /** The one the work is shown with now: the chosen one, else the one its own picture is. */
  const isCurrent = (c: Cover): boolean => { if (page) return false; const x = chosenCover(w); return x ? c.ids.includes(x.id) : c.all.includes('work'); };
  const twin = new Map<string, boolean>(); const short = (tag: string): boolean => { const b = tag.split('-')[0]; if (!twin.has(b)) twin.set(b, new Set(set.covers.filter((c) => c.lang.split('-')[0] === b).map((c) => c.lang)).size > 1); return !twin.get(b); };
  const speech = (c: Cover): string => (c.lang === UNKNOWN ? '' : langName(c.lang, short(c.lang)));
  /** A picture nobody has rated, of a work nobody has rated: blurred while the reader wants nothing for adults. */
  const veil = (c: Cover): boolean => !c.rating && coverOf(w, 'library') === 'blur';
  const under = (c: Cover): string => [speech(c), c.kind === 'back' ? t('mcBack') : '', c.edition ? w.editions.find((e) => e.id === c.edition)?.label ?? '' : '', c.volume !== undefined ? c.note ?? '' : ''].filter(Boolean).join(' · ');

  /* ---------- the pictures ---------- */
  const cards = new Map<string, Card>(); let line: (() => void)[] = []; const idle = (f: () => void): void => { line.push(f); if (line.length === 1) setTimeout(step, 60); };
  // (Looked at one by one, a few milliseconds each, so scrolling stays smooth.)
  const step = (): void => { const f = line[0]; if (!f || gone) { line = []; return; } f(); line.shift(); if (line.length) setTimeout(step, 30); };
  const look = (k: Card): void => {
    if (k.c.hash && !k.c.guessed) return; const c = k.c; idle(() => {
      const im = k.img; if (im.naturalWidth && im.isConnected) measure(c, im, im.naturalWidth, im.naturalHeight);
    });
  };
  const measure = (c: Cover, im: CanvasImageSource, w0: number, h0: number): void => {
    const s = Math.min(1, 320 / w0); const cv = document.createElement('canvas'); cv.width = Math.max(9, Math.round(w0 * s)); cv.height = Math.max(8, Math.round(h0 * s));
    const g = cv.getContext('2d', { willReadFrequently: true }); if (!g) return; g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, cv.width, cv.height);
    try { load?.learn(c, hashPixels(g.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height)); } catch { /* the engine's own address: its bytes may not be read from here (probe has them) */ }
  };
  /** The covers nobody gave a volume (the work's own, an extension's) are looked at as soon as all have answered, wherever
   *  they stand: most are the first volume's picture once more, and the one the work is shown with now is among them. */
  const probed = new Set<string>(); let probing = false;
  const probe = async (): Promise<void> => {
    if (probing || busy) return; const sig = stop.signal; const todo = set.covers.filter((x) => x.volume === undefined && !x.hash && !probed.has(x.id)).slice(0, 24); if (!todo.length) return; probing = true;
    for (const c of todo) {
      probed.add(c.id); try { const b = local(c.small) ? await (await fetch(c.small, { signal: sig })).blob() : await picture(c.small, { signal: sig, prio: 1 }); if (gone || sig.aborted) break; const bmp = await createImageBitmap(b); measure(c, bmp, bmp.width, bmp.height); bmp.close(); } catch { if (gone || sig.aborted) break; }
    }
    // (What was learnt is told together, a moment later: until then the page still says that it is not all.)
    setTimeout(() => { probing = false; if (!gone) draw(); }, 340);
  };
  const show = (k: Card): void => {
    if (k.ask || k.free) return; const u = k.c.small; k.el.classList.remove('fail'); if (local(u)) { k.free = () => undefined; k.img.src = u; return; }
    const ask = (k.ask = new AbortController()); k.el.classList.add('asking'); void pictureSrc(u, { signal: ask.signal, prio: 1 }).then((r) => { if (ask.signal.aborted || k.ask !== ask) { r.release(); return; } k.ask = undefined; k.free = r.release; k.img.src = r.src; }, () => { if (k.ask === ask) { k.ask = undefined; k.el.classList.remove('asking'); k.el.classList.add('fail'); } });
  };
  const hide = (k: Card): void => { k.ask?.abort(); k.ask = undefined; k.free?.(); k.free = undefined; k.img.removeAttribute('src'); k.el.classList.remove('in', 'asking'); };
  const by = new WeakMap<Element, Card>(); const near = new IntersectionObserver((es) => { for (const e of es) { const k = by.get(e.target); if (k) { if (e.isIntersecting) show(k); else hide(k); } } }, { root: body, rootMargin: '700px 0px' });
  const card = (c: Cover): Card => {
    const had = cards.get(c.id); if (had) { had.c = c; return had; }
    const img = h('img', { alt: '', draggable: 'false' }) as HTMLImageElement; const pic = h('span', { class: 'mc-pic' }, img, h('span', { class: 'mc-tick' }, icon('check'))); const cap = h('span', { class: 'mc-cap', dir: 'auto' });
    const el = h('button', { type: 'button', class: 'mc-card', 'data-id': c.id }, pic, cap) as HTMLButtonElement; const k: Card = { c, el, pic, img, cap };
    img.onload = () => { el.classList.remove('asking'); el.classList.add('in'); look(k); }; img.onerror = () => { if (img.getAttribute('src')) { el.classList.remove('asking'); el.classList.add('fail'); } };
    el.onclick = () => { if (pc && !k.c.ids.includes(at)) pick(k.c.id); else full(k.c.id); };
    by.set(el, k); near.observe(el); cards.set(c.id, k); return k;
  };

  /* ---------- drawing ---------- */
  let cols = 3; const GAP = pc ? 14 : 11;
  const chip = (label: Node | string, n: number | null, on: boolean, run: () => void, more: Record<string, string> = {}): HTMLElement => h('button', { type: 'button', class: `chip mc-chip${on ? ' on' : ''}`, 'aria-pressed': String(on), onclick: run, ...more }, on ? icon('check') : null, typeof label === 'string' ? h('span', null, label) : label, n === null ? null : h('span', { class: 'mc-n' }, localDigits(n)));
  const drawChips = (): void => {
    const all = pool(); const ls = languages(all, first); if (lang !== null && !ls.some((l) => l.lang === lang)) lang = null; const keep = (document.activeElement as HTMLElement | null)?.closest('.mc-chip')?.getAttribute('data-key');
    const FEW = 6; const cut = pc && !allLangs && ls.length > FEW + 1; let vis = cut ? ls.slice(0, FEW) : ls; const mine = cut && lang !== null ? ls.find((l) => l.lang === lang) : undefined; if (mine && !vis.includes(mine)) vis = [...vis.slice(0, FEW - 1), mine];
    langs.hidden = ls.length < 1; const to = (l: string | null) => (): void => { if (lang === l) return; lang = l; picked = false; draw(); body.scrollTo({ top: 0 }); };
    langs.replaceChildren(chip(t('filterAll'), all.length, lang === null, to(null), { 'data-key': 'all' }), ...vis.map((l) => chip(h('bdi', { lang: l.lang }, langName(l.lang, short(l.lang))), l.n, l.lang === lang, to(l.lang), { 'data-key': l.lang, 'data-lang': l.lang })), ...(cut ? [h('button', { type: 'button', class: 'chip mc-chip', 'data-key': 'more', 'aria-expanded': 'false', onclick: () => { allLangs = true; drawChips(); } }, t('mcMoreLangs', { n: localDigits(ls.length - vis.length) }))] : pc && allLangs && ls.length > FEW + 1 ? [h('button', { type: 'button', class: 'chip mc-chip', 'data-key': 'more', 'aria-expanded': 'true', onclick: () => { allLangs = false; drawChips(); } }, t('mcFewer'))] : []));
    kinds.hidden = !typed(); if (typed()) { const names: Record<CoverKind, string> = { volume: t('mcVolumes'), back: t('mcBacks'), chapter: t('chapters'), other: t('mcOthers') }; const now = kind === 'front' ? 'volume' : kind; kinds.replaceChildren(...set.kinds.map((k) => chip(names[k.kind], k.n, k.kind === now, () => { if (now === k.kind) return; kind = k.kind; lang = null; picked = false; draw(); body.scrollTo({ top: 0 }); }, { 'data-key': `kind:${k.kind}`, 'data-kind': k.kind }))); } else kind = 'front';
    if (keep) view.querySelector<HTMLElement>(`.mc-chip[data-key="${CSS.escape(keep)}"]`)?.focus({ preventScroll: true }); if (!pc) for (const x of [langs, kinds]) if (!x.hidden) fadeEdges(x);
  };
  const gridOf = (cs: Cover[], cap: (c: Cover) => [string, string?]): HTMLElement => h('div', { class: 'mc-grid' }, ...cs.map((c) => { const k = card(c); k.el.classList.toggle('veil', veil(c)); const [text, l] = cap(c); k.cap.textContent = text; if (l) k.cap.lang = l; else k.cap.removeAttribute('lang'); k.el.setAttribute('aria-label', [nameOf(c), under(c)].filter(Boolean).join(' · ')); return k.el; }));
  const section = (name: string, cs: Cover[], cap: (c: Cover) => [string, string?], extra: Record<string, string> = {}): HTMLElement => h('section', { class: 'mc-sec', style: { containIntrinsicBlockSize: `auto ${46 + Math.ceil(cs.length / cols) * (rowH() + GAP)}px` }, ...extra }, h('h2', { class: 'mc-h' }, h('span', { dir: 'auto' }, name), h('small', null, covers(cs.length))), gridOf(cs, cap));
  const rowH = (): number => ((grid.clientWidth || 380) - GAP * (cols - 1)) / cols * 1.5 + 32;
  const skeleton = (n: number): HTMLElement => h('div', { class: 'mc-grid mc-skel', 'aria-hidden': 'true' }, ...Array.from({ length: n }, () => h('span', { class: 'mc-card' }, h('span', { class: 'mc-pic' }), h('span', { class: 'mc-cap' }))));
  function draw(): void {
    if (gone) return; twin.clear(); drawChips(); const cs = list(); const ids = new Set(cs.map((c) => c.id)); const top = body.scrollTop; for (const [id, k] of cards) if (!ids.has(id)) { hide(k); near.unobserve(k.el); cards.delete(id); }
    const own = (c: Cover): [string, string?] => (c.volume === undefined ? [nameOf(c)] : c.lang === UNKNOWN ? [''] : [speech(c), c.lang]); const nm = (c: Cover): [string] => [nameOf(c)]; const vols = cs.filter((c) => c.volume !== undefined), rest = cs.filter((c) => c.volume === undefined);
    const parts: HTMLElement[] = !cs.length ? [] : lang !== null ? [gridOf(cs, nm)] : [...byVolume(vols).map((p) => section(p.covers[0].kind === 'chapter' ? nameOf(p.covers[0]) : volumeName(p.volume!), p.covers, own, { 'data-volume': p.volume! })), ...(rest.length ? [vols.length ? section(t('mcOthers'), rest, nm) : gridOf(rest, nm)] : [])];
    const bare = busy && !vols.length; if (bare) { if (parts.length) parts[0] = h('div', { class: 'mc-grid' }, ...[...parts[0].children], ...[...skeleton(Math.max(3, cols * 3 - rest.length)).children].map((x) => { x.classList.add('mc-ghost'); return x as HTMLElement; })); else parts.push(skeleton(cols * 3)); }
    if (!parts.length) parts.push(empty()); grid.replaceChildren(...parts); body.scrollTop = top;
    const n = pool().length; const nl = languages(pool(), first).length; const words = bare ? t('loading') : n ? covers(n) : ''; count.replaceChildren(h('bdi', null, title), ...(words ? [h('span', null, `\u00a0· ${words}`)] : [])); total.textContent = bare ? t('loading') : !n ? '' : nl > 1 ? t('mcInLangs', { covers: covers(n), langs: inLangs(nl) }) : covers(n);
    void probe(); wait.hidden = !busy && !probing; body.classList.toggle('mc-bare', !cs.length && !busy); part.hidden = busy || !failed.length || !cs.length; saveBtn.hidden = !set.covers.length || bare; marks(); if (pc) drawSide(); follow();
  }
  const empty = (): HTMLElement => { const bad = failed.length > 0; return h('div', { class: 'empty mc-empty' }, h('div', { class: 'glyph' }, icon(bad ? 'alert' : 'images')), h('h2', null, t(bad ? 'mcFailed' : 'mcNone')), h('p', null, t(bad ? 'mcFailedText' : 'mcNoneText')), bad ? h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onclick: () => start() }, t('tryAgain'))) : null); };
  /** Which card is the work's cover now, and which one is shown large. */
  const marks = (): void => { for (const k of cards.values()) { const cur = isCurrent(k.c); k.el.classList.toggle('current', cur); const on = pc && k.c.ids.includes(at); k.el.classList.toggle('sel', pc ? on : cur); if (pc) k.el.setAttribute('aria-pressed', String(on)); } moreBtn.hidden = !chosenCover(w); };

  /* ---------- a computer: the large one beside the grid ---------- */
  const held: { free?: () => void; id?: string } = {}; let big: { root: HTMLElement; box: HTMLElement; low: HTMLImageElement; img: HTMLImageElement; name: HTMLElement; n: HTMLElement; acts: HTMLElement; prev: HTMLButtonElement; next: HTMLButtonElement } | null = null;
  const makeSide = (): NonNullable<typeof big> => {
    const rtl = document.documentElement.dir === 'rtl'; const low = h('img', { alt: '', class: 'mc-low', draggable: 'false' }) as HTMLImageElement; const img = h('img', { alt: '', class: 'mc-high', draggable: 'false' }) as HTMLImageElement; const arrow = (d: 1 | -1): HTMLButtonElement => h('button', { type: 'button', class: `mc-arrow ${d < 0 ? 'mc-prev' : 'mc-next'}`, 'aria-label': t(d < 0 ? 'previous' : 'next'), title: t(d < 0 ? 'previous' : 'next'), onclick: (e: Event) => { e.stopPropagation(); go(d); } }, icon((d < 0) !== rtl ? 'chevronLeft' : 'chevronRight')) as HTMLButtonElement;
    const prev = arrow(-1), next = arrow(1); const box = h('div', { class: 'mc-big' }, h('button', { type: 'button', class: 'mc-open', 'aria-label': t('mcFull'), title: t('mcFull'), onclick: () => { if (at) full(at); } }, low, img), prev, next); const name = h('b', { dir: 'auto' }); const n = h('span', { class: 'mc-of' }); const acts = h('div', { class: 'mc-acts' });
    img.onload = () => { box.classList.add('ready'); box.style.setProperty('--r', String(Math.max(0.5, Math.min(0.85, img.naturalWidth / img.naturalHeight || 2 / 3)))); }; low.onload = () => box.classList.add('near'); img.onerror = () => { if (img.getAttribute('src')) box.classList.add('fail'); };
    const root = h('div', { class: 'mc-stick' }, box, h('div', { class: 'mc-line' }, name, n), h('p', { class: 'mc-hint' }, t('mcPcHint')), acts); side!.append(root); return { root, box, low, img, name, n, acts, prev, next };
  };
  const drawSide = (): void => {
    const cs = list(); big ??= makeSide(); let i = cs.findIndex((c) => c.ids.includes(at)); if (i < 0 || !picked) { const j = cs.findIndex(isCurrent); i = i >= 0 && picked ? i : Math.max(0, j); } const c = cs[i]; side!.classList.toggle('none', !c); big.root.classList.toggle('veil', !!c && veil(c)); if (!c) { at = ''; return; }
    at = c.id; big.name.textContent = [nameOf(c), under(c)].filter(Boolean).join(' · '); big.n.textContent = cs.length > 1 ? t('pvOf', { n: localDigits(i + 1), total: localDigits(cs.length) }) : ''; big.prev.disabled = i <= 0; big.next.disabled = i >= cs.length - 1;
    big.acts.replaceChildren(...actions().map((a) => { const p = pictureOf(c); const d = a.done?.(p); const l = d ?? a; const run = (): void => void a.run(p, i); return a.main ? h('button', { type: 'button', class: `btn ${d ? 'tonal' : 'primary'} mc-set`, 'data-act': a.id, onclick: run }, icon(l.icon), h('span', null, l.label)) : h('button', { type: 'button', class: 'icon-btn mc-round', 'data-act': a.id, 'aria-label': l.label, title: l.label, onclick: run }, icon(l.icon)); }));
    marks(); if (held.id === c.id) return; held.id = c.id; held.free?.(); held.free = undefined; const b = big; b.box.classList.remove('ready', 'near', 'fail'); b.img.removeAttribute('src'); b.low.removeAttribute('src'); const thumb = cards.get(c.id)?.img; if (thumb?.getAttribute('src')) b.low.src = thumb.src;
    void addressOf(c, 'big').then((u) => { if (held.id !== c.id || gone) return; if (u) b.img.src = u; else b.box.classList.add('fail'); });
  };
  const pick = (id: string, reveal = false): void => { at = id; picked = true; drawSide(); if (reveal) cards.get(id)?.el.scrollIntoView({ block: 'nearest', behavior: 'auto' }); };
  const go = (d: number): void => { const cs = list(); const i = cs.findIndex((c) => c.ids.includes(at)); const to = Math.max(0, Math.min(cs.length - 1, d === Infinity ? cs.length - 1 : d === -Infinity ? 0 : i + d)); if (to !== i && cs[to]) pick(cs[to].id, true); };

  /* ---------- full screen ---------- */
  const hold = new Map<string, { src: string; release(): void }>(); const MOST = 70;
  /** An address for one of the sizes; the last few dozen are kept, the rest given back. */
  async function addressOf(c: Cover, size: PictureSize): Promise<string | null> {
    const u = c[size]; if (local(u)) return u; const k = `${size === 'small' ? 's' : 'b'}|${u}`; const had = hold.get(k); if (had) { hold.delete(k); hold.set(k, had); return had.src; }
    try { const r = await pictureSrc(u, { signal: stop.signal, prio: size === 'small' ? 1 : 0 }); if (gone || hold.has(k)) { r.release(); return gone ? null : r.src; } hold.set(k, r); let bigs = [...hold.keys()].filter((x) => x[0] === 'b').length; for (const [x, v] of hold) { if (hold.size <= MOST && bigs <= 10) break; if (x === k || (hold.size <= MOST && x[0] !== 'b')) continue; if (x[0] === 'b') bigs--; hold.delete(x); v.release(); } return r.src; }
    catch { return size === 'big' && c.full !== u ? addressOf(c, 'full') : null; }
  }
  const pictureOf = (c: Cover): Picture => ({ id: c.id, title: nameOf(c), sub: under(c), veil: veil(c), ...(c.w && c.h ? { w: c.w, h: c.h } : {}) }); const find = (id: string): Cover | undefined => set.covers.find((c) => c.ids.includes(id));
  let had = '';
  function full(id: string): void {
    const cs = list(); const start = cs.findIndex((c) => c.ids.includes(id)); if (start < 0 || viewer) return; had = cs.map((c) => c.id).join();
    viewer = openPictures({
      items: cs.map(pictureOf), start, label: t('mcCovers'), name: 'manga covers', cls: 'mc-viewer', load: (p, size) => { const c = find(p.id); return c ? addressOf(c, size) : null; }, actions: actions(), more: more(),
      onShow: (p) => { at = p.id; picked = true; }, onClose: () => { viewer = null; if (gone) return; if (pc) drawSide(); else marks(); const el = cards.get(at)?.el; el?.scrollIntoView({ block: 'nearest' }); el?.focus({ preventScroll: true }); },
    });
  }
  /** The set grew, or two became one, while the full screen is open: its list follows, the shown one stays. */
  function follow(): void {
    if (want && !viewer) { const v = volumeKey(want); const cs = list(); const c = cs.find((x) => x.ids.includes(want!) || [x.small, x.big, x.full].includes(want!)) ?? cs.find((x) => x.kind === 'volume' && x.volume === v); if (c) { want = undefined; full(c.id); return; } if (!busy) want = undefined; }
    if (!viewer) return; const cs = list(); const now = cs.map((c) => c.id).join(); if (now === had || !cs.length) return; const i = cs.findIndex((c) => c.ids.includes(at)); if (i < 0) return; had = now; viewer.set(cs.map(pictureOf), i);
  }

  /* ---------- what can be done with one ---------- */
  async function choose(c: Cover | null): Promise<void> {
    await readPage; const was = page, before = chosenCover(w); const kept = before?.kept ? await chosenBytes(w) : undefined;
    const put = async (x: ChosenCover | null, b?: Blob, own: string | null = null): Promise<void> => { await chooseCover(w, x, b); if (own !== page) { await setCover(w.key, own); page = own; } if (!gone) { marks(); if (pc) drawSide(); viewer?.again(); } };
    const next: ChosenCover | null = c && { id: c.id, url: c.big, full: c.full, ...(c.volume !== undefined ? { volume: c.volume } : {}), ...(c.lang !== UNKNOWN ? { lang: c.lang } : {}) }; let bytes: Blob | undefined;
    try { if (c && local(c.big)) bytes = await (await fetch(c.big)).blob(); await put(next, bytes); } catch { toast(t('pvFailed'), 'error'); return; }
    offerUndo(t('mcChanged'), () => put(before ?? null, kept, was), () => put(next, bytes), { scope: '*' });
  }
  const done = async (f: () => Promise<unknown>, bad: string): Promise<void> => { try { await f(); } catch (e) { if ((e as Error)?.name !== 'AbortError') toast(bad, 'error', 4000); } };
  const save: PictureAction = { id: 'save', icon: 'download', label: t('save'), key: 'ctrl+s', run: (p) => { const c = find(p.id); if (c) void done(() => saveOne(w, title, c, set.covers), t('mcSaveFailed')); } };
  const share: PictureAction = { id: 'share', icon: 'share', label: t('share'), run: (p) => { const c = find(p.id); if (c) void done(() => shareCover(title, c, set.covers), t('mcShareFailed')); } };
  const copy: PictureAction = { id: 'copy', icon: 'copy', label: t('copy'), key: 'ctrl+c', run: (p) => { const c = find(p.id); if (c) void done(async () => { await copyCover(title, c); toast(t('mcCopied')); }, t('mcCopyFailed')); } };
  const setIt: PictureAction = { id: 'cover', icon: 'images', label: t('mcSet'), main: true, done: (p) => { const c = find(p.id); return c && isCurrent(c) ? { icon: 'check', label: t('mcCurrent') } : null; }, run: (p) => { const c = find(p.id); if (c && !isCurrent(c)) void choose(c); } };
  const reset: PictureAction = { id: 'reset', icon: 'undo', label: t('mcReset'), when: () => !!page || !!chosenCover(w), run: () => void choose(null) };
  const sharing = canShareFiles() || typeof navigator.canShare === 'function';
  const actions = (): PictureAction[] => [setIt, save, ...(sharing ? [share] : []), ...(pc || !sharing ? [copy] : [])]; const more = (): PictureAction[] => [...(pc || !sharing ? [] : [copy]), reset];
  const openMore = (e: MouseEvent): void => { const sh = openSheet(t('more'), t('close'), { at: e, menu: true }); sh.body.append(h('button', { type: 'button', class: 'dest-row', 'data-act': 'reset', onclick: () => { sh.close(); void choose(null); } }, icon('undo'), h('span', { class: 'grow' }, t('mcReset')))); };
  /** Save many: what is on the page, or one language's. */
  const openSave = (e: MouseEvent): void => {
    const sh = openSheet(t('mcSaveMany'), t('close'), { at: e, menu: true }); const row = (label: Node | string, cs: Cover[], act: string, ic: string): HTMLElement => h('button', { type: 'button', class: 'dest-row', 'data-act': act, onclick: () => { sh.close(); void saveCovers(w, title, cs, set.covers); } }, icon(ic), h('span', { class: 'grow' }, label), h('small', { class: 'mc-n' }, localDigits(cs.length)));
    const all = pool(); sh.body.append(row(t('mcSaveShown'), list(), 'shown', 'download'), ...languages(all, first).filter((l) => l.lang !== lang).map((l) => row(h('bdi', { lang: l.lang }, langName(l.lang, short(l.lang))), all.filter((c) => c.lang === l.lang), `lang:${l.lang}`, 'images')));
  };

  /* ---------- keys ---------- */
  const onKey = (e: KeyboardEvent): void => {
    if (!pc || viewer || e.ctrlKey || e.metaKey || e.altKey || !view.isConnected || document.querySelector('.sheet, .kt-player') || (e.target as Element).closest?.('input, textarea, select')) return; const rtl = document.documentElement.dir === 'rtl'; const k = e.key;
    const d = k === (rtl ? 'ArrowLeft' : 'ArrowRight') ? 1 : k === (rtl ? 'ArrowRight' : 'ArrowLeft') ? -1 : k === 'Home' ? -Infinity : k === 'End' ? Infinity : 0; if (!d) return; e.preventDefault(); e.stopPropagation(); go(d);
  };

  /* ---------- open, load, close ---------- */
  function start(): void {
    stop.abort(); stop = new AbortController(); busy = true; failed = [];
    let drawn = '';
    // (Most of what is learnt of a picture changes nothing on the page: then nothing is drawn.)
    load = loadCovers(w, (a) => { set = a.set; busy = a.busy; failed = a.failed; const now = [busy, failed, ...set.covers.map((c) => `${c.kind}|${c.volume}|${c.lang}|${c.ids}`)].join('\n'); if (now !== drawn) { drawn = now; draw(); } }, { signal: stop.signal, langs: order, allow: (r) => mayShow({ ...w, rating: r }, 'library'), engine: engineOf, sources: sourcesAllowed }); wait.hidden = false; part.hidden = true;
  }
  const beside = [...app.children].filter((x): x is HTMLElement => x instanceof HTMLElement && x !== view && getComputedStyle(x).display !== 'none'); const was = beside.map((x) => ({ x, d: x.style.display, top: x.querySelector<HTMLElement>('.body')?.scrollTop ?? 0 })); const opener = document.activeElement as HTMLElement | null;
  const size = new ResizeObserver(() => { const n = pc ? Math.max(3, Math.min(9, Math.round((grid.clientWidth + GAP) / (104 + GAP)))) : Math.max(3, Math.round(grid.clientWidth / 128)); if (n !== cols) { cols = n; view.style.setProperty('--mc-cols', String(cols)); } });
  const unLayer = pushLayer({ kind: 'subpage', back: () => { close(); return true; }, on: () => view.isConnected, name: 'manga covers' }); const unPolicy = onPolicyChange(() => { if (mayShow(w, 'library')) start(); else close(); }), unRated = onRated(() => { if (!mayShow(w, 'library')) close(); else if (coverOf(w, 'library') !== seen) { seen = coverOf(w, 'library'); had = ''; draw(); } }); let seen = coverOf(w, 'library'); const onHash = (): void => close(true);
  function close(left = false): void {
    if (gone) return; viewer?.close(); gone = true; stop.abort(); near.disconnect(); size.disconnect(); window.removeEventListener('keydown', onKey, true); window.removeEventListener('hashchange', onHash); unLayer(); unPolicy(); unRated(); for (const k of cards.values()) hide(k); for (const v of hold.values()) v.release(); hold.clear(); view.remove(); shown = null;
    for (const b of was) { b.x.style.display = b.d; const bd = b.x.querySelector<HTMLElement>('.body'); if (bd && !left) bd.scrollTop = b.top; } if (!left && opener?.isConnected) opener.focus({ preventScroll: true });
  }
  for (const b of beside) b.style.display = 'none'; app.append(view); size.observe(grid); window.addEventListener('keydown', onKey, true); window.addEventListener('hashchange', onHash); shown = { close: () => close() };
  cols = pc ? Math.max(3, Math.min(9, Math.round((grid.clientWidth + GAP) / (104 + GAP)))) : Math.max(3, Math.round(grid.clientWidth / 128)); view.style.setProperty('--mc-cols', String(cols)); start(); draw();
}
