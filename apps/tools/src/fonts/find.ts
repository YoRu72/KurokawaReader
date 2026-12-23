// Find: a name typed in any language, or a kind chosen; what the device, the lists and the sources offer arriving as
// it comes, best first; «Try» draws one on the device in the user's own line before anything is kept, «Get» keeps it.
import { h, icon, iconButton, debounce } from '../ui/dom';
import { t, localDigits, getLang } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { vgrid, type VGridEl } from '../ui/vgrid';
import type { FoundFont, SearchProgress } from '../player/fontNet/search';
import type { ScriptName } from '../../../../shared/font-ts/facts';
import type { Hand } from '../../../../shared/font-ts/kind';
import { btn, emptyState, ring, sampleBar, sampleIn, sampleOf, searchField, sideOf } from './bits';
import { faceOf, nameKey, type Family } from './families';
import { handWord, kindWord, licenceWord, weightsWord } from './words';
import { canCheck, passCheck } from './check';
import * as T from './tries';
import type { Ctx, Part } from './ctx';

/** The kinds to look through, by script: the word shown and the words searched. */
const IDEAS: [Hand, [string, Parameters<typeof t>[0]][]][] = [
  ['arabic', [['kufi', 'fpKKufi'], ['naskh', 'fpKNaskh'], ['ruqaa', 'fpKRuqaa'], ['diwani', 'fpKDiwani'], ['thuluth', 'fpKThuluth'], ['nastaliq', 'fpKNastaliq'], ['arabic handwriting', 'fpKHand'], ['arabic titles', 'fpKTitles'], ['arabic modern', 'fpKModern']]],
  ['latin', [['sans', 'fpKClean'], ['serif', 'fpKSerif'], ['handwriting', 'fpKHand'], ['titles', 'fpKTitles'], ['comic', 'fpKComic'], ['mono', 'fpKMono']]],
  ['cjk', [['ゴシック', 'fpKGothic'], ['明朝', 'fpKMincho'], ['丸ゴシック', 'fpKRound'], ['筆', 'fpKBrush']]],
];
const LAST = 'kt.cache.fontFinds';

