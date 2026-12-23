// Find: a font's name typed in any language, or a kind chosen; what the device, the sources' lists and the sources have
// comes as it is found, best first. «Try» draws the open page in it before anything is kept (with no text book open, a
// line of it in its row). Only the name typed leaves the device.
import { h, icon, iconButton, debounce, toast } from '../ui/dom';
import { t, localDigits, getLang } from '../i18n';
import { fontsSync, wearFont, type CustomFont, type FontScript } from '../fonts';
import { searchFonts, type FoundFont, type SearchProgress } from '../../../../shared/font-ts/search';
import { dropTried, type Tried } from '../../../../shared/font-ts/tryout';
import { engine, findPrefs, setFindPrefs } from './engine';
import { handsOf, keepTried, wholeScripts } from './keep';
import { openBook } from './open';
import { startTrial } from './trial';
import * as T from './tries';
import { btn, coming, empty, handWord, kindWord, licenceWord, pageText, place, ring, rowOf, said, sample, scriptsHands, site, tellComing, weightsWord, type Rows, type Ctx, type Part } from './bits';

/** The kinds to look through, by script: the words searched and the word shown. */
const IDEAS: [FontScript, string, [string, Parameters<typeof t>[0]][]][] = [
  ['arabic', 'أبجد', [['naskh', 'ffKNaskh'], ['kufi', 'ffKKufi'], ['ruqaa', 'ffKRuqaa'], ['diwani', 'ffKDiwani'], ['thuluth', 'ffKThuluth'], ['nastaliq', 'ffKNastaliq'], ['arabic modern', 'ffKModern'], ['arabic handwriting', 'ffKHand']]],
  ['latin', 'Aa', [['serif', 'ffKSerif'], ['sans', 'ffKClean'], ['handwriting', 'ffKHand'], ['titles', 'ffKTitles'], ['mono', 'ffKMono']]],
  ['cjk', 'あ字', [['明朝', 'ffKSerif'], ['ゴシック', 'ffKClean'], ['丸ゴシック', 'ffKRound'], ['筆', 'ffKBrush']]],
];
/** The kinds a letter is really drawn in on every device; the others stand as words (a sample in another hand would lie). */
const DRAWN = new Set(['serif', 'sans', 'handwriting', 'titles', 'mono', '明朝', 'ゴシック']);
const LAST = 'kr.fontFinds'; const PAGE = 24;

