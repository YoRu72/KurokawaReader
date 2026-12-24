// What to download, asked the same way for a manga, an anime and a series: this one, a part of it (a volume or a
// season, or from one number to another), everything not read or watched yet, or all of it — each with how many and how
// large. What is here or on its way is never fetched again, and the button says what it will do.
import { h, icon, openSheet, toast } from '../ui/dom';
import { t, localDigits, formatBytes } from '../i18n';
import { freeSpace } from '../downloads/freeSpace';
import { countOf, type StageSection } from './stages';
import { stagesCss } from './stagesCss';

export interface AddEntry { /** Said at the ends of a range. */ no: number | null; label: string; /** Its volume or season. */ part?: string; seen: boolean }
export interface Measured { count: number; bytes: number; have: number; missing: number }
export interface AddAsk {
  section: StageSection; title: string; list: AddEntry[];
  /** The one it was asked from. */ at?: number; atLabel?: string;
  /** The ones ticked in the list. */ picked?: number[];
  /** How a volume or a season is called on its button and aloud. */ part?: { short(p: string): string; name(p: string): string };
  measure(ix: number[]): Measured;
  /** «English · best release», one tap away from the choice (told again once changed). */ how?: { icon: string; text(): string; open(changed: () => void, ix: number[], close: () => void): void };
  missing?(n: number): string;
  add(ix: number[], what: Kind): Promise<unknown>;
  /** The sheet that follows says what is added. */ quiet?: boolean;
}
type Kind = 'one' | 'picked' | 'part' | 'new' | 'all';
const isPc = (): boolean => document.documentElement.classList.contains('pc');