export function findPart(c: Ctx): Part {
  let q = ''; let asked = ''; let stop: AbortController | null = null; let found: FoundFont[] = []; let p: SearchProgress | null = null; let grid: VGridEl<FoundFont> | null = null; let frame = 0;
  let due = false; const later = debounce(() => { if (due) { due = false; void go(); } }, 550); const run = (): void => { due = false; void go(); };
  const field = searchField(t('fpFindName'), (v) => { q = v; if (!v.trim()) { due = false; stopNow(); draw(); return; } if ([...v.trim()].length >= (/[\u3040-\u9fff\uac00-\ud7af]/.test(v) ? 1 : 2)) { due = true; later(); } }, 'big'); field.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); field.input.blur(); } });
  const forBox = h('div', { class: 'fp-for', hidden: true }); const status = h('div', { class: 'fp-status', role: 'status', 'aria-live': 'polite' }); const checks = h('div', { class: 'fp-checks', hidden: true }); const box = h('div', { class: 'fp-list' });
  const el = h('div', { class: 'fp-part fp-find' }, h('div', { class: 'fp-tools' }, forBox, h('div', { class: 'fp-tools-row' }, field.el), sampleBar(c)), status, checks, box);
  const online = (): boolean => getSettings().onlineFonts?.enabled !== false;
  const stopNow = (): void => { stop?.abort(); stop = null; found = []; p = null; };
  const recent = (): string[] => { try { const l = JSON.parse(localStorage.getItem(LAST) ?? '[]') as unknown; return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string').slice(0, 8) : []; } catch { return []; } };

  async function go(only?: string[]): Promise<void> {
    const text = q.trim(); if (!text) return; stop?.abort(); const mine = (stop = new AbortController()); if (!only) { found = []; grid = null; } p = { asked: 0, answered: 0, total: 0, checks: [], failed: 0, offline: false, done: false }; draw();
    const S = await import('../player/fontNet/search'); if (mine.signal.aborted) return; const before = only ? found : [];
    const all = await S.searchFonts(text, (l, x) => { if (stop !== mine) return; found = before.length ? merge(before, l) : l; p = x; soon(); }, { signal: mine.signal, computer: c.pc(), ...(only ? { sources: only } : {}) }).catch(() => null);
    if (stop !== mine) return; if (!all && p) p = { ...p, done: true, failed: Math.max(1, p.failed) }; if (found.some((x) => !x.kind)) { try { localStorage.setItem(LAST, JSON.stringify([text, ...recent().filter((x) => x !== text)].slice(0, 8))); } catch { /* full */ } } draw();
  }
  const merge = (a: FoundFont[], b: FoundFont[]): FoundFont[] => { const m = new Map(a.map((x) => [x.key, x])); for (const x of b) m.set(x.key, x); return [...m.values()].sort((x, y) => y.score - x.score); };
  const soon = (): void => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); }); };
  const familyHere = (x: FoundFont): Family | undefined => { const refs = new Set((x.here ?? []).map((r) => r.ref)); return refs.size ? c.families().find((f) => f.files.some((y) => refs.has(y.ref))) : c.families().find((f) => f.names.some((n) => nameKey(n) === nameKey(x.family))); };

  /* ---------- a result ---------- */
  const tryIt = async (x: FoundFont, open: boolean): Promise<void> => { const r = await T.start(x); if (r.state === 'ready' && open && c.pc() && c.tab() === 'find') c.open({ tried: r.font, found: x }); };
  const card = (x: FoundFont): HTMLElement => {
    const here = familyHere(x); const tr = here ? undefined : T.tryOf(x.family); const font = tr?.state === 'ready' ? tr.font : null; const css = font ? `kt-${font.id}` : ''; const now = c.opened(); const cur = !!now && (('key' in now && !!here && now.key === here.key) || ('tried' in now && !!font && now.tried.id === font.id));
    const scripts = (font ? font.files.flatMap((f) => f.facts.scripts.filter((s) => s.whole).map((s) => s.script)) : []) as ScriptName[]; const look = x.look; const kinds = look ? (['arabic', 'latin', 'cjk'] as const).filter((hd) => look[hd] && (hd !== 'latin' || !look.arabic && !look.cjk)).map((hd) => kindWord(look[hd]!)) : [];
    const lic = x.licenceKind !== 'unknown' ? licenceWord(x.licenceKind) : ''; const meta = [kinds[0] ?? '', weightsWord(font ? new Set(font.files.map((f) => f.facts.weight)).size : x.weights.length), lic].filter(Boolean).join(' · ');
    const from = x.places.length > 1 ? t('fpPlacesN', { n: localDigits(x.places.length), name: x.places[0].label }) : x.places[0]?.label ?? '';
    const act: (HTMLElement | null)[] = here ? [h('span', { class: 'fp-have' }, icon('check'), t('fpHere')), asked ? btn('check', t('fpUseThis'), 'fp-take', () => void takeHere(here), 'primary') : btn('eye', t('open'), 'fp-open', () => c.open({ key: here.key }))]
      : font ? [sideBtn(font.id, x.family, css, scripts), btn('download', t(asked ? 'fpGetUse' : 'fpGet'), 'fp-get', () => void take(x), 'primary')]
      : tr?.state === 'coming' ? [h('span', { class: 'fp-coming', role: 'status' }, ring(), T.comingWord(tr)), btn(null, t('cancel'), 'fp-stop', () => T.cancel(x.family), 'text')]
      : tr?.state === 'check' ? [canCheck() ? btn('external', t('fnOpenCheck'), 'fn-check', () => void check(x, tr.host)) : h('small', { class: 'fp-why' }, t('fnNeedsUser'))]
      : tr?.state === 'no' ? [h('small', { class: 'fp-why' }, T.whyNot(tr.why)), btn('refresh', t('tryAgain'), 'fp-try', () => { T.forget(x.family); void tryIt(x, true); })]
      : x.places.length || x.kind ? [btn('eye', t('fpTry'), 'fp-try', () => void tryIt(x, true))] : [];
    return h('div', { class: 'fp-row fp-found' + (cur ? ' cur' : '') + (here || font ? ' drawn' : ''), 'data-key': x.key, 'data-family': x.family, 'data-try': here ? 'here' : tr?.state ?? '', tabindex: here || font ? 0 : null, onclick: (e: MouseEvent) => { if ((e.target as Element).closest('button')) return; if (here) c.open({ key: here.key }); else if (font) c.open({ tried: font, found: x }); else if (!tr && (x.places.length || x.kind)) void tryIt(x, true); } },
      h('span', { class: 'fp-row-top' }, h('b', { dir: 'auto' }, x.family), meta ? h('small', { class: 'fp-meta' }, meta) : null), here ? sampleOf(c, faceOf(here), here.scripts) : font ? sampleIn(c, css, scripts) : null,
      h('span', { class: 'fp-row-foot' }, h('small', { class: 'fp-from', title: x.places.map((y) => y.label).join(' · ') }, from), h('span', { class: 'fp-row-acts' }, ...act)));
  };
  const sideBtn = (id: string, name: string, css: string, scripts: string[]): HTMLElement => { const on = c.sides.some((s) => s.id === id); const b = iconButton(on ? 'check' : 'columns', t(on ? 'fpCompareOut' : 'fpCompareAdd'), () => c.toggleSide({ id, name, css, scripts })); b.classList.toggle('on', on); b.dataset.act = 'fp-side'; return b; };
  async function take(x: FoundFont): Promise<void> { const tr = T.tryOf(x.family); if (tr?.state !== 'ready') return; const o = c.opened(); const was = o && 'tried' in o && o.tried.id === tr.font.id; if (!(await T.get(tr.font, asked || undefined))) return; await done(x.family, !!was); }
  async function takeHere(f: Family): Promise<void> { const C = await import('../player/fontNet/choices'); await C.setChoice(asked, { use: 'font', family: f.files[0].families[0] ?? f.name, computer: f.places.every((y) => y === 'computer') }); const { toast } = await import('../ui/dom'); toast(t('fpGotFor', { name: f.name, asked })); c.go('needed'); setAsked(''); }
  async function done(family: string, open: boolean): Promise<void> { await c.reload(); if (asked) { setAsked(''); c.go('needed'); return; } if (open) { const f = c.families().find((y) => y.names.some((n) => nameKey(n) === nameKey(family))); if (f) c.open({ key: f.key }); } draw(); }
  async function check(x: FoundFont, host: string): Promise<void> { const r = await passCheck(host, x.family); if (r === 'passed') { T.forget(x.family); void tryIt(x, true); } else if (r) { T.forget(x.family); await done(x.family, false); } }
  function setAsked(a: string): void { asked = a; forBox.hidden = !a; forBox.replaceChildren(...(a ? [icon('subtitles'), h('span', { class: 'grow', dir: 'auto' }, t('fpFindFor', { name: a })), iconButton('close', t('cancel'), () => { setAsked(''); draw(); })] : [])); }

  /* ---------- drawn ---------- */
  function ideas(): HTMLElement {
    const first: Hand = getLang() === 'ar' ? 'arabic' : getLang() === 'en' ? 'latin' : 'cjk'; const order = [...IDEAS].sort((a, b) => Number(b[0] === first) - Number(a[0] === first)); const had = recent();
    const pick = (word: string, shown: string): void => { q = word; field.set(shown); void go(); };
    return h('div', { class: 'fp-ideas' }, had.length ? h('section', null, h('h3', null, t('fpRecent')), h('div', { class: 'fp-chips wrap' }, ...had.map((x) => h('button', { type: 'button', class: 'chip', dir: 'auto', onclick: () => pick(x, x) }, icon('history'), x)))) : null,
      ...order.map(([hand, l]) => h('section', { 'data-hand': hand }, h('h3', null, handWord(hand)), h('div', { class: 'fp-kinds' }, ...l.map(([word, k]) => { const f = c.families().find((y) => !y.damaged && y.hands.includes(hand) && y.look?.[hand] === KIND_OF[word]); const line = hand === 'arabic' ? 'أبجد' : hand === 'latin' ? 'Aa' : 'あ字';
        return h('button', { type: 'button', class: 'fp-kind', 'data-idea': word, onclick: () => pick(word, t(k)) }, f ? sampleOf(c, faceOf(f), f.scripts, { text: line }) : h('span', { class: 'fp-kind-none', 'data-look': `${hand}-${KIND_OF[word] ?? 'hand'}` }, line), h('span', null, t(k))); })))));
  }
  function draw(): void {
    const on = online(); const text = q.trim();
    if (!text) { status.replaceChildren(); checks.hidden = true; grid = null; box.replaceChildren(ideas()); c.faces.sync(); return; }
    const x = p; const share = x && x.total ? Math.round((100 * x.answered) / x.total) : 0;
    status.replaceChildren(...(!x ? [] : x.done ? [found.length ? h('span', null, t('fpFoundN', { n: localDigits(found.length) })) : null, x.failed && !x.offline ? h('small', null, t('fpSilentN', { n: localDigits(x.failed) })) : null] : [ring(), h('span', null, x.total ? t('fnAsked', { n: localDigits(x.answered), m: localDigits(x.total) }) : t('fnSearching')), h('span', { class: 'fp-bar', 'aria-hidden': 'true' }, h('i', { style: { width: `${share}%` } }))]).filter((n): n is HTMLElement => !!n));
    const hosts = x?.checks ?? []; checks.hidden = !(hosts.length && canCheck(false)); if (!checks.hidden) checks.replaceChildren(icon('user'), h('span', { class: 'grow' }, t('fpChecksN', { n: localDigits(hosts.length) })), btn(null, t('fnOpenCheck'), 'fp-check-all', async () => { const ok: string[] = []; for (const y of hosts) { if ((await passCheck(y.host)) !== 'passed') break; ok.push(y.source); } if (ok.length) void go(ok); }));
    if (found.length) { if (!grid) { grid = vgrid<FoundFont>(found, { cls: 'fp-rows', card, overscan: 3, estimate: 96 }); box.replaceChildren(...head(on, x), grid); } else grid.vg!.set(found, card); c.faces.sync(); return; }
    grid = null; if (x && !x.done) { box.replaceChildren(...Array.from({ length: 5 }, () => h('div', { class: 'fp-row fp-wait' }, h('span', { class: 'fp-bone' }), h('span', { class: 'fp-bone big' })))); return; }
    if (x?.offline) { box.replaceChildren(emptyState('wifi', t('fpOffline'), '', btn('refresh', t('tryAgain'), 'fp-again', () => void go(), 'primary'))); return; }
    if (on && x && x.total && x.failed >= x.total * 0.8) { box.replaceChildren(emptyState('alert', t('fpSilentN', { n: localDigits(x.failed) }), '', btn('refresh', t('tryAgain'), 'fp-again', () => void go(), 'primary'))); status.replaceChildren(); return; }
    if (!on) { box.replaceChildren(emptyState('globe', t('fpOnlineOff'), t('fpOnlineOffLine'), btn('check', t('fpTurnOn'), 'fp-on', turnOn, 'primary'))); return; }
    box.replaceChildren(emptyState('search', t('fpFoundNone'), t('fpFoundNoneLine'), btn('refresh', t('tryAgain'), 'fp-again', () => void go()), btn('grid', t('fpSeeKinds'), 'fp-kinds', () => { q = ''; field.set(''); stopNow(); draw(); })));
  }
  const turnOn = (): void => { updateSettings({ onlineFonts: { ...getSettings().onlineFonts, enabled: true } }); void import('../player/fontNet').then((N) => N.prefsChanged()).then(() => go()); };
  const head = (on: boolean, x: SearchProgress | null): HTMLElement[] => (!on || x?.offline ? [h('div', { class: 'fp-off' }, icon(on ? 'wifi' : 'globe'), h('span', { class: 'grow' }, t(on ? 'fpOffline' : 'fpOnlineOff')), on ? btn('refresh', t('tryAgain'), 'fp-again', () => void go()) : btn('check', t('fpTurnOn'), 'fp-on', turnOn))] : []);
  const off = T.onTries(soon);
  return { el, draw, dispose: () => { off(); stopNow(); if (frame) cancelAnimationFrame(frame); T.forget(); void import('../player/fontNet/tryout').then((m) => m.dropTried()).catch(() => undefined); },
    shown: (o) => { if (o?.asked !== undefined) setAsked(o.asked); if (o?.q) { q = o.q; field.set(o.q); void go(); } else if (c.pc() && !q) field.input.focus({ preventScroll: true }); },
    key: (e) => { if ((e.ctrlKey || e.metaKey) && e.code === 'KeyF') { field.input.focus(); field.input.select(); return true; } const row = (e.target as Element | null)?.closest?.<HTMLElement>('.fp-found'); if (row && e.target === row && e.key === 'Enter') { row.click(); return true; }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && found.length) { const rows = [...box.querySelectorAll<HTMLElement>('.fp-found')]; const i = rows.indexOf((document.activeElement as HTMLElement | null)?.closest?.('.fp-found') as HTMLElement); const to = rows[i < 0 ? 0 : i + (e.key === 'ArrowDown' ? 1 : -1)]; if (!to || (i < 0 && e.target !== field.input)) return false; (to.tabIndex >= 0 ? to : to.querySelector<HTMLElement>('button') ?? to).focus({ preventScroll: true }); to.scrollIntoView({ block: 'nearest' }); return true; } return false; } };
}
const KIND_OF: Record<string, string> = { kufi: 'kufi', naskh: 'naskh', ruqaa: 'ruqaa', diwani: 'diwani', thuluth: 'thuluth', nastaliq: 'nastaliq', 'arabic handwriting': 'hand', 'arabic titles': 'display', 'arabic modern': 'modern', sans: 'sans', serif: 'serif', handwriting: 'hand', titles: 'display', comic: 'hand', mono: 'mono', 'ゴシック': 'gothic', '明朝': 'mincho', '丸ゴシック': 'round', '筆': 'brush' };