export function findPart(c: Ctx): Part {
  let q = ''; let stop: AbortController | null = null; let found: FoundFont[] = []; let p: SearchProgress | null = null; let shown = PAGE; let frame = 0; let due = false;
  const later = debounce(() => { if (due) { due = false; void go(); } }, 550); const run = (): void => { due = false; void go(); };
  const input = h('input', { type: 'search', class: 'field', placeholder: t('ffName'), 'aria-label': t('ffName'), dir: 'auto', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search' }) as HTMLInputElement;
  const wipe = iconButton('close', t('clear'), () => { input.value = ''; typed(''); input.focus(); }); wipe.hidden = true;
  const typed = (v: string): void => { q = v; wipe.hidden = !v; if (!v.trim()) { due = false; stopNow(); draw(); return; } if ([...v.trim()].length >= (/[\u3040-\u9fff\uac00-\ud7af]/.test(v) ? 1 : 2)) { due = true; later(); } };
  input.addEventListener('input', () => typed(input.value)); input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); input.blur(); } });
  const status = h('div', { class: 'ff-status', role: 'status', 'aria-live': 'polite' }); const box = h('div', { class: 'ff-list' });
  const el = h('div', { class: 'ff-part' }, h('label', { class: 'ff-field' }, icon('search'), input, wipe), status, box);
  const stopNow = (): void => { stop?.abort(); stop = null; found = []; p = null; shown = PAGE; rows.clear(); };
  const recent = (): string[] => { try { const l = JSON.parse(localStorage.getItem(LAST) ?? '[]') as unknown; return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string').slice(0, 6) : []; } catch { return []; } };
  const set = (words: string, word = words): void => { q = words; input.value = word; wipe.hidden = false; void go(); };

  async function go(): Promise<void> {
    const text = q.trim(); if (!text) return; stop?.abort(); const mine = (stop = new AbortController()); found = []; shown = PAGE; p = { asked: 0, answered: 0, total: 0, checks: [], failed: 0, offline: false, done: false }; draw(); el.scrollIntoView?.({ block: 'nearest' });
    const all = await searchFonts(engine, text, (l, x) => { if (stop !== mine) return; found = l; p = x; soon(); }, { signal: mine.signal }).catch(() => null);
    if (stop !== mine) return; if (!all && p) p = { ...p, done: true, failed: Math.max(1, p.failed) }; if (found.some((x) => !x.kind)) { try { localStorage.setItem(LAST, JSON.stringify([text, ...recent().filter((x) => x !== text)].slice(0, 6))); } catch { /* full */ } } draw();
  }
  const soon = (): void => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); }); };

  /* ---------- a result ---------- */
  const onPage = (): boolean => openBook()?.kind === 'text';
  const handsFor = (f: Tried): FontScript[] => handsOf([...new Set(f.files.flatMap((x) => wholeScripts(x.facts)))]);
  const keep = async (x: FoundFont, f: Tried): Promise<CustomFont | null> => { const r = await keepTried(f, { licence: x.licence, licenceKind: x.licenceKind }); return r.state === 'broken' ? null : r.font; };
  const show = (x: FoundFont, f: Tried): void => startTrial({ name: f.family, css: `kf-${f.id}`, hands: handsFor(f), keep: () => keep(x, f) }, { back: () => undefined, done: () => c.close() });
  const tryIt = async (x: FoundFont): Promise<void> => { const mine = stop; const r = await T.start({ family: x.family, places: x.places.map((y) => ({ source: y.source, name: y.name })) }, x.kind ? '' : lettersFor(x)); if (r.state === 'ready' && onPage() && c.el.isConnected && stop === mine && !document.documentElement.classList.contains('ff-trying')) show(x, r.font); };
  /** The page's letters, when the font may have them (a Latin font is not asked for Arabic ones). */
  const lettersFor = (x: FoundFont): string => { const s = pageText(); return x.scripts.length && !x.scripts.includes('all') && /[\u0600-\u06ff]/.test(s) !== x.scripts.includes('arabic') ? '' : s; };
  const mineOf = (x: FoundFont): CustomFont | undefined => { const refs = new Set((x.here ?? []).map((r) => r.ref)); return fontsSync().find((f) => refs.has(f.id)); };
  const rows: Rows = new Map();
  /** (Kept while what it says stands: results come many times a second, and a press must find its button still there.) */
  function rowFor(x: FoundFont): HTMLElement {
    const tr = T.tryOf(x.family); const own = mineOf(x);
    const el = rowOf(rows, x.key, JSON.stringify([x.family, own?.id, own?.name, own?.scripts, own ? '' : [tr?.state, tr?.state === 'ready' ? tr.font.id : tr?.state === 'no' ? tr.why : tr?.state === 'check' ? tr.host : ''], x.places.map((y) => [y.source, y.name]), x.weights.length, x.licenceKind, x.look, x.scripts, onPage(), pageText()]), () => row(x));
    if (tr?.state === 'coming') tellComing(el, T.comingWord(tr.percent)); return el;
  }
  function row(x: FoundFont): HTMLElement {
    const own = mineOf(x); const tr = own ? undefined : T.tryOf(x.family); const f = tr?.state === 'ready' ? tr.font : null; if (own) void wearFont(own.id);
    const look = x.look; const kind = look?.arabic ?? look?.cjk ?? look?.latin; const from = x.places.length > 1 ? t('ffPlacesN', { name: x.places[0].label, n: localDigits(x.places.length) }) : x.places[0]?.label ?? '';
    const act: (HTMLElement | null)[] = own ? [btn('eye', t(onPage() ? 'ffTry' : 'open'), 'ff-open', () => (onPage() ? startTrial({ name: own.name, css: own.family, hands: scriptsHands(own), keep: () => Promise.resolve(own), mine: true }, { back: () => undefined, done: () => c.close() }) : c.go('mine')))]
      : f ? [onPage() ? btn('eye', t('ffTry'), 'ff-try', () => show(x, f)) : null, btn('check', t('ffKeep'), 'ff-keep', async () => { const k = await keep(x, f); if (!k) { toast(t('ffKeepFailed', { name: x.family }), 'error', 5000); return; } toast(t('ffKept', { name: k.name })); draw(); }, 'primary')]
      : tr?.state === 'coming' ? [coming(T.comingWord(tr.percent)), btn(null, t('cancel'), 'ff-stop', () => T.cancel(x.family), 'outlined')]
      : tr?.state === 'check' ? [site(tr.host), btn('refresh', t('tryAgain'), 'ff-try', () => void tryIt(x))]
      : tr?.state === 'no' ? [h('small', { class: 'ff-why' }, T.whyNot(tr.why)), btn('refresh', t('tryAgain'), 'ff-try', () => { T.forget(x.family); void tryIt(x); })]
      : [btn('eye', t('ffTry'), 'ff-try', () => void tryIt(x))];
    return h('div', { class: 'ff-row', 'data-family': x.family, 'data-try': own ? 'here' : tr?.state ?? '' },
      h('div', { class: 'ff-row-text' }, h('b', { dir: 'auto' }, x.family), h('small', null, said(own ? t('ffHere') : '', kind ? kindWord(kind) : '', weightsWord(f ? new Set(f.files.map((y) => y.facts.weight)).size : x.weights.length), licenceWord(x.licenceKind), own ? '' : from))),
      own ? sample(own.family, scriptsHands(own)) : f ? sample(`kf-${f.id}`, handsFor(f)) : null, tr?.state === 'check' ? h('p', { class: 'ff-note' }, t('ffCheckLine', { name: tr.label })) : null, h('div', { class: 'ff-acts' }, ...act));
  }

  /* ---------- drawn ---------- */
  function ideas(): HTMLElement {
    const first: FontScript = handFirst(); const had = recent(); const order = [...IDEAS].sort((a, b) => Number(b[0] === first) - Number(a[0] === first));
    return h('div', { class: 'ff-ideas' }, had.length ? h('section', null, h('h4', null, t('ffRecent')), h('div', { class: 'ff-chips' }, ...had.map((x) => h('button', { type: 'button', class: 'chip', dir: 'auto', onclick: () => set(x) }, x)))) : null,
      ...order.map(([hand, line, l]) => {
        const tiles = l.filter(([words]) => DRAWN.has(words)), plain = l.filter(([words]) => !DRAWN.has(words));
        return h('section', { 'data-hand': hand }, h('h4', null, handWord(hand)),
          tiles.length ? h('div', { class: 'ff-kinds' }, ...tiles.map(([words, k]) => h('button', { type: 'button', class: 'ff-kind', 'data-idea': words, onclick: () => set(words, t(k)) }, h('span', { class: `ff-look ${hand}`, 'data-look': words, 'aria-hidden': 'true' }, line), h('span', null, t(k))))) : null,
          plain.length ? h('div', { class: 'ff-chips' }, ...plain.map(([words, k]) => h('button', { type: 'button', class: 'chip', 'data-idea': words, onclick: () => set(words, t(k)) }, t(k)))) : null);
      }));
  }
  const handFirst = (): FontScript => { const s = pageText(); return /[\u0600-\u06ff]/.test(s) ? 'arabic' : /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(s) ? 'cjk' : s ? 'latin' : getLang() === 'ar' ? 'arabic' : getLang() === 'en' ? 'latin' : 'cjk'; };
  const again = (cls = ''): HTMLElement => btn('refresh', t('tryAgain'), 'ff-again', () => void go(), cls);
  function draw(): void {
    if (!q.trim()) { status.replaceChildren(); box.replaceChildren(ideas()); return; }
    const x = p; const on = findPrefs().enabled; const turnOn = (): HTMLElement => btn('check', t('ffTurnOn'), 'ff-on', () => { setFindPrefs({ enabled: true }); void go(); }, 'primary');
    status.replaceChildren(...(!x ? [] : !x.done ? [ring(), h('span', null, x.total ? t('ffAsked', { n: localDigits(x.answered), m: localDigits(x.total) }) : t('ffSearching'))] : [found.length ? h('span', null, t('ffFoundN', { n: localDigits(found.length) })) : null, found.length && x.failed && !x.offline ? h('span', null, t('ffSilentN', { n: localDigits(x.failed) })) : null, found.length && x.checks.length ? h('span', null, t('ffChecksN', { n: localDigits(x.checks.length) })) : null]).filter((y): y is HTMLElement => !!y));
    if (found.length) {
      const why = !on ? h('div', { class: 'ff-off' }, h('span', null, t('ffOff')), turnOn()) : x?.offline ? h('div', { class: 'ff-off' }, h('span', null, t('ffOffline')), again()) : null;
      const shownRows = found.slice(0, shown).map(rowFor); const rest = found.length - shown; const at = document.activeElement?.closest<HTMLElement>('.ff-row')?.dataset.family; const act = (document.activeElement as HTMLElement | null)?.dataset.act;
      place(box, [why, ...shownRows, rest > 0 ? btn(null, t('ffMoreN', { n: localDigits(rest) }), 'ff-more', () => { shown += PAGE; draw(); }, 'outlined') : null]);
      if (at && !box.contains(document.activeElement)) box.querySelector<HTMLElement>(`.ff-row[data-family="${CSS.escape(at)}"] ${act ? `[data-act="${act}"]` : 'button'}`)?.focus({ preventScroll: true }); return;
    }
    if (x && !x.done) { box.replaceChildren(...Array.from({ length: 5 }, () => h('div', { class: 'ff-row ff-wait', 'aria-hidden': 'true' }, h('span', { class: 'ff-bone' }), h('span', { class: 'ff-bone big' })))); return; }
    if (!on) { box.replaceChildren(empty('globe', t('ffOff'), t('ffOffLine'), turnOn())); return; }
    if (x?.offline) { box.replaceChildren(empty('cloud', t(findPrefs().wifiOnly && navigator.onLine !== false ? 'ffNoWifi' : 'ffOffline'), '', again('primary'))); return; }
    if (x && x.total && x.failed >= x.total * 0.8) { box.replaceChildren(empty('info', t('ffSilentN', { n: localDigits(x.failed) }), '', again('primary'))); return; }
    box.replaceChildren(empty('search', t('ffNone'), t('ffNoneLine'), again(), btn('grid', t('ffKinds'), 'ff-kinds', () => { input.value = ''; typed(''); })));
  }
  const off = T.onTries(soon);
  return { el, draw, shown: (o) => { if (o?.q) set(o.q); else if (document.documentElement.classList.contains('pc') && !q) input.focus({ preventScroll: true }); }, dispose: () => { off(); stopNow(); if (frame) cancelAnimationFrame(frame); T.forget(); dropTried(); } };
}