/** For a manga's chapters (views/stagesAddManga.ts). */
export async function openAdd(o: import('./stagesAddManga').MangaAdd): Promise<void> { await (await import('./stagesAddManga')).openAdd(o); }
export function openAddSheet(a: AddAsk): void {
  stagesCss(); const n = a.list.length; if (!n) return; const manga = a.section === 'manga';
  const sh = openSheet(a.title, t('close')); sh.el.classList.add('stg-add'); const all = a.list.map((_, i) => i); const fresh = all.filter((i) => !a.list[i].seen);
  const parts = [...new Set(a.list.map((x) => x.part).filter((x): x is string => !!x))]; const nums = a.list.map((x) => x.no); const plain = nums.every((x, i) => x !== null && (!i || x > nums[i - 1]!));
  // (A range starts with the volume or season of where the reader is, else from there on.)
  const here = a.at ?? fresh[0] ?? 0; const inPart = a.list[here]?.part ? all.filter((i) => a.list[i].part === a.list[here].part) : []; let from = inPart[0] ?? here, to = inPart[inPart.length - 1] ?? n - 1; if (parts.length < 2 && !a.at) { from = here; to = n - 1; }
  const label: Record<Kind, string> = { one: a.atLabel ?? t(manga ? 'stgOneCh' : 'stgOneEp'), picked: t('stgPicked'), part: parts.length > 1 ? t(manga ? 'stgPartVol' : 'stgPartSeason') : t('stgPartRange'), new: t(manga ? 'stgNewCh' : 'stgNewEp'), all: a.section === 'anime' ? t('stgAllEp') : a.section === 'tv' ? t('stgAllTv') : t('stgAllCh') };
  const kinds: Kind[] = [...(a.picked?.length ? ['picked' as const] : []), ...(a.at !== undefined && !a.picked?.length ? ['one' as const] : []), ...(n > 1 ? ['part' as const] : []), ...(fresh.length && fresh.length < n ? ['new' as const] : []), 'all'];
  const set = (k: Kind): number[] => (k === 'one' ? [a.at!] : k === 'picked' ? a.picked! : k === 'part' ? all.slice(from, to + 1) : k === 'new' ? fresh : all);
  let on: Kind = kinds.includes('picked') ? 'picked' : kinds.includes('one') ? 'one' : kinds.includes('new') ? 'new' : 'all'; let free = -1; const seen = new Map<Kind, Measured>(); const m = (k: Kind): Measured => { let v = seen.get(k); if (!v) seen.set(k, v = a.measure(set(k))); return v; };
  const said = (v: Measured): string => [countOf(a.section, v.count), v.bytes ? t('stgAbout', { size: formatBytes(v.bytes) }) : ''].filter(Boolean).join(' · ');

  const opts = h('div', { class: 'stg-opts', role: 'radiogroup', 'aria-label': a.title }); const rows = new Map<Kind, HTMLElement>();
  for (const k of kinds) { const b = h('button', { type: 'button', role: 'radio', class: 'stg-opt', 'data-kind': k, onclick: () => { on = k; draw(); } }, h('span', { class: 'stg-dot', 'aria-hidden': 'true' }), h('span', { class: 't' }, label[k]), h('span', { class: 'c' })); rows.set(k, b); opts.append(b); }
  opts.addEventListener('keydown', (e) => { const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (!d || (e.target as HTMLElement).getAttribute('role') !== 'radio') return; e.preventDefault(); const k = kinds[(kinds.indexOf(on) + d + kinds.length) % kinds.length]; on = k; draw(); rows.get(k)?.focus(); });

  /* ---------- a volume, or from one to another ---------- */
  const range = h('div', { class: 'stg-range' }); let sync = (): void => undefined; if (kinds.includes('part')) {
    const move = (x: number, y: number): void => { from = Math.max(0, Math.min(x, y)); to = Math.min(n - 1, Math.max(x, y)); seen.delete('part'); on = 'part'; sync(); soon(); };
    const chips = new Map<string, HTMLElement>(); const span = (p: string): [number, number] => { const ix = all.filter((i) => a.list[i].part === p); return [ix[0], ix[ix.length - 1]]; };
    const vols = parts.length > 1 ? h('div', { class: 'stg-vols', role: 'group', 'aria-label': label.part }, ...parts.map((p) => { const b = h('button', { type: 'button', class: 'chip', 'aria-label': a.part?.name(p) ?? p, title: a.part?.name(p) ?? p, onclick: () => move(...span(p)) }, a.part?.short(p) ?? localDigits(p)); chips.set(p, b); return b; })) : null;
    const field = (name: string, end: 'a' | 'b') => { const i = h('input', { type: 'text', inputmode: 'decimal', class: 'text-input', 'aria-label': name, onfocus: () => i.select(), onchange: () => { const v = Number(i.value.replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(',', '.')); if (Number.isFinite(v)) { const at = end === 'a' ? nums.findIndex((x) => x! >= v) : n - 1 - [...nums].reverse().findIndex((x) => x! <= v); const k = at < 0 || at >= n ? (end === 'a' ? n - 1 : 0) : at; if (end === 'a') move(k, Math.max(k, to)); else move(Math.min(from, k), k); } sync(); } }) as HTMLInputElement; return i; };
    const fa = field(t('stgFrom'), 'a'), fb = field(t('stgTo'), 'b'); const ea = h('b', { dir: 'auto' }), eb = h('b', { dir: 'auto' });
    const ends = h('div', { class: 'stg-nums' }, h('label', null, h('span', null, t('stgFrom')), plain ? fa : ea), h('label', null, h('span', null, t('stgTo')), plain ? fb : eb));
    const slide = (name: string, cb: (v: number) => void) => h('input', { type: 'range', min: '0', max: String(n - 1), step: '1', 'aria-label': name, oninput: (e: Event) => cb(Number((e.target as HTMLInputElement).value)) }) as HTMLInputElement;
    const sa = slide(t('stgFrom'), (v) => move(Math.min(v, to), to)), sb = slide(t('stgTo'), (v) => move(from, Math.max(v, from))); const fill = h('span', { class: 'on' }); const two = h('div', { class: 'stg-two' }, fill, sa, sb);
    sync = () => {
      sa.value = String(from); sb.value = String(to); const max = Math.max(1, n - 1); two.style.setProperty('--a', String(from / max)); two.style.setProperty('--b', String(to / max)); sa.style.zIndex = from > n / 2 ? '2' : ''; sa.setAttribute('aria-valuetext', a.list[from].label); sb.setAttribute('aria-valuetext', a.list[to].label);
      if (plain) { fa.value = localDigits(nums[from]!); fb.value = localDigits(nums[to]!); } else { ea.textContent = a.list[from].label; eb.textContent = a.list[to].label; }
      for (const [p, b] of chips) { const [x, y] = span(p); const hit = x === from && y === to; b.classList.toggle('on', x >= from && y <= to); b.setAttribute('aria-pressed', String(hit)); }
    };
    range.append(...(vols ? [vols] : []), ends, ...(n > 2 ? [two] : [])); rows.get('part')!.after(range); sync();
    if (vols) requestAnimationFrame(() => { const c = chips.get(a.list[from]?.part ?? ''); if (c) vols.scrollLeft += c.getBoundingClientRect().left - vols.getBoundingClientRect().left - vols.clientWidth / 2 + c.clientWidth / 2; });
  }

  /* ---------- how, what stands in the way, and the button ---------- */
  const how = a.how ? h('button', { type: 'button', class: 'stg-how', 'aria-haspopup': 'dialog', onclick: () => a.how!.open(() => { seen.clear(); draw(); }, set(on), () => sh.close()) }, icon(a.how.icon), h('span', { class: 'grow', dir: 'auto' }), h('span', { class: 'ch' }, t('stgChange'))) : null;
  const lacks = h('p', { class: 'stg-note', hidden: true }, icon('info'), h('span')), room = h('p', { class: 'stg-note why', role: 'status', hidden: true }, icon('alert'), h('span'));
  const go = h('button', { type: 'button', class: 'btn primary' }, icon('download'), h('span')) as HTMLButtonElement;
  go.addEventListener('click', () => { const v = m(on); go.disabled = true; void a.add(set(on), on).then(() => { sh.close(); if (!a.quiet) toast(t('stgAdded', { what: countOf(a.section, v.count) })); }).catch(() => { go.disabled = false; toast(t('stgAddFail'), 'error', 5000); }); });
  let frame = 0; const soon = (): void => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); }); };
  const draw = (): void => {
    for (const [k, b] of rows) { const v = m(k); b.setAttribute('aria-checked', String(k === on)); b.tabIndex = k === on ? 0 : -1; b.lastElementChild!.textContent = v.count ? said(v) : v.have && !v.missing ? t('stgAllHere') : '—'; b.classList.toggle('none', !v.count); }
    range.hidden = on !== 'part'; const v = m(on); const note = v.missing && a.missing ? a.missing(v.missing) : ''; lacks.hidden = !note; lacks.lastElementChild!.textContent = note;
    const tight = free >= 0 && v.count > 0 && v.bytes > free - 200e6; room.hidden = !tight; if (tight) room.lastElementChild!.textContent = t('stgNoRoom', { free: formatBytes(free), size: formatBytes(v.bytes) });
    if (how) how.querySelector('.grow')!.textContent = a.how!.text(); go.disabled = !v.count; go.lastElementChild!.textContent = v.count ? `${t('download')} · ${said(v)}` : v.have && !v.missing ? t('stgAllHere') : t('download');
  };
  sh.body.append(opts, ...(how ? [how] : []), lacks, room); sh.actions.append(go); draw(); if (isPc()) rows.get(on)?.focus({ preventScroll: true });
  void freeSpace().then((f) => { free = f; if (sh.el.isConnected) draw(); });
}
